# jim.klonow.ski

The health app of the klonow.ski suite: a Nuxt 4 app on Cloudflare Workers. README.md has the
full picture (stack, pages, roles, commands).

## Use the base layer first

This app extends `@klonowski/base` (repository `base.klonow.ski`; installed at
`node_modules/@klonowski/base`, and often cloned beside this folder at `../base.klonow.ski`).
The suite's look comes from there, so that every app matches. It began as this app's own theme.

Before writing a component, a composable or a style, look at what the layer already has:

- Components: `node_modules/@klonowski/base/app/components`. The shell (`SuiteApp`,
  `SuiteHeader`, `SuiteStatusLine`, `SuiteFooter`, `SuiteWordmark`) and the terminal pieces
  (`TuiHeader`, `TuiTabs`, `TuiToggle`, `TuiPager`, `TuiDataState`, `TapNote`). They are
  auto-imported, like its composables (`useSuiteTheme`) and `shared/utils`.
- Styles: `node_modules/@klonowski/base/app/assets/css/theme.css` (color tokens, the type ramp,
  `.tui-label`, `.tui-btn`, `.tui-btn-accent`, `.tui-row-action`, `.num-display`, the `tap` and
  `tap-actions` utilities, the touch and print rules).
- Nuxt UI overrides: `node_modules/@klonowski/base/app/app.config.ts`.

Anything a second app would also want belongs in the layer: change it in the `base.klonow.ski`
repository, release it, then bump the tag in `package.json` here. Never edit files under
`node_modules`. What is only this app's stays here (`app/assets/css/main.css`,
`app/app.config.ts`, everything under home, journal, labs, ticker and tools).

## Look and feel

- Terminal style. Fonts are JetBrains Mono (everything) and Departure Mono (display figures and
  wordmarks: `.num-display` / `font-display`). No rounded corners.
- Colors only through the theme's tokens (`bg-raised`, `text-accent`, `border-line`, ...). Never
  a literal color.
- Font sizes only through the type ramp (`text-label`, `text-small`, `text-prose`, ...): the
  reader's text size scales them. `tests/theme.test.mjs` fails on a literal pixel size.
- Two modes, both must work: `dark` (what the owner uses on desktop) and `paper` (light, what
  the owner uses on the phone and in the installed PWA). Check a change in both, at phone and
  desktop widths.
- The header is one full-width bar with the section links in it (`nav-inline`), and the pages
  run the full width of the window (`--ui-container: 100%` in main.css).
- Nothing sizes itself against the window with a written-down bar height: the layout measures
  the bars (`useChrome`, `--chrome-above` / `--chrome-below`).

## Tests

`pnpm check` (types, lint, typecheck, tests) before calling a change done. The tests that hold
this app to the suite's theme read the layer's files as text through `tests/_setup/layer.mjs`;
node cannot import TypeScript from `node_modules`.

## Git and deploys

Git flow: features from `develop`, releases named by date (`2026.12.16`). Commit, push and
deploy only when asked.
