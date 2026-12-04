<template>
  <section
    v-if="periods.length"
    class="px-4 sm:px-6 py-4 border-t border-line"
    data-scan-ledger
  >
    <TuiHeader label="BETWEEN SCANS">
      <span class="hidden sm:inline text-label text-muted">what the scans say changed · what was logged in between</span>
    </TuiHeader>
    <div class="grid grid-cols-1 xl:grid-cols-2 gap-2.5 mt-2.5 items-start">
      <div
        v-for="p in periods"
        :key="p.from"
        class="border border-line-soft bg-inset px-3 py-2.5 min-w-0"
        :data-scan-period="p.open ? 'open' : 'pair'"
      >
        <p class="tui-label text-micro">
          {{ p.title }}
        </p>
        <!-- Label · figure · what it is made of. On a phone the third column drops under the
             figure: a dated dose change beside its detail does not fit 390 px in one line. -->
        <div class="mt-1.5 grid grid-cols-[auto_1fr] sm:grid-cols-[auto_auto_1fr] gap-x-3 gap-y-0.5 text-small">
          <template
            v-for="r in p.rows"
            :key="r.key"
          >
            <span class="text-muted">{{ r.label }}</span>
            <!-- A dated dose change is a sentence, not a figure: it takes the detail column too
                 and its detail goes under it, or it would set the figure column's width for
                 every row in the block. -->
            <span
              class="tabular-nums min-w-0"
              :class="[r.soft ? 'text-muted' : 'text-hi', r.wide ? 'sm:col-span-2' : 'sm:whitespace-nowrap']"
              :data-ledger-row="r.key"
            >{{ r.value }}</span>
            <span
              v-if="r.detail"
              class="col-start-2 text-faint min-w-0 max-sm:mb-1"
              :class="r.wide ? 'sm:col-span-2' : 'sm:col-start-3'"
            >{{ r.detail }}</span>
            <!-- Keeps the three-column rhythm when a row has no detail. -->
            <span
              v-else-if="!r.wide"
              class="hidden sm:block"
            />
          </template>
        </div>
      </div>
    </div>
    <p class="mt-2.5 text-label text-faint leading-[1.6]">
      A period runs from the day after one scan through the next; the running one ends today. Strength counts the sessions a tracker filed as strength or weight training.
      <template v-if="food">
        Protein and intake are means over the days logged through dinner with figures on every meal; the protein target is today's rule on the period's opening scan. Maintenance is that intake less the energy the two scans' own fat and lean change stored.
      </template>
      The dose is the schedule's, with what the dose log holds for the same days. Counts and differences of what is on file — none of it says what caused what.
    </p>
  </section>
</template>

<script setup lang="ts">
import { indexDrinkLabels } from '#shared/utils/drinks'
import { indexEstimates, type MealEstimate } from '#shared/utils/nutrition'
import { scanLedger, scanPeriodRows, scanPeriodTitle } from '#shared/utils/scanLedger'
import type { DexaEntry } from '~/composables/useDexaEntries'
import { effectiveRules } from '~/utils/adherence'
import { DEXA_NOISE } from '~/utils/dexaDeltas'

// The between-scans ledger (audit #44 item 70): per pair of consecutive scans, what the scans say
// changed beside what the record holds for the days between — training, the food log, the scale,
// the testosterone schedule and its dose log. All of the arithmetic and the wording is
// shared/utils/scanLedger.ts; this reads the lists the pages already hold. The journal and the
// workouts are client-only and unawaited, so the scans' own rows render first and the rest fill
// in when the lists arrive.
const props = defineProps<{
  scans: DexaEntry[]
  /** The food log is part of this view — false for the doctor, whose journal rows carry none. */
  food: boolean
}>()

const today = useToday()
const { data: journalData } = useJournalEntries()
const { data: workoutData } = useWorkoutsEntries()
const { data: cyclesData } = useCycles()
const { rules } = useProtocol()
const { data: profileData } = useProfile()
// The same store useMealEstimates reads (one key), without its awaited wrapper; the owner's own
// drink labels ride on the index, as they do there, so a day's calories are the day page's.
const { data: estimateData } = useListResource<MealEstimate[]>('/journal/meal-estimates', '/api/journal/meals/estimates', { label: 'meal estimates' })
const { data: labelRows } = useDrinkLabels()

const periods = computed(() =>
  scanLedger({
    scans: props.scans,
    today: today.value,
    journal: journalData.value ?? null,
    food: props.food,
    estimates: indexEstimates(estimateData.value ?? [], indexDrinkLabels(labelRows.value)),
    workouts: workoutData.value ?? null,
    rules: effectiveRules(cyclesData.value ?? [], rules.value),
    profile: profileData.value
  }).map(p => ({
    from: p.from,
    open: p.open,
    title: scanPeriodTitle(p, formatDateTerse),
    rows: scanPeriodRows(p, { fmt: d => formatDate(d, 'monthDay'), massNoise: DEXA_NOISE.mass })
      .map(r => ({ ...r, wide: r.key.startsWith('dose') && r.value.includes('→') }))
  }))
    // A running period with nothing on file yet (the lists still arriving, or a scan from this
    // morning) is an empty box: left out until it has a row.
    .filter(p => p.rows.length)
)
</script>
