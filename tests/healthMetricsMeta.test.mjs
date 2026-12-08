// The health-metric registry the trends page draws from (app/data/health-metrics.ts) against the
// columns the server keeps (server/utils/db.ts), and the day's HRV as the journal's readers see
// it: Whoop's when it has one for the date, else the journal row's own (PREFERRED_HRV_SQL).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { HEALTH_METRICS_META, HEALTH_METRIC_GROUPS } from '../app/data/health-metrics.ts'
import { HEALTH_EXTRA_FIELDS, HEALTH_METRIC_FIELDS, PREFERRED_HRV_SQL, parseHealthMetricsRow, parseJournalRow } from '../server/utils/db.ts'

const schema = readFileSync(new URL('../server/database/schema.sql', import.meta.url), 'utf8')

test('every metric is in exactly one group of the picker, and every grouped key is a metric', () => {
  const grouped = HEALTH_METRIC_GROUPS.flatMap(g => g.keys)
  assert.deepEqual([...grouped].sort(), Object.keys(HEALTH_METRICS_META).sort())
  assert.equal(new Set(grouped).size, grouped.length, 'no key listed twice')
})

test('every metric on the page is a column the server writes and reads back, migration 0027\'s included', () => {
  const db = new DatabaseSync(':memory:')
  db.exec(schema)
  const columns = new Set(db.prepare('PRAGMA table_info(health_metrics)').all().map(c => c.name))
  for (const key of Object.keys(HEALTH_METRICS_META)) {
    assert.ok(columns.has(key), `${key} is a health_metrics column`)
    assert.ok(HEALTH_METRIC_FIELDS.includes(key), `${key} is a field the upsert writes`)
  }
  for (const field of HEALTH_EXTRA_FIELDS) {
    assert.ok(columns.has(field), `${field} is a health_metrics column`)
    assert.ok(HEALTH_METRICS_META[field], `${field} has a label and a description`)
  }
  // The row mapper hands every one of them back, null where the row has none.
  const row = parseHealthMetricsRow({ date: '2026-12-07', whoop_hrv_ms: 61.3, sleep_debt_min: 30 })
  assert.equal(row.whoop_hrv_ms, 61.3)
  assert.equal(row.sleep_debt_min, 30)
  for (const field of HEALTH_EXTRA_FIELDS) assert.ok(field in row, `${field} is on the parsed row`)
  assert.equal(row.whoop_steps, null)
})

test('the day\'s HRV is Whoop\'s when it has one, else the journal row\'s own', () => {
  const db = new DatabaseSync(':memory:')
  db.exec(schema)
  const journal = db.prepare('INSERT INTO journal_entries (date, hrv) VALUES (?1, ?2)')
  journal.run('2026-12-05', 41) // Apple only
  journal.run('2026-12-06', 38) // both: Whoop wins
  journal.run('2026-12-07', null) // Whoop only
  journal.run('2026-12-08', null) // neither
  const health = db.prepare('INSERT INTO health_metrics (date, whoop_hrv_ms, recovery_score) VALUES (?1, ?2, ?3)')
  health.run('2026-12-06', 61.6, 70)
  health.run('2026-12-07', 58.2, 64)
  health.run('2026-12-08', null, 50) // a metrics row with no Whoop HRV on it

  // Beside a SELECT * (the journal list), and named `hrv` in a query that lists its columns.
  const listed = db.prepare(`SELECT *, ${PREFERRED_HRV_SQL} AS preferred_hrv FROM journal_entries ORDER BY date ASC`).all().map(r => parseJournalRow({ ...r }))
  assert.deepEqual(listed.map(e => [e.date, e.hrv]), [['2026-12-05', 41], ['2026-12-06', 62], ['2026-12-07', 58], ['2026-12-08', null]])
  const named = db.prepare(`SELECT date, ${PREFERRED_HRV_SQL} AS hrv FROM journal_entries WHERE date >= ?1 ORDER BY date ASC`).all('2026-12-06')
  assert.deepEqual(named.map(r => r.hrv), [62, 58, null])
  // The stored journal value is untouched: a raw read (the save's merge, the audit) still sees Apple's.
  assert.equal(parseJournalRow({ ...db.prepare('SELECT * FROM journal_entries WHERE date = ?1').get('2026-12-06') }).hrv, 38)
})
