// What the day form's save writes, merged against the row as it stands (audit #42 item 1's
// three-way merge, shared/utils/journalMerge.ts), with the row read the way the form read it.
//
// The form loads a day through /api/journal/list, where HRV is Whoop's overnight figure when
// there is one (PREFERRED_HRV_SQL) and the row's own otherwise. The merge used to compare that
// loaded figure with the row's stored one — Apple's — so on any day the two differ it concluded
// the HRV had "been added while this page was open", and said so on every single save. And on a
// day whose row had no HRV of its own it wrote Whoop's figure into the journal column, which
// PREFERRED_HRV_SQL's own note says is left alone. So: the merge sees the row as the form saw
// it, and an HRV the form did not touch goes back exactly as the row holds it.
import { mergeDaySave, type DayLogFields, type MergedDaySave } from '#shared/utils/journalMerge'

/**
 * `form` merged against `base` (what the form loaded) and the day's row as it stands now. Null
 * when the day has no row yet: there is nothing to keep, and the form is the day.
 */
export async function mergeDayAgainstRow(db: D1Database, date: string, form: DayLogFields, base: DayLogFields): Promise<MergedDaySave | null> {
  const row = await db.prepare(`SELECT *, ${PREFERRED_HRV_SQL} AS preferred_hrv FROM journal_entries WHERE date = ?1`).bind(date).first<Record<string, unknown>>()
  if (!row) return null
  return mergeDaySave(form, base, parseJournalRow(row), { hrv: (row.hrv as number | null) ?? null })
}
