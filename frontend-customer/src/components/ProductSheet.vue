<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ImageOff, Minus, Plus } from 'lucide-vue-next'
import BottomSheet from './BottomSheet.vue'
import { useLocalized } from '../composables/useLocalized'
import { money } from '../utils/format'
import type { MenuItem } from '../types'

const props = defineProps<{ item: MenuItem; buffet: boolean }>()
const emit = defineEmits<{ close: []; confirm: [payload: { quantity: number; note: string }] }>()

const { t } = useI18n()
const pick = useLocalized()
const qty = ref(1)
const note = ref('')
const MAX_QTY = 99

const title = computed(() => pick(props.item.name, props.item.nameTh))
const subtitle = computed(() => {
  const other = title.value === props.item.name ? props.item.nameTh : props.item.name
  return other && other !== title.value ? other : ''
})
const description = computed(() => pick(props.item.description ?? '', props.item.descriptionTh))
const linePrice = computed(() => (props.item.isBuffetItem ? 0 : (Number(props.item.unitPrice) || 0) * qty.value))
const noteId = `note-${props.item.id}`
</script>

<template>
  <BottomSheet :title="title" :subtitle="subtitle" @close="emit('close')">
    <div class="space-y-4">
      <div class="relative block w-full aspect-[4/3] rounded-2xl overflow-hidden bg-[var(--ord-green-tint)]">
        <img v-if="item.image" :src="item.image" :alt="title" class="w-full h-full object-cover" />
        <div v-else class="w-full h-full flex items-center justify-center text-[var(--ord-disabled)]">
          <ImageOff class="w-10 h-10" aria-hidden="true" />
        </div>
      </div>

      <p v-if="description" class="text-[var(--ord-muted)]">{{ description }}</p>

      <div>
        <p v-if="item.isBuffetItem" class="font-bold text-[var(--ord-green-dark)]">{{ t('menu.included') }}</p>
        <template v-else>
          <p class="ord-price text-xl">฿{{ money(item.unitPrice) }}</p>
          <p v-if="buffet" class="text-sm text-[var(--ord-muted)]">{{ t('menu.paidExtra') }}</p>
        </template>
      </div>

      <div>
        <label :for="noteId" class="sr-only">{{ t('sheet.note') }}</label>
        <textarea :id="noteId" v-model="note" class="ord-textarea" maxlength="120" :placeholder="t('sheet.note')" />
      </div>
    </div>

    <template #footer>
      <div class="flex items-center gap-3">
        <div class="ord-qty">
          <button type="button" :aria-label="t('sheet.decrease')" :disabled="qty <= 1" @click="qty = Math.max(1, qty - 1)">
            <Minus class="w-4 h-4" aria-hidden="true" />
          </button>
          <span aria-live="polite">{{ qty }}</span>
          <button type="button" class="ord-qty-fill" :aria-label="t('sheet.increase')" :disabled="qty >= MAX_QTY" @click="qty = Math.min(MAX_QTY, qty + 1)">
            <Plus class="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <button type="button" class="ord-btn flex-1" @click="emit('confirm', { quantity: qty, note })">
          {{ t('sheet.add') }}<template v-if="!item.isBuffetItem"> · ฿{{ money(linePrice) }}</template>
        </button>
      </div>
    </template>
  </BottomSheet>
</template>
