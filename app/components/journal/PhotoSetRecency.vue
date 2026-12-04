<script setup lang="ts">
// The record a page's default set steers away from (audit #44 item 69). While the isotretinoin
// course runs, the photo pages open on the acne set — and nothing then says the physique set
// (the hairline and crown with it) has gone unshot. One line per sidelined set: when it was last
// shot, amber past the window the course page already uses, and any region of it that lags.
// Nothing while the default is the standing set itself. Pure display: the page owns the set.
import { photoSetRecency, photoSetRecencyText, photoSetRecencyWarns, sidelinedPhotoSets } from '#shared/utils/photoRecord'
import type { PhotoSetKey } from '#shared/utils/photoSets'
import type { ProgressPhoto } from '~/composables/usePhotoEntries'

const props = defineProps<{
  /** Every photo on file. */
  photos: readonly ProgressPhoto[]
  today: string
  /** The set the day opens on. */
  defaultSet: PhotoSetKey
  /** The set the page is working in now. */
  set: PhotoSetKey
}>()

const emit = defineEmits<{ pick: [set: PhotoSetKey] }>()

const rows = computed(() => sidelinedPhotoSets(props.defaultSet).map((key) => {
  const r = photoSetRecency(key, props.photos, props.today)
  return { ...r, warn: photoSetRecencyWarns(r), text: photoSetRecencyText(r, d => formatDate(d, 'monthDay')) }
}))
</script>

<template>
  <div
    v-if="rows.length"
    class="space-y-0.5"
  >
    <p
      v-for="r in rows"
      :key="r.set"
      :data-set-recency="r.warn ? 'warn' : 'ok'"
      class="text-meta leading-[1.6]"
      :class="r.warn ? 'text-warn' : 'text-muted'"
    >
      {{ r.text }}
      <button
        v-if="set !== r.set"
        type="button"
        class="ml-1 text-dim hover:text-accent cursor-pointer whitespace-nowrap"
        data-set-recency-pick
        @click="emit('pick', r.set)"
      >
        switch to it →
      </button>
    </p>
  </div>
</template>
