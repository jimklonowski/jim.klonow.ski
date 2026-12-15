// The retest clocks as AI-prompt context (audit #44 item 83): which watched markers are due for
// another reading, when, why then, and whether a booked draw covers them — the MARKERS DUE list
// under the next draw on /labs, read by the same function (shared/utils/retest.ts markersDue)
// with the same two things that set a clock aside: a course's own dates (accutane.ts
// courseRetests) and the owner's "not tracked" choice (the profile's `retest_untracked`). The
// /ask sheet had every reading but no clock, so "what's due?" was answered by guessing a cadence.
//
// Past the page's 30-day list the sheet also names each later marker's date — "when is my next
// PSA due?" is a fair question — but says nothing about a booking for those: a draw months ahead
// of a due date restarts the clock only if it happens to carry the marker.
import type { Cycle } from '#shared/utils/cycles'
import { courseRetests } from '#shared/utils/accutane'
import { OVERDUE_DAYS, plannedDrawStates, type PlannedDraw } from '#shared/utils/plannedDraws'
import { DUE_HORIZON_DAYS, RETEST_RULES, dueReason, markersDue, parseUntracked, type MarkerDue, type RetestDraw } from '#shared/utils/retest'
import { BIOMARKERS, isEchoOnly } from '../../app/data/biomarkers'

const labelOf = (key: string) => BIOMARKERS[key]?.label ?? key.replace(/_/g, ' ')

function when(d: MarkerDue): string {
  if (d.inDays < 0) return `overdue by ${-d.inDays} day${d.inDays === -1 ? '' : 's'}`
  if (d.inDays === 0) return 'due today'
  return `in ${d.inDays} day${d.inDays === 1 ? '' : 's'}`
}

function lastReading(d: MarkerDue): string {
  const unit = BIOMARKERS[d.key]?.unit
  return `last ${d.last.value}${unit ? ` ${unit}` : ''} on ${d.last.date}`
}

/**
 * The block, or '' when no ruled marker has a reading on file. `plans` and `cycles` are the
 * request's own (already loaded for the planned-draw and cycle blocks); `untracked` the profile's
 * `retest_untracked` as stored.
 */
export async function retestContext(db: D1Database, today: string, cycles: Cycle[] | Promise<Cycle[]>, plans: PlannedDraw[] | Promise<PlannedDraw[]>, untracked: string | null | undefined): Promise<string> {
  const [{ results }, cycleList, planList] = await Promise.all([
    db.prepare('SELECT date, markers, qualitative FROM labs_entries WHERE date <= ?1 ORDER BY date ASC').bind(today).all<{ date: string, markers: string | null, qualitative: string | null }>(),
    cycles,
    plans
  ])
  // Blood draws only: an echo-only row is a scan, fulfils no planned draw and starts no clock.
  const draws: RetestDraw[] = (results ?? [])
    .map(r => ({ date: r.date, markers: JSON.parse(r.markers || '{}') as Record<string, number | null>, qualitative: JSON.parse(r.qualitative || '[]') }))
    .filter(r => !isEchoOnly(r))
    .map(r => ({ date: r.date, markers: r.markers }))

  const skipped = parseUntracked(untracked)
  const states = plannedDrawStates([...planList], draws.map(d => d.date), today)
  const overrides = courseRetests(cycleList, draws, states.map(s => ({ date: s.plan.date, status: s.status })), today)
  // Every clock, not only the page's 30 days: the nearer ones are the page's list exactly (the
  // horizon only ever leaves entries out), the rest are named by date alone.
  const all = markersDue(draws, planList, today, RETEST_RULES, Number.POSITIVE_INFINITY, { overrides, untracked: skipped })
  const offList = [...skipped].map(labelOf)
  if (!all.length && !offList.length) return ''

  const due = all.filter(d => d.inDays <= DUE_HORIZON_DAYS)
  const later = all.filter(d => d.inDays > DUE_HORIZON_DAYS)
  const lines = [
    `Retest clocks (the MARKERS DUE list on /labs: each watched marker's next reading by the site's cadence, counted from its last reading; a reading past a marker's flag line runs a shorter clock, and while a course of a medication moves a marker the course's own date stands in for the cadence. A marker is listed as due from ${DUE_HORIZON_DAYS} days before its date. A draw booked no later than ${OVERDUE_DAYS} days after that date is taken to cover it — the site does not know which markers a booked draw will carry):`,
    due.length ? `Due within ${DUE_HORIZON_DAYS} days or overdue:` : `Nothing is due within ${DUE_HORIZON_DAYS} days.`,
    ...due.map(d => `- ${labelOf(d.key)} (${d.key}): due ${d.due}, ${when(d)} — ${lastReading(d)}, ${dueReason(d)}; ${d.planned ? `covered by the draw booked for ${d.planned.date}` : 'no booked draw covers it'}`)
  ]
  if (later.length) {
    lines.push('Later:', ...later.map(d => `- ${labelOf(d.key)} (${d.key}): due ${d.due}, ${when(d)} — ${lastReading(d)}, ${dueReason(d)}`))
  }
  if (offList.length) lines.push(`Not tracked, by the owner's choice (no clock, never listed as due): ${offList.join(', ')}.`)
  return lines.join('\n')
}
