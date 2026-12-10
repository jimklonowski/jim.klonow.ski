import { createHash } from 'node:crypto'
import Anthropic from '@anthropic-ai/sdk'

/**
 * A short fingerprint of the exact prompt text, stored beside a lab summary or digest. Two with
 * the same hash were written from identical instructions and data, so a changed hash on a
 * regenerate says the prompt (or what fed it) moved, not just the model's sampling.
 */
export function promptHash(prompt: string): string {
  return createHash('sha256').update(prompt).digest('hex').slice(0, 16)
}

// One place for every Anthropic call the site makes. Before this, five handlers each constructed
// their own client, hardcoded their own model id, and handled (or didn't handle) truncation and
// SDK errors differently — so "what model writes the lab summary" and "why did that 500" were
// both answered by grepping.

/**
 * Model per surface. Deliberately one constant: a model bump is a line here, not a five-file
 * search. Moving a surface is an explicit decision, not something to drift into.
 *
 * 2026-09-28: chat and digest moved Sonnet 5 → Sonnet 5.5 (same price, faster, fewer tokens,
 * clearer writing). Sonnet 5.5 recalibrated effort and defaults to `high` on the API, so every
 * Sonnet call states its level; it also declines in more categories, which the /ask stream now
 * handles. The Opus 5.5 surfaces stay: extraction errors become permanent lab history and the
 * summary is the judgment-heavy piece, at a few calls a month.
 *
 * 2026-12-10: the two prose summaries moved Opus 5.5 → Fable 5.2. Opus 5.5's `bio` safety
 * classifier declined the labs summary — one run in three under the earlier wording, nine in
 * nine once the prompt asked for a section per system — and every decline is a failed upload
 * step with nothing saved. Fable 5.2 wrote the same draw three times in three, in 99-110 s, and
 * kept closest to the length asked for. About $0.47 a summary against about $0.15, at a few
 * summaries a month. Extraction, parsing and nutrition stay on Opus 5.5: none has declined.
 */
export const AI_MODELS = {
  /** /ask — conversational, streams, prompt-cached fact sheet. */
  chat: 'claude-sonnet-5-5',
  /** Daily + weekly recaps, written from precomputed facts. */
  digest: 'claude-sonnet-5-5',
  /** Lab/DEXA/echo PDF → structured JSON. */
  extract: 'claude-opus-5-5',
  /** Prose trend summary for a draw or a DEXA scan. */
  summary: 'claude-fable-5-2',
  /** Freeform stockpile text → inventory rows (structured output). */
  parse: 'claude-opus-5-5',
  /**
   * Meal text → calories/macros (structured output), estimated once per distinct meal and cached
   * forever (server/utils/nutritionEstimate.ts). Opus because the figures become permanent
   * record like an extraction, at a few hundred short items in total.
   */
  nutrition: 'claude-opus-5-5'
} as const

export type AiTask = keyof typeof AI_MODELS

// A hung connection must not sit on a Worker request. The SDK's default is 10 minutes, which on
// a browser-initiated call meant a user watching a spinner for the request AND both retries.
const DEFAULT_TIMEOUT_MS = 90_000
const DEFAULT_MAX_RETRIES = 2

/**
 * The two prose summaries (labs, DEXA) run at medium effort over a whole panel, and the SDK
 * retries a timed-out attempt from scratch: the 65-marker Whoop draw of 2026-10-17 took 62 s
 * and then 84 s on single attempts on Opus 5.5, six seconds inside the default, and a slower
 * run would have burned three full attempts (each still billed) before a 504. On Fable 5.2 the
 * same draw takes 99-110 s. One long attempt and one retry.
 */
export const SUMMARY_CLIENT_OPTIONS = { timeout: 240_000, maxRetries: 1 } as const

/**
 * An SDK client with the key read once and sane request bounds. Throws a 500 naming the missing
 * variable rather than letting the SDK fail with "apiKey is required".
 */
export function createAnthropic(opts: { timeout?: number, maxRetries?: number } = {}): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) {
    throw createError({ statusCode: 500, message: 'ANTHROPIC_API_KEY is not configured' })
  }
  return new Anthropic({
    apiKey,
    timeout: opts.timeout ?? DEFAULT_TIMEOUT_MS,
    maxRetries: opts.maxRetries ?? DEFAULT_MAX_RETRIES
  })
}

interface UsageLike {
  input_tokens?: number
  output_tokens?: number
  cache_creation_input_tokens?: number | null
  cache_read_input_tokens?: number | null
}

/**
 * One structured line per call, so `wrangler tail` answers what each feature costs and whether
 * prompt caching is actually landing. console.info survives the production log stripping, which
 * only removes console.log/debug (see nuxt.config security.removeLoggers).
 */
export function logAiUsage(task: AiTask, model: string, usage: UsageLike | undefined, stopReason?: string | null, startedAt?: number) {
  const ms = startedAt ? Date.now() - startedAt : undefined
  logInfo('ai',
    `${task} model=${model}`
    + ` in=${usage?.input_tokens ?? 0}`
    + ` cache_write=${usage?.cache_creation_input_tokens ?? 0}`
    + ` cache_read=${usage?.cache_read_input_tokens ?? 0}`
    + ` out=${usage?.output_tokens ?? 0}`
    + ` stop=${stopReason ?? 'n/a'}`
    + (ms != null ? ` ms=${ms}` : '')
  )
}

/**
 * Rejects a response that didn't finish cleanly. A `max_tokens` stop is the dangerous one: the
 * text reads complete but is cut off mid-thought, and both the lab summary and the extraction
 * used to store or parse it as though it were whole.
 */
export function assertCompleted(stopReason: string | null | undefined, task: AiTask): void {
  if (stopReason === 'end_turn' || stopReason == null) return
  if (stopReason === 'max_tokens') {
    throw createError({ statusCode: 502, message: `The ${task} response hit the output limit and was truncated — nothing was saved.` })
  }
  if (stopReason === 'refusal') {
    throw createError({ statusCode: 502, message: `The model declined to complete the ${task} request.` })
  }
  throw createError({ statusCode: 502, message: `The ${task} response ended unexpectedly (${stopReason}).` })
}

/** The concatenated text blocks of a response, trimmed. */
export function textOf(content: Array<{ type: string, text?: string }>): string {
  return content.filter(b => b.type === 'text').map(b => b.text ?? '').join('').trim()
}

/**
 * Maps an SDK error onto an h3 error with a status that means something to the client, and keeps
 * the provider's own wording out of the response (it lands in the log instead).
 */
export function aiError(err: unknown, task: AiTask): ReturnType<typeof createError> {
  // An h3 error from our own guards above already carries the right status.
  if (err && typeof err === 'object' && 'statusCode' in err) return err as ReturnType<typeof createError>

  logError('ai', `${task} failed`, err)

  if (err instanceof Anthropic.RateLimitError) {
    return createError({ statusCode: 503, message: 'The AI service is rate limited right now — try again shortly.' })
  }
  if (err instanceof Anthropic.APIConnectionTimeoutError) {
    return createError({ statusCode: 504, message: `The ${task} request timed out.` })
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return createError({ statusCode: 504, message: 'Could not reach the AI service.' })
  }
  if (err instanceof Anthropic.AuthenticationError) {
    return createError({ statusCode: 500, message: 'The AI credentials were rejected — check ANTHROPIC_API_KEY.' })
  }
  // APIError is the base every HTTP failure extends, so it stays last — RateLimitError and
  // AuthenticationError above are subclasses and would otherwise be swallowed here.
  if (err instanceof Anthropic.APIError) {
    return createError({ statusCode: 502, message: `The AI service returned ${err.status ?? 'an error'}.` })
  }
  return createError({ statusCode: 502, message: `The ${task} request failed.` })
}
