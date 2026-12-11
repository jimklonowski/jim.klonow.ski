// One lab reading corrected by hand (audit #44 item 76). An extraction can misread a figure, and
// until now the only fixes were re-uploading the PDF (a paid read that may misread it again) or
// hand-editing JSON. A correction changes one reading of one draw: the value, whether the report
// printed it as a bound, or — for a figure filed under the wrong marker — removes it.
//
// What the report printed beside the value (lab, unit, range, source PDF) stays: the paper has
// not changed, only the site's reading of it. The reading is marked `by_hand`, so the next person
// to look can tell a figure someone typed from one the extraction read.
//
// Pure, so the endpoint (server/api/labs/correct.post.ts) and the tests share it. Relative
// imports carry an explicit .ts: tests load this under Node's native type stripping.
import { readingValueText, type Qualifier, type Readings } from './labReadings.ts'

export interface ReadingCorrection {
  key: string
  /** The corrected figure, in the unit the site stores the marker in; null removes the reading. */
  value: number | null
  /** '<' or '>' when the report printed a bound, null for a measurement; absent leaves it as it is. */
  qualifier?: Qualifier | null
}

export interface DrawFigures {
  markers: Record<string, number | null | undefined>
  readings: Readings
}

export type CorrectionOutcome
  = | { status: 'missing' }
    | { status: 'unchanged' }
    | {
      status: 'changed'
      markers: Record<string, number>
      readings: Readings
      /** The reading as it was and as it is now, each as printed ("<10", "126"); `now` null when removed. */
      was: string
      now: string | null
    }

/**
 * The draw with one reading corrected. 'missing' when the draw has no such reading — a correction
 * edits what is there and never adds a marker the report did not carry — and 'unchanged' when the
 * figure and its bound are already what was asked for, so nothing is written, logged or cleared.
 */
export function correctReading(draw: DrawFigures, correction: ReadingCorrection): CorrectionOutcome {
  const { key } = correction
  const current = Object.hasOwn(draw.markers, key) ? draw.markers[key] : undefined
  if (typeof current !== 'number') return { status: 'missing' }
  const prov = Object.hasOwn(draw.readings, key) ? draw.readings[key] : undefined
  const was = readingValueText(current, prov)
  const markers: Record<string, number> = {}
  for (const [k, v] of Object.entries(draw.markers)) if (typeof v === 'number' && k !== key) markers[k] = v
  const readings: Readings = Object.fromEntries(Object.entries(draw.readings).filter(([k]) => k !== key))

  if (correction.value == null) return { status: 'changed', markers, readings, was, now: null }

  const qualifier = correction.qualifier === undefined ? prov?.qualifier : correction.qualifier ?? undefined
  if (correction.value === current && qualifier === prov?.qualifier) return { status: 'unchanged' }
  const { qualifier: _old, ...rest } = prov ?? {}
  markers[key] = correction.value
  readings[key] = { ...rest, ...(qualifier ? { qualifier } : {}), by_hand: true }
  return { status: 'changed', markers, readings, was, now: readingValueText(correction.value, readings[key]) }
}

/** "Ferritin 2026-10-17: 35 → 53" / "… : 35 removed" — the audit entry and the confirmation. */
export function correctionSummary(label: string, date: string, outcome: { was: string, now: string | null }): string {
  return outcome.now == null ? `${label} ${date}: ${outcome.was} removed` : `${label} ${date}: ${outcome.was} → ${outcome.now}`
}

/**
 * A typed figure as a number, or null when it is not one. Blank is null (never 0: `Number('')`
 * is 0, and a cleared field must not become a reading of zero), and so is anything with a unit,
 * a bound sign or a second number in it — the bound has its own control.
 */
export function parseFigure(text: string | number | null | undefined): number | null {
  if (typeof text === 'number') return Number.isFinite(text) ? text : null
  const t = (text ?? '').trim().replace(/,(?=\d{3}(\D|$))/g, '')
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}
