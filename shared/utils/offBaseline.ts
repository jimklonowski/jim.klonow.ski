// The body off its own baseline (audit #44 item 84): the night's skin temperature, breathing
// rate and resting heart rate, each against the same signal over the 28 nights before it. When
// two of the three run well over, something is pulling on the body — often an infection a day
// or two before it is felt, but a hard night of drinking or a late heavy meal does the same. It
// is a cue, never a diagnosis, and nothing here is self-reported: the three come from the watch.
//
// Shown on home under the readiness line, stated in the daily digest, and — the reason it
// matters most here — beside a blood draw booked in the next DRAW_CAUTION_DAYS: an illness
// raises the inflammation markers and can move iron and the lipids, so a draw taken then may
// not read the usual state.
//
// Each signal reads one source per baseline, never a blend: a night is read from the first
// source in its list that has a reading that morning AND enough nights of its own in the
// baseline. Whoop's resting HR and breathing rate are taken before Apple's (Apple's resting HR
// is the journal's own column), as the site prefers Whoop's HRV. Every figure is filed under the
// morning that ended the night (whoopRecords.ts, the webhook), so one date names one night.
//
// The thresholds are the site's choice, set against the owner's own log (2026-12-15, read-only):
// a reading counts as off at OFF_SD standard deviations over its baseline AND at least the
// signal's `minRise`, so a baseline that happens to be very tight does not flag a trivial rise.
// Only rises count — a fever runs hot and fast, never cool and slow. Pure;
// tests/offBaseline.test.mjs.
//
// Relative imports carry an explicit .ts: tests load this under Node's native type stripping.
import { diffDays, shiftDays } from './dates.ts'

export const BASELINE_NIGHTS = 28
/** Nights of the same source the baseline needs before a signal is read at all. */
export const MIN_BASELINE_NIGHTS = 14
/** Standard deviations over the baseline that count as off. */
export const OFF_SD = 2
/** Signals that must be off together for the cue. */
export const OFF_NEEDED = 2
/** A booked draw this close (days ahead, today included) gets the caution. */
export const DRAW_CAUTION_DAYS = 3

export type SignalKey = 'temp' | 'resp' | 'rhr'

/** The rows the signals are read from: the journal day and the health-metrics day. */
export interface OffBaselineJournalDay {
  date: string
  rhr?: number | null
}
export interface OffBaselineHealthDay {
  date: string
  skin_temp_c?: number | null
  whoop_resp_rate?: number | null
  resp_rate?: number | null
  whoop_rhr?: number | null
}

interface Source {
  device: 'Whoop' | 'Apple'
  read: (j: OffBaselineJournalDay | undefined, h: OffBaselineHealthDay | undefined) => number | null | undefined
}

export interface SignalSpec {
  key: SignalKey
  label: string
  unit: string
  decimals: number
  /** The least rise that counts, whatever the baseline's spread. */
  minRise: number
  sources: Source[]
}

export const SIGNALS: readonly SignalSpec[] = [
  { key: 'temp', label: 'skin temp', unit: '°C', decimals: 1, minRise: 0.5, sources: [{ device: 'Whoop', read: (_, h) => h?.skin_temp_c }] },
  {
    key: 'resp', label: 'breathing rate', unit: 'br/min', decimals: 1, minRise: 1,
    sources: [{ device: 'Whoop', read: (_, h) => h?.whoop_resp_rate }, { device: 'Apple', read: (_, h) => h?.resp_rate }]
  },
  {
    key: 'rhr', label: 'resting HR', unit: 'bpm', decimals: 0, minRise: 5,
    sources: [{ device: 'Whoop', read: (_, h) => h?.whoop_rhr }, { device: 'Apple', read: j => j?.rhr }]
  }
]

export interface SignalRead {
  key: SignalKey
  label: string
  unit: string
  decimals: number
  device: 'Whoop' | 'Apple'
  value: number
  mean: number
  sd: number
  /** value − mean. */
  rise: number
  /** rise in baseline SDs; null when the baseline never moved. */
  z: number | null
  /** Baseline nights it was read against. */
  n: number
  off: boolean
}

export interface OffBaseline {
  /** The morning the night is filed under. */
  night: string
  /** Every signal that could be read, in SIGNALS order. */
  signals: SignalRead[]
  /** The ones that ran off. */
  off: SignalRead[]
  /** Two or more off together. */
  flagged: boolean
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length

/**
 * The night as of `asOf` — that morning's, or the one before when the morning has not synced
 * yet — read against its baseline. Null when fewer than OFF_NEEDED signals can be read: two
 * off out of one read is not the pattern this looks for, and silence says nothing about it.
 */
export function offBaseline(journal: readonly OffBaselineJournalDay[], health: readonly OffBaselineHealthDay[], asOf: string): OffBaseline | null {
  const j = new Map(journal.map(e => [e.date, e]))
  const h = new Map(health.map(e => [e.date, e]))
  const hasReading = (date: string) => SIGNALS.some(s => s.sources.some(src => num(src.read(j.get(date), h.get(date)))))
  const night = [asOf, shiftDays(asOf, -1)].find(hasReading)
  if (!night) return null

  const from = shiftDays(night, -BASELINE_NIGHTS)
  const baseDates: string[] = []
  for (let d = from; d < night; d = shiftDays(d, 1)) baseDates.push(d)

  const signals: SignalRead[] = []
  for (const spec of SIGNALS) {
    for (const src of spec.sources) {
      const value = src.read(j.get(night), h.get(night))
      if (!num(value)) continue
      const base = baseDates.map(d => src.read(j.get(d), h.get(d))).filter(num)
      if (base.length < MIN_BASELINE_NIGHTS) continue
      const mean = avg(base)
      // A baseline of identical readings has no spread; floating point leaves a crumb of one,
      // which would print a rise as millions of SD.
      const spread = Math.sqrt(base.reduce((s, x) => s + (x - mean) ** 2, 0) / (base.length - 1))
      const sd = spread < 1e-9 ? 0 : spread
      const rise = value - mean
      signals.push({
        key: spec.key, label: spec.label, unit: spec.unit, decimals: spec.decimals, device: src.device,
        value, mean, sd, rise, z: sd > 0 ? rise / sd : null, n: base.length,
        off: rise >= spec.minRise && rise >= OFF_SD * sd
      })
      break
    }
  }
  if (signals.length < OFF_NEEDED) return null
  const off = signals.filter(s => s.off)
  return { night, signals, off, flagged: off.length >= OFF_NEEDED }
}

// --- in words ----------------------------------------------------------------------------------

/** "+0.8 °C" / "+6 bpm" — a rise as the signal is read. */
export function fmtRise(s: SignalRead): string {
  const r = s.rise.toFixed(s.decimals)
  return `${s.rise >= 0 ? '+' : '−'}${r.replace('-', '')} ${s.unit}`
}

/** "skin temp +0.8 °C (2.4 SD)" — one signal off, with how far. */
export function signalClause(s: SignalRead): string {
  return `${s.label} ${fmtRise(s)}${s.z != null ? ` (${s.z.toFixed(1)} SD)` : ''}`
}

/** "skin temp +0.8 °C (2.4 SD) · breathing rate +1.3 br/min (3.1 SD)" — the line under readiness. */
export function offBaselineLine(o: OffBaseline): string {
  return o.off.map(signalClause).join(' · ')
}

/** What it can mean, in one sentence: said beside the figures wherever the cue shows. */
export const OFF_BASELINE_MEANING = 'Two of skin temp, breathing rate and resting HR well over your 28-night baseline — often an early sign of getting sick, though alcohol or a late heavy meal can do it too.'

/** Whether a draw on `drawDate` is close enough to `today` for the caution. */
export function drawIsClose(drawDate: string, today: string): boolean {
  const d = diffDays(today, drawDate)
  return d >= 0 && d <= DRAW_CAUTION_DAYS
}

/** The caution beside a booked draw in the next few days. */
export function drawCaution(o: OffBaseline): string {
  return `Body off baseline (${o.off.map(s => s.label).join(', ')}): an illness raises CRP, ferritin and white cells and can move iron and the lipids — a draw taken sick may not read your usual state.`
}

/**
 * The digest's line for a day: '' unless the night ran off. Says what was off and by how much,
 * that the other signal held, and what was not read.
 */
export function offBaselineFact(o: OffBaseline | null): string {
  if (!o?.flagged) return ''
  const held = o.signals.filter(s => !s.off).map(s => `${s.label} held (${fmtRise(s)})`)
  const unread = SIGNALS.filter(spec => !o.signals.some(s => s.key === spec.key)).map(spec => `${spec.label} not read`)
  return `Body off its baseline the night before ${o.night} (each signal against its own last ${BASELINE_NIGHTS} nights; off = ${OFF_SD} SD and a clear rise over it): ${o.off.map(signalClause).join('; ')}${[...held, ...unread].length ? `; ${[...held, ...unread].join('; ')}` : ''}.`
}

/**
 * The weekly digest's line: each night of the week that ran off, once (a morning with no reading
 * of its own falls back to the night before, which another day of the week may already name).
 * '' when none did.
 */
export function offBaselineWeekFact(days: ReadonlyArray<{ date: string, read: OffBaseline | null }>): string {
  const seen = new Set<string>()
  const nights: string[] = []
  let read = 0
  for (const { read: o } of days) {
    if (!o || seen.has(o.night)) continue
    seen.add(o.night)
    read++
    if (o.flagged) nights.push(`${o.night} (${o.off.map(signalClause).join(', ')})`)
  }
  if (!nights.length) return ''
  return `Nights the body ran off its baseline (two or more of skin temp, breathing rate and resting HR at ${OFF_SD} SD and a clear rise over their own last ${BASELINE_NIGHTS} nights; ${read} night${read === 1 ? '' : 's'} of the week could be read): ${nights.join('; ')}.`
}

/** The caution, short, for the home strip: what was off and why it matters to the draw. */
export function drawCautionShort(o: OffBaseline): string {
  return `body off baseline (${o.off.map(s => s.label).join(', ')}) — a draw taken sick may not read your usual state`
}

/** The caution to show beside a draw on `drawDate`, or null: only a close draw on a flagged night. */
export function drawCautionFor(o: OffBaseline | null | undefined, drawDate: string | null | undefined, today: string): OffBaseline | null {
  return o?.flagged && drawDate && drawIsClose(drawDate, today) ? o : null
}
