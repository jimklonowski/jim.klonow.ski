// One tap to log what is due (audit #44 item 72): what a tap would write (shared/utils/dueDoses.ts)
// and the write itself (server/utils/doseLog.ts) against the real schema in node:sqlite. The
// schedule is the fixture's; the doses are made up.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { d1Of, freshDb, insert, rowsOf } from './_fixtures/d1.mjs'
import { installAutoImports } from './_fixtures/nitro.mjs'
import { RULES, seedSql } from './_fixtures/protocol.mjs'
import {
  APPEND_DOSE_SQL, DUE_LEAD_MINUTES, clockMinus, dosesPerDay, dueDoseFor, dueDoseLabel, duePlan, dueTapMessage, oneDoseMessage, labelAmount,
  resolveCompound, slotAmount, slotTime, takenDoses, usualDoseTime
} from '../shared/utils/dueDoses.ts'
import { isQuickKind } from '../shared/utils/quickLog.ts'
import { zDoseTap } from '../shared/utils/schemas.ts'
import { shiftDays } from '../shared/utils/dates.ts'

await installAutoImports()
const { logDoseTap } = await import('../server/utils/doseLog.ts')

// 2026-11-10 is a Tuesday: the fixture has hCG (Tue/Fri), HGH and Finasteride (daily) due, and
// Testosterone Cypionate (Mon/Thu) not.
const TUE = '2026-11-10'
const dose = (time, compound, amount, unit, site) => ({ time, compound, dose: amount, unit, site })
/** The fortnight before TUE: HGH every morning, the capsule every evening, hCG on its days. */
function fortnight({ sodium = true } = {}) {
  const days = []
  for (let i = 14; i >= 1; i--) {
    const date = shiftDays(TUE, -i)
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay()
    const peptides = [
      dose('05:10', 'HGH', 2, 'iu', i % 2 ? 'left_glute' : 'right_glute'),
      dose('20:05', 'Evening Capsule', 30, 'mg', 'oral'),
      ...(sodium ? [dose('05:12', 'Morning Tablet', 1, 'mg', 'oral')] : []),
      ...([2, 5].includes(weekday) ? [dose('05:11', 'hCG', 250, 'iu', 'abdomen')] : [])
    ]
    days.push({ date, peptides })
  }
  return days
}
const CAPSULE = { compound: 'Evening Capsule', doseLabel: '40 mg', weekdays: [0, 1, 2, 3, 4, 5, 6], from: '2026-10-01' }
const rules = [...RULES.filter(r => r.compound !== 'Finasteride'), CAPSULE]

test('a schedule label is an amount only when it is nothing else', () => {
  assert.deepEqual(labelAmount('75 mg'), { dose: 75, unit: 'mg' })
  assert.deepEqual(labelAmount('2.5 IU'), { dose: 2.5, unit: 'iu' })
  assert.deepEqual(labelAmount('1,200 mg'), { dose: 1200, unit: 'mg' })
  assert.deepEqual(labelAmount(' 250mcg '), { dose: 250, unit: 'mcg' })
  for (const label of ['2 capsules', '5 mg tablet', '200 mg/mL', '5-10 g', '0.1 %', '0 mg', '', null, undefined, '2 × 40 mg']) {
    assert.equal(labelAmount(label), null, String(label))
  }
})

test('the usual time is the median first dose of the last logged days, and needs three of them', () => {
  const days = fortnight()
  assert.equal(usualDoseTime(days, 'HGH', TUE), '05:10')
  assert.equal(usualDoseTime(days, 'Evening Capsule', TUE), '20:05')
  assert.equal(usualDoseTime(days, 'Never Logged', TUE), null)
  assert.equal(usualDoseTime(days.slice(-2), 'HGH', TUE), null, 'two days are too few to hold a dose back on')
  // The day itself never counts, a dose with no time is passed over, and one late day does not move it.
  const odd = [...days, { date: shiftDays(TUE, -1), peptides: [] }]
  odd[13] = { date: shiftDays(TUE, -1), peptides: [dose('23:30', 'HGH', 2, 'iu', 'left_glute'), dose('', 'HGH', 2, 'iu', 'left_glute')] }
  assert.equal(usualDoseTime([...odd.slice(0, 14), { date: TUE, peptides: [dose('12:00', 'HGH', 2, 'iu', 'left_glute')] }], 'HGH', TUE), '05:10')
  assert.equal(clockMinus('05:10', 5), '05:05')
  assert.equal(clockMinus('00:03', 5), '00:00', 'never past midnight')
  assert.equal(clockMinus('', 5), '')
})

test('what is due: the schedule\'s compounds the day does not hold, at the schedule\'s amount', () => {
  const plan = duePlan({ rules, entries: fortnight(), date: TUE, time: '05:15' })
  assert.deepEqual(plan.due.map(d => [d.compound, d.dose, d.unit, d.amountFrom, d.now]), [
    ['hCG', 250, 'iu', 'schedule', true],
    // The log's last HGH was 2 IU; the schedule says 2.5 IU from 2026-09-03, and the schedule wins.
    ['HGH', 2.5, 'iu', 'schedule', true],
    // Usually taken at 20:05: at 05:15 it is held back.
    ['Evening Capsule', 40, 'mg', 'schedule', false]
  ])
  assert.deepEqual(plan.logged, [])
  assert.equal(plan.due.find(d => d.compound === 'HGH').site, 'right_glute', 'the mirror of the last site (left, the day before)')
  assert.equal(plan.due.find(d => d.compound === 'hCG').site, 'abdomen', 'an unsided site passes through')
  assert.ok(!plan.due.some(d => d.compound === 'Testosterone Cypionate'), 'not a Monday or a Thursday')

  // From DUE_LEAD_MINUTES before its usual time the capsule is due now; without a clock everything is.
  assert.equal(DUE_LEAD_MINUTES, 120)
  assert.equal(duePlan({ rules, entries: fortnight(), date: TUE, time: '18:04' }).due.at(-1).now, false)
  assert.equal(duePlan({ rules, entries: fortnight(), date: TUE, time: '18:05' }).due.at(-1).now, true)
  assert.ok(duePlan({ rules, entries: fortnight(), date: TUE, time: null }).due.every(d => d.now))

  // A dose of it on the day takes a compound off the list, whatever the amount.
  const held = [...fortnight(), { date: TUE, peptides: [dose('05:09', 'HGH', 2.5, 'iu', 'right_glute')] }]
  const after = duePlan({ rules, entries: held, date: TUE, time: '05:15' })
  assert.deepEqual(after.due.map(d => d.compound), ['hCG', 'Evening Capsule'])
  assert.deepEqual(after.logged, ['HGH'])
})

test('an amount comes from the last dose when the label is not one, and a compound with neither is named', () => {
  const loose = [
    { compound: 'HGH', doseLabel: 'one pen click', weekdays: [0, 1, 2, 3, 4, 5, 6], from: '2026-06-13' },
    { compound: 'Brand New', doseLabel: 'as directed', weekdays: [0, 1, 2, 3, 4, 5, 6], from: '2026-11-01' },
    { compound: 'First Day', doseLabel: '10 mg', weekdays: [0, 1, 2, 3, 4, 5, 6], from: TUE }
  ]
  const plan = duePlan({ rules: loose, entries: fortnight(), date: TUE, time: '05:15' })
  assert.deepEqual(plan.due.map(d => [d.compound, d.dose, d.unit, d.amountFrom, d.site]), [
    ['HGH', 2, 'iu', 'last', 'right_glute'],
    ['First Day', 10, 'mg', 'schedule', '']
  ])
  assert.deepEqual(plan.noAmount, ['Brand New'])
  // A blank row saved with a compound and no amount is not an amount to repeat.
  assert.equal(dueDoseFor([{ date: shiftDays(TUE, -1), peptides: [dose('08:00', 'Blank', 0, 'mg', 'oral')] }], 'Blank', TUE, null), null)
})

test('"usual": logged most of the last week with no rule — and never a scheduled compound on its day off', () => {
  const plan = duePlan({ rules, entries: fortnight(), date: TUE, time: '05:15' })
  assert.deepEqual(plan.usual.map(d => [d.compound, d.dose, d.unit, d.scheduled, d.amountFrom]), [['Morning Tablet', 1, 'mg', false, 'last']])
  assert.ok(!plan.usual.some(d => d.compound === 'hCG' || d.compound === 'Testosterone Cypionate'))
  // Four days of the last seven is not a habit; a dose today takes it off.
  const thin = fortnight().map((e, i) => (i >= 10 ? e : { ...e, peptides: e.peptides.filter(p => p.compound !== 'Morning Tablet') }))
  assert.deepEqual(duePlan({ rules, entries: thin, date: TUE, time: '05:15' }).usual, [])
  const taken = [...fortnight(), { date: TUE, peptides: [dose('05:00', 'Morning Tablet', 1, 'mg', 'oral')] }]
  assert.deepEqual(duePlan({ rules, entries: taken, date: TUE, time: '05:15' }).usual, [])
})

test('a typed name finds the spelling the schedule and the log use', () => {
  assert.equal(resolveCompound('hcg', rules, []), 'hCG')
  assert.equal(resolveCompound('  morning   tablet ', rules, fortnight()), 'Morning Tablet')
  assert.equal(resolveCompound('something  new', rules, fortnight()), 'something new')
})

test('the one line a tap answers with', () => {
  const plan = duePlan({ rules, entries: fortnight(), date: TUE, time: '05:15' })
  const now = plan.due.filter(d => d.now)
  assert.equal(dueDoseLabel({ compound: 'Testosterone Cypionate', dose: 75, unit: 'mg' }), 'T 75 mg')
  assert.equal(dueDoseLabel({ compound: 'Testosterone Cypionate', dose: 75, unit: 'mg' }, false), 'Testosterone Cypionate 75 mg')
  assert.equal(dueTapMessage(now, plan), 'Logged hCG 250 IU, HGH 2.5 IU. Later today: Evening Capsule 40 mg (usually ~20:05).')
  assert.equal(dueTapMessage([], plan), 'Already logged. Later today: Evening Capsule 40 mg (usually ~20:05).')
  assert.equal(dueTapMessage([], { due: plan.due.filter(d => !d.now), usual: [], logged: ['HGH'], noAmount: [] }), 'Nothing is due yet. Later today: Evening Capsule 40 mg (usually ~20:05).')
  assert.equal(dueTapMessage([], { due: [], usual: [], logged: ['HGH'], noAmount: [] }), 'Everything due today is already logged.')
  assert.equal(dueTapMessage([], { due: [], usual: [], logged: [], noAmount: [] }, 'on 2026-11-09'), 'Nothing is due on 2026-11-09.')
  assert.equal(dueTapMessage([], { due: [], usual: [], logged: [], noAmount: ['Brand New'] }), 'Nothing could be logged. No amount on file for Brand New: log it on the site once.')
  assert.equal(oneDoseMessage(now[0], true), 'Logged hCG 250 IU.')
  assert.equal(oneDoseMessage(now[0], false, '05:14'), 'hCG was already logged at 05:14, so this tap added nothing.')
})

test('the tap\'s body: every field optional, a blank compound is none; dose is a quick-log kind', () => {
  assert.deepEqual(zDoseTap.parse({}), {})
  assert.equal(zDoseTap.parse({ compound: '  ' }).compound, undefined)
  assert.deepEqual(zDoseTap.parse({ compound: ' hCG ', time: '05:15' }), { compound: 'hCG', time: '05:15' })
  assert.equal(zDoseTap.safeParse({ time: '5:15' }).success, false)
  assert.equal(zDoseTap.safeParse({ compound: 'x'.repeat(81) }).success, false)
  assert.equal(isQuickKind('dose'), true)
})

// --- twice a day: the schedule's "80 mg" a day taken as 40 in the morning and 40 in the evening ---

const ISO = { compound: 'Isotretinoin', doseLabel: '80 mg', weekdays: [0, 1, 2, 3, 4, 5, 6], from: '2026-10-01' }
/** The fortnight, with the capsule once a day for its first week and twice a day since. */
function isoDays() {
  return fortnight().map((e, i) => ({
    ...e,
    peptides: [...e.peptides, dose('04:30', 'Isotretinoin', 40, 'mg', 'oral'), ...(i >= 7 ? [dose('17:30', 'Isotretinoin', 40, 'mg', 'oral')] : [])]
  }))
}
const isoRules = [...rules, ISO]

test('doses a day are read from the log: twice on most of the last week is two, each with its own usual time', () => {
  const days = isoDays()
  assert.equal(dosesPerDay(days, 'Isotretinoin', TUE), 2)
  assert.equal(dosesPerDay(days, 'HGH', TUE), 1)
  assert.equal(dosesPerDay(days, 'Never Logged', TUE), 1)
  assert.equal(slotTime(days, 'Isotretinoin', TUE, 0), '04:30')
  assert.equal(slotTime(days, 'Isotretinoin', TUE, 1), '17:30')
  assert.equal(usualDoseTime(days, 'Isotretinoin', TUE), '04:30', 'the first dose\'s time is the usual time it always was')
  // Two capsules logged as two rows minutes apart are one dose.
  assert.equal(takenDoses([dose('04:30', 'Isotretinoin', 40, 'mg', 'oral'), dose('04:35', 'Isotretinoin', 40, 'mg', 'oral'), dose('17:30', 'Isotretinoin', 40, 'mg', 'oral')], 'Isotretinoin').length, 2)
  const doubled = isoDays().map(e => ({ ...e, peptides: [...e.peptides, dose('04:31', 'Isotretinoin', 40, 'mg', 'oral')] }))
  assert.equal(dosesPerDay(doubled.slice(0, 7), 'Isotretinoin', TUE), 1, 'once a day, logged as two rows, stays once a day')
  // The day's amount over the doses — unless the doses logged are the label's own amount.
  assert.deepEqual(slotAmount({ dose: 80, unit: 'mg' }, 2, { dose: 40, unit: 'mg' }), { dose: 40, unit: 'mg' })
  assert.deepEqual(slotAmount({ dose: 120, unit: 'mg' }, 2, { dose: 40, unit: 'mg' }), { dose: 60, unit: 'mg' }, 'a stepped dose splits too')
  assert.deepEqual(slotAmount({ dose: 40, unit: 'mg' }, 2, { dose: 40, unit: 'mg' }), { dose: 40, unit: 'mg' }, 'a per-dose label')
  assert.deepEqual(slotAmount({ dose: 80, unit: 'mg' }, 1, null), { dose: 80, unit: 'mg' })
})

test('the morning dose leaves the evening one due — later until its time — and both done is logged', () => {
  const iso = plan => plan.due.filter(d => d.compound === 'Isotretinoin').map(d => [d.dose, d.unit, d.slot, d.slots, d.usualTime, d.now])
  assert.deepEqual(iso(duePlan({ rules: isoRules, entries: isoDays(), date: TUE, time: '04:40' })), [[40, 'mg', 0, 2, '04:30', true]])

  const morning = [...isoDays(), { date: TUE, peptides: [dose('04:41', 'Isotretinoin', 40, 'mg', 'oral')] }]
  const at = time => duePlan({ rules: isoRules, entries: morning, date: TUE, time })
  assert.deepEqual(iso(at('04:45')), [[40, 'mg', 1, 2, '17:30', false]])
  assert.ok(!at('04:45').logged.includes('Isotretinoin'))
  assert.equal(at('04:45').due.find(d => d.compound === 'Isotretinoin').taken, 1)
  assert.deepEqual(iso(at('15:30')), [[40, 'mg', 1, 2, '17:30', true]], 'due from DUE_LEAD_MINUTES before its usual time')

  const both = [...isoDays(), { date: TUE, peptides: [dose('04:41', 'Isotretinoin', 40, 'mg', 'oral'), dose('17:20', 'Isotretinoin', 40, 'mg', 'oral')] }]
  const done = duePlan({ rules: isoRules, entries: both, date: TUE, time: '18:00' })
  assert.deepEqual(iso(done), [])
  assert.ok(done.logged.includes('Isotretinoin'))

  // A back-filled day asks for every dose of it, each at its own usual time.
  assert.deepEqual(iso(duePlan({ rules: isoRules, entries: isoDays(), date: TUE, time: null, everySlot: true })), [[40, 'mg', 0, 2, '04:30', true], [40, 'mg', 1, 2, '17:30', true]])
  assert.deepEqual(iso(duePlan({ rules: isoRules, entries: morning, date: TUE, time: null, everySlot: true })), [[40, 'mg', 1, 2, '17:30', true]])
})

// --- the write, on the real schema ---

const dosesOn = (db, date) => JSON.parse(rowsOf(db, 'SELECT peptides FROM journal_entries WHERE date = ?', date)[0]?.peptides ?? '[]')

test('the append is one guarded statement: a compound the day holds is not written again', () => {
  const db = freshDb()
  const run = (entry, since, stopAt = 1) => db.prepare(APPEND_DOSE_SQL).run(TUE, JSON.stringify(entry), entry.compound, since, stopAt)
  run(dose('05:15', 'HGH', 2.5, 'iu', 'right_glute'), '')
  assert.deepEqual(dosesOn(db, TUE), [dose('05:15', 'HGH', 2.5, 'iu', 'right_glute')], 'a day with no row yet gets one')
  run(dose('05:16', 'HGH', 2.5, 'iu', 'right_glute'), '')
  assert.equal(dosesOn(db, TUE).length, 1, 'a due tap: any dose of it that day stops the write')
  run(dose('05:16', 'hCG', 250, 'iu', 'abdomen'), '')
  assert.deepEqual(dosesOn(db, TUE).map(p => p.compound), ['HGH', 'hCG'], 'another compound is appended after it')
  // A tap that names its compound: stopped only by a dose inside the guard window.
  run(dose('05:18', 'HGH', 2.5, 'iu', 'left_glute'), clockMinus('05:18', 5))
  assert.equal(dosesOn(db, TUE).length, 2, 'three minutes after the last one: the same tap again')
  run(dose('19:40', 'HGH', 2.5, 'iu', 'left_glute'), clockMinus('19:40', 5))
  assert.deepEqual(dosesOn(db, TUE).map(p => `${p.time} ${p.compound}`), ['05:15 HGH', '05:16 hCG', '19:40 HGH'], 'that evening: a second dose')
  // Nothing else on the row moved.
  db.prepare('UPDATE journal_entries SET notes = ?, water = ? WHERE date = ?').run('kept', '[{"time":"06:00","oz":12}]', TUE)
  run(dose('20:00', 'Evening Capsule', 40, 'mg', 'oral'), '')
  assert.deepEqual(rowsOf(db, 'SELECT notes, water FROM journal_entries WHERE date = ?', TUE), [{ notes: 'kept', water: '[{"time":"06:00","oz":12}]' }])
  // A due tap planned against one row of a twice-a-day compound writes the second, and only once.
  run(dose('17:30', 'Evening Capsule', 40, 'mg', 'oral'), '', 2)
  run(dose('17:31', 'Evening Capsule', 40, 'mg', 'oral'), '', 2)
  assert.deepEqual(dosesOn(db, TUE).filter(p => p.compound === 'Evening Capsule').map(p => p.time), ['20:00', '17:30'])
})

/** A database holding the fixture schedule and the fortnight's log, and an owner's request on it. */
function staged(days = fortnight()) {
  const db = freshDb()
  const sql = seedSql()
  db.exec(Array.isArray(sql) ? sql.join('\n') : sql)
  for (const day of days) insert(db, 'journal_entries', { date: day.date, peptides: day.peptides })
  const event = { context: { cloudflare: { env: { DB: d1Of(db) } }, auth: { role: 'owner', inviteId: null, issuedAt: 0, startedAt: 0 } } }
  return { db, event }
}
const audits = db => rowsOf(db, 'SELECT action, summary, before FROM audit_log ORDER BY id')

test('a due tap logs what the schedule has due now, once, as one audit entry', async () => {
  const { db, event } = staged()
  const first = await logDoseTap(event, { date: TUE, time: '05:15', source: 'one tap' })
  // The fixture's schedule on a Tuesday: hCG 250 IU, HGH 2.5 IU, Finasteride 1 mg — never logged, so no site.
  assert.deepEqual(first.appended, [
    dose('05:15', 'hCG', 250, 'iu', 'abdomen'),
    dose('05:15', 'HGH', 2.5, 'iu', 'right_glute'),
    dose('05:15', 'Finasteride', 1, 'mg', '')
  ])
  assert.deepEqual(first.peptides, first.appended)
  assert.deepEqual(dosesOn(db, TUE), first.appended)
  assert.equal(first.message, 'Logged hCG 250 IU, HGH 2.5 IU, Finasteride 1 mg.')
  assert.deepEqual(first.later, [])
  const log = audits(db)
  assert.equal(log.length, 1)
  assert.equal(log[0].action, 'create')
  assert.equal(log[0].summary, `+ hCG 250 IU, HGH 2.5 IU, Finasteride 1 mg on ${TUE} (one tap)`)

  // The same tap again: nothing is due, nothing is written, nothing is logged.
  const again = await logDoseTap(event, { date: TUE, time: '05:16', source: 'one tap' })
  assert.deepEqual(again.appended, [])
  assert.equal(again.message, 'Everything due today is already logged.'.replace('today', `on ${TUE}`))
  assert.equal(dosesOn(db, TUE).length, 3)
  assert.equal(audits(db).length, 1)
})

test('a due tap leaves the evening compound for later and says so; the day\'s other columns stay', async () => {
  const { db, event } = staged()
  // The capsule joins the schedule as a logged item of its own.
  db.exec(`INSERT INTO protocol_items (id, name, kind, category, injected, on_hand, sort, created_at) VALUES (2000, 'Evening Capsule', 'logged', 'compound', 0, 0, 99, 'x');
    INSERT INTO protocol_versions (item_id, from_date, to_date, dose_label, weekdays, created_at) VALUES (2000, '2026-10-01', NULL, '40 mg', '[0,1,2,3,4,5,6]', 'x');`)
  insert(db, 'journal_entries', { date: TUE, notes: 'slept badly', peptides: [dose('04:50', 'HGH', 2.5, 'iu', 'right_glute')] })
  const res = await logDoseTap(event, { date: TUE, time: '05:15', source: 'quick-log' })
  assert.deepEqual(res.appended.map(p => p.compound), ['hCG', 'Finasteride'], 'HGH is on the day already; the capsule is for the evening')
  assert.deepEqual(res.later.map(d => [d.compound, d.usualTime]), [['Evening Capsule', '20:05']])
  assert.match(res.message, /^Logged hCG 250 IU, Finasteride 1 mg\. Later on 2026-11-10: Evening Capsule 40 mg \(usually ~20:05\)\.$/)
  assert.equal(rowsOf(db, 'SELECT notes FROM journal_entries WHERE date = ?', TUE)[0].notes, 'slept badly')
  const [entry] = audits(db)
  assert.equal(entry.action, 'update')
  assert.deepEqual(Object.keys(JSON.parse(entry.before)).sort(), ['_columns', 'date', 'peptides'], 'the before-image is the doses alone: undoing the tap reverts that list only')

  // In the evening the same tap logs it.
  const evening = await logDoseTap(event, { date: TUE, time: '19:58', source: 'quick-log' })
  assert.deepEqual(evening.appended, [dose('19:58', 'Evening Capsule', 40, 'mg', 'oral')])
})

test('a tap that names its compound logs one dose of it — scheduled today or not — and not twice in five minutes', async () => {
  const { db, event } = staged()
  // Not due on a Tuesday, never logged: the amount is the schedule's.
  const t = await logDoseTap(event, { date: TUE, time: '05:15', compound: 'testosterone cypionate', source: 'quick-log' })
  assert.deepEqual(t.appended, [dose('05:15', 'Testosterone Cypionate', 75, 'mg', '')])
  assert.equal(t.message, 'Logged T 75 mg.')
  // No rule at all: the last dose, and it may be logged again later the same day.
  const one = await logDoseTap(event, { date: TUE, time: '20:00', compound: 'Evening Capsule', source: 'quick-log' })
  assert.deepEqual(one.appended, [dose('20:00', 'Evening Capsule', 30, 'mg', 'oral')])
  const twice = await logDoseTap(event, { date: TUE, time: '20:03', compound: 'Evening Capsule', source: 'quick-log' })
  assert.deepEqual(twice.appended, [])
  assert.equal(twice.message, 'Evening Capsule was already logged at 20:00, so this tap added nothing.')
  const second = await logDoseTap(event, { date: TUE, time: '20:30', compound: 'Evening Capsule', source: 'quick-log' })
  assert.equal(second.appended.length, 1)
  assert.deepEqual(dosesOn(db, TUE).map(p => `${p.time} ${p.compound}`), ['05:15 Testosterone Cypionate', '20:00 Evening Capsule', '20:30 Evening Capsule'])
  assert.equal(audits(db).length, 3, 'one entry per tap that wrote')
  // A compound nothing is known about is refused, and nothing is written.
  await assert.rejects(logDoseTap(event, { date: TUE, time: '21:00', compound: 'Mystery', source: 'quick-log' }), e => e.statusCode === 422 && /no scheduled amount and no earlier dose/.test(e.message))
  assert.equal(dosesOn(db, TUE).length, 3)
})

test('twice a day: the morning tap logs the first dose and names the evening one, the evening tap logs it, a third adds nothing', async () => {
  const { db, event } = staged(isoDays())
  db.exec(`INSERT INTO protocol_items (id, name, kind, category, injected, on_hand, sort, created_at) VALUES (2001, 'Isotretinoin', 'logged', 'oral', 0, 0, 99, 'x');
    INSERT INTO protocol_versions (item_id, from_date, to_date, dose_label, weekdays, created_at) VALUES (2001, '2026-10-01', NULL, '80 mg', '[0,1,2,3,4,5,6]', 'x');`)
  const morning = await logDoseTap(event, { date: TUE, time: '04:40', source: 'one tap' })
  assert.ok(morning.appended.some(p => p.compound === 'Isotretinoin' && p.dose === 40 && p.unit === 'mg'), 'half the day\'s 80 mg')
  assert.deepEqual(morning.later.map(d => [d.compound, d.dose, d.usualTime]), [['Isotretinoin', 40, '17:30']])
  assert.match(morning.message, /Later on 2026-11-10: \S+ 40 mg \(usually ~17:30\)\.$/)

  const early = await logDoseTap(event, { date: TUE, time: '05:00', source: 'one tap' })
  assert.deepEqual(early.appended, [], 'the evening dose is not logged at five in the morning')

  const evening = await logDoseTap(event, { date: TUE, time: '17:25', source: 'one tap' })
  assert.deepEqual(evening.appended, [dose('17:25', 'Isotretinoin', 40, 'mg', 'oral')])
  const third = await logDoseTap(event, { date: TUE, time: '17:27', source: 'one tap' })
  assert.deepEqual(third.appended, [])
  assert.equal(third.message, `Everything due on ${TUE} is already logged.`)
  assert.deepEqual(dosesOn(db, TUE).filter(p => p.compound === 'Isotretinoin').map(p => p.time), ['04:40', '17:25'])
})

test('a failed read fails the tap before anything is written', async () => {
  const { db, event } = staged()
  event.context.cloudflare.env.DB.fail(/SELECT \* FROM journal_entries/)
  await assert.rejects(logDoseTap(event, { date: TUE, time: '05:15', source: 'one tap' }), /Network connection lost/)
  assert.deepEqual(dosesOn(db, TUE), [])
  assert.equal(audits(db).length, 0)
})
