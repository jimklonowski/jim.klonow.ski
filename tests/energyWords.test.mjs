// The energy balance in words (shared/utils/energyWords.ts): the caption under the food tiles on
// /journal/trends and the same sentences in the /ask fact sheet (audit #44 item 83). The
// arithmetic is pinned in energyBalance.test.mjs and phase.test.mjs; this is what gets said.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dexaCalibration, energyBalance, scanPeriodBalance } from '../shared/utils/energyBalance.ts'
import { balanceLines, leftOutText, phaseLines, wholeDayIntake } from '../shared/utils/energyWords.ts'
import { indexEstimates } from '../shared/utils/nutrition.ts'
import { mealKey } from '../shared/utils/mealKey.ts'
import { phaseRead } from '../shared/utils/phase.ts'
import { shiftDays } from '../shared/utils/dates.ts'

const TO = '2026-11-05'
const iso = d => d
const days = (n, kcal, to = TO) => Array.from({ length: n }, (_, i) => ({ date: shiftDays(to, -i), kcal }))
const pt = (date, trend) => ({ date, raw: trend, trend })
const SCANS = [
  { date: '2026-06-12', fat_lbs: 31.9, lean_lbs: 120.1 },
  { date: '2026-09-30', fat_lbs: 29.8, lean_lbs: 134 }
]
const ESTIMATES = indexEstimates([{ key: mealKey('zzq plate'), text: 'zzq plate', kcal: 800, protein_g: 50, carbs_g: 80, fat_g: 30, source: 'manual', confidence: 'high' }])

test('only a day logged through dinner with a figure on every meal counts, and today not before its dinner', () => {
  const entries = [
    { date: '2026-11-03', food: { lunch: 'zzq plate', dinner: 'zzq plate' } },
    { date: '2026-11-04', food: { lunch: 'zzq plate', dinner: 'zzq unknown thing' } }, // a meal without figures
    { date: '2026-11-05', food: { lunch: 'zzq plate' } } // today, no dinner yet
  ]
  assert.deepEqual(wholeDayIntake(entries, ESTIMATES, TO), [{ date: '2026-11-03', kcal: 1600 }])
  assert.equal(leftOutText(entries, ESTIMATES, '2026-11-03', '2026-11-05', 3, 1), ' (left out: 1 with a meal without figures, 1 not logged through dinner)')
  assert.equal(leftOutText(entries, ESTIMATES, '2026-11-03', '2026-11-03', 1, 1), '', 'nothing left out, nothing said')
})

test('a readable window is one sentence of working: intake, the trend, the price of a pound, what was stored', () => {
  const balance = energyBalance(days(28, 2800), [pt('2026-10-08', 170), pt(TO, 171)], null, TO)
  assert.deepEqual(balanceLines({ balance, calibration: null, apple: { kcal: 3010, days: 26 }, scanPeriod: null }, { day: iso }), [
    'Maintenance ≈ 2,680 kcal/day, 2026-10-09 – 2026-11-05: intake 2,800 on 28 of 28 days, trend +1.0 lb × 3,500 kcal/lb (the 3,500 default — no DEXA pair to price it) = +125 kcal/day stored.',
    'Apple active + resting energy, same days: 3,010 kcal/day (26 days with both).'
  ])
  // Priced by the scans while the weight moves the way they did; the default again when it does not.
  const calibration = dexaCalibration(SCANS)
  const priced = energyBalance(days(28, 2800), [pt('2026-10-08', 170), pt(TO, 171)], calibration, TO)
  assert.match(balanceLines({ balance: priced, calibration, apple: null, scanPeriod: null }, { day: iso })[0], /× 816 kcal\/lb \(priced by DEXA 2026-06-12 → 2026-09-30\) = \+29 kcal\/day stored\.$/)
  const losing = energyBalance(days(28, 2800), [pt('2026-10-08', 171), pt(TO, 170)], calibration, TO)
  assert.match(balanceLines({ balance: losing, calibration, apple: null, scanPeriod: null }, { day: iso })[0], /trend −1\.0 lb × 3,500 kcal\/lb \(the 3,500 default — the scans moved the other way\) = −125 kcal\/day from stores\.$/)
})

test('a window that cannot be read says what it needs, in the reader\'s date format', () => {
  const md = d => `<${d.slice(5)}>`
  const thin = energyBalance(days(10, 2800), [pt('2026-10-08', 170), pt(TO, 171)], null, TO)
  assert.deepEqual(balanceLines({ balance: thin, calibration: null, apple: null, scanPeriod: null }, { day: md, leftOut: (from, to, n, counted) => ` (${n - counted} short)` }), [
    'Maintenance needs 70 % of days logged through dinner with every meal figured: 10 of 28 in <10-09> – <11-05> (18 short).'
  ])
  const unweighed = energyBalance(days(28, 2800), [], null, TO)
  assert.deepEqual(balanceLines({ balance: unweighed, calibration: null, apple: null, scanPeriod: null }, { day: iso }), [
    'Maintenance needs a weigh-in within a week before 2026-10-08 and before 2026-11-05.'
  ])
  assert.deepEqual(balanceLines({ balance: energyBalance([], [], null, TO), calibration: null, apple: { kcal: 3000, days: 28 }, scanPeriod: null }, { day: iso }), [], 'no day logged whole: nothing to say yet')
})

test('the scan period reads its own maintenance, or says how few of its days were counted', () => {
  const calibration = dexaCalibration(SCANS)
  const balance = energyBalance(days(28, 2800), [pt('2026-10-08', 170), pt(TO, 171)], calibration, TO)
  const full = scanPeriodBalance(days(110, 2900, '2026-09-30'), calibration)
  assert.equal(balanceLines({ balance, calibration, apple: null, scanPeriod: full }, { day: iso }).at(-1),
    'Between scans 2026-06-12 → 2026-09-30: fat −2.1 lb, lean +13.9 lb = +22 kcal/day stored; maintenance ≈ 2,880 (intake 2,900 on 110 of 110 days).')
  const thin = scanPeriodBalance(days(28, 2800), calibration)
  assert.match(balanceLines({ balance, calibration, apple: null, scanPeriod: thin }, { day: iso }).at(-1), /= \+22 kcal\/day stored; intake counted on 0 of 110 days — too few to read a maintenance\.$/)
})

test('the phase is the trend against the target, then the intake the target implies', () => {
  const points = [pt('2026-10-08', 171), pt('2026-10-22', 170.4), pt(TO, 170)]
  const balance = energyBalance(days(28, 2400), points, null, TO)
  const read = phaseRead({ intent: { phase: 'cut', targetRate: -0.5, since: '2026-10-22' }, rate: -0.2, points, asOf: TO, maintenanceKcal: balance.maintenanceKcal, intakeKcal: balance.intakeKcal, calibration: null })
  assert.deepEqual(phaseLines(read, balance, null, iso), {
    trend: 'Trend −0.2 lb/wk over 14 d — 0.3 lb/wk slower than the target; since the phase began −0.4 lb in 14 d (−0.2 lb/wk).',
    kcal: 'The target\'s intake ≈ 2,280 kcal/day: maintenance 2,530 − 250 (0.5 lb/wk × 3,500 kcal/lb ÷ 7, the default price). Logged over 2026-10-09 – 2026-11-05: 2,400 — +120/day.'
  })
})
