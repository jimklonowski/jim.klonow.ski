// Undo on a delete's toast, and "REMOVE MY FIGURES" for a meal (audit #44 item 77): what a
// delete endpoint answers with, that the answer really undoes the delete through restoreAudit,
// and that every delete the pages make is wired to it. The endpoints run against the real schema
// in node:sqlite. Every figure here is made up.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { UNDO_TOAST_MS, readUndoIds, restoreInOrder } from '../shared/utils/undo.ts'
import { MEAL_ESTIMATE_AI_UPSERT, MEAL_ESTIMATE_MANUAL_UPSERT } from '../shared/utils/mealEstimateSql.ts'
import { zMealRemove } from '../shared/utils/schemas.ts'
import { d1Of, freshDb, insert, rowsOf } from './_fixtures/d1.mjs'
import { installAutoImports } from './_fixtures/nitro.mjs'

const root = new URL('../', import.meta.url)

// ── the two pure pieces ──────────────────────────────────────────────────────

test('the entries to undo from are read off the answer, or there is no Undo', () => {
  assert.deepEqual(readUndoIds({ ok: true, undo: [41] }), [41])
  assert.deepEqual(readUndoIds({ ok: true, undo: [7, 5, 6] }), [7, 5, 6], 'the order is the server\'s: a parent before its children')
  for (const none of [undefined, null, 'ok', 7, [], { ok: true }, { undo: [] }, { undo: null }, { undo: '41' }, { undo: [41, '42'] }, { undo: [0] }, { undo: [-3] }, { undo: [1.5] }, { undo: [Number.NaN] }, { undo: Array.from({ length: 51 }, (_, i) => i + 1) }]) {
    assert.deepEqual(readUndoIds(none), [], JSON.stringify(none))
  }
  // Only the answer's own field: nothing inherited is an Undo.
  assert.deepEqual(readUndoIds(Object.create({ undo: [41] })), [])
  const ids = [41]
  assert.notEqual(readUndoIds({ undo: ids }), ids, 'a copy, so the toast\'s list cannot be changed under it')
  assert.ok(UNDO_TOAST_MS >= 8000, 'long enough to read the toast and reach the button')
})

test('entries go back one at a time, in order, and the first failure stops the rest', async () => {
  const done = []
  await restoreInOrder([3, 1, 2], async id => done.push(id))
  assert.deepEqual(done, [3, 1, 2])
  await restoreInOrder([], async () => assert.fail('nothing to restore'))
  const tried = []
  const err = await restoreInOrder([3, 1, 2], async (id) => {
    tried.push(id)
    if (id === 1) throw Object.assign(new Error('Can\'t restore: a row with the same key exists now'), { statusCode: 409 })
  }).then(() => null, e => e)
  assert.deepEqual(tried, [3, 1], 'what hangs off a failed entry is not attempted')
  assert.equal(err.statusCode, 409)
  assert.equal(err.restored, 1, 'how many went back before it, for the toast\'s wording')
  // Sequential, never in parallel: the second starts only when the first has finished.
  let running = 0
  await restoreInOrder([1, 2, 3], async () => {
    assert.equal(++running, 1)
    await new Promise(r => setTimeout(r, 2))
    running--
  })
})

// ── the endpoints, on the real schema ────────────────────────────────────────

globalThis.defineEventHandler = fn => fn
globalThis.getDb = event => event.db
globalThis.readValidatedJson = async (event, schema) => {
  const parsed = schema.safeParse(event.body)
  if (!parsed.success) throw globalThis.createError({ statusCode: 400, message: 'Invalid body' })
  return parsed.data
}
await installAutoImports()
const { restoreAudit, auditIdOf, undoIds } = await import('../server/utils/audit.ts')
const handler = async path => (await import(new URL(path, root))).default
const call = (fn, db, body, role = 'owner') => {
  const event = { db: d1Of(db), body, context: { auth: role ? { role } : null } }
  return fn(event).then(result => ({ result, event }), error => ({ error, event }))
}
const NO_PHOTOS = { head: async () => null }
const NOW = '2026-10-01T00:00:00Z'

test('the id of a log entry is read off its write, and only real ids are handed on', () => {
  assert.equal(auditIdOf({ meta: { last_row_id: 12 } }), 12)
  for (const none of [undefined, null, {}, { meta: {} }, { meta: { last_row_id: 0 } }, { meta: { last_row_id: '12' } }]) assert.equal(auditIdOf(none), null)
  assert.deepEqual(undoIds(4, null, 9, undefined), [4, 9])
  assert.deepEqual(undoIds(null), [])
})

test('a delete answers with the entry it wrote, and restoring that entry puts the row back', async () => {
  const db = freshDb()
  insert(db, 'vials', { id: 7, compound: 'hCG', vial_amount: 10000, vial_unit: 'iu', form: 'vial', quantity: 2, status: 'sealed', created_at: NOW })
  insert(db, 'vials', { id: 8, compound: 'HGH', vial_amount: 10, vial_unit: 'mg', form: 'vial', quantity: 1, status: 'sealed', created_at: NOW })
  const before = rowsOf(db, 'SELECT * FROM vials WHERE id = 7')[0]
  const { result } = await call(await handler('server/api/journal/vials/delete.post.ts'), db, { id: 7 })
  assert.equal(result.ok, true)
  assert.equal(result.undo.length, 1)
  const [entry] = rowsOf(db, 'SELECT id, action, table_name, row_key FROM audit_log')
  assert.deepEqual(result.undo, [entry.id], 'the id is the log entry\'s own')
  assert.deepEqual([entry.action, entry.table_name, entry.row_key], ['delete', 'vials', '7'])
  assert.deepEqual(rowsOf(db, 'SELECT id FROM vials'), [{ id: 8 }])

  await restoreAudit(d1Of(db), result.undo[0], NO_PHOTOS)
  assert.deepEqual(rowsOf(db, 'SELECT * FROM vials WHERE id = 7')[0], before, 'the row is back as it was, id and all')
  // Pressing Undo twice cannot restore twice.
  await assert.rejects(restoreAudit(d1Of(db), result.undo[0], NO_PHOTOS), /already restored/)
})

test('a demo visitor\'s delete is not logged, so it answers with nothing to undo from', async () => {
  const db = freshDb()
  insert(db, 'vials', { id: 7, compound: 'hCG', vial_amount: 10000, vial_unit: 'iu', form: 'vial', quantity: 2, status: 'sealed', created_at: NOW })
  const { result } = await call(await handler('server/api/journal/vials/delete.post.ts'), db, { id: 7 }, 'demo')
  assert.deepEqual(result, { ok: true, undo: [] })
  assert.equal(rowsOf(db, 'SELECT id FROM vials').length, 0)
  assert.equal(rowsOf(db, 'SELECT id FROM audit_log').length, 0)
})

test('a protocol item answers with itself first, then its versions — the only order they go back in', async () => {
  const seeded = () => {
    const db = freshDb()
    insert(db, 'protocol_items', { id: 3, name: 'Compound A', kind: 'logged', category: 'injectable', injected: 1, created_at: NOW })
    insert(db, 'protocol_versions', { id: 10, item_id: 3, from_date: '2026-01-01', to_date: '2026-06-30', dose_label: '100 mg', weekdays: [1], created_at: NOW })
    insert(db, 'protocol_versions', { id: 11, item_id: 3, from_date: '2026-07-01', dose_label: '120 mg', weekdays: [1, 4], created_at: NOW })
    insert(db, 'protocol_items', { id: 4, name: 'Compound B', kind: 'standing', category: 'oral', created_at: NOW })
    return db
  }
  const del = await handler('server/api/journal/protocol/delete.post.ts')
  const db = seeded()
  const versionsBefore = rowsOf(db, 'SELECT * FROM protocol_versions ORDER BY id')
  const { result } = await call(del, db, { item_id: 3 })
  assert.equal(result.undo.length, 3)
  const log = Object.fromEntries(rowsOf(db, 'SELECT id, table_name, row_key FROM audit_log').map(r => [r.id, `${r.table_name} ${r.row_key}`]))
  assert.deepEqual(result.undo.map(id => log[id]), ['protocol_items 3', 'protocol_versions 10', 'protocol_versions 11'])
  assert.deepEqual(rowsOf(db, 'SELECT id FROM protocol_items'), [{ id: 4 }])
  await restoreInOrder(result.undo, id => restoreAudit(d1Of(db), id, NO_PHOTOS))
  assert.deepEqual(rowsOf(db, 'SELECT * FROM protocol_versions ORDER BY id'), versionsBefore)
  assert.equal(rowsOf(db, 'SELECT name FROM protocol_items WHERE id = 3')[0].name, 'Compound A')

  // A version before its item is refused by the foreign key: the order is not a nicety.
  const db2 = seeded()
  const two = (await call(del, db2, { item_id: 3 })).result.undo
  await assert.rejects(restoreAudit(d1Of(db2), two[1], NO_PHOTOS), /restore that first/)

  // One version on its own.
  const db3 = seeded()
  const one = (await call(del, db3, { version_id: 11 })).result
  assert.equal(one.undo.length, 1)
  await restoreAudit(d1Of(db3), one.undo[0], NO_PHOTOS)
  assert.equal(rowsOf(db3, 'SELECT dose_label FROM protocol_versions WHERE id = 11')[0].dose_label, '120 mg')

  // An item whose log is incomplete offers no Undo: putting back part of a schedule is not undoing.
  const db4 = seeded()
  const event = { db: d1Of(db4), body: { item_id: 3 }, context: { auth: { role: 'owner' } } }
  let logged = 0
  const real = event.db.prepare
  event.db.prepare = (sql) => {
    const stmt = real(sql)
    if (!/INSERT INTO audit_log/.test(sql)) return stmt
    const bound = stmt.bind
    return { ...stmt, bind: (...b) => ({ ...bound(...b), run: async () => (++logged === 2 ? Promise.reject(new Error('D1_ERROR')) : bound(...b).run()) }) }
  }
  assert.deepEqual((await del(event)).undo, [])
  assert.equal(rowsOf(db4, 'SELECT id FROM protocol_items WHERE id = 3').length, 0, 'the delete itself still happened')
})

test('a cycle answers with itself and then the goals it gated — the Undo brings the gate back with it', async () => {
  const seeded = () => {
    const db = freshDb()
    insert(db, 'cycles', { id: 2, name: 'Compound A run', start_date: '2027-03-01', planned_weeks: 12, created_at: NOW })
    insert(db, 'cycles', { id: 3, name: 'Another run', start_date: '2027-09-01', planned_weeks: 8, created_at: NOW })
    insert(db, 'marker_goals', { id: 20, marker: 'hematocrit', comparator: 'below', target: 50, cycle_id: 2, stated: '2026-10-01', created_at: NOW })
    insert(db, 'marker_goals', { id: 21, marker: 'estradiol', comparator: 'falling', cycle_id: 2, stated: '2026-10-01', note: 'as stated', created_at: NOW })
    insert(db, 'marker_goals', { id: 22, marker: 'ldl', comparator: 'at_most', target: 100, cycle_id: 3, stated: '2026-10-01', created_at: NOW })
    insert(db, 'marker_goals', { id: 23, marker: 'ferritin', comparator: 'above', target: 40, stated: '2026-10-01', created_at: NOW })
    return db
  }
  const links = db => Object.fromEntries(rowsOf(db, 'SELECT id, cycle_id FROM marker_goals ORDER BY id').map(g => [g.id, g.cycle_id]))
  const del = await handler('server/api/journal/cycles/delete.post.ts')

  const db = seeded()
  const { result } = await call(del, db, { id: 2 })
  assert.equal(result.undo.length, 3)
  const log = Object.fromEntries(rowsOf(db, 'SELECT id, action, table_name, row_key FROM audit_log').map(r => [r.id, `${r.action} ${r.table_name} ${r.row_key}`]))
  assert.deepEqual(result.undo.map(id => log[id]), ['delete cycles 2', 'update marker_goals 20', 'update marker_goals 21'])
  // The goals stand on without their cycle; the other cycle's goal and the free one are untouched.
  assert.deepEqual(links(db), { 20: null, 21: null, 22: 3, 23: null })
  // Each goal's entry holds the link and nothing else, so a goal reworded since keeps its words.
  db.prepare(`UPDATE marker_goals SET note = 'reworded since' WHERE id = 21`).run()
  await restoreInOrder(result.undo, id => restoreAudit(d1Of(db), id, NO_PHOTOS))
  assert.deepEqual(links(db), { 20: 2, 21: 2, 22: 3, 23: null })
  assert.equal(rowsOf(db, 'SELECT note FROM marker_goals WHERE id = 21')[0].note, 'reworded since')
  assert.equal(rowsOf(db, 'SELECT name FROM cycles WHERE id = 2')[0].name, 'Compound A run')

  // A goal's link before its cycle is refused by the foreign key, like a version before its item.
  const db2 = seeded()
  const three = (await call(del, db2, { id: 2 })).result.undo
  await assert.rejects(restoreAudit(d1Of(db2), three[1], NO_PHOTOS), /restore that first/)
  // And a link to a goal deleted since has no row to go back onto: refused, not a server error.
  db2.prepare('DELETE FROM marker_goals WHERE id = 21').run()
  await restoreAudit(d1Of(db2), three[0], NO_PHOTOS)
  await assert.rejects(restoreAudit(d1Of(db2), three[2], NO_PHOTOS), e => e.statusCode === 409 && /row it changed is gone/.test(e.message))

  // A cycle nothing gates is one entry, as before.
  const db3 = seeded()
  db3.prepare('DELETE FROM marker_goals').run()
  assert.equal((await call(del, db3, { id: 2 })).result.undo.length, 1)
})

// ── REMOVE MY FIGURES ────────────────────────────────────────────────────────

function meals() {
  const db = freshDb()
  // ?1 key ?2 text ?3 kcal ?4 P ?5 C ?6 F ?7 now ?8 sodium ?9 fibre ?10 from ?11 barcode
  db.prepare(MEAL_ESTIMATE_MANUAL_UPSERT).run('test pizza', 'Test Pizza', 640, 28, 70, 26, NOW, 1200, null, null, null)
  // ?1 key ?2 text ?3 kcal ?4 P ?5 C ?6 F ?7 confidence ?8 assumptions ?9 model ?10 hash ?11 now ?12 sodium ?13 fibre
  db.prepare(MEAL_ESTIMATE_AI_UPSERT).run('test soup', 'test soup', 210, 9, 24, 8, 'medium', 'one bowl', 'a-model', 'abc', NOW, null, null)
  return db
}

test('remove my figures: only a hand entry goes, its entry comes back for the Undo, and the Undo restores it', async () => {
  const remove = await handler('server/api/journal/meals/remove.post.ts')
  const db = meals()
  const mine = rowsOf(db, `SELECT * FROM meal_estimates WHERE key = 'test pizza'`)[0]
  const { result } = await call(remove, db, { key: 'test pizza' })
  assert.deepEqual([result.ok, result.key, result.undo.length], [true, 'test pizza', 1])
  assert.deepEqual(rowsOf(db, 'SELECT key FROM meal_estimates'), [{ key: 'test soup' }])
  const [entry] = rowsOf(db, 'SELECT id, action, summary FROM audit_log')
  assert.deepEqual([entry.id, entry.action, entry.summary], [result.undo[0], 'delete', 'removed hand figures for "Test Pizza": 640 kcal'])
  await restoreAudit(d1Of(db), result.undo[0], NO_PHOTOS)
  assert.deepEqual(rowsOf(db, `SELECT * FROM meal_estimates WHERE key = 'test pizza'`)[0], mine, 'source, sodium and all')
})

test('remove my figures: a model row is not "mine", a meal with nothing saved is a 404, and only the owner may', async () => {
  const remove = await handler('server/api/journal/meals/remove.post.ts')
  const db = meals()
  const ai = await call(remove, db, { key: 'test soup' })
  assert.equal(ai.error.statusCode, 409)
  assert.match(ai.error.message, /not entered by hand/)
  assert.equal((await call(remove, db, { key: 'nothing here' })).error.statusCode, 404)
  assert.equal((await call(remove, db, { key: '' })).error.statusCode, 400)
  for (const role of ['demo', 'friend', 'doctor', null]) {
    const { error, event } = await call(remove, db, { key: 'test pizza' }, role)
    assert.ok([401, 403].includes(error?.statusCode), `${role}: ${error?.statusCode}`)
    assert.deepEqual(event.db.ran, [], `${role}: stopped before the database`)
  }
  assert.equal(rowsOf(db, 'SELECT key FROM meal_estimates').length, 2)
  assert.equal(rowsOf(db, 'SELECT id FROM audit_log').length, 0)
  assert.ok(zMealRemove.safeParse({ key: 'test pizza' }).success)
  assert.ok(!zMealRemove.safeParse({ key: 'x'.repeat(601) }).success)
  // The delete and its log entry land together: no entry, no delete.
  const event = { db: d1Of(db), body: { key: 'test pizza' }, context: { auth: { role: 'owner' } } }
  event.db.fail(/INSERT INTO audit_log/)
  await assert.rejects(remove(event), /Network connection lost/)
  assert.equal(rowsOf(db, `SELECT key FROM meal_estimates WHERE key = 'test pizza'`).length, 1)
})

// ── every delete is wired ────────────────────────────────────────────────────

/** Every file under `dir` with one of the extensions, as [repo path, source]. */
function files(dir, exts) {
  const out = []
  for (const entry of readdirSync(new URL(`${dir}/`, root), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`
    if (entry.isDirectory()) out.push(...files(path, exts))
    else if (exts.some(e => entry.name.endsWith(e))) out.push([path, readFileSync(new URL(path, root), 'utf8').replace(/\r\n/g, '\n')])
  }
  return out
}

test('every endpoint that deletes a row answers with `undo`', () => {
  const deletes = files('server/api', ['.ts']).filter(([path]) => /(^|\/)(delete|label-delete|remove)\.post\.ts$/.test(path))
  assert.ok(deletes.length >= 13, `${deletes.length} delete endpoints`)
  for (const [path, source] of deletes) {
    const returns = [...source.matchAll(/return \{ ok: true[^}]*\}/g)].map(m => m[0])
    assert.ok(returns.length > 0, `${path} returns ok`)
    for (const r of returns) assert.match(r, /\bundo\b/, `${path}: ${r}`)
  }
})

test('every delete a page makes offers the Undo, and none still sends the reader to another page for it', () => {
  const calls = files('app', ['.vue', '.ts']).flatMap(([path, source]) =>
    [...source.matchAll(/\$fetch(?:<[^>]*>)?\('(\/api\/[\w/-]*(?:\/delete|label-delete|meals\/remove))'/g)].map(m => ({ path, url: m[1], at: m.index, source })))
  assert.ok(calls.length >= 14, `${calls.length} delete calls`)
  for (const c of calls) {
    // The call's own statement: from the fetch to the end of the handler it sits in.
    const tail = c.source.slice(c.at, c.at + 900)
    assert.match(tail, /undo: \(|undoToast\.deleted\(|readUndoIds\(/, `${c.path} → ${c.url} has no Undo`)
    assert.match(c.source.slice(c.at - 40, c.at), /(const res = await |return await |await )$/, `${c.path} → ${c.url}`)
  }
  for (const [path, source] of files('app', ['.vue'])) {
    assert.doesNotMatch(source, /success: '[^']*put back from DATA/, `${path}: the toast has the Undo itself now`)
  }
})
