<template>
  <div>
    <!-- Title row -->
    <div class="flex flex-wrap items-baseline gap-x-4 gap-y-3 px-4 sm:px-6 pt-4">
      <h1 class="num-display text-hi text-tile leading-none">
        BLOODWORK
      </h1>
      <span
        v-if="timeTravelling"
        class="text-label tracking-[0.14em] uppercase text-accent bg-nav-active border border-line-accent px-2 py-px"
      >◷ TIME TRAVEL</span>
      <p
        v-if="latest"
        class="text-meta text-muted tracking-[0.06em] uppercase"
      >
        <template v-if="timeTravelling">
          viewing <span class="text-hi font-medium">{{ formatDateTerse(latest.date) }}</span>
          · {{ drawsBack }} {{ drawsBack === 1 ? 'draw' : 'draws' }} back
          <template v-if="latest.fasting">
            · fasting
          </template>
        </template>
        <template v-else>
          last draw <span class="text-hi font-medium">{{ formatDateTerse(latest.date) }}</span>
          <template v-if="latest.fasting">
            · fasting
          </template>
          <template v-if="pdfCount">
            · {{ pdfCount }} source pdfs
          </template>
          <template v-if="nextPlanned">
            · next <span class="text-hi font-medium">{{ formatDateTerse(nextPlanned.plan.date) }}</span>
          </template>
        </template>
        <!-- Where the viewed draw landed on each slow-release compound's curve (item 61). -->
        <template
          v-for="chip in timingChips"
          :key="chip.compound"
        >
          · <TapNote
            class="text-dim normal-case"
            :text="`${chip.compound}: last shot ${chip.timing.lastDoseDate}, ${chip.timing.phase} — ${TIMING_CAVEAT}`"
            data-timing-chip
          >
            {{ chip.text }}
          </TapNote>
        </template>
      </p>

      <div class="flex flex-wrap items-center gap-2 ml-auto">
        <SourcePdfsPopover
          v-if="allSources.length"
          :sources="allSources"
        />
        <NuxtLink
          to="/labs/ledger"
          class="tui-btn"
        >
          LEDGER →
        </NuxtLink>
        <NuxtLink
          to="/labs/report"
          class="tui-btn"
          title="One printable page for a clinician: protocol in force, out-of-range markers, hematocrit, vitals, next draw, immunizations"
        >
          REPORT →
        </NuxtLink>
        <NuxtLink
          to="/labs/hematocrit"
          class="tui-btn"
        >
          HCT →
        </NuxtLink>
        <NuxtLink
          to="/labs/dexa"
          class="tui-btn"
        >
          BODY COMP →
        </NuxtLink>
        <NuxtLink
          v-if="isOwner"
          to="/labs/upload"
          class="tui-btn tui-btn-accent"
        >
          ↑ UPLOAD RESULTS
        </NuxtLink>
      </div>
    </div>

    <TuiDataState
      :error="error"
      :empty="!latest"
      empty-title="No bloodwork yet"
      empty-description="Upload a lab PDF and the markers land here."
      @retry="refresh"
    />

    <!-- AI summary readout — shared with the DEXA page; regen is PIN-gated inside the panel -->
    <LabsAiSummaryPanel
      v-if="latest"
      class="mx-4 sm:mx-6 mt-4"
      :summary="latestSummary"
      :latest-date="latest.date"
      endpoint="/api/labs/generate-summary"
      noun="draw"
      :can-regenerate="isOwner"
      :default-open="isRecentDraw"
      @regenerated="refresh"
    />

    <!-- The next booked draw: countdown, what it answers, dated prep. Owner plans/edits here. -->
    <LabsPlannedDraws
      class="mx-4 sm:mx-6 mt-4"
      :plans="plannedDraws"
      :draw-dates="drawDates"
      :draws="draws"
      :is-owner="isOwner"
      @refresh="refreshPlanned"
    />

    <!-- Desk arithmetic for the viewed draw (item 77): PSA adjusted and its velocity, FIB-4,
         cystatin C eGFR — from the profile's birth date and the schedule, never stored. -->
    <LabsClinicalCalcs
      v-if="latest"
      class="mx-4 sm:mx-6 mt-4"
      :draws="draws"
      :draw="latest"
      :birth-date="profileData?.birth_date"
      :spans="calcSpans"
      :is-owner="isOwner"
    />

    <div class="px-4 sm:px-6 py-4 space-y-2.5">
      <!-- Category tabs: equal-width segmented row with per-category counts -->
      <TuiTabs
        v-model="activeCategory"
        :items="categories.map(c => ({ label: c.short, value: c.key, count: c.count }))"
        cols="grid-cols-3 md:grid-cols-6"
      />

      <!-- Marker cards -->
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
        <LabsMarkerCard
          v-for="key in activeMarkers"
          :key="key"
          :biomarker-key="key"
          :entries="cardEntries(key)"
          :latest-markers="timeTravelling ? newest?.markers ?? null : null"
          :auto-open="key === linkedMarker"
          :can-correct="isOwner"
          @corrected="onCorrected"
        />
      </div>
      <p
        v-if="!activeMarkers.length"
        class="py-4 text-small text-muted"
      >
        No markers recorded in this category yet.
      </p>
    </div>

    <!-- Bottom split: echo | genetic, each taking half the row -->
    <div
      class="grid gap-px bg-line border-t border-line"
      :class="geneticResults.length ? 'lg:grid-cols-2' : ''"
    >
      <section class="bg-bg px-4 sm:px-6 py-4">
        <TuiHeader
          :label="echoDate ? `ECHO · ${formatDateTerse(echoDate)}` : 'ECHO'"
          :dashes="6"
        >
          <button
            v-if="echoResults.length"
            type="button"
            class="text-label text-accent hover:text-accent-hover cursor-pointer normal-case"
            @click="echoOpen = true"
          >
            view all {{ echoResults.length }} →
          </button>
        </TuiHeader>

        <div
          v-if="echoResults.length"
          class="mt-2.5 text-small leading-[1.7]"
        >
          <div class="flex flex-wrap gap-x-5 gap-y-1">
            <span
              v-for="item in echoHighlights"
              :key="item.name"
              class="text-muted"
            >
              {{ item.name }} <span :class="colorClass(item.result, item.name)">{{ item.result }}</span>
            </span>
          </div>
          <p class="mt-2 text-muted">
            {{ echoFooter }}
          </p>
        </div>
        <p
          v-else
          class="mt-2.5 text-small text-muted"
        >
          No echocardiogram on file.
        </p>
      </section>

      <section
        v-if="geneticResults.length"
        class="bg-bg px-4 sm:px-6 py-4"
      >
        <TuiHeader
          label="GENETIC · QUALITATIVE"
          :dashes="4"
        >
          <span class="text-label text-muted normal-case">one-time results · not trended</span>
        </TuiHeader>
        <div class="flex flex-wrap gap-x-5 gap-y-1 mt-2.5 text-small">
          <span
            v-for="item in geneticResults"
            :key="`${item.date}-${item.name}`"
            class="text-muted"
          >
            {{ item.name }} <span :class="colorClass(item.result, item.name)">{{ item.result }}</span>
          </span>
        </div>
      </section>
    </div>

    <!-- Trend charts for the key markers -->
    <section
      v-if="entries.length >= 2"
      class="px-4 sm:px-6 py-4 border-t border-line"
    >
      <TuiHeader label="TRENDS" />
      <div
        v-if="trendCards.length"
        class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5 mt-2.5"
      >
        <TrendCard
          v-for="card in trendCards"
          :key="card.key"
          :label="card.label"
          :unit="card.unit"
          :data="card.data"
          :mark-lines="timeTravelling && latest ? [latest.date] : []"
          marker-key="marker"
        />
      </div>
      <p
        v-else
        class="mt-2.5 text-small text-muted"
      >
        No marker has two readings to chart yet.
      </p>

      <TuiHeader
        label="COMPARE"
        class="mt-5"
      >
        <span class="text-label text-muted normal-case">two markers, own axes</span>
      </TuiHeader>
      <LabsCompareCard
        class="mt-2.5"
        :entries="entries"
        :viewed-date="timeTravelling ? latest?.date ?? null : null"
      />
    </section>

    <!-- Time travel: scrub the whole page back to an earlier draw. Sticky, so it stays in
         reach while the cards scroll, and settles above the footer at the end. -->
    <LabsTimeScrubber
      v-if="draws.length >= 2"
      v-model="viewedDate"
      :draws="draws"
    />

    <!-- Full echo findings -->
    <UModal
      v-model:open="echoOpen"
      title="Echocardiogram"
      description="Findings from your most recent echo report"
    >
      <template #body>
        <div class="text-small">
          <div
            v-for="(item, i) in echoResults"
            :key="`${item.date}-${item.name}`"
            class="flex items-baseline justify-between gap-4 px-2 py-2"
            :class="i % 2 ? 'bg-inset' : ''"
          >
            <span class="text-muted shrink-0">{{ item.name }}</span>
            <span
              class="text-right"
              :class="colorClass(item.result, item.name)"
            >{{ item.result }}</span>
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
import { diffDays } from '#shared/utils/dates'
import { BIOMARKERS, isEchoFinding, isEchoOnly } from '~/data/biomarkers'
import type { Category } from '~/data/biomarkers'
import { TIMING_CAVEAT, drawTimingChips } from '#shared/utils/drawTimingView'
import { E2_IMMUNOASSAY, E2_SENSITIVE, estradiolKeyOn, isEstradiolKey } from '#shared/utils/estradiol'
import { isCensored, readingNoteOn } from '#shared/utils/labNotes'
import { entriesAsOf, resolveAsOf } from '#shared/utils/labsTimeline'
import { nextPlannedDraw } from '#shared/utils/plannedDraws'

useSeoMeta({ title: 'Labs' })

const { data, refresh, error } = await useLabsEntries()
const { data: plannedData, refresh: refreshPlanned } = await usePlannedDraws()
// The dose log (client-only list): the title row's "N h after T · ≈x % of peak" chips need the
// shots before the viewed draw. Empty for the doctor role, so no chips there.
const { data: journalData } = await useJournalEntries()
const { isOwner } = await useAuth()
// The calculators' inputs (item 77): the birth date is a profile fact every signed-in role gets
// (the endpoint curates per role); the 5-ARI question reads the schedule's spans.
const { data: profileData } = await useProfile()
const { rules: calcRules, standing: calcStanding } = useProtocol()
const calcSpans = computed(() => [...calcRules.value, ...calcStanding.value])
const route = useRoute()
const router = useRouter()

const entries = computed(() => data.value ?? [])

/** A reading was corrected on a marker card (item 76): the draws, and the shell's flag counts. */
function onCorrected() {
  refresh()
  refreshNuxtData('overview')
}

// --- time travel ---
// The scrubber at the bottom picks a draw, and everything above it is computed from the draws on
// or before that date — so the cards, tab counts, summary and echo panel all read as they did
// then. The viewed date lives in the URL (?asof=YYYY-MM-DD) so a scrubbed view survives a
// refresh and can be linked to; the latest draw is the absence of the param.
// Blood draws only: an echo-only row is a scan (isEchoOnly) — it is no scrubber stop, no "last
// draw", and fulfils no planned draw. It stays in `entries` for the echo panel and cardiac cards.
const draws = computed(() => entries.value.filter(e => !isEchoOnly(e)))
const drawDates = computed(() => entriesAsOf(draws.value, null).map(e => e.date))
const viewedDate = computed<string | null>({
  get: () => resolveAsOf(drawDates.value, route.query.asof),
  set: (date) => {
    const { asof: _, ...query } = route.query
    router.replace({ query: date ? { ...query, asof: date } : query })
  }
})
const timeTravelling = computed(() => viewedDate.value !== null)
const visibleEntries = computed(() => entriesAsOf(entries.value, viewedDate.value))
const visibleDraws = computed(() => visibleEntries.value.filter(e => !isEchoOnly(e)))
/** The draw being viewed — the newest one when not time-travelling. */
const latest = computed(() => visibleDraws.value.at(-1) ?? null)
const newest = computed(() => draws.value.at(-1) ?? null)

/**
 * What a marker card reads. A blood marker's card judges "carried forward" against the newest
 * row it is handed, so it gets the draws alone: an echo newer than the last draw dimmed every
 * blood card as stale. A cardiac card gets every row — its readings live in the echo rows.
 */
function cardEntries(key: string) {
  return BIOMARKERS[key]?.category === 'cardiac' ? visibleEntries.value : visibleDraws.value
}
const drawsBack = computed(() => latest.value ? drawDates.value.length - 1 - drawDates.value.indexOf(latest.value.date) : 0)
/** The viewed draw against each slow-release compound's dosing curve (item 61). */
const timingChips = computed(() => latest.value ? drawTimingChips(journalData.value ?? [], latest.value.date) : [])

// --- planned draws ---
// The soonest plan still waiting on results, for the title row; the section below has the rest.
// Reactive: a computed reading localToday() only re-ran when its other inputs changed, so a draw
// planned for "today" stayed today on an open tab until a reload.
const today = useToday()
const plannedDraws = computed(() => plannedData.value ?? [])
const nextPlanned = computed(() => nextPlannedDraw(plannedDraws.value, drawDates.value, today.value))

// --- category tabs ---
const CATEGORY_SHORT: Record<Category, string> = {
  hormones: 'Hormones',
  metabolic: 'Metabolic',
  lipids: 'Lipids',
  cbc: 'CBC',
  inflammation: 'Inflam',
  cardiac: 'Cardiac'
}

// Estradiol's two assays are one card (shared/utils/estradiol.ts), under the immunoassay's key —
// the one every older link and goal names. It is there when either assay has a reading.
const cardHasReading = (key: string) => visibleEntries.value.some(e => (key === E2_IMMUNOASSAY ? estradiolKeyOn(e) != null : e.markers[key] != null))

function byCategory(cat: Category) {
  return Object.entries(BIOMARKERS)
    .filter(([key, m]) => m.category === cat && key !== E2_SENSITIVE)
    // Only markers this draw history actually has readings for — an empty card is noise.
    .filter(([key]) => cardHasReading(key))
    .map(([key]) => key)
}

const categories = computed(() =>
  (Object.keys(CATEGORY_SHORT) as Category[]).map(key => ({
    key,
    short: CATEGORY_SHORT[key],
    count: byCategory(key).length
  }))
)

// Deep link from the homepage's flagged rows and the command palette: /labs?marker=alt
// lands on the marker's category tab with its detail modal open. Reactive rather than
// read-once because the palette can retarget the query while already on this page —
// a query-only change doesn't remount the page.
const linkedMarker = computed(() => {
  const key = route.query.marker
  if (typeof key !== 'string' || !BIOMARKERS[key]) return null
  // Either estradiol key opens the pair's one card.
  return isEstradiolKey(key) ? E2_IMMUNOASSAY : key
})

const activeCategory = ref<Category>(linkedMarker.value ? BIOMARKERS[linkedMarker.value]!.category : 'hormones')

// Once the deep link has landed (tab selected, modal opened), scrub ?marker= from the
// URL so a refresh or copied link doesn't re-open the modal. On first mount the cards
// have already opened by parent onMounted; on a palette retarget the card's autoOpen
// watcher fires during the update flushed by nextTick, so clearing after it is safe.
function clearMarkerQuery() {
  if (!route.query.marker) return
  const { marker: _, ...query } = route.query
  router.replace({ query })
}
onMounted(clearMarkerQuery)

watch(linkedMarker, async (key) => {
  if (!key) return
  activeCategory.value = BIOMARKERS[key]!.category
  await nextTick()
  clearMarkerQuery()
})
const activeMarkers = computed(() => byCategory(activeCategory.value))

// --- AI summary ---
// Most recent visible draw that has a generated summary — older draws predate the feature.
const latestSummary = computed(() => {
  const entry = [...visibleEntries.value].reverse().find(e => e.ai_summary)
  return entry
    ? {
        date: entry.date,
        text: entry.ai_summary as string,
        model: entry.ai_summary_model ?? null,
        promptHash: entry.ai_summary_prompt_hash ?? null,
        at: entry.ai_summary_at ?? null
      }
    : null
})

const isRecentDraw = computed(() => {
  if (!latestSummary.value) return false
  return diffDays(latestSummary.value.date, today.value) <= 7
})

// --- sources ---
const allSources = computed(() =>
  entries.value.flatMap(e => e.sources ?? []).filter(Boolean)
)
const pdfCount = computed(() => new Set(allSources.value).size)

// --- qualitative results ---
// Echo findings vs everything else (genetic, other) — isEchoFinding also knows the section names
// of echo reports saved before results carried a `category` tag.
const isEcho = isEchoFinding

const allQualitativeResults = computed(() =>
  [...visibleEntries.value]
    .sort((a, b) => b.date.localeCompare(a.date))
    .flatMap(e => (e.qualitative ?? []).map(q => ({ ...q, date: e.date })))
)
const geneticResults = computed(() => allQualitativeResults.value.filter(item => !isEcho(item)))
const allEchoResults = computed(() => allQualitativeResults.value.filter(isEcho))
const echoDate = computed(() => allEchoResults.value[0]?.date ?? null)
// The panel, its highlights, the normal count and the modal all describe ONE report — the most
// recent — as the header and the modal's description say. Reading every echo on file, a second
// report doubled the "view all N" count, repeated its sections and double-counted the normals
// (audit #43 item 31). Older reports stay reachable through the scrubber.
const echoResults = computed(() => allEchoResults.value.filter(r => r.date === echoDate.value))
const olderEchoCount = computed(() => new Set(allEchoResults.value.filter(r => r.date !== echoDate.value).map(r => r.date)).size)
const echoOpen = ref(false)

/** The findings worth surfacing inline: anything that isn't plainly reassuring. */
const echoHighlights = computed(() =>
  echoResults.value.filter(r => qualitativeColor(r.result, r.name) !== 'success').slice(0, 4)
)
const normalCount = computed(() =>
  echoResults.value.filter(r => qualitativeColor(r.result, r.name) === 'success').length
)
/** "9 findings normal · 1 earlier echo on file — scrub back to read it" */
const echoFooter = computed(() => {
  const n = olderEchoCount.value
  const older = n ? ` · ${n} earlier ${n === 1 ? 'echo' : 'echoes'} on file — scrub back to read ${n === 1 ? 'it' : 'them'}` : ''
  return `${normalCount.value} findings normal${older}`
})

const colorClass = qualitativeClass

const CHART_MARKERS = ['testosterone_total', 'igf1', 'apob', 'hs_crp', 'vitamin_d', 'ferritin', 'la_volume_index']

// A reading with its own note (a censored ceiling, a different assay) wears the ▲ the marker's
// own detail chart gives it, so the move into it can't read as measured (audit #43 item 15).
function chartData(markerKey: string) {
  return entries.value
    .filter(e => e.markers[markerKey] != null)
    .map(e => ({ date: e.date, value: e.markers[markerKey] as number, marker: readingNoteOn(e, markerKey) || isCensored(e, markerKey) ? 'triangle' : '' }))
}

// Only the markers with a line to draw — two readings at least, as the DEXA page's trend cards
// already require. The fixed list rendered an empty frame for a marker measured once or never
// (the demo's LA volume index; IGF-1 before its first draw) (audit #43 item 39).
const trendCards = computed(() =>
  CHART_MARKERS
    .map(key => ({ key, label: BIOMARKERS[key]?.label ?? key, unit: BIOMARKERS[key]?.unit, data: chartData(key) }))
    .filter(card => card.data.length >= 2)
)
</script>
