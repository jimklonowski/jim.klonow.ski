// The training phase as a rate against an intent (shared/utils/phase.ts) — audit #44 item 71.
// Made-up figures throughout.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eachDay, shiftDays } from '../shared/utils/dates.ts'
import { dexaCalibration } from '../shared/utils/energyBalance.ts'
import { mealKey } from '../shared/utils/mealKey.ts'
import {
  PHASE_TOLERANCE_LBS_WK, fmtTargetRate, gapText, phaseHasRate, phaseIntent, phaseKcalLine, phaseLabel, phaseOn, phaseRead, phaseTrendLine, rateVerdict, rateVerdictText
} from '../shared/utils/phase.ts'
import { PROFILE_FIELDS, profileFieldsFor } from '../shared/utils/profile.ts'
import { weeklyScorecard } from '../shared/utils/weeklyScorecard.ts'
import { RATE_FLAT_LBS_WK } from '../shared/utils/weightTrend.ts'

const pt = (date, trend) => ({ date, raw: trend, trend })
const CUT = { phase: 'cut', targetRate: -0.5, since: '2026-11-01' }
const BULK = { phase: 'bulk', targetRate: 0.5, since: '2026-11-01' }
const RECOMP = { phase: 'recomp', targetRate: 0, since: '2026-11-01' }
// A scan pair that gained mass as lean: it prices a gained pound at lean tissue's 816 kcal.
const GAIN = dexaCalibration([{ date: '2026-06-01', fat_lbs: 30, lean_lbs: 130 }, { date: '2026-09-01', fat_lbs: 29, lean_lbs: 140 }])

test('the intent: a phase gives the direction, the rate the speed, and a recomp holds', () => {
  assert.deepEqual(phaseIntent({ phase: 'cut', target_rate_lb_wk: '0.5', phase_since: '2026-11-01' }), CUT)
  assert.deepEqual(phaseIntent({ phase: 'bulk', target_rate_lb_wk: '0.5', phase_since: '2026-11-01' }), BULK)
  // A recomp needs no rate and ignores one left over from the phase before.
  assert.deepEqual(phaseIntent({ phase: 'recomp', target_rate_lb_wk: '1', phase_since: '2026-11-01' }), RECOMP)
  assert.deepEqual(phaseIntent({ phase: 'recomp' }), { phase: 'recomp', targetRate: 0, since: null })
  assert.deepEqual([phaseHasRate('cut'), phaseHasRate('bulk'), phaseHasRate('recomp'), phaseHasRate(null)], [true, true, false, false])
  // No phase, an unknown one, or a direction without a usable speed: no intent.
  for (const bad of [null, undefined, {}, { phase: 'shred', target_rate_lb_wk: '0.5' }, { phase: 'cut' }, { phase: 'cut', target_rate_lb_wk: '' }, { phase: 'cut', target_rate_lb_wk: '0' }, { phase: 'bulk', target_rate_lb_wk: '9' }, { phase: 'cut', target_rate_lb_wk: 'fast' }]) {
    assert.equal(phaseIntent(bad), null, JSON.stringify(bad))
  }
  // A start that is not a day is no start.
  assert.equal(phaseIntent({ phase: 'cut', target_rate_lb_wk: '0.5', phase_since: 'last week' }).since, null)
})

test('the phase is read onto a day only from the day it began, and never without that day', () => {
  assert.equal(phaseOn(CUT, '2026-11-01'), CUT)
  assert.equal(phaseOn(CUT, '2026-12-01'), CUT)
  assert.equal(phaseOn(CUT, '2026-10-31'), null)
  assert.equal(phaseOn({ ...CUT, since: null }, '2026-12-01'), null)
  assert.equal(phaseOn(null, '2026-12-01'), null)
})

test('the trend against the target: on it, faster, slower, the other way, drifting', () => {
  assert.equal(PHASE_TOLERANCE_LBS_WK, RATE_FLAT_LBS_WK, 'the same figure under which a rate reads flat')
  assert.deepEqual([-0.5, -0.4, -0.6, -0.3, -0.7].map(r => rateVerdict(r, -0.5)), ['on', 'on', 'on', 'slow', 'fast'])
  assert.deepEqual([0, -0.1, 0.1, 0.2, 0.6].map(r => rateVerdict(r, -0.5)), ['slow', 'slow', 'slow', 'reverse', 'reverse'])
  assert.deepEqual([0.5, 0.2, 1, 0, -0.3].map(r => rateVerdict(r, 0.5)), ['on', 'slow', 'fast', 'slow', 'reverse'])
  assert.deepEqual([0, 0.1, -0.1, 0.2, -0.4].map(r => rateVerdict(r, 0)), ['on', 'on', 'on', 'drift', 'drift'])
  const words = (rate, intent) => rateVerdictText(phaseRead({ intent, rate, points: [], asOf: '2026-12-01', maintenanceKcal: null, intakeKcal: null, calibration: null }))
  assert.equal(words(-0.5, CUT), 'on target')
  assert.equal(words(-0.2, CUT), '0.3 lb/wk slower than the target')
  assert.equal(words(-0.9, CUT), '0.4 lb/wk faster than the target')
  assert.equal(words(0.3, CUT), 'going the other way, 0.8 lb/wk off the target')
  assert.equal(words(0.4, RECOMP), 'drifting up 0.4 lb/wk')
  assert.equal(words(-0.4, RECOMP), 'drifting down 0.4 lb/wk')
  assert.equal(words(null, CUT), 'no rate yet')
})

test('the intake the target implies: maintenance plus what the target rate would store, priced like the balance', () => {
  const read = (intent, calibration, intakeKcal = 2745) => phaseRead({ intent, rate: null, points: [], asOf: '2026-12-01', maintenanceKcal: 2740, intakeKcal, calibration })
  // A cut with no scan pair: 0.5 lb/wk × 3,500 ÷ 7 = 250 a day under maintenance.
  const cut = read(CUT, null)
  assert.deepEqual([cut.kcalPerLb, cut.source, cut.targetStoredKcal, cut.targetKcal, cut.gapKcal, cut.kcalOn], [3500, 'default', -250, 2490, 255, false])
  // A bulk the way the scans gained: 0.5 × 816 ÷ 7 = 58 → 2,798, shown to the ten.
  const bulk = read(BULK, GAIN)
  assert.deepEqual([bulk.kcalPerLb, bulk.source, bulk.targetStoredKcal, bulk.targetKcal, bulk.gapKcal, bulk.kcalOn], [816, 'dexa', 58, 2800, -55, false])
  // A cut is not priced by a pair that gained: the default.
  assert.deepEqual([read(CUT, GAIN).kcalPerLb, read(CUT, GAIN).source], [3500, 'default'])
  // A recomp's intake is maintenance; the tolerance is what 0.2 lb/wk is worth (100 kcal at the default).
  const hold = read(RECOMP, null, 2800)
  assert.deepEqual([hold.targetStoredKcal, hold.targetKcal, hold.gapKcal, hold.kcalOn], [0, 2740, 60, true])
  assert.equal(read(RECOMP, null, 2860).kcalOn, false)
  // No maintenance: no target intake, no gap.
  const none = phaseRead({ intent: CUT, rate: -0.5, points: [], asOf: '2026-12-01', maintenanceKcal: null, intakeKcal: 2745, calibration: null })
  assert.deepEqual([none.targetKcal, none.gapKcal, none.kcalOn], [null, null, null])
})

test('since the phase began: the trend\'s change, and its rate once the phase is a rate window old', () => {
  const points = [pt('2026-10-30', 180), pt('2026-11-08', 179.2), pt('2026-11-22', 178)]
  const at = asOf => phaseRead({ intent: CUT, rate: -0.4, points, asOf, maintenanceKcal: null, intakeKcal: null, calibration: null }).sincePhase
  assert.deepEqual(at('2026-11-22'), { days: 21, delta: -2, ratePerWeek: -0.7 })
  // Eight days in: the change, no rate.
  assert.deepEqual(at('2026-11-09'), { days: 8, delta: -0.8, ratePerWeek: null })
  // The day it began, or no weigh-in near an end: nothing.
  assert.equal(at('2026-11-01'), null)
  assert.equal(at('2026-12-20'), null)
})

test('the phase in words', () => {
  assert.equal(phaseLabel(CUT), 'cut · target −0.5 lb/wk')
  assert.equal(phaseLabel(BULK), 'bulk · target +0.5 lb/wk')
  assert.equal(phaseLabel(RECOMP), 'recomp · target: hold the weight')
  // A target reads back as it was typed, to the hundredth: 0.25 is not 0.3.
  assert.deepEqual([fmtTargetRate(-0.25), fmtTargetRate(0.75), fmtTargetRate(-1), fmtTargetRate(0.5, false)], ['−0.25 lb/wk', '+0.75 lb/wk', '−1.0 lb/wk', '0.5 lb/wk'])
  assert.equal(phaseLabel({ phase: 'bulk', targetRate: 0.25, since: null }), 'bulk · target +0.25 lb/wk')
  assert.deepEqual([gapText(255), gapText(-55), gapText(0), gapText(1250)], ['+255/day', '−55/day', '0/day', '+1,250/day'])

  const points = [pt('2026-10-30', 180), pt('2026-11-22', 178)]
  const cut = phaseRead({ intent: CUT, rate: -0.3, points, asOf: '2026-11-22', maintenanceKcal: 2740, intakeKcal: 2745, calibration: null })
  assert.equal(phaseTrendLine(cut), 'Trend −0.3 lb/wk over 14 d — 0.2 lb/wk slower than the target; since the phase began −2.0 lb in 21 d (−0.7 lb/wk).')
  const opts = { price: 'the default price', window: 'the 28 days' }
  assert.equal(phaseKcalLine(cut, 2740, opts), 'The target\'s intake ≈ 2,490 kcal/day: maintenance 2,740 − 250 (0.5 lb/wk × 3,500 kcal/lb ÷ 7, the default price). Logged over the 28 days: 2,745 — +255/day.')
  const bulk = phaseRead({ intent: BULK, rate: null, points: [], asOf: '2026-11-22', maintenanceKcal: 2740, intakeKcal: 2790, calibration: GAIN })
  assert.equal(phaseTrendLine(bulk), 'No trend rate yet over 14 d.')
  assert.equal(phaseKcalLine(bulk, 2740, { price: 'priced by DEXA', window: 'the 28 days' }), 'The target\'s intake ≈ 2,800 kcal/day: maintenance 2,740 + 58 (0.5 lb/wk × 816 kcal/lb ÷ 7, priced by DEXA). Logged over the 28 days: 2,790 — on it (−10/day).')
  const hold = phaseRead({ intent: RECOMP, rate: 0, points: [], asOf: '2026-11-22', maintenanceKcal: 2740, intakeKcal: 2740, calibration: null })
  assert.equal(phaseKcalLine(hold, 2740, opts), 'The target\'s intake ≈ 2,740 kcal/day: maintenance 2,740, the weight held. Logged over the 28 days: 2,740 — on it.')
  assert.equal(phaseKcalLine(phaseRead({ intent: CUT, rate: null, points: [], asOf: '2026-11-22', maintenanceKcal: null, intakeKcal: null, calibration: null }), null, opts), 'No intake target without a maintenance figure.')
})

test('the three settings are tracker settings: full-access roles read them, the doctor does not', () => {
  const keys = ['phase', 'target_rate_lb_wk', 'phase_since']
  const fields = keys.map(k => PROFILE_FIELDS.find(f => f.key === k))
  assert.ok(fields.every(f => f?.tracker && !f.setting))
  assert.deepEqual([fields[0].kind, fields[0].options, fields[1].kind, fields[1].min, fields[1].max], ['select', ['cut', 'bulk', 'recomp'], 'number', 0.1, 3])
  assert.match('2026-11-01', fields[2].pattern)
  assert.doesNotMatch('Nov 1', fields[2].pattern)
  for (const role of ['owner', 'friend', 'demo']) assert.ok(keys.every(k => profileFieldsFor(role).some(f => f.key === k)), role)
  assert.ok(keys.every(k => !profileFieldsFor('doctor').some(f => f.key === k)))
})

// --- the weekly scorecard's row -------------------------------------------------------------

const est = (text, kcal, protein) => [mealKey(text), { key: mealKey(text), text, kcal, protein_g: protein, carbs_g: 0, fat_g: 0, confidence: 'high', assumptions: null, source: 'manual', model: null, created_at: 'x', updated_at: 'x' }]
const estimates = new Map([est('test meal', 800, 50), est('test dinner', 700, 50)])
const START = '2026-11-22'
const END = '2026-11-28'
// Six weeks at a flat 170 lb, every day logged whole at 2,300 kcal: the trend is flat and
// maintenance is the intake.
const journal = eachDay(shiftDays(END, -41), END).map(date => ({ date, weight_lbs: 170, food: { breakfast: 'test meal', lunch: 'test meal', dinner: 'test dinner' } }))
const card = (over = {}) => weeklyScorecard({ start: START, end: END, journal, health: [], workouts: [], estimates, scans: [], proteinTarget: null, waterGoalOz: null, ...over })

test('the scorecard carries the phase after the intake row: the rate against the target and the week\'s intake against the target\'s', () => {
  const rows = card({ phase: CUT })
  assert.deepEqual(rows.map(r => r.key).slice(0, 4), ['weight', 'intake', 'phase', 'protein'])
  const row = rows.find(r => r.key === 'phase')
  // Flat against a cut of half a pound a week; 2,300 against maintenance 2,300 − 250.
  assert.deepEqual([row.label, row.value, row.detail, row.tone], ['Phase', 'cut −0.5 lb/wk', 'trend 0.0 lb/wk · 0.5 lb/wk slower than the target · target intake ≈ 2,050 → +250/day', 'warn'])
  // A recomp at a flat weight eating at maintenance: on target.
  const hold = card({ phase: RECOMP }).find(r => r.key === 'phase')
  assert.deepEqual([hold.value, hold.detail, hold.tone], ['recomp · hold', 'trend 0.0 lb/wk · on target · target intake ≈ 2,300 → 0/day', 'ok'])
})

test('a week from before the phase began, or a phase with no first day, carries no row', () => {
  const keys = phase => card({ phase }).map(r => r.key)
  assert.ok(!keys({ ...CUT, since: shiftDays(END, 1) }).includes('phase'))
  assert.ok(keys({ ...CUT, since: END }).includes('phase'), 'began on the week\'s last day')
  assert.ok(!keys({ ...CUT, since: null }).includes('phase'))
  assert.ok(!keys(null).includes('phase'))
  assert.ok(!card().map(r => r.key).includes('phase'), 'no phase passed at all')
})

test('with no whole day in the week the phase still reads its rate; with no weigh-ins it says so', () => {
  const bare = journal.map(e => ({ ...e, food: {} }))
  const rows = card({ journal: bare, phase: CUT })
  assert.deepEqual(rows.map(r => r.key).slice(0, 2), ['weight', 'phase'])
  assert.deepEqual([rows[1].detail, rows[1].tone], ['trend 0.0 lb/wk · 0.5 lb/wk slower than the target', 'warn'])
  const none = card({ journal: journal.map(e => ({ ...e, weight_lbs: null, food: {} })), phase: CUT }).find(r => r.key === 'phase')
  assert.deepEqual([none.detail, none.tone], ['no trend rate yet', 'muted'])
})
