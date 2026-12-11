import {
  DEFAULT_TREND_DAYS, TREND_PREFS_COOKIE, TREND_PREFS_PATH, parseTrendPrefs, trendPrefsCookie, trendRangeFromQuery, trendRangeLabel,
  type TrendPrefs
} from '#shared/utils/trendPrefs'
import { DEFAULT_TREND_METRICS, HEALTH_METRICS_META } from '~/data/health-metrics'

// One range + smoothing state governing every chart on /journal/trends, per the handoff
// ("one range picker for everything"), and the health tiles chosen there.
//
// The choices are KEPT (audit #44 item 75, shared/utils/trendPrefs.ts): a cookie seeds the
// state — on the server too, so the picker renders as it was left — and each
// change writes it back. The state itself is one useState object of what was chosen, shared by
// every caller (the header's picker, each tile's expanded view, the hub's card), so two of them
// can never write over each other from a stale copy.
export function useTrendRange() {
  // Read once, by whichever caller comes first; after that the state is the truth. Later callers
  // never touch the cookie (there is one of these per tile on the page).
  const kept = useState<TrendPrefs>('journal-trend-prefs', () =>
    parseTrendPrefs(useCookie<unknown>(TREND_PREFS_COOKIE, { path: TREND_PREFS_PATH, default: () => null }).value, Object.keys(HEALTH_METRICS_META))
  )
  /** A choice made: into the shared state and, in the browser, the cookie. */
  function keep(patch: TrendPrefs) {
    kept.value = { ...kept.value, ...patch }
    if (import.meta.client) document.cookie = trendPrefsCookie(kept.value)
  }

  // `?range=30d` shows that range while it is in the URL and keeps nothing: a link to the long
  // view is not a change of habit. A pick made on such a page IS a choice — it is kept, and the
  // URL follows it so the picker and the address never disagree (and a reload shows the pick).
  const route = useRoute()
  const router = useRouter()
  const fromUrl = computed(() => trendRangeFromQuery(route.query.range))
  const days = computed<number>({
    get: () => fromUrl.value ?? kept.value.days ?? DEFAULT_TREND_DAYS,
    set(value) {
      keep({ days: value })
      if (fromUrl.value != null && fromUrl.value !== value) {
        void router.replace({ query: { ...route.query, range: trendRangeLabel(value) }, hash: route.hash })
      }
    }
  })
  const smooth = computed<boolean>({ get: () => kept.value.smooth ?? false, set: value => keep({ smooth: value }) })
  /** Protocol context (dose changes, events, cycles) drawn on the trend charts. */
  const notes = computed<boolean>({ get: () => kept.value.notes ?? true, set: value => keep({ notes: value }) })
  /** The health tiles shown on the trends page. */
  const metrics = computed<string[]>({ get: () => kept.value.metrics ?? DEFAULT_TREND_METRICS, set: value => keep({ metrics: value }) })

  /**
   * Inclusive lower bound as YYYY-MM-DD, or null when showing all history: the first of the
   * `days` days ending today (windowStart — "30d" is thirty days with today the last of them).
   * Home-timezone arithmetic (shared/utils/time.ts): the runtime-local version put the SSR
   * boundary a day later than the client's every evening, so the charts changed shape on
   * hydration. Anchored on useToday(), so the window moves at midnight instead of when the
   * picker next changes.
   */
  const today = useToday()
  const cutoff = computed(() => days.value ? windowStart(today.value, days.value) : null)

  function inRange<T extends { date: string }>(rows: T[]): T[] {
    const from = cutoff.value
    return from ? rows.filter(r => r.date >= from) : rows
  }

  /**
   * Trailing 7-day mean over the given numeric fields. Averages the last 7 *readings*
   * rather than 7 calendar days, which matches how the old journal page smoothed and keeps
   * gaps from collapsing the window.
   */
  function smoothRows<T extends Record<string, unknown>>(rows: T[], fields: string[], window = 7): T[] {
    if (!smooth.value) return rows
    return rows.map((row, i) => {
      const slice = rows.slice(Math.max(0, i - window + 1), i + 1)
      const out = { ...row }
      for (const field of fields) {
        const vals = slice.map(r => r[field]).filter((v): v is number => typeof v === 'number')
        if (vals.length) {
          const mean = vals.reduce((a, b) => a + b, 0) / vals.length
          ;(out as Record<string, unknown>)[field] = Math.round(mean * 10) / 10
        }
      }
      return out
    })
  }

  return { days, smooth, notes, metrics, cutoff, inRange, smoothRows }
}
