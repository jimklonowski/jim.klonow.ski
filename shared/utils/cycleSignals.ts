// Passive side-effect signals for a planned cycle — the deliberate replacement for a symptom
// tracker. Jim detects sides through data, not sensation (the "+15 lbs means water retention"
// lesson), and scheduled self-report logging never sticks, so every signal here derives from
// streams that collect themselves: hand-logged vitals (weight/BP) and watch/Whoop metrics
// (RHR/HRV/recovery/sleep). Nothing to press, ever.
//
// Model: each metric's average over the last two weeks of the cycle-so-far is compared against
// its average over the four weeks before the start. Noise thresholds come from metricNoise.ts,
// shared with the digest trend engine (shared/utils/trends.ts), so "flagged here" and "trend
// there" never disagree about what counts as real. Weight additionally gets a rate check —
// fast gain is the water-retention tell long before the total looks alarming.
//
// Shared (app + server): the cycle dossier and home strip render these, and cycleContext
// (server/utils/cycleContext.ts) folds flagged ones into the AI prompts.

import type { Cycle } from './cycles'
// Explicit .ts extension: runtime values, and the plain-node test runner can't resolve the
// import extensionless the way Vite does.
import { ruleAnnotations } from './chartAnnotations.ts'
import { cycleEnd } from './cycles.ts'
import { diffDays, roundTo, shiftDays } from './dates.ts'
import { METRIC_NOISE_FLOOR, MIN_WINDOW_POINTS } from './metricNoise.ts'
import type { ProtocolRule } from './protocolRules.ts'
import { RATE_FLAG_LBS_WK, RATE_WATCH_LBS_WK, weightTrend } from './weightTrend.ts'

/** Structural shapes of journal_entries / health_metrics rows — the app types and raw D1 rows
 * both satisfy them. */
export interface SignalJournalRow {
  date: string
  weight_lbs?: number | null
  bp_systolic?: number | null
  rhr?: number | null
  hrv?: number | null
}
export interface SignalHealthRow {
  date: string
  recovery_score?: number | null
  sleep_total_min?: number | null
}

export type SignalState = 'no-data' | 'baseline' | 'steady' | 'watch' | 'flagged'

export interface CycleSignal {
  key: 'weight' | 'bp_systolic' | 'rhr' | 'hrv' | 'recovery' | 'sleep'
  label: string
  unit: string
  decimals: number
  /** Average over the 4 weeks before the start; null when too sparse. */
  baseline: number | null
  /** Average over the last 2 weeks of the cycle-so-far; null when too sparse or pre-start. */
  current: number | null
  delta: number | null
  /** Weight only: change per week across the current window — the water-retention tell. */
  ratePerWeek: number | null
  state: SignalState
  /** The move is in the direction worth worrying about on-cycle (weight counts as watch-worthy
   * in both directions — gaining is partly the goal, so it flags but isn't called adverse). */
  adverse: boolean
  /** Chronological values across [start−28d, cycle-so-far] for a sparkline. */
  spark: number[]
  /** Index in spark of the first on-cycle value (boundary marker), or -1. */
  sparkStartIdx: number
}

interface MetricDef {
  key: CycleSignal['key']
  label: string
  unit: string
  /** From METRIC_NOISE_FLOOR — the same floor the digest trend engine uses. */
  threshold: number
  decimals: number
  /** Which direction reads as adverse while on compounds. */
  adverseDir: 'up' | 'down' | 'either'
}

const METRICS: MetricDef[] = [
  { key: 'weight', label: 'Weight', unit: 'lbs', threshold: METRIC_NOISE_FLOOR.weight, decimals: 1, adverseDir: 'either' },
  { key: 'bp_systolic', label: 'Systolic BP', unit: 'mmHg', threshold: METRIC_NOISE_FLOOR.bp_systolic, decimals: 0, adverseDir: 'up' },
  { key: 'rhr', label: 'Resting HR', unit: 'bpm', threshold: METRIC_NOISE_FLOOR.rhr, decimals: 0, adverseDir: 'up' },
  { key: 'hrv', label: 'HRV', unit: 'ms', threshold: METRIC_NOISE_FLOOR.hrv, decimals: 0, adverseDir: 'down' },
  { key: 'recovery', label: 'Recovery', unit: '%', threshold: METRIC_NOISE_FLOOR.recovery, decimals: 0, adverseDir: 'down' },
  { key: 'sleep', label: 'Sleep', unit: 'min', threshold: METRIC_NOISE_FLOOR.sleep, decimals: 0, adverseDir: 'down' }
]

const BASELINE_DAYS = 28
const CURRENT_DAYS = 14
const MIN_POINTS = MIN_WINDOW_POINTS

interface Point { date: string, value: number }

function pick<T extends { date: string }>(rows: T[], get: (r: T) => number | null | undefined): Point[] {
  return rows
    .flatMap((r) => {
      const value = get(r)
      return value != null && Number.isFinite(value) ? [{ date: r.date, value }] : []
    })
    .sort((a, b) => a.date.localeCompare(b.date))
}

function avg(points: Point[], from: string, to: string): number | null {
  const vals = points.filter(p => p.date >= from && p.date <= to)
  return vals.length >= MIN_POINTS ? vals.reduce((s, p) => s + p.value, 0) / vals.length : null
}

export function computeCycleSignals(
  cycle: Cycle,
  today: string,
  journal: SignalJournalRow[],
  health: SignalHealthRow[]
): CycleSignal[] {
  return computeSignalsFrom(cycle.start_date, today, journal, health, cycleEnd(cycle))
}

/**
 * The same watch anchored on any dated change (item 67 anchors it on the latest core protocol
 * change): the 4 weeks before `start` against the last 2 weeks up to `today`, or up to `end`
 * once that has passed. Before `start` only the forming baseline is reported.
 */
export function computeSignalsFrom(
  start: string,
  today: string,
  journal: SignalJournalRow[],
  health: SignalHealthRow[],
  end: string | null = null
): CycleSignal[] {
  const status = start > today ? 'upcoming' : 'active'
  const asOf = end != null && end < today ? end : today

  const baseFrom = shiftDays(start, -BASELINE_DAYS)
  const baseTo = shiftDays(start, -1)
  const curFrom = shiftDays(asOf, -(CURRENT_DAYS - 1))

  const seriesByKey: Record<CycleSignal['key'], Point[]> = {
    weight: pick(journal, r => r.weight_lbs),
    bp_systolic: pick(journal, r => r.bp_systolic),
    rhr: pick(journal, r => r.rhr),
    hrv: pick(journal, r => r.hrv),
    recovery: pick(health, r => r.recovery_score),
    sleep: pick(health, r => r.sleep_total_min)
  }

  return METRICS.map((m) => {
    const points = seriesByKey[m.key]
    const baseline = avg(points, baseFrom, baseTo)

    const sparkPoints = points.filter(p => p.date >= baseFrom && p.date <= asOf)
    const spark = sparkPoints.map(p => p.value)
    const sparkStartIdx = sparkPoints.findIndex(p => p.date >= start)

    if (status === 'upcoming') {
      return {
        key: m.key, label: m.label, unit: m.unit, decimals: m.decimals,
        baseline: baseline != null ? roundTo(baseline, m.decimals) : null,
        current: null, delta: null, ratePerWeek: null,
        state: baseline != null ? 'baseline' as const : 'no-data' as const,
        adverse: false, spark, sparkStartIdx
      }
    }

    const current = avg(points, curFrom > start ? curFrom : start, asOf)

    // Weight rate: the slope of the gap-aware trend over its 14-day window as of the cycle-so-far
    // (shared/utils/weightTrend.ts) — the figure the tiles and the digests print, so two weeks
    // of steady climb read as lbs/week even when the 4-week baseline hasn't moved much yet.
    const ratePerWeek = m.key === 'weight' ? weightTrend(points, asOf).ratePerWeek : null

    if (baseline == null || current == null) {
      return {
        key: m.key, label: m.label, unit: m.unit, decimals: m.decimals,
        baseline: baseline != null ? roundTo(baseline, m.decimals) : null,
        current: current != null ? roundTo(current, m.decimals) : null,
        delta: null, ratePerWeek, state: 'no-data' as const, adverse: false, spark, sparkStartIdx
      }
    }

    const delta = current - baseline
    const magnitude = Math.abs(delta) / m.threshold
    let state: SignalState = magnitude >= 2 ? 'flagged' : magnitude >= 1 ? 'watch' : 'steady'
    if (m.key === 'weight' && ratePerWeek != null) {
      const rate = Math.abs(ratePerWeek)
      if (rate >= RATE_FLAG_LBS_WK) state = 'flagged'
      else if (rate >= RATE_WATCH_LBS_WK && state === 'steady') state = 'watch'
    }

    const adverse = state !== 'steady' && (
      m.adverseDir === 'either' || (m.adverseDir === 'up' ? delta > 0 : delta < 0)
    )
    // A clear move in the GOOD direction (HRV up, RHR down…) is news, not a worry — cap it
    // at watch so the flag styling stays reserved for problems.
    if (!adverse && state === 'flagged') state = 'watch'

    return {
      key: m.key, label: m.label, unit: m.unit, decimals: m.decimals,
      baseline: roundTo(baseline, m.decimals),
      current: roundTo(current, m.decimals),
      delta: roundTo(delta, m.decimals),
      ratePerWeek,
      state, adverse, spark, sparkStartIdx
    }
  })
}

/** Signals worth surfacing outside the dossier (home strip, AI prompts): watch or flagged. */
export function activeSignals(signals: CycleSignal[]): CycleSignal[] {
  const rank = { flagged: 0, watch: 1 } as Record<SignalState, number>
  return signals
    .filter(s => s.state === 'flagged' || s.state === 'watch')
    .sort((a, b) => (rank[a.state] ?? 9) - (rank[b.state] ?? 9))
}

/** "weight +4.2 lbs" / "HRV −9 ms" — shared shorthand for strip lines and prompt text. */
export function signalShorthand(s: CycleSignal): string {
  const sign = (s.delta ?? 0) > 0 ? '+' : ''
  return `${s.label} ${sign}${s.delta} ${s.unit}`
}

// --- the protocol-change watch (item 67) ---

/** The compounds whose dose moves the vitals: a change to one of these re-anchors the watch. */
export const CORE_COMPOUNDS = /testosterone|hcg|hgh|somatropin|growth hormone/i

// Not `ProtocolChange`: shared/utils is auto-imported and trends.ts already exports that name —
// a second one is silently dropped (the build warns "Duplicated imports").
export interface CoreChange {
  /** YYYY-MM-DD the change took effect. */
  from: string
  /** As the charts label it: "hCG 300→250 IU Tue+Fri", "T start 100 mg". */
  text: string
}

/**
 * The newest dose change, start or stop of a core compound on or before `today` (the chart's
 * dose lines, chartAnnotations' ruleAnnotations), or null when the schedule has none dated.
 */
export function latestCoreChange(rules: readonly ProtocolRule[], today: string): CoreChange | null {
  const changes = ruleAnnotations(rules.filter(r => CORE_COMPOUNDS.test(r.compound)))
    .filter(a => a.kind === 'dose' && a.from <= today)
    .sort((a, b) => a.from.localeCompare(b.from))
  const last = changes.at(-1)
  return last ? { from: last.from, text: last.text } : null
}

export interface ProtocolChangeWatch {
  change: CoreChange
  /** Days since the change as of `today`. */
  days: number
  signals: CycleSignal[]
}

/** A change older than this is no longer watched: by then a 4-week baseline from before it
 * describes a different body, and a "since" line stops being a change watch. */
export const CHANGE_WATCH_DAYS = 180

/**
 * The passive vitals watch since the latest core protocol change — the cycle watch's model with
 * the change as the anchor, so "since hCG 250 IU: weight −1.2, SBP −6" has a deterministic
 * answer between cycles too. Null without a dated change, or once the change is older than
 * CHANGE_WATCH_DAYS.
 */
export function protocolChangeWatch(rules: readonly ProtocolRule[], today: string, journal: SignalJournalRow[], health: SignalHealthRow[]): ProtocolChangeWatch | null {
  const change = latestCoreChange(rules, today)
  if (!change) return null
  const days = diffDays(change.from, today)
  if (days > CHANGE_WATCH_DAYS) return null
  return { change, days, signals: computeSignalsFrom(change.from, today, journal, health) }
}

// --- every past core change (audit #44 item 85) ---

/** One dated core change and what the vitals did over it. */
export interface ChangeReading {
  /** YYYY-MM-DD the change took effect. */
  from: string
  /** Every core change that day, as the charts label them ("T start 50 mg", "hCG start 250 IU"). */
  texts: string[]
  /** The last day on it: the day before the next core change, or null while it still runs. */
  until: string | null
  /** Days on it, change day included, through `until` (or today). */
  days: number
  /** The day the "after" window ends: `until`, or today. */
  asOf: string
  /** The cycle watch's model: the 4 weeks before `from` against the last 2 weeks through `asOf`. */
  signals: CycleSignal[]
  /** Earlier core changes inside the 4-week baseline: the "before" already ran on part of them. */
  inBaseline: CoreChange[]
}

/** Shorter than this on it, and the "after" window is the whole stretch, not two weeks of it. */
export const AFTER_DAYS = CURRENT_DAYS

/**
 * Every core change on or before `today`, newest first, each read the way the latest-change watch
 * reads it — with the anchor's own end: the day before the next core change. So a change is
 * judged by the state it settled into before the schedule moved again, never by weeks that
 * belong to the next one. Changes on one day are one reading. Pure; the protocol page lists them.
 */
export function coreChangeHistory(rules: readonly ProtocolRule[], today: string, journal: SignalJournalRow[], health: SignalHealthRow[]): ChangeReading[] {
  const byDay = new Map<string, string[]>()
  for (const a of ruleAnnotations(rules.filter(r => CORE_COMPOUNDS.test(r.compound)))) {
    if (a.kind !== 'dose' || a.from > today) continue
    byDay.set(a.from, [...(byDay.get(a.from) ?? []), a.text])
  }
  const days = [...byDay.keys()].sort()
  return days.map((from, i) => {
    const next = days[i + 1]
    const until = next ? shiftDays(next, -1) : null
    const asOf = until ?? today
    const baseFrom = shiftDays(from, -BASELINE_DAYS)
    return {
      from,
      texts: byDay.get(from)!,
      until,
      days: diffDays(from, asOf) + 1,
      asOf,
      signals: computeSignalsFrom(from, today, journal, health, until),
      inBaseline: days.slice(0, i).filter(d => d >= baseFrom).flatMap(d => byDay.get(d)!.map(text => ({ from: d, text })))
    }
  }).reverse()
}

/** One line for a strip, a page or a prompt: "▲ Systolic BP +7 mmHg · Weight +2.8 lbs" or
 * "steady: Weight, Resting HR", or '' when nothing has enough data yet. */
export function signalsLine(signals: CycleSignal[]): { text: string, tone: 'danger' | 'warn' | 'accent' | 'muted' } | null {
  const measured = signals.filter(s => s.state === 'steady' || s.state === 'watch' || s.state === 'flagged')
  if (!measured.length) return null
  const act = activeSignals(signals)
  if (!act.length) return { text: `steady: ${measured.map(s => s.label).join(', ')}`, tone: 'muted' }
  const adverse = act.filter(s => s.adverse)
  const shown = adverse.length ? adverse : act
  const steady = measured.filter(s => s.state === 'steady')
  return {
    text: `${adverse.length ? '▲ ' : ''}${shown.map(signalShorthand).join(' · ')}${steady.length ? ` · steady: ${steady.map(s => s.label).join(', ')}` : ''}`,
    tone: adverse.some(s => s.state === 'flagged') ? 'danger' : adverse.length ? 'warn' : 'accent'
  }
}
