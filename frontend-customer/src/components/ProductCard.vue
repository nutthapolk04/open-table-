<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { ImageOff } from 'lucide-vue-next'
import { useLocalized } from '../composables/useLocalized'
import { money } from '../utils/format'
import type { MenuItem } from '../types'

const props = defineProps<{ item: MenuItem; qty?: number; buffet: boolean; disabled?: boolean }>()
const emit = defineEmits<{ select: [] }>()

const { t } = useI18n()
const pick = useLocalized()

const soldOut = computed(() => props.item.status === 'SOLD_OUT')
const blocked = computed(() => soldOut.value || !!props.disabled)
const primary = computed(() => pick(props.item.name, props.item.nameTh))
const secondary = computed(() => {
  const other = primary.value === props.item.name ? props.item.nameTh : props.item.name
  return other && other !== primary.value ? other : ''
})
</script>

<template>
  <button
    type="button"
    class="ord-card overflow-hidden flex flex-col text-left transition-transform"
    :class="blocked ? 'opacity-60 cursor-not-allowed' : 'active:scale-[0.98]'"
    :disabled="blocked"
    @click="emit('select')"
  >
    <div class="relative aspect-[4/3] bg-[var(--ord-green-tint)]">
      <img
        v-if="item.image"
        :src="item.image"
        :alt="primary"
        class="w-full h-full object-cover"
        :class="{ grayscale: soldOut }"
        loading="lazy"
      />
      <div v-else class="w-full h-full flex items-center justify-center text-[var(--ord-disabled)]">
        <ImageOff class="w-8 h-8" aria-hidden="true" />
      </div>
      <span
        v-if="soldOut"
        class="absolute top-2 left-2 px-2.5 py-1 rounded-full bg-slate-600 text-white text-xs font-bold"
      >{{ t('menu.soldOut') }}</span>
      <span
        v-else-if="(qty ?? 0) > 0"
        class="absolute top-2 right-2 min-w-6 h-6 px-1.5 rounded-full bg-[var(--ord-green)] text-white text-xs font-bold flex items-center justify-center"
      ><span class="sr-only">x</span>{{ qty }}</span>
    </div>
    <div class="p-3 flex-1 flex flex-col gap-0.5">
      <p class="font-bold leading-tight line-clamp-2" :class="soldOut ? 'text-[var(--ord-muted)]' : 'text-[var(--ord-text)]'">{{ primary }}</p>
      <p v-if="secondary" class="text-sm text-[var(--ord-muted)] leading-tight line-clamp-1">{{ secondary }}</p>
      <div class="mt-auto pt-2">
        <p v-if="item.isBuffetItem" class="font-semibold text-sm text-[var(--ord-green-dark)]">{{ t('menu.included') }}</p>
        <template v-else>
          <p class="text-lg" :class="soldOut ? 'text-[var(--ord-muted)] font-bold' : 'ord-price'">฿{{ money(item.unitPrice) }}</p>
          <p v-if="buffet" class="text-xs text-[var(--ord-muted)] leading-tight">{{ t('menu.paidExtra') }}</p>
        </template>
      </div>
    </div>
  </button>
</template>
