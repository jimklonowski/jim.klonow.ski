<template>
  <div>
    <!-- Breadcrumb title row -->
    <div class="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 sm:px-6 py-3.5 border-b border-line">
      <span class="text-meta text-muted tracking-[0.06em] uppercase">
        <NuxtLink
          to="/labs"
          class="hover:text-accent"
        >labs</NuxtLink> /
      </span>
      <h1 class="num-display text-hi text-hero leading-none">
        UPLOAD
      </h1>
      <p class="text-meta text-muted tracking-[0.06em] uppercase truncate">
        {{ statusMeta }}
      </p>

      <div class="flex items-center gap-2 ml-auto">
        <button
          v-if="result || error"
          type="button"
          class="tui-btn disabled:opacity-50"
          :disabled="saving"
          :title="saving ? SAVING_HOLD : undefined"
          data-upload-reset
          @click="reset"
        >
          ⟳ RESET
        </button>
        <NuxtLink
          to="/labs"
          class="tui-btn"
        >
          BLOODWORK →
        </NuxtLink>
      </div>
    </div>

    <!-- PIN gate -->
    <section
      v-if="!uploadAuthed"
      class="px-4 sm:px-6 py-4"
    >
      <div class="max-w-md bg-raised border border-line-soft px-3.5 py-3">
        <TuiHeader
          label="UPLOAD PIN REQUIRED"
          :dashes="4"
        />
        <p class="mt-2.5 text-small text-muted leading-[1.7]">
          Saving results is a write, so it needs your 9-digit upload PIN.
        </p>
        <LabsPinForm @unlocked="uploadAuthed = true" />
      </div>
    </section>

    <!-- Drop zone -->
    <section
      v-else-if="!processing && !result && !error"
      class="px-4 sm:px-6 py-4"
    >
      <TuiHeader
        label="REPORT TYPE"
        :dashes="9"
      />
      <TuiTabs
        v-model="reportType"
        :items="REPORT_TYPES"
        class="mt-2"
      />

      <TuiHeader
        label="SOURCE PDF"
        :dashes="10"
        class="mt-4"
      />
      <UFileUpload
        v-model="pdf"
        accept=".pdf,application/pdf"
        :preview="false"
        reset
        class="mt-2 w-full"
        :ui="{
          base: 'group border border-dashed border-line-input bg-inset hover:border-line-accent transition-colors data-[dragging=true]:border-accent data-[dragging=true]:bg-nav-active',
          wrapper: 'gap-1.5'
        }"
      >
        <template #leading>
          <span class="num-display text-display leading-none text-faint group-data-[dragging=true]:text-accent">↑</span>
        </template>
        <template #label>
          <span class="text-row text-hi tracking-[0.06em] uppercase">drop your {{ dropZoneLabel }} pdf here</span>
        </template>
        <template #description>
          <span class="text-meta text-muted">or click to browse · Claude reads the PDF, values land in D1</span>
        </template>
      </UFileUpload>
    </section>

    <!-- Processing -->
    <section
      v-else-if="processing"
      class="px-4 sm:px-6 py-4"
    >
      <div class="bg-raised border border-line-soft px-3.5 py-3">
        <TuiHeader
          label="EXTRACTING"
          :dashes="8"
        >
          <span class="text-label text-accent">⟳ working</span>
        </TuiHeader>
        <p class="flex items-center gap-2 mt-2.5 text-row text-dim">
          <span class="text-accent">❯</span>
          <span class="truncate">reading {{ filename }}</span>
          <span class="w-1.75 h-3.5 bg-accent shrink-0 animate-[tui-blink_1.1s_step-end_infinite]" />
        </p>
        <p class="mt-1.5 text-meta text-muted">
          Pulling biomarker values out of the report — this takes a few seconds.
        </p>
      </div>
    </section>

    <!-- Error -->
    <section
      v-else-if="error"
      class="px-4 sm:px-6 py-4"
    >
      <div class="max-w-xl bg-raised border border-line-soft px-3.5 py-3">
        <TuiHeader
          label="EXTRACTION FAILED"
          :dashes="4"
        >
          <span class="text-label text-danger">✕ error</span>
        </TuiHeader>
        <p class="mt-2.5 text-row text-danger leading-[1.7]">
          {{ error }}
        </p>
        <button
          type="button"
          class="tui-btn mt-3"
          @click="reset"
        >
          ⟳ TRY AGAIN
        </button>
      </div>
    </section>

    <!-- Results -->
    <template v-if="result">
      <!-- Headline readouts -->
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-px bg-line border-b border-line">
        <div
          v-for="cell in resultCells"
          :key="cell.label"
          class="bg-bg px-4 py-3.5"
        >
          <p class="text-label text-muted uppercase tracking-[0.12em]">
            {{ cell.label }}
          </p>
          <button
            v-if="cell.onClick"
            type="button"
            class="num-display text-hero leading-none mt-1.5 whitespace-nowrap cursor-pointer hover:text-accent transition-colors disabled:opacity-50 disabled:cursor-default"
            :title="saving ? SAVING_HOLD : cell.hint"
            :disabled="saving"
            @click="cell.onClick"
          >
            {{ cell.value }} <span class="text-prose text-muted align-middle">{{ cell.glyph ?? '⇄' }}</span>
          </button>
          <p
            v-else
            class="num-display text-hero leading-none mt-1.5 whitespace-nowrap"
            :class="cell.accent ? 'text-accent' : ''"
          >
            {{ cell.value }}
          </p>
          <p
            v-if="cell.hint"
            class="mt-1.5 text-label text-muted"
          >
            {{ cell.hint }}
          </p>
        </div>
      </div>

      <!-- Extracted markers -->
      <section class="px-4 sm:px-6 py-4">
        <TuiHeader
          :label="`${figureNoun.toUpperCase()} · ${previewEntries.length}`"
          :dashes="8"
        >
          <span class="text-label text-muted normal-case truncate">{{ filename }}</span>
        </TuiHeader>

        <!-- The date already has a row: what saving does to it, before SAVE (item 76). -->
        <p
          v-if="replaceNotice"
          class="mt-2.5 text-small leading-[1.7] text-warn border-l-2 border-warn pl-2.5"
          data-replace-notice
        >
          {{ replaceNotice }}
        </p>
        <p
          v-if="previewEntries.length"
          class="mt-2 text-meta text-faint"
        >
          Read each figure against the PDF — click one to correct it before saving.
        </p>

        <div
          v-if="previewEntries.length"
          class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-px bg-line border border-line mt-2.5"
        >
          <div
            v-for="entry in previewEntries"
            :key="entry.key"
            class="bg-raised px-3 py-2.5"
          >
            <p
              class="text-label text-muted uppercase tracking-[0.08em] leading-tight truncate"
              :title="entry.label"
            >
              {{ entry.label }}
            </p>
            <div
              v-if="editingKey === entry.key"
              class="mt-1.5"
            >
              <UInput
                v-model="editDraft"
                inputmode="decimal"
                size="sm"
                autofocus
                class="w-full"
                :color="editDraft.trim() && parseFigure(editDraft) == null ? 'error' : undefined"
                :aria-label="`${entry.label}, corrected figure`"
                data-preview-edit-input
                @keydown.enter="applyEdit(entry)"
                @keydown.esc="cancelEdit"
              />
              <div class="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-label">
                <button
                  type="button"
                  class="tap text-accent hover:text-accent-hover cursor-pointer"
                  data-preview-edit-apply
                  @click="applyEdit(entry)"
                >
                  use
                </button>
                <button
                  type="button"
                  class="tap text-muted hover:text-accent cursor-pointer"
                  @click="cancelEdit"
                >
                  cancel
                </button>
                <button
                  type="button"
                  class="tap text-muted hover:text-danger cursor-pointer"
                  title="Leave this figure out of the save"
                  data-preview-edit-drop
                  @click="dropFigure(entry)"
                >
                  drop
                </button>
              </div>
            </div>
            <button
              v-else-if="entry.known"
              type="button"
              class="block num-display text-figure leading-none mt-1.5 cursor-pointer hover:text-accent transition-colors disabled:cursor-default disabled:hover:text-inherit"
              :title="saving ? SAVING_HOLD : entry.qualifier ? 'Printed as a bound, not a measurement — click to correct the figure' : 'Click to correct this figure before saving'"
              :disabled="saving"
              :data-preview-edit="entry.key"
              @click="startEdit(entry)"
            >
              {{ entry.qualifier ?? '' }}{{ entry.value }}
            </button>
            <p
              v-else
              class="num-display text-figure leading-none mt-1.5"
            >
              {{ entry.qualifier ?? '' }}{{ entry.value }}
            </p>
            <p
              class="mt-1.5 text-label"
              :class="entry.known ? 'text-muted' : 'text-warn'"
            >
              {{ entry.unit }}
            </p>
            <p
              v-if="entry.converted"
              class="mt-1 text-micro text-warn leading-tight"
            >
              {{ entry.converted }}
            </p>
            <!-- Typed over the extraction's reading: what it read, and the way back. -->
            <p
              v-if="entry.readAs != null"
              class="mt-1 text-micro text-warn leading-tight"
              data-preview-edited
            >
              by hand · read as {{ entry.readAs }}
              <button
                type="button"
                class="tap text-accent hover:text-accent-hover cursor-pointer disabled:opacity-50"
                :disabled="saving"
                @click="undoEdit(entry)"
              >
                undo
              </button>
            </p>
            <!-- Against the row already on file for this date. -->
            <p
              v-if="entry.replaces"
              class="mt-1 text-micro text-warn leading-tight"
              data-preview-replaces
            >
              {{ entry.replaces }}
            </p>
            <p
              v-else-if="entry.sameOnFile"
              class="mt-1 text-micro text-faint leading-tight"
              data-preview-same
            >
              same as on file
            </p>
            <!-- What the report printed beside the value (item 72): lab, assay, its own range. -->
            <p
              v-if="entry.provenance"
              class="mt-1 text-micro text-faint leading-tight truncate"
              :title="entry.provenance"
            >
              {{ entry.provenance }}
            </p>
          </div>
        </div>

        <p
          v-else
          class="mt-2.5 text-small text-muted"
        >
          No numeric {{ figureNoun }} in this report.
        </p>
        <p
          v-if="droppedLabels.length"
          class="mt-2.5 text-small text-warn"
          data-preview-dropped
        >
          Left out of the save by hand: {{ droppedLabels.join(', ') }}
          <button
            type="button"
            class="tap text-accent hover:text-accent-hover cursor-pointer disabled:opacity-50"
            :disabled="saving"
            @click="restoreDropped"
          >
            put {{ droppedLabels.length === 1 ? 'it' : 'them' }} back
          </button>
        </p>
      </section>

      <!-- Qualitative findings -->
      <section
        v-if="result.qualitative?.length"
        class="px-4 sm:px-6 py-4 border-t border-line"
      >
        <TuiHeader
          label="GENETIC · QUALITATIVE"
          :dashes="4"
        />
        <div class="mt-2.5 text-small">
          <div
            v-for="(item, i) in result.qualitative"
            :key="item.name"
            class="flex items-baseline justify-between gap-4 px-2 py-1.5"
            :class="i % 2 ? 'bg-inset' : ''"
          >
            <span class="text-muted shrink-0">{{ item.name }}</span>
            <span
              class="text-right"
              :class="colorClass(item.result, item.name)"
            >{{ item.result }}</span>
          </div>
        </div>
      </section>

      <!-- Actions -->
      <div class="flex flex-wrap items-center gap-2 px-4 sm:px-6 py-3.5 border-t border-line">
        <!-- Disabled once saved: a second click re-ran the save AND its paid summary and wiped
             the "Saved" notice. An edit after saving (fasting flip, scale weight) re-arms it. -->
        <button
          type="button"
          class="tui-btn tui-btn-accent disabled:opacity-50"
          :disabled="saving || saved"
          :title="saved ? 'Saved — edit a figure to save again' : undefined"
          @click="saveToSite"
        >
          {{ saving ? 'SAVING…' : saved ? '✓ SAVED' : '↑ SAVE TO SITE' }}
        </button>
        <button
          type="button"
          class="tui-btn"
          @click="downloadJson"
        >
          ↓ DOWNLOAD JSON
        </button>
        <button
          type="button"
          class="tui-btn disabled:opacity-50"
          :disabled="saving"
          :title="saving ? SAVING_HOLD : undefined"
          data-upload-another
          @click="reset"
        >
          ⟳ UPLOAD ANOTHER
        </button>
      </div>

      <div
        v-if="saveResult"
        class="px-4 sm:px-6 pb-3.5"
      >
        <UAlert
          :color="saveResult.ok ? 'success' : 'error'"
          variant="subtle"
          :title="saveResult.ok ? 'Saved' : 'Could not save'"
          :description="saveMessage"
          :ui="{
            root: 'ring-0 border border-line-input bg-inset p-3',
            title: 'text-small',
            description: 'text-small text-muted'
          }"
        />
      </div>

      <!-- AI summary readout -->
      <div
        v-if="summarizing || summary || summaryError"
        class="mx-4 sm:mx-6 mb-4 px-3.5 py-3 border border-line-input bg-inset"
      >
        <div class="flex items-baseline gap-3">
          <span class="text-label tracking-[0.14em] uppercase text-accent">✦ AI SUMMARY</span>
          <span
            v-if="summarizing"
            class="text-label text-muted tracking-[0.06em] uppercase"
          >working ⟳</span>
        </div>
        <p
          v-if="summarizing"
          class="mt-2 text-row text-muted"
        >
          Comparing this {{ reportType === 'dexa' ? 'scan' : 'draw' }} against your history…
        </p>
        <LabsSummaryProse
          v-else-if="summary"
          class="mt-2"
          :text="summary"
        />
        <p
          v-else
          class="mt-2 text-row text-muted"
        >
          {{ summaryError }}
        </p>
      </div>

      <LabsDexaWeightModal
        v-if="reportType === 'dexa'"
        v-model:open="weightModalOpen"
        :current="result.weight_lbs ?? null"
        :reported="reportWeight"
        :total-mass="result.total?.total_mass_lbs ?? null"
        @apply="applyWeight"
      />
    </template>

    <!-- The PIN ran out mid-flow: unlock, and the call that needed it runs again -->
    <UModal
      v-model:open="pinModalOpen"
      title="Upload PIN expired"
      description="Enter your 9-digit upload PIN to carry on — what's on screen is kept."
    >
      <template #body>
        <LabsPinForm
          variant="modal"
          button-label="Unlock & continue"
          @unlocked="onPinUnlocked"
        />
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
import type { QualitativeResult } from '#shared/types/labs'
import { parseFigure } from '#shared/utils/labCorrection'
import { printedUnitDiffers, readingProvenanceText, type Readings } from '#shared/utils/labReadings'
import { flatFigures, removeFigureAt, replacePreview, replaceSummary, setFigureAt } from '#shared/utils/uploadReplace'
import { BIOMARKERS } from '~/data/biomarkers'
import { dexaFieldMeta } from '~/data/dexa'

useSeoMeta({ title: () => 'Labs · Upload' })

// What /api/labs/process-pdf returns. Bloodwork and echo are a flat marker map; a DEXA comes back
// already in the nested shape dexa_entries stores (total, regions, vat, …) and has no markers.
interface LabResult {
  date: string
  fasting?: boolean
  markers?: Record<string, number>
  /** What the report printed beside each value (item 72); rides the save as it came. */
  readings?: Readings
  qualitative?: QualitativeResult[]
  weight_lbs?: number
  total?: Record<string, number>
  regions?: Record<string, Record<string, number>>
  vat?: Record<string, number>
  ag_ratio?: number
  bone_density?: Record<string, number>
  symmetry?: Record<string, number>
}

// PIN gate — validated server-side (httpOnly cookie, not readable by JS). Seeded from
// /api/auth/me, which the shell fetches for this very render, so a PIN still in force draws the
// drop zone in the SSR HTML instead of a gate that flipped after mount (audit #43 item 50). The
// mount check only ever lifts the gate — for an answer cached before a PIN entered elsewhere.
const { uploadUnlocked } = await useAuth()
const uploadAuthed = ref(uploadUnlocked.value)

onMounted(async () => {
  if (uploadAuthed.value) return
  try {
    await $fetch('/api/labs/validate-upload')
    uploadAuthed.value = true
  }
  catch {
    uploadAuthed.value = false
  }
})

// The gate above is read once, on mount. The PIN lasts 12 hours (and "sign out other devices"
// ends it early), so one that ran out after a paid extraction made SAVE fail with no way back
// but a reload that threw the result away (audit #43 item 12). A 403 for the PIN now opens the
// PIN modal, and the call that needed it runs again once unlocked — the result stays on screen.
const pinModalOpen = ref(false)
let afterUnlock: (() => void) | null = null

/** A refusal for the PIN itself — not the owner check or the cross-site guard, also 403s. */
function isPinRefusal(err: unknown): boolean {
  return (err as { statusCode?: number }).statusCode === 403 && /upload pin/i.test(extractErrorMessage(err, ''))
}

function askForPin(retry: () => void) {
  afterUnlock = retry
  pinModalOpen.value = true
}

function onPinUnlocked() {
  const retry = afterUnlock
  afterUnlock = null
  pinModalOpen.value = false
  retry?.()
}

// Report type
const REPORT_TYPES = [
  { value: 'bloodwork', label: 'Bloodwork' },
  { value: 'dexa', label: 'DEXA' },
  { value: 'echo', label: 'Echo' }
] as const
type ReportType = 'bloodwork' | 'dexa' | 'echo'
const reportType = ref<ReportType>('bloodwork')

const REPORT_LABELS: Record<ReportType, string> = {
  bloodwork: 'Bloodwork',
  dexa: 'DEXA scan',
  echo: 'Echocardiogram'
}
const DROP_ZONE_LABELS: Record<ReportType, string> = {
  bloodwork: 'lab',
  dexa: 'DEXA scan',
  echo: 'echocardiogram'
}
const dropZoneLabel = computed(() => DROP_ZONE_LABELS[reportType.value])

// Upload state
// The picked PDF; UFileUpload handles click, drag-and-drop and the dragging state.
const pdf = ref<File | null>(null)
watch(pdf, (file) => {
  if (file) upload(file)
})
const processing = ref(false)
const error = ref('')
const filename = ref('')
const result = ref<LabResult | null>(null)
/** The extraction as the model returned it, before any hand edit: what "read as" and undo go back to. */
const extracted = ref<LabResult | null>(null)
const saving = ref(false)
const saveResult = ref<{ ok: boolean, date?: string, message?: string, planned?: { id: number, date: string } | null } | null>(null)
const saved = computed(() => saveResult.value?.ok === true)

/**
 * A figure changed after a save: the row on the site no longer matches what's on screen, so the
 * save result is cleared — SAVE re-arms, "Saved" goes, and the leave-guard below is dirty again
 * (audit #42 item 22: post-save edits used to be unguarded and un-saveable without a second,
 * duplicate-summary click).
 */
function editedAfterSave() {
  if (saveResult.value?.ok) saveResult.value = null
}
const summarizing = ref(false)
const summary = ref('')
const summaryError = ref('')

// A parsed extraction is a paid Opus call: leaving the page before SAVE used to discard it
// without a word, and so did the page's own RESET / TRY AGAIN / UPLOAD ANOTHER buttons (the
// last of them two buttons from SAVE TO SITE). Dirty while a result exists and hasn't been
// saved; save and reset clear it by construction, so no markClean bookkeeping. Must come after
// saveResult: useDirtyGuard snapshots the source synchronously, and a `const` read before its
// line is a TDZ throw that kills setup (the page mounted blank with only the 403 from
// validate-upload to show for it).
const parsedGuard = useDirtyGuard(() => (saveResult.value?.ok ? null : result.value), {
  prompt: 'This extraction hasn\'t been saved. Discard it? Parsing the PDF again is another paid call.'
})

interface PreviewEntry {
  key: string
  label: string
  value: number
  unit: string
  /** False for a marker key the site can't store — shown in warning colour so it isn't silently dropped on save. */
  known: boolean
  /** The report printed the value as a bound ("<", ">"), item 72. */
  qualifier?: string
  /** "Quest · immunoassay · printed range 264–916 ng/dL", for the cell's foot line. */
  provenance?: string
  /** Set when the report printed the value in another unit than the stored one, so the figure
   * shown was converted by the extraction: the one step worth reading against the PDF. */
  converted?: string
  /** What the extraction read, when the figure on screen was typed over it (item 76). */
  readAs?: number
  /** "replaces 1500 on file" — the date already has this figure, and saving changes it. */
  replaces?: string
  /** The date already has exactly this figure. */
  sameOnFile?: boolean
}

// The top-level DEXA groups in report order, flattened to dotted paths ('total.body_fat_pct').
const DEXA_GROUPS = ['weight_lbs', 'total', 'regions', 'vat', 'ag_ratio', 'bone_density', 'symmetry'] as const

function flattenDexa(res: LabResult): PreviewEntry[] {
  const out: PreviewEntry[] = []
  const walk = (node: unknown, path: string) => {
    if (typeof node === 'number') out.push({ key: path, value: node, known: true, ...dexaFieldMeta(path) })
    else if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) walk(v, `${path}.${k}`)
    }
  }
  for (const group of DEXA_GROUPS) walk(res[group], group)
  return out
}

// --- against the row on file, and against the extraction (item 76) ---
// A second PDF for a date merges into the draw (a figure it carries replaces the one on file) and
// a second report for a scan replaces the scan whole. Neither was said before SAVE. The lists are
// the same ones /labs and /labs/dexa read; they are fetched again once a PDF has been read, so
// the comparison is with what is on file now.
const { data: drawsOnFile, refresh: refreshDrawsOnFile } = useLabsEntries()
const { data: scansOnFile, refresh: refreshScansOnFile } = useDexaEntries()

const storable = (key: string) => !!BIOMARKERS[key] && !BIOMARKERS[key]!.computed
/** The figures a save would write, flat: a scan's dotted paths, or the markers the site stores. */
function figuresOf(res: LabResult | null): Record<string, number> {
  if (!res) return {}
  if (reportType.value === 'dexa') return flatFigures(res as unknown as Record<string, unknown>, DEXA_GROUPS)
  return Object.fromEntries(Object.entries(res.markers ?? {}).filter(([key, v]) => storable(key) && typeof v === 'number'))
}
const extractedFigures = computed(() => figuresOf(extracted.value))

const onFile = computed(() => {
  const res = result.value
  if (!res) return null
  if (reportType.value === 'dexa') {
    const scan = scansOnFile.value?.find(s => s.date === res.date)
    return scan ? { figures: flatFigures(scan as unknown as Record<string, unknown>, DEXA_GROUPS), readings: null } : null
  }
  const draw = drawsOnFile.value?.find(e => e.date === res.date)
  if (!draw) return null
  // The list adds the derived markers (Trig/HDL, HOMA-IR…) on the way in; they are not stored.
  return { figures: Object.fromEntries(Object.entries(draw.markers).filter(([key, v]) => storable(key) && v != null)), readings: draw.readings ?? null }
})
const replacing = computed(() => (onFile.value ? replacePreview(onFile.value.figures, figuresOf(result.value), onFile.value.readings, result.value?.readings) : null))
const replacedByKey = computed(() => new Map((replacing.value?.changed ?? []).map(c => [c.key, c])))
const sameOnFile = computed(() => new Set(replacing.value?.same ?? []))

/** Above the figures, until the save: what it will do to the row this date already has. */
const replaceNotice = computed(() => {
  const res = result.value
  const diff = replacing.value
  if (!res || !diff || saved.value) return ''
  const when = formatDate(res.date, 'long')
  return reportType.value === 'dexa'
    ? `A scan is already on file for ${when}. Saving replaces it: ${replaceSummary(diff, 'scan') || 'no figures in this report'}.`
    : `A draw is already on file for ${when}. Saving merges this PDF into it: ${replaceSummary(diff, 'draw') || 'no markers in this PDF'}.`
})

/** The foot lines every cell shares: typed over the extraction, and against the row on file. */
function withEdits(entry: PreviewEntry): PreviewEntry {
  const read = extractedFigures.value[entry.key]
  const replaced = replacedByKey.value.get(entry.key)
  return {
    ...entry,
    readAs: read != null && read !== entry.value ? read : undefined,
    replaces: replaced ? `replaces ${replaced.wasText} on file${replaced.wasByHand ? ' (corrected by hand)' : ''}` : undefined,
    sameOnFile: sameOnFile.value.has(entry.key)
  }
}

// One labelled list whatever the report type, so the preview grid is the same for all three.
// It used to read `markers` alone, and a DEXA scan — which has none — previewed as "0 markers ·
// No numeric markers in this report" with thirty good figures sitting behind it.
const rawPreviewEntries = computed<PreviewEntry[]>(() => {
  const res = result.value
  if (!res) return []
  if (reportType.value === 'dexa') return flattenDexa(res)
  return Object.entries(res.markers ?? {})
    .sort(([a], [b]) => {
      const aKnown = !!BIOMARKERS[a]
      const bKnown = !!BIOMARKERS[b]
      if (aKnown !== bKnown) return aKnown ? -1 : 1
      return a.localeCompare(b)
    })
    .map(([key, value]) => {
      const meta = BIOMARKERS[key]
      const prov = res.readings?.[key]
      return {
        key, value, label: meta?.label ?? key, unit: meta?.unit ?? 'unrecognized key', known: !!meta, qualifier: prov?.qualifier,
        converted: printedUnitDiffers(prov, meta?.unit) ? `printed in ${prov!.unit}: check the conversion` : undefined,
        // The cell has its own "by hand · read as X" line; the foot line is what the report printed.
        provenance: readingProvenanceText(prov ? { ...prov, by_hand: undefined } : prov) || undefined
      }
    })
})
const previewEntries = computed<PreviewEntry[]>(() => rawPreviewEntries.value.map(withEdits))

// --- correcting a figure before it is saved (item 76) ---
// The preview was read-only: a misread figure meant saving it and fixing the row afterwards, or
// editing the downloaded JSON. A click on a figure now opens it; what is typed lands on the
// result — so the grid, DOWNLOAD JSON and SAVE TO SITE all carry it, as the fasting cell and the
// scale weight already do — and a marker typed by hand is saved marked as such.
const editingKey = ref<string | null>(null)
const editDraft = ref('')

function startEdit(entry: PreviewEntry) {
  if (saving.value) return
  editingKey.value = entry.key
  editDraft.value = String(entry.value)
}

function cancelEdit() {
  editingKey.value = null
}

/** Writes one figure onto the result; a marker that differs from the extraction's read is marked by hand. */
function setFigure(key: string, value: number) {
  const res = result.value
  if (!res) return
  if (reportType.value === 'dexa') {
    setFigureAt(res as unknown as Record<string, unknown>, key, value)
  }
  else {
    res.markers = { ...res.markers, [key]: value }
    const { by_hand: _was, ...prov } = res.readings?.[key] ?? {}
    const typed = extractedFigures.value[key] !== value
    const next = typed ? { ...prov, by_hand: true as const } : prov
    const others = Object.fromEntries(Object.entries(res.readings ?? {}).filter(([k]) => k !== key))
    res.readings = Object.keys(next).length ? { ...others, [key]: next } : others
  }
  editedAfterSave()
}

function applyEdit(entry: PreviewEntry) {
  const value = parseFigure(editDraft.value)
  // Not a number: the field stays open and red; nothing is written.
  if (value == null) return
  editingKey.value = null
  if (value !== entry.value) setFigure(entry.key, value)
}

function undoEdit(entry: PreviewEntry) {
  if (saving.value || entry.readAs == null) return
  setFigure(entry.key, entry.readAs)
}

/** Leaves one figure out of the save: the extraction filed it under a marker it is not. */
function dropFigure(entry: PreviewEntry) {
  const res = result.value
  if (!res || saving.value) return
  editingKey.value = null
  if (reportType.value === 'dexa') {
    removeFigureAt(res as unknown as Record<string, unknown>, entry.key)
  }
  else {
    res.markers = Object.fromEntries(Object.entries(res.markers ?? {}).filter(([key]) => key !== entry.key))
    res.readings = Object.fromEntries(Object.entries(res.readings ?? {}).filter(([key]) => key !== entry.key))
  }
  editedAfterSave()
}

const droppedKeys = computed(() => {
  const now = figuresOf(result.value)
  return Object.keys(extractedFigures.value).filter(key => !(key in now))
})
const droppedLabels = computed(() => droppedKeys.value.map(key => (reportType.value === 'dexa' ? dexaFieldMeta(key).label : BIOMARKERS[key]?.label ?? key)))

function restoreDropped() {
  const res = result.value
  if (!res || saving.value) return
  for (const key of droppedKeys.value) {
    const value = extractedFigures.value[key]!
    if (reportType.value === 'dexa') {
      setFigureAt(res as unknown as Record<string, unknown>, key, value)
    }
    else {
      res.markers = { ...res.markers, [key]: value }
      const prov = extracted.value?.readings?.[key]
      if (prov) res.readings = { ...res.readings, [key]: prov }
    }
  }
  editedAfterSave()
}

// DEXA figures aren't lab markers; the headings and counts say so.
const figureNoun = computed(() => (reportType.value === 'dexa' ? 'figures' : 'markers'))

// Multi-part meta strings are assembled here — adjacent <template v-if> blocks in the markup
// lose the spaces between them once Vue condenses whitespace.
const statusMeta = computed(() => {
  if (!uploadAuthed.value) return 'pin locked'
  if (processing.value) return 'reading pdf'
  if (error.value) return 'extraction failed'
  if (result.value) {
    const parts = [`${previewEntries.value.length} ${figureNoun.value}`, formatDateTerse(result.value.date)]
    if (result.value.fasting) parts.push('fasting')
    return parts.join(' · ')
  }
  return `awaiting ${dropZoneLabel.value} pdf`
})

interface ResultCell {
  label: string
  value: string
  accent: boolean
  hint?: string
  onClick?: () => void
  /** Shown after a clickable cell's value: ⇄ for a toggle (the default), ✎ for an editor. */
  glyph?: string
}

// The scale weight as the report stated it (null when it had none), kept so the weight cell can
// say when the value about to be saved differs from the paper.
const reportWeight = ref<number | null>(null)
const weightModalOpen = ref(false)

const resultCells = computed<ResultCell[]>(() => {
  const res = result.value
  if (!res) return []
  const report: ResultCell = { label: 'report', value: REPORT_LABELS[reportType.value].toUpperCase(), accent: false }
  // A scan has no fasting state. The cell that earns the spot is scale weight: on these reports
  // it's a check-in figure typed in by the clinic, not a scan measurement, and it can lag badly
  // (the Sep 2026 header said 155 lbs against a 169.8 lb total mass) — so, like fasting, it's
  // editable here before it's saved. The save also refuses a scan without one.
  if (reportType.value === 'dexa') {
    const weight = res.weight_lbs
    const hint = reportWeight.value == null
      ? 'not in report · click to enter'
      : weight !== reportWeight.value
        ? `report said ${reportWeight.value} · click to edit`
        : 'from report header · click to edit'
    return [
      { label: 'scan date', value: formatDateTerse(res.date), accent: false },
      { label: 'figures found', value: `${previewEntries.value.length}`, accent: true },
      { label: 'scale weight', value: weight == null ? '—' : `${weight} lbs`, accent: false, hint, glyph: '✎', onClick: openWeightModal },
      report
    ]
  }
  // Not every lab prints a fasting line (Quest does, CHW doesn't), so the extractor can miss it —
  // for bloodwork the cell doubles as a toggle so it's correctable before saving.
  const fastingCell: ResultCell = reportType.value === 'bloodwork'
    ? { label: 'fasting', value: res.fasting ? 'YES' : 'NO', accent: false, hint: 'click to flip', onClick: toggleFasting }
    : { label: 'fasting', value: res.fasting ? 'YES' : 'NO', accent: false }
  return [
    { label: 'draw date', value: formatDateTerse(res.date), accent: false },
    { label: 'markers found', value: `${previewEntries.value.length}`, accent: true },
    fastingCell,
    report
  ]
})

// The cell was flipped by hand. The save sends it as a correction, which overrides the stored
// flag — an extractor's read never clears a fasting draw (see mergedFasting in server/utils/labs.ts).
const fastingSetByHand = ref(false)

function toggleFasting() {
  if (!result.value || saving.value) return
  result.value.fasting = !result.value.fasting
  fastingSetByHand.value = true
  editedAfterSave()
}

function openWeightModal() {
  if (saving.value) return
  weightModalOpen.value = true
}

// The edited weight goes straight onto the result, so the figures grid, DOWNLOAD JSON and SAVE TO
// SITE all carry it — the same way the fasting toggle works.
function applyWeight(weight: number) {
  if (result.value) result.value.weight_lbs = weight
  editedAfterSave()
  weightModalOpen.value = false
}

const saveMessage = computed(() => {
  const res = saveResult.value
  if (!res) return ''
  if (!res.ok) return res.message ?? 'Failed to save. Please try again.'
  // The save links the row to a planned draw within a few days of it; the summary then leads
  // with that plan's questions.
  const linked = res.planned ? ` Linked to the draw planned for ${formatDate(res.planned.date, 'monthDay')}.` : ''
  return `Saved ${res.date ? formatDate(res.date, 'long') : 'this draw'} — the dashboard will update automatically.${linked}`
})

const colorClass = qualitativeClass

async function upload(file: File) {
  if (!file.type.includes('pdf') && !file.name.toLowerCase().endsWith('.pdf')) {
    error.value = 'Please upload a PDF file.'
    return
  }

  filename.value = file.name
  processing.value = true
  error.value = ''
  result.value = null
  extracted.value = null
  editingKey.value = null
  saveResult.value = null
  fastingSetByHand.value = false

  try {
    const form = new FormData()
    form.append('pdf', file)
    form.append('type', reportType.value)
    result.value = await $fetch<LabResult>('/api/labs/process-pdf', { method: 'POST', body: form })
    extracted.value = JSON.parse(JSON.stringify(result.value)) as LabResult
    reportWeight.value = typeof result.value.weight_lbs === 'number' ? result.value.weight_lbs : null
    // What is on file for this date, as of now (not awaited: the preview is already readable).
    if (reportType.value === 'dexa') refreshScansOnFile()
    else refreshDrawsOnFile()
  }
  catch (e: unknown) {
    // Refused before the model was called, so nothing was spent: unlock and read it again.
    if (isPinRefusal(e)) askForPin(() => upload(file))
    else error.value = extractErrorMessage(e, 'Something went wrong. Please try again.')
    processing.value = false
  }
  finally {
    processing.value = false
  }
}

// While the save POST is out, the result on screen is the one being written: RESET, UPLOAD
// ANOTHER and the two editable cells wait for it. Pressed mid-save, RESET asked "discard this
// unsaved extraction?" about a draw that was a moment from saved, then cleared the page — and the
// save still landed: it marked whatever PDF came next as "✓ SAVED" (so SAVE was shut on a result
// that had not been saved, and leaving discarded it without asking), started the paid summary for
// the old draw, and rendered it under the new one. A fasting flip mid-save was "saved" on screen
// and missing from the row (audit #44 item 28).
const SAVING_HOLD = 'Saving — one moment'

/** Clears the page for another PDF — after asking, when the result on screen was never saved. */
function reset() {
  if (saving.value) return
  if (!parsedGuard.confirmDiscard()) return
  summaryRun++ // orphan a summary still being written for the result going away
  afterUnlock = null // and a PIN retry that would have re-run a call for it
  result.value = null
  extracted.value = null
  editingKey.value = null
  error.value = ''
  filename.value = ''
  saveResult.value = null
  summarizing.value = false
  summary.value = ''
  summaryError.value = ''
  reportWeight.value = null
  weightModalOpen.value = false
  fastingSetByHand.value = false
  pdf.value = null
}

function downloadJson() {
  if (!result.value) return
  const blob = new Blob([JSON.stringify(result.value, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${result.value.date}.json`
  a.click()
  URL.revokeObjectURL(url)
}

async function saveToSite() {
  if (!result.value) return
  // A figure still open in its field has not been applied; saving would write the old one.
  editingKey.value = null
  saving.value = true
  saveResult.value = null
  try {
    const res = await $fetch<{ ok: boolean, table: string, date: string, planned?: { id: number, date: string } | null }>('/api/labs/save-json', {
      method: 'POST',
      body: { ...result.value, _type: reportType.value, ...(fastingSetByHand.value ? { fasting_set: true } : {}) }
    })
    saveResult.value = { ok: true, date: res.date, planned: res.planned ?? null }
    // The shell summary carries the last-draw date, flag counts, PDF total and latest DEXA.
    await refreshNuxtData('overview')
    // And the row on file is now this one: an edit made after the save compares against it.
    if (res.table === 'dexa_entries') refreshScansOnFile()
    else refreshDrawsOnFile()
    // Each table has its own narrator: a draw gets the marker-history summary, a scan the
    // body-composition one. Both store the prose on the row for their page to show.
    generateSummary(res.table === 'dexa_entries' ? '/api/dexa/generate-summary' : '/api/labs/generate-summary', res.date)
  }
  catch (e: unknown) {
    if (isPinRefusal(e)) {
      // Said on the page too, so dismissing the modal leaves SAVE with a reason to press it again.
      saveResult.value = { ok: false, message: 'Your upload PIN expired — enter it to save. The extraction is kept.' }
      askForPin(() => saveToSite())
    }
    else {
      saveResult.value = { ok: false, message: extractErrorMessage(e, 'Failed to save. Please try again.') }
    }
  }
  finally {
    saving.value = false
  }
}

// A run counter: RESET or UPLOAD ANOTHER during the summary call (a minute or two for a full
// panel) used to let the old result land under the next PDF's preview as its "✦ AI SUMMARY".
// A superseded run is dropped.
let summaryRun = 0
async function generateSummary(endpoint: string, date: string) {
  const run = ++summaryRun
  summarizing.value = true
  summary.value = ''
  summaryError.value = ''
  try {
    const res = await $fetch<{ summary: string }>(endpoint, { method: 'POST', body: { date } })
    if (run === summaryRun) summary.value = res.summary
  }
  catch (e: unknown) {
    if (run !== summaryRun) return
    if (isPinRefusal(e)) {
      summaryError.value = 'Your upload PIN expired before the summary was written — your results were still saved.'
      askForPin(() => generateSummary(endpoint, date))
    }
    else {
      summaryError.value = 'Summary generation failed — your results were still saved.'
    }
  }
  finally {
    if (run === summaryRun) summarizing.value = false
  }
}
</script>
