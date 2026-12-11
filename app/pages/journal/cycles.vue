<template>
  <div>
    <JournalHeader
      section="CYCLES"
      :meta="meta"
    >
      <template #actions>
        <span class="text-meta text-muted hidden sm:inline">planned protocol phases · feeds adherence, calendar & AI</span>
        <button
          v-if="isOwner"
          type="button"
          class="tui-btn tui-btn-accent"
          @click="cycleForm?.open()"
        >
          + PLAN CYCLE
        </button>
      </template>
    </JournalHeader>
    <JournalNav />

    <TuiDataState
      :error="error"
      @retry="refresh"
    />

    <p
      v-if="!cycles.length"
      class="px-4 sm:px-6 py-5 text-small text-muted"
    >
      No cycles planned yet.{{ isOwner ? ' Use + PLAN CYCLE to lay out a run — planned compounds get calendar rings, adherence scoring, lab checkpoints, and AI context automatically.' : '' }}
    </p>

    <div class="px-4 sm:px-6 py-4 space-y-5">
      <section
        v-for="group in groups"
        :key="group.key"
      >
        <TuiHeader :label="group.title" />
        <div class="flex flex-col gap-2 mt-2.5">
          <div
            v-for="c in group.items"
            :key="c.id"
            class="bg-raised px-3.5 py-3 group"
          >
            <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <NuxtLink
                :to="`/journal/cycle/${c.id}`"
                class="text-prose text-hi hover:text-accent"
              >{{ c.name }}</NuxtLink>
              <span
                class="text-label tracking-[0.06em] uppercase"
                :class="STATUS_CLASSES[statusKey(c)]"
              >{{ statusLabel(c) }}</span>
              <span
                v-if="c.goal"
                class="text-small text-muted"
              >{{ c.goal }}</span>

              <span class="ml-auto flex items-baseline gap-3 shrink-0 tap-actions">
                <span
                  v-if="pctOf(c) != null"
                  class="text-small"
                  :class="pctClass(pctOf(c))"
                >{{ pctOf(c) }}% adherence</span>
                <template v-if="isOwner">
                  <button
                    type="button"
                    class="text-meta text-faint hover:text-accent cursor-pointer tui-row-action"
                    :aria-label="`Edit ${c.name}`"
                    @click="cycleForm?.open(c)"
                  >edit</button>
                  <button
                    type="button"
                    class="text-meta text-faint hover:text-accent cursor-pointer tui-row-action"
                    :aria-label="`Duplicate ${c.name}`"
                    @click="cycleForm?.open(c, { duplicate: true })"
                  >duplicate</button>
                  <button
                    type="button"
                    class="text-meta text-faint hover:text-danger cursor-pointer tui-row-action"
                    :aria-label="`Delete ${c.name}`"
                    @click="confirmDelete(c)"
                  >✕</button>
                </template>
              </span>
            </div>

            <!-- A tentative start has no end date to show — the span isn't known until a day
                 is picked, so it states the period and the length instead. -->
            <div class="mt-1.5 text-small text-muted">
              <template v-if="tentativeStartLabel(c)">
                sometime in {{ tentativeStartLabel(c) }} · {{ durationLabel(c) }} planned · no date set
              </template>
              <template v-else>
                {{ formatDate(c.start_date) }} → {{ formatDate(cycleEnd(c)) }}
                · {{ durationLabel(c) }}{{ c.actual_end ? ' planned, ended off-plan' : '' }}
              </template>
            </div>

            <div class="mt-2 flex flex-col gap-1">
              <div
                v-for="(item, i) in c.compounds"
                :key="i"
                class="flex items-baseline gap-2 text-small"
              >
                <span
                  class="w-1.5 h-1.5 rounded-full shrink-0 self-center"
                  :style="{ background: getCompoundColor(item.compound) }"
                />
                <span class="text-body">{{ item.compound }}</span>
                <span class="text-dim">{{ doseLabelOf(item) }} · {{ itemCadence(item) }}</span>
                <span class="text-faint">{{ itemSpan(c, item) }}</span>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>

    <JournalCycleForm
      ref="cycleForm"
      @saved="refresh"
    />
  </div>
</template>

<script setup lang="ts">
import { getCompoundColor } from '~/data/journal'
import type { Cycle, CyclePlanItem } from '#shared/utils/cycles'
import {
  cycleEnd, cycleProgress, cycleStatusOn, doseLabelOf, durationLabel, isTentative,
  tentativeStartLabel
} from '#shared/utils/cycles'
import { diffDays } from '#shared/utils/dates'

useSeoMeta({ title: 'Journal · Cycles' })

const { isOwner } = await useAuth()

const { data, refresh, error } = await useCycles()
const { data: journalData } = await useJournalEntries()

const cycleForm = useTemplateRef('cycleForm')

const cycles = computed(() => data.value ?? [])
const entries = computed(() => journalData.value ?? [])
// Reactive (useToday): the overnight PWA used to keep yesterday as today until a reload.
const today = useToday()

function status(c: Cycle) {
  return cycleStatusOn(c, today.value)
}

// Tentative cycles are all 'upcoming' by status but belong in their own bucket: they're plans
// on file, not runs on the calendar, and mixing them into UPCOMING implies a schedule.
const groups = computed(() => [
  { key: 'active', title: 'ACTIVE', items: cycles.value.filter(c => status(c) === 'active') },
  { key: 'upcoming', title: 'UPCOMING', items: cycles.value.filter(c => status(c) === 'upcoming' && !isTentative(c)) },
  { key: 'tentative', title: 'NOT SCHEDULED', items: cycles.value.filter(c => isTentative(c)) },
  { key: 'done', title: 'HISTORY', items: cycles.value.filter(c => status(c) === 'done') }
].filter(g => g.items.length))

const meta = computed(() => {
  const active = cycles.value.filter(c => status(c) === 'active').length
  const upcoming = cycles.value.filter(c => status(c) === 'upcoming' && !isTentative(c)).length
  const tentative = cycles.value.filter(c => isTentative(c)).length
  if (active) return `${active} active`
  if (upcoming) return `${upcoming} upcoming`
  if (tentative) return `${tentative} unscheduled`
  return `${cycles.value.length} on file`
})

const STATUS_CLASSES: Record<string, string> = {
  active: 'text-accent',
  upcoming: 'text-hi',
  tentative: 'text-dim',
  done: 'text-muted'
}

/** Keys STATUS_CLASSES — tentative cycles get their own tone, not the countdown's. */
function statusKey(c: Cycle): string {
  return isTentative(c) ? 'tentative' : status(c)
}

function statusLabel(c: Cycle): string {
  const tentative = tentativeStartLabel(c)
  if (tentative) return `${tentative.toUpperCase()} · NO DATE`
  const s = status(c)
  if (s === 'active') {
    const p = cycleProgress(c, today.value)
    return `ACTIVE · DAY ${p.day}/${p.totalDays}`
  }
  if (s === 'upcoming') return `STARTS IN ${diffDays(today.value, c.start_date)}D`
  return `ENDED ${formatDate(cycleEnd(c), 'monthDay').toUpperCase()}`
}

/** Whole-cycle adherence — shown once a cycle has expected days behind it. */
function pctOf(c: Cycle): number | null {
  if (status(c) === 'upcoming') return null
  return cycleAdherence(entries.value, c, today.value).pct
}

function pctClass(pct: number | null): string {
  if (pct == null) return 'text-muted'
  if (pct >= 90) return 'text-accent'
  if (pct >= 70) return 'text-dim'
  return 'text-warn'
}

const DAY_SHORT = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']

function itemCadence(item: CyclePlanItem): string {
  if (item.weekdays.length === 7) return 'DAILY'
  return [...item.weekdays]
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
    .map(d => DAY_SHORT[d])
    .join('+')
}

function itemSpan(c: Cycle, item: CyclePlanItem): string {
  const to = item.toWeek ?? c.planned_weeks
  return item.fromWeek === 1 && to === c.planned_weeks ? 'full run' : `wks ${item.fromWeek}–${to}`
}

async function confirmDelete(c: Cycle) {
  if (!confirm(`Delete ${c.name}? A cycle that actually ran should keep its history — set an off-plan end date instead.`)) return
  await deleteCycle(c)
}

const { run: deleteCycle } = useSaveAction(async (c: Cycle) => {
  const res = await $fetch('/api/journal/cycles/delete', { method: 'POST', body: { id: c.id } })
  await refresh()
  return res
}, { success: (_res, c) => `${c.name} deleted`, error: 'Delete failed', undo: () => refresh() })
</script>
