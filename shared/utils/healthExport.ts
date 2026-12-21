// The Health Auto Export payload → per-date vitals (journal_entries) and health metrics
// (health_metrics). Pure, so tests/healthExport.test.mjs can feed it real-shaped points; the
// webhook (server/api/journal/health-webhook.post.ts) writes what comes out.
//
// A metric arrives as { name, units, data: [{ date, qty | value, … }] }. Health Auto Export
// aggregates per its export interval — a daily export gives one point per day, an hourly one
// several — so the counts and energies (steps, kcal, water) are SUMMED over a date's points,
// while readings (weight, rates, saturation, waist) keep the day's last, blood pressure is the
// mean of the day's first session (bpSession below), and sleep keeps the
// day's longest session (sleepSession below). The readings the watch samples all day or night
// (gait, walking heart rate, cardio recovery, breathing disturbances — migration 0027) are the
// MEAN of the date's points, so the day's figure is the same whatever the export interval.
// Units follow the phone's settings, so each branch converts what it might be sent. A metric
// name the switch does not read is not dropped without trace: it comes back in `ignored`, which
// the webhook keeps (migration 0028) and /tools/import lists (audit #44 item 89).
//
// Relative imports carry an explicit .ts: tests load this under Node's native type stripping.
import type { Vitals } from './vitalsUpsert.ts'
import type { SleepSource } from '../types/journal.ts'

export interface HealthExportMetric {
  name: string
  units?: string
  data: Array<Record<string, unknown>>
}

/** What the webhook writes to health_metrics for one date (migration 0015 fields included). */
export interface HealthMetricsIn {
  vo2_max?: number
  body_fat_pct?: number
  lean_body_mass_lbs?: number
  sleep_total_min?: number
  sleep_rem_min?: number
  sleep_deep_min?: number
  sleep_core_min?: number
  sleep_awake_min?: number
  steps?: number
  active_kcal?: number
  basal_kcal?: number
  resp_rate?: number
  spo2_pct?: number
  waist_in?: number
  dietary_water_oz?: number
  sleep_start?: string
  sleep_end?: string
  /** Always 'health' here; the upsert ranks it against Whoop's night (server/utils/db.ts). */
  sleep_source?: SleepSource
  /** Migration 0027. Minutes in daylight are summed; the rest are the day's mean (MEAN_DECIMALS). */
  daylight_min?: number
  breathing_disturbances?: number
  walking_hr_avg?: number
  cardio_recovery_bpm?: number
  walking_speed_mph?: number
  walking_step_length_in?: number
  walking_asymmetry_pct?: number
  walking_double_support_pct?: number
}

/** The fields whose day value is the mean of the date's points, and the decimals each keeps. */
const MEAN_DECIMALS = {
  breathing_disturbances: 1,
  walking_hr_avg: 0,
  cardio_recovery_bpm: 0,
  walking_speed_mph: 2,
  walking_step_length_in: 1,
  walking_asymmetry_pct: 1,
  walking_double_support_pct: 1
} as const satisfies Partial<Record<keyof HealthMetricsIn, number>>
type MeanField = keyof typeof MEAN_DECIMALS

export interface ParsedHealthExport {
  byDate: Record<string, Vitals>
  healthByDate: Record<string, HealthMetricsIn>
  /** Each date's first blood-pressure session, reading by reading (see bpRefinement). */
  bpSessions: Record<string, BpSessionReadings>
  /** The metrics nothing here reads, by the name Health Auto Export sent: units, points, newest date. */
  ignored: Record<string, IgnoredMetric>
}

/** A row of ignored_health_metrics (migration 0028), as /api/health-metrics/ignored lists it. */
export interface IgnoredMetricRow {
  name: string
  units: string | null
  first_seen: string
  last_seen: string
  deliveries: number
  points: number
  latest_date: string | null
}

/** "environmental_audio_exposure" → "Environmental audio exposure", near the name the app lists it under. */
export function ignoredMetricLabel(name: string): string {
  const words = name.replace(/[_-]+/g, ' ').trim()
  return words ? words[0]!.toUpperCase() + words.slice(1) : name
}

export interface IgnoredMetric {
  units: string | null
  /** Points with a well-formed date. */
  points: number
  /** The newest of their dates, YYYY-MM-DD. */
  latest: string
}

const LBS_PER_KG = 2.20462
const IN_PER_CM = 1 / 2.54
const OZ_PER_ML = 1 / 29.5735
const KCAL_PER_KJ = 1 / 4.184
const MPH_PER_KPH = 0.621371
const MPH_PER_MPS = 2.23694
const IN_PER_M = 39.3701

const round1 = (n: number) => Math.round(n * 10) / 10
const hoursToMin = (qty: number) => Math.round(qty * 60)
const isKg = (units?: string) => /^kg$/i.test(units ?? '')
const isCm = (units?: string) => /^cm$/i.test(units ?? '')
const isKj = (units?: string) => /^kj$/i.test(units ?? '')
/** mL/L → oz; "fl_oz", "fl oz", "oz" (and anything unknown) are taken as ounces. */
function toOz(qty: number, units?: string): number {
  const u = (units ?? '').toLowerCase()
  if (u === 'ml' || u === 'milliliter' || u === 'milliliters') return qty * OZ_PER_ML
  if (u === 'l' || u === 'liter' || u === 'liters') return qty * 1000 * OZ_PER_ML
  return qty
}

/** km/hr and m/s → mph; "mi/hr" (and anything unknown) is taken as miles an hour. */
function toMph(qty: number, units?: string): number {
  const u = (units ?? '').toLowerCase().replace(/\s/g, '')
  if (u === 'km/hr' || u === 'km/h' || u === 'kph') return qty * MPH_PER_KPH
  if (u === 'm/s') return qty * MPH_PER_MPS
  return qty
}
/** cm and m → inches; "in" (and anything unknown) is taken as inches. */
function toInches(qty: number, units?: string): number {
  if (isCm(units)) return qty * IN_PER_CM
  return /^m$/i.test(units ?? '') ? qty * IN_PER_M : qty
}
/** Hours and seconds → minutes; "min" (and anything unknown) is taken as minutes. */
function toMinutes(qty: number, units?: string): number {
  const u = (units ?? '').toLowerCase()
  if (u === 'hr' || u === 'h') return qty * 60
  if (u === 's' || u === 'sec') return qty / 60
  return qty
}

/** The percentages whose real values are never at or under 1 %, so a value there is a fraction. */
const UNAMBIGUOUS_PERCENTS = new Set(['walking_double_support_percentage', 'blood_oxygen_saturation', 'oxygen_saturation', 'body_fat_percentage'])

/**
 * Whether this delivery writes percentages as fractions (0.28) or as percent (28). Most of them
 * say so themselves — a double-support share or a blood oxygen at or under 1 can only be a
 * fraction — but walking asymmetry cannot: a steady walker's day really is a fraction of one
 * percent, so 0.4 is either 0.4 % or 40 %. It takes the form the delivery's other percentages
 * are in, and is read as percent when none of them came with it.
 */
function percentsAreFractions(metrics: HealthExportMetric[]): boolean {
  for (const metric of metrics) {
    if (!UNAMBIGUOUS_PERCENTS.has(metric.name)) continue
    for (const point of metric.data ?? []) {
      const qty = qtyOf(point)
      if (qty != null && qty > 0) return qty <= 1
    }
  }
  return false
}

/** The point's reading: Health Auto Export has used both `qty` and `value`. */
function qtyOf(point: Record<string, unknown>): number | null {
  if (typeof point.qty === 'number') return point.qty
  if (typeof point.value === 'number') return point.value
  return null
}

const stamp = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

interface SleepSession {
  /** Minutes asleep; the stages' sum when there are any, else Health Auto Export's own total. */
  total: number
  /** Whether rem/deep/core carried the total (an Apple Watch night) or only the total did (Whoop's). */
  staged: boolean
  rem: number
  deep: number
  core: number
  awake?: number
  start?: string
  end?: string
}

/**
 * One sleep_analysis point as a session, or null when there is no sleep in it. Time asleep is the
 * stages' sum — HealthKit's own definition (rem + core + deep) — because Health Auto Export's own
 * `asleep` has read 0 beside correct stages. The reverse happens too: Whoop writes a night to
 * HealthKit as one unstaged "asleep" sample, so the stages read 0 beside a correct `asleep`
 * (2026-11-07, Apple Watch on the charger). The stages win when they hold anything; otherwise the
 * export's total (`asleep`, or the newer `totalSleep`) is the night.
 */
function sleepSession(point: Record<string, unknown>): SleepSession | null {
  const minutes = (v: unknown) => (typeof v === 'number' && v > 0 ? hoursToMin(v) : 0)
  const rem = minutes(point.rem)
  const deep = minutes(point.deep)
  const core = minutes(point.core)
  const staged = rem + deep + core > 0
  const total = staged ? rem + deep + core : Math.max(minutes(point.asleep), minutes(point.totalSleep))
  if (total <= 0) return null
  return {
    total,
    staged,
    rem,
    deep,
    core,
    awake: typeof point.awake === 'number' ? hoursToMin(point.awake) : undefined,
    start: stamp(point.sleepStart),
    end: stamp(point.sleepEnd)
  }
}

interface BpPoint {
  at: unknown
  value: number
}

/** A day's first session is the readings within this long of its earliest one. */
const BP_SESSION_MS = 15 * 60_000

/**
 * The day's blood-pressure figure from its points: the MEAN of the first session — the readings
 * within fifteen minutes of the day's earliest. A Withings cuff's 3x mode writes three readings
 * a minute apart, and the mean of the three is the measurement (Jim's morning routine,
 * 2026-11-12); keeping the last one, as this used to, stored whichever reading the export
 * happened to list last. A reading taken later in the day is a different session and is left
 * out, so the figure stays the morning's. Points with no readable time all count.
 */
function bpSession(points: BpPoint[]): number | null {
  const values = bpSessionValues(points)
  return values.length ? meanOf(values) : null
}

const meanOf = (values: readonly number[]) => Math.round(values.reduce((s, v) => s + v, 0) / values.length)

/** The first session's readings, earliest first; ones with no readable time follow in the order sent. */
function bpSessionValues(points: BpPoint[]): number[] {
  const timed = points.map(p => ({ value: p.value, t: instantOf(p.at) }))
  const known = timed.filter(p => p.t != null)
  const first = known.length ? Math.min(...known.map(p => p.t!)) : null
  const session = first == null ? timed : timed.filter(p => p.t == null || p.t - first <= BP_SESSION_MS)
  return [
    ...session.filter(p => p.t != null).sort((a, b) => a.t! - b.t!),
    ...session.filter(p => p.t == null)
  ].map(p => p.value)
}

/** A day's first blood-pressure session as the readings it was averaged from. */
export interface BpSessionReadings {
  sys: number[]
  dia: number[]
}

/**
 * The pair a day's stored blood pressure should be CORRECTED to, or null to leave it alone.
 *
 * The webhook fills blanks and never overwrites, so that a typed reading always wins. But a
 * delivery can arrive part-way through a cuff's triple measurement — one or two of the three
 * readings in Apple Health so far — and it then stored the mean of what it had; the next
 * delivery carried all three and changed nothing, because the field was no longer blank. The
 * day kept the first reading where the mean of three was the measurement (audit #44 item 37).
 *
 * No column says who wrote a value, so this recognises the case by its arithmetic: the stored
 * pair is replaced only when it is EXACTLY what a delivery of the session's first k readings
 * (k short of all of them) would have written, systolic and diastolic both. A typed value
 * matches that by coincidence only when it is the same as an early reading, and then it becomes
 * the session's mean; anything else typed is left as it is.
 */
export function bpRefinement(stored: { bp_systolic: number | null, bp_diastolic: number | null } | null | undefined, session: BpSessionReadings | null | undefined): { bp_systolic: number, bp_diastolic: number } | null {
  if (!stored || !session || stored.bp_systolic == null || stored.bp_diastolic == null) return null
  const n = session.sys.length
  if (n < 2 || session.dia.length !== n) return null
  const full = { bp_systolic: meanOf(session.sys), bp_diastolic: meanOf(session.dia) }
  if (full.bp_systolic === stored.bp_systolic && full.bp_diastolic === stored.bp_diastolic) return null
  for (let k = 1; k < n; k++) {
    if (meanOf(session.sys.slice(0, k)) === stored.bp_systolic && meanOf(session.dia.slice(0, k)) === stored.bp_diastolic) return full
  }
  return null
}

/** Epoch ms of a point's date ("2026-10-21 07:00:00 -0500" or ISO), or null. */
function instantOf(at: unknown): number | null {
  if (typeof at !== 'string') return null
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}(?::\d{2})?) ([+-]\d{2}):?(\d{2})$/.exec(at)
  const ms = Date.parse(m ? `${m[1]}T${m[2]}${m[3]}:${m[4]}` : at)
  return Number.isNaN(ms) ? null : ms
}

export function parseHealthExport(metrics: HealthExportMetric[]): ParsedHealthExport {
  const byDate: Record<string, Vitals> = {}
  const healthByDate: Record<string, HealthMetricsIn> = {}
  /** Minutes asleep in the session chosen for each date so far (the longest wins). */
  const sleepChosen: Record<string, number> = {}
  /** Each date's blood-pressure points, averaged once every metric has been read. */
  const bpPoints: Record<string, { sys: BpPoint[], dia: BpPoint[] }> = {}
  /** Each date's points of the fields that are a day's mean (MEAN_DECIMALS). */
  const meanPoints: Record<string, Partial<Record<MeanField, number[]>>> = {}
  const fractions = percentsAreFractions(metrics)
  const ignored: Record<string, IgnoredMetric> = {}

  for (const metric of metrics) {
    const { name, units, data } = metric
    for (const point of data ?? []) {
      const dateStr = String(point.date ?? '').substring(0, 10)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue
      // A date bucket for every well-formed point, recognized metric or not: the webhook only
      // writes buckets with something in them, so an unknown metric never makes a blank row.
      const v = (byDate[dateStr] ??= {})
      const h = (healthByDate[dateStr] ??= {})
      const qty = qtyOf(point)
      /** Counts and energies accumulate over a date's points. */
      const add = (field: 'steps' | 'active_kcal' | 'basal_kcal' | 'dietary_water_oz' | 'daylight_min', amount: number) => {
        h[field] = (h[field] ?? 0) + amount
      }
      /** Sampled readings are collected, and the day's mean written once every point is in. */
      const sample = (field: MeanField, value: number) => {
        ((meanPoints[dateStr] ??= {})[field] ??= []).push(value)
      }

      switch (name) {
        // --- vitals, into the journal row ---
        case 'body_mass':
          if (qty != null) v.weight_lbs = round1(isKg(units) ? qty * LBS_PER_KG : qty)
          break
        case 'resting_heart_rate':
          if (qty != null) v.rhr = Math.round(qty)
          break
        case 'heart_rate_variability':
          if (qty != null) v.hrv = Math.round(qty)
          break
        // Blood pressure is collected, not written here: a cuff's triple measurement is three
        // points a minute apart, and the day's figure is their mean (bpSession below).
        case 'blood_pressure':
          if (typeof point.systolic === 'number') (bpPoints[dateStr] ??= { sys: [], dia: [] }).sys.push({ at: point.date, value: point.systolic })
          if (typeof point.diastolic === 'number') (bpPoints[dateStr] ??= { sys: [], dia: [] }).dia.push({ at: point.date, value: point.diastolic })
          break
        case 'blood_pressure_systolic':
          if (qty != null) (bpPoints[dateStr] ??= { sys: [], dia: [] }).sys.push({ at: point.date, value: qty })
          break
        case 'blood_pressure_diastolic':
          if (qty != null) (bpPoints[dateStr] ??= { sys: [], dia: [] }).dia.push({ at: point.date, value: qty })
          break

        // --- health metrics ---
        case 'vo2_max':
          if (qty != null) h.vo2_max = round1(qty)
          break
        case 'body_fat_percentage':
          // A fraction (0.225) or already a percentage (22.5), depending on the export version.
          if (qty != null) h.body_fat_pct = qty <= 1 ? Math.round(qty * 1000) / 10 : round1(qty)
          break
        case 'lean_body_mass':
          if (qty != null) h.lean_body_mass_lbs = round1(isKg(units) ? qty * LBS_PER_KG : qty)
          break
        case 'sleep_analysis': {
          const night = sleepSession(point)
          // The day's LONGEST session wins, not its last: Whoop writes naps to HealthKit as their
          // own sessions, and on 2026-11-07 a 76-minute nap arrived after the night and replaced
          // it (0 minutes of stages, the nap's start/end). A session with no sleep in it writes
          // nothing, so a stageless point can't zero a night already on the row.
          if (!night || night.total <= (sleepChosen[dateStr] ?? 0)) break
          sleepChosen[dateStr] = night.total
          h.sleep_total_min = night.total
          h.sleep_source = 'health'
          // Stage minutes only when the stages carried the night — a fallback total beside
          // three zero stages would chart as a night with no deep or REM sleep.
          if (night.staged) {
            h.sleep_rem_min = night.rem
            h.sleep_deep_min = night.deep
            h.sleep_core_min = night.core
          }
          else {
            delete h.sleep_rem_min
            delete h.sleep_deep_min
            delete h.sleep_core_min
          }
          if (night.awake != null) h.sleep_awake_min = night.awake
          else delete h.sleep_awake_min
          // When the night began and ended, as printed; bedtime regularity reads these later.
          if (night.start) h.sleep_start = night.start
          else delete h.sleep_start
          if (night.end) h.sleep_end = night.end
          else delete h.sleep_end
          break
        }

        // --- the Apple metrics that used to be dropped (audit #43 item 56) ---
        case 'step_count':
        case 'steps':
          if (qty != null) add('steps', Math.round(qty))
          break
        case 'active_energy':
        case 'active_energy_burned':
          if (qty != null) add('active_kcal', isKj(units) ? qty * KCAL_PER_KJ : qty)
          break
        case 'basal_energy_burned':
        case 'basal_energy':
          if (qty != null) add('basal_kcal', isKj(units) ? qty * KCAL_PER_KJ : qty)
          break
        case 'respiratory_rate':
          if (qty != null) h.resp_rate = round1(qty)
          break
        case 'blood_oxygen_saturation':
        case 'oxygen_saturation':
          if (qty != null) h.spo2_pct = qty <= 1 ? Math.round(qty * 1000) / 10 : round1(qty)
          break
        case 'waist_circumference':
          if (qty != null) h.waist_in = round1(isCm(units) ? qty * IN_PER_CM : qty)
          break
        case 'dietary_water':
          if (qty != null) add('dietary_water_oz', toOz(qty, units))
          break

        // --- migration 0027: named as Health Auto Export names them, the label in snake_case ---
        case 'time_in_daylight':
          if (qty != null) add('daylight_min', toMinutes(qty, units))
          break
        case 'breathing_disturbances':
          if (qty != null) sample('breathing_disturbances', qty)
          break
        case 'walking_heart_rate_average':
          if (qty != null) sample('walking_hr_avg', qty)
          break
        case 'cardio_recovery':
          if (qty != null) sample('cardio_recovery_bpm', qty)
          break
        case 'walking_speed':
          if (qty != null) sample('walking_speed_mph', toMph(qty, units))
          break
        case 'walking_step_length':
          if (qty != null) sample('walking_step_length_in', toInches(qty, units))
          break
        case 'walking_asymmetry_percentage':
          if (qty != null) sample('walking_asymmetry_pct', fractions ? qty * 100 : qty)
          break
        case 'walking_double_support_percentage':
          if (qty != null) sample('walking_double_support_pct', qty <= 1 ? qty * 100 : qty)
          break

        // Nothing reads it: kept by name, so the owner can see what the automation sends for nothing.
        default: {
          const seen = (ignored[name] ??= { units: units?.trim() || null, points: 0, latest: dateStr })
          seen.points++
          if (dateStr > seen.latest) seen.latest = dateStr
        }
      }
    }
  }

  // The accumulated energies and water to a tenth, once, after every point is in.
  for (const h of Object.values(healthByDate)) {
    if (h.active_kcal != null) h.active_kcal = round1(h.active_kcal)
    if (h.basal_kcal != null) h.basal_kcal = round1(h.basal_kcal)
    if (h.dietary_water_oz != null) h.dietary_water_oz = round1(h.dietary_water_oz)
    if (h.daylight_min != null) h.daylight_min = round1(h.daylight_min)
  }
  // The sampled readings: each date's mean, to the decimals the field keeps.
  for (const [date, fields] of Object.entries(meanPoints)) {
    const h = (healthByDate[date] ??= {})
    for (const [field, values] of Object.entries(fields) as Array<[MeanField, number[]]>) {
      const scale = 10 ** MEAN_DECIMALS[field]
      h[field] = Math.round(values.reduce((s, v) => s + v, 0) / values.length * scale) / scale
    }
  }
  // Each date's blood pressure: the mean of its first session, and the readings behind it for
  // the webhook's correction of a value an earlier, shorter delivery left (bpRefinement).
  const bpSessions: Record<string, BpSessionReadings> = {}
  for (const [date, points] of Object.entries(bpPoints)) {
    const v = (byDate[date] ??= {})
    const sys = bpSession(points.sys)
    const dia = bpSession(points.dia)
    if (sys != null) v.bp_systolic = sys
    if (dia != null) v.bp_diastolic = dia
    bpSessions[date] = { sys: bpSessionValues(points.sys), dia: bpSessionValues(points.dia) }
  }
  return { byDate, healthByDate, bpSessions, ignored }
}

/**
 * Whether the parser reads a metric of this name — asked of the parser itself, so the answer
 * can never drift from its switch. The ignored list uses it to drop a name a later version
 * started reading.
 */
export function isReadHealthMetric(name: string): boolean {
  return !(name in parseHealthExport([{ name, data: [{ date: '2000-01-01' }] }]).ignored)
}
