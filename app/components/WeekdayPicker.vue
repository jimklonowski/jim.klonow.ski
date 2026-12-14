<template>
  <span class="flex items-center gap-1 flex-wrap">
    <button
      v-for="d in WEEKDAY_ORDER"
      :key="d"
      type="button"
      class="tui-day"
      :aria-pressed="model.includes(d)"
      :aria-label="DAY_NAMES[d]"
      :title="`${DAY_NAMES[d]}: ${model.includes(d) ? 'on' : 'off'}`"
      @click="toggle(d)"
    >{{ DAY_LETTERS[d] }}</button>
    <!-- What is chosen, in words, then the shortcut — named for what it does. The shortcut alone
         used to sit here reading "none" beside seven lit days: an action that looked like the
         state. -->
    <span
      class="ml-1.5 text-meta text-muted"
      data-weekday-summary
    >{{ summary }}</span>
    <span
      class="text-meta text-ghost"
      aria-hidden="true"
    >·</span>
    <button
      type="button"
      class="text-meta text-accent hover:text-accent-hover cursor-pointer"
      @click="model = model.length === 7 ? [] : [0, 1, 2, 3, 4, 5, 6]"
    >{{ model.length === 7 ? 'clear' : 'every day' }}</button>
  </span>
</template>

<script setup lang="ts">
import { cadenceOf } from '#shared/utils/protocolRules'

// Weekday chips (Monday-first, the way a dosing week reads), with the choice spelled out beside
// them and an every day / clear shortcut. Indices stay the stored 0 = Sunday form. The chip's
// look is `.tui-day` in main.css, which the cycle form's inline chips share.
const model = defineModel<number[]>({ required: true })

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0]
const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** 'daily', 'Mon+Thu', or that nothing is picked — which saves as no fixed days. */
const summary = computed(() => (model.value.length ? cadenceOf(model.value) : 'no fixed days'))

function toggle(day: number) {
  model.value = model.value.includes(day)
    ? model.value.filter(d => d !== day)
    : [...model.value, day].sort((a, b) => a - b)
}
</script>
