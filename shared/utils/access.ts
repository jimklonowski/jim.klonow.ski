// Role-based page access, shared between the server middleware (SSR / hard navigation) and the
// client route middleware (SPA navigation) so the two can never drift.
//
// owner  — Jim: everything, including writes.
// friend — read-only mirror of the whole site.
// doctor — curated clinical view: labs, body comp, vitals/protocol trends. No daily entries,
//          notes, photos, or soda tracking.
// demo   — self-serve public sandbox: browses (and edits) the synthetic persona in DEMO_DB.
//          Blocked from anything that spends money, uploads binaries, or manages access.
export type Role = 'owner' | 'friend' | 'doctor' | 'demo'

// Pages the demo role may not open: AI spend, uploads, and access management. The vial
// inventory is deliberately NOT here — demo gets it (it edits the sandbox DB, and it's
// one of the showcase features).
const DEMO_BLOCKED_PAGES = [
  /^\/labs\/upload$/,
  /^\/tools\/import$/,
  /^\/tools\/sharing$/,
  // Export and change history read the real database, whatever the session.
  /^\/tools\/data$/,
  // The owner's hand-written context for the prompts (migration 0026): personal prose, and
  // nobody else's to read or write.
  /^\/tools\/context$/,
  /^\/ask$/
]

// Pages only the owner can open: write surfaces, access management, and the AI chat
// (which spends Anthropic tokens — same policy as digest regeneration).
const OWNER_PAGES = [
  ...DEMO_BLOCKED_PAGES,
  /^\/tools\/inventory$/
]

// The doctor allowlist. Everything not listed here is off-limits for that role —
// notably /journal/<date> daily entries, /journal/entries (the day-log ledger),
// /journal/photos, and the write surfaces.
//
// trends/compounds/workouts are listed because they were sections of /journal before the
// hub-and-spoke split; leaving them off would have quietly revoked access the doctor already
// had. /journal/entries is deliberately absent — the daily log was never in this view.
const DOCTOR_PAGES = [
  /^\/labs$/,
  /^\/labs\/dexa$/,
  // The hematocrit campaign — phlebotomies, the action ladder, the turnover windows — is
  // clinical context of the first order (audit #43 item 59).
  /^\/labs\/hematocrit$/,
  // The draw ledger — protocol in force, timing since the shot, gating markers per draw — is
  // written for the doctor's eye in the first place (audit #43 item 64).
  /^\/labs\/ledger$/,
  // The one-page clinical summary — written for the visit itself (audit #43 item 73).
  /^\/labs\/report$/,
  /^\/journal$/,
  /^\/journal\/trends$/,
  /^\/journal\/compounds$/,
  /^\/journal\/workouts$/,
  /^\/journal\/calendar$/,
  // The calculator lived at /journal/calculator until the TOOLS section split (Aug 2026);
  // the old path 301s to this one.
  /^\/tools\/calculator$/,
  /^\/journal\/compound\//,
  // The protocol (what is taken, with its dated history) is clinical context; /journal/supplements
  // is its old address and 301s to it.
  /^\/journal\/protocol$/,
  /^\/journal\/supplements$/,
  // An immunization record is exactly what a clinician asks for.
  /^\/journal\/vaccines$/,
  // Planned cycles are protocol context, same policy as the supplement stack.
  /^\/journal\/cycles$/,
  /^\/journal\/cycle\//,
  // The isotretinoin course page: cumulative dose, the lipid/liver panel and the course ladder
  // are clinical; its photo strip is hidden from this role by the page itself.
  /^\/journal\/accutane$/
]

/** The sign-in page: inside the gated prefix, but it is the way in, so never gated itself. */
export const LOGIN_PATH = '/labs/login'

/**
 * Trailing slashes off, empty means root, and LOWERCASED — so '/journal/', '/journal' and
 * '/Journal' are one path. The router matches routes case-insensitively, so '/ASK' reached the
 * page while these exact-compare gates waved it past. Only gate comparisons use this; the
 * original path (compound names carry case) still routes untouched.
 */
export function normalizePath(path: string): string {
  return (path.replace(/\/+$/, '') || '/').toLowerCase()
}

/**
 * Page paths behind the auth gate. Shared so the server middleware (hard navigation) and the
 * global route middleware (SPA navigation) gate exactly the same set — they were two hand-kept
 * lists, and the client's was opt-in per page, so a new page under /journal was protected on a
 * hard load and open on an in-app link until someone remembered the definePageMeta line.
 */
export function isProtectedPage(path: string): boolean {
  const p = normalizePath(path)
  return p === '/labs' || p.startsWith('/labs/')
    || p === '/journal' || p.startsWith('/journal/')
    || p === '/tools' || p.startsWith('/tools/')
    || p === '/ask'
    // The pet page reads the same journal/vitals the rest of the full-access tier does.
    || p === '/ticker'
}

/**
 * The page to come back to after signing in, from the `from` query value both middlewares write
 * when they bounce a signed-out visitor to the login page (audit #43 item 50) — or null for
 * anything that is not one of our own gated pages: an absolute URL, a protocol-relative
 * `//host`, a backslash or control character, the login page itself, a public page. The caller
 * falls back to its default. A page the role cannot open is still the middleware's call, which
 * sends it to /labs as it always did.
 */
export function safeReturnPath(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 2000) return null
  if (!raw.startsWith('/') || raw.startsWith('//') || /[\\\s\p{Cc}]/u.test(raw)) return null
  const pathname = raw.split(/[?#]/, 1)[0]!
  if (!isProtectedPage(pathname) || normalizePath(pathname) === LOGIN_PATH) return null
  return raw
}

export function canAccessPage(role: Role, path: string): boolean {
  const p = normalizePath(path) // the prefixes below are lowercase; the router isn't case-picky
  if (role === 'owner') return true
  if (role === 'demo') return !DEMO_BLOCKED_PAGES.some(re => re.test(p))
  if (OWNER_PAGES.some(re => re.test(p))) return false
  if (role === 'doctor') return DOCTOR_PAGES.some(re => re.test(p))
  return true
}

// The roles that see the full (non-doctor) experience: digests, photos, daily entries.
// Shared so the hand-rolled isFullAccess computeds in the shell components can't drift.
export function isFullAccessRole(role: Role | null | undefined): boolean {
  return role === 'owner' || role === 'friend' || role === 'demo'
}
