import type { H3Event } from 'h3'
import { safeEqual } from './auth'
import { enforceRateLimit } from './rateLimit'

/**
 * The quick-log credential, for both of its routes (`POST /api/quick/{kind}` and
 * `GET /api/quick/status`): `Authorization: Bearer <QUICK_TOKEN>`, its own secret — never the
 * cookie key, never the webhook's token. With the secret unset the routes answer 404, like the
 * calendar feed. Only a refused request spends the per-IP allowance: a guesser is cut off, and a
 * run of the owner's own taps is never throttled.
 *
 * The token is the owner's: on success the request is given the owner's session, so reads and
 * writes go to the real database and writes into the audit log (getDb and recordAudit read it).
 */
export async function requireQuickToken(event: H3Event): Promise<void> {
  const token = process.env.QUICK_TOKEN
  if (!token) throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  if (!safeEqual(getHeader(event, 'authorization'), `Bearer ${token}`)) {
    await enforceRateLimit(event, 'credentials', 'quick')
    throw createError({ statusCode: 401, message: 'Unauthorized' })
  }
  const now = Math.floor(Date.now() / 1000)
  event.context.auth = { role: 'owner', inviteId: null, issuedAt: now, startedAt: now }
}
