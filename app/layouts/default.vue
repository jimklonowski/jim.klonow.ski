<template>
  <div
    ref="shell"
    class="min-h-screen flex flex-col bg-bg"
    :style="{ '--chrome-above': `${above}px`, '--chrome-below': `${below}px` }"
    data-app-shell
  >
    <!-- data-app-shell: on paper only <main> is printed (main.css, `@media print`).
         --chrome-above / --chrome-below: how tall the bars around <main> are (useChrome). -->
    <AppHeader />
    <DemoBanner />
    <StatusLine />

    <main class="flex-1 min-w-0">
      <slot />
    </main>

    <FooterStatus />
    <DigestPanel />
    <CommandPalette />
    <DemoTour />
  </div>
</template>

<script setup lang="ts">
// The heights of the bars around <main>, kept current for the pages that size against the window
// (useChrome). Measured again whenever the shell's box changes — a new text size, the demo
// banner closing, the header wrapping at a narrower width — which is also every time the page's
// own height changes; the two reads are cheap.
const { above, below } = useChrome()
const shell = useTemplateRef<HTMLElement>('shell')

function measure() {
  const main = shell.value?.querySelector(':scope > main')
  const footer = shell.value?.querySelector(':scope > footer')
  if (main) above.value = Math.round(main.getBoundingClientRect().top + window.scrollY)
  if (footer) below.value = Math.round(footer.getBoundingClientRect().height)
}

onMounted(measure)
useResizeObserver(shell, measure)
useEventListener('resize', measure, { passive: true })
</script>
