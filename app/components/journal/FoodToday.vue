<template>
  <section
    id="food"
    class="bg-raised border border-line-soft px-4 py-3.5 scroll-mt-28"
  >
    <div class="flex items-baseline gap-3 text-meta">
      <span class="tui-label">Today · food</span>
      <span
        v-if="day.estimated"
        class="ml-auto text-dim whitespace-nowrap"
      >{{ dayEstimated ? '≈ ' : '' }}{{ fmtKcal(day.kcal) }} kcal · {{ fmtMacros(day) }}<span
        v-if="dayEstimated"
        class="text-faint"
      > est.</span><span
        v-if="day.missing.length"
        class="text-faint"
        :title="`${day.missing.length} meal${day.missing.length === 1 ? '' : 's'} without figures — the total is a floor`"
      > +</span></span>
    </div>

    <!-- Day order, one line per slot: the meal and its figures, an inline autocomplete while
         editing, or "+ add" (the clock's meal in accent). Snack slots show only when logged, or
         as a small "+ snack" in their gap; the legacy single Snack only on days that have one. -->
    <div class="mt-2.5 space-y-1.5">
      <div
        v-for="row in slotRows"
        :key="row.slot"
        class="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 items-baseline text-row"
      >
        <span
          class="text-micro uppercase tracking-widest pt-1 whitespace-nowrap"
          :class="row.snack && !row.text && editing !== row.slot ? 'text-ghost' : 'text-muted'"
        >{{ row.snack && !row.text && editing !== row.slot ? '' : row.label }}</span>

        <div
          v-if="editing === row.slot"
          class="min-w-0"
        >
          <div class="flex items-center gap-2 min-w-0">
            <!-- Enter saves and Escape cancels, yielding to the suggestion menu when it has a say
                 (see onDraftKey) — the keys used to need the mouse for ✓ and ✕. -->
            <UInputMenu
              v-model="draft"
              mode="autocomplete"
              :items="historyFor(row.slot)"
              open-on-click
              autofocus
              :placeholder="row.placeholder"
              class="flex-1 min-w-0"
              :ui="{ item: 'text-small' }"
              @keydown.capture="onDraftKey($event, row.slot)"
            />
            <button
              type="button"
              class="tui-btn tui-btn-accent"
              :disabled="saving || (!draft.trim() && !row.text)"
              :aria-label="draft.trim() ? `Save ${row.label.toLowerCase()}` : `Clear ${row.label.toLowerCase()}`"
              @click="saveSlot(row.slot)"
            >
              {{ saving ? '…' : draft.trim() ? '✓' : 'CLEAR' }}
            </button>
            <button
              type="button"
              class="text-meta text-faint hover:text-accent cursor-pointer tap [--tap-l:0.25rem]"
              aria-label="Cancel"
              @click="editing = null"
            >
              ✕
            </button>
          </div>
          <!-- Live, a beat behind the typing: the figures if this is a known meal, or the
               "did you mean …?" that would pair it with one. -->
          <div class="mt-1 min-h-4">
            <JournalMealEstimate
              :text="liveDraft"
              @replace="draft = $event"
            />
          </div>
        </div>

        <div
          v-else-if="row.text"
          class="min-w-0 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5"
        >
          <button
            v-if="!readonly"
            type="button"
            class="text-hi text-left hover:text-accent cursor-pointer tap [--tap-y:0.1875rem]"
            :title="`Edit ${row.label.toLowerCase()}`"
            @click="startEdit(row.slot)"
          >
            {{ row.text }}
          </button>
          <span
            v-else
            class="text-hi"
          >{{ row.text }}</span>
          <!-- A saved meal with no figures may offer "did you mean …?": taking it re-saves the
               slot as that spelling, the one that already has figures. -->
          <JournalMealEstimate
            :text="row.text"
            @replace="pairSlot(row.slot, $event)"
          />
          <!-- A meal kept while offline (audit #44 item 79): shown as logged, marked, and its ✕
               takes it out of the outbox — the slot then reads what it did before. -->
          <template v-if="pendingMeal(today, row.slot)">
            <span
              class="text-meta text-muted whitespace-nowrap"
              title="Kept while offline — sent when you're back online"
              data-meal-pending
            >⏳ pending</span>
            <button
              type="button"
              class="text-meta text-faint hover:text-danger cursor-pointer tap [--tap-y:0.1875rem]"
              title="Discard — it has not been sent"
              :aria-label="`Discard the unsent ${row.fullLabel.toLowerCase()}`"
              data-discard-tap
              @click="discardTap(pendingMeal(today, row.slot)?.id)"
            >
              ✕
            </button>
          </template>
          <!-- A second snack in the same gap, logged as "<text> + …" (figures = the parts' sum). -->
          <button
            v-if="!readonly && row.snack"
            type="button"
            class="text-meta text-ghost hover:text-accent cursor-pointer tap [--tap-y:0.1875rem]"
            :title="`Log another ${row.fullLabel.toLowerCase()} in this slot`"
            @click="startEdit(row.slot, true)"
          >
            + another
          </button>
        </div>

        <!-- Each opener names its slot for assistive tech: six "+ add" buttons read the same otherwise.
             Beside it, the slot's usual meals of the last three weeks (audit #44 item 74,
             shared/utils/repeats.ts): a tap saves that text as it stands in the log — no input,
             no keyboard. A chip is a meal logged at least twice in the window; none, no chips.
             Of the snack rows only the one for this part of the day carries them. -->
        <div
          v-else-if="!readonly"
          class="min-w-0 flex flex-wrap items-baseline gap-x-2.5 gap-y-1"
        >
          <button
            v-if="row.snack"
            type="button"
            class="text-left text-meta text-ghost hover:text-accent cursor-pointer tap [--tap-y:0.1875rem]"
            :aria-label="`Add ${row.fullLabel.toLowerCase()}`"
            @click="startEdit(row.slot)"
          >
            + {{ row.label.toLowerCase() }}
          </button>
          <button
            v-else
            type="button"
            class="text-left cursor-pointer tap [--tap-y:0.1875rem]"
            :class="row.slot === suggestedSlot ? 'text-accent hover:text-accent-hover' : 'text-faint hover:text-accent'"
            :aria-label="`Add ${row.fullLabel.toLowerCase()}`"
            @click="startEdit(row.slot)"
          >
            + add{{ row.slot === suggestedSlot ? ` ${row.label.toLowerCase()}` : '' }}
          </button>
          <button
            v-for="f in favorites[row.slot]"
            :key="f.key"
            type="button"
            class="inline-flex min-w-0 max-w-full px-1.5 py-0.5 border border-line-soft text-meta hover:border-line-accent hover:text-accent cursor-pointer disabled:opacity-50 tap [--tap-y:0.1875rem] [--tap-l:0.3125rem] [--tap-r:0.3125rem]"
            :class="row.snack ? 'text-faint' : 'text-dim'"
            :disabled="saving"
            :title="favoriteTitle(row.fullLabel, f)"
            :aria-label="`Log ${f.text} as ${row.fullLabel.toLowerCase()}`"
            :data-meal-chip="row.slot"
            @click="logFavorite(row.slot, f.text)"
          >
            <span class="truncate min-w-0">{{ f.text }}</span>
          </button>
          <!-- A meal kept while offline (audit #44 item 79): shown as logged, marked, and its ✕
               takes it out of the outbox — the slot then reads what it did before. -->
          <template v-if="pendingMeal(today, row.slot)">
            <span
              class="text-meta text-muted whitespace-nowrap"
              title="Kept while offline — sent when you're back online"
              data-meal-pending
            >⏳ clear pending</span>
            <button
              type="button"
              class="text-meta text-faint hover:text-danger cursor-pointer tap [--tap-y:0.1875rem]"
              title="Discard — it has not been sent"
              :aria-label="`Discard the unsent ${row.fullLabel.toLowerCase()}`"
              data-discard-tap
              @click="discardTap(pendingMeal(today, row.slot)?.id)"
            >
              ✕
            </button>
          </template>
        </div>
        <span
          v-else-if="!row.snack"
          class="text-faint"
        >—</span>
      </div>
    </div>

    <p
      v-if="todaySodas.length"
      class="mt-2 text-meta text-muted"
    >
      + {{ todaySodas.length }} drink{{ todaySodas.length === 1 ? '' : 's' }} ≈ {{ fmtKcal(day.sodaKcal) }} kcal<span
        v-if="day.sodaUnsized"
        class="text-faint"
      > (+{{ day.sodaUnsized }} unsized)</span>
    </p>

    <!-- Sodium, fibre and caffeine for the day (items 70 + 71): sodium and fibre from the meals
         that carry a figure plus the drinks, each a floor ("+") while a meal has none. -->
    <p
      v-if="extrasLine"
      class="mt-1 text-meta text-muted"
      :title="extrasTitle"
      data-extras
    >
      {{ extrasLine }}
    </p>

    <!-- The week: average over the days whose meals are all estimated, against the protein
         target when one is on file. The owner's backfill lives here because this is where the
         gap shows. -->
    <div class="mt-2.5 pt-2.5 border-t border-line-soft flex flex-wrap items-baseline gap-x-3 gap-y-1 text-meta text-muted">
      <span
        v-if="avg.days"
        :title="avgTitle"
      >
        7d avg ≈ <span class="text-hi">{{ fmtKcal(avg.kcal) }}</span> kcal ·
        <span
          class="text-hi"
          :class="proteinTarget && avg.protein_g >= proteinTarget ? 'text-accent' : ''"
        >{{ avg.protein_g }}</span> g protein<template v-if="proteinTarget"> / {{ proteinTarget }} g<span
          v-if="target?.source === 'lean'"
          class="text-faint"
          :title="targetNote"
        > (from lean)</span></template>
        <span class="text-faint">· {{ avg.days }} day{{ avg.days === 1 ? '' : 's' }}{{ avg.estimated ? ' est.' : '' }}</span>
      </span>
      <span
        v-else
        class="text-faint"
      >No fully estimated days in the last week.</span>
      <!-- The owner's two controls stay together at the right edge, so the ▾ is the last thing
           on the row whether or not the backfill button is there (and wraps with it). -->
      <span
        v-if="isOwner"
        class="ml-auto flex items-baseline gap-3"
      >
        <!-- Meals with no figures from any source. The AI pass is explicit and confirmed: it
             spends tokens, and hand-entered label figures are the preferred path. -->
        <button
          v-if="unestimated.length"
          type="button"
          class="text-accent hover:text-accent-hover cursor-pointer disabled:opacity-50"
          :disabled="backfilling"
          :title="`Meals without figures: ${unestimated.slice(0, 8).join(', ')}${unestimated.length > 8 ? ', …' : ''}`"
          @click="backfill"
        >
          {{ backfilling ? `estimating ${done}/${total}…` : `${unestimated.length} meal${unestimated.length === 1 ? '' : 's'} without figures · ESTIMATE WITH AI` }}
        </button>
        <!-- The protein target is set here, where it's compared, the way the water tracker's ▾
             sets its goal and cup — it used to live only on the Vaccines card (Jim, 2026-10-26).
             Owner-only like every profile write; the demo sandbox has no profile to save to. -->
        <button
          type="button"
          class="shrink-0 text-micro text-faint hover:text-accent cursor-pointer tap [--tap-l:0.75rem]"
          :aria-label="targetOpen ? 'Hide the protein target' : 'Set the daily protein target'"
          :aria-expanded="targetOpen"
          @click="targetOpen = !targetOpen"
        >
          {{ targetOpen ? '▴' : '▾' }}
        </button>
      </span>
    </div>

    <div
      v-if="targetOpen && isOwner"
      class="mt-3 pt-3 border-t border-line-soft"
    >
      <div class="flex items-end gap-2.5 flex-wrap">
        <!-- "TARGET", not "PROTEIN TARGET": the long label wrapped at phone width. -->
        <UFormField
          label="TARGET (g / day)"
          class="flex-1 min-w-28"
        >
          <UInput
            v-model.number="targetDraft"
            type="number"
            inputmode="numeric"
            :min="PROTEIN_TARGET.min"
            :max="PROTEIN_TARGET.max"
            step="1"
            :placeholder="leanTarget ? String(leanTarget.grams) : '150'"
            class="w-full"
          />
        </UFormField>
        <!-- Or a rule: grams per pound of DEXA lean mass, so the target follows the body (item 63). -->
        <UFormField
          label="OR g / lb LEAN"
          class="flex-1 min-w-28"
        >
          <UInput
            v-model.number="perLbDraft"
            type="number"
            inputmode="decimal"
            :min="PROTEIN_PER_LB.min"
            :max="PROTEIN_PER_LB.max"
            step="0.1"
            placeholder="0.8"
            class="w-full"
          />
        </UFormField>
        <button
          type="button"
          class="tui-btn"
          :disabled="savingTarget || !targetDirty || !targetValid"
          @click="saveTarget"
        >
          {{ savingTarget ? 'SAVING…' : targetDraft === '' && perLbDraft === '' && proteinTarget ? 'CLEAR TARGET' : 'SAVE TARGET' }}
        </button>
      </div>
      <p class="mt-1 text-micro text-faint">
        The 7-day average above and the home page's PROTEIN row read against it. A fixed target wins; clear it and the g/lb rule takes over, following the latest DEXA scan{{ latestLean ? ` (${Number(latestLean.lean.toFixed(1))} lb lean on ${formatDate(latestLean.date, 'monthDay')}${perLbPreview ? ` → ${perLbPreview} g` : ''})` : ' — none with a lean figure is on file yet' }}. Clear both to turn the comparison off.
      </p>
    </div>
  </section>
</template>

<script setup lang="ts">
// The hub's food card: today's four slots with their figures and the day's total, a one-line
// quick log per slot (so a meal is logged without opening the day form), the week's average
// against the protein target, and — for the owner — one explicit, confirmed AI pass over the
// meals no source has figures for. Nothing here calls the model on its own: a new meal gets its
// figures from the code library, a hand entry on its chip, or that button. Writes go through
// POST /api/journal/meal (one slot, json_set) and are reflected into the shared journal store
// like the soda and water taps.
import {
  MEAL_SLOTS, MEAL_SLOT_LABELS, MEAL_SLOT_PLACEHOLDERS, dayNutrition, fmtEstimate, fmtKcal, fmtMacros, isSnackSlot, knownMeals, lookupEstimate,
  mealHistoryBySlot, nutritionAverage, nutritionIsEstimated, nutritionWindow, resolveMealText, slotForTime, unestimatedMeals, type MealSlot
} from '#shared/utils/nutrition'
import { FAVORITE_MEAL_DAYS, favoritesBySlot, type FavoriteMeal } from '#shared/utils/repeats'
import { PROFILE_FIELDS } from '#shared/utils/profile'
import { discardTap, flushIdle, flushPending, isNoResponse, keepMealTap, newTapId, pendingMeal, restoreTap, takeMealTap } from '~/composables/useQuickLogOutbox'
import { proteinTargetFor, proteinTargetNote } from '#shared/utils/proteinTarget'

const props = withDefaults(defineProps<{
  readonly?: boolean
}>(), { readonly: false })

const toast = useToast()
const route = useRoute()
const router = useRouter()
const { isOwner } = await useAuth()
const { data } = await useJournalEntries()
const { data: profileData, refresh: refreshProfile } = await useProfile()
const { index, estimate } = await useMealEstimates()
// The scans, for the per-lb-lean target rule (item 63); on the SSR payload like the labs list.
const { data: dexaData } = await useDexaEntries()

const today = useToday()
const entries = computed(() => data.value ?? [])
const todayEntry = computed(() => entries.value.find(e => e.date === today.value) ?? null)
const todaySodas = computed(() => todayEntry.value?.sodas ?? [])
const day = computed(() => dayNutrition(todayEntry.value, index.value))
const dayEstimated = computed(() => nutritionIsEstimated(day.value))
// "sodium 2,140 mg+ · fibre 18 g+ · caffeine 150 mg" — whichever the day has anything of.
const extrasLine = computed(() => {
  const d = day.value
  const parts: string[] = []
  if (d.sodium_mg) parts.push(`sodium ${fmtKcal(d.sodium_mg)} mg${d.sodiumMissing ? '+' : ''}`)
  if (d.fiber_g) parts.push(`fibre ${Math.round(d.fiber_g)} g${d.fiberMissing ? '+' : ''}`)
  if (d.caffeine_mg) parts.push(`caffeine ${d.caffeine_mg} mg`)
  return parts.join(' · ')
})
const extrasTitle = computed(() => {
  const d = day.value
  const notes: string[] = []
  if (d.sodiumMissing) notes.push(`${d.sodiumMissing} meal${d.sodiumMissing === 1 ? '' : 's'} without a sodium figure — the total is a floor`)
  if (d.fiberMissing) notes.push(`${d.fiberMissing} without a fibre figure`)
  notes.push('drinks counted from their label figures')
  return notes.join(' · ')
})

// The target: a fixed figure, else g/lb lean × the latest scan (shared/utils/proteinTarget.ts).
const target = computed(() => proteinTargetFor(profileData.value, dexaData.value ?? []))
const proteinTarget = computed(() => target.value?.grams ?? null)
const targetNote = computed(() => (target.value ? `Target ${proteinTargetNote(target.value, target.value.scanDate ? formatDate(target.value.scanDate, 'monthDay') : '')}` : ''))
// Seven days ending yesterday until today's dinner is logged, then ending today — today's running
// total is shown above, it must not also count as a whole day here.
const avg = computed(() => nutritionAverage(entries.value, index.value, today.value, 7))
const avgWindow = computed(() => nutritionWindow(entries.value, today.value, 7))
const avgTitle = computed(() => `Days logged through to dinner with every meal estimated, ${formatDate(avgWindow.value.from, 'monthDay')} – ${avgWindow.value.to === today.value ? 'today' : 'yesterday'}; today joins once dinner is logged`)

// The legacy single Snack appears only on a day that has one; the gap snacks always have a row
// (as "+ snack" when empty).
// The card's label column is 5.5rem wide: "AFTERNOON SNACK" wrapped onto two lines in it, so the
// gap snacks show short names here; accessible names and titles keep the full slot label.
const CARD_LABELS: Partial<Record<MealSlot, string>> = { snack_am: 'AM snack', snack_pm: 'PM snack', snack_eve: 'Eve snack' }

const slotRows = computed(() => MEAL_SLOTS
  .map(slot => ({
    slot,
    label: CARD_LABELS[slot] ?? MEAL_SLOT_LABELS[slot],
    fullLabel: MEAL_SLOT_LABELS[slot],
    snack: isSnackSlot(slot),
    text: todayEntry.value?.food?.[slot]?.trim() ?? '',
    placeholder: MEAL_SLOT_PLACEHOLDERS[slot]
  }))
  .filter(row => row.slot !== 'snack' || row.text || editing.value === 'snack')
)

// The clock's slot, re-read each minute so an open tab moves from "+ add lunch" to dinner.
const clock = ref(localTimeNow())
onMounted(() => {
  const id = setInterval(() => {
    clock.value = localTimeNow()
  }, 60_000)
  onUnmounted(() => clearInterval(id))
})
const suggestedSlot = computed(() => slotForTime(clock.value))

// `/journal?meal=dinner#food` (the home page's "+ add dinner →") lands with that slot's input
// open. Only for write roles. The query is used once and taken out of the URL: left there, a
// reload (or the PWA restoring the page) reopened the slot after it had been logged (audit #44
// item 7).
onMounted(() => {
  const slot = route.query.meal
  if (typeof slot !== 'string') return
  const query = { ...route.query }
  delete query.meal
  void router.replace({ query, hash: route.hash })
  if (!props.readonly && (MEAL_SLOTS as readonly string[]).includes(slot)) startEdit(slot as MealSlot)
})

// Slot-ranked history: what was logged for lunch floats first on the lunch input, and every
// spelling of a meal is one entry (shared/utils/nutrition.ts mealHistory).
const historyBySlot = computed(() => mealHistoryBySlot(entries.value))
function historyFor(slot: MealSlot): string[] {
  return historyBySlot.value[slot]
}

// --- quick log --- (declared before slotRows reads it? No: computeds are lazy, so order is fine.)
const editing = ref<MealSlot | null>(null)
const draft = ref('')

/**
 * Keyboard on the quick-log input (capture phase, so it sees the key before the combobox). Enter
 * saves — unless an autocomplete option is really highlighted, in which case the menu picks it
 * and the next Enter saves. Escape cancels — unless the menu is showing options, in which case
 * it closes first. The gate reads the DOM, not the combobox's flags: it reports itself expanded
 * with an empty list while you type, and keeps `aria-activedescendant` pointing at an option
 * that was typed away, so trusting either swallowed every Enter.
 */
function onDraftKey(e: KeyboardEvent, slot: MealSlot) {
  const input = e.target as HTMLElement | null
  const listbox = document.getElementById(input?.getAttribute('aria-controls') ?? '')
  const options = listbox?.querySelectorAll('[role="option"]').length ?? 0
  const activeId = input?.getAttribute('aria-activedescendant')
  const highlighted = options > 0 && !!activeId && !!document.getElementById(activeId)
  if (e.key === 'Enter') {
    if (highlighted) return
    e.preventDefault()
    e.stopImmediatePropagation()
    void saveSlot(slot)
  }
  else if (e.key === 'Escape') {
    if (options > 0) return
    e.stopImmediatePropagation()
    editing.value = null
  }
}
const saving = ref(false)
// The chip under the input follows the draft a beat behind, so it doesn't flicker per keystroke.
const liveDraft = refDebounced(draft, 350)
const known = computed(() => knownMeals(entries.value, index.value))

// The draft is seeded from the slot's saved text, and the list that holds that text can be behind
// the server: a visit served from the cached list is revalidated in the background, and a first
// load that failed leaves no list at all. An input opened then — the `?meal=` landing, or a tap —
// was seeded from nothing over a slot that was in fact logged (from the phone, the Shortcut), and
// Enter on an empty draft clears the slot (audit #44 item 7). Two guards: an open draft nobody
// has typed in follows the saved text when it changes under it, and an empty draft over a slot
// the card knows no text for saves nothing (saveSlot) — there is nothing there to clear.
let seed: { text: string, draft: string, another: boolean } | null = null
const seedDraft = (text: string, another: boolean) => (another && text.trim() ? `${text.trim()} + ` : text)

/** Opens the slot's input; `another` seeds it with the saved text plus " + " for a second item. */
function startEdit(slot: MealSlot, another = false) {
  // Not while a save is in flight: switching slots mid-save let the finishing save close the new
  // edit under the cursor (audit #42 item 38).
  if (saving.value) return
  const text = todayEntry.value?.food?.[slot] ?? ''
  draft.value = seedDraft(text, another)
  seed = { text, draft: draft.value, another }
  editing.value = slot
}
// The open slot's saved text changed (a refresh brought a meal logged from another device or the
// Shortcut): an untouched draft is re-seeded from it; one that has been typed in is left alone.
watch(() => (editing.value ? todayEntry.value?.food?.[editing.value] ?? '' : null), (saved) => {
  if (saved == null || !seed || saved === seed.text) return
  const untouched = draft.value === seed.draft
  seed = { ...seed, text: saved }
  if (!untouched) return
  draft.value = seedDraft(saved, seed.another)
  seed.draft = draft.value
})

// The shared local mirror (app/utils/journalPatch.ts), same as the soda and water widgets.
function applyFoodLocally(date: string, food: Partial<Record<MealSlot, string>>) {
  patchJournalDay(data, date, { food })
}

/** Saves the typed draft. A spelling of a meal that already has figures is saved AS that meal
 * (same key, or a strong match), and said so — the log converges on one spelling instead of
 * growing variants. */
async function saveSlot(slot: MealSlot) {
  // Enter on an empty draft is the CLEAR button's write. With no saved text on the card the
  // button is disabled, and so is the key: an empty save could only clear a meal the card has
  // not been told about yet.
  if (!draft.value.trim() && !todayEntry.value?.food?.[slot]?.trim()) return
  const resolved = resolveMealText(draft.value, known.value)
  await writeSlot(slot, resolved.text, resolved.changed)
}

// --- the slot's usual meals, one tap each (item 74) ---
// The clock picks the one snack row that carries chips (the morning's, afternoon's or evening's).
const favorites = computed(() => favoritesBySlot(entries.value, today.value, clock.value))
/** "Log as lunch: chicken rice bowl — 4× in the last 21 days · ≈ 610 kcal · 45P 62C 18F". */
function favoriteTitle(slotLabel: string, f: FavoriteMeal): string {
  const figures = lookupEstimate(index.value, f.text)
  return `Log as ${slotLabel.toLowerCase()}: ${f.text} — ${f.count}× in the last ${FAVORITE_MEAL_DAYS} days${figures ? ` · ${fmtEstimate(figures)}` : ''}`
}
/** A chip's tap: the slot is saved as that text. Not over a meal the card has since been told of. */
async function logFavorite(slot: MealSlot, text: string) {
  if (todayEntry.value?.food?.[slot]?.trim()) return
  await writeSlot(slot, text, false)
}

/** A saved row's "did you mean …?" taken: the slot is re-saved as that spelling. */
async function pairSlot(slot: MealSlot, text: string) {
  await writeSlot(slot, text, true)
}

/**
 * The one write for today's slot, mirrored locally; `matched` says the text was swapped for a meal that has figures.
 *
 * With no network the write is kept in the outbox (audit #44 item 79) and the slot shows it,
 * marked pending, until it is sent. A slot has at most one queued write, the newest: the one
 * already queued for it is taken out BEFORE this write is sent — after any replay in flight has
 * finished — so an older text can never land after this one. It is gone for good when this write
 * lands, replaced when this one is queued in its turn, and put back if the server refuses this one.
 */
async function writeSlot(slot: MealSlot, text: string, matched: boolean) {
  if (saving.value) return
  saving.value = true
  const date = today.value
  // What the server is known to hold for the slot: under a queued write, what that one replaced.
  const shown = todayEntry.value?.food?.[slot] ?? ''
  await flushIdle()
  const held = takeMealTap(date, slot)
  try {
    const { food } = await $fetch<{ food: Partial<Record<MealSlot, string>> }>('/api/journal/meal', {
      method: 'POST',
      body: { date, slot, text }
    })
    applyFoodLocally(date, food)
    // The server is answering: send whatever the outbox is still holding.
    flushPending()
    // Only this slot's own input closes: a chip tapped on another row leaves a draft being typed.
    if (editing.value === slot) editing.value = null
    if (matched) {
      toast.add({ title: `Saved as "${text}"`, description: 'Matched a meal that already has figures. Edit the slot if that was wrong.', color: 'info', icon: 'i-lucide-link' })
    }
    // The shell's streak / logged figures count food (shared/utils/journalLog.ts). A meal with
    // no figures shows "enter macros → · estimate with AI →" on its chip — nothing automatic.
    await refreshNuxtData('overview')
  }
  catch (err) {
    // No answer at all (offline): keep the write and show it as logged, pending.
    const label = MEAL_SLOT_LABELS[slot].toLowerCase()
    if (isNoResponse(err) && keepMealTap({ id: newTapId(), kind: 'meal', date, slot, text, was: held ? held.was : shown }, toast, label)) {
      // Re-reads the day through the overlay, which now carries the queued text.
      patchJournalDay(data, date, {})
      if (editing.value === slot) editing.value = null
      return
    }
    if (held) {
      restoreTap(held)
      patchJournalDay(data, date, {})
    }
    toast.add({ title: 'Failed to log the meal', description: extractErrorMessage(err, 'Unknown error'), color: 'error' })
  }
  finally {
    saving.value = false
  }
}

// --- protein target (owner) ---
// The profile row the average is compared against, edited from the ▾ beside it. Bounds come from
// the field definition so the input refuses what the server would. The draft follows the saved
// value until edited, as the water settings do, so a refresh elsewhere doesn't wipe typing.
// Two profile rows: the fixed grams and the g/lb-lean rule (item 63). Each draft follows its
// stored value until edited; one SAVE writes whichever changed.
const PROTEIN_TARGET = PROFILE_FIELDS.find(f => f.key === 'protein_target_g')!
const PROTEIN_PER_LB = PROFILE_FIELDS.find(f => f.key === 'protein_per_lb_lean')!
const stored = (key: string): number | '' => {
  const n = Number(profileData.value?.[key] ?? '')
  return profileData.value?.[key] && Number.isFinite(n) && n > 0 ? n : ''
}
const targetOpen = ref(false)
const targetDraft = ref<number | ''>(stored(PROTEIN_TARGET.key))
const perLbDraft = ref<number | ''>(stored(PROTEIN_PER_LB.key))
// When the profile refetches, a draft still sitting on the value it was seeded from follows the
// new one; a draft the owner has typed in stays. Compared against the value LAST seen, not the
// current one — against the current one a fresh value always looked like an edit.
const seen = { target: targetDraft.value, perLb: perLbDraft.value }
watch(profileData, () => {
  const next = { target: stored(PROTEIN_TARGET.key), perLb: stored(PROTEIN_PER_LB.key) }
  if (targetDraft.value === seen.target) targetDraft.value = next.target
  if (perLbDraft.value === seen.perLb) perLbDraft.value = next.perLb
  Object.assign(seen, next)
})
const targetDirty = computed(() => targetDraft.value !== stored(PROTEIN_TARGET.key) || perLbDraft.value !== stored(PROTEIN_PER_LB.key))
// '' is valid as a clear; a number must sit within its field's bounds.
const within = (v: number | '', f: typeof PROTEIN_TARGET) => v === '' || (typeof v === 'number' && v >= (f.min ?? 1) && v <= (f.max ?? Infinity))
const targetValid = computed(() => within(targetDraft.value, PROTEIN_TARGET) && within(perLbDraft.value, PROTEIN_PER_LB))
const savingTarget = ref(false)
// What the rule would give, for the help line and the fixed input's placeholder.
const latestLean = computed(() => {
  const s = [...(dexaData.value ?? [])].filter(x => x.total?.lean_mass_lbs).sort((a, b) => a.date.localeCompare(b.date)).at(-1)
  return s ? { date: s.date, lean: s.total.lean_mass_lbs! } : null
})
const leanTarget = computed(() => proteinTargetFor({ protein_per_lb_lean: String(perLbDraft.value || profileData.value?.protein_per_lb_lean || '') }, dexaData.value ?? []))
const perLbPreview = computed(() => (typeof perLbDraft.value === 'number' && latestLean.value ? Math.round(perLbDraft.value * latestLean.value.lean) : null))

async function saveTarget() {
  if (!targetDirty.value || !targetValid.value) return
  savingTarget.value = true
  const writes = [[PROTEIN_TARGET, targetDraft.value], [PROTEIN_PER_LB, perLbDraft.value]] as const
  const cleared = targetDraft.value === '' && perLbDraft.value === ''
  try {
    for (const [field, draft] of writes) {
      if (draft === stored(field.key)) continue
      await $fetch('/api/journal/profile', { method: 'POST', body: { key: field.key, value: draft === '' ? '' : String(draft) } })
    }
    await refreshProfile()
    targetOpen.value = false
    const title = cleared
      ? 'Protein target cleared'
      : targetDraft.value !== ''
        ? `Protein target set to ${targetDraft.value} g`
        : `Protein target: ${perLbDraft.value} g per lb lean${leanTarget.value ? ` → ${leanTarget.value.grams} g today` : ' (no DEXA lean on file yet)'}`
    toast.add({ title, color: 'success', icon: 'i-lucide-check' })
  }
  catch (err) {
    toast.add({ title: 'Could not save the protein target', description: extractErrorMessage(err, 'Unknown error'), color: 'error' })
  }
  finally {
    savingTarget.value = false
  }
}

// --- backfill (owner) ---
// Every distinct meal in the history with no estimate, in batches the endpoint accepts. Each
// batch is cached as it lands, so a failure part-way keeps what was done.
//
// A batch is one model call whose length grows with its size (50 items ran 78 s on 2026-10-23),
// so half-size batches finish sooner and the counter moves more often; two in flight roughly
// halve the wall clock without crowding the output-token rate limit. The endpoint takes up to 50.
const BATCH_SIZE = 25
const IN_FLIGHT = 2
const unestimated = computed(() => unestimatedMeals(entries.value, index.value))
const backfilling = ref(false)
const done = ref(0)
const total = ref(0)

async function backfill() {
  const texts = unestimated.value
  if (!texts.length || backfilling.value) return
  if (!window.confirm(
    `Send ${texts.length} meal name${texts.length === 1 ? '' : 's'} to Claude for calorie and macro estimates? `
    + 'Meals in the library or entered by hand are skipped. The estimates are cached, marked "est.", and cost a few cents.'
  )) return
  backfilling.value = true
  done.value = 0
  total.value = texts.length
  try {
    // Texts the model's answer could not be pinned to stay without figures (never a neighbour's
    // numbers); they are named so a second press can pick them up.
    const unmatched: string[] = []
    const batches: string[][] = []
    for (let i = 0; i < texts.length; i += BATCH_SIZE) batches.push(texts.slice(i, i + BATCH_SIZE))
    // Workers pull from one queue; the first failure stops the pulling (the other worker's
    // in-flight batch still lands and is kept) and is rethrown once both have settled, so the
    // error toast's count is what was actually saved.
    let next = 0
    let failure: { err: unknown } | null = null
    const worker = async () => {
      while (!failure && next < batches.length) {
        const batch = batches[next++]!
        try {
          unmatched.push(...await estimate(batch))
        }
        catch (err) {
          failure = { err }
          return
        }
        done.value += batch.length
      }
    }
    await Promise.all(Array.from({ length: Math.min(IN_FLIGHT, batches.length) }, worker))
    if (failure) throw (failure as { err: unknown }).err
    const got = total.value - unmatched.length
    if (unmatched.length) {
      toast.add({
        title: `Estimated ${got} of ${total.value} meal${total.value === 1 ? '' : 's'}`,
        description: `No figures came back for: ${unmatched.slice(0, 5).join(', ')}${unmatched.length > 5 ? ', …' : ''}. Press ESTIMATE again to retry them.`,
        color: 'warning'
      })
    }
    else {
      toast.add({ title: `Estimated ${got} meal${got === 1 ? '' : 's'}`, color: 'success', icon: 'i-lucide-check' })
    }
  }
  catch (err) {
    toast.add({
      title: `Estimating stopped after ${done.value} of ${total.value}`,
      description: `${extractErrorMessage(err, 'Unknown error')} What was estimated is kept — press ESTIMATE again for the rest.`,
      color: 'error'
    })
  }
  finally {
    backfilling.value = false
  }
}
</script>
