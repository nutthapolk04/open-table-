<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useLocalized } from '../composables/useLocalized'
import { money } from '../utils/format'
import type { Bill } from '../types'

defineProps<{ bill: Bill }>()
const { t } = useI18n()
const pick = useLocalized()
</script>

<template>
  <section class="ord-card p-4" :aria-label="t('bill.title')">
    <h2 class="font-bold text-lg mb-3">{{ t('bill.title') }}</h2>
    <dl class="space-y-1.5 text-sm">
      <div v-if="bill.mode === 'BUFFET'" class="flex justify-between gap-3">
        <dt>{{ t('bill.buffetCharge', { tier: bill.tier?.name ?? '', n: bill.customerCount }) }}</dt>
        <dd class="font-semibold tabular-nums">฿{{ money(bill.buffetCharge) }}</dd>
      </div>
      <template v-if="bill.items.some((l) => !l.isBuffetItem)">
        <p v-if="bill.mode === 'BUFFET'" class="pt-1 text-xs font-semibold text-[var(--ord-muted)]">{{ t('bill.extras') }}</p>
        <div v-for="l in bill.items.filter((x) => !x.isBuffetItem)" :key="l.menuId + l.unitPrice" class="flex justify-between gap-3">
          <dt>{{ pick(l.name, l.nameTh) }} x{{ l.quantity }}</dt>
          <dd class="font-semibold tabular-nums">฿{{ money(l.total) }}</dd>
        </div>
      </template>
      <div class="flex justify-between gap-3 pt-2 border-t border-[var(--ord-border)]">
        <dt>{{ t('bill.subtotal') }}</dt><dd class="tabular-nums">฿{{ money(bill.subtotal) }}</dd>
      </div>
      <div v-if="bill.serviceCharge > 0" class="flex justify-between gap-3">
        <dt>{{ t('bill.serviceCharge') }}</dt><dd class="tabular-nums">฿{{ money(bill.serviceCharge) }}</dd>
      </div>
      <div v-if="bill.discount > 0" class="flex justify-between gap-3">
        <dt>{{ t('bill.discount') }}</dt><dd class="tabular-nums">-฿{{ money(bill.discount) }}</dd>
      </div>
      <div v-if="bill.vat > 0" class="flex justify-between gap-3">
        <dt>{{ t('bill.vat') }}</dt><dd class="tabular-nums">฿{{ money(bill.vat) }}</dd>
      </div>
      <div class="flex justify-between items-baseline gap-3 pt-2 border-t border-[var(--ord-border)]">
        <dt class="font-bold text-base">{{ t('bill.total') }}</dt>
        <dd class="ord-price text-2xl tabular-nums">฿{{ money(bill.total) }}</dd>
      </div>
    </dl>
    <p v-if="bill.pendingCount > 0" class="mt-3 rounded-xl bg-amber-50 text-amber-900 text-sm px-3 py-2">
      {{ t('bill.pendingNote', { n: bill.pendingCount }) }}
    </p>
    <p class="mt-2 text-xs text-[var(--ord-muted)]">{{ t('bill.estimate') }}</p>
  </section>
</template>
