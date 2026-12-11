import { correctReading, correctionSummary } from '#shared/utils/labCorrection'
import type { Readings } from '#shared/utils/labReadings'
import { zLabsCorrect } from '#shared/utils/schemas'

// One reading of one draw corrected by hand (audit #44 item 76): the figure, whether it is a
// bound, or its removal. Owner and upload PIN, like every other write to the lab record.
//
// The stored figure is taken as typed, in the unit the site stores the marker in. The K/uL guard
// the upload runs (normalizeAbsDifferential) is NOT applied: it judges a whole differential by
// its neutrophil count and rescales all five, which is right for a report read in one go and
// wrong for one typed figure — correcting neutrophils alone would rescale the other four.
//
// The draw's AI summary is cleared, as a re-save clears it: the prose narrated the old figure.
// The write and its audit entry ride one batch — a correction that could not be undone from
// /tools/data would be a figure changed with no record of what it was.
const COLUMNS = ['markers', 'readings', 'ai_summary', 'ai_summary_model', 'ai_summary_prompt_hash', 'ai_summary_at'] as const

export default defineEventHandler(async (event) => {
  requireOwner(event)
  await requireUploadPin(event)

  const body = await readValidatedJson(event, zLabsCorrect)
  if (!STORABLE_MARKER_KEYS.has(body.key)) {
    throw createError({ statusCode: 400, message: 'Not a marker the site stores' })
  }

  const db = getDb(event)
  const before = await db.prepare('SELECT * FROM labs_entries WHERE date = ?1').bind(body.date).first<Record<string, unknown>>()
  if (!before) throw createError({ statusCode: 404, message: 'No draw on that date' })

  const outcome = correctReading({
    markers: JSON.parse((before.markers as string) || '{}') as Record<string, number>,
    readings: JSON.parse((before.readings as string | null) || '{}') as Readings
  }, body)
  if (outcome.status === 'missing') throw createError({ statusCode: 404, message: 'That draw has no such reading' })
  if (outcome.status === 'unchanged') return { ok: true, changed: false, date: body.date, key: body.key }

  const summary = correctionSummary(labMarkerLabel(body.key), body.date, outcome)
  const update = db.prepare(`
    UPDATE labs_entries SET markers = ?2, readings = ?3,
      ai_summary = NULL, ai_summary_model = NULL, ai_summary_prompt_hash = NULL, ai_summary_at = NULL
    WHERE date = ?1
  `).bind(body.date, JSON.stringify(outcome.markers), Object.keys(outcome.readings).length ? JSON.stringify(outcome.readings) : null)
  const audit = auditStatement(event, { table: 'labs_entries', key: body.date, before, columns: COLUMNS, summary })
  await db.batch(audit ? [update, audit] : [update])

  return {
    ok: true,
    changed: true,
    date: body.date,
    key: body.key,
    was: outcome.was,
    now: outcome.now,
    summary,
    /** The draw had an AI summary and no longer does: the page offers to write it again. */
    summaryCleared: before.ai_summary != null
  }
})
