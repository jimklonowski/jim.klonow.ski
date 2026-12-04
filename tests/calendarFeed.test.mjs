// The calendar feed (shared/utils/calendarFeed.ts) — audit #43 item 58: which dated things
// become events, with what titles and alarms, and that the iCalendar text is well formed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GOAL_LEAD_ALARM, calendarEvents, escapeIcsText, foldIcsLine, renderIcs } from '../shared/utils/calendarFeed.ts'

const TODAY = '2026-11-09'
const plan = (id, date, over = {}) => ({ id, date, lab: 'Quest', panel: 'CBC + lipids', fasting: true, purpose: 'Is Hct under 52?\nLipids on the course', cycle_id: null, checkpoint_key: null, labs_date: null, created_at: '2026-11-01T00:00:00Z', ...over })
const lipids = date => ({ date, markers: { triglycerides: 90, ldl: 100, hematocrit: 50.1 } })
const course = {
  id: 4, name: 'Isotretinoin Course', start_date: '2026-11-07', start_precision: 'day', planned_weeks: 41, planned_days: null, actual_end: null,
  compounds: [{ compound: 'Isotretinoin', dose: 40, unit: 'mg', weekdays: [0, 1, 2, 3, 4, 5, 6], fromWeek: 1, toWeek: 41 }]
}
const primo = {
  id: 7, name: 'Primo spring', start_date: '2027-04-05', start_precision: 'day', planned_weeks: 16, planned_days: null, actual_end: null,
  compounds: [{ compound: 'Methenolone Enanthate', dose: 100, unit: 'mg', weekdays: [1, 4], fromWeek: 1, toWeek: 16 }]
}
const empty = { plans: [], labs: [], cycles: [], vaccinations: [], phlebotomies: [], journal: [] }
const byUid = events => Object.fromEntries(events.map(e => [e.uid, e]))

test('a planned draw: a generic all-day event with the evening-before alarm, and its prep days ahead of it', () => {
  const events = calendarEvents({ ...empty, plans: [plan(1, '2026-12-15')] }, TODAY, 'x.test')
  const by = byUid(events)
  const draw = by['draw-1@x.test']
  assert.equal(draw.summary, 'Lab draw', 'no lab or panel in the title')
  assert.equal(draw.start, '2026-12-15')
  assert.match(draw.description, /^Quest · CBC \+ lipids · fasting\n/)
  assert.match(draw.description, /Is Hct under 52\?\nLipids on the course/)
  assert.match(draw.description, /orals and supplements after the draw/, 'the day-of reminders fold into the draw')
  assert.equal(draw.alarm.trigger, '-PT4H')
  assert.match(draw.alarm.text, /fast from 20:00/)
  // Biotin three days out; training and the fast the day before, folded into one event.
  assert.equal(by['draw-prep-1-2026-12-12@x.test'].summary, 'Draw prep: hold biotin')
  const eve = by['draw-prep-1-2026-12-14@x.test']
  assert.equal(eve.summary, 'Draw prep: no hard training · fast from 20:00')
  assert.equal(eve.alarm.trigger, 'PT9H')
  assert.equal(events.length, 3)
  // Non-fasting: no fast anywhere.
  const dry = calendarEvents({ ...empty, plans: [plan(2, '2026-12-15', { fasting: false })] }, TODAY, 'x.test')
  assert.ok(dry.every(e => !/fast/.test(e.summary) && !/fast/.test(e.alarm?.text ?? '')))
  assert.equal(dry.find(e => e.uid.startsWith('draw-2')).alarm.text, 'Lab draw tomorrow: no hard training')
})

test('draws already fulfilled or long missed drop out; one past its date stays, marked, without an alarm; a prep day already gone is not re-listed', () => {
  const events = calendarEvents({
    ...empty,
    plans: [plan(1, '2026-10-17', { labs_date: '2026-10-17' }), plan(2, '2026-09-01'), plan(3, '2026-11-02'), plan(4, '2026-11-10')],
    labs: [lipids('2026-10-17')]
  }, TODAY, 'x.test')
  const uids = events.map(e => e.uid)
  assert.ok(!uids.includes('draw-1@x.test'), 'done')
  assert.ok(!uids.includes('draw-2@x.test'), 'missed')
  const overdue = events.find(e => e.uid === 'draw-3@x.test')
  assert.equal(overdue.summary, 'Lab draw (no results yet)')
  assert.equal(overdue.alarm, undefined)
  assert.ok(!uids.some(u => u.startsWith('draw-prep-3-')), 'its prep days are gone')
  // Tomorrow's draw: today is its eve, so today's prep still lists; the biotin day (Nov 7) is past.
  assert.ok(uids.includes('draw-prep-4-2026-11-09@x.test'))
  assert.ok(!uids.includes('draw-prep-4-2026-11-07@x.test'))
})

test('a cycle: start, end and its open checkpoint windows; a tentative plan dates nothing', () => {
  const events = calendarEvents({ ...empty, cycles: [primo] }, TODAY, 'x.test')
  const by = byUid(events)
  assert.deepEqual([by['cycle-start-7@x.test'].start, by['cycle-start-7@x.test'].summary, by['cycle-start-7@x.test'].description], ['2027-04-05', 'Cycle starts', 'Primo spring'])
  assert.equal(by['cycle-end-7@x.test'].start, '2027-07-25')
  const baseline = by['cycle-cp-7-baseline@x.test']
  assert.equal(baseline.summary, 'Cycle checkpoint: baseline draw')
  assert.equal(baseline.start, '2027-01-05', '90 days before the start')
  assert.equal(baseline.end, '2027-04-07', 'exclusive end: the day after start + 1')
  assert.ok(by['cycle-cp-7-mid@x.test'] && by['cycle-cp-7-end@x.test'] && by['cycle-cp-7-recovery@x.test'])
  assert.equal(calendarEvents({ ...empty, cycles: [{ ...primo, start_precision: 'quarter' }] }, TODAY, 'x.test').length, 0)
  // A window already open starts today, not in the past.
  const soon = calendarEvents({ ...empty, cycles: [{ ...primo, start_date: '2026-12-01' }] }, TODAY, 'x.test')
  assert.equal(byUid(soon)['cycle-cp-7-baseline@x.test'].start, TODAY)
})

test('the course: its rungs as "Course: …" events, the unbooked recheck as a window, no compound name anywhere', () => {
  const journal = [{ date: '2026-11-07', weight_lbs: 170.5, peptides: [{ compound: 'Isotretinoin', dose: 40, unit: 'mg' }] }, { date: '2026-11-08', peptides: [{ compound: 'Isotretinoin', dose: 40, unit: 'mg' }] }]
  const events = calendarEvents({ ...empty, cycles: [course], labs: [lipids('2026-10-17')], journal }, TODAY, 'x.test')
  const by = byUid(events)
  assert.ok(!by['course-4-start@x.test'], 'capsule one is behind us')
  assert.equal(by['course-4-recheck-window@x.test'].summary, 'Course: first recheck window')
  assert.deepEqual([by['course-4-recheck-window@x.test'].start, by['course-4-recheck-window@x.test'].end], ['2026-11-21', '2027-01-17'])
  assert.equal(by['course-4-lower@x.test'].summary, 'Course: lower target reached (projected)')
  assert.match(by['course-4-lower@x.test'].description, /150 mg\/kg: 11,595 mg/)
  assert.equal(by['course-4-end@x.test'].start, '2027-08-20')
  assert.equal(by['course-4-donation@x.test'].start, '2027-09-19')
  assert.equal(by['course-4-procedures@x.test'].start, '2028-02-16')
  assert.ok(events.every(e => !/isotretinoin|accutane/i.test(e.summary)), 'generic titles')
  // The course's cycle row adds no "Cycle starts/ends" of its own, but its checkpoints still list.
  assert.ok(!by['cycle-start-4@x.test'] && !by['cycle-end-4@x.test'])
  assert.ok(by['cycle-cp-4-end@x.test'])
  // With a recheck booked, the planned draw is the event and the window is not drawn.
  const booked = calendarEvents({ ...empty, cycles: [course], labs: [lipids('2026-10-17')], journal, plans: [plan(9, '2026-12-15', { cycle_id: 4 })] }, TODAY, 'x.test')
  assert.ok(!byUid(booked)['course-4-recheck-window@x.test'])
  assert.ok(byUid(booked)['draw-9@x.test'])
})

test('boosters due ahead and the CBC six weeks after a phlebotomy, dropped once a CBC is on file', () => {
  const vaccinations = [
    { id: 1, date: '2017-05-01', vaccine: 'Tdap', product: null, notes: null },
    { id: 2, date: '2026-10-01', vaccine: 'Influenza', product: 'Fluzone', notes: null }
  ]
  const phlebotomies = [{ id: 1, date: '2026-10-20', kind: 'therapeutic', ml: 450, pre_hgb: null, notes: null, created_at: 'x' }]
  const events = calendarEvents({ ...empty, vaccinations, phlebotomies }, TODAY, 'x.test')
  const by = byUid(events)
  // The UID is the booster FAMILY (Td and Tdap share the tetanus clock), the label the catalogue name.
  assert.equal(by['booster-tetanus@x.test'].start, '2027-05-01')
  assert.equal(by['booster-tetanus@x.test'].summary, 'Booster due')
  assert.match(by['booster-tetanus@x.test'].description, /^Tetanus \(Td\/Tdap\) — last dose 2017-05-01, every 10 years/)
  assert.equal(by['booster-influenza@x.test'].start, '2027-10-01')
  const cbc = by['phleb-retest-1@x.test']
  assert.equal(cbc.start, '2026-12-01')
  assert.equal(cbc.summary, 'CBC retest')
  // A Hct draw after the visit answers it; a visit whose six weeks are up is not re-listed.
  assert.ok(!byUid(calendarEvents({ ...empty, phlebotomies, labs: [lipids('2026-11-01')] }, TODAY, 'x.test'))['phleb-retest-1@x.test'])
  assert.equal(calendarEvents({ ...empty, phlebotomies: [{ ...phlebotomies[0], date: '2026-09-01' }] }, TODAY, 'x.test').length, 0)
  // Events come out in date order.
  assert.deepEqual(events.map(e => e.start), [...events.map(e => e.start)].sort())
})

test('a marker past its retest cadence with nothing booked gets an event; a nearby booking covers it (item 66)', () => {
  // Hct 50.1 on Oct 17 is flagged (≥ 50): 42 days → Nov 28, ahead of TODAY. LDL/trig unflagged: 180 days, out of the horizon.
  const events = calendarEvents({ ...empty, labs: [lipids('2026-10-17')] }, TODAY, 'x.test')
  const by = byUid(events)
  assert.deepEqual([by['retest-hematocrit@x.test'].start, by['retest-hematocrit@x.test'].summary], ['2026-11-28', 'Lab retest due'])
  assert.match(by['retest-hematocrit@x.test'].description, /^hematocrit — last drawn 2026-10-17, 42-day cadence while 50 or over$/)
  assert.ok(!by['retest-ldl@x.test'])
  // Overdue: dated today and marked.
  const late = byUid(calendarEvents({ ...empty, labs: [lipids('2026-09-01')] }, TODAY, 'x.test'))['retest-hematocrit@x.test']
  assert.deepEqual([late.start, late.summary], [TODAY, 'Lab retest overdue'])
  assert.match(late.description, /due 2026-10-13$/)
  // A draw booked within two weeks after the due date covers it: the draw is the event.
  const booked = byUid(calendarEvents({ ...empty, labs: [lipids('2026-10-17')], plans: [plan(1, '2026-12-05')] }, TODAY, 'x.test'))
  assert.ok(!booked['retest-hematocrit@x.test'] && booked['draw-1@x.test'])
})

test('the iCalendar text: CRLF, folded at 75 octets, escaped, all-day with an exclusive end, alarms attached', () => {
  const long = 'x'.repeat(100)
  assert.equal(foldIcsLine(long).split('\r\n').length, 2)
  assert.equal(foldIcsLine(long).split('\r\n')[1][0], ' ')
  // Multi-byte characters never split: 40 en dashes are 120 octets → 25 fit the first line.
  const dashes = foldIcsLine('–'.repeat(40)).split('\r\n')
  assert.equal(dashes[0], '–'.repeat(25))
  assert.equal(escapeIcsText('a, b; c\\d\nnext'), 'a\\, b\\; c\\\\d\\nnext')

  const ics = renderIcs([
    { uid: 'draw-1@x.test', start: '2026-12-15', summary: 'Lab draw', description: 'Quest · CBC, lipids; fasting\nline two', alarm: { trigger: '-PT4H', text: 'Lab draw tomorrow' } },
    { uid: 'cycle-cp-7-mid@x.test', start: '2027-05-20', end: '2027-06-10', summary: 'Cycle checkpoint: mid-cycle draw' }
  ], { name: 'Health calendar', now: new Date('2026-11-09T15:04:05Z') })
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'))
  assert.ok(!/[^\r]\n/.test(ics), 'every line break is CRLF')
  assert.ok(ics.split('\r\n').every(l => new TextEncoder().encode(l).length <= 75))
  assert.match(ics, /X-WR-CALNAME:Health calendar\r\n/)
  assert.match(ics, /REFRESH-INTERVAL;VALUE=DURATION:PT6H\r\n/)
  assert.match(ics, /DTSTAMP:20261109T150405Z\r\n/)
  assert.match(ics, /DTSTART;VALUE=DATE:20261215\r\nDTEND;VALUE=DATE:20261216\r\n/, 'one day: the exclusive end is the next day')
  assert.match(ics, /DTSTART;VALUE=DATE:20270520\r\nDTEND;VALUE=DATE:20270610\r\n/)
  assert.match(ics, /DESCRIPTION:Quest · CBC\\, lipids\\; fasting\\nline two\r\n/)
  assert.match(ics, /TRANSP:TRANSPARENT\r\n/)
  assert.match(ics, /BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT4H\r\nDESCRIPTION:Lab draw tomorrow\r\nEND:VALARM\r\n/)
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 2)
  assert.equal((ics.match(/BEGIN:VALARM/g) ?? []).length, 1)
})

// --- audit #44 item 65: the labs after the first recheck, and markers that are not tracked ---

test('the course: the day-60 labs until they are booked, a planned dose step, the first clean read; its markers get no retest event of their own', () => {
  const journal = [{ date: '2026-11-07', weight_lbs: 170.5, peptides: [{ compound: 'Isotretinoin', dose: 40, unit: 'mg' }] }, { date: '2026-11-08', peptides: [{ compound: 'Isotretinoin', dose: 40, unit: 'mg' }] }]
  const stepped = { ...course, compounds: [{ ...course.compounds[0], toWeek: 4 }, { ...course.compounds[0], dose: 80, fromWeek: 5 }] }
  const inputs = { ...empty, cycles: [stepped], labs: [lipids('2026-10-17')], journal }
  const by = byUid(calendarEvents(inputs, TODAY, 'x.test'))
  assert.deepEqual([by['course-4-required@x.test'].start, by['course-4-required@x.test'].summary], ['2027-01-05', 'Course: labs required before the next script'])
  assert.match(by['course-4-required@x.test'].description, /31 days after the step to 80 mg$/)
  assert.deepEqual([by['course-4-step-2026-12-05@x.test'].start, by['course-4-step-2026-12-05@x.test'].summary], ['2026-12-05', 'Course: dose change (planned)'])
  assert.match(by['course-4-step-2026-12-05@x.test'].description, /^dose 40 → 80 mg/)
  assert.deepEqual([by['course-4-clean@x.test'].start, by['course-4-clean@x.test'].summary], ['2027-09-20', 'Course: lipids and liver readable again'])
  // Booked: the planned draw is the event.
  const booked = byUid(calendarEvents({ ...inputs, plans: [plan(9, '2027-01-04', { cycle_id: 4 })] }, TODAY, 'x.test'))
  assert.ok(!booked['course-4-required@x.test'] && booked['draw-9@x.test'])
  // Past the day with nothing booked or drawn: still owed, dated today and marked.
  const late = byUid(calendarEvents(inputs, '2027-01-10', 'x.test'))['course-4-required@x.test']
  assert.deepEqual([late.start, late.summary], ['2027-01-10', 'Course: required labs overdue'])
  // On file: nothing more to say.
  assert.ok(!byUid(calendarEvents({ ...inputs, labs: [lipids('2026-10-17'), lipids('2027-01-04')] }, '2027-01-10', 'x.test'))['course-4-required@x.test'])

  // Dec 20: LDL and triglycerides are due with those labs, 16 days out — inside the horizon, and
  // not repeated per marker beside the course's own event. Hematocrit is not the course's: its
  // own clock (flagged, due Nov 28) still gets its event.
  const dec = byUid(calendarEvents(inputs, '2026-12-20', 'x.test'))
  assert.ok(dec['course-4-required@x.test'])
  assert.ok(!dec['retest-ldl@x.test'] && !dec['retest-triglycerides@x.test'])
  assert.equal(dec['retest-hematocrit@x.test'].summary, 'Lab retest overdue')
  // Without a course the same readings keep their cadence: unflagged lipids, 180 days, unlisted.
  assert.ok(!byUid(calendarEvents({ ...empty, labs: [lipids('2026-10-17')] }, '2026-12-20', 'x.test'))['retest-ldl@x.test'])
})

test('a marker that is not tracked gets no retest event', () => {
  const inputs = { ...empty, labs: [lipids('2026-10-17')] }
  assert.ok(byUid(calendarEvents(inputs, TODAY, 'x.test'))['retest-hematocrit@x.test'])
  assert.ok(!byUid(calendarEvents({ ...inputs, untracked: new Set(['hematocrit']) }, TODAY, 'x.test'))['retest-hematocrit@x.test'])
  assert.ok(byUid(calendarEvents({ ...inputs, untracked: new Set(['ldl']) }, TODAY, 'x.test'))['retest-hematocrit@x.test'])
})

// --- audit #44 item 68: marker goals and the DEXA rescan clock. Made-up figures throughout. ---

const goal = (id, over = {}) => ({ id, marker: 'hematocrit', comparator: 'below', target: 50, by_date: null, cycle_id: null, stated: '2026-10-23', note: null, created_at: 'x', ...over })
// A dose cut whose turnover window closes Feb 20, and a medication with no end date that moves LDL.
const goalEvidence = marker => ({
  windows: [{ from: '2026-10-24', to: '2027-02-20', change: 'T 100→75 mg' }],
  phlebotomies: [],
  confoundedBy: () => null,
  confoundedUntil: date => (marker === 'ldl' && date >= '2026-11-07' ? { compound: 'Somedrug', until: null, open: true } : null)
})
const goalDraws = [{ date: '2026-10-17', markers: { hematocrit: 51, estradiol: 40, ldl: 120, hdl: 50 } }]
const GOALS = [
  goal(1, { cycle_id: 7 }),
  goal(2, { marker: 'estradiol', target: 30, by_date: '2027-03-01' }),
  goal(3, { marker: 'ldl', target: 100, by_date: '2027-06-01' }),
  goal(4, { marker: 'hdl', comparator: 'at_least', target: 45 }),
  goal(5, { by_date: '2027-01-15' })
]
const withGoals = (over = {}, list = GOALS) => ({ ...empty, cycles: [primo], goals: { list, draws: goalDraws, evidenceFor: goalEvidence }, ...over })

test('marker goals: a by-date with a two-week lead alarm, the first clean read per marker, and the goals a cycle start waits on (item 68)', () => {
  const events = calendarEvents(withGoals(), TODAY, 'x.test')
  const by = byUid(events)
  // One event per marker for the first clean day — the day after the turnover window closes —
  // naming every goal that waits on it, why a draw before it decides nothing, and the date it misses.
  const clean = by['goal-clean-hematocrit@x.test']
  assert.deepEqual([clean.start, clean.summary, clean.alarm.trigger], ['2027-02-21', 'Goal: first clean read', 'PT9H'])
  assert.equal(clean.description, 'hematocrit under 50\nhematocrit under 50 by 2027-01-15\nA draw before this day decides nothing: red cells are still turning over after T 100→75 mg\nThat is after the goal\'s 2027-01-15 date')
  // A marker that reads cleanly today has no such day to put on a calendar; neither has one no day can be named for.
  assert.ok(!by['goal-clean-estradiol@x.test'] && !by['goal-clean-ldl@x.test'])
  // By-dates: only for goals that have one and are not met; the alarm leads by two weeks.
  assert.equal(GOAL_LEAD_ALARM, '-P13DT15H', '09:00 fourteen days before an all-day event')
  const due = by['goal-due-2@x.test']
  assert.deepEqual([due.start, due.summary, due.alarm.trigger], ['2027-03-01', 'Goal deadline', GOAL_LEAD_ALARM])
  assert.equal(due.description, 'estradiol under 30 by 2027-03-01\nNot met yet; no draw is booked that would decide it')
  assert.match(due.alarm.text, /book the draw that decides it$/)
  // No clean day before the date, or no clean day at all: the event says so, and so does its alarm.
  assert.equal(by['goal-due-5@x.test'].description, 'hematocrit under 50 by 2027-01-15\nFirst clean read 2027-02-21: after this date')
  assert.equal(by['goal-due-3@x.test'].description, 'ldl under 100 by 2027-06-01\nNo clean read while Somedrug is on the protocol')
  for (const id of [3, 5]) assert.match(by[`goal-due-${id}@x.test`].alarm.text, /no draw can decide it by then$/)
  assert.ok(!by['goal-due-1@x.test'] && !by['goal-due-4@x.test'], 'no by-date, or met')
  // The cycle's start: its own goals and the standing ones, by name, readings left out.
  assert.equal(by['cycle-start-7@x.test'].description, 'Primo spring\nGoals: 1 of 5 met. Not met yet:\n- hematocrit under 50\n- estradiol under 30 by 2027-03-01\n- ldl under 100 by 2027-06-01\n- hematocrit under 50 by 2027-01-15')
  // Generic titles, and no reading anywhere in the text.
  const added = events.filter(e => /^goal-/.test(e.uid))
  assert.ok(added.every(e => !/hematocrit|estradiol|ldl/i.test(e.summary)))
  assert.ok(events.every(e => !/\b(51|40|120)\b/.test(e.description ?? '')), 'the readings are not in the feed')
  assert.deepEqual(events.map(e => e.start), [...events.map(e => e.start)].sort())
})

test('marker goals: a draw booked on a clean day stands in for the first-clean-read event and silences the deadline alarm; one booked too early does neither (item 68)', () => {
  const p = (id, date) => plan(id, date, { fasting: false, purpose: null })
  // Booked after the window: the draw is the event. Estradiol's deadline is covered; the Jan 15 one is missed.
  const late = byUid(calendarEvents(withGoals({ plans: [p(1, '2027-02-25')] }), TODAY, 'x.test'))
  assert.ok(!late['goal-clean-hematocrit@x.test'] && late['draw-1@x.test'])
  assert.deepEqual([late['goal-due-2@x.test'].description, late['goal-due-2@x.test'].alarm], ['estradiol under 30 by 2027-03-01\nDraw booked 2027-02-25', undefined])
  assert.equal(late['goal-due-5@x.test'].description, 'hematocrit under 50 by 2027-01-15\nDraw booked 2027-02-25: after this date')
  assert.ok(late['goal-due-5@x.test'].alarm)
  // Booked inside the window: clean for estradiol, too early for hematocrit — its day stays on the calendar.
  const early = byUid(calendarEvents(withGoals({ plans: [p(1, '2026-12-15')] }), TODAY, 'x.test'))
  assert.equal(early['goal-clean-hematocrit@x.test'].start, '2027-02-21')
  assert.equal(early['goal-due-2@x.test'].description, 'estradiol under 30 by 2027-03-01\nDraw booked 2026-12-15')
  // The route's wording of a goal (the marker's label and unit) is used when given.
  const worded = byUid(calendarEvents(withGoals({ goals: { list: GOALS, draws: goalDraws, evidenceFor: goalEvidence, label: g => `goal ${g.id}` } }), TODAY, 'x.test'))
  assert.match(worded['goal-due-2@x.test'].description, /^goal 2\n/)
})

test('marker goals: nothing for a met goal, a goal on a finished cycle, a by-date already past, or no goals at all (item 68)', () => {
  const none = list => calendarEvents({ ...empty, goals: { list, draws: goalDraws, evidenceFor: goalEvidence } }, TODAY, 'x.test')
  assert.equal(none([goal(4, { marker: 'hdl', comparator: 'at_least', target: 45, by_date: '2027-03-01' })]).length, 0, 'met')
  assert.equal(none([goal(2, { marker: 'estradiol', target: 30, by_date: '2026-11-01' })]).length, 0, 'the date is behind us')
  assert.equal(none([goal(2, { marker: 'estradiol', target: 30, by_date: '2027-03-01', stated: '2026-12-01' })]).length, 0, 'not stated yet')
  const done = { ...primo, start_date: '2026-06-01', actual_end: '2026-09-01' }
  const over = calendarEvents({ ...empty, cycles: [done], goals: { list: [goal(1, { cycle_id: 7, by_date: '2027-03-01' })], draws: goalDraws, evidenceFor: goalEvidence } }, TODAY, 'x.test')
  assert.ok(!over.some(e => /^goal-/.test(e.uid)))
  assert.equal(none([]).length, 0)
  // A cycle no goal gates keeps its bare start event.
  assert.equal(byUid(calendarEvents(withGoals({}, [goal(2, { marker: 'estradiol', target: 30 })]), TODAY, 'x.test'))['cycle-start-7@x.test'].description, 'Primo spring')
  // Every goal met: the start event says so.
  assert.equal(byUid(calendarEvents(withGoals({}, [goal(4, { marker: 'hdl', comparator: 'at_least', target: 45, cycle_id: 7 })]), TODAY, 'x.test'))['cycle-start-7@x.test'].description, 'Primo spring\nGoals: all 1 met')
})

test('the next DEXA scan on the owner\'s interval: due on its day with an alarm, dated today without one once overdue, nothing without an interval or a scan (item 68)', () => {
  const scan = s => calendarEvents({ ...empty, scan: s }, TODAY, 'x.test')
  const [due] = scan({ last: '2026-09-14', weeks: 13 })
  assert.deepEqual([due.uid, due.start, due.summary, due.description, due.alarm.trigger], ['scan-dexa@x.test', '2026-12-14', 'DEXA scan due', 'Last scan 2026-09-14, every 13 weeks', 'PT9H'])
  const [over] = scan({ last: '2026-06-01', weeks: 13 })
  assert.deepEqual([over.start, over.summary, over.description, over.alarm], [TODAY, 'DEXA scan overdue', 'Last scan 2026-06-01, every 13 weeks, due 2026-08-31', undefined])
  assert.equal(scan({ last: '2026-09-14', weeks: null }).length, 0)
  assert.equal(scan({ last: null, weeks: 13 }).length, 0)
  assert.equal(calendarEvents(empty, TODAY, 'x.test').length, 0)
  // A lead alarm renders as a valid duration.
  const ics = renderIcs(calendarEvents(withGoals(), TODAY, 'x.test'), { name: 'x', now: new Date('2026-11-09T12:00:00Z') })
  assert.match(ics, /\r\nTRIGGER:-P13DT15H\r\n/)
})
