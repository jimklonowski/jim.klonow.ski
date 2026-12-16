/**
 * Before the app joined the suite's theme (the base layer, Dec 2026) it had its own display
 * picker, kept in a `display` cookie: `{ theme, font, scale }`. A reader who had chosen PAPER or a
 * text size there keeps it: on their first visit afterwards the choice is copied into the suite's
 * cookies (unless they have already chosen in another klonow.ski app), and the old cookie is
 * dropped. The other colour presets and the font faces have no counterpart and are let go.
 *
 * Runs in app.vue's setup, so the server renders the carried-over choice on that first visit.
 * Safe to delete once every device that used the old picker has been back.
 */
export function useLegacyDisplayCookie() {
  const legacy = useCookie<{ theme?: string, scale?: string } | null>('display', { sameSite: 'lax' })
  const old = legacy.value
  if (!old || typeof old !== 'object') return

  const { setMode, setScale } = useSuiteTheme()
  const chosenMode = useCookie<string | null>('suite-mode', { readonly: true })
  const chosenScale = useCookie<string | null>('suite-scale', { readonly: true })
  if (!chosenMode.value && old.theme === 'paper') setMode('paper')
  if (!chosenScale.value && isScaleId(old.scale) && old.scale !== DEFAULT_SCALE) setScale(old.scale)
  legacy.value = null
}
