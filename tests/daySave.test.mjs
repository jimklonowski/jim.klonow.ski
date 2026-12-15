// server/utils/daySave.ts — the day form's save merged against the row as the form read it.
// Jim, 2026-12-15: every save of a day said "HRV had been added while this page was open",
// because the form loads Whoop's HRV and the merge compared it with the row's stored (Apple)
// figure. The real schema in node:sqlite, the same read the journal list makes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { d1Of, freshDb, insert } from './_fixtures/d1.mjs'
import { installAutoImports } from './_fixtures/nitro.mjs'

await installAutoImports()
const { mergeDayAgainstRow } = await import('../server/utils/daySave.ts')

const DATE = '2026-12-14'
const day = (over = {}) => ({ weight_lbs: null, bp_systolic: null, bp_diastolic: null, rhr: null, hrv: null, sodas: [], water: [], food: {}, ...over })
/** The day as /api/journal/list hands it to the form. */
const loaded = async (d1) => {
  const row = await d1.prepare(`SELECT *, ${PREFERRED_HRV_SQL} AS preferred_hrv FROM journal_entries WHERE date = ?1`).bind(DATE).first()
  const { weight_lbs, bp_systolic, bp_diastolic, rhr, hrv, sodas, water, food } = parseJournalRow(row)
  return { weight_lbs, bp_systolic, bp_diastolic, rhr, hrv, sodas, water, food }
}

test('a Whoop night beside the journal\'s own HRV: saving the day untouched keeps both and says nothing', async () => {
  const db = freshDb()
  insert(db, 'journal_entries', { date: DATE, weight_lbs: 187, rhr: 55, hrv: 48 })
  insert(db, 'health_metrics', { date: DATE, whoop_hrv_ms: 61.7 })
  const d1 = d1Of(db)
  const base = await loaded(d1)
  assert.equal(base.hrv, 62, 'the form shows Whoop\'s figure')
  // Save after save, nothing typed: never a notice, and the row's 48 is what goes back.
  for (let n = 0; n < 3; n++) {
    const merged = await mergeDayAgainstRow(d1, DATE, { ...base }, base)
    assert.deepEqual(merged.kept, [])
    assert.equal(merged.fields.hrv, 48)
  }
  // A weight typed in the same save is the form's, as ever.
  const edited = await mergeDayAgainstRow(d1, DATE, { ...base, weight_lbs: 186.4 }, base)
  assert.equal(edited.fields.weight_lbs, 186.4)
  assert.deepEqual(edited.kept, [])
})

test('a row with no HRV of its own is not handed Whoop\'s', async () => {
  const db = freshDb()
  insert(db, 'journal_entries', { date: DATE, weight_lbs: 187 })
  insert(db, 'health_metrics', { date: DATE, whoop_hrv_ms: 61.7 })
  const d1 = d1Of(db)
  const base = await loaded(d1)
  const merged = await mergeDayAgainstRow(d1, DATE, { ...base }, base)
  assert.equal(merged.fields.hrv, null)
  assert.deepEqual(merged.kept, [])
})

test('what really did arrive while the page was open is still kept and named', async () => {
  const db = freshDb()
  insert(db, 'journal_entries', { date: DATE, rhr: 55 })
  const d1 = d1Of(db)
  const base = await loaded(d1)
  // The webhook lands a weight and an HRV; then Whoop's night syncs on top.
  db.prepare('UPDATE journal_entries SET weight_lbs = 186.2, hrv = 47 WHERE date = ?').run(DATE)
  const afterWebhook = await mergeDayAgainstRow(d1, DATE, { ...base }, base)
  assert.deepEqual(afterWebhook.kept, ['weight', 'HRV'])
  assert.equal(afterWebhook.fields.hrv, 47)
  insert(db, 'health_metrics', { date: DATE, whoop_hrv_ms: 63.2 })
  const afterWhoop = await mergeDayAgainstRow(d1, DATE, { ...base }, base)
  assert.deepEqual(afterWhoop.kept, ['weight', 'HRV'])
  assert.equal(afterWhoop.fields.hrv, 47, 'the row keeps Apple\'s; Whoop\'s stays in its own table')
})

test('a day with no row yet has nothing to merge against', async () => {
  assert.equal(await mergeDayAgainstRow(d1Of(freshDb()), DATE, day({ rhr: 55 }), day()), null)
})
