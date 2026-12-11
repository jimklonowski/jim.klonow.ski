import { zSummaryGenerate } from '#shared/utils/schemas'
import { diffDays, shiftDays } from '#shared/utils/dates'
import { eventContext } from '#shared/utils/protocolEvents'

// The DEXA counterpart of /api/labs/generate-summary: narrates the newest scan against the ones
// before it and stores the prose on the row with its provenance. The upload page calls it right
// after a scan saves; the DEXA page's regen button calls it again.

// Scans fed to the prompt as comparison context, the new one included — bounds the prompt size.
const MAX_SCANS = 6
// Daily readings (scale weight from the journal, Withings body fat from Apple Health) averaged
// over this many days up to each scan, so the DEXA can be squared with what the bathroom scale
// was saying that week rather than a single morning's reading.
const DAILY_WINDOW_DAYS = 7
// Training window before a first scan, when there is no previous scan to count from.
const BASELINE_TRAINING_DAYS = 90

interface ScanRow {
  date: string
  weight_lbs: number
  total: string
  regions: string
  vat: string | null
  ag_ratio: number | null
  bone_density: string | null
  symmetry: string | null
}

interface Region {
  fat_pct?: number
  fat_lbs?: number
  lean_lbs?: number
}

const num = (v: unknown, decimals = 1) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(decimals) : '—')

function describeScan(row: ScanRow, isNew: boolean): string[] {
  const total = JSON.parse(row.total || '{}') as Record<string, number>
  const regions = JSON.parse(row.regions || '{}') as Record<string, Region | undefined>
  const vat = row.vat ? JSON.parse(row.vat) as Record<string, number> : null
  const bone = row.bone_density ? JSON.parse(row.bone_density) as Record<string, number> : null
  const symmetry = row.symmetry ? JSON.parse(row.symmetry) as Record<string, number> : null

  const region = (key: string) => {
    const r = regions[key]
    if (!r) return null
    const lean = r.lean_lbs != null ? ` / ${num(r.lean_lbs)} lean` : ''
    return `${key} ${num(r.fat_pct)}% / ${num(r.fat_lbs)} fat${lean}`
  }

  const lines = [
    `${isNew ? 'NEW ' : ''}${row.date}: scale weight ${num(row.weight_lbs)} · DEXA total ${num(total.total_mass_lbs)} · fat ${num(total.fat_mass_lbs)} (${num(total.body_fat_pct)}%) · lean ${num(total.lean_mass_lbs)} · BMC ${num(total.bmc_lbs)} · fat-free ${num(total.fat_free_lbs)}`,
    `  regions (fat% / fat lbs / lean lbs): ${['arms', 'legs', 'trunk', 'android', 'gynoid'].map(region).filter(Boolean).join('; ')}`
  ]
  const extras = [
    vat ? `VAT ${num(vat.volume_in3, 2)} in³ (${num(vat.fat_mass_lbs, 2)} lbs)` : null,
    row.ag_ratio != null ? `A/G ${num(row.ag_ratio, 2)}` : null,
    bone ? `total-body BMD ${num(bone.total_bmd, 3)} g/cm² (T ${num(bone.t_score)}, Z ${num(bone.z_score)})` : null
  ].filter(Boolean)
  if (extras.length) lines.push(`  ${extras.join(' · ')}`)
  if (symmetry) {
    lines.push(`  lean symmetry (lbs): arms R ${num(symmetry.right_arm_lean)} / L ${num(symmetry.left_arm_lean)}; legs R ${num(symmetry.right_leg_lean)} / L ${num(symmetry.left_leg_lean)}`)
  }
  return lines
}

/** What the scale and the Withings readings averaged in the week up to a scan — null when neither has data. */
async function dailyContext(db: D1Database, date: string): Promise<string | null> {
  const from = shiftDays(date, -(DAILY_WINDOW_DAYS - 1))
  const [scale, withings] = await Promise.all([
    db.prepare('SELECT AVG(weight_lbs) AS avg, COUNT(weight_lbs) AS n FROM journal_entries WHERE date >= ?1 AND date <= ?2')
      .bind(from, date).first<{ avg: number | null, n: number }>(),
    db.prepare('SELECT AVG(body_fat_pct) AS bf, COUNT(body_fat_pct) AS n, AVG(lean_body_mass_lbs) AS lean FROM health_metrics WHERE date >= ?1 AND date <= ?2')
      .bind(from, date).first<{ bf: number | null, n: number, lean: number | null }>()
  ])
  const parts = [
    scale?.n ? `scale weight avg ${num(scale.avg)} lbs over ${scale.n} logged days` : null,
    withings?.n ? `Withings body fat avg ${num(withings.bf)}%${withings.lean != null ? `, lean ${num(withings.lean)} lbs` : ''} over ${withings.n} readings` : null
  ].filter(Boolean)
  return parts.length ? `  daily readings in the ${DAILY_WINDOW_DAYS} days up to this scan: ${parts.join('; ')}` : null
}

/** Logged training between two dates (exclusive of the first), by workout type. */
async function trainingContext(db: D1Database, from: string, to: string): Promise<string> {
  const { results } = await db.prepare(
    'SELECT workout_type, COUNT(*) AS sessions, SUM(duration_min) AS minutes FROM workouts WHERE date > ?1 AND date <= ?2 GROUP BY workout_type ORDER BY sessions DESC'
  ).bind(from, to).all<{ workout_type: string, sessions: number, minutes: number | null }>()
  const rows = results ?? []
  const span = `between ${from} and ${to} (${diffDays(from, to)} days)`
  if (!rows.length) return `Training logged ${span}: none.`
  const total = rows.reduce((sum, r) => sum + r.sessions, 0)
  const byType = rows.map(r => `${r.workout_type} ×${r.sessions}${r.minutes ? ` (${Math.round(r.minutes)} min)` : ''}`).join(', ')
  return `Training logged ${span}: ${total} sessions — ${byType}.`
}

export default defineEventHandler(async (event) => {
  requireOwner(event)
  await requireUploadPin(event)

  const { date } = await readValidatedJson(event, zSummaryGenerate)

  const db = getDb(event)
  const { results } = await db.prepare(
    `SELECT date, weight_lbs, total, regions, vat, ag_ratio, bone_density, symmetry FROM dexa_entries WHERE date <= ?1 ORDER BY date DESC LIMIT ${MAX_SCANS}`
  ).bind(date).all<ScanRow>()

  const scans = (results ?? []).reverse()
  const target = scans.at(-1)
  if (!target || target.date !== date) {
    throw createError({ statusCode: 404, message: `No DEXA scan found for ${date}` })
  }
  const previous = scans.at(-2) ?? null

  // The context reads are independent, so they are asked for together rather than one after
  // another (audit #44 item 51): each scan's daily context, the training between the scans, and
  // the schedule blocks.
  const [dailies, trainingBlock, protocolLines, supplementBlock, cycleBlock, protocol, datedEvents, goalStatements] = await Promise.all([
    Promise.all(scans.map(row => dailyContext(db, row.date))),
    trainingContext(db, previous?.date ?? shiftDays(date, -BASELINE_TRAINING_DAYS), date),
    // Dosing curves explain blood levels, not tissue, so the timing lines stay out of this one.
    protocolContext(db, date, { noun: 'scan', timing: false }),
    supplementContext(db, date),
    cycleContext(db, date),
    // The standing schedule (the protocol tables, or the code constants until seeded); the prompt
    // renders it as of the scan date.
    protocolFor(event),
    // The owner's dated notes and goal statements (migration 0026), read as of the scan date.
    loadProtocolEvents(db),
    loadProtocolGoals(db)
  ])
  const scanBlock: string[] = []
  scans.forEach((row, i) => {
    scanBlock.push(...describeScan(row, row.date === date))
    const daily = dailies[i]
    if (daily) scanBlock.push(daily)
  })
  const protocolBlock = protocolLines.length ? `\n${protocolLines.join('\n')}\n` : ''
  const eventBlock = eventContext(date, datedEvents)

  // The wording lives in server/utils/summaryPrompts.ts beside the digest's and the labs'.
  const prompt = dexaSummaryPrompt({ date, protocol, goals: goalStatements, protocolBlock, supplementBlock, cycleBlock, eventBlock, scanBlock, trainingBlock })

  const startedAt = Date.now()
  let response
  try {
    // The beta surface, for `fallbacks`, as in the labs summary (the reason is written there): a
    // request the model's safety classifiers decline is re-run inside this call on the model
    // Anthropic recommends, so `response.model` is the one that wrote the text.
    response = await createAnthropic(SUMMARY_CLIENT_OPTIONS).beta.messages.create({
      model: AI_MODELS.summary,
      // Same budget as the labs summary: a few short sections of prose plus adaptive thinking.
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
  if (response.stop_reason === 'refusal') logWarn('ai', 'summary declined', response.stop_details ?? null)
  assertCompleted(response.stop_reason, 'summary')

  const summary = textOf(response.content)
  if (!summary) {
    throw createError({ statusCode: 502, message: 'Summary generation returned no text' })
  }

  const provenance = { model: writtenBy, promptHash: promptHash(prompt), at: new Date().toISOString() }
  // Audited like every other owner write on the row: a regeneration replaces the prose and its
  // provenance, and a worse rewrite (or a prompt change that regressed) is otherwise gone for good.
  const before = await auditBefore(event, 'dexa_entries', date)
  // Only onto the scan this prose describes — a re-save while the call ran (a corrected scale
  // weight, say) changes the row, and the slower summary must not land on it (audit #43 item 22).
  const res = await db.prepare(`
    UPDATE dexa_entries
    SET ai_summary = ?2, ai_summary_model = ?3, ai_summary_prompt_hash = ?4, ai_summary_at = ?5
    WHERE date = ?1 AND weight_lbs IS ?6 AND total IS ?7 AND regions IS ?8 AND vat IS ?9
      AND ag_ratio IS ?10 AND bone_density IS ?11 AND symmetry IS ?12
  `).bind(
    date, summary, provenance.model, provenance.promptHash, provenance.at,
    target.weight_lbs, target.total, target.regions, target.vat, target.ag_ratio, target.bone_density, target.symmetry
  ).run()
  if (!res.meta.changes) {
    throw createError({ statusCode: 409, message: 'The scan changed while this summary was being written — regenerate it' })
  }
  await recordAudit(event, { table: 'dexa_entries', key: date, before, summary: `AI summary for the ${date} scan` })

  return { ok: true, date, summary, ...provenance }
})
