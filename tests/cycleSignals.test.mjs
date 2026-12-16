// Unit tests for the passive cycle vitals watch — window math, noise thresholds, the weight
// rate escalation, and the good-direction cap. Same zero-framework runner as cycles.test.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activeSignals, computeCycleSignals, computeSignalsFrom, coreChangeHistory, latestCoreChange, protocolChangeWatch, signalShorthand, signalsLine } from '../shared/utils/cycleSignals.ts'
import { shiftDays } from '../shared/utils/dates.ts'

test('the protocol-change watch (item 67): anchored on the newest core dose change, the cycle model otherwise', () => {
  const rule = (compound, from, to, doseLabel, weekdays = [1, 4]) => ({ compound, doseLabel, weekdays, from, to })
  const rules = [
    rule('Testosterone Cypionate', '2026-01-01', '2026-08-23', '100 mg'),
    rule('Testosterone Cypionate', '2026-08-24', null, '75 mg'),
    rule('hCG', '2026-01-01', '2026-10-23', '300 IU', [0, 2, 5]),
    rule('hCG', '2026-10-24', null, '250 IU', [2, 5]),
    rule('BPC-157', '2026-11-01', null, '250 mcg', [0, 1, 2, 3, 4, 5, 6]) // not core: never the anchor
  ]
  assert.deepEqual(latestCoreChange(rules, '2026-11-10'), { from: '2026-10-24', text: 'hCG 300→250 IU Tue+Fri' })
  assert.deepEqual(latestCoreChange(rules, '2026-09-01'), { from: '2026-08-24', text: 'T 100→75 mg' }, 'as of an earlier day, the earlier change')
  assert.equal(latestCoreChange([rules[4]], '2026-11-10'), null)
  // SBP 130 across the four weeks before Oct 24, 122 across the two weeks before Nov 10.
  const rows = [
    ...Array.from({ length: 28 }, (_, i) => ({ date: shiftDays('2026-09-26', i), bp_systolic: 130, weight_lbs: 170 })),
    ...Array.from({ length: 14 }, (_, i) => ({ date: shiftDays('2026-10-28', i), bp_systolic: 122, weight_lbs: 170.4 }))
  ]
  const watch = protocolChangeWatch(rules, '2026-11-10', rows, [])
  assert.equal(watch.days, 17)
  assert.equal(watch.change.text, 'hCG 300→250 IU Tue+Fri')
  const sbp = watch.signals.find(s => s.key === 'bp_systolic')
  assert.deepEqual([sbp.baseline, sbp.current, sbp.delta], [130, 122, -8])
  assert.equal(sbp.adverse, false, 'down is the good direction for BP')
  assert.equal(watch.signals.find(s => s.key === 'weight').state, 'steady')
  const line = signalsLine(watch.signals)
  assert.equal(line.text, 'Systolic BP -8 mmHg · steady: Weight')
  assert.equal(line.tone, 'accent')
  assert.equal(signalsLine([]), null)
  assert.equal(protocolChangeWatch([], '2026-11-10', rows, []), null)
  // As of Oct 20 the anchor is the Aug 24 T cut (a change ahead is never the anchor), and no
  // rows sit around it: no data. The anchor model itself reports a forming baseline before start.
  assert.equal(protocolChangeWatch(rules, '2026-10-20', rows, []).change.text, 'T 100→75 mg')
  // A change older than the horizon is no longer a watch (the demo persona's year-old TRT start).
  assert.equal(protocolChangeWatch(rules, '2027-04-22', rows, []).days, 180, 'Oct 24 + 180 days still watched')
  assert.equal(protocolChangeWatch(rules, '2027-04-22', rows, []).change.text, 'hCG 300→250 IU Tue+Fri')
  assert.equal(protocolChangeWatch(rules, '2027-04-23', rows, []), null, 'day 181: expired')
  assert.equal(computeSignalsFrom('2026-10-24', '2026-10-20', rows, []).find(s => s.key === 'bp_systolic').state, 'baseline')
})

test('every past core change (item 85): each read up to the day before the next, same-day changes as one', () => {
  const rule = (compound, from, to, doseLabel, weekdays = [1, 4]) => ({ compound, doseLabel, weekdays, from, to })
  const rules = [
    rule('Testosterone Cypionate', '2026-06-18', '2026-08-23', '100 mg'),
    rule('Testosterone Cypionate', '2026-08-24', null, '75 mg'),
    rule('hCG', '2026-06-18', '2026-09-07', '250 IU', [0, 2, 5]),
    rule('hCG', '2026-09-08', '2026-09-14', '300 IU', [0, 2, 5]),
    rule('hCG', '2026-09-15', null, '250 IU', [0, 2, 5]),
    rule('hCG', '2027-01-01', null, '200 IU', [0, 2, 5]), // ahead of today: not yet a change
    rule('BPC-157', '2026-07-01', null, '250 mcg') // not core
  ]
  // SBP 130 through Aug 23, 124 from Aug 24.
  const rows = Array.from({ length: 150 }, (_, i) => {
    const date = shiftDays('2026-05-20', i)
    return { date, bp_systolic: date < '2026-08-24' ? 130 : 124 }
  })
  const history = coreChangeHistory(rules.slice(0, 5).concat(rules[6]), '2026-10-01', rows, [])
  assert.deepEqual(history.map(c => [c.from, c.texts, c.until, c.days]), [
    ['2026-09-15', ['hCG 300→250 IU'], null, 17],
    ['2026-09-08', ['hCG 250→300 IU'], '2026-09-14', 7],
    ['2026-08-24', ['T 100→75 mg'], '2026-09-07', 15],
    ['2026-06-18', ['T start 100 mg', 'hCG start 250 IU'], '2026-08-23', 67]
  ], 'newest first; two starts on one day are one reading')
  const sbp = c => c.signals.find(s => s.key === 'bp_systolic')
  // The T cut: 130 in the 4 weeks before, 124 in its last 2 weeks — which end Sep 7, not today.
  assert.deepEqual([sbp(history[2]).baseline, sbp(history[2]).current, sbp(history[2]).delta], [130, 124, -6])
  // The week-long hCG bump: its baseline (Aug 11 → Sep 7) straddles the T cut, and says so.
  assert.deepEqual(history[1].inBaseline, [{ from: '2026-08-24', text: 'T 100→75 mg' }])
  assert.equal(history[1].asOf, '2026-09-14')
  assert.deepEqual(history[3].inBaseline, [], 'nothing before the first')
  // A change still running is read to today; one ahead of today is not listed.
  assert.equal(history[0].asOf, '2026-10-01')
  assert.equal(coreChangeHistory(rules, '2026-10-01', rows, []).length, 4)
  assert.deepEqual(coreChangeHistory([], '2026-10-01', rows, []), [])
})

// 2026-09-14 is a Monday. Cycle runs 16 weeks unless ended.
function cycle(overrides = {}) {
  return {
    id: 1,
    name: 'Primo Run 1',
    start_date: '2026-09-14',
    planned_weeks: 16,
    actual_end: null,
    compounds: [{ compound: 'Methenolone Enanthate', dose: 200, unit: 'mg', weekdays: [1, 4], fromWeek: 1, toWeek: null }],
    ...overrides
  }
}

/** Daily journal rows from `from` (inclusive) for `days`, weight from a per-day function. */
function weightRows(from, days, valueAt) {
  return Array.from({ length: days }, (_, i) => ({
    date: shiftDays(from, i),
    weight_lbs: valueAt(i)
  }))
}

function weightSignal(c, today, rows) {
  return computeCycleSignals(c, today, rows, []).find(s => s.key === 'weight')
}

test('upcoming cycle reports the forming baseline, no delta', () => {
  const rows = weightRows('2026-08-17', 28, () => 163)
  const s = weightSignal(cycle(), '2026-09-02', rows)
  assert.equal(s.state, 'baseline')
  assert.equal(s.baseline, 163)
  assert.equal(s.current, null)
  assert.equal(s.delta, null)
})

test('steady inside the noise floor, watch at 1x, flagged at 2x adverse', () => {
  const base = weightRows('2026-08-17', 28, () => 163) // baseline window
  const today = '2026-10-12' // day 29 of the cycle
  const onCycle = level => weightRows('2026-09-29', 14, () => level) // full current window

  assert.equal(weightSignal(cycle(), today, [...base, ...onCycle(164)]).state, 'steady') // +1 < 2.5
  const watch = weightSignal(cycle(), today, [...base, ...onCycle(166)]) // +3 >= 1x
  assert.equal(watch.state, 'watch')
  assert.equal(watch.adverse, true) // weight moves are watch-worthy in either direction
  assert.equal(weightSignal(cycle(), today, [...base, ...onCycle(168.5)]).state, 'flagged') // +5.5 >= 2x
})

test('weight rate escalates a small level delta — the water-retention tell', () => {
  const base = weightRows('2026-08-17', 28, () => 163)

  // A ramp only one week old: the week-avg-vs-week-avg rate reads about half the slope
  // (the prior week was still flat), so 0.4 lbs/day one week in = ~1.6 lbs/wk → watch.
  const oneWeek = weightRows('2026-09-29', 14, i => (i < 7 ? 163 : 163 + (i - 6) * 0.4))
  const early = weightSignal(cycle(), '2026-10-12', [...base, ...oneWeek])
  assert.equal(early.ratePerWeek, 1.6)
  assert.equal(early.state, 'watch')

  // Sustained across the full window, the same slope reads true (0.4/day → 2.8 lbs/wk)
  // and flags even though the 14-day level average is barely past one noise threshold.
  const sustained = weightRows('2026-09-29', 14, i => 163 + i * 0.4)
  const s = weightSignal(cycle(), '2026-10-12', [...base, ...sustained])
  assert.equal(s.ratePerWeek, 2.8)
  assert.equal(s.state, 'flagged')
})

test('a strong move in the GOOD direction caps at watch and is not adverse', () => {
  const mk = (date, hrv) => ({ date, hrv })
  const base = Array.from({ length: 28 }, (_, i) => mk(shiftDays('2026-08-17', i), 40))
  const better = Array.from({ length: 14 }, (_, i) => mk(shiftDays('2026-09-29', i), 58)) // +18 = >2x of 7
  const s = computeCycleSignals(cycle(), '2026-10-12', [...base, ...better], []).find(x => x.key === 'hrv')
  assert.equal(s.state, 'watch')
  assert.equal(s.adverse, false)

  const worse = Array.from({ length: 14 }, (_, i) => mk(shiftDays('2026-09-29', i), 22)) // −18
  const bad = computeCycleSignals(cycle(), '2026-10-12', [...base, ...worse], []).find(x => x.key === 'hrv')
  assert.equal(bad.state, 'flagged')
  assert.equal(bad.adverse, true)
})

test('sparse windows produce no-data, never a false flag', () => {
  const rows = [
    { date: '2026-09-01', weight_lbs: 163 }, // 1 baseline point < MIN_POINTS
    ...weightRows('2026-09-29', 14, () => 170)
  ]
  const s = weightSignal(cycle(), '2026-10-12', rows)
  assert.equal(s.state, 'no-data')
  assert.equal(s.current, 170)
  assert.equal(s.delta, null)
})

test('a finished cycle reads its last two weeks, not today', () => {
  const c = cycle({ actual_end: '2026-10-19' })
  const base = weightRows('2026-08-17', 28, () => 163)
  const during = weightRows('2026-10-06', 14, () => 166.5) // last 14 days of the cycle: +3.5 = 1.4x
  const after = weightRows('2026-10-20', 30, () => 180) // post-cycle rebound must NOT count
  const s = weightSignal(c, '2026-11-25', [...base, ...during, ...after])
  assert.equal(s.current, 166.5)
  assert.equal(s.state, 'watch')
})

test('health metrics flow from the second source; recovery drop flags', () => {
  const mk = (date, recovery_score) => ({ date, recovery_score })
  const health = [
    ...Array.from({ length: 28 }, (_, i) => mk(shiftDays('2026-08-17', i), 60)),
    ...Array.from({ length: 14 }, (_, i) => mk(shiftDays('2026-09-29', i), 42)) // −18 = >2x of 8
  ]
  const s = computeCycleSignals(cycle(), '2026-10-12', [], health).find(x => x.key === 'recovery')
  assert.equal(s.state, 'flagged')
  assert.equal(s.adverse, true)
})

test('activeSignals surfaces flagged before watch; shorthand formats signed deltas', () => {
  const base = weightRows('2026-08-17', 28, () => 163)
  const heavy = weightRows('2026-09-29', 14, () => 169) // +6 flagged
  const mkH = (date, hrv, bp) => ({ date, hrv, bp_systolic: bp })
  const vitals = [
    ...Array.from({ length: 28 }, (_, i) => mkH(shiftDays('2026-08-17', i), 40, 120)),
    ...Array.from({ length: 14 }, (_, i) => mkH(shiftDays('2026-09-29', i), 33, 127)) // hrv −7 watch, bp +7 watch
  ]
  const journal = [...base, ...heavy].map((r, i) => ({ ...r, ...vitals[i] }))
  const signals = computeCycleSignals(cycle(), '2026-10-12', journal, [])
  const act = activeSignals(signals)
  assert.equal(act[0].key, 'weight')
  assert.ok(act.length >= 3)
  assert.match(signalShorthand(act[0]), /^Weight \+6 lbs$/)
})

test('spark marks where the cycle starts', () => {
  const rows = [...weightRows('2026-08-17', 28, () => 163), ...weightRows('2026-09-14', 5, () => 164)]
  const s = weightSignal(cycle(), '2026-09-18', rows)
  assert.equal(s.spark.length, 33)
  assert.equal(s.sparkStartIdx, 28)
})
