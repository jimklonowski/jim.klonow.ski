<template>
  <section
    v-if="states.length || isOwner"
    id="planned"
  >
    <TuiHeader
      :label="headerLabel"
      :dashes="6"
    >
      <span
        v-if="next"
        class="text-label"
        :class="next.status === 'overdue' ? 'text-warn' : 'text-muted'"
      >{{ countdownLabel(next.inDays) }}</span>
      <button
        v-if="isOwner"
        type="button"
        class="text-label text-accent hover:text-accent-hover cursor-pointer ml-3"
        @click="modal?.open()"
      >
        + plan a draw
      </button>
    </TuiHeader>

    <!-- The next open plan: the countdown and what and where, always; what it answers and the
         prep behind a toggle, closed until asked for — open, the two lists ran the panel past a
         screen's height above the marker cards (Jim, 2026-11-19). The toggle still says how much
         is folded away, and when a prep step applies today. Open, the two lists sit UNDER the
         main text, side by side: beside it, as a narrow right-hand column, they left the rest of
         the panel blank down their whole length. -->
    <div
      v-if="next"
      class="mt-2.5 border border-line-soft bg-raised px-3.5 py-3"
      data-next-draw
    >
      <div class="min-w-0">
        <div class="flex items-baseline gap-2">
          <span
            class="num-display text-display leading-none"
            :class="bigClass"
          >{{ big.value }}</span>
          <span
            v-if="big.unit"
            class="text-label text-muted"
          >{{ big.unit }}</span>
        </div>
        <p class="text-row text-hi mt-1.5">
          {{ formatDate(next.plan.date, 'long') }}
        </p>
        <p class="text-meta text-muted">
          {{ drawLabel(next.plan) }}
        </p>
        <p
          v-if="footLine"
          class="text-meta text-faint mt-1.5"
        >
          {{ footLine }}
        </p>
        <!-- Never folded either: a draw in the next few days on a night the body ran off its
             own baseline (item 84) — the plan may want moving. -->
        <p
          v-if="caution"
          class="text-small text-warn mt-1.5"
          data-draw-caution
        >
          {{ drawCaution(caution) }}
          <span class="text-faint">{{ offBaselineLine(caution) }}.</span>
        </p>
        <!-- Never folded: the one line here that asks for something to be done. -->
        <p
          v-if="next.status === 'overdue'"
          class="text-small text-warn mt-1.5"
        >
          No results on file for this draw yet.
          <NuxtLink
            v-if="isOwner"
            to="/labs/upload"
            class="text-accent hover:text-accent-hover"
          >upload results →</NuxtLink>
        </p>
      </div>

      <div
        v-if="hasDetails || isOwner"
        class="flex items-baseline gap-3 flex-wrap mt-2"
      >
        <button
          v-if="hasDetails"
          type="button"
          class="text-label text-faint hover:text-accent cursor-pointer text-left"
          :aria-expanded="detailsOpen"
          aria-controls="planned-details"
          data-next-draw-toggle
          @click="detailsOpen = !detailsOpen"
        >
          {{ detailsOpen ? '▾' : '▸' }} {{ detailsLabel }}<span
            v-if="prepNow && !detailsOpen"
            class="text-accent"
          > · {{ prepNow }} to do now</span>
        </button>
        <span
          v-if="isOwner"
          class="ml-auto flex gap-3 text-meta tap-actions"
        >
          <button
            type="button"
            class="text-faint hover:text-accent cursor-pointer"
            @click="modal?.open(next.plan)"
          >
            edit
          </button>
          <button
            type="button"
            class="text-faint hover:text-danger cursor-pointer"
            @click="confirmDelete(next.plan)"
          >
            ✕ delete
          </button>
        </span>
      </div>

      <!-- Two columns from tablet width when there are both lists; one list takes the row. -->
      <div
        v-if="detailsOpen && hasDetails"
        id="planned-details"
        class="mt-3 pt-3 border-t border-line-soft grid grid-cols-1 gap-x-8 gap-y-3 text-small"
        :class="questions.length && shownPrep.length ? 'md:grid-cols-2' : ''"
        data-next-draw-details
      >
        <div
          v-if="questions.length"
          class="min-w-0"
        >
          <p class="tui-label text-micro">
            answers
          </p>
          <div class="flex flex-col gap-0.5 mt-1">
            <div
              v-for="(q, i) in questions"
              :key="q"
              class="flex gap-2.5 min-w-0"
            >
              <span class="text-ghost shrink-0">{{ i === questions.length - 1 ? '└' : '├' }}</span>
              <span class="text-body">{{ q }}</span>
            </div>
          </div>
        </div>

        <div
          v-if="shownPrep.length"
          class="min-w-0"
        >
          <p class="tui-label text-micro">
            prep
          </p>
          <div class="flex flex-col gap-0.5 mt-1">
            <div
              v-for="(r, i) in shownPrep"
              :key="r.key"
              class="flex gap-2.5 min-w-0"
            >
              <span class="text-ghost shrink-0">{{ i === shownPrep.length - 1 ? '└' : '├' }}</span>
              <span
                class="shrink-0 w-14 text-meta"
                :class="r.state === 'ahead' ? 'text-faint' : 'text-accent'"
              >{{ prepWhen(r) }}</span>
              <span :class="r.state === 'ahead' ? 'text-muted' : 'text-body'">{{ r.text }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
    <p
      v-else
      class="mt-2.5 text-small text-muted"
    >
      No draw planned{{ isOwner ? ' — "+ plan a draw" books the next one: the date, the lab, the panel, and what it should answer.' : '.' }}
    </p>

    <!-- Markers past (or within a month of) their retest cadence (item 66): each with the
         reading its clock started at, and whether a booked draw covers it. -->
    <div
      v-if="due.length"
      class="mt-3"
      data-due
    >
      <p class="tui-label text-micro">
        markers due
      </p>
      <div class="flex flex-col gap-0.5 mt-1 text-small">
        <div
          v-for="(d, i) in due"
          :key="d.key"
          class="flex gap-2.5 min-w-0 flex-wrap"
          :title="d.text"
        >
          <span class="text-ghost shrink-0">{{ i === due.length - 1 ? '└' : '├' }}</span>
          <span class="text-hi">{{ d.label }}</span>
          <span class="text-muted">last {{ formatDate(d.last.date, 'monthDay') }} ({{ d.lastText }})</span>
          <span
            class="ml-auto shrink-0"
            :class="d.chip.class"
          >{{ d.chip.text }}</span>
        </div>
      </div>
      <!-- Why a course's markers are due when they are, once per reason (item 65): the
           date is not their cadence's, and a tooltip says nothing on a phone. -->
      <p
        v-for="n in courseNotes"
        :key="n.reason"
        class="mt-1 text-meta text-faint"
        data-due-note
      >
        {{ n.labels }} — due {{ formatDate(n.due, 'monthDay') }}: {{ n.reason }}
      </p>
      <button
        v-if="isOwner && unbooked.length"
        type="button"
        class="mt-1.5 text-label text-accent hover:text-accent-hover cursor-pointer"
        @click="bookDue"
      >
        + book {{ unbooked.length === due.length ? 'these' : `the ${unbooked.length} unbooked` }} →
      </button>
    </div>

    <!-- The goals still waiting on a draw (audit #44 item 67): per gated cycle, how many are
         not met yet and the first day a draw reads every one of them cleanly — a turnover
         window, or a course that moves a marker, has to clear first. The owner's "book the
         deciding draw" opens the form on that day with one question per goal. -->
    <div
      v-if="deciding.length"
      class="mt-3"
      data-deciding
    >
      <p class="tui-label text-micro">
        goals waiting on a draw
      </p>
      <div class="flex flex-col gap-0.5 mt-1 text-small">
        <div
          v-for="(d, i) in deciding"
          :key="d.key"
          class="flex gap-2.5 min-w-0 flex-wrap"
        >
          <span class="text-ghost shrink-0">{{ i === deciding.length - 1 ? '└' : '├' }}</span>
          <span class="text-hi">{{ d.name }}</span>
          <span class="text-muted min-w-0">{{ d.text }}</span>
          <span
            class="ml-auto shrink-0"
            :class="d.chip.class"
          >{{ d.chip.text }}</span>
        </div>
      </div>
      <template
        v-for="d in deciding"
        :key="d.key"
      >
        <p
          v-for="n in d.notes"
          :key="n"
          class="mt-1 text-meta text-warn"
          data-deciding-note
        >
          {{ n }}
        </p>
        <button
          v-if="isOwner && d.bookable"
          type="button"
          class="mt-1.5 mr-4 text-label text-accent hover:text-accent-hover cursor-pointer"
          data-book-deciding
          @click="bookDeciding(d.draw)"
        >
          + book the deciding draw{{ deciding.filter(o => o.bookable).length > 1 ? ` for ${d.name}` : '' }} →
        </button>
      </template>
    </div>

    <!-- Which markers run a retest clock at all (audit #44 item 65). A marker that was drawn
         once and is not being followed nagged for good; switched off, it is never listed as due,
         carried into "book these", or put on the calendar. Owner only to change; stored on the
         profile as a setting every role reads, so the doctor's report lists the same retests. -->
    <div
      v-if="isOwner && draws.length"
      class="mt-2"
      data-tracking
    >
      <button
        type="button"
        class="text-label text-faint hover:text-accent cursor-pointer"
        :aria-expanded="trackingOpen"
        @click="trackingOpen = !trackingOpen"
      >
        {{ trackingOpen ? '▾' : '▸' }} retest tracking<span v-if="offCount"> · {{ offCount }} off</span>
      </button>
      <div
        v-if="trackingOpen"
        class="mt-1.5"
      >
        <p class="text-meta text-faint">
          A marker switched off is never listed as due, booked from here, or put on the calendar. Its readings and its card stay as they are.
        </p>
        <div class="flex flex-wrap gap-1.5 mt-1.5">
          <button
            v-for="m in trackable"
            :key="m.label"
            type="button"
            class="px-2 py-1 border text-meta cursor-pointer disabled:opacity-50"
            :class="m.on ? 'border-line-accent text-accent' : 'border-line-soft text-faint line-through'"
            :aria-pressed="m.on"
            :disabled="savingTracking"
            :title="m.on ? `${m.label}: ${m.cadence}. Click to stop tracking` : `${m.label}: not tracked. Click to track again`"
            @click="toggleTracking(m)"
          >
            {{ m.label }}
          </button>
        </div>
      </div>
    </div>

    <!-- Everything else: later bookings, fulfilled plans, missed ones. Newest first. -->
    <div
      v-if="others.length"
      class="mt-3"
    >
      <button
        type="button"
        class="text-label text-faint hover:text-accent cursor-pointer"
        :aria-expanded="historyOpen"
        @click="historyOpen = !historyOpen"
      >
        {{ historyOpen ? '▾' : '▸' }} {{ others.length }} more {{ others.length === 1 ? 'plan' : 'plans' }}
      </button>
      <div
        v-if="historyOpen"
        class="mt-1.5"
      >
        <div
          v-for="s in others"
          :key="s.plan.id"
          class="flex items-baseline gap-x-2.5 gap-y-1 flex-wrap py-1.5 border-b border-line-row last:border-0 text-small group"
        >
          <span class="text-muted tabular-nums w-23 shrink-0">{{ formatDate(s.plan.date) }}</span>
          <span class="text-hi">{{ s.plan.lab || 'draw' }}</span>
          <span
            v-if="s.plan.panel"
            class="text-small text-muted truncate min-w-0"
          >{{ s.plan.panel }}</span>
          <span class="ml-auto flex items-baseline gap-2 shrink-0 tap-actions">
            <span
              class="text-meta"
              :class="statusChip(s).class"
            >{{ statusChip(s).text }}</span>
            <template v-if="isOwner">
              <button
                type="button"
                class="text-meta text-faint hover:text-accent cursor-pointer tui-row-action"
                :aria-label="`Edit the draw planned for ${s.plan.date}`"
                @click="modal?.open(s.plan)"
              >edit</button>
              <button
                type="button"
                class="text-meta text-faint hover:text-danger cursor-pointer tui-row-action"
                :aria-label="`Delete the draw planned for ${s.plan.date}`"
                @click="confirmDelete(s.plan)"
              >✕</button>
            </template>
          </span>
        </div>
      </div>
    </div>

    <LabsPlannedDrawModal
      ref="modal"
      :cycles="cycles"
      :draw-dates="drawDates"
      @saved="emit('refresh')"
    />
  </section>
</template>

<script setup lang="ts">
import type { PlannedDraw, PlannedDrawState, PrepReminder } from '#shared/utils/plannedDraws'
import { countdownLabel, drawLabel, nextOpen, plannedDrawStates, prepReminders, purposeLines } from '#shared/utils/plannedDraws'
import { cycleCheckpoints } from '#shared/utils/cycles'
import { diffDays, shiftDays } from '#shared/utils/dates'
import { drawCaution, drawCautionFor, offBaseline, offBaselineLine } from '#shared/utils/offBaseline'
import { decidingDraws, type DecidingDraw } from '#shared/utils/goalDraws'
import { goalLabel } from '#shared/utils/markerGoals'
import { fmtMarkerValue } from '#shared/utils/markerValue'
import { courseRetests } from '#shared/utils/accutane'
import { isEstradiolKey } from '#shared/utils/estradiol'
import { RETEST_RULES, cadenceText, dueReason, formatUntracked, markersDue, parseUntracked, suggestedDrawDate, type RetestDraw } from '#shared/utils/retest'
import { BIOMARKERS, CATEGORY_LABELS } from '~/data/biomarkers'

// The /labs planned-draws section: the next open plan (the countdown always; what it answers and
// the dated prep behind a toggle), the rest folded under a count. The page owns the list and the draw dates; this
// component owns the cycles it needs for the modal's checkpoint picker.
const props = withDefaults(defineProps<{
  plans: PlannedDraw[]
  /** Every draw on file, any order. */
  drawDates: string[]
  isOwner: boolean
  /** The blood draws with their markers, for the retest clocks (item 66); none → no due list. */
  draws?: RetestDraw[]
}>(), { draws: () => [] })
const emit = defineEmits<{ refresh: [] }>()

// No await: useAsyncData registers the fetch for SSR itself, and the list is shared with the
// home page and the calendar under one key.
const { data: cyclesData } = useCycles()
const cycles = computed(() => cyclesData.value ?? [])
const modal = useTemplateRef('modal')

// Reactive: the overnight PWA used to keep yesterday as today until a reload.
const today = useToday()

const states = computed(() => plannedDrawStates(props.plans, props.drawDates, today.value))
// The same pick as the home strip and the labs header (nextOpen), so the three can't disagree.
const next = computed(() => nextOpen(states.value))
const others = computed(() => states.value.filter(s => s !== next.value).reverse())

// Last night against its own four weeks (item 84): a caution beside a draw in the next few days.
// The two lists are fetched after mount and shared with the rest of the site; until they land
// there is simply no caution.
const { data: journalList } = useJournalEntries()
const { data: healthList } = useHealthMetricsEntries()
const caution = computed(() => {
  const n = next.value
  if (!n || n.status === 'overdue') return null
  return drawCautionFor(offBaseline(journalList.value ?? [], healthList.value ?? [], today.value), n.plan.date, today.value)
})
const historyOpen = ref(false)

const headerLabel = computed(() =>
  next.value ? `NEXT DRAW · ${formatDate(next.value.plan.date, 'monthDay').toUpperCase()}` : 'NEXT DRAW'
)
const questions = computed(() => next.value ? purposeLines(next.value.plan) : [])
const prep = computed(() => next.value ? prepReminders(next.value.plan, today.value) : [])

// The fold: what the draw answers and its prep sit behind a toggle, closed on every load. An
// overdue plan has no prep left to show (its "no results yet" line is never folded).
const detailsOpen = ref(false)
// Arriving by the home strip's "prep →" / "details →" link (/labs#planned) is asking for exactly
// what the fold holds, so it opens. After mount: the hash never reaches the server render.
const route = useRoute()
const openForHash = () => {
  if (route.hash === '#planned') detailsOpen.value = true
}
onMounted(openForHash)
watch(() => route.hash, openForHash)
const shownPrep = computed(() => (next.value && next.value.status !== 'overdue' ? prep.value : []))
const hasDetails = computed(() => questions.value.length > 0 || shownPrep.value.length > 0)
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
/** "5 questions it answers · 5 prep steps" — what is folded away, the same text open or shut. */
const detailsLabel = computed(() => [
  questions.value.length ? plural(questions.value.length, 'question it answers', 'questions it answers') : '',
  shownPrep.value.length ? plural(shownPrep.value.length, 'prep step', 'prep steps') : ''
].filter(Boolean).join(' · '))
/** Prep steps that apply today, said on the closed toggle so a fold never hides a thing to do. */
const prepNow = computed(() => shownPrep.value.filter(r => r.state !== 'ahead').length)

/** The big figure: days to go, "today", or days overdue. */
const big = computed(() => {
  const s = next.value
  if (!s) return { value: '—', unit: '' }
  if (s.status === 'today') return { value: 'today', unit: '' }
  if (s.status === 'overdue') return { value: `${-s.inDays}`, unit: `day${s.inDays === -1 ? '' : 's'} ago` }
  return { value: `${s.inDays}`, unit: s.inDays === 1 ? 'day' : 'days' }
})
const bigClass = computed(() =>
  next.value?.status === 'overdue' ? 'text-warn' : next.value?.status === 'today' ? 'text-accent' : 'text-hi'
)

function prepWhen(r: PrepReminder) {
  return r.state === 'today' ? 'today' : r.state === 'active' ? 'now' : formatDate(r.from, 'monthDay')
}

/** "38 days after the Sep 9 draw · Primo Run 1 mid-cycle draw" */
const footLine = computed(() => {
  const s = next.value
  if (!s) return ''
  const parts: string[] = []
  const last = [...props.drawDates].sort().filter(d => d < s.plan.date).at(-1)
  if (last) parts.push(`${diffDays(last, s.plan.date)} days after the ${formatDate(last, 'monthDay')} draw`)
  if (s.plan.cycle_id != null && s.plan.checkpoint_key) {
    const cycle = cycles.value.find(c => c.id === s.plan.cycle_id)
    const cp = cycle ? cycleCheckpoints(cycle).find(c => c.key === s.plan.checkpoint_key) : null
    if (cycle && cp) parts.push(`${cycle.name} · ${cp.label}`)
  }
  return parts.join(' · ')
})

// --- markers due (item 66) ---
// Each ruled marker whose clock has run down (or will within the month), with the reading it
// started at; the chip says overdue / due in N / booked. The owner's "book these" opens the modal
// with the date, a panel from the markers' categories and one purpose line per marker.
//
// Two things set a marker's cadence aside (audit #44 item 65): a course that moves it gives it
// the course's own date — the prescriber's labs, then the first draw after the course — and a
// marker the owner is not tracking has no clock at all.
const { data: profileData, refresh: refreshProfile } = useProfile()
const untracked = computed(() => parseUntracked(profileData.value?.retest_untracked))
const courseDue = computed(() => courseRetests(cycles.value, props.draws, states.value.map(s => ({ date: s.plan.date, status: s.status })), today.value))
const dueRaw = computed(() => markersDue(props.draws, props.plans, today.value, RETEST_RULES, undefined, { overrides: courseDue.value, untracked: untracked.value }))
const due = computed(() => dueRaw.value.map((d) => {
  const meta = BIOMARKERS[d.key]
  const label = meta?.label ?? d.key
  const chip = d.planned
    ? { text: `booked ${formatDate(d.planned.date, 'monthDay')}`, class: 'text-accent' }
    : d.inDays < 0
      ? { text: `${-d.inDays} day${d.inDays === -1 ? '' : 's'} overdue`, class: 'text-warn' }
      : { text: d.inDays === 0 ? 'due today' : `due in ${d.inDays} day${d.inDays === 1 ? '' : 's'}`, class: 'text-muted' }
  return {
    key: d.key,
    label,
    last: d.last,
    lastText: `${fmtMarkerValue(d.last.value)}${meta?.unit ? ` ${meta.unit}` : ''}`,
    chip,
    text: d.reason ? `${label}: ${dueReason(d)} → due ${d.due}` : `${label}: ${dueReason(d)} from the ${d.last.date} reading → due ${d.due}`,
    planned: d.planned
  }
}))
const unbooked = computed(() => due.value.filter(d => !d.planned))
const courseNotes = computed(() => {
  const by = new Map<string, { reason: string, due: string, labels: string[] }>()
  for (const d of dueRaw.value) {
    if (!d.reason) continue
    const note = by.get(d.reason) ?? { reason: d.reason, due: d.due, labels: [] }
    note.labels.push(BIOMARKERS[d.key]?.label ?? d.key)
    by.set(d.reason, note)
  }
  return [...by.values()].map(n => ({ ...n, labels: n.labels.join(', ') }))
})

// --- goals waiting on a draw (audit #44 item 67) ---
// A plan counts as the deciding draw when its date reads every waiting goal cleanly — the
// form cannot know which markers a panel holds, the same assumption the due list's "booked" makes.
const { goals, draws: goalDraws, evidenceFor } = useGoalEvidence()
const dayLabel = (d: string) => formatDate(d, d.slice(0, 4) === today.value.slice(0, 4) ? 'monthDay' : 'short')
const deciding = computed(() => decidingDraws(goals.value, cycles.value, goalDraws.value, props.plans, today.value, evidenceFor.value).map((d) => {
  const unmet = d.waiting.length + d.blocked.length
  const labels = [...d.waiting, ...d.blocked].map(v => goalLabel(v.goal, BIOMARKERS[v.goal.marker]))
  const chip = d.planned
    ? { text: `booked ${dayLabel(d.planned.date)}`, class: d.late ? 'text-warn' : 'text-accent' }
    : d.date == null
      ? { text: 'no clean read yet', class: 'text-warn' }
      : d.date === today.value
        ? { text: 'a draw from today decides', class: d.late ? 'text-warn' : 'text-muted' }
        : { text: `first clean read ${dayLabel(d.date)}`, class: d.late ? 'text-warn' : 'text-muted' }
  const notes: string[] = []
  if (d.late && d.deadline) {
    notes.push(d.deadline.what === 'cycle'
      ? `${d.cycle?.name ?? 'The cycle'}: that is not before it starts on ${dayLabel(d.deadline.date)}.`
      : `${d.cycle?.name ?? 'Standing goals'}: that is after a goal's ${dayLabel(d.deadline.date)} date.`)
  }
  for (const v of d.blocked) notes.push(`${goalLabel(v.goal, BIOMARKERS[v.goal.marker])}: no clean read while ${v.blockedBy} is on the protocol.`)
  if (d.waiting.length && d.date == null) notes.push(`${d.cycle?.name ?? 'Standing goals'}: no day on file reads every waiting goal cleanly.`)
  return {
    key: d.cycle?.id ?? 0,
    name: d.cycle?.name ?? 'Standing goals',
    text: `${unmet} of ${d.total} ${d.total === 1 ? 'goal' : 'goals'} not met yet: ${labels.join(', ')}`,
    chip,
    notes,
    bookable: !d.planned && d.date != null,
    draw: d
  }
}))

function bookDeciding(d: DecidingDraw) {
  if (!d.date) return
  const tomorrow = shiftDays(today.value, 1)
  const categories = [...new Set(d.waiting.map(v => BIOMARKERS[v.goal.marker]?.category).filter(Boolean))] as Array<keyof typeof CATEGORY_LABELS>
  modal.value?.open(undefined, {
    date: d.date > tomorrow ? d.date : tomorrow,
    panel: categories.map(c => CATEGORY_LABELS[c]).join(' + '),
    purpose: d.waiting.map((v) => {
      const meta = BIOMARKERS[v.goal.marker]
      const last = v.latest ? `last ${fmtMarkerValue(v.latest.value)}${meta?.unit ? ` ${meta.unit}` : ''} on ${formatDate(v.latest.date, 'monthDay')}` : 'no reading yet'
      return `${goalLabel(v.goal, meta)}: ${last}`
    }).join('\n')
  })
}

// --- which markers are tracked ---
// One switch per ruled marker; estradiol's two assays run one clock, so they share one.
const trackingOpen = ref(false)
const trackable = computed(() => {
  const out: Array<{ label: string, keys: string[], on: boolean, cadence: string }> = []
  for (const [key, rule] of Object.entries(RETEST_RULES)) {
    if (isEstradiolKey(key) && out.some(m => m.keys.some(isEstradiolKey))) {
      out.find(m => m.keys.some(isEstradiolKey))!.keys.push(key)
      continue
    }
    out.push({ label: isEstradiolKey(key) ? 'Estradiol' : BIOMARKERS[key]?.label ?? key, keys: [key], on: !untracked.value.has(key), cadence: cadenceText(rule, false) })
  }
  return out
})
const offCount = computed(() => trackable.value.filter(m => !m.on).length)
const { run: toggleTracking, pending: savingTracking } = useSaveAction(async (m: { keys: string[], on: boolean }) => {
  const next = new Set(untracked.value)
  for (const key of m.keys) {
    if (m.on) next.add(key)
    else next.delete(key)
  }
  await $fetch('/api/journal/profile', { method: 'POST', body: { key: 'retest_untracked', value: formatUntracked(next) } })
  await refreshProfile()
}, { error: 'Could not save the tracking choice' })

function bookDue() {
  const rows = unbooked.value
  const categories = [...new Set(rows.map(d => BIOMARKERS[d.key]?.category).filter(Boolean))] as Array<keyof typeof CATEGORY_LABELS>
  modal.value?.open(undefined, {
    date: suggestedDrawDate(dueRaw.value, today.value) ?? undefined,
    panel: categories.map(c => CATEGORY_LABELS[c]).join(' + '),
    purpose: rows.map(d => `${d.label}: last ${d.lastText} on ${formatDate(d.last.date, 'monthDay')}`).join('\n')
  })
}

function statusChip(s: PlannedDrawState): { text: string, class: string } {
  if (s.status === 'done') return { text: `done ✓ ${s.drawDate ? formatDate(s.drawDate, 'monthDay') : ''}`.trim(), class: 'text-accent' }
  if (s.status === 'missed') return { text: 'missed', class: 'text-danger' }
  if (s.status === 'overdue') return { text: 'no results', class: 'text-warn' }
  return { text: countdownLabel(s.inDays), class: 'text-muted' }
}

const { run: deletePlan } = useSaveAction(async (plan: PlannedDraw) => {
  const res = await $fetch('/api/labs/planned/delete', { method: 'POST', body: { id: plan.id } })
  emit('refresh')
  return res
}, { success: 'Plan deleted', error: 'Delete failed', undo: () => emit('refresh') })

async function confirmDelete(plan: PlannedDraw) {
  if (!confirm(`Delete the draw planned for ${formatDate(plan.date)}?`)) return
  await deletePlan(plan)
}
</script>
