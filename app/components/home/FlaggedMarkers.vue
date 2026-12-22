<template>
  <!-- A container: the rows lay themselves out by this panel's width, never the window's. The
       panel is 440px wide in a 1280px window (the three-column home page) and over 1100px in a
       1920px one, and a window breakpoint cannot tell those apart: the one-line row used to start
       at `lg`, and its fixed tracks ran 30px past the panel at 1280. The breakpoint is in em, and
       a container query reads em off the container's own text size, so it moves with the
       reader's SIZE setting: the line switches where the text stops fitting, at any size. -->
  <div class="@container">
    <TuiHeader
      :label="headerLabel"
      fill
    >
      <!-- Two things give way so the label is never cut short ("… OCT 17 DR…", as it read on a
           phone and in a 440px panel at the default text size): the word MARKERS under 36em, and
           the in-range count under 31em (a phone). -->
      <template #label>
        FLAGGED<span class="hidden @[36em]:inline">{{ ' MARKERS' }}</span>{{ drawLabel }}
      </template>
      <span class="text-meta text-muted">
        <span class="text-danger">{{ flagCounts.high }} high</span>
        · <span class="text-warn">{{ flagCounts.low }} low</span>
        <span class="hidden @[31em]:inline"> · {{ flagCounts.optimal }} in range</span>
      </span>
    </TuiHeader>

    <!-- Two shapes. Narrow: name and value on one line, the range bar and its tag on the next.
         Wide (46em, about 600px at the default size): one line, name · value · bar · tag. The
         rows share this grid's tracks (subgrid), so the columns line up down the list and are
         as wide as their longest entry: nothing is cut to a pixel width that the text size
         then outgrows. -->
    <div class="grid grid-cols-[minmax(0,1fr)_auto] @[46em]:grid-cols-[minmax(0,auto)_auto_minmax(6rem,1fr)_auto] gap-x-3 gap-y-2.5 mt-3">
      <NuxtLink
        v-for="f in flagged"
        :key="f.key"
        :to="{ path: '/labs', query: { marker: f.key } }"
        class="grid grid-cols-subgrid col-span-full gap-y-1.5 items-center px-3 py-2.5 bg-raised border-l-2 hover:bg-row-hover transition-colors"
        :style="{ borderLeftColor: color(f) }"
      >
        <span class="text-row text-hi truncate">{{ markerSlotLabel(f.key, f.meta.label) }}<span
          v-if="f.date !== drawDate"
          class="ml-1.5 text-micro text-muted"
          :title="`Not on the ${drawDate ? formatDate(drawDate, 'monthDay') : 'latest'} draw — the newest reading, from ${formatDate(f.date, 'monthDay')}`"
        >· {{ formatDate(f.date, 'monthDay') }}</span></span>

        <span
          class="num-display text-stat leading-none whitespace-nowrap text-right @[46em]:text-left"
          :style="{ color: color(f) }"
        >{{ f.valueText }}<span
          v-if="f.meta.unit"
          class="ml-1 text-micro text-muted"
        >{{ f.meta.unit }}</span></span>

        <!-- The second line when narrow; dissolved when wide, so the bar and the tag take the
             grid's third and fourth tracks. The tag keeps the width of its longest wording
             ("HIGH · no change"), so every bar on the narrow layout is the same length. -->
        <span class="col-span-full flex items-center gap-3 @[46em]:contents">
          <TuiRangeBar
            :value="f.value"
            :meta="f.meta"
            class="flex-1 min-w-0"
          />

          <span
            class="min-w-[16ch] shrink-0 text-meta text-right whitespace-nowrap"
            :style="{ color: color(f) }"
          >{{ tag(f) }}</span>
        </span>
      </NuxtLink>
    </div>

    <p
      v-if="!flagged.length"
      class="mt-3 text-small text-muted"
    >
      {{ hasDraw ? 'Every current reading is in range.' : 'No lab draws recorded yet.' }}
    </p>
  </div>
</template>

<script setup lang="ts">
import { STATUS_COLORS } from '~/utils/chartTheme'
import { markerSlotLabel } from '#shared/utils/estradiol'
import { fmtMarkerValue } from '#shared/utils/markerValue'
import type { FlaggedMarker } from '~/composables/useOverview'

const props = defineProps<{
  flagged: FlaggedMarker[]
  flagCounts: { high: number, low: number, optimal: number }
  drawDate: string | null
}>()

const hasDraw = computed(() => props.drawDate != null)

/** " · DEC 19 DRAW", or nothing before the first draw. */
const drawLabel = computed(() =>
  props.drawDate ? ` · ${formatDate(props.drawDate, 'monthDay').toUpperCase()} DRAW` : ''
)
// The whole label, for TuiHeader's `label`; the #label slot prints it with MARKERS droppable.
const headerLabel = computed(() => `FLAGGED MARKERS${drawLabel.value}`)

function color(f: FlaggedMarker) {
  return STATUS_COLORS[f.status]
}

// One rule for every printed reading (shared/utils/markerValue.ts): a whole number as itself,
// anything else to one decimal — the same figure the marker's own card shows. This tile had its
// own two-decimal copy, so a free T % read 1.67 here and 1.7 on the card (audit #43 item 51).
const format = fmtMarkerValue

/** e.g. "HIGH ▲ 1782", "HIGH ▼ 172.9", "LOW · first" on a first-ever reading, "HIGH · no change"
 * when the move is under the printed resolution. A bound has no change to compute, and says which
 * bound it is: an LH printed "<0.3" read "LOW · first" on every draw (audit #44 item 23). */
function tag(f: FlaggedMarker) {
  const label = f.status.toUpperCase()
  if (f.bound) return `${label} · ${f.bound}`
  if (f.delta == null) return `${label} · first`
  if (Math.abs(f.delta) < 0.05) return `${label} · no change`
  const arrow = f.delta >= 0 ? '▲' : '▼'
  return `${label} ${arrow} ${format(Math.abs(f.delta))}`
}
</script>
