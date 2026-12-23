<template>
  <!-- The bar itself is the suite's (base layer); what it says is this app's. -->
  <SuiteStatusLine>
    <!-- The size is said here as well as on the bar: the layer's bar asks for `text-label`, but
         Nuxt UI's class merge files that with `text-muted` as a color and drops it, so the strip
         drew at the 13px body size (three tall lines on a phone). On this plain element nothing
         merges; `contents` makes no box, but the cells still inherit the size from it. -->
    <div class="contents whitespace-nowrap text-label">
      <span class="text-muted shrink-0">
        {{ todayLabel }}
      </span>

      <template v-if="hasSession && summary">
        <span
          v-if="summary.streak"
          class="text-muted shrink-0"
        >streak <span class="text-accent font-medium">{{ summary.streak }}d</span></span>

        <span
          v-if="summary.loggedDays"
          class="text-muted shrink-0"
        >logged <span class="text-body font-medium">{{ summary.loggedDays.toLocaleString('en-US') }}</span></span>

        <span
          v-if="latestDraw"
          class="text-muted shrink-0"
        >
          last draw <span class="text-body font-medium">{{ formatDate(latestDraw.date, 'monthDay') }}</span>
          <template v-if="flagCounts.high || flagCounts.low">
            · <span class="text-danger font-medium">{{ flagCounts.high }} high</span>
            / <span class="text-warn font-medium">{{ flagCounts.low }} low</span>
          </template>
        </span>

        <!-- sodasToday is null for the doctor role (the soda log isn't in that view), so the
             cell disappears instead of reading a misleading "soda 0 today". -->
        <span
          v-if="summary.latestEntryDate && summary.sodasToday != null"
          class="text-muted shrink-0"
        >
          soda <span
            class="font-medium"
            :class="summary.sodasToday === 0 ? 'text-accent' : 'text-warn'"
          >{{ summary.sodasToday }}</span> today
        </span>

        <!-- Same null rule as sodas: the doctor view has no water log. -->
        <span
          v-if="summary.latestEntryDate && summary.waterOzToday != null"
          class="text-muted shrink-0"
        >
          water <span class="font-medium text-body">{{ summary.waterOzToday }}</span>oz
        </span>
      </template>

      <span class="sm:ml-auto shrink-0 text-faint normal-case tracking-normal hidden sm:inline">
        <template v-if="role === 'demo'">demo data · fictional persona</template>
        <template v-else-if="hasSession && summary?.latestMetricsDate">whoop ✓ apple-health ✓ · synced {{ formatDate(summary.latestMetricsDate, 'monthDay').toLowerCase() }}</template>
        <template v-else-if="!hasSession">guest session · <NuxtLink
          to="/labs/login"
          class="text-muted hover:text-accent"
        >sign in</NuxtLink></template>
      </span>
    </div>
  </SuiteStatusLine>
</template>

<script setup lang="ts">
const { role } = await useAuth()
const { hasSession, data: summary, latestDraw, flagCounts } = useOverviewSummary(role)

const todayStr = useToday()
const todayLabel = computed(() =>
  `${new Date(todayStr.value + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' })} ${todayStr.value}`
)
</script>
