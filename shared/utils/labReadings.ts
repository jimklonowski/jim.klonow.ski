// Per-reading provenance (audit #43 item 72): what the report actually printed beside a value —
// a bound qualifier ("<10", ">1500"), the unit and reference range as printed, the issuing lab,
// the assay when the test name says one, and which PDF it came from. Stored on the draw as
// `labs_entries.readings` (migration 0021), keyed by marker like `markers`, and merged per key
// on a same-date save exactly as the values are. A bound is censored by data from here on
// (shared/utils/labNotes.ts isCensored reads the qualifier); the hand-written reading notes (the reading_notes table) stay
// for the explanations and for the draws saved before this existed.
//
// Relative imports carry an explicit .ts: tests load this under Node's native type stripping.

export type Qualifier = '<' | '>'

export interface ReadingProvenance {
  /** The report printed the value with this bound: "<10" is a floor, ">1500" a ceiling. Absent = measured. */
  qualifier?: Qualifier
  /** The unit as printed, which may differ from the site's (CHW prints the differential in K/uL). */
  unit?: string
  /** The reference range as printed, either end optional. */
  ref_low?: number
  ref_high?: number
  /** The issuing laboratory: "Quest", "CHW", "Labcorp". */
  lab?: string
  /** The method, when the test name carries one: "immunoassay", "LC/MS/MS". */
  assay?: string
  /** The PDF the reading came from — one of the row's `sources` keys. */
  source?: string
  /**
   * The figure was typed by the owner, not read by the extraction: corrected in place on /labs
   * or edited in the upload preview (audit #44 item 76). The rest of the provenance is still
   * what the report printed.
   */
  by_hand?: true
}

export type Readings = Record<string, ReadingProvenance>

/** A draw with its provenance, as the list serves it. */
export interface ProvenancedDraw {
  readings?: Readings | null
}

const MAX_TEXT = 48

function text(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const t = raw.trim()
  return t ? t.slice(0, MAX_TEXT) : undefined
}

function figure(raw: unknown): number | undefined {
  if (raw == null || raw === '') return undefined
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw.trim()) : Number.NaN
  return Number.isFinite(n) ? n : undefined
}

/**
 * Only markers in `allowedKeys` (the keys being saved), only the fields above, strings bounded,
 * numbers finite, the qualifier one of the two, the source one of `sources` — a PDF the model
 * read is third-party content, and a hand-edited JSON can carry anything. An entry with nothing
 * left in it is dropped; `defaultSource` (the upload's PDF) fills a missing source.
 */
export function sanitizeReadings(input: unknown, allowedKeys: ReadonlySet<string>, sources: readonly string[], defaultSource?: string): Readings {
  const out: Readings = {}
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out
  for (const [key, raw] of Object.entries(input as Record<string, unknown>)) {
    if (!allowedKeys.has(key) || !raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const r = raw as Record<string, unknown>
    const p: ReadingProvenance = {}
    if (r.qualifier === '<' || r.qualifier === '>') p.qualifier = r.qualifier
    const unit = text(r.unit)
    if (unit) p.unit = unit
    const low = figure(r.ref_low)
    if (low !== undefined) p.ref_low = low
    const high = figure(r.ref_high)
    if (high !== undefined) p.ref_high = high
    const lab = text(r.lab)
    if (lab) p.lab = lab
    const assay = text(r.assay)
    if (assay) p.assay = assay
    const source = typeof r.source === 'string' && sources.includes(r.source) ? r.source : defaultSource && sources.includes(defaultSource) ? defaultSource : undefined
    if (source) p.source = source
    if (r.by_hand === true) p.by_hand = true
    if (Object.keys(p).length) out[key] = p
  }
  return out
}

/** This marker's provenance on the draw, or null. */
export function readingOn(draw: ProvenancedDraw | null | undefined, key: string): ReadingProvenance | null {
  return draw?.readings?.[key] ?? null
}

/** A value the report printed as a bound: the data-side half of isCensored. */
export function isBoundReading(draw: ProvenancedDraw | null | undefined, key: string): boolean {
  return readingOn(draw, key)?.qualifier != null
}

/** "<10" / ">1500" / "126" — the value with its printed qualifier. */
export function readingValueText(value: number | string, prov: ReadingProvenance | null | undefined): string {
  return `${prov?.qualifier ?? ''}${value}`
}

/** "264–916" / "<39" / ">60", or '' when the report printed no range. */
export function readingRangeText(prov: ReadingProvenance | null | undefined): string {
  if (!prov) return ''
  const { ref_low: lo, ref_high: hi } = prov
  if (lo != null && hi != null) return `${lo}–${hi}`
  if (hi != null) return `<${hi}`
  if (lo != null) return `>${lo}`
  return ''
}

/**
 * Spellings of one unit that the labs print differently; the figures are on the same scale. The
 * second group is what the reports on file print (re-extracted 2026-12-10): the 2021 panels
 * "x1000/uL" and "xmil/uL", the 2025 ones "x10'3/microL", CHW "IU/L" for the enzymes and an eGFR
 * with no "m2". mEq/L equals mmol/L only for a monovalent ion, which is every marker the site
 * stores in mmol/L (sodium, potassium, chloride, CO2).
 */
const UNIT_ALIASES: Record<string, string> = {
  'thousand/ul': 'k/ul',
  'x10e3/ul': 'k/ul',
  '10^3/ul': 'k/ul',
  'million/ul': 'm/ul',
  'x10e6/ul': 'm/ul',
  '10^6/ul': 'm/ul',
  'uiu/ml': 'miu/l',
  'ug/dl': 'mcg/dl',
  'ug/l': 'ng/ml',

  'x1000/ul': 'k/ul',
  'x10\'3/ul': 'k/ul',
  'xmil/ul': 'm/ul',
  'x10\'6/ul': 'm/ul',
  'iu/l': 'u/l',
  'meq/l': 'mmol/l',
  'ml/min/1.73': 'ml/min/1.73m2'
}

/** A unit reduced to what it measures in: case, spacing, µ and the labs' own spellings folded. */
export function unitKey(unit: string | null | undefined): string {
  const u = (unit ?? '').toLowerCase().replace(/\s+/g, '').replace(/[µμ]/g, 'u').replace(/²/g, '2').replace(/microl$/, 'ul')
  return UNIT_ALIASES[u] ?? u
}

/**
 * True when the report printed a reading in a unit that is not the one the site stores the
 * marker in, spellings aside. The extraction converts such a value (a differential in K/uL, a
 * free testosterone in ng/dL), and a conversion is the one step of an upload nothing else checks:
 * the preview says so beside the figure, so it is read against the PDF before it is saved (the
 * prompt audit, PA10). False when either unit is not on file.
 */
export function printedUnitDiffers(prov: ReadingProvenance | null | undefined, storedUnit: string | null | undefined): boolean {
  if (!prov?.unit || !storedUnit) return false
  return unitKey(prov.unit) !== unitKey(storedUnit)
}

/** The range a reading was judged on: the site's catalogue entry for the marker. */
export interface JudgedRange {
  unit: string
  refMin?: number
  refMax?: number
}

/**
 * A note for a reading whose laboratory printed a different reference range from the one the
 * site judged it on, or '' when the two agree or the report printed none. The clinical summary
 * showed the lab's range in its Reference column beside a status judged on the catalogue's, so a
 * ferritin of 35 read "LOW · 30–400" and a CHW differential stored in cells/uL sat beside a range
 * in K/uL (audit #44 item 25). The column now holds the range the status came from; this says what
 * the lab printed. "Inside it" is claimed only for a measured value whose printed unit is known to
 * be the site's — a range in another unit or with no unit on file, or a bound, is quoted and left
 * unjudged.
 */
export function printedRangeNote(value: number, prov: ReadingProvenance | null | undefined, judged: JudgedRange): string {
  const printed = readingRangeText(prov)
  if (!prov || !printed) return ''
  const unitKnown = prov.unit != null || judged.unit === ''
  const sameUnit = unitKnown && unitKey(prov.unit) === unitKey(judged.unit)
  const sameRange = (prov.ref_low ?? null) === (judged.refMin ?? null) && (prov.ref_high ?? null) === (judged.refMax ?? null)
  if (sameRange && (sameUnit || prov.unit == null)) return ''
  const text = `${printed}${prov.unit ? ` ${prov.unit}` : ''}`
  if (!sameUnit || prov.qualifier) return `lab's own range ${text}`
  const inside = (prov.ref_low == null || value >= prov.ref_low) && (prov.ref_high == null || value <= prov.ref_high)
  return inside ? `inside the lab's own range, ${text}` : `lab's own range ${text}`
}

/** "Quest · LC/MS/MS · printed range 264–916 ng/dL · at the instrument ceiling" — for a title or a prompt line. */
export function readingProvenanceText(prov: ReadingProvenance | null | undefined): string {
  if (!prov) return ''
  const range = readingRangeText(prov)
  return [
    prov.lab,
    prov.assay,
    range ? `printed range ${range}${prov.unit ? ` ${prov.unit}` : ''}` : prov.unit ? `printed in ${prov.unit}` : '',
    prov.qualifier === '>' ? 'at the instrument ceiling — a bound, not a measurement' : prov.qualifier === '<' ? 'below the instrument floor — a bound, not a measurement' : '',
    prov.by_hand ? 'figure corrected by hand' : ''
  ].filter(Boolean).join(' · ')
}

/**
 * The lab more than half of a series' readings came from, or null while no lab has that many —
 * readings saved before provenance existed count as unknown, so one labelled draw among ten
 * unlabelled ones is not "the usual lab", it is the one worth naming. A reading from another
 * lab than the usual is the odd one out.
 */
export function usualLab(draws: ReadonlyArray<ProvenancedDraw>, key: string): string | null {
  const counts = new Map<string, number>()
  for (const d of draws) {
    const lab = readingOn(d, key)?.lab
    if (lab) counts.set(lab, (counts.get(lab) ?? 0) + 1)
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]
  return top && top[1] * 2 > draws.length ? top[0] : null
}
