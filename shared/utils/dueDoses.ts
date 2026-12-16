// One tap to log what the schedule has due (audit #44 item 72): the home page's DUE chips, the
// day editor's "+ due", and `POST /api/quick/dose` for an NFC tag or a Shortcut. This is what a
// tap would log, decided in one place so the site and the endpoint cannot disagree.
//
// WHAT IS DUE is the schedule's answer (scheduledFor over the standing rules merged with the
// cycles): a compound the rules call for on the day that has no dose logged on it yet — the same
// reading the adherence rings and TICKER's hunger use.
//
// HOW MUCH is the schedule's own dose label in force that day when it reads as a plain amount
// ("75 mg", "2.5 IU"): a dose stepped on /journal/protocol is right from its first day. A label
// that is not a plain amount ("2 capsules", none) falls back to the compound's last logged dose
// (doseDefaults). The site is always the mirror of the last one, as a fresh row in the day editor
// takes it. A compound with neither has nothing to log and says so.
//
// WHEN. A tap that logs "everything due" must not log the evening capsule at five in the
// morning: the dose log's times feed the exposure curves. Each compound's usual time of day is
// read from its own history (the median first dose over its last logged days); a compound usually
// taken more than DUE_LEAD_MINUTES from now is held back as "later" — still one tap of its own.
//
// A compound logged most days without a rule (a standing med that is logged anyway) is offered
// as "usual": one tap each, never part of "everything due", because the schedule did not ask.
//
// HOW MANY A DAY. The schedule says how much a day (isotretinoin "80 mg"), not in how many doses.
// That too is read from the compound's own log (doseSlots): taken twice on most of its last
// SPLIT_DAYS logged days, it is two doses a day, each with its own usual time, and the schedule's
// amount is split between them (slotAmount). The day holding the morning dose leaves the evening
// one due — "later" until its time — instead of reading the compound as done.
//
// Pure; tests/dueDoses.test.mjs. Relative imports carry an explicit .ts (Node's type stripping).
import { shiftDays } from './dates.ts'
import { COMPOUND_SHORT } from './drawTimingView.ts'
import { doseLabelOn, ruleActiveOn, scheduledFor, type ProtocolRule } from './protocolRules.ts'
import type { DoseUnit, PeptideEntry } from '../types/journal.ts'

/** A journal day as far as doses go: the list pages hold, or a row the server just read. */
export interface DoseDay {
  date: string
  peptides?: PeptideEntry[] | null
}

/** The mirror of a bilateral site (left_glute → right_glute); unsided sites pass through. */
export function oppositeSite(site: string): string {
  if (site.startsWith('left_')) return `right_${site.slice('left_'.length)}`
  if (site.startsWith('right_')) return `left_${site.slice('right_'.length)}`
  return site
}

/**
 * What a new dose row picks up when its compound is chosen: the amount and unit that compound
 * was last logged at, and the mirror of its last site (the same rotation copy-from-previous
 * applies). The row used to stay at its blank 'mg', so "hCG 250" saved as 250 mg — dropped by
 * the exposure model and read as ~2.3M IU by the vial inventory, while adherence still counted
 * it (audit #43 item 8); the amount joined in item 52, since a protocol dose is the same dose
 * nearly every time. The last dose before `date` when there is one, since a back-filled day
 * should read like its own time; otherwise the newest. `entries` oldest first, as the journal
 * list comes.
 */
export function doseDefaults(entries: readonly DoseDay[], compound: string, date: string): { dose: number, unit: PeptideEntry['unit'], site: string } | null {
  if (!compound) return null
  const of = (p: PeptideEntry) => ({ dose: p.dose, unit: p.unit, site: oppositeSite(p.site ?? '') })
  let latest: PeptideEntry | null = null
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]!
    const dose = e.peptides?.findLast(p => p.compound === compound && p.unit)
    if (!dose) continue
    latest ??= dose
    if (e.date < date) return of(dose)
  }
  return latest ? of(latest) : null
}

const LABEL_UNITS: Record<string, DoseUnit> = { mg: 'mg', mcg: 'mcg', µg: 'mcg', μg: 'mcg', ug: 'mcg', iu: 'iu' }

/**
 * A schedule dose label as an amount, when it is nothing but one: "75 mg", "2.5 IU", "1,200 mg".
 * Anything else — "2 capsules", "5 mg tablet", "200 mg/mL", a range — is null: a label is free
 * text, and an amount is only taken from one that cannot be read two ways.
 * (drawLedger's parseDoseLabel is the loose reading — it leads with a number — for a per-week
 * figure to show; this one decides what is written to the dose log.)
 */
export function labelAmount(label: string | null | undefined): { dose: number, unit: DoseUnit } | null {
  const m = /^\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(mg|mcg|µg|μg|ug|iu)\s*$/i.exec(label ?? '')
  if (!m) return null
  const dose = Number(`${m[1]!.replace(/,/g, '')}${m[2] ?? ''}`)
  const unit = LABEL_UNITS[m[3]!.toLowerCase()]
  return dose > 0 && unit ? { dose, unit } : null
}

/** How many of a compound's logged days the usual time is read from, and the fewest that make one. */
export const USUAL_TIME_DAYS = 14
export const USUAL_TIME_MIN_DAYS = 3
/** Doses a day: the lower median count over this many of the compound's last logged days. */
export const SPLIT_DAYS = 7
/** Doses of one compound this close together are one dose (two capsules logged as two rows). */
export const SLOT_GAP_MINUTES = 60
/** A compound is due "now" from this long before its usual time; earlier it waits as "later". */
export const DUE_LEAD_MINUTES = 120
/** "Usual": logged on this many of the HABIT_WINDOW_DAYS days before the day, with no rule. */
export const HABIT_WINDOW_DAYS = 7
export const HABIT_MIN_DAYS = 5
/** A tap naming one compound adds nothing when that compound was logged this recently (a double tap, a tag read twice). */
export const REPEAT_GUARD_MINUTES = 5

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
const clockOf = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`

/** `time` moved back by `minutes`, never past midnight: "00:03" − 5 min is "00:00". */
export function clockMinus(time: string, minutes: number): string {
  return CLOCK.test(time) ? clockOf(Math.max(0, minutesOf(time) - minutes)) : ''
}

/**
 * The time of day a compound is usually first taken: the median over its last USUAL_TIME_DAYS
 * logged days before `date` (the lower of the two middle ones, so it is a time that happened).
 * Null with fewer than USUAL_TIME_MIN_DAYS timed days — too little to hold a dose back on.
 */
export function usualDoseTime(entries: readonly DoseDay[], compound: string, date: string): string | null {
  return slotTime(entries, compound, date, 0)
}

const lowerMedian = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)]!

/**
 * One day's doses of a compound, one per dose actually taken: timed rows in time order, a row
 * within SLOT_GAP_MINUTES of the one before it folded into it (each slot keeps its first row), then
 * the untimed rows, each a dose of its own. The day's count of doses is the length.
 */
export function takenDoses(peptides: readonly PeptideEntry[] | null | undefined, compound: string): PeptideEntry[] {
  const rows = (peptides ?? []).filter(p => p.compound === compound)
  const timed = rows.filter(p => CLOCK.test(p.time ?? '')).sort((a, b) => minutesOf(a.time) - minutesOf(b.time))
  const out: PeptideEntry[] = []
  let lastAt = -Infinity
  for (const p of timed) {
    const at = minutesOf(p.time)
    if (at - lastAt >= SLOT_GAP_MINUTES) out.push(p)
    lastAt = at
  }
  return [...out, ...rows.filter(p => !CLOCK.test(p.time ?? ''))]
}

/**
 * The usual time of a compound's `slot`-th dose of the day (0 = the first): the median over its
 * last USUAL_TIME_DAYS days before `date` that held that many doses (the lower of the two middle
 * ones, so it is a time that happened). Null with fewer than USUAL_TIME_MIN_DAYS such days.
 */
export function slotTime(entries: readonly DoseDay[], compound: string, date: string, slot: number): string | null {
  const times: number[] = []
  for (let i = entries.length - 1; i >= 0 && times.length < USUAL_TIME_DAYS; i--) {
    const e = entries[i]!
    if (e.date >= date) continue
    const timed = takenDoses(e.peptides, compound).filter(p => CLOCK.test(p.time ?? ''))
    if (timed.length > slot) times.push(minutesOf(timed[slot]!.time))
  }
  return times.length < USUAL_TIME_MIN_DAYS ? null : clockOf(lowerMedian(times))
}

/**
 * How many doses a day the compound is taken in: the lower median count over its last SPLIT_DAYS
 * logged days before `date` — twice on most of them is two. 1 for a compound with no history.
 */
export function dosesPerDay(entries: readonly DoseDay[], compound: string, date: string): number {
  const counts: number[] = []
  for (let i = entries.length - 1; i >= 0 && counts.length < SPLIT_DAYS; i--) {
    const e = entries[i]!
    if (e.date >= date) continue
    const n = takenDoses(e.peptides, compound).length
    if (n) counts.push(n)
  }
  return counts.length ? Math.max(1, lowerMedian(counts)) : 1
}

/** The `slot`-th dose of the compound on the last day before `date` that held that many. */
function lastSlotDose(entries: readonly DoseDay[], compound: string, date: string, slot: number): PeptideEntry | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]!
    if (e.date >= date) continue
    const doses = takenDoses(e.peptides, compound)
    if (doses.length > slot && doses[slot]!.dose > 0 && doses[slot]!.unit) return doses[slot]!
  }
  return null
}

/**
 * One of `slots` doses of a schedule amount. The schedule's label is the day's amount — the
 * course plan's "80 mg" is 80 mg a day — so each dose is that over the number of doses; unless
 * the doses already logged are the label's amount, which makes the label a per-dose figure.
 */
export function slotAmount(label: { dose: number, unit: DoseUnit }, slots: number, lastOfSlot: Pick<PeptideEntry, 'dose' | 'unit'> | null): { dose: number, unit: DoseUnit } {
  if (slots <= 1 || (lastOfSlot && lastOfSlot.unit === label.unit && lastOfSlot.dose === label.dose)) return label
  return { dose: Math.round((label.dose / slots) * 1000) / 1000, unit: label.unit }
}

export interface DueDose {
  compound: string
  dose: number
  unit: DoseUnit
  /** The mirror of the last logged site; '' when the compound was never logged. */
  site: string
  /** Where the amount came from: the schedule's label in force, or the last logged dose. */
  amountFrom: 'schedule' | 'last'
  /** The schedule calls for it on the day (false = a "usual" one, logged most days without a rule). */
  scheduled: boolean
  /** The usual time of this dose of the day (the evening one's, for the second of two). */
  usualTime: string | null
  /** Due now, as against later in the day (see DUE_LEAD_MINUTES). Always true without a clock. */
  now: boolean
  /** Which dose of the day this is, from 0, and how many a day the compound is taken in (dosesPerDay). */
  slot: number
  slots: number
  /** Rows of the compound the day held when this was read: a due tap writes only if that is still so. */
  taken: number
}

export interface DuePlan {
  /** Scheduled on the day, not logged on it, with an amount to log. In the rules' order. */
  due: DueDose[]
  /** Logged most days, no rule, not logged on the day. */
  usual: DueDose[]
  /** Scheduled compounds the day already holds. */
  logged: string[]
  /** Scheduled, not logged, and nothing to take an amount from. */
  noAmount: string[]
}

export const EMPTY_DUE_PLAN: DuePlan = { due: [], usual: [], logged: [], noAmount: [] }

/**
 * What the next dose of `compound` on `date` would be: the first of the day, or for a compound
 * taken more than once a day the next one the day does not hold yet (`entries` include `date`).
 * `rule` is the rule in force for it, when it has one; `time` the clock to read "now" against
 * (null: a past day, or a form that shows its rows before saving — everything is "now"). `slot`
 * asks for one dose of the day in particular (a back-filled day's evening dose).
 */
export function dueDoseFor(entries: readonly DoseDay[], compound: string, date: string, rule: ProtocolRule | null, time?: string | null, slot?: number): DueDose | null {
  const last = doseDefaults(entries, compound, date)
  const dayRows = entries.find(e => e.date === date)?.peptides ?? []
  const taken = dayRows.filter(p => p.compound === compound).length
  const slots = dosesPerDay(entries, compound, date)
  const which = slot ?? Math.min(takenDoses(dayRows, compound).length, slots - 1)
  const ofSlot = slots > 1 ? lastSlotDose(entries, compound, date, which) : null
  const label = rule ? labelAmount(doseLabelOn(rule, date)) : null
  const fallback = ofSlot ?? (last && last.dose > 0 ? last : null)
  const amount = label ? slotAmount(label, slots, ofSlot) : fallback ? { dose: fallback.dose, unit: fallback.unit } : null
  if (!amount) return null
  const usualTime = slotTime(entries, compound, date, which)
  const now = !time || !CLOCK.test(time) || usualTime == null || minutesOf(time) >= minutesOf(usualTime) - DUE_LEAD_MINUTES
  return { compound, dose: amount.dose, unit: amount.unit, site: last?.site ?? '', amountFrom: label ? 'schedule' : 'last', scheduled: rule != null, usualTime, now, slot: which, slots, taken }
}

export interface DuePlanInputs {
  /** The standing rules merged with the cycles (mergeRules / effectiveRules). */
  rules: ProtocolRule[]
  /** The journal, oldest first — at least the last weeks before `date`, and `date` itself. */
  entries: readonly DoseDay[]
  date: string
  time?: string | null
  /**
   * Every dose of the day not held yet, rather than the next one of each compound: a back-filled
   * day gets its morning and its evening dose. Without it a compound is in `due` at most once —
   * one chip, whose tap logs the next dose.
   */
  everySlot?: boolean
}

export function duePlan(i: DuePlanInputs): DuePlan {
  const dayRows = i.entries.find(e => e.date === i.date)?.peptides ?? []
  /** Taken all its doses of the day (one, for a compound taken once a day). */
  const done = (compound: string) => {
    const n = takenDoses(dayRows, compound).length
    return n > 0 && n >= dosesPerDay(i.entries, compound, i.date)
  }
  const plan: DuePlan = { due: [], usual: [], logged: [], noAmount: [] }
  const seen = new Set<string>()
  for (const rule of scheduledFor(i.date, i.rules)) {
    if (seen.has(rule.compound)) continue
    seen.add(rule.compound)
    if (done(rule.compound)) {
      plan.logged.push(rule.compound)
      continue
    }
    const dose = dueDoseFor(i.entries, rule.compound, i.date, rule, i.time)
    if (!dose) {
      plan.noAmount.push(rule.compound)
      continue
    }
    plan.due.push(dose)
    for (let s = dose.slot + 1; i.everySlot && s < dose.slots; s++) {
      const next = dueDoseFor(i.entries, rule.compound, i.date, rule, i.time, s)
      if (next) plan.due.push(next)
    }
  }

  // "Usual": no rule in force on the day (a compound that has one and is simply not due today is
  // not offered), logged on most of the days just before it.
  const ruled = new Set(i.rules.filter(r => ruleActiveOn(r, i.date)).map(r => r.compound))
  const from = shiftDays(i.date, -HABIT_WINDOW_DAYS)
  const days = new Map<string, number>()
  for (const e of i.entries) {
    if (e.date < from || e.date >= i.date) continue
    for (const compound of new Set((e.peptides ?? []).map(p => p.compound).filter(Boolean))) days.set(compound, (days.get(compound) ?? 0) + 1)
  }
  for (const [compound, n] of days) {
    if (n < HABIT_MIN_DAYS || ruled.has(compound) || done(compound)) continue
    const dose = dueDoseFor(i.entries, compound, i.date, null, i.time)
    if (dose) plan.usual.push(dose)
  }
  plan.usual.sort((a, b) => a.compound.localeCompare(b.compound))
  return plan
}

/** The spelling the log and the schedule use for a typed compound name ("hcg" → "hCG"); the name as typed when neither knows it. */
export function resolveCompound(name: string, rules: readonly ProtocolRule[], entries: readonly DoseDay[]): string {
  const fold = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()
  const key = fold(name)
  const rule = rules.find(r => fold(r.compound) === key)
  if (rule) return rule.compound
  for (let i = entries.length - 1; i >= 0; i--) {
    const hit = entries[i]!.peptides?.find(p => fold(p.compound ?? '') === key)
    if (hit) return hit.compound
  }
  return name.trim().replace(/\s+/g, ' ')
}

/** The row a tap writes. */
export function doseEntry(dose: DueDose, time: string): PeptideEntry {
  return { time, compound: dose.compound, dose: dose.dose, unit: dose.unit, site: dose.site }
}

/**
 * The append: one dose onto the day's `peptides`, unless the day already holds `?5` doses of that
 * compound at or after `?4`. In one statement, so two taps cannot both read "not logged" and both
 * write. Binds: ?1 date, ?2 the entry JSON, ?3 its compound, ?4 the earliest time that counts —
 * '' for a due tap, the tap's time less REPEAT_GUARD_MINUTES for a tap naming the compound (a
 * second capsule later in the day is logged; the same tag read twice is not) —, ?5 how many such
 * rows stop it: for a due tap one more than the rows it was planned against (DueDose.taken), so
 * the evening dose goes in beside the morning one but a doubled tap does not; 1 for a named tap.
 */
export const APPEND_DOSE_SQL = `
  INSERT INTO journal_entries (date, peptides) VALUES (?1, json_array(json(?2)))
  ON CONFLICT(date) DO UPDATE SET peptides = CASE
    WHEN (SELECT COUNT(*) FROM json_each(journal_entries.peptides) WHERE json_extract(value, '$.compound') = ?3 AND IFNULL(json_extract(value, '$.time'), '') >= ?4) >= ?5
      THEN journal_entries.peptides
    ELSE json_insert(journal_entries.peptides, '$[#]', json(?2))
  END
`

// --- in words ----------------------------------------------------------------------------------

const unitWord = (unit: string) => (unit === 'iu' ? 'IU' : unit)

/** "T 75 mg" / "HGH 2.5 IU" — the short name where the site has one. */
export function dueDoseLabel(dose: Pick<DueDose, 'compound' | 'dose' | 'unit'>, short = true): string {
  return `${short ? COMPOUND_SHORT[dose.compound] ?? dose.compound : dose.compound} ${dose.dose} ${unitWord(dose.unit)}`
}

const listOf = (doses: readonly DueDose[]) => doses.map(d => dueDoseLabel(d)).join(', ')

/**
 * The one line a due tap answers with. `appended` is what the tap wrote; `plan` is the day as it
 * stood before it, `after` as it stands now (the morning dose logged, the evening one is later).
 * "Logged HGH 2.5 IU, T 75 mg. Later today: Isotretinoin 40 mg (usually ~20:00)."
 */
export function dueTapMessage(appended: readonly DueDose[], plan: DuePlan, dayWord = 'today', after: DuePlan = plan): string {
  const later = after.due.filter(d => !d.now)
  let head: string
  if (appended.length) head = `Logged ${listOf(appended)}.`
  else if (!plan.due.length && !plan.noAmount.length) head = plan.logged.length ? `Everything due ${dayWord} is already logged.` : `Nothing is due ${dayWord}.`
  else if (plan.due.length && plan.due.every(d => !d.now)) head = 'Nothing is due yet.'
  else if (plan.due.some(d => d.now)) head = 'Already logged.'
  else head = 'Nothing could be logged.'
  const tail = [
    later.length ? `Later ${dayWord}: ${later.map(d => `${dueDoseLabel(d)}${d.usualTime ? ` (usually ~${d.usualTime})` : ''}`).join(', ')}.` : '',
    plan.noAmount.length ? `No amount on file for ${plan.noAmount.join(', ')}: log ${plan.noAmount.length === 1 ? 'it' : 'them'} on the site once.` : ''
  ].filter(Boolean)
  return [head, ...tail].join(' ')
}

/** The line for a tap that named its compound. `heldAt` is the time of the dose that stopped it. */
export function oneDoseMessage(dose: DueDose, appended: boolean, heldAt?: string | null): string {
  if (appended) return `Logged ${dueDoseLabel(dose)}.`
  return `${COMPOUND_SHORT[dose.compound] ?? dose.compound} was already logged${heldAt ? ` at ${heldAt}` : ''}, so this tap added nothing.`
}
