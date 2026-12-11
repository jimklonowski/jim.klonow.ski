// Clinical calculators (audit #43 item 77): figures a clinician derives at the desk, computed
// here from the draw, the profile's date of birth and the protocol — none of them a plain
// function of one draw's markers, which is why they are not COMPUTED_MARKERS (those fold into
// every draw with no age and no schedule in hand).
//   - PSA adjusted for a 5-alpha-reductase inhibitor (×2 once on finasteride/dutasteride) and
//     PSA velocity between the last two comparable readings;
//   - FIB-4, the liver-fibrosis index from age, AST, ALT and platelets — the pre-oral-anabolic
//     liver check;
//   - eGFR from cystatin C (CKD-EPI 2012), the kidney figure creatine and muscle leave alone.
// Pure; tests/clinicalCalcs.test.mjs pins each formula.
//
// Relative imports carry an explicit .ts: tests load this under Node's native type stripping.
import { diffDays, roundTo, shiftDays } from './dates.ts'
import { BEFORE_RECORDS } from './protocolStore.ts'

/** Age in years (one decimal) on `date`, or null without a parseable birth date. */
export function ageOn(birthDate: string | null | undefined, date: string): number | null {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate) || birthDate > date) return null
  return roundTo(diffDays(birthDate, date) / 365.25, 1)
}

/** 5-ARIs roughly halve PSA once 6–12 months in: the on-treatment value is read doubled. */
export const FIVE_ARI_PSA_FACTOR = 2
export const FIVE_ARI = /finasteride|dutasteride/i
/** Before this many days on the drug the halving is incomplete, so the ×2 overstates. */
export const FIVE_ARI_SETTLE_DAYS = 180

/** A stretch of the schedule, as the 5-ARI question reads it (a rule or a standing version). */
export interface FiveAriSpan {
  compound: string
  from: string
  to?: string | null
}

export interface FiveAriCourse {
  /** The first day of the unbroken stretch on the drug, or null when the schedule has no start
   * date for it — on the drug, for a length nobody wrote down. */
  from: string | null
}

/**
 * The 5-ARI course covering `date`, or null when none was on the schedule that day. Its start is
 * the first day of the UNBROKEN stretch, not of the schedule row in force: a dose or cadence
 * change is a new version starting the day after the old one ends, and reading that version's
 * own start put a reading "12 days into a 5-ARI" a year into the drug — early again after every
 * edit, the ×2 said to overstate, the velocity never settled (audit #44 item 21). A switch from
 * finasteride to dutasteride is the same stretch; a real gap starts a new one. A stretch whose
 * first version has no start date (stored as BEFORE_RECORDS) has no known length.
 */
export function fiveAriOn(spans: readonly FiveAriSpan[], date: string): FiveAriCourse | null {
  const drug = spans.filter(s => FIVE_ARI.test(s.compound))
  const active = drug.filter(s => date >= s.from && (s.to == null || date <= s.to))
  if (!active.length) return null
  let start = active.map(s => s.from).sort()[0]!
  for (;;) {
    const dayBefore = shiftDays(start, -1)
    const earlier = drug.filter(s => s.from < start && (s.to == null || s.to >= dayBefore)).map(s => s.from).sort()[0]
    if (!earlier) break
    start = earlier
  }
  return { from: start === BEFORE_RECORDS ? null : start }
}

/**
 * Every draw before ?1 that carries a PSA reading, oldest first (`date`, `psa`): the velocity's
 * history for a caller that holds only a window of recent draws (the labs summary). PSA is drawn
 * about yearly, so the reading to compare with is usually outside any such window.
 * tests/clinicalCalcs.test.mjs runs it on the real schema.
 */
export const PSA_HISTORY_SQL = `
  SELECT date, json_extract(markers, '$.psa') AS psa FROM labs_entries
  WHERE date < ?1 AND json_extract(markers, '$.psa') IS NOT NULL ORDER BY date
`

/** PSA velocity is only read over at least this gap: two draws a month apart measure assay noise. */
export const PSA_VELOCITY_MIN_DAYS = 90
/**
 * The PSA lines, in one place. Two of them are about a rise and are not the same test: the
 * velocity line is a rate between any two comparable readings (the calculator below), the
 * first-year line is a total rise over the first twelve months of testosterone therapy. The PSA
 * card's text named only the second ("more than ~1.4 ng/mL within a year") beside a calculator
 * flagging the first at 0.75, so a velocity of 1.0 read as a follow-up on one and as nothing on
 * the other (audit #44 item 26). The card's description is built from these (app/data/biomarkers.ts).
 */
/** The level that is the conventional urology referral line, ng/mL. */
export const PSA_REFERRAL = 4
/** The velocity that warrants follow-up, ng/mL per year. */
export const PSA_VELOCITY_WATCH = 0.75
/** The rise within the first year of testosterone therapy that warrants follow-up, ng/mL. */
export const PSA_FIRST_YEAR_RISE = 1.4

export interface PsaReading {
  date: string
  value: number
  /** Taken on a 5-ARI: the stored value is doubled before any comparison. */
  onFiveAri: boolean
}

export function psaAdjusted(r: PsaReading): number {
  return r.onFiveAri ? roundTo(r.value * FIVE_ARI_PSA_FACTOR, 2) : r.value
}

/**
 * ng/mL per year between the two most recent readings at least PSA_VELOCITY_MIN_DAYS apart, on
 * the adjusted values, or null. `readings` in any order.
 */
export function psaVelocity(readings: readonly PsaReading[]): { perYear: number, from: PsaReading, to: PsaReading } | null {
  const sorted = [...readings].sort((a, b) => a.date.localeCompare(b.date))
  const to = sorted.at(-1)
  if (!to) return null
  const from = [...sorted].reverse().find(r => diffDays(r.date, to.date) >= PSA_VELOCITY_MIN_DAYS)
  if (!from) return null
  const years = diffDays(from.date, to.date) / 365.25
  return { perYear: roundTo((psaAdjusted(to) - psaAdjusted(from)) / years, 2), from, to }
}

/** FIB-4 = (age × AST) / (platelets × √ALT); platelets in K/uL. */
export function fib4(age: number, ast: number, alt: number, platelets: number): number | null {
  if (!(age > 0) || !(ast > 0) || !(alt > 0) || !(platelets > 0)) return null
  return roundTo((age * ast) / (platelets * Math.sqrt(alt)), 2)
}

export type Fib4Band = 'low' | 'indeterminate' | 'high'

/** Under 1.3 rules advanced fibrosis out (2.0 from age 65), over 2.67 rules it in; between needs more. */
export function fib4Band(value: number, age: number): Fib4Band {
  const low = age >= 65 ? 2.0 : 1.3
  return value < low ? 'low' : value > 2.67 ? 'high' : 'indeterminate'
}

/** CKD-EPI 2012 cystatin C equation, mL/min/1.73 m². */
export function egfrCystatin(cystatinC: number, age: number, female = false): number | null {
  if (!(cystatinC > 0) || !(age > 0)) return null
  const ratio = cystatinC / 0.8
  const value = 133 * Math.min(ratio, 1) ** -0.499 * Math.max(ratio, 1) ** -1.328 * 0.996 ** age * (female ? 0.932 : 1)
  return roundTo(value, 0)
}

export interface ClinicalCalc {
  key: 'psa_adjusted' | 'psa_velocity' | 'fib4' | 'egfr_cystatin'
  label: string
  /**
   * Set when an input was carried from an earlier draw: the date of the OLDEST reading the figure
   * rests on. Absent when every input is the viewed draw's own.
   */
  carriedFrom?: string
  /** The figure as text, or null when an input is missing (then `missing` says which). */
  value: string | null
  unit: string
  /** One line: what it was computed from. */
  inputs: string
  /** One line: what the figure means, in the catalogue's terms. */
  reading: string
  tone: 'ok' | 'warn' | 'danger' | 'muted'
  missing?: string
}

/** A draw as the calculators read it. */
export interface CalcDraw {
  date: string
  markers: Record<string, number | null | undefined>
}

export interface CalcContext {
  /** YYYY-MM-DD from the profile, or null. */
  birthDate: string | null | undefined
  /** The 5-ARI course covering `date` (fiveAriOn over the schedule's spans), or null when none. */
  fiveAri: (date: string) => FiveAriCourse | null
  female?: boolean
  /**
   * Read an input the viewed draw lacks from the newest earlier draw that has it, inside the
   * marker's window (CALC_CARRY_DAYS), and date it. Off unless asked for: the labs summary is
   * about one draw and must not be handed another draw's PSA as this one's.
   */
  carry?: boolean
}

/**
 * How old a carried input may be, in days before the viewed draw (audit #44 item 80). No draw
 * orders everything: PSA and cystatin C come about once a year, and a CBC-only check has
 * platelets but no AST or ALT — so on most draws a calculator read "needs …" or was not listed
 * at all, while the figure it wanted sat on the draw before. PSA and cystatin C move slowly and
 * are drawn rarely: a year. The liver enzymes and platelets move with training and illness: the
 * FIB-4 parts may be at most three months old.
 */
export const CALC_CARRY_DAYS: Readonly<Record<string, number>> = { psa: 365, cystatin_c: 365, ast: 90, alt: 90, platelets: 90 }

/** One input as a calculator reads it: its value, the draw it came from, and whether that is an earlier draw. */
export interface CalcInput {
  value: number
  date: string
  carried: boolean
}

/**
 * `key` as of `draw`: the draw's own reading, or — with `carry` — the newest earlier one no
 * older than the marker's window. Null when neither exists.
 */
export function calcInput(draws: readonly CalcDraw[], draw: CalcDraw, key: string, carry = false): CalcInput | null {
  const own = draw.markers[key]
  if (own != null) return { value: own, date: draw.date, carried: false }
  const days = CALC_CARRY_DAYS[key]
  if (!carry || days == null) return null
  const earlier = draws
    .filter(d => d.date < draw.date && d.markers[key] != null && diffDays(d.date, draw.date) <= days)
    .sort((a, b) => b.date.localeCompare(a.date))[0]
  return earlier ? { value: earlier.markers[key]!, date: earlier.date, carried: true } : null
}

/** " (2026-10-17)" after a carried input, nothing after the viewed draw's own. */
const dated = (input: CalcInput) => (input.carried ? ` (${input.date})` : '')
/** The oldest date among carried inputs, for `carriedFrom`; undefined when none was carried. */
function oldestCarried(...inputs: Array<CalcInput | null>): string | undefined {
  return inputs.filter((i): i is CalcInput => i != null && i.carried).map(i => i.date).sort()[0]
}

/** Days on the 5-ARI as of `date`; null when not on one, or on one with no start date on file. */
function daysOnFiveAri(ctx: CalcContext, date: string): number | null {
  const from = ctx.fiveAri(date)?.from
  return from ? diffDays(from, date) : null
}

const fmt = (n: number) => Number(n.toFixed(2)).toString()

/**
 * Every calculator as of `draw` (the viewed one), reading earlier draws for the PSA velocity
 * and — with `ctx.carry` — for an input the viewed draw lacks (calcInput). Each figure is
 * computed for the day its reading was taken: the 5-ARI question and the age are asked of that
 * date, not of the viewed draw's. A calculator with an input missing is still listed, saying
 * what it needs.
 */
export function clinicalCalcs(draws: readonly CalcDraw[], draw: CalcDraw, ctx: CalcContext): ClinicalCalc[] {
  const input = (key: string) => calcInput(draws, draw, key, ctx.carry)
  const out: ClinicalCalc[] = []

  // PSA
  const psa = input('psa')
  if (psa) {
    const on = ctx.fiveAri(psa.date) != null
    // Null on the drug too, when its start is not on the schedule — which the protocol page
    // defines as long-standing, since before the records began. No count is printed then (it read
    // "20,000 days into a 5-ARI", counted from the placeholder date) and the reading is not
    // called early.
    const daysOn = daysOnFiveAri(ctx, psa.date)
    const early = daysOn != null && daysOn < FIVE_ARI_SETTLE_DAYS
    const undated = on && daysOn == null
    const adjusted = psaAdjusted({ date: psa.date, value: psa.value, onFiveAri: on })
    const measured = `${fmt(psa.value)} measured${psa.carried ? ` ${psa.date}` : ''}`
    out.push({
      key: 'psa_adjusted',
      label: 'PSA, adjusted',
      value: fmt(adjusted),
      unit: 'ng/mL',
      carriedFrom: oldestCarried(psa),
      inputs: !on
        ? `${measured}, no 5-ARI on the schedule that day`
        : undated
          ? `${measured} on a long-standing 5-ARI (no start date on the schedule) × ${FIVE_ARI_PSA_FACTOR}`
          : `${measured} ${daysOn} days into a 5-ARI × ${FIVE_ARI_PSA_FACTOR}`,
      reading: `${adjusted > PSA_REFERRAL ? `over ${PSA_REFERRAL.toFixed(1)} — the conventional urology referral line` : adjusted > 2.5 ? 'above 2.5 — worth a velocity read and a repeat' : 'under 2.5'}${early ? `; under ${FIVE_ARI_SETTLE_DAYS} days on the drug the halving is incomplete, so the ×2 overstates` : ''}`,
      tone: adjusted > PSA_REFERRAL ? 'danger' : adjusted > 2.5 ? 'warn' : 'ok'
    })
    const series = draws.filter(d => d.markers.psa != null && d.date <= psa.date).map(d => ({ date: d.date, value: d.markers.psa!, onFiveAri: ctx.fiveAri(d.date) != null }))
    const v = psaVelocity(series)
    if (v) {
      // Across the drug's start, or with the later reading still early on it, the two are not
      // comparable: the figure is shown but read as unsettled, never as a follow-up trigger.
      const straddles = v.from.onFiveAri !== v.to.onFiveAri
      const toEarly = v.to.onFiveAri && (daysOnFiveAri(ctx, v.to.date) ?? Infinity) < FIVE_ARI_SETTLE_DAYS
      const unsettled = straddles || toEarly
      out.push({
        key: 'psa_velocity',
        label: 'PSA velocity',
        value: `${v.perYear > 0 ? '+' : ''}${fmt(v.perYear)}`,
        unit: 'ng/mL/yr',
        carriedFrom: oldestCarried(psa),
        inputs: `${fmt(psaAdjusted(v.from))} (${v.from.date}${v.from.onFiveAri ? ', ×2' : ''}) → ${fmt(psaAdjusted(v.to))} (${v.to.date}${v.to.onFiveAri ? ', ×2' : ''})`,
        reading: unsettled
          ? `${straddles ? 'the pair straddles the 5-ARI start' : 'the later reading is early on the 5-ARI'} — the ×2 is not yet exact, so this is not a follow-up trigger; read the velocity again once two on-treatment readings are ${FIVE_ARI_SETTLE_DAYS}+ days in`
          : v.perYear > PSA_VELOCITY_WATCH ? `over ${PSA_VELOCITY_WATCH} ng/mL/yr — the rise that warrants follow-up` : `under the ${PSA_VELOCITY_WATCH} ng/mL/yr watch line`,
        tone: unsettled ? 'muted' : v.perYear > PSA_VELOCITY_WATCH ? 'warn' : 'ok'
      })
    }
    else {
      out.push({ key: 'psa_velocity', label: 'PSA velocity', value: null, unit: 'ng/mL/yr', inputs: '', reading: '', tone: 'muted', missing: `needs two PSA readings at least ${PSA_VELOCITY_MIN_DAYS} days apart` })
    }
  }

  // FIB-4
  const ast = input('ast')
  const alt = input('alt')
  const platelets = input('platelets')
  if (ast || alt || platelets) {
    // The age on the day of the newest part: the viewed draw's, unless every part was carried.
    const age = ageOn(ctx.birthDate, [ast, alt, platelets].filter(i => i != null).map(i => i.date).sort().at(-1)!)
    const value = ast && alt && platelets && age != null ? fib4(age, ast.value, alt.value, platelets.value) : null
    const band = value != null && age != null ? fib4Band(value, age) : null
    out.push(value != null && band && ast && alt && platelets
      ? {
          key: 'fib4',
          label: 'FIB-4',
          value: fmt(value),
          unit: '',
          carriedFrom: oldestCarried(ast, alt, platelets),
          inputs: `age ${age} × AST ${ast.value}${dated(ast)} / (platelets ${platelets.value}${dated(platelets)} × √ALT ${alt.value}${dated(alt)})`,
          reading: band === 'low' ? 'under 1.3 — advanced fibrosis unlikely; the liver baseline an oral anabolic wants' : band === 'high' ? 'over 2.67 — advanced fibrosis likely; imaging before any oral anabolic' : 'indeterminate (1.3–2.67) — not a clean baseline; elastography settles it',
          tone: band === 'low' ? 'ok' : band === 'high' ? 'danger' : 'warn'
        }
      : { key: 'fib4', label: 'FIB-4', value: null, unit: '', inputs: '', reading: '', tone: 'muted', missing: age == null ? 'needs the date of birth on the profile' : `needs AST, ALT and platelets ${ctx.carry ? `within ${CALC_CARRY_DAYS.ast} days of this draw` : 'on one draw'} (missing ${[['AST', ast], ['ALT', alt], ['platelets', platelets]].filter(([, i]) => i == null).map(([name]) => name).join(', ')})` })
  }

  // eGFR from cystatin C
  const cystatin = input('cystatin_c')
  if (cystatin) {
    const age = ageOn(ctx.birthDate, cystatin.date)
    const value = age != null ? egfrCystatin(cystatin.value, age, ctx.female) : null
    // The creatinine figure to set it against is the one from the same blood.
    const creatinineEgfr = draws.find(d => d.date === cystatin.date)?.markers.egfr ?? (cystatin.carried ? null : draw.markers.egfr)
    out.push(value != null
      ? {
          key: 'egfr_cystatin',
          label: 'eGFR (cystatin C)',
          value: fmt(value),
          unit: 'mL/min/1.73m²',
          carriedFrom: oldestCarried(cystatin),
          inputs: `cystatin C ${cystatin.value} mg/L${dated(cystatin)}, age ${age}, CKD-EPI 2012${creatinineEgfr != null ? ` · creatinine eGFR read ${creatinineEgfr}` : ''}`,
          reading: value >= 90 ? 'normal filtration — a creatinine eGFR below this is muscle and creatine, not kidney' : value >= 60 ? 'mildly reduced (60–89)' : 'under 60 — chronic kidney disease range if sustained',
          tone: value >= 90 ? 'ok' : value >= 60 ? 'warn' : 'danger'
        }
      : { key: 'egfr_cystatin', label: 'eGFR (cystatin C)', value: null, unit: 'mL/min/1.73m²', inputs: '', reading: '', tone: 'muted', missing: 'needs the date of birth on the profile' })
  }

  return out
}
