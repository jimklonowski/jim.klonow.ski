// One lab reading corrected by hand, and what an upload would replace (audit #44 item 76):
// shared/utils/labCorrection.ts, shared/utils/uploadReplace.ts, and POST /api/labs/correct run
// against the real schema in node:sqlite. Every figure here is made up.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { correctReading, correctionSummary, parseFigure } from '../shared/utils/labCorrection.ts'
import { flatFigures, removeFigureAt, replacePreview, replaceSummary, setFigureAt } from '../shared/utils/uploadReplace.ts'
import { readingProvenanceText, sanitizeReadings } from '../shared/utils/labReadings.ts'
import { restoreUpsertSql } from '../shared/utils/auditRestore.ts'
import { zLabsCorrect } from '../shared/utils/schemas.ts'
import { d1Of, freshDb, insert, rowsOf } from './_fixtures/d1.mjs'
import { installAutoImports } from './_fixtures/nitro.mjs'

// ── the correction itself ────────────────────────────────────────────────────

const DRAW = {
  markers: { ferritin: 35, testosterone_total: 1500, tsh: 2.1 },
  readings: {
    ferritin: { lab: 'Quest', unit: 'ng/mL', ref_low: 38, ref_high: 380, source: 'Panel-2026-03-02.pdf' },
    testosterone_total: { qualifier: '>', lab: 'CHW', assay: 'immunoassay', source: 'Panel-2026-03-02.pdf' }
  }
}

test('a corrected figure replaces the stored one, keeps what the report printed, and is marked by hand', () => {
  const out = correctReading(DRAW, { key: 'ferritin', value: 53 })
  assert.equal(out.status, 'changed')
  assert.deepEqual(out.markers, { ferritin: 53, testosterone_total: 1500, tsh: 2.1 })
  assert.deepEqual(out.readings.ferritin, { lab: 'Quest', unit: 'ng/mL', ref_low: 38, ref_high: 380, source: 'Panel-2026-03-02.pdf', by_hand: true })
  assert.deepEqual(out.readings.testosterone_total, DRAW.readings.testosterone_total, 'the other readings are untouched')
  assert.deepEqual([out.was, out.now], ['35', '53'])
  // The input is not modified: the endpoint logs it as the before-image.
  assert.equal(DRAW.markers.ferritin, 35)
  assert.equal(DRAW.readings.ferritin.by_hand, undefined)
})

test('the bound is its own part of a reading: kept when not mentioned, set or cleared when it is', () => {
  const kept = correctReading(DRAW, { key: 'testosterone_total', value: 1400 })
  assert.equal(kept.readings.testosterone_total.qualifier, '>', 'absent = leave the bound as it is')
  assert.deepEqual([kept.was, kept.now], ['>1500', '>1400'])
  const cleared = correctReading(DRAW, { key: 'testosterone_total', value: 1500, qualifier: null })
  assert.equal(cleared.status, 'changed', 'the same number as a measurement is a correction')
  assert.equal('qualifier' in cleared.readings.testosterone_total, false)
  assert.deepEqual([cleared.was, cleared.now], ['>1500', '1500'])
  const set = correctReading(DRAW, { key: 'tsh', value: 0.01, qualifier: '<' })
  assert.deepEqual(set.readings.tsh, { qualifier: '<', by_hand: true }, 'a reading saved before provenance existed gains only what was typed')
  assert.equal(set.now, '<0.01')
})

test('nothing to change is not a write; a reading that is not there is not created', () => {
  assert.deepEqual(correctReading(DRAW, { key: 'ferritin', value: 35 }), { status: 'unchanged' })
  assert.deepEqual(correctReading(DRAW, { key: 'testosterone_total', value: 1500, qualifier: '>' }), { status: 'unchanged' })
  assert.deepEqual(correctReading(DRAW, { key: 'ldl', value: 90 }), { status: 'missing' })
  assert.deepEqual(correctReading(DRAW, { key: 'ldl', value: null }), { status: 'missing' })
  assert.deepEqual(correctReading({ markers: { ldl: null }, readings: {} }, { key: 'ldl', value: 90 }), { status: 'missing' })
  for (const key of ['__proto__', 'constructor', 'toString']) assert.deepEqual(correctReading(DRAW, { key, value: 1 }), { status: 'missing' }, key)
})

test('removing a reading takes its figure and its provenance, and nothing else', () => {
  const out = correctReading(DRAW, { key: 'testosterone_total', value: null })
  assert.equal(out.status, 'changed')
  assert.deepEqual(out.markers, { ferritin: 35, tsh: 2.1 })
  assert.deepEqual(Object.keys(out.readings), ['ferritin'])
  assert.deepEqual([out.was, out.now], ['>1500', null])
  assert.equal(correctionSummary('Total Testosterone', '2026-03-02', out), 'Total Testosterone 2026-03-02: >1500 removed')
  assert.equal(correctionSummary('Ferritin', '2026-03-02', { was: '35', now: '53' }), 'Ferritin 2026-03-02: 35 → 53')
})

test('a typed figure is a plain number or it is nothing', () => {
  assert.deepEqual(['53', ' 4.8 ', '.5', '0', '-1.2', '1,250', '12,345.6', 7].map(parseFigure), [53, 4.8, 0.5, 0, -1.2, 1250, 12345.6, 7])
  for (const no of ['', '  ', '<10', '>1500', '53 ng/mL', '1e3', '4,8', '1,25', '12-14', 'abc', null, undefined, Number.NaN, Infinity]) assert.equal(parseFigure(no), null, JSON.stringify(no))
})

test('the by-hand mark survives a save only as `true`, and shows in the reading\'s provenance line', () => {
  const kept = sanitizeReadings({ ferritin: { lab: 'Quest', by_hand: true }, tsh: { by_hand: 'yes', lab: 'Quest' }, ldl: { by_hand: true } }, new Set(['ferritin', 'tsh', 'ldl']), [])
  assert.deepEqual(kept, { ferritin: { lab: 'Quest', by_hand: true }, tsh: { lab: 'Quest' }, ldl: { by_hand: true } })
  assert.equal(readingProvenanceText({ lab: 'Quest', by_hand: true }), 'Quest · figure corrected by hand')
  assert.equal(readingProvenanceText({ lab: 'Quest' }), 'Quest')
})

test('the request: a date, a marker key, a finite figure or null, a bound or none', () => {
  const ok = body => zLabsCorrect.safeParse(body).success
  assert.ok(ok({ date: '2026-03-02', key: 'ferritin', value: 53 }))
  assert.ok(ok({ date: '2026-03-02', key: 'ferritin', value: null }))
  assert.ok(ok({ date: '2026-03-02', key: 'ferritin', value: 0.01, qualifier: '<' }))
  assert.ok(ok({ date: '2026-03-02', key: 'ferritin', value: 53, qualifier: null }))
  for (const bad of [
    { date: '03/02/2026', key: 'ferritin', value: 53 },
    { date: '2026-03-02', key: '', value: 53 },
    { date: '2026-03-02', key: 'ferritin' },
    { date: '2026-03-02', key: 'ferritin', value: '53' },
    { date: '2026-03-02', key: 'ferritin', value: Number.NaN },
    { date: '2026-03-02', key: 'ferritin', value: Infinity },
    { date: '2026-03-02', key: 'ferritin', value: 53, qualifier: '=' }
  ]) assert.ok(!ok(bad), JSON.stringify(bad))
})

// ── what an upload would replace ─────────────────────────────────────────────

test('a second PDF for a date: what changes, what is the same, what is new, what it lacks', () => {
  const onFile = { ferritin: 35, tsh: 2.1, ldl: 110, hdl: 48, psa: null }
  const incoming = { ferritin: 53, tsh: 2.1, igf_1: 210, psa: 0.8 }
  const p = replacePreview(onFile, incoming)
  assert.deepEqual(p.changed, [{ key: 'ferritin', was: 35, becomes: 53, wasText: '35', becomesText: '53', wasByHand: false }])
  assert.deepEqual(p.same, ['tsh'])
  assert.deepEqual(p.added, ['igf_1', 'psa'], 'a null on file is no reading: the figure is new')
  assert.deepEqual(p.absent, ['ldl', 'hdl'])
  assert.equal(replaceSummary(p, 'draw'), '1 reading will be replaced · 1 the same as on file · 2 new · 2 on file are not in this PDF and stay')
  assert.equal(replaceSummary(p, 'scan'), '1 figure will be replaced · 1 the same as on file · 2 new · 2 on file are not in this report and will be dropped')
  assert.equal(replaceSummary(replacePreview({ a: 1 }, { a: 1 }), 'draw'), '1 the same as on file')
  assert.equal(replaceSummary(replacePreview({ a: 1, b: 2 }, { a: 3 }), 'draw'), '1 reading will be replaced · 1 on file is not in this PDF and stays')
  assert.equal(replaceSummary(replacePreview({ a: 1, b: 2 }, { a: 3 }), 'scan'), '1 figure will be replaced · 1 on file is not in this report and will be dropped')
  assert.equal(replaceSummary(replacePreview({}, {}), 'draw'), '')
})

test('a bound is part of the figure, and a hand correction about to be overwritten is named', () => {
  const p = replacePreview(
    { testosterone_total: 1500, ferritin: 53, tsh: 2.1 },
    { testosterone_total: 1500, ferritin: 35, tsh: 2.1 },
    { testosterone_total: { qualifier: '>' }, ferritin: { by_hand: true }, tsh: { lab: 'Quest' } },
    { tsh: { lab: 'Labcorp' } }
  )
  assert.deepEqual(p.changed, [
    { key: 'testosterone_total', was: 1500, becomes: 1500, wasText: '>1500', becomesText: '1500', wasByHand: false },
    { key: 'ferritin', was: 53, becomes: 35, wasText: '53', becomesText: '35', wasByHand: true }
  ])
  assert.deepEqual(p.same, ['tsh'], 'the lab named beside a figure is not the figure')
  // Inherited names are not figures on either side.
  assert.deepEqual(replacePreview({}, { toString: 1 }).added, ['toString'])
  assert.deepEqual(replacePreview({ constructor: 1 }, { constructor: 1 }).same, ['constructor'])
})

test('a scan compares as one flat map of its figures, and one figure is written or removed by path', () => {
  const scan = { date: '2026-06-01', weight_lbs: 180, total: { body_fat_pct: 20.2, lean_mass_lbs: 140 }, regions: { arms: { fat_lbs: 4.1 } }, ag_ratio: 1.1, vat: null, sources: ['x.pdf'], ai_summary: 'prose' }
  const GROUPS = ['weight_lbs', 'total', 'regions', 'vat', 'ag_ratio', 'bone_density', 'symmetry']
  assert.deepEqual(flatFigures(scan, GROUPS), { 'weight_lbs': 180, 'total.body_fat_pct': 20.2, 'total.lean_mass_lbs': 140, 'regions.arms.fat_lbs': 4.1, 'ag_ratio': 1.1 })
  assert.deepEqual(flatFigures(null, GROUPS), {})
  const copy = structuredClone(scan)
  setFigureAt(copy, 'total.body_fat_pct', 19.9)
  setFigureAt(copy, 'bone_density.t_score', -0.4)
  setFigureAt(copy, 'vat.volume_in3', 30)
  setFigureAt(copy, 'weight_lbs', 181)
  assert.equal(copy.total.body_fat_pct, 19.9)
  assert.deepEqual(copy.bone_density, { t_score: -0.4 }, 'a block the report did not have is made')
  assert.deepEqual(copy.vat, { volume_in3: 30 }, 'and a null one replaced')
  assert.equal(copy.weight_lbs, 181)
  removeFigureAt(copy, 'regions.arms.fat_lbs')
  removeFigureAt(copy, 'symmetry.left_arm_lean')
  assert.deepEqual(copy.regions, { arms: {} })
  setFigureAt(copy, '__proto__.polluted', 1)
  setFigureAt(copy, 'total.__proto__', 1)
  assert.equal({}.polluted, undefined)
  const diff = replacePreview(flatFigures(scan, GROUPS), flatFigures(copy, GROUPS))
  assert.deepEqual(diff.changed.map(c => c.key), ['weight_lbs', 'total.body_fat_pct'])
  assert.deepEqual(diff.absent, ['regions.arms.fat_lbs'])
})

// ── the endpoint, on the real schema ─────────────────────────────────────────

globalThis.defineEventHandler = fn => fn
globalThis.getDb = event => event.db
globalThis.requireUploadPin = async (event) => {
  event.asked.push('pin')
  if (!event.pin) throw globalThis.createError({ statusCode: 403, message: 'Upload PIN required' })
}
globalThis.readValidatedJson = async (event, schema) => {
  event.asked.push('body')
  const parsed = schema.safeParse(event.body)
  if (!parsed.success) throw globalThis.createError({ statusCode: 400, message: 'Invalid body' })
  return parsed.data
}
await installAutoImports()
const correct = (await import('../server/api/labs/correct.post.ts')).default

function seeded() {
  const db = freshDb()
  insert(db, 'labs_entries', {
    date: '2026-03-02', fasting: 1, sources: ['Panel-2026-03-02.pdf'],
    markers: DRAW.markers, qualitative: [], readings: DRAW.readings,
    ai_summary: 'Ferritin sits at 35.', ai_summary_model: 'a-model', ai_summary_prompt_hash: 'abc', ai_summary_at: '2026-03-03T00:00:00Z'
  })
  insert(db, 'labs_entries', { date: '2026-01-05', fasting: 0, sources: [], markers: { ferritin: 60 }, qualitative: [] })
  return db
}
const call = (db, body, { role = 'owner', pin = true } = {}) => {
  const event = { db: d1Of(db), body, pin, asked: [], context: { auth: role ? { role } : null } }
  return correct(event).then(result => ({ result, event }), error => ({ error, event }))
}
const rowOf = (db, date) => {
  const [row] = rowsOf(db, 'SELECT * FROM labs_entries WHERE date = ?', date)
  return { ...row, markers: JSON.parse(row.markers), readings: row.readings ? JSON.parse(row.readings) : null }
}

test('correct: the figure changes, the summary that described it goes, and the before-image is logged with it', async () => {
  const db = seeded()
  const { result } = await call(db, { date: '2026-03-02', key: 'ferritin', value: 53 })
  assert.deepEqual(result, { ok: true, changed: true, date: '2026-03-02', key: 'ferritin', was: '35', now: '53', summary: 'Ferritin 2026-03-02: 35 → 53', summaryCleared: true })
  const row = rowOf(db, '2026-03-02')
  assert.deepEqual(row.markers, { ferritin: 53, testosterone_total: 1500, tsh: 2.1 })
  assert.equal(row.readings.ferritin.by_hand, true)
  assert.equal(row.readings.ferritin.source, 'Panel-2026-03-02.pdf')
  assert.deepEqual([row.ai_summary, row.ai_summary_model, row.ai_summary_prompt_hash, row.ai_summary_at], [null, null, null, null])
  assert.deepEqual([row.fasting, row.sources], [1, '["Panel-2026-03-02.pdf"]'], 'nothing else on the draw moves')
  assert.deepEqual(rowOf(db, '2026-01-05').markers, { ferritin: 60 }, 'nor any other draw')

  const log = rowsOf(db, 'SELECT * FROM audit_log')
  assert.equal(log.length, 1)
  assert.deepEqual([log[0].action, log[0].table_name, log[0].row_key, log[0].summary], ['update', 'labs_entries', '2026-03-02', 'Ferritin 2026-03-02: 35 → 53'])
  const before = JSON.parse(log[0].before)
  assert.deepEqual(before._columns, ['markers', 'readings', 'ai_summary', 'ai_summary_model', 'ai_summary_prompt_hash', 'ai_summary_at'])
  assert.deepEqual(JSON.parse(before.markers), DRAW.markers)
  assert.equal(before.ai_summary, 'Ferritin sits at 35.')
  assert.equal('fasting' in before, false, 'the image holds only what the write touched')

  // Undo, as /tools/data restores a scoped image: those columns and the key, nothing else.
  db.prepare('UPDATE labs_entries SET fasting = 0 WHERE date = ?').run('2026-03-02')
  const cols = Object.keys(before).filter(c => c !== '_columns')
  db.prepare(restoreUpsertSql('labs_entries', 'date', cols)).run(...cols.map(c => before[c] ?? null))
  const back = rowOf(db, '2026-03-02')
  assert.deepEqual(back.markers, DRAW.markers)
  assert.deepEqual(back.readings, DRAW.readings)
  assert.equal(back.ai_summary, 'Ferritin sits at 35.')
  assert.equal(back.fasting, 0, 'a change made since, to another column, is left alone')
})

test('correct: a removal, a draw with no provenance, and a draw with no summary to clear', async () => {
  const db = seeded()
  const removed = await call(db, { date: '2026-03-02', key: 'testosterone_total', value: null })
  assert.equal(removed.result.summary, 'Testosterone (Total) 2026-03-02: >1500 removed')
  assert.deepEqual(Object.keys(rowOf(db, '2026-03-02').markers), ['ferritin', 'tsh'])
  assert.deepEqual(Object.keys(rowOf(db, '2026-03-02').readings), ['ferritin'])
  const old = await call(db, { date: '2026-01-05', key: 'ferritin', value: 61, qualifier: null })
  assert.deepEqual([old.result.changed, old.result.summaryCleared], [true, false])
  assert.deepEqual(rowOf(db, '2026-01-05').readings, { ferritin: { by_hand: true } })
  const gone = await call(db, { date: '2026-01-05', key: 'ferritin', value: null })
  assert.equal(gone.result.changed, true)
  assert.deepEqual([rowOf(db, '2026-01-05').markers, rowOf(db, '2026-01-05').readings], [{}, null], 'an emptied provenance map is stored as NULL, like a save')
  assert.equal(rowsOf(db, 'SELECT id FROM audit_log').length, 3)
})

test('correct: nothing to change writes nothing — no log entry, and the summary stays', async () => {
  const db = seeded()
  const { result, event } = await call(db, { date: '2026-03-02', key: 'ferritin', value: 35 })
  assert.deepEqual(result, { ok: true, changed: false, date: '2026-03-02', key: 'ferritin' })
  assert.equal(rowOf(db, '2026-03-02').ai_summary, 'Ferritin sits at 35.')
  assert.equal(rowsOf(db, 'SELECT id FROM audit_log').length, 0)
  assert.ok(event.db.ran.every(sql => /^\s*SELECT/i.test(sql)))
})

test('correct: refused before anything is read — not the owner, no PIN, a bad body, a marker the site does not store', async () => {
  const db = seeded()
  const body = { date: '2026-03-02', key: 'ferritin', value: 53 }
  for (const role of ['friend', 'doctor', 'demo', null]) {
    const { error, event } = await call(db, body, { role })
    assert.ok([401, 403].includes(error?.statusCode), `${role}: ${error?.statusCode}`)
    assert.deepEqual([event.asked, event.db.ran], [[], []], `${role}: stopped at the owner check`)
  }
  const noPin = await call(db, body, { pin: false })
  assert.equal(noPin.error.statusCode, 403)
  assert.match(noPin.error.message, /upload pin/i, 'the page tells a PIN refusal from the owner check by this')
  assert.deepEqual([noPin.event.asked, noPin.event.db.ran], [['pin'], []])
  assert.equal((await call(db, { ...body, value: '53' })).error.statusCode, 400)
  // A derived marker is computed at read time and never stored; an unknown key is nothing.
  for (const key of ['homa_ir', 'not_a_marker', '__proto__']) {
    const { error, event } = await call(db, { ...body, key })
    assert.equal(error.statusCode, 400, key)
    assert.deepEqual(event.db.ran, [], key)
  }
  assert.equal((await call(db, { ...body, date: '2026-03-03' })).error.statusCode, 404)
  assert.equal((await call(db, { ...body, key: 'ldl' })).error.statusCode, 404)
  assert.deepEqual(rowOf(db, '2026-03-02').markers, DRAW.markers)
  assert.equal(rowsOf(db, 'SELECT id FROM audit_log').length, 0)
})

test('correct: the figure and its log entry land together — a failed log entry leaves the figure as it was', async () => {
  const db = seeded()
  const event = { db: d1Of(db), body: { date: '2026-03-02', key: 'ferritin', value: 53 }, pin: true, asked: [], context: { auth: { role: 'owner' } } }
  event.db.fail(/INSERT INTO audit_log/)
  await assert.rejects(correct(event), /Network connection lost/)
  assert.deepEqual(rowOf(db, '2026-03-02').markers, DRAW.markers)
  assert.equal(rowOf(db, '2026-03-02').ai_summary, 'Ferritin sits at 35.')
})
