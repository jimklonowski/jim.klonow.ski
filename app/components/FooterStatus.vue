<template>
  <!-- The bar itself is the suite's (base layer: the surface, the side margins, the padding for
       the iPhone home bar in the standalone PWA); what it says is this app's. -->
  <SuiteFooter>
    <!-- Wraps on a phone rather than scrolling sideways: sign in / sign out sat off the right
         edge of the screen behind a horizontal scroll nobody would find. -->
    <div class="flex flex-wrap items-center gap-x-4 gap-y-0.5 whitespace-nowrap sm:gap-x-5">
      <span class="shrink-0">jim.klonow.ski v2</span>

      <!-- The owner gets the live /api/health check (task runs and data feeds); everyone else
           keeps the static line, since the per-check detail is owner-only by design. -->
      <HealthStatus v-if="role === 'owner'" />
      <template v-if="hasSession && summary">
        <span
          v-if="role !== 'owner'"
          class="shrink-0 hidden sm:inline"
        >D1 <span class="text-accent">✓</span> R2 <span class="text-accent">✓</span> KV <span class="text-accent">✓</span></span>
        <span
          v-if="summary.pdfCount"
          class="shrink-0"
        >{{ summary.pdfCount }} PDFs parsed</span>
        <span
          v-if="summary.latestDexa"
          class="shrink-0"
        >
          DEXA {{ formatDate(summary.latestDexa.date, 'monthDay').toLowerCase() }}<template v-if="summary.latestDexa.bodyFatPct != null"> · BF {{ summary.latestDexa.bodyFatPct.toFixed(1) }}%</template>
        </span>
      </template>

      <span class="sm:ml-auto shrink-0 flex items-center gap-1.5">
        <!-- The command palette is the site's search (markers, days, compounds, pages): the
             header's command bar opens it too, but that is a screen away at the foot of a long
             page. The shortcut is only named where there is a keyboard to press it on. -->
        <button
          type="button"
          class="text-muted hover:text-accent cursor-pointer"
          @click="paletteOpen = true"
        >
          <span class="hidden sm:inline">⌘K </span>search
        </button>
        <span>·</span>
        <NuxtLink
          to="/privacy"
          class="text-muted hover:text-accent"
        >privacy</NuxtLink>
        <span>·</span>
        <template v-if="role">
          <span>{{ role }} session</span>
          <span>·</span>
          <button
            type="button"
            class="text-accent hover:text-accent-hover cursor-pointer"
            @click="logout"
          >sign out</button>
        </template>
        <template v-else>
          <NuxtLink
            to="/labs/login"
            class="text-accent hover:text-accent-hover"
          >sign in</NuxtLink>
        </template>
      </span>
    </div>
  </SuiteFooter>
</template>

<script setup lang="ts">
const { role } = await useAuth()
const { hasSession, data: summary } = useOverviewSummary(role)
const paletteOpen = useState('command-palette-open', () => false)

async function logout() {
  await $fetch('/api/auth/logout', { method: 'POST' })
  // Hard navigation so SSR re-renders everything unauthenticated
  window.location.href = '/'
}
</script>
