import { zWhoopCallbackQuery } from '#shared/utils/schemas'

const WHOOP_TOKEN_URL = 'https://api.prod.whoop.com/oauth/oauth2/token'

export default defineEventHandler(async (event) => {
  // The one GET on this site that writes. With 0-RTT on for the zone, a GET can arrive as TLS
  // early data, which a party who recorded it can replay — and a replay here would spend the
  // single-use OAuth code a second time (Whoop may answer a reused code by revoking the tokens
  // it issued). Cloudflare marks such requests `Early-Data: 1`; 425 tells the browser to send it
  // again once the handshake is done (RFC 8470), when it can no longer be replayed. Before
  // anything else, so the refused attempt leaves the state cookie alone for the retry.
  if (getHeader(event, 'early-data') === '1') {
    throw createError({ statusCode: 425, message: 'Too Early' })
  }

  // The browser redirect from Whoop carries the owner's cookies; the state cookie alone
  // shouldn't be the only gate on storing new tokens.
  requireOwner(event)

  // The state cookie is single-use: cleared before anything can reject the callback.
  const expectedState = getCookie(event, 'whoop-oauth-state')
  deleteCookie(event, 'whoop-oauth-state', { path: '/' })

  const { code, state } = validatedQuery(event, zWhoopCallbackQuery)
  if (!expectedState || state !== expectedState) {
    throw createError({ statusCode: 400, message: 'Invalid Whoop OAuth callback' })
  }

  const clientId = process.env.WHOOP_CLIENT_ID
  const clientSecret = process.env.WHOOP_CLIENT_SECRET
  if (!clientId || !clientSecret) {
    throw createError({ statusCode: 500, message: 'Whoop client credentials not configured' })
  }

  const redirectUri = `${getRequestURL(event).origin}/api/whoop/callback`
  const res = await fetch(WHOOP_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      client_secret: clientSecret
    })
  })

  if (!res.ok) {
    throw createError({ statusCode: 502, message: `Whoop token exchange failed: ${res.status} ${await res.text()}` })
  }

  const data = await res.json<{ access_token: string, refresh_token: string, expires_in: number }>()

  const db = getDb(event)
  await saveWhoopTokens(db, {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: Date.now() + data.expires_in * 1000
  })

  return sendRedirect(event, '/journal')
})
