<template>
  <NuxtLink
    v-if="status && !status.connected"
    :to="AUTHORIZE_URL"
    external
    class="tui-btn"
  >
    CONNECT WHOOP
  </NuxtLink>
  <UDropdownMenu
    v-else-if="status"
    :items="menuItems"
    :content="{ align: 'start' }"
  >
    <button
      type="button"
      class="tui-btn"
      :title="healthLabel"
    >
      WHOOP <span :class="healthy ? 'text-accent' : 'text-warn'">{{ healthy ? '✓' : '⚠' }}</span>
    </button>
  </UDropdownMenu>
</template>

<script setup lang="ts">
import type { WhoopStatus } from '#shared/types/whoop'
import { shiftDays } from '#shared/utils/dates'
import { localToday } from '#shared/utils/time'
import { WHOOP_BACKFILL_MAX_DAYS } from '#shared/utils/whoopRecords'

// Whoop connection control for the journal header: a connect link when unlinked, otherwise a
// Sync Now / Reconnect menu. Syncing refreshes the shared journal/health/workout stores, so the
// page sections update without the parent knowing anything happened.
//
// The check mark used to be unconditional. A rejected refresh token (or a week of failed crons)
// looked identical to a healthy connection, so missing data was only ever noticed by its absence
// on a chart — the button now carries the last sync's outcome and the menu states it in words.
// Nitro server routes (they 302 out to Whoop's OAuth consent screen), not page routes.
const AUTHORIZE_URL = '/api/whoop/authorize'
const RECONNECT_URL = `${AUTHORIZE_URL}?reconnect=true`

const toast = useToast()
const { refresh } = await useJournalEntries()
const { refresh: refreshHealth } = await useHealthMetricsEntries()
const { refresh: refreshWorkouts } = await useWorkoutsEntries()

// Client-only (the menu is owner-chrome, not page content), so a failed status call just leaves
// the control hidden rather than blocking the header.
const status = ref<WhoopStatus | null>(null)
async function loadStatus() {
  try {
    status.value = await $fetch<WhoopStatus>('/api/whoop/status')
  }
  catch {
    status.value = null
  }
}
onMounted(loadStatus)

/** Days since the last clean sync, or null when it has never synced. */
const daysSinceSync = computed(() => {
  const at = status.value?.lastSyncedAt
  if (!at) return null
  const then = Date.parse(at)
  return Number.isNaN(then) ? null : Math.floor((Date.now() - then) / 86400000)
})

// The nightly cron means a healthy connection is at most a day stale; two days without one is
// the signal that something has stopped working even if no single request reported an error.
const healthy = computed(() =>
  !!status.value?.connected && !status.value.lastError && (daysSinceSync.value ?? 99) <= 2
)

const syncLabel = computed(() => {
  const days = daysSinceSync.value
  if (days == null) return 'never synced'
  if (days <= 0) return 'synced today'
  return days === 1 ? 'synced yesterday' : `synced ${days}d ago`
})

// Whoop's webhook pushes each scored sleep, recovery and workout within minutes; the nightly sync
// above is the reconciliation pass. Shown as its own line so a silent webhook is noticeable.
const pushLabel = computed(() => {
  const at = status.value?.lastPushAt
  if (!at) return 'no pushes from Whoop yet'
  const mins = Math.floor((Date.now() - Date.parse(at)) / 60000)
  if (Number.isNaN(mins)) return 'no pushes from Whoop yet'
  if (mins < 60) return `last push ${Math.max(mins, 1)}m ago`
  const hours = Math.floor(mins / 60)
  return hours < 48 ? `last push ${hours}h ago` : `last push ${Math.floor(hours / 24)}d ago`
})

const healthLabel = computed(() => {
  if (!status.value) return ''
  if (status.value.needsReconnect) return 'Whoop rejected the saved credentials — reconnect'
  return status.value.lastError ? `Last sync failed: ${status.value.lastError}` : syncLabel.value
})

const syncing = ref(false)
async function syncNow() {
  syncing.value = true
  try {
    const { result } = await $fetch<{ result: { touched: number, workouts: number, errors?: string[] } }>('/api/whoop/sync', { method: 'POST' })
    // 'overview' is the shell summary — its "synced <date>" tail reads the newest metrics row.
    await Promise.all([refresh(), refreshHealth(), refreshWorkouts(), refreshNuxtData('overview'), loadStatus()])
    if (result.errors?.length) {
      toast.add({ title: 'Whoop sync incomplete', description: result.errors.join(' · '), color: 'warning' })
      return
    }
    const parts = [`${result.touched} day${result.touched === 1 ? '' : 's'} updated`]
    if (result.workouts) parts.push(`${result.workouts} workout${result.workouts === 1 ? '' : 's'}`)
    toast.add({ title: 'Whoop synced', description: parts.join(' · '), color: 'success', icon: 'i-lucide-check' })
  }
  catch (err) {
    const msg = extractErrorMessage(err, 'Unknown error')
    await loadStatus()
    toast.add({ title: 'Sync failed', description: msg, color: 'error' })
  }
  finally {
    syncing.value = false
  }
}

// --- backfill: re-read the whole Whoop history, a window at a time ---
//
// The nightly sync only looks a couple of days behind itself, so a field the sync has just
// learned to keep (migration 0027: Whoop's HRV and resting heart rate, the night's need, the
// cycle's steps) would otherwise start from the day it shipped. This walks back from today in
// the largest window the server reads at once, and stops at the first window with nothing in it.
/** How many windows back the walk may go: about five years. */
const BACKFILL_MAX_WINDOWS = 15
/** Between windows, so a long history stays under Whoop's requests-per-minute limit. */
const BACKFILL_PAUSE_MS = 15_000

const backfilling = ref(false)
async function backfill() {
  backfilling.value = true
  let days = 0
  let workouts = 0
  let reached: string | null = null
  toast.add({ title: 'Backfilling Whoop history', description: 'Reading back a few months at a time — leave this tab open; it can take a few minutes.', color: 'info' })
  try {
    let to = localToday()
    for (let i = 0; i < BACKFILL_MAX_WINDOWS; i++) {
      const from = shiftDays(to, -(WHOOP_BACKFILL_MAX_DAYS - 1))
      const { result } = await $fetch<{ result: { touched: number, workouts: number, dates: string[] } }>('/api/whoop/sync', { method: 'POST', query: { from, to } })
      if (!result.touched && !result.workouts) break
      days += result.touched
      workouts += result.workouts
      reached = result.dates[0] ?? reached
      to = shiftDays(from, -1)
      if (i < BACKFILL_MAX_WINDOWS - 1) await new Promise(resolve => setTimeout(resolve, BACKFILL_PAUSE_MS))
    }
    toast.add({
      title: 'Whoop history backfilled',
      description: days ? `${days.toLocaleString('en-US')} days${workouts ? ` · ${workouts.toLocaleString('en-US')} workouts` : ''}${reached ? ` · back to ${reached}` : ''}` : 'Whoop had nothing to read',
      color: 'success',
      icon: 'i-lucide-check'
    })
  }
  catch (err) {
    // What was read before the failure is kept; running it again starts over from today.
    toast.add({ title: 'Backfill stopped', description: `${extractErrorMessage(err, 'Unknown error')}${reached ? ` — reached ${reached}` : ''}`, color: 'error' })
  }
  finally {
    await Promise.all([refresh(), refreshHealth(), refreshWorkouts(), refreshNuxtData('overview')])
    backfilling.value = false
  }
}

const menuItems = computed(() => {
  const items = [{
    label: status.value?.needsReconnect ? 'Connection expired' : healthLabel.value || syncLabel.value,
    icon: healthy.value ? 'i-lucide-check' : 'i-lucide-triangle-alert',
    disabled: true
  }, {
    label: pushLabel.value,
    icon: 'i-lucide-radio-tower',
    disabled: true
  }]
  if (!status.value?.needsReconnect) {
    items.push({
      label: 'Sync Now',
      icon: 'i-lucide-refresh-cw',
      loading: syncing.value,
      onSelect: (e: Event) => {
        e.preventDefault()
        syncNow()
      }
    } as unknown as typeof items[number], {
      label: backfilling.value ? 'Backfilling history…' : 'Backfill history',
      icon: 'i-lucide-history',
      loading: backfilling.value,
      disabled: backfilling.value || syncing.value,
      onSelect: (e: Event) => {
        e.preventDefault()
        backfill()
      }
    } as unknown as typeof items[number])
  }
  items.push({
    label: 'Reconnect',
    icon: 'i-lucide-rotate-ccw',
    to: RECONNECT_URL,
    external: true
  } as unknown as typeof items[number])
  return items
})
</script>
