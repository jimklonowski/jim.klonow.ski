<template>
  <!-- What the schedule has due today and is not logged yet, each one tap (audit #44 item 72,
       shared/utils/dueDoses.ts). DUE is due now — "+ ALL" logs the row in one go; LATER is due
       today at a time of day that has not come (the evening capsule at 5 am); USUAL is logged
       most days without a rule. A chip says exactly what its tap writes: the amount, and the
       site for an injection. Today only: the buttons always log now. -->
  <div
    v-if="rows.length || plan.noAmount.length"
    data-due-doses
    class="flex flex-col gap-1.5 mt-3 text-meta"
  >
    <div
      v-for="row in rows"
      :key="row.key"
      :data-due-row="row.key"
      class="flex items-start gap-2"
    >
      <span
        class="w-14 shrink-0 pt-1.75 text-label tracking-[0.06em] text-muted"
        :title="row.title"
      >{{ row.label }}</span>
      <!-- A long chip (name · site · usual time) wraps inside the column instead of pushing past it. -->
      <div class="flex flex-1 flex-wrap gap-2 min-w-0">
        <button
          v-if="row.key === 'now' && row.doses.length > 1"
          type="button"
          class="tui-btn tui-btn-accent px-2.5 py-1.5 [--tap-l:4px] [--tap-r:4px] [--tap-y:4px]"
          data-due-all
          :disabled="busy != null"
          :title="`Log all ${row.doses.length} now: ${row.doses.map(d => dueDoseLabel(d, false)).join(', ')}`"
          @click="emit('log', null)"
        >
          {{ busy === '' ? '…' : `+ ALL ${row.doses.length}` }}
        </button>
        <button
          v-for="d in row.doses"
          :key="d.compound"
          type="button"
          class="tui-btn max-w-full px-2.5 py-1.5 text-left whitespace-normal [--tap-l:4px] [--tap-r:4px] [--tap-y:4px]"
          :class="row.key === 'now' && row.doses.length === 1 ? 'tui-btn-accent' : ''"
          :data-due-dose="d.compound"
          :disabled="busy != null"
          :title="titleOf(d)"
          @click="emit('log', d.compound)"
        >
          {{ busy === d.compound ? '…' : chipOf(d, row.key) }}
        </button>
      </div>
    </div>
    <p
      v-if="plan.noAmount.length"
      data-due-no-amount
      class="text-faint"
    >
      Due, with no amount on file: {{ plan.noAmount.join(', ') }} — log {{ plan.noAmount.length === 1 ? 'it' : 'them' }} once in today's entry and a tap can repeat it.
    </p>
  </div>
</template>

<script setup lang="ts">
import { dueDoseLabel, type DueDose, type DuePlan } from '#shared/utils/dueDoses'
import { formatSite, isInjectedSite } from '~/data/journal'

const props = defineProps<{
  plan: DuePlan
  /** The tap in flight: '' = all that is due, a compound = that one, null = none. */
  busy: string | null
}>()
/** null = everything due now; a compound = one dose of it. */
const emit = defineEmits<{ log: [compound: string | null] }>()

type RowKey = 'now' | 'later' | 'usual'
const rows = computed(() => ([
  { key: 'now' as RowKey, label: 'DUE', title: 'Scheduled today, not logged yet', doses: props.plan.due.filter(d => d.now) },
  { key: 'later' as RowKey, label: 'LATER', title: 'Scheduled today, usually taken later in the day', doses: props.plan.due.filter(d => !d.now) },
  { key: 'usual' as RowKey, label: 'USUAL', title: 'Not on the schedule, logged most days', doses: props.plan.usual }
]).filter(r => r.doses.length))

/** "+ HGH 2.5 IU · R glute" — which dose of the day for a compound taken more than once ("2/2"),
 * and the usual time on a dose that is waiting for it. */
function chipOf(d: DueDose, row: RowKey): string {
  return [
    `+ ${dueDoseLabel(d)}`,
    isInjectedSite(d.site) ? shortSite(d.site) : '',
    d.slots > 1 ? `${d.slot + 1}/${d.slots}` : '',
    row === 'later' && d.usualTime ? `~${d.usualTime}` : ''
  ].filter(Boolean).join(' · ')
}

function titleOf(d: DueDose): string {
  return [
    `Log ${dueDoseLabel(d, false)} now`,
    d.site ? formatSite(d.site) : '',
    d.slots > 1 ? `dose ${d.slot + 1} of ${d.slots} today` : '',
    d.amountFrom === 'schedule' ? `amount from the schedule${d.slots > 1 ? `, split over ${d.slots} doses` : ''}` : 'amount from the last dose',
    d.usualTime ? `usually ~${d.usualTime}` : ''
  ].filter(Boolean).join(' · ')
}
</script>
