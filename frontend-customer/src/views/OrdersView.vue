<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { ClipboardList, Hourglass } from 'lucide-vue-next'
import BillSummary from '../components/BillSummary.vue'
import LanguageSwitch from '../components/LanguageSwitch.vue'
import OrderCard from '../components/OrderCard.vue'
import ServiceButtons from '../components/ServiceButtons.vue'
import SessionHeader from '../components/SessionHeader.vue'
import { useOrderingStore } from '../stores/ordering'

const { t } = useI18n()
const store = useOrderingStore()
</script>

<template>
  <section class="pb-4">
    <div class="px-4 pt-4 flex items-start justify-between gap-3">
      <div>
        <h1 class="ord-title">{{ t('orders.title') }}</h1>
        <p class="text-[var(--ord-muted)] mt-1">{{ t('orders.subtitle') }}</p>
      </div>
      <LanguageSwitch />
    </div>

    <SessionHeader />

    <div class="p-4 space-y-4">
      <div
        v-if="store.pendingCount > 0"
        class="rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-sm font-semibold px-4 py-3 flex items-start gap-3"
        role="status"
      >
        <Hourglass class="w-5 h-5 shrink-0" aria-hidden="true" />
        <div>
          <p>{{ t('submitted.waiting') }}</p>
          <p class="font-medium">{{ t('orders.pendingNotice', { n: store.pendingCount }) }}</p>
        </div>
      </div>

      <ServiceButtons />

      <div v-if="store.loadState === 'loading'" class="space-y-3" aria-hidden="true">
        <div v-for="n in 2" :key="n" class="h-32 rounded-[var(--ord-radius)] bg-[var(--ord-green-tint)] animate-pulse" />
      </div>
      <div v-else-if="!store.orders.length" class="ord-card ord-fade-in p-8 flex flex-col items-center text-center gap-4">
        <ClipboardList class="w-14 h-14 text-[var(--ord-disabled)]" aria-hidden="true" />
        <p class="text-[var(--ord-muted)] font-medium">{{ t('orders.empty') }}</p>
      </div>
      <template v-else>
        <OrderCard v-for="o in store.orders" :key="o.id" :order="o" :buffet="store.isBuffet" />
      </template>

      <BillSummary v-if="store.bill" :bill="store.bill" />
    </div>
  </section>
</template>
