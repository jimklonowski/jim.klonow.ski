<template>
  <div>
    <JournalHeader
      section="TRENDS"
      :meta="`${metricCount} metrics`"
    >
      <template #actions>
        <JournalRangePicker :show-notes="annotationsAvailable" />
      </template>
    </JournalHeader>
    <JournalNav />

    <TuiDataState
      :error="fetchError"
      :pending="loading"
      @retry="retryAll"
    />

    <div class="px-4 sm:px-6 py-3.5 space-y-3.5">
      <!-- The key to the lines and bands on every tile below; hovering a tile names the ones
           under the cursor. Only what falls inside the selected range. -->
      <p
        v-if="annotationKey.length"
        class="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-label leading-[1.6]"
        aria-label="Protocol notes on these charts"
      >
        <span class="text-faint uppercase tracking-widest">notes</span>
        <span
          v-for="a in annotationKey"
          :key="`${a.kind}-${a.from}-${a.text}`"
          class="whitespace-nowrap"
          :style="{ color: a.color }"
        >{{ a.glyph }} {{ a.text }} <span class="text-muted">{{ a.when }}</span></span>
      </p>

      <!-- Vitals: manual entry + Withings scale -->
      <section>
        <TuiHeader
          label="VITALS ── manual + withings"
          :dashes="0"
        >
          <span
            v-if="drawLabel"
            class="text-micro text-muted normal-case"
          >▲ lab draws: {{ drawLabel }}</span>
        </TuiHeader>

        <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 mt-2.5">
          <JournalMetricTile
            v-for="tile in vitalTiles"
            :key="tile.label"
            :label="tile.label"
            :unit="tile.unit"
            :value="tile.value"
            :series="tile.series"
            :averaged="tile.averaged"
            :rows="vitalRows"
            :raw-rows="vitalRaw"
            :mark-lines="tile.markLines"
            :annotations="annotations"
            :connect="tile.connect"
            :show-notes="annotationsAvailable"
            :y-bands="tile.yBands"
            :y-rules="tile.yRules"
            :band-note="tile.bandNote"
            expandable
          />
        </div>
        <!-- Blood pressure as a clinician reads it (audit #43 item 83): the week's average, its
             AHA category, and whether it sits under the goal. One cuff reading is noise. -->
        <p
          v-if="bpWeek"
          class="mt-2 text-small text-muted"
          data-bp-week
        >
          <span class="text-dim">BP, 7-day average:</span> <span class="text-hi">{{ bpWeek.systolic }}/{{ bpWeek.diastolic }}</span>
          over {{ bpWeek.n }} reading{{ bpWeek.n === 1 ? '' : 's' }} ·
          <span :class="BP_TONE[bpWeek.category.tone]">{{ bpWeek.category.label }}</span> (AHA) ·
          goal under {{ bpWeek.goal.systolic }}/{{ bpWeek.goal.diastolic }}:
          <span :class="bpWeek.met ? 'text-accent' : 'text-warn'">{{ bpWeek.met ? 'met' : 'not met' }}</span><span
            v-if="bpWeek.n < BP_MIN_READINGS"
            class="text-faint"
          > · {{ BP_MIN_READINGS }} readings make a steadier week</span>
        </p>
      </section>

      <!-- Food: each meal's figures from the meal log (shared/utils/nutrition.ts), sodas included.
           The caption says whose figures the charted days run on — labels and hand entries, or
           how many of the meals are the model's estimates (audit #44 item 81). On its own line:
           a header's slot does not wrap, and on a phone this sentence ran off the screen. -->
      <section v-if="foodTiles.length">
        <TuiHeader
          label="FOOD ── from the meal log"
          :dashes="0"
        />
        <p
          class="mt-1 text-micro text-muted"
          data-food-sources
        >
          {{ foodCaption }}
        </p>

        <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 mt-2.5">
          <JournalMetricTile
            v-for="tile in foodTiles"
            :key="tile.key"
            :label="tile.label"
            :unit="tile.unit"
            :value="tile.value"
            :series="tile.series"
            :averaged="tile.averaged"
            :rows="foodRows"
            :raw-rows="foodRaw"
            :annotations="annotations"
            :show-notes="annotationsAvailable"
            expandable
          />
        </div>
        <!-- The training phase (audit #44 item 71): where the weight is meant to be going, beside
             where the trend says it is going and the intake that would take it there. Three
             profile settings, set here by the owner; unset, only the owner sees the line, as
             the place to set it. -->
        <div
          v-if="phase || isOwner"
          class="mt-2 space-y-0.5 text-small"
          data-phase
        >
          <p class="text-muted">
            <span :class="phase ? 'text-hi' : ''">{{ phaseHead.head }}</span>
            <!-- The last word and the control wrap together: the glyph never sits on a line alone. -->
            <span class="whitespace-nowrap">
              <span :class="phase ? 'text-hi' : ''">{{ phaseHead.tail }}</span><UPopover
                v-if="isOwner"
                v-model:open="phaseOpen"
                :content="{ side: 'bottom', align: 'start' }"
              >
                <button
                  type="button"
                  class="tap [--tap-r:0.75rem] ml-1 text-dim hover:text-accent"
                  data-phase-edit
                  aria-label="Set the training phase"
                >
                  ▾
                </button>
                <template #content>
                  <form
                    class="p-3 w-72 space-y-2.5"
                    data-phase-form
                    @submit.prevent="savePhase"
                  >
                    <UFormField label="PHASE">
                      <USelect
                        v-model="phaseDraft.phase"
                        :items="PHASE_ITEMS"
                        class="w-full"
                        data-phase-select
                      />
                    </UFormField>
                    <UFormField
                      v-if="phaseHasRate(draftPhase)"
                      label="TARGET RATE · LB / WEEK"
                      :help="`how fast, ${PHASE_RATE_MIN}–${PHASE_RATE_MAX}; the phase gives the direction`"
                      :ui="{ help: 'text-(length:--text-micro) text-faint' }"
                    >
                      <UInput
                        v-model.number="phaseDraft.rate"
                        type="number"
                        inputmode="decimal"
                        :min="PHASE_RATE_MIN"
                        :max="PHASE_RATE_MAX"
                        step="0.05"
                        class="w-full"
                        data-phase-rate
                      />
                    </UFormField>
                    <UFormField
                      v-if="draftPhase"
                      label="SINCE"
                      help="the day it began: earlier weeks' scorecards are not read against it"
                      :ui="{ help: 'text-(length:--text-micro) text-faint' }"
                    >
                      <UInput
                        v-model="phaseDraft.since"
                        type="date"
                        :max="today"
                        class="w-full"
                        data-phase-since
                      />
                    </UFormField>
                    <div class="flex justify-end">
                      <button
                        type="submit"
                        class="tui-btn"
                        :disabled="savingPhase || !phaseDirty || !phaseValid"
                      >
                        {{ savingPhase ? 'SAVING…' : 'SAVE' }}
                      </button>
                    </div>
                  </form>
                </template>
              </UPopover>
            </span>
          </p>
          <template v-if="phaseNow">
            <p
              :class="phaseNow.verdict == null ? 'text-muted' : phaseNow.verdict === 'on' ? 'text-accent' : 'text-warn'"
              data-phase-trend
            >
              {{ phaseLines.trend }}
            </p>
            <p
              class="text-muted"
              data-phase-kcal
            >
              {{ phaseLines.kcal }}
            </p>
          </template>
        </div>
        <!-- The maintenance tile's working (audit #43 item 62): what went in, how the pound was
             priced, the watch's figure beside it, and the scan period it was priced from. -->
        <div
          v-if="energyLines.length"
          class="mt-2 space-y-0.5 text-small text-muted"
        >
          <p
            v-for="line in energyLines"
            :key="line"
          >
            {{ line }}
          </p>
        </div>
        <!-- Intake on training days against rest days (audit #43 item 80), over the range. -->
        <p
          v-if="splitLine"
          class="mt-1 text-small text-muted"
          data-training-split
        >
          <span class="text-dim">Training days against rest days:</span> {{ splitLine }}
        </p>
      </section>

      <!-- Drivers: a cause beside its effect — sodium and the next morning's systolic and weight
           against its trend, caffeine after 14:00 and that night's sleep, Whoop strain and the
           next morning's HRV (shared/utils/drivers.ts). Each effect is charted on its cause's
           day, so a group of tiles lines up; a group that would not fit the rest of a row starts
           the next one. The lines beneath compare the two groups of days once each holds enough
           of them. -->
      <section
        v-if="driverTiles.length || driverLines.length"
        data-drivers
      >
        <TuiHeader
          label="DRIVERS ── a cause beside its effect"
          :dashes="0"
        >
          <span class="text-micro text-muted normal-case">associations over the days in range, not causes</span>
        </TuiHeader>

        <div
          v-if="driverTiles.length"
          class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 mt-2.5"
        >
          <JournalMetricTile
            v-for="tile in driverTiles"
            :key="tile.key"
            :class="tile.start"
            :label="tile.label"
            :unit="tile.unit"
            :value="tile.value"
            :series="tile.series"
            :averaged="smooth"
            :rows="driverRows"
            :raw-rows="driverRaw"
            :span-keys="tile.pair"
            :annotations="annotations"
            :show-notes="annotationsAvailable"
            :connect="tile.connect"
            :format="tile.format"
            expandable
          />
        </div>
        <div class="mt-2 space-y-0.5 text-small text-muted">
          <p
            v-for="line in driverLines"
            :key="line.key"
            :data-driver="line.key"
          >
            <span class="text-dim">{{ line.head }}</span> {{ line.text }}
          </p>
        </div>
      </section>

      <!-- Health: Whoop + Apple Watch -->
      <section>
        <TuiHeader
          label="HEALTH ── whoop + apple watch"
          :dashes="0"
        >
          <UDropdownMenu
            :items="metricMenuItems"
            :content="{ align: 'end' }"
          >
            <button
              type="button"
              class="text-micro text-accent hover:text-accent-hover cursor-pointer normal-case"
            >
              configure metrics ▾
            </button>
          </UDropdownMenu>
        </TuiHeader>

        <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5 mt-2.5">
          <JournalMetricTile
            v-for="tile in healthTiles"
            :key="tile.key"
            :label="tile.label"
            :unit="tile.unit"
            :value="tile.value"
            :accent="tile.accent"
            :series="tile.series"
            :averaged="smooth"
            :rows="healthRows"
            :raw-rows="healthRaw"
            :annotations="annotations"
            :show-notes="annotationsAvailable"
            :format="tile.format"
            expandable
          />
        </div>
        <p
          v-if="!healthTiles.length"
          class="mt-2.5 text-small text-muted"
        >
          No health metrics selected — use configure metrics to add some.
        </p>
      </section>

      <!-- Sleep stages -->
      <section
        v-if="sleepRows.length"
        class="bg-raised border border-line-soft px-3 py-2.5"
      >
        <div class="flex items-baseline gap-3 text-micro text-muted">
          <span class="uppercase tracking-widest">Sleep stages</span>
          <span class="text-faint">· min/night</span>
          <span class="ml-auto flex gap-2.5">
            <span
              v-for="stage in SLEEP_STAGES"
              :key="stage.key"
              :style="{ color: stage.color }"
            >▪ {{ stage.name }}</span>
          </span>
        </div>
        <div class="mt-2">
          <ClientOnly>
            <BarChart
              :data="sleepRows"
              :categories="sleepCategories"
              :y-axis-keys="SLEEP_STAGE_KEYS"
              x-axis-key="date"
              stacked
              hide-y-axis
              hide-x-axis
              :height="120"
            >
              <template #tooltip="{ params }">
                <div class="px-2.5 py-2 text-meta min-w-44 bg-raised border border-line-accent shadow-(--panel-shadow)">
                  <p class="text-muted mb-1.5">
                    {{ params[0]?.axisValue }}
                  </p>
                  <div
                    v-for="p in params"
                    :key="p.seriesName"
                    class="flex items-center justify-between gap-4"
                  >
                    <span class="flex items-center gap-1.5 text-dim">
                      <span
                        class="w-2 h-2 rounded-full shrink-0"
                        :style="{ background: p.color }"
                      />
                      {{ p.seriesName }}
                    </span>
                    <span class="text-hi">{{ formatDuration(Number(p.value ?? 0)) }}</span>
                  </div>
                  <div class="flex items-center justify-between gap-4 pt-1.5 mt-1.5 border-t border-line">
                    <span class="text-muted">Asleep</span>
                    <span class="text-hi">{{ formatDuration(asleepMinutes(params)) }}</span>
                  </div>
                </div>
              </template>
            </BarChart>
            <template #fallback>
              <div class="h-30" />
            </template>
          </ClientOnly>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { cycleAnnotations, eventAnnotations, placeAnnotations, ruleAnnotations } from '#shared/utils/chartAnnotations'
import { BP_DIASTOLIC_STAGE1, BP_SYSTOLIC_BANDS, bpGoal, bpWeekAverage } from '#shared/utils/bloodPressure'
import { cycleEnd, isTentative } from '#shared/utils/cycles'
import { LATE_CAFFEINE_HOUR, lateCaffeineMg } from '#shared/utils/drinks'
import { MIN_GROUP, caffeinePoints, median, sleepByNight, sodiumPoints, sodiumWeightPoints, splitAt, strainHrvPoints, weightResiduals, wholeDaySodium } from '#shared/utils/drivers'
import { ENERGY_WINDOW_DAYS, appleExpenditure, dexaCalibration, energyBalance, pricePerLb, scanPeriodBalance } from '#shared/utils/energyBalance'
import { balanceLines, leftOutText, phaseLines as phaseLinesOf, wholeDayIntake } from '#shared/utils/energyWords'
import {
  PHASES, PHASE_KEY, PHASE_RATE_KEY, PHASE_RATE_MAX, PHASE_RATE_MIN, PHASE_SINCE_KEY, phaseHasRate, phaseIntent, phaseLabel,
  phaseOn, phaseRead, type Phase
} from '#shared/utils/phase'
import { dayNutrition, fmtKcal, hasFullFigures, isDayDone, isWholeDay, mealSourceCaption, mealSourceMix, nutritionWindow } from '#shared/utils/nutrition'
import { RECOVERY_GREEN_MIN } from '#shared/utils/recovery'
import { SPLIT_MIN_DAYS, trainingSplit } from '#shared/utils/trainingSplit'
import { fmtRate, weightTrend } from '#shared/utils/weightTrend'
import { HEALTH_METRICS_META, HEALTH_METRIC_GROUPS, formatDuration } from '~/data/health-metrics'
import { ANNOTATION_STYLE, CHART_ACCENT, CHART_CYAN, CHART_DANGER, CHART_EMBER, CHART_INDIGO, CHART_WARN } from '~/utils/chartTheme'

useSeoMeta({ title: 'Journal · Trends' })

const { data: journalData, refresh, error, status } = await useJournalEntries()
const { data: healthData, refresh: refreshHealth, error: healthError, status: healthStatus } = await useHealthMetricsEntries()

const fetchError = computed(() => error.value ?? healthError.value ?? null)
// Both lists are client-only: on a hard load they are still arriving when the page first renders.
const settled = (s: string) => s === 'success' || s === 'error'
const loading = computed(() => !settled(status.value) || !settled(healthStatus.value))
function retryAll() {
  refresh()
  refreshHealth()
}
const { data: labsData } = await useLabsEntries()
const { data: cyclesData } = await useCycles()
const { rules: protocolRules } = await useProtocol()
const { data: labNotes } = await useLabNotes()
const { index: estimateIndex } = await useMealEstimates()
const { data: dexaData } = await useDexaEntries()
const { role, isOwner } = await useAuth()

const { inRange, smoothRows, smooth, notes, cutoff, metrics: selectedHealthKeys } = useTrendRange()
const today = useToday()

const entries = computed(() => journalData.value ?? [])
const healthEntries = computed(() => healthData.value ?? [])

// --- protocol notes (dose changes, dated events, cycles) ---
// The schedule comes from useProtocol, so the demo sandbox draws its own dose changes (P9). The
// dated events arrive as bare bands from /api/labs/notes — the owner's notes stay on the server,
// and a demo session is sent no bands at all.
const annotationsAvailable = computed(() => role.value != null)
const annotations = computed(() => {
  if (!notes.value || !annotationsAvailable.value) return []
  const day = today.value
  const cycles = (cyclesData.value ?? [])
    .filter(c => !isTentative(c) && c.start_date <= day)
    .map(c => ({ name: c.name, from: c.start_date, to: cycleEnd(c) < day ? cycleEnd(c) : day }))
  const events = eventAnnotations(labNotes.value?.events ?? [])
  return [...ruleAnnotations(protocolRules.value), ...events, ...cycleAnnotations(cycles)]
})

/** The key strip: every annotation that lands on the visible range, placed on all its days. */
const annotationKey = computed(() => {
  if (!annotations.value.length) return []
  const days = [...new Set([...inRange(entries.value), ...inRange(healthEntries.value)].map(e => e.date))].sort()
  const md = (d: string) => formatDate(d, 'monthDay').toLowerCase()
  return placeAnnotations(annotations.value, days).map(a => ({
    ...a,
    glyph: a.kind === 'dose' ? '│' : '▒',
    color: ANNOTATION_STYLE[a.kind].color,
    when: a.to && a.to !== a.from
      ? `${md(a.from)}–${a.from.slice(0, 7) === a.to.slice(0, 7) ? a.to.slice(8).replace(/^0/, '') : md(a.to)}`
      : md(a.from)
  }))
})

// --- lab draw markers ---
// The picker's own window, not the journal rows' span: a draw in a week with no journal row
// (vitals synced late, a travel week) used to lose its marker.
const drawsInRange = computed(() =>
  (labsData.value ?? []).filter(l => (!cutoff.value || l.date >= cutoff.value) && l.date <= today.value)
)

const drawLabel = computed(() =>
  drawsInRange.value.map(d => formatDate(d.date, 'monthDay').toLowerCase()).join(' · ')
)
// ISO days: the tiles chart on `day` values now, so a guide names one exact date — a formatted
// label used to land on the same month-day of whichever year echarts matched last.
const drawMarkLines = computed(() =>
  drawsInRange.value.map(d => d.date)
)

// --- vitals group ---
const VITAL_FIELDS = ['weight_lbs', 'bp_systolic', 'bp_diastolic', 'rhr', 'hrv']

// The trend weight (shared/utils/weightTrend.ts) over the WHOLE history, so the line entering the
// visible range already carries what came before; the tile's figure is the trend as of today.
const weightTrendAll = computed(() => weightTrend(entries.value.flatMap(e => (e.weight_lbs != null ? [{ date: e.date, value: e.weight_lbs }] : [])), today.value))
const trendByDay = computed(() => new Map(weightTrendAll.value.points.map(p => [p.date, p.trend])))

// Each group keeps its raw rows beside the (maybe) smoothed ones: the tiles chart the smoothed
// line, their expanded view takes the stats from what was actually measured.
const vitalRaw = computed(() =>
  inRange(entries.value).map(e => ({
    date: formatDate(e.date, 'monthDay'),
    day: e.date,
    weight_lbs: e.weight_lbs ?? null,
    weight_trend: trendByDay.value.get(e.date) ?? null,
    bp_systolic: e.bp_systolic ?? null,
    bp_diastolic: e.bp_diastolic ?? null,
    rhr: e.rhr ?? null,
    hrv: e.hrv ?? null
  }))
)
const vitalRows = computed(() => smoothRows(vitalRaw.value, VITAL_FIELDS))

/** Latest non-null value of a field across the visible range. */
function latest(rows: Array<Record<string, unknown>>, field: string): number | null {
  for (let i = rows.length - 1; i >= 0; i--) {
    const v = rows[i]?.[field]
    if (typeof v === 'number') return v
  }
  return null
}

function fmt(v: number | null, decimals = 0) {
  if (v == null) return '—'
  return decimals ? v.toFixed(decimals) : Math.round(v).toString()
}

// --- blood pressure: the week's average, the AHA bands, the goal (audit #43 item 83) ---
const { data: profileData, refresh: refreshProfile } = await useProfile()
const bpWeek = computed(() => bpWeekAverage(entries.value, today.value, bpGoal(profileData.value?.bp_goal)))
/** Fewer readings than this in the week and the average is flagged as thin. */
const BP_MIN_READINGS = 3
const BP_TONE = { ok: 'text-accent', warn: 'text-warn', danger: 'text-danger' } as const
const BP_BAND_COLORS: Record<string, string> = { elevated: CHART_WARN, stage1: CHART_EMBER, stage2: CHART_DANGER }
const BP_Y_BANDS = BP_SYSTOLIC_BANDS.map(b => ({ from: b.from, to: b.to, color: BP_BAND_COLORS[b.key] ?? CHART_WARN, opacity: 0.1 }))
const BP_Y_RULES = [{ at: BP_DIASTOLIC_STAGE1, color: CHART_INDIGO }]
const BP_BAND_NOTE = 'Tinted bands, on systolic: elevated 120–129, stage 1 130–139, stage 2 from 140 (AHA). Dashed line: diastolic 80, where stage 1 starts.'
type YBand = { from: number, to: number, color: string, opacity?: number }
const NO_BANDS: { yBands: YBand[], yRules: Array<{ at: number, color: string }>, bandNote: string | undefined } = { yBands: [], yRules: [], bandNote: undefined }

// `averaged`: with 7d avg on, a tile's figure is the last point of its smoothed line, and the
// tile says so (audit #44 item 81). Weight is its own trend either way, and BP keeps the latest
// cuff reading — the week's average already rides in its unit, and a second "7d" beside it over
// the last seven READINGS would be a different number under the same name.
const vitalTiles = computed(() => {
  const rows = vitalRows.value
  const sys = latest(vitalRaw.value, 'bp_systolic')
  const dia = latest(vitalRaw.value, 'bp_diastolic')
  return [
    {
      // The figure is the trend weight and the unit carries its rate; the chart draws the scale
      // readings with the trend line through them (audit #43 item 55).
      label: 'Weight',
      unit: weightTrendAll.value.ratePerWeek != null ? `lbs trend · ${fmtRate(weightTrendAll.value.ratePerWeek)}` : 'lbs trend',
      value: weightTrendAll.value.trend != null ? weightTrendAll.value.trend.toFixed(1) : fmt(latest(rows, 'weight_lbs'), 1),
      series: [
        { key: 'weight_lbs', name: 'Scale', color: CHART_ACCENT },
        { key: 'weight_trend', name: 'Trend', color: CHART_INDIGO }
      ],
      // Only the weight chart carries the lab-draw verticals, per the mock.
      markLines: drawMarkLines.value,
      averaged: false,
      ...NO_BANDS
    },
    {
      label: 'BP',
      // The latest reading is the figure; the week's average rides beside it, since that is
      // the number the categories are defined on.
      unit: bpWeek.value ? `mmHg · 7d ${bpWeek.value.systolic}/${bpWeek.value.diastolic}` : 'mmHg',
      value: sys != null && dia != null ? `${Math.round(sys)}/${Math.round(dia)}` : '—',
      series: [
        { key: 'bp_systolic', name: 'sys', color: CHART_DANGER },
        { key: 'bp_diastolic', name: 'dia', color: CHART_INDIGO }
      ],
      markLines: [],
      // Cuff readings are taken days apart; the days between are not gaps in a stream.
      connect: true,
      averaged: false,
      // The expanded chart tints the AHA systolic bands and marks the diastolic stage 1 line.
      yBands: BP_Y_BANDS,
      yRules: BP_Y_RULES,
      bandNote: BP_BAND_NOTE
    },
    {
      label: 'RHR',
      unit: 'bpm',
      value: fmt(latest(rows, 'rhr')),
      series: [{ key: 'rhr', name: 'RHR', color: CHART_WARN }],
      markLines: [],
      averaged: smooth.value,
      ...NO_BANDS
    },
    {
      label: 'HRV',
      unit: 'ms',
      value: fmt(latest(rows, 'hrv')),
      series: [{ key: 'hrv', name: 'HRV', color: CHART_INDIGO }],
      markLines: [],
      averaged: smooth.value,
      ...NO_BANDS
    }
  ]
})

// --- food group ---
// One point per day whose logged meals are ALL estimated (a day with one unestimated meal would
// read low), kcal with sodas folded in; today only once its dinner is logged, so a half day is
// neither the "latest" figure nor a dip at the end of the line. Empty until estimates exist, so
// the doctor view (no food) and a fresh sandbox simply don't get the section.
const FOOD_FIELDS = ['kcal', 'protein_g']

/** A day logged through to dinner (isWholeDay), with figures on every meal — isDayDone keeps
 * today out until its dinner is in, which for a past day isWholeDay already covers. */
function wholeDayNutrition(e: typeof entries.value[number]) {
  const n = dayNutrition(e, estimateIndex.value)
  return hasFullFigures(n) && isWholeDay(e) && isDayDone(e, today.value) ? n : null
}

// Whose figures the CHARTED days run on (a day left off the line says nothing about it). "est."
// on the tiles only when one of them leans on a model figure — label figures aren't estimates —
// and the section's caption counts the meals that do.
const foodMix = computed(() => mealSourceMix(inRange(entries.value).flatMap((e) => {
  const n = wholeDayNutrition(e)
  return n ? [n] : []
})))
const foodEstimated = computed(() => foodMix.value.model > 0)
const foodCaption = computed(() => `${mealSourceCaption(foodMix.value)} · days with a figure on every meal`)

// --- energy balance (audit #43 item 62) ---
// Every whole day across the history (the windows reach back before the visible range), the
// latest DEXA pair that prices a pound, and the balance over the 28 days ending today once its
// dinner is in, else yesterday (nutritionWindow). The day rule is wholeDayNutrition's, in
// shared/utils/energyWords.ts so the /ask fact sheet counts the same days.
const intakeDays = computed(() => wholeDayIntake(entries.value, estimateIndex.value, today.value))
const calibration = computed(() => dexaCalibration((dexaData.value ?? []).map(s => ({
  date: s.date, fat_lbs: s.total?.fat_mass_lbs, lean_lbs: s.total?.lean_mass_lbs
}))))
const energyTo = computed(() => nutritionWindow(entries.value, today.value, ENERGY_WINDOW_DAYS).to)
const balance = computed(() => energyBalance(intakeDays.value, weightTrendAll.value.points, calibration.value, energyTo.value))
const appleNow = computed(() => appleExpenditure(healthEntries.value, balance.value.from, balance.value.to))
const scanPeriod = computed(() => calibration.value ? scanPeriodBalance(intakeDays.value, calibration.value) : null)

// --- training phase (audit #44 item 71) ---
// The intent on file (three profile settings, shared/utils/phase.ts) read against the trend's
// rate as of today and the balance above: the intake the target implies is that maintenance
// plus what the target rate would store, priced the way the balance prices a pound.
const phase = computed(() => phaseIntent(profileData.value))
const phaseNow = computed(() => {
  const intent = phase.value
  if (!intent) return null
  const b = balance.value
  return phaseRead({
    intent,
    rate: weightTrendAll.value.ratePerWeek,
    points: weightTrendAll.value.points,
    asOf: today.value,
    maintenanceKcal: b.maintenanceKcal,
    intakeKcal: b.status === 'ok' ? b.intakeKcal : null,
    calibration: calibration.value
  })
})
/** What the target rate would store a day, for the tile's Target line. */
const phaseStoredKcal = computed(() => {
  const intent = phase.value
  return intent ? Math.round((intent.targetRate * pricePerLb(intent.targetRate, calibration.value).kcalPerLb) / 7) : null
})

const md = (d: string) => formatDate(d, 'monthDay')

/** The caption under the food tiles: the figure's working, the watch's figure, the scan period —
 * the sentences the /ask fact sheet carries too (shared/utils/energyWords.ts balanceLines). */
const energyLines = computed(() => balanceLines(
  { balance: balance.value, calibration: calibration.value, apple: appleNow.value, scanPeriod: scanPeriod.value },
  { day: md, leftOut: (from, to, days, counted) => leftOutText(entries.value, estimateIndex.value, from, to, days, counted) }
))

// The tile's three lines, per day: the balance over the 28 days ending that day, the logged
// intake over the same days, and the watch's figure — each only where it can be read.
function energyOn(day: string) {
  const b = energyBalance(intakeDays.value, weightTrendAll.value.points, calibration.value, day)
  const apple = appleExpenditure(healthEntries.value, b.from, b.to)
  return {
    maintenance: b.maintenanceKcal,
    intake_avg: b.status === 'few-days' ? null : b.intakeKcal,
    apple_tdee: apple?.kcal ?? null,
    // The intake the phase's target implies, from the day the phase began.
    target_kcal: b.maintenanceKcal != null && phaseStoredKcal.value != null && phaseOn(phase.value, day)
      ? Math.round((b.maintenanceKcal + phaseStoredKcal.value) / 10) * 10
      : null
  }
}

// The phase in the caption: its head line (split so the last word carries the owner's control),
// the trend against the target, and the intake the target implies with the gap to it.
const phaseHead = computed(() => {
  const intent = phase.value
  const since = intent?.since ? ` · since ${md(intent.since)}${intent.since <= today.value ? ` (${diffDays(intent.since, today.value)} d)` : ''}` : ''
  const line = intent ? `Phase: ${phaseLabel(intent)}${since}` : 'No training phase set'
  const cut = line.lastIndexOf(' ')
  return { head: line.slice(0, cut), tail: line.slice(cut) }
})
const phaseLines = computed(() => {
  const read = phaseNow.value
  return read ? phaseLinesOf(read, balance.value, calibration.value, md) : { trend: '', kcal: '' }
})

// The owner's panel: the phase, how fast, and the day it began. Clearing the phase clears all
// three; a recomp keeps no rate. One profile key a call, the way every setting is saved.
const toast = useToast()
const PHASE_ITEMS = [{ label: 'none', value: 'none' }, ...PHASES.map(p => ({ label: p, value: p }))]
const phaseOpen = ref(false)
const savingPhase = ref(false)
const phaseDraft = reactive<{ phase: Phase | 'none', rate: number | string | undefined, since: string }>({ phase: 'none', rate: undefined, since: '' })
const storedPhase = computed(() => PHASES.find(p => p === profileData.value?.[PHASE_KEY]) ?? null)
const storedRate = computed(() => {
  const n = Number(profileData.value?.[PHASE_RATE_KEY])
  return Number.isFinite(n) && n > 0 ? n : null
})
const storedSince = computed(() => profileData.value?.[PHASE_SINCE_KEY] ?? '')
watch(phaseOpen, (open) => {
  if (!open) return
  phaseDraft.phase = storedPhase.value ?? 'none'
  phaseDraft.rate = storedRate.value ?? undefined
  phaseDraft.since = storedSince.value || today.value
})
const draftPhase = computed(() => (phaseDraft.phase === 'none' ? null : phaseDraft.phase))
// A different phase begins today, unless the day was already set by hand.
watch(draftPhase, (p) => {
  if (phaseOpen.value && p && p !== storedPhase.value && phaseDraft.since === storedSince.value) phaseDraft.since = today.value
})
const draftRate = computed(() => (phaseHasRate(draftPhase.value) && typeof phaseDraft.rate === 'number' ? phaseDraft.rate : null))
const phaseValid = computed(() => {
  if (!draftPhase.value) return true
  if (!/^\d{4}-\d{2}-\d{2}$/.test(phaseDraft.since) || phaseDraft.since > today.value) return false
  return !phaseHasRate(draftPhase.value) || (draftRate.value != null && draftRate.value >= PHASE_RATE_MIN && draftRate.value <= PHASE_RATE_MAX)
})
const phaseDirty = computed(() => {
  if (!draftPhase.value) return storedPhase.value != null
  return draftPhase.value !== storedPhase.value
    || phaseDraft.since !== storedSince.value
    || (phaseHasRate(draftPhase.value) && draftRate.value !== storedRate.value)
})

async function savePhase() {
  if (savingPhase.value || !phaseDirty.value || !phaseValid.value) return
  savingPhase.value = true
  const p = draftPhase.value
  // Only what changed is sent, and a key that was never set is never cleared.
  const writes: Array<[string, string]> = []
  const want = (key: string, value: string) => {
    if ((profileData.value?.[key] ?? '') !== value) writes.push([key, value])
  }
  want(PHASE_KEY, p ?? '')
  want(PHASE_RATE_KEY, p && phaseHasRate(p) ? String(draftRate.value) : '')
  want(PHASE_SINCE_KEY, p ? phaseDraft.since : '')
  try {
    for (const [key, value] of writes) await $fetch('/api/journal/profile', { method: 'POST', body: { key, value } })
    phaseOpen.value = false
    toast.add({ title: p ? 'Training phase saved' : 'Training phase cleared', color: 'success', icon: 'i-lucide-check' })
  }
  catch (err) {
    toast.add({ title: 'Could not save the training phase', description: extractErrorMessage(err, 'Unknown error'), color: 'error' })
  }
  finally {
    // Whatever landed is what the page shows, a half-saved change included.
    await refreshProfile()
    savingPhase.value = false
  }
}

const foodRaw = computed(() =>
  inRange(entries.value).map((e) => {
    const n = wholeDayNutrition(e)
    // Today's energy point waits for its dinner like its calories do.
    const energy = isDayDone(e, today.value) ? energyOn(e.date) : { maintenance: null, intake_avg: null, apple_tdee: null, target_kcal: null }
    return {
      date: formatDate(e.date, 'monthDay'),
      day: e.date,
      kcal: n ? Math.round(n.kcal) : null,
      protein_g: n ? Math.round(n.protein_g) : null,
      ...energy
    }
  })
)
const foodRows = computed(() => smoothRows(foodRaw.value, FOOD_FIELDS))

const foodTiles = computed(() => {
  const rows = foodRows.value
  if (!rows.some(r => r.kcal != null)) return []
  return [
    {
      key: 'kcal',
      label: 'Calories',
      unit: foodEstimated.value ? 'kcal est.' : 'kcal',
      value: fmt(latest(rows, 'kcal')),
      averaged: smooth.value,
      series: [{ key: 'kcal', name: 'kcal', color: CHART_WARN }]
    },
    {
      key: 'protein_g',
      label: 'Protein',
      unit: foodEstimated.value ? 'g est.' : 'g',
      value: fmt(latest(rows, 'protein_g')),
      averaged: smooth.value,
      series: [{ key: 'protein_g', name: 'protein', color: CHART_ACCENT }]
    },
    {
      // The figure is the balance as of today (or yesterday until dinner); the line is the same
      // rolling 28-day balance per day, with the logged intake and the watch's figure beside it.
      key: 'maintenance',
      label: 'Maintenance',
      unit: balance.value.status === 'ok'
        ? `kcal/day · ${ENERGY_WINDOW_DAYS} d${foodEstimated.value ? ' est.' : ''}`
        : `kcal/day · ${balance.value.loggedDays}/${ENERGY_WINDOW_DAYS} d logged`,
      value: balance.value.maintenanceKcal != null ? fmtKcal(balance.value.maintenanceKcal) : '—',
      // Its own rolling 28 days, whatever the picker says.
      averaged: false,
      series: [
        { key: 'maintenance', name: 'Maintenance', color: CHART_ACCENT },
        { key: 'intake_avg', name: 'Intake 28 d', color: CHART_WARN },
        { key: 'apple_tdee', name: 'Apple', color: CHART_INDIGO },
        // The intake the phase's target implies: the Intake line against it is the gap. Its
        // figure is on the phase lines under the tiles — in the tile's header it squeezed the label.
        ...(phase.value ? [{ key: 'target_kcal', name: 'Target', color: CHART_CYAN }] : [])
      ]
    }
  ]
})

// --- training days against rest days (audit #43 item 80) ---
// The list arrives merged across sources, so a ride Whoop and the watch both recorded counts once.
const { data: workoutsData } = useWorkoutsEntries()
const split = computed(() => trainingSplit(inRange(entries.value), workoutsData.value ?? [], estimateIndex.value, today.value))
const splitLine = computed(() => {
  const s = split.value
  if (!s.training && !s.rest) return ''
  const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`
  if (!s.enough) {
    return `${days(s.training?.days ?? 0)} with a session and ${days(s.rest?.days ?? 0)} without are logged whole in this range — ${SPLIT_MIN_DAYS} of each are needed to compare.`
  }
  const group = (g: NonNullable<typeof s.training>) => `${fmtKcal(g.kcal)} kcal · ${g.protein_g} g protein · ${g.carbs_g} g carbs over ${days(g.days)}`
  return `${group(s.training!)} on training days; ${group(s.rest!)} on rest days · ${signed(s.diffKcal!, 0)} kcal and ${signed(s.diffProtein!, 0)} g protein on training days.`
})

// --- drivers group ---
// One row per journal day in range. The effect sits on its CAUSE's day: `sys_next` is the next
// day's systolic, `wt_resid_next` the next morning's weigh-in less the trend before it,
// `sleep_night` the sleep of the night that followed, `hrv_next` the next morning's HRV — so the
// tiles of a group share an x axis. Sodium is charted only for a whole-figure day
// (wholeDaySodium); a floor is not a figure.
const DRIVER_FIELDS = ['sodium_mg', 'sys_next', 'wt_resid_next', 'late_caffeine_mg', 'sleep_night', 'strain_day', 'hrv_next']
// The fields of each group: a group's tiles are trimmed to the days ANY of them has a reading
// (MetricTile `spanKeys`), so they draw the same span and line up day for day.
const CAFFEINE_PAIR = ['late_caffeine_mg', 'sleep_night']
const STRAIN_PAIR = ['strain_day', 'hrv_next']
const nightSleep = computed(() => sleepByNight(healthEntries.value))
const systolicByDay = computed(() => new Map(entries.value.flatMap(e => (e.bp_systolic != null ? [[e.date, e.bp_systolic] as const] : []))))
// Over the whole history, like the weight tile's trend: a range's first morning has the trend before it.
const residualByDay = computed(() => weightResiduals(weightTrendAll.value.points))
const hrvByDay = computed(() => new Map(entries.value.flatMap(e => (e.hrv != null && e.hrv > 0 ? [[e.date, e.hrv] as const] : []))))
const strainByDay = computed(() => new Map(healthEntries.value.flatMap(h => (h.strain != null ? [[h.date, h.strain] as const] : []))))

const driverRaw = computed(() =>
  inRange(entries.value).map(e => ({
    date: formatDate(e.date, 'monthDay'),
    day: e.date,
    sodium_mg: wholeDaySodium(e, estimateIndex.value),
    sys_next: systolicByDay.value.get(shiftDays(e.date, 1)) ?? null,
    wt_resid_next: residualByDay.value.get(shiftDays(e.date, 1)) ?? null,
    // A day still under way has not had its late caffeine yet.
    late_caffeine_mg: e.date < today.value ? lateCaffeineMg(e.sodas, estimateIndex.value.drinks) : null,
    sleep_night: nightSleep.value.get(e.date) ?? null,
    // Today's strain is still building.
    strain_day: e.date < today.value ? strainByDay.value.get(e.date) ?? null : null,
    hrv_next: hrvByDay.value.get(shiftDays(e.date, 1)) ?? null
  }))
)
const driverRows = computed(() => smoothRows(driverRaw.value, DRIVER_FIELDS))

const driverTiles = computed(() => {
  const rows = driverRows.value
  const has = (field: string) => rows.filter(r => (r as Record<string, unknown>)[field] != null).length >= 2
  type Tile = { key: string, pair: string[], label: string, unit: string, value: string, series: Array<{ key: string, name: string, color: string }>, connect?: boolean, format?: (v: number) => string, start?: string }
  const groups: Tile[][] = []
  // A group is shown whole or not at all: the cause without an effect is just another tile.
  // Sodium carries whichever of its two effects has readings.
  const sodiumEffects = (['sys_next', 'wt_resid_next'] as const).filter(has)
  if (has('sodium_mg') && sodiumEffects.length) {
    const pair = ['sodium_mg', ...sodiumEffects]
    const residual = latest(rows, 'wt_resid_next')
    groups.push([
      { key: 'sodium_mg', pair, label: 'Sodium', unit: 'mg/day · whole days', value: fmtKcal(latest(rows, 'sodium_mg') ?? 0), series: [{ key: 'sodium_mg', name: 'sodium', color: CHART_WARN }], connect: true },
      ...(sodiumEffects.includes('sys_next') ? [{ key: 'sys_next', pair, label: 'Systolic', unit: 'mmHg · next morning', value: fmt(latest(rows, 'sys_next')), series: [{ key: 'sys_next', name: 'sys, next day', color: CHART_DANGER }], connect: true }] : []),
      ...(sodiumEffects.includes('wt_resid_next') ? [{ key: 'wt_resid_next', pair, label: 'Weight vs trend', unit: 'lb · next morning', value: residual == null ? '—' : signed(residual), series: [{ key: 'wt_resid_next', name: 'weight − trend, next day', color: CHART_ACCENT }], connect: true, format: (v: number) => signed(v) }] : [])
    ])
  }
  if (has('late_caffeine_mg') && has('sleep_night') && rows.some(r => (r.late_caffeine_mg ?? 0) > 0)) {
    const sleep = latest(rows, 'sleep_night')
    groups.push([
      { key: 'late_caffeine_mg', pair: CAFFEINE_PAIR, label: 'Late caffeine', unit: `mg after ${LATE_CAFFEINE_HOUR}:00`, value: fmt(latest(rows, 'late_caffeine_mg')), series: [{ key: 'late_caffeine_mg', name: 'late caffeine', color: CHART_EMBER }] },
      { key: 'sleep_night', pair: CAFFEINE_PAIR, label: 'Sleep', unit: 'that night', value: sleep == null ? '—' : formatDuration(sleep), series: [{ key: 'sleep_night', name: 'sleep', color: CHART_INDIGO }], format: formatDuration }
    ])
  }
  if (has('strain_day') && has('hrv_next')) {
    groups.push([
      { key: 'strain_day', pair: STRAIN_PAIR, label: 'Strain', unit: 'Whoop · the day', value: fmt(latest(rows, 'strain_day'), 1), series: [{ key: 'strain_day', name: 'strain', color: CHART_WARN }] },
      { key: 'hrv_next', pair: STRAIN_PAIR, label: 'HRV', unit: 'ms · next morning', value: fmt(latest(rows, 'hrv_next')), series: [{ key: 'hrv_next', name: 'HRV, next day', color: CHART_INDIGO }] }
    ])
  }
  // The grid is 2 columns from sm and 4 from xl. A group that would not fit what is left of a row
  // starts the next one, so a pair is never split across rows by the three-tile sodium group.
  const breaks = (cols: number) => {
    let pos = 0
    return groups.map((g) => {
      const col = pos % cols
      const brk = col !== 0 && col + g.length > cols
      pos += (brk ? cols - col : 0) + g.length
      return brk
    })
  }
  const sm = breaks(2)
  const xl = breaks(4)
  return groups.flatMap((g, i) => g.map((t, j) => (j === 0 && (sm[i] || xl[i])
    ? { ...t, start: [sm[i] ? 'sm:col-start-1' : '', xl[i] ? 'xl:col-start-1' : 'xl:col-start-auto'].filter(Boolean).join(' ') }
    : t)))
})

// The comparisons, over the days in range. Sodium splits at the range's own median (most days
// sit above any fixed limit, which would leave one side empty); caffeine splits at "any".
const driverLines = computed(() => {
  const lines: Array<{ key: string, head: string, text: string }> = []
  const days = inRange(entries.value)
  const n = (count: number) => `${count} day${count === 1 ? '' : 's'}`

  const sodium = sodiumPoints(days, estimateIndex.value)
  if (sodium.length) {
    const s = splitAt(sodium, median(sodium.map(p => p.x)) ?? 0)
    const text = s.enough
      ? `${Math.round(s.above.mean!)} mmHg after days above ${fmtKcal(s.threshold)} mg (${n(s.above.n)}), ${Math.round(s.below.mean!)} after days at or below (${n(s.below.n)}) · ${signed(s.diff!, 0)} mmHg.`
      : `${n(sodium.length)} pair a whole sodium figure with a reading the next morning — ${MIN_GROUP} on each side of the median are needed to compare. Sodium counts only on days where every meal carries a figure.`
    lines.push({ key: 'sodium', head: 'Sodium → next-morning systolic:', text })
  }

  // The same sodium, against how far the next morning's weigh-in sits from the trend (item 87).
  const weight = sodiumWeightPoints(days, estimateIndex.value, residualByDay.value)
  if (weight.length) {
    const s = splitAt(weight, median(weight.map(p => p.x)) ?? 0)
    const text = s.enough
      ? `${signed(s.above.mean!)} lb against the trend after days above ${fmtKcal(s.threshold)} mg (${n(s.above.n)}), ${signed(s.below.mean!)} after days at or below (${n(s.below.n)}) · ${signed(s.diff!)} lb.`
      : `${n(weight.length)} pair a whole sodium figure with a weigh-in the next morning — ${MIN_GROUP} on each side of the median are needed to compare.`
    lines.push({ key: 'sodium-weight', head: 'Sodium → next-morning weight vs trend:', text })
  }

  const caffeine = caffeinePoints(days.filter(e => e.date < today.value), healthEntries.value, estimateIndex.value)
  if (caffeine.some(p => p.x > 0)) {
    const s = splitAt(caffeine, 0)
    const text = s.enough
      ? `${formatDuration(Math.round(s.above.mean!))} on nights after any (${n(s.above.n)}), ${formatDuration(Math.round(s.below.mean!))} after none (${n(s.below.n)}) · ${s.diff! >= 0 ? '+' : '−'}${formatDuration(Math.round(Math.abs(s.diff!)))}.`
      : `${n(s.above.n)} with any and ${n(s.below.n)} without have a night on file — ${MIN_GROUP} of each are needed to compare.`
    lines.push({ key: 'caffeine', head: `Caffeine after ${LATE_CAFFEINE_HOUR}:00 → that night's sleep:`, text })
  }

  // A day's strain against the next morning's HRV, split at the range's median strain (item 87).
  const strain = strainHrvPoints(inRange(healthEntries.value).filter(h => h.date < today.value), entries.value)
  if (strain.length) {
    const s = splitAt(strain, median(strain.map(p => p.x)) ?? 0)
    const text = s.enough
      ? `${Math.round(s.above.mean!)} ms after days above strain ${s.threshold.toFixed(1)} (${n(s.above.n)}), ${Math.round(s.below.mean!)} after days at or below (${n(s.below.n)}) · ${signed(s.diff!, 0)} ms.`
      : `${n(strain.length)} pair a day's strain with the next morning's HRV — ${MIN_GROUP} on each side of the median are needed to compare.`
    lines.push({ key: 'strain', head: 'Whoop strain → next-morning HRV:', text })
  }
  return lines
})

// Signed by the ROUNDED figure: −0.04 reads "0.0", not "−0.0".
function signed(v: number, digits = 1) {
  const r = Number(v.toFixed(digits))
  return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(digits)}`
}

// --- health group ---
// Per-metric line colors: green for the "more is better" fitness markers, indigo for sleep,
// warn for strain (a load number with no good direction).
const HEALTH_COLORS: Record<string, string> = {
  vo2_max: CHART_ACCENT,
  body_fat_pct: CHART_ACCENT,
  lean_body_mass_lbs: CHART_ACCENT,
  sleep_total_min: CHART_INDIGO,
  recovery_score: CHART_ACCENT,
  strain: CHART_WARN,
  sleep_performance_pct: CHART_INDIGO
}

// Which health tiles are shown is one of the kept choices (useTrendRange → the `trends` cookie),
// beside the range: the set picked here is the set a reload or the next visit opens on.

// One group per kind of reading, each under its own label: forty-odd metrics in one flat list
// were not something to scan.
const metricMenuItems = computed(() => HEALTH_METRIC_GROUPS.map(group => [
  { label: group.label, type: 'label' as const },
  ...group.keys.map(key => ({
    label: HEALTH_METRICS_META[key]!.label,
    type: 'checkbox' as const,
    checked: selectedHealthKeys.value.includes(key),
    onUpdateChecked: (checked: boolean) => {
      selectedHealthKeys.value = checked
        ? [...selectedHealthKeys.value, key]
        : selectedHealthKeys.value.filter(k => k !== key)
    },
    onSelect: (e: Event) => e.preventDefault()
  }))
]))

const healthKeys = computed(() =>
  Object.keys(HEALTH_METRICS_META).filter(k => selectedHealthKeys.value.includes(k))
)

const healthRaw = computed(() =>
  inRange(healthEntries.value).map(e => ({
    date: formatDate(e.date, 'monthDay'),
    day: e.date,
    ...Object.fromEntries(
      Object.keys(HEALTH_METRICS_META).map(k => [k, (e as unknown as Record<string, number | null>)[k] ?? null])
    )
  }))
)
const healthRows = computed(() => smoothRows(healthRaw.value, Object.keys(HEALTH_METRICS_META)))

const healthTiles = computed(() =>
  healthKeys.value.map((key) => {
    const meta = HEALTH_METRICS_META[key]!
    const v = latest(healthRows.value, key)
    // Every reading kept in minutes prints as a duration ("7h 12m"), tile and expanded view alike.
    const duration = meta.unit === 'min'
    return {
      key,
      label: meta.label,
      unit: duration ? '' : meta.unit,
      value: v == null ? '—' : duration ? formatDuration(v) : fmt(v, Number.isInteger(v) ? 0 : 1),
      // Recovery is the one metric the mock tints when it's in a good place.
      accent: key === 'recovery_score' && v != null && v >= RECOVERY_GREEN_MIN,
      series: [{ key, name: meta.label, color: HEALTH_COLORS[key] ?? CHART_ACCENT }],
      format: duration ? formatDuration : undefined
    }
  })
)

const metricCount = computed(() => vitalTiles.value.length + foodTiles.value.length + healthTiles.value.length + 1)

// --- sleep stages ---
// Legend + stack order from the mock: awake on top, then light (the `core` column), rem, deep.
const SLEEP_STAGES = [
  { key: 'sleep_awake_min', name: 'awake', color: CHART_EMBER },
  { key: 'sleep_core_min', name: 'light', color: CHART_ACCENT },
  { key: 'sleep_rem_min', name: 'rem', color: CHART_CYAN },
  { key: 'sleep_deep_min', name: 'deep', color: CHART_INDIGO }
] as const

// echarts stacks in series order, bottom-up — reverse so `deep` lands at the base.
const SLEEP_STAGE_KEYS = [...SLEEP_STAGES].reverse().map(s => s.key)

const sleepCategories = computed(() =>
  Object.fromEntries(SLEEP_STAGES.map(s => [s.key, { name: s.name, color: s.color }]))
)

const sleepRows = computed(() => {
  const nights = inRange(healthEntries.value)
    .filter(e => SLEEP_STAGES.some(s => (e as unknown as Record<string, number | null>)[s.key] != null))
  // A range that crosses a year carries the year in its labels: two "Mar 20" bars on one axis
  // made the stacked chart throw ("duplicate Mar 20 / deep") on the all-time range.
  const style = new Set(nights.map(e => e.date.slice(0, 4))).size > 1 ? 'short' : 'monthDay'
  return nights
    .map(e => ({
      date: formatDate(e.date, style),
      ...Object.fromEntries(
        SLEEP_STAGES.map(s => [s.key, (e as unknown as Record<string, number | null>)[s.key] ?? 0])
      )
    }))
})

function asleepMinutes(params: Array<{ seriesName?: string, value?: number | string }>) {
  return params
    .filter(p => p.seriesName !== 'awake')
    .reduce((sum, p) => sum + Number(p.value ?? 0), 0)
}
</script>
