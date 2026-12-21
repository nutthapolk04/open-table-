<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Minus, Plus } from 'lucide-vue-next'
import BottomSheet from './BottomSheet.vue'
import { useLocalized } from '../composables/useLocalized'
import { useOrderingStore } from '../stores/ordering'
import { money } from '../utils/format'

const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const pick = useLocalized()
const store = useOrderingStore()
const empty = computed(() => store.cart.length === 0)

async function submit() {
  const ok = await store.placeOrder()
  if (ok) emit('close')
}
</script>

<template>
  <BottomSheet :title="t('cart.title')" @close="emit('close')">
    <p v-if="empty" class="text-center text-[var(--ord-muted)] font-semibold py-10">{{ t('cart.empty') }}</p>
    <ul v-else class="space-y-3">
      <li v-for="(l, i) in store.cart" :key="l.menuId + '|' + l.note" class="ord-card p-3 flex items-center gap-3">
        <div class="flex-1 min-w-0">
          <p class="font-bold leading-tight">{{ pick(l.name, l.nameTh) }}</p>
          <p v-if="l.note" class="text-sm text-[var(--ord-muted)] break-words">{{ t('cart.note') }}: {{ l.note }}</p>
          <p class="text-sm mt-0.5" :class="l.isBuffetItem ? 'text-[var(--ord-green-dark)] font-semibold' : 'ord-price'">
            {{ l.isBuffetItem ? t('menu.included') : '฿' + money(l.unitPrice * l.quantity) }}
          </p>
        </div>
        <div class="ord-qty">
          <button type="button" :aria-label="t('sheet.decrease') + ' ' + pick(l.name, l.nameTh)" @click="store.setLineQty(i, l.quantity - 1)">
            <Minus class="w-4 h-4" aria-hidden="true" />
          </button>
          <span>{{ l.quantity }}</span>
          <button type="button" class="ord-qty-fill" :disabled="l.quantity >= 99" :aria-label="t('sheet.increase') + ' ' + pick(l.name, l.nameTh)" @click="store.setLineQty(i, l.quantity + 1)">
            <Plus class="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </li>
    </ul>

    <template #footer>
      <div v-if="!empty" class="mb-3">
        <div class="flex items-center justify-between">
          <span class="font-semibold">{{ t('cart.paidTotal') }}</span>
          <span class="ord-price text-2xl">฿{{ money(store.cartTotal) }}</span>
        </div>
        <p class="text-xs text-[var(--ord-muted)]">{{ t('cart.paidTotalHint') }}</p>
      </div>
      <button type="button" class="ord-btn" :disabled="empty || store.submitting || !store.canOrder" @click="submit">
        {{ store.submitting ? t('cart.submitting') : t('cart.submit') }}
      </button>
    </template>
  </BottomSheet>
</template>
