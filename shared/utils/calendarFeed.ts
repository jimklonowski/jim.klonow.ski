// The calendar feed (audit #43 item 58): every dated thing the site expects of its owner, as
// all-day events a phone's calendar can subscribe to — planned draws with the evening-before
// alarm and their prep days, cycle checkpoint windows, the isotretinoin course's dated rungs,
// booster due dates and the CBC six weeks after a phlebotomy — and (audit #44 item 68) the marker
// goals' by-dates, the first day a goal's marker reads cleanly again, and the next DEXA scan on
// the owner's own interval. Titles are deliberately generic
// ("Lab draw", "Cycle checkpoint", "Booster due", "Course: …"): a subscribed calendar syncs on
// to whatever services the phone shares calendars with, so no compound or vaccine name goes in
// a SUMMARY — the detail lives in the DESCRIPTION. UIDs are stable per thing, so a re-sync
// updates an event instead of duplicating it. Pure: the route loads, this derives and renders.
//
// Relative imports carry an explicit .ts: tests load this under Node's native type stripping.
import {
  ISOTRETINOIN, RECHECK_WINDOW_DAYS, baselineDrawDate, cleanReadFrom, courseDoses, courseLadder, courseRetests, courseStats,
  doseSteps, hasCourseMarkers, isotretinoinCycle, plannedMgPerDay, recheckDraw, requiredLabs
} from './accutane.ts'
import { checkpointStates, cycleEnd, cycleStatusOn, isTentative, type Cycle } from './cycles.ts'
import { shiftDays } from './dates.ts'
import { goalDeadline, goalsInPlay, type EvidenceFor } from './goalDraws.ts'
import { PHLEBOTOMY_RETEST_DAYS, type Phlebotomy } from './hematocrit.ts'
import { cleanReadOn, goalLabel, goalVerdict, goalsForCycle, type GoalDraw, type MarkerGoal } from './markerGoals.ts'
import { drawLabel, isOpen, plannedDrawStates, prepReminders, purposeLines, type PlannedDraw } from './plannedDraws.ts'
import { rescanDue } from './rescan.ts'
import { RETEST_RULES, cadenceText, markersDue } from './retest.ts'
import { vaccineCoverage, type Vaccination } from './vaccines.ts'

/** One all-day event. `end` is exclusive, iCalendar's convention; omitted means one day. */
export interface CalendarEvent {
  uid: string
  start: string
  end?: string
  summary: string
  description?: string
  /** A display alarm: an RFC 5545 duration relative to the start ("-PT4H" = 20:00 the evening
   * before, "PT9H" = 09:00 that morning) and the text it shows. */
  alarm?: { trigger: string, text: string }
}

/** A lab draw as the feed reads it: blood draws only (echo-only rows already removed). */
export interface CalendarLabDraw {
  date: string
  markers: Record<string, number | null | undefined>
}

/** A journal row as the feed reads it: the weigh-in and the dose log the course needs. */
export interface CalendarJournalRow {
  date: string
  weight_lbs?: number | null
  peptides?: ReadonlyArray<{ compound: string, dose: number | null | undefined, unit?: string | null }> | null
}

export interface CalendarInputs {
  plans: readonly PlannedDraw[]
  labs: readonly CalendarLabDraw[]
  cycles: readonly Cycle[]
  vaccinations: readonly Vaccination[]
  phlebotomies: readonly Phlebotomy[]
  journal: readonly CalendarJournalRow[]
  /** Markers the owner is not tracking (the profile's `retest_untracked`): no retest event. */
  untracked?: ReadonlySet<string>
  /**
   * The marker goals and what a verdict on one is read against (item 68): the goals, the blood
   * draws as the verdicts read them (notes and derived markers folded in), the evidence per
   * marker, and how a goal is worded (the route passes the marker's label and unit).
   */
  goals?: {
    list: readonly MarkerGoal[]
    draws: readonly GoalDraw[]
    evidenceFor: EvidenceFor
    label?: (goal: MarkerGoal) => string
  }
  /** The last DEXA scan on file and the owner's rescan interval (the profile's `dexa_rescan_weeks`). */
  scan?: { last: string | null, weeks: number | null }
}

/** The evening-before alarm for a draw (20:00 on an all-day event's eve) and the morning alarm
 * for everything else (09:00 that day). */
export const DRAW_EVE_ALARM = '-PT4H'
export const MORNING_ALARM = 'PT9H'
/** A goal's by-date is no day to act on — the draw that decides it has to be back by then — so
 * its alarm leads it: 09:00 two weeks before. A lead for a reminder, not a clinical interval. */
export const GOAL_LEAD_DAYS = 14
export const GOAL_LEAD_ALARM = `-P${GOAL_LEAD_DAYS - 1}DT15H`

const byStart = (a: CalendarEvent, b: CalendarEvent) => a.start.localeCompare(b.start) || a.summary.localeCompare(b.summary)

/**
 * Every event the record calls for as of `today`. Past events are left out except a planned
 * draw past its date with no results (still pending, so still on the calendar).
 */
export function calendarEvents(inputs: CalendarInputs, today: string, uidDomain: string): CalendarEvent[] {
  const uid = (kind: string, key: string | number) => `${kind}-${key}@${uidDomain}`
  const out: CalendarEvent[] = []
  const labDates = inputs.labs.map(d => d.date)

  // --- planned draws and their prep days ---
  const states = plannedDrawStates([...inputs.plans], labDates, today)
  for (const s of states) {
    if (s.status === 'done' || s.status === 'missed') continue
    const { plan } = s
    const dayOf = prepReminders(plan, today).filter(r => r.from === plan.date).map(r => r.text)
    const lines = [drawLabel(plan), ...purposeLines(plan), ...dayOf]
    out.push({
      uid: uid('draw', plan.id),
      start: plan.date,
      summary: s.status === 'overdue' ? 'Lab draw (no results yet)' : 'Lab draw',
      description: lines.join('\n'),
      alarm: s.status === 'overdue'
        ? undefined
        : { trigger: DRAW_EVE_ALARM, text: plan.fasting ? 'Lab draw tomorrow: fast from 20:00, water only; no hard training' : 'Lab draw tomorrow: no hard training' }
    })
    // The days before: one event per prep day still ahead, the day's reminders folded together.
    const ahead = prepReminders(plan, today).filter(r => r.from < plan.date && r.from >= today)
    const byDay = new Map<string, typeof ahead>()
    for (const r of ahead) byDay.set(r.from, [...(byDay.get(r.from) ?? []), r])
    for (const [date, rs] of byDay) {
      out.push({
        uid: uid('draw-prep', `${plan.id}-${date}`),
        start: date,
        summary: `Draw prep: ${rs.map(r => r.short).join(' · ')}`,
        description: rs.map(r => r.text).join('\n'),
        alarm: { trigger: MORNING_ALARM, text: `Draw prep starts today: ${rs.map(r => r.short).join(', ')}` }
      })
    }
  }

  // --- marker goals: by-dates and first clean reads (audit #44 item 68) ---
  // Only goals still waiting: a met goal asks nothing of the calendar. Readings stay out of the
  // text, as everywhere in the feed — the goal's own wording (marker and target) is the detail.
  // The rules are the verdict's own (cleanReadOn, asked from today), so the days here are the
  // ones /labs and the planned-draw form name (item 67).
  const cycleGoalLines = new Map<number, string[]>()
  if (inputs.goals?.list.length) {
    const { list, draws, evidenceFor } = inputs.goals
    const label = inputs.goals.label ?? ((g: MarkerGoal) => goalLabel(g))
    const inPlay = goalsInPlay(list, inputs.cycles, today)
    const unmet = inPlay.filter(g => goalVerdict(g, draws, today, evidenceFor(g.marker)).status !== 'met')
    const read = (marker: string, date: string) => cleanReadOn(marker, date, evidenceFor(marker), today)
    // The soonest open plan dated on a day the marker reads cleanly. A plan does not say which
    // markers its panel reads, so any draw on a clean day is taken for the one (as on /labs).
    const openDates = states.filter(isOpen).map(s => s.plan.date).sort()
    const bookedFor = (marker: string) => openDates.find(d => read(marker, d).from === d) ?? null

    // The first clean day, one event per marker (several goals can wait on one marker). Nothing
    // once a draw is booked on a clean day — that draw's own event stands in — and nothing
    // while no day can be named (a medication with no end date on file).
    for (const marker of [...new Set(unmet.map(g => g.marker))]) {
      const first = read(marker, today)
      if (!first.from || first.from <= today || bookedFor(marker)) continue
      const goals = unmet.filter(g => g.marker === marker)
      const late = goals.map(g => goalDeadline(g, inputs.cycles, today)).find(d => d != null && first.from! > d.last)
      const lines = [
        ...goals.map(label),
        `A draw before this day decides nothing: ${first.causes.join('; ')}`,
        ...(late ? [late.what === 'goal' ? `That is after the goal's ${late.date} date` : `That is not before ${late.name} starts on ${late.date}`] : [])
      ]
      out.push({
        uid: uid('goal-clean', marker),
        start: first.from,
        summary: 'Goal: first clean read',
        description: lines.join('\n'),
        alarm: { trigger: MORNING_ALARM, text: 'A goal can be read cleanly from today: book the draw' }
      })
    }

    // A goal's own by-date, with where its deciding draw stands. The alarm leads the date by
    // two weeks and is dropped once a draw that can decide it is booked in time.
    for (const g of unmet) {
      if (!g.by_date || g.by_date < today) continue
      const first = read(g.marker, today)
      const booked = bookedFor(g.marker)
      const inTime = booked != null && booked <= g.by_date
      const decidable = !first.blockedBy && first.from != null && first.from <= g.by_date
      const state = inTime
        ? `Draw booked ${booked}`
        : booked
          ? `Draw booked ${booked}: after this date`
          : first.blockedBy
            ? `No clean read while ${first.blockedBy} is on the protocol`
            : first.from && first.from > g.by_date
              ? `First clean read ${first.from}: after this date`
              : first.from && first.from > today
                ? `Not met yet; first clean read ${first.from}, no draw booked for it`
                : 'Not met yet; no draw is booked that would decide it'
      out.push({
        uid: uid('goal-due', g.id),
        start: g.by_date,
        summary: 'Goal deadline',
        description: `${label(g)}\n${state}`,
        alarm: inTime
          ? undefined
          : { trigger: GOAL_LEAD_ALARM, text: decidable ? 'A goal date is two weeks out: book the draw that decides it' : 'A goal date is two weeks out: no draw can decide it by then' }
      })
    }

    // The goals a cycle's start waits on (its own and the standing ones), for its start event.
    for (const c of inputs.cycles) {
      if (c.id == null || !inPlay.some(g => g.cycle_id === c.id)) continue
      const all = goalsForCycle(inPlay, c.id)
      const waiting = all.filter(g => unmet.includes(g))
      cycleGoalLines.set(c.id, waiting.length
        ? [`Goals: ${all.length - waiting.length} of ${all.length} met. Not met yet:`, ...waiting.map(g => `- ${label(g)}`)]
        : [`Goals: all ${all.length} met`])
    }
  }

  // --- cycles: start, end and checkpoint windows (never a tentative plan's) ---
  for (const c of inputs.cycles) {
    if (isTentative(c) || c.id == null) continue
    const status = cycleStatusOn(c, today)
    if (status === 'done') continue
    const isCourse = c.compounds.some(i => i.compound === ISOTRETINOIN)
    // The course's own rungs date its start and end below; other cycles get a start and an end.
    if (!isCourse) {
      if (c.start_date >= today) out.push({ uid: uid('cycle-start', c.id), start: c.start_date, summary: 'Cycle starts', description: [c.name, ...(cycleGoalLines.get(c.id) ?? [])].join('\n'), alarm: { trigger: MORNING_ALARM, text: 'Cycle starts today' } })
      const end = cycleEnd(c)
      if (end >= today) out.push({ uid: uid('cycle-end', c.id), start: end, summary: 'Cycle ends', description: c.name })
    }
    for (const cp of checkpointStates(c, labDates, today)) {
      if (cp.state !== 'upcoming' && cp.state !== 'due') continue
      const from = cp.windowFrom < today ? today : cp.windowFrom
      out.push({
        uid: uid('cycle-cp', `${c.id}-${cp.key}`),
        start: from,
        end: shiftDays(cp.windowTo, 1),
        summary: `Cycle checkpoint: ${cp.label}`,
        description: `${c.name} — the window for the ${cp.label}`,
        alarm: { trigger: MORNING_ALARM, text: `Cycle checkpoint window opens: ${cp.label}` }
      })
    }
  }

  // --- the isotretinoin course's dated rungs ---
  const course = isotretinoinCycle(inputs.cycles, today)
  if (course && course.id != null) {
    const weight = [...inputs.journal].filter(e => e.weight_lbs != null).sort((a, b) => a.date.localeCompare(b.date)).at(-1)?.weight_lbs ?? null
    const stats = courseStats(course, courseDoses(inputs.journal), weight, today, plannedMgPerDay(course))
    const planStates = states.filter(s => s.plan.cycle_id === course.id || s.plan.cycle_id == null).map(s => ({ date: s.plan.date, status: s.status }))
    const recheck = recheckDraw(inputs.labs, planStates, course.start_date)
    // The labs after the first recheck (item 65), as the course page builds them.
    const clean = cleanReadFrom(stats.end)
    const required = requiredLabs(inputs.labs, planStates, stats.start, stats.end)
    const rungs = courseLadder(stats, today, baselineDrawDate(inputs.labs, course.start_date), recheck, {
      steps: doseSteps(course, courseDoses(inputs.journal)),
      required,
      cleanDrawDate: inputs.labs.filter(d => d.date >= clean && hasCourseMarkers(d)).map(d => d.date).sort()[0] ?? null
    })
    const SUMMARIES: Record<string, string> = {
      start: 'Course starts',
      lower: 'Course: lower target reached (projected)',
      upper: 'Course: upper target reached (projected)',
      end: 'Course: last capsule (planned)',
      // Unbooked only: once a draw is planned for them, that draw's own event stands in.
      required: 'Course: labs required before the next script',
      donation: 'Course: blood donation OK again',
      clean: 'Course: lipids and liver readable again',
      procedures: 'Course: wax and laser OK again'
    }
    for (const r of rungs) {
      if (r.tier !== 'course' || r.state === 'done' || r.state === 'missed' || !r.date) continue
      if (r.key === 'required' && required.plan) continue
      // The required labs past their day with nothing booked are still owed: dated today and
      // marked, as an overdue retest is. Every other rung behind us is simply behind us.
      const owed = r.key === 'required' && r.date < today
      if (r.date < today && !owed) continue
      const summary = owed ? 'Course: required labs overdue' : r.key.startsWith('step-') ? 'Course: dose change (planned)' : SUMMARIES[r.key]
      // The recheck is a planned draw's event when one is booked; unbooked, its window is below.
      if (!summary) continue
      out.push({ uid: uid('course', `${course.id}-${r.key}`), start: owed ? today : r.date, summary, description: `${r.label}: ${r.detail}`, alarm: { trigger: MORNING_ALARM, text: summary } })
    }
    if (!recheck) {
      const from = shiftDays(course.start_date, RECHECK_WINDOW_DAYS.from)
      const to = shiftDays(course.start_date, RECHECK_WINDOW_DAYS.to)
      if (to >= today) {
        out.push({
          uid: uid('course', `${course.id}-recheck-window`),
          start: from < today ? today : from,
          end: shiftDays(to, 1),
          summary: 'Course: first recheck window',
          description: 'Book lipids, liver, CBC and CK — the lipid and liver moves show by weeks 4–8',
          alarm: { trigger: MORNING_ALARM, text: 'Course recheck window opens: book the draw' }
        })
      }
    }
  }

  // --- boosters ---
  for (const v of vaccineCoverage([...inputs.vaccinations], today)) {
    if (!v.nextDue || v.nextDue < today) continue
    out.push({
      uid: uid('booster', v.family.replace(/[^a-z0-9]+/gi, '-').toLowerCase()),
      start: v.nextDue,
      summary: 'Booster due',
      description: `${v.label} — last dose ${v.lastDate}${v.intervalYears ? `, every ${v.intervalYears} years` : ''}`,
      alarm: { trigger: MORNING_ALARM, text: 'A booster is due' }
    })
  }

  // --- the CBC after a phlebotomy ---
  for (const p of inputs.phlebotomies) {
    const due = shiftDays(p.date, PHLEBOTOMY_RETEST_DAYS)
    if (due < today) continue
    // A CBC already on file after the visit is the retest; nothing left to book.
    if (inputs.labs.some(d => d.date > p.date && d.markers.hematocrit != null)) continue
    out.push({
      uid: uid('phleb-retest', p.id),
      start: due,
      summary: 'CBC retest',
      description: `${PHLEBOTOMY_RETEST_DAYS / 7} weeks after the ${p.date} phlebotomy — hematocrit, hemoglobin, ferritin`,
      alarm: { trigger: MORNING_ALARM, text: 'CBC retest due: six weeks since the phlebotomy' }
    })
  }

  // --- markers past their retest cadence with no draw booked (item 66) ---
  // One event per marker (a stable UID per key, so a re-sync moves it rather than doubling it),
  // dated the due day or today once overdue. A booked draw near the due date covers it, so the
  // draw's own event stands in. The marker's key, not its reading, names the event: a calendar
  // syncs on to whatever the phone shares.
  // While a course runs, the markers it moves take its dates (courseRetests) — and those are on
  // the calendar already as the course's own events above, so they are not repeated per marker.
  const overrides = courseRetests(inputs.cycles, inputs.labs, states.map(s => ({ date: s.plan.date, status: s.status })), today)
  for (const d of markersDue(inputs.labs, inputs.plans, today, RETEST_RULES, undefined, { overrides, untracked: inputs.untracked })) {
    if (d.planned || d.reason) continue
    const rule = RETEST_RULES[d.key]!
    out.push({
      uid: uid('retest', d.key),
      start: d.due < today ? today : d.due,
      summary: d.inDays < 0 ? 'Lab retest overdue' : 'Lab retest due',
      description: `${d.key.replace(/_/g, ' ')} — last drawn ${d.last.date}, ${cadenceText(rule, d.flagged)}${d.inDays < 0 ? `, due ${d.due}` : ''}`,
      alarm: { trigger: MORNING_ALARM, text: d.inDays < 0 ? 'A lab retest is overdue: book the draw' : 'A lab retest is due: book the draw' }
    })
  }

  // --- the next DEXA scan, on the owner's interval (item 68) ---
  // No interval set, or no scan on file: no clock. Past due it is dated today and marked, like
  // an overdue draw, without an alarm — one that re-fires every morning is noise.
  const scan = rescanDue(inputs.scan?.last, inputs.scan?.weeks, today)
  if (scan) {
    const over = scan.inDays < 0
    out.push({
      uid: uid('scan', 'dexa'),
      start: over ? today : scan.due,
      summary: over ? 'DEXA scan overdue' : 'DEXA scan due',
      description: `Last scan ${scan.last}, every ${scan.weeks} weeks${over ? `, due ${scan.due}` : ''}`,
      alarm: over ? undefined : { trigger: MORNING_ALARM, text: 'DEXA scan due: book it' }
    })
  }

  return out.sort(byStart)
}

// --- rendering ---

const CRLF = '\r\n'
const encoder = new TextEncoder()

/** RFC 5545 text: backslash, semicolon and comma escaped, newlines as \n. */
export function escapeIcsText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
}

/** A content line folded at 75 octets, continuations led by one space (RFC 5545 §3.1). */
export function foldIcsLine(line: string): string {
  const parts: string[] = []
  let current = ''
  let bytes = 0
  for (const ch of line) {
    const size = encoder.encode(ch).length
    const limit = parts.length ? 74 : 75
    if (bytes + size > limit) {
      parts.push(current)
      current = ''
      bytes = 0
    }
    current += ch
    bytes += size
  }
  parts.push(current)
  return parts.map((p, i) => (i ? ` ${p}` : p)).join(CRLF)
}

const dateValue = (iso: string) => iso.replace(/-/g, '')
const stampValue = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')

export interface RenderOptions {
  /** The calendar's display name (X-WR-CALNAME). */
  name: string
  /** DTSTAMP for every event: when the feed was rendered. */
  now: Date
  /** How often a client should re-fetch, hours. */
  refreshHours?: number
}

/** The feed as an iCalendar document: all-day, non-blocking events with their alarms. */
export function renderIcs(events: readonly CalendarEvent[], { name, now, refreshHours = 6 }: RenderOptions): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//jim.klonow.ski//calendar feed//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(name)}`,
    `REFRESH-INTERVAL;VALUE=DURATION:PT${refreshHours}H`,
    `X-PUBLISHED-TTL:PT${refreshHours}H`
  ]
  const stamp = stampValue(now)
  for (const e of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.uid}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${dateValue(e.start)}`,
      `DTEND;VALUE=DATE:${dateValue(e.end ?? shiftDays(e.start, 1))}`,
      `SUMMARY:${escapeIcsText(e.summary)}`
    )
    if (e.description) lines.push(`DESCRIPTION:${escapeIcsText(e.description)}`)
    // A reminder, not an appointment: it must not show the day as busy.
    lines.push('TRANSP:TRANSPARENT')
    if (e.alarm) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `TRIGGER:${e.alarm.trigger}`, `DESCRIPTION:${escapeIcsText(e.alarm.text)}`, 'END:VALARM')
    }
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.map(foldIcsLine).join(CRLF) + CRLF
}
