// Repeat without the keyboard (audit #44 item 74): which drinks and which meals are worth one tap.
//
// Both lists are read off the journal itself and both are short on purpose. The windows and the
// counts below were picked by replaying two months of the owner's log against each candidate
// rule ("had the chips been there, was the thing logged next one of them?"), not by taste:
//
//  - drinks: four chips from the last 14 days, ranked by how often each was logged around THIS
//    time of day. The morning's sports drink and the evening's are different drinks, and a plain
//    count kept offering the afternoon's soda at 5 am. With the quick-add's own drink left out
//    (it has its button) the chips and that button together covered three taps in four; the
//    button alone, one in eight.
//  - meals: three chips per main meal from the last 21 days. Habits move — the all-time top
//    three covered a tenth of recent dinners, the last three weeks' a third — so the window is
//    short, and a meal needs two loggings in it: one lunch out is not a habit. Snacks get two
//    chips, on the snack row of the current part of the day only.
//
// Spellings: a drink is keyed by name and size without case or spacing, a meal by mealKey (the
// same key its figures are cached under), and each chip shows the spelling used most in the
// window — so a chip logs a text the log already holds, never a new variant.
//
// Relative imports carry an explicit .ts: tests load this under Node's native type stripping.
import { shiftDays } from './dates.ts'
import { drinkKey, type DrinkLike } from './drinks.ts'
import { mealKey } from './mealKey.ts'
import { MEAL_SLOTS, isSnackSlot, type MealSlot } from './nutrition.ts'

// --- drinks ---

/** How far back a drink still counts as a recent one. */
export const RECENT_DRINK_DAYS = 14
export const RECENT_DRINK_CHIPS = 4
/** "Around this time of day": within this many minutes either side of the clock. */
export const DRINK_NEAR_MINUTES = 180

export interface RecentDrink {
  /** Name and size without case or spacing — see repeatDrinkKey. */
  key: string
  /** The spelling logged most often in the window. */
  drink: string
  size: string | null
  /** Times logged in the window. */
  count: number
  /** Of those, the ones within DRINK_NEAR_MINUTES of the time asked about. */
  near: number
  /** Date and time of the latest one ("2026-12-02 19:20"). */
  last: string
}

/** One drink in one container: "gatorade|12oz bottle". A can and a bottle of it are two chips. */
export function repeatDrinkKey(drink: string | null | undefined, size: string | null | undefined): string {
  return `${drinkKey(drink)}|${drinkKey(size)}`
}

const CLOCK = /^(\d{2}):(\d{2})/
function minutesOf(time: string | null | undefined): number | null {
  const m = CLOCK.exec(time ?? '')
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}
/** Minutes between two times of day the short way round: 23:30 and 00:30 are an hour apart. */
function clockGap(a: number, b: number): number {
  const d = Math.abs(a - b)
  return Math.min(d, 1440 - d)
}

/** The most-used spelling in a tally of them; a tie goes to the one seen last. */
function topSpelling<T>(spellings: Map<string, { n: number, last: string, value: T }>): T {
  let best: { n: number, last: string, value: T } | null = null
  for (const s of spellings.values()) {
    if (!best || s.n > best.n || (s.n === best.n && s.last > best.last)) best = s
  }
  return best!.value
}

/**
 * The named drinks of the RECENT_DRINK_DAYS before the day asked about and of that day, ranked
 * for a tap at `time`: logged around this time of day first, then most often, then most recently.
 * `exclude` leaves one drink out — the quick-add's, which has its own button. Entries dated
 * after `date` are not read, so a back-dated look ranks as that day would have.
 */
export function recentDrinks(
  entries: ReadonlyArray<{ date: string, sodas?: readonly DrinkLike[] | null }>,
  opts: { date: string, time: string, exclude?: { drink?: string | null, size?: string | null } | null, days?: number, limit?: number }
): RecentDrink[] {
  const from = shiftDays(opts.date, -(opts.days ?? RECENT_DRINK_DAYS))
  const now = minutesOf(opts.time)
  const skip = opts.exclude?.drink?.trim() ? repeatDrinkKey(opts.exclude.drink, opts.exclude.size) : null
  const byKey = new Map<string, { count: number, near: number, last: string, spellings: Map<string, { n: number, last: string, value: { drink: string, size: string | null } }> }>()
  for (const e of entries) {
    if (e.date < from || e.date > opts.date) continue
    for (const s of e.sodas ?? []) {
      const drink = s.drink?.trim()
      if (!drink) continue
      const size = s.size?.trim() || null
      const key = repeatDrinkKey(drink, size)
      if (key === skip) continue
      const at = `${e.date} ${s.time ?? ''}`
      const cur = byKey.get(key) ?? { count: 0, near: 0, last: '', spellings: new Map() }
      cur.count++
      const t = minutesOf(s.time)
      if (now != null && t != null && clockGap(now, t) <= DRINK_NEAR_MINUTES) cur.near++
      if (at > cur.last) cur.last = at
      const spelt = `${drink}\u0000${size ?? ''}`
      const sp = cur.spellings.get(spelt) ?? { n: 0, last: '', value: { drink, size } }
      sp.n++
      if (at > sp.last) sp.last = at
      cur.spellings.set(spelt, sp)
      byKey.set(key, cur)
    }
  }
  return [...byKey.entries()]
    .map(([key, v]) => ({ key, ...topSpelling(v.spellings), count: v.count, near: v.near, last: v.last.trim() }))
    .sort((a, b) => b.near - a.near || b.count - a.count || b.last.localeCompare(a.last) || a.key.localeCompare(b.key))
    .slice(0, opts.limit ?? RECENT_DRINK_CHIPS)
}

/** A chip's hover text: "Log Gatorade · 12oz bottle now — 9 in the last 14 days, 5 around this time". */
export function recentDrinkTitle(d: RecentDrink, days = RECENT_DRINK_DAYS): string {
  const name = d.size ? `${d.drink} · ${d.size}` : d.drink
  return `Log ${name} now — ${d.count} in the last ${days} days${d.near ? `, ${d.near} around this time` : ''}`
}

// --- meals ---

/** How far back a meal still counts as one of the slot's usual ones. */
export const FAVORITE_MEAL_DAYS = 21
/** Loggings in the window before a meal is offered: once is not a habit. */
export const FAVORITE_MEAL_MIN = 2
export const FAVORITE_MEAL_CHIPS = 3
/** A snack row is a smaller thing than a meal's, and there are three of them. */
export const FAVORITE_SNACK_CHIPS = 2

export interface FavoriteMeal {
  key: string
  /** The spelling logged most often in the window. */
  text: string
  /** Times logged in the window, in this slot or — for a snack — any snack slot. */
  count: number
  /** Of those, the ones in exactly this slot. */
  slotCount: number
  /** The latest day it was logged. */
  last: string
}

type FoodDay = { date: string, food?: Partial<Record<MealSlot, string | null | undefined>> | null }

/**
 * A slot's usual meals over the FAVORITE_MEAL_DAYS before the day asked about and that day: the ones
 * logged at least FAVORITE_MEAL_MIN times, most often first. The snack slots are read together
 * — the same shake is a morning snack one day and an evening one the next — with this slot's own
 * loggings ranked ahead. Three for a main meal, two for a snack.
 */
export function slotFavorites(entries: readonly FoodDay[], slot: MealSlot, opts: { date: string, days?: number, limit?: number, min?: number }): FavoriteMeal[] {
  const from = shiftDays(opts.date, -(opts.days ?? FAVORITE_MEAL_DAYS))
  const family = MEAL_SLOTS.filter(s => (isSnackSlot(slot) ? isSnackSlot(s) : s === slot))
  const byKey = new Map<string, { count: number, slotCount: number, last: string, spellings: Map<string, { n: number, last: string, value: string }> }>()
  for (const e of entries) {
    if (e.date < from || e.date > opts.date) continue
    for (const s of family) {
      const text = e.food?.[s]?.trim()
      if (!text) continue
      const key = mealKey(text)
      if (!key) continue
      const cur = byKey.get(key) ?? { count: 0, slotCount: 0, last: '', spellings: new Map() }
      cur.count++
      if (s === slot) cur.slotCount++
      if (e.date > cur.last) cur.last = e.date
      const sp = cur.spellings.get(text) ?? { n: 0, last: '', value: text }
      sp.n++
      if (e.date > sp.last) sp.last = e.date
      cur.spellings.set(text, sp)
      byKey.set(key, cur)
    }
  }
  return [...byKey.entries()]
    .filter(([, v]) => v.count >= (opts.min ?? FAVORITE_MEAL_MIN))
    .map(([key, v]) => ({ key, text: topSpelling(v.spellings), count: v.count, slotCount: v.slotCount, last: v.last }))
    .sort((a, b) => b.slotCount - a.slotCount || b.count - a.count || b.last.localeCompare(a.last) || a.text.localeCompare(b.text))
    .slice(0, opts.limit ?? (isSnackSlot(slot) ? FAVORITE_SNACK_CHIPS : FAVORITE_MEAL_CHIPS))
}

/** The snack gap a time of day falls in: the morning's until noon, the afternoon's until 18:00, the evening's after. */
export function snackSlotForTime(hhmm: string): MealSlot {
  const minutes = minutesOf(hhmm) ?? 12 * 60
  return minutes < 12 * 60 ? 'snack_am' : minutes < 18 * 60 ? 'snack_pm' : 'snack_eve'
}

/**
 * Every slot's chips at once, for the card that draws them. With a time of day, only the snack
 * row of that part of the day carries chips: the snack slots share one history, so without it
 * three rows offered the same two snacks, and the card read as a wall of them on a phone.
 */
export function favoritesBySlot(entries: readonly FoodDay[], date: string, time?: string): Record<MealSlot, FavoriteMeal[]> {
  const snackNow = time ? snackSlotForTime(time) : null
  return Object.fromEntries(MEAL_SLOTS.map(s => [s, snackNow && isSnackSlot(s) && s !== snackNow ? [] : slotFavorites(entries, s, { date })])) as Record<MealSlot, FavoriteMeal[]>
}
