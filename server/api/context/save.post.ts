import { CONTEXT_TABLES } from '#shared/utils/contextNotes'
import { zContextSave } from '#shared/utils/schemas'

// Insert (no id) or update (id present) a dated event, a goal statement or a reading note
// (migration 0026). Owner only: this is what the prompts are told, in the owner's words.
//
// The history entry names the kind and its date, never the prose.
export default defineEventHandler(async (event) => {
  requireOwner(event)
  const input = await readValidatedJson(event, zContextSave)
  const db = getDb(event)
  const table = CONTEXT_TABLES[input.kind]
  const now = new Date().toISOString()

  let summary: string
  let update: D1PreparedStatement
  let insert: D1PreparedStatement
  if (input.kind === 'event') {
    summary = `dated note ${input.from}${input.label ? ` (${input.label})` : ''}`
    update = db.prepare('UPDATE protocol_events SET from_date = ?2, to_date = ?3, relevance_days = ?4, label = ?5, note = ?6 WHERE id = ?1')
      .bind(input.id ?? null, input.from, input.to, input.relevanceDays ?? null, input.label, input.note)
    insert = db.prepare('INSERT INTO protocol_events (from_date, to_date, relevance_days, label, note, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(input.from, input.to, input.relevanceDays ?? null, input.label, input.note, now)
  }
  else if (input.kind === 'goal') {
    summary = `goal stated ${input.from}`
    update = db.prepare('UPDATE protocol_goals SET from_date = ?2, note = ?3 WHERE id = ?1').bind(input.id ?? null, input.from, input.note)
    insert = db.prepare('INSERT INTO protocol_goals (from_date, note, created_at) VALUES (?1, ?2, ?3)').bind(input.from, input.note, now)
  }
  else {
    summary = `reading note ${input.marker} ${input.date}`
    // A note belongs to a reading that exists: the pages find it by the draw's exact date, so one
    // typed a day off would be saved and never shown.
    const draw = await db.prepare('SELECT json_extract(markers, ?2) AS value FROM labs_entries WHERE date = ?1').bind(input.date, `$.${input.marker}`).first<{ value: number | null }>()
    if (!draw) throw createError({ statusCode: 400, message: `There is no draw on ${input.date}.` })
    if (draw.value == null) throw createError({ statusCode: 400, message: `The ${input.date} draw has no reading for that marker.` })
    update = db.prepare('UPDATE reading_notes SET marker = ?2, date = ?3, censored = ?4, note = ?5 WHERE id = ?1')
      .bind(input.id ?? null, input.marker, input.date, input.censored ? 1 : 0, input.note)
    insert = db.prepare('INSERT INTO reading_notes (marker, date, censored, note, created_at) VALUES (?1, ?2, ?3, ?4, ?5)')
      .bind(input.marker, input.date, input.censored ? 1 : 0, input.note, now)
  }

  try {
    if (input.id != null) {
      const before = await auditBefore(event, table, input.id)
      const res = await update.run()
      // No row by that id (deleted in another tab): the save changed nothing, and must not say ok.
      if (!res.meta.changes) throw createError({ statusCode: 404, message: 'That entry no longer exists. Reload the page.' })
      await recordAudit(event, { table, key: input.id, before, summary })
      return { ok: true, id: input.id }
    }
    const result = await insert.run()
    await recordAudit(event, { table, key: result.meta.last_row_id, before: null, summary })
    return { ok: true, id: result.meta.last_row_id }
  }
  catch (err) {
    // One note per marker per draw (the unique index): a second is an edit of the first.
    if (/UNIQUE constraint failed/i.test(err instanceof Error ? err.message : String(err))) {
      throw createError({ statusCode: 409, message: 'That reading already has a note. Edit it instead.' })
    }
    throw err
  }
})
