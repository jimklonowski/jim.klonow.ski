// The body off its own baseline (shared/utils/offBaseline.ts) — audit #44 item 84: skin temp,
// breathing rate and resting HR, each against its own 28 nights; two of them off together.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DRAW_CAUTION_DAYS, MIN_BASELINE_NIGHTS, drawCautionFor, drawIsClose, offBaseline, offBaselineFact, offBaselineLine, offBaselineWeekFact
} from '../shared/utils/offBaseline.ts'
import { shiftDays } from '../shared/utils/dates.ts'

const NIGHT = '2026-12-10'
/** `n` nights before NIGHT, alternating a little around the given levels (a real baseline moves). */
function history(n, { temp = 33.4, resp = 15, rhr = 55, appleResp = null, journalRhr = null } = {}) {
  const health = []
  const journal = []
  for (let i = 1; i <= n; i++) {
    const date = shiftDays(NIGHT, -i)
    const w = i % 2 ? 1 : -1
    health.push({ date, skin_temp_c: temp == null ? null : temp + 0.1 * w, whoop_resp_rate: resp == null ? null : resp + 0.2 * w, resp_rate: appleResp == null ? null : appleResp + 0.3 * w, whoop_rhr: rhr == null ? null : rhr + w })
    if (journalRhr != null) journal.push({ date, rhr: journalRhr + 2 * w })
  }
  return { health, journal }
}
const tonight = (over, h) => ({ journal: h.journal, health: [...h.health, { date: NIGHT, ...over }] })

test('two of the three well over their own baseline is the cue; the third holding does not stop it', () => {
  const { journal, health } = tonight({ skin_temp_c: 34.3, whoop_resp_rate: 16.6, whoop_rhr: 56 }, history(28))
  const o = offBaseline(journal, health, NIGHT)
  assert.equal(o.night, NIGHT)
  assert.deepEqual(o.signals.map(s => [s.key, s.device, s.off]), [['temp', 'Whoop', true], ['resp', 'Whoop', true], ['rhr', 'Whoop', false]])
  assert.equal(o.flagged, true)
  assert.equal(offBaselineLine(o), 'skin temp +0.9 °C (8.8 SD) · breathing rate +1.6 br/min (7.9 SD)')
  assert.equal(offBaselineFact(o), 'Body off its baseline the night before 2026-12-10 (each signal against its own last 28 nights; off = 2 SD and a clear rise over it): skin temp +0.9 °C (8.8 SD); breathing rate +1.6 br/min (7.9 SD); resting HR held (+1 bpm).')
})

test('one signal off is not the pattern, and only rises count', () => {
  const h = history(28)
  assert.equal(offBaseline(...Object.values(tonight({ skin_temp_c: 34.3, whoop_resp_rate: 15, whoop_rhr: 55 }, h)), NIGHT).flagged, false)
  // A cool, slow night — far under baseline — is not a fever.
  const low = offBaseline(...Object.values(tonight({ skin_temp_c: 32.4, whoop_resp_rate: 13, whoop_rhr: 48 }, h)), NIGHT)
  assert.deepEqual(low.off, [])
  assert.equal(low.flagged, false)
  assert.equal(offBaselineFact(low), '', 'nothing to say')
})

test('a rise must clear both the spread and the signal\'s own floor', () => {
  // A dead-flat baseline: 2 SD of nothing is nothing, so the floor decides.
  const flat = { health: Array.from({ length: 28 }, (_, i) => ({ date: shiftDays(NIGHT, -i - 1), skin_temp_c: 33.4, whoop_resp_rate: 15, whoop_rhr: 55 })), journal: [] }
  const small = offBaseline(flat.journal, [...flat.health, { date: NIGHT, skin_temp_c: 33.8, whoop_resp_rate: 15.8, whoop_rhr: 59 }], NIGHT)
  assert.equal(small.flagged, false, '+0.4 °C, +0.8 br/min, +4 bpm: under every floor')
  assert.equal(small.signals[0].z, null, 'no SD to count in')
  const clear = offBaseline(flat.journal, [...flat.health, { date: NIGHT, skin_temp_c: 33.9, whoop_resp_rate: 16, whoop_rhr: 60 }], NIGHT)
  assert.equal(clear.off.length, 3)
  // A wide baseline: the floor is cleared but not 2 SD.
  const wide = history(28, { journalRhr: 60, rhr: null })
  for (const [i, e] of wide.journal.entries()) e.rhr = 60 + (i % 2 ? 6 : -6)
  const o = offBaseline([...wide.journal, { date: NIGHT, rhr: 67 }], [...wide.health, { date: NIGHT, skin_temp_c: 34.3 }], NIGHT)
  assert.deepEqual(o.signals.find(s => s.key === 'rhr').off, false, '+7 bpm on a ±6 baseline is inside 2 SD')
})

test('each signal reads one source: Whoop first, Apple when Whoop has no baseline of its own', () => {
  // Whoop's breathing rate only began last week; Apple has the month. No Whoop resting HR at all.
  const h = history(28, { resp: null, rhr: null, appleResp: 14, journalRhr: 58 })
  for (const r of h.health.slice(0, 6)) r.whoop_resp_rate = 15
  const o = offBaseline([...h.journal, { date: NIGHT, rhr: 66 }], [...h.health, { date: NIGHT, skin_temp_c: 34.3, whoop_resp_rate: 17, resp_rate: 16 }], NIGHT)
  assert.deepEqual(o.signals.map(s => [s.key, s.device, s.n]), [['temp', 'Whoop', 28], ['resp', 'Apple', 28], ['rhr', 'Apple', 28]])
  assert.equal(o.flagged, true)
})

test('a baseline needs 14 nights, two signals must be readable, and a morning not yet synced reads the night before', () => {
  const short = history(MIN_BASELINE_NIGHTS - 1)
  assert.equal(offBaseline(...Object.values(tonight({ skin_temp_c: 35, whoop_resp_rate: 18, whoop_rhr: 70 }, short)), NIGHT), null)
  const enough = history(MIN_BASELINE_NIGHTS)
  assert.equal(offBaseline(...Object.values(tonight({ skin_temp_c: 35, whoop_resp_rate: 18, whoop_rhr: 70 }, enough)), NIGHT).flagged, true)
  // Only skin temp tonight: one signal read is not enough to call anything.
  assert.equal(offBaseline(...Object.values(tonight({ skin_temp_c: 35 }, history(28))), NIGHT), null)
  // Nothing filed this morning yet: the night before is read, and named.
  const h = history(28)
  const o = offBaseline([], h.health, NIGHT)
  assert.equal(o.night, shiftDays(NIGHT, -1))
  assert.equal(offBaseline([], h.health, shiftDays(NIGHT, 2)), null, 'two mornings without a reading: no night to read')
})

test('the caution goes beside a draw in the next three days, today included, on a flagged night only', () => {
  const o = offBaseline(...Object.values(tonight({ skin_temp_c: 34.3, whoop_resp_rate: 16.6, whoop_rhr: 56 }, history(28))), NIGHT)
  assert.equal(drawIsClose(NIGHT, NIGHT), true)
  assert.equal(drawIsClose(shiftDays(NIGHT, DRAW_CAUTION_DAYS), NIGHT), true)
  assert.equal(drawIsClose(shiftDays(NIGHT, DRAW_CAUTION_DAYS + 1), NIGHT), false)
  assert.equal(drawIsClose(shiftDays(NIGHT, -1), NIGHT), false, 'a draw already past is not this')
  assert.equal(drawCautionFor(o, shiftDays(NIGHT, 2), NIGHT), o)
  assert.equal(drawCautionFor(o, shiftDays(NIGHT, 9), NIGHT), null)
  assert.equal(drawCautionFor({ ...o, flagged: false }, NIGHT, NIGHT), null)
  assert.equal(drawCautionFor(null, NIGHT, NIGHT), null)
})

test('the week names each night that ran off once, and says nothing when none did', () => {
  const h = history(28)
  const health = [...h.health, { date: NIGHT, skin_temp_c: 34.3, whoop_resp_rate: 16.6, whoop_rhr: 56 }]
  // The day after has no reading: it falls back to NIGHT, which must not be named twice.
  const days = [shiftDays(NIGHT, -1), NIGHT, shiftDays(NIGHT, 1)].map(date => ({ date, read: offBaseline([], health, date) }))
  assert.equal(offBaselineWeekFact(days), 'Nights the body ran off its baseline (two or more of skin temp, breathing rate and resting HR at 2 SD and a clear rise over their own last 28 nights; 2 nights of the week could be read): 2026-12-10 (skin temp +0.9 °C (8.8 SD), breathing rate +1.6 br/min (7.9 SD)).')
  assert.equal(offBaselineWeekFact([{ date: NIGHT, read: offBaseline([], h.health, shiftDays(NIGHT, -1)) }]), '')
})
