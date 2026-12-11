<template>
  <div
    class="bg-raised border border-line-soft"
    :class="compact ? 'px-3.5 py-2.5' : 'px-3.5 py-3'"
  >
    <!-- Compact: the hub's one-row widget — big count, 30d strip, quick-add. -->
    <div
      v-if="compact"
      class="flex items-center gap-4"
    >
      <div class="shrink-0">
        <p class="tui-label">
          Soda
        </p>
        <p class="leading-none mt-0.5">
          <span
            class="num-display text-head"
            :class="sodaCount ? 'text-warn' : 'text-accent'"
          >{{ sodaCount }}</span><span class="text-micro text-muted"> today</span>
        </p>
      </div>

      <!-- The strip keeps a floor and the quick-add label truncates: that label ("+ COKE ZERO
           20oz bottle") is the one thing in this row that can't wrap, and as a shrink-0 item it
           took the strip's width first on a phone, then — at the larger SIZE steps — the card
           past the viewport's edge, since the grid this sits in sizes its track to min-content. -->
      <div class="flex-1 min-w-16 flex items-end gap-0.5 h-6.5">
        <div
          v-for="day in days"
          :key="day.date"
          class="flex-1 bg-soda"
          :class="day.count ? '' : 'opacity-40'"
          :style="{ height: `${day.height}%` }"
          :title="day.title"
        />
      </div>

      <button
        v-if="!readonly"
        type="button"
        class="tui-btn tui-btn-accent min-w-0"
        :disabled="adding || !listLoaded"
        :title="`+ ${quickAddLabel}`"
        data-soda-quick-add
        @click="quickAdd()"
      >
        <span class="truncate min-w-0">{{ addingPlain ? 'LOGGING…' : `+ ${quickAddLabel}` }}</span>
      </button>
      <button
        v-if="!readonly"
        type="button"
        class="shrink-0 text-micro text-faint hover:text-accent cursor-pointer tap [--tap-l:1rem]"
        :aria-label="customOpen ? 'Hide custom soda form' : 'Log a different drink'"
        @click="customOpen = !customOpen"
      >
        {{ customOpen ? '▴' : '▾' }}
      </button>
    </div>

    <template v-else>
      <TuiHeader
        label="SODA · 30D"
        :dashes="6"
      >
        <span
          v-if="!readonly"
          class="flex items-baseline gap-2.5 text-meta"
        >
          <button
            type="button"
            class="text-accent hover:text-accent-hover cursor-pointer disabled:opacity-50"
            :disabled="adding || !listLoaded"
            data-soda-quick-add
            @click="quickAdd()"
          >{{ addingPlain ? 'logging…' : `+ ${quickAddLabel}` }}</button>
          <span class="text-faint">·</span>
          <button
            type="button"
            class="text-accent hover:text-accent-hover cursor-pointer"
            @click="customOpen = !customOpen"
          >{{ customOpen ? 'custom ▴' : 'custom ▾' }}</button>
        </span>
      </TuiHeader>

      <!-- 30-day strip: one bar per day, zero-days kept as stubs so the timeline reads evenly.
           Hand-drawn rather than a BarChart because at 38px tall the axes are pure noise. -->
      <div class="flex items-end gap-0.5 h-9.5 mt-2.5">
        <div
          v-for="day in days"
          :key="day.date"
          class="flex-1 bg-soda"
          :class="day.count ? '' : 'opacity-40'"
          :style="{ height: `${day.height}%` }"
          :title="day.title"
        />
      </div>

      <div class="flex items-baseline justify-between gap-3 mt-1.5 text-label">
        <span class="text-muted">{{ startLabel }}</span>
        <span class="text-muted">
          <span :class="sodaCount ? 'text-warn' : 'text-accent'">{{ sodaCount }} today</span>{{ weekSummary }}<span :class="trendClass">{{ trendArrow }}</span>
        </span>
      </div>
    </template>

    <!-- The other drinks of the last two weeks, one tap each (audit #44 item 74): ranked by what
         is usually logged around this time of day, the quick-add's own drink left out — it has
         its button. A chip says what its tap writes: the drink and its container. -->
    <div
      v-if="!readonly && recent.length"
      class="flex flex-wrap gap-2"
      :class="compact ? 'mt-2.5' : 'mt-3'"
      data-recent-drinks
    >
      <button
        v-for="d in recent"
        :key="d.key"
        type="button"
        class="tui-btn min-w-0 max-w-full px-2.5 py-1.5 [--tap-l:4px] [--tap-r:4px] [--tap-y:4px]"
        :disabled="adding"
        :title="recentDrinkTitle(d)"
        :data-recent-drink="d.key"
        @click="logDrink(d.drink, d.size)"
      >
        <span class="truncate min-w-0">{{ addingKey === d.key ? 'LOGGING…' : `+ ${quickAddLabelOf(d)}` }}</span>
      </button>
    </div>

    <div
      v-if="customOpen && !readonly"
      class="mt-3 pt-3 border-t border-line-soft grid grid-cols-2 gap-2.5"
    >
      <UFormField
        label="DRINK"
      >
        <UInputMenu
          v-model="customDrink"
          mode="autocomplete"
          :items="DRINK_NAMES"
          open-on-click
          placeholder="Dr Pepper"
          class="w-full"
          :ui="{ item: 'text-small' }"
        />
      </UFormField>
      <UFormField
        label="SIZE"
      >
        <UInputMenu
          v-model="customSize"
          mode="autocomplete"
          :items="SODA_SIZES"
          open-on-click
          placeholder="12oz can"
          class="w-full"
          :ui="{ item: 'text-small' }"
        />
      </UFormField>
      <!-- What the name typed above will be read as, before it is logged (item 78): which
           meter it lands on, and whose figures it gets. A name the table does not hold is a
           soda with a typical soda's caffeine unless its words say otherwise — said here, where
           it can still be renamed or given its label. -->
      <div
        v-if="customReading"
        class="col-span-2 text-meta text-muted space-y-1"
        data-drink-reading
      >
        <p>
          counts as <span
            class="text-hi"
            data-drink-counts-as
          >{{ customReading.counting.noun }}</span><template v-if="!customReading.counting.soda">
            — not a soda{{ customReading.counting.water ? '; its ounces count toward water' : ', not water' }}
          </template>
        </p>
        <!-- The label form for whatever drink is named here, logged today or not: the way in to
             a drink's figures without having to log one first. -->
        <button
          type="button"
          class="hover:text-accent cursor-pointer text-left"
          :class="customReading.source === 'typical' ? 'text-warn' : ''"
          :title="customReading.title"
          data-drink-label-custom
          :data-drink-source="customReading.source"
          @click="openLabel({ drink: customDrink, size: customSize || null })"
        >
          {{ customReading.figures }}<span
            class="mx-1.5"
            :class="customReading.source === 'typical' ? '' : 'text-faint'"
            aria-hidden="true"
          >{{ customReading.mark }}</span>{{ customReading.from }}
        </button>
      </div>
      <div class="col-span-2">
        <button
          type="button"
          class="tui-btn tui-btn-accent"
          :disabled="adding || !listLoaded"
          @click="quickAdd(true)"
        >
          {{ addingPlain ? 'LOGGING…' : '+ LOG THIS' }}
        </button>
      </div>

      <!-- Every label on file (item 78). A label was reachable only from a logged row of its
           drink, or by typing the drink's exact name above — one entered for a drink not had
           since could not be found, checked or taken back. -->
      <div
        v-if="savedLabels.length"
        class="col-span-2 pt-2.5 border-t border-line-soft"
        data-drink-labels
      >
        <p class="tui-label mb-1">
          Your labels · {{ savedLabels.length }}
        </p>
        <button
          v-for="(l, i) in savedLabels"
          :key="l.key"
          type="button"
          class="w-full flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-1.5 py-1 text-small text-left cursor-pointer hover:text-accent"
          :class="i % 2 ? 'bg-inset' : ''"
          :title="`Open the label for ${l.name}`"
          :data-drink-label-row="l.key"
          @click="openLabel({ drink: l.name, size: null })"
        >
          <span class="text-hi">{{ l.name }}</span>
          <span class="text-meta text-muted">{{ l.figures }}</span>
          <span class="ml-auto text-meta text-faint whitespace-nowrap">{{ l.saved }} ✎</span>
        </button>
      </div>
    </div>

    <!-- Caffeine from the day's drinks (item 70): the total, when the last of it was, and how
         much landed after 14:00 — the part that costs sleep. -->
    <p
      v-if="caffeine"
      class="mt-2 text-meta text-muted"
      data-caffeine
    >
      caffeine <span class="text-hi">{{ caffeine.mg }}</span> mg · last {{ caffeine.last }}<span
        v-if="caffeine.late"
        class="text-warn"
      > · {{ caffeine.late }} mg after {{ LATE_CAFFEINE_HOUR }}:00</span>
    </p>

    <div
      v-if="todaySodas.length"
      class="mt-3 pt-2.5 border-t border-line-soft"
    >
      <div
        v-for="(s, i) in todaySodas"
        :key="i"
        class="flex items-baseline gap-3 px-1.5 py-1 text-small"
        :class="i % 2 ? 'bg-inset' : ''"
      >
        <span class="text-faint shrink-0">{{ s.time }}</span>
        <span class="text-hi truncate">{{ sodaLabel(s) }}</span>
        <!-- Not a soda (a sports drink, a coffee): logged here, kept off the soda count. -->
        <span
          v-if="!isSodaEntry(s)"
          class="shrink-0 text-nano leading-none px-1 py-0.5 border border-line-soft text-dim uppercase tracking-[0.08em]"
          :title="hydrates(s.drink) ? 'Not counted as a soda; its ounces count toward the water goal' : 'Not counted as a soda'"
        >{{ DRINK_KIND_LABELS[drinkInfo(s.drink).kind] }}</span>
        <span class="ml-auto shrink-0 flex items-baseline gap-3 tap-actions">
          <!-- The drink's calories and whose figures they are (JournalDrinkChip): the chip opens
               the label form, where the can's figures are typed or scanned. -->
          <JournalDrinkChip
            :drink="s.drink"
            :size="s.size"
            :readonly="readonly"
            @open="openLabel(s)"
          />
          <!-- The same drink once more, now (item 74): the second can is a tap on the first. -->
          <button
            v-if="!readonly && s.drink?.trim()"
            type="button"
            class="text-meta text-muted hover:text-accent cursor-pointer disabled:opacity-50"
            :disabled="adding || !listLoaded"
            :title="`Log another ${sodaLabel(s)} now`"
            :aria-label="`Log another ${sodaLabel(s)} now`"
            data-drink-again
            @click="logDrink(s.drink, s.size)"
          >
            again
          </button>
          <!-- A tap the outbox is still sending has no server index to remove by; it is marked
               instead, and its ✕ takes it out of the outbox (the ordinary one comes back once
               it lands). -->
          <template v-if="isPendingId(s.id)">
            <span
              class="text-meta text-muted"
              title="Kept while offline — sent when you're back online"
            >⏳ pending</span>
            <button
              type="button"
              class="text-meta text-faint hover:text-danger cursor-pointer"
              title="Discard — it has not been sent"
              :aria-label="`Discard the unsent ${s.time} ${s.drink || 'soda'}`"
              data-discard-tap
              @click="discardTap(s.id)"
            >
              ✕
            </button>
          </template>
          <button
            v-else-if="!readonly"
            type="button"
            class="text-meta text-faint hover:text-danger cursor-pointer disabled:opacity-50"
            :disabled="removingIndex !== null"
            @click="remove(i)"
          >
            {{ removingIndex === i ? '⋯' : '✕' }}
          </button>
        </span>
      </div>
    </div>

    <JournalDrinkLabelForm
      v-if="!readonly && labelFor"
      v-model:open="labelOpen"
      :drink="labelFor.drink"
      :size="labelFor.size"
    />
  </div>
</template>

<script setup lang="ts">
// Soda tracker (a habit nudge, not a vital): quick-add of the last-logged drink, a custom form,
// today's list, and a 30-day bar. Extracted from the journal page, which carried all of this
// inline. Writes go through /api/journal/soda and are reflected into the shared journal store.
import { SODA_SIZES } from '~/data/journal'
import type { SodaEntry } from '~/data/journal'
import { DRINK_GROUPS, DRINK_KIND_LABELS, LATE_CAFFEINE_HOUR, drinkChip, drinkCounting, drinkFigures, drinkInfo, drinkSourceText, drinkTotals, hydrates, indexDrinkLabels, isSodaEntry, lateCaffeineMg, sodasOnly } from '#shared/utils/drinks'
import { fmtOzValue } from '#shared/utils/water'
import { lastSoda as lastSodaOf, quickAddLabel as quickAddLabelOf } from '#shared/utils/soda'
import { recentDrinkTitle, recentDrinks, repeatDrinkKey } from '#shared/utils/repeats'
import { discardTap, flushPending, isNoResponse, isPendingId, keepTap, newTapId } from '~/composables/useQuickLogOutbox'

withDefaults(defineProps<{
  readonly?: boolean
  /** One-row overview widget: count + 30d strip + quick-add, per the hub mock. */
  compact?: boolean
}>(), { readonly: false, compact: false })

const toast = useToast()
const { data } = await useJournalEntries()
const entries = computed(() => data.value ?? [])
// With no journal list (it is fetched by the browser after mount, and a first load can fail)
// this widget knows neither the last soda nor today's list. A tap then logged a soda with no
// name and no size — which then WAS the last soda, so every tap after it was nameless too — and
// its answer had no list to be mirrored into (audit #44 item 7). The buttons wait for the list.
const listLoaded = computed(() => data.value != null)

// Home-timezone date/time (shared/utils/time.ts), not the runtime's clock zone: a late-night
// tap logs against the Chicago calendar day whether the phone is travelling or the SSR pass is
// running in a UTC Worker, and the 30-day strip's boundaries match between the two. `today` is
// the REACTIVE ref: after midnight the list, the strip and ✕ all move to the new day together —
// a computed reading localToday() never re-ran, so at 7am the list still showed yesterday's
// sodas while remove() posted today's date, deleting against the wrong day.
const today = useToday()
function localDateStr() {
  return today.value
}
function localTimeStr() {
  return localTimeNow()
}
/** The local date `delta` days from today (negative = past). */
function daysFromToday(delta: number) {
  return shiftDays(today.value, delta)
}

// The day's whole drink list (the rows below); the count and the strip are its sodas alone.
const todaySodas = computed<SodaEntry[]>(() =>
  entries.value.find(e => e.date === today.value)?.sodas ?? []
)
const sodaCount = computed(() => sodasOnly(todaySodas.value).length)
// Every catalogued drink, sodas first — the custom form logs a Gatorade or a coffee here too.
const DRINK_NAMES = DRINK_GROUPS.flatMap(g => g.names)
// The owner's own label figures (drink_labels): read in place of the built-in table.
const { data: labelRows } = useDrinkLabels()
const labels = computed(() => indexDrinkLabels(labelRows.value))
const caffeine = computed(() => {
  const t = drinkTotals(todaySodas.value, labels.value)
  return t.caffeine_mg > 0 && t.lastCaffeine ? { mg: t.caffeine_mg, last: t.lastCaffeine, late: lateCaffeineMg(todaySodas.value, labels.value) } : null
})

// The label form, for the row that was tapped.
const labelFor = ref<{ drink: string, size: string | null } | null>(null)
const labelOpen = ref(false)
function openLabel(s: { drink?: string | null, size?: string | null }) {
  if (!s.drink?.trim()) return
  labelFor.value = { drink: s.drink.trim(), size: s.size ?? null }
  labelOpen.value = true
}

// The last drink and the quick-add's label come from shared/utils/soda.ts — the home page's
// + SODA button reads the same two, so they can't disagree.
const lastSoda = computed(() => lastSodaOf(entries.value))
const lastDrink = computed(() => lastSoda.value?.drink ?? '')
const lastSize = computed(() => lastSoda.value?.size ?? '')

/** Header action label — the drink the quick-add will actually log, e.g. "DR PEPPER 12oz". */
const quickAddLabel = computed(() => quickAddLabelOf(lastSoda.value))

function sodaLabel(s: SodaEntry) {
  const drink = s.drink || 'Soda'
  return s.size ? `${drink} · ${s.size}` : drink
}

const customOpen = ref(false)
const customDrink = ref('')
const customSize = ref('')
// What the custom form's drink will be read as (shared/utils/drinks.ts): the meter it counts on,
// its figures at the size chosen, and whose figures those are — which is also the way in to its
// label. Null until a name is typed.
const customReading = computed(() => {
  const chip = drinkChip(customDrink.value, customSize.value, labels.value)
  if (!chip) return null
  const f = drinkFigures(customDrink.value, customSize.value, labels.value)
  const per = f ? null : drinkFigures(customDrink.value, '12oz', labels.value)
  const shown = f ?? per
  const approx = chip.source === 'label' ? '' : '≈ '
  return {
    counting: drinkCounting(customDrink.value),
    source: chip.source,
    mark: chip.mark,
    // At the size chosen; per 12 oz until one with a volume is.
    figures: shown ? `${approx}${shown.kcal} kcal · ${shown.caffeine_mg} mg caffeine${f ? '' : ' per 12 oz'}` : '',
    from: chip.source === 'label'
      ? 'your label — open to change it'
      : chip.source === 'table'
        ? 'built-in table — enter the can\'s own →'
        : `${drinkSourceText(customDrink.value, labels.value)} — enter the can's own →`,
    title: chip.title
  }
})

// Every label on file, by name, as one line each.
const savedLabels = computed(() => [...(labelRows.value ?? [])].sort((a, b) => a.name.localeCompare(b.name)).map(l => ({
  key: l.key,
  name: l.name,
  figures: `${fmtOzValue(l.serving_oz)} fl oz · ${l.kcal} kcal · ${l.sugar_g} g sugar · ${l.sodium_mg} mg sodium · ${l.caffeine_mg} mg caffeine`,
  saved: l.updated_at ? formatDate(l.updated_at.slice(0, 10), 'monthDay') : ''
})))
const adding = ref(false)
/** The drink whose chip or "again" is in flight (repeatDrinkKey); null for the quick-add and the custom form. */
const addingKey = ref<string | null>(null)
const addingPlain = computed(() => adding.value && addingKey.value == null)

// The recent-drink chips (shared/utils/repeats.ts), ranked for the time of day — re-read each
// minute so a tab left open since the morning offers the evening's drinks in the evening.
const clock = ref(localTimeNow())
if (import.meta.client) useIntervalFn(() => (clock.value = localTimeNow()), 60_000)
const recent = computed(() => recentDrinks(entries.value, { date: today.value, time: clock.value, exclude: lastSoda.value }))

// Reassigns `data.value` (rather than mutating an entry in place) so the update is guaranteed to
// be picked up by `useAsyncData`'s reactivity regardless of its `deep` option.
function applySodasLocally(date: string, sodas: SodaEntry[]) {
  patchJournalDay(data, date, { sodas })
}

/** The header's quick-add (the last soda again) or the custom form's "+ LOG THIS". */
async function quickAdd(useCustom = false) {
  const logged = await logDrink(useCustom ? customDrink.value : lastDrink.value, useCustom ? customSize.value : lastSize.value, false)
  if (!useCustom || !logged) return
  if (logged === 'sent') {
    customDrink.value = ''
    customSize.value = ''
  }
  customOpen.value = false
}

/**
 * The one write: a drink logged today, now. `named` marks a tap that names its drink — a chip or
 * a row's "again" — so that control, not the quick-add, shows it is in flight. Answers 'sent',
 * 'kept' (offline, held in the outbox and shown as pending) or null when nothing was logged.
 */
async function logDrink(drinkIn: string | null | undefined, sizeIn: string | null | undefined, named = true): Promise<'sent' | 'kept' | null> {
  if (adding.value || !listLoaded.value) return null
  adding.value = true
  const date = localDateStr()
  const time = localTimeStr()
  const drink = drinkIn || undefined
  const size = sizeIn || undefined
  if (named) addingKey.value = repeatDrinkKey(drink, size)
  // The tap's own id rides with it (and in the outbox): the server skips a replay it already holds.
  const id = newTapId()
  try {
    const { sodas } = await $fetch<{ sodas: SodaEntry[] }>('/api/journal/soda', {
      method: 'POST',
      body: { date, time, drink, size, id }
    })
    applySodasLocally(date, sodas)
    // The server is answering: send whatever the outbox is still holding.
    flushPending()
    // The status line's "soda N today" reads the scalar shell summary, not this list.
    await refreshNuxtData('overview')
    return 'sent'
  }
  catch (err) {
    // No answer at all (offline): keep the tap and show it as logged, pending (useQuickLogOutbox).
    const kept = isNoResponse(err) ? keepTap({ id, kind: 'soda', date, time, drink, size }, toast) : null
    if (kept) {
      applySodasLocally(date, [...(entries.value.find(e => e.date === date)?.sodas ?? []), kept as SodaEntry])
      return 'kept'
    }
    toast.add({ title: 'Failed to log the drink', description: extractErrorMessage(err, 'Unknown error'), color: 'error' })
    return null
  }
  finally {
    adding.value = false
    addingKey.value = null
  }
}

const removingIndex = ref<number | null>(null)

async function remove(index: number) {
  if (removingIndex.value !== null) return
  removingIndex.value = index
  const date = localDateStr()
  // The entry on screen goes with its index: if another device changed the list since, the
  // server removes nothing and hands back the current list instead of taking another drink.
  const seen = todaySodas.value[index]
  try {
    const { sodas, removed } = await $fetch<{ sodas: SodaEntry[], removed: boolean }>('/api/journal/soda', {
      method: 'DELETE',
      query: { date, index, time: seen?.time ?? '', drink: seen?.drink ?? '', size: seen?.size ?? '' }
    })
    applySodasLocally(date, sodas)
    if (!removed) toast.add({ title: 'The list had changed', description: 'Another device changed today\'s sodas — nothing was removed. Here is the current list.', color: 'warning' })
    await refreshNuxtData('overview')
  }
  catch (err) {
    const msg = extractErrorMessage(err, 'Unknown error')
    toast.add({ title: 'Failed to remove', description: msg, color: 'error' })
  }
  finally {
    removingIndex.value = null
  }
}

const WINDOW_DAYS = 30
/** Zero-soda days keep a visible stub so the 30-day timeline reads evenly. */
const BAR_MIN_PCT = 6

/** Per-day counts across the trailing 30-day window, scaled to the 38px strip. */
const days = computed(() => {
  const counts = new Map<string, number>()
  for (const e of entries.value) {
    const n = sodasOnly(e.sodas).length
    if (n) counts.set(e.date, n)
  }
  const series = trailingDays(today.value, WINDOW_DAYS).map(date => ({ date, count: counts.get(date) ?? 0 }))
  const max = Math.max(1, ...series.map(d => d.count))
  // Percentages rather than px so the same bars fit the tall panel and the short hub widget.
  return series.map(d => ({
    ...d,
    height: d.count ? Math.max(BAR_MIN_PCT, Math.round((d.count / max) * 100)) : BAR_MIN_PCT,
    title: `${formatDate(d.date, 'monthDay')} · ${d.count} soda${d.count === 1 ? '' : 's'}`
  }))
})

const startLabel = computed(() =>
  days.value[0] ? formatDate(days.value[0].date, 'monthDay').toUpperCase() : ''
)

function countBetween(fromDaysAgo: number, toDaysAgo: number) {
  const from = daysFromToday(-fromDaysAgo)
  const to = daysFromToday(-toDaysAgo)
  return entries.value
    .filter(e => e.date >= from && e.date <= to)
    .reduce((n, e) => n + sodasOnly(e.sodas).length, 0)
}

const weekCount = computed(() => countBetween(6, 0))
const prevWeekCount = computed(() => countBetween(13, 7))

// Composed in script rather than as adjacent template blocks — Vue's whitespace condensing
// would eat the separating spaces and run "· 16 this wk" into the neighbouring counts.
const weekSummary = computed(() => ` · ${weekCount.value} this wk`)

const trendArrow = computed(() => {
  if (weekCount.value === prevWeekCount.value) return ''
  return weekCount.value > prevWeekCount.value ? ' ▲' : ' ▼'
})
const trendClass = computed(() => weekCount.value > prevWeekCount.value ? 'text-warn' : 'text-accent')
</script>
