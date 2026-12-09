// The day in one line (audit #44 item 73): the wording (shared/utils/quickStatus.ts) and the
// reads behind `GET /api/quick/status` (server/utils/quickStatus.ts) against the real schema in
// node:sqlite. The schedule is the fixture's; every figure is made up.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { d1Of, freshDb, insert } from './_fixtures/d1.mjs'
import { installAutoImports } from './_fixtures/nitro.mjs'
import { seedSql } from './_fixtures/protocol.mjs'
import { doseStatusText, drawStatusText, quickStatus } from '../shared/utils/quickStatus.ts'
import { mealKey } from '../shared/utils/mealKey.ts'
import { zQuickStatusQuery } from '../shared/utils/schemas.ts'
import { shiftDays } from '../shared/utils/dates.ts'

await installAutoImports()
const { loadQuickStatus } = await import('../server/utils/quickStatus.ts')

const due = (compound, dose, unit, now = true, usualTime = null) => ({ compound, dose, unit, site: '', amountFrom: 'schedule', scheduled: true, usualTime, now })
const EMPTY = { due: [], usual: [], logged: [], noAmount: [] }
const base = { plan: EMPTY, water: { oz: 36, goalOz: 100 }, protein: { grams: 60, targetGrams: 150, mealsWithoutFigures: 0 }, draw: null }

test('the line: what is due, water, protein and the next draw, in that order', () => {
  const s = quickStatus({
    ...base,
    plan: { due: [due('Testosterone Cypionate', 75, 'mg'), due('HGH', 2.5, 'iu')], usual: [], logged: [], noAmount: [] },
    draw: { status: 'upcoming', inDays: 3 }
  })
  assert.equal(s.message, 'Due: T 75 mg, HGH 2.5 IU · water 36/100 oz · protein 60/150 g · draw in 3 days')
  assert.deepEqual(s.due, ['T 75 mg', 'HGH 2.5 IU'])
  assert.deepEqual(s.parts, { doses: 'due: T 75 mg, HGH 2.5 IU', water: 'water 36/100 oz', protein: 'protein 60/150 g', draw: 'draw in 3 days' })
})

test('the dose part says what waits, what is usual, and when the schedule is done', () => {
  const capsule = due('Evening Capsule', 40, 'mg', false, '20:05')
  const tablet = { ...due('Morning Tablet', 1, 'mg'), scheduled: false, amountFrom: 'last' }
  assert.equal(doseStatusText({ ...EMPTY, due: [due('HGH', 2.5, 'iu'), capsule], usual: [tablet] }), 'due: HGH 2.5 IU · later: Evening Capsule 40 mg ~20:05 · usual: Morning Tablet 1 mg')
  assert.equal(doseStatusText({ ...EMPTY, due: [capsule] }), 'later: Evening Capsule 40 mg ~20:05')
  assert.equal(doseStatusText({ ...EMPTY, logged: ['HGH'] }), 'doses logged')
  assert.equal(doseStatusText({ ...EMPTY, logged: ['HGH'], usual: [tablet] }), 'doses logged · usual: Morning Tablet 1 mg')
  assert.equal(doseStatusText({ ...EMPTY, noAmount: ['Brand New'] }), 'no amount on file: Brand New')
  assert.equal(doseStatusText(EMPTY), null, 'no schedule, nothing to say')
  // With nothing due now the list a Shortcut tests is empty, and the line starts with what waits.
  const s = quickStatus({ ...base, plan: { ...EMPTY, due: [capsule] } })
  assert.deepEqual([s.due, s.later], [[], ['Evening Capsule 40 mg ~20:05']])
  assert.equal(s.message, 'Later: Evening Capsule 40 mg ~20:05 · water 36/100 oz · protein 60/150 g')
})

test('water, protein and the draw are said the way the site says them', () => {
  assert.equal(quickStatus({ ...base, water: { oz: 43.5, goalOz: 100 } }).parts.water, 'water 43.5/100 oz')
  assert.equal(quickStatus({ ...base, protein: { grams: 60, targetGrams: null, mealsWithoutFigures: 0 } }).parts.protein, 'protein 60 g', 'no target on file')
  assert.equal(quickStatus({ ...base, protein: { grams: 60, targetGrams: 150, mealsWithoutFigures: 1 } }).parts.protein, 'protein 60+/150 g', 'a meal without figures makes it a floor')
  assert.equal(quickStatus(base).message, 'Water 36/100 oz · protein 60/150 g', 'no schedule and nothing booked: the two meters alone')
  assert.equal(drawStatusText({ status: 'today', inDays: 0 }), 'draw today')
  assert.equal(drawStatusText({ status: 'upcoming', inDays: 1 }), 'draw tomorrow')
  assert.equal(drawStatusText({ status: 'overdue', inDays: -2 }), 'draw 2 days ago, no results yet')
  assert.equal(drawStatusText({ status: 'done', inDays: -2 }), null)
  assert.equal(drawStatusText(null), null)
})

test('the query: a day and a time of day, both optional', () => {
  assert.deepEqual(zQuickStatusQuery.parse({}), {})
  assert.deepEqual(zQuickStatusQuery.parse({ date: '2026-11-10', time: '05:15' }), { date: '2026-11-10', time: '05:15' })
  assert.equal(zQuickStatusQuery.safeParse({ time: '5pm' }).success, false)
  assert.equal(zQuickStatusQuery.safeParse({ date: '11/10/2026' }).success, false)
})

// --- the reads, on the real schema ---

// 2026-11-10 is a Tuesday: the fixture has hCG (Tue/Fri), HGH and Finasteride (daily) due.
const TUE = '2026-11-10'
const dose = (time, compound, amount, unit, site) => ({ time, compound, dose: amount, unit, site })
const estimate = (text, kcal, protein) => ({ key: mealKey(text), text, kcal, protein_g: protein, carbs_g: 10, fat_g: 5, source: 'manual', created_at: 'x', updated_at: 'x' })

function staged() {
  const db = freshDb()
  const sql = seedSql()
  db.exec(Array.isArray(sql) ? sql.join('\n') : sql)
  // A week of mornings: HGH and Finasteride at 05:10, hCG on its days.
  for (let i = 7; i >= 1; i--) {
    const date = shiftDays(TUE, -i)
    insert(db, 'journal_entries', { date, peptides: [dose('05:10', 'HGH', 2.5, 'iu', 'left_glute'), dose('05:10', 'Finasteride', 1, 'mg', 'oral')] })
  }
  const event = { context: { cloudflare: { env: { DB: d1Of(db) } }, auth: { role: 'owner', inviteId: null, issuedAt: 0, startedAt: 0 } } }
  return { db, event }
}

test('an empty morning: everything the schedule has due, the meters at zero, nothing booked', async () => {
  const { db, event } = staged()
  const s = await loadQuickStatus(event, { date: TUE, time: '05:15' })
  assert.equal(s.message, 'Due: hCG 250 IU, HGH 2.5 IU, Finasteride 1 mg · water 0/100 oz · protein 0 g')
  assert.deepEqual(s.due, ['hCG 250 IU', 'HGH 2.5 IU', 'Finasteride 1 mg'])
  assert.deepEqual([s.date, s.time, s.draw], [TUE, '05:15', null])
  assert.deepEqual(s.water, { oz: 0, goalOz: 100 }, 'the default goal when the profile has none')
  assert.deepEqual(s.protein, { grams: 0, targetGrams: null, mealsWithoutFigures: 0 })
  // It only reads.
  assert.ok(event.context.cloudflare.env.DB.ran.every(q => /^\s*SELECT\b/i.test(q)), 'every statement is a SELECT')
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM journal_entries WHERE date = ?').get(TUE).n, 0, 'the day got no row from being asked about')
})

test('a day under way: the doses left, the day\'s ounces and grams against the profile, the booked draw', async () => {
  const { db, event } = staged()
  insert(db, 'journal_entries', {
    date: TUE,
    peptides: [dose('05:12', 'HGH', 2.5, 'iu', 'right_glute'), dose('05:12', 'Finasteride', 1, 'mg', 'oral')],
    food: { breakfast: 'Test Shake', lunch: 'Mystery Stew' },
    water: [{ time: '06:00', oz: 12 }, { time: '09:30', oz: 12 }],
    sodas: [{ time: '12:00', drink: 'Gatorade', size: '20oz bottle' }]
  })
  insert(db, 'meal_estimates', estimate('Test Shake', 220, 42.4))
  for (const [key, value] of [['water_goal_oz', '90'], ['protein_target_g', '160']]) insert(db, 'profile', { key, value, updated_at: 'x' })
  insert(db, 'planned_draws', { date: shiftDays(TUE, 3), lab: 'Lab', panel: 'Panel', fasting: 1, created_at: '2026-11-01T12:00:00.000Z' })
  const s = await loadQuickStatus(event, { date: TUE, time: '13:00' })
  // 24 oz poured + the sports drink's 20; one meal has figures (42 g), the other none.
  assert.deepEqual(s.water, { oz: 44, goalOz: 90 })
  assert.deepEqual(s.protein, { grams: 42, targetGrams: 160, mealsWithoutFigures: 1 })
  assert.deepEqual(s.draw, { date: shiftDays(TUE, 3), status: 'upcoming', inDays: 3 })
  assert.equal(s.message, 'Due: hCG 250 IU · water 44/90 oz · protein 42+/160 g · draw in 3 days')

  // hCG logged: the schedule is done for the day, and the list a Shortcut tests is empty.
  db.prepare('UPDATE journal_entries SET peptides = json_insert(peptides, \'$[#]\', json(?)) WHERE date = ?').run(JSON.stringify(dose('13:05', 'hCG', 250, 'iu', 'abdomen')), TUE)
  const done = await loadQuickStatus(event, { date: TUE, time: '13:10' })
  assert.equal(done.message, 'Doses logged · water 44/90 oz · protein 42+/160 g · draw in 3 days')
  assert.deepEqual(done.due, [])
})

test('a protein target in grams per pound of lean mass reads the latest scan; a draw with results is not "next"', async () => {
  const { db, event } = staged()
  insert(db, 'profile', { key: 'protein_per_lb_lean', value: '1', updated_at: 'x' })
  insert(db, 'dexa_entries', { date: '2026-06-01', weight_lbs: 180, total: { lean_mass_lbs: 140.2 }, regions: {} })
  insert(db, 'dexa_entries', { date: '2026-10-01', weight_lbs: 182, total: { lean_mass_lbs: 144.6 }, regions: {} })
  // Booked for yesterday, and the blood draw is on file: done. An echo-only row answers no plan.
  insert(db, 'planned_draws', { date: shiftDays(TUE, -1), created_at: '2026-11-01T12:00:00.000Z' })
  insert(db, 'planned_draws', { date: shiftDays(TUE, -3), created_at: '2026-10-20T12:00:00.000Z' })
  insert(db, 'labs_entries', { date: shiftDays(TUE, -1), markers: { ferritin: 60 } })
  const s = await loadQuickStatus(event, { date: TUE, time: '05:15' })
  assert.equal(s.protein.targetGrams, 145)
  assert.deepEqual(s.draw, { date: shiftDays(TUE, -3), status: 'overdue', inDays: -3 })
  assert.match(s.message, / · protein 0\/145 g · draw 3 days ago, no results yet$/)
})

test('a failed read fails the answer: it is never "nothing due"', async () => {
  const { event } = staged()
  event.context.cloudflare.env.DB.fail(/FROM journal_entries WHERE date >=/)
  await assert.rejects(loadQuickStatus(event, { date: TUE, time: '05:15' }), /Network connection lost/)
})
