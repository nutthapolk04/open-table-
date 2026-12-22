<script setup lang="ts">
import { ref, nextTick, onMounted, onUnmounted } from "vue";
import { useI18n } from "vue-i18n";
import { Receipt, RefreshCw } from "lucide-vue-next";
import { useBillsStore, billTableNumbers, formatMoney, formatTime } from "../stores/bills";
import type { Bill, BillStatus } from "../stores/bills";
import BillStatusChip from "../components/BillStatusChip.vue";
import BillDetailPanel from "../components/BillDetailPanel.vue";
import BillReceipt from "../components/BillReceipt.vue";
import { loadReceiptSettings } from "../utils/receipt";
import VoidBillModal from "../components/VoidBillModal.vue";

const store = useBillsStore();
const { t } = useI18n();

const showVoid = ref(false);
const printing = ref(false);
const detailError = ref(false);

const statusOptions: ("" | BillStatus)[] = ["", "PAID", "VOIDED", "PENDING_PAYMENT", "CANCELLED"];

const open = async (b: Bill) => {
  detailError.value = false;
  try {
    await store.selectBill(b.id);
  } catch (e) {
    console.warn("Failed to load bill", e);
    detailError.value = true;
  }
};

const reprint = async () => {
  await loadReceiptSettings(); // shop name / footer must be loaded before the slip is printed
  printing.value = true;
  await nextTick();
  try {
    window.print();
  } finally {
    printing.value = false;
  }
};

onMounted(() => {
  store.connectSocket();
  void store.fetchBills();
});
onUnmounted(() => store.disconnectSocket());
</script>

<template>
  <div class="min-h-screen bg-app text-slate-900 font-sans">
    <header class="border-b border-slate-200 bg-white px-6 py-4 flex flex-wrap items-center gap-x-6 gap-y-3">
      <div class="flex items-center gap-4">
        <div class="w-12 h-12 rounded-2xl bg-gradient-to-br from-brand-600 to-brand-700 flex items-center justify-center shadow-lg shadow-brand-200">
          <Receipt class="w-6 h-6 text-white" aria-hidden="true" />
        </div>
        <div>
          <h1 class="text-xl font-black text-slate-800 tracking-tight">{{ t("bills.title") }}</h1>
          <p class="text-xs text-slate-500 font-semibold">{{ t("bills.subtitle") }}</p>
        </div>
      </div>

      <div class="flex flex-wrap items-end gap-4 ml-auto">
        <div>
          <label for="bills-date" class="block text-xs font-bold text-slate-500 mb-1">{{ t("bills.date") }}</label>
          <input
            id="bills-date"
            v-model="store.date"
            type="date"
            class="border border-slate-300 rounded-xl px-3 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-brand-500"
            @change="store.fetchBills()"
          />
        </div>
        <div>
          <label for="bills-status" class="block text-xs font-bold text-slate-500 mb-1">{{ t("bills.status") }}</label>
          <select
            id="bills-status"
            v-model="store.status"
            class="border border-slate-300 rounded-xl px-3 py-2 text-sm font-bold bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
            @change="store.fetchBills()"
          >
            <option v-for="s in statusOptions" :key="s" :value="s">{{ s ? t(`bills.statuses.${s}`) : t("bills.allStatus") }}</option>
          </select>
        </div>
        <button type="button" class="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-sm font-black flex items-center gap-2" :disabled="store.loading" @click="store.fetchBills()">
          <RefreshCw class="w-4 h-4" :class="{ 'animate-spin': store.loading }" aria-hidden="true" />{{ t("bills.refresh") }}
        </button>
        <p class="flex items-center text-xs font-bold pb-2.5" :class="store.socketConnected ? 'text-slate-500' : 'text-rose-600'">
          <span class="w-2 h-2 rounded-full mr-1.5" :class="store.socketConnected ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'"></span>
          {{ store.socketConnected ? t("bills.live") : t("bills.offline") }}
        </p>
      </div>
    </header>

    <main class="p-6 grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] items-start">
      <section :aria-label="t('bills.title')">
        <p v-if="store.loadError" role="alert" class="mb-3 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-bold">{{ t("bills.loadFailed") }}</p>
        <p class="text-xs font-bold text-slate-500 mb-2" aria-live="polite">{{ t("bills.count", { n: store.bills.length }) }}</p>
        <div class="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-sm">
          <table class="w-full text-left text-sm">
            <thead class="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th scope="col" class="px-4 py-3">{{ t("bills.columns.billNo") }}</th>
                <th scope="col" class="px-4 py-3">{{ t("bills.columns.time") }}</th>
                <th scope="col" class="px-4 py-3">{{ t("bills.columns.tables") }}</th>
                <th scope="col" class="px-4 py-3">{{ t("bills.columns.kind") }}</th>
                <th scope="col" class="px-4 py-3 text-right">{{ t("bills.columns.total") }}</th>
                <th scope="col" class="px-4 py-3">{{ t("bills.columns.status") }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr
                v-for="b in store.bills"
                :key="b.id"
                class="hover:bg-brand-50/50"
                :class="store.selected?.id === b.id ? 'bg-brand-50' : ''"
              >
                <th scope="row" class="px-4 py-3 font-mono font-bold text-xs">
                  <button type="button" class="underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded" :aria-current="store.selected?.id === b.id" @click="open(b)">
                    {{ b.billNo }}
                  </button>
                </th>
                <td class="px-4 py-3 font-mono text-slate-600">{{ formatTime(b.paidAt ?? b.createdAt) }}</td>
                <td class="px-4 py-3 font-semibold">{{ billTableNumbers(b).join(", ") }}</td>
                <td class="px-4 py-3">{{ t(`bills.kinds.${b.kind}`) }}</td>
                <td class="px-4 py-3 text-right font-mono font-bold" :class="b.status === 'VOIDED' ? 'line-through text-slate-400' : ''">{{ formatMoney(b.total) }}</td>
                <td class="px-4 py-3"><BillStatusChip :status="b.status" :kind="b.kind" /></td>
              </tr>
              <tr v-if="!store.bills.length">
                <td colspan="6" class="px-4 py-16 text-center text-slate-400 font-semibold">{{ t("bills.empty") }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <div class="lg:sticky lg:top-6">
        <p v-if="detailError" role="alert" class="mb-3 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-bold">{{ t("bills.loadFailed") }}</p>
        <BillDetailPanel v-if="store.selected" :bill="store.selected" @close="store.clearSelection()" @reprint="reprint" @void="showVoid = true" />
        <p v-else class="px-6 py-16 text-center text-slate-400 font-semibold bg-white/60 border-2 border-dashed border-slate-200 rounded-3xl">{{ t("bills.selectHint") }}</p>
      </div>
    </main>

    <VoidBillModal v-if="showVoid && store.selected" :bill="store.selected" @close="showVoid = false" />
    <BillReceipt v-if="printing && store.selected" :bill="store.selected" />
  </div>
</template>
