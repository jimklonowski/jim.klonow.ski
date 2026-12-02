// Retest cadence (audit #43 item 66): how often each watched marker wants drawing again, and
// which ones are due. A marker's clock starts at its last reading; a flagged reading (the
// hematocrit ladder's watch rung at 50, a low ferritin, a liver enzyme over range) runs a
// shorter one. A booked draw near the due date covers it. /labs lists the due markers under the
// next draw, the "book these" preset carries them into the planned-draw form, and the calendar
// feed (item 58) dates each unbooked one. Pure; tests/retest.test.mjs pins every rule.
//
// Two things can set a marker's clock aside (audit #44 item 65). A course of a medication that
// moves the marker gives it a date of its own — the prescriber's labs, then the first draw after
// the course (accutane.ts courseRetests) — because a reading on the drug starts no meaningful
// cadence. And the owner can stop tracking a marker altogether (the profile's
// `retest_untracked`): it is then never listed, booked or put on the calendar.
//
// Relative imports carry an explicit .ts: tests load this under Node's native type stripping.
import { diffDays, shiftDays } from './dates.ts'
import { estradiolKeyOn, isEstradiolKey } from './estradiol.ts'
import { OVERDUE_DAYS, isOpen, plannedDrawStates, type PlannedDraw } from './plannedDraws.ts'

export interface RetestRule {
  /** Days between readings while the last one was unremarkable. */
  days: number
  /** Days between readings while the last one was flagged (needs one of the three flag lines). */
  flaggedDays?: number
  /** A reading OVER this is flagged: the marker's reference ceiling, where its card turns HIGH. */
  flagAbove?: number
  /** A reading UNDER this is flagged: the marker's reference floor, where its card turns LOW. */
  flagBelow?: number
  /** A reading AT or over this is flagged: a rung that starts on its own figure (the hematocrit ladder's 50). */
  flagFrom?: number
}

/**
 * The cadences. 90 days is the quarterly TRT monitoring rhythm; the liver and lipid panels
 * run half-yearly unless out of range; PSA and vitamin D yearly. The hematocrit's 42 days at
 * 50 is the control panel's watch rung ("retest in 6 weeks"). Keyed by marker; the label and
 * unit come from BIOMARKERS where the number is shown.
 *
 * A flagAbove / flagBelow figure is the catalogue's reference bound and is read the way the card
 * reads it — over, under, never "at". Both used to count the bound itself, so a ferritin of
 * exactly 38 or an ALT of exactly 46 ran the short clock as "flagged" while its card read in
 * range (audit #44 item 26). The hematocrit rung is the one line that includes its figure, as
 * ladderRung does. LDL is the one figure that is not its card's: 130, the borderline-high line,
 * where the card turns HIGH over 100 — left as it was, so a reading between the two keeps the
 * half-yearly clock. tests/retest.test.mjs holds every other figure to the catalogue.
 */
export const RETEST_RULES: Record<string, RetestRule> = {
  hematocrit: { days: 90, flaggedDays: 42, flagFrom: 50 },
  ferritin: { days: 90, flaggedDays: 42, flagBelow: 38 },
  testosterone_total: { days: 90 },
  estradiol: { days: 90 },
  estradiol_sensitive: { days: 90 },
  igf1: { days: 180 },
  psa: { days: 365, flaggedDays: 90, flagAbove: 4 },
  ldl: { days: 180, flaggedDays: 90, flagAbove: 130 },
  triglycerides: { days: 180, flaggedDays: 90, flagAbove: 150 },
  hdl: { days: 180 },
  alt: { days: 180, flaggedDays: 42, flagAbove: 46 },
  ast: { days: 180, flaggedDays: 42, flagAbove: 40 },
  hba1c: { days: 180, flaggedDays: 90, flagAbove: 5.7 },
  vitamin_d: { days: 365, flaggedDays: 90, flagBelow: 30 }
}

/** How far ahead a due marker is listed. */
export const DUE_HORIZON_DAYS = 30

/** A draw as the cadence reads it. */
export interface RetestDraw {
  date: string
  markers: Record<string, number | null | undefined>
}

export interface MarkerDue {
  key: string
  /** The reading the clock started at. */
  last: { date: string, value: number }
  /** Whether that reading ran the shorter clock. */
  flagged: boolean
  cadenceDays: number
  /** YYYY-MM-DD the next reading is wanted by. */
  due: string
  /** Signed days from today to `due`; negative once overdue. */
  inDays: number
  /** The open plan that covers it (booked no later than OVERDUE_DAYS after the due date), or null. */
  planned: PlannedDraw | null
  /** Why it is due then, when something other than the cadence set the date (a course). */
  reason?: string
}

/** What can set a marker's cadence aside. */
export interface RetestOptions {
  /** A due date in place of the cadence's, per marker (accutane.ts courseRetests). A booking
   * before `from` is some other draw, and does not cover it. */
  overrides?: Readonly<Record<string, { due: string, reason: string, from?: string }>>
  /** Markers the owner is not tracking: never due. */
  untracked?: ReadonlySet<string>
}

/** The profile's `retest_untracked` ("igf1,vitamin_d") as a set; blank or absent is none. */
export function parseUntracked(value: string | null | undefined): Set<string> {
  return new Set((value ?? '').split(',').map(k => k.trim()).filter(k => Object.hasOwn(RETEST_RULES, k)))
}

/** The set as the profile stores it: rule order, so the same choice is always the same text. */
export function formatUntracked(keys: Iterable<string>): string {
  const set = new Set(keys)
  return Object.keys(RETEST_RULES).filter(k => set.has(k)).join(',')
}

/** Whether a reading of `key` runs the flagged clock. */
export function isFlaggedReading(rule: RetestRule, value: number): boolean {
  if (rule.flaggedDays == null) return false
  if (rule.flagFrom != null && value >= rule.flagFrom) return true
  if (rule.flagAbove != null && value > rule.flagAbove) return true
  if (rule.flagBelow != null && value < rule.flagBelow) return true
  return false
}

/** Why a marker is due when it is: the course's reason when one set the date, else its cadence. */
export function dueReason(d: Pick<MarkerDue, 'key' | 'flagged' | 'reason'>, rules: Record<string, RetestRule> = RETEST_RULES): string {
  return d.reason ?? cadenceText(rules[d.key]!, d.flagged)
}

/** "42-day cadence while 50 or over" / "42-day cadence while under 38" / "90-day cadence". */
export function cadenceText(rule: RetestRule, flagged: boolean): string {
  if (!flagged || rule.flaggedDays == null) return `${rule.days}-day cadence`
  const bound = rule.flagFrom != null ? `${rule.flagFrom} or over` : rule.flagAbove != null ? `over ${rule.flagAbove}` : `under ${rule.flagBelow}`
  return `${rule.flaggedDays}-day cadence while ${bound}`
}

/**
 * Every ruled marker with a reading on file whose next reading is due within DUE_HORIZON_DAYS
 * or overdue, soonest first. A marker never drawn has no clock. Only draws on or before `today`
 * count, so a view of an older day reads as that day did. `options` sets a clock aside: a date
 * of its own while a course runs, or no clock at all for a marker that is not tracked.
 */
export function markersDue(draws: readonly RetestDraw[], plans: readonly PlannedDraw[], today: string, rules: Record<string, RetestRule> = RETEST_RULES, horizonDays = DUE_HORIZON_DAYS, options: RetestOptions = {}): MarkerDue[] {
  const sorted = [...draws].filter(d => d.date <= today).sort((a, b) => a.date.localeCompare(b.date))
  const open = plannedDrawStates([...plans], sorted.map(d => d.date), today).filter(isOpen).map(s => s.plan)
  const out: MarkerDue[] = []
  // Estradiol's two assays run one clock (shared/utils/estradiol.ts): the newest draw that read
  // either restarts it, and the entry is the assay that draw is read by. The immunoassay's own
  // clock otherwise stayed overdue for good once a draw carried only the LC/MS/MS reading.
  const estradiolNow = estradiolKeyOn([...sorted].reverse().find(d => estradiolKeyOn(d) != null))
  for (const [key, rule] of Object.entries(rules)) {
    if (isEstradiolKey(key) && key !== estradiolNow) continue
    if (options.untracked?.has(key)) continue
    const last = [...sorted].reverse().find(d => d.markers[key] != null && Number.isFinite(d.markers[key]))
    if (!last) continue
    const value = last.markers[key] as number
    // A course's date, when it has one for this marker, replaces the cadence's — and the flag
    // with it: over range on the drug is the drug, and shortens nothing.
    const course = options.overrides?.[key]
    const flagged = !course && isFlaggedReading(rule, value)
    const due = course ? course.due : shiftDays(last.date, flagged ? rule.flaggedDays! : rule.days)
    const cadenceDays = course ? diffDays(last.date, due) : flagged ? rule.flaggedDays! : rule.days
    const inDays = diffDays(today, due)
    if (inDays > horizonDays) continue
    const cover = shiftDays(due, OVERDUE_DAYS)
    const planned = open.filter(p => p.date <= cover && (course?.from == null || p.date >= course.from)).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null
    out.push({ key, last: { date: last.date, value }, flagged, cadenceDays, due, inDays, planned, ...(course ? { reason: course.reason } : {}) })
  }
  return out.sort((a, b) => a.due.localeCompare(b.due) || a.key.localeCompare(b.key))
}

/** How many markers are listed as due, how many of those are past their date, and how many no
 * open plan covers — the home strip's line when nothing is booked (audit #44 item 67). */
export function dueCounts(due: readonly MarkerDue[]): { due: number, overdue: number, unbooked: number } {
  return { due: due.length, overdue: due.filter(d => d.inDays < 0).length, unbooked: due.filter(d => !d.planned).length }
}

/** The date to book for a set of due markers: the soonest due date, but never before tomorrow. */
export function suggestedDrawDate(due: readonly MarkerDue[], today: string): string | null {
  const unbooked = due.filter(d => !d.planned)
  if (!unbooked.length) return null
  const soonest = unbooked[0]!.due
  const tomorrow = shiftDays(today, 1)
  return soonest > tomorrow ? soonest : tomorrow
}
