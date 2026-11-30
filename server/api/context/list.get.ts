import type { ContextNotes } from '#shared/utils/contextNotes'

// Everything on file for /tools/context: the dated events, the goal statements and the reading
// notes, with their ids. Owner only — the full prose is here, and no other role is sent it (the
// charts get an event's dates and label through /api/labs/notes; a draw carries its own reading
// notes on /api/labs/list).
export default defineEventHandler(async (event): Promise<ContextNotes> => {
  requireOwner(event)
  const db = getDb(event)
  const [events, goals, readings] = await Promise.all([loadProtocolEvents(db), loadProtocolGoals(db), loadReadingNoteRows(db)])
  return { events, goals, readings }
})
