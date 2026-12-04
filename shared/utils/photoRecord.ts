// What the photo library says about a record nobody is looking at (audit #44 item 69). Two rules:
//
//   photoSetRecency — while a course makes its own set the page's default (the acne set, during
//     isotretinoin), the standing set is the one a session quietly stops including. Nothing is
//     scheduled; the pages just say how old that record is, and which of its regions lag.
//   photoPairs — a compound whose effect is read off photos (a hair-loss medication: hairline and
//     crown) gets the frame from before it started beside the newest one, on its dossier.
//
// One staleness rule for every set: the course page's STALE_PHOTO_DAYS, and its photoStrip does
// the per-region reading. Pure; tests/photoRecord.test.mjs.
//
// Relative imports carry an explicit .ts: tests load this under Node's native type stripping.
import { photoStrip } from './accutane.ts'
import { diffDays } from './dates.ts'
import { photoCategoryLabel, type PhotoCategory } from './photoCategories.ts'
import { PHOTO_SETS, photoSet, type PhotoSetKey } from './photoSets.ts'

interface DatedPhoto { id: number, date: string, category: string }

/**
 * The sets a day's default steers away from: when the default is a set a running cycle owns,
 * the standing sets (owned by no compound). Empty while the default is itself a standing set —
 * then nothing is being steered anywhere.
 */
export function sidelinedPhotoSets(defaultSet: PhotoSetKey): PhotoSetKey[] {
  if (photoSet(defaultSet).compounds.length === 0) return []
  return PHOTO_SETS.filter(s => s.compounds.length === 0).map(s => s.key)
}

export interface PhotoSetRecency {
  set: PhotoSetKey
  label: string
  /** The most recent day any of the set's regions was shot; null when none ever was. */
  lastSession: string | null
  daysSince: number | null
  /** No session inside the staleness window. */
  stale: boolean
  /**
   * Regions that were not in the last session and are themselves past the window — the hairline
   * a chest-and-arms session skipped. A region never shot is not a habit that lapsed: left out.
   */
  lagging: Array<{ category: string, daysAgo: number }>
}

/** How old a set's record is as of `today`, over the whole library. */
export function photoSetRecency(setKey: PhotoSetKey, photos: readonly DatedPhoto[], today: string): PhotoSetRecency {
  const set = photoSet(setKey)
  const strip = photoStrip(photos, set.categories, today)
  const lagging = strip.regions
    .filter(r => r.latest != null && r.stale && r.latest.date !== strip.lastSession)
    .map(r => ({ category: r.category, daysAgo: r.daysAgo! }))
  return { set: setKey, label: set.label, lastSession: strip.lastSession, daysSince: strip.daysSince, stale: strip.stale, lagging }
}

/** Whether the line is a warning: the set has gone past the window, or a region of it has. */
export function photoSetRecencyWarns(r: PhotoSetRecency): boolean {
  return r.stale || r.lagging.length > 0
}

/** "Physique set: last shot Nov 2 · 32 d ago · due". `fmt` prints a date. */
export function photoSetRecencyText(r: PhotoSetRecency, fmt: (date: string) => string): string {
  if (!r.lastSession) return `${r.label} set: never shot`
  const ago = r.daysSince === 0 ? 'today' : `${r.daysSince} d ago`
  const lagging = r.lagging.map(l => `${photoCategoryLabel(l.category).toLowerCase()} ${l.daysAgo} d ago`)
  return [`${r.label} set: last shot ${fmt(r.lastSession)}`, `${ago}${r.stale ? ' · due' : ''}`, ...(lagging.length ? [lagging.join(', ')] : [])].join(' · ')
}

/** The photo regions that are a compound's own record. */
export interface CompoundPhotoRegions {
  label: string
  compounds: readonly string[]
  categories: readonly PhotoCategory[]
}

// The 5-alpha reductase inhibitors are taken for the hair, and the hair is what the hairline
// and crown frames show. (The isotretinoin course has its own page and its own strip.)
export const COMPOUND_PHOTO_REGIONS: readonly CompoundPhotoRegions[] = [
  { label: 'HAIRLINE · CROWN', compounds: ['Finasteride', 'Dutasteride'], categories: ['hairline', 'crown'] }
]

export function compoundPhotoRegions(compound: string): CompoundPhotoRegions | null {
  return COMPOUND_PHOTO_REGIONS.find(r => r.compounds.includes(compound)) ?? null
}

export interface PhotoPair<P> {
  category: string
  /** The frame to compare from; null with fewer than two photos of the region. */
  before: P | null
  /** The newest frame; null when the region was never shot. */
  latest: P | null
  /** Photos of the region on file. */
  count: number
  /** Days from `before` to `latest`. */
  daysApart: number | null
  /** Whether `before` is a true baseline: shot on or before the day the compound started. */
  baseline: boolean
}

/**
 * Per region, the frame to compare from and the newest one. With `since` (the day the compound
 * started) the "before" is the last photo on or before it — the baseline. With no photo that
 * old, or no start on file, the earliest photo stands in and `baseline` is false: the pair then
 * shows change over the library, not change on the compound.
 */
export function photoPairs<P extends DatedPhoto>(photos: readonly P[], categories: readonly string[], since: string | null): PhotoPair<P>[] {
  return categories.map((category) => {
    const mine = photos.filter(p => p.category === category).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
    const latest = mine.at(-1) ?? null
    const prior = since ? mine.filter(p => p.date <= since).at(-1) ?? null : null
    const first = prior ?? mine[0] ?? null
    const before = first && latest && first.id !== latest.id ? first : null
    return {
      category,
      before,
      latest,
      count: mine.length,
      daysApart: before && latest ? diffDays(before.date, latest.date) : null,
      baseline: before != null && prior != null
    }
  })
}
