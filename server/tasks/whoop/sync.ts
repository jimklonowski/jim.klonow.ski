/// <reference path="../../../worker-configuration.d.ts" />
import { cycleMetrics, metricsByDate, recoveryMetrics, sleepMetrics, whoopWorkoutRow } from '#shared/utils/whoopRecords'
import type { WhoopCycleRecord, WhoopRecoveryRecord, WhoopSleepRecord, WhoopWorkoutRecord } from '#shared/utils/whoopRecords'

// The nightly reconciliation. Since 2026-09-28 Whoop also pushes each scored sleep, recovery and
// workout to /api/whoop/webhook within minutes; this run still re-reads the window, because a
// webhook can be missed, and it's the only source of strain (Whoop has no cycle webhooks).
// Record → row mapping lives in shared/utils/whoopRecords.ts so both paths bucket identically.

// How far back to ask for records. Normally this is "since the last good sync, minus a little
// overlap" — Whoop scores a cycle some time after it ends, so the most recent day is often still
// PENDING_SCORE when the cron runs and has to be picked up again the next night.
const OVERLAP_DAYS = 2
const DEFAULT_LOOKBACK_DAYS = 14
const MAX_LOOKBACK_DAYS = 60
const DAY_MS = 86400000

function syncStart(lastSyncedAt: string | null): string {
  const now = Date.now()
  const floor = now - MAX_LOOKBACK_DAYS * DAY_MS
  const parsed = lastSyncedAt ? Date.parse(lastSyncedAt) : NaN
  const from = Number.isNaN(parsed)
    ? now - DEFAULT_LOOKBACK_DAYS * DAY_MS
    : parsed - OVERLAP_DAYS * DAY_MS
  return new Date(Math.max(from, floor)).toISOString()
}

export default defineTask({
  meta: {
    name: 'whoop:sync',
    description: 'Refresh Whoop OAuth token and sync Recovery/Strain/Sleep Performance into health_metrics'
  },
  // Logged to task_runs. A disconnected account or any collection that failed is a failed run:
  // there is no retry until tomorrow's cron, so it has to show up somewhere other than a
  // console.error nobody reads.
  // A payload with a window (POST /api/whoop/sync?from=…) is a backfill: the same read over the
  // dates asked for. It is logged under its own name, so an old window re-read never counts as
  // the night's sync for /api/health.
  run: (event) => {
    const window = backfillWindow(event.payload)
    return runLoggedTask(event, window ? 'whoop:backfill' : 'whoop:sync', env => syncWhoop(env.DB, window))
  }
})

interface Window { start: string, end: string }

/** `{ from, to }` (YYYY-MM-DD, the route has validated them) as whole UTC days, or null. */
function backfillWindow(payload: unknown): Window | null {
  const { from, to } = (payload ?? {}) as { from?: unknown, to?: unknown }
  if (typeof from !== 'string' || typeof to !== 'string') return null
  const start = Date.parse(`${from}T00:00:00Z`)
  // A day past `to`, so the night that ended on it and the cycle that started on it are inside.
  const end = Date.parse(`${to}T00:00:00Z`) + 2 * DAY_MS
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return null
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString() }
}

async function syncWhoop(db: D1Database, backfill: Window | null = null) {
  const status = await getWhoopStatus(db)
  if (!status.connected) {
    throw new TaskFailure(status.lastError ?? 'Whoop is not connected')
  }
  const start = backfill?.start ?? syncStart(status.lastSyncedAt)
  const end = backfill?.end

  // Each collection is fetched independently: a Whoop 5xx on one endpoint shouldn't cost the
  // day's data from the others (there's no retry until tomorrow's cron).
  const [recoveryRes, sleepRes, cyclesRes] = await Promise.allSettled([
    whoopFetchAll<WhoopRecoveryRecord>(db, '/v2/recovery', { start, end }),
    whoopFetchAll<WhoopSleepRecord>(db, '/v2/activity/sleep', { start, end }),
    whoopFetchAll<WhoopCycleRecord>(db, '/v2/cycle', { start, end })
  ])

  const errors: string[] = []
  function settled<T>(res: PromiseSettledResult<T[]>, label: string): T[] {
    if (res.status === 'fulfilled') return res.value
    const message = errorMessage(res.reason)
    errors.push(`${label}: ${message}`)
    logError('whoop:sync', `${label} sync skipped`, message)
    return []
  }

  const recovery = settled(recoveryRes, 'recovery')
  const sleep = settled(sleepRes, 'sleep')
  const cycles = settled(cyclesRes, 'cycle')

  // Scores plus the extras each record carries — SpO2, skin temp, consistency, efficiency,
  // respiratory rate (audit #43 item 57); resting heart rate, HRV, the night's need, naps, and
  // the cycle's steps, energy and heart rate (migration 0027).
  const byDate = metricsByDate(recovery, r => r.created_at, recoveryMetrics)
  metricsByDate(sleep, s => s.end, sleepMetrics, byDate)
  metricsByDate(cycles, c => c.start, cycleMetrics, byDate)

  // One upsert per date, batched (server/utils/db.ts runBatched) — not a round trip per day.
  const metricStatements = Object.entries(byDate)
    .map(([date, fields]) => healthMetricsStatement(db, date, fields))
    .filter((s): s is D1PreparedStatement => s != null)
  const touched = await runBatched(db, metricStatements)

  // Workouts are fetched separately and tolerantly: a token granted before read:workout was
  // added will 403 here, and that must not abort the recovery/sleep/strain sync above. The
  // connection keeps working; workouts start flowing once the user reconnects to grant the scope.
  let workouts = 0
  try {
    const rows = (await whoopFetchAll<WhoopWorkoutRecord>(db, '/v2/activity/workout', { start, end }))
      .map(whoopWorkoutRow)
      .filter((row): row is NonNullable<typeof row> => row != null)
    workouts = await upsertWorkouts(db, rows)
  }
  catch (err) {
    const message = errorMessage(err)
    errors.push(`workout: ${message}`)
    logError('whoop:sync', 'workout sync skipped', message)
  }

  // Whoop's maximum heart rate, the basis of its zones. Last and on its own: the scope was added
  // on 2026-12-08, so a connection from before it is refused here until it is reconnected — that
  // is "not yet", never a failed sync, and it must not cost the run its clean mark.
  let maxHr: number | null = null
  if (!backfill) {
    try {
      maxHr = await refreshWhoopMaxHr(db)
    }
    catch (err) {
      logInfo('whoop:sync', `max heart rate not read: ${errorMessage(err)}`)
    }
  }

  // Only a clean run advances the watermark — a partial failure has to be re-fetched tomorrow,
  // and the recorded error is what the journal header shows instead of a bare green check.
  const result = { touched, workouts, maxHr, dates: Object.keys(byDate).sort() }
  // A backfill read an old window: it says nothing about how current the connection is, so it
  // neither clears the menu's warning nor raises one.
  if (errors.length) {
    if (!backfill) await markWhoopError(db, errors.join(' · '))
    throw new TaskFailure(errors.join(' · '), result)
  }
  if (!backfill) await markWhoopSynced(db)
  return result
}
