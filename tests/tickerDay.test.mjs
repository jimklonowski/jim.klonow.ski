import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BARE_EYED, DEMO_UNREACHABLE, FEVER_BPM, WORLD_DAYS, accessoriesFor, achievementsOf, best, birthdayOf, bowlFor, clockLabel, cobwebsFor,
  crusherWallOf, doseDatesOf, doseKeysOf, dropGermsOf, feverOf, heldPoseOf, hourOf, hungerOf, invaderKindFor, invadersWaveOf, isAsleep, isCleanWeek, isEvening, isInjected, isNight, mazeGhostsOf, mealDayOf,
  moodWordOf, oldestOpenVial, paddleScaleFor, practiceWords, reachableAchievements, skyFor, sodasInWeek, unloggedInWeek, walkDayOf, walkPropFor,
  weekTallyOf, workoutHrOf, worldDaysOf,
  STREAK_RECORD_MIN, WIRED_CAFFEINE_MG, dayDrinksOf, streakChaseOf, wiredOf, yearAgoOf, yearBefore
} from '../shared/utils/tickerDay.ts'
import { shiftDays } from '../shared/utils/dates.ts'
import { MANE_TIERS } from '../shared/utils/tickerWardrobe.ts'
import { RULES } from './_fixtures/protocol.mjs'

const TODAY = '2026-10-23'
const day = (date, over = {}) => ({ date, ...over })

test('the clock: night from dusk to wake, asleep from bedtime, the sky golden at the edges of the day', () => {
  assert.equal(hourOf(null), null)
  assert.equal(hourOf('14:05'), 14)
  assert.equal(clockLabel('14:05'), '2:05 pm')
  assert.equal(clockLabel('00:30'), '12:30 am')
  assert.equal(clockLabel(null), '')
  assert.equal(isNight(19), true)
  assert.equal(isAsleep(19), false)
  assert.equal(isAsleep(22), true)
  assert.equal(isAsleep(5), true)
  assert.equal(isNight(6), false)
  assert.equal(skyFor(null), 'day')
  assert.equal(skyFor(7), 'golden')
  assert.equal(skyFor(12), 'day')
  assert.equal(skyFor(17), 'golden')
  assert.equal(skyFor(23), 'night')
})

test('the plate and the walk fall back one day when today is still empty', () => {
  const dose = [{ compound: 'X', dose: 1, unit: 'mg' }]
  assert.equal(mealDayOf([day('2026-10-22', { peptides: dose })], TODAY), '2026-10-22')
  assert.equal(mealDayOf([day('2026-10-22', { peptides: dose }), day(TODAY, { peptides: dose })], TODAY), TODAY)
  assert.equal(mealDayOf([day('2026-10-21', { peptides: dose })], TODAY), TODAY, 'two days back is too far — today, empty')
  const w = (date, duration_min, workout_type = 'Walk', avg_hr = null) => ({ date, duration_min, workout_type, avg_hr })
  assert.equal(walkDayOf([w('2026-10-22', 30)], TODAY), '2026-10-22')
  assert.equal(walkDayOf([w(TODAY, 30)], TODAY), TODAY)
  assert.equal(workoutHrOf([w(TODAY, 60, 'Walk', 100), w(TODAY, 20, 'Lift', 140)]), 110, 'weighted by duration')
  assert.equal(workoutHrOf([w(TODAY, 60)]), null)
  assert.equal(walkPropFor([w(TODAY, 20, 'Disc Golf'), w(TODAY, 50, 'Traditional Strength Training')]), 'dumbbell', 'the longest session picks the prop')
  assert.equal(walkPropFor([w(TODAY, 20, 'Cycling')]), 'helmet')
  assert.equal(walkPropFor([w(TODAY, 20, 'Yoga')]), null)
  assert.equal(sodasInWeek([day('2026-10-17', { sodas: [{}] }), day('2026-10-16', { sodas: [{}, {}] }), day(TODAY, { sodas: [{}] })], TODAY), 2, 'seven days ending today')
})

test('fever: the newest RHR against a two-week baseline with enough readings, only when fresh', () => {
  const prior = Array.from({ length: 6 }, (_, i) => day(`2026-10-${String(10 + i).padStart(2, '0')}`, { rhr: 50 }))
  assert.deepEqual(feverOf([...prior, day(TODAY, { rhr: 50 + FEVER_BPM })], TODAY), { rhr: 57, baseline: 50, over: 7 })
  assert.equal(feverOf([...prior, day(TODAY, { rhr: 56 })], TODAY), null, 'six over is not a fever')
  assert.equal(feverOf([...prior, day('2026-10-20', { rhr: 60 })], TODAY), null, 'a stale reading never reads as a fever')
  assert.equal(feverOf([...prior.slice(0, 4), day(TODAY, { rhr: 60 })], TODAY), null, 'four prior readings are too few for a baseline')
})

test('hunger: without rules it is fed by anything logged; with them, due doses unlogged after dark make it hungry', () => {
  assert.equal(hungerOf({ rulesApply: false, due: 0, missing: 0, logged: 0, doses: 2, evening: false }), 'fed')
  assert.equal(hungerOf({ rulesApply: false, due: 0, missing: 0, logged: 0, doses: 0, evening: true }), 'waiting')
  assert.equal(hungerOf({ rulesApply: true, due: 0, missing: 0, logged: 0, doses: 0, evening: false }), 'rest')
  assert.equal(hungerOf({ rulesApply: true, due: 0, missing: 0, logged: 1, doses: 1, evening: false }), 'fed')
  assert.equal(hungerOf({ rulesApply: true, due: 2, missing: 0, logged: 2, doses: 2, evening: true }), 'fed')
  assert.equal(hungerOf({ rulesApply: true, due: 2, missing: 1, logged: 1, doses: 1, evening: false }), 'waiting')
  assert.equal(hungerOf({ rulesApply: true, due: 2, missing: 1, logged: 1, doses: 1, evening: true }), 'hungry')
  // Hungry is an evening thing: five past midnight is dark, but it is the new day's morning and nothing on its plate is late.
  assert.deepEqual([0, 5, 6, 18, 19, 23].map(isEvening), [false, false, false, false, true, true])
  assert.equal(isEvening(null), false)
  assert.equal(isNight(0) && !isEvening(0), true)
  assert.equal(hungerOf({ rulesApply: true, due: 2, missing: 2, logged: 0, doses: 0, evening: isEvening(0) }), 'waiting', '12:05 am')
})

test('cobwebs gather on unlogged days of the last week (yesterday back, never today)', () => {
  const logged = d => day(d, { peptides: [{ compound: 'X' }] })
  assert.equal(unloggedInWeek([logged('2026-10-22'), logged('2026-10-21'), day(TODAY)], TODAY), 5)
  assert.equal(cobwebsFor(0), 0)
  assert.equal(cobwebsFor(2), 1)
  assert.equal(cobwebsFor(3), 2)
  assert.equal(cobwebsFor(5), 3)
})

test('the mood ladder: one order, read as a pose and as a word', () => {
  const base = { asleep: false, wired: false, fever: null, drawStatus: null, hunger: 'fed', sluggish: false, sodasToday: 0, recovery: null, readiness: null }
  assert.deepEqual([heldPoseOf(base), moodWordOf(base)], [null, 'steady'])
  assert.deepEqual([heldPoseOf({ ...base, asleep: true, fever: { rhr: 1, baseline: 1, over: 9 } }), moodWordOf({ ...base, asleep: true })], ['asleep', 'asleep'])
  assert.deepEqual([heldPoseOf({ ...base, fever: { rhr: 60, baseline: 50, over: 10 } }), moodWordOf({ ...base, fever: { rhr: 60, baseline: 50, over: 10 } })], ['feverish', 'feverish'])
  assert.deepEqual([heldPoseOf({ ...base, drawStatus: 'today' }), moodWordOf({ ...base, drawStatus: 'today' })], ['nervous', 'nervous'])
  assert.deepEqual([heldPoseOf({ ...base, hunger: 'hungry' }), moodWordOf({ ...base, hunger: 'hungry' })], ['hungry', 'hungry'])
  assert.deepEqual([heldPoseOf({ ...base, drawStatus: 'overdue' }), moodWordOf({ ...base, drawStatus: 'overdue' })], ['impatient', 'impatient'])
  assert.deepEqual([heldPoseOf({ ...base, sluggish: true, sodasToday: 3 }), moodWordOf({ ...base, sluggish: true })], [null, 'sleepy'], 'the sluggish prop draws its own slump')
  assert.deepEqual([heldPoseOf({ ...base, sodasToday: 3 }), moodWordOf({ ...base, sodasToday: 3 })], ['worried', 'queasy'])
  assert.deepEqual([heldPoseOf({ ...base, recovery: 85 }), moodWordOf({ ...base, recovery: 85 })], ['happy', 'great'])
  assert.deepEqual([heldPoseOf({ ...base, recovery: 20 }), moodWordOf({ ...base, recovery: 20 })], ['worried', 'rough'])
  assert.deepEqual([heldPoseOf({ ...base, recovery: 50 }), moodWordOf({ ...base, recovery: 50 })], [null, 'steady'])
  // Audit #44 item 91. In bed on late caffeine it has one eye open; awake, the caffeine changes nothing.
  assert.deepEqual([heldPoseOf({ ...base, asleep: true, wired: true }), moodWordOf({ ...base, asleep: true, wired: true })], ['wired', 'wired'])
  assert.deepEqual([heldPoseOf({ ...base, wired: true }), moodWordOf({ ...base, wired: true })], [null, 'steady'])
  assert.ok(BARE_EYED.has('wired'), 'the shades come off for the one open eye')
  // The readiness call: an easy day is held sitting — over a good recovery, under anything louder; a day good to train holds nothing (the page flexes once).
  assert.deepEqual([heldPoseOf({ ...base, readiness: 'easy' }), moodWordOf({ ...base, readiness: 'easy' })], ['sit', 'resting'])
  assert.deepEqual([heldPoseOf({ ...base, readiness: 'easy', recovery: 85 }), moodWordOf({ ...base, readiness: 'easy', recovery: 85 })], ['sit', 'resting'])
  assert.deepEqual([heldPoseOf({ ...base, readiness: 'easy', sodasToday: 3 }), moodWordOf({ ...base, readiness: 'easy', sodasToday: 3 })], ['worried', 'queasy'])
  assert.deepEqual([heldPoseOf({ ...base, readiness: 'go' }), moodWordOf({ ...base, readiness: 'go' })], [null, 'steady'])
  assert.deepEqual([heldPoseOf({ ...base, readiness: 'steady' }), moodWordOf({ ...base, readiness: 'steady' })], [null, 'steady'])
})

test('wired: past bedtime on enough late caffeine — and after midnight it is yesterday afternoon\'s', () => {
  const bottle = { time: '15:00', drink: 'Dr Pepper', size: '20oz bottle' } // 68 mg, after 14:00
  const can = { time: '16:00', drink: 'Coke', size: '12oz can' } // 34 mg
  const morning = { time: '09:00', drink: 'Coffee', size: '12oz cup' } // 140 mg, but before 14:00
  assert.ok(34 < WIRED_CAFFEINE_MG && WIRED_CAFFEINE_MG <= 68, 'one can of cola lets it sleep; a 20 oz bottle does not')
  assert.deepEqual(wiredOf([day(TODAY, { sodas: [bottle] })], TODAY, 22), { mg: 68, date: TODAY })
  assert.equal(wiredOf([day(TODAY, { sodas: [bottle] })], TODAY, 21), null, 'not in bed yet')
  assert.equal(wiredOf([day(TODAY, { sodas: [bottle] })], TODAY, null), null, 'the clock has not ticked')
  assert.equal(wiredOf([day(TODAY, { sodas: [can, morning] })], TODAY, 23), null, 'the morning coffee is not late caffeine')
  assert.deepEqual(wiredOf([day(TODAY, { sodas: [can, can] })], TODAY, 23), { mg: 68, date: TODAY }, 'two late cans add up')
  assert.deepEqual(wiredOf([day('2026-10-22', { sodas: [bottle] })], TODAY, 1), { mg: 68, date: '2026-10-22' }, '1 am: the date rolled over, the caffeine did not')
  assert.equal(wiredOf([day('2026-10-22', { sodas: [bottle] })], TODAY, 23), null, 'by the next night it has worn off')
})

test('the day\'s drinks, split the way the meters split them: the newest soda and the newest drink that is not one', () => {
  const list = [
    { time: '09:00', drink: 'Coffee', size: '12oz cup' },
    { time: '12:30', drink: 'Dr Pepper', size: '12oz can' },
    { time: '15:00', drink: 'Gatorade', size: '20oz bottle' },
    { time: '13:00', drink: ' Coke ', size: '12oz can' }
  ]
  assert.deepEqual(dayDrinksOf(list), {
    soda: { name: 'coke', kind: 'soda', water: false },
    other: { name: 'gatorade', kind: 'sports', water: true },
    others: 2
  })
  assert.deepEqual(dayDrinksOf([{ time: '10:00' }]), { soda: { name: null, kind: 'soda', water: false }, other: null, others: 0 }, 'an unnamed drink is a soda with no name to say')
  assert.equal(dayDrinksOf([{ drink: 'Sprite' }, { drink: 'Root Beer' }]).soda.name, 'root beer', 'with no clock to go by, the later row is the newer')
  assert.deepEqual(dayDrinksOf([{ time: '08:00', drink: 'Peach Tea', size: '12oz can' }]).other, { name: 'peach tea', kind: 'tea', water: false })
  assert.deepEqual(dayDrinksOf(null), { soda: null, other: null, others: 0 })
})

test('callbacks: this day last year from whatever the log holds for it', () => {
  assert.equal(yearBefore(TODAY), '2025-10-23')
  assert.equal(yearBefore('2028-02-29'), '2027-02-28', 'a leap day looks back at the 28th')
  const w = (duration_min, workout_type) => ({ date: '2025-10-23', duration_min, workout_type, avg_hr: null })
  const health = [{ date: '2025-10-23', recovery_score: 60, sleep_total_min: 372 }]
  assert.deepEqual(
    yearAgoOf([day('2025-10-23', { weight_lbs: 201.4, rhr: 58 })], health, [w(30, 'Walk'), w(45.4, 'Cycling')], TODAY),
    { date: '2025-10-23', weight: 201.4, workoutMin: 75, workoutType: 'Cycling', sleepMin: 372, rhr: 58, notable: true }
  )
  assert.deepEqual(
    yearAgoOf([], health, [], TODAY),
    { date: '2025-10-23', weight: null, workoutMin: 0, workoutType: null, sleepMin: 372, rhr: null, notable: false },
    'a night alone is there to quote, not to bring up unasked'
  )
  assert.equal(yearAgoOf([day('2025-10-22', { weight_lbs: 200 })], [], [], TODAY), null, 'the day before is not the day')
})

test('callbacks: the streak against the record before it, on the three days worth saying', () => {
  const run = (from, n) => Array.from({ length: n }, (_, i) => day(shiftDays(from, i), { notes: 'x' }))
  const record = run('2026-09-01', 10) // Sep 1–10
  const chase = n => streakChaseOf([...record, ...run(shiftDays(TODAY, -(n - 1)), n)], TODAY)
  assert.deepEqual(chase(9), { streak: 9, record: 10, end: '2026-09-10', gap: 1, loggedToday: true })
  assert.deepEqual(chase(10), { streak: 10, record: 10, end: '2026-09-10', gap: 0, loggedToday: true })
  assert.deepEqual(chase(11), { streak: 11, record: 10, end: '2026-09-10', gap: -1, loggedToday: true })
  assert.equal(chase(12), null, 'two past the record is old news')
  assert.equal(chase(4), null, 'nowhere near it')
  // Today not logged yet: the run through yesterday still stands, and logging today is the next step.
  assert.deepEqual(
    streakChaseOf([...record, ...run('2026-10-14', 9)], TODAY),
    { streak: 9, record: 10, end: '2026-09-10', gap: 1, loggedToday: false }
  )
  assert.equal(streakChaseOf([...run('2026-09-01', STREAK_RECORD_MIN - 1), ...run(shiftDays(TODAY, -4), 5)], TODAY), null, 'a record under a week is not one to chase')
  assert.equal(streakChaseOf(record, TODAY), null, 'no run going')
})

test('a jab or a swallow: the standing rule, then the oral words, then the catalogue', () => {
  const vialByDefault = () => 'vial'
  assert.equal(isInjected('Testosterone Cypionate', () => 'tablet', RULES), true, 'the rule says injected whatever the catalogue thinks')
  assert.equal(isInjected('Iron Bisglycinate', vialByDefault, RULES), false)
  assert.equal(isInjected('Vitamin D3', vialByDefault, RULES), false)
  assert.equal(isInjected('Something New', vialByDefault, RULES), true)
  assert.equal(isInjected('Something New', () => 'capsule', RULES), false)
  const injected = c => /x/i.test(c)
  assert.equal(bowlFor('waiting', [{ compound: 'X' }], injected), 'bowl-empty')
  assert.equal(bowlFor('fed', [{ compound: 'X' }], injected), 'bowl-shots')
  assert.equal(bowlFor('fed', [{ compound: 'Pill' }], injected), 'bowl-full')
  assert.equal(bowlFor('fed', [{ compound: 'X' }, { compound: 'Pill' }], injected), 'bowl-mixed')
})

test('the props layer: bowl first, mane under the hats, one hat at a time, shades off for the face poses, the vet from three days out', () => {
  const base = { bowl: 'bowl-full', worn: new Set(['crown', 'sweatband', 'shades', 'medal']), carried: null, mane: 0, birthday: false, pose: null, cleanWeek: false, bandaged: false, draw: null }
  assert.deepEqual(accessoriesFor(base), ['bowl-full', 'crown', 'sweatband', 'shades', 'medal'])
  assert.deepEqual(accessoriesFor({ ...base, mane: 2, birthday: true }).slice(1, 3), [MANE_TIERS[1].prop, 'party-hat'], 'the mane goes on before the hat')
  assert.deepEqual(accessoriesFor({ ...base, birthday: true }).slice(0, 2), ['bowl-full', 'party-hat'], 'the party hat beats the crown')
  assert.deepEqual(accessoriesFor({ ...base, carried: 'cap' }).slice(0, 2), ['bowl-full', 'cap'], 'the cap beats the crown')
  assert.ok(accessoriesFor({ ...base, carried: 'dumbbell' }).includes('dumbbell'))
  assert.ok(accessoriesFor({ ...base, carried: 'dumbbell' }).includes('crown'), 'a carried dumbbell leaves the crown on')
  for (const pose of BARE_EYED) assert.ok(!accessoriesFor({ ...base, pose }).includes('shades'), `${pose}: shades off`)
  assert.ok(accessoriesFor({ ...base, pose: 'happy' }).includes('shades'))
  assert.ok(accessoriesFor({ ...base, cleanWeek: true, bandaged: true }).includes('gold-star'))
  assert.ok(accessoriesFor({ ...base, bandaged: true }).includes('bandage'))
  assert.ok(!accessoriesFor({ ...base, draw: { status: 'upcoming', inDays: 4 } }).includes('calendar'))
  assert.ok(accessoriesFor({ ...base, draw: { status: 'upcoming', inDays: 3 } }).includes('calendar'))
  assert.deepEqual(accessoriesFor({ ...base, draw: { status: 'today', inDays: 0 } }).slice(-2), ['calendar', 'lab-coat'])
})

test('dose keys number a compound dosed more than once in the day', () => {
  const doses = [{ compound: 'Iron', dose: 25, unit: 'mg' }, { compound: 'Iron', dose: 25, unit: 'mg' }, { compound: 'HGH', dose: 2, unit: 'iu' }]
  assert.deepEqual(doseKeysOf(doses), ['Iron 25 mg#1', 'Iron 25 mg#2', 'HGH 2 IU#1'])
})

test('the record book and the vitals: best by max or min, skipping blanks; birthdays; the oldest open vial', () => {
  assert.deepEqual(best([{ v: 3 }, { v: null }, { v: 9 }], x => x.v, 'max'), { item: { v: 9 }, value: 9 })
  assert.deepEqual(best([{ v: 3 }, { v: null }, { v: 9 }], x => x.v, 'min'), { item: { v: 3 }, value: 3 })
  assert.equal(best([{ v: null }], x => x.v, 'max'), null)
  assert.equal(birthdayOf('2025-10-23', TODAY), 1)
  assert.equal(birthdayOf('2026-10-23', TODAY), null, 'hatch day itself is not a birthday')
  assert.equal(birthdayOf('2025-10-22', TODAY), null)
  assert.equal(birthdayOf(null, TODAY), null)
  assert.deepEqual(oldestOpenVial([
    { compound: 'A', status: 'active', opened_date: '2026-10-01' },
    { compound: 'B', status: 'active', opened_date: '2026-09-01' },
    { compound: 'C', status: 'sealed', opened_date: null },
    { compound: 'D', status: 'finished', opened_date: '2026-01-01' }
  ], TODAY), { compound: 'B', days: 52 })
  assert.equal(oldestOpenVial([{ compound: 'C', status: 'sealed' }], TODAY), null)
})

test('the schedule: dose dates by compound, the week tally, a clean week', () => {
  const entries = Array.from({ length: 7 }, (_, i) => day(`2026-10-${17 + i}`, { peptides: [{ compound: 'Daily' }] }))
  const dates = doseDatesOf(entries)
  assert.deepEqual([...dates.get('Daily')], ['2026-10-17', '2026-10-18', '2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23'])
  const daily = { compound: 'Daily', doseLabel: '1', weekdays: [0, 1, 2, 3, 4, 5, 6], from: '2026-01-01', injected: false }
  const tally = weekTallyOf([daily], dates, TODAY)
  assert.equal(tally.hit, 7)
  assert.deepEqual(tally.missed, [])
  assert.equal(isCleanWeek(tally), true)
  const gappy = weekTallyOf([daily], doseDatesOf(entries.filter(e => e.date !== '2026-10-19')), TODAY)
  assert.deepEqual(gappy.missed, [{ compound: 'Daily', date: '2026-10-19' }])
  assert.equal(isCleanWeek(gappy), false)
  assert.equal(isCleanWeek(null), false)
  assert.equal(isCleanWeek({ hit: 0, missed: [] }), false, 'nothing due is not a clean week')
})

test('the can crusher: one can per soda in the trailing month; a clean month offers the most recent wall for practice', () => {
  const entries = [
    day('2026-10-20', { sodas: [{ size: '12oz can' }, { size: '20oz bottle' }] }),
    day('2026-10-01', { sodas: [{ size: '12oz can' }] }),
    day('2026-09-20', { sodas: [{ size: '12oz can' }] })
  ]
  const wall = crusherWallOf(entries, TODAY)
  assert.equal(wall.count, 3, 'Sep 24 → Oct 23 holds the two of Oct 20 and the one of Oct 1; Sep 20 is out')
  assert.deepEqual(wall.cans.map(c => c.week), [0, 0, 3], 'rows by week back from today')
  assert.equal(wall.title, 'SEP 24 – OCT 23 · 3 CANS · 44 OZ')
  assert.equal(wall.practice, false)
  const month = crusherWallOf([day('2026-09-20', { sodas: [{ size: '12oz can' }] })], TODAY)
  assert.equal(month.practice, true, 'nothing this month: last month\'s wall')
  assert.equal(month.monthsBack, 1)
  assert.equal(month.count, 1)
  assert.match(month.title, /^AUG 25 – SEP 23 · 1 CAN · 12 OZ$/)
  assert.deepEqual(practiceWords(1), { label: 'last month', wall: 'last month\'s wall — this month is clean', aside: 'last month\'s — this one is clean' })
  // Clean for longer than that: the most recent window with a soda in it, however far back, so there is always the last wall to practise on.
  const longClean = crusherWallOf([day('2026-07-10', { sodas: [{ size: '12oz can' }, { drink: 'Gatorade', size: '20oz bottle' }] }), day('2026-03-01', { sodas: [{ size: '20oz bottle' }] })], TODAY)
  assert.deepEqual([longClean.practice, longClean.monthsBack, longClean.count, longClean.title], [true, 3, 1, 'JUN 26 – JUL 25 · 1 CAN · 12 OZ'], 'Jul 10 is 105 days back: the third window; the Gatorade is no can, March is an older wall')
  assert.deepEqual(practiceWords(3), { label: '3 months back', wall: 'the wall from 3 months back — clean ever since', aside: 'from 3 months back — clean ever since' })
  assert.equal(crusherWallOf([day('2026-09-23', { sodas: [{ size: '12oz can' }] })], TODAY).monthsBack, 1, 'thirty days back is last month\'s last day')
  // No soda ever: nothing to practise on, and it says so with last month's window.
  assert.deepEqual(crusherWallOf([], TODAY), { cans: [], count: 0, title: 'AUG 25 – SEP 23 · 0 CANS', practice: false, monthsBack: 0 })
  assert.equal(paddleScaleFor(null), 1)
  assert.equal(paddleScaleFor(100), 1.2)
  assert.equal(paddleScaleFor(0), 0.7)
})

test('the capsule maze: the month\'s most-logged sodas are the cans, in order, and the empty slots are germs', () => {
  const soda = (drink, size = '12oz can') => ({ time: '12:00', drink, size })
  const entries = [
    day('2026-10-20', { sodas: [soda('Coke'), soda('Dr Pepper'), soda('coke ')] }),
    day('2026-10-01', { sodas: [soda('Dr Pepper'), soda('Sprite'), soda(null)] }),
    day('2026-09-20', { sodas: [soda('Mountain Dew'), soda('Mountain Dew'), soda('Mountain Dew')] }) // out of the window
  ]
  const m = mazeGhostsOf(entries, TODAY)
  assert.deepEqual(m.ghosts, [
    { kind: 'can', label: 'COKE' }, { kind: 'can', label: 'DR PEPPER' }, { kind: 'can', label: 'SODA' }, { kind: 'can', label: 'SPRITE' }
  ], 'ties by name; an unnamed soda is SODA; Mountain Dew is out of the window')
  assert.equal(m.cans, 4)
  assert.equal(m.title, 'vs coke, dr pepper, soda, sprite')
  const one = mazeGhostsOf([day('2026-10-20', { sodas: [soda('Coke')] })], TODAY)
  assert.deepEqual(one.ghosts.map(g => g.kind), ['can', 'germ', 'germ', 'germ'])
  assert.equal(one.title, 'vs coke + 3 germs')
  assert.deepEqual(mazeGhostsOf([], TODAY), { ghosts: Array(4).fill({ kind: 'germ', label: null }), cans: 0, title: 'vs 4 germs' })
})

test('the capsule drop: a germ per soda this month, four at the least, the bottle\'s worth at the most', () => {
  const soda = (drink = 'Coke') => ({ time: '12:00', drink, size: '12oz can' })
  const entries = [
    day('2026-10-20', { sodas: [soda(), soda(), soda()] }),
    day('2026-10-01', { sodas: [soda('Sprite')] }),
    day('2026-09-20', { sodas: [soda(), soda()] }) // out of the window
  ]
  assert.deepEqual(dropGermsOf(entries, TODAY), { germs: 4, sodas: 4, title: '4 germs · 4 sodas this month' })
  assert.deepEqual(dropGermsOf([day('2026-10-20', { sodas: [soda()] })], TODAY), { germs: 4, sodas: 1, title: '4 germs · 1 soda this month' })
  assert.deepEqual(dropGermsOf([], TODAY), { germs: 4, sodas: 0, title: '4 germs · a clean month' })
  const heavy = Array.from({ length: 9 }, (_, i) => day(`2026-10-${String(10 + i).padStart(2, '0')}`, { sodas: Array(6).fill(soda()) }))
  assert.deepEqual(dropGermsOf(heavy, TODAY), { germs: 40, sodas: 54, title: '40 germs · 54 sodas this month' })
})

test('the soda invaders: a can per soda this month sized by the ounces, sorted into rows, germs filling a thin month', () => {
  assert.equal(invaderKindFor(7.5), 'mini')
  assert.equal(invaderKindFor(12), 'can')
  assert.equal(invaderKindFor(null), 'can')
  assert.equal(invaderKindFor(20), 'tall')
  const soda = (drink = 'Coke', size = '12oz can') => ({ time: '12:00', drink, size })
  const entries = [
    day('2026-10-20', { sodas: [soda(), soda('Mountain Dew', '20 oz bottle'), soda('Sprite', '7.5oz mini')] }),
    day('2026-10-01', { sodas: [soda('', 'a glass')] }),
    day('2026-09-20', { sodas: [soda(), soda()] }) // out of the window
  ]
  const w = invadersWaveOf(entries, TODAY)
  assert.deepEqual(w.wave, [
    { kind: 'tall', label: 'MOUNTAIN DEW' }, { kind: 'can', label: null }, { kind: 'can', label: 'COKE' }, { kind: 'mini', label: 'SPRITE' },
    { kind: 'germ', label: null }, { kind: 'germ', label: null }
  ], 'tall boys first, then cans in the month\'s order (an unnamed one has no letter), minis, then the germs that fill it to six')
  assert.deepEqual([w.cans, w.germs, w.sodas, w.title], [4, 2, 4, '4 cans + 2 germs · 4 sodas this month'])
  assert.deepEqual(invadersWaveOf([], TODAY), { wave: Array(6).fill({ kind: 'germ', label: null }), cans: 0, germs: 6, sodas: 0, title: '6 germs · a clean month' })
  const one = invadersWaveOf([day('2026-10-20', { sodas: [soda()] })], TODAY)
  assert.equal(one.title, '1 can + 5 germs · 1 soda this month')
  const heavy = Array.from({ length: 9 }, (_, i) => day(`2026-10-${String(10 + i).padStart(2, '0')}`, { sodas: Array(6).fill(soda()) }))
  const h = invadersWaveOf(heavy, TODAY)
  assert.deepEqual([h.wave.length, h.cans, h.germs, h.sodas, h.title], [40, 40, 0, 54, '40 cans · 54 sodas this month'], 'the newest forty of a heavy month')
})

test('the games read only the sodas: a sports drink, a tea or a coffee is no can, ghost, invader or patrol', () => {
  const drink = (name, size = '20oz bottle') => ({ time: '12:00', drink: name, size })
  const notSodas = [day('2026-10-20', { sodas: [drink('Gatorade'), drink('Peace Tea', '23oz can'), drink('Coffee', '12oz cup')] })]
  assert.deepEqual(crusherWallOf(notSodas, TODAY), crusherWallOf([], TODAY), 'a clean month has no wall')
  assert.deepEqual(mazeGhostsOf(notSodas, TODAY), mazeGhostsOf([], TODAY))
  assert.deepEqual(invadersWaveOf(notSodas, TODAY), invadersWaveOf([], TODAY))
  assert.equal(dropGermsOf(notSodas, TODAY).title, '4 germs · a clean month')
  const world = i => worldDaysOf({ entries: i, health: [], workouts: [], draws: [], rules: [], rulesApply: false, doseDates: new Map(), standing: [], today: TODAY })
  const dayOf = i => world(i).find(d => d.date === '2026-10-20')
  assert.deepEqual(dayOf(notSodas).sodas, [])
  assert.equal(dayOf(notSodas).logged, true, 'still a logged day — no pit')
  // Beside a soda, only the soda shows up.
  const mixed = [day('2026-10-20', { sodas: [drink('Gatorade'), drink('Dr Pepper', '12oz can'), drink('Peace Tea', '23oz can')] })]
  assert.equal(crusherWallOf(mixed, TODAY).title, 'SEP 24 – OCT 23 · 1 CAN · 12 OZ')
  assert.equal(mazeGhostsOf(mixed, TODAY).title, 'vs dr pepper + 3 germs')
  assert.equal(invadersWaveOf(mixed, TODAY).title, '1 can + 5 germs · 1 soda this month')
  assert.deepEqual(dayOf(mixed).sodas, [{ oz: 12 }])
})

test('the world\'s month: thirty days ending today, pits for unlogged days, a block on a draw day, cardio by family', () => {
  const entries = [day('2026-10-22', { peptides: [{ compound: 'X' }], sodas: [{ size: '12oz can' }] })]
  const days = worldDaysOf({
    entries,
    health: [{ date: '2026-10-22', recovery_score: 70, sleep_total_min: 400 }],
    workouts: [{ date: '2026-10-22', duration_min: 40, workout_type: 'Outdoor Walk', avg_hr: null }],
    draws: [{ date: '2026-10-22', sources: ['Quest'], markers: { a: 1, b: 2 } }],
    rules: [],
    rulesApply: false,
    doseDates: new Map(),
    standing: [],
    today: TODAY
  })
  assert.equal(days.length, WORLD_DAYS)
  assert.equal(days.at(-1).date, TODAY)
  assert.equal(days.at(-1).logged, false)
  const d = days.at(-2)
  assert.deepEqual(d, {
    date: '2026-10-22', logged: true, doses: 1, sodas: [{ oz: 12 }], workoutMin: 40, cardio: true, recovery: 70, sleepMin: 400,
    draw: true, drawLabel: 'Quest · 2 markers', goldStar: false
  })
})

test('the world\'s capsules: the daily meds count on a logged day, though they are never logged', () => {
  const standing = [
    { compound: 'Finasteride', label: '1 mg', from: '2026-10-21', to: null },
    { compound: 'Tadalafil', label: '5 mg', from: '2026-01-01', to: '2026-10-21' }
  ]
  const entries = [
    day('2026-10-20', { peptides: [{ compound: 'X' }] }),
    day('2026-10-21', { peptides: [{ compound: 'X' }] }),
    day('2026-10-22', { sodas: [{ size: '12oz can' }] })
  ]
  const days = worldDaysOf({ entries, health: [], workouts: [], draws: [], rules: [], rulesApply: false, doseDates: new Map(), standing, today: TODAY })
  const doses = date => days.find(d => d.date === date).doses
  assert.equal(doses('2026-10-20'), 2, 'the logged dose and the tadalafil')
  assert.equal(doses('2026-10-21'), 3, 'the day one ended and the other began: both in force')
  assert.equal(doses('2026-10-22'), 1, 'a logged day with no dose still has the finasteride')
  assert.equal(doses('2026-10-19'), 0, 'an unlogged day is a pit: nothing on it')
  const without = worldDaysOf({ entries, health: [], workouts: [], draws: [], rules: [], rulesApply: false, doseDates: new Map(), standing: [], today: TODAY })
  assert.deepEqual(['2026-10-20', '2026-10-21', '2026-10-22'].map(date => without.find(d => d.date === date).doses), [1, 1, 0], 'the log alone, as it used to count')
})

test('achievements: the fixed list behind the wearables, and the three the demo can never reach', () => {
  const all = achievementsOf({
    milestones: [{ prop: 'crown', name: 'the crown', goal: 100, progress: 12, unit: 'days in a row' }],
    loggedDays: 40, cleanWeek: true, finasterideStreak: 10, tadalafilStreak: 130,
    hiScores: { runner: { score: 600, date: TODAY }, crusher: { score: 100, date: TODAY, cleared: true }, world: { score: 50, date: TODAY, cleared: false, feats: ['chain-3'] }, maze: { score: 1810, date: TODAY, cleared: false }, drop: { score: 900, date: TODAY, cleared: true }, invaders: { score: 3100, date: TODAY, cleared: false } },
    pets: 5, visits: 2, draws: 14, scans: 2
  })
  assert.equal(all.length, 24, 'twenty-three fixed ones plus a card per wearable milestone')
  assert.deepEqual(all[0], { id: 'crown', name: 'Hundred Days', desc: 'a hundred logged days in a row — the crown', icon: 'i-lucide-crown', goal: 100, progress: 12, unit: 'days in a row', reward: 'crown' })
  const byId = Object.fromEntries(all.map(a => [a.id, a]))
  assert.equal(byId['runner-500'].progress, 600)
  assert.equal(byId['clean-sweep'].progress, 1)
  assert.equal(byId['chain-3'].progress, 1)
  assert.equal(byId['clean-month'].progress, 0)
  assert.equal(byId['clean-week'].progress, 1)
  assert.equal(byId['full-flow'].progress, 130)
  assert.equal(byId['maze-1000'].progress, 1810)
  assert.equal(byId['clean-plate'].progress, 0)
  assert.equal(byId['drop-1500'].progress, 900)
  assert.equal(byId['sterile'].progress, 1)
  assert.equal(byId['invaders-3000'].progress, 3100)
  assert.equal(byId['clear-sky'].progress, 0)
  assert.equal(reachableAchievements(all, false).length, 24)
  const demo = reachableAchievements(all, true)
  assert.equal(demo.length, 21, 'Clean Week is reachable since the sandbox has a schedule (P9); Luscious, Full Flow and Open House are not')
  assert.ok(demo.every(a => !DEMO_UNREACHABLE.has(a.id)))
})
