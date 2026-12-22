<template>
  <!-- A container: the three arrangements below follow this panel's width, not the window's
       (see HomeFlaggedMarkers for why, and for the em breakpoints). -->
  <div
    v-if="latest"
    class="@container"
  >
    <TuiHeader
      :label="`BODY COMPOSITION · ${formatDate(latest.date, 'monthDay').toUpperCase()} SCAN`"
      fill
      class="mt-5"
    >
      <span class="text-label text-muted">
        <span class="hidden @[36em]:inline">hover a region · </span>
        <NuxtLink
          to="/labs/dexa"
          class="text-accent hover:text-accent-hover"
        >full scan →</NuxtLink>
      </span>
    </TuiHeader>

    <!-- Three arrangements of the same three blocks (figure, tiles, region rows), by the
         panel's width:
         - narrow (a phone): the figure as a 128px thumbnail with the tiles stacked beside it,
           the region rows below across the width;
         - middle (33em, about 430px: the three-column home page in a 1280px window): the tiles
           in a row across the top, the thumbnail beside the region rows;
         - wide (56em, about 730px): the big figure down the left, tiles and rows to its right.
         The wide one used to start at the window's `sm`, so a 440px panel got a 232px figure
         and three 56px tiles: figures cut off, "vs JUN 12" one word to a line. -->
    <div class="grid grid-cols-[128px_minmax(0,1fr)] [grid-template-areas:'figure_tiles'_'rows_rows'] @[33em]:[grid-template-areas:'tiles_tiles'_'figure_rows'] @[56em]:grid-cols-[232px_minmax(0,1fr)] @[56em]:[grid-template-areas:'figure_tiles'_'figure_rows'] gap-x-4 @[56em]:gap-x-6 gap-y-3 mt-2.5 items-start">
      <!-- The figure: the real body mesh, flat front view, mounted once it scrolls into reach
           (three.js is a separate chunk, and on a phone this row sits well below the fold).
           The hand-drawn map stands in without WebGL, as on the DEXA page. -->
      <div
        ref="stageWrap"
        class="min-w-0 [grid-area:figure]"
      >
        <ClientOnly v-if="webgl">
          <LabsBodyMesh
            v-if="inReach"
            v-model:highlight="highlight"
            mode="flat"
            compact
            :regions="latest.regions"
            :symmetry="latest.symmetry"
            :dates="{ latest: latest.date, previous: previous?.date ?? null }"
            @unsupported="webgl = false"
          />
          <div
            v-else
            class="aspect-3/4 bg-inset border border-line-soft"
          />
          <template #fallback>
            <div class="aspect-3/4 bg-inset border border-line-soft" />
          </template>
        </ClientOnly>
        <LabsBodyMap
          v-else
          v-model:highlight="highlight"
          :regions="latest.regions"
          :symmetry="latest.symmetry"
        />
      </div>

      <!-- Headline tiles, the same three the DEXA page leads with -->
      <div class="min-w-0 [grid-area:tiles] grid grid-cols-1 @[33em]:grid-cols-3 gap-2">
        <NuxtLink
          v-for="cell in cells"
          :key="cell.key"
          to="/labs/dexa"
          :aria-label="`${cell.label} ${cell.value}${cell.unit ? ` ${cell.unit}` : ''} — open body composition`"
          class="block bg-raised border border-line-soft px-3 py-2 hover:bg-row-hover hover:border-line-input transition-colors min-w-0"
        >
          <p class="text-label text-muted uppercase tracking-[0.12em] truncate">
            {{ cell.label }}
          </p>
          <p
            class="num-display text-figure @[33em]:text-hero leading-none mt-1 whitespace-nowrap"
            :class="cell.accent ? 'text-accent' : 'text-hi'"
          >
            {{ cell.value }}<span
              v-if="cell.unit"
              class="text-label text-muted ml-1 font-sans"
            >{{ cell.unit }}</span>
          </p>
          <p
            v-if="cell.delta"
            class="text-label mt-1 tabular-nums"
            :class="cell.delta.class"
          >
            {{ cell.delta.text }}
          </p>
        </NuxtLink>
      </div>

      <div class="min-w-0 [grid-area:rows] flex flex-col gap-3">
        <!-- Fat % by region. Hovering a row lights the region on the figure, and the reverse.
             The rows share one set of tracks (subgrid) so the label column is as wide as the
             longest label — "GYNOID · HIPS" — and nothing truncates; a fixed 84px cut the two
             trunk sub-regions to "ANDROID (A…". The figure and change columns size to their
             text the same way: at 52px and 64px they left the bar no room beside the thumbnail
             and pushed the change column out of the panel. -->
        <div class="grid grid-cols-[auto_auto_minmax(2rem,1fr)_auto] gap-x-3 text-small">
          <div
            v-for="r in regions"
            :key="r.key"
            class="grid grid-cols-subgrid col-span-4 items-center py-0.5 -mx-1.5 px-1.5 transition-colors"
            :class="highlight === r.key ? 'bg-row-hover' : ''"
            @pointerenter="highlight = r.key"
            @pointerleave="highlight = null"
          >
            <span class="text-label text-muted uppercase tracking-widest whitespace-nowrap">{{ r.label }}</span>
            <span
              class="text-right tabular-nums"
              :class="highlight === r.key ? 'text-accent' : 'text-hi'"
            >{{ r.pct }}</span>
            <span class="relative h-1.25 bg-line-soft min-w-0">
              <span
                class="absolute inset-y-0 left-0 bg-accent transition-opacity"
                :class="highlight === r.key ? 'opacity-90' : 'opacity-60'"
                :style="{ width: `${r.fill}%` }"
              />
            </span>
            <span
              class="text-right text-meta tabular-nums whitespace-nowrap"
              :class="r.deltaClass"
            >{{ r.delta }}</span>
          </div>
        </div>

        <p class="text-meta text-muted flex flex-wrap gap-x-4 gap-y-0.5">
          <span
            v-for="f in facts"
            :key="f.text"
          >{{ f.text }} <span
            v-if="f.tag"
            :class="f.tagClass"
          >{{ f.tag }}</span></span>
        </p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { DexaEntry, DexaRegion } from '~/composables/useDexaEntries'
import { DEXA_OTHER_METRICS, regionShortLabel } from '~/data/dexa'
import { DEXA_NOISE, deltaInfo } from '~/utils/dexaDeltas'
import { diffDays } from '#shared/utils/dates'

// The home page's body-composition row: the latest scan on the real body mesh (flat, compact),
// the three headline figures with their change since the previous scan, fat % by region, and
// one line of the smaller facts. Mockup A of the Oct 2026 redesign; the DEXA page has the rest.
const props = defineProps<{
  latest: DexaEntry | null
  /** The scan before it, for the deltas. */
  previous: DexaEntry | null
}>()

const highlight = ref<string | null>(null)
const webgl = ref(true)

// Mount the mesh (and its three.js chunk) only once the row is near the viewport. On a wide
// screen that is immediately; on a phone the row sits a few screens down and may never be.
const stageWrap = useTemplateRef('stageWrap')
const inReach = ref(false)
const { stop } = useIntersectionObserver(stageWrap, (entries) => {
  if (entries.some(e => e.isIntersecting)) {
    inReach.value = true
    stop()
  }
}, { rootMargin: '240px' })

const prevLabel = computed(() => props.previous ? ` vs ${formatDate(props.previous.date, 'monthDay').toUpperCase()}` : '')

// The report's "fit" band for men runs to ~21%; the same cutoff the DEXA page's cell uses.
const BODY_FAT_IDEAL_MAX = 21

const cells = computed(() => {
  const e = props.latest
  if (!e) return []
  const p = props.previous
  const spec = [
    { key: 'body_fat_pct', label: 'Body fat %', unit: '', decimals: 1, good: 'down' as const, noise: DEXA_NOISE.pct, read: (x: DexaEntry) => x.total.body_fat_pct ?? null },
    { key: 'lean_mass_lbs', label: 'Lean mass', unit: 'lbs', decimals: 1, good: 'up' as const, noise: DEXA_NOISE.mass, read: (x: DexaEntry) => x.total.lean_mass_lbs ?? null },
    { key: 'fat_mass_lbs', label: 'Fat mass', unit: 'lbs', decimals: 1, good: 'down' as const, noise: DEXA_NOISE.mass, read: (x: DexaEntry) => x.total.fat_mass_lbs ?? null }
  ]
  // A figure the scan didn't carry is a dash, not a crash: every DEXA field is optional.
  return spec.map((s) => {
    const raw = s.read(e)
    const delta = deltaInfo(raw, p ? s.read(p) : null, s.decimals, s.good, s.noise)
    return {
      key: s.key,
      label: s.label,
      unit: s.unit,
      value: raw == null ? '—' : raw.toFixed(s.decimals),
      accent: s.key === 'body_fat_pct' && raw != null && raw <= BODY_FAT_IDEAL_MAX,
      delta: delta ? { text: `${delta.text}${prevLabel.value}`, class: delta.class } : null
    }
  })
})

const REGION_ORDER = ['arms', 'legs', 'trunk', 'android', 'gynoid']

// Bar fill follows the mesh shader's wash: 8% fat is empty, 35% is full.
const fillPct = (fat: number) => Math.round(Math.max(0, Math.min(1, (fat - 8) / 27)) * 100)

const regions = computed(() => {
  const current = (props.latest?.regions ?? {}) as Record<string, DexaRegion | undefined>
  const prior = (props.previous?.regions ?? {}) as Record<string, DexaRegion | undefined>
  return REGION_ORDER.flatMap((key) => {
    const r = current[key]
    if (r?.fat_pct == null) return []
    const delta = deltaInfo(r.fat_pct, prior[key]?.fat_pct, 1, 'down', DEXA_NOISE.regionPct)
    return [{
      key,
      label: regionShortLabel(key),
      pct: `${r.fat_pct.toFixed(1)}%`,
      fill: fillPct(r.fat_pct),
      delta: delta?.text ?? '—',
      deltaClass: delta?.class ?? 'text-faint'
    }]
  })
})

const AG_OPTIMAL_MAX = DEXA_OTHER_METRICS.ag_ratio?.refMax ?? 1
const VAT_IDEAL_MAX = DEXA_OTHER_METRICS.vat_volume?.refMax ?? 52

/** "A/G 0.83 optimal · VAT 2.61 in³ ideal · BMD 1.147 g/cm² · 110 days between scans" */
const facts = computed(() => {
  const e = props.latest
  if (!e) return []
  const out: Array<{ text: string, tag?: string, tagClass?: string }> = []
  // Strictly under the cutoff, as the /labs/dexa meters read it (bandTone's half-open bands) —
  // with <= here, an A/G of exactly 1.00 read "optimal" on home and "ELEVATED" there.
  if (e.ag_ratio != null) {
    const ok = e.ag_ratio < AG_OPTIMAL_MAX
    out.push({ text: `A/G ${e.ag_ratio.toFixed(2)}`, tag: ok ? 'optimal' : 'high', tagClass: ok ? 'text-accent' : 'text-warn' })
  }
  if (e.vat?.volume_in3 != null) {
    const ok = e.vat.volume_in3 < VAT_IDEAL_MAX
    out.push({ text: `VAT ${e.vat.volume_in3.toFixed(2)} in³`, tag: ok ? 'ideal' : 'elevated', tagClass: ok ? 'text-accent' : 'text-warn' })
  }
  if (e.bone_density?.total_bmd != null) {
    out.push({ text: `BMD ${e.bone_density.total_bmd.toFixed(3)} g/cm²${e.bone_density.t_score != null ? ` · T ${e.bone_density.t_score}` : ''}` })
  }
  if (props.previous) out.push({ text: `${diffDays(props.previous.date, e.date)} days between scans` })
  return out
})
</script>
