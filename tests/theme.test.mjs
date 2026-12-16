// The palette, the type ramp, the size steps and the print colors are the base layer's
// (github.com/jimklonowski/base.klonow.ski), and its own tests hold them together: the tests that
// used to be here moved there with the theme. What is left is this app's side of the join: its
// stylesheet starts from the layer's, the few tokens it adds do not collide with the layer's, the
// chart layer names only tokens that exist, and nothing sizes text outside the ramp.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as fsSync from 'node:fs'
import { ANNOTATION_STYLE, BAND_COLORS, CHART_AXIS, STATUS_COLORS, THEME } from '../app/utils/chartTheme.ts'
import { THEME_CSS, layerFile } from './_setup/layer.mjs'

const root = new URL('../', import.meta.url)
const css = readFileSync(new URL('app/assets/css/main.css', root), 'utf8').replace(/\r\n/g, '\n')
const layerCss = layerFile(THEME_CSS)

/** The bodies of every @theme block in a stylesheet, joined. */
const themeBlocks = sheet => [...sheet.matchAll(/@theme[^{]*\{([\s\S]*?)\n\}/g)].map(m => m[1]).join('\n')
const names = (block, kind) => [...block.matchAll(new RegExp(`--${kind}-([\\w-]+):`, 'g'))].map(m => m[1])

const own = themeBlocks(css)
const layer = themeBlocks(layerCss)
const ownColors = names(own, 'color')
const layerColors = names(layer, 'color')

test('main.css starts from Tailwind, Nuxt UI and the layer\'s theme, in that order', () => {
  const imports = [...css.matchAll(/^@import "([^"]+)";/gm)].map(m => m[1])
  assert.deepEqual(imports, ['tailwindcss', '@nuxt/ui', '@klonowski/base/theme.css'])
  assert.ok(layerColors.length > 40, `the layer's theme declares ${layerColors.length} colors`)
})

test('the app\'s own tokens are series colors the layer does not have', () => {
  assert.deepEqual(ownColors.sort(), ['cyan-dot', 'indigo-dot', 'soda', 'water'])
  for (const name of ownColors) assert.ok(!layerColors.includes(name), `--color-${name} is the layer's already`)
  // Every color here is a literal hex: these are the same in every mode, so no preset redefines them.
  for (const [, name, value] of own.matchAll(/--color-([\w-]+):\s*([^;]+);/g)) assert.match(value, /^#[0-9a-f]{6}$/, name)
  // No type ramp name doubles as one of them, or `text-<name>` would be ambiguous.
  for (const size of names(layer, 'text')) assert.ok(!ownColors.includes(size), `--color-${size} would make text-${size} ambiguous`)
})

test('no arbitrary pixel font size is left in the app (the ramp is the only way to size text)', () => {
  const { readdirSync, statSync } = fsSync
  const walk = dir => readdirSync(dir).flatMap((n) => {
    const p = `${dir}/${n}`
    return statSync(p).isDirectory() ? walk(p) : p
  })
  const files = walk(new URL('app', root).pathname.replace(/^\/([A-Za-z]:)/, '$1')).filter(f => /\.(vue|ts)$/.test(f))
  const offenders = []
  for (const f of files) {
    const src = readFileSync(f, 'utf8')
    for (const m of src.matchAll(/text-\[([0-9.]+)px\]/g)) {
      // The ticker's sprite captions and the photo badge are game/badge chrome under 10px, not
      // reading text; they stay literal on purpose.
      if (Number(m[1]) < 9.5) continue
      offenders.push(`${f.replace(/.*\/app\//, 'app/')}: text-[${m[1]}px]`)
    }
  }
  assert.deepEqual(offenders, [], `use a ramp token instead:\n${offenders.join('\n')}`)
})

test('the app\'s own CSS sizes follow the reader\'s text size', () => {
  // A size set in CSS rather than by a ramp utility spells the calc out, so it scales too.
  const sizes = [...css.matchAll(/font-size:\s*([^;]+);/g)].map(m => m[1])
  assert.ok(sizes.length >= 2, `font sizes set in main.css: ${sizes.length}`)
  for (const size of sizes) assert.match(size, /^calc\([\d.]+px \* var\(--type-scale\)\)$/, size)
})

test('paper: the layer prints its own bars off the sheet, and main.css the rest of the shell', () => {
  assert.match(css, /@media print \{[\s\S]*\[data-app-shell\] > :not\(main\)/, 'main.css hides the shell on paper')
  for (const bar of ['SuiteHeader', 'SuiteStatusLine', 'SuiteFooter']) {
    assert.match(layerFile(`app/components/${bar}.vue`), /print:hidden/, `${bar} leaves itself off a printed page`)
  }
})

test('chart colors are var() references to tokens the theme declares', () => {
  const colors = new Set([...layerColors, ...ownColors])
  const faces = new Set(names(layer, 'font'))
  const refs = []
  const collect = (group, obj) => {
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'string' && v.startsWith('var(')) refs.push([`${group}.${k}`, v])
      else if (v && typeof v === 'object') collect(`${group}.${k}`, v)
    }
  }
  collect('THEME', THEME)
  collect('STATUS_COLORS', STATUS_COLORS)
  collect('BAND_COLORS', BAND_COLORS)
  collect('CHART_AXIS', CHART_AXIS)
  collect('ANNOTATION_STYLE', ANNOTATION_STYLE)
  assert.ok(refs.length >= 20, `found ${refs.length} var() colors`)
  for (const [where, v] of refs) {
    const m = /^var\(--(color|font)-([\w-]+)\)$/.exec(v)
    assert.ok(m, `${where} = ${v} is not a plain var(--color-*) or var(--font-*)`)
    const declared = m[1] === 'color' ? colors : faces
    assert.ok(declared.has(m[2]), `${where} names --${m[1]}-${m[2]}, which neither the layer's theme.css nor main.css declares`)
  }
  for (const [k, v] of Object.entries(ANNOTATION_STYLE)) {
    assert.ok(v.opacity > 0 && v.opacity < 0.5, `ANNOTATION_STYLE.${k} is a faint tint`)
  }
  assert.deepEqual(Object.keys(STATUS_COLORS).sort(), ['high', 'low', 'optimal', 'unknown'], 'getStatus() values')
})
