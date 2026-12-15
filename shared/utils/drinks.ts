// The drink catalogue (audit #43 items 70 + 71, and the Gatorade gap): one table for everything
// logged in the drink list — the `sodas` array of a journal day, which holds any drink, named
// freehand. A logged entry is still just {time, drink, size}; what it is and what is in it are
// read from its name here, so nothing stored changed shape:
//   - kind: only a 'soda' counts on the SODA meter and in every "N sodas" figure; a sports drink
//     does not, and its ounces count toward the water goal (Jim's call, 2026-11-11);
//   - label figures per 12 fl oz: calories, caffeine, sodium, sugar — the day's nutrition total,
//     the caffeine line (item 70) and the sodium total (item 71) all read these.
// A name the table doesn't hold as typed is read as a version of the table drink it names, when
// there is one ("Sprite Zero", "7up" — see tableMatch); otherwise its kind is guessed from its
// words and it gets that kind's typical figures. An unrecognized name is a regular soda, which is
// what the log held before.
//
// Relative imports carry an explicit .ts: tests load this under Node's native type stripping.
import { sodaOunces } from './soda.ts'

export type DrinkKind = 'soda' | 'sports' | 'energy' | 'coffee' | 'tea' | 'other'

export interface DrinkInfo {
  kind: DrinkKind
  /** Per 12 fl oz, from the label. */
  kcal: number
  caffeine_mg: number
  sodium_mg: number
  sugar_g: number
}

const d = (kind: DrinkKind, kcal: number, caffeine_mg: number, sodium_mg: number, sugar_g: number): DrinkInfo => ({ kind, kcal, caffeine_mg, sodium_mg, sugar_g })

/** Lowercased name → label figures per 12 fl oz. */
const DRINKS: Record<string, DrinkInfo> = {
  // sodas
  'dr pepper': d('soda', 150, 41, 55, 40),
  'dr pepper cherry': d('soda', 160, 39, 55, 42),
  'coke': d('soda', 140, 34, 45, 39),
  'cherry coke': d('soda', 150, 34, 35, 42),
  'diet coke': d('soda', 0, 46, 40, 0),
  'coke zero': d('soda', 0, 34, 40, 0),
  'wild cherry pepsi': d('soda', 160, 38, 30, 42),
  'sprite': d('soda', 140, 0, 65, 38),
  '7 up': d('soda', 140, 0, 45, 38),
  // From the can's label (Jim's photo, 2026-11-11): 140 kcal, 40 mg sodium, 38 g sugar, caffeine free.
  '7 up shirley temple': d('soda', 140, 0, 40, 38),
  'mountain dew': d('soda', 170, 54, 60, 46),
  'root beer': d('soda', 160, 0, 70, 45),
  'mr pibb': d('soda', 140, 40, 40, 39),
  'orange fanta': d('soda', 160, 0, 60, 44),
  'orange crush': d('soda', 160, 0, 70, 43),
  'canada dry': d('soda', 140, 0, 50, 36),
  'canada dry fruit splash': d('soda', 140, 0, 50, 36),
  'ginger ale': d('soda', 140, 0, 50, 36),
  // sports and electrolyte drinks: mostly water, so their ounces count toward the water goal
  'gatorade': d('sports', 80, 0, 160, 21),
  'gatorade zero': d('sports', 0, 0, 160, 0),
  'powerade': d('sports', 80, 0, 150, 21),
  'powerade zero': d('sports', 0, 0, 150, 0),
  'body armor': d('sports', 90, 0, 30, 21),
  'body armor lyte': d('sports', 15, 0, 30, 2),
  'propel': d('sports', 0, 0, 160, 0),
  'pedialyte': d('sports', 35, 0, 370, 9),
  // energy drinks
  'red bull': d('energy', 160, 114, 150, 39),
  'monster': d('energy', 160, 120, 280, 41),
  'celsius': d('energy', 10, 200, 0, 0),
  // coffee and tea
  'coffee': d('coffee', 5, 140, 5, 0),
  'cold brew': d('coffee', 5, 150, 10, 0),
  'iced tea': d('tea', 5, 35, 10, 0),
  'sweet tea': d('tea', 110, 30, 10, 28),
  // Peace Tea Just Peachy, the 12 oz can's label (the product image Jim sent, 2026-11-12):
  // 110 kcal, 130 mg sodium, 29 g sugar. The label prints no caffeine; 12 mg per can is Jim's
  // figure (2026-11-12). "Peach tea" is the same can in Jim's log.
  'peace tea': d('tea', 110, 12, 130, 29),
  'peace tea just peachy': d('tea', 110, 12, 130, 29),
  'peach tea': d('tea', 110, 12, 130, 29),
  // other
  'lemonade': d('other', 150, 0, 10, 40)
}

/** A kind's typical figures, for a name the table doesn't hold. */
const KIND_DEFAULTS: Record<DrinkKind, DrinkInfo> = {
  soda: d('soda', 150, 35, 50, 40),
  sports: d('sports', 80, 0, 160, 21),
  energy: d('energy', 160, 115, 200, 40),
  coffee: d('coffee', 5, 140, 5, 0),
  tea: d('tea', 5, 35, 10, 0),
  other: d('other', 150, 0, 10, 40)
}

const KIND_WORDS: Array<[RegExp, DrinkKind]> = [
  [/gatorade|powerade|body ?armor|propel|pedialyte|electrolyte|sports? drink|liquid i\.?v/, 'sports'],
  [/red ?bull|monster|celsius|energy/, 'energy'],
  [/coffee|latte|cold brew|espresso|americano|cappuccino/, 'coffee'],
  [/\btea\b/, 'tea'],
  [/lemonade|juice/, 'other']
]

/** The name a drink is keyed by: trimmed, lowercased, inner whitespace collapsed. */
export function drinkKey(name: string | null | undefined): string {
  return (name ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

// --- the owner's own label figures (drink_labels, migration 0024) ---
// The table above was written from memory. A drink whose can or bottle the owner has read (typed,
// or scanned and checked) carries a row instead: the figures printed for one container, and that
// container's size. Every figure below then reads the row; what KIND of drink it is still comes
// from its name, so the soda count and the water goal do not move when a label is entered.

/** A drink's figures as read off its label, for the container they describe. */
export interface DrinkLabel {
  key: string
  /** The name as the owner logs it. */
  name: string
  /** The container the figures are printed for, fl oz. */
  serving_oz: number
  kcal: number
  caffeine_mg: number
  sodium_mg: number
  sugar_g: number
  barcode?: string | null
  updated_at?: string
}

export type DrinkLabels = ReadonlyMap<string, DrinkLabel>

export function indexDrinkLabels(rows: readonly DrinkLabel[] | null | undefined): DrinkLabels {
  return new Map((rows ?? []).map(r => [r.key, r]))
}

/** Where a drink's figures come from: the owner's label, the built-in table, or its kind's typical figures. */
export type DrinkSource = 'label' | 'table' | 'typical'

export function drinkSource(name: string | null | undefined, labels?: DrinkLabels | null): DrinkSource {
  const key = drinkKey(name)
  if (labels?.get(key)) return 'label'
  return DRINKS[key] || tableMatch(key, wordKind(key)) ? 'table' : 'typical'
}

// --- a name the table does not hold as typed ---
// Drinks are named freehand, and a name one word off the table used to fall straight to its
// kind's typical figures: "Sprite Zero", "7up", "Fanta" and "Caffeine Free Diet Coke" each read
// as a typical soda with 35 mg of caffeine per 12 oz, which then counted as late caffeine in the
// sleep driver and on the weekly scorecard (audit #44 item 10). Now the table is asked first for
// the drink the name is a version of: the row whose every word the name holds ("sprite" in
// "sprite zero"; "diet coke" in "caffeine free diet coke" — the longest such row). What the other
// words say is then applied: diet / zero / sugar-free takes the sugar and its calories out,
// caffeine-free / decaf takes the caffeine out — also off a kind's typical figures, when no row
// fits. The KIND is still read from the name's words alone, and only a row of that kind is used,
// so no drink moves on or off the soda count or the water goal.

/** What kind of drink a name's words say it is; an unrecognized name is a soda. */
function wordKind(key: string): DrinkKind {
  return KIND_WORDS.find(([re]) => re.test(key))?.[1] ?? 'soda'
}

/** Other common spellings of a table name, in the words the table uses. */
const SPELLINGS: Array<[RegExp, string]> = [
  [/\bcoca cola\b/g, 'coke'],
  [/\bseven up\b/g, '7 up'],
  [/\bmtn dew\b/g, 'mountain dew'],
  [/\b(?:mr )?pibb(?: xtra)?\b/g, 'mr pibb']
]

/** A name's words for matching: "7up" is "7 up", punctuation is a space ("Dr. Pepper"), order is free. */
function nameWords(key: string): string[] {
  let s = key.replace(/(\d)([a-z])/g, '$1 $2').replace(/[^a-z0-9]+/g, ' ').trim()
  for (const [re, to] of SPELLINGS) s = s.replace(re, to)
  const words = s ? s.split(' ') : []
  // The table's Fanta and Crush are the orange ones; any flavour of either reads as that row
  // (all caffeine-free, within a few calories of each other).
  if ((words.includes('fanta') || words.includes('crush')) && !words.includes('orange')) words.push('orange')
  return words
}

const TABLE_WORDS: Array<{ words: string[], info: DrinkInfo }> = Object.entries(DRINKS).map(([name, info]) => ({ words: nameWords(name), info }))

/** The table row a name is a version of — every word of the row is in the name, the longest row wins — or null. */
function tableMatch(key: string, kind: DrinkKind): DrinkInfo | null {
  const have = new Set(nameWords(key))
  let best: { words: string[], info: DrinkInfo } | null = null
  for (const row of TABLE_WORDS) {
    if (row.info.kind !== kind || row.words.length <= (best?.words.length ?? 0)) continue
    if (row.words.every(w => have.has(w))) best = row
  }
  return best?.info ?? null
}

const SUGAR_FREE = /\b(diet|zero|sugar.?free|unsweet(ened)?)\b/
const CAFFEINE_FREE = /\bcaff(eine)?.?free\b|\bdecaf(feinated)?\b|\bno caffeine\b/

// Names repeat (a history holds a handful, read on every chart), and the answer is a pure
// function of the name.
const BUILT_IN = new Map<string, DrinkInfo>()

function builtInInfo(key: string): DrinkInfo {
  const known = DRINKS[key] ?? BUILT_IN.get(key)
  if (known) return known
  const kind = wordKind(key)
  const base = tableMatch(key, kind) ?? KIND_DEFAULTS[kind]
  const info: DrinkInfo = {
    ...base,
    // "diet", "zero", "sugar-free": the sugar and its calories go, the rest stays.
    ...(SUGAR_FREE.test(key) ? { kcal: 0, sugar_g: 0 } : {}),
    ...(CAFFEINE_FREE.test(key) ? { caffeine_mg: 0 } : {})
  }
  if (BUILT_IN.size < 500) BUILT_IN.set(key, info)
  return info
}

/**
 * What a logged drink is and holds per 12 fl oz. A blank or unknown name is a regular soda. With
 * the owner's labels, a labelled drink's figures are the label's (scaled from its container to
 * 12 fl oz, unrounded); its kind is still read from the name.
 */
export function drinkInfo(name: string | null | undefined, labels?: DrinkLabels | null): DrinkInfo {
  const key = drinkKey(name)
  const base = builtInInfo(key)
  const label = labels?.get(key)
  if (!label || !(label.serving_oz > 0)) return base
  const per12 = 12 / label.serving_oz
  return { kind: base.kind, kcal: label.kcal * per12, caffeine_mg: label.caffeine_mg * per12, sodium_mg: label.sodium_mg * per12, sugar_g: label.sugar_g * per12 }
}

/** The picker's list, grouped by kind in display spelling (app/data/journal.ts builds its items from it). */
export const DRINK_GROUPS: Array<{ kind: DrinkKind, label: string, names: string[] }> = [
  { kind: 'soda', label: 'Soda', names: ['Dr Pepper', 'Dr Pepper Cherry', 'Coke', 'Cherry Coke', 'Diet Coke', 'Coke Zero', 'Wild Cherry Pepsi', 'Sprite', '7 Up', '7 Up Shirley Temple', 'Mountain Dew', 'Root Beer', 'Mr Pibb', 'Orange Fanta', 'Orange Crush', 'Grape Crush', 'Canada Dry', 'Canada Dry Fruit Splash', 'Ginger Ale'] },
  { kind: 'sports', label: 'Sports drink', names: ['Gatorade', 'Gatorade Zero', 'Powerade', 'Powerade Zero', 'Body Armor', 'Body Armor Lyte', 'Propel', 'Pedialyte'] },
  { kind: 'energy', label: 'Energy drink', names: ['Red Bull', 'Monster', 'Celsius'] },
  { kind: 'coffee', label: 'Coffee', names: ['Coffee', 'Cold Brew'] },
  { kind: 'tea', label: 'Tea', names: ['Iced Tea', 'Sweet Tea', 'Peace Tea', 'Unsweetened Iced Tea'] },
  { kind: 'other', label: 'Other', names: ['Lemonade'] }
]

export const DRINK_KIND_LABELS: Record<DrinkKind, string> = Object.fromEntries(DRINK_GROUPS.map(g => [g.kind, g.label])) as Record<DrinkKind, string>

// --- what a drink will be read as, said before it is logged (audit #44 item 78) ---
// The name alone decides three things nobody could see until the totals moved: whether the drink
// is on the SODA count, whether its ounces go toward water, and whose figures it gets. A row
// showed "≈ 150 kcal" for the built-in table and for a kind's typical figures alike — a guess
// looked exactly like a known drink.

/** The glyph beside a drink's figures: the meal chips' ✎ (the owner's own) and ≡ (a built-in table), and ? for a guess. */
export const DRINK_SOURCE_MARKS: Record<DrinkSource, string> = { label: '✎', table: '≡', typical: '?' }

const KIND_NOUNS: Record<DrinkKind, string> = { soda: 'soda', sports: 'sports drink', energy: 'energy drink', coffee: 'coffee', tea: 'tea', other: 'other drink' }
/** What a kind's typical figures are the figures of (KIND_DEFAULTS; "other" is a lemonade's). */
const KIND_TYPICAL: Record<DrinkKind, string> = { soda: 'a soda', sports: 'a sports drink', energy: 'an energy drink', coffee: 'a coffee', tea: 'an unsweetened tea', other: 'a sweet drink' }

/** Where a drink's figures come from, in words: for a title, a screen reader, and the line under the picker. */
export function drinkSourceText(name: string | null | undefined, labels?: DrinkLabels | null): string {
  const source = drinkSource(name, labels)
  if (source === 'label') return 'your label'
  if (source === 'table') return 'the built-in table, not checked against a label'
  return `typical figures for ${KIND_TYPICAL[builtInInfo(drinkKey(name)).kind]} (a guess)`
}

/** What a name counts as on the two meters. */
export interface DrinkCounting {
  kind: DrinkKind
  /** "soda", "sports drink", "tea" … */
  noun: string
  /** On the SODA count. */
  soda: boolean
  /** Its ounces go toward the water goal. */
  water: boolean
  /** "soda" · "sports drink — not a soda; its ounces count toward water" · "coffee — not a soda, not water" */
  text: string
}

export function drinkCounting(name: string | null | undefined): DrinkCounting {
  const kind = builtInInfo(drinkKey(name)).kind
  const noun = KIND_NOUNS[kind]
  const soda = kind === 'soda'
  const water = hydrates(name)
  const text = soda ? noun : water ? `${noun} — not a soda; its ounces count toward water` : `${noun} — not a soda, not water`
  return { kind, noun, soda, water, text }
}

/** A drink's figures as a chip: what to print, the glyph for its source, and the whole of it in words. */
export interface DrinkChip {
  source: DrinkSource
  /** "140 kcal" off a label, "≈ 150 kcal" otherwise; null when the size carries no volume. */
  figures: string | null
  mark: string
  /** "140 kcal · 38 g sugar · 40 mg sodium · 0 mg caffeine — from your label" */
  title: string
}

/** Null for an unnamed drink: it has no name to keep a label under. */
export function drinkChip(drink: string | null | undefined, size: string | null | undefined, labels?: DrinkLabels | null): DrinkChip | null {
  if (!drinkKey(drink)) return null
  const source = drinkSource(drink, labels)
  const f = drinkFigures(drink, size, labels)
  const from = `from ${drinkSourceText(drink, labels)}`
  return {
    source,
    figures: f ? `${source === 'label' ? '' : '≈ '}${f.kcal} kcal` : null,
    mark: DRINK_SOURCE_MARKS[source],
    title: f ? `${f.kcal} kcal · ${f.sugar_g} g sugar · ${f.sodium_mg} mg sodium · ${f.caffeine_mg} mg caffeine — ${from}` : `no figures at this size — ${from}`
  }
}

/** A logged drink as these helpers read it. */
export interface DrinkLike {
  time?: string | null
  drink?: string | null
  size?: string | null
}

/** Whether an entry counts on the SODA meter. */
export function isSodaEntry(e: DrinkLike): boolean {
  return drinkInfo(e.drink).kind === 'soda'
}

/** Only the sodas of a drink list — what every "N sodas" figure counts. */
export function sodasOnly<T extends DrinkLike>(list: readonly T[] | null | undefined): T[] {
  return (list ?? []).filter(isSodaEntry)
}

/**
 * Whether a drink's ounces count toward the water goal: sports and electrolyte drinks do, and a
 * tea only when its NAME says it is unsweetened ("unsweetened iced tea", "unsweet tea"). Jim's
 * call, 2026-11-12: the tea he drinks is a sugary canned peach tea, so a bare "iced tea" or
 * "peach tea" is neither water nor a soda — it is logged as a tea and counts on no meter.
 * Coffee, soda and energy drinks never count. Read from the name, like the kind.
 */
export function hydrates(name: string | null | undefined): boolean {
  const key = drinkKey(name)
  const kind = builtInInfo(key).kind
  return kind === 'sports' || (kind === 'tea' && /\bunsweet(ened)?\b/.test(key))
}

export interface DrinkFigures {
  oz: number
  kcal: number
  caffeine_mg: number
  sodium_mg: number
  sugar_g: number
}

/** One logged drink's figures at its size, or null when the size carries no volume. */
export function drinkFigures(drink: string | null | undefined, size: string | null | undefined, labels?: DrinkLabels | null): DrinkFigures | null {
  const oz = sodaOunces(size)
  if (oz == null) return null
  const info = drinkInfo(drink, labels)
  const scale = oz / 12
  return {
    oz,
    kcal: Math.round(info.kcal * scale),
    caffeine_mg: Math.round(info.caffeine_mg * scale),
    sodium_mg: Math.round(info.sodium_mg * scale),
    sugar_g: Math.round(info.sugar_g * scale)
  }
}

export interface DrinkTotals {
  kcal: number
  caffeine_mg: number
  sodium_mg: number
  sugar_g: number
  /** Entries whose size carried no volume, and so no figures: the totals are a floor. */
  unsized: number
  /** Ounces of drinks that count toward the water goal. */
  hydratingOz: number
  /** HH:MM of the last drink with caffeine in it, or null. */
  lastCaffeine: string | null
}

/** A day's drink list summed; `labels` are the owner's own label figures, when there are any. */
export function drinkTotals(list: readonly DrinkLike[] | null | undefined, labels?: DrinkLabels | null): DrinkTotals {
  const t: DrinkTotals = { kcal: 0, caffeine_mg: 0, sodium_mg: 0, sugar_g: 0, unsized: 0, hydratingOz: 0, lastCaffeine: null }
  for (const e of list ?? []) {
    const f = drinkFigures(e.drink, e.size, labels)
    if (!f) {
      t.unsized++
      continue
    }
    t.kcal += f.kcal
    t.caffeine_mg += f.caffeine_mg
    t.sodium_mg += f.sodium_mg
    t.sugar_g += f.sugar_g
    if (hydrates(e.drink)) t.hydratingOz += f.oz
    if (f.caffeine_mg > 0 && e.time && (t.lastCaffeine == null || e.time > t.lastCaffeine)) t.lastCaffeine = e.time
  }
  t.hydratingOz = Math.round(t.hydratingOz * 10) / 10
  return t
}

/** The part of a day these read: its pours and its drink list. */
type HydrationDay = { water?: Array<{ oz?: number | null }> | null, sodas?: readonly DrinkLike[] | null } | null | undefined

/** A day's water: the logged pours plus the ounces of the drinks that count toward the goal. */
export function hydrationOz(day: HydrationDay): number {
  return hydrationParts(day).totalOz
}

/**
 * The same total with its two halves apart. A water figure that includes a Gatorade read as
 * pours alone everywhere it was shown — "44 oz" over two 12 oz cups — and nothing on the screen
 * said where the other 20 came from (audit #44 item 78).
 */
export interface HydrationParts {
  /** Ounces poured as water. */
  pouredOz: number
  /** Ounces of the logged drinks that count toward the goal (hydrates). */
  drinkOz: number
  totalOz: number
  /** What those drinks are — "sports drink", "unsweetened tea", "sports drink and tea" — or null with none. */
  drinkWord: string | null
}

export function hydrationParts(day: HydrationDay): HydrationParts {
  let oz = 0
  for (const w of day?.water ?? []) if (typeof w.oz === 'number' && Number.isFinite(w.oz)) oz += w.oz
  const drinkOz = drinkTotals(day?.sodas).hydratingOz
  const kinds = new Set<DrinkKind>()
  for (const e of day?.sodas ?? []) if (hydrates(e.drink) && sodaOunces(e.size) != null) kinds.add(builtInInfo(drinkKey(e.drink)).kind)
  const drinkWord = !kinds.size ? null : kinds.size > 1 ? 'sports drink and tea' : kinds.has('tea') ? 'unsweetened tea' : 'sports drink'
  return { pouredOz: Math.round(oz * 10) / 10, drinkOz, totalOz: Math.round((oz + drinkOz) * 10) / 10, drinkWord }
}

/**
 * The drinks' share of a water total, as the words beside it: "+20 oz sports drink" after the
 * pours, "all from sports drink" on a day with no pour, null when no drink counted.
 */
export function hydrationDrinkNote(parts: HydrationParts): string | null {
  if (!(parts.drinkOz > 0) || !parts.drinkWord) return null
  return parts.pouredOz > 0 ? `+${parts.drinkOz} oz ${parts.drinkWord}` : `all from ${parts.drinkWord}`
}

/** Caffeine after this hour is the kind that costs sleep (a ~5 h half-life leaves half of it at bedtime). */
export const LATE_CAFFEINE_HOUR = 14

/** Milligrams of caffeine drunk at or after LATE_CAFFEINE_HOUR. */
export function lateCaffeineMg(list: readonly DrinkLike[] | null | undefined, labels?: DrinkLabels | null): number {
  let mg = 0
  for (const e of list ?? []) {
    const f = drinkFigures(e.drink, e.size, labels)
    if (f && e.time && Number(e.time.slice(0, 2)) >= LATE_CAFFEINE_HOUR) mg += f.caffeine_mg
  }
  return mg
}
