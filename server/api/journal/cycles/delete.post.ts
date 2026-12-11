import { zIdOnly } from '#shared/utils/schemas'

// Hard delete — for abandoned drafts and mistakes. A cycle that actually ran should instead
// get actual_end set via save, so it survives as history for the dossier and the AI prompts.
// The delete and its audit entry are one transaction (auditedDelete), so /tools/data can always
// put it back.
//
// The goals that gate the cycle are not deleted with it: their `cycle_id` is cleared by the
// foreign key (ON DELETE SET NULL) and they stand on as plain goals. That write is logged too,
// one entry per goal holding only the link, so the toast's Undo — and the history — puts the
// cycle back WITH its GO / NO-GO gate (audit #44 item 77). A planned draw booked as one of the
// cycle's checkpoints keeps its `cycle_id` (no foreign key), so it needs nothing.
export default defineEventHandler(async (event) => {
  requireOwner(event)

  const { id } = await readValidatedJson(event, zIdOnly)
  const { results: goals } = await getDb(event).prepare('SELECT * FROM marker_goals WHERE cycle_id = ?1 ORDER BY id').bind(id).all<Record<string, unknown>>()
  const { undo } = await auditedDelete(event, 'cycles', id, before => String(before.name), [], before => (goals ?? []).map(goal => ({
    table: 'marker_goals' as const,
    key: goal.id as number,
    before: goal,
    columns: ['cycle_id'],
    summary: `${before.name} deleted: the goal on ${goal.marker} no longer gates it`
  })))

  return { ok: true, undo }
})
