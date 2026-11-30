// The owner's hand-written context as rows (migration 0026, audit #44 item 58): the dated events,
// the goal statements and the reading notes, read from the real schema in node:sqlite by the
// loaders the prompts and the labs endpoints use, and checked on the way in by the save schema.
// The content here is made up (tests/_fixtures/context.mjs); the owner's is in no file.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { d1Of, freshDb, insert } from './_fixtures/d1.mjs'
import { installAutoImports } from './_fixtures/nitro.mjs'
import { PROTOCOL, TODAY, seedFortnight } from './_fixtures/fortnight.mjs'
import { EVENTS, GOALS, READING_NOTES, READING_NOTE_ROWS } from './_fixtures/context.mjs'
import { CONTEXT_TABLES } from '../shared/utils/contextNotes.ts'
import { eventBands, eventContext, eventReadThrough, goalContext } from '../shared/utils/protocolEvents.ts'
import { zContextDelete, zContextSave } from '../shared/utils/schemas.ts'

await installAutoImports()
const { loadProtocolEvents, loadProtocolGoals, loadReadingNoteRows, loadReadingNotes } = await import('../server/utils/contextNotes.ts')
const { buildAskContext } = await import('../server/utils/askContext.ts')
const { AUDIT_KEYS } = await import('../server/utils/audit.ts')

/** The fixture as rows of the three tables. */
function seedContext(db) {
  for (const e of EVENTS) insert(db, 'protocol_events', { from_date: e.from, to_date: e.to ?? null, relevance_days: e.relevanceDays ?? null, label: e.label ?? null, note: e.note, created_at: 'x' })
  for (const g of GOALS) insert(db, 'protocol_goals', { from_date: g.from, note: g.note, created_at: 'x' })
  for (const r of READING_NOTE_ROWS) insert(db, 'reading_notes', { marker: r.marker, date: r.date, censored: r.censored, note: r.note, created_at: 'x' })
}
const withoutIds = rows => rows.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'id')))

test('what was written is what the prompts are handed: the rows read back in the shapes they were', async () => {
  const db = freshDb()
  seedContext(db)
  const d1 = d1Of(db)
  assert.deepEqual(withoutIds(await loadProtocolEvents(d1)), EVENTS, 'a blank last day, window or label is absent, not null')
  assert.deepEqual(withoutIds(await loadProtocolGoals(d1)), GOALS)
  assert.deepEqual(await loadReadingNotes(d1), READING_NOTES)
  const rows = await loadReadingNoteRows(d1)
  assert.ok(rows.every(r => Number.isInteger(r.id) && r.marker && r.date), 'each with the id the page edits it by')
  // And the builders read them exactly as they read the constants they replace.
  const events = await loadProtocolEvents(d1)
  assert.match(eventContext('2026-09-06', events), /Long-weekend travel/)
  assert.equal(eventContext('2026-09-04', events), '')
  assert.deepEqual(eventBands(events), [{ from: '2026-09-05', to: '2026-09-07', label: 'Long-weekend travel' }])
  assert.match(goalContext('2026-11-01', await loadProtocolGoals(d1)), /^Current goals \(stated 2026-10-23\)/)
})

test('rows come back oldest first whatever order they were entered in', async () => {
  const db = freshDb()
  insert(db, 'protocol_goals', { from_date: '2027-01-05', note: 'the later statement', created_at: 'x' })
  insert(db, 'protocol_goals', { from_date: '2026-10-23', note: 'the earlier statement', created_at: 'x' })
  insert(db, 'protocol_events', { from_date: '2026-12-01', note: 'later', created_at: 'x' })
  insert(db, 'protocol_events', { from_date: '2026-03-01', note: 'earlier', created_at: 'x' })
  const d1 = d1Of(db)
  const goals = await loadProtocolGoals(d1)
  assert.deepEqual(goals.map(g => g.note), ['the earlier statement', 'the later statement'])
  // goalContext takes the LAST one stated by the day, so the order is what makes it right.
  assert.match(goalContext('2027-02-01', goals), /the later statement/)
  assert.match(goalContext('2026-12-31', goals), /the earlier statement/)
  assert.deepEqual((await loadProtocolEvents(d1)).map(e => e.note), ['earlier', 'later'])
})

test('a database without the tables has none on file; any other failure is a failure', async () => {
  const loaders = { loadProtocolEvents, loadProtocolGoals, loadReadingNoteRows, loadReadingNotes }
  const old = freshDb()
  for (const table of Object.values(CONTEXT_TABLES)) old.exec(`DROP TABLE ${table}`)
  assert.deepEqual(await loadProtocolEvents(d1Of(old)), [])
  assert.deepEqual(await loadProtocolGoals(d1Of(old)), [])
  assert.deepEqual(await loadReadingNotes(d1Of(old)), {}, 'before its migration, and in the demo sandbox')
  // A recap written during an outage must fail, not be stored without the note that explains its week.
  for (const [name, load] of Object.entries(loaders)) {
    const d1 = d1Of(freshDb())
    d1.fail(/FROM (protocol_events|protocol_goals|reading_notes)/)
    await assert.rejects(() => load(d1), /Network connection lost/, name)
  }
})

test('the ask sheet reads the dated notes in force and daggers a noted reading', async () => {
  const db = freshDb()
  seedFortnight(db)
  const d1 = d1Of(db)
  const bare = await buildAskContext(d1, TODAY, PROTOCOL)
  assert.doesNotMatch(bare, /Dated notes/, 'nothing on file: no block, and no owner\'s note out of the code')
  assert.doesNotMatch(bare, /\d†|\n† /, 'no reading is daggered and no note is listed')

  // A trip that ended a week before "today", an old one long aged out, and a note on the day's hematocrit.
  insert(db, 'protocol_events', { from_date: '2026-11-07', to_date: '2026-11-09', label: 'Conference', note: 'Three days at a conference: little sleep, no training.', created_at: 'x' })
  insert(db, 'protocol_events', { from_date: '2026-03-01', note: 'A cold in the spring.', created_at: 'x' })
  insert(db, 'reading_notes', { marker: 'hematocrit', date: '2026-11-12', censored: 0, note: 'Drawn after a long sauna: read it as a little concentrated.', created_at: 'x' })
  const sheet = await buildAskContext(d1, TODAY, PROTOCOL)
  const dated = sheet.split('\n\n').find(s => s.startsWith('Dated notes'))
  assert.match(dated, /\n- Three days at a conference/)
  assert.doesNotMatch(dated, /A cold in the spring/, 'past its window: no longer explained')
  const labs = sheet.split('\n\n').find(s => s.startsWith('Lab draws'))
  assert.match(labs, /2026-11-12 \(fasting\): hematocrit 49\.5†, estradiol 31/)
  assert.match(labs, /† hematocrit on 2026-11-12: Drawn after a long sauna/)
})

test('an event is read from its first day through its window, and the page can say until when', () => {
  assert.equal(eventReadThrough({ from: '2026-09-05', to: '2026-09-07' }), '2026-09-28', 'three weeks past the last day by default')
  assert.equal(eventReadThrough({ from: '2026-09-09', relevanceDays: 3 }), '2026-09-12')
  assert.equal(eventReadThrough({ from: '2026-09-09', relevanceDays: 0 }), '2026-09-09', 'the day itself only')
  // The same day eventContext stops reading it.
  for (const e of EVENTS) {
    const last = eventReadThrough(e)
    assert.notEqual(eventContext(last, [e]), '', `${e.from}: still read on ${last}`)
    const next = new Date(Date.parse(`${last}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
    assert.equal(eventContext(next, [e]), '', `${e.from}: gone the day after`)
  }
})

test('what the page may save: each kind in its own shape, and nothing half-formed', () => {
  const ok = input => zContextSave.safeParse(input)
  const event = ok({ kind: 'event', from: '2026-11-07', to: '', label: '  ', relevanceDays: null, note: '  A trip.  ' })
  assert.equal(event.success, true)
  assert.deepEqual(event.data, { kind: 'event', from: '2026-11-07', to: null, label: null, relevanceDays: null, note: 'A trip.' }, 'blanks are stored as nothing')
  assert.equal(ok({ kind: 'event', from: '2026-11-07', to: '2026-11-09', label: 'Conference', relevanceDays: 30, note: 'x' }).success, true)
  assert.equal(ok({ kind: 'event', from: '2026-11-07', to: '2026-11-06', note: 'x' }).success, false, 'ends before it begins')
  assert.equal(ok({ kind: 'event', from: '2026-11-07', relevanceDays: -1, note: 'x' }).success, false)
  assert.equal(ok({ kind: 'event', from: 'yesterday', note: 'x' }).success, false)
  assert.equal(ok({ kind: 'event', from: '2026-11-07', note: '   ' }).success, false, 'a note is the point')
  assert.equal(ok({ kind: 'event', from: '2026-11-07', label: 'x'.repeat(41), note: 'x' }).success, false, 'a band label is a few words')
  assert.equal(ok({ kind: 'goal', id: 3, from: '2026-10-23', note: 'x'.repeat(2500) }).success, true, 'the long ones fit')
  assert.equal(ok({ kind: 'goal', from: '2026-10-23', note: 'x'.repeat(6001) }).success, false)
  const reading = ok({ kind: 'reading', marker: 'testosterone_total', date: '2026-09-09', note: 'At the ceiling.' })
  assert.deepEqual(reading.data, { kind: 'reading', marker: 'testosterone_total', date: '2026-09-09', censored: false, note: 'At the ceiling.' })
  assert.equal(ok({ kind: 'reading', marker: 'Total T', date: '2026-09-09', note: 'x' }).success, false, 'a marker is its key')
  assert.equal(ok({ kind: 'note', from: '2026-09-09', note: 'x' }).success, false, 'no fourth kind')
  assert.equal(zContextDelete.safeParse({ kind: 'reading', id: 4 }).success, true)
  assert.equal(zContextDelete.safeParse({ kind: 'reading', id: 0 }).success, false)
})

test('one note per reading, and each of the three tables is in the change history', () => {
  const db = freshDb()
  insert(db, 'reading_notes', { marker: 'ferritin', date: '2031-01-01', censored: 0, note: 'first', created_at: 'x' })
  assert.throws(() => insert(db, 'reading_notes', { marker: 'ferritin', date: '2031-01-01', censored: 1, note: 'second', created_at: 'x' }), /UNIQUE/)
  insert(db, 'reading_notes', { marker: 'ferritin', date: '2031-02-01', censored: 0, note: 'another draw', created_at: 'x' })
  insert(db, 'reading_notes', { marker: 'hdl', date: '2031-01-01', censored: 0, note: 'another marker', created_at: 'x' })
  // Tracked by the change history, each by its id, so a delete or an overwrite can be put back.
  for (const table of Object.values(CONTEXT_TABLES)) assert.equal(AUDIT_KEYS[table], 'id', table)
})

test('the three endpoints are the owner\'s alone, and a history entry never carries the prose', () => {
  for (const name of ['list.get', 'save.post', 'delete.post']) {
    const source = readFileSync(new URL(`../server/api/context/${name}.ts`, import.meta.url), 'utf8')
    assert.match(source, /^\s*requireOwner\(event\)/m, `${name}: owner only`)
    assert.doesNotMatch(source, /requireWriteAccess|requireLabsAuth/, `${name}: not the demo, not a guest`)
  }
  const save = readFileSync(new URL('../server/api/context/save.post.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(save, /summary = [^\n]*input\.note/)
})
