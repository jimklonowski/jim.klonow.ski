// Marker goals and the draws that decide them (audit #44 item 67). A goal's verdict already says
// when its next clean read is (markerGoals.ts); nothing carried that to the place a draw is
// booked. A draw booked inside a turnover window, or mid-course for a marker the course moves,
// comes back as a reading that decides nothing — and worse, replaces the reading a verdict
// rested on. Two things here, both over the same rules the verdict uses (cleanReadOn):
//   - goalDrawLines: what a draw on a given date means for each goal still in play — the
//     planned-draw form's note, which warns when the date is too early;
//   - decidingDraws: per gated cycle, the first day every goal not yet met can be read cleanly —
//     the "book the deciding draw" preset on /labs.
// Pure; tests/goalDraws.test.mjs.
//
// Relative imports carry an explicit .ts: tests load this under Node's native type stripping.
import { cycleStatusOn, isTentative, type Cycle } from './cycles.ts'
import { shiftDays } from './dates.ts'
import { cleanReadOn, goalVerdict, goalsForCycle, type GoalDraw, type GoalEvidence, type GoalStatus, type GoalVerdict, type MarkerGoal } from './markerGoals.ts'
import { isOpen, plannedDrawStates, type PlannedDraw } from './plannedDraws.ts'

/** What a verdict on a marker is read against (useGoalEvidence builds it once for every marker). */
export type EvidenceFor = (marker: string) => GoalEvidence

/** The goals still in play on a day: stated by then, and standing or gating a cycle that is not over. */
export function goalsInPlay(goals: readonly MarkerGoal[], cycles: readonly Cycle[], asOf: string): MarkerGoal[] {
  return goals.filter((g) => {
    if (g.stated > asOf) return false
    if (g.cycle_id == null) return true
    const cycle = cycles.find(c => c.id === g.cycle_id)
    return !!cycle && cycleStatusOn(cycle, asOf) !== 'done'
  })
}

/** The last day a draw can land and still serve a goal. */
export interface GoalDeadline {
  /** The last day that is in time. */
  last: string
  /** What sets it: the goal's own by-date, or the first day of the cycle it gates. */
  what: 'goal' | 'cycle'
  /** The by-date, or the cycle's first day. */
  date: string
  /** The cycle's name, when the cycle sets it. */
  name?: string
}

function cycleDeadline(cycle: Cycle | null | undefined, today: string): GoalDeadline | null {
  // A tentative cycle has no first day to be late for; one under way is no longer waiting.
  if (!cycle || isTentative(cycle) || cycleStatusOn(cycle, today) !== 'upcoming') return null
  return { last: shiftDays(cycle.start_date, -1), what: 'cycle', date: cycle.start_date, name: cycle.name }
}

const earliest = (list: Array<GoalDeadline | null>) =>
  list.filter((d): d is GoalDeadline => d != null).sort((a, b) => a.last.localeCompare(b.last))[0] ?? null

/** A goal's deadline: its by-date, or the day before the cycle it gates starts — the earlier. */
export function goalDeadline(goal: MarkerGoal, cycles: readonly Cycle[], today: string): GoalDeadline | null {
  const own: GoalDeadline | null = goal.by_date ? { last: goal.by_date, what: 'goal', date: goal.by_date } : null
  const cycle = goal.cycle_id == null ? null : cycles.find(c => c.id === goal.cycle_id)
  return earliest([own, cycleDeadline(cycle, today)])
}

/** What a draw on one date means for one goal. */
export interface GoalDrawLine {
  goal: MarkerGoal
  /** The goal's verdict today. */
  status: GoalStatus
  /** Whether a reading of its marker on the date would be a clean one. */
  clean: boolean
  /** The first clean day after the date, when the date is not one and a day can be named. */
  cleanFrom: string | null
  /** A medication with no end date on file that moves the marker: no day can be named. */
  blockedBy: string | null
  /** What stands in the way on the date, in words. */
  causes: string[]
  /** The deadline the date is past, for a goal still waiting; null when in time. */
  late: GoalDeadline | null
}

/**
 * Every goal in play that a draw on `date` bears on: the ones not met yet (it either decides
 * them or is too early to), and a met one only when the date is too early — a reading that
 * decides nothing would take the place of the one its verdict rests on. Too-early lines lead.
 */
export function goalDrawLines(date: string, goals: readonly MarkerGoal[], cycles: readonly Cycle[], draws: readonly GoalDraw[], today: string, evidenceFor: EvidenceFor): GoalDrawLine[] {
  const lines: GoalDrawLine[] = []
  for (const goal of goalsInPlay(goals, cycles, today)) {
    const evidence = evidenceFor(goal.marker)
    const status = goalVerdict(goal, draws, today, evidence).status
    const read = cleanReadOn(goal.marker, date, evidence, today)
    const clean = read.from === date
    if (status === 'met' && clean) continue
    const deadline = status === 'met' ? null : goalDeadline(goal, cycles, today)
    lines.push({
      goal,
      status,
      clean,
      cleanFrom: clean ? null : read.from,
      blockedBy: read.blockedBy,
      causes: read.causes,
      late: deadline && date > deadline.last ? deadline : null
    })
  }
  return lines.sort((a, b) => Number(a.clean) - Number(b.clean) || a.goal.id - b.goal.id)
}

/** Whether the line is a warning (too early, or past what the goal waits for). */
export function goalDrawWarns(line: GoalDrawLine): boolean {
  return !line.clean || line.late != null
}

/** The line in words. `label` is the goal's (goalLabel); `fmt` prints a date. */
export function goalDrawText(line: GoalDrawLine, label: string, fmt: (date: string) => string): string {
  if (!line.clean) {
    const next = line.blockedBy
      ? `no clean read while ${line.blockedBy} is on the protocol`
      : line.cleanFrom ? `first clean read ${fmt(line.cleanFrom)}` : 'no clean day can be named'
    const met = line.status === 'met' ? ' It is MET now, and that reading would leave it undecided.' : ''
    return `${label} — too early: ${line.causes.join('; ')}. A reading that day decides nothing; ${next}.${met}`
  }
  if (line.late) {
    const past = line.late.what === 'goal' ? `after the goal's ${fmt(line.late.date)} date` : `not before ${line.late.name} starts on ${fmt(line.late.date)}`
    return `${label} — a clean read, but ${past}`
  }
  return `${label} — a clean read that day`
}

/** The latest first-clean day among the too-early lines that have one: the date that clears them all, or null. */
export function goalDrawCleanDate(lines: readonly GoalDrawLine[]): string | null {
  return lines.filter(l => !l.clean && l.cleanFrom).map(l => l.cleanFrom!).sort().at(-1) ?? null
}

/** The draw that settles a cycle's goals. */
export interface DecidingDraw {
  /** The cycle whose GO / NO-GO it settles; null for standing goals when no cycle is gated. */
  cycle: Cycle | null
  /** How many goals bear on it in all (met ones included). */
  total: number
  /** The goals not met yet that a draw can decide, each with today's verdict. */
  waiting: GoalVerdict[]
  /** The goals not met yet that no draw can decide: a medication with no end date moves the marker. */
  blocked: GoalVerdict[]
  /** The first day from today on which every waiting goal reads cleanly; null when none can be named. */
  date: string | null
  /** The earliest deadline among them: a by-date, or the day before the cycle starts. */
  deadline: GoalDeadline | null
  /** Whether the booked draw — or, with none, the first clean day — is past that deadline. */
  late: boolean
  /** The soonest open plan dated on a day every waiting goal reads cleanly. */
  planned: PlannedDraw | null
}

/** Stepping past whatever stands in any marker's way until one day is clean for all of them. */
function commonCleanDay(markers: readonly string[], from: string, evidenceFor: EvidenceFor): string | null {
  // Every later day is asked from `from` (today): see cleanReadOn.
  let day = from
  for (let pass = 0; pass < 24; pass++) {
    let next = day
    for (const marker of markers) {
      const read = cleanReadOn(marker, day, evidenceFor(marker), from)
      if (read.from == null) return null
      if (read.from > next) next = read.from
    }
    if (next === day) return day
    day = next
  }
  return null
}

/**
 * One entry per cycle that goals gate and that is not over — its own goals plus the standing
 * ones — or, when no cycle is gated, one entry for the standing goals. Only groups with a goal
 * not yet met: a cycle whose goals are all met has nothing left to draw for. GO needs every
 * goal met, so the deciding draw is the first day ALL the waiting ones read cleanly; a plan
 * counts as it when its date is such a day (an overdue plan still waiting on results too).
 */
export function decidingDraws(goals: readonly MarkerGoal[], cycles: readonly Cycle[], draws: readonly GoalDraw[], plans: readonly PlannedDraw[], today: string, evidenceFor: EvidenceFor): DecidingDraw[] {
  const inPlay = goalsInPlay(goals, cycles, today)
  const gated = cycles
    .filter(c => c.id != null && inPlay.some(g => g.cycle_id === c.id))
    .sort((a, b) => a.start_date.localeCompare(b.start_date))
  const groups: Array<{ cycle: Cycle | null, goals: MarkerGoal[] }> = gated.length
    ? gated.map(c => ({ cycle: c, goals: goalsForCycle(inPlay, c.id) }))
    : [{ cycle: null, goals: inPlay }]
  const drawDates = draws.filter(d => d.date <= today).map(d => d.date)
  const open = plannedDrawStates([...plans], drawDates, today).filter(isOpen).map(s => s.plan)

  const out: DecidingDraw[] = []
  for (const group of groups) {
    const unmet = group.goals
      .map(g => goalVerdict(g, draws, today, evidenceFor(g.marker)))
      .filter(v => v.status !== 'met')
    if (!unmet.length) continue
    const blocked = unmet.filter(v => v.blockedBy)
    const waiting = unmet.filter(v => !v.blockedBy)
    const markers = [...new Set(waiting.map(v => v.goal.marker))]
    const date = waiting.length ? commonCleanDay(markers, today, evidenceFor) : null
    const cleanOn = (day: string) => markers.every(m => cleanReadOn(m, day, evidenceFor(m), today).from === day)
    const planned = waiting.length ? open.filter(p => cleanOn(p.date)).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null : null
    const deadline = earliest([...unmet.map(v => goalDeadline(v.goal, cycles, today)), cycleDeadline(group.cycle, today)])
    const lands = planned?.date ?? date
    out.push({ cycle: group.cycle, total: group.goals.length, waiting, blocked, date, deadline, late: lands != null && deadline != null && lands > deadline.last, planned })
  }
  return out
}
