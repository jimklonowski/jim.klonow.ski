// The Health Auto Export payload parser (shared/utils/healthExport.ts) — audit #43 item 56: the
// metrics the webhook used to drop, with their units, and the sum-vs-last rule per metric.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bpRefinement, parseHealthExport } from '../shared/utils/healthExport.ts'

const metric = (name, units, ...data) => ({ name, units, data })
const on = (date, qty, extra = {}) => ({ date: `${date} 08:00:00 -0500`, qty, ...extra })

test('the metrics that used to be dropped land on the day, converted', () => {
  const { healthByDate } = parseHealthExport([
    metric('step_count', 'count', on('2026-10-21', 8421)),
    metric('active_energy', 'kcal', on('2026-10-21', 612.4)),
    metric('basal_energy_burned', 'kJ', on('2026-10-21', 7531.2)), // 1800 kcal
    metric('respiratory_rate', 'count/min', on('2026-10-21', 14.83)),
    metric('blood_oxygen_saturation', '%', on('2026-10-21', 0.97)),
    metric('waist_circumference', 'cm', on('2026-10-21', 86.36)), // 34.0 in
    metric('dietary_water', 'mL', on('2026-10-21', 1182.9)), // 40.0 oz
    metric('sleep_analysis', 'hr', on('2026-10-21', null, { rem: 1.5, deep: 1, core: 4.5, awake: 0.25, sleepStart: '2026-10-20 23:12:00 -0500', sleepEnd: '2026-10-21 06:27:00 -0500' }))
  ])
  assert.deepEqual(healthByDate['2026-10-21'], {
    steps: 8421,
    active_kcal: 612.4,
    basal_kcal: 1800,
    resp_rate: 14.8,
    spo2_pct: 97,
    waist_in: 34,
    dietary_water_oz: 40,
    sleep_rem_min: 90,
    sleep_deep_min: 60,
    sleep_core_min: 270,
    sleep_awake_min: 15,
    sleep_total_min: 420,
    sleep_start: '2026-10-20 23:12:00 -0500',
    sleep_end: '2026-10-21 06:27:00 -0500',
    sleep_source: 'health'
  })
})

test('counts and energies sum over an hourly export; readings keep the day\'s last', () => {
  const { healthByDate } = parseHealthExport([
    metric('step_count', 'count', on('2026-10-21', 1000), on('2026-10-21', 2500), on('2026-10-22', 300)),
    metric('active_energy', 'kcal', on('2026-10-21', 100.26), on('2026-10-21', 200.11)),
    metric('dietary_water', 'fl_oz', on('2026-10-21', 12), on('2026-10-21', 8)),
    metric('oxygen_saturation', '%', on('2026-10-21', 95), on('2026-10-21', 98)),
    metric('waist_circumference', 'in', on('2026-10-21', 34.5), on('2026-10-21', 34.2))
  ])
  assert.deepEqual(healthByDate['2026-10-21'], { steps: 3500, active_kcal: 300.4, dietary_water_oz: 20, spo2_pct: 98, waist_in: 34.2 })
  assert.deepEqual(healthByDate['2026-10-22'], { steps: 300 })
})

test('the sampled readings are the day\'s mean, daylight its sum, each converted (migration 0027)', () => {
  const { healthByDate } = parseHealthExport([
    metric('time_in_daylight', 'min', on('2026-12-07', 22), on('2026-12-07', 31.26)),
    metric('breathing_disturbances', 'count', on('2026-12-07', 3.42)),
    metric('walking_heart_rate_average', 'count/min', on('2026-12-07', 97.6)),
    metric('cardio_recovery', 'count/min', on('2026-12-07', 28), on('2026-12-07', 33)),
    metric('walking_speed', 'km/hr', on('2026-12-07', 4.8), on('2026-12-07', 5.2)), // 5.0 km/h
    metric('walking_step_length', 'cm', on('2026-12-07', 71.12)), // 28.0 in
    metric('walking_asymmetry_percentage', '%', on('2026-12-07', 0), on('2026-12-07', 0.8)),
    metric('walking_double_support_percentage', '%', on('2026-12-07', 27.5), on('2026-12-07', 28.5)),
    metric('walking_speed', 'mi/hr', on('2026-12-08', 3.1))
  ])
  assert.deepEqual(healthByDate['2026-12-07'], {
    daylight_min: 53.3,
    breathing_disturbances: 3.4,
    walking_hr_avg: 98,
    cardio_recovery_bpm: 31,
    walking_speed_mph: 3.11,
    walking_step_length_in: 28,
    walking_asymmetry_pct: 0.4,
    walking_double_support_pct: 28
  })
  assert.deepEqual(healthByDate['2026-12-08'], { walking_speed_mph: 3.1 })
})

test('walking asymmetry takes the form the delivery\'s other percentages are in', () => {
  // Fractions throughout: a double-support share of 0.28 can only be 28 %, so 0.012 is 1.2 %.
  const asFractions = parseHealthExport([
    metric('walking_double_support_percentage', '%', on('2026-12-07', 0.28)),
    metric('walking_asymmetry_percentage', '%', on('2026-12-07', 0.012))
  ]).healthByDate['2026-12-07']
  assert.deepEqual(asFractions, { walking_double_support_pct: 28, walking_asymmetry_pct: 1.2 })
  // Percent throughout: a blood oxygen of 97 says so, and 0.6 stays 0.6 %.
  const asPercent = parseHealthExport([
    metric('blood_oxygen_saturation', '%', on('2026-12-07', 97)),
    metric('walking_asymmetry_percentage', '%', on('2026-12-07', 0.6))
  ]).healthByDate['2026-12-07']
  assert.equal(asPercent.walking_asymmetry_pct, 0.6)
  // Alone in the delivery there is nothing to tell by: read as percent.
  assert.equal(parseHealthExport([metric('walking_asymmetry_percentage', '%', on('2026-12-07', 0.6))]).healthByDate['2026-12-07'].walking_asymmetry_pct, 0.6)
})

// 2026-11-07: Apple Watch on the charger, Whoop on. Whoop writes the night to HealthKit as one
// unstaged "asleep" sample, and its nap as a second one; the stages read 0 beside both, and the
// last point of the day (the nap) used to win — the home card read 0h00m with the nap's hours.
const whoopNight = { rem: 0, deep: 0, core: 0, awake: 0, asleep: 7, sleepStart: '2026-11-06 20:10:00 -0600', sleepEnd: '2026-11-07 04:10:00 -0600' }
const whoopNap = { rem: 0, deep: 0, core: 0, awake: 0.2, asleep: 1.27, sleepStart: '2026-11-07 10:07:36 -0600', sleepEnd: '2026-11-07 11:39:22 -0600' }
const whoopNightRow = { sleep_total_min: 420, sleep_awake_min: 0, sleep_start: '2026-11-06 20:10:00 -0600', sleep_end: '2026-11-07 04:10:00 -0600', sleep_source: 'health' }

test('a stageless night takes its total from `asleep`, with no stage minutes written', () => {
  const { healthByDate } = parseHealthExport([metric('sleep_analysis', 'hr', on('2026-11-07', null, whoopNight))])
  assert.deepEqual(healthByDate['2026-11-07'], whoopNightRow)
})

test('the day\'s longest sleep session wins, whichever order the points arrive in', () => {
  const napLast = parseHealthExport([metric('sleep_analysis', 'hr', on('2026-11-07', null, whoopNight), on('2026-11-07', null, whoopNap))])
  const napFirst = parseHealthExport([metric('sleep_analysis', 'hr', on('2026-11-07', null, whoopNap), on('2026-11-07', null, whoopNight))])
  assert.deepEqual(napLast.healthByDate['2026-11-07'], whoopNightRow, 'the nap after the night')
  assert.deepEqual(napFirst.healthByDate['2026-11-07'], whoopNightRow, 'the nap before the night')

  // A staged Apple Watch night, then a Whoop nap on the same day: the stages stay.
  const staged = { rem: 1.5, deep: 1, core: 4.5, awake: 0.25, sleepStart: '2026-11-06 23:12:00 -0600', sleepEnd: '2026-11-07 06:27:00 -0600' }
  const { healthByDate } = parseHealthExport([metric('sleep_analysis', 'hr', on('2026-11-07', null, staged), on('2026-11-07', null, whoopNap))])
  assert.deepEqual(healthByDate['2026-11-07'], {
    sleep_total_min: 420, sleep_rem_min: 90, sleep_deep_min: 60, sleep_core_min: 270, sleep_awake_min: 15,
    sleep_start: '2026-11-06 23:12:00 -0600', sleep_end: '2026-11-07 06:27:00 -0600', sleep_source: 'health'
  })
})

test('a sleep point with nothing asleep in it writes nothing, so it can never zero a night', () => {
  const { healthByDate } = parseHealthExport([
    metric('sleep_analysis', 'hr', on('2026-11-07', null, whoopNight), on('2026-11-07', null, { rem: 0, deep: 0, core: 0, awake: 0.1, asleep: 0 }))
  ])
  assert.deepEqual(healthByDate['2026-11-07'], whoopNightRow)
})

test('the vitals still go to the journal row; a point with no date, an unknown metric and a null reading write nothing', () => {
  const { byDate, healthByDate } = parseHealthExport([
    metric('body_mass', 'kg', on('2026-10-21', 82.3)), // 181.4 lbs
    metric('resting_heart_rate', 'count/min', on('2026-10-21', 54.6)),
    metric('blood_pressure', 'mmHg', { date: '2026-10-21 07:00:00 -0500', systolic: 121.4, diastolic: 77.6 }),
    metric('something_new', 'x', on('2026-10-23', 1)),
    metric('step_count', 'count', { qty: 500 }, on('2026-10-24', null)),
    metric('sleep_analysis', 'hr', on('2026-10-24', null, { asleep: 0 }))
  ])
  assert.deepEqual(byDate['2026-10-21'], { weight_lbs: 181.4, rhr: 55, bp_systolic: 121, bp_diastolic: 78 })
  assert.deepEqual(healthByDate['2026-10-21'], {})
  assert.deepEqual(healthByDate['2026-10-23'], {}, 'an unknown metric makes an empty bucket the webhook skips')
  assert.deepEqual(healthByDate['2026-10-24'], {}, 'a null reading and a stageless night write nothing')
  assert.equal('undefined' in byDate, false)
})

test('blood pressure is the mean of the morning\'s session, not the last reading listed', () => {
  const bp = (time, systolic, diastolic) => ({ date: `2026-11-08 ${time} -0600`, systolic, diastolic })
  // A cuff's 3x mode: three readings a minute apart (the 98–112 spread Apple Health showed),
  // listed out of order, plus an evening reading that is another session.
  const { byDate } = parseHealthExport([{ name: 'blood_pressure', units: 'mmHg', data: [bp('07:03:10', 98, 64), bp('07:01:00', 112, 68), bp('07:02:05', 105, 66), bp('19:30:00', 131, 84)] }])
  assert.deepEqual(byDate['2026-11-08'], { bp_systolic: 105, bp_diastolic: 66 })

  // One reading is itself; the split metrics average the same way; two days stay apart.
  assert.deepEqual(parseHealthExport([{ name: 'blood_pressure', data: [bp('07:00:00', 121.4, 77.6)] }]).byDate['2026-11-08'], { bp_systolic: 121, bp_diastolic: 78 })
  const split = parseHealthExport([
    { name: 'blood_pressure_systolic', data: [{ date: '2026-11-08 07:00:00 -0600', qty: 120 }, { date: '2026-11-08 07:01:00 -0600', qty: 116 }, { date: '2026-11-09 07:00:00 -0600', qty: 110 }] },
    { name: 'blood_pressure_diastolic', data: [{ date: '2026-11-08 07:00:00 -0600', qty: 76 }, { date: '2026-11-08 07:01:00 -0600', qty: 72 }] }
  ]).byDate
  assert.deepEqual(split['2026-11-08'], { bp_systolic: 118, bp_diastolic: 74 })
  assert.deepEqual(split['2026-11-09'], { bp_systolic: 110 })
  // A date with no clock time (a daily aggregate) still counts every point.
  assert.deepEqual(parseHealthExport([{ name: 'blood_pressure', data: [{ date: '2026-11-08', systolic: 120, diastolic: 80 }, { date: '2026-11-08', systolic: 110, diastolic: 70 }] }]).byDate['2026-11-08'], { bp_systolic: 115, bp_diastolic: 75 })
})

// Audit #44 item 37: a delivery that arrived part-way through the cuff's triple measurement
// stored the mean of what it had, and the full session could never replace it.
test('a blood pressure left by a shorter delivery of the same session is corrected to the full mean; anything else is left', () => {
  const at = (hhmm, sys, dia) => ({ date: `2026-11-12 ${hhmm}:00 -0600`, systolic: sys, diastolic: dia })
  const three = [at('07:00', 128, 82), at('07:01', 122, 78), at('07:02', 119, 77)]
  const first = parseHealthExport([metric('blood_pressure', 'mmHg', three[0])])
  assert.deepEqual([first.byDate['2026-11-12'].bp_systolic, first.byDate['2026-11-12'].bp_diastolic], [128, 82], 'the partial delivery wrote reading one')
  // The readings arrive out of order in the full delivery; the session is read earliest first.
  const full = parseHealthExport([metric('blood_pressure', 'mmHg', three[2], three[0], three[1])])
  assert.deepEqual(full.bpSessions['2026-11-12'], { sys: [128, 122, 119], dia: [82, 78, 77] })
  assert.deepEqual([full.byDate['2026-11-12'].bp_systolic, full.byDate['2026-11-12'].bp_diastolic], [123, 79])
  const session = full.bpSessions['2026-11-12']
  assert.deepEqual(bpRefinement({ bp_systolic: 128, bp_diastolic: 82 }, session), { bp_systolic: 123, bp_diastolic: 79 }, 'stored = the first reading')
  assert.deepEqual(bpRefinement({ bp_systolic: 125, bp_diastolic: 80 }, session), { bp_systolic: 123, bp_diastolic: 79 }, 'stored = the mean of the first two')
  assert.equal(bpRefinement({ bp_systolic: 123, bp_diastolic: 79 }, session), null, 'already the full mean')
  assert.equal(bpRefinement({ bp_systolic: 121, bp_diastolic: 80 }, session), null, 'a typed value that is no partial mean stays')
  assert.equal(bpRefinement({ bp_systolic: 128, bp_diastolic: 80 }, session), null, 'both numbers must match the same partial delivery')
  assert.equal(bpRefinement({ bp_systolic: 128, bp_diastolic: null }, session), null)
  assert.equal(bpRefinement(undefined, session), null, 'no row yet: the blank-fill writes the mean itself')
  assert.equal(bpRefinement({ bp_systolic: 128, bp_diastolic: 82 }, first.bpSessions['2026-11-12']), null, 'one reading refines nothing')
  // An afternoon reading sent on its own is its own session and matches nothing the morning stored.
  const afternoon = parseHealthExport([metric('blood_pressure', 'mmHg', at('16:30', 131, 84), at('16:31', 127, 80))])
  assert.equal(bpRefinement({ bp_systolic: 123, bp_diastolic: 79 }, afternoon.bpSessions['2026-11-12']), null)
})
