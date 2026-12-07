// The training phase as a rate against an intent (audit #44 item 71, the reshape of #43 item 75).
// A cut, a bulk or a recomp is a statement about where the weight should be going; the record
// already holds where it IS going (the trend's rate, weightTrend.ts) and what it would take
// (maintenance, energyBalance.ts). This reads one against the other: the trend's rate beside the
// target rate, and the intake the target implies beside the intake logged.
//
// The intent is three profile settings, set from the ▾ on the phase line under the food tiles on
// /journal/trends (owner only):
//   phase              cut | bulk | recomp — the direction. A recomp holds the weight: target 0.
//   target_rate_lb_wk  how fast, as a magnitude (the phase gives the sign); unused for a recomp.
//   phase_since        the day the phase began. The profile keeps no history, so this is what
//                      stops today's phase being read onto a week that came before it: the weekly
//                      scorecard carries the row only for weeks ending on or after that day.
//
// The intake the target implies is maintenance plus what the target rate would store, priced the
// way the balance prices a pound (the DEXA pair when the target moves the way the scans did, the
// 3,500 default otherwise) — an estimate resting on the same log and scale as maintenance itself.
// "On target" is within PHASE_TOLERANCE_LBS_WK, the figure the weight tiles already call flat.
// Pure; tests/phase.test.mjs.
//
// Relative imports carry an explicit .ts: tests load this under Node's native type stripping.
import { diffDays, roundTo } from './dates.ts'
import { pricePerLb, trendAsOf, type Calibration, type PriceSource } from './energyBalance.ts'
import { fmtKcal } from './nutrition.ts'
import { RATE_FLAT_LBS_WK, RATE_WINDOW_DAYS, fmtRate, type TrendPoint } from './weightTrend.ts'

export const PHASE_KEY = 'phase'
export const PHASE_RATE_KEY = 'target_rate_lb_wk'
export const PHASE_SINCE_KEY = 'phase_since'

export const PHASES = ['cut', 'bulk', 'recomp'] as const
export type Phase = typeof PHASES[number]

/** The bounds the profile field holds a target rate to, lb/wk. */
export const PHASE_RATE_MIN = 0.1
export const PHASE_RATE_MAX = 3
/** The trend is on the target within this — the same figure under which a rate reads "flat". */
export const PHASE_TOLERANCE_LBS_WK = RATE_FLAT_LBS_WK

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

export interface PhaseIntent {
  phase: Phase
  /** Signed lb/wk: negative on a cut, positive on a bulk, 0 on a recomp. */
  targetRate: number
  /** The day the phase began; null when never recorded. */
  since: string | null
}

/** Whether a phase needs a rate to mean anything: a recomp's target is to hold. */
export function phaseHasRate(phase: Phase | null | undefined): boolean {
  return phase === 'cut' || phase === 'bulk'
}

/**
 * The intent on file, or null when there is none: no phase, an unknown one, or a cut or bulk
 * without a usable rate (a direction with no speed is not a target).
 */
export function phaseIntent(profile: Record<string, string> | null | undefined): PhaseIntent | null {
  const phase = PHASES.find(p => p === profile?.[PHASE_KEY])
  if (!phase) return null
  const since = ISO_DAY.test(profile?.[PHASE_SINCE_KEY] ?? '') ? profile![PHASE_SINCE_KEY]! : null
  if (!phaseHasRate(phase)) return { phase, targetRate: 0, since }
  const rate = Number(profile?.[PHASE_RATE_KEY])
  if (!Number.isFinite(rate) || rate < PHASE_RATE_MIN || rate > PHASE_RATE_MAX) return null
  return { phase, targetRate: phase === 'cut' ? -rate : rate, since }
}

/** The intent as it stood on `date`: only from the day it began — and never without that day. */
export function phaseOn(intent: PhaseIntent | null, date: string): PhaseIntent | null {
  return intent?.since != null && intent.since <= date ? intent : null
}

/**
 * How the trend's rate sits against the target: on it; faster or slower than it, the same way;
 * going the other way; or, for a recomp, drifting.
 */
export type RateVerdict = 'on' | 'fast' | 'slow' | 'reverse' | 'drift'

export function rateVerdict(rate: number, targetRate: number): RateVerdict {
  if (Math.abs(roundTo(rate - targetRate, 1)) < PHASE_TOLERANCE_LBS_WK) return 'on'
  if (targetRate === 0) return 'drift'
  // Progress in the target's own direction.
  const progress = rate * Math.sign(targetRate)
  if (progress <= -PHASE_TOLERANCE_LBS_WK) return 'reverse'
  return progress > Math.abs(targetRate) ? 'fast' : 'slow'
}

export interface PhaseReadInputs {
  intent: PhaseIntent
  /** The trend's rate as of `asOf`, lb/wk (weightTrend's); null when it has none yet. */
  rate: number | null
  /** The trend points over the whole history, for the change since the phase began. */
  points: readonly TrendPoint[]
  asOf: string
  /** Maintenance, kcal/day; null when it cannot be read. */
  maintenanceKcal: number | null
  /** The intake to hold against the target's: the same window's mean, kcal/day. */
  intakeKcal: number | null
  calibration: Calibration | null
}

export interface PhaseRead {
  intent: PhaseIntent
  rate: number | null
  /** rate − target, lb/wk. */
  rateDiff: number | null
  verdict: RateVerdict | null
  /** The trend's change since the phase began; its rate only once the phase is a rate window old. */
  sincePhase: { days: number, delta: number, ratePerWeek: number | null } | null
  kcalPerLb: number
  source: PriceSource
  /** kcal/day the target rate would store (negative = drawn from stores). */
  targetStoredKcal: number
  /** The intake the target implies, rounded to 10; null without a maintenance figure. */
  targetKcal: number | null
  intakeKcal: number | null
  /** intake − the target's intake. */
  gapKcal: number | null
  /** The gap is inside what the rate tolerance is worth in kcal. */
  kcalOn: boolean | null
}

export function phaseRead(i: PhaseReadInputs): PhaseRead {
  const { intent } = i
  const price = pricePerLb(intent.targetRate, i.calibration)
  const targetStoredKcal = Math.round((intent.targetRate * price.kcalPerLb) / 7)
  const targetKcal = i.maintenanceKcal != null ? Math.round((i.maintenanceKcal + targetStoredKcal) / 10) * 10 : null
  const gapKcal = targetKcal != null && i.intakeKcal != null ? Math.round(i.intakeKcal - targetKcal) : null

  let sincePhase: PhaseRead['sincePhase'] = null
  if (intent.since && intent.since < i.asOf) {
    const before = trendAsOf(i.points, intent.since)
    const after = trendAsOf(i.points, i.asOf)
    const days = diffDays(intent.since, i.asOf)
    if (before != null && after != null) {
      sincePhase = { days, delta: roundTo(after - before, 1), ratePerWeek: days >= RATE_WINDOW_DAYS ? roundTo(((after - before) / days) * 7, 1) : null }
    }
  }

  return {
    intent,
    rate: i.rate,
    rateDiff: i.rate != null ? roundTo(i.rate - intent.targetRate, 1) : null,
    verdict: i.rate != null ? rateVerdict(i.rate, intent.targetRate) : null,
    sincePhase,
    kcalPerLb: price.kcalPerLb,
    source: price.source,
    targetStoredKcal,
    targetKcal,
    intakeKcal: i.intakeKcal,
    gapKcal,
    kcalOn: gapKcal != null ? Math.abs(gapKcal) <= Math.round((PHASE_TOLERANCE_LBS_WK * price.kcalPerLb) / 7) : null
  }
}

// --- in words ----------------------------------------------------------------------------------

const lbs = (n: number) => `${Math.abs(n).toFixed(1)} lb/wk`

/**
 * A target rate as it was typed: "−0.5 lb/wk", "+0.25 lb/wk". The trend's rate is a one-decimal
 * figure (fmtRate); a target is a setting to the hundredth, and 0.25 must not read back as 0.3.
 */
export function fmtTargetRate(rate: number, sign = true): string {
  const two = Math.abs(rate).toFixed(2)
  const figure = two.endsWith('0') ? two.slice(0, -1) : two
  return `${sign ? (rate > 0 ? '+' : rate < 0 ? '−' : '') : ''}${figure} lb/wk`
}

/** "cut · target −0.5 lb/wk" / "recomp · target: hold the weight". */
export function phaseLabel(intent: PhaseIntent): string {
  return intent.targetRate === 0 ? `${intent.phase} · target: hold the weight` : `${intent.phase} · target ${fmtTargetRate(intent.targetRate)}`
}

/** The verdict alone: "on target", "0.2 lb/wk slower than the target", "the other way". */
export function rateVerdictText(read: PhaseRead): string {
  if (read.verdict == null || read.rate == null) return 'no rate yet'
  switch (read.verdict) {
    case 'on': return 'on target'
    case 'fast': return `${lbs(read.rateDiff!)} faster than the target`
    case 'slow': return `${lbs(read.rateDiff!)} slower than the target`
    case 'reverse': return `going the other way, ${lbs(read.rateDiff!)} off the target`
    case 'drift': return read.rate > 0 ? `drifting up ${lbs(read.rate)}` : `drifting down ${lbs(read.rate)}`
  }
}

/** "+255/day" — the logged intake against the target's. */
export function gapText(gapKcal: number): string {
  return `${gapKcal > 0 ? '+' : gapKcal < 0 ? '−' : ''}${fmtKcal(Math.abs(gapKcal))}/day`
}

/**
 * The trend against the target, one sentence: "Trend −0.3 lb/wk over 14 d — 0.2 lb/wk slower than
 * the target; since the phase began −1.1 lb in 21 d (−0.4 lb/wk)."
 */
export function phaseTrendLine(read: PhaseRead): string {
  const now = read.rate != null ? `Trend ${fmtRate(read.rate)} over ${RATE_WINDOW_DAYS} d — ${rateVerdictText(read)}` : `No trend rate yet over ${RATE_WINDOW_DAYS} d`
  const s = read.sincePhase
  const since = s
    ? `; since the phase began ${s.delta > 0 ? '+' : s.delta < 0 ? '−' : ''}${Math.abs(s.delta).toFixed(1)} lb in ${s.days} d${s.ratePerWeek != null ? ` (${fmtRate(s.ratePerWeek)})` : ''}`
    : ''
  return `${now}${since}.`
}

/**
 * The intake the target implies and the gap to it: "The target's intake ≈ 2,490 kcal/day:
 * maintenance 2,740 − 250 (0.5 lb/wk × 3,500 kcal/lb ÷ 7). Logged: 2,745 — +255/day." `price`
 * says where the kcal/lb came from; `window` names the days the logged intake covers.
 */
export function phaseKcalLine(read: PhaseRead, maintenanceKcal: number | null, { price, window }: { price: string, window: string }): string {
  if (read.targetKcal == null || maintenanceKcal == null) return 'No intake target without a maintenance figure.'
  const stored = read.targetStoredKcal
  const working = stored === 0
    ? `maintenance ${fmtKcal(maintenanceKcal)}, the weight held`
    : `maintenance ${fmtKcal(maintenanceKcal)} ${stored > 0 ? '+' : '−'} ${fmtKcal(Math.abs(stored))} (${fmtTargetRate(read.intent.targetRate, false)} × ${fmtKcal(read.kcalPerLb)} kcal/lb ÷ 7, ${price})`
  const logged = read.intakeKcal != null && read.gapKcal != null
    ? ` Logged over ${window}: ${fmtKcal(read.intakeKcal)} — ${read.kcalOn ? 'on it' : gapText(read.gapKcal)}${read.kcalOn && read.gapKcal !== 0 ? ` (${gapText(read.gapKcal)})` : ''}.`
    : ''
  return `The target's intake ≈ ${fmtKcal(read.targetKcal)} kcal/day: ${working}.${logged}`
}
