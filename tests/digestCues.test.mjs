// The digests' extra fact lines (shared/utils/digestCues.ts) — audit #44 item 82: the readiness
// cue, the night's bedtime against the nights before it, and the weekly scorecard's rows, as the
// plain lines the prompt hands the model.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SCORECARD_FACT_HEAD, bedtimeClock, bedtimeDayFact, readinessDayFact, readinessWeekFact, scorecardFactLines } from '../shared/utils/digestCues.ts'
import { readiness } from '../shared/utils/readiness.ts'
import { bedtimeStats } from '../shared/utils/weeklyScorecard.ts'
import { shiftDays } from '../shared/utils/dates.ts'
import { dailyDigestPrompt, weeklyDigestPrompt } from '../server/utils/digestPrompts.ts'
import { AS_NEEDED, RULES, STANDING } from './_fixtures/protocol.mjs'
import { GOALS } from './_fixtures/context.mjs'

const TODAY = '2026-11-12'
const back = (days, value) => Array.from({ length: days }, (_, i) => ({ date: shiftDays(TODAY, -(i + 1)), ...value(i + 1) }))
// A month of strain at 10 with the last week at `recent`; a month of HRV at 48/52, then today's.
const strain = recent => back(28, n => ({ strain: n <= 7 ? recent : 10 }))
const hrv = today => [...back(28, n => ({ hrv: n % 2 ? 48 : 52 })), { date: TODAY, hrv: today }]
/** A night that began at `clock` Central, as the watch prints it (local time with its offset). */
const night = clock => `2026-11-10 ${clock}:00 -0600`

test('a bedtime is read off the clock, across midnight', () => {
  assert.equal(bedtimeClock(11 * 60 + 30), '23:30')
  assert.equal(bedtimeClock(12 * 60 + 30), '00:30')
  assert.equal(bedtimeClock(9 * 60 + 59.6), '22:00', 'rounded to the minute before it is split')
  // 23:30 and 00:30 average to midnight, not to noon.
  const s = bedtimeStats([night('23:30'), '2026-11-11 00:30:00 -0600', night('23:30'), '2026-11-12 00:30:00 -0600'])
  assert.deepEqual([s.n, bedtimeClock(s.mean), Math.round(s.sd)], [4, '00:00', 30])
  assert.equal(bedtimeStats([night('23:30'), night('23:40'), null, 'garbled']), null, 'two readable nights are no average')
})

test('the night\'s bedtime is set against the nights before it', () => {
  const prior = [night('23:00'), night('23:10'), night('23:20'), night('23:30')]
  // Whoop writes the instant in UTC: 05:40Z is 23:40 in Chicago in November.
  assert.equal(bedtimeDayFact('2026-11-12T05:40:00.000Z', prior),
    'Bedtime (when the night\'s sleep began): 23:40 — 25 min later than the average of the 4 nights before it on file (23:15, varying ±11 min)')
  assert.match(bedtimeDayFact(night('22:30'), prior), /: 22:30 — 45 min earlier than the average of the 4 nights/)
  assert.match(bedtimeDayFact(night('23:20'), prior), /: 23:20 — about the same as the average of the 4 nights/)
  // Too few earlier nights for an average: the clock alone. No start on file: no line.
  assert.equal(bedtimeDayFact(night('23:40'), prior.slice(0, 2)), 'Bedtime (when the night\'s sleep began): 23:40')
  assert.equal(bedtimeDayFact(null, prior), '')
  assert.equal(bedtimeDayFact('no clock in this', prior), '')
})

test('the day\'s readiness cue is the home page\'s headline and its reasons', () => {
  const easy = readinessDayFact(readiness(hrv(44), strain(16), TODAY))
  assert.match(easy, /^Readiness cue for the day \(the home page's call, from HRV against its 28-day baseline and the last 7 days' strain against the last 28\): easy day — HRV 44 ms is 2\.9 SD under your 28-day 50; 7-day strain 16\.0 is 1\.39× your 4-week 11\.5$/)
  const room = readinessDayFact(readiness(hrv(50), strain(6), TODAY))
  assert.match(room, /: room to push — HRV 50 ms is at your 28-day 50; 7-day strain 6\.0 is 0\.67× your 4-week 9\.0$/)
  // One signal alone still makes a cue, and says only what it has.
  assert.match(readinessDayFact(readiness(hrv(50), [], TODAY)), /: good to train — HRV 50 ms is at your 28-day 50$/)
})

test('a week of cues names the days that called for holding back and counts the rest', () => {
  const cue = (h, s) => readiness(hrv(h), strain(s), TODAY)
  const week = [
    { date: '2026-11-09', cue: cue(50, 10) },
    { date: '2026-11-10', cue: cue(44, 10) },
    // A week at 15 in a month averaging 11.25 is 1.33×: building, short of a spike.
    { date: '2026-11-11', cue: cue(50, 15) },
    { date: '2026-11-12', cue: cue(44, 16) },
    { date: '2026-11-13', cue: cue(50, 6) },
    { date: '2026-11-14', cue: null },
    { date: '2026-11-15', cue: cue(50, 10) }
  ]
  assert.equal(readinessWeekFact(week),
    'Readiness cue by day (the home page\'s call, from HRV against its 28-day baseline and the last 7 days\' strain against the last 28): easy day on 2 (Tue Nov 10, Thu Nov 12); steady day on 1 (Wed Nov 11); good to train on 2; room to push on 1; no cue on 1 (not enough history)')
  assert.equal(readinessWeekFact(week.map(d => ({ ...d, cue: null }))), '', 'no cue all week: no line')
  assert.equal(readinessWeekFact([]), '')
})

test('the scorecard\'s rows are handed over as the table prints them', () => {
  const rows = [
    { key: 'training', label: 'Training', value: '3 sessions', detail: '180 min across 3 days · 2 walks, commutes or the like not counted', tone: 'ok' },
    { key: 'soda', label: 'Soda', value: '0', detail: 'a clean week', tone: 'ok' },
    { key: 'steps', label: 'Steps', value: '8,000/day', detail: '', tone: 'muted' }
  ]
  assert.deepEqual(scorecardFactLines(rows), [
    '- Training: 3 sessions — 180 min across 3 days · 2 walks, commutes or the like not counted',
    '- Soda: 0 — a clean week',
    '- Steps: 8,000/day'
  ])
  assert.deepEqual(scorecardFactLines([]), [])
})

// The reverse of the fault audit #44 item 33 found (prompts citing lines the sheet never
// printed): every line this file adds is one the prompt says how to read.
test('the prompts say how to read each of these lines', () => {
  const protocol = { rules: RULES, standing: STANDING, asNeeded: AS_NEEDED, supplements: [] }
  const daily = dailyDigestPrompt('2026-11-19', 'x', '', protocol, GOALS)
  const weekly = weeklyDigestPrompt('2026-11-08', '2026-11-14', 'x', '', protocol, GOALS)
  for (const prompt of [daily, weekly]) {
    for (const name of ['Readiness cue', 'Bedtime', 'Steps']) assert.ok(prompt.includes(`"${name}"`), `${name} is explained`)
  }
  assert.ok(weekly.includes('"Scorecard" block'), 'the weekly is told what the block is')
  assert.ok(!daily.includes('"Scorecard"'), 'a daily has no scorecard to be told about')
  assert.ok(SCORECARD_FACT_HEAD.startsWith('Scorecard — '), 'and the block opens with the name the prompt uses')
  assert.ok(readinessDayFact(readiness(hrv(50), strain(10), TODAY)).startsWith('Readiness cue '))
  assert.ok(bedtimeDayFact(night('23:00'), []).startsWith('Bedtime '))
})
