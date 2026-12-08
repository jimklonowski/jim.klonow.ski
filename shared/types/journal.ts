// Journal-side row shapes, declared once for the app and the server. Before this, the dose,
// soda, and day-row shapes each had a private copy in the digest builder, the /ask fact sheet,
// and the trend engine (five `JournalRow`-ish interfaces in all), and `'mg' | 'mcg' | 'iu'` was
// spelled out in four places.
//
// The per-item shapes inside a day (a dose, a soda, a reconstitution) are DERIVED from the zod
// schemas that validate the save, so what the API accepts and what the pages read can't drift.
// The row shapes stay hand-written: reads include rows written before a field existed, so they
// are looser (optional, nullable) than what a save produces today.
import type { z } from 'zod'
import type { VialForm } from '../utils/vialForm'
import type { MealSlot } from '../utils/nutrition'
import type { zPeptideEntry, zReconstitutionEntry, zSodaEntry, zWaterEntry } from '../utils/schemas'

/** Every unit a dose or a vial is logged in, stored lowercase. */
export const DOSE_UNIT_VALUES = ['mg', 'mcg', 'iu'] as const
export type DoseUnit = typeof DOSE_UNIT_VALUES[number]

// --- inside a journal day (the JSON columns) ---

export type PeptideEntry = z.output<typeof zPeptideEntry>
export type SodaEntry = z.output<typeof zSodaEntry>
/** One tap on the water tracker: when, and how many ounces it meant. */
export type WaterEntry = z.output<typeof zWaterEntry>
export type ReconstitutionEntry = z.output<typeof zReconstitutionEntry>

// --- journal_entries ---

/** A journal day as the pages hold it. Everything but the date may be absent on older rows. */
export interface JournalEntry {
  date: string
  weight_lbs?: number | null
  bp_systolic?: number | null
  bp_diastolic?: number | null
  rhr?: number | null
  hrv?: number | null
  peptides?: PeptideEntry[]
  reconstitutions?: ReconstitutionEntry[]
  /** Meal text per slot (shared/utils/nutrition.ts MEAL_SLOTS); absent slots were not logged. */
  food?: Partial<Record<MealSlot, string>>
  sodas?: SodaEntry[]
  water?: WaterEntry[]
  notes?: string
}

/**
 * A journal_entries row as the server's prompt builders read it: JSON columns decoded to
 * arrays, SQL NULLs kept as null, and nothing absent. Food joined in Oct 2026 with the meal
 * estimates (shared/utils/nutrition.ts); reconstitutions the same month, for the /ask fact
 * sheet ("when did I last mix hCG?") — parseJournalRow defaults them to [] on a SELECT that
 * leaves the column out, as the digest's does.
 */
export interface JournalRow extends Pick<
  Required<JournalEntry>, 'date' | 'weight_lbs' | 'bp_systolic' | 'bp_diastolic' | 'rhr' | 'hrv' | 'peptides' | 'reconstitutions' | 'sodas' | 'water' | 'food'
> {
  notes: string | null
}

// --- vials ---

export type VialStatus = 'sealed' | 'active' | 'finished'

export interface Vial {
  id?: number
  compound: string
  supplier?: string | null
  /** Total content of ONE container — a pill bottle's unit_count × strength, never the per-pill dose. */
  vial_amount: number
  vial_unit: DoseUnit
  /** vial (powder/oil/pen) or a pill bottle (tablet/capsule); see shared/utils/vialForm.ts. */
  form: VialForm
  /** Tablets/capsules per bottle; null for vials. */
  unit_count?: number | null
  /** Identical containers on hand (sealed batches); always 1 once opened. */
  quantity: number
  status: VialStatus
  opened_date?: string | null
  bac_water_ml?: number | null
  lot?: string | null
  expiry?: string | null
  cost?: number | null
  notes?: string | null
  created_at?: string
}

/** One inventory row the stockpile parser (POST /api/journal/vials/parse) proposes. */
export interface ParsedVial {
  compound: string
  /** vial (powder, oil, pen) or a pill bottle (tablet | capsule). */
  form: VialForm
  /** Total content of one container — for a bottle, unit_count × per-pill strength. */
  vial_amount: number
  vial_unit: DoseUnit
  /** Pills per bottle for tablet/capsule rows; null otherwise. */
  unit_count: number | null
  quantity: number
  notes: string
  assumption: string
}

// --- supplements ---
// The standing vitamin/supplement/skin-routine stack: the regimen itself, not day-by-day dose
// logs. 'on_hand' rows are owned but not being taken. 'stopped' rows are kept as history, since
// recent stops stay relevant to lab trends. The stack feeds the AI prompts via server/utils/supplementContext.ts.

export type SupplementCategory = 'supplement' | 'skin'
export type SupplementStatus = 'active' | 'on_hand' | 'stopped'

export interface Supplement {
  id?: number
  name: string
  dose?: string | null
  category: SupplementCategory
  status: SupplementStatus
  schedule: string
  started?: string | null
  stopped?: string | null
  notes?: string | null
  sort?: number
  created_at?: string
}

// --- health_metrics / workouts ---

export interface HealthMetricsEntry {
  date: string
  vo2_max: number | null
  body_fat_pct: number | null
  lean_body_mass_lbs: number | null
  sleep_total_min: number | null
  sleep_rem_min: number | null
  sleep_deep_min: number | null
  sleep_core_min: number | null
  sleep_awake_min: number | null
  recovery_score: number | null
  strain: number | null
  sleep_performance_pct: number | null
  /** Apple Health via the webhook (migration 0015, audit #43 item 56); null before it. */
  steps: number | null
  active_kcal: number | null
  basal_kcal: number | null
  resp_rate: number | null
  spo2_pct: number | null
  waist_in: number | null
  dietary_water_oz: number | null
  /**
   * When the night began and ended, as the source printed it: Health Auto Export's
   * "2026-10-21 23:12:00 -0500", or Whoop's ISO "2026-11-07T10:10:00.000Z".
   */
  sleep_start: string | null
  sleep_end: string | null
  /** Whoop's recovery/sleep extras (migration 0016, audit #43 item 57); null before it. */
  skin_temp_c: number | null
  whoop_spo2_pct: number | null
  whoop_resp_rate: number | null
  sleep_consistency_pct: number | null
  sleep_efficiency_pct: number | null
  /**
   * Which device the night (sleep_total_min, the stages, the stamps) came from (migration 0019):
   * Apple Health via Health Auto Export, or the Whoop sleep record when the Watch had no staged
   * night. Null on rows from before the column, which were all Apple Health's.
   */
  sleep_source: SleepSource | null
  /**
   * Migration 0027 — Apple Health's, through the webhook: the watch's nightly breathing
   * disturbances, the walking heart rate average, cardio recovery (bpm dropped in the first
   * minute after a workout), minutes in daylight, and the day's mean gait readings.
   */
  breathing_disturbances: number | null
  walking_hr_avg: number | null
  cardio_recovery_bpm: number | null
  daylight_min: number | null
  walking_speed_mph: number | null
  walking_step_length_in: number | null
  walking_asymmetry_pct: number | null
  walking_double_support_pct: number | null
  /** Whoop's own resting heart rate and HRV (RMSSD — the journal row's `hrv` is Apple's SDNN). */
  whoop_rhr: number | null
  whoop_hrv_ms: number | null
  /** What Whoop says the night needed: the total, and its baseline, sleep-debt and strain parts. */
  sleep_need_min: number | null
  sleep_need_baseline_min: number | null
  sleep_debt_min: number | null
  sleep_need_strain_min: number | null
  /** Whoop's night: time in bed, disturbances, sleep cycles; and the day's latest nap, in minutes asleep. */
  sleep_in_bed_min: number | null
  sleep_disturbances: number | null
  sleep_cycles: number | null
  nap_min: number | null
  /** Whoop's cycle (wake to wake, filed on the day it started): steps, energy, average and max heart rate. */
  whoop_steps: number | null
  whoop_kcal: number | null
  day_avg_hr: number | null
  day_max_hr: number | null
}

export type SleepSource = 'health' | 'whoop'

export interface WorkoutEntry {
  id: number
  external_id: string | null
  date: string
  workout_type: string | null
  start_time: string | null
  duration_min: number | null
  calories: number | null
  avg_hr: number | null
  max_hr: number | null
  distance_mi: number | null
  /** Whoop's strain for the session and its minutes in heart-rate zones 0–5 (migration 0016); null from Apple. */
  strain: number | null
  hr_zones: number[] | null
  /** Feet climbed in the session (migration 0027), from whichever source measured it. */
  elevation_gain_ft: number | null
  /** Which trackers recorded this session (e.g. ['apple', 'whoop']) — merged server-side. */
  sources: string[]
}
