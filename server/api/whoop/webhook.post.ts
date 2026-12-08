import { zWhoopWebhook } from '#shared/utils/schemas'
import { WHOOP_WEBHOOK_TYPES, cycleMetrics, metricsByDate, recoveryMetrics, sleepMetrics, verifyWhoopSignature, whoopWorkoutKey, whoopWorkoutRow } from '#shared/utils/whoopRecords'
import type { WhoopCycleRecord, WhoopRecoveryRecord, WhoopSleepRecord, WhoopWebhookType, WhoopWorkoutRecord } from '#shared/utils/whoopRecords'

// Whoop's push channel (developer.whoop.com/docs/developing/webhooks, v2 model). Whoop POSTs
// { user_id, id, type, trace_id } when a sleep, recovery or workout is scored, changed or
// deleted; the body names the record, so each delivery re-reads that one record and upserts it
// exactly as the nightly whoop:sync would (shared/utils/whoopRecords.ts). The cron stays as the
// reconciliation pass — a delivery can be missed, and strain has no webhook at all.
//
// Machine auth only: the signature (HMAC-SHA256 over timestamp + raw body, keyed with the app's
// client secret) is the credential, so there is no cookie and no requireOwner. Anything that
// fails it is a 401 before the body is even parsed.
//
// Status codes are chosen for Whoop's retry rule (five retries over ~1 hour on anything but a
// 2xx): events we can't or needn't act on are acknowledged with 200, and only a failure that a
// retry could fix (Whoop's API or D1 having a moment) returns 502.

// v2 ids are UUIDs. A v1 (integer) delivery can't be looked up against the v2 API this app reads.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// A recovery event means a sleep just ended, and with it the previous cycle — whose strain is
// now final. Strain has no webhook of its own, so re-read the last few cycles here.
const STRAIN_LOOKBACK_MS = 3 * 86_400_000

type Hook = { id: string, type: string }

/** The six event types Whoop sends (shared/utils/whoopRecords.ts) — the switch below is typed by them. */
const isWebhookType = (type: string): type is WhoopWebhookType => (WHOOP_WEBHOOK_TYPES as readonly string[]).includes(type)

async function handle(db: D1Database, hook: Hook) {
  // Acknowledged, not acted on: a type this app doesn't read is not something a retry could fix.
  if (!isWebhookType(hook.type)) return { skipped: `event type ${hook.type} is not one this app reads` }
  switch (hook.type) {
    case 'sleep.updated': {
      const sleep = await whoopFetchOne<WhoopSleepRecord>(db, `/v2/activity/sleep/${hook.id}`)
      if (!sleep) return { skipped: 'sleep no longer exists' }
      // The performance score plus consistency, efficiency and respiratory rate (item 57), the
      // night's need and how it went; a nap writes its minutes asleep and nothing else (0027).
      const byDate = metricsByDate([sleep], s => s.end, sleepMetrics)
      const dates = Object.keys(byDate)
      if (!dates.length) return { skipped: 'not scored yet' }
      for (const [date, fields] of Object.entries(byDate)) await upsertHealthMetrics(db, date, fields)
      return { dates, fields: [...new Set(Object.values(byDate).flatMap(f => Object.keys(f)))].sort() }
    }
    case 'recovery.updated': {
      // The id is the recovery's sleep; the recovery itself is read through that sleep's cycle.
      const sleep = await whoopFetchOne<WhoopSleepRecord>(db, `/v2/activity/sleep/${hook.id}`)
      if (!sleep?.cycle_id) return { skipped: 'sleep no longer exists' }
      const [recovery, cycles] = await Promise.all([
        whoopFetchOne<WhoopRecoveryRecord>(db, `/v2/cycle/${sleep.cycle_id}/recovery`),
        whoopFetchAll<WhoopCycleRecord>(db, '/v2/cycle', {
          start: new Date(Date.now() - STRAIN_LOOKBACK_MS).toISOString(),
          maxPages: 1
        })
      ])
      const byDate = metricsByDate(recovery ? [recovery] : [], r => r.created_at, recoveryMetrics)
      metricsByDate([sleep], s => s.end, sleepMetrics, byDate)
      metricsByDate(cycles, c => c.start, cycleMetrics, byDate)
      await runBatched(db, Object.entries(byDate)
        .map(([date, fields]) => healthMetricsStatement(db, date, fields))
        .filter((s): s is D1PreparedStatement => s != null))
      return {
        dates: Object.keys(byDate).sort(),
        fields: [...new Set(Object.values(byDate).flatMap(f => Object.keys(f)))].sort()
      }
    }
    case 'workout.updated': {
      const workout = await whoopFetchOne<WhoopWorkoutRecord>(db, `/v2/activity/workout/${hook.id}`)
      const row = workout && whoopWorkoutRow(workout)
      if (!row) return { skipped: 'workout no longer exists' }
      await upsertWorkout(db, row)
      // The day's strain moved with this activity and Whoop never pushes strain — re-read the
      // open cycle now, so the home page's figure follows the workout instead of waiting for
      // the nightly sync or a manual re-sync. Best effort: the workout is saved either way.
      const strain = await refreshWhoopStrain(db).catch(async (err: unknown) => {
        const message = errorMessage(err)
        logError('whoop:webhook', 'strain refresh after workout failed', message)
        await markWhoopError(db, `strain after workout: ${message}`).catch(() => {})
        return null
      })
      return { dates: [row.date], workout: row.workout_type, strain }
    }
    case 'workout.deleted': {
      // Automated writes aren't audited (server/utils/audit.ts covers owner edits).
      const res = await db.prepare('DELETE FROM workouts WHERE external_id = ?1').bind(whoopWorkoutKey(hook.id)).run()
      return { deleted: res.meta.changes ?? 0 }
    }
    default:
      // sleep.deleted / recovery.deleted: health_metrics keeps one value per day, not Whoop's
      // record ids, so there's no row to find; the next scored night overwrites the day anyway.
      // (An unknown type never reaches here — isWebhookType above acknowledges it.)
      return { skipped: 'event not used' }
  }
}

export default defineEventHandler(async (event) => {
  const secret = process.env.WHOOP_CLIENT_SECRET
  if (!secret) throw createError({ statusCode: 500, message: 'WHOOP_CLIENT_SECRET is not configured' })

  const rawBody = (await readRawBody(event, 'utf8')) ?? ''
  const valid = await verifyWhoopSignature({
    rawBody,
    timestamp: getHeader(event, 'x-whoop-signature-timestamp'),
    signature: getHeader(event, 'x-whoop-signature'),
    secret
  })
  if (!valid) {
    // Only a refused delivery spends the per-IP allowance: Whoop's own, signed, never does.
    await enforceRateLimit(event, 'credentials', 'whoop-webhook')
    throw createError({ statusCode: 401, message: 'Invalid signature' })
  }

  let body: unknown
  try {
    body = JSON.parse(rawBody)
  }
  catch {
    throw createError({ statusCode: 400, message: 'Body is not JSON' })
  }
  const parsed = zWhoopWebhook.safeParse(body)
  if (!parsed.success) throw createError({ statusCode: 400, message: 'Unexpected webhook body' })
  const hook = parsed.data

  // Only the real DB holds the Whoop connection (the demo sandbox has none).
  const db = getRealDb(event)
  if (!(await getWhoopStatus(db)).connected) return { ok: true, ignored: 'Whoop is not connected' }
  if (!UUID.test(hook.id)) return { ok: true, ignored: 'not a v2 id — set the webhook model version to v2' }

  try {
    const result = await runLogged(db, 'whoop:webhook', async () => ({ type: hook.type, ...await handle(db, hook) }))
    logInfo('whoop:webhook', `${hook.type} ${hook.id} → ${JSON.stringify(result)}`)
    return { ok: true, ...result }
  }
  catch (err) {
    // Surface it where the cron's failures show (the journal header's Whoop ⚠) until the next
    // clean sync clears it, and let Whoop retry.
    const message = errorMessage(err)
    await markWhoopError(db, `webhook ${hook.type}: ${message}`).catch(() => {})
    throw createError({ statusCode: 502, message: 'Webhook processing failed; Whoop will retry' })
  }
})
