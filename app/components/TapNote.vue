<template>
  <!-- A word, chip or figure whose explanation used to live in a `title` — which a touch screen
       never shows (audit #44 item 80). The same text still rides the title for a mouse; a tap or
       a click opens it in a small panel, and Escape or a tap elsewhere shuts it. -->
  <UPopover
    :content="{ side: 'top', align: 'start', sideOffset: 6, collisionPadding: 8 }"
    :ui="{ content: 'max-w-[min(22rem,calc(100vw-1.5rem))] px-3 py-2' }"
  >
    <button
      v-bind="$attrs"
      type="button"
      class="text-left cursor-help tap [--tap-y:0.25rem]"
      :class="underline ? 'underline decoration-dotted decoration-line-input underline-offset-[3px] print:no-underline' : ''"
      :title="text"
      data-tap-note
    >
      <slot />
    </button>
    <template #content>
      <p
        class="text-small leading-[1.6] text-dim whitespace-normal normal-case tracking-normal"
        data-tap-note-text
      >
        {{ text }}
      </p>
    </template>
  </UPopover>
</template>

<script setup lang="ts">
defineOptions({ inheritAttrs: false })

defineProps<{
  /** The explanation: what the title said. */
  text: string
  /** A dotted underline, for a trigger that does not already look like something to press. */
  underline?: boolean
}>()
</script>
