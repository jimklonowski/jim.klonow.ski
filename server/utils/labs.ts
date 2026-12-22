import { BIOMARKERS } from '../../app/data/biomarkers'

// Sanitizers for anything that reaches labs_entries / dexa_entries by way of a model reading a
// PDF. A lab report is third-party content: process-pdf hands it to Claude inside the same turn
// as the extraction instructions, so a crafted PDF can steer what comes back. The owner reviews
// the preview before saving, but review is not a boundary — these are.

/**
 * Marker keys the site can actually store and display. Derived from the biomarker catalogue the
 * UI renders, minus the computed ones (Trig/HDL, HOMA-IR, remnant cholesterol, free T %), which
 * are recalculated from their inputs at read time and must never be written.
 */
export const STORABLE_MARKER_KEYS: ReadonlySet<string> = new Set(
  Object.entries(BIOMARKERS).filter(([, meta]) => !meta.computed).map(([key]) => key)
)

/** A marker's name as the pages print it, for an audit line; the key itself when unknown. */
export function labMarkerLabel(key: string): string {
  return Object.hasOwn(BIOMARKERS, key) ? BIOMARKERS[key]!.label : key
}

/** R2 object keys are stored bare and served through the authenticated proxy by exact key. */
const SAFE_PDF_NAME = /^[\w][\w .()+-]{0,120}\.pdf$/i

/**
 * No figure at all: null, or a blank string. A blank must be caught before the numeric coercion
 * below — `Number('')` is 0, which is finite, so a cleared field in a hand-edited JSON was stored
 * as a reading of 0 and flagged LOW (audit #43 item 3).
 */
function isAbsent(raw: unknown): boolean {
  return raw == null || (typeof raw === 'string' && raw.trim() === '')
}

/**
 * Only known marker keys, only finite numbers. A value arriving as a string ("4.8") is coerced,
 * since a report's own formatting is not worth failing a whole extraction over; a blank one is
 * no reading (skipped, like null); anything else is dropped. Returns the rejected keys so the
 * caller can say what it ignored.
 */
export function sanitizeMarkers(input: unknown): { markers: Record<string, number>, dropped: string[] } {
  const markers: Record<string, number> = {}
  const dropped: string[] = []
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { markers, dropped }

  for (const [key, raw] of Object.entries(input as Record<string, unknown>)) {
    if (!STORABLE_MARKER_KEYS.has(key)) {
      dropped.push(key)
      continue
    }
    if (isAbsent(raw)) continue
    const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw.trim()) : Number.NaN
    if (Number.isFinite(value)) markers[key] = value
    else dropped.push(key)
  }
  return { markers, dropped }
}

/**
 * Every DEXA figure the site stores, as a dotted path into the row's JSON columns. The extraction
 * schema's enum (process-pdf) and the save sanitizer below read this one list, so a figure the
 * model can name is a figure the pages can show, and nothing else gets written.
 */
export const DEXA_FIELDS: readonly string[] = [
  'weight_lbs',
  ...['body_fat_pct', 'total_mass_lbs', 'fat_mass_lbs', 'lean_mass_lbs', 'bmc_lbs', 'fat_free_lbs'].map(f => `total.${f}`),
  ...['arms', 'legs', 'trunk'].flatMap(r => ['fat_pct', 'fat_lbs', 'lean_lbs'].map(f => `regions.${r}.${f}`)),
  ...['android', 'gynoid'].flatMap(r => ['fat_pct', 'fat_lbs'].map(f => `regions.${r}.${f}`)),
  'vat.volume_in3', 'vat.fat_mass_lbs',
  'ag_ratio',
  'bone_density.total_bmd', 'bone_density.t_score', 'bone_density.z_score',
  'symmetry.right_arm_lean', 'symmetry.left_arm_lean', 'symmetry.right_leg_lean', 'symmetry.left_leg_lean'
]
const DEXA_PATHS: ReadonlySet<string> = new Set(DEXA_FIELDS)

type Figures = Record<string, number>

export interface SanitizedDexa {
  total: Figures
  regions: Record<string, Figures>
  vat: Figures | null
  bone_density: Figures | null
  symmetry: Figures | null
  ag_ratio: number | null
  dropped: string[]
}

/**
 * The nested twin of sanitizeMarkers for a DEXA save: only the paths in DEXA_FIELDS, only finite
 * numbers (a numeric string is coerced, like a marker). Every figure is optional — the pages read
 * them that way — but a string, an object or an invented key where a number belongs would still
 * be a crash at read time, and a hand-edited JSON can carry any of those. A block with nothing
 * left in it is null (stored as NULL), not `{}`. Returns the paths it refused.
 */
export function sanitizeDexa(input: Record<string, unknown>): SanitizedDexa {
  const dropped: string[] = []
  const figure = (path: string, raw: unknown): number | null => {
    if (isAbsent(raw)) return null
    if (!DEXA_PATHS.has(path)) {
      dropped.push(path)
      return null
    }
    const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw.trim()) : Number.NaN
    if (Number.isFinite(value)) return value
    dropped.push(path)
    return null
  }
  const block = (prefix: string, raw: unknown): Figures => {
    const out: Figures = {}
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      if (raw != null) dropped.push(prefix)
      return out
    }
    for (const [key, v] of Object.entries(raw as Record<string, unknown>)) {
      const value = figure(`${prefix}.${key}`, v)
      if (value != null) out[key] = value
    }
    return out
  }
  const orNull = (figures: Figures) => (Object.keys(figures).length ? figures : null)

  const regions: Record<string, Figures> = {}
  if (input.regions && typeof input.regions === 'object' && !Array.isArray(input.regions)) {
    for (const [region, raw] of Object.entries(input.regions as Record<string, unknown>)) {
      const figures = block(`regions.${region}`, raw)
      if (Object.keys(figures).length) regions[region] = figures
    }
  }
  else if (input.regions != null) {
    dropped.push('regions')
  }

  return {
    total: block('total', input.total),
    regions,
    vat: orNull(block('vat', input.vat)),
    bone_density: orNull(block('bone_density', input.bone_density)),
    symmetry: orNull(block('symmetry', input.symmetry)),
    ag_ratio: figure('ag_ratio', input.ag_ratio),
    dropped
  }
}

/**
 * The fasting flag a bloodwork save stores. A draw that was fasting stays fasting: a later one-off
 * add-on panel (an IGF-1 re-test, say) is non-fasting by nature, and letting it replace the flag
 * silently relabeled the glucose and lipids already stored for that date. But a flag the owner
 * flipped by hand on the upload page (`fasting_set`) is a correction and wins either way — the OR
 * alone made a draw wrongly saved as fasting impossible to fix (audit #43 item 4).
 */
export function mergedFasting(existing: boolean, body: { fasting?: boolean, fasting_set?: boolean }): boolean {
  if (body.fasting_set === true) return body.fasting === true
  return existing || body.fasting === true
}

/** Bounded {name, result} pairs; anything without both as non-empty strings is discarded. */
export function sanitizeQualitative(input: unknown): Array<{ name: string, result: string }> {
  if (!Array.isArray(input)) return []
  return input
    .slice(0, 40)
    .map((q) => {
      if (!q || typeof q !== 'object') return null
      const { name, result } = q as Record<string, unknown>
      if (typeof name !== 'string' || typeof result !== 'string') return null
      const trimmed = { name: name.trim().slice(0, 120), result: result.trim().slice(0, 400) }
      return trimmed.name && trimmed.result ? trimmed : null
    })
    .filter((q): q is { name: string, result: string } => q !== null)
}

/**
 * A lab PDF's object key: a flat "[Description]-[YYYY-MM-DD].pdf"-style name. Nothing else in the
 * labs bucket may leave through the PDF proxy — it also holds prefixed objects (demo/seed.json,
 * backups/d1/…), and the proxy's single path segment decodes %2F, so without this check any
 * friend or doctor session could fetch the weekly database backup by guessing its name.
 */
export function isLabPdfKey(key: string): boolean {
  return SAFE_PDF_NAME.test(key) && !key.includes('/') && !key.includes('\\')
}

export function sanitizeSources(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  return [...new Set(input.filter((s): s is string => typeof s === 'string' && isLabPdfKey(s)))].slice(0, 20)
}

/**
 * The entries of a save's `sources` that sanitizeSources would leave out. The save refuses on any:
 * it used to drop them without a word, so the 2026-12-19 draw was stored with no PDF at all and
 * the page gave no sign of it.
 */
export function refusedSources(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  return input.filter(s => typeof s !== 'string' || !isLabPdfKey(s)).map(s => String(s).slice(0, 140))
}

/**
 * Builds "[YYYY-MM-DD]-[Description]-[hash8].pdf" from an arbitrary uploaded filename, stripping
 * any date-like text or old hash suffix already in it first, so re-running an extraction (or
 * re-uploading a file saved from the PDF proxy) never doubles either one up. The content hash
 * keeps two different same-day reports with the same portal filename on two different keys —
 * without it, previewing the second silently replaced the first draw's stored PDF — while a
 * byte-identical re-upload still lands on the identical key.
 *
 * The description is cut down to the characters isLabPdfKey allows, so a key this writes is always
 * one the save keeps and the proxy serves. It used to carry the upload's name as it came: a comma,
 * an ampersand or an accented letter went into the bucket, and the save then refused that key.
 */
export function buildPdfFilename(originalName: string, date: string | null, contentHash: string): string {
  const base = originalName
    .replace(/\.pdf$/i, '')
    // Accents off their letters (é → e), "&" spelled out, apostrophes closed up; anything else
    // outside the safe set becomes a space.
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*&\s*/g, ' and ')
    .replace(/['\u2018\u2019]/g, '')
    .replace(/[^\w .()+-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\d{4}-\d{2}-\d{2}[-_ ]*/, '')
    .replace(/[-_ ]*\d{4}-\d{2}-\d{2}$/, '')
    .replace(/[-_ ]*[0-9a-f]{8}$/i, '')
    .replace(/\d{4}$/, '')
    // A key starts with a letter or a digit (SAFE_PDF_NAME); without a date the description leads.
    .replace(/^[^A-Za-z0-9]+/, '')
    .replace(/[-_ ]+$/, '')
    .slice(0, 80)
    .replace(/[-_ ]+$/, '') || 'LabResult'
  return `${date ? `${date}-` : ''}${base}-${contentHash}.pdf`
}

// Orphan PDFs (audit #43 item 45). process-pdf stores the PDF at PREVIEW time, on purpose (the
// saved row may only ever point at a key the server itself wrote), so a preview that was never
// saved left its file in the bucket for good. The weekly audit:purge task sweeps them: only bare
// top-level `.pdf` keys are candidates (isLabPdfKey — the bucket also holds backups/d1/… and
// demo/seed.json under prefixes), only ones older than PDF_GRACE_DAYS (a preview still on screen
// is hours old at most), and only ones absent from every `sources` array of both tables.

const PDF_GRACE_DAYS = 7
const DAY_MS = 86_400_000

/** Every lab-PDF key some draw or scan still names, both tables. */
async function referencedPdfKeys(db: D1Database): Promise<Set<string>> {
  const refs = new Set<string>()
  for (const table of ['labs_entries', 'dexa_entries']) {
    const { results } = await db.prepare(`SELECT sources FROM ${table}`).all<{ sources: string | null }>()
    for (const r of results ?? []) {
      for (const key of JSON.parse(r.sources || '[]') as unknown[]) if (typeof key === 'string') refs.add(key)
    }
  }
  return refs
}

/** Removes the unreferenced, old-enough lab PDFs; returns how many went. Pages through the bucket. */
export async function purgeOrphanPdfs(db: D1Database, bucket: R2Bucket, now: number): Promise<number> {
  const refs = await referencedPdfKeys(db)
  const cutoff = now - PDF_GRACE_DAYS * DAY_MS
  const orphans: string[] = []
  let cursor: string | undefined
  do {
    const page = await bucket.list({ cursor, limit: 1000 })
    for (const obj of page.objects) {
      if (isLabPdfKey(obj.key) && !refs.has(obj.key) && obj.uploaded.getTime() < cutoff) orphans.push(obj.key)
    }
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  // R2 deletes up to 1000 keys per call.
  for (let i = 0; i < orphans.length; i += 1000) await bucket.delete(orphans.slice(i, i + 1000))
  return orphans.length
}
