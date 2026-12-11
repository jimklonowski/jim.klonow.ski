import type { DexaMetricMeta } from './dexa'

export const HEALTH_METRICS_META: Record<string, DexaMetricMeta> = {
  vo2_max: {
    label: 'VO2 Max',
    unit: 'ml/kg/min',
    description: 'Maximal oxygen uptake, estimated by Apple Watch during outdoor walks/runs. A strong longevity and cardiovascular fitness marker.'
  },
  body_fat_pct: {
    label: 'Body Fat %',
    unit: '%',
    lowerIsBetter: true,
    description: 'Body fat percentage from the Withings scale (bioelectrical impedance estimate).'
  },
  lean_body_mass_lbs: {
    label: 'Lean Mass',
    unit: 'lbs',
    description: 'Lean body mass from the Withings scale.'
  },
  sleep_total_min: {
    label: 'Sleep Duration',
    unit: 'min',
    description: 'Total time asleep, from Apple Watch/Whoop sleep tracking synced via Apple Health.'
  },
  recovery_score: {
    label: 'Recovery',
    unit: '%',
    description: 'Whoop\'s daily recovery score, based on HRV, resting heart rate, sleep, and other physiological markers. Higher means more prepared for strain.'
  },
  strain: {
    label: 'Strain',
    unit: '',
    description: 'Whoop\'s cumulative cardiovascular load for the day, on a 0-21 scale.'
  },
  sleep_performance_pct: {
    label: 'Sleep Performance',
    unit: '%',
    description: 'Whoop\'s sleep performance score - how much you slept relative to what your body needed.'
  },
  // Apple Health through the Health Auto Export webhook (audit #43 item 56).
  steps: {
    label: 'Steps',
    unit: 'steps',
    description: 'Steps for the day, from Apple Watch and iPhone via Apple Health.'
  },
  active_kcal: {
    label: 'Active Energy',
    unit: 'kcal',
    description: 'Apple Watch\'s estimate of energy spent moving — the activity part of the day\'s expenditure. Days with no watch wear read low, not zero.'
  },
  basal_kcal: {
    label: 'Resting Energy',
    unit: 'kcal',
    description: 'Apple\'s estimate of resting energy for the day (basal metabolic rate scaled to the hours tracked).'
  },
  resp_rate: {
    label: 'Respiratory Rate',
    unit: 'br/min',
    description: 'Breaths per minute during sleep, from Apple Watch. A rise of a breath or two over your own baseline often precedes illness.'
  },
  spo2_pct: {
    label: 'Blood Oxygen',
    unit: '%',
    description: 'Blood oxygen saturation from Apple Watch (spot readings and overnight). Normal is 95–100 % at sea level; readings are noisy and a single low one means little.'
  },
  waist_in: {
    label: 'Waist',
    unit: 'in',
    lowerIsBetter: true,
    description: 'Waist circumference as logged to Apple Health (a tape measurement, not a scale estimate).'
  },
  dietary_water_oz: {
    label: 'Water (Health)',
    unit: 'oz',
    description: 'Water logged to Apple Health for the day (the watch\'s own water logging). Separate from the journal\'s water taps — the two are not merged.'
  },
  // Whoop's recovery/sleep extras (audit #43 item 57).
  skin_temp_c: {
    label: 'Skin Temp',
    unit: '°C',
    description: 'Whoop\'s overnight skin temperature. The number itself matters less than a departure from your own baseline — a rise of half a degree or more often shows up a day before illness.'
  },
  whoop_spo2_pct: {
    label: 'Blood Oxygen (Whoop)',
    unit: '%',
    description: 'Whoop\'s overnight blood oxygen saturation. Kept apart from the Apple Watch reading; both are noisy, and a trend matters more than one night.'
  },
  whoop_resp_rate: {
    label: 'Resp Rate (Whoop)',
    unit: 'br/min',
    description: 'Whoop\'s overnight respiratory rate. Very stable for a given person — a rise of a breath or two over your baseline is an early illness tell.'
  },
  sleep_consistency_pct: {
    label: 'Sleep Consistency',
    unit: '%',
    description: 'Whoop\'s measure of how regular bedtime and wake time have been over the last four days. Regularity moves recovery about as much as duration does.'
  },
  sleep_efficiency_pct: {
    label: 'Sleep Efficiency',
    unit: '%',
    description: 'Time asleep as a share of time in bed, from Whoop. Under about 85 % means a lot of the night was spent awake.'
  },
  // Migration 0027: readings both feeds already carried. Whoop's recovery record first.
  whoop_hrv_ms: {
    label: 'HRV (Whoop)',
    unit: 'ms',
    description: 'Whoop\'s overnight heart rate variability (RMSSD), measured every night during deep sleep. This is the figure the HRV tile shows on any day Whoop has one; Apple\'s is a different statistic (SDNN) and only fills the days Whoop missed.'
  },
  whoop_rhr: {
    label: 'Resting HR (Whoop)',
    unit: 'bpm',
    lowerIsBetter: true,
    description: 'Whoop\'s overnight resting heart rate, the one its recovery score is built on. Kept beside Apple\'s resting heart rate, not in place of it.'
  },
  // Whoop's sleep record.
  sleep_need_min: {
    label: 'Sleep Need',
    unit: 'min',
    description: 'What Whoop says the night needed: your baseline, plus the debt from recent short nights and the extra the day\'s strain asked for, less any nap. Sleep performance is time asleep against this.'
  },
  sleep_need_baseline_min: {
    label: 'Sleep Need · Baseline',
    unit: 'min',
    description: 'The part of the night\'s need that is simply yours — what Whoop reckons you need with no debt and no strain.'
  },
  sleep_debt_min: {
    label: 'Sleep Debt',
    unit: 'min',
    lowerIsBetter: true,
    description: 'The extra sleep Whoop added to the night\'s need for recent short nights. It climbs through a run of them and falls back as they are repaid.'
  },
  sleep_need_strain_min: {
    label: 'Sleep Need · Strain',
    unit: 'min',
    description: 'The extra sleep Whoop added to the night\'s need for the day\'s strain.'
  },
  sleep_in_bed_min: {
    label: 'Time in Bed',
    unit: 'min',
    description: 'From lying down to getting up, by Whoop — time asleep plus time awake in bed.'
  },
  sleep_disturbances: {
    label: 'Sleep Disturbances',
    unit: '',
    lowerIsBetter: true,
    description: 'How many times Whoop saw the night\'s sleep broken. A night\'s count means little; a rise that holds is worth a look.'
  },
  sleep_cycles: {
    label: 'Sleep Cycles',
    unit: '',
    description: 'Complete sleep cycles in the night, by Whoop — usually four to six.'
  },
  nap_min: {
    label: 'Nap',
    unit: 'min',
    description: 'Minutes asleep in the day\'s nap, by Whoop (the latest, on a day with more than one). The night\'s figures never include it.'
  },
  // Whoop's cycle record: wake to wake, filed on the day it started.
  whoop_steps: {
    label: 'Steps (Whoop)',
    unit: 'steps',
    description: 'Steps over Whoop\'s day, which runs from waking to waking and so will not match Apple\'s midnight-to-midnight count. The one to read on a day the watch was off.'
  },
  whoop_kcal: {
    label: 'Energy (Whoop)',
    unit: 'kcal',
    description: 'Whoop\'s estimate of everything burned over its day — resting and active together, waking to waking.'
  },
  day_avg_hr: {
    label: 'Day Avg HR',
    unit: 'bpm',
    description: 'Average heart rate across Whoop\'s whole day, sleep included.'
  },
  day_max_hr: {
    label: 'Day Max HR',
    unit: 'bpm',
    description: 'The highest heart rate Whoop saw in its day.'
  },
  // Apple Health, through the Health Auto Export webhook.
  breathing_disturbances: {
    label: 'Breathing Disturbances',
    unit: '/hr',
    lowerIsBetter: true,
    description: 'Apple Watch\'s nightly count of interruptions in breathing, per hour of sleep — the reading behind its sleep apnea notification. Testosterone and a high hematocrit both bear on it; a level that stays elevated is one to raise with a doctor.'
  },
  walking_hr_avg: {
    label: 'Walking HR',
    unit: 'bpm',
    lowerIsBetter: true,
    description: 'Apple\'s average heart rate while walking at an everyday pace. It moves slowly, and downward as fitness improves.'
  },
  cardio_recovery_bpm: {
    label: 'Cardio Recovery',
    unit: 'bpm',
    description: 'How far heart rate fell in the first minute after a workout, from Apple Watch. A bigger drop is a fitter heart.'
  },
  daylight_min: {
    label: 'Daylight',
    unit: 'min',
    description: 'Time spent in daylight, from the watch\'s light sensor. On isotretinoin the skin burns easily, so this is also the day\'s sun exposure.'
  },
  walking_speed_mph: {
    label: 'Walking Speed',
    unit: 'mph',
    description: 'Average speed on level ground, from the phone in your pocket. A day\'s mean.'
  },
  walking_step_length_in: {
    label: 'Step Length',
    unit: 'in',
    description: 'Average distance between steps when walking, from the phone. A day\'s mean.'
  },
  walking_asymmetry_pct: {
    label: 'Walking Asymmetry',
    unit: '%',
    lowerIsBetter: true,
    description: 'The share of steps where one foot moved faster than the other, from the phone. A rise that holds can be a joint or back complaint showing up in the gait before it is named — isotretinoin is known for both.'
  },
  walking_double_support_pct: {
    label: 'Double Support',
    unit: '%',
    lowerIsBetter: true,
    description: 'The share of a walk with both feet on the ground, from the phone. It rises when walking is guarded or sore.'
  }
}

/**
 * The metrics in the order and groups the trends page's picker lists them. Every key of
 * HEALTH_METRICS_META is in exactly one group (tests/healthMetricsMeta.test.mjs holds that).
 */
export const HEALTH_METRIC_GROUPS: ReadonlyArray<{ label: string, keys: readonly string[] }> = [
  { label: 'Body · fitness', keys: ['vo2_max', 'body_fat_pct', 'lean_body_mass_lbs', 'waist_in', 'walking_hr_avg', 'cardio_recovery_bpm'] },
  { label: 'Recovery', keys: ['recovery_score', 'strain', 'whoop_hrv_ms', 'whoop_rhr', 'skin_temp_c', 'spo2_pct', 'whoop_spo2_pct', 'resp_rate', 'whoop_resp_rate', 'breathing_disturbances'] },
  { label: 'Sleep', keys: ['sleep_total_min', 'sleep_performance_pct', 'sleep_consistency_pct', 'sleep_efficiency_pct', 'sleep_in_bed_min', 'sleep_need_min', 'sleep_need_baseline_min', 'sleep_debt_min', 'sleep_need_strain_min', 'sleep_disturbances', 'sleep_cycles', 'nap_min'] },
  { label: 'Activity', keys: ['steps', 'whoop_steps', 'active_kcal', 'basal_kcal', 'whoop_kcal', 'day_avg_hr', 'day_max_hr', 'daylight_min', 'dietary_water_oz'] },
  { label: 'Walking', keys: ['walking_speed_mph', 'walking_step_length_in', 'walking_asymmetry_pct', 'walking_double_support_pct'] }
]

/** The health tiles /journal/trends shows until the reader picks their own (useTrendRange). */
export const DEFAULT_TREND_METRICS = ['vo2_max', 'body_fat_pct', 'sleep_total_min', 'recovery_score', 'strain', 'sleep_performance_pct']

// The formatter itself lives in shared/utils/duration.ts (the pet's voice needs it off the client
// too); every page keeps importing it from here.
export { formatDuration } from '#shared/utils/duration'
