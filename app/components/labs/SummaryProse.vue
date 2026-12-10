<script setup lang="ts">
// A model-written draw or scan summary, rendered as Markdown: the labs summary is written with
// bold section names, numbered steps and short lists (server/utils/summaryPrompts.ts). Summaries
// stored before that are plain text whose single line breaks carry their lists, and the DEXA
// summary still is; `.summary-prose` keeps those breaks, so both kinds read as written.
defineProps<{ text: string }>()
</script>

<template>
  <div class="text-row leading-[1.7] text-dim digest-prose summary-prose">
    <Markdown :value="text" />
  </div>
</template>
