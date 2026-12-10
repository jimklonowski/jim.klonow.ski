import { PSA_HISTORY_SQL, clinicalCalcs, fiveAriOn } from '#shared/utils/clinicalCalcs'
import { readingOn, readingProvenanceText, readingValueText, usualLab, type Readings } from '#shared/utils/labReadings'
import { zSummaryGenerate } from '#shared/utils/schemas'
import { BIOMARKERS } from '../../../app/data/biomarkers'
import { readingNoteFor } from '#shared/utils/labNotes'
import { eventContext } from '#shared/utils/protocolEvents'

interface LabsRow {
  date: string
  fasting: number
  markers: string
  qualitative: string
}

// How many prior draws to include as comparison context — bounds the prompt size.
const MAX_PRIOR_DRAWS = 6

// Protocol context (dose-days per compound, draw timing on the dosing curves, stops and dose
// changes) is server/utils/protocolContext.ts, shared with the DEXA summary.

/** Every earlier draw with a PSA reading, oldest first, as the calculators read a draw. */
async function psaDrawsBefore(db: D1Database, date: string): Promise<Array<{ date: string, markers: Record<string, number | null> }>> {
  const { results } = await db.prepare(PSA_HISTORY_SQL).bind(date).all<{ date: string, psa: number | null }>()
  return (results ?? []).flatMap(r => (typeof r.psa === 'number' ? [{ date: r.date, markers: { psa: r.psa } }] : []))
}

function refRange(key: string): string {
  const meta = BIOMARKERS[key]
  if (!meta) return ''
  if (meta.refMin != null && meta.refMax != null) return `ref ${meta.refMin}-${meta.refMax}`
  if (meta.refMin != null) return `ref >=${meta.refMin}`
  if (meta.refMax != null) return `ref <=${meta.refMax}`
  return ''
}

export default defineEventHandler(async (event) => {
  requireOwner(event)
  await requireUploadPin(event)

  const { date } = await readValidatedJson(event, zSummaryGenerate)

  const db = getDb(event)
  // Fetch only the target draw + comparison window — LIMIT in SQL rather than materializing and
  // JSON-parsing every historical draw only to slice it in JS.
  const { results } = await db.prepare(
    `SELECT date, fasting, markers, qualitative, readings FROM labs_entries WHERE date <= ?1 ORDER BY date DESC LIMIT ${MAX_PRIOR_DRAWS + 1}`
  ).bind(date).all<LabsRow & { readings: string | null }>()

  const rows = (results ?? []).reverse()
  const targetRow = rows.at(-1)
  if (!targetRow || targetRow.date !== date) {
    throw createError({ statusCode: 404, message: `No labs entry found for ${date}` })
  }

  const draws = rows.map(r => ({
    date: r.date,
    fasting: !!r.fasting,
    markers: JSON.parse(r.markers || '{}') as Record<string, number | null>,
    // Per-reading provenance (item 72): the printed bound and the lab ride the history lines.
    readings: JSON.parse(r.readings || '{}') as Readings
  }))

  const target = draws.at(-1)!
  const keys = Object.keys(target.markers).filter(k => target.markers[k] != null)
  if (!keys.length) {
    throw createError({ statusCode: 400, message: 'Entry has no numeric markers to summarize' })
  }

  // A reading with its own note (reading_notes: a censored ceiling, a different assay) gets a
  // dagger in its history line and the note printed below the history. Without this the model
  // read a value censored at an assay's ceiling as a measurement and computed a change against
  // it, and trended one assay's readings against another's.
  const notesOnFile = await loadReadingNotes(db)
  const readingNotes: string[] = []
  const markerLines = keys.map((key) => {
    const meta = BIOMARKERS[key]
    const label = meta?.label ?? key
    const bracket = [meta?.unit, refRange(key)].filter(Boolean).join(' ')
    const head = `${label}${bracket ? ` [${bracket}]` : ''}`
    // The lab is named on a reading only when the series spans more than one (item 72): a CHW
    // value among Quest ones carries its own range and assay.
    const usual = usualLab(draws, key)
    const labs = new Set(draws.map(d => readingOn(d, key)?.lab).filter(Boolean))
    const history = draws
      .filter(d => d.markers[key] != null)
      .map((d) => {
        const prov = readingOn(d, key)
        const note = readingNoteFor(notesOnFile, key, d.date)
        if (note) readingNotes.push(`† ${label} on ${d.date}${note.censored ? ' (censored at the instrument limit)' : ''}: ${note.note}`)
        // A printed bound with no hand note explains itself from the provenance.
        else if (prov?.qualifier) readingNotes.push(`† ${label} on ${d.date} (censored at the instrument limit): the report printed it as ${readingValueText(d.markers[key]!, prov)} — ${readingProvenanceText(prov)}.`)
        const lab = labs.size > 1 && prov?.lab && prov.lab !== usual ? ` (${prov.lab}${prov.assay ? `, ${prov.assay}` : ''})` : ''
        return `${d.date === date ? 'NEW ' : ''}${d.date}: ${readingValueText(d.markers[key]!, prov)}${lab}${note || prov?.qualifier ? ' †' : ''}`
      })
      .join(' -> ')
    return `${head}: ${history}`
  })

  const qualitative = JSON.parse(targetRow.qualitative || '[]') as { name: string, result: string }[]
  const qualitativeBlock = qualitative.length
    ? `\nQualitative results on file for this date:\n${qualitative.map(q => `${q.name}: ${q.result}`).join('\n')}\n`
    : ''

  // The context blocks are independent reads, so they are asked for together: one after another
  // they were a dozen round trips to the database in a row before the model was even called
  // (audit #44 item 51). The planned cycles are read once and shared by the four that want them.
  const cycles = loadCycles(db)
  // The standing schedule (the protocol tables, or the code constants until seeded); the prompt
  // renders it as of the draw date.
  const protocolLoad = Promise.resolve(protocolFor(event))
  const [
    protocolLines, supplementBlock, cycleBlock, vaccineBlock, plannedBlock, phlebotomyBlock,
    protocol, birthRow, psaHistory, pgxBlock, goalsBlock, accutaneBlock, datedEvents, goalStatements
  ] = await Promise.all([
    protocolContext(db, date),
    supplementContext(db, date),
    // Planned-cycle context as of the draw date: an active cycle turns this draw into a
    // checkpoint (compare gating markers against the pre-cycle baseline), an upcoming one makes
    // it the baseline itself.
    cycleContext(db, date, cycles),
    // Shots and dated one-off notes as of the draw date — the difference between "IGF-1 dipped"
    // and "IGF-1 dipped two days after a travel weekend without HGH".
    vaccineContext(db, date),
    // A draw booked for this date (or one that landed within a few days of its plan) carries the
    // questions it was meant to answer, and the summary opens with them.
    plannedDrawContext(db, date),
    // Blood removed on purpose before this draw: the reason a hematocrit fell, and iron lost (item 59).
    phlebotomyContext(db, date, cycles),
    protocolLoad,
    db.prepare('SELECT value FROM profile WHERE key = ?1').bind('birth_date').first<{ value: string }>().catch(() => null),
    // The PSA velocity reads every PSA on file, not the comparison window above: PSA is drawn about
    // once a year, so its previous reading is usually older than the last seven draws, and the
    // summary was told the velocity "needs two PSA readings" while the page beside it printed one
    // (audit #44 item 21). Only the draws that carry a PSA, and only when this one does.
    target.markers.psa != null ? psaDrawsBefore(db, date) : [],
    // The hand-entered drug-gene notes (item 78).
    pgxContext(db),
    // The dated marker goals with their verdicts as of this draw (item 60) — the frame the
    // summary reads the gating markers in, computed here so the model reports it, not re-judges it.
    protocolLoad.then(schedule => markerGoalsContext(db, date, schedule, cycles)),
    // The isotretinoin course as of this draw (item 97): cumulative mg, mg/kg, the lipid window.
    accutaneContext(db, date, cycles),
    // The owner's dated notes and goal statements (migration 0026): the prompt reads the ones in
    // force on the draw date.
    loadProtocolEvents(db),
    loadProtocolGoals(db)
  ])
  const protocolBlock = protocolLines.length ? `\n${protocolLines.join('\n')}\n` : ''
  const eventBlock = eventContext(date, datedEvents)
  // The clinical calculators as of this draw (item 77): the model reports the figures the page
  // shows — PSA doubled on a 5-ARI, FIB-4, the cystatin C eGFR — instead of deriving its own.
  const spans = [...protocol.rules, ...protocol.standing]
  const calcs = clinicalCalcs([...psaHistory, target], target, {
    birthDate: birthRow?.value ?? null,
    fiveAri: d => fiveAriOn(spans, d)
  })
  const calcsBlock = calcs.length
    ? `Clinical calculators as of this draw (deterministic — report these figures as given, do not recompute them):\n${calcs.map(c => c.value != null ? `- ${c.label}: ${c.value}${c.unit ? ` ${c.unit}` : ''} — ${c.reading} (${c.inputs})` : `- ${c.label}: not computable — ${c.missing}`).join('\n')}`
    : ''

  // The wording lives in server/utils/summaryPrompts.ts beside the digest's and the DEXA's.
  const prompt = labsSummaryPrompt({
    date, fasting: target.fasting, protocol, goals: goalStatements, draws, protocolBlock, supplementBlock, cycleBlock, vaccineBlock, eventBlock, plannedBlock, phlebotomyBlock, goalsBlock, accutaneBlock, calcsBlock, pgxBlock, markerLines, readingNotes, qualitativeBlock
  })

  const startedAt = Date.now()
  let response
  try {
    // The beta surface, for `fallbacks`: a model's safety classifiers can decline a request, and
    // Opus 5.5's `bio` one did decline this prompt — a false positive, mid-reasoning over iron
    // and lipids. On the 2026-10-17 draw (2026-12-10) it declined one run in three under the
    // earlier wording and nine in nine under the Markdown wording, each ending in "the model
    // declined" with nothing saved, which is why the summary moved to Fable 5.2 (AI_MODELS).
    // Fable did not decline in three runs, but it has the same classifiers, so the fallback
    // stays: the API re-runs a declined request, inside this same call, on the model Anthropic
    // recommends for that category (Opus 5 for `bio`), and a summary may then be written by
    // that model. `response.model` says which, and it is what the provenance records. A
    // declined attempt plus the re-run took 77-160 s against the 240 s timeout in
    // SUMMARY_CLIENT_OPTIONS.
    response = await createAnthropic(SUMMARY_CLIENT_OPTIONS).beta.messages.create({
      model: AI_MODELS.summary,
      // The old 2048 cap could truncate a summary of a wide panel mid-sentence, and the truncated
      // text was stored as though it were finished. Adaptive thinking shares the max_tokens
      // budget with the prose, hence the headroom.
      max_tokens: 16_000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium' },
      messages: [{ role: 'user', content: prompt }]
    })
  }
  catch (err) {
    throw aiError(err, 'summary')
  }
  // The model that answered: the fallback's when the first one declined.
  const writtenBy = response.model || AI_MODELS.summary
  logAiUsage('summary', writtenBy, response.usage, response.stop_reason, startedAt)
  // A decline that no fallback rescued names its category (stop_details).
  if (response.stop_reason === 'refusal') logWarn('ai', 'summary declined', response.stop_details ?? null)
  assertCompleted(response.stop_reason, 'summary')

  const summary = textOf(response.content)
  if (!summary) {
    throw createError({ statusCode: 502, message: 'Summary generation returned no text' })
  }

  const provenance = { model: writtenBy, promptHash: promptHash(prompt), at: new Date().toISOString() }
  // Audited like every other owner write on the row: a regeneration replaces the prose and its
  // provenance, and a worse rewrite (or a prompt change that regressed) is otherwise gone for good.
  const before = await auditBefore(event, 'labs_entries', date)
  // Only onto the draw this prose describes. A second PDF saved for the same date while this call
  // ran (save-json merges it in and clears the summary) changes the row; written anyway, the
  // slower first summary narrated half the panel over the newer one (audit #43 item 22).
  const res = await db.prepare(`
    UPDATE labs_entries
    SET ai_summary = ?2, ai_summary_model = ?3, ai_summary_prompt_hash = ?4, ai_summary_at = ?5
    WHERE date = ?1 AND markers IS ?6 AND qualitative IS ?7 AND fasting IS ?8
  `).bind(date, summary, provenance.model, provenance.promptHash, provenance.at, targetRow.markers, targetRow.qualitative, targetRow.fasting).run()
  if (!res.meta.changes) {
    throw createError({ statusCode: 409, message: 'The draw changed while this summary was being written — regenerate it' })
  }
  await recordAudit(event, { table: 'labs_entries', key: date, before, summary: `AI summary for the ${date} draw` })

  return { ok: true, date, summary, ...provenance }
})
