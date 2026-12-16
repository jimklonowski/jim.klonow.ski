// The base layer's files, for the tests that hold this app to the suite's theme: the tokens, the
// touch rules and the shell components live in the @klonowski/base package now
// (github.com/jimklonowski/base.klonow.ski), not in this repository. Read as text — node does not
// run TypeScript out of node_modules, so nothing of the layer's is imported.
import { readFileSync } from 'node:fs'

const layer = new URL('../../node_modules/@klonowski/base/', import.meta.url)

/** A file of the layer's, by its path in that package, with line endings normalised. */
export function layerFile(path) {
  return readFileSync(new URL(path, layer), 'utf8').replace(/\r\n/g, '\n')
}

/** The suite's stylesheet: tokens, type ramp, .tui-* classes, the touch and print rules. */
export const THEME_CSS = 'app/assets/css/theme.css'
