import { indexReadingNotes, type EventRow, type GoalRow, type ReadingNoteRow } from '#shared/utils/contextNotes'
import type { ReadingNotes } from '#shared/utils/labNotes'
import { isMissingTable } from './db'

// The owner's hand-written context, read from its tables (migration 0026, audit #44 item 58): the
// dated events and the goal statements the prompts read, and the notes on single readings the
// labs pages and the prompts read. These were constants under server/data/ until the repository
// being public made that the wrong place for them.
//
// A database without the tables yet has none on file — and only then. Any other failure
// propagates, like the other prompt loaders (audit #44 item 36): a recap written during a D1 blip
// must fail and be written again, not be stored without the note that explains its week.

async function rowsOf(db: D1Database, sql: string): Promise<Array<Record<string, unknown>>> {
  try {
    const { results } = await db.prepare(sql).all()
    return (results ?? []) as Array<Record<string, unknown>>
  }
  catch (err) {
    if (isMissingTable(err)) return []
    throw err
  }
}

export function parseEventRow(r: Record<string, unknown>): EventRow {
  return {
    id: r.id as number,
    from: r.from_date as string,
    ...(r.to_date ? { to: r.to_date as string } : {}),
    ...(r.relevance_days != null ? { relevanceDays: Number(r.relevance_days) } : {}),
    ...(r.label ? { label: r.label as string } : {}),
    note: r.note as string
  }
}

export function parseGoalRow(r: Record<string, unknown>): GoalRow {
  return { id: r.id as number, from: r.from_date as string, note: r.note as string }
}

export function parseReadingNoteRow(r: Record<string, unknown>): ReadingNoteRow {
  return {
    id: r.id as number,
    marker: r.marker as string,
    date: r.date as string,
    note: r.note as string,
    ...(r.censored ? { censored: true } : {})
  }
}

/** Every dated event, oldest first. */
export async function loadProtocolEvents(db: D1Database): Promise<EventRow[]> {
  return (await rowsOf(db, 'SELECT * FROM protocol_events ORDER BY from_date ASC, id ASC')).map(parseEventRow)
}

/** Every goal statement, oldest first — goalContext takes the latest one stated by its date. */
export async function loadProtocolGoals(db: D1Database): Promise<GoalRow[]> {
  return (await rowsOf(db, 'SELECT * FROM protocol_goals ORDER BY from_date ASC, id ASC')).map(parseGoalRow)
}

/** Every reading note as a row, by draw date then marker. */
export async function loadReadingNoteRows(db: D1Database): Promise<ReadingNoteRow[]> {
  return (await rowsOf(db, 'SELECT * FROM reading_notes ORDER BY date ASC, marker ASC')).map(parseReadingNoteRow)
}

/** The reading notes keyed by marker, as readingNotesOn / readingNoteFor / isCensoredOn read them. */
export async function loadReadingNotes(db: D1Database): Promise<ReadingNotes> {
  return indexReadingNotes(await loadReadingNoteRows(db))
}
