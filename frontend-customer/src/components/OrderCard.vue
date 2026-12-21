<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import StatusChip from './StatusChip.vue'
import { useLocalized } from '../composables/useLocalized'
import { formatTime, money } from '../utils/format'
import type { Order } from '../types'

defineProps<{ order: Order; buffet: boolean }>()
const { t, locale } = useI18n()
const pick = useLocalized()
</script>

<template>
  <article class="ord-card ord-fade-in p-4">
    <p class="text-sm text-[var(--ord-muted)] mb-2">{{ t('orders.orderAt', { time: formatTime(order.createdAt, locale) }) }}</p>
    <ul class="divide-y divide-[var(--ord-border)]">
      <li v-for="it in order.items" :key="it.id" class="py-2.5 first:pt-0 last:pb-0">
        <div class="flex items-start justify-between gap-2">
          <p class="font-semibold leading-tight" :class="{ 'line-through text-[var(--ord-muted)]': it.status === 'CANCELLED' }">
            {{ pick(it.menu?.name ?? '', it.menu?.nameTh) }} <span class="text-[var(--ord-muted)] font-medium">{{ t('orders.qty', { n: it.quantity }) }}</span>
          </p>
          <StatusChip :status="it.status" />
        </div>
        <p v-if="it.note" class="text-sm text-[var(--ord-muted)] break-words">{{ t('cart.note') }}: {{ it.note }}</p>
        <p class="text-sm mt-0.5" :class="it.isBuffetItem ? 'text-[var(--ord-green-dark)]' : 'text-[var(--ord-text)] font-semibold'">
          <template v-if="it.isBuffetItem">{{ t('orders.included') }}</template>
          <template v-else>{{ buffet ? t('orders.paidExtra') + ' · ' : '' }}฿{{ money(it.price) }}</template>
        </p>
        <p v-if="it.status === 'CANCELLED' && it.cancelReason" class="text-sm text-[#B42318] font-medium">
          {{ t('orders.cancelReason') }}: {{ it.cancelReason }}
        </p>
      </li>
    </ul>
  </article>
</template>
