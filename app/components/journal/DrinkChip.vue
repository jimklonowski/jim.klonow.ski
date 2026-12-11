<template>
  <!-- One logged drink's calories and whose figures they are (audit #44 item 78): "140 kcal ✎"
       is the owner's own label, "≈ 150 kcal ≡" the built-in table (written from memory), and
       "≈ 150 kcal ?" a guess — the typical figures of the drink's kind, for a name the table
       does not hold. Where the drink can be edited the chip opens its label form. -->
  <component
    :is="readonly ? 'span' : 'button'"
    v-if="chip"
    :type="readonly ? undefined : 'button'"
    class="text-meta text-muted whitespace-nowrap"
    :class="readonly ? '' : 'hover:text-accent cursor-pointer'"
    :title="chip.title"
    data-drink-label
    :data-drink-source="chip.source"
    @click="readonly || emit('open')"
  >
    {{ text }}<template v-if="showMark">
      <!-- The glyph is for the eye; a reader gets the words instead. A guess is the one mark
           that asks for something (the label), so it alone is not faint. -->
      <span
        class="ml-1"
        :class="chip.source === 'typical' ? 'text-warn' : 'text-faint'"
        aria-hidden="true"
      >{{ chip.mark }}</span><span class="sr-only">, from {{ sourceWords }}</span>
    </template>
  </component>
</template>

<script setup lang="ts">
import { drinkChip, drinkSourceText, indexDrinkLabels } from '#shared/utils/drinks'

const props = defineProps<{
  drink?: string | null
  size?: string | null
  readonly?: boolean
}>()
const emit = defineEmits<{ open: [] }>()

const { data: labelRows } = useDrinkLabels()
const labels = computed(() => indexDrinkLabels(labelRows.value))
const chip = computed(() => drinkChip(props.drink, props.size, labels.value))
// A size with no volume ("large") has no figures to print: the chip is then only the way in to
// the label form, and says so.
const text = computed(() => chip.value?.figures ?? (chip.value?.source === 'label' ? 'label' : 'label →'))
const showMark = computed(() => !!chip.value && (chip.value.figures != null || chip.value.source === 'label'))
const sourceWords = computed(() => drinkSourceText(props.drink, labels.value))
</script>
