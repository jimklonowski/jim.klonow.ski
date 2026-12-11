<template>
  <div>
    <ToolsHeader
      section="CONTEXT"
      :meta="`${notes.events.length + notes.goals.length + notes.readings.length} entries`"
    />
    <ToolsNav />

    <TuiDataState
      :error="error"
      :empty="false"
      @retry="refresh"
    />

    <p class="px-4 sm:px-6 pt-4 text-small leading-[1.7] text-dim max-w-4xl">
      What the summaries, the digests and the ask chat are told that the data cannot say for
      itself. Written by hand, in your words, and given to the model as written. Stored in the
      database only: none of it is in the site's code.
    </p>

    <!-- ── dated events ── -->
    <section
      class="px-4 sm:px-6 pt-5"
      data-context="event"
    >
      <TuiHeader
        :label="`DATED NOTES · ${notes.events.length}`"
        fill
      >
        <button
          type="button"
          class="text-label text-accent hover:text-accent-hover cursor-pointer"
          @click="openForm('event')"
        >
          + add a dated note
        </button>
      </TuiHeader>
      <p class="mt-0.5 text-meta text-faint">
        A trip, a draw-day deviation, an illness, a deliberate experiment. Read by the prompts while it is recent, then dropped by itself; with a label it is also drawn as a band on the trend charts.
      </p>
      <p
        v-if="!notes.events.length"
        class="py-3 text-small text-muted"
      >
        None on file.
      </p>
      <div
        v-for="e in eventsNewestFirst"
        :key="e.id"
        class="py-2 border-b border-line-row last:border-0 group"
      >
        <div class="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <span class="text-prose text-hi tabular-nums">{{ spanLabel(e) }}</span>
          <span
            v-if="e.label"
            class="shrink-0 text-meta text-accent border border-line-accent px-1.5 py-0.5"
            title="Drawn as a band on the trend charts"
          >{{ e.label }}</span>
          <span
            class="text-meta"
            :class="readState(e).live ? 'text-accent' : 'text-faint'"
          >{{ readState(e).text }}</span>
          <span class="ml-auto flex items-baseline gap-2 shrink-0 tap-actions">
            <button
              type="button"
              class="text-meta text-faint hover:text-accent cursor-pointer tui-row-action"
              :aria-label="`Edit the note dated ${e.from}`"
              @click="openForm('event', e)"
            >edit</button>
            <button
              type="button"
              class="text-meta text-faint hover:text-danger cursor-pointer tui-row-action"
              :aria-label="`Delete the note dated ${e.from}`"
              @click="confirmDelete('event', e.id, `the note dated ${e.from}`)"
            >✕</button>
          </span>
        </div>
        <ToolsContextProse :text="e.note" />
      </div>
    </section>

    <!-- ── goal statements ── -->
    <section
      class="px-4 sm:px-6 pt-6"
      data-context="goal"
    >
      <TuiHeader
        :label="`GOAL · ${notes.goals.length}`"
        fill
      >
        <button
          type="button"
          class="text-label text-accent hover:text-accent-hover cursor-pointer"
          @click="openForm('goal')"
        >
          + state a goal
        </button>
      </TuiHeader>
      <p class="mt-0.5 text-meta text-faint">
        What the protocol is for right now: the targets a new draw is read against, and what gates the next decision. A statement holds until the next one; a summary written for an old draw reads the goal of its day. Add a new one when the goal changes rather than rewriting the last.
      </p>
      <p
        v-if="!notes.goals.length"
        class="py-3 text-small text-muted"
      >
        None stated.
      </p>
      <div
        v-for="(g, i) in goalsNewestFirst"
        :key="g.id"
        class="py-2 border-b border-line-row last:border-0 group"
      >
        <div class="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <span class="text-prose text-hi tabular-nums">stated {{ formatDate(g.from) }}</span>
          <span
            class="text-meta"
            :class="g.id === goalInForce?.id ? 'text-accent' : 'text-faint'"
          >{{ g.id === goalInForce?.id ? 'in force' : g.from > today ? 'not yet in force' : `superseded ${formatDate(goalsNewestFirst[i - 1]!.from, 'monthDay')}` }}</span>
          <span class="ml-auto flex items-baseline gap-2 shrink-0 tap-actions">
            <button
              type="button"
              class="text-meta text-faint hover:text-accent cursor-pointer tui-row-action"
              :aria-label="`Edit the goal stated ${g.from}`"
              @click="openForm('goal', g)"
            >edit</button>
            <button
              type="button"
              class="text-meta text-faint hover:text-danger cursor-pointer tui-row-action"
              :aria-label="`Delete the goal stated ${g.from}`"
              @click="confirmDelete('goal', g.id, `the goal stated ${g.from}`)"
            >✕</button>
          </span>
        </div>
        <ToolsContextProse :text="g.note" />
      </div>
    </section>

    <!-- ── reading notes ── -->
    <section
      class="px-4 sm:px-6 pt-6 pb-6"
      data-context="reading"
    >
      <TuiHeader
        :label="`READING NOTES · ${notes.readings.length}`"
        fill
      >
        <button
          type="button"
          class="text-label text-accent hover:text-accent-hover cursor-pointer"
          :disabled="!draws.length"
          @click="openForm('reading')"
        >
          + note a reading
        </button>
      </TuiHeader>
      <p class="mt-0.5 text-meta text-faint">
        A caveat on one reading of one draw: a different lab or assay, or a value that came back at the instrument's limit. The reading wears a dagger on the labs pages, and the summaries are told not to compare it with its neighbours.
      </p>
      <p
        v-if="!notes.readings.length"
        class="py-3 text-small text-muted"
      >
        None on file.
      </p>
      <div
        v-for="r in readingsNewestFirst"
        :key="r.id"
        class="py-2 border-b border-line-row last:border-0 group"
      >
        <div class="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <span class="text-prose text-hi">{{ markerLabel(r.marker) }}</span>
          <span class="text-small text-muted tabular-nums">{{ formatDate(r.date) }}</span>
          <span
            v-if="r.censored"
            class="shrink-0 text-meta text-warn border border-line-soft px-1.5 py-0.5"
            title="The value is a bound at the assay's limit, not a measurement"
          >a bound</span>
          <span class="ml-auto flex items-baseline gap-2 shrink-0 tap-actions">
            <button
              type="button"
              class="text-meta text-faint hover:text-accent cursor-pointer tui-row-action"
              :aria-label="`Edit the note on ${markerLabel(r.marker)}, ${r.date}`"
              @click="openForm('reading', r)"
            >edit</button>
            <button
              type="button"
              class="text-meta text-faint hover:text-danger cursor-pointer tui-row-action"
              :aria-label="`Delete the note on ${markerLabel(r.marker)}, ${r.date}`"
              @click="confirmDelete('reading', r.id, `the note on ${markerLabel(r.marker)}, ${r.date}`)"
            >✕</button>
          </span>
        </div>
        <ToolsContextProse :text="r.note" />
      </div>
    </section>

    <UModal
      v-model:open="open"
      :title="formTitle"
      :ui="{ content: 'sm:max-w-2xl' }"
    >
      <template #body>
        <div class="space-y-4">
          <!-- a dated note -->
          <template v-if="form.kind === 'event'">
            <div class="grid grid-cols-2 gap-3">
              <UFormField
                label="First day"
                required
              >
                <UInput
                  v-model="form.from"
                  type="date"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Last day"
                help="Blank for a single day"
              >
                <UInput
                  v-model="form.to"
                  type="date"
                  :min="form.from"
                  class="w-full"
                />
              </UFormField>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <UFormField
                label="Chart label"
                help="A few words. Blank keeps it off the charts"
              >
                <UInput
                  v-model="form.label"
                  maxlength="40"
                  placeholder="Travel"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Read for"
                :help="`Days after it ends. Blank is ${EVENT_RELEVANCE_DAYS}`"
              >
                <UInputNumber
                  v-model="form.relevanceDays"
                  :min="0"
                  :max="3650"
                  :placeholder="String(EVENT_RELEVANCE_DAYS)"
                  class="w-full"
                />
              </UFormField>
            </div>
          </template>

          <!-- a goal statement -->
          <UFormField
            v-else-if="form.kind === 'goal'"
            label="Stated on"
            required
            help="It holds from this day until the next statement"
          >
            <UInput
              v-model="form.from"
              type="date"
              class="w-full sm:w-56"
            />
          </UFormField>

          <!-- a reading note -->
          <template v-else>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <UFormField
                label="Draw"
                required
              >
                <USelect
                  v-model="form.date"
                  :items="drawItems"
                  value-key="value"
                  placeholder="pick a draw"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Marker"
                required
                help="The readings on that draw"
              >
                <USelectMenu
                  v-model="form.marker"
                  :items="markerItems"
                  value-key="value"
                  placeholder="pick a marker"
                  class="w-full"
                />
              </UFormField>
            </div>
            <UCheckbox
              v-model="form.censored"
              label="The value is a bound at the assay's limit, not a measurement"
              description="It is left out of trends, deltas and anything computed from it."
            />
          </template>

          <UFormField
            label="Note"
            required
            :help="noteHelp"
          >
            <UTextarea
              v-model="form.note"
              :rows="form.kind === 'reading' ? 5 : 10"
              autoresize
              :maxrows="18"
              class="w-full"
            />
          </UFormField>
          <div class="flex justify-end gap-2 pt-1">
            <button
              type="button"
              class="tui-btn"
              @click="open = false"
            >
              CANCEL
            </button>
            <button
              type="button"
              class="tui-btn tui-btn-accent"
              :disabled="saving || !canSave"
              @click="save"
            >
              {{ saving ? 'SAVING…' : 'SAVE' }}
            </button>
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
import type { ContextKind, EventRow, GoalRow, ReadingNoteRow } from '#shared/utils/contextNotes'
import { EVENT_RELEVANCE_DAYS, eventReadThrough } from '#shared/utils/protocolEvents'
import { BIOMARKERS } from '~/data/biomarkers'

// The owner's hand-written context (migration 0026, audit #44 item 58): the dated notes, the goal
// statements and the reading notes the prompts and the labs pages read. They were constants in
// the code, which meant a commit to a public repository every time a trip or a prescription
// needed explaining; here they are rows, entered by hand, and the code holds none of them.
useSeoMeta({ title: 'Tools · Context' })

const { notes, refresh, error } = useContextNotes()
const { data: labs } = useLabsEntries()
const today = useToday()

const eventsNewestFirst = computed(() => [...notes.value.events].sort((a, b) => b.from.localeCompare(a.from) || b.id - a.id))
const goalsNewestFirst = computed(() => [...notes.value.goals].sort((a, b) => b.from.localeCompare(a.from) || b.id - a.id))
const readingsNewestFirst = computed(() => [...notes.value.readings].sort((a, b) => b.date.localeCompare(a.date) || a.marker.localeCompare(b.marker)))
/** The statement the prompts read today: the latest one stated by now. */
const goalInForce = computed(() => goalsNewestFirst.value.find(g => g.from <= today.value) ?? null)

const markerLabel = (key: string) => BIOMARKERS[key]?.label ?? key

function spanLabel(e: EventRow): string {
  return e.to && e.to !== e.from ? `${formatDate(e.from, 'monthDay')} – ${formatDate(e.to)}` : formatDate(e.from)
}

/** Whether the prompts still read an event, and until when. */
function readState(e: EventRow): { live: boolean, text: string } {
  const through = eventReadThrough(e)
  if (e.from > today.value) return { live: false, text: `starts ${formatDate(e.from, 'monthDay')}` }
  return through >= today.value
    ? { live: true, text: `read through ${formatDate(through, 'monthDay')}` }
    : { live: false, text: `aged out ${formatDate(through)}` }
}

// --- the form ---

const open = ref(false)
const form = reactive({
  kind: 'event' as ContextKind,
  id: undefined as number | undefined,
  from: '',
  to: '',
  label: '',
  relevanceDays: null as number | null,
  marker: '',
  date: '',
  censored: false,
  note: ''
})

// The draws a reading note can belong to, newest first, and the readings on the chosen one.
// Derived markers are worked out per draw, never stored: a note belongs to a reading the report
// printed.
const draws = computed(() => [...(labs.value ?? [])].sort((a, b) => b.date.localeCompare(a.date)))
const drawItems = computed(() => draws.value.map(d => ({ label: formatDate(d.date), value: d.date })))
const markerItems = computed(() => {
  const draw = draws.value.find(d => d.date === form.date)
  return Object.entries(draw?.markers ?? {})
    .filter(([key, value]) => value != null && !BIOMARKERS[key]?.computed)
    .map(([key]) => ({ label: markerLabel(key), value: key }))
    .sort((a, b) => a.label.localeCompare(b.label))
})
// A marker the newly chosen draw does not carry is not a choice any more.
watch(() => form.date, () => {
  if (form.marker && !markerItems.value.some(m => m.value === form.marker)) form.marker = ''
})

const formTitle = computed(() => {
  const noun = { event: 'dated note', goal: 'goal', reading: 'reading note' }[form.kind]
  return form.id ? `Edit the ${noun}` : form.kind === 'goal' ? 'State a goal' : `Add a ${noun}`
})
const noteHelp = computed(() => ({
  event: 'Say how to read the data around it, not only what happened: the model sees the same dose log and vitals, and would otherwise call a gap a lapse. No pronouns.',
  goal: 'The targets, the reasoning, and how to read a draw against them. No pronouns.',
  reading: 'What the value is, what it may be compared with, and what it may not.'
}[form.kind]))
const canSave = computed(() => {
  if (!form.note.trim()) return false
  if (form.kind === 'reading') return !!form.date && !!form.marker
  return !!form.from && (form.kind !== 'event' || !form.to || form.to >= form.from)
})

function openForm(kind: ContextKind, row?: EventRow | GoalRow | ReadingNoteRow) {
  Object.assign(form, { kind, id: row?.id, from: today.value, to: '', label: '', relevanceDays: null, marker: '', date: draws.value[0]?.date ?? '', censored: false, note: row?.note ?? '' })
  if (row && kind === 'event') {
    const e = row as EventRow
    Object.assign(form, { from: e.from, to: e.to ?? '', label: e.label ?? '', relevanceDays: e.relevanceDays ?? null })
  }
  else if (row && kind === 'goal') {
    form.from = (row as GoalRow).from
  }
  else if (row) {
    const r = row as ReadingNoteRow
    Object.assign(form, { date: r.date, marker: r.marker, censored: !!r.censored })
  }
  open.value = true
}

const { run: save, pending: saving } = useSaveAction(async () => {
  const body = form.kind === 'event'
    ? { kind: 'event', id: form.id, from: form.from, to: form.to || null, label: form.label || null, relevanceDays: form.relevanceDays, note: form.note }
    : form.kind === 'goal'
      ? { kind: 'goal', id: form.id, from: form.from, note: form.note }
      : { kind: 'reading', id: form.id, marker: form.marker, date: form.date, censored: form.censored, note: form.note }
  await $fetch('/api/context/save', { method: 'POST', body })
  await refresh()
  // A reading note rides on its draw, and an event's label is a chart band: both lists are stale.
  await Promise.all([refreshNuxtData('labs'), refreshNuxtData('lab-notes')])
  open.value = false
}, { success: 'Saved', error: 'Save failed' })

const { run: remove } = useSaveAction(async (kind: ContextKind, id: number) => {
  const res = await $fetch('/api/context/delete', { method: 'POST', body: { kind, id } })
  await reloadContext()
  return res
}, { success: 'Deleted', error: 'Delete failed', undo: () => reloadContext() })

/** The notes, and the two lists that carry them onto /labs. */
async function reloadContext() {
  await refresh()
  await Promise.all([refreshNuxtData('labs'), refreshNuxtData('lab-notes')])
}

async function confirmDelete(kind: ContextKind, id: number, what: string) {
  if (!confirm(`Delete ${what}? The prompts stop reading it at once.`)) return
  await remove(kind, id)
}
</script>
