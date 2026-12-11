<template>
  <!-- A source PDF read inside the app. Opened as a plain link, a PDF replaces the page, and the
       home-screen app has no back button to return with; here it is a full-screen sheet with a
       close button, the pages drawn by pdf.js (app/utils/pdfRender.ts, loaded on first open). -->
  <UModal
    v-model:open="open"
    fullscreen
    :title="title"
    description="Source document"
    :ui="{ description: 'sr-only', body: 'p-0 sm:p-0 flex flex-col min-h-0' }"
  >
    <template #body>
      <div
        data-pdf-viewer
        class="flex flex-col min-h-0 flex-1"
      >
        <div class="flex items-center gap-3 px-3 py-2 border-b border-line-soft text-meta text-muted">
          <span data-pdf-status>{{ status }}</span>
          <span class="flex-1" />
          <button
            type="button"
            class="tui-btn"
            :aria-pressed="zoomed"
            data-pdf-zoom
            @click="toggleZoom"
          >
            {{ zoomed ? 'FIT' : 'ZOOM 2×' }}
          </button>
          <button
            v-if="canShare"
            type="button"
            class="tui-btn"
            data-pdf-share
            @click="share"
          >
            SHARE
          </button>
        </div>
        <div
          ref="scroller"
          class="flex-1 min-h-0 overflow-auto overscroll-contain bg-inset"
        >
          <div
            ref="sheet"
            class="flex flex-col gap-2 p-2 mx-auto"
            :class="zoomed ? 'w-[200%] max-w-none' : 'w-full max-w-4xl'"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">
const props = defineProps<{
  /** Same-origin URL of the PDF (the session cookie rides along). */
  src: string | null
  title: string
}>()

const open = defineModel<boolean>('open', { default: false })

const sheet = useTemplateRef<HTMLElement>('sheet')
const scroller = useTemplateRef<HTMLElement>('scroller')
const zoomed = ref(false)
const status = ref('')
const file = shallowRef<File | null>(null)
const canShare = computed(() => !!file.value && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file.value] }))

let handle: { destroy: () => void, resize: (width: number) => void } | null = null
// Each open gets a number; a load that finishes after the sheet closed or moved on is dropped.
let run = 0

/** The width a page is drawn at: the sheet's, less its padding. */
const pageWidth = (el: HTMLElement) => Math.max(280, el.clientWidth - 16)

// ZOOM draws the pages again at twice the width (pdfRender.ts `resize`) — it used to stretch the
// fit-width pixels, which blurred exactly the small print a zoom is for (audit #44 item 80). The
// view stays on what it was showing: the same height down the document, and the middle across.
//
// The redraw answers to the sheet's own size, watched, and not to the click: the sheet is inside
// the modal's slot, and its new width is not in the page yet when the click handler's nextTick
// comes round (measured — the redraw ran at the old width, one press late). The same watch
// covers a turned phone and a resized window.
let keepView: number | null = null
function toggleZoom() {
  const box = scroller.value
  keepView = box && box.scrollHeight > 0 ? box.scrollTop / box.scrollHeight : null
  zoomed.value = !zoomed.value
}
// A drag of the window edge is many sizes in a row: only the one it settles on is drawn. The
// view is put back at every size on the way and let go once they stop coming — the first size
// after a zoom is not always the last (under reduced motion main.css gives every change a
// 0.01 ms transition, and the sheet is seen once part-way there).
const redraw = useDebounceFn(() => {
  keepView = null
  if (sheet.value) handle?.resize(pageWidth(sheet.value))
}, 120)
useResizeObserver(sheet, () => {
  const box = scroller.value
  if (box && keepView != null) {
    box.scrollTop = keepView * box.scrollHeight
    box.scrollLeft = Math.max(0, (box.scrollWidth - box.clientWidth) / 2)
  }
  void redraw()
})

// The phone's back gesture (and the browser's back button) closes the sheet. A full-screen sheet
// reads as a page, and back used to leave the page under it — from the home-screen app, straight
// out of /labs. So an open sheet is one step of history at the same address: back takes that
// step and the sheet shuts; shut by its own ✕, the sheet takes the step back itself. The state
// vue-router keeps on the entry is carried over, so the router reads the step as the same page.
const HISTORY_MARK = 'pdfViewer'
let pushed = false
function pushEntry() {
  if (pushed) return
  history.pushState({ ...history.state, [HISTORY_MARK]: true }, '')
  pushed = true
}
function dropEntry() {
  if (!pushed) return
  pushed = false
  if (history.state?.[HISTORY_MARK]) history.back()
}
useEventListener('popstate', () => {
  if (!pushed) return
  // Back was pressed: the entry is already gone.
  pushed = false
  open.value = false
})

function reset() {
  run++
  handle?.destroy()
  handle = null
  file.value = null
  zoomed.value = false
  sheet.value?.replaceChildren()
}

async function load(src: string) {
  const mine = ++run
  status.value = 'Loading…'
  try {
    const res = await fetch(src, { credentials: 'same-origin' })
    if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? 'Sign in again to open this document.' : `The document could not be loaded (${res.status}).`)
    const blob = await res.blob()
    if (mine !== run) return
    file.value = new File([blob], `${props.title || 'document'}.pdf`, { type: 'application/pdf' })
    const { openPdf } = await import('~/utils/pdfRender')
    const pdf = await openPdf(await blob.arrayBuffer())
    if (mine !== run) return pdf.destroy()
    handle = pdf
    // The sheet mounts with the modal; wait for it before measuring.
    await nextTick()
    const el = sheet.value
    const box = scroller.value
    if (!el || !box) return
    const pages = `${pdf.pages} page${pdf.pages === 1 ? '' : 's'}`
    status.value = pages
    // Every page is laid out, and drawn only while it is on or near the screen (pdfRender.ts).
    await pdf.renderInto({
      container: el,
      scroller: box,
      width: pageWidth(el),
      cancelled: () => mine !== run,
      onError: (page) => {
        if (mine === run) status.value = `${pages} · page ${page} could not be drawn`
      }
    })
  }
  catch (e) {
    if (mine === run) status.value = e instanceof Error && e.message ? e.message : 'The document could not be shown.'
  }
}

watch([open, () => props.src], ([isOpen, src]) => {
  reset()
  if (isOpen && src) {
    pushEntry()
    void load(src)
  }
  else {
    dropEntry()
  }
})

async function share() {
  if (!file.value) return
  try {
    await navigator.share({ files: [file.value], title: props.title })
  }
  catch {
    // Dismissing the share sheet rejects; nothing to report.
  }
}

// Not dropEntry: an unmount is a navigation already under way, and a step back would fight it.
onBeforeUnmount(reset)
</script>
