// The write behind putting a before-image back from /tools/data (server/utils/audit.ts,
// restoreAudit — audit #43 item 1).
//
// It used to be `INSERT OR REPLACE`, which SQLite carries out by DELETING the row in the way and
// inserting a new one — and D1 enforces foreign keys, so that delete fired `ON DELETE CASCADE`:
// reverting an edit to a protocol item silently removed every one of its versions (the dose
// history), with nothing logged to bring them back. An upsert updates the row in place, so no
// child row ever sees a delete. Every audited table keys on its PRIMARY KEY, which is the conflict
// target. Binds ?1…?N = the columns in order. Plain TS so the test can run it against the real
// schema in node:sqlite.

export function restoreUpsertSql(table: string, keyCol: string, cols: readonly string[]): string {
  const values = cols.map((_, i) => `?${i + 1}`).join(', ')
  const sets = cols.filter(c => c !== keyCol).map(c => `${c} = excluded.${c}`)
  // A snapshot holding only the key has nothing to update; re-creating the row is all it can do.
  const onConflict = sets.length ? `DO UPDATE SET ${sets.join(', ')}` : 'DO NOTHING'
  return `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${values}) ON CONFLICT(${keyCol}) ${onConflict}`
}

/**
 * The same write for a column-scoped image over a row that is still there: an UPDATE of those
 * columns alone, with the upsert's binds (?1…?N = the columns in order, the key among them). The
 * upsert cannot carry it on every table — its INSERT half is checked against the table's NOT NULL
 * columns before the conflict is ever looked at, so an image holding only a goal's `cycle_id`
 * was refused for lacking the goal's marker (audit #44 item 77). Null when the image holds
 * nothing but the key.
 */
export function restoreUpdateSql(table: string, keyCol: string, cols: readonly string[]): string | null {
  const sets = cols.map((c, i) => (c === keyCol ? null : `${c} = ?${i + 1}`)).filter(s => s != null)
  const key = cols.indexOf(keyCol)
  if (!sets.length || key < 0) return null
  return `UPDATE ${table} SET ${sets.join(', ')} WHERE ${keyCol} = ?${key + 1}`
}
