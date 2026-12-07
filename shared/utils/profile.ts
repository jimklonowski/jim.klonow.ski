// Standing personal facts that get looked up, not trended — the wallet-card kind: blood type
// first (2026-09-09: it came back on a lab panel and had been forgotten). Stored as key/value
// rows in the `profile` table, so the next fact is a one-line addition here, no migration.
// Shared (app + server): the /journal/vaccines card renders these and the ask-the-data prompt
// reads them, so "what's my blood type?" has an answer in both places.
import { isFullAccessRole } from './access.ts'
import { PHASES, PHASE_KEY, PHASE_RATE_KEY, PHASE_RATE_MAX, PHASE_RATE_MIN, PHASE_SINCE_KEY } from './phase.ts'
import { RESCAN_KEY, RESCAN_MAX_WEEKS, RESCAN_MIN_WEEKS } from './rescan.ts'
import type { Role } from './access.ts'

export interface ProfileField {
  key: string
  label: string
  /**
   * 'select' renders a fixed list (no typos in a blood type); 'text' is freeform; 'number' is a
   * positive figure within [min, max], stored as its string (the table has one TEXT value column).
   */
  kind: 'select' | 'text' | 'number'
  options?: string[]
  placeholder?: string
  hint?: string
  /** Bounds for a 'number' field — the server refuses values outside them. */
  min?: number
  max?: number
  /** A 'text' field's required shape (a date) — the server refuses what doesn't match. */
  pattern?: RegExp
  /** Shown after a 'number' value ("100 oz"). */
  unit?: string
  /**
   * A setting of the owner's own trackers (water cup, protein target), not a clinical fact: set
   * from the tracker's own ▾ panel on the hub, never listed on the /journal/vaccines card, and
   * withheld from the doctor's curated view by the API.
   */
  tracker?: boolean
  /**
   * A setting of how the record is read (which markers run a retest clock), not a fact about
   * the person: set where it applies, never listed on the /journal/vaccines card — but sent to
   * every role, the doctor included, so every view of the record reads the same.
   */
  setting?: boolean
}

// ASCII minus on purpose — it survives copy/paste, search, and the AI prompt unchanged.
export const BLOOD_TYPES = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-']

export const PROFILE_FIELDS: ProfileField[] = [
  { key: 'blood_type', label: 'Blood type', kind: 'select', options: BLOOD_TYPES, hint: 'ABO + Rh' },
  // The age the clinical calculators need (audit #43 item 77: FIB-4, eGFR from cystatin C) and
  // the clinical summary's header. A clinical fact, so the doctor's view has it.
  { key: 'birth_date', label: 'Date of birth', kind: 'text', placeholder: 'YYYY-MM-DD', hint: 'for the age-dependent calculators (FIB-4, cystatin C eGFR)', pattern: /^\d{4}-\d{2}-\d{2}$/ },
  // What the 7-day blood-pressure average is read against (audit #43 item 83,
  // shared/utils/bloodPressure.ts bpGoal); unset = under 130/80, the AHA stage 1 line.
  { key: 'bp_goal', label: 'Blood pressure goal', kind: 'text', placeholder: '130/80', hint: 'the 7-day average should sit under both figures', pattern: /^\d{2,3}\/\d{2,3}$/ },
  // The water tracker's two settings (shared/utils/water.ts reads them, with defaults when unset),
  // edited from JournalWaterTracker's ▾ panel.
  { key: 'water_goal_oz', label: 'Water goal', kind: 'number', min: 8, max: 400, unit: 'oz', hint: 'per day', tracker: true },
  { key: 'cup_oz', label: 'Water cup', kind: 'number', min: 1, max: 128, unit: 'oz', hint: 'what one + CUP tap logs — less than the cup\'s size once it\'s full of ice', tracker: true },
  // The hub's food card reads the 7-day protein average against this (shared/utils/nutrition.ts)
  // and the home page's PROTEIN row today's grams; set from JournalFoodToday's ▾ panel. A fixed
  // figure here overrides the per-lb rule below (shared/utils/proteinTarget.ts).
  { key: 'protein_target_g', label: 'Protein target', kind: 'number', min: 20, max: 500, unit: 'g', hint: 'per day, for the food card', tracker: true },
  // Grams of protein per pound of DEXA lean mass (audit #43 item 63): the target then follows
  // the latest scan instead of a number typed once. 0.7–1 g/lb lean is the usual lifting range.
  { key: 'protein_per_lb_lean', label: 'Protein per lb lean', kind: 'number', min: 0.3, max: 2, unit: 'g/lb', hint: 'per pound of DEXA lean mass; a fixed target overrides it', tracker: true },
  // The training phase (audit #44 item 71; shared/utils/phase.ts): the direction, how fast, and
  // the day it began — what the trend's rate and the logged intake are read against. Set from the
  // Maintenance tile's panel on /journal/trends; the doctor's view has no food log to read it on.
  { key: PHASE_KEY, label: 'Training phase', kind: 'select', options: [...PHASES], hint: 'cut, bulk or recomp', tracker: true },
  { key: PHASE_RATE_KEY, label: 'Phase target rate', kind: 'number', min: PHASE_RATE_MIN, max: PHASE_RATE_MAX, unit: 'lb/wk', hint: 'how fast; the phase gives the direction', tracker: true },
  { key: PHASE_SINCE_KEY, label: 'Phase since', kind: 'text', placeholder: 'YYYY-MM-DD', hint: 'the day the phase began', pattern: /^\d{4}-\d{2}-\d{2}$/, tracker: true },
  // The markers whose retest clock is switched off (audit #44 item 65; shared/utils/retest.ts
  // parseUntracked): marker keys, comma-separated. Set from the MARKERS DUE list on /labs.
  { key: 'retest_untracked', label: 'Markers not tracked', kind: 'text', placeholder: 'igf1,vitamin_d', hint: 'no retest reminders for these', pattern: /^[a-z0-9_]+(,[a-z0-9_]+)*$/, setting: true },
  // Weeks between DEXA scans (audit #44 item 68; shared/utils/rescan.ts): dates the next scan
  // on /labs/dexa, where it is set, and on the calendar feed. Unset = no rescan clock.
  { key: RESCAN_KEY, label: 'DEXA rescan interval', kind: 'number', min: RESCAN_MIN_WEEKS, max: RESCAN_MAX_WEEKS, unit: 'wk', hint: 'weeks between scans', setting: true }
]

/**
 * The fields a role may see: everything for the full-access roles, clinical facts only for the
 * doctor — whose view has no water or food tracking, so its cup size and protein target are not
 * its business (audit #42 item 18). The API filters on this and the card lists from it.
 */
export function profileFieldsFor(role: Role | null | undefined): ProfileField[] {
  return isFullAccessRole(role) ? PROFILE_FIELDS : PROFILE_FIELDS.filter(f => !f.tracker)
}

/** key → value, only for keys that have a stored value. */
export type Profile = Record<string, string>

export function profileLabel(key: string): string {
  return PROFILE_FIELDS.find(f => f.key === key)?.label ?? key
}

/**
 * A 'number' fact as a positive number, or the fallback. Values are stored as strings ('100'),
 * and a cleared or mistyped one must not turn a goal or target into NaN.
 */
export function profileNumber(profile: Record<string, string> | null | undefined, key: string, fallback: number): number {
  const raw = profile?.[key]
  if (raw == null || raw === '') return fallback
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : fallback
}
