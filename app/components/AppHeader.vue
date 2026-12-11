<template>
  <header class="border-b border-line bg-bg">
    <!-- Wraps below md: the nav drops to its own full-width row so the header can never
         push the document wider than the viewport (which used to scroll the whole page
         sideways on a phone and clip the status/footer bars with it). -->
    <div class="flex flex-wrap md:flex-nowrap items-center gap-x-3 sm:gap-x-5 gap-y-1.5 px-3 sm:px-4 py-2 md:py-0 md:h-13">
      <!-- Logo -->
      <NuxtLink
        to="/"
        class="flex items-center gap-2.5 shrink-0 group"
      >
        <!-- The afib trace from the favicon set, in currentColor. Decorative: the site name
             beside it is the link's accessible text. -->
        <span class="w-6 h-6 flex items-center justify-center bg-raised border border-accent text-accent">
          <UIcon
            name="i-jck-logo"
            class="size-5"
            aria-hidden="true"
          />
        </span>
        <span class="num-display text-title tracking-tight group-hover:text-accent transition-colors">jim.klonow.ski</span>
      </NuxtLink>

      <!-- Command bar -->
      <button
        type="button"
        class="hidden md:flex flex-1 items-center gap-2 h-8 px-3 bg-raised border border-line-input text-left cursor-text min-w-0 hover:border-line-accent transition-colors"
        aria-label="Open command palette"
        @click="paletteOpen = true"
      >
        <span class="text-accent text-small">❯</span>
        <span class="text-muted text-small truncate">jump to a marker, day, or compound…</span>
        <span class="w-1.75 h-3.5 bg-accent shrink-0 animate-[tui-blink_1.1s_step-end_infinite]" />
        <span class="ml-auto shrink-0 text-micro text-faint border border-line-input px-1.5 py-px">⌘K</span>
      </button>

      <!-- Mobile palette trigger -->
      <button
        type="button"
        class="md:hidden ml-auto text-micro text-faint border border-line-input px-2 py-1.5"
        aria-label="Open command palette"
        @click="paletteOpen = true"
      >
        ⌘K
      </button>

      <!-- Display preset. Sits beside ⌘K on the logo row on mobile; from md up `order` moves it
           past the nav, next to the session dot. -->
      <DisplayPicker class="md:order-1" />

      <!-- Nav: own row under the logo on mobile (`order-last` keeps the session dot up on
           the logo row), inline in the bar from md up. -->
      <nav
        id="tour-nav"
        class="max-md:order-last w-full md:w-auto md:shrink-0 flex items-center gap-1 overflow-x-auto"
      >
        <NuxtLink
          v-for="item in items"
          :key="item.to"
          :to="item.to"
          class="shrink-0 px-2.5 py-1.5 text-meta font-medium tracking-[0.08em] uppercase whitespace-nowrap border transition-colors"
          :class="isActive(item) ? 'bg-nav-active text-accent border-line-accent' : 'text-nav-idle border-transparent hover:text-accent'"
        >
          {{ item.label }}
        </NuxtLink>
      </nav>

      <!-- Session dot -->
      <span
        class="w-1.75 h-1.75 rounded-full shrink-0 md:order-2"
        :class="role ? 'bg-accent glow-dot' : 'bg-line-accent'"
        :title="role ? `${role} session` : 'no session'"
      />
    </div>
  </header>
</template>

<script setup lang="ts">
import type { JournalEntry, SodaEntry, WaterEntry } from '~/data/journal'
import { useQuickLogOutbox, type PendingTap } from '~/composables/useQuickLogOutbox'
import { patchJournalDay } from '~/utils/journalPatch'

const route = useRoute()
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

// Longest-match wins so /labs/dexa lights DEXA (not LABS). An item's `match` prefix stands in
// for its `to` so TOOLS lights on sibling pages of the calculator it links to.
function isActive(item: { to: string }) {
  const path = route.path.replace(/\/+$/, '') || '/'
  const base = (i: { to: string, match?: string }) => i.match ?? i.to
  const matches = items.value.filter(i => path === base(i) || (base(i) !== '/' && path.startsWith(base(i) + '/')))
  const best = matches.sort((a, b) => base(b).length - base(a).length)[0]
  return best?.to === item.to
}
</script>
