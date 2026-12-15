// Fact lines the digests were missing (audit #44 item 82): the home page's readiness cue, the
// night's bedtime against the nights before it, and the weekly scorecard's rows. All three are
// already on the dashboard, computed from the record — and the recap printed beside them was
// written without them, so it could call a day "a good one to push" under a cue that said easy,
// or count seven "workouts" under a table that said three sessions. These are those figures as
// the plain lines the prompt hands the model; like every other number on the sheet they are
// computed here and narrated there. Pure; tests/digestCues.test.mjs.
//
// Relative imports carry an explicit .ts: tests load this under Node's native type stripping.
import type { Readiness } from './readiness.ts'
import { bedtimeMinutes, bedtimeStats, type ScoreRow } from './weeklyScorecard.ts'

const weekday = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).replace(',', '')

/** "23:42" for minutes after noon (bedtimeMinutes' scale). */
export function bedtimeClock(afterNoon: number): string {
  const m = ((Math.round(afterNoon) + 12 * 60) % (24 * 60) + 24 * 60) % (24 * 60)
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** Under this many minutes either way a bedtime is "about the usual". */
export const BEDTIME_SAME_MIN = 10

/**
 * The night that ended on the day, against the nights before it: "Bedtime: 23:42 — 32 min later
 * than the average of the 6 nights before it on file (23:10, varying ±35 min)". With fewer than
 * three earlier nights only the clock; '' when the night's start cannot be read.
 */
export function bedtimeDayFact(stamp: string | null | undefined, prior: ReadonlyArray<string | null | undefined>): string {
  const night = bedtimeMinutes(stamp)
  if (night == null) return ''
  const head = `Bedtime (when the night's sleep began): ${bedtimeClock(night)}`
  const usual = bedtimeStats(prior)
  if (!usual) return head
  const diff = Math.round(night - usual.mean)
  const against = `the average of the ${usual.n} nights before it on file (${bedtimeClock(usual.mean)}, varying ±${Math.round(usual.sd)} min)`
  return `${head} — ${Math.abs(diff) < BEDTIME_SAME_MIN ? 'about the same as' : `${Math.abs(diff)} min ${diff > 0 ? 'later' : 'earlier'} than`} ${against}`
}

const CUE_SOURCE = 'the home page\'s call, from HRV against its 28-day baseline and the last 7 days\' strain against the last 28'

/** "Readiness cue for the day (…): easy day — HRV 44 ms is 2.9 SD under your 28-day 50; 7-day strain …" */
export function readinessDayFact(r: Readiness): string {
  return `Readiness cue for the day (${CUE_SOURCE}): ${r.headline}${r.reasons.length ? ` — ${r.reasons.join('; ')}` : ''}`
}

/**
 * The week's cues, one per day that had enough history for one: "Readiness cue by day (…): easy
 * day on 2 (Tue Nov 10, Thu Nov 12); steady day on 1 (Wed Nov 11); good to train on 4." The days
 * that called for holding back are named; the rest are counted. '' when no day had a cue.
 */
export function readinessWeekFact(days: ReadonlyArray<{ date: string, cue: Readiness | null }>): string {
  const called = days.filter((d): d is { date: string, cue: Readiness } => d.cue != null)
  if (!called.length) return ''
  const parts: string[] = []
  for (const headline of ['easy day', 'steady day', 'good to train', 'room to push']) {
    const hits = called.filter(d => d.cue.headline === headline)
    if (!hits.length) continue
    const named = headline === 'easy day' || headline === 'steady day' ? ` (${hits.map(d => weekday(d.date)).join(', ')})` : ''
    parts.push(`${headline} on ${hits.length}${named}`)
  }
  const silent = days.length - called.length
  return `Readiness cue by day (${CUE_SOURCE}): ${parts.join('; ')}${silent ? `; no cue on ${silent} (not enough history)` : ''}`
}

/** What the model is told the block is, above its rows. */
export const SCORECARD_FACT_HEAD = 'Scorecard — the table the dashboard prints above this summary, computed from the record (label: figure — what it is read against):'

/** The scorecard's rows as fact lines, in the table's order: "- Training: 3 sessions — 180 min across 3 days · 2 walks, commutes or the like not counted". */
export function scorecardFactLines(rows: readonly ScoreRow[]): string[] {
  return rows.map(r => `- ${r.label}: ${r.value}${r.detail ? ` — ${r.detail}` : ''}`)
}
