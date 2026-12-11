import { zMealRemove } from '#shared/utils/schemas'

// "REMOVE MY FIGURES" (audit #44 item 77): takes back a hand entry for a meal. Until now figures
// typed for a meal could be changed but never removed — a 'manual' row shadows the meal library
// and is never re-estimated, so a wrong one could only be overwritten with other figures.
//
// Only a hand entry goes: the meal then reads from the library when the library has it, and has
// no figures otherwise (the owner enters them again, or asks for an estimate — nothing is asked
// of the model here). The delete and its log entry ride one batch, and the entry's id comes back
// for the toast's Undo.
export default defineEventHandler(async (event) => {
  requireOwner(event)
  const { key } = await readValidatedJson(event, zMealRemove)

  const row = await getDb(event).prepare('SELECT source FROM meal_estimates WHERE key = ?1').bind(key).first<{ source: string }>()
  if (!row) throw createError({ statusCode: 404, message: 'No figures are saved for that meal' })
  if (row.source !== 'manual') throw createError({ statusCode: 409, message: 'Those figures were not entered by hand' })

  const { undo } = await auditedDelete(event, 'meal_estimates', key, before => `removed hand figures for "${String(before.text).trim()}": ${before.kcal} kcal`)
  return { ok: true, key, undo }
})
