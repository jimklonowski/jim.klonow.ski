<template>
  <div>
    <ToolsHeader
      section="IMPORT"
      meta="apple health → journal vitals"
    >
      <template #actions>
        <span class="text-meta text-muted hidden md:inline">parsed in your browser · nothing leaves the page until you import</span>
      </template>
    </ToolsHeader>
    <ToolsNav />

    <div class="px-4 sm:px-6 py-4 space-y-5">
      <!-- One-time XML import -->
      <section class="bg-raised border border-line-soft px-3.5 py-3">
        <TuiHeader
          label="ONE-TIME XML IMPORT"
          :dashes="8"
        >
          <span class="text-label text-muted normal-case">{{ fileMeta }}</span>
        </TuiHeader>

        <p class="mt-2.5 text-row leading-[1.7] text-dim">
          On your iPhone: <span class="text-hi">Health</span> → tap your profile photo → <span class="text-hi">Export All Health Data</span>
          → share the ZIP to your Mac → unzip → drop <code class="text-accent">export.xml</code> below.
        </p>

        <UFileUpload
          v-model="selectedFile"
          accept=".xml"
          icon="i-lucide-upload-cloud"
          label="Drop export.xml here"
          description="or click to browse — the file is read locally, never uploaded"
          class="w-full mt-3"
          :ui="{
            base: 'bg-inset border-line-input hover:border-line-accent p-5',
            icon: 'text-faint',
            label: 'text-row text-dim mt-2',
            description: 'text-meta text-muted mt-1',
            file: 'border-line-input bg-inset text-small',
            fileName: 'text-body',
            fileSize: 'text-muted'
          }"
        />

        <div class="flex flex-wrap items-center gap-x-3 gap-y-2 mt-3">
          <p
            v-if="!entriesReady"
            class="text-small text-danger"
          >
            Couldn't load the current journal, so importing is disabled — merging needs it to
            tell new days from existing ones. Reload the page to retry.
          </p>
          <button
            v-if="selectedFile && !parsing"
            type="button"
            class="tui-btn tui-btn-accent disabled:opacity-50 disabled:cursor-not-allowed"
            :disabled="!entriesReady"
            @click="parseFile"
          >
            ⌖ PARSE FILE
          </button>
          <span
            v-if="parsing"
            class="flex flex-wrap items-baseline gap-x-1.5 text-small text-muted"
          >
            <span>parsing…</span>
            <span class="num-display text-hi">{{ parseProgress }}%</span>
            <span class="text-faint">· {{ fileSizeMb }} MB file, this takes a moment</span>
          </span>
        </div>

        <UProgress
          v-if="parsing"
          :value="parseProgress"
          size="sm"
          class="mt-2.5"
        />

        <!-- Parse results -->
        <div
          v-if="rows.length"
          class="mt-3.5"
        >
          <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-meta">
            <span class="flex items-center gap-1.5 text-body">
              <span class="w-1.5 h-1.5 rounded-full bg-accent glow-dot shrink-0" />
              <span class="num-display text-hi">{{ newCount }}</span> new entries
            </span>
            <span class="flex items-center gap-1.5 text-body">
              <span class="w-1.5 h-1.5 rounded-full bg-dim shrink-0" />
              <span class="num-display text-hi">{{ updateCount }}</span> filling missing vitals
            </span>
            <span class="text-muted">{{ rows.length }} total rows</span>
            <span class="ml-auto text-muted">{{ selectedCount }} selected</span>
          </div>
          <!-- New days start unselected: each one imported becomes a journal day with nothing but
               a vital on it. Selecting them is one click, and the count is said out loud. -->
          <p
            v-if="newCount"
            class="mt-1.5 text-meta"
            :class="selectedNewCount ? 'text-warn' : 'text-muted'"
          >
            <template v-if="selectedNewCount">
              {{ selectedNewCount }} new {{ selectedNewCount === 1 ? 'day' : 'days' }} will be created as journal entries with only these vitals — they count as logged days.
              <button
                type="button"
                class="text-accent hover:text-accent-hover cursor-pointer"
                @click="selectNew(false)"
              >
                deselect new days
              </button>
            </template>
            <template v-else>
              New days are not selected — only existing days get their missing vitals filled.
              <button
                type="button"
                class="text-accent hover:text-accent-hover cursor-pointer"
                @click="selectNew(true)"
              >
                select the {{ newCount }} new {{ newCount === 1 ? 'day' : 'days' }} too
              </button>
            </template>
          </p>

          <!-- Preview table. An export reaches back years (1,000+ days), so past a few hundred rows
               it virtualizes; striping then comes from the row index, since recycled rows would
               break nth-child. -->
          <UTable
            :data="rows"
            :columns="PREVIEW_COLUMNS"
            :meta="previewMeta"
            sticky
            :virtualize="rows.length > 200 ? { estimateSize: 31 } : false"
            class="mt-2.5 border border-line-soft max-h-104"
            :ui="{ td: 'text-small', tbody: '[&>tr:nth-child(even)]:bg-transparent' }"
          >
            <template #select-header>
              <UCheckbox
                :model-value="allSelected ? true : someSelected ? 'indeterminate' : false"
                size="xs"
                aria-label="Select all rows"
                @update:model-value="toggleAll"
              />
            </template>
            <template #select-cell="{ row }">
              <UCheckbox
                v-model="row.original.selected"
                size="xs"
                :aria-label="`Import ${row.original.date}`"
              />
            </template>
            <template #date-cell="{ row }">
              <span class="text-muted">{{ row.original.date }}</span>
            </template>
            <template #weight-cell="{ row }">
              <span :class="valueClass(row.original, 'weight_lbs')">{{ row.original.weight_lbs ?? '—' }}</span>
            </template>
            <template #bp-cell="{ row }">
              <span :class="valueClass(row.original, 'bp_systolic')">{{ bpText(row.original) }}</span>
            </template>
            <template #rhr-cell="{ row }">
              <span :class="valueClass(row.original, 'rhr')">{{ row.original.rhr ?? '—' }}</span>
            </template>
            <template #hrv-cell="{ row }">
              <span :class="valueClass(row.original, 'hrv')">{{ row.original.hrv ?? '—' }}</span>
            </template>
            <template #status-cell="{ row }">
              <span
                class="text-label tracking-widest uppercase border px-1.5 py-0.5"
                :class="row.original.action === 'create'
                  ? 'text-accent border-line-accent'
                  : 'text-dim border-line-input'"
              >
                {{ row.original.action === 'create' ? 'new' : 'fill' }}
              </span>
            </template>
          </UTable>

          <!-- Import -->
          <div class="flex flex-wrap items-center gap-x-3 gap-y-2 mt-3">
            <button
              type="button"
              class="tui-btn tui-btn-accent disabled:opacity-50 disabled:cursor-not-allowed"
              :disabled="importing || selectedCount === 0 || !entriesReady"
              @click="importRows"
            >
              {{ importing ? 'IMPORTING ⟳' : importButtonLabel }}
            </button>
            <span
              v-if="importing || importDone"
              class="flex flex-wrap items-center gap-x-2 text-meta text-muted"
            >
              <span><span class="num-display text-hi">{{ done }}</span> / {{ selectedCount }} saved</span>
              <span
                v-if="importDone && !failedDates.length"
                class="text-accent"
              >· done ✓</span>
              <span
                v-else-if="failedText"
                class="text-danger"
              >· {{ failedText }}</span>
            </span>
          </div>
        </div>

        <p
          v-else-if="parsed"
          class="mt-3 text-small text-muted"
        >
          No new vitals found — every date in this export already has complete data in your journal.
        </p>
      </section>

      <!-- Auto-sync webhook setup -->
      <section class="bg-raised border border-line-soft px-3.5 py-3">
        <TuiHeader
          label="AUTO-SYNC · HEALTH AUTO EXPORT"
          :dashes="4"
        >
          <span class="text-label text-muted normal-case">daily push, no manual export</span>
        </TuiHeader>

        <p class="mt-2.5 text-row leading-[1.7] text-dim">
          <a
            href="https://www.healthexportapp.com"
            target="_blank"
            class="text-accent hover:text-accent-hover underline"
          >Health Auto Export</a>
          (~$4 on the App Store) can POST your daily metrics to this app automatically. Once set up, weight,
          RHR, HRV, and BP populate without touching the form.
        </p>

        <ol class="mt-3 space-y-3 text-small">
          <li class="flex gap-2.5">
            <span class="shrink-0 w-5 h-5 border border-line-accent text-accent text-label flex items-center justify-center">1</span>
            <div class="min-w-0">
              <p class="text-hi">
                Install the app
              </p>
              <p class="text-muted mt-0.5">
                Search "Health Auto Export" in the App Store. The paid version supports REST API exports.
              </p>
            </div>
          </li>
          <li class="flex gap-2.5">
            <span class="shrink-0 w-5 h-5 border border-line-accent text-accent text-label flex items-center justify-center">2</span>
            <div class="min-w-0">
              <p class="text-hi">
                Create a new REST API export
              </p>
              <p class="text-muted mt-0.5">
                In the app: <span class="text-dim">Automations</span> → <span class="text-dim">+</span> → <span class="text-dim">REST API</span>
              </p>
            </div>
          </li>
          <li class="flex gap-2.5">
            <span class="shrink-0 w-5 h-5 border border-line-accent text-accent text-label flex items-center justify-center">3</span>
            <div class="min-w-0 w-full">
              <p class="text-hi">
                Configure the endpoint
              </p>
              <div class="mt-1.5 border border-line-input bg-inset px-2.5 py-2 text-small space-y-1">
                <div class="flex gap-2.5">
                  <span class="shrink-0 w-16 text-label tracking-[0.12em] uppercase text-faint">url</span>
                  <span class="text-accent break-all">{{ webhookUrl }}</span>
                </div>
                <div class="flex gap-2.5">
                  <span class="shrink-0 w-16 text-label tracking-[0.12em] uppercase text-faint">method</span>
                  <span class="text-body">POST</span>
                </div>
                <div class="flex gap-2.5">
                  <span class="shrink-0 w-16 text-label tracking-[0.12em] uppercase text-faint">header</span>
                  <span class="text-body break-all">Authorization: Bearer <span class="text-muted">[your WEBHOOK_TOKEN value]</span></span>
                </div>
              </div>
            </div>
          </li>
          <li class="flex gap-2.5">
            <span class="shrink-0 w-5 h-5 border border-line-accent text-accent text-label flex items-center justify-center">4</span>
            <div class="min-w-0">
              <p class="text-hi">
                Select these metrics
              </p>
              <div class="flex flex-wrap gap-1.5 mt-1.5">
                <span
                  v-for="m in METRICS"
                  :key="m"
                  class="px-2 py-0.5 border border-line-soft text-meta text-muted"
                >
                  {{ m }}
                </span>
              </div>
            </div>
          </li>
          <li class="flex gap-2.5">
            <span class="shrink-0 w-5 h-5 border border-line-accent text-accent text-label flex items-center justify-center">5</span>
            <div class="min-w-0">
              <p class="text-hi">
                Set schedule
              </p>
              <p class="text-muted mt-0.5">
                Daily at a time after your morning measurements. The endpoint only fills in fields that are
                blank — it won't overwrite values you've entered manually.
              </p>
            </div>
          </li>
        </ol>

        <!-- What the deliveries carry that nothing reads (audit #44 item 89): the webhook keeps
             each such name (migration 0028); a name the parser later learns drops off by itself. -->
        <div
          class="mt-4 pt-3 border-t border-line-soft"
          data-ignored-metrics
        >
          <TuiHeader
            :label="`SENT, NOT READ${ignoredRows.length ? ` · ${ignoredRows.length}` : ''}`"
            :dashes="4"
          >
            <span class="hidden sm:inline text-label text-muted normal-case">from the deliveries so far</span>
          </TuiHeader>
          <p
            v-if="ignoredError"
            class="mt-2 text-small text-warn flex flex-wrap items-baseline gap-x-3 gap-y-1"
          >
            The list of unread metrics didn't load.
            <button
              type="button"
              class="tui-btn"
              @click="refreshIgnored()"
            >
              ⟳ RETRY
            </button>
          </p>
          <p
            v-else-if="ignoredData && !ignoredRows.length"
            class="mt-2 text-small text-muted"
          >
            Every metric the deliveries have carried is read.
          </p>
          <template v-else-if="ignoredRows.length">
            <p class="mt-2 text-small text-muted leading-[1.6]">
              Health Auto Export sends these and nothing here reads them. Untick them in the automation to make each delivery smaller, or ask for one to be read.
            </p>
            <UTable
              :data="ignoredRows"
              :columns="IGNORED_COLUMNS"
              class="mt-2 border border-line-soft"
              :ui="{ td: 'text-small', tbody: '[&>tr:nth-child(even)]:bg-transparent' }"
            >
              <template #name-cell="{ row }">
                <span class="text-hi whitespace-normal">{{ ignoredMetricLabel(row.original.name) }}</span>
                <span class="block text-meta text-faint whitespace-normal wrap-anywhere">{{ row.original.name }}{{ row.original.units ? ` · ${row.original.units}` : '' }}</span>
              </template>
              <template #points-cell="{ row }">
                <span class="tabular-nums">{{ row.original.points.toLocaleString('en-US') }}</span>
                <span class="block text-meta text-faint">{{ row.original.deliveries }} deliver{{ row.original.deliveries === 1 ? 'y' : 'ies' }}</span>
              </template>
              <template #latest-cell="{ row }">
                <span class="tabular-nums whitespace-nowrap">{{ row.original.latest_date ? formatDate(row.original.latest_date) : '—' }}</span>
              </template>
            </UTable>
          </template>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { blankEntry } from '~/data/journal'
import { ignoredMetricLabel, type IgnoredMetricRow } from '#shared/utils/healthExport'

useSeoMeta({ title: 'Tools · Data Import' })

const toast = useToast()

// Every metric the webhook reads (shared/utils/healthExport.ts), by the name the app lists it
// under. Anything else selected is sent and thrown away.
const METRICS = [
  'Weight', 'Body Fat Percentage', 'Lean Body Mass', 'Waist Circumference',
  'Resting Heart Rate', 'Heart Rate Variability', 'Blood Pressure',
  'VO2 Max', 'Respiratory Rate', 'Blood Oxygen Saturation', 'Breathing Disturbances',
  'Sleep Analysis', 'Step Count', 'Active Energy', 'Resting Energy', 'Water', 'Time in Daylight',
  'Walking Heart Rate Average', 'Cardio Recovery',
  'Walking Speed', 'Walking Step Length', 'Walking Asymmetry Percentage', 'Walking Double Support Percentage'
]

const RIGHT = { class: { th: 'text-right', td: 'text-right' } }

// The metrics the webhook received and does not read (audit #44 item 89). Client-only: the page
// is the owner's, and the list is a footnote to the setup steps.
const { data: ignoredData, error: ignoredError, refresh: refreshIgnored } = useListResource<IgnoredMetricRow[]>('/tools/import/ignored', '/api/health-metrics/ignored', { label: 'unread metrics', clientOnly: true })
const ignoredRows = computed(() => ignoredData.value ?? [])
const IGNORED_COLUMNS: TableColumn<IgnoredMetricRow>[] = [
  // The units ride under the name: a fourth column pushed Points and Latest off a phone.
  { accessorKey: 'name', header: 'Metric' },
  { accessorKey: 'points', header: 'Points', meta: RIGHT },
  { id: 'latest', accessorKey: 'latest_date', header: 'Latest', meta: RIGHT }
]
const PREVIEW_COLUMNS: TableColumn<ParsedRow>[] = [
  { id: 'select', meta: { class: { th: 'w-8' } } },
  { id: 'date', header: 'Date' },
  { id: 'weight', header: 'Weight', meta: RIGHT },
  { id: 'bp', header: 'BP', meta: RIGHT },
  { id: 'rhr', header: 'RHR', meta: RIGHT },
  { id: 'hrv', header: 'HRV', meta: RIGHT },
  { id: 'status', header: 'Status' }
]
// Striped by index (see the template), hovered, and dimmed when left out of the import.
const previewMeta = {
  class: {
    tr: (row: { index: number, original: ParsedRow }) => [
      'hover:bg-row-hover transition-colors',
      row.index % 2 ? 'bg-inset' : '',
      row.original.selected ? '' : 'opacity-45'
    ].join(' ')
  }
}

const RECORD_TYPES: Record<string, string> = {
  HKQuantityTypeIdentifierBodyMass: 'weight',
  HKQuantityTypeIdentifierRestingHeartRate: 'rhr',
  HKQuantityTypeIdentifierHeartRateVariabilitySDNN: 'hrv',
  HKQuantityTypeIdentifierBloodPressureSystolic: 'bp_systolic',
  HKQuantityTypeIdentifierBloodPressureDiastolic: 'bp_diastolic'
}

const { data: allEntries, error: entriesError } = await useJournalEntries()

// The create-vs-update call hangs on this list, and /api/journal/save overwrites whole rows —
// with a failed load every day would read as "create" and importing would blank existing days'
// doses, food and notes. Fail closed instead ([date].vue guards its save the same way).
const entriesReady = computed(() => !entriesError.value && allEntries.value != null)

const entryMap = computed(() => {
  const map: Record<string, typeof allEntries.value extends Array<infer T> ? T : never> = {}
  for (const e of (allEntries.value ?? [])) {
    (map as Record<string, unknown>)[e.date] = e
  }
  return map
})

// The request's own origin, so the server and the browser print the same URL (a `window` check
// rendered a bare path on the server and the full URL on the client — a hydration mismatch).
const requestUrl = useRequestURL()
const webhookUrl = `${requestUrl.origin}/api/journal/health-webhook`

// --- File handling ---
// UFileUpload owns the picker + drag/drop; `selectedFile` is its v-model.
const selectedFile = ref<File | null>(null)
const fileSizeMb = computed(() =>
  selectedFile.value ? Math.round(selectedFile.value.size / 1024 / 1024) : 0
)

const fileMeta = computed(() =>
  selectedFile.value
    ? `${selectedFile.value.name} · ${fileSizeMb.value} MB`
    : 'export.xml from a Health data export'
)

// --- Parsing ---
interface HealthData {
  weight_lbs?: number
  rhr?: number
  hrv?: number
  bp_systolic?: number
  bp_diastolic?: number
}

interface ParsedRow extends HealthData {
  date: string
  action: 'create' | 'update'
  updates: Partial<HealthData>
  selected: boolean
}

const parsing = ref(false)
const parseProgress = ref(0)
const parsed = ref(false)
const rows = ref<ParsedRow[]>([])

// A different file means the previous preview no longer describes what's staged.
watch(selectedFile, () => {
  rows.value = []
  parsed.value = false
})

const typeRe = /type="([^"]+)"/
const dateRe = /startDate="(\d{4}-\d{2}-\d{2})/
const valueRe = /\bvalue="([^"]+)"/
const unitRe = /\bunit="([^"]+)"/

function processLine(line: string, byDate: Record<string, HealthData>) {
  if (!line.includes('<Record')) return

  const recordType = typeRe.exec(line)?.[1]
  const field = recordType ? RECORD_TYPES[recordType] : undefined
  if (!field) return

  const dateStr = dateRe.exec(line)?.[1]
  if (!dateStr) return

  const rawValue = valueRe.exec(line)?.[1]
  if (rawValue == null) return
  const value = parseFloat(rawValue)
  if (isNaN(value)) return

  const day = (byDate[dateStr] ??= {})

  if (field === 'weight') {
    const unit = unitRe.exec(line)?.[1] ?? 'lb'
    day.weight_lbs = unit === 'kg'
      ? Math.round(value * 2.20462 * 10) / 10
      : Math.round(value * 10) / 10
  }
  else {
    (day as Record<string, number>)[field] = Math.round(value)
  }
}

function buildRows(byDate: Record<string, HealthData>): ParsedRow[] {
  return Object.entries(byDate)
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([date, data]) => {
      const existing = (entryMap.value as Record<string, Record<string, unknown>>)[date]
      const updates: Partial<HealthData> = {}

      if (data.weight_lbs != null && existing?.weight_lbs == null) updates.weight_lbs = data.weight_lbs
      if (data.rhr != null && existing?.rhr == null) updates.rhr = data.rhr
      if (data.hrv != null && existing?.hrv == null) updates.hrv = data.hrv
      if (data.bp_systolic != null && existing?.bp_systolic == null) updates.bp_systolic = data.bp_systolic
      if (data.bp_diastolic != null && existing?.bp_diastolic == null) updates.bp_diastolic = data.bp_diastolic

      if (Object.keys(updates).length === 0) return []

      // Fills of days already in the journal are selected; NEW days are not. A multi-year export
      // carries a scale or watch reading for almost every day, and importing them all used to
      // create hundreds of vitals-only journal rows — each a "logged day" to the streak, the
      // calendar and the digests (audit #42 item 32). New days are a deliberate opt-in below.
      return [{ date, ...data, updates, action: existing ? 'update' : 'create', selected: !!existing }]
    })
}

async function parseFile() {
  if (!selectedFile.value || !entriesReady.value) return
  parsing.value = true
  parseProgress.value = 0
  rows.value = []
  parsed.value = false
  await nextTick()

  try {
    const byDate: Record<string, HealthData> = {}
    const totalBytes = selectedFile.value.size
    let bytesProcessed = 0
    let buffer = ''

    const reader = selectedFile.value.stream().pipeThrough(new TextDecoderStream()).getReader()

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += value
      bytesProcessed += value.length
      parseProgress.value = Math.min(99, Math.round(bytesProcessed / totalBytes * 100))

      const lastNewline = buffer.lastIndexOf('\n')
      if (lastNewline === -1) continue

      const chunk = buffer.substring(0, lastNewline + 1)
      buffer = buffer.substring(lastNewline + 1)

      for (const line of chunk.split('\n')) {
        processLine(line, byDate)
      }
    }
    if (buffer) processLine(buffer, byDate)

    parseProgress.value = 100
    rows.value = buildRows(byDate)
    parsed.value = true
  }
  finally {
    parsing.value = false
  }
}

// --- Preview formatting ---
/** Values that will actually be written read as accent; already-present ones stay muted. */
function valueClass(row: ParsedRow, field: keyof HealthData) {
  if (row[field] == null) return 'text-ghost'
  return row.updates[field] != null ? 'text-accent' : 'text-muted'
}

function bpText(row: ParsedRow) {
  return row.bp_systolic ? `${row.bp_systolic}/${row.bp_diastolic}` : '—'
}

// --- Selection ---
const newCount = computed(() => rows.value.filter(r => r.action === 'create').length)
const updateCount = computed(() => rows.value.filter(r => r.action === 'update').length)
const selectedCount = computed(() => rows.value.filter(r => r.selected).length)
const selectedNewCount = computed(() => rows.value.filter(r => r.action === 'create' && r.selected).length)
const allSelected = computed(() => rows.value.length > 0 && rows.value.every(r => r.selected))
const someSelected = computed(() => rows.value.some(r => r.selected))

// UCheckbox's header state is tri-state, so only an explicit `true` selects everything.
function toggleAll(value: boolean | 'indeterminate') {
  const next = value === true
  for (const row of rows.value) row.selected = next
}

/** The opt-in for new days (the fills keep whatever they have). */
function selectNew(value: boolean) {
  for (const row of rows.value) if (row.action === 'create') row.selected = value
}

// --- Import ---
const importing = ref(false)
const importDone = ref(false)
const done = ref(0)
const failedDates = ref<string[]>([])

const importButtonLabel = computed(() =>
  `↓ IMPORT ${selectedCount.value} ${selectedCount.value === 1 ? 'ENTRY' : 'ENTRIES'}`
)

const failedText = computed(() =>
  failedDates.value.length
    ? `${failedDates.value.length} failed (${failedDates.value.join(', ')}) — re-run import to retry`
    : ''
)

async function importRows() {
  if (!entriesReady.value) return
  importing.value = true
  importDone.value = false
  done.value = 0
  failedDates.value = []

  const selected = rows.value.filter(r => r.selected)

  // The preview's copy of the journal may be minutes old, and a day edited elsewhere since
  // (another device, the webhook) would be reverted by the whole-row save. Re-read the
  // authoritative list now and re-derive every action from it; a failed read means zero writes.
  let fresh: Record<string, Record<string, unknown>>
  try {
    const list = await $fetch<Array<Record<string, unknown> & { date: string }>>('/api/journal/list')
    fresh = Object.fromEntries(list.map(e => [e.date, e]))
  }
  catch (err) {
    importing.value = false
    toast.add({ title: 'Import not started', description: extractErrorMessage(err, 'Couldn\'t load the current journal to merge into — nothing was written.'), color: 'error' })
    return
  }

  try {
    for (const row of selected) {
      const existing = fresh[row.date]
      let payload: Record<string, unknown>

      if (existing) {
        // Only fill fields still empty right now — the preview computed `updates` against an
        // older copy, and an import must never overwrite a value logged since.
        const updates = Object.fromEntries(Object.entries(row.updates).filter(([field]) => existing[field] == null))
        if (Object.keys(updates).length === 0) {
          done.value++ // everything this row offered is already in place
          continue
        }
        payload = { ...existing, ...updates }
      }
      else {
        const blank = blankEntry(row.date)
        payload = {
          ...blank,
          weight_lbs: row.weight_lbs ?? null,
          rhr: row.rhr ?? null,
          hrv: row.hrv ?? null,
          bp_systolic: row.bp_systolic ?? null,
          bp_diastolic: row.bp_diastolic ?? null
        }
      }

      // One bad row shouldn't abandon the rest of the batch (or strand the button in its
      // loading state) — record it and keep going.
      try {
        await $fetch('/api/journal/save', { method: 'POST', body: payload })
        done.value++
      }
      catch {
        failedDates.value.push(row.date)
      }
    }
  }
  finally {
    importDone.value = true
    importing.value = false
    // Imported rows change the shell's logged-day count and latest-entry date.
    await refreshNuxtData('overview')
  }
}
</script>
