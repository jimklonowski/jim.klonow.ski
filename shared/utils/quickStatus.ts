// The day in one line (audit #44 item 73): what `GET /api/quick/status` answers, for an iOS
// time-of-day automation to show as a notification — "Due: T 75 mg, HGH 2.5 IU · water 36/100 oz
// · protein 60/150 g · draw in 3 days". It stands in for web push (#43 item 76): the phone asks
// on its own schedule, and nothing has to be delivered.
//
// Every part is a reading the site already makes, said the way the site says it:
//   doses    the home page's DUE / LATER / USUAL chips (./dueDoses.ts) — what the schedule has
//            due now, what waits for its usual time later today, what is logged most days
//            without a rule;
//   water    the day's ounces (pours plus sports drinks) against the profile's goal;
//   protein  the day's grams from the meals' figures against the target; a meal with no figures
//            makes the grams a floor, marked "+";
//   draw     the next booked draw still waiting on results.
// A part with nothing to say is left out: no schedule, no target, nothing booked.
//
// Pure; tests/quickStatus.test.mjs. Relative imports carry an explicit .ts (Node's type stripping).
import { dueDoseLabel, type DueDose, type DuePlan } from './dueDoses.ts'
import { countdownLabel, type PlannedDrawStatus } from './plannedDraws.ts'
import { fmtOzValue } from './water.ts'

export interface QuickStatusInputs {
  plan: DuePlan
  water: { oz: number, goalOz: number }
  protein: {
    grams: number
    /** Null when the profile has no target and no scan to derive one from. */
    targetGrams: number | null
    /** Meals logged today whose figures are missing: the grams are a floor. */
    mealsWithoutFigures: number
  }
  /** The next booked draw still open; null when nothing is booked. */
  draw: { status: PlannedDrawStatus, inDays: number } | null
}

export interface QuickStatus {
  /** The whole line. */
  message: string
  /** The parts, in order, for a Shortcut that shows only some of them. */
  parts: { doses: string | null, water: string, protein: string, draw: string | null }
  /** What is due now, as the chips name it — empty means there is nothing to remind about. */
  due: string[]
  later: string[]
  usual: string[]
}

const laterLabel = (d: DueDose) => `${dueDoseLabel(d)}${d.usualTime ? ` ~${d.usualTime}` : ''}`

/** The dose part: "Due: T 75 mg, HGH 2.5 IU · later: Isotretinoin 40 mg ~17:05 · usual: Finasteride 1 mg". */
export function doseStatusText(plan: DuePlan): string | null {
  const now = plan.due.filter(d => d.now)
  const later = plan.due.filter(d => !d.now)
  const out: string[] = []
  if (now.length) out.push(`due: ${now.map(d => dueDoseLabel(d)).join(', ')}`)
  if (later.length) out.push(`later: ${later.map(laterLabel).join(', ')}`)
  // Everything the schedule asked for is on the day: say so, once — not when nothing was asked.
  if (!plan.due.length && !plan.noAmount.length && plan.logged.length) out.push('doses logged')
  if (plan.usual.length) out.push(`usual: ${plan.usual.map(d => dueDoseLabel(d)).join(', ')}`)
  if (plan.noAmount.length) out.push(`no amount on file: ${plan.noAmount.join(', ')}`)
  return out.length ? out.join(' · ') : null
}

/** "draw in 3 days" / "draw today" / "draw 2 days ago, no results yet". */
export function drawStatusText(draw: QuickStatusInputs['draw']): string | null {
  if (!draw) return null
  if (draw.status === 'overdue') return `draw ${countdownLabel(draw.inDays)}, no results yet`
  if (draw.status === 'upcoming' || draw.status === 'today') return `draw ${countdownLabel(draw.inDays)}`
  return null
}

export function quickStatus(i: QuickStatusInputs): QuickStatus {
  const grams = Math.round(i.protein.grams)
  const parts = {
    doses: doseStatusText(i.plan),
    water: `water ${fmtOzValue(i.water.oz)}/${fmtOzValue(i.water.goalOz)} oz`,
    protein: `protein ${grams}${i.protein.mealsWithoutFigures ? '+' : ''}${i.protein.targetGrams != null ? `/${i.protein.targetGrams}` : ''} g`,
    draw: drawStatusText(i.draw)
  }
  const line = [parts.doses, parts.water, parts.protein, parts.draw].filter(Boolean).join(' · ')
  return {
    message: line.charAt(0).toUpperCase() + line.slice(1),
    parts,
    due: i.plan.due.filter(d => d.now).map(d => dueDoseLabel(d)),
    later: i.plan.due.filter(d => !d.now).map(laterLabel),
    usual: i.plan.usual.map(d => dueDoseLabel(d))
  }
}
