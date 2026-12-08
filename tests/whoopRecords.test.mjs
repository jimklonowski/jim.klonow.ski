// Whoop records → rows (shared/utils/whoopRecords.ts), shared by the nightly sync and the webhook,
// plus the webhook signature check.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import {
  cycleMetric, cycleMetrics, metricsByDate, planWhoopRefreshFailure, recoveryMetric, recoveryMetrics, sleepMetric, sleepMetrics, withTokenRetry,
  verifyWhoopSignature, WHOOP_WEBHOOK_MAX_AGE_MS, whoopLocalDate, whoopWorkoutRow
} from '../shared/utils/whoopRecords.ts'
import { zWhoopWebhook } from '../shared/utils/schemas.ts'

test('timestamps bucket on the home-timezone date, not the UTC one', () => {
  // 01:30 UTC on Sep 28 is the evening of Sep 27 in Chicago.
  assert.equal(whoopLocalDate('2026-09-28T01:30:00.000Z'), '2026-09-27')
  assert.equal(whoopLocalDate('2026-09-28T15:00:00.000Z'), '2026-09-28')
  assert.equal(whoopLocalDate('not a date'), null)
  assert.equal(whoopLocalDate(null), null)
})

test('only scored records become metrics, and naps never do', () => {
  const night = { end: '2026-09-28T12:00:00Z', nap: false, score_state: 'SCORED', score: { sleep_performance_percentage: 81 } }
  assert.deepEqual(sleepMetric(night), { date: '2026-09-28', field: 'sleep_performance_pct', value: 81 })
  assert.equal(sleepMetric({ ...night, nap: true }), null)
  assert.equal(sleepMetric({ ...night, score_state: 'PENDING_SCORE' }), null)

  const rec = { created_at: '2026-09-28T12:05:00Z', score_state: 'SCORED', score: { recovery_score: 70 } }
  assert.deepEqual(recoveryMetric(rec), { date: '2026-09-28', field: 'recovery_score', value: 70 })
  assert.equal(recoveryMetric({ ...rec, score_state: 'UNSCORABLE' }), null)
})

test('the extras Whoop already sends land beside the scores — SpO2, skin temp, consistency, efficiency, respiratory rate (audit #43 item 57)', () => {
  const rec = { created_at: '2026-09-28T12:05:00Z', score_state: 'SCORED', score: { recovery_score: 70, spo2_percentage: 96.44, skin_temp_celsius: 33.456, resting_heart_rate: 54 } }
  assert.deepEqual(recoveryMetrics(rec), [
    { date: '2026-09-28', field: 'recovery_score', value: 70 },
    { date: '2026-09-28', field: 'whoop_spo2_pct', value: 96.4 },
    { date: '2026-09-28', field: 'skin_temp_c', value: 33.46 },
    { date: '2026-09-28', field: 'whoop_rhr', value: 54 }
  ])
  assert.deepEqual(recoveryMetrics({ ...rec, score_state: 'PENDING_SCORE' }), [])
  assert.deepEqual(recoveryMetrics({ created_at: '2026-09-28T12:05:00Z', score_state: 'SCORED', score: { recovery_score: 70 } }), [{ date: '2026-09-28', field: 'recovery_score', value: 70 }], 'absent extras write nothing')

  const night = { end: '2026-09-28T12:00:00Z', nap: false, score_state: 'SCORED', score: { sleep_performance_percentage: 81, sleep_consistency_percentage: 77, sleep_efficiency_percentage: 91.23, respiratory_rate: 14.82 } }
  assert.deepEqual(sleepMetrics(night), [
    { date: '2026-09-28', field: 'sleep_performance_pct', value: 81 },
    { date: '2026-09-28', field: 'sleep_consistency_pct', value: 77 },
    { date: '2026-09-28', field: 'sleep_efficiency_pct', value: 91.2 },
    { date: '2026-09-28', field: 'whoop_resp_rate', value: 14.8 }
  ])
  assert.deepEqual(sleepMetrics({ ...night, nap: true }), [], 'a nap never writes')
  // metricsByDate takes the arrays, newest record winning per field.
  const older = { ...night, end: '2026-09-28T11:00:00Z', score: { ...night.score, sleep_performance_percentage: 60 } }
  assert.deepEqual(metricsByDate([night, older], s => s.end, sleepMetrics)['2026-09-28'], { sleep_performance_pct: 81, sleep_consistency_pct: 77, sleep_efficiency_pct: 91.2, whoop_resp_rate: 14.8 })
})

test('a scored night carries Whoop\'s stages onto the sleep columns, light as core and slow-wave as deep (migration 0019)', () => {
  // 2026-11-07: Apple Watch on the charger, Whoop on — 7h asleep, 59 min awake, 8:10 PM to 4:10 AM Chicago.
  const night = {
    start: '2026-11-07T02:10:00.000Z', end: '2026-11-07T10:10:00.000Z', nap: false, score_state: 'SCORED',
    score: {
      sleep_performance_percentage: 78,
      stage_summary: { total_in_bed_time_milli: 28740000, total_awake_time_milli: 3540000, total_no_data_time_milli: 0, total_light_sleep_time_milli: 11580000, total_slow_wave_sleep_time_milli: 4740000, total_rem_sleep_time_milli: 8880000, sleep_cycle_count: 4, disturbance_count: 9 }
    }
  }
  assert.deepEqual(metricsByDate([night], s => s.end, sleepMetrics)['2026-11-07'], {
    sleep_performance_pct: 78,
    sleep_in_bed_min: 479, sleep_disturbances: 9, sleep_cycles: 4,
    sleep_total_min: 420, sleep_rem_min: 148, sleep_deep_min: 79, sleep_core_min: 193, sleep_awake_min: 59,
    sleep_start: night.start, sleep_end: night.end, sleep_source: 'whoop'
  })
  assert.deepEqual(sleepMetrics({ ...night, nap: true }), [{ date: '2026-11-07', field: 'nap_min', value: 420 }], 'a nap is never the night: its minutes asleep, on a column of its own')
  const empty = { ...night, score: { sleep_performance_percentage: 78, stage_summary: { total_light_sleep_time_milli: 0 } } }
  assert.deepEqual(sleepMetrics(empty), [{ date: '2026-11-07', field: 'sleep_performance_pct', value: 78 }], 'no time in any stage writes no night')
})

test('strain lands on the day its cycle started', () => {
  // A Monday-morning cycle ends Tuesday morning; its strain is Monday's.
  const cycle = { start: '2026-09-28T12:00:00Z', end: '2026-09-29T11:30:00Z', score_state: 'SCORED', score: { strain: 9.4 } }
  assert.deepEqual(cycleMetric(cycle), { date: '2026-09-28', field: 'strain', value: 9.4 })
})

test('what the records always carried lands beside the scores (migration 0027)', () => {
  // Recovery: Whoop's own resting heart rate and HRV (RMSSD), rounded as stored.
  const rec = { created_at: '2026-09-28T12:05:00Z', score_state: 'SCORED', score: { recovery_score: 70, resting_heart_rate: 53.6, hrv_rmssd_milli: 61.2749 } }
  assert.deepEqual(metricsByDate([rec], r => r.created_at, recoveryMetrics)['2026-09-28'], { recovery_score: 70, whoop_rhr: 54, whoop_hrv_ms: 61.3 })

  // Sleep: the night's need is its baseline plus debt and strain, less the nap credit; the parts
  // are kept, and so are the time in bed, the disturbances and the cycles.
  const night = {
    start: '2026-09-28T03:00:00Z', end: '2026-09-28T11:00:00Z', nap: false, score_state: 'SCORED',
    score: {
      sleep_performance_percentage: 81,
      sleep_needed: { baseline_milli: 27_000_000, need_from_sleep_debt_milli: 1_800_000, need_from_recent_strain_milli: 600_000, need_from_recent_nap_milli: -900_000 },
      stage_summary: { total_in_bed_time_milli: 28_800_000, sleep_cycle_count: 5, disturbance_count: 11 }
    }
  }
  assert.deepEqual(metricsByDate([night], s => s.end, sleepMetrics)['2026-09-28'], {
    sleep_performance_pct: 81,
    sleep_need_min: 475, sleep_need_baseline_min: 450, sleep_debt_min: 30, sleep_need_strain_min: 10,
    sleep_in_bed_min: 480, sleep_disturbances: 11, sleep_cycles: 5
  })
  const noNeed = { ...night, score: { sleep_performance_percentage: 81, sleep_needed: { need_from_sleep_debt_milli: 1 } } }
  assert.deepEqual(sleepMetrics(noNeed).map(m => m.field), ['sleep_performance_pct'], 'no baseline, no need written')

  // A nap writes its minutes asleep and nothing of the night's; unscored or empty, nothing.
  const nap = { end: '2026-09-28T19:30:00Z', nap: true, score_state: 'SCORED', score: { sleep_performance_percentage: 12, sleep_needed: { baseline_milli: 1 }, stage_summary: { total_in_bed_time_milli: 3_000_000, total_light_sleep_time_milli: 1_800_000, total_slow_wave_sleep_time_milli: 600_000, total_rem_sleep_time_milli: 0, disturbance_count: 1 } } }
  assert.deepEqual(sleepMetrics(nap), [{ date: '2026-09-28', field: 'nap_min', value: 40 }])
  assert.deepEqual(sleepMetrics({ ...nap, score_state: 'PENDING_SCORE' }), [])
  // The nap lands on the night's row without touching the night.
  const day = metricsByDate([night, nap], s => s.end, sleepMetrics)['2026-09-28']
  assert.equal(day.nap_min, 40)
  assert.equal(day.sleep_performance_pct, 81)

  // Cycle: energy in kcal, the day's heart rate and the steps beside the strain, on the start day.
  const cycle = { start: '2026-09-28T12:00:00Z', end: '2026-09-29T11:30:00Z', score_state: 'SCORED', score: { strain: 9.4, kilojoule: 10460, average_heart_rate: 68, max_heart_rate: 151 }, step_count: 8234 }
  assert.deepEqual(metricsByDate([cycle], c => c.start, cycleMetrics)['2026-09-28'], { strain: 9.4, whoop_kcal: 2500, day_avg_hr: 68, day_max_hr: 151, whoop_steps: 8234 })
  assert.deepEqual(cycleMetrics({ ...cycle, step_count: null, score: { strain: 9.4 } }), [{ date: '2026-09-28', field: 'strain', value: 9.4 }], 'no steps for the cycle, and nothing else, writes only the strain')
  assert.deepEqual(cycleMetrics({ ...cycle, score_state: 'PENDING_SCORE' }), [])
})

test('merging per date keeps the newest record, whatever order the API returned them in', () => {
  const older = { end: '2026-09-28T11:00:00Z', score_state: 'SCORED', score: { sleep_performance_percentage: 60 } }
  const newer = { end: '2026-09-28T13:00:00Z', score_state: 'SCORED', score: { sleep_performance_percentage: 85 } }
  for (const order of [[older, newer], [newer, older]]) {
    assert.deepEqual(metricsByDate(order, s => s.end, sleepMetric), { '2026-09-28': { sleep_performance_pct: 85 } })
  }
  const into = { '2026-09-28': { recovery_score: 70 } }
  metricsByDate([newer], s => s.end, sleepMetric, into)
  assert.deepEqual(into, { '2026-09-28': { recovery_score: 70, sleep_performance_pct: 85 } })
})

test('a workout maps to its whoop:<id> row, with scores only once scored', () => {
  const w = {
    id: 'a1b2', start: '2026-09-28T22:00:00Z', end: '2026-09-28T22:45:30Z', sport_name: 'Cycling', score_state: 'SCORED',
    score: {
      strain: 12.345, average_heart_rate: 140, max_heart_rate: 171, kilojoule: 1600, distance_meter: 16093.4,
      zone_durations: { zone_zero_milli: 60000, zone_one_milli: 300000, zone_two_milli: 900000, zone_three_milli: 1200000, zone_four_milli: 270000, zone_five_milli: 0 }
    }
  }
  assert.deepEqual(whoopWorkoutRow(w), {
    external_id: 'whoop:a1b2', date: '2026-09-28', workout_type: 'Cycling', start_time: w.start,
    duration_min: 45.5, calories: 382, avg_hr: 140, max_hr: 171, distance_mi: 10,
    strain: 12.3, hr_zones: [1, 5, 15, 20, 4.5, 0], elevation_gain_ft: null
  })
  // The climb in feet when Whoop measured one; a flat session's 0 is no figure.
  assert.equal(whoopWorkoutRow({ ...w, score: { ...w.score, altitude_gain_meter: 64.3 } }).elevation_gain_ft, 211)
  assert.equal(whoopWorkoutRow({ ...w, score: { ...w.score, altitude_gain_meter: 0 } }).elevation_gain_ft, null)
  const pending = whoopWorkoutRow({ ...w, score_state: 'PENDING_SCORE' })
  assert.equal(pending.calories, null)
  assert.equal(pending.avg_hr, null)
  assert.equal(pending.strain, null)
  assert.equal(pending.hr_zones, null)
  assert.equal(whoopWorkoutRow({ ...w, score: { ...w.score, zone_durations: { zone_one_milli: 5 } } }).hr_zones, null, 'a partial zone set is no zone set')
  assert.equal(whoopWorkoutRow({ ...w, id: undefined }), null)
})

const SECRET = 'test-client-secret'
const sign = (timestamp, body, secret = SECRET) => createHmac('sha256', secret).update(timestamp + body).digest('base64')

test('the webhook signature is base64 HMAC-SHA256 over timestamp + raw body', async () => {
  const now = 1790620000000
  const timestamp = String(now)
  const rawBody = '{"user_id":10129,"id":"550e8400-e29b-41d4-a716-446655440000","type":"sleep.updated","trace_id":"t"}'
  const ok = opts => verifyWhoopSignature({ rawBody, timestamp, signature: sign(timestamp, rawBody), secret: SECRET, now, ...opts })

  assert.equal(await ok({}), true)
  assert.equal(await ok({ rawBody: rawBody.replace('sleep', 'workout') }), false, 'tampered body')
  assert.equal(await ok({ secret: 'someone-else' }), false, 'wrong key')
  assert.equal(await ok({ signature: sign(String(now + 1), rawBody) }), false, 'signed with a different timestamp')
  assert.equal(await ok({ signature: 'not base64!!' }), false)
  assert.equal(await ok({ signature: null }), false)
  assert.equal(await ok({ timestamp: 'abc', signature: sign('abc', rawBody) }), false, 'timestamp must be ms digits')
})

test('the signed timestamp may be up to two hours old, covering Whoop\'s hour of retries', async () => {
  const rawBody = '{}'
  const at = 1790620000000
  const check = now => verifyWhoopSignature({ rawBody, timestamp: String(at), signature: sign(String(at), rawBody), secret: SECRET, now })
  assert.equal(await check(at + 65 * 60_000), true)
  assert.equal(await check(at + WHOOP_WEBHOOK_MAX_AGE_MS + 1), false)
  assert.equal(await check(at - WHOOP_WEBHOOK_MAX_AGE_MS - 1), false)
})

test('webhook bodies: v2 UUIDs pass as strings, unknown event types are still accepted', () => {
  const body = zWhoopWebhook.parse({ user_id: 456, id: '550e8400-e29b-41d4-a716-446655440000', type: 'sleep.updated', trace_id: 'x' })
  assert.equal(body.id, '550e8400-e29b-41d4-a716-446655440000')
  assert.equal(zWhoopWebhook.parse({ id: 1234, type: 'sleep.updated' }).id, '1234')
  assert.equal(zWhoopWebhook.parse({ id: 'u', type: 'cycle.updated' }).type, 'cycle.updated')
  assert.equal(zWhoopWebhook.safeParse({ type: 'sleep.updated' }).success, false)
})

test('a failed token refresh: adopt a concurrent rotation, revoke only a current dead grant, never on 429/5xx', () => {
  // The refresh token is single-use. A 400/401 with the row already holding a DIFFERENT token
  // means another isolate won the race — adopt, don't revoke the pair it just saved.
  assert.equal(planWhoopRefreshFailure(400, 'winner-token', 'my-stale-token'), 'adopt-rotated')
  assert.equal(planWhoopRefreshFailure(401, 'winner-token', 'my-stale-token'), 'adopt-rotated')
  // The row still holds the rejected token: the grant is genuinely dead (revoked in the Whoop
  // app, expired) — revoke, conditionally on that same token.
  assert.equal(planWhoopRefreshFailure(400, 'same-token', 'same-token'), 'revoke-if-current')
  assert.equal(planWhoopRefreshFailure(401, null, 'same-token'), 'revoke-if-current')
  // Rate limits and outages must never kill the connection (they used to: any 4xx revoked).
  assert.equal(planWhoopRefreshFailure(429, 'same-token', 'same-token'), 'transient')
  assert.equal(planWhoopRefreshFailure(403, 'same-token', 'same-token'), 'transient')
  assert.equal(planWhoopRefreshFailure(500, 'same-token', 'same-token'), 'transient')
  assert.equal(planWhoopRefreshFailure(503, null, 'same-token'), 'transient')
})

test('a data request rejected with 401 refreshes once and retries (audit #43 item 25)', async () => {
  const tokens = { access_token: 'old-access', refresh_token: 'refresh-1' }
  const sent = []
  const refreshed = []
  const send = status => async (token) => {
    sent.push(token)
    return new Response('', { status: token === 'new-access' ? 200 : status })
  }
  const refresh = async (rt) => {
    refreshed.push(rt)
    return { access_token: 'new-access' }
  }
  const deadGrant = async () => {
    throw new Error('Whoop connection expired')
  }
  const alwaysRejected = async (token) => {
    sent.push(token)
    return new Response('', { status: 401 })
  }

  // A 401 on a token not yet expired: refreshed with the stored refresh token, retried with the new one.
  let res = await withTokenRetry(tokens, send(401), refresh)
  assert.equal(res.status, 200)
  assert.deepEqual(sent, ['old-access', 'new-access'])
  assert.deepEqual(refreshed, ['refresh-1'])

  // Anything else is returned untouched — no refresh for a 404, a 429 or a 5xx.
  sent.length = 0
  refreshed.length = 0
  for (const status of [200, 404, 429, 503]) {
    res = await withTokenRetry(tokens, async () => new Response('', { status }), refresh)
    assert.equal(res.status, status)
  }
  assert.deepEqual(refreshed, [])

  // A refresh that fails (a dead grant — the refresh logic revoked it) propagates; no second request.
  sent.length = 0
  await assert.rejects(withTokenRetry(tokens, send(401), deadGrant), /expired/)
  assert.deepEqual(sent, ['old-access'])

  // Still 401 after a successful refresh: handed back (the caller says "reconnect"), never a loop.
  sent.length = 0
  res = await withTokenRetry(tokens, alwaysRejected, refresh)
  assert.equal(res.status, 401)
  assert.equal(sent.length, 2)
})
