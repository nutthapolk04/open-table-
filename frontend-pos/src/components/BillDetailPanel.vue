<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { Printer, Ban, X } from "lucide-vue-next";
import type { Bill } from "../stores/bills";
import { billTableNumbers, formatDateTime, formatMoney } from "../stores/bills";
import BillStatusChip from "./BillStatusChip.vue";

const props = defineProps<{ bill: Bill }>();
const emit = defineEmits<{ (e: "close"): void; (e: "reprint"): void; (e: "void"): void }>();

const { t, locale } = useI18n();
const tables = computed(() => billTableNumbers(props.bill).join(", "));
const name = (i: { name: string; nameTh?: string | null }) => (locale.value === "th" ? i.nameTh || i.name : i.name);
const subtotal = computed(() => props.bill.buffetCharge + props.bill.itemsSubtotal);
const kindLabel = computed(() => t(`bills.kinds.${props.bill.kind}`));
</script>

<template>
  <section class="bg-white border border-slate-200 rounded-3xl shadow-sm flex flex-col" :aria-label="t('bills.detail.title')">
    <header class="px-6 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
      <div>
        <h2 class="text-xl font-black text-slate-900">{{ bill.billNo }}</h2>
        <p class="text-xs text-slate-500 font-semibold mt-0.5">
          {{ formatDateTime(bill.paidAt ?? bill.createdAt) }} · {{ t("bills.detail.tables") }} {{ tables }}
          <span v-if="bill.lines"> · {{ t("bills.detail.customers", { n: bill.lines.customerCount }) }}</span>
        </p>
        <div class="mt-2"><BillStatusChip :status="bill.status" :kind="bill.kind" /></div>
      </div>
      <button type="button" class="p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100" :aria-label="t('bills.detail.close')" @click="emit('close')">
        <X class="w-5 h-5" aria-hidden="true" />
      </button>
    </header>

    <div class="px-6 py-4 space-y-5 overflow-y-auto">
      <div>
        <h3 class="text-xs font-black uppercase tracking-wider text-slate-400 mb-2">{{ t("bills.detail.items") }}</h3>
        <table class="w-full text-sm">
          <thead class="sr-only">
            <tr><th>{{ t("bills.detail.items") }}</th><th>{{ t("bills.detail.qty") }}</th><th>{{ t("bills.detail.amount") }}</th></tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-if="bill.lines && bill.lines.buffetCharge > 0">
              <td class="py-1.5 font-semibold text-slate-700" colspan="2">{{ t("bills.detail.buffet") }}</td>
              <td class="py-1.5 text-right font-mono">{{ formatMoney(bill.lines.buffetCharge) }}</td>
            </tr>
            <tr v-for="(it, idx) in bill.lines?.items ?? []" :key="idx">
              <td class="py-1.5 font-semibold text-slate-700">{{ name(it) }}</td>
              <td class="py-1.5 text-center font-mono text-slate-500">x{{ it.quantity }}</td>
              <td class="py-1.5 text-right font-mono">{{ formatMoney(it.total) }}</td>
            </tr>
            <tr v-if="!bill.lines || (!bill.lines.items.length && !(bill.lines.buffetCharge > 0))">
              <td colspan="3" class="py-3 text-center text-slate-400">{{ t("bills.detail.noItems") }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <dl class="text-sm space-y-1.5 border-t border-slate-100 pt-4">
        <div class="flex justify-between"><dt class="text-slate-600">{{ t("bills.charges.subtotal") }}</dt><dd class="font-mono">{{ formatMoney(subtotal) }}</dd></div>
        <div v-if="bill.discount > 0" class="flex justify-between">
          <dt class="text-slate-600">{{ bill.discountRate ? t("bills.charges.discountRate", { rate: bill.discountRate }) : t("bills.charges.discount") }}</dt>
          <dd class="font-mono text-rose-600">-{{ formatMoney(bill.discount) }}</dd>
        </div>
        <div class="flex justify-between"><dt class="text-slate-600">{{ t("bills.charges.service", { rate: bill.serviceChargeRate }) }}</dt><dd class="font-mono">{{ formatMoney(bill.serviceCharge) }}</dd></div>
        <div class="flex justify-between"><dt class="text-slate-600">{{ t("bills.charges.vat", { rate: bill.vatRate }) }}</dt><dd class="font-mono">{{ formatMoney(bill.vat) }}</dd></div>
        <div class="flex justify-between text-lg font-black border-t border-slate-200 pt-2 mt-2"><dt>{{ t("bills.charges.total") }}</dt><dd class="font-mono">฿{{ formatMoney(bill.total) }}</dd></div>
      </dl>

      <dl class="text-sm space-y-1.5 border-t border-slate-100 pt-4">
        <div class="flex justify-between"><dt class="text-slate-600">{{ t("bills.detail.payment") }}</dt><dd class="font-bold">{{ kindLabel }}</dd></div>
        <template v-if="bill.kind === 'cash' && bill.status !== 'CANCELLED'">
          <div class="flex justify-between"><dt class="text-slate-600">{{ t("bills.detail.received") }}</dt><dd class="font-mono">{{ formatMoney(bill.received) }}</dd></div>
          <div class="flex justify-between"><dt class="text-slate-600">{{ t("bills.detail.change") }}</dt><dd class="font-mono">{{ formatMoney(bill.change) }}</dd></div>
        </template>
        <div v-if="bill.paidAt" class="flex justify-between"><dt class="text-slate-600">{{ t("bills.detail.paidAt") }}</dt><dd>{{ formatDateTime(bill.paidAt) }}</dd></div>
      </dl>

      <div v-if="bill.status === 'VOIDED'" class="rounded-2xl bg-rose-50 border border-rose-200 p-4 text-sm space-y-1" role="group" :aria-label="t('bills.void.info')">
        <h3 class="font-black text-rose-800">{{ t("bills.void.info") }}</h3>
        <p><span class="font-bold">{{ t("bills.void.reason") }}:</span> {{ bill.voidReason }}</p>
        <p><span class="font-bold">{{ t("bills.void.at") }}:</span> {{ formatDateTime(bill.voidedAt) }}</p>
        <p v-if="bill.voidedBy"><span class="font-bold">{{ t("bills.void.by") }}:</span> {{ bill.voidedBy }}</p>
        <p v-if="bill.refundMethod"><span class="font-bold">{{ t("bills.void.refundMethod") }}:</span> {{ bill.refundMethod }}</p>
      </div>
    </div>

    <footer class="px-6 py-4 border-t border-slate-100 flex flex-wrap gap-3">
      <button type="button" class="flex-1 min-w-40 py-2.5 rounded-xl bg-indigo-600 text-white font-black hover:bg-indigo-700 flex items-center justify-center gap-2" @click="emit('reprint')">
        <Printer class="w-4 h-4" aria-hidden="true" />{{ t("bills.receipt.reprint") }}
      </button>
      <button
        v-if="bill.status === 'PAID'"
        type="button"
        class="flex-1 min-w-40 py-2.5 rounded-xl bg-rose-600 text-white font-black hover:bg-rose-700 flex items-center justify-center gap-2"
        @click="emit('void')"
      >
        <Ban class="w-4 h-4" aria-hidden="true" />{{ t("bills.void.action") }}
      </button>
    </footer>
  </section>
</template>
