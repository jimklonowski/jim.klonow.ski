// What the clinical summary prints beyond its first version (app/utils/clinicalReport.ts, audit
// #44 item 66): the wording a clinician reads, held to made-up data. The module imports through
// Nuxt's aliases, resolved for node by tests/_setup/loader.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ADHERENCE_WEEKS, KEY_HORMONES, REPORT_AUDIENCES, REPORT_SECTIONS, adherenceFrom, adherenceLines, caveatNote, courseReport,
  doseHistory, goalReport, keyHormones, reportAudience
} from '../app/utils/clinicalReport.ts'
import { BIOMARKERS, getStatus } from '../app/data/biomarkers.ts'
import { shiftDays } from '../shared/utils/dates.ts'
import { goalVerdict } from '../shared/utils/markerGoals.ts'

const DAILY = [0, 1, 2, 3, 4, 5, 6]

test('?for= picks the reader; each reader\'s sections are a selection of the whole page, in its own order', () => {
  assert.equal(reportAudience('derm'), 'derm')
  assert.equal(reportAudience('trt'), 'trt')
  for (const other of [undefined, null, '', 'all', 'DERM', ['derm'], 'owner']) assert.equal(reportAudience(other), 'all')
  assert.deepEqual(REPORT_AUDIENCES.map(a => a.value), ['all', 'derm', 'trt'])
  for (const [audience, sections] of Object.entries(REPORT_SECTIONS)) {
    assert.equal(new Set(sections).size, sections.length, `${audience}: no section twice`)
    assert.ok(sections.every(s => REPORT_SECTIONS.all.includes(s)), `${audience}: nothing the whole page lacks`)
    // Whoever reads it gets the medication list, the out-of-range markers and the next draw.
    for (const always of ['protocol', 'flagged', 'next']) assert.ok(sections.includes(always), `${audience}: ${always}`)
  }
  // The dermatologist's page leads with the course and leaves the hormone clinic's business out.
  assert.equal(REPORT_SECTIONS.derm[0], 'course')
  for (const s of ['hormones', 'hct', 'goals', 'adherence', 'changes', 'vaccines']) assert.ok(!REPORT_SECTIONS.derm.includes(s), s)
  // The hormone clinic's still carries the course: it is why the lipids and liver read as they do.
  assert.ok(REPORT_SECTIONS.trt.includes('course') && REPORT_SECTIONS.trt.includes('hormones') && REPORT_SECTIONS.trt.includes('hct'))
})

// --- the dose history ---

const rules = [
  {
    compound: 'Alpha', doseLabel: '75 mg', weekdays: [1, 4], from: '2026-03-01', injected: true,
    doses: [{ from: '2026-03-01', label: '50 mg' }, { from: '2026-04-01', label: '100 mg' }, { from: '2026-09-01', label: '75 mg' }]
  },
  // A cadence change: two rows handing over.
  { compound: 'Beta', doseLabel: '300 IU', weekdays: [0, 2, 5], from: '2026-03-01', to: '2026-10-23', injected: true },
  { compound: 'Beta', doseLabel: '250 IU', weekdays: [2, 5], from: '2026-10-24', injected: true },
  { compound: 'Gamma', doseLabel: '2 mg', weekdays: DAILY, from: '2026-02-01', to: '2026-09-15' },
  { compound: 'Delta', doseLabel: '1 mg', weekdays: DAILY, from: '2026-01-01' },
  { compound: 'Epsilon', doseLabel: '10 mg', weekdays: DAILY, from: '2026-11-20' },
  // A standing rule split around a cycle at the same dose: a handover that changes nothing.
  { compound: 'Eta', doseLabel: '5 mg', weekdays: [1, 4], from: '2026-01-01', to: '2026-10-31' },
  { compound: 'Eta', doseLabel: '5 mg', weekdays: [1, 4], from: '2026-11-01' }
]
const standing = [
  { compound: 'Zeta', from: '2025-06-01', to: '2026-08-01', label: '7 mg gummy' },
  { compound: 'Zeta', from: '2026-08-02', to: null, label: '5 mg tablet' }
]

test('the dose history: one line per compound that changed in the window — what it was, then each change with its date', () => {
  const lines = doseHistory(rules, standing, '2026-12-10')
  assert.deepEqual(lines, [
    { compound: 'Epsilon', text: 'started 10 mg daily (Nov 20)', latest: '2026-11-20' },
    { compound: 'Beta', text: '300 IU Tue+Fri+Sun → 250 IU Tue+Fri (Oct 24)', latest: '2026-10-24' },
    { compound: 'Gamma', text: '2 mg daily → stopped (Sep 16)', latest: '2026-09-16' },
    { compound: 'Alpha', text: '100 mg Mon+Thu → 75 mg (Sep 1)', latest: '2026-09-01' },
    { compound: 'Zeta', text: '7 mg gummy daily → 5 mg tablet (Aug 2)', latest: '2026-08-02' }
  ])
  // Nothing for a compound that did not change (Delta), nor for a handover at the same dose (Eta).
  assert.ok(!lines.some(l => l.compound === 'Delta' || l.compound === 'Eta'))

  // As of an earlier day the page is the record as of that day: later changes are not on it, and
  // the window reaches further back.
  assert.deepEqual(doseHistory(rules, standing, '2026-09-10'), [
    { compound: 'Alpha', text: '50 mg Mon+Thu → 100 mg (Apr 1) → 75 mg (Sep 1)', latest: '2026-09-01' },
    { compound: 'Zeta', text: '7 mg gummy daily → 5 mg tablet (Aug 2)', latest: '2026-08-02' }
  ])
  // A shorter window; a date outside the page's year carries its year.
  assert.deepEqual(doseHistory(rules, standing, '2026-12-10', 30).map(l => l.compound), ['Epsilon'])
  assert.equal(doseHistory(rules, [], '2027-02-01').find(l => l.compound === 'Epsilon').text, 'started 10 mg daily (Nov 20, 2026)')
  assert.deepEqual(doseHistory([], [], '2026-12-10'), [])
})

// --- adherence ---

test('adherence: logged against scheduled per compound, in words, and nothing for a compound with nothing yet expected', () => {
  // Friday 2026-10-23; two weeks in view, starting Sundays Oct 11 and Oct 18.
  const today = '2026-10-23'
  const rule = (compound, weekdays, from = '2026-01-01') => ({ compound, doseLabel: '1 mg', weekdays, from, to: null })
  const dosed = (compound, ...dates) => dates.map(date => ({ date, peptides: [{ compound, dose: 1, unit: 'mg' }] }))
  const entries = [
    // Mon+Thu: Mon 12, Thu 15 slid to Fri 16, Mon 19, Thu 22 missed.
    ...dosed('A', '2026-10-12', '2026-10-16', '2026-10-19'),
    // Daily since Tue Oct 20: all three days that are over; today is not a miss yet.
    ...dosed('B', '2026-10-20', '2026-10-21', '2026-10-22')
  ]
  const lines = adherenceLines(entries, [rule('A', [1, 4]), rule('B', DAILY, '2026-10-20'), rule('C', [6], '2026-10-19')], today, 2)
  assert.deepEqual(lines.map(l => [l.compound, l.text, l.pct]), [
    ['A', '1 mg Mon+Thu — 3 of 4 scheduled doses logged (75 %)', 75],
    ['B', '1 mg daily — 3 of 3 scheduled doses logged (100 %)', 100]
  ])
  assert.equal(adherenceFrom(today, 2), '2026-10-11')
  // The page's window: thirteen whole weeks ending with the running one.
  assert.equal(ADHERENCE_WEEKS, 13)
  assert.equal(adherenceFrom(today), '2026-07-26')
  assert.deepEqual(adherenceLines([], [], today), [])
})

// --- the key hormones and the caveat ---

const caveats = { psa: { compounds: ['Finasteride'], note: 'n' }, triglycerides: { compounds: ['Isotretinoin'], note: 'n' } }
const spans = [{ compound: 'Finasteride', from: '2026-07-29', to: null }]
const draws = [
  { date: '2026-06-01', markers: { psa: 1.1, hematocrit: 49.5 } },
  { date: '2026-08-15', markers: { testosterone_total: 1180, estradiol: 45, shbg: 27, psa: 0.8 } },
  { date: '2026-09-09', markers: { hematocrit: 51.7 } },
  {
    date: '2026-10-17',
    markers: { testosterone_total: 980, testosterone_free: 250, estradiol: 60, estradiol_sensitive: 41, lh: 0.2 },
    readings: { testosterone_free: { qualifier: '>' } }
  }
]

test('the key hormones: always the same eight slots, each its newest reading however old, judged on the catalogue\'s range', () => {
  const cells = keyHormones(draws, { caveats, spans })
  assert.deepEqual(cells.map(c => c.slot), [...KEY_HORMONES])
  const by = Object.fromEntries(cells.map(c => [c.slot, c]))
  assert.deepEqual(by.testosterone_total.reading, { value: '980', unit: 'ng/dL', date: '2026-10-17', status: null, censored: false, on: null })
  // The pair is one slot: the LC/MS/MS reading when the draw has it, under that assay's own name.
  assert.equal(by.estradiol.label, 'Estradiol (sensitive)')
  assert.deepEqual([by.estradiol.reading.value, by.estradiol.reading.date, by.estradiol.reading.status], ['41', '2026-10-17', 'high'])
  // An older draw's reading still shows, with its date.
  assert.deepEqual([by.shbg.reading.value, by.shbg.reading.date], ['27', '2026-08-15'])
  assert.equal(by.lh.reading.status, 'low')
  // A bound is printed as the lab printed it and judged neither high nor low.
  assert.deepEqual([by.testosterone_free.reading.value, by.testosterone_free.reading.censored, by.testosterone_free.reading.status], ['>250', true, null])
  // Never drawn: the slot stays, empty.
  assert.equal(by.fsh.reading, null)
  assert.equal(by.prolactin.reading, null)
  assert.equal(by.fsh.label, 'FSH')
  // PSA was drawn on a medication that moves it.
  assert.equal(by.psa.reading.on, 'Finasteride')
  assert.equal(keyHormones([], { caveats, spans }).every(c => c.reading === null), true)
})

test('"drawn on <compound>" only for a marker a medication on the schedule that day moves', () => {
  assert.equal(caveatNote(caveats, 'psa', '2026-08-15', spans), 'drawn on Finasteride')
  assert.equal(caveatNote(caveats, 'psa', '2026-06-01', spans), '', 'before it was on the schedule')
  assert.equal(caveatNote(caveats, 'shbg', '2026-08-15', spans), '', 'a marker it does not move')
  assert.equal(caveatNote({}, 'psa', '2026-08-15', spans), '')
})

// --- the goals ---

test('the goals still in play, each with the dossier\'s own verdict, the ones not met first', () => {
  const goal = (id, over) => ({ id, marker: 'hematocrit', comparator: 'below', target: 50, by_date: null, cycle_id: null, stated: '2026-08-01', note: 'a private note', created_at: 'x', ...over })
  const cycles = [
    { id: 7, name: 'Run B', start_date: '2027-04-05', planned_weeks: 16, compounds: [] },
    { id: 3, name: 'Old run', start_date: '2025-01-06', planned_weeks: 8, compounds: [] }
  ]
  const goals = [
    goal(1, { marker: 'estradiol', target: 100 }),
    goal(2, { cycle_id: 7 }),
    goal(3, { cycle_id: 3 }),
    goal(4, { cycle_id: 99 }),
    goal(5, { stated: '2026-12-01' })
  ]
  const evidence = { caveats, spans, windows: [], phlebotomies: [] }
  const rows = goalReport(goals, cycles, draws, '2026-11-01', evidence)
  // A finished cycle's goal, one for a cycle that is gone, and one not yet stated are not listed.
  assert.deepEqual(rows.map(r => [r.id, r.status, r.word, r.gates]), [
    [2, 'not-met', 'NOT MET', 'gates Run B'],
    [1, 'met', 'MET', 'standing']
  ])
  assert.equal(rows[0].label, 'Hematocrit under 50 %')
  assert.equal(rows[1].label, 'Estradiol under 100 pg/mL')
  // The reason is the verdict's own, word for word, and the owner's note stays off the page.
  assert.equal(rows[0].reason, goalVerdict(goals[1], draws, '2026-11-01', {}).reason)
  assert.match(rows[0].reason, /^51\.7 on 2026-09-09 against under 50/)
  assert.ok(rows.every(r => !JSON.stringify(r).includes('private note')))
  assert.deepEqual(goalReport([], cycles, draws, '2026-11-01', evidence), [])
})

// --- the course ---

const course = {
  id: 4, name: 'Isotretinoin Course', start_date: '2026-11-07', planned_weeks: 41,
  compounds: [{ compound: 'Isotretinoin', dose: 40, unit: 'mg', weekdays: DAILY, fromWeek: 1, toWeek: 41 }]
}
const capsules = (from, n, mg = 40) => Array.from({ length: n }, (_, i) => ({ date: shiftDays(from, i), weight_lbs: null, peptides: mg === 80 ? [{ compound: 'Isotretinoin', dose: 40, unit: 'mg' }, { compound: 'Isotretinoin', dose: 40, unit: 'mg' }] : [{ compound: 'Isotretinoin', dose: mg, unit: 'mg' }] }))
// 31 days at 40 mg, then 2 x 40 from Dec 8; a weigh-in on Dec 1.
const journal = [...capsules('2026-11-07', 31), ...capsules('2026-12-08', 3, 80)].map(e => (e.date === '2026-12-01' ? { ...e, weight_lbs: 170.5 } : e))
const courseDraws = [
  { date: '2026-10-17', markers: { triglycerides: 72, ldl: 86, alt: 22, testosterone_total: 900 } },
  { date: '2026-12-07', markers: { triglycerides: 168, ldl: 120, alt: 30 } }
]

test('the course block: where it stands, the dose and its steps from the log, cumulative mg/kg against the targets, the required labs', () => {
  const r = courseReport({ cycles: [course], journal, draws: courseDraws, plans: [], asOf: '2026-12-11' })
  assert.equal(r.name, 'Isotretinoin Course')
  assert.equal(r.status, 'active')
  assert.equal(r.lines.length, 5)
  assert.equal(r.lines[0], 'Day 35 of 287 (week 5 of 41); started Nov 7, planned through Aug 20, 2027.')
  // Today's capsules are not logged yet: the count runs through yesterday, so today is not a miss.
  assert.equal(r.lines[1], 'Dose: 80 mg/day as last logged (Dec 10) — 40 mg/day from Nov 7, 80 mg/day from Dec 8. Logged on 34 of 34 days through Dec 10.')
  // 31 × 40 + 3 × 80 = 1,480 mg; 170.5 lb = 77.3 kg.
  assert.equal(r.lines[2], 'Cumulative 1,480 mg = 19.1 mg/kg at 77.3 kg (170.5 lb, weighed Dec 1); target 150–220 mg/kg = 11,595–17,006 mg.')
  assert.match(r.lines[3], /^At 45\.7 mg\/day \(the mean of the last 14 days\), the lower target is reached [A-Z][a-z]{2} \d+, 2027 and the upper target is reached [A-Z][a-z]{2} \d+, 202[78] — a projection, moved by any change of dose\.$/)
  assert.equal(r.lines[4], 'Required labs (lipids and liver by day 60, Jan 5, 2027): not booked.')
  assert.deepEqual(r.doseLine, { compound: 'Isotretinoin', text: 'started 40 mg/day (Nov 7) → 80 mg/day (Dec 8)', latest: '2026-12-08' })
  assert.equal(r.deferral, 'Blood donation deferred until Sep 19, 2027.')

  // Each marker the drug moves, before and on the course, judged on the catalogue's range.
  assert.deepEqual(r.labs.map(l => [l.label, l.baseline, l.latest, l.change]), [
    ['Triglycerides', '72 (Oct 17)', '168 (Dec 7)', '+96'],
    ['LDL', '86 (Oct 17)', '120 (Dec 7)', '+34'],
    ['ALT', '22 (Oct 17)', '30 (Dec 7)', '+8']
  ])
  for (const l of r.labs) {
    const status = getStatus(Number(l.latest.split(' ')[0]), BIOMARKERS[l.key])
    assert.equal(l.status, status === 'high' || status === 'low' ? status : null, l.key)
  }
  assert.deepEqual(r.labs.map(l => l.status), ['high', 'high', null])
  assert.equal(r.labs[0].ref, '<150')
  assert.equal(r.labsNote, 'Baseline = the newest reading in the 90 days before the first dose; on course = the newest reading since, of 1 on-course draw.')

  // The required labs: booked, then drawn (a draw in the three weeks before day 60 is them).
  const booked = courseReport({ cycles: [course], journal, draws: courseDraws, plans: [{ date: '2027-01-04', status: 'upcoming' }], asOf: '2026-12-11' })
  assert.equal(booked.lines[4], 'Required labs (lipids and liver by day 60, Jan 5, 2027): a draw is booked for Jan 4, 2027.')
  const drawn = courseReport({ cycles: [course], journal, draws: [...courseDraws, { date: '2026-12-28', markers: { ldl: 130 } }], plans: [], asOf: '2026-12-30' })
  assert.equal(drawn.lines.at(-1), 'Required labs (lipids and liver by day 60, Jan 5, 2027): drawn Dec 28.')
  const late = courseReport({ cycles: [course], journal, draws: courseDraws, plans: [], asOf: '2027-01-10' })
  assert.equal(late.lines.at(-1), 'Required labs (lipids and liver by day 60, Jan 5): not booked — overdue.')
  // As of an earlier day the page is that day's: one dose level, no step, no on-course draw yet.
  const early = courseReport({ cycles: [course], journal, draws: courseDraws, plans: [], asOf: '2026-11-20' })
  assert.equal(early.lines[1], 'Dose: 40 mg/day as last logged (Nov 20). Logged on 14 of 14 days through Nov 20.')
  assert.deepEqual(early.labs.map(l => l.latest), ['—', '—', '—'])
  assert.deepEqual(early.labs.map(l => l.change), ['—', '—', '—'])
  assert.match(early.labsNote, /of 0 on-course draws\.$/)
})

test('the course block: planned, undosed, unweighed, in its tail, and gone once it has cleared', () => {
  assert.equal(courseReport({ cycles: [], journal, draws: courseDraws, plans: [], asOf: '2026-12-11' }), null)
  assert.equal(courseReport({ cycles: [{ ...course, start_precision: 'quarter' }], journal, draws: courseDraws, plans: [], asOf: '2026-12-11' }), null, 'a course with no dates')

  const ahead = courseReport({ cycles: [course], journal: [], draws: courseDraws, plans: [], asOf: '2026-11-01' })
  assert.deepEqual(ahead.lines, ['Planned: starts Nov 7, 41 weeks at 40 mg/day, through Aug 20, 2027.'])
  assert.deepEqual([ahead.status, ahead.doseLine, ahead.deferral], ['upcoming', null, ''])
  // The pre-course panel is already worth the prescriber's eye.
  assert.deepEqual(ahead.labs.map(l => l.baseline), ['72 (Oct 17)', '86 (Oct 17)', '22 (Oct 17)'])

  const bare = courseReport({ cycles: [course], journal: [], draws: [], plans: [], asOf: '2026-11-10' })
  assert.equal(bare.lines[1], 'No dose logged; 40 mg/day planned.')
  assert.equal(bare.lines[2], 'Cumulative 0 mg; no weight on the log, so mg/kg against the 150–220 mg/kg target is not computed.')
  assert.deepEqual(bare.labs, [])
  assert.equal(bare.doseLine, null)

  // A month past the last capsule the readings still read as on the drug; the day after, it is history.
  const tail = courseReport({ cycles: [course], journal, draws: courseDraws, plans: [], asOf: '2027-09-01' })
  assert.equal(tail.status, 'done')
  assert.equal(tail.lines[0], 'Ended Aug 20 after 287 days (started Nov 7, 2026). Lipid and liver readings are read as on the drug through Sep 19.')
  assert.ok(!tail.lines.some(l => /^Required labs|^At /.test(l)), 'nothing is owed or projected once it is over')
  assert.ok(courseReport({ cycles: [course], journal, draws: courseDraws, plans: [], asOf: '2027-09-19' }))
  assert.equal(courseReport({ cycles: [course], journal, draws: courseDraws, plans: [], asOf: '2027-09-20' }), null)
})
