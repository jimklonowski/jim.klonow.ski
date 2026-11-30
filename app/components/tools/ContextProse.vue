<template>
  <div class="mt-0.5">
    <p
      class="text-small text-dim leading-[1.6] whitespace-pre-line max-w-5xl"
      :class="open || !long ? '' : 'line-clamp-3'"
    >
      {{ text }}
    </p>
    <button
      v-if="long"
      type="button"
      class="mt-0.5 text-meta text-accent hover:text-accent-hover cursor-pointer"
      :aria-expanded="open"
      @click="open = !open"
    >
      {{ open ? 'show less' : `show all ${text.length.toLocaleString('en-US')} characters` }}
    </button>
  </div>
</template>

<script setup lang="ts">
// One entry's prose on /tools/context. These notes run long — they are written for the model, a
// paragraph or five — so a list of them shows three lines each until asked for the rest.
const props = defineProps<{ text: string }>()
const open = ref(false)
const long = computed(() => props.text.length > 320)
</script>
