// The Health Auto Export metrics nothing reads (audit #44 item 89): the parser names them, the
// webhook keeps them (migration 0028, server/utils/ignoredMetrics.ts), /tools/import lists them.
// The table is the real schema in node:sqlite.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { d1Of, freshDb } from './_fixtures/d1.mjs'
import { installAutoImports } from './_fixtures/nitro.mjs'
import { ignoredMetricLabel, isReadHealthMetric, parseHealthExport } from '../shared/utils/healthExport.ts'

await installAutoImports()
const { ignoredMetricStatements, loadIgnoredMetrics } = await import('../server/utils/ignoredMetrics.ts')

test('the parser keeps the names it does not read, with their points, units and newest date', () => {
  const { ignored, healthByDate } = parseHealthExport([
    { name: 'step_count', units: 'count', data: [{ date: '2026-12-20 00:00:00 -0600', qty: 9000 }] },
    { name: 'environmental_audio_exposure', units: 'dBASPL', data: [
      { date: '2026-12-19 00:00:00 -0600', qty: 70 },
      { date: '2026-12-20 00:00:00 -0600', qty: 72 },
      { date: 'not a date', qty: 71 }
    ] },
    { name: 'stand_hour', data: [{ date: '2026-12-18 00:00:00 -0600', qty: 9 }] }
  ])
  assert.deepEqual(ignored, {
    environmental_audio_exposure: { units: 'dBASPL', points: 2, latest: '2026-12-20' },
    stand_hour: { units: null, points: 1, latest: '2026-12-18' }
  }, 'a point without a date is not counted; a read metric is not listed')
  assert.equal(healthByDate['2026-12-20'].steps, 9000, 'the read metrics are unaffected')
})

test('whether a name is read is asked of the parser itself', () => {
  for (const name of ['body_mass', 'heart_rate_variability', 'sleep_analysis', 'blood_pressure', 'step_count', 'time_in_daylight', 'walking_double_support_percentage']) {
    assert.equal(isReadHealthMetric(name), true, name)
  }
  assert.equal(isReadHealthMetric('environmental_audio_exposure'), false)
  assert.equal(ignoredMetricLabel('environmental_audio_exposure'), 'Environmental audio exposure')
  assert.equal(ignoredMetricLabel('apple_stand_hour'), 'Apple stand hour')
})

test('each delivery upserts the names: deliveries and points add up, the newest date and the last units win', async () => {
  const db = freshDb()
  const d1 = d1Of(db)
  const run = async (ignored, now) => d1.batch(ignoredMetricStatements(d1, ignored, now))
  await run({ stand_hour: { units: 'count', points: 3, latest: '2026-12-18' }, mindful_minutes: { units: null, points: 1, latest: '2026-12-17' } }, '2026-12-19T10:00:00.000Z')
  await run({ stand_hour: { units: null, points: 2, latest: '2026-12-16' } }, '2026-12-20T10:00:00.000Z')
  const rows = await loadIgnoredMetrics(d1)
  assert.deepEqual(rows.map(r => [r.name, r.units, r.deliveries, r.points, r.latest_date, r.first_seen, r.last_seen]), [
    ['stand_hour', 'count', 2, 5, '2026-12-18', '2026-12-19T10:00:00.000Z', '2026-12-20T10:00:00.000Z'],
    ['mindful_minutes', null, 1, 1, '2026-12-17', '2026-12-19T10:00:00.000Z', '2026-12-19T10:00:00.000Z']
  ], 'newest sighting first; a delivery without units keeps the ones on file; a backfilled older date does not move latest_date back')
})

test('many names go a few to a statement, under the bind limit, and a name the parser now reads drops off the list', async () => {
  const db = freshDb()
  const d1 = d1Of(db)
  const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`metric_${String(i).padStart(2, '0')}`, { units: 'x', points: 1, latest: '2026-12-20' }]))
  const statements = ignoredMetricStatements(d1, many, '2026-12-20T10:00:00.000Z')
  assert.equal(statements.length, 3, '40 names at 15 a statement')
  await d1.batch(statements)
  // A row for a name the parser reads (as if recorded before a version that learned it).
  await d1.batch(ignoredMetricStatements(d1, { step_count: { units: 'count', points: 1, latest: '2026-12-20' } }, '2026-12-21T10:00:00.000Z'))
  const rows = await loadIgnoredMetrics(d1)
  assert.equal(rows.length, 40)
  assert.equal(rows.some(r => r.name === 'step_count'), false)
  assert.equal(ignoredMetricStatements(d1, {}, 'x').length, 0, 'nothing ignored, nothing written')
})
