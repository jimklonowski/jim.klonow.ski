import type { H3Event } from 'h3'
import type { AuditEntry } from '#shared/types/audit'
import { restoreUpdateSql, restoreUpsertSql } from '#shared/utils/auditRestore'
// Explicit, not auto-imported: tests/auditKeys.test.mjs runs restoreAudit under plain node.
import { isForeignKeyError } from './db'

// The write audit log (audit_log, migration 0003). Each owner write to a tracked table records
// the row as it was BEFORE the write, which is what makes deletes and overwrites recoverable:
// /tools/data lists the history and puts any entry's before-image back. That replaces a
// `deleted_at` column on every table — soft delete would have meant filtering every read the
// digests, the ask context and the trends make, where one missed WHERE would resurrect data.
//
// Only owner writes are logged. Demo sessions write to the sandbox (reset nightly); the webhook,
// Whoop sync and digests are machines re-deriving data that has its own source. A logging
// failure never fails the write it describes.

/** Tracked tables and their primary key column. Restore touches nothing outside this list. */
export const AUDIT_KEYS = {
  journal_entries: 'date',
  labs_entries: 'date',
  dexa_entries: 'date',
  vials: 'id',
  vaccinations: 'id',
  // Blood out, against the hematocrit campaign (audit #43 item 59).
  phlebotomies: 'id',
  cycles: 'id',
  // Dated marker goals (audit #43 item 60).
  marker_goals: 'id',
  pgx_notes: 'id',
  planned_draws: 'id',
  progress_photos: 'id',
  profile: 'key',
  // The protocol (the protocol plan, P7). Deleting an item logs each of its versions too, so a
  // restore is the item first, then its versions.
  protocol_items: 'id',
  protocol_versions: 'id',
  // A hand-entered figure for a meal (correct.post.ts): the one meal_estimates write a person
  // makes; model rows are regenerable and not logged.
  meal_estimates: 'key',
  // The owner's own label figures for a drink (migration 0024).
  drink_labels: 'key',
  // The hand-written context (migration 0026): dated events, goal statements, reading notes.
  protocol_events: 'id',
  protocol_goals: 'id',
  reading_notes: 'id',
  // A saved /ask conversation (audit #43 item 44). Its turns are not a table of their own here:
  // the delete folds them into the thread's before-image as `messages`, and restoring the thread
  // re-inserts them (restoreAudit) — a conversation came back whole or not at all.
  ask_threads: 'id'
} as const

export type AuditTable = keyof typeof AUDIT_KEYS

/**
 * Tables that were tracked once and no longer exist, with why their old entries cannot be put
 * back. `supplements` stayed in AUDIT_KEYS after migration 0014 dropped it, so restoring one of
 * its entries passed the "restorable table" check and then read a table that is not there: a 500
 * (audit #44 item 40). The entries stay in the history; the reason says where the data lives now.
 * tests/auditKeys.test.mjs holds AUDIT_KEYS to the schema, so the next dropped table lands here.
 */
export const RETIRED_AUDIT_TABLES: Readonly<Record<string, string>> = {
  supplements: 'supplements moved to the protocol page'
}

/**
 * Tracked tables whose rows other tracked rows hang off with `ON DELETE CASCADE`. A restore that
 * removes the parent (undoing its creation) takes the children with it, so it logs each child as
 * deleted first — the same entries the protocol page's own delete writes, restorable in turn.
 */
const AUDIT_CHILDREN: Partial<Record<AuditTable, { table: AuditTable, fk: string }>> = {
  protocol_items: { table: 'protocol_versions', fk: 'item_id' }
}

export type AuditAction = AuditEntry['action']

type Row = Record<string, unknown>

function auditing(event: H3Event): boolean {
  return getAuth(event)?.role === 'owner'
}

async function currentRow(db: D1Database, table: AuditTable, key: string | number): Promise<Row | null> {
  return db.prepare(`SELECT * FROM ${table} WHERE ${AUDIT_KEYS[table]} = ?1`).bind(key).first<Row>()
}

/** The row as it stands, read just before a write changes it. Null when absent or not auditing. */
export async function auditBefore(event: H3Event, table: AuditTable, key: string | number | null | undefined): Promise<Row | null> {
  if (!auditing(event) || key == null) return null
  try {
    return await currentRow(getDb(event), table, key)
  }
  catch (err) {
    logError('audit', `could not read ${table} ${key}`, err)
    return null
  }
}

interface AuditWrite {
  table: AuditTable
  key: string | number
  before: Row | null
  summary: string
  deleted?: boolean
  /**
   * The write touched only these columns: the logged before-image is them and the key, not the
   * whole row (scopedImage). For the single-column writes — a pour, a drink, one meal slot.
   */
  columns?: readonly string[]
}

/**
 * Logs a write that has just happened. `before` is what auditBefore returned; the action follows
 * from it (no before = create) unless `deleted` says the row is gone. Returns the entry's id —
 * what a delete hands back so its toast can offer Undo — or null when nothing was logged.
 */
export async function recordAudit(event: H3Event, entry: AuditWrite): Promise<number | null> {
  const stmt = auditStatement(event, entry)
  if (!stmt) return null
  try {
    return auditIdOf(await stmt.run())
  }
  catch (err) {
    logError('audit', `could not record write on ${entry.table} ${entry.key}`, err)
    return null
  }
}

/** The id of the audit_log row an INSERT just wrote, from its D1 result; null when it has none. */
export function auditIdOf(result: { meta?: { last_row_id?: number } } | null | undefined): number | null {
  const id = result?.meta?.last_row_id
  return typeof id === 'number' && Number.isInteger(id) && id > 0 ? id : null
}

/**
 * What a delete endpoint returns as `undo`: the history entries it wrote, in the order a restore
 * must take them (a parent before its children). Empty for a session that is not audited (the
 * demo sandbox) or when the log entry could not be written — then there is nothing to undo from,
 * and the page shows the plain toast.
 */
export function undoIds(...ids: Array<number | null | undefined>): number[] {
  return ids.filter((id): id is number => typeof id === 'number')
}

/**
 * The same log entry as a prepared statement, for a handler that must commit its write and its
 * audit row in one db.batch — the photo delete uses this, where a logged-nowhere delete would
 * mean files the purge task never collects AND an undo that never existed. Null when the session
 * isn't audited.
 */
export function auditStatement(event: H3Event, entry: AuditWrite): D1PreparedStatement | null {
  if (!auditing(event)) return null
  const action: AuditAction = entry.deleted ? 'delete' : entry.before ? 'update' : 'create'
  return insertAudit(getDb(event), action, entry.table, entry.key, scopedImage(entry.table, entry.before, entry.columns), entry.summary)
}

/**
 * Deletes one row and logs it in ONE transaction, the way the photo delete always did. The other
 * delete handlers ran DELETE then recordAudit as two statements, behind an auditBefore that turns
 * a failed read into null — so a D1 hiccup on either side left a delete with no entry to undo it
 * from (audit #43 item 44). Here the before-image is read directly (a failed owner read throws,
 * never nulls), a missing row is a 404 before anything is written, and the delete and its log
 * entry ride one db.batch: both land or neither does. `extra` statements (a child table's
 * cleanup) join the same batch. Returns the row as it was, and `undo`: the log entry's id for
 * the page's Undo (audit #44 item 77), empty when the session is not audited.
 *
 * `also` names the writes the delete makes to OTHER rows through a foreign key — a cycle's goals
 * lose their `cycle_id` (ON DELETE SET NULL) — as the caller read those rows just before. Each is
 * logged in the same batch, and its entry follows the row's own in `undo`, so the Undo puts the
 * row back and then the links to it. `undo` is all of them or none: a cycle back without the
 * goals that gated it is not the cycle that was deleted.
 */
export async function auditedDelete(event: H3Event, table: AuditTable, key: string | number, summary: (before: Row) => string, extra: D1PreparedStatement[] = [], also?: (before: Row) => AuditWrite[]): Promise<{ before: Row, undo: number[] }> {
  const db = getDb(event)
  const before = await currentRow(db, table, key)
  if (!before) throw createError({ statusCode: 404, message: 'Not found' })
  const del = db.prepare(`DELETE FROM ${table} WHERE ${AUDIT_KEYS[table]} = ?1`).bind(key)
  const audit = auditStatement(event, { table, key, before, deleted: true, summary: summary(before) })
  if (!audit) {
    await db.batch([...extra, del])
    return { before, undo: [] }
  }
  const linked = (also?.(before) ?? []).map(entry => auditStatement(event, entry)).filter(stmt => stmt != null)
  const results = await db.batch([...extra, del, audit, ...linked])
  const ids = results.slice(extra.length + 1).map(auditIdOf)
  return { before, undo: ids.every(id => id != null) ? undoIds(...ids) : [] }
}

/** The key a column-scoped before-image names its columns under. Not a column of any table, so a restore skips it. */
export const AUDIT_SCOPE_KEY = '_columns'

/**
 * The before-image of a write that touched only `columns`: those, the key, and their names under
 * AUDIT_SCOPE_KEY. Every water tap used to log the whole day row — its meals, doses, notes and
 * every earlier pour — fifteen or so times a day, kept a year (audit #44 item 52). And the undo is
 * the better for it: restoreAudit writes back only the columns an image holds, so undoing a pour
 * from this morning puts the water list back and leaves the meals logged since alone, where the
 * whole-row image rolled the entire day back.
 */
export function scopedImage(table: AuditTable, before: Row | null, columns?: readonly string[]): Row | null {
  if (!before || !columns?.length) return before
  const key = AUDIT_KEYS[table]
  const image: Row = { [key]: before[key] }
  for (const column of columns) image[column] = before[column] ?? null
  image[AUDIT_SCOPE_KEY] = [...columns]
  return image
}

function insertAudit(db: D1Database, action: AuditAction, table: AuditTable, key: string | number, before: Row | null, summary: string): D1PreparedStatement {
  return db.prepare(`
    INSERT INTO audit_log (at, action, table_name, row_key, summary, before)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6)
  `).bind(new Date().toISOString(), action, table, String(key), summary.slice(0, 200), before ? JSON.stringify(before) : null)
}

// --- history + restore ---

interface AuditRow {
  id: number
  at: string
  action: AuditAction
  table_name: string
  row_key: string
  summary: string | null
  before: string | null
  restored_at: string | null
  purged_at: string | null
  /** The listing's read of AUDIT_SCOPE_KEY out of `before`: a JSON array, or null. */
  scoped?: string | null
}

function blockedReason(row: AuditRow, purgedPhotos?: ReadonlySet<string>): string | null {
  if (row.restored_at) return 'already restored'
  // Own keys only: the name comes from a stored row, and `'toString' in {}` is true.
  if (Object.hasOwn(RETIRED_AUDIT_TABLES, row.table_name)) return RETIRED_AUDIT_TABLES[row.table_name]!
  if (!Object.hasOwn(AUDIT_KEYS, row.table_name)) return 'not a restorable table'
  // Undoing an upload means removing its files too; the photos page's delete does that.
  if (row.table_name === 'progress_photos' && row.action === 'create') return 'delete it from the photos page'
  // Once ANY entry for a photo is purged its files are gone, so every entry that would put the
  // row back (an old reframe, a flip) is dead too — not just the delete entry that was marked.
  if (row.purged_at || (row.table_name === 'progress_photos' && purgedPhotos?.has(row.row_key))) {
    return 'its files were removed after 30 days'
  }
  return null
}

// Explicit columns: `before` is the full row snapshot (a labs row carries its AI summary), and
// the list reads up to 500 entries only to show metadata.
// The scope of a column-scoped image is read out in SQL, so the image itself still stays put.
const LIST_COLUMNS = `id, at, action, table_name, row_key, summary, restored_at, purged_at, CASE WHEN json_valid(before) THEN json_extract(before, '$.${AUDIT_SCOPE_KEY}') END AS scoped`

function scopeOf(scoped: string | null | undefined): string[] | null {
  if (!scoped) return null
  try {
    const parsed: unknown = JSON.parse(scoped)
    return Array.isArray(parsed) && parsed.length && parsed.every(c => typeof c === 'string') ? parsed as string[] : null
  }
  catch {
    return null
  }
}

export async function listAudit(db: D1Database, limit: number, before?: number): Promise<AuditEntry[]> {
  const [entriesRes, purgedRes] = await db.batch([
    before == null
      ? db.prepare(`SELECT ${LIST_COLUMNS} FROM audit_log ORDER BY id DESC LIMIT ?1`).bind(limit)
      : db.prepare(`SELECT ${LIST_COLUMNS} FROM audit_log WHERE id < ?2 ORDER BY id DESC LIMIT ?1`).bind(limit, before),
    db.prepare(`SELECT DISTINCT row_key FROM audit_log WHERE table_name = 'progress_photos' AND purged_at IS NOT NULL`)
  ])
  const purgedPhotos = new Set(((purgedRes?.results ?? []) as Array<{ row_key: string }>).map(r => r.row_key))
  return (((entriesRes?.results ?? []) as AuditRow[])).map(r => ({
    id: r.id,
    at: r.at,
    action: r.action,
    table: r.table_name,
    key: r.row_key,
    summary: r.summary,
    restoredAt: r.restored_at,
    columns: scopeOf(r.scoped),
    blocked: blockedReason(r, purgedPhotos)
  }))
}

/**
 * Puts an entry's before-image back: re-inserts a deleted row, reverts an update (later edits to
 * that row are overwritten — the restore is logged, so it can be undone in turn), or removes a
 * row the entry created. The restore itself becomes a new entry holding what it replaced — and
 * when the restore's effect IS a delete, it's logged as one, so a photo removed this way still
 * enters the purge task's `action = 'delete'` scan instead of its files living in R2 forever.
 * `photos` is the photos bucket, for refusing to resurrect a row whose files are already gone.
 */
export async function restoreAudit(db: D1Database, id: number, photos: R2Bucket): Promise<{ table: string, key: string }> {
  const row = await db.prepare('SELECT * FROM audit_log WHERE id = ?1').bind(id).first<AuditRow>()
  if (!row) throw createError({ statusCode: 404, message: 'No such history entry' })

  // The list blocks photo entries once any entry for that photo is purged; enforce it here too.
  const purged = row.table_name === 'progress_photos'
    ? await db.prepare(`SELECT 1 FROM audit_log WHERE table_name = 'progress_photos' AND row_key = ?1 AND purged_at IS NOT NULL`).bind(row.row_key).first()
    : null
  const blocked = blockedReason(row, purged ? new Set([row.row_key]) : undefined)
  if (blocked) throw createError({ statusCode: 409, message: `Can't restore: ${blocked}` })

  const table = row.table_name as AuditTable
  const keyCol = AUDIT_KEYS[table]
  const target = row.before ? JSON.parse(row.before) as Row : null
  const now = await currentRow(db, table, row.row_key)

  const at = new Date().toISOString()
  let write: D1PreparedStatement
  // Log entries for the child rows a deleting restore cascades away, written before the delete.
  const childLogs: D1PreparedStatement[] = []
  // Child rows a restoring restore puts back after the parent (a thread's turns).
  const childWrites: D1PreparedStatement[] = []
  if (!target) {
    // The entry created the row (or a restore re-created it): restoring removes it.
    if (!now) throw createError({ statusCode: 409, message: 'Can\'t restore: that row is already gone' })
    const children = AUDIT_CHILDREN[table]
    if (children) {
      const { results } = await db.prepare(`SELECT * FROM ${children.table} WHERE ${children.fk} = ?1`).bind(row.row_key).all<Row>()
      const parent = typeof now.name === 'string' ? now.name : `${table} ${row.row_key}`
      for (const child of results ?? []) {
        const childKey = child[AUDIT_KEYS[children.table]] as string | number
        const summary = `undid #${row.id}: ${parent}: version from ${child.from_date ?? 'the start'}`
        childLogs.push(db.prepare(`
          INSERT INTO audit_log (at, action, table_name, row_key, summary, before)
          VALUES (?1, 'delete', ?2, ?3, ?4, ?5)
        `).bind(at, children.table, String(childKey), summary.slice(0, 200), JSON.stringify(child)))
      }
    }
    write = db.prepare(`DELETE FROM ${table} WHERE ${keyCol} = ?1`).bind(row.row_key)
  }
  else {
    if (row.action === 'delete' && now) {
      throw createError({ statusCode: 409, message: 'Can\'t restore: a row with the same key exists now' })
    }
    // Re-creating a photo row is only meaningful while its files still exist — the purge marks
    // the delete entry it collects, but an older reframe/flip entry could otherwise resurrect a
    // row whose image is long gone.
    if (table === 'progress_photos' && !now && typeof target.r2_key === 'string') {
      const file = await photos.head(target.r2_key)
      if (!file) throw createError({ statusCode: 409, message: 'Can\'t restore: its files were removed after 30 days' })
    }
    // Only columns the table still has — the schema may have moved on since the entry was written.
    const { results: info } = await db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>()
    const known = new Set((info ?? []).map(c => c.name))
    const cols = Object.keys(target).filter(c => known.has(c))
    // A thread's turns rode along in its before-image (not a column): they go back in after the
    // thread row, in the same batch, with their original ids.
    if (table === 'ask_threads' && Array.isArray(target.messages)) {
      for (const m of target.messages as Array<Record<string, unknown>>) {
        childWrites.push(db.prepare(`
          INSERT INTO ask_messages (id, thread_id, role, content, model, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
        `).bind(m.id, row.row_key, m.role, m.content, m.model ?? null, m.created_at))
      }
    }
    if (!cols.includes(keyCol)) throw createError({ statusCode: 409, message: 'Can\'t restore: the saved row has no key' })
    // An upsert, never INSERT OR REPLACE: REPLACE deletes the row first, and that delete cascades
    // to its children (audit #43 item 1 — a protocol item's versions). `messages` is a thread's
    // before-image extra, not a column, and `cols` already excludes it.
    // A column-scoped image over a row that is still there is an UPDATE of those columns: the
    // upsert's INSERT half would have to satisfy every NOT NULL column with an image holding two.
    const inPlace = now && Array.isArray(target[AUDIT_SCOPE_KEY]) ? restoreUpdateSql(table, keyCol, cols) : null
    write = db.prepare(inPlace ?? restoreUpsertSql(table, keyCol, cols)).bind(...cols.map(c => target[c] ?? null))
  }

  // One transaction: the row change, the log of what it replaced, and the entry marked done.
  // A deleting restore is logged as a delete (with the removed row as its before-image): same
  // undo semantics, and the photo purge task recognizes it.
  const logAction: AuditAction = target ? 'restore' : 'delete'
  const summary = `${target ? 'restored' : 'undid'} #${row.id}: ${row.summary ?? ''}`.slice(0, 200)
  try {
    await db.batch([
      ...childLogs,
      write,
      ...childWrites,
      db.prepare(`
        INSERT INTO audit_log (at, action, table_name, row_key, summary, before)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6)
      `).bind(at, logAction, table, row.row_key, summary, now ? JSON.stringify(now) : null),
      db.prepare('UPDATE audit_log SET restored_at = ?2 WHERE id = ?1').bind(row.id, at)
    ])
  }
  catch (err) {
    // A version whose protocol item is gone: the batch rolled back, nothing changed.
    if (isForeignKeyError(err)) {
      throw createError({ statusCode: 409, message: 'Can\'t restore: the row it belongs to is gone — restore that first' })
    }
    // A column-scoped image whose row has since been deleted: a few columns cannot re-create it.
    if (target && !now && /NOT NULL constraint failed/i.test(err instanceof Error ? err.message : String(err))) {
      throw createError({ statusCode: 409, message: 'Can\'t restore: the row it changed is gone — restore that first' })
    }
    throw err
  }
  return { table, key: row.row_key }
}
