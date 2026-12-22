<template>
  <!-- A container: how many tiles sit across follows this panel's width (see HomeFlaggedMarkers). -->
  <div
    v-if="tiles.length"
    class="@container"
  >
    <TuiHeader
      label="WATCH MARKERS · DRAW OVER DRAW"
      fill
      class="mt-5"
    >
      <span class="text-label text-muted">{{ draws.length }} draws</span>
    </TuiHeader>

    <!-- Four across only where a tile holds its name beside its figure ("TESTOSTERONE" and
         "1574 ng/dL" want about 220px): 74em, some 960px at the default text size. It used to
         be the window's `xl`, and at 1280 that is a 440px panel: four 100px tiles, their names
         cut to "H…" and "F…". -->
    <div class="grid grid-cols-2 @[74em]:grid-cols-4 gap-2.5 mt-2.5">
      <NuxtLink
        v-for="t in tiles"
        :key="t.key"
        :to="t.key === 'hematocrit' ? '/labs/hematocrit' : { path: '/labs', query: { marker: t.key } }"
        :aria-label="t.aria"
        class="block bg-raised border border-line-soft px-3 py-2.5 hover:bg-row-hover hover:border-line-input transition-colors min-w-0"
      >
        <div class="flex items-baseline justify-between gap-2 min-w-0">
          <span class="text-label text-muted uppercase tracking-[0.12em] truncate">{{ t.label }}</span>
          <span
            class="num-display text-stat leading-none whitespace-nowrap"
            :style="{ color: t.color }"
          >{{ t.value }}<span
            v-if="t.censored"
            class="text-warn text-meta ml-0.5"
          >†</span><span class="text-micro text-muted ml-1 font-sans">{{ t.unit }}</span></span>
        </div>

        <!-- The series over every draw that has the marker. The line is an SVG stretched to the
             tile (preserveAspectRatio none, like TuiSparkline); the dots are HTML laid over it at
             percentage positions, since a circle inside that SVG would stretch into an ellipse. A
             censored reading (the Sep 9 immunoassay ceiling) is a hollow dot off the line, as its
             reading note asks. -->
        <div
          class="relative mt-2"
          :style="{ height: `${H}px` }"
        >
          <svg
            :viewBox="`0 0 ${W} ${H}`"
            preserveAspectRatio="none"
            width="100%"
            :height="H"
            class="block"
            aria-hidden="true"
          >
            <line
              v-if="t.guideY != null"
              x1="0"
              :x2="W"
              :y1="t.guideY"
              :y2="t.guideY"
              class="stroke-mark"
              stroke-width="1"
              stroke-dasharray="3 3"
              vector-effect="non-scaling-stroke"
            />
            <polyline
              v-if="t.linePoints"
              :points="t.linePoints"
              fill="none"
              :stroke="CHART_ACCENT"
              stroke-width="1.5"
              opacity="0.9"
              vector-effect="non-scaling-stroke"
            />
          </svg>
          <span
            v-for="p in t.dots"
            :key="p.date"
            class="absolute w-1.75 h-1.75 rounded-full -translate-x-1/2 -translate-y-1/2 border-[1.5px]"
            :style="{ left: `${(p.x / W) * 100}%`, top: `${(p.y / H) * 100}%`, borderColor: p.color, background: p.hollow ? 'transparent' : p.color }"
          />
        </div>

        <div class="flex items-baseline justify-between gap-2 mt-1.5 text-micro text-muted min-w-0">
          <span class="truncate">{{ t.foot }}</span>
          <span class="whitespace-nowrap">{{ t.asOf }}</span>
        </div>
      </NuxtLink>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { LabsEntry } from '#shared/types/labs'
import { fmtMarkerValue } from '#shared/utils/markerValue'
import { BIOMARKERS, getStatus } from '~/data/biomarkers'
import { E2_IMMUNOASSAY, E2_SENSITIVE, ESTRADIOL_ASSAYS, estradiolKeyOn, isEstradiolKey } from '#shared/utils/estradiol'
import { boundKind, boundValueText, isCensored } from '#shared/utils/labNotes'
import { CHART_ACCENT, STATUS_COLORS } from '~/utils/chartTheme'

// The four markers the protocol is steered by, each as its whole draw history in one small
// tile: hematocrit (the Hct 51.7 that followed the T dose cut), total testosterone (with the
// censored CHW ceiling drawn hollow), estradiol (tracks T) and ferritin (the iron story). The
// flagged rows above say what is out of range TODAY; these say which way it has been going.
const props = defineProps<{
  /** Every draw on file, oldest first. */
  draws: LabsEntry[]
}>()

const WATCH_MARKERS = ['hematocrit', 'testosterone_total', 'estradiol', 'ferritin'] as const

const W = 120
const H = 30
/** Inset so an end dot or a peak isn't clipped by the edge. */
const PAD = 4

interface Dot {
  date: string
  x: number
  y: number
  color: string
  hollow: boolean
}

// The labs page's own rule (shared/utils/markerValue.ts): this tile's copy dropped the decimal at
// ten and above, so hematocrit 51.7 read "52" and a 50.4 flagged high against ≤50 printed "50".
const fmt = fmtMarkerValue

function refLabel(min?: number, max?: number) {
  if (min != null && max != null) return `ref ${fmt(min)}–${fmt(max)}`
  if (max != null) return `ref ≤${fmt(max)}`
  if (min != null) return `ref ≥${fmt(min)}`
  return ''
}

// A draw's assay notes ride on the draw (LabsEntry.notes; the demo persona's made-up draws carry
// none, so a shared date no longer drew the hollow dot on one). Only a note marked `censored` (a
// value at the instrument limit) leaves the line — a provenance note (the estradiol assay pairs)
// is a real reading and stays on it.
//
// Estradiol's tile is one assay's series, never a line through both (shared/utils/estradiol.ts):
// the assay of the newest estradiol reading — the LC/MS/MS once a draw has it — unless that
// series is a single point and the other has a line to draw. With both assays on file the foot
// says which one the line is.
function seriesKey(slot: string): string {
  if (!isEstradiolKey(slot)) return slot
  const count = (k: string) => props.draws.filter(d => d.markers[k] != null).length
  const latest = estradiolKeyOn(props.draws.findLast(d => estradiolKeyOn(d) != null)) ?? slot
  const other = latest === E2_SENSITIVE ? E2_IMMUNOASSAY : E2_SENSITIVE
  return count(latest) < 2 && count(other) >= 2 ? other : latest
}

const tiles = computed(() => WATCH_MARKERS.flatMap((slot) => {
  const key = seriesKey(slot)
  const meta = BIOMARKERS[key]
  if (!meta) return []
  const series = props.draws
    .filter(d => d.markers[key] != null)
    .map(d => ({ date: d.date, value: d.markers[key] as number, censored: isCensored(d, key), bound: boundKind(d, key), text: boundValueText(fmt(d.markers[key] as number), d, key) }))
  if (series.length < 2) return []

  const latest = series.at(-1)!
  const status = getStatus(latest.value, meta)
  const color = STATUS_COLORS[status]

  // Domain: the readings, widened to take in the reference bound nearest the latest value when
  // it sits within reach — the dashed guide then says how far out of range the line runs.
  // Ferritin's 380 ceiling would flatten a 16–80 series, so a far bound is left off.
  const values = series.map(p => p.value)
  let min = Math.min(...values)
  let max = Math.max(...values)
  const bounds = [meta.refMax, meta.refMin].filter((b): b is number => b != null)
  const guide = bounds.sort((a, b) => Math.abs(a - latest.value) - Math.abs(b - latest.value))[0]
  const spread = (max - min) || Math.abs(max) || 1
  const guideShown = guide != null && guide >= min - spread * 0.6 && guide <= max + spread * 0.6
  if (guideShown) {
    min = Math.min(min, guide)
    max = Math.max(max, guide)
  }
  const range = (max - min) || 1
  const usable = H - PAD * 2
  const yOf = (v: number) => H - PAD - ((v - min) / range) * usable
  const xOf = (i: number) => (i / (series.length - 1)) * W

  // The line runs through the measured readings only; a censored reading floats as a hollow dot.
  const measured = series.map((p, i) => ({ ...p, i })).filter(p => !p.censored)
  const linePoints = measured.length >= 2 ? measured.map(p => `${xOf(p.i)},${yOf(p.value)}`).join(' ') : null
  const dots: Dot[] = series.flatMap((p, i) => {
    if (!p.censored && i !== series.length - 1) return []
    return [{ date: p.date, x: xOf(i), y: yOf(p.value), color: p.censored ? STATUS_COLORS.low : color, hollow: p.censored }]
  })

  const label = meta.label.replace(/\s*\(.*\)$/, '')
  const bothAssays = isEstradiolKey(key) && props.draws.some(d => d.markers[E2_SENSITIVE] != null) && props.draws.some(d => d.markers[E2_IMMUNOASSAY] != null)
  const ref = [refLabel(meta.refMin, meta.refMax), bothAssays ? ESTRADIOL_ASSAYS[key]!.short : ''].filter(Boolean).join(' · ')
  // The bound by its own name: a "<" reading is a floor, and was called a ceiling like the one
  // censored reading this tile was written for (audit #44 item 23).
  const boundWord = latest.bound === 'floor' ? 'a floor' : latest.bound === 'ceiling' ? 'a ceiling' : 'a bound'
  const foot = latest.censored ? `† ${latest.text} is ${boundWord}` : ref
  const statusWord = { optimal: 'in range', low: 'low', high: 'high', unknown: 'no reference range' }[status] ?? status
  return [{
    // The slot, not the assay: the link opens the one estradiol card either way.
    key: slot,
    // "Testosterone (Total)" → "Testosterone": the parenthetical doesn't fit a quarter-width tile.
    label,
    unit: meta.unit,
    value: latest.text,
    censored: latest.censored,
    color,
    guideY: guideShown ? yOf(guide) : null,
    linePoints,
    dots,
    foot,
    asOf: `as of ${formatDate(latest.date, 'monthDay')}`,
    // What the tile says (the value, its status, the reference, the date) — a reader used to get
    // only the marker's name and where the link goes.
    aria: `${label}: ${latest.text} ${meta.unit}${latest.censored ? ` (${boundWord})` : ''}, ${statusWord}; ${foot}; as of ${formatDate(latest.date, 'monthDay')} — ${key === 'hematocrit' ? 'open the hematocrit control panel' : 'open its history on the labs page'}`
  }]
}))
</script>
