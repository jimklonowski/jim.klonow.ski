/**
 * How tall the page chrome is, in px: `above` is everything over <main> (the header, the demo
 * banner, the status line), `below` the footer. The default layout measures both and puts them on
 * the shell as `--chrome-above` / `--chrome-below`, for a page that sizes something against the
 * window: the home page's digest column, the ask page's full-height console.
 *
 * Measured, not written down: the bars are the suite's (the base layer), their height follows the
 * reader's text size, and the demo banner comes and goes. The numbers here are what they come to
 * at the default size, for the server's render and the first paint.
 */
export function useChrome() {
  const above = useState('chrome-above', () => 92)
  const below = useState('chrome-below', () => 40)
  return { above, below }
}
