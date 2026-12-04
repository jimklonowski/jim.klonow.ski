// The between-scans ledger (shared/utils/scanLedger.ts) — audit #44 item 70: per pair of
// consecutive scans, what the scans say changed beside what was logged in between. Made-up
// figures throughout.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eachDay, shiftDays, weekdayOf } from '../shared/utils/dates.ts'
import { scanPairCalibration } from '../shared/utils/energyBalance.ts'
import { mealKey } from '../shared/utils/mealKey.ts'
import { indexEstimates } from '../shared/utils/nutrition.ts'
import { doseSpans, scanLedger, scanPeriodRows, scanPeriodTitle } from '../shared/utils/scanLedger.ts'
import { isStrengthType } from '../shared/utils/trainingSplit.ts'

const est = (text, kcal, protein) => ({ key: mealKey(text), text, kcal, protein_g: protein, carbs_g: 50, fat_g: 20, sodium_mg: null, fiber_g: null, confidence: 'high', assumptions: null, source: 'manual', model: null, created_at: 'x', updated_at: 'x' })
const estimates = indexEstimates([est('test big', 900, 60), est('test small', 600, 40)])
const fmt = d => `<${d}>`
const OPTS = { fmt, massNoise: 0.5 }

// Two scans fourteen weeks apart (a Sunday to a Sunday), and today ten days after the second.
const A = '2026-03-01'
const B = '2026-06-07'
const TODAY = '2026-06-17'
const SCANS = [
  { date: A, total: { lean_mass_lbs: 130, fat_mass_lbs: 30, body_fat_pct: 18 }, regions: { arms: { lean_lbs: 16 }, trunk: { lean_lbs: 62 }, legs: { lean_lbs: 44 } } },
  { date: B, total: { lean_mass_lbs: 134.2, fat_mass_lbs: 27.5, body_fat_pct: 16.4 }, regions: { arms: { lean_lbs: 16.3 }, trunk: { lean_lbs: 64.5 }, legs: { lean_lbs: 45.2 } } }
]

const T = 'Testosterone Cypionate'
// 100 mg twice a week, stepped to 80 mg on Apr 6; a handover on May 1 that changes nothing.
const RULES = [
  { compound: T, doseLabel: '80 mg', weekdays: [1, 4], from: '2026-01-01', to: '2026-04-30', injected: true, doses: [{ from: '2026-01-01', label: '100 mg' }, { from: '2026-04-06', label: '80 mg' }] },
  { compound: T, doseLabel: '80 mg', weekdays: [1, 4], from: '2026-05-01', to: null, injected: true },
  { compound: 'hCG', doseLabel: '250 IU', weekdays: [2, 5], from: '2026-01-01', to: null, injected: true }
]

/** The journal: a flat 160 lb up to the first scan, 167 from Apr 9 on; 70 of the period's 98 days logged whole. */
function journal() {
  const days = new Map()
  const day = date => days.get(date) ?? days.set(date, { date, peptides: [], food: {} }).get(date)
  for (const d of eachDay('2026-02-10', A)) day(d).weight_lbs = 160
  for (const d of eachDay('2026-04-09', TODAY)) day(d).weight_lbs = 167
  // Fifty days of the big menu, twenty of the small, then days that do not count.
  const period = eachDay(shiftDays(A, 1), B)
  for (const d of period.slice(0, 50)) day(d).food = { breakfast: 'test big', lunch: 'test big', dinner: 'test big' }
  for (const d of period.slice(50, 70)) day(d).food = { breakfast: 'test small', lunch: 'test small', dinner: 'test small' }
  for (const d of period.slice(70, 80)) day(d).food = { breakfast: 'test big', lunch: 'test big' } // no dinner
  for (const d of period.slice(80, 90)) day(d).food = { breakfast: 'test big', dinner: 'something unfigured' }
  // The scan day itself belongs to the period before it.
  day(A).food = { breakfast: 'test small', lunch: 'test small', dinner: 'test small' }
  // The shots: every Monday and Thursday, at the dose in force.
  for (const d of eachDay(shiftDays(A, 1), TODAY)) {
    if (![1, 4].includes(weekdayOf(d))) continue
    day(d).peptides.push({ compound: d === '2026-03-05' ? `${T} (resumed)` : T, dose: d < '2026-04-06' ? 100 : 80, unit: 'mg' })
  }
  day('2026-03-03').peptides.push({ compound: 'hCG', dose: 250, unit: 'iu' })
  // Running period: three days logged whole of the ten, and today still under way.
  for (const d of ['2026-06-08', '2026-06-09', '2026-06-10']) day(d).food = { breakfast: 'test big', lunch: 'test small', dinner: 'test big' }
  day(TODAY).food = { breakfast: 'test big' }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date))
}

/** 28 strength sessions on 28 days (the closing scan's day among them), 14 rides, 3 walks; two more since. */
function workouts() {
  const period = eachDay(shiftDays(A, 1), B)
  const out = [{ date: A, workout_type: 'Traditional Strength Training', duration_min: 40 }]
  period.filter((_, k) => k % 7 === 0 || k % 7 === 3).forEach(date => out.push({ date, workout_type: 'Traditional Strength Training', duration_min: 40 }))
  out.pop()
  out.push({ date: B, workout_type: 'weightlifting', duration_min: 40 })
  period.filter((_, k) => k % 7 === 5).forEach(date => out.push({ date, workout_type: 'Indoor Cycling', duration_min: 30 }))
  for (const date of ['2026-03-04', '2026-03-11', '2026-03-18']) out.push({ date, workout_type: 'Walk', duration_min: 25 })
  out.push({ date: '2026-06-12', workout_type: 'functional-fitness', duration_min: 15 }, { date: '2026-06-12', workout_type: 'Functional Strength Training', duration_min: 15 })
  return out
}

const inputs = (over = {}) => ({ scans: SCANS, today: TODAY, journal: journal(), food: true, estimates, workouts: workouts(), rules: RULES, profile: { protein_per_lb_lean: '1' }, ...over })
const row = (rows, key) => rows.find(r => r.key === key)

test('strength is a named list of types, not everything that is training', () => {
  for (const t of ['Traditional Strength Training', 'Functional Strength Training', 'functional-fitness', 'weightlifting', 'powerlifting']) assert.equal(isStrengthType(t), true, t)
  for (const t of ['Indoor Cycling', 'spin', 'Yoga', 'Other', 'pickleball', 'Walk', null, undefined]) assert.equal(isStrengthType(t), false, String(t))
})

test('any two scans say what was stored between them, however close', () => {
  const c = scanPairCalibration({ date: A, fat_lbs: 30, lean_lbs: 130 }, { date: '2026-03-08', fat_lbs: 30.2, lean_lbs: 130.5 })
  assert.deepEqual([c.days, c.fatDelta, c.leanDelta, c.storedKcal, c.kcalPerLb], [7, 0.2, 0.5, 1261, null])
  assert.equal(scanPairCalibration({ date: A, fat_lbs: null, lean_lbs: 130 }, { date: B, fat_lbs: 30, lean_lbs: 131 }), null)
})

test('one block per pair of consecutive scans, newest first, under the running one', () => {
  const [open, pair, ...rest] = scanLedger(inputs())
  assert.equal(rest.length, 0)
  assert.deepEqual([open.from, open.to, open.open, open.days], [B, TODAY, true, 10])
  assert.deepEqual([pair.from, pair.to, pair.open, pair.days], [A, B, false, 98])
  assert.equal(scanPeriodTitle(pair, fmt), `<${A}> → <${B}> · 98 d`)
  assert.equal(scanPeriodTitle(open, fmt), `since <${B}> · 10 d · no closing scan yet`)
  // Three scans: two pairs. On the latest scan's own day there is no running period yet.
  const three = scanLedger(inputs({ scans: [...SCANS, { date: TODAY, total: { lean_mass_lbs: 135 } }] }))
  assert.deepEqual(three.map(p => [p.from, p.to, p.open]), [[B, TODAY, false], [A, B, false]])
  assert.deepEqual(scanLedger(inputs({ scans: [] })), [])
  assert.deepEqual(scanLedger(inputs({ scans: [SCANS[0]] })).map(p => [p.from, p.open]), [[A, true]])
})

test('a pair of scans: what they say changed, beside what was logged between them', () => {
  const pair = scanLedger(inputs())[1]
  const rows = scanPeriodRows(pair, OPTS)
  assert.deepEqual(rows.map(r => r.key), ['lean', 'arms', 'trunk', 'legs', 'fat', 'strength', 'protein', 'intake', 'trend', `dose-${T}`])

  assert.deepEqual([row(rows, 'lean').value, row(rows, 'lean').detail, row(rows, 'lean').soft], ['+4.2 lb', '130.0 → 134.2 lb', false])
  // A move under the scanner's repeatability is shown and flagged, never coloured as a gain.
  assert.deepEqual([row(rows, 'arms').value, row(rows, 'arms').detail, row(rows, 'arms').soft], ['+0.3 lb', '16.0 → 16.3 lb · inside the scanner\'s ±0.5 lb', true])
  assert.equal(row(rows, 'trunk').value, '+2.5 lb')
  assert.equal(row(rows, 'legs').value, '+1.2 lb')
  assert.deepEqual([row(rows, 'fat').value, row(rows, 'fat').detail], ['−2.5 lb', '30.0 → 27.5 lb · body fat 18.0 → 16.4 %'])

  // The opening scan's day is the period before; the closing scan's day is this one.
  assert.deepEqual(pair.strength, { sessions: 28, days: 28, minutes: 1120, perWeek: 2, minutesPerWeek: 80, training: 42 })
  assert.deepEqual([row(rows, 'strength').value, row(rows, 'strength').detail], ['2.0 sessions/wk', '28 sessions on 28 days · 80 min/wk · 14 other training sessions'])

  // Only days logged through dinner with figures on every meal: 70 of the 98.
  assert.deepEqual([pair.protein.grams, pair.protein.loggedDays, pair.protein.metDays, pair.protein.target.grams, pair.protein.thin], [163, 70, 50, 130, false])
  assert.equal(row(rows, 'protein').detail, 'target 130 g · met on 50 of 70 · 70 of 98 days logged whole')
  // Stored = the scans' own change: −2.5 lb fat and +4.2 lb lean over 98 days; maintenance = intake − stored.
  assert.deepEqual(pair.intake, { kcal: 2443, loggedDays: 70, thin: false, storedKcalPerDay: -74, maintenanceKcal: 2520 })
  assert.deepEqual([row(rows, 'intake').value, row(rows, 'intake').detail], ['2,443 kcal/day', 'maintenance ≈ 2,520 · the scans\' change = −74 kcal/day from stores · 70 of 98 days logged whole'])

  assert.deepEqual(pair.trend, { from: 160, to: 167, delta: 7, ratePerWeek: 0.5 })
  assert.deepEqual([row(rows, 'trend').value, row(rows, 'trend').detail], ['+0.5 lb/wk', '160.0 → 167.0 lb (+7.0)'])
  // The bracketed change is the difference of the two figures as printed: 160.04 → 167.06 is
  // +7.02 unrounded, and 160.0 → 167.1 has to read +7.1.
  const offset = scanLedger(inputs({ journal: journal().map(e => (e.weight_lbs == null ? e : { ...e, weight_lbs: e.weight_lbs + (e.date <= A ? 0.04 : 0.07) })) }))[1].trend
  assert.deepEqual([offset.from, offset.to, offset.delta], [160, 167.1, 7.1])

  // The schedule with its dated step; the handover at the same dose is no change. The log beside it:
  // 10 shots at 100 mg and 18 at 80 mg over 14 weeks, the "(resumed)" one among them, the hCG not.
  const dose = row(rows, `dose-${T}`)
  assert.deepEqual([dose.label, dose.value, dose.detail], ['T schedule', '200 mg/wk → 160 mg/wk from <2026-04-06>', 'logged 174 mg/wk in 28 doses'])
})

test('the running period: the same logged figures, no scan change, and nothing per week before it can be one', () => {
  const open = scanLedger(inputs())[0]
  const rows = scanPeriodRows(open, OPTS)
  assert.deepEqual(rows.map(r => r.key), ['strength', 'protein', 'intake', 'trend', `dose-${T}`])
  assert.deepEqual([open.lean, open.fat], [null, null])
  assert.deepEqual([row(rows, 'strength').value, row(rows, 'strength').detail], ['1.4 sessions/wk', '2 sessions on 1 day · 21 min/wk'])
  // Three of ten days logged whole; today's half day is not one of them. The target is the latest scan's.
  assert.deepEqual([row(rows, 'protein').value, row(rows, 'protein').detail, row(rows, 'protein').soft], ['160 g/day', 'target 134 g · met on 3 of 3 · 3 of 10 days logged whole · too few to stand for the period', true])
  // No closing scan: no stored energy, so no maintenance.
  assert.deepEqual([row(rows, 'intake').value, row(rows, 'intake').detail, row(rows, 'intake').soft], ['2,400 kcal/day', '3 of 10 days logged whole · too few to stand for the period', true])
  // Ten days is under the rate window: the change, not a rate.
  assert.deepEqual([row(rows, 'trend').value, row(rows, 'trend').detail], ['0.0 lb', '167.0 → 167.0 lb'])
  // Three shots (Mon, Thu, Mon) in ten days: 240 mg ÷ 10 × 7.
  assert.deepEqual([row(rows, `dose-${T}`).value, row(rows, `dose-${T}`).detail], ['160 mg/wk', '80 mg Mon+Thu · logged 168 mg/wk in 3 doses'])

  // Three days in: counts, never rates.
  const young = scanLedger(inputs({ today: '2026-06-10' }))[0]
  const y = scanPeriodRows(young, OPTS)
  assert.equal(young.days, 3)
  assert.deepEqual([row(y, 'strength').value, row(y, 'strength').detail], ['0 sessions', 'none logged'])
  assert.equal(row(y, `dose-${T}`).detail, '80 mg Mon+Thu · logged 80 mg in 1 dose')
})

test('a view without the food log gets no intake rows; a list that has not arrived says nothing', () => {
  // The doctor's journal rows carry weights and doses, never food.
  const doctor = scanPeriodRows(scanLedger(inputs({ food: false }))[1], OPTS)
  assert.deepEqual(doctor.map(r => r.key), ['lean', 'arms', 'trunk', 'legs', 'fat', 'strength', 'trend', `dose-${T}`])
  // Before the journal and the workouts land: the scans and the schedule, and no "none logged".
  const early = scanPeriodRows(scanLedger(inputs({ journal: null, workouts: null }))[1], OPTS)
  assert.deepEqual(early.map(r => r.key), ['lean', 'arms', 'trunk', 'legs', 'fat', `dose-${T}`])
  assert.equal(row(early, `dose-${T}`).detail, '')
  // A food log with nothing whole in the period: the scans' stored energy still stands, the mean does not.
  const empty = scanPeriodRows(scanLedger(inputs({ journal: journal().map(e => ({ ...e, food: {} })) }))[1], OPTS)
  assert.equal(row(empty, 'protein'), undefined)
  assert.deepEqual([row(empty, 'intake').value, row(empty, 'intake').detail, row(empty, 'intake').soft], ['—', 'the scans\' change = −74 kcal/day from stores · 0 of 98 days logged whole', true])
  // A scan without regions or fat mass leaves those rows out.
  const bare = scanPeriodRows(scanLedger(inputs({ scans: [{ date: A, total: { lean_mass_lbs: 130 } }, { date: B, total: { lean_mass_lbs: 131 } }], journal: null, workouts: null, rules: [] }))[1], OPTS)
  assert.deepEqual(bare.map(r => r.key), ['lean'])
})

test('a thinly logged period shows its mean as thin and reads no maintenance off it', () => {
  // Keep only the first twenty logged days of the period.
  const kept = new Set(eachDay(shiftDays(A, 1), B).slice(0, 20))
  const thin = scanLedger(inputs({ journal: journal().map(e => (e.date > A && e.date <= B && !kept.has(e.date) ? { ...e, food: {} } : e)), profile: { protein_target_g: '150' } }))[1]
  assert.deepEqual([thin.intake.kcal, thin.intake.loggedDays, thin.intake.thin, thin.intake.maintenanceKcal, thin.intake.storedKcalPerDay], [2700, 20, true, null, -74])
  const rows = scanPeriodRows(thin, OPTS)
  assert.equal(row(rows, 'intake').detail, 'the scans\' change = −74 kcal/day from stores · 20 of 98 days logged whole · too few to stand for the period')
  // A target typed by hand is the target for every period.
  assert.equal(row(rows, 'protein').detail, 'target 150 g · met on 20 of 20 · 20 of 98 days logged whole · too few to stand for the period')
  assert.equal(scanPeriodRows(scanLedger(inputs({ profile: {} }))[1], OPTS).find(r => r.key === 'protein').detail, 'no target set · 70 of 98 days logged whole')
})

test('the schedule over a period: a change on its date, time off it, a cycle taking the compound over', () => {
  const span = s => [s.from, s.to, s.label, s.cadence, s.weekly?.amount ?? null]
  assert.deepEqual(doseSpans(RULES, T, A, B).map(span), [['2026-03-02', '2026-04-05', '100 mg', 'Mon+Thu', 200], ['2026-04-06', B, '80 mg', 'Mon+Thu', 160]])
  // A cadence change is a change even at the same dose; a stretch off the schedule is said.
  const rules = [
    { compound: T, doseLabel: '80 mg', weekdays: [1, 4], from: '2026-01-01', to: '2026-03-31' },
    { compound: T, doseLabel: '80 mg', weekdays: [1, 3, 5], from: '2026-04-01', to: '2026-04-30' },
    { compound: T, doseLabel: '2 pumps', weekdays: [0, 1, 2, 3, 4, 5, 6], from: '2026-05-15', to: null }
  ]
  assert.deepEqual(doseSpans(rules, T, A, B).map(span), [
    ['2026-03-02', '2026-03-31', '80 mg', 'Mon+Thu', 160], ['2026-04-01', '2026-04-30', '80 mg', 'Mon+Wed+Fri', 240],
    ['2026-05-01', '2026-05-14', '', '', null], ['2026-05-15', B, '2 pumps', 'daily', 14]
  ])
  const p = scanLedger(inputs({ rules, journal: null, workouts: null }))[1]
  assert.equal(scanPeriodRows(p, OPTS).at(-1).value, '160 mg/wk → 240 mg/wk from <2026-04-01> → off from <2026-05-01> → 14 pumps/wk from <2026-05-15>')
  // A cycle's rule, listed after the standing one as mergeRules lists it, owns its days.
  const merged = [...RULES, { compound: T, doseLabel: '150 mg', weekdays: [1, 4], from: '2026-05-18', to: '2026-05-31' }]
  assert.deepEqual(doseSpans(merged, T, '2026-05-10', B).map(s => [s.from, s.label]), [['2026-05-11', '80 mg'], ['2026-05-18', '150 mg'], ['2026-06-01', '80 mg']])
  // Never on the schedule in the period: no line. Logged without a schedule: the log alone.
  assert.deepEqual(doseSpans(RULES, T, '2025-06-01', '2025-09-01'), [])
  const logOnly = scanPeriodRows(scanLedger(inputs({ rules: [] }))[1], OPTS).at(-1)
  assert.deepEqual([logOnly.value, logOnly.detail], ['not scheduled', 'logged 174 mg/wk in 28 doses'])
})
