<script setup lang="ts">
// One lab reading corrected in place (audit #44 item 76): the strip that opens under a row of a
// marker card's ALL READINGS for the owner. The figure, whether the report printed it as a
// bound, or — for a figure the extraction filed under the wrong marker — its removal.
//
// It writes through POST /api/labs/correct, which wants the upload PIN like every other write to
// the lab record; a PIN that has run out is asked for here and the save carries on. The source
// PDF is one click away, because a correction is a reading of the paper, not a memory of it.
import { parseFigure } from '#shared/utils/labCorrection'
import type { Qualifier } from '#shared/utils/labReadings'

const props = defineProps<{
  date: string
  markerKey: string
  label: string
  unit: string
  value: number
  qualifier?: Qualifier | null
  /** The report this reading came from, as a link the PDF proxy serves; null when not on file. */
  pdfUrl?: string | null
}>()
const emit = defineEmits<{
  /** The correction landed: the line that says what changed, and whether an AI summary went with it. */
  saved: [summary: string, summaryCleared: boolean]
  close: []
}>()

type Bound = 'measured' | Qualifier
const BOUNDS: { label: string, value: Bound }[] = [
  { label: 'measured', value: 'measured' },
  { label: '< floor', value: '<' },
  { label: '> ceiling', value: '>' }
]

const draft = ref(String(props.value))
const bound = ref<Bound>(props.qualifier ?? 'measured')
const figure = computed(() => parseFigure(draft.value))
const changed = computed(() => figure.value != null && (figure.value !== props.value || bound.value !== (props.qualifier ?? 'measured')))

const saving = ref(false)
const error = ref('')
const needPin = ref(false)
const confirmRemove = ref(false)
let retry: (() => void) | null = null

interface Corrected { ok: boolean, changed: boolean, summary?: string, summaryCleared?: boolean }

/** `value` null removes the reading. */
async function send(value: number | null) {
  if (saving.value) return
  saving.value = true
  error.value = ''
  try {
    const res = await $fetch<Corrected>('/api/labs/correct', {
      method: 'POST',
      body: { date: props.date, key: props.markerKey, value, ...(value == null ? {} : { qualifier: bound.value === 'measured' ? null : bound.value }) }
    })
    needPin.value = false
    if (res.changed) emit('saved', res.summary ?? '', !!res.summaryCleared)
    else emit('close')
  }
  catch (err) {
    // A refusal for the PIN itself — the owner check and the cross-site guard are 403s too.
    if ((err as { statusCode?: number }).statusCode === 403 && /upload pin/i.test(extractErrorMessage(err, ''))) {
      retry = () => send(value)
      needPin.value = true
    }
    else {
      error.value = extractErrorMessage(err, 'Could not save the correction. Try again.')
    }
  }
  finally {
    saving.value = false
  }
}

function save() {
  if (changed.value) send(figure.value)
}

function onUnlocked() {
  needPin.value = false
  const again = retry
  retry = null
  again?.()
}
</script>

<template>
  <div
    class="px-2.5 py-2.5 border-l-2 border-accent bg-inset space-y-2.5 text-small"
    :data-reading-edit="`${date}|${markerKey}`"
  >
    <p class="text-muted leading-[1.6]">
      Correct the {{ label }} reading of {{ formatDate(date) }} to what the report printed, in <span class="text-hi">{{ unit || 'the unit shown' }}</span>.
      <a
        v-if="pdfUrl"
        :href="pdfUrl"
        target="_blank"
        rel="noopener"
        class="text-accent hover:text-accent-hover whitespace-nowrap"
      >open the PDF ↗</a>
    </p>

    <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
      <UInput
        v-model="draft"
        inputmode="decimal"
        autofocus
        class="w-28"
        :aria-label="`${label}, corrected figure`"
        data-reading-edit-value
        @keydown.enter="save"
      />
      <span
        v-if="unit"
        class="text-label text-muted"
      >{{ unit }}</span>
      <TuiToggle
        v-model="bound"
        :options="BOUNDS"
        class="gap-2.5 text-meta"
        data-reading-edit-bound
      />
    </div>
    <p
      v-if="draft.trim() && figure == null"
      class="text-danger"
    >
      A plain number — a bound has its own switch beside the field.
    </p>

    <p class="text-meta text-faint leading-[1.6]">
      Saving clears this draw's AI summary, which described the old figure. The value as it was stays in the history on /tools/data and can be put back from there.
    </p>

    <div class="flex flex-wrap items-center gap-2">
      <UButton
        size="sm"
        :disabled="!changed"
        :loading="saving"
        data-reading-edit-save
        @click="save"
      >
        Save correction
      </UButton>
      <button
        type="button"
        class="tui-btn"
        :disabled="saving"
        @click="emit('close')"
      >
        CANCEL
      </button>
      <span class="ml-auto flex items-center gap-2">
        <button
          v-if="!confirmRemove"
          type="button"
          class="tui-btn"
          :disabled="saving"
          data-reading-edit-remove
          @click="confirmRemove = true"
        >
          REMOVE READING…
        </button>
        <template v-else>
          <span class="text-warn">Not a {{ label }} reading at all?</span>
          <button
            type="button"
            class="tui-btn text-danger"
            :disabled="saving"
            data-reading-edit-remove-confirm
            @click="send(null)"
          >
            REMOVE IT
          </button>
          <button
            type="button"
            class="tui-btn"
            :disabled="saving"
            @click="confirmRemove = false"
          >
            KEEP
          </button>
        </template>
      </span>
    </div>

    <div
      v-if="needPin"
      class="max-w-xs space-y-2"
      data-reading-edit-pin
    >
      <p class="text-muted">
        A correction is a write to the lab record: enter your 9-digit upload PIN and it carries on.
      </p>
      <LabsPinForm
        variant="modal"
        button-label="Unlock & save"
        @unlocked="onUnlocked"
      />
    </div>

    <p
      v-if="error"
      class="text-danger"
      data-reading-edit-error
    >
      ✕ {{ error }}
    </p>
  </div>
</template>
