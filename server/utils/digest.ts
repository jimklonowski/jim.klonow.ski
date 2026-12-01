import { mergeRules } from '#shared/utils/cycles'
import { eventContext } from '#shared/utils/protocolEvents'
import { localTimeNow, localToday } from '#shared/utils/time'
import { digestPeriod } from '#shared/utils/digestGaps'
import { dailyDigestFacts, digestTrends, weeklyDigestFacts } from './digestFacts'
import { dailyDigestPrompt, weeklyDigestPrompt } from './digestPrompts'
import { loadProtocol } from './protocolLoader'

// Personal-health digest generation: builds the period's fact sheet (digestFacts.ts), wraps it in
// the prompt (digestPrompts.ts), has Claude write a short recap, and upserts it into the digests
// table. Shared by the scheduled tasks (digest:daily, digest:weekly) and the on-demand generate
// endpoint.

export type DigestKind = 'daily' | 'weekly'

async function callClaude(prompt: string): Promise<string> {
  // The scheduled tasks get exactly one shot per day at this call, so lean on the SDK's
  // backoff-retry a bit harder than the shared default and cap the request so a hung connection
  // can't run the task into the Workers time limit.
  const startedAt = Date.now()
  let response
  try {
    // The model runs adaptive thinking by default and max_tokens caps thinking + text
    // together, so leave generous headroom; low effort keeps the thinking spend small
    // for what is a short writing task over precomputed facts. (Sonnet 5.5 recalibrated its
    // levels and defaults to high, so this must stay explicit.)
    response = await createAnthropic({ maxRetries: 4, timeout: 60_000 }).messages.create({
      model: AI_MODELS.digest,
      max_tokens: 8192,
      output_config: { effort: 'low' },
      messages: [{ role: 'user', content: prompt }]
    })
  }
  catch (err) {
    throw aiError(err, 'digest')
  }
  logAiUsage('digest', AI_MODELS.digest, response.usage, response.stop_reason, startedAt)
  // Never store a truncated recap: the text reads finished but stops mid-thought.
  assertCompleted(response.stop_reason, 'digest')
  const text = textOf(response.content)
  if (!text) throw new Error('Digest generation returned no text')
  return text
}

async function storeDigest(
  db: D1Database,
  type: DigestKind,
  periodStart: string,
  periodEnd: string,
  summary: string,
  stats: unknown,
  prompt: string
) {
  await db.prepare(`
    INSERT INTO digests (type, period_start, period_end, summary, stats, created_at, model, prompt_hash)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
    ON CONFLICT(type, period_end) DO UPDATE SET
      period_start = excluded.period_start,
      summary = excluded.summary,
      stats = excluded.stats,
      created_at = excluded.created_at,
      model = excluded.model,
      prompt_hash = excluded.prompt_hash
  `).bind(
    type, periodStart, periodEnd, summary, JSON.stringify(stats ?? {}), new Date().toISOString(),
    AI_MODELS.digest, promptHash(prompt)
  ).run()
}

export interface DigestResult {
  ok: boolean
  skipped?: boolean
  type: DigestKind
  period_start: string
  period_end: string
  summary?: string
}

// Generate (or regenerate) a digest. `endDate` defaults to yesterday (UTC). For weekly it covers
// the 7 days ending on endDate. Returns { skipped: true } when the period has no data to summarize.
export async function generateDigest(
  db: D1Database,
  kind: DigestKind,
  endDate?: string
): Promise<DigestResult> {
  // Home-timezone yesterday: the crons fire mid-morning Central where UTC agrees, but an
  // on-demand regenerate after 7pm used to pick a period ending on the wrong day. The window
  // itself (a weekly is the Sunday–Saturday week ending on `end`) is digestPeriod, tested.
  const { start, end } = digestPeriod(kind, localToday(), endDate)

  // The effective dosing schedule — the standing rules (the protocol tables, or the code
  // constants until seeded) with any planned cycle merged in — and the home-timezone "today", so
  // the schedule check knows whether the period is still under way (a same-day regenerate from
  // the dashboard) or closed (the crons run for yesterday).
  // …and the owner's dated notes and goal statements (migration 0026), which the prompt reads as
  // of the period's end.
  const [cycles, protocol, datedEvents, goalStatements] = await Promise.all([loadCycles(db), loadProtocol(db), loadProtocolEvents(db), loadProtocolGoals(db)])
  const rules = mergeRules(protocol.rules, cycles)
  const today = localToday()
  // The home-timezone clock, for a daily written on the day itself (the dashboard's regenerate
  // sends today's date): the fact sheet and the prompt then say what hour it is, so a recap at
  // 05:00 reads one glass of water as an early hour and not as a day that ended short. Null for
  // a closed day — the crons, a backfill, any earlier date.
  const underWayAt = kind === 'daily' && end >= today ? localTimeNow() : null

  const built = kind === 'weekly'
    ? await weeklyDigestFacts(db, start, end, rules, today)
    : await dailyDigestFacts(db, end, rules, today, underWayAt)
  if (!built.hasData) {
    return { ok: true, skipped: true, type: kind, period_start: start, period_end: end }
  }

  const trends = await digestTrends(db, end, protocol)
  if (trends.lines.length) {
    built.lines.push('', 'Sustained trends (multi-week context, precomputed):', ...trends.lines)
  }
  if (trends.findings.length) {
    built.stats.trends = trends.findings.map(f => ({
      metric: f.key,
      delta: f.delta,
      unit: f.unit,
      since: f.since?.date ?? null
    }))
  }

  // Standing supplement stack + planned cycles + recent shots + planned draws + dated notes —
  // context the dose log doesn't carry (vitamins/meds are taken daily but not logged; a cycle's
  // timing frames every trend on it; a vaccine or a travel weekend explains a bad-looking few
  // days; a draw booked for Friday explains the biotin and iron going quiet on Tuesday).
  const [supplements, cyclesCtx, vaccines, plannedDraws, goals, accutane, phlebotomies, protocolChange, pgx] = await Promise.all([
    supplementContext(db, end, protocol),
    cycleContext(db, end, cycles),
    vaccineContext(db, end),
    plannedDrawContext(db, end),
    // The dated marker goals with their verdicts as of the period's end (audit #43 item 60).
    markerGoalsContext(db, end, protocol, cycles),
    // The isotretinoin course as of the period's end (item 97).
    accutaneContext(db, end, cycles),
    // Blood taken out on purpose, and the donation deferral (item 100): a hematocrit that fell in
    // the period fell for that, and the recap must not credit the protocol or suggest donating.
    phlebotomyContext(db, end),
    // The vitals since the latest core dose change (item 67), precomputed so the recap narrates
    // the same numbers the protocol page shows.
    protocolChangeContext(db, end, rules),
    // The hand-entered drug-gene notes (item 78): standing facts the recap applies only when
    // the compound or marker is in play.
    pgxContext(db)
  ])
  const regimen = [supplements, cyclesCtx, protocolChange, accutane, phlebotomies, goals, pgx, vaccines, plannedDraws, eventContext(end, datedEvents)].filter(Boolean).join('\n\n')

  const facts = built.lines.join('\n')
  const prompt = kind === 'weekly' ? weeklyDigestPrompt(start, end, facts, regimen, protocol, goalStatements) : dailyDigestPrompt(end, facts, regimen, protocol, goalStatements, underWayAt)
  const summary = await callClaude(prompt)
  await storeDigest(db, kind, start, end, summary, built.stats, prompt)

  return { ok: true, type: kind, period_start: start, period_end: end, summary }
}
