// Marker goals and the draws that decide them (shared/utils/goalDraws.ts) — audit #44 item 67.
// Made-up figures throughout: a run gated by three goals, two dose cuts with their turnover
// windows, and a course that moves the lipids.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decidingDraws, goalDeadline, goalDrawCleanDate, goalDrawLines, goalDrawText, goalDrawWarns, goalsInPlay } from '../shared/utils/goalDraws.ts'
import { cleanReadOn, goalVerdict } from '../shared/utils/markerGoals.ts'
import { dueCounts, markersDue } from '../shared/utils/retest.ts'

const TODAY = '2026-12-02'
const goal = (id, over = {}) => ({ id, marker: 'hematocrit', comparator: 'below', target: 50, by_date: null, cycle_id: 7, stated: '2026-10-23', note: null, created_at: 'x', ...over })
const draw = (date, markers) => ({ date, markers })
const plan = (id, date, over = {}) => ({ id, date, lab: 'Quest', panel: null, fasting: true, purpose: null, cycle_id: null, checkpoint_key: null, labs_date: null, created_at: '2026-10-01T00:00:00Z', ...over })
const run = (over = {}) => ({ id: 7, name: 'Spring run', start_date: '2027-04-05', planned_weeks: 12, compounds: [], ...over })
const fmt = d => `<${d}>`

// The turnover windows after two dose cuts; the later one closes Feb 20.
const windows = [
  { from: '2026-08-24', to: '2026-12-21', change: 'T 100→75 mg' },
  { from: '2026-10-24', to: '2027-02-20', change: 'hCG 300→250 IU' }
]
// A course that moves LDL from Nov 7 to Sep 19, 2027 (its tail included); nothing else.
const course = { from: '2026-11-07', to: '2027-09-19' }
const evidenceFor = marker => ({
  windows,
  phlebotomies: [],
  confoundedBy: date => (marker === 'ldl' && date >= course.from && date <= course.to ? 'Somedrug' : null),
  confoundedUntil: date => (marker === 'ldl' && date >= course.from && date <= course.to ? { compound: 'Somedrug', until: course.to, open: false } : null)
})
const draws = [
  draw('2026-08-15', { hematocrit: 50.9, estradiol: 106, ldl: 96 }),
  draw('2026-10-17', { hematocrit: 51.7, estradiol: 126 })
]
const hct = goal(1)
const e2 = goal(2, { marker: 'estradiol', target: 100 })
const e2Met = goal(3, { marker: 'estradiol', target: 150 })
const ldl = goal(4, { marker: 'ldl', target: 100, cycle_id: null })

test('a clean read on a date: the same rules a verdict sets a reading aside by, and it agrees with the verdict to the day', () => {
  const inWindow = cleanReadOn('hematocrit', '2027-01-05', evidenceFor('hematocrit'))
  assert.deepEqual(inWindow, { from: '2027-02-21', blockedBy: null, causes: ['red cells are still turning over after hCG 300→250 IU'] })
  assert.deepEqual(cleanReadOn('hematocrit', '2027-02-21', evidenceFor('hematocrit')), { from: '2027-02-21', blockedBy: null, causes: [] })
  // Estradiol is no red-cell marker and nothing on file moves it: any day is clean.
  assert.deepEqual(cleanReadOn('estradiol', '2027-01-05', evidenceFor('estradiol')), { from: '2027-01-05', blockedBy: null, causes: [] })
  // On the course: the day after its span ends. A medication with no end date gives no day at all.
  assert.deepEqual(cleanReadOn('ldl', '2027-01-05', evidenceFor('ldl')), { from: '2027-09-20', blockedBy: null, causes: ['Somedrug moves this marker'] })
  assert.deepEqual(cleanReadOn('ldl', '2027-01-05', { confoundedUntil: () => ({ compound: 'Somedrug', until: null, open: true }) }), { from: null, blockedBy: 'Somedrug', causes: ['Somedrug moves this marker'] })
  // A phlebotomy 20 days before: clean 57 days after it.
  const visit = { id: 1, date: '2027-03-01', kind: 'donation', ml: 500, pre_hgb: null, notes: null, created_at: 'x' }
  assert.deepEqual(cleanReadOn('ferritin', '2027-03-21', { phlebotomies: [visit] }), { from: '2027-04-27', blockedBy: null, causes: ['blood was taken out inside the last 56 days'] })
  // The verdict's "first clean read" is this, asked of today.
  assert.equal(goalVerdict(hct, draws, TODAY, evidenceFor('hematocrit')).cleanFrom, cleanReadOn('hematocrit', TODAY, evidenceFor('hematocrit')).from)
})

test('a course whose schedule row has no end date: the day after its planned end and tail is clean when asked from today', () => {
  // What the real record looks like: the cycle dates the course (and its tail) to Sep 19, and
  // the schedule row beside it is still open — so on Sep 20 only the open row covers the marker.
  const open = () => ({ confoundedUntil: date => (date < '2026-11-07' ? null : date <= '2027-09-19' ? { compound: 'Somedrug', until: '2027-09-19', open: true } : { compound: 'Somedrug', until: null, open: true }) })
  // Asked on the day itself, nothing says the row has ended: no day can be named.
  assert.deepEqual(cleanReadOn('ldl', '2027-09-20', open()), { from: null, blockedBy: 'Somedrug', causes: ['Somedrug moves this marker'] })
  // Asked from today, the plan is taken at its word — the date the verdict itself names.
  assert.deepEqual(cleanReadOn('ldl', '2027-09-20', open(), TODAY), { from: '2027-09-20', blockedBy: null, causes: [] })
  assert.equal(cleanReadOn('ldl', '2027-03-01', open(), TODAY).from, '2027-09-20')
  const over = { ...ldl, target: 90 }
  assert.equal(goalVerdict(over, draws, TODAY, open()).cleanFrom, '2027-09-20')
  const d = decidingDraws([over], [], draws, [plan(1, '2027-09-22')], TODAY, open)[0]
  assert.deepEqual([d.date, d.planned.id, d.blocked.length], ['2027-09-20', 1, 0])
  assert.deepEqual(goalDrawLines('2027-09-20', [over], [], draws, TODAY, open).map(l => l.clean), [true])
  assert.deepEqual(goalDrawLines('2027-09-19', [over], [], draws, TODAY, open).map(l => [l.clean, l.cleanFrom]), [[false, '2027-09-20']])
  // A medication that only starts later is read on the date: open-ended, it blocks; dated, it has a day.
  const later = { confoundedUntil: date => (date >= '2027-01-01' ? { compound: 'Otherdrug', until: null, open: true } : null) }
  assert.equal(cleanReadOn('ldl', '2027-02-01', later, TODAY).blockedBy, 'Otherdrug')
  assert.equal(cleanReadOn('ldl', '2026-12-20', later, TODAY).from, '2026-12-20')
  // A past date is asked of itself.
  assert.equal(cleanReadOn('ldl', '2026-11-20', open(), TODAY).from, '2027-09-20')
})

test('goals in play: stated by the day, and standing or gating a cycle that is not over', () => {
  const done = run({ id: 9, name: 'Old run', start_date: '2026-06-01', planned_weeks: 8 })
  const goals = [hct, ldl, goal(5, { cycle_id: 9 }), goal(6, { stated: '2026-12-10' }), goal(8, { cycle_id: 99 })]
  assert.deepEqual(goalsInPlay(goals, [run(), done], TODAY).map(g => g.id), [1, 4])
  assert.deepEqual(goalsInPlay(goals, [run(), done], '2026-12-10').map(g => g.id), [1, 4, 6])
})

test('a goal is late after its by-date, or once the cycle it gates has started — whichever is first', () => {
  assert.equal(goalDeadline(ldl, [run()], TODAY), null, 'a standing goal with no date has none')
  assert.deepEqual(goalDeadline(hct, [run()], TODAY), { last: '2027-04-04', what: 'cycle', date: '2027-04-05', name: 'Spring run' })
  assert.deepEqual(goalDeadline({ ...hct, by_date: '2027-03-01' }, [run()], TODAY), { last: '2027-03-01', what: 'goal', date: '2027-03-01' })
  // A pencilled-in cycle has no first day to be late for; one under way is no longer waiting.
  assert.equal(goalDeadline(hct, [run({ start_precision: 'month' })], TODAY), null)
  assert.equal(goalDeadline(hct, [run({ start_date: '2026-11-01' })], TODAY), null)
})

test('the form: a date inside the turnover window warns, with the cause and the first clean read', () => {
  const lines = goalDrawLines('2027-01-05', [hct, e2, e2Met, ldl], [run()], draws, TODAY, evidenceFor)
  // Too-early lines lead; the met estradiol goal on a clean day is not listed at all.
  assert.deepEqual(lines.map(l => [l.goal.id, l.status, l.clean, l.cleanFrom]), [
    [1, 'too-early', false, '2027-02-21'],
    [4, 'met', false, '2027-09-20'],
    [2, 'not-met', true, null]
  ])
  assert.deepEqual(lines.map(goalDrawWarns), [true, true, false])
  assert.equal(goalDrawText(lines[0], 'Hematocrit under 50 %', fmt), 'Hematocrit under 50 % — too early: red cells are still turning over after hCG 300→250 IU. A reading that day decides nothing; first clean read <2027-02-21>.')
  // A met goal is listed only because the reading would unseat it — and says so.
  assert.equal(goalDrawText(lines[1], 'LDL under 100 mg/dL', fmt), 'LDL under 100 mg/dL — too early: Somedrug moves this marker. A reading that day decides nothing; first clean read <2027-09-20>. It is MET now, and that reading would leave it undecided.')
  assert.equal(goalDrawText(lines[2], 'Estradiol under 100 pg/mL', fmt), 'Estradiol under 100 pg/mL — a clean read that day')
  // One click clears them all: the latest of the first clean days.
  assert.equal(goalDrawCleanDate(lines), '2027-09-20')
  assert.equal(goalDrawCleanDate(goalDrawLines('2027-01-05', [hct, e2], [run()], draws, TODAY, evidenceFor)), '2027-02-21')
})

test('the form: a clean date says so, a date after the cycle starts says that, and a blocked marker names no day', () => {
  const clean = goalDrawLines('2027-02-24', [hct, e2, e2Met], [run()], draws, TODAY, evidenceFor)
  assert.deepEqual(clean.map(l => [l.goal.id, l.clean, l.late]), [[1, true, null], [2, true, null]])
  assert.equal(goalDrawCleanDate(clean), null)
  const late = goalDrawLines('2027-04-05', [hct], [run()], draws, TODAY, evidenceFor)
  assert.equal(goalDrawWarns(late[0]), true)
  assert.equal(goalDrawText(late[0], 'Hematocrit under 50 %', fmt), 'Hematocrit under 50 % — a clean read, but not before Spring run starts on <2027-04-05>')
  const byDate = goalDrawLines('2027-03-02', [{ ...e2, by_date: '2027-03-01' }], [run()], draws, TODAY, evidenceFor)
  assert.equal(goalDrawText(byDate[0], 'E2', fmt), 'E2 — a clean read, but after the goal\'s <2027-03-01> date')
  const open = () => ({ confoundedUntil: () => ({ compound: 'Somedrug', until: null, open: true }) })
  const blocked = goalDrawLines('2027-01-05', [{ ...ldl, target: 90 }], [], draws, TODAY, open)
  assert.deepEqual([blocked[0].clean, blocked[0].cleanFrom, blocked[0].blockedBy], [false, null, 'Somedrug'])
  assert.equal(goalDrawText(blocked[0], 'LDL', fmt), 'LDL — too early: Somedrug moves this marker. A reading that day decides nothing; no clean read while Somedrug is on the protocol.')
  // No goals, no lines.
  assert.deepEqual(goalDrawLines('2027-01-05', [], [run()], draws, TODAY, evidenceFor), [])
})

test('the deciding draw: the first day every waiting goal of a gated cycle reads cleanly', () => {
  const [d, ...rest] = decidingDraws([hct, e2, e2Met], [run()], draws, [], TODAY, evidenceFor)
  assert.equal(rest.length, 0)
  assert.equal(d.cycle.name, 'Spring run')
  assert.equal(d.total, 3)
  assert.deepEqual(d.waiting.map(v => v.goal.id), [1, 2])
  assert.deepEqual([d.date, d.late, d.planned, d.blocked.length], ['2027-02-21', false, null, 0])
  assert.deepEqual(d.deadline, { last: '2027-04-04', what: 'cycle', date: '2027-04-05', name: 'Spring run' })
  // Estradiol alone could be drawn today: the window is hematocrit's.
  assert.equal(decidingDraws([e2], [run()], draws, [], TODAY, evidenceFor)[0].date, TODAY)
  // Every goal met: nothing left to draw for.
  assert.deepEqual(decidingDraws([e2Met], [run()], draws, [], TODAY, evidenceFor), [])
  assert.deepEqual(decidingDraws([], [run()], draws, [], TODAY, evidenceFor), [])
})

test('the deciding draw: a plan counts only when its date is clean for every waiting goal', () => {
  const early = plan(1, '2027-01-05')
  const right = plan(2, '2027-02-24')
  assert.equal(decidingDraws([hct, e2], [run()], draws, [early], TODAY, evidenceFor)[0].planned, null, 'a draw booked inside the window does not decide')
  assert.equal(decidingDraws([hct, e2], [run()], draws, [early, right], TODAY, evidenceFor)[0].planned.id, 2)
  // Past its date, still waiting on results: it stays the deciding draw rather than asking for another.
  const waiting = decidingDraws([hct, e2], [run()], draws, [right], '2027-02-27', evidenceFor)[0]
  assert.deepEqual([waiting.date, waiting.planned.id], ['2027-02-27', 2])
  // Booked for after the cycle starts: counted, and late.
  const late = decidingDraws([hct, e2], [run()], draws, [plan(3, '2027-04-10')], TODAY, evidenceFor)[0]
  assert.deepEqual([late.planned.id, late.late], [3, true])
  // The first clean day itself is past a goal's by-date: late with nothing booked.
  assert.equal(decidingDraws([{ ...hct, by_date: '2027-02-01' }], [run()], draws, [], TODAY, evidenceFor)[0].late, true)
})

test('the deciding draw: a standing goal rides with each gated cycle, a blocked one is set apart, and with no gated cycle the standing goals are one group', () => {
  // LDL (standing) is met on a pre-course reading, so it waits on nothing.
  const met = decidingDraws([hct, ldl], [run()], draws, [], TODAY, evidenceFor)[0]
  assert.deepEqual([met.total, met.waiting.map(v => v.goal.id), met.date], [2, [1], '2027-02-21'])
  // Not met and on the course: the group waits for the later of the two.
  const over = { ...ldl, target: 90 }
  const both = decidingDraws([hct, over], [run()], draws, [], TODAY, evidenceFor)[0]
  assert.deepEqual([both.waiting.map(v => v.goal.id), both.date, both.late], [[1, 4], '2027-09-20', true])
  // A medication with no end date: that goal is blocked, and the rest keep their day.
  const open = marker => (marker === 'ldl' ? { confoundedUntil: () => ({ compound: 'Somedrug', until: null, open: true }) } : evidenceFor(marker))
  const blocked = decidingDraws([hct, over], [run()], draws, [], TODAY, open)[0]
  assert.deepEqual([blocked.waiting.map(v => v.goal.id), blocked.blocked.map(v => v.goal.id), blocked.date], [[1], [4], '2027-02-21'])
  const only = decidingDraws([over], [], draws, [], TODAY, open)[0]
  assert.deepEqual([only.cycle, only.waiting.length, only.blocked.length, only.date, only.planned], [null, 0, 1, null, null])
  // No cycle gated: one group, no cycle, no deadline.
  const standing = decidingDraws([over], [run()], draws, [], TODAY, evidenceFor)[0]
  assert.deepEqual([standing.cycle, standing.date, standing.deadline, standing.late], [null, '2027-09-20', null, false])
})

test('the home strip counts the markers due and the ones past their date', () => {
  const labs = [
    { date: '2026-08-15', markers: { hematocrit: 50.4, ferritin: 16, ldl: 102 } },
    { date: '2026-10-17', markers: { testosterone_total: 980, estradiol_sensitive: 126 } }
  ]
  // Dec 20: hematocrit and ferritin (42-day clocks from Aug 15) are overdue; T and estradiol are due Jan 15.
  const due = markersDue(labs, [], '2026-12-20')
  assert.deepEqual(dueCounts(due), { due: 4, overdue: 2, unbooked: 4 })
  // A plan covers a marker only up to 14 days past its due date: the two due in January, not the two long overdue.
  assert.deepEqual(dueCounts(markersDue(labs, [plan(1, '2026-12-22')], '2026-12-20')), { due: 4, overdue: 2, unbooked: 2 })
  assert.deepEqual(dueCounts([]), { due: 0, overdue: 0, unbooked: 0 })
})
