// What the trends page remembers (audit #44 item 75): the range, the 7-day average, the protocol
// notes and the chosen health metrics. They lived in useState alone, so every reload — and every
// cold start of the installed app — put the page back on 90 days and the default six tiles.
//
// Kept in a cookie, like the display settings (app/composables/useTheme.ts) and for the same
// reasons: the server renders the picker as it was left, with no flash of the defaults; a demo
// visitor gets it too; and nothing follows the owner from one device to another — a phone and a
// desk want different ranges.
//
// Its path is "/", not "/journal" where it is read. Scoped to /journal it was lost on the most
// common way in: after an in-app navigation from the home page, `document.cookie` in Chrome did
// not include it although the address was already /journal, so the journal opened on the
// defaults until a reload (measured, production build). A few dozen bytes on each request is
// the price.
//
// Only what was actually chosen is stored: a setting never touched follows the default, so a
// later change of default (a new metric in the starting set) reaches everyone who did not pick.
//
// `?range=30d` on the URL shows that range for the visit and changes nothing kept — a bookmark
// to the long view must not become the everyday one.

/** Range options for the trends picker; 0 days means "all history". */
export const TREND_RANGES = [
  { label: '30d', days: 30 },
  { label: '60d', days: 60 },
  { label: '90d', days: 90 },
  { label: 'all', days: 0 }
] as const

export const DEFAULT_TREND_DAYS = 90

export const TREND_PREFS_COOKIE = 'trends'
export const TREND_PREFS_PATH = '/'
const YEAR_SECONDS = 60 * 60 * 24 * 365

/** The kept choices; a key that is absent was never chosen and follows the default. */
export interface TrendPrefs {
  days?: number
  smooth?: boolean
  notes?: boolean
  /** The health tiles shown, in no particular order (the page draws them in its own). */
  metrics?: string[]
}

const isRangeDays = (v: unknown): v is number => typeof v === 'number' && TREND_RANGES.some(r => r.days === v)
const isFlag = (v: unknown): v is 0 | 1 | boolean => v === 0 || v === 1 || v === true || v === false

/**
 * The cookie's value read back: `{ d, s, n, m }`. Anything it does not recognise is dropped, one
 * key at a time — a range that is no longer offered, a metric the catalogue no longer has, a
 * value of the wrong kind — so an old or hand-edited cookie can cost a choice but never break
 * the page. `knownMetrics` is the catalogue's key list.
 */
export function parseTrendPrefs(raw: unknown, knownMetrics: readonly string[]): TrendPrefs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const r = raw as Record<string, unknown>
  const out: TrendPrefs = {}
  if (isRangeDays(r.d)) out.days = r.d
  if (isFlag(r.s)) out.smooth = !!r.s
  if (isFlag(r.n)) out.notes = !!r.n
  if (Array.isArray(r.m)) {
    const known = new Set(knownMetrics)
    const metrics = [...new Set(r.m.filter((k): k is string => typeof k === 'string' && known.has(k)))]
    // "No tiles" is a choice only when it was stored as one: a list that empties because every
    // metric in it has since left the catalogue goes back to the starting set, not a bare page.
    if (metrics.length || !r.m.length) out.metrics = metrics
  }
  return out
}

/** The choices as the cookie holds them: short keys, flags as 0/1, nothing that was not chosen. */
export function storedTrendPrefs(prefs: TrendPrefs): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (prefs.days != null) out.d = prefs.days
  if (prefs.smooth != null) out.s = prefs.smooth ? 1 : 0
  if (prefs.notes != null) out.n = prefs.notes ? 1 : 0
  if (prefs.metrics) out.m = [...prefs.metrics]
  return out
}

/** The `document.cookie` assignment that keeps the choices for a year. */
export function trendPrefsCookie(prefs: TrendPrefs): string {
  return `${TREND_PREFS_COOKIE}=${encodeURIComponent(JSON.stringify(storedTrendPrefs(prefs)))}; Path=${TREND_PREFS_PATH}; Max-Age=${YEAR_SECONDS}; SameSite=Lax`
}

/** "30d" / "all" for a range's days; the default's label for a number that is no range. */
export function trendRangeLabel(days: number): string {
  return (TREND_RANGES.find(r => r.days === days) ?? TREND_RANGES.find(r => r.days === DEFAULT_TREND_DAYS)!).label
}

/**
 * The range a `?range=` value asks for, in days (0 = all), or null when it names none: "30d",
 * "60d", "90d", "all" in any case, or the bare number of days. A repeated parameter is read by
 * its first value.
 */
export function trendRangeFromQuery(value: unknown): number | null {
  const first = Array.isArray(value) ? value[0] : value
  if (typeof first !== 'string') return null
  const v = first.trim().toLowerCase()
  if (!v) return null
  const hit = TREND_RANGES.find(r => r.label === v || (r.days > 0 && String(r.days) === v))
  return hit ? hit.days : null
}
