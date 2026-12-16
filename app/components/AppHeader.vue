<template>
  <!-- The suite's top bar (base layer): the dots back to klonow.ski, the wordmark, the reader's
       text size and DARK | PAPER. The section links sit in the bar itself (`nav-inline`), as
       they did before the app joined the suite, and drop to a row of their own on a narrow
       screen. This app's parts go in its slots. -->
  <SuiteHeader
    name="jim"
    :nav="items"
    nav-inline
    nav-id="tour-nav"
  >
    <template #logo>
      <!-- The afib trace from the favicon set, in currentColor. Decorative: the site name
           beside it is the link's accessible text. Left off a phone, where the row has no room. -->
      <span class="hidden size-6 shrink-0 items-center justify-center border border-accent bg-raised text-accent sm:flex">
        <UIcon
          name="i-jck-logo"
          class="size-5"
          aria-hidden="true"
        />
      </span>
    </template>

    <!-- Command bar: the field in the middle of the bar, and the whole second row on a phone. -->
    <button
      type="button"
      class="flex h-10 w-full min-w-0 cursor-text items-center gap-2 border border-line-input bg-raised px-3 text-left transition-colors hover:border-line-accent"
      aria-label="Open command palette"
      @click="paletteOpen = true"
    >
      <span class="text-small text-accent">❯</span>
      <span class="truncate text-small text-muted">jump to a marker, day, or compound…</span>
      <span class="h-3.5 w-1.75 shrink-0 animate-[tui-blink_1.1s_step-end_infinite] bg-accent" />
      <span class="ml-auto shrink-0 border border-line-input px-1.5 py-px text-micro text-faint">⌘K</span>
    </button>

    <template #actions>
      <!-- Session dot -->
      <span
        class="mx-1 size-1.75 shrink-0 rounded-full"
        :class="role ? 'bg-accent glow-dot' : 'bg-line-accent'"
        :title="role ? `${role} session` : 'no session'"
      />
    </template>
  </SuiteHeader>
</template>

<script setup lang="ts">
import type { JournalEntry, SodaEntry, WaterEntry } from '~/data/journal'
import { useQuickLogOutbox, type PendingTap } from '~/composables/useQuickLogOutbox'
import { patchJournalDay } from '~/utils/journalPatch'

const { role, isOwner } = await useAuth()
const paletteOpen = useState('command-palette-open', () => false)

// The quick-log outbox's replay is armed here, on every page, for anyone who can tap (owner and
// demo — the roles the soda/water endpoints accept). A tap kept while offline is sent when the
// browser comes back online, the tab is next looked at, or another tap gets through; when it
// lands, the server's list is mirrored into the shared journal store (the pending mark clears)
// and the status line's counts re-read (audit #43 item 43). The role goes with it: a tap is
// only replayed into the kind of session it was made in (audit #44 item 6).
if (role.value === 'owner' || role.value === 'demo') {
  const journal = useNuxtData<JournalEntry[]>('/journal')
  const dayOf = (tap: PendingTap) => journal.data.value?.find(e => e.date === tap.date)
  const holds = (tap: PendingTap) => {
    const day = dayOf(tap)
    // A meal is held when its slot reads its text (audit #44 item 79); a tap, by its id.
    if (tap.kind === 'meal') return (day?.food?.[tap.slot] ?? '') === tap.text
    const list: Array<{ id?: string }> = (tap.kind === 'soda' ? day?.sodas : day?.water) ?? []
    return list.some(e => e.id === tap.id)
  }
  type Landed = { sodas?: SodaEntry[], water?: WaterEntry[], food?: JournalEntry['food'] }
  const mirror = (tap: PendingTap, lists: Landed) => {
    if (lists.sodas) patchJournalDay(journal.data, tap.date, { sodas: lists.sodas })
    if (lists.water) patchJournalDay(journal.data, tap.date, { water: lists.water })
    if (lists.food) patchJournalDay(journal.data, tap.date, { food: lists.food })
  }
  // On a cold start the replay runs before the journal list (fetched by the browser after mount)
  // has arrived. A tap that lands in that gap has no list to be mirrored into, is out of the queue
  // by the time the list comes, and the list — asked for a moment before the tap landed — may not
  // hold it either: the day read one short until the next refresh. Such taps wait here.
  const early: Array<{ tap: PendingTap, lists: Landed }> = []
  useQuickLogOutbox(role.value, {
    onLanded(tap, lists) {
      if (journal.data.value == null) early.push({ tap, lists })
      else mirror(tap, lists)
      refreshNuxtData('overview')
    },
    // Refused for good or discarded by hand: its row comes off the day.
    onDropped(tap) {
      const day = dayOf(tap)
      if (!day || !holds(tap)) return
      if (tap.kind === 'meal') {
        // The slot goes back to what it held before the meal was queued; a slot something else
        // has written since (it no longer reads the queued text) was left alone above.
        patchJournalDay(journal.data, tap.date, { food: withSlot(day.food, tap.slot, tap.was) })
      }
      else if (tap.kind === 'soda') patchJournalDay(journal.data, tap.date, { sodas: (day.sodas ?? []).filter(e => e.id !== tap.id) })
      else patchJournalDay(journal.data, tap.date, { water: (day.water ?? []).filter(e => e.id !== tap.id) })
    }
  })
  watch(() => journal.data.value, (list) => {
    if (!list || !early.length) return
    // A list that already holds the tap is at least as new as the answer that carried it.
    for (const { tap, lists } of early.splice(0)) if (!holds(tap)) mirror(tap, lists)
  })
}

const items = computed(() => [
  { label: 'Home', to: '/' },
  { label: 'Labs', to: '/labs' },
  { label: 'DEXA', to: '/labs/dexa' },
  { label: 'Journal', to: '/journal' },
  // TOOLS points straight at the calculator — /tools has no hub page, the naked URL redirects
  // there (see nuxt.config routeRules) — but stays lit on every /tools/* page via `match`.
  { label: 'Tools', to: '/tools/calculator', match: '/tools' },
  // The AI chat spends tokens, so the page is owner-only (see shared/utils/access.ts) —
  // don't show guests a tab that bounces them to /labs.
  ...(isOwner.value ? [{ label: 'Ask', to: '/ask' }] : [])
])

// Which link is lit is SuiteHeader's to work out: the longest match wins, so /labs/dexa lights
// DEXA (not LABS), and an item's `match` prefix stands in for its `to`.
</script>
