// The suite's Nuxt UI overrides (fields, floating panels, form labels, tables, menus, toasts) are
// the base layer's: node_modules/@klonowski/base/app/app.config.ts. They began as this file. Only
// what is the health app's own is set here.

// The chart's tooltip container is transparent and unpadded: the call sites' `#tooltip` slots
// (and BarChart's default) paint their own raised panel, the way the echarts tooltips did.
const CHART_TOOLTIP = 'flex-col items-stretch gap-0 h-auto min-w-0 p-0 bg-transparent border-0 ring-0 shadow-none pointer-events-none'

export default defineAppConfig({
  // The app's accent (the layer's themePresets.ts). The reader's dark/paper mode and text size
  // are theirs, kept for the whole suite (useSuiteTheme).
  suite: {
    accent: 'phosphor'
  },
  ui: {
    // Axis labels and ticks take the root's text color and font: the mark colour at the micro
    // size (so the reader's text size reaches them), in the active preset's tokens.
    chart: { slots: { root: 'relative w-full text-micro text-mark', tooltip: CHART_TOOLTIP } }
  }
})
