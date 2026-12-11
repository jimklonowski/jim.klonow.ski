import type { PeptideEntry, SodaEntry, WaterEntry } from '#shared/types/journal'
import { EMPTY_DUE_PLAN, duePlan as duePlanOf, type DuePlan } from '#shared/utils/dueDoses'
import { WATER_DEFAULT_CUP_OZ, WATER_DEFAULT_GOAL_OZ, waterSetting, waterTotals } from '#shared/utils/water'
import { lastSoda as lastSodaOf, quickAddLabel } from '#shared/utils/soda'
import { hydrationDrinkNote, hydrationOz, hydrationParts, sodasOnly } from '#shared/utils/drinks'
import { patchJournalDay } from '~/utils/journalPatch'
import { flushPending, isNoResponse, keepTap, newTapId } from '~/composables/useQuickLogOutbox'

// One-tap soda and water logging for places that aren't the journal hub (the home page's LOG
// TODAY row). Same endpoints, same "last drink" and "cup size" defaults as the two tracker
// widgets, and the same local-store update, so the hub, the status line and the home page all
// move together after a tap. Awaited like the other list composables.
//
// Everything that needs the Nuxt instance is taken before the FIRST await — both list resources
// are created synchronously and awaited together (a plain async function has no <script setup>
// context restore; a composable called after an await is NUXT_E1001, a 500 on SSR).
export async function useQuickLog() {
  const toast = useToast()
  const today = useToday()
  const journalRes = useJournalEntries()
  const profileRes = useProfile()
  // The schedule, for the DUE chips (audit #44 item 72). Not awaited: the chips fill in when it
  // and the cycles arrive, and both are stores the page already shares by key.
  const protocolRes = useProtocol()
  const cyclesRes = useCycles()
  // The time of day "due now" is read against; moved on while the page stays open.
  const clock = ref(localTimeNow())
  if (import.meta.client) useIntervalFn(() => (clock.value = localTimeNow()), 30_000)
  const [{ data }, { data: profileData }] = await Promise.all([journalRes, profileRes])

  const entries = computed(() => data.value ?? [])
  const todayEntry = computed(() => entries.value.find(e => e.date === today.value) ?? null)

  // --- soda: the most recently logged drink + size is what the button logs (shared/utils/soda.ts) ---
  const lastSoda = computed(() => lastSodaOf(entries.value))
  /** "DR PEPPER 12oz can" — what + SODA will log. */
  const sodaLabel = computed(() => quickAddLabel(lastSoda.value))
  /** The same split in two — "DR PEPPER" and "12oz can" — for a button that drops the size on a phone. */
  const sodaDrink = computed(() => quickAddLabel({ drink: lastSoda.value?.drink }))
  const sodaSize = computed(() => lastSoda.value?.size ?? '')
  /** False until the journal list (client-only) has arrived: before that the last soda is not known, and + SODA logged one with no name or size (audit #44 item 7). */
  const sodaReady = computed(() => data.value != null)
  // Sodas only: the drink list also holds sports drinks and coffee (shared/utils/drinks.ts).
  const sodasToday = computed(() => sodasOnly(todayEntry.value?.sodas).length)
  /** Sodas on any day — the home SODA meter's week ends on the day the column is scrubbed to. */
  const sodasOn = (date: string) => sodasOnly(entries.value.find(e => e.date === date)?.sodas).length

  // --- water: the profile's cup size and daily goal (the home page's WATER meter reads the goal) ---
  const cupOz = computed(() => waterSetting(profileData.value, 'cup_oz', WATER_DEFAULT_CUP_OZ))
  const goalOz = computed(() => waterSetting(profileData.value, 'water_goal_oz', WATER_DEFAULT_GOAL_OZ))
  // Ounces include the day's sports drinks (hydrationOz); pours are the water taps alone.
  const waterOzToday = computed(() => hydrationOz(todayEntry.value))
  const watersToday = computed(() => waterTotals(todayEntry.value?.water).count)
  /** Ounces and pours on any day — the home WATER meter reads the day the vitals card is scrubbed to. */
  const waterOn = (date: string) => {
    const entry = entries.value.find(e => e.date === date)
    const parts = hydrationParts(entry)
    return { count: waterTotals(entry?.water).count, oz: parts.totalOz, note: hydrationDrinkNote(parts) }
  }

  // The shared local mirror (app/utils/journalPatch.ts) — the same one the widgets use.
  const patchToday = (patch: Partial<{ sodas: SodaEntry[], water: WaterEntry[], peptides: PeptideEntry[] }>) => patchJournalDay(data, today.value, patch)

  const addingSoda = ref(false)
  const addingWater = ref(false)

  async function addSoda() {
    if (addingSoda.value || !sodaReady.value) return
    addingSoda.value = true
    const date = today.value
    const time = localTimeNow()
    const drink = lastSoda.value?.drink || undefined
    const size = lastSoda.value?.size || undefined
    // The tap's own id rides with it (and in the outbox): the server skips a replay it already holds.
    const id = newTapId()
    try {
      const { sodas } = await $fetch<{ sodas: SodaEntry[] }>('/api/journal/soda', {
        method: 'POST',
        body: { date, time, drink, size, id }
      })
      patchToday({ sodas })
      // The server is answering: send whatever the outbox is still holding.
      flushPending()
      // The status line moves too, but a tap deserves a word of its own (audit #42 item 38).
      toast.add({ title: `Logged ${sodaLabel.value}`, description: `${sodasOnly(sodas).length} soda${sodasOnly(sodas).length === 1 ? '' : 's'} today`, color: 'success', icon: 'i-lucide-check' })
      await refreshNuxtData('overview')
    }
    catch (err) {
      // No answer at all (offline): keep the tap and show it as logged, pending (useQuickLogOutbox).
      const kept = isNoResponse(err) ? keepTap({ id, kind: 'soda', date, time, drink, size }, toast) : null
      if (kept) patchToday({ sodas: [...(todayEntry.value?.sodas ?? []), kept as SodaEntry] })
      else toast.add({ title: 'Failed to log soda', description: extractErrorMessage(err, 'Unknown error'), color: 'error' })
    }
    finally {
      addingSoda.value = false
    }
  }

  async function addWater() {
    if (addingWater.value) return
    addingWater.value = true
    const date = today.value
    const time = localTimeNow()
    const oz = cupOz.value
    const id = newTapId()
    try {
      const { water } = await $fetch<{ water: WaterEntry[] }>('/api/journal/water', {
        method: 'POST',
        body: { date, time, oz, id }
      })
      patchToday({ water })
      flushPending()
      toast.add({ title: `Logged ${oz} oz of water`, description: `${hydrationOz({ water, sodas: todayEntry.value?.sodas })} oz today`, color: 'success', icon: 'i-lucide-check' })
      await refreshNuxtData('overview')
    }
    catch (err) {
      const kept = isNoResponse(err) ? keepTap({ id, kind: 'water', date, time, oz }, toast) : null
      if (kept) patchToday({ water: [...(todayEntry.value?.water ?? []), kept as WaterEntry] })
      else toast.add({ title: 'Failed to log water', description: extractErrorMessage(err, 'Unknown error'), color: 'error' })
    }
    finally {
      addingWater.value = false
    }
  }

  // --- doses: what the schedule has due today and is not logged yet (shared/utils/dueDoses.ts) ---
  // Nothing until the journal, the schedule and the cycles have all arrived: a plan made from
  // half of them would offer a scheduled compound as a "usual" one, or miss a cycle's dose.
  const duePlan = computed<DuePlan>(() => {
    if (data.value == null || protocolRes.data.value == null || cyclesRes.data.value == null) return EMPTY_DUE_PLAN
    return duePlanOf({ rules: effectiveRules(cyclesRes.data.value, protocolRes.rules.value), entries: entries.value, date: today.value, time: clock.value })
  })
  /** The dose tap in flight: '' = everything due, a compound = that one, null = none. */
  const loggingDose = ref<string | null>(null)

  /**
   * One tap on the dose log: everything due now, or one dose of `compound`. The server decides
   * what is logged from the schedule and the log as they stand (the same reading as the chips)
   * and answers with the day's doses. Needs the network: a dose is not kept in the outbox — its
   * amount and site come from the server's reading, and a dose logged twice is not a pour.
   */
  async function addDoses(compound?: string) {
    if (loggingDose.value != null || data.value == null) return
    loggingDose.value = compound ?? ''
    const date = today.value
    const time = localTimeNow()
    clock.value = time
    try {
      const res = await $fetch<{ peptides: PeptideEntry[], appended: PeptideEntry[], message: string }>('/api/journal/dose', {
        method: 'POST',
        body: { date, time, compound }
      })
      patchJournalDay(data, date, { peptides: res.peptides })
      flushPending()
      toast.add(res.appended.length
        ? { title: res.appended.length === 1 ? 'Dose logged' : `${res.appended.length} doses logged`, description: res.message, color: 'success', icon: 'i-lucide-check' }
        : { title: 'Nothing logged', description: res.message, color: 'warning' })
      await refreshNuxtData('overview')
    }
    catch (err) {
      toast.add({ title: 'Failed to log the dose', description: extractErrorMessage(err, 'Unknown error'), color: 'error' })
    }
    finally {
      loggingDose.value = null
    }
  }

  return { sodaLabel, sodaDrink, sodaSize, sodaReady, sodasToday, sodasOn, cupOz, goalOz, waterOzToday, watersToday, waterOn, addingSoda, addingWater, addSoda, addWater, duePlan, loggingDose, addDoses }
}
