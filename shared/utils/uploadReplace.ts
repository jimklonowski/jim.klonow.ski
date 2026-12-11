// What saving an upload would do to a date that already has a row (audit #44 item 76). A second
// PDF for a draw merges into it — a figure it carries replaces the one on file, silently — and a
// second DEXA report replaces the whole scan. The preview now says so before SAVE: which figures
// change (X → Y), which are the same, which are new, and what on file the new report lacks.
//
// Pure: the upload page feeds it the row on file and the extraction on screen. Relative imports
// carry an explicit .ts: tests load this under Node's native type stripping.
import { readingValueText, type Readings } from './labReadings.ts'

export interface FigureReplacement {
  key: string
  was: number
  becomes: number
  /** As printed, bound sign included: "<10", "126". */
  wasText: string
  becomesText: string
  /** The figure on file was corrected by hand: saving puts the extraction's reading over it. */
  wasByHand: boolean
}

export interface ReplacePreview {
  /** On file with another figure (or the same figure under another bound). */
  changed: FigureReplacement[]
  /** On file with exactly this figure. */
  same: string[]
  /** Not on file yet. */
  added: string[]
  /** On file and not in this report: kept by a draw's merge, dropped by a scan's replace. */
  absent: string[]
}

type Figures = Record<string, number | null | undefined>

/**
 * The upload against the row on file, figure by figure. Null and undefined are "no reading" on
 * either side. Provenance, when given, supplies the bound each side was printed with: "<10"
 * replaced by a measured 10 is a change even though the number is the same.
 */
export function replacePreview(onFile: Figures, incoming: Figures, onFileReadings?: Readings | null, incomingReadings?: Readings | null): ReplacePreview {
  const out: ReplacePreview = { changed: [], same: [], added: [], absent: [] }
  const has = (figures: Figures, key: string): boolean => Object.hasOwn(figures, key) && typeof figures[key] === 'number'
  for (const key of Object.keys(incoming)) {
    if (!has(incoming, key)) continue
    const becomes = incoming[key] as number
    if (!has(onFile, key)) {
      out.added.push(key)
      continue
    }
    const was = onFile[key] as number
    const before = onFileReadings && Object.hasOwn(onFileReadings, key) ? onFileReadings[key] : undefined
    const after = incomingReadings && Object.hasOwn(incomingReadings, key) ? incomingReadings[key] : undefined
    if (was === becomes && before?.qualifier === after?.qualifier) out.same.push(key)
    else out.changed.push({ key, was, becomes, wasText: readingValueText(was, before), becomesText: readingValueText(becomes, after), wasByHand: before?.by_hand === true })
  }
  for (const key of Object.keys(onFile)) if (has(onFile, key) && !has(incoming, key)) out.absent.push(key)
  return out
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * The preview in one line, for the notice above the figures. A draw's save merges, so what the
 * new PDF lacks stays; a scan's save replaces the row, so what the new report lacks is lost.
 */
export function replaceSummary(preview: ReplacePreview, kind: 'draw' | 'scan'): string {
  const noun = kind === 'scan' ? ['figure', 'figures'] as const : ['reading', 'readings'] as const
  const parts: string[] = []
  if (preview.changed.length) parts.push(`${count(preview.changed.length, noun[0], noun[1])} will be replaced`)
  if (preview.same.length) parts.push(`${preview.same.length} the same as on file`)
  if (preview.added.length) parts.push(`${preview.added.length} new`)
  if (preview.absent.length) {
    parts.push(kind === 'scan'
      ? `${preview.absent.length} on file ${preview.absent.length === 1 ? 'is' : 'are'} not in this report and will be dropped`
      : `${preview.absent.length} on file ${preview.absent.length === 1 ? 'is' : 'are'} not in this PDF and ${preview.absent.length === 1 ? 'stays' : 'stay'}`)
  }
  return parts.join(' · ')
}

/**
 * Every number under the named top-level groups, keyed by dotted path ("total.body_fat_pct",
 * "regions.arms.fat_lbs", "weight_lbs") — a DEXA scan's nested blocks as one flat map, so a scan
 * is compared the way a draw's markers are.
 */
export function flatFigures(source: Record<string, unknown> | null | undefined, groups: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {}
  const walk = (node: unknown, path: string) => {
    if (typeof node === 'number') {
      if (Number.isFinite(node)) out[path] = node
    }
    else if (node && typeof node === 'object' && !Array.isArray(node)) {
      for (const [k, v] of Object.entries(node)) walk(v, `${path}.${k}`)
    }
  }
  if (source) for (const group of groups) walk(source[group], group)
  return out
}

/** Writes one number at a dotted path of a nested record, creating the blocks on the way. */
export function setFigureAt(target: Record<string, unknown>, path: string, value: number): void {
  const parts = path.split('.')
  let node = target
  for (const part of parts.slice(0, -1)) {
    if (part === '__proto__' || part === 'constructor' || part === 'prototype') return
    const next = Object.hasOwn(node, part) ? node[part] : undefined
    if (!next || typeof next !== 'object' || Array.isArray(next)) node[part] = {}
    node = node[part] as Record<string, unknown>
  }
  const leaf = parts.at(-1)!
  if (leaf === '__proto__' || leaf === 'constructor' || leaf === 'prototype') return
  node[leaf] = value
}

/** Removes the number at a dotted path; a block left empty stays (the save reads it as none). */
export function removeFigureAt(target: Record<string, unknown>, path: string): void {
  const parts = path.split('.')
  let node: unknown = target
  for (const part of parts.slice(0, -1)) {
    if (!node || typeof node !== 'object' || !Object.hasOwn(node, part)) return
    node = (node as Record<string, unknown>)[part]
  }
  const leaf = parts.at(-1)!
  if (node && typeof node === 'object' && Object.hasOwn(node, leaf)) Reflect.deleteProperty(node, leaf)
}
