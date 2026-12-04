<template>
  <div>
    <JournalHeader
      section="COMPOUND"
      :meta="compoundName"
    >
      <template #actions>
        <span
          class="w-2.5 h-2.5 rounded-full shrink-0 glow-dot"
          :style="{ background: compoundColor, boxShadow: `0 0 8px ${compoundColor}` }"
        />
        <span
          v-if="info"
          class="text-meta text-accent border border-line-accent px-2 py-1 uppercase tracking-[0.08em]"
        >{{ info.category }}</span>
        <span
          v-if="onDays.length"
          class="text-meta text-muted tracking-[0.06em] uppercase"
        >{{ usageSummary }}</span>
      </template>
    </JournalHeader>
    <JournalNav />

    <TuiDataState
      :error="error"
      @retry="refresh"
    />

    <!-- Drug-gene notes that bear on this compound (item 78): hand-entered on /journal/protocol -->
    <div
      v-if="pgx.length"
      class="px-4 sm:px-6 py-3 border-b border-line"
      data-pgx-compound
    >
      <p
        v-for="n in pgx"
        :key="n.id"
        class="text-small leading-[1.7] text-warn border-l-2 border-warn pl-2.5"
      >
        <span class="text-hi">{{ pgxHeading(n) }}</span> — {{ n.note }}
      </p>
    </div>

    <!-- Stat cells -->
    <div
      v-if="onDays.length"
      class="grid grid-cols-2 lg:grid-cols-4 gap-px bg-line border-b border-line"
    >
      <div class="bg-bg px-4 sm:px-6 py-3.5">
        <p class="text-label text-muted uppercase tracking-[0.12em]">
          Total {{ isInjected ? 'injections' : 'doses' }}
        </p>
        <p class="num-display text-display leading-none mt-1.5">
          {{ totalDoses }}
        </p>
      </div>
      <div class="bg-bg px-4 sm:px-6 py-3.5">
        <p class="text-label text-muted uppercase tracking-[0.12em]">
          Avg dose
        </p>
        <p class="num-display text-display leading-none mt-1.5">
          {{ avgDose }}<span class="text-meta text-muted"> {{ unit }}</span>
        </p>
        <p
          v-if="avgDoseEquiv"
          class="text-meta text-muted mt-1"
        >
          {{ avgDoseEquiv }}
        </p>
      </div>
      <div class="bg-bg px-4 sm:px-6 py-3.5">
        <p class="text-label text-muted uppercase tracking-[0.12em]">
          First used
        </p>
        <p class="num-display text-display leading-none mt-1.5">
          {{ formatDate(onDays[0]!.date, 'monthDay').toUpperCase() }}
        </p>
      </div>
      <div class="bg-bg px-4 sm:px-6 py-3.5">
        <p class="text-label text-muted uppercase tracking-[0.12em]">
          {{ isInjected ? 'Sites' : 'Route' }}
        </p>
        <p class="text-prose text-body mt-2.5">
          {{ sitesLabel || '—' }}
        </p>
      </div>
    </div>

    <p
      v-if="!onDays.length"
      class="px-4 sm:px-6 py-4 text-small text-muted"
    >
      No doses of {{ compoundName }} logged yet.
    </p>

    <!-- Main split. Both sections need min-w-0: stacked to one auto column below lg, the
         track's minimum is its widest item's min-content width, and an echarts svg keeps
         explicit pixel dimensions — after a landscape→portrait rotation it held the grid at
         landscape width, so the charts never saw the resize that would have shrunk them and
         Safari zoomed the page out around a header that stayed put (same fix as index.vue). -->
    <div class="grid gap-px bg-line lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
      <section class="bg-bg px-4 sm:px-6 py-4 space-y-4 min-w-0">
        <!-- Vitals on vs off -->
        <div v-if="hasVitalsData">
          <TuiHeader
            label="VITALS · ON DAYS VS OFF"
            :dashes="4"
          />
          <!-- Four columns of numbers inside a 380px track: UTable scrolls itself sideways, which
               a plain table didn't (it overflowed the page on a phone). -->
          <UTable
            :data="vitalsRows"
            :columns="VITALS_COLUMNS"
            class="mt-2.5"
          >
            <template #on-header>
              <span class="inline-flex items-center gap-1.5">
                <span
                  class="w-1.5 h-1.5 rounded-full"
                  :style="{ background: compoundColor }"
                />
                On
              </span>
            </template>
            <template #label-cell="{ row }">
              <span class="text-muted uppercase text-meta tracking-[0.08em]">{{ row.original.label }}</span>
            </template>
            <template #on-cell="{ row }">
              <span class="text-hi">{{ row.original.on ?? '—' }}</span>
            </template>
            <template #off-cell="{ row }">
              <span class="text-muted">{{ row.original.off ?? '—' }}</span>
            </template>
            <template #deltaText-cell="{ row }">
              <span :class="row.original.deltaClass">{{ row.original.deltaText }}</span>
            </template>
          </UTable>
          <p class="mt-2 text-meta text-faint leading-[1.6]">
            {{ onDaysWithVitals }} on-day vs {{ offDaysWithVitals.toLocaleString('en-US') }} off-day readings · correlation only — not causal
          </p>
        </div>

        <!-- Dossier -->
        <div v-if="info">
          <TuiHeader
            label="DOSSIER"
            :dashes="20"
          />
          <p class="mt-2.5 text-row leading-[1.7] text-dim">
            {{ info.summary }}
          </p>
          <dl class="mt-3 space-y-2 text-small">
            <div v-if="info.aka">
              <dt class="text-label text-muted uppercase tracking-[0.12em]">
                Also known as
              </dt>
              <dd class="text-dim">
                {{ info.aka }}
              </dd>
            </div>
            <div>
              <dt class="text-label text-muted uppercase tracking-[0.12em]">
                Typical dosing
              </dt>
              <dd class="text-dim">
                {{ dosingLine }}
              </dd>
            </div>
            <div v-if="info.reconstitution">
              <dt class="text-label text-muted uppercase tracking-[0.12em]">
                Reconstitution
              </dt>
              <dd class="text-dim">
                {{ info.reconstitution.instructions }}
              </dd>
              <dd
                v-if="info.reconstitution.measuring"
                class="text-faint"
              >
                {{ info.reconstitution.measuring }}
              </dd>
            </div>
            <div v-if="info.cycling">
              <dt class="text-label text-muted uppercase tracking-[0.12em]">
                Cycling
              </dt>
              <dd class="text-dim">
                {{ info.cycling }}
              </dd>
            </div>
            <div>
              <dt class="text-label text-muted uppercase tracking-[0.12em]">
                Storage
              </dt>
              <dd class="text-dim">
                {{ info.storage }}
              </dd>
            </div>
            <div v-if="info.halfLife">
              <dt class="text-label text-muted uppercase tracking-[0.12em]">
                Half-life
              </dt>
              <dd class="text-dim">
                {{ info.halfLife }}
              </dd>
            </div>
          </dl>
          <p
            v-if="info.caution"
            class="mt-3 text-small text-warn leading-[1.6]"
          >
            ⚠ {{ info.caution }}
          </p>
        </div>

        <!-- The compound's own photo record (audit #44 item 69): for a hair-loss medication
             the hairline and the crown, the frame from before it started beside the newest.
             Photos are the doctor's blind spot (the list refuses that role): none there. -->
        <div
          v-if="photoRegions && framePairs.some(p => p.latest)"
          data-compound-photos
        >
          <TuiHeader
            :label="photoRegions.label"
            :dashes="12"
          >
            <NuxtLink
              to="/journal/photos"
              class="text-label text-muted hover:text-accent normal-case"
            >all photos →</NuxtLink>
          </TuiHeader>
          <div class="mt-2.5 space-y-3">
            <figure
              v-for="p in framePairs"
              :key="p.category"
              class="min-w-0"
              data-compound-pair
            >
              <div
                v-if="p.frames.length"
                class="grid grid-cols-2 gap-1.5"
              >
                <NuxtLink
                  v-for="f in p.frames"
                  :key="f.id"
                  :to="`/journal/${f.date}`"
                  class="relative block aspect-square overflow-hidden border border-line-soft hover:border-line-accent transition-colors"
                  :aria-label="`${photoCategoryLabel(p.category)} photo from ${formatDate(f.date)}`"
                >
                  <img
                    :src="f.thumbUrl ?? f.url"
                    alt=""
                    loading="lazy"
                    class="w-full h-full object-cover"
                    :style="photoFrameStyle(f)"
                  >
                  <span class="absolute left-1 bottom-1 px-1 bg-bg/80 text-label tabular-nums text-dim">{{ formatDateTerse(f.date) }}</span>
                </NuxtLink>
              </div>
              <figcaption class="mt-1 text-meta text-muted">
                <span class="text-label uppercase tracking-[0.08em] text-dim">{{ photoCategoryLabel(p.category) }}</span>
                · {{ p.caption }}
              </figcaption>
            </figure>
          </div>
          <p
            v-if="compoundSince"
            class="mt-2 text-meta text-faint leading-[1.6]"
          >
            On the protocol since {{ formatDate(compoundSince) }}. A baseline is the last frame on or before that day.
          </p>
        </div>
      </section>

      <section class="bg-bg px-4 sm:px-6 py-4 space-y-4 min-w-0">
        <!-- Daily dose step chart. Shares its x-axis and gutters with the modeled curve below,
             so the dates line up between the two. -->
        <div v-if="doseChart.length >= 2">
          <TuiHeader :label="`DAILY DOSE · ${unit.toUpperCase()}`">
            <span class="text-label text-muted">{{ doseRangeLabel }}</span>
          </TuiHeader>
          <div class="mt-2.5">
            <ClientOnly>
              <AreaChart
                :data="doseChart"
                :categories="{ dose: { name: `Dose (${unit})`, color: compoundColor } }"
                :height="150"
                :mark-lines="exposureMarks"
                point-key="dosed"
                fixed-gutter
                step
              />
              <template #fallback>
                <div class="h-38" />
              </template>
            </ClientOnly>
          </div>
          <div class="flex items-baseline justify-between gap-3 mt-1 text-meta text-muted">
            <span>{{ doseSummary.start }}</span>
            <span>{{ doseSummary.recent }}</span>
          </div>
        </div>

        <!-- Modeled exposure (slow-release compounds only) -->
        <div v-if="exposureChart.length >= 2">
          <TuiHeader label="ESTIMATED LEVELS · MODELED">
            <span class="text-label text-muted">% OF PEAK</span>
          </TuiHeader>
          <div class="mt-2.5">
            <ClientOnly>
              <AreaChart
                :data="exposureChart"
                :categories="{ level: { name: '% of recent peak', color: compoundColor } }"
                :height="150"
                :mark-lines="exposureMarks"
                fixed-gutter
                area
              />
              <template #fallback>
                <div class="h-38" />
              </template>
            </ClientOnly>
          </div>
          <p class="mt-1.5 text-meta text-faint leading-[1.6]">
            Bateman superposition of your logged doses ({{ pkModelNote }}) — relative shape only, not measured serum levels.{{ exposureMarks.length ? ' Dashed guides mark lab draws.' : '' }}
          </p>
        </div>

        <!-- Recent doses -->
        <div v-if="recentDoses.length">
          <TuiHeader
            :label="isInjected ? 'RECENT INJECTIONS' : 'RECENT DOSES'"
            :dashes="10"
          />
          <UTable
            :data="recentDoses"
            :columns="doseColumns"
            :meta="doseTableMeta"
            class="mt-2.5"
          >
            <!-- The date is a real link (keyboard / middle-click work) and only for roles that
                 can open the day; the doctor sees the dose history without a dead-end jump. -->
            <template #date-cell="{ row }">
              <NuxtLink
                v-if="canOpenDays"
                :to="`/journal/${row.original.date}`"
                class="hover:text-accent"
              >{{ row.original.date }}</NuxtLink>
              <template v-else>
                {{ row.original.date }}
              </template>
            </template>
            <template #time-cell="{ row }">
              <span class="text-muted">{{ row.original.time || '—' }}</span>
            </template>
            <template #dose-cell="{ row }">
              <span class="text-hi">{{ row.original.dose }}</span> <span class="text-muted">{{ row.original.unit }}</span>
            </template>
            <template #site-cell="{ row }">
              <span class="text-muted uppercase">{{ shortSite(row.original.site) }}</span>
            </template>
          </UTable>
        </div>

        <!-- Syringe units for the current mix -->
        <div v-if="isInjected && currentMix && syringeChart.length">
          <TuiHeader
            label="SYRINGE UNITS · YOUR MIX"
            :dashes="4"
          >
            <NuxtLink
              :to="calculatorLink"
              class="text-label text-accent hover:text-accent-hover"
            >calculator →</NuxtLink>
          </TuiHeader>
          <p class="mt-2 text-meta text-muted">
            {{ mixLine }}
          </p>
          <div class="mt-2">
            <ClientOnly>
              <BarChart
                :data="syringeChart"
                :categories="{ units: { name: 'Units', color: compoundColor } }"
                :y-axis-keys="['units']"
                x-axis-key="dose"
                :height="150"
              />
              <template #fallback>
                <div class="h-38" />
              </template>
            </ClientOnly>
          </div>
          <p class="mt-1.5 text-meta text-faint leading-[1.6]">
            Based on your most recently logged mix ({{ formatDate(currentMix.date) }}). Units are for a U-100 insulin syringe (1 unit = 0.01 mL) — recalculate if you change vial size or dilution.
          </p>
        </div>
      </section>
    </div>

    <p class="px-4 sm:px-6 py-3 text-meta text-faint border-t border-line">
      {{ GENERAL_DISCLAIMER }}
    </p>
  </div>
</template>

<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { diffDays, eachDay, shiftDays } from '#shared/utils/dates'
import { getCompoundColor, isInjectedSite } from '~/data/journal'
import type { PeptideEntry } from '~/data/journal'
import { getCompoundInfo, GENERAL_DISCLAIMER } from '~/data/compoundInfo'
import { calcUnits, convertUnitFor, iuEquivalentLabel } from '#shared/utils/peptideCalc'
import type { DoseUnit } from '#shared/types/journal'
import { pgxHeading, pgxNotesForCompound } from '#shared/utils/pgx'
import { photoCategoryLabel } from '#shared/utils/photoCategories'
import { compoundPhotoRegions, photoPairs } from '#shared/utils/photoRecord'
import { PK_MODELS, exposureSeries, pkDosesFor } from '#shared/utils/pk'

const route = useRoute()
const { role } = await useAuth()
// Dose rows link to /journal/<date> only for roles allowed there (shared/utils/access.ts).
const canOpenDays = computed(() => isFullAccessRole(role.value))
const compoundName = computed(() => decodeURIComponent(route.params.name as string))
// Must come after compoundName: unhead resolves the getter synchronously during client setup,
// so referencing it earlier threw a TDZ error that aborted hydration (page rendered but inert).
useSeoMeta({ title: () => compoundName.value })
const compoundColor = computed(() => getCompoundColor(compoundName.value))
const info = computed(() => getCompoundInfo(compoundName.value))
// The drug-gene notes naming this compound (item 78).
const { data: pgxData } = usePgxNotes()
const pgx = computed(() => pgxNotesForCompound(pgxData.value ?? [], compoundName.value))

const { data, refresh, error } = await useJournalEntries()
const { data: labsData } = await useLabsEntries()

const entries = computed(() => data.value ?? [])

function dosesOf(entry: { peptides?: PeptideEntry[] }) {
  return (entry.peptides ?? []).filter(p => p.compound === compoundName.value)
}

const onDays = computed(() => entries.value.filter(e => dosesOf(e).length > 0))
const offDays = computed(() => entries.value.filter(e => dosesOf(e).length === 0))

// --- Stats ---
const allDoses = computed(() =>
  onDays.value.flatMap(e => dosesOf(e).map(p => ({ ...p, date: e.date })))
)

const totalDoses = computed(() => allDoses.value.length)
const unit = computed(() => allDoses.value.at(-1)?.unit ?? 'mg')

/**
 * A dose in the page's unit (the latest dose's). The average, the step chart, its captions and
 * the syringe table all add doses together, and summed raw a 250 mcg beside a 0.25 mg read 125
 * "mg" (audit #43 item 10). Null for a dose that can't be converted — an IU dose of a compound
 * with no IU factor among mass doses — which is left out rather than guessed.
 */
function inUnit(p: PeptideEntry): number | null {
  const dose = convertUnitFor(compoundName.value, p.dose, p.unit ?? 'mg', unit.value)
  return dose == null ? null : Math.round(dose * 1e4) / 1e4
}

/** The doses that convert, each in the page's unit. */
const unitDoses = computed(() => allDoses.value.flatMap((p) => {
  const dose = inUnit(p)
  return dose == null ? [] : [dose]
}))

/**
 * Whether every logged dose of this compound went in through a needle — the whole page
 * says "injections" only when that holds. Orals and nasal sprays (finasteride, modafinil)
 * get neutral "dose" wording, and so does a compound logged both ways, since one label has
 * to cover every row in the table. Read off the logged sites rather than a hand-kept list:
 * a few compounds are legitimately taken either way.
 */
const isInjected = computed(() => {
  const sites = allDoses.value.map(p => p.site).filter(Boolean)
  return sites.length > 0 && sites.every(isInjectedSite)
})

const avgDose = computed(() => {
  const doses = unitDoses.value
  if (!doses.length) return 0
  return Math.round(doses.reduce((a, b) => a + b, 0) / doses.length * 10) / 10
})

// IU means little to intuition — say what it weighs where the factor is known (HGH, hCG).
const avgDoseEquiv = computed(() =>
  unit.value === 'iu' ? iuEquivalentLabel(compoundName.value, avgDose.value) : null
)

// Reactive: these computeds only re-ran when the doses changed, so "last today" and the
// exposure window stayed a day behind on an open tab.
const today = useToday()

const daysAgo = computed(() => {
  const last = onDays.value.at(-1)?.date
  if (!last) return null
  return diffDays(last, today.value)
})

/** "18 days used · last -3d" — the title-row usage note, assembled here so Vue's whitespace
 * condensing can't eat the separators. */
const usageSummary = computed(() => {
  const base = `${onDays.value.length} days used`
  if (daysAgo.value == null) return base
  return `${base} · last ${daysAgo.value === 0 ? 'today' : `-${daysAgo.value}d`}`
})

/** "R glute 18× · L glute 3×" — the sites cell in the stat row. */
const sitesLabel = computed(() => {
  const counts: Record<string, number> = {}
  for (const inj of allDoses.value) {
    if (inj.site) counts[inj.site] = (counts[inj.site] ?? 0) + 1
  }
  const ranked = Object.entries(counts).sort(([, a], [, b]) => b - a).slice(0, 3)
  // For an oral or nasal compound there's only one route and its count just restates the
  // total, so that cell names the route and stops there.
  if (!isInjected.value) return ranked.map(([site]) => shortSite(site)).join(' · ')
  return ranked.map(([site, count]) => `${shortSite(site)} ${count}×`).join(' · ')
})

const dosingLine = computed(() => {
  const d = info.value?.dosing
  if (!d) return ''
  return [d.range, d.frequency, d.timing, d.notes].filter(Boolean).join(' · ')
})

// --- The compound's photo record (audit #44 item 69) ---
// Only a compound whose effect is read off photos has one (shared/utils/photoRecord.ts), and
// only the roles the photo list answers: it refuses the doctor, so that view asks nothing.
const photoRegions = computed(() => compoundPhotoRegions(compoundName.value))
const photosRes = photoRegions.value && isFullAccessRole(role.value) ? usePhotoEntries() : null
const { rules: protocolRules, standing: protocolStanding } = useProtocol()
/** The first day on the protocol or in the dose log, whichever is earlier; null for neither. */
const compoundSince = computed(() => {
  const dates = [...protocolRules.value, ...protocolStanding.value].filter(s => s.compound === compoundName.value).map(s => s.from)
  const firstDose = onDays.value[0]?.date
  if (firstDose) dates.push(firstDose)
  return dates.sort()[0] ?? null
})
const framePairs = computed(() => {
  const regions = photoRegions.value
  if (!regions || !photosRes) return []
  return photoPairs(photosRes.data.value ?? [], regions.categories, compoundSince.value).map((p) => {
    const frames = [p.before, p.latest].filter(f => f != null)
    const caption = !p.latest
      ? 'not shot'
      : !p.before
          ? 'one frame on file'
          : `${p.baseline ? 'baseline' : 'earliest on file'} → latest · ${p.daysApart} d apart · ${p.count} on file`
    return { ...p, frames, caption }
  })
})

// --- Vitals correlation ---
// Needs at least 5 readings on each side before it means anything; below that the average
// swings too much on a single day to be worth showing.
const MIN_READINGS = 5

function avgVital(list: typeof entries.value, field: keyof typeof entries.value[number]): number | null {
  const vals = list
    .map(e => e[field] as number | null | undefined)
    .filter((v): v is number => v != null && v > 0)
  if (vals.length < MIN_READINGS) return null
  return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length * 10) / 10
}

const onDaysWithVitals = computed(() => onDays.value.filter(e => e.hrv != null || e.rhr != null).length)
const offDaysWithVitals = computed(() => offDays.value.filter(e => e.hrv != null || e.rhr != null).length)
const hasVitalsData = computed(() => onDaysWithVitals.value >= MIN_READINGS)

const VITALS_FIELDS = [
  { label: 'HRV', field: 'hrv', higherIsBetter: true },
  { label: 'RHR', field: 'rhr', higherIsBetter: false },
  { label: 'BP Sys', field: 'bp_systolic', higherIsBetter: false },
  { label: 'Weight', field: 'weight_lbs', higherIsBetter: null }
] as const

const vitalsRows = computed(() =>
  VITALS_FIELDS.map((r) => {
    const on = avgVital(onDays.value, r.field)
    const off = avgVital(offDays.value, r.field)
    if (on == null || off == null) {
      return { label: r.label, on, off, deltaText: '—', deltaClass: 'text-muted' }
    }
    const delta = Math.round((on - off) * 10) / 10
    let deltaClass = 'text-muted'
    if (r.higherIsBetter !== null && delta !== 0) {
      deltaClass = (r.higherIsBetter ? delta > 0 : delta < 0) ? 'text-accent' : 'text-warn'
    }
    return { label: r.label, on, off, deltaText: `${delta > 0 ? '+' : ''}${delta}`, deltaClass }
  })
)

const RIGHT = { class: { th: 'text-right', td: 'text-right' } }
const doseColumns = computed<TableColumn<(typeof recentDoses.value)[number]>[]>(() => [
  { accessorKey: 'date', header: 'Date' },
  { accessorKey: 'time', header: 'Time' },
  { accessorKey: 'dose', header: 'Dose', meta: RIGHT },
  { accessorKey: 'site', header: isInjected.value ? 'Site' : 'Route', meta: RIGHT }
])
// Rows that open their day get the row hover; the doctor's read-only rows don't.
const doseTableMeta = computed(() => ({ class: { tr: canOpenDays.value ? 'hover:bg-row-hover transition-colors' : '' } }))
const VITALS_COLUMNS: TableColumn<(typeof vitalsRows.value)[number]>[] = [
  { accessorKey: 'label', header: 'Metric' },
  { accessorKey: 'on', header: 'On', meta: RIGHT },
  { accessorKey: 'off', header: 'Off', meta: RIGHT },
  { accessorKey: 'deltaText', header: 'Diff', meta: RIGHT }
]

// --- Shared chart window ---
// Only compounds with multi-day kinetics get a modeled curve (PK_MODELS); everything else clears
// in hours and the dose chart alone tells the story. When the curve shows, the two charts stack,
// so they plot the same calendar days over the same window — one point per dosing day over the
// full history above one point per day over the last 120 put "Sep 7" in two different places.
// The window runs from the first dose, capped at EXPOSURE_DAYS, through today.
const EXPOSURE_DAYS = 120

const pkModel = computed(() => PK_MODELS[compoundName.value])

/** Total logged on each dosing day in the page's unit, oldest first — the source for the step
 * chart and its captions. A day whose doses all fail to convert is left out. */
const dailyTotals = computed(() =>
  onDays.value.flatMap((e) => {
    const doses = dosesOf(e).map(inUnit).filter((d): d is number => d != null)
    if (!doses.length) return []
    return [{ date: e.date, dose: Math.round(doses.reduce((sum, d) => sum + d, 0) * 10) / 10 }]
  })
)

const chartWindow = computed(() => {
  if (!pkModel.value) return null
  const floor = shiftDays(today.value, -(EXPOSURE_DAYS - 1))
  const first = dailyTotals.value[0]?.date
  // Nothing left to model once the last dose fell out of the window.
  if (!first || !dailyTotals.value.some(d => d.date >= floor)) return null
  return { from: first > floor ? first : floor, to: today.value }
})

// --- Dose chart ---
// `dosed` flags the actual dosing days: those get point markers, the held days between don't.
// Dates are ISO days: AreaChart formats the axis and adds ’yy once the history spans years, so
// the same month-day of two years can no longer collapse onto one x.
const doseChart = computed(() => {
  const win = chartWindow.value
  if (!win) {
    return dailyTotals.value.map(d => ({ date: d.date, dose: d.dose, dosed: true }))
  }
  // Daily grid to match the curve below. The step holds the last dose across the days between
  // injections, and forward from the latest one to today. A window clipped at 120 days opens
  // on whatever dose was current then.
  const byDay = new Map(dailyTotals.value.map(d => [d.date, d.dose]))
  let held = dailyTotals.value.filter(d => d.date < win.from).at(-1)?.dose ?? 0
  return eachDay(win.from, win.to).map((date) => {
    const dose = byDay.get(date)
    if (dose != null) held = dose
    return { date, dose: held, dosed: dose != null }
  })
})

/** The chart's own span: the shared window when the curve shows, first → last dose otherwise. */
const doseRangeLabel = computed(() => {
  const first = doseChart.value[0]?.date
  const last = doseChart.value.at(-1)?.date
  if (!first || !last) return ''
  const label = (d: string) => (first.slice(0, 4) === last.slice(0, 4) ? formatDate(d, 'monthDay') : formatDateTerse(d)).toUpperCase()
  return `${label(first)} → ${label(last)}`
})

/** Captions under the step chart: where the dose started, and where it sits now. Read off the
 * dosing days, not the daily grid, so a long hold doesn't outvote the doses actually given. */
const doseSummary = computed(() => {
  const doses = dailyTotals.value.map(d => d.dose)
  if (!doses.length) return { start: '', recent: '' }
  const first = doses[0]!
  const last = doses.at(-1)!
  // The mode is a better "steady" reading than the mean when a dose steps between levels.
  const counts = new Map<number, number>()
  for (const d of doses) counts.set(d, (counts.get(d) ?? 0) + 1)
  const steady = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0]
  const recent = steady === last
    ? `${last}${unit.value} steady`
    : `${steady}${unit.value} steady · ${last}${unit.value} last`
  return { start: `${first}${unit.value} start`, recent }
})

// --- Modeled exposure ---
const exposureChart = computed(() => {
  const model = pkModel.value
  const win = chartWindow.value
  if (!model || !win) return []
  // The full dose history: doses before the window still contribute their tails.
  const doses = pkDosesFor(entries.value, compoundName.value, model)
  const points = exposureSeries(doses, model, win.from, win.to)
  const max = Math.max(...points.map(p => p.level))
  if (max <= 0) return []
  return points.map(p => ({
    date: p.date,
    level: Math.round((p.level / max) * 1000) / 10
  }))
})

/** Lab draws inside the shared window — dashed guides on both stacked charts. */
const exposureMarks = computed(() => {
  const win = chartWindow.value
  if (!win) return []
  return (labsData.value ?? [])
    .filter(l => l.date >= win.from && l.date <= win.to)
    .map(l => l.date)
})

const pkModelNote = computed(() => {
  const model = pkModel.value
  if (!model) return ''
  return `release t½ ~${model.absorptionHalfLifeDays}d · elimination t½ ~${model.eliminationHalfLifeDays}d`
})

// --- Syringe units ---
const reconstitutions = computed(() =>
  entries.value
    .flatMap(e =>
      (e.reconstitutions ?? [])
        .filter(r => r.compound === compoundName.value)
        .map(r => ({ ...r, date: e.date }))
    )
    .sort((a, b) => a.date.localeCompare(b.date))
)

const currentMix = computed(() => reconstitutions.value.at(-1) ?? null)

const mixLine = computed(() => {
  const mix = currentMix.value
  if (!mix) return ''
  // When the vial is labeled in a different unit than the doses (HGH: mg vial, IU doses),
  // spell out what the vial holds in dose units so the two scales connect.
  const vialInDoseUnit = mix.vial_unit !== unit.value
    ? convertUnitFor(compoundName.value, mix.vial_amount, mix.vial_unit, unit.value as DoseUnit)
    : null
  const vialEquiv = vialInDoseUnit != null ? ` (≈ ${Math.round(vialInDoseUnit * 100) / 100} ${unit.value})` : ''
  const parts = [`${mix.vial_amount}${mix.vial_unit} vial${vialEquiv} + ${mix.bac_water_ml}mL BAC water`]
  const perMl = mix.bac_water_ml ? Math.round((mix.vial_amount / mix.bac_water_ml) * 1000) / 1000 : null
  if (perMl != null) parts.push(`≈ ${perMl} ${mix.vial_unit}/mL`)
  const units = calcUnits(1, unit.value as DoseUnit, mix.vial_amount, mix.vial_unit, mix.bac_water_ml, compoundName.value)
  if (units) parts.push(`1 unit ≈ ${Math.round((1 / units) * 1000) / 1000} ${unit.value}`)
  return parts.join(' · ')
})

const syringeChart = computed(() => {
  const mix = currentMix.value
  if (!mix) return []
  const doses = [...new Set(unitDoses.value)].sort((a, b) => a - b)
  return doses
    .map((dose) => {
      const units = calcUnits(dose, unit.value as DoseUnit, mix.vial_amount, mix.vial_unit, mix.bac_water_ml, compoundName.value)
      return { dose: `${dose} ${unit.value}`, units: units != null ? Math.round(units * 10) / 10 : null }
    })
    .filter((d): d is { dose: string, units: number } => d.units != null)
})

const calculatorLink = computed(() => {
  const mix = currentMix.value
  if (!mix) return '/tools/calculator'
  return {
    path: '/tools/calculator',
    query: {
      vialAmount: mix.vial_amount,
      vialUnit: mix.vial_unit,
      bacWaterMl: mix.bac_water_ml,
      dose: avgDose.value,
      doseUnit: unit.value,
      // Lets the calculator bridge IU↔mass for this compound (HGH: mg vial, IU doses).
      compound: compoundName.value
    }
  }
})

const recentDoses = computed(() => [...allDoses.value].reverse().slice(0, 20))
</script>
