import type { H3Event } from 'h3'
import type { PeptideEntry } from '#shared/types/journal'
import { mergeRules } from '#shared/utils/cycles'
import { shiftDays } from '#shared/utils/dates'
import {
  APPEND_DOSE_SQL, REPEAT_GUARD_MINUTES, clockMinus, doseEntry, dueDoseFor, duePlan, dueDoseLabel, dueTapMessage, oneDoseMessage, resolveCompound,
  type DoseDay, type DueDose, type DuePlan
} from '#shared/utils/dueDoses'
import { ruleActiveOn, type ProtocolRule } from '#shared/utils/protocolRules'
import { localToday } from '#shared/utils/time'
import { recordAudit } from './audit'
import { loadCycles } from './cycleContext'
import { getDb } from './db'
import { protocolFor } from './protocolLoader'

// One tap on the dose log (audit #44 item 72): the write behind the home page's DUE chips
// (`POST /api/journal/dose`, a session) and `POST /api/quick/dose` (the quick-log token). What
// is due, how much and when is shared/utils/dueDoses.ts; this reads the schedule and the recent
// log, appends, and says what it did. Each dose is appended by one guarded statement
// (APPEND_DOSE_SQL), so a replayed or doubled tap adds nothing, and the whole tap is one audit
// entry over the `peptides` column: undoing it on /tools/data takes back exactly its doses.

/** How far back the log is read for the last dose, the usual time and the "usual" compounds. */
const DOSE_HISTORY_DAYS = 120

export interface DoseTap {
  date: string
  time: string
  /** One dose of this compound; absent = everything the schedule has due now. */
  compound?: string
  /** Where the tap came from, for the audit line: "one tap" on the site, "quick-log" by token. */
  source: string
}

export interface DoseTapResult {
  date: string
  time: string
  /** The doses this tap wrote. */
  appended: PeptideEntry[]
  /** Due later in the day: left for their own tap. */
  later: DueDose[]
  /** The day's doses as they now stand. */
  peptides: PeptideEntry[]
  message: string
}

const dosesOf = (json: unknown): PeptideEntry[] => JSON.parse((json as string | null | undefined) || '[]') as PeptideEntry[]

/**
 * What "due" is read from, as of `date`: the standing rules merged with the cycles, and the dose
 * log's last DOSE_HISTORY_DAYS days (oldest first, `date` included). The tap and the status line
 * (server/utils/quickStatus.ts) read the same two things, so they cannot disagree.
 */
export async function loadDoseContext(event: H3Event, date: string): Promise<{ rules: ProtocolRule[], entries: DoseDay[] }> {
  const db = getDb(event)
  const [protocol, cycles, history] = await Promise.all([
    protocolFor(event),
    loadCycles(db),
    db.prepare('SELECT date, peptides FROM journal_entries WHERE date >= ?1 AND date <= ?2 AND peptides != \'[]\' ORDER BY date ASC')
      .bind(shiftDays(date, -DOSE_HISTORY_DAYS), date).all<{ date: string, peptides: string }>()
  ])
  return {
    rules: mergeRules(protocol.rules, cycles),
    entries: (history.results ?? []).map(r => ({ date: r.date, peptides: dosesOf(r.peptides) }))
  }
}

export async function logDoseTap(event: H3Event, tap: DoseTap): Promise<DoseTapResult> {
  const db = getDb(event)
  const { date, time } = tap
  const { rules, entries } = await loadDoseContext(event, date)
  const dayWord = date === localToday() ? 'today' : `on ${date}`

  let plan: DuePlan | null = null
  let targets: DueDose[]
  if (tap.compound) {
    const compound = resolveCompound(tap.compound, rules, entries)
    const dose = dueDoseFor(entries, compound, date, rules.find(r => r.compound === compound && ruleActiveOn(r, date)) ?? null, time)
    if (!dose) throw createError({ statusCode: 422, message: `"${tap.compound}" has no scheduled amount and no earlier dose to copy. Log it on the site once, and a tap can repeat it.` })
    targets = [dose]
  }
  else {
    plan = duePlan({ rules, entries, date, time })
    targets = plan.due.filter(d => d.now)
  }

  // The day as it stands, read directly: a failed read fails the tap before anything is written
  // (see dayRow in the quick-log route — a null here would log the write as the day's creation).
  const before = targets.length ? await db.prepare('SELECT * FROM journal_entries WHERE date = ?1').bind(date).first<Record<string, unknown>>() : null
  const held = dosesOf(before?.peptides)
  // A due tap is stopped by a dose of the compound the plan did not see (a doubled tap — the
  // evening dose beside the morning one is what it was planned for); a named one only by a dose
  // in the last few minutes (a second capsule that evening is a real dose, the same tag twice is not).
  const since = tap.compound ? clockMinus(time, REPEAT_GUARD_MINUTES) : ''
  for (const dose of targets) {
    await db.prepare(APPEND_DOSE_SQL).bind(date, JSON.stringify(doseEntry(dose, time)), dose.compound, since, tap.compound ? 1 : dose.taken + 1).run()
  }
  const after = dosesOf((await db.prepare('SELECT peptides FROM journal_entries WHERE date = ?1').bind(date).first<{ peptides: string }>())?.peptides)

  // What this tap added: each target the day holds one more of, at this tap's time.
  const count = (list: PeptideEntry[], compound: string) => list.filter(p => p.compound === compound && p.time === time).length
  const written = targets.filter(d => count(after, d.compound) > count(held, d.compound))
  if (written.length) {
    await recordAudit(event, {
      table: 'journal_entries', key: date, before, columns: ['peptides'],
      summary: `+ ${written.map(d => dueDoseLabel(d, false)).join(', ')} on ${date} (${tap.source})`
    })
  }

  // The day as the tap left it: the morning dose in, the evening one is what is "later" now.
  const planAfter = plan && written.length
    ? duePlan({ rules, entries: [...entries.filter(e => e.date !== date), { date, peptides: after }], date, time })
    : plan
  const message = plan
    ? dueTapMessage(written, plan, dayWord, planAfter!)
    : oneDoseMessage(targets[0]!, written.length > 0, after.findLast(p => p.compound === targets[0]!.compound && (p.time ?? '') >= since)?.time)
  return {
    date,
    time,
    appended: written.map(d => doseEntry(d, time)),
    later: planAfter ? planAfter.due.filter(d => !d.now) : [],
    peptides: after,
    message
  }
}
