import { CONTEXT_TABLES } from '#shared/utils/contextNotes'
import { zContextDelete } from '#shared/utils/schemas'

// Hard delete of a dated event, a goal statement or a reading note; the change history keeps the
// row, so /tools/data can put it back (auditedDelete makes the delete and its entry one
// transaction). Owner only.
export default defineEventHandler(async (event) => {
  requireOwner(event)
  const { kind, id } = await readValidatedJson(event, zContextDelete)
  const { undo } = await auditedDelete(event, CONTEXT_TABLES[kind], id, before =>
    kind === 'event'
      ? `dated note ${before.from_date}`
      : kind === 'goal'
        ? `goal stated ${before.from_date}`
        : `reading note ${before.marker} ${before.date}`)
  return { ok: true, undo }
})
