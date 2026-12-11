// What the trends page remembers (audit #44 item 75): the cookie's shape, what survives a
// read of an old or hand-edited one, and what `?range=` accepts (shared/utils/trendPrefs.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  DEFAULT_TREND_DAYS, TREND_PREFS_COOKIE, TREND_PREFS_PATH, TREND_RANGES, parseTrendPrefs, storedTrendPrefs, trendPrefsCookie,
  trendRangeFromQuery, trendRangeLabel
} from '../shared/utils/trendPrefs.ts'
import { DEFAULT_TREND_METRICS, HEALTH_METRICS_META } from '../app/data/health-metrics.ts'

const KNOWN = ['steps', 'strain', 'vo2_max']

test('what was chosen goes into the cookie and comes back the same', () => {
  const chosen = { days: 30, smooth: true, notes: false, metrics: ['strain', 'steps'] }
  assert.deepEqual(storedTrendPrefs(chosen), { d: 30, s: 1, n: 0, m: ['strain', 'steps'] })
  assert.deepEqual(parseTrendPrefs(storedTrendPrefs(chosen), KNOWN), chosen)
  // "all" is 0 days and "no tiles" an empty list: both are choices, not absences.
  const bare = { days: 0, metrics: [] }
  assert.deepEqual(storedTrendPrefs(bare), { d: 0, m: [] })
  assert.deepEqual(parseTrendPrefs(storedTrendPrefs(bare), KNOWN), bare)
})

test('a setting never touched is not stored, so it follows the default', () => {
  assert.deepEqual(storedTrendPrefs({}), {})
  assert.deepEqual(storedTrendPrefs({ smooth: false }), { s: 0 }, 'turned off on purpose is a choice')
  assert.deepEqual(parseTrendPrefs({ s: 1 }, KNOWN), { smooth: true })
  assert.deepEqual(parseTrendPrefs({}, KNOWN), {})
})

test('an old or hand-edited cookie loses only the keys that make no sense', () => {
  for (const junk of [null, undefined, '', 'x', 7, [], ['d', 30]]) assert.deepEqual(parseTrendPrefs(junk, KNOWN), {})
  assert.deepEqual(parseTrendPrefs({ d: 45, s: 1 }, KNOWN), { smooth: true }, 'a range the picker does not offer')
  assert.deepEqual(parseTrendPrefs({ d: '30', s: 'yes', n: 2, m: 'steps' }, KNOWN), {}, 'wrong kinds')
  assert.deepEqual(parseTrendPrefs({ d: 60, m: ['steps', 'retired_metric', 5, null, 'steps', 'strain'] }, KNOWN), { days: 60, metrics: ['steps', 'strain'] }, 'a metric the catalogue no longer has is dropped, a repeat folded')
  assert.deepEqual(parseTrendPrefs({ s: true, n: false }, KNOWN), { smooth: true, notes: false }, 'booleans are read as well as 0/1')
  assert.deepEqual(parseTrendPrefs({ m: ['__proto__', 'constructor'], d: 30 }, KNOWN), { days: 30 }, 'a list left with nothing known goes back to the starting tiles')
  assert.deepEqual(parseTrendPrefs({ m: [] }, KNOWN), { metrics: [] }, 'while "no tiles", stored as such, stays')
})

test('the cookie is site-wide, kept a year, and reads back through a cookie parser', () => {
  const line = trendPrefsCookie({ days: 30, metrics: ['vo2_max', 'strain'] })
  const [pair, ...attrs] = line.split('; ')
  assert.deepEqual(attrs, [`Path=${TREND_PREFS_PATH}`, 'Max-Age=31536000', 'SameSite=Lax'])
  // Site-wide on purpose: under /journal the browser did not hand it back after an in-app
  // navigation from the home page (see the note in trendPrefs.ts).
  assert.equal(TREND_PREFS_PATH, '/')
  const [name, value] = pair.split('=')
  assert.equal(name, TREND_PREFS_COOKIE)
  assert.doesNotMatch(value, /[\s",;\\]/, 'nothing a cookie value may not hold')
  assert.deepEqual(parseTrendPrefs(JSON.parse(decodeURIComponent(value)), KNOWN), { days: 30, metrics: ['vo2_max', 'strain'] })
  // Every metric chosen at once still fits a cookie with room to spare.
  const all = trendPrefsCookie({ days: 0, smooth: true, notes: false, metrics: Object.keys(HEALTH_METRICS_META) })
  assert.ok(all.length < 2000, `the fullest cookie is ${all.length} characters`)
})

test('?range= takes the picker\'s labels or a bare number of days, and nothing else', () => {
  assert.deepEqual(['30d', '60d', '90d', 'all'].map(trendRangeFromQuery), [30, 60, 90, 0])
  assert.deepEqual(['30', ' 60D ', 'ALL', 'All'].map(trendRangeFromQuery), [30, 60, 0, 0])
  for (const no of ['', '0', '45d', '7d', '30days', 'forever', undefined, null, 30, {}, []]) assert.equal(trendRangeFromQuery(no), null, JSON.stringify(no) ?? 'undefined')
  assert.equal(trendRangeFromQuery(['60d', '30d']), 60, 'a repeated parameter is read by its first value')
  assert.equal(trendRangeFromQuery([null, '30d']), null)
})

test('every range has a label, and the labels round-trip through the URL', () => {
  for (const r of TREND_RANGES) {
    assert.equal(trendRangeLabel(r.days), r.label)
    assert.equal(trendRangeFromQuery(r.label), r.days)
  }
  assert.equal(trendRangeLabel(45), trendRangeLabel(DEFAULT_TREND_DAYS), 'a number that is no range reads as the default')
  assert.ok(TREND_RANGES.some(r => r.days === DEFAULT_TREND_DAYS))
})

test('the starting tiles are metrics the catalogue has, and the page keeps no second copy of the state', () => {
  for (const key of DEFAULT_TREND_METRICS) assert.ok(HEALTH_METRICS_META[key], `${key} is in the catalogue`)
  assert.equal(new Set(DEFAULT_TREND_METRICS).size, DEFAULT_TREND_METRICS.length)
  // The choices live in ONE shared state object (useTrendRange): a page-level useState beside it
  // would be a choice that is shown and never kept — what the page had before.
  const page = readFileSync(new URL('../app/pages/journal/trends.vue', import.meta.url), 'utf8')
  assert.doesNotMatch(page, /useState[^\n]*journal-health-metrics/)
  assert.match(page, /metrics: selectedHealthKeys \} = useTrendRange\(\)/)
  const composable = readFileSync(new URL('../app/composables/useTrendRange.ts', import.meta.url), 'utf8')
  assert.equal([...composable.matchAll(/useState</g)].length, 1, 'one state object holds every kept choice')
})
