// The DEXA rescan clock (audit #44 item 68): the next scan is the last one plus the owner's own
// interval. The interval is a setting (the profile's `dexa_rescan_weeks`, set on /labs/dexa),
// never a figure in code — how often to scan is the owner's call, and unset means no clock at
// all: nothing on the page, nothing on the calendar feed. Pure; tests/rescan.test.mjs.
//
// Relative imports carry an explicit .ts: tests load this under Node's native type stripping.
import { diffDays, shiftDays } from './dates.ts'

export const RESCAN_KEY = 'dexa_rescan_weeks'
/** The bounds the profile field holds a saved interval to. */
export const RESCAN_MIN_WEEKS = 2
export const RESCAN_MAX_WEEKS = 104

/** The stored interval as whole weeks, or null when unset or not a usable figure. */
export function parseRescanWeeks(value: string | number | null | undefined): number | null {
  if (value == null || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n)) return null
  const weeks = Math.round(n)
  return weeks >= RESCAN_MIN_WEEKS && weeks <= RESCAN_MAX_WEEKS ? weeks : null
}

export interface RescanDue {
  /** The last scan on file. */
  last: string
  weeks: number
  /** The day the next scan is due. */
  due: string
  /** Signed days from today to that day; negative once it has passed. */
  inDays: number
}

/** When the next scan is due, or null with no scan on file or no interval set. */
export function rescanDue(last: string | null | undefined, weeks: number | null | undefined, today: string): RescanDue | null {
  if (!last || !weeks) return null
  const due = shiftDays(last, weeks * 7)
  return { last, weeks, due, inDays: diffDays(today, due) }
}

/** The clock in words: "next scan due Dec 20 (in 17 d) · every 13 wk". `fmt` prints a date. */
export function rescanText(r: RescanDue, fmt: (date: string) => string): string {
  const when = r.inDays < 0
    ? `next scan ${-r.inDays} d overdue (due ${fmt(r.due)})`
    : r.inDays === 0 ? 'next scan due today' : `next scan due ${fmt(r.due)} (in ${r.inDays} d)`
  return `${when} · every ${r.weeks} wk`
}
