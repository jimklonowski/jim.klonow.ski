import type { WhoopStatus } from '#shared/types/whoop'
import { cycleMetrics, metricsByDate, planWhoopRefreshFailure, withTokenRetry } from '#shared/utils/whoopRecords'
import type { WhoopBodyMeasurement, WhoopCycleRecord } from '#shared/utils/whoopRecords'

const WHOOP_TOKEN_URL = 'https://api.prod.whoop.com/oauth/oauth2/token'
const WHOOP_API_BASE = 'https://api.prod.whoop.com/developer'
const REFRESH_BUFFER_MS = 5 * 60 * 1000

// The collection endpoints cap `limit` at 25 and default to 10, so a sync that reads one default
// page sees only the last ~10 records. Ask for the maximum and follow `next_token` instead.
const PAGE_LIMIT = 25
const MAX_PAGES = 20

/** How far back a strain re-read looks: the open cycle plus the couple before it (one page). */
const STRAIN_REFRESH_LOOKBACK_MS = 3 * 86_400_000

/**
 * Re-reads the last few cycles and upserts their strain; returns the dates written. Strain is
 * the one Whoop figure with no webhook, and it keeps moving all day — the open cycle reads as
 * SCORED with its running total, which is what a manual re-sync was picking up. Both webhooks
 * call this after a workout lands, so the home page's strain follows the activity (a round of
 * disc golf used to sit beside the morning's 4.1 until the nightly sync or a manual re-sync —
 * Jim, 2026-10-21). The caller decides whether a failure matters; the nightly sync reconciles.
 */
export async function refreshWhoopStrain(db: D1Database, lookbackMs = STRAIN_REFRESH_LOOKBACK_MS): Promise<string[]> {
  const cycles = await whoopFetchAll<WhoopCycleRecord>(db, '/v2/cycle', {
    start: new Date(Date.now() - lookbackMs).toISOString(),
    maxPages: 1
  })
  // Strain, and with it the cycle's steps, energy and heart rate (migration 0027).
  const byDate = metricsByDate(cycles, c => c.start, cycleMetrics)
  const dates: string[] = []
  for (const [date, fields] of Object.entries(byDate)) {
    if (await upsertHealthMetrics(db, date, fields)) dates.push(date)
  }
  return dates.sort()
}

/** The profile key Whoop's maximum heart rate is kept under (the basis of its zones). */
export const WHOOP_MAX_HR_KEY = 'whoop_max_hr'

/**
 * Reads Whoop's body measurement and keeps its maximum heart rate in the profile store; returns
 * it, or null when Whoop has none. The scope (read:body_measurement) was added to the grant on
 * 2026-12-08: a connection made before then is refused here until it is reconnected, and the
 * caller treats that as "not yet", not as a failed sync.
 */
export async function refreshWhoopMaxHr(db: D1Database): Promise<number | null> {
  const body = await whoopFetchOne<WhoopBodyMeasurement>(db, '/v2/user/measurement/body')
  const maxHr = body?.max_heart_rate
  if (typeof maxHr !== 'number' || !Number.isFinite(maxHr) || maxHr <= 0) return null
  await db.prepare(`
    INSERT INTO profile (key, value, updated_at) VALUES (?1, ?2, ?3)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    WHERE profile.value != excluded.value
  `).bind(WHOOP_MAX_HR_KEY, String(Math.round(maxHr)), new Date().toISOString()).run()
  return Math.round(maxHr)
}

export interface WhoopTokens {
  access_token: string
  refresh_token: string
  expires_at: number
}

interface TokenRow extends WhoopTokens {
  revoked: number
  last_synced_at: string | null
  last_error: string | null
  last_error_at: string | null
}

async function tokenRow(db: D1Database): Promise<TokenRow | null> {
  const row = await db
    .prepare('SELECT access_token, refresh_token, expires_at, revoked, last_synced_at, last_error, last_error_at FROM whoop_tokens WHERE id = 1')
    .first<TokenRow>()
  return row ?? null
}

/**
 * The live tokens, or null when Whoop isn't connected — including when the stored refresh token
 * has been rejected. A revoked row is kept rather than deleted so the UI can say *why* the
 * connection stopped working; only a reconnect clears it.
 */
export async function getWhoopTokens(db: D1Database): Promise<WhoopTokens | null> {
  const row = await tokenRow(db)
  if (!row || row.revoked) return null
  return { access_token: row.access_token, refresh_token: row.refresh_token, expires_at: row.expires_at }
}

export async function getWhoopStatus(db: D1Database): Promise<WhoopStatus> {
  const row = await tokenRow(db)
  return {
    connected: !!row && !row.revoked,
    lastSyncedAt: row?.last_synced_at ?? null,
    lastError: row?.last_error ?? null,
    lastErrorAt: row?.last_error_at ?? null,
    needsReconnect: !!row?.revoked
  }
}

/** Stores a fresh token pair. Clears the revoked flag and the last error — this is a reconnect. */
export async function saveWhoopTokens(db: D1Database, tokens: WhoopTokens) {
  await db.prepare(`
    INSERT INTO whoop_tokens (id, access_token, refresh_token, expires_at, revoked, last_error, last_error_at)
    VALUES (1, ?1, ?2, ?3, 0, NULL, NULL)
    ON CONFLICT(id) DO UPDATE SET
      access_token = excluded.access_token,
      refresh_token = excluded.refresh_token,
      expires_at = excluded.expires_at,
      revoked = 0,
      last_error = NULL,
      last_error_at = NULL
  `).bind(tokens.access_token, tokens.refresh_token, tokens.expires_at).run()
}

export async function markWhoopSynced(db: D1Database) {
  await db.prepare('UPDATE whoop_tokens SET last_synced_at = ?1, last_error = NULL, last_error_at = NULL WHERE id = 1')
    .bind(new Date().toISOString()).run()
}

export async function markWhoopError(db: D1Database, message: string) {
  await db.prepare('UPDATE whoop_tokens SET last_error = ?1, last_error_at = ?2 WHERE id = 1')
    .bind(message.slice(0, 500), new Date().toISOString()).run()
}

/**
 * Marks the connection dead — but only while the row still holds the refresh token that was
 * rejected. Whoop invalidates a refresh token the moment it's consumed, so a rejected refresh
 * means no future request with THAT token can succeed; an unconditional revoke here used to kill
 * a token pair a concurrent refresh had just saved. Returns false when the row moved on.
 */
async function revokeWhoopTokensIfCurrent(db: D1Database, usedRefreshToken: string, reason: string): Promise<boolean> {
  const { meta } = await db
    .prepare('UPDATE whoop_tokens SET revoked = 1, last_error = ?1, last_error_at = ?2 WHERE id = 1 AND refresh_token = ?3')
    .bind(reason.slice(0, 500), new Date().toISOString(), usedRefreshToken).run()
  return (meta?.changes ?? 0) > 0
}

// sync.ts fires several whoopFetch() calls concurrently (Promise.allSettled), and each
// independently checks token expiry - without this guard, every one of them would see the same
// near-expiry token and race to refresh it in parallel. Whoop invalidates a refresh_token as soon
// as the first request consumes it, so the other concurrent calls would reuse an already-dead
// token and fail (and, worse, permanently kill the connection until a manual reconnect). Sharing a
// single in-flight refresh across concurrent callers on this isolate avoids that entirely.
let refreshInFlight: Promise<WhoopTokens> | null = null

function refreshWhoopTokenOnce(db: D1Database, refreshToken: string): Promise<WhoopTokens> {
  if (!refreshInFlight) {
    refreshInFlight = refreshWhoopToken(db, refreshToken).finally(() => {
      refreshInFlight = null
    })
  }
  return refreshInFlight
}

async function refreshWhoopToken(db: D1Database, refreshToken: string): Promise<WhoopTokens> {
  const clientId = process.env.WHOOP_CLIENT_ID
  const clientSecret = process.env.WHOOP_CLIENT_SECRET
  if (!clientId || !clientSecret) {
    throw createError({ statusCode: 500, message: 'Whoop client credentials not configured' })
  }

  const res = await fetch(WHOOP_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
      scope: 'offline'
    })
  })

  if (!res.ok) {
    const detail = `${res.status} ${(await res.text()).slice(0, 200)}`
    // The in-flight guard above only covers this isolate; webhooks arrive in bursts across
    // isolates, each holding the same single-use refresh token. planWhoopRefreshFailure decides
    // whether this failure means "someone else rotated the token first" (adopt their pair),
    // "the grant is genuinely dead" (revoke, conditionally), or "Whoop is having a moment"
    // (429/5xx — leave the connection alone and retry next run).
    const row = await tokenRow(db)
    const plan = planWhoopRefreshFailure(res.status, row && !row.revoked ? row.refresh_token : null, refreshToken)
    if (plan === 'adopt-rotated') {
      return { access_token: row!.access_token, refresh_token: row!.refresh_token, expires_at: row!.expires_at }
    }
    if (plan === 'revoke-if-current') {
      const revoked = await revokeWhoopTokensIfCurrent(db, refreshToken, `Whoop rejected the saved credentials (${detail}). Reconnect to restore syncing.`)
      if (!revoked) {
        // Photo finish: the winner saved between our failure and this write. Adopt their pair.
        const winner = await getWhoopTokens(db)
        if (winner && winner.refresh_token !== refreshToken) return winner
      }
      throw createError({ statusCode: 401, message: 'Whoop connection expired — reconnect to restore syncing' })
    }
    throw createError({ statusCode: 502, message: `Whoop token refresh failed: ${detail}` })
  }

  const data = await res.json<{ access_token?: string, refresh_token?: string, expires_in?: number }>()
  if (!data.access_token || !data.refresh_token || typeof data.expires_in !== 'number') {
    throw createError({ statusCode: 502, message: 'Whoop token refresh returned an unexpected payload' })
  }
  const tokens: WhoopTokens = {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: Date.now() + data.expires_in * 1000
  }
  await saveWhoopTokens(db, tokens)
  return tokens
}

async function currentTokens(db: D1Database): Promise<WhoopTokens> {
  const tokens = await getWhoopTokens(db)
  if (!tokens) {
    throw createError({ statusCode: 401, message: 'Whoop is not connected' })
  }
  if (tokens.expires_at - Date.now() < REFRESH_BUFFER_MS) {
    return refreshWhoopTokenOnce(db, tokens.refresh_token)
  }
  return tokens
}

/** A GET against the Whoop API — refreshed and retried once if the token is rejected (withTokenRetry). */
async function whoopGet(db: D1Database, url: string): Promise<Response> {
  const res = await withTokenRetry(
    await currentTokens(db),
    token => fetch(url, { headers: { Authorization: `Bearer ${token}` } }),
    refreshToken => refreshWhoopTokenOnce(db, refreshToken)
  )
  // Rejected even with a token Whoop had just issued: say what will fix it, not just "502".
  if (res.status === 401) {
    throw createError({ statusCode: 401, message: 'Whoop rejected the connection — reconnect to restore syncing' })
  }
  return res
}

/**
 * One record by path (`/v2/activity/sleep/<id>`, `/v2/cycle/<id>/recovery`…), or null when Whoop
 * says it doesn't exist — a webhook can name a record that was deleted before we read it.
 */
export async function whoopFetchOne<T>(db: D1Database, path: string): Promise<T | null> {
  const res = await whoopGet(db, `${WHOOP_API_BASE}${path}`)
  if (res.status === 404) return null
  if (!res.ok) {
    throw createError({ statusCode: 502, message: `Whoop API request failed: ${res.status} ${(await res.text()).slice(0, 200)}` })
  }
  return res.json<T>()
}

interface WhoopPage<T> {
  records?: T[]
  next_token?: string | null
}

/**
 * Every record in a collection from `start` onward, following `next_token` across pages.
 *
 * Paging matters after an outage: a single page is at most 25 records, so a connection that was
 * down for a few days used to come back and silently leave the gap unfilled. `maxPages` bounds
 * the worst case, and a repeated or empty token ends the walk.
 */
export async function whoopFetchAll<T>(db: D1Database, path: string, opts: { start?: string, end?: string, maxPages?: number } = {}): Promise<T[]> {
  const records: T[] = []
  const seenTokens = new Set<string>()
  let nextToken: string | undefined

  for (let page = 0; page < (opts.maxPages ?? MAX_PAGES); page++) {
    const params = new URLSearchParams({ limit: String(PAGE_LIMIT) })
    if (opts.start) params.set('start', opts.start)
    if (opts.end) params.set('end', opts.end)
    if (nextToken) params.set('nextToken', nextToken)

    // The token is read per page: a refresh on an earlier page is picked up by the next.
    const res = await whoopGet(db, `${WHOOP_API_BASE}${path}?${params}`)
    if (!res.ok) {
      throw createError({ statusCode: 502, message: `Whoop API request failed: ${res.status} ${(await res.text()).slice(0, 200)}` })
    }

    const body = await res.json<WhoopPage<T>>()
    records.push(...(body.records ?? []))

    const next = body.next_token
    // No token, an empty page, or a token we've already followed: stop rather than loop.
    if (!next || seenTokens.has(next) || !(body.records ?? []).length) break
    seenTokens.add(next)
    nextToken = next
  }

  return records
}
