// What the clinical summary (/labs/report) prints beyond its first version (audit #44 item 66):
// the isotretinoin course block, the dose history, logged adherence, a fixed line of key
// hormones, the marker goals' verdicts, the "drawn on <compound>" caveat, and which of the
// page's sections each reader gets (`?for=derm|trt`). Pure and deterministic — every line is
// arithmetic over the record, none of it written by a model — so tests/clinicalReport.test.mjs
// can hold the wording.

import type { JournalEntry } from '~/data/journal'
import { BIOMARKERS, getStatus } from '~/data/biomarkers'
import { computeAdherence } from '~/utils/adherence'
import { formatDate } from '~/utils/format'
import {
  COURSE_TARGET_MG_PER_KG, ISOTRETINOIN, REQUIRED_LABS_DAY, cleanReadFrom, courseDoses, courseLabs, courseStats, doseSteps,
  isotretinoinCycle, plannedMgPerDay, requiredLabs
} from '#shared/utils/accutane'
import { BASELINE_LOOKBACK_DAYS, cycleProgress, cycleStatusOn, type Cycle } from '#shared/utils/cycles'
import { shiftDays, weekStartOf } from '#shared/utils/dates'
import { estradiolKeyOn, isEstradiolKey } from '#shared/utils/estradiol'
import type { Phlebotomy, TransitionalWindow } from '#shared/utils/hematocrit'
import { caveatCompoundOn, caveatHorizon, isCensored, type CaveatSpan, type MarkerCaveat } from '#shared/utils/labNotes'
import { readingOn, readingRangeText, readingValueText } from '#shared/utils/labReadings'
import { STATUS_WORD, goalLabel, goalVerdict, type GoalDraw, type GoalStatus, type MarkerGoal } from '#shared/utils/markerGoals'
import { fmtMarkerValue } from '#shared/utils/markerValue'
import type { PlannedDrawStatus } from '#shared/utils/plannedDraws'
import { cadenceOf, predecessorOf, successorOf, type ProtocolRule, type StandingCompound } from '#shared/utils/protocolRules'

// --- who the page is for ---

export type ReportAudience = 'all' | 'derm' | 'trt'
export type ReportSection = 'course' | 'protocol' | 'changes' | 'adherence' | 'hormones' | 'flagged' | 'calcs' | 'hct' | 'goals' | 'vitals' | 'next' | 'vaccines'

export const REPORT_AUDIENCES: ReadonlyArray<{ value: ReportAudience, label: string, title: string }> = [
  { value: 'all', label: 'ALL', title: '' },
  { value: 'derm', label: 'DERM', title: 'for dermatology' },
  { value: 'trt', label: 'TRT', title: 'for hormone therapy' }
]

/**
 * The sections each reader gets, in the order they print. Everything, by default. The
 * dermatologist's page leads with the course and keeps what bears on it: the whole medication
 * list (what else is taken is the first thing a prescriber asks), the out-of-range markers, the
 * liver arithmetic, weight and blood pressure, the next draw. The hormone clinic's page is the
 * schedule, how it changed and how it was kept, the hormones, the hematocrit campaign and the
 * goals — with the course after them, since it is why the lipids and liver read as they do.
 */
export const REPORT_SECTIONS: Record<ReportAudience, readonly ReportSection[]> = {
  all: ['protocol', 'changes', 'adherence', 'course', 'hormones', 'flagged', 'calcs', 'hct', 'goals', 'vitals', 'next', 'vaccines'],
  derm: ['course', 'protocol', 'flagged', 'calcs', 'vitals', 'next'],
  trt: ['protocol', 'changes', 'adherence', 'hormones', 'flagged', 'calcs', 'hct', 'goals', 'course', 'vitals', 'next']
}

/** `?for=` as a reader; anything else is the whole page. */
export function reportAudience(query: unknown): ReportAudience {
  return query === 'derm' || query === 'trt' ? query : 'all'
}

/** "Nov 7", or "Jul 31, 2027" once the day leaves the page's own year. */
function day(date: string, asOf: string): string {
  return formatDate(date, date.slice(0, 4) === asOf.slice(0, 4) ? 'monthDay' : 'short')
}

const num = (v: number) => v.toLocaleString('en-US')

// --- the dose history ---

/** How far back a change still earns its compound a line. */
export const DOSE_HISTORY_DAYS = 180

export interface DoseHistoryLine {
  compound: string
  /** "100 mg Mon+Thu → 75 mg (Aug 24)". */
  text: string
  /** The newest change on the line. */
  latest: string
}

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]

/**
 * One line per compound whose dose or cadence changed, started or stopped in the `days` before
 * `asOf`: what it was before the window, then each change with its date. A cadence change is two
 * rows handing over (protocolRules.ts) and reads as one compound changing; a standing medication
 * is a daily row. Changes dated after `asOf` are not on the page — it is the record as of a day.
 */
export function doseHistory(rules: readonly ProtocolRule[], standing: readonly StandingCompound[], asOf: string, days = DOSE_HISTORY_DAYS): DoseHistoryLine[] {
  const all: ProtocolRule[] = [
    ...rules,
    ...standing.map(s => ({ compound: s.compound, doseLabel: s.label, weekdays: EVERY_DAY, from: s.from, to: s.to }))
  ]
  const since = shiftDays(asOf, -days)
  const out: DoseHistoryLine[] = []
  for (const head of all.filter(r => !predecessorOf(r, all))) {
    // Every point of the chain, oldest first, with the dose and cadence in force after it.
    const points: Array<{ date: string, kind: 'start' | 'change' | 'stop', label: string, cadence: string, saysCadence: boolean }> = []
    const seen = new Set<ProtocolRule>()
    let last: ProtocolRule | null = null
    for (let rule: ProtocolRule | null = head; rule && !seen.has(rule); rule = successorOf(rule, all)) {
      seen.add(rule)
      const cadence = cadenceOf(rule.weekdays)
      const steps = rule.doses?.length ? rule.doses : [{ from: rule.from, label: rule.doseLabel }]
      for (const [i, step] of steps.entries()) {
        const before = points.at(-1)
        if (!before) {
          points.push({ date: rule.from, kind: 'start', label: step.label, cadence, saysCadence: true })
          continue
        }
        // A handover that changes nothing (a standing rule split around a cycle at the same dose)
        // is not a change.
        if (before.label === step.label && before.cadence === cadence) continue
        points.push({ date: i === 0 ? rule.from : step.from, kind: 'change', label: step.label, cadence, saysCadence: before.cadence !== cadence })
      }
      last = rule
    }
    if (last?.to) points.push({ date: shiftDays(last.to, 1), kind: 'stop', label: '', cadence: '', saysCadence: false })

    const shown = points.filter(p => p.date <= asOf)
    const recent = shown.filter(p => p.date > since)
    if (!recent.length) continue
    const before = shown.filter(p => p.date <= since).at(-1)
    const parts = recent.map((p) => {
      const what = p.kind === 'stop' ? 'stopped' : `${p.kind === 'start' ? 'started ' : ''}${p.label}${p.saysCadence ? ` ${p.cadence}` : ''}`
      return `${what} (${day(p.date, asOf)})`
    })
    out.push({
      compound: head.compound,
      text: [...(before ? [`${before.label} ${before.cadence}`] : []), ...parts].join(' → '),
      latest: recent.at(-1)!.date
    })
  }
  return out.sort((a, b) => b.latest.localeCompare(a.latest) || a.compound.localeCompare(b.compound))
}

// --- adherence ---

/** The window the adherence figures cover: whole weeks, ending with the running one. */
export const ADHERENCE_WEEKS = 13

export interface AdherenceLine {
  id: string
  compound: string
  /** "75 mg Mon+Thu — 25 of 26 scheduled doses logged (96 %)". */
  text: string
  pct: number
}

/** The first day of the adherence window as of a date. */
export function adherenceFrom(asOf: string, weeks = ADHERENCE_WEEKS): string {
  return shiftDays(weekStartOf(asOf), -7 * (weeks - 1))
}

/**
 * Logged against scheduled, per compound on the schedule today, over the last `weeks` weeks —
 * the hub's own scoring (computeAdherence): a dose day counts wherever it fell in its week, a
 * week cannot score over its plan, and today is not a miss while it can still be dosed. A
 * compound with nothing scheduled inside the window has no line. Standing medications are not
 * logged, so they have none either.
 */
export function adherenceLines(entries: JournalEntry[], rules: ProtocolRule[], asOf: string, weeks = ADHERENCE_WEEKS): AdherenceLine[] {
  return computeAdherence(entries, asOf, weeks, rules).flatMap((row) => {
    const expected = row.weeks.reduce((s, w) => s + w.expected, 0)
    const hit = row.weeks.reduce((s, w) => s + Math.min(w.actual, w.expected), 0)
    if (!expected) return []
    const cadence = row.cadence === 'DAILY' ? 'daily' : row.cadence.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase())
    const pct = Math.round((hit / expected) * 100)
    return [{ id: row.id, compound: row.compound, text: `${row.doseLabel} ${cadence} — ${hit} of ${expected} scheduled doses logged (${pct} %)`, pct }]
  })
}

// --- the key hormones ---

/** Always these, in this order, whatever is or is not out of range. `estradiol` is the pair:
 * the LC/MS/MS reading when the draw has one, else the immunoassay (shared/utils/estradiol.ts). */
export const KEY_HORMONES = ['testosterone_total', 'testosterone_free', 'estradiol', 'shbg', 'lh', 'fsh', 'prolactin', 'psa'] as const

export interface HormoneCell {
  /** The slot (one of KEY_HORMONES). */
  slot: string
  label: string
  /** The newest reading on file, or null when the marker was never drawn. */
  reading: { value: string, unit: string, date: string, status: 'high' | 'low' | null, censored: boolean, on: string | null } | null
}

type CaveatInput = { caveats: Record<string, MarkerCaveat>, spans: CaveatSpan[] }

/** Each key hormone's newest reading — however old, with its date — against the catalogue's range. */
export function keyHormones(draws: readonly GoalDraw[], { caveats, spans }: CaveatInput): HormoneCell[] {
  const newestFirst = [...draws].sort((a, b) => b.date.localeCompare(a.date))
  return KEY_HORMONES.map((slot) => {
    const draw = isEstradiolKey(slot)
      ? newestFirst.find(d => estradiolKeyOn(d) != null)
      : newestFirst.find(d => d.markers[slot] != null && Number.isFinite(d.markers[slot]))
    const key = draw && isEstradiolKey(slot) ? estradiolKeyOn(draw)! : slot
    const meta = BIOMARKERS[key]
    const label = meta?.label ?? key
    if (!draw || !meta) return { slot, label, reading: null }
    const value = draw.markers[key] as number
    const censored = isCensored(draw, key)
    const status = censored ? null : getStatus(value, meta)
    return {
      slot,
      label,
      reading: {
        value: readingValueText(fmtMarkerValue(value), readingOn(draw, key)),
        unit: meta.unit,
        date: draw.date,
        status: status === 'high' || status === 'low' ? status : null,
        censored,
        on: caveatCompoundOn(caveats, key, draw.date, spans)
      }
    }
  })
}

/** "drawn on Isotretinoin" when a compound on the schedule that day is known to move the marker. */
export function caveatNote(caveats: Record<string, MarkerCaveat>, key: string, date: string, spans: CaveatSpan[]): string {
  const compound = caveatCompoundOn(caveats, key, date, spans)
  return compound ? `drawn on ${compound}` : ''
}

// --- the marker goals ---

export interface GoalRow {
  id: number
  /** "Hematocrit under 50 % by 2027-03-01". */
  label: string
  /** "gates <cycle>" or "standing". */
  gates: string
  status: GoalStatus
  word: string
  reason: string
}

const STATUS_ORDER: GoalStatus[] = ['not-met', 'too-early', 'confounded', 'insufficient', 'met']

/**
 * The verdict on every goal still in play as of a date — a standing one, or one gating a cycle
 * that is not over — judged exactly as the cycle dossier judges it (goalVerdict over the same
 * caveats, turnover windows and phlebotomy log). The ones not met lead. The owner's own note on
 * a goal is not printed.
 */
export function goalReport(
  goals: readonly MarkerGoal[],
  cycles: readonly Cycle[],
  draws: readonly GoalDraw[],
  asOf: string,
  evidence: CaveatInput & { windows: readonly TransitionalWindow[], phlebotomies: readonly Phlebotomy[] }
): GoalRow[] {
  const rows: GoalRow[] = []
  for (const goal of goals) {
    if (goal.stated > asOf) continue
    const cycle = goal.cycle_id == null ? null : cycles.find(c => c.id === goal.cycle_id)
    if (goal.cycle_id != null && (!cycle || cycleStatusOn(cycle, asOf) === 'done')) continue
    const v = goalVerdict(goal, draws, asOf, {
      confoundedBy: d => caveatCompoundOn(evidence.caveats, goal.marker, d, evidence.spans),
      confoundedUntil: d => caveatHorizon(evidence.caveats, goal.marker, d, evidence.spans),
      windows: evidence.windows,
      phlebotomies: evidence.phlebotomies
    })
    rows.push({ id: goal.id, label: goalLabel(goal, BIOMARKERS[goal.marker]), gates: cycle ? `gates ${cycle.name}` : 'standing', status: v.status, word: STATUS_WORD[v.status], reason: v.reason })
  }
  return rows.sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status))
}

// --- the isotretinoin course ---

export interface CourseLabRow {
  key: string
  label: string
  unit: string
  /** "72 (Oct 17)" or "—". */
  baseline: string
  latest: string
  /** "+48", "−6", or "—" without both readings. */
  change: string
  /** The catalogue's range the latest reading is judged on. */
  ref: string
  status: 'high' | 'low' | null
}

export interface CourseReport {
  name: string
  status: 'upcoming' | 'active' | 'done'
  /** The block's sentences, in order. */
  lines: string[]
  /** The course's dose over time for the dose-history section, from the log. */
  doseLine: DoseHistoryLine | null
  /** "Blood donation deferred until …", for a page that does not print the hematocrit section. */
  deferral: string
  labs: CourseLabRow[]
  labsNote: string
}

interface CourseInput {
  cycles: readonly Cycle[]
  /** Days on or before `asOf`: the capsules and the weigh-ins. */
  journal: ReadonlyArray<Pick<JournalEntry, 'date' | 'weight_lbs' | 'peptides'>>
  draws: ReadonlyArray<{ date: string, markers: Record<string, number | null | undefined> }>
  /** The planned draws with their standing (plannedDrawStates). */
  plans: ReadonlyArray<{ date: string, status: PlannedDrawStatus }>
  asOf: string
}

/**
 * The course as a prescriber reads it: where it stands, the dose and how it changed, the
 * cumulative dose against the targets, the labs they require, and each marker the drug moves
 * before and on the course. Null when no course has dates, and once a finished one has cleared
 * (the day lipids and liver read clean again) — after that it is history, and the dose history
 * and the draw ledger carry it.
 */
export function courseReport({ cycles, journal, draws, plans, asOf }: CourseInput): CourseReport | null {
  const course = isotretinoinCycle([...cycles], asOf)
  if (!course) return null
  const doses = courseDoses(journal).filter(d => d.date <= asOf)
  const weighIn = [...journal].filter(e => e.weight_lbs != null && e.date <= asOf).sort((a, b) => a.date.localeCompare(b.date)).at(-1) ?? null
  const planned = plannedMgPerDay(course)
  const s = courseStats(course, doses, weighIn?.weight_lbs ?? null, asOf, planned)
  const clean = cleanReadFrom(s.end)
  if (s.status === 'done' && asOf >= clean) return null
  const d = (date: string) => day(date, asOf)
  const p = cycleProgress(course, asOf)
  const lines: string[] = []

  if (s.status === 'upcoming') {
    lines.push(`Planned: starts ${d(s.start)}, ${p.totalWeeks} weeks${planned ? ` at ${planned} mg/day` : ''}, through ${d(s.end)}.`)
  }
  else if (s.status === 'done') {
    lines.push(`Ended ${d(s.end)} after ${p.totalDays} days (started ${d(s.start)}). Lipid and liver readings are read as on the drug through ${d(shiftDays(clean, -1))}.`)
  }
  else {
    lines.push(`Day ${p.day} of ${p.totalDays} (week ${p.week} of ${p.totalWeeks}); started ${d(s.start)}, planned through ${d(s.end)}.`)
  }

  // The dose: as last logged, how it got there (the log's own steps), and what the plan holds next.
  const steps = doseSteps(course, doses)
  const logged = steps.filter(x => !x.planned)
  const ahead = steps.filter(x => x.planned && x.date > asOf)
  const firstMg = logged[0]?.fromMg ?? doses[0]?.mg ?? null
  let doseLine: DoseHistoryLine | null = null
  if (s.status !== 'upcoming') {
    if (firstMg == null || s.currentMgPerDay == null || !s.lastDoseDate) {
      lines.push(`No dose logged${planned ? `; ${planned} mg/day planned` : ''}.`)
    }
    else {
      const history = [`${firstMg} mg/day from ${d(s.start)}`, ...logged.map(x => `${x.toMg} mg/day from ${d(x.date)}`)]
      const next = ahead.map(x => `; ${x.toMg} mg/day planned from ${d(x.date)}`).join('')
      // Today is not a missed day while it can still be dosed: count through the last day that is over.
      const through = s.status === 'active' && s.lastDoseDate < asOf ? shiftDays(asOf, -1) : (asOf < s.end ? asOf : s.end)
      const span = Math.max(s.daysElapsed - (through < asOf && s.status === 'active' ? 1 : 0), s.dosedDays)
      lines.push(`Dose: ${s.currentMgPerDay} mg/day as last logged (${d(s.lastDoseDate)})${logged.length ? ` — ${history.join(', ')}` : ''}${next}. Logged on ${s.dosedDays} of ${span} days through ${d(through)}.`)
      doseLine = {
        compound: ISOTRETINOIN,
        text: [`started ${firstMg} mg/day (${d(s.start)})`, ...logged.map(x => `${x.toMg} mg/day (${d(x.date)})`)].join(' → '),
        latest: logged.at(-1)?.date ?? s.start
      }
    }

    // Cumulative dose against the prescriber's targets, on the body weight last logged.
    const target = `${COURSE_TARGET_MG_PER_KG.lower}–${COURSE_TARGET_MG_PER_KG.upper} mg/kg`
    if (s.kg != null && s.lowerMg != null && s.upperMg != null && weighIn) {
      lines.push(`Cumulative ${num(s.cumulativeMg)} mg = ${s.mgPerKg} mg/kg at ${s.kg} kg (${weighIn.weight_lbs} lb, weighed ${d(weighIn.date)}); target ${target} = ${num(s.lowerMg)}–${num(s.upperMg)} mg.`)
      const reach = (name: string, mg: number, date: string | null) => s.cumulativeMg >= mg
        ? `the ${name} target was reached${date ? ` ${d(date)}` : ''}`
        : date ? `the ${name} target is reached ${d(date)}` : ''
      const reached = [reach('lower', s.lowerMg, s.reachLower), reach('upper', s.upperMg, s.reachUpper)].filter(Boolean)
      if (reached.length && s.status === 'active') {
        const projecting = s.cumulativeMg < s.upperMg
        lines.push(`${projecting ? `At ${s.paceMgPerDay} mg/day (the mean of the last ${s.paceWindowDays} days), ` : ''}${reached.join(' and ')}${projecting ? ' — a projection, moved by any change of dose' : ''}.`.replace(/^t/, 'T'))
      }
    }
    else {
      lines.push(`Cumulative ${num(s.cumulativeMg)} mg; no weight on the log, so mg/kg against the ${target} target is not computed.`)
    }
  }

  // The labs the prescriber requires before the next script (audit #44 item 65).
  if (s.status === 'active') {
    const r = requiredLabs(draws, plans, s.start, s.end)
    const state = r.drawDate
      ? `drawn ${d(r.drawDate)}`
      : r.plan
        ? `a draw is booked for ${d(r.plan.date)}`
        : `not booked${asOf > r.due ? ' — overdue' : ''}`
    lines.push(`Required labs (lipids and liver by day ${REQUIRED_LABS_DAY}, ${d(r.due)}): ${state}.`)
  }

  const rows = courseLabs(draws.filter(x => x.date <= asOf), s.start, s.end).filter(r => r.baseline || r.latest)
  const cell = (r: { date: string, value: number } | null) => (r ? `${fmtMarkerValue(r.value)} (${d(r.date)})` : '—')
  const labs: CourseLabRow[] = rows.map((r) => {
    const meta = BIOMARKERS[r.key]
    const status = r.latest && meta ? getStatus(r.latest.value, meta) : null
    return {
      key: r.key,
      label: meta?.label ?? r.key,
      unit: meta?.unit ?? '',
      baseline: cell(r.baseline),
      latest: cell(r.latest),
      change: r.delta == null ? '—' : `${r.delta > 0 ? '+' : r.delta < 0 ? '−' : ''}${fmtMarkerValue(Math.abs(r.delta))}`,
      ref: meta ? readingRangeText({ ref_low: meta.refMin, ref_high: meta.refMax }) : '',
      status: status === 'high' || status === 'low' ? status : null
    }
  })
  const onCourse = new Set(rows.flatMap(r => r.onCourse.map(x => x.date))).size
  const labsNote = `Baseline = the newest reading in the ${BASELINE_LOOKBACK_DAYS} days before the first dose${rows.some(r => r.baseline) ? '' : ' (none on file)'}; on course = the newest reading since, of ${onCourse} on-course draw${onCourse === 1 ? '' : 's'}.`

  return {
    name: course.name,
    status: s.status,
    lines,
    doseLine,
    deferral: s.status === 'upcoming' ? '' : `Blood donation deferred until ${d(shiftDays(clean, -1))}.`,
    labs,
    labsNote
  }
}
