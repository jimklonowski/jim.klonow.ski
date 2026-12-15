<template>
  <!-- Hidden outright when nothing is planned, nothing is due and the viewer can't plan one. -->
  <div v-if="next || isOwner || dueRows.length">
    <TuiHeader
      label="NEXT DRAW"
      fill
      class="mt-4.5"
    >
      <span
        v-if="next"
        class="text-label text-hi"
      >{{ formatDate(next.plan.date, 'monthDay').toUpperCase() }}</span>
    </TuiHeader>

    <template v-if="next">
      <div class="flex items-baseline gap-2 mt-2.5 min-w-0">
        <span
          class="num-display text-figure leading-none"
          :class="bigClass"
        >{{ big.value }}</span>
        <span
          v-if="big.unit"
          class="text-label text-muted"
        >{{ big.unit }}</span>
        <span class="ml-auto text-meta text-muted truncate">{{ drawLabel(next.plan) }}</span>
      </div>

      <div class="flex flex-col gap-1 mt-2 text-small">
        <div
          v-for="q in questions"
          :key="q"
          class="flex gap-2.5 min-w-0"
        >
          <span class="text-ghost shrink-0">├</span>
          <span class="text-body truncate">{{ q }}</span>
        </div>
        <div
          v-if="prepLine"
          class="flex gap-2.5 min-w-0"
        >
          <span class="text-ghost shrink-0">├</span>
          <span class="text-accent truncate">{{ prepLine }}</span>
        </div>
        <!-- A draw in the next few days on a night the body ran off its baseline (item 84):
             wraps rather than truncating — it is the one line here that may change the plan. -->
        <div
          v-if="caution"
          class="flex gap-2.5 min-w-0"
          data-draw-caution
        >
          <span class="text-ghost shrink-0">├</span>
          <span class="text-warn">{{ drawCautionShort(caution) }}</span>
        </div>
        <div class="flex gap-2.5 min-w-0">
          <span class="text-ghost shrink-0">└</span>
          <span
            class="truncate"
            :class="foot.class"
          >{{ foot.text }} <NuxtLink
            :to="foot.to"
            class="text-accent hover:text-accent-hover"
          >{{ foot.link }}</NuxtLink></span>
        </div>
      </div>
    </template>

    <!-- Nothing booked, but retest clocks have run down (audit #44 item 67): how many markers
         are due and how many of those are past their date, the soonest few by name. -->
    <template v-else-if="dueRows.length">
      <div
        class="flex items-baseline gap-2 mt-2.5 min-w-0"
        data-due-summary
      >
        <span
          class="num-display text-figure leading-none"
          :class="counts.overdue ? 'text-warn' : 'text-hi'"
        >{{ counts.due }}</span>
        <span class="text-label text-muted">due</span>
        <span
          v-if="counts.overdue"
          class="text-label text-warn"
        >· {{ counts.overdue }} overdue</span>
      </div>
      <div class="flex flex-col gap-1 mt-2 text-small">
        <div
          v-for="d in dueRows"
          :key="d.key"
          class="flex gap-2.5 min-w-0"
        >
          <span class="text-ghost shrink-0">├</span>
          <span class="text-body truncate">{{ d.label }}</span>
          <span
            class="ml-auto shrink-0 text-meta"
            :class="d.class"
          >{{ d.when }}</span>
        </div>
        <div
          v-if="dueMore"
          class="flex gap-2.5 min-w-0"
        >
          <span class="text-ghost shrink-0">├</span>
          <span class="text-muted">+{{ dueMore }} more</span>
        </div>
        <div class="flex gap-2.5 min-w-0">
          <span class="text-ghost shrink-0">└</span>
          <span class="text-muted truncate">no draw planned · <NuxtLink
            to="/labs#planned"
            class="text-accent hover:text-accent-hover"
          >{{ isOwner ? 'plan one →' : 'details →' }}</NuxtLink></span>
        </div>
      </div>
    </template>

    <p
      v-else
      class="mt-2.5 text-small text-muted"
    >
      No draw planned ·
      <NuxtLink
        to="/labs#planned"
        class="text-accent hover:text-accent-hover"
      >plan one →</NuxtLink>
    </p>
  </div>
</template>

<script setup lang="ts">
import type { PlannedDraw } from '#shared/utils/plannedDraws'
import { activePrep, drawLabel, nextPlannedDraw, plannedDrawStates, purposeLines } from '#shared/utils/plannedDraws'
import { courseRetests } from '#shared/utils/accutane'
import type { Cycle } from '#shared/utils/cycles'
import { diffDays } from '#shared/utils/dates'
import { drawCautionFor, drawCautionShort, type OffBaseline } from '#shared/utils/offBaseline'
import { isEstradiolKey } from '#shared/utils/estradiol'
import { RETEST_RULES, dueCounts, markersDue, type RetestDraw } from '#shared/utils/retest'
import { BIOMARKERS } from '~/data/biomarkers'

// The home strip's NEXT DRAW block: the soonest open plan as a countdown, the questions it is
// meant to answer, the prep in force today, and one line of context. Three states — booked
// ahead, draw day, past its date with no results. With nothing booked it counts the markers
// whose retest clock has run down (item 67), and with none of those either it is an
// owner-only "plan one".
const props = withDefaults(defineProps<{
  plans: PlannedDraw[]
  /** Every draw on file, oldest first. */
  drawDates: string[]
  isOwner: boolean
  /** The blood draws with their markers and the cycles, for the retest clocks; none → no due count. */
  draws?: RetestDraw[]
  cycles?: Cycle[]
  /** The markers the owner is not tracking (the profile's `retest_untracked`, parsed). */
  untracked?: ReadonlySet<string>
  /** The latest night against its baseline (shared/utils/offBaseline.ts), as of today. */
  offBaseline?: OffBaseline | null
}>(), { draws: () => [], cycles: () => [], untracked: () => new Set<string>(), offBaseline: null })

const today = useToday()

const next = computed(() => nextPlannedDraw(props.plans, props.drawDates, today.value))
const questions = computed(() => next.value ? purposeLines(next.value.plan).slice(0, 3) : [])

const big = computed(() => {
  const s = next.value
  if (!s) return { value: '—', unit: '' }
  if (s.status === 'today') return { value: 'today', unit: '' }
  if (s.status === 'overdue') return { value: `${-s.inDays}d`, unit: 'ago' }
  return { value: `${s.inDays}`, unit: s.inDays === 1 ? 'day' : 'days' }
})
const bigClass = computed(() =>
  next.value?.status === 'overdue' ? 'text-warn' : next.value?.status === 'today' ? 'text-accent' : 'text-hi'
)

/** The off-baseline caution, when the next draw is close and the night ran off (item 84). */
const caution = computed(() => next.value && next.value.status !== 'overdue' ? drawCautionFor(props.offBaseline, next.value.plan.date, today.value) : null)

/** "prep now: hold biotin · fast from 20:00" — only once something is in force. */
const prepLine = computed(() => {
  const s = next.value
  if (!s || s.status === 'overdue') return null
  const active = activePrep(s.plan, today.value)
  return active.length ? `prep now: ${active.map(r => r.short).join(' · ')}` : null
})

// --- nothing booked: the markers due ---
// The same list /labs shows under its next draw: the cadences, a course's own dates in their
// place, and nothing for a marker that is not tracked. Only read when no plan is open.
const DUE_ROWS = 3
const due = computed(() => {
  if (next.value || !props.draws.length) return []
  const states = plannedDrawStates(props.plans, props.drawDates, today.value)
  const overrides = courseRetests(props.cycles, props.draws, states.map(s => ({ date: s.plan.date, status: s.status })), today.value)
  return markersDue(props.draws, props.plans, today.value, RETEST_RULES, undefined, { overrides, untracked: props.untracked })
})
const counts = computed(() => dueCounts(due.value))
const dueRows = computed(() => due.value.slice(0, DUE_ROWS).map(d => ({
  key: d.key,
  label: isEstradiolKey(d.key) ? 'Estradiol' : BIOMARKERS[d.key]?.label ?? d.key,
  when: d.inDays < 0 ? `${-d.inDays} d overdue` : d.inDays === 0 ? 'due today' : `due in ${d.inDays} d`,
  class: d.inDays < 0 ? 'text-warn' : 'text-muted'
})))
const dueMore = computed(() => Math.max(0, due.value.length - DUE_ROWS))

const foot = computed(() => {
  const s = next.value
  if (!s) return { text: '', link: '', to: '/labs#planned', class: 'text-muted' }
  if (s.status === 'overdue') {
    return props.isOwner
      ? { text: 'no results on file yet ·', link: 'upload →', to: '/labs/upload', class: 'text-warn' }
      : { text: 'no results on file yet ·', link: 'details →', to: '/labs#planned', class: 'text-warn' }
  }
  if (s.status === 'today') return { text: 'draw day ·', link: 'prep →', to: '/labs#planned', class: 'text-muted' }
  const last = props.drawDates.filter(d => d < s.plan.date).at(-1)
  const text = last ? `${diffDays(last, s.plan.date)} days after the ${formatDate(last, 'monthDay')} draw ·` : 'first draw on file ·'
  return { text, link: 'prep →', to: '/labs#planned', class: 'text-muted' }
})
</script>
