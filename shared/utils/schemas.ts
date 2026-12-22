// Request shapes for the write endpoints, as zod schemas.
//
// They live in shared/ rather than beside the handlers so they are plain data with no h3
// dependency: `pnpm test` loads them straight into node, and the client could reuse them for
// form validation later. The h3 glue that turns a failure into a 400 is server/utils/validate.ts.
//
// House rules for these schemas:
//   - every free-text field is length-bounded (an unbounded string is a free row-size attack,
//     and the demo sandbox is writable by anyone on the internet);
//   - every number is finite — zod 4's z.number() already refuses NaN/Infinity, so there's no
//     `.finite()` (JSON `NaN`/`Infinity` arrive as null anyway, but a string "12" or an object
//     would otherwise bind straight into a REAL column);
//   - dates are real calendar days, so `ORDER BY date` and every `date >= ?` window hold;
//   - unknown keys are stripped rather than rejected, so an older client that still sends a
//     retired field keeps working.
import { z } from 'zod'
import { isIsoDate } from './time.ts'
import { DOSE_UNIT_VALUES } from '../types/journal.ts'
import { PHOTO_CATEGORIES, type PhotoCategory } from './photoCategories.ts'
import { WATER_MAX_OZ_PER_ENTRY } from './water.ts'
import { MEAL_SLOTS } from './nutrition.ts'

/** A real YYYY-MM-DD calendar day (rejects 2026-13-40, which `new Date()` would roll forward). */
export const zIsoDate = z.string().refine(isIsoDate, 'expected a YYYY-MM-DD date')

/** A 24-hour HH:MM clock time. The day form's time inputs and the soda widget both send this. */
export const zClockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'expected an HH:MM time')

/** A database row id: SQLite rowids start at 1. */
export const zId = z.number().int().positive()

/** Bounded free text. Trailing/leading space is trimmed; `''` stays `''`. */
const zText = (max: number) => z.string().trim().max(max)

/** Bounded free text that stores NULL when blank or absent. */
const zOptText = (max: number) => zText(max).nullish().transform(v => v || null)

/**
 * Optional text that is CUT to `max` (the last character an ellipsis) instead of refused. Still
 * bounded on the way in — ten times `max` — so it is no way around the row-size rule.
 */
const zClippedText = (max: number) => zText(max * 10).nullish().transform(v => (v ? (v.length > max ? `${v.slice(0, max - 1).trimEnd()}…` : v) : null))

// Clearing a number input leaves `''`, not null: Vue's `v-model.number` only converts when
// parseFloat succeeds, and hands back the raw string when it doesn't. Every numeric field below
// is fed by such an input, so a blank one has to read as "absent" rather than as a type error —
// otherwise emptying a weight field would fail the whole save.
const blankAsAbsent = (v: unknown) => (v === '' ? undefined : v)

/** A finite number, or null when absent/blank. Still rejects "abc", NaN, objects. */
const zOptNum = z.preprocess(blankAsAbsent, z.number().nullish()).transform(v => v ?? null)

/** A finite number with a fallback when absent/blank. */
const zNumWithDefault = (fallback: number, refine?: (s: z.ZodNumber) => z.ZodNumber) => {
  const base = z.number()
  return z.preprocess(blankAsAbsent, (refine ? refine(base) : base).default(fallback))
}

/** A date column that may be empty. */
const zOptDate = zIsoDate.or(z.literal('')).nullish().transform(v => v || null)

// Dose units are stored lowercase; the picker has always sent lowercase, but a hand-edited or
// imported row can carry "IU", and rejecting that would block re-saving a day that already exists.
const zDoseUnit = z.string().transform(s => s.toLowerCase()).pipe(z.enum(DOSE_UNIT_VALUES))

// --- journal day ---

// `compound` may be '' and `dose` may be 0: "+ add" creates exactly that blank row, and a day
// is often saved with one still half-filled. Those stay permitted — this schema is here to keep
// the column types honest, not to become a form validator that blocks the daily log.
export const zPeptideEntry = z.object({
  time: zText(5).catch('').default(''),
  compound: zText(80),
  dose: zNumWithDefault(0, s => s.nonnegative()),
  unit: zDoseUnit.default('mg'),
  // An oral dose has no site: '' — and null reads as that too. The demo seed stored null on its
  // capsules, the form sends a dose back as it loaded it, and a refusal here made every day of
  // the demo's course unsaveable ("peptides.2.site: expected string, received null").
  site: zText(40).nullish().transform(v => v ?? '')
})

export const zReconstitutionEntry = z.object({
  compound: zText(80),
  vial_amount: zNumWithDefault(0, s => s.nonnegative()),
  vial_unit: zDoseUnit.default('mg'),
  supplier: zText(80).default(''),
  bac_water_ml: zNumWithDefault(0, s => s.nonnegative())
})

// `id` is the tap's own id when the quick-log outbox made it (audit #43 item 43); carried through
// the day form's save so a stored entry keeps it — the three-way merge keys items on every field,
// and an entry saved back without its id would read as a second item and be doubled.
export const zSodaEntry = z.object({
  time: zText(5).default(''),
  drink: zText(60).optional(),
  size: zText(40).optional(),
  id: zText(40).optional()
})

// A water tap always carries its volume: there is no label to parse it from later, and a 0 oz
// row would count as a pour everywhere the taps are tallied. The day form drops blank rows
// before saving rather than sending them here.
export const zWaterEntry = z.object({
  time: zText(5).default(''),
  oz: z.number().positive().max(WATER_MAX_OZ_PER_ENTRY),
  id: zText(40).optional()
})

// The food JSON's keys (shared/utils/nutrition.ts): three meals, the legacy snack, three gap snacks.
const MEAL_KEYS = MEAL_SLOTS

/**
 * A day moved to another date (journal/move): the row is renamed, so everything in it travels.
 * `replace` says the user confirmed replacing what `to` already holds; without it an occupied
 * day is a 409, so a row that appeared since the page loaded is never silently lost.
 */
export const zJournalMove = z.object({
  from: zIsoDate,
  to: zIsoDate,
  replace: z.boolean().default(false)
}).refine(v => v.from !== v.to, { message: 'from and to are the same day', path: ['to'] })

const zFood = z.object(Object.fromEntries(MEAL_KEYS.map(k => [k, zText(500).optional()]))).partial().default({})

/**
 * The day as the form LOADED it (shared/utils/journalMerge.ts): with it, journal/save keeps
 * whatever was logged elsewhere while the form was open instead of overwriting it. Optional, so
 * callers that save a whole day deliberately (the Apple Health import) keep the plain upsert.
 */
export const zDayBase = z.object({
  weight_lbs: zOptNum,
  bp_systolic: zOptNum,
  bp_diastolic: zOptNum,
  rhr: zOptNum,
  hrv: zOptNum,
  sodas: z.array(zSodaEntry).max(50).default([]),
  water: z.array(zWaterEntry).max(100).default([]),
  food: zFood
})

export const zJournalSave = z.object({
  date: zIsoDate,
  weight_lbs: zOptNum,
  bp_systolic: zOptNum,
  bp_diastolic: zOptNum,
  rhr: zOptNum,
  hrv: zOptNum,
  // A day's log is bounded: these caps are far above any real day and exist so one request
  // can't write a multi-megabyte JSON blob into the row.
  peptides: z.array(zPeptideEntry).max(50).default([]),
  reconstitutions: z.array(zReconstitutionEntry).max(50).default([]),
  sodas: z.array(zSodaEntry).max(50).default([]),
  water: z.array(zWaterEntry).max(100).default([]),
  food: zFood,
  notes: zText(20000).default(''),
  base: zDayBase.optional()
})

// --- sodas (quick-add widget) ---

// A tap's own id (the quick-log outbox, audit #43 item 43): a tap made offline is queued and
// replayed, and a replay of a request that had in fact landed must not log the soda twice — the
// append is skipped when the day's array already holds the id. Optional: a tap made online, or
// by a non-JS caller, carries none and appends as before.
const zTapId = z.string().regex(/^[a-z0-9-]{8,40}$/).optional()

export const zSodaAdd = z.object({
  date: zIsoDate.optional(),
  time: zClockTime.optional(),
  drink: zText(60).optional(),
  size: zText(40).optional(),
  id: zTapId
})

export const zSodaRemove = z.object({
  date: zIsoDate,
  // A negative index is an invalid SQLite JSON path ('$[-1]'), which fails the whole statement.
  index: z.coerce.number().int().min(0),
  // The entry the widget saw at that index (audit #43 item 18): sent, the removal only happens if
  // it is still there. Optional so an installed app still running the old code keeps working.
  time: z.string().max(5).optional(),
  drink: z.string().max(60).optional(),
  size: z.string().max(40).optional()
})

// --- meals ---

export const zMealSlot = z.enum(MEAL_KEYS)

/** One slot of one day's food, written without the rest of the form (the hub's quick log). '' clears the slot. */
export const zMealSet = z.object({
  date: zIsoDate,
  slot: zMealSlot,
  text: zText(500)
})

/** Texts to estimate (owner-only, one model call): bounded like the food fields, ≤ 50 per call. */
export const zMealEstimateRequest = z.object({
  texts: z.array(zText(500).min(1)).min(1).max(50)
})

/** A hand correction of one meal's figures; whole kcal, grams to one decimal is plenty. */
export const zMealCorrect = z.object({
  text: zText(500).min(1),
  kcal: z.number().int().min(0).max(10_000),
  protein_g: z.number().min(0).max(1_000),
  carbs_g: z.number().min(0).max(2_000),
  fat_g: z.number().min(0).max(1_000),
  // Optional (item 71): blank = no figure, stored NULL.
  sodium_mg: z.preprocess(blankAsAbsent, z.number().min(0).max(20_000).nullish()).transform(v => v ?? null),
  fiber_g: z.preprocess(blankAsAbsent, z.number().min(0).max(200).nullish()).transform(v => v ?? null),
  // Set together when a barcode lookup filled the form (migration 0025): the digits, and the
  // product with the servings counted ("Open Food Facts: … — 2 × 0.25 pizza (137 g)").
  barcode: z.string().trim().regex(/^(\d{8}|\d{12,14})$/).nullish().transform(v => v || null),
  // A line the form composes from the looked-up product, not something typed: cut to fit rather
  // than refused, so a long product name can never fail the save of the figures beside it.
  from: zClippedText(300)
})

/** Takes back a hand entry for a meal ("REMOVE MY FIGURES"): the stored row's own key. */
export const zMealRemove = z.object({ key: z.string().min(1).max(600) })

// The owner's label figures for a drink (drink_labels): all four figures are required — a label
// prints them all, and a caffeine-free drink is a typed 0, not a blank.
export const zDrinkLabelSave = z.object({
  name: zText(80).min(1),
  serving_oz: z.number().min(1).max(128),
  kcal: z.number().min(0).max(2_000),
  caffeine_mg: z.number().min(0).max(1_000),
  sodium_mg: z.number().min(0).max(5_000),
  sugar_g: z.number().min(0).max(500),
  barcode: z.string().trim().regex(/^(\d{8}|\d{12,14})$/).nullish().transform(v => v || null)
})

export const zDrinkLabelDelete = z.object({ name: zText(80).min(1) })

// --- water (quick-add widget) --- same shape as the soda pair; `oz` is the one required field.

export const zWaterAdd = z.object({
  date: zIsoDate.optional(),
  time: zClockTime.optional(),
  oz: z.number().positive().max(WATER_MAX_OZ_PER_ENTRY),
  id: zTapId
})

// --- the quick-log endpoint (audit #43 item 69, shared/utils/quickLog.ts) ---
// Every field is optional: a bare tap of an NFC tag sends no body at all. Water with no `oz`
// pours the profile's cup; soda with no `drink` repeats the last soda (zSodaAdd as it is).

export const zQuickWater = z.object({
  date: zIsoDate.optional(),
  time: zClockTime.optional(),
  // A Shortcut's body field is Text unless its type is changed, so "8" is read as 8; a blank
  // field is "no amount" (the cup).
  oz: z.preprocess(v => (typeof v === 'string' ? (v.trim() === '' ? undefined : Number(v)) : v), z.number().positive().max(WATER_MAX_OZ_PER_ENTRY).optional()),
  id: zTapId
})

export const zQuickMeal = z.object({
  date: zIsoDate.optional(),
  time: zClockTime.optional(),
  text: zText(200).min(1),
  slot: zMealSlot.optional()
})

// One tap on the dose log (audit #44 item 72, shared/utils/dueDoses.ts): the home page's DUE
// chips and `POST /api/quick/dose`. No compound = everything the schedule has due now; a compound
// = one dose of it (an NFC tag on a bottle). A blank compound is none: a Shortcut sends its
// empty text field as "".
export const zDoseTap = z.object({
  date: zIsoDate.optional(),
  time: zClockTime.optional(),
  compound: z.preprocess(v => (typeof v === 'string' && v.trim() === '' ? undefined : v), zText(80).optional())
})

// `GET /api/quick/status` (audit #44 item 73): the day and the time of day to read it at, both
// optional — now, in the home timezone, when absent.
export const zQuickStatusQuery = z.object({
  date: zIsoDate.optional(),
  time: zClockTime.optional()
})

export const zWaterRemove = z.object({
  date: zIsoDate,
  index: z.coerce.number().int().min(0),
  // The pour the widget saw at that index (see zSodaRemove); both or neither.
  time: z.string().max(5).optional(),
  oz: z.coerce.number().positive().optional()
})

// --- vials ---

export const zVialSave = z.object({
  id: zId.optional(),
  compound: zText(80).min(1, 'compound is required'),
  supplier: zOptText(80),
  vial_amount: z.number().positive(),
  vial_unit: zDoseUnit.default('mg'),
  // Free-form on the wire; normalizeForm() maps it onto the VialForm union.
  form: z.string().max(20).nullish(),
  unit_count: z.preprocess(blankAsAbsent, z.number().int().positive().nullish()).transform(v => v ?? null),
  quantity: zNumWithDefault(1, s => s.int().min(0)),
  status: z.enum(['sealed', 'active', 'finished']).default('sealed'),
  opened_date: zOptDate,
  bac_water_ml: zOptNum,
  lot: zOptText(60),
  expiry: zOptDate,
  cost: zOptNum,
  notes: zOptText(2000)
})

export const zVialOpen = z.object({
  id: zId,
  opened_date: zIsoDate.optional(),
  bac_water_ml: zOptNum
})

// --- the protocol (protocol_items / protocol_versions — the protocol plan, P7) ---

export const PROTOCOL_KINDS = ['logged', 'standing', 'as_needed'] as const
export const PROTOCOL_CATEGORIES = ['injectable', 'oral', 'supplement', 'skin'] as const

// 0–6 (0 = Sunday), deduplicated and sorted so two spellings of one cadence compare equal.
const zWeekdays = z.array(z.number().int().min(0).max(6)).max(7)
  .nullish()
  .transform(d => (d == null ? null : [...new Set(d)].sort((a, b) => a - b)))

export const zProtocolItemSave = z.object({
  id: zId.optional(),
  name: zText(120).min(1, 'name is required'),
  kind: z.enum(PROTOCOL_KINDS),
  category: z.enum(PROTOCOL_CATEGORIES),
  injected: z.boolean().default(false),
  on_hand: z.boolean().default(false),
  notes: zOptText(2000),
  stop_note: zOptText(2000),
  sort: zNumWithDefault(100, s => s.int()),
  /** A new item's first version, written in the same transaction (audit #43 item 21). */
  start: z.object({
    from_date: zOptDate,
    dose_label: zOptText(120),
    weekdays: zWeekdays
  }).optional()
})

// A version's own consistency only: the cross-version rules (no overlap within an item, a
// logged compound needs weekdays and a start) need the sibling rows, so the handler enforces them.
export const zProtocolVersionSave = z.object({
  id: zId.optional(),
  item_id: zId,
  from_date: zOptDate,
  to_date: zOptDate,
  dose_label: zOptText(120),
  weekdays: zWeekdays,
  note: zOptText(2000)
}).refine(v => v.from_date == null || v.to_date == null || v.from_date <= v.to_date, {
  message: 'the last day cannot come before the first', path: ['to_date']
})

/** Exactly one of the two: a whole item (its versions go with it) or a single version. */
export const zProtocolDelete = z.object({ item_id: zId.optional(), version_id: zId.optional() })
  .refine(v => (v.item_id == null) !== (v.version_id == null), 'name either item_id or version_id')

// --- credentials ---

// A wrong type reads as a wrong credential (401 from safeEqual), not a 400: the endpoint's only
// answer to anything that isn't the password is "no", and saying which field was malformed
// would hand a prober the shape. The cap just bounds what the constant-time compare reads.
export const zPasswordLogin = z.object({ password: z.string().max(256).catch('') })
export const zPinLogin = z.object({ pin: z.string().max(64).catch('') })

// Share tokens are 32 base64url chars (newInviteToken); the range leaves room for older links.
export const zRedeem = z.object({ token: z.string().regex(/^[\w-]{16,64}$/, 'Missing share token') })

// --- AI ---

export const zDigestGenerate = z.object({
  kind: z.enum(['daily', 'weekly'], 'kind must be \'daily\' or \'weekly\''),
  endDate: zIsoDate.optional()
})

export const zSummaryGenerate = z.object({ date: zIsoDate })

// Backfill a few missing digests per request: each is a model call, run one after another, so
// a small batch keeps the request short and lets the page show progress between batches.
export const zDigestBackfill = z.object({
  kind: z.enum(['daily', 'weekly'], 'kind must be \'daily\' or \'weekly\''),
  dates: z.array(zIsoDate).min(1).max(5)
})

export const zDigestGaps = z.object({
  days: z.coerce.number().int().min(7).max(365).default(60)
})

// Stockpile text for the vials parser: the same 4,000-character cap the model prompt is sized for.
export const zVialParse = z.object({ text: zText(4000).min(1, 'Nothing to parse') })

// `messages` is checked by checkAskHistory (shared/utils/askHistory.ts), which the page's own
// trim is built against; this only makes sure the body is an object. `today` falls back to the
// server's local day when absent or malformed, as before.
export const zAsk = z.object({
  messages: z.unknown().optional(),
  today: zIsoDate.optional().catch(undefined),
  // The saved conversation this turn belongs to; absent starts a new one.
  threadId: zId.optional()
})

export const zAskThread = z.object({ id: z.coerce.number().int().positive() })

// --- photos, vaccinations, profile ---

export const zPhotoUpdate = z.object({
  id: zId,
  date: zIsoDate.optional(),
  category: z.string().max(40).optional(),
  // The reframe tool's pan is a percentage and its zoom a multiplier; the caps are far outside
  // anything the UI can produce and only stop a hand-made request storing an absurd transform.
  frameOffsetX: z.number().min(-1000).max(1000).optional(),
  frameOffsetY: z.number().min(-1000).max(1000).optional(),
  frameScale: z.number().positive().max(100).optional(),
  frameFlip: z.boolean().optional()
})

const PHOTO_CATEGORY_VALUES = PHOTO_CATEGORIES.map(c => c.value) as [PhotoCategory, ...PhotoCategory[]]

// The upload endpoints take raw image bytes as the body (multipart parsing is real CPU on a
// multi-MB photo), so their metadata rides in the query string — strings, hence z.coerce.
export const zPhotoUploadQuery = z.object({
  category: z.enum(PHOTO_CATEGORY_VALUES, 'Invalid or missing category'),
  // The client's EXIF-resolved date. Optional, and a malformed one is dropped rather than
  // refused: the handler falls back to parsing EXIF itself.
  date: zIsoDate.optional().catch(undefined)
})

export const zPhotoThumbnailQuery = z.object({
  id: z.coerce.number('Missing or invalid id').int('Missing or invalid id').positive('Missing or invalid id')
})

export const zVaccinationSave = z.object({
  id: zId.optional(),
  date: zIsoDate,
  vaccine: zText(120).min(1, 'Missing vaccine field'),
  product: zOptText(120),
  notes: zOptText(2000)
})

// A phlebotomy (audit #43 item 59): the volume and the pre-donation hemoglobin are optional —
// a clinic doesn't always say — and bounded to what a visit can be.
export const zPhlebotomySave = z.object({
  id: zId.optional(),
  date: zIsoDate,
  kind: z.enum(['donation', 'therapeutic']),
  ml: z.preprocess(blankAsAbsent, z.number().int().min(50).max(1500).nullish()).transform(v => v ?? null),
  pre_hgb: z.preprocess(blankAsAbsent, z.number().min(5).max(25).nullish()).transform(v => v ?? null),
  notes: zOptText(2000)
})

// A marker goal (audit #43 item 60): a trend comparator carries no target, a threshold one must.
export const zMarkerGoalSave = z.object({
  id: zId.optional(),
  marker: z.string().trim().min(1).max(64).regex(/^[a-z0-9_]+$/),
  comparator: z.enum(['below', 'at_most', 'above', 'at_least', 'falling', 'rising']),
  target: z.preprocess(blankAsAbsent, z.number().nullish()).transform(v => v ?? null),
  by_date: z.preprocess(blankAsAbsent, zIsoDate.nullish()).transform(v => v ?? null),
  cycle_id: z.preprocess(blankAsAbsent, zId.nullish()).transform(v => v ?? null),
  stated: zIsoDate,
  note: zOptText(500)
}).refine(g => (g.comparator === 'falling' || g.comparator === 'rising') || g.target != null, { message: 'A threshold goal needs a target', path: ['target'] })

// A drug-gene note (audit #43 item 78): free text, bounded; the lists are short names and keys.
export const zPgxNoteSave = z.object({
  id: zId.optional(),
  gene: zText(40).min(1),
  genotype: zOptText(120),
  compounds: z.array(zText(80).min(1)).max(20).default([]),
  markers: z.array(z.string().trim().max(64).regex(/^[a-z0-9_]+$/)).max(20).default([]),
  note: zText(1000).min(1)
})

// The key is checked against PROFILE_FIELDS in the handler (a select field also checks its
// options there); '' or a missing value clears the fact. A number is accepted and stored as its
// string: a number input emits one, and the card modal's post of `9` for the water cup was a 400
// "expected string, received number" in production (2026-10-22).
export const zProfileSave = z.object({
  key: z.string().max(40),
  value: z.union([zText(200), z.number().finite()]).nullish().transform(v => (v == null ? '' : String(v)))
})

// --- cycles ---

// Types and bounds only. The cross-field rules (a week within the plan's span, planned_days
// within planned_weeks × 7, actual_end after the start) stay in the handler, where each can name
// the plan row it's about ("Bad dose for Primo") instead of a zod path.
export const zCycleSave = z.object({
  id: zId.optional(),
  name: zText(120).min(1, 'Missing name field'),
  goal: zOptText(500),
  start_date: zIsoDate,
  // Absent means an older client, or the dossier's END TODAY round-trip posting the cycle back as-is.
  start_precision: z.enum(['day', 'month', 'quarter'], 'Bad start_precision').default('day'),
  planned_weeks: z.number().int().min(1).max(52),
  planned_days: z.preprocess(blankAsAbsent, z.number().int().positive().nullish()).transform(v => v ?? null),
  actual_end: zOptDate,
  compounds: z.array(z.record(z.string(), z.unknown())).min(1, 'A cycle needs at least one compound').max(40),
  notes: zOptText(5000)
})

// --- planned draws ---

// The checkpoint link is both halves or neither; that cross-field rule stays in the handler.
// `fasting` defaults on: nearly every planned panel is, and the prep reminders hang off it.
// --- /ticker: the pet's memory (migration 0009) ---
// The keys the page may write; `pets` is deliberately absent (server/api/ticker/pet.post.ts
// counts, nobody sets). Values are small JSON — stamps are strings, the snapshot an object.
// A key the page writes and this list lacks is refused and forgotten without a word, so its
// one-shot plays again on every visit: tests/drift.test.mjs holds the page's keys to this list.
export const TICKER_STATE_KEYS = ['runner', 'crusher', 'world', 'maze', 'drop', 'invaders', 'unlocks', 'achievements', 'flinched', 'sipped', 'stance', 'callback', 'birthday', 'saluted', 'landed', 'snapshot', 'visitsSeen', 'mane', 'fed'] as const

export const zTickerStateSave = z.object({
  key: z.enum(TICKER_STATE_KEYS, 'Bad key'),
  // `z.unknown()` lets a MISSING key through (undefined satisfies unknown), and the write stored
  // it as "null" — a stale request without a value wiped the runner record. An explicit null is
  // still a value (forget the key); absence is not.
  value: z.unknown()
    .refine(v => v !== undefined, 'Missing value')
    .refine(v => JSON.stringify(v ?? null).length <= 8000, 'Too large'),
  /**
   * Fold the value into what is stored (RFC 7396, SQLite json_patch) instead of replacing it: a
   * fed check made on the phone and one made on the desktop both survive. Needs an object value.
   */
  merge: z.boolean().default(false)
}).refine(v => !v.merge || (typeof v.value === 'object' && v.value !== null && !Array.isArray(v.value)), {
  message: 'A merge needs an object value',
  path: ['value']
})

export const zTickerRun = z.object({
  score: z.number().int().min(0).max(99999),
  /** Which mini-game (the PLAY menu); the runner for older clients. */
  game: z.enum(['runner', 'crusher', 'world', 'maze', 'drop', 'invaders'], 'Bad game').default('runner'),
  /** The crusher: this game cleared the whole wall; the world: it reached the castle; the maze: it ate a level clean; the drop: it cleaned a bottle; the invaders: it cleared a wave. */
  cleared: z.boolean().default(false),
  /** The world: the feats this finished month earned (shared/utils/tickerWorld.ts WORLD_FEATS). */
  feats: z.array(z.enum(['clean-month', 'no-hit-week', 'chain-3'])).max(8).default([])
})

export const zPlannedDrawSave = z.object({
  id: zId.optional(),
  date: zIsoDate,
  lab: zOptText(80),
  panel: zOptText(300),
  fasting: z.boolean().default(true),
  purpose: zOptText(2000),
  cycle_id: z.preprocess(blankAsAbsent, zId.nullish()).transform(v => v ?? null),
  checkpoint_key: z.enum(['baseline', 'mid', 'end', 'recovery'], 'Bad checkpoint_key').nullish().transform(v => v ?? null),
  labs_date: zOptDate
})

// --- lab / DEXA saves (hand-edited extraction JSON) ---

// The marker, qualitative and source lists stay `unknown` here on purpose: sanitizeMarkers /
// sanitizeQualitative / sanitizeSources (server/utils/labs.ts) whitelist them field by field,
// which is stricter than any shape zod could state. The DEXA blocks are stored as JSON, so they
// only have to be objects.
const zJsonBlock = z.record(z.string(), z.unknown()).nullish()
export const zLabsSave = z.object({
  date: zIsoDate,
  _type: z.enum(['bloodwork', 'dexa', 'echo']).optional(),
  fasting: z.boolean().optional().catch(undefined),
  /** The owner flipped the fasting cell by hand: `fasting` is a correction, not the extractor's read. */
  fasting_set: z.boolean().optional().catch(undefined),
  markers: z.unknown().optional(),
  qualitative: z.unknown().optional(),
  sources: z.unknown().optional(),
  /** Per-reading provenance keyed by marker (item 72); sanitizeReadings whitelists it on the server. */
  readings: z.unknown().optional(),
  weight_lbs: z.number().nullish().catch(null),
  ag_ratio: z.number().nullish().catch(null),
  total: zJsonBlock,
  regions: zJsonBlock,
  vat: zJsonBlock,
  bone_density: zJsonBlock,
  symmetry: zJsonBlock
})

/**
 * One reading of one draw corrected by hand (shared/utils/labCorrection.ts). `value` null removes
 * the reading; `qualifier` null says "a measurement", absent leaves the bound as it is.
 */
export const zLabsCorrect = z.object({
  date: zIsoDate,
  key: z.string().min(1).max(64),
  value: z.number().finite().min(-1e9).max(1e9).nullable(),
  qualifier: z.enum(['<', '>']).nullable().optional()
})

// --- Apple Health webhook (Health Auto Export) ---

// A third-party payload, so malformed items are skipped rather than failing the batch: a metric
// without a data array used to throw mid-loop and lose every good reading after it.
const zHealthMetric = z.object({
  name: z.string(),
  units: z.string().optional(),
  data: z.array(z.record(z.string(), z.unknown())).default([])
})
const keepValid = <T>(item: z.ZodType<T>) => z.array(z.unknown()).default([])
  .transform(items => items.flatMap((x) => {
    const r = item.safeParse(x)
    return r.success ? [r.data] : []
  }))
export const zHealthWebhook = z.object({
  data: z.object({
    metrics: keepValid(zHealthMetric),
    workouts: keepValid(z.record(z.string(), z.unknown()))
  }).default({ metrics: [], workouts: [] })
})

// --- share links ---

// Out-of-range values are clamped rather than rejected, as the endpoint always has: the UI only
// offers presets, and the caps exist so a hand-crafted request can't overflow Date (an unbounded
// expiresDays made toISOString() throw) or store a pathological row.
const clampedCount = (cap: number) => z.preprocess(blankAsAbsent, z.number().nullish())
  .transform(v => (v != null && v > 0 ? Math.min(Math.floor(v), cap) : null))

export const zInviteCreate = z.object({
  role: z.enum(['friend', 'doctor'], 'role must be "friend" or "doctor"'),
  // Shown on the sharing page and stored forever, so bounded; trimmed to 80 rather than refused.
  label: z.string().nullish().transform(v => v?.trim().slice(0, 80) || null),
  // Ten years; the UI offers 7/30/90 days or none.
  expiresDays: clampedCount(3650),
  maxUses: clampedCount(10_000)
})

export const zInviteRevoke = z.object({
  // A sha256 hex digest; anything much longer isn't an invite id.
  id: z.string().min(1).max(128)
})

// --- Whoop OAuth ---

// Whoop redirects back with ?code&state, or with ?error=… when the grant was declined — which
// has no code and fails here as the 400 it always was.
export const zWhoopCallbackQuery = z.object({
  code: z.string().min(1).max(2048),
  state: z.string().min(1).max(256)
})

// A Whoop webhook body, parsed only after its signature checks out. v2 ids are UUIDs (a
// recovery event carries its sleep's UUID); a numeric id would be a v1 delivery and is kept as a
// string so the handler can refuse it by shape. `type` stays an open string: an event type Whoop
// adds later should be acknowledged and ignored, not 400'd into five retries.
export const zWhoopWebhook = z.object({
  user_id: z.number().int().optional(),
  id: z.union([z.string().min(1).max(64), z.number().int()]).transform(String),
  type: z.string().min(1).max(64),
  trace_id: z.string().max(128).optional()
})

// --- list reads ---

// ?from / ?to on the date-keyed list endpoints. Both optional and inclusive; a reversed range is
// a client mistake worth naming rather than an empty list that looks like missing data.
export const zDateRange = z.object({
  from: zIsoDate.optional(),
  to: zIsoDate.optional()
}).refine(r => !r.from || !r.to || r.from <= r.to, { message: 'from must not be after to', path: ['from'] })

// --- audit log ---

export const zAuditList = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(100),
  /** Cursor: only entries with id below this — the history pages backwards from the newest. */
  before: z.coerce.number().int().positive().optional()
})

export const zAuditRestore = z.object({ id: zId })

// --- /tools/context: the dated events, the goal statements, the reading notes (migration 0026) ---

// Prose given to the model as written: long (the longest on file is ~2,200 characters), bounded.
const zContextNote = zText(6000).min(1)

export const zContextSave = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('event'),
    id: zId.optional(),
    from: zIsoDate,
    to: zOptDate,
    // Days after the end the prompts keep reading it; blank = the default.
    relevanceDays: z.number().int().min(0).max(3650).nullish().transform(v => v ?? null),
    // The chart band's few words; blank = no band.
    label: zOptText(40),
    note: zContextNote
  }).refine(e => !e.to || e.to >= e.from, { message: 'The last day cannot be before the first', path: ['to'] }),
  z.object({ kind: z.literal('goal'), id: zId.optional(), from: zIsoDate, note: zContextNote }),
  z.object({
    kind: z.literal('reading'),
    id: zId.optional(),
    marker: z.string().trim().max(64).regex(/^[a-z0-9_]+$/),
    date: zIsoDate,
    censored: z.boolean().default(false),
    note: zContextNote
  })
])

export const zContextDelete = z.object({ kind: z.enum(['event', 'goal', 'reading']), id: zId })

// --- shared by the delete endpoints ---

export const zIdOnly = z.object({ id: zId })
