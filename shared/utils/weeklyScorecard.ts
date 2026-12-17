// The weekly scorecard (audit #43 item 79): the week's numbers as a fixed table above the
// weekly digest's prose — the same arithmetic every week, computed from the record for the
// digest's own period, so a past week reads as it was and nothing here is written by a model.
// Each row is a figure, what it is measured against, and a tone; a row with nothing to say is
// left out. Pure; tests/weeklyScorecard.test.mjs pins the rows.
//
// Relative imports carry an explicit .ts: tests load this under Node's native type stripping.
import { diffDays, eachDay, shiftDays } from './dates.ts'
import { drinkTotals, hydrationOz, lateCaffeineMg, sodasOnly, type DrinkLike } from './drinks.ts'
import { dexaCalibration, energyBalance, type ScanMass } from './energyBalance.ts'
import { dayNutrition, fmtKcal, hasFullFigures, isWholeDay, type EstimateIndex, type MealSlot } from './nutrition.ts'
import { fmtTargetRate, gapText, phaseOn, phaseRead, rateVerdictText, type PhaseIntent } from './phase.ts'
import { sodaTotals } from './soda.ts'
import { localClockOf, workoutStartMs } from './time.ts'
import { isCardioType, isStrengthType, isTrainingType } from './trainingSplit.ts'
import { fmtRate, weighInsOf, weightTrend } from './weightTrend.ts'

export interface ScoreJournalDay {
  date: string
  weight_lbs?: number | null
  food?: Partial<Record<MealSlot, string | null | undefined>> | null
  sodas?: DrinkLike[] | null
  water?: Array<{ oz?: number | null }> | null
}
export interface ScoreHealthDay {
  date: string
  steps?: number | null
  sleep_total_min?: number | null
  sleep_start?: string | null
  recovery_score?: number | null
}
export interface ScoreWorkout {
  date: string
  /** What it was ("Cycling", "Walking"): a commute or a walk is activity, not a session (trainingSplit.ts). */
  workout_type?: string | null
  duration_min?: number | null
  /** Whoop's minutes in heart-rate zones 0–5 (a merged session carries them from its Whoop copy), or null. */
  hr_zones?: number[] | null
}

export interface ScorecardInputs {
  start: string
  end: string
  journal: readonly ScoreJournalDay[]
  health: readonly ScoreHealthDay[]
  workouts: readonly ScoreWorkout[]
  estimates: EstimateIndex
  scans: readonly ScanMass[]
  /** Grams a day (shared/utils/proteinTarget.ts), or null. */
  proteinTarget: number | null
  waterGoalOz: number | null
  /**
   * The training phase on file (shared/utils/phase.ts), or null. Read only onto a week ending on
   * or after the day it began: the profile keeps no history, and a week from before today's
   * phase was not lived against it.
   */
  phase?: PhaseIntent | null
}

export type ScoreTone = 'ok' | 'warn' | 'muted'

export interface ScoreRow {
  key: 'weight' | 'intake' | 'phase' | 'protein' | 'training' | 'zones' | 'steps' | 'sleep' | 'soda' | 'caffeine' | 'water'
  label: string
  /** The figure: "170.2 lb". */
  value: string
  /** What it is read against: "−0.6 lb on the week · −0.4 lb/wk over 14 d". */
  detail: string
  tone: ScoreTone
}

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length
const signed = (n: number, digits = 1) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(digits)}`
// Rounded to the minute BEFORE it is split: 419.6 minutes used to print "6h 60m".
const hm = (min: number) => {
  const whole = Math.round(min)
  return `${Math.floor(whole / 60)}h ${String(whole % 60).padStart(2, '0')}m`
}

/**
 * Minutes after noon a night began, on the home-timezone clock; null when unreadable. Two forms
 * reach `sleep_start`: Health Auto Export prints local time with its offset ("2026-10-21 23:12:00
 * -0500") and Whoop writes the instant in UTC ("2026-10-22T04:12:00.000Z"). Both name an instant,
 * and the clock is read off that instant — read as printed, a Whoop night began at "04:12", five
 * or six hours from the same bedtime off the watch, and a week holding both sources showed a
 * bedtime "wandering" by hours (audit #44 item 11; drivers.ts nightOf already read the instant).
 * A stamp with no zone on it can only be read as printed.
 */
export function bedtimeMinutes(stamp: string | null | undefined): number | null {
  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/.test(stamp ?? '') ? workoutStartMs(stamp) : null
  const m = /(\d{2}):(\d{2})/.exec(zoned != null ? localClockOf(zoned) : /[T ](\d{2}:\d{2})/.exec(stamp ?? '')?.[1] ?? '')
  if (!m) return null
  const mins = Number(m[1]) * 60 + Number(m[2])
  // Noon-anchored so 23:30 and 00:30 sit an hour apart, not 23 hours.
  return (mins + 12 * 60) % (24 * 60)
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * The sessions by kind: "strength 2 (45 min) · cardio 3 (150 min)", with "other" for a session
 * neither list names. Empty when no session is strength or cardio — a week of typeless manual
 * entries would only say "other N" (audit #44 item 86).
 */
export function trainingKinds(sessions: readonly ScoreWorkout[]): string {
  const kinds = [
    { label: 'strength', of: sessions.filter(w => isStrengthType(w.workout_type)) },
    { label: 'cardio', of: sessions.filter(w => isCardioType(w.workout_type)) }
  ]
  const named = kinds[0]!.of.length + kinds[1]!.of.length
  if (!named) return ''
  kinds.push({ label: 'other', of: sessions.filter(w => !isStrengthType(w.workout_type) && !isCardioType(w.workout_type)) })
  return kinds.filter(k => k.of.length)
    .map(k => `${k.label} ${k.of.length} (${Math.round(k.of.reduce((s, w) => s + (w.duration_min ?? 0), 0))} min)`)
    .join(' · ')
}

/**
 * Whoop's zone minutes over the sessions that carry them: the minutes in zones 1–5 (zone 0, under
 * half of max, is not effort), and as three bands — zones 1–2, zone 3, zones 4–5 — with how many
 * sessions that was: "180 in zones 1–2 · 42 in 3 · 9 in 4–5 · Whoop, on 4 of 5 sessions". Null when
 * none carries zones.
 */
export function zoneBands(sessions: readonly ScoreWorkout[]): { minutes: number, detail: string } | null {
  const zoned = sessions.filter(w => Array.isArray(w.hr_zones) && w.hr_zones.length === 6)
  if (!zoned.length) return null
  const sum = (zs: number[]) => Math.round(zoned.reduce((s, w) => s + zs.reduce((t, z) => t + (w.hr_zones![z] ?? 0), 0), 0))
  const n = sessions.length
  const of = zoned.length < n ? `on ${zoned.length} of ${plural(n, 'session')}` : n === 1 ? 'on the 1 session' : n === 2 ? 'on both sessions' : `on all ${n} sessions`
  return { minutes: sum([1, 2, 3, 4, 5]), detail: `${sum([1, 2])} in zones 1–2 · ${sum([3])} in 3 · ${sum([4, 5])} in 4–5 · Whoop, ${of}` }
}

const stdev = (xs: number[]) => {
  const mu = mean(xs)
  return Math.sqrt(mean(xs.map(x => (x - mu) ** 2)))
}

/** Nights with a readable start that a bedtime average or spread needs. */
export const MIN_BEDTIMES = 3

/**
 * The nights' bedtimes as one figure: how many could be read, their mean (minutes after noon,
 * bedtimeMinutes' scale) and how much they moved (SD, minutes). Null under MIN_BEDTIMES nights.
 */
export function bedtimeStats(stamps: ReadonlyArray<string | null | undefined>): { n: number, mean: number, sd: number } | null {
  const beds = stamps.map(bedtimeMinutes).filter((v): v is number => v != null)
  return beds.length >= MIN_BEDTIMES ? { n: beds.length, mean: mean(beds), sd: stdev(beds) } : null
}

/** The week's rows, in reading order. */
export function weeklyScorecard(i: ScorecardInputs): ScoreRow[] {
  const days = eachDay(i.start, i.end)
  const inWeek = <T extends { date: string }>(rows: readonly T[]) => rows.filter(r => r.date >= i.start && r.date <= i.end)
  const journal = inWeek(i.journal)
  const health = inWeek(i.health)
  const rows: ScoreRow[] = []

  // --- weight: the trend at the week's end against the day before it began ---
  const weighIns = weighInsOf([...i.journal])
  const now = weightTrend(weighIns, i.end)
  const before = weightTrend(weighIns, shiftDays(i.start, -1))
  if (now.trend != null) {
    const delta = before.trend != null ? Number((now.trend - before.trend).toFixed(1)) : null
    rows.push({
      key: 'weight',
      label: 'Weight trend',
      value: `${now.trend} lb`,
      detail: [delta != null ? `${signed(delta)} lb on the week` : 'no trend the week before', now.ratePerWeek != null ? `${signed(now.ratePerWeek)} lb/wk over 14 d` : ''].filter(Boolean).join(' · '),
      tone: 'muted'
    })
  }

  // --- the phase (audit #44 item 71): the trend's rate against the target rate, and the week's
  // intake against the intake that target implies. After the intake row when there is one.
  const calibration = dexaCalibration(i.scans)
  const phaseRow = (weekKcal: number | null, maintenanceKcal: number | null) => {
    const intent = phaseOn(i.phase ?? null, i.end)
    if (!intent) return
    const read = phaseRead({ intent, rate: now.ratePerWeek, points: now.points, asOf: i.end, maintenanceKcal, intakeKcal: weekKcal, calibration })
    rows.push({
      key: 'phase',
      label: 'Phase',
      value: intent.targetRate === 0 ? `${intent.phase} · hold` : `${intent.phase} ${fmtTargetRate(intent.targetRate)}`,
      detail: [
        read.rate != null ? `trend ${fmtRate(read.rate)} · ${rateVerdictText(read)}` : 'no trend rate yet',
        read.targetKcal != null ? `target intake ≈ ${fmtKcal(read.targetKcal)}${read.gapKcal != null ? ` → ${gapText(read.gapKcal)}` : ''}` : ''
      ].filter(Boolean).join(' · '),
      tone: read.verdict == null ? 'muted' : read.verdict === 'on' ? 'ok' : 'warn'
    })
  }

  // --- intake against expenditure, protein against target: whole days with every meal figured ---
  const whole = journal.flatMap((e) => {
    const n = dayNutrition(e, i.estimates)
    return hasFullFigures(n) && isWholeDay(e) ? [n] : []
  })
  if (whole.length) {
    const kcal = Math.round(mean(whole.map(n => n.kcal)))
    const intake = [...i.journal].flatMap((e) => {
      const n = dayNutrition(e, i.estimates)
      return hasFullFigures(n) && isWholeDay(e) ? [{ date: e.date, kcal: n.kcal }] : []
    })
    const balance = energyBalance(intake, now.points, calibration, i.end)
    const maintenance = balance.maintenanceKcal
    rows.push({
      key: 'intake',
      label: 'Intake',
      value: `${kcal.toLocaleString('en-US')} kcal/day`,
      detail: `${whole.length} of ${days.length} days logged whole${maintenance != null ? ` · maintenance ≈ ${maintenance.toLocaleString('en-US')} (${balance.windowDays} d) → ${signed(kcal - maintenance, 0)}/day` : ' · no maintenance figure yet'}`,
      tone: 'muted'
    })
    phaseRow(kcal, maintenance)
    const protein = Math.round(mean(whole.map(n => n.protein_g)))
    rows.push({
      key: 'protein',
      label: 'Protein',
      value: `${protein} g/day`,
      detail: i.proteinTarget ? `target ${i.proteinTarget} g · ${whole.filter(n => n.protein_g >= i.proteinTarget!).length} of ${whole.length} days met` : 'no target set',
      tone: i.proteinTarget ? (protein >= i.proteinTarget ? 'ok' : 'warn') : 'muted'
    })
  }

  // No whole day in the week: the phase still has its rate to read.
  if (!whole.length) phaseRow(null, null)

  // --- training: sessions, not every logged activity. A commute, a walk or a stretch is on the
  // workouts list too; counted here, a week of bike commutes read as a week of training (the
  // same rule as the training-day split, trainingSplit.ts). What was left out is said. The sessions
  // by kind ride in the detail; Whoop's zone minutes are a row of their own under it, only when a
  // session carries them (audit #44 item 86 — in the detail they made an eight-line run-on).
  const logged = inWeek(i.workouts)
  const sessions = logged.filter(w => isTrainingType(w.workout_type))
  const other = logged.length - sessions.length
  const minutes = Math.round(sessions.reduce((s, w) => s + (w.duration_min ?? 0), 0))
  const activeDays = new Set(sessions.map(w => w.date)).size
  rows.push({
    key: 'training',
    label: 'Training',
    value: `${sessions.length} session${sessions.length === 1 ? '' : 's'}`,
    detail: [
      sessions.length ? `${minutes} min across ${plural(activeDays, 'day')}` : 'none logged',
      trainingKinds(sessions),
      other ? `${other} walk${other === 1 ? '' : 's'}, commute${other === 1 ? '' : 's'} or the like not counted` : ''
    ].filter(Boolean).join(' · '),
    tone: sessions.length ? 'ok' : 'warn'
  })
  const zones = zoneBands(sessions)
  if (zones) rows.push({ key: 'zones', label: 'HR zones', value: `${zones.minutes} min`, detail: zones.detail, tone: 'muted' })

  // --- steps ---
  const steps = health.map(h => h.steps).filter((v): v is number => typeof v === 'number' && v > 0)
  if (steps.length) {
    rows.push({ key: 'steps', label: 'Steps', value: `${Math.round(mean(steps)).toLocaleString('en-US')}/day`, detail: `${steps.length} day${steps.length === 1 ? '' : 's'} counted · low ${Math.min(...steps).toLocaleString('en-US')}, high ${Math.max(...steps).toLocaleString('en-US')}`, tone: 'muted' })
  }

  // --- sleep: the average, and how much the bedtime moved ---
  const nights = health.filter(h => typeof h.sleep_total_min === 'number' && h.sleep_total_min > 0)
  if (nights.length) {
    const avg = mean(nights.map(h => h.sleep_total_min!))
    const beds = bedtimeStats(nights.map(h => h.sleep_start))
    const spread = beds ? Math.round(beds.sd) : null
    rows.push({
      key: 'sleep',
      label: 'Sleep',
      value: `${hm(avg)}/night`,
      detail: `${nights.length} night${nights.length === 1 ? '' : 's'}${spread != null ? ` · bedtime ±${spread} min` : ''}`,
      // Under seven hours, or a bedtime wandering by more than an hour, is the thing to fix first.
      tone: avg < 420 || (spread != null && spread > 60) ? 'warn' : 'ok'
    })
  }

  // --- soda, caffeine, water ---
  const sodas = journal.flatMap(e => sodasOnly(e.sodas))
  const st = sodaTotals(sodas)
  rows.push({
    key: 'soda',
    label: 'Soda',
    value: `${st.count}`,
    detail: st.count ? `${st.oz ? `~${st.oz} oz · ` : ''}${new Set(journal.filter(e => sodasOnly(e.sodas).length).map(e => e.date)).size} of ${days.length} days` : 'a clean week',
    tone: st.count ? 'warn' : 'ok'
  })
  const cafDays = journal.map(e => ({ mg: drinkTotals(e.sodas, i.estimates.drinks).caffeine_mg, late: lateCaffeineMg(e.sodas, i.estimates.drinks) })).filter(d => d.mg > 0)
  if (cafDays.length) {
    const lateDays = cafDays.filter(d => d.late > 0).length
    rows.push({
      key: 'caffeine',
      label: 'Caffeine',
      value: `${Math.round(mean(cafDays.map(d => d.mg)))} mg/day`,
      detail: `${cafDays.length} day${cafDays.length === 1 ? '' : 's'} with any${lateDays ? ` · after 14:00 on ${lateDays}` : ' · none after 14:00'}`,
      tone: lateDays ? 'warn' : 'muted'
    })
  }
  const wet = journal.map(e => hydrationOz(e)).filter(oz => oz > 0)
  if (wet.length) {
    const avg = Math.round(mean(wet))
    rows.push({
      key: 'water',
      label: 'Water',
      value: `${avg} oz/day`,
      detail: `${wet.length} of ${days.length} days logged${i.waterGoalOz ? ` · goal ${i.waterGoalOz} oz, met on ${wet.filter(oz => oz >= i.waterGoalOz!).length}` : ''}`,
      tone: i.waterGoalOz ? (avg >= i.waterGoalOz ? 'ok' : 'warn') : 'muted'
    })
  }

  return rows
}

/** The week's length in days, for a caption. */
export function scorecardDays(start: string, end: string): number {
  return diffDays(start, end) + 1
}
