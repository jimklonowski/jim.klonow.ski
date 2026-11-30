import { readingNotesOn } from '#shared/utils/labNotes'

export default defineEventHandler(async (event) => {
  const auth = requireLabsAuth(event)

  const range = dateRange(event, 'date')
  const rows = await listRows(event, `SELECT * FROM labs_entries ${range.where} ORDER BY date ASC`, parseLabsRow, { binds: range.binds })
  // The owner's per-draw assay notes ride on their draw (audit #43 item 48) — the prose stays
  // out of the client bundle and every reader of a draw has its caveats in hand. They are rows
  // (reading_notes, migration 0026); the demo sandbox has its own, empty table, and is not
  // asked at all.
  const readingNotes = auth.role === 'demo' ? {} : await loadReadingNotes(getDb(event))
  const entries = rows.map((row) => {
    const notes = readingNotesOn(readingNotes, row.date)
    return notes ? { ...row, notes } : row
  })
  return withEtag(event, entries)
})
