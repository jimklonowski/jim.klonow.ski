// Starting something that was ON HAND, and the weekday chips of the form that does it.
//
// "Change from a date" on an on-hand row wrote the dated version and left the item's on_hand flag,
// so the row stayed under ON HAND · NOT TAKING however the date was set — and the placeholder
// version that held the dose on hand was closed the day before, as if it had been taken until
// then. The endpoint runs here against the real schema in node:sqlite. Every figure is made up.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { protocolFromRows } from '../shared/utils/protocolStore.ts'
import { d1Of, freshDb, insert, rowsOf } from './_fixtures/d1.mjs'
import { installAutoImports } from './_fixtures/nitro.mjs'

const root = new URL('../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8').replace(/\r\n/g, '\n')

globalThis.defineEventHandler = fn => fn
globalThis.getDb = event => event.db
globalThis.readValidatedJson = async (event, schema) => {
  const parsed = schema.safeParse(event.body)
  if (!parsed.success) throw globalThis.createError({ statusCode: 400, message: 'Invalid body' })
  return parsed.data
}
await installAutoImports()
const { restoreAudit } = await import('../server/utils/audit.ts')
const save = (await import(new URL('server/api/journal/protocol/version.post.ts', root))).default
const call = (db, body, role = 'owner') => {
  const event = { db: d1Of(db), body, context: { auth: role ? { role } : null } }
  return save(event).then(result => ({ result }), error => ({ error }))
}

const NOW = '2026-10-01T00:00:00Z'
const DAILY = [0, 1, 2, 3, 4, 5, 6]
const NO_PHOTOS = { head: async () => null }

/** One standing supplement, on hand, with the open undated version that holds its dose. */
function onHand(over = {}) {
  const db = freshDb()
  insert(db, 'protocol_items', { id: 5, name: 'Capsule X', kind: 'standing', category: 'supplement', on_hand: 1, notes: 'on the shelf', created_at: NOW, ...over })
  insert(db, 'protocol_versions', { id: 20, item_id: 5, dose_label: '2 capsules', weekdays: DAILY, created_at: NOW })
  return db
}

const versions = db => rowsOf(db, 'SELECT id, from_date, to_date, dose_label FROM protocol_versions WHERE item_id = 5 ORDER BY id')
const flag = db => rowsOf(db, 'SELECT on_hand FROM protocol_items WHERE id = 5')[0].on_hand
const mapped = db => protocolFromRows(rowsOf(db, 'SELECT * FROM protocol_items'), rowsOf(db, 'SELECT * FROM protocol_versions'))

test('a dated version on an on-hand item starts it: the flag comes off and the placeholder becomes the run', async () => {
  const db = onHand()
  assert.equal(mapped(db).supplements[0].status, 'on_hand')

  const { result } = await call(db, { item_id: 5, from_date: '2026-09-07', dose_label: '3 capsules', weekdays: DAILY, note: 'with the course' })
  assert.deepEqual(result, { ok: true, id: 20, closed: [], started: true })
  assert.equal(flag(db), 0)
  // One version, not a closed placeholder and a new run: nothing before the start reads as taken.
  assert.deepEqual(versions(db), [{ id: 20, from_date: '2026-09-07', to_date: null, dose_label: '3 capsules' }])
  const row = mapped(db).supplements[0]
  assert.deepEqual([row.status, row.started, row.stopped, row.dose], ['active', '2026-09-07', null, '3 capsules'])

  // Both writes are in the history, the item's as its one column, so each can be put back.
  const log = rowsOf(db, 'SELECT id, action, table_name, row_key, before FROM audit_log ORDER BY id')
  assert.deepEqual(log.map(e => `${e.action} ${e.table_name} ${e.row_key}`), ['update protocol_items 5', 'update protocol_versions 20'])
  assert.deepEqual(JSON.parse(log[0].before), { id: 5, on_hand: 1, _columns: ['on_hand'] })
  await restoreAudit(d1Of(db), log[0].id, NO_PHOTOS)
  assert.equal(flag(db), 1)
  assert.equal(rowsOf(db, 'SELECT notes FROM protocol_items WHERE id = 5')[0].notes, 'on the shelf', 'only the flag went back')
})

test('with no first day it starts as long-standing, and with no placeholder the run is a new row', async () => {
  const db = onHand()
  const { result } = await call(db, { item_id: 5, dose_label: '2 capsules', weekdays: DAILY })
  assert.equal(result.started, true)
  assert.equal(flag(db), 0)
  assert.deepEqual(versions(db), [{ id: 20, from_date: null, to_date: null, dose_label: '2 capsules' }])

  const bare = freshDb()
  insert(bare, 'protocol_items', { id: 5, name: 'Capsule X', kind: 'standing', category: 'supplement', on_hand: 1, created_at: NOW })
  const made = (await call(bare, { item_id: 5, from_date: '2026-09-07', weekdays: DAILY })).result
  assert.equal(made.started, true)
  assert.equal(flag(bare), 0)
  assert.deepEqual(versions(bare), [{ id: made.id, from_date: '2026-09-07', to_date: null, dose_label: null }])
})

test('an earlier, ended run of the item is history: it stays, and a start that overlaps it changes nothing', async () => {
  const seeded = () => {
    const db = freshDb()
    insert(db, 'protocol_items', { id: 5, name: 'Capsule X', kind: 'standing', category: 'supplement', on_hand: 1, created_at: NOW })
    insert(db, 'protocol_versions', { id: 19, item_id: 5, from_date: '2026-01-01', to_date: '2026-03-31', dose_label: '1 capsule', weekdays: DAILY, created_at: NOW })
    return db
  }
  const db = seeded()
  const { result } = await call(db, { item_id: 5, from_date: '2026-09-07', dose_label: '2 capsules', weekdays: DAILY })
  assert.equal(result.started, true)
  assert.deepEqual(versions(db), [
    { id: 19, from_date: '2026-01-01', to_date: '2026-03-31', dose_label: '1 capsule' },
    { id: result.id, from_date: '2026-09-07', to_date: null, dose_label: '2 capsules' }
  ])

  const clash = seeded()
  const { error } = await call(clash, { item_id: 5, from_date: '2026-02-01', weekdays: DAILY })
  assert.equal(error.statusCode, 409)
  assert.equal(flag(clash), 1, 'a refused start leaves it on hand')
  assert.equal(versions(clash).length, 1)
})

test('editing the version of an on-hand item changes what is on hand, and starts nothing', async () => {
  const db = onHand()
  const { result } = await call(db, { id: 20, item_id: 5, dose_label: '4 capsules', weekdays: DAILY })
  assert.equal(result.started, false)
  assert.equal(flag(db), 1)
  assert.deepEqual(versions(db), [{ id: 20, from_date: null, to_date: null, dose_label: '4 capsules' }])
})

test('an item that is being taken still changes the old way: the running version closes the day before', async () => {
  const db = onHand({ on_hand: 0 })
  const { result } = await call(db, { item_id: 5, from_date: '2026-09-07', dose_label: '3 capsules', weekdays: DAILY })
  assert.equal(result.started, false)
  assert.deepEqual(result.closed, [20])
  assert.deepEqual(versions(db), [
    { id: 20, from_date: null, to_date: '2026-09-06', dose_label: '2 capsules' },
    { id: result.id, from_date: '2026-09-07', to_date: null, dose_label: '3 capsules' }
  ])
  assert.deepEqual(rowsOf(db, 'SELECT table_name FROM audit_log').map(e => e.table_name), ['protocol_versions', 'protocol_versions'])
})

test('a demo visitor can start one too, with nothing logged', async () => {
  const db = onHand()
  const { result } = await call(db, { item_id: 5, from_date: '2026-09-07', weekdays: DAILY }, 'demo')
  assert.equal(result.started, true)
  assert.equal(flag(db), 0)
  assert.equal(rowsOf(db, 'SELECT id FROM audit_log').length, 0)
})

// ── the page and the chips ───────────────────────────────────────────────────

test('an on-hand row offers "start", not "change", and the form says what starting does', () => {
  const page = read('app/pages/journal/protocol.vue')
  assert.match(page, /v-if="row\.item\.on_hand && row\.item\.kind !== 'as_needed'"[\s\S]{0,400}@click="openStart\(row\)"/)
  assert.match(page, /v-else-if="row\.item\.kind !== 'as_needed' && !row\.stopped"[\s\S]{0,400}@click="openChange\(row\)"/)
  assert.match(page, /start: `Start taking \$\{versionForm\.itemName\}`/)
  assert.match(page, /It leaves ON HAND · NOT TAKING and counts as taken from this day/)
})

test('a weekday chip that is on is a filled block and one that is off is struck through, wherever it is drawn', () => {
  const css = read('app/assets/css/main.css')
  const rule = sel => css.slice(css.indexOf(`  ${sel} {`), css.indexOf('}', css.indexOf(`  ${sel} {`)))
  assert.match(rule('.tui-day'), /text-decoration: line-through/)
  const on = rule('.tui-day[aria-pressed=\'true\']')
  assert.match(on, /background: var\(--color-accent\)/)
  assert.match(on, /color: var\(--color-bg\)/)
  assert.match(on, /text-decoration: none/)
  // Both places that draw the chips take the look from that rule and state it through aria-pressed.
  for (const path of ['app/components/WeekdayPicker.vue', 'app/components/journal/CycleForm.vue']) {
    const src = read(path)
    assert.match(src, /class="tui-day"\s+:aria-pressed="/, path)
    assert.ok(!/border-line-accent text-accent bg-inset/.test(src), `${path} carries no look of its own`)
  }
  // The shortcut beside the chips names what it does; the state is spelled out next to it.
  const picker = read('app/components/WeekdayPicker.vue')
  assert.match(picker, /model\.length === 7 \? 'clear' : 'every day'/)
  assert.match(picker, /data-weekday-summary/)
})
