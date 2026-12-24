// The suite's Nuxt UI overrides (fields, floating panels, form labels, tables, menus, toasts,
// charts) are the base layer's: node_modules/@klonowski/base/app/app.config.ts. They began as this
// file. Only what is the health app's own is set here.

export default defineAppConfig({
  // The app's accent (the layer's themePresets.ts). The reader's dark/paper mode and text size
  // are theirs, kept for the whole suite (useSuiteTheme).
  suite: {
    accent: 'phosphor'
  }
})
