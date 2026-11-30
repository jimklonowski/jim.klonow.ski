// The owner's hand-written context as rows (migration 0026, audit #44 item 58): the dated events,
// the goal statements and the per-reading notes, with the ids /tools/context edits them by. The
// shapes the prompts and the charts read are unchanged (ProtocolEvent, ProtocolGoal, ReadingNote);
// a row is that shape plus where it lives.
//
// Nothing here is the content. The content is in the database and nowhere in the repository,
// which is public: these notes say where the owner travelled, what was prescribed, and what a
// draw came back at.
//
// Relative imports carry an explicit .ts: tests load this under Node's native type stripping.
import type { ReadingNote, ReadingNotes } from './labNotes.ts'
import type { ProtocolEvent, ProtocolGoal } from './protocolEvents.ts'

export type EventRow = ProtocolEvent & { id: number }
export type GoalRow = ProtocolGoal & { id: number }
/** A reading note with the marker it belongs to (in ReadingNotes the marker is the key). */
export type ReadingNoteRow = ReadingNote & { id: number, marker: string }

/** GET /api/context/list — everything on file, each list oldest first. */
export interface ContextNotes {
  events: EventRow[]
  goals: GoalRow[]
  readings: ReadingNoteRow[]
}

export const EMPTY_CONTEXT_NOTES: ContextNotes = { events: [], goals: [], readings: [] }

export type ContextKind = 'event' | 'goal' | 'reading'

/** The table behind each kind. */
export const CONTEXT_TABLES = {
  event: 'protocol_events',
  goal: 'protocol_goals',
  reading: 'reading_notes'
} as const satisfies Record<ContextKind, string>

/** The rows as the lookups read them: keyed by marker, each marker's notes in date order. */
export function indexReadingNotes(rows: readonly ReadingNoteRow[]): ReadingNotes {
  const out: ReadingNotes = {}
  for (const r of [...rows].sort((a, b) => a.date.localeCompare(b.date))) {
    const note: ReadingNote = { date: r.date, note: r.note, ...(r.censored ? { censored: true } : {}) }
    ;(out[r.marker] ??= []).push(note)
  }
  return out
}
