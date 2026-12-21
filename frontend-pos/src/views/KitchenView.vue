<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from "vue";
import { useI18n } from "vue-i18n";
import {
  ChefHat,
  Timer,
  CheckCircle2,
  LayoutGrid,
  History,
  Truck,
  UtensilsCrossed,
  Info,
} from "lucide-vue-next";
import { usePosStore } from "../stores/pos";
import type { KitchenItem, OrderItemRow } from "../stores/pos";
import { minutesSince } from "../utils/session";
import { parseApiError } from "../utils/api-error";
import ItemStatusChip from "../components/ItemStatusChip.vue";

const store = usePosStore();
const { t } = useI18n();

const filter = ref<"active" | "history">("active");
const now = ref(Date.now());
let ticker: number | null = null;
const busy = ref(false);
const errorMsg = ref<string | null>(null);

onMounted(() => {
  void store.refreshAll();
  ticker = window.setInterval(() => (now.value = Date.now()), 30000);
});
onUnmounted(() => {
  if (ticker) clearInterval(ticker);
});

interface KitchenCard {
  orderId: string;
  tableNumber: string;
  zone: string;
  sentAt: string;
  items: KitchenItem[];
}

// Only items the cashier sent (COOKING / SENDING), grouped per order, oldest first.
const cards = computed<KitchenCard[]>(() => {
  const map = new Map<string, KitchenCard>();
  for (const item of store.kitchenItems) {
    const table = item.order.session.table;
    const sentAt = item.sentToKitchenAt ?? item.createdAt;
    const card = map.get(item.orderId) ?? {
      orderId: item.orderId,
      tableNumber: table.number,
      zone: table.zone?.name ?? "",
      sentAt,
      items: [],
    };
    card.items.push(item);
    if (new Date(sentAt).getTime() < new Date(card.sentAt).getTime()) card.sentAt = sentAt;
    map.set(item.orderId, card);
  }
  const list = [...map.values()];
  list.forEach((c) => c.items.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)));
  return list.sort((a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime() || a.orderId.localeCompare(b.orderId));
});

// "Served" tab: served items still on an open table (kitchen history for the current service).
const servedItems = computed(() => {
  const rows: { item: OrderItemRow; tableNumber: string; zone: string }[] = [];
  for (const table of store.tables) {
    for (const order of table.rawOrders) {
      for (const item of order.items) {
        if (item.status === "SERVED") rows.push({ item, tableNumber: table.number, zone: table.zone });
      }
    }
  }
  return rows
    .sort((a, b) => new Date(b.item.servedAt ?? b.item.createdAt).getTime() - new Date(a.item.servedAt ?? a.item.createdAt).getTime())
    .slice(0, 50);
});

const severity = (iso: string) => {
  const m = minutesSince(iso, now.value);
  return m < 10 ? "low" : m < 20 ? "medium" : "high";
};
const cardClass = (card: KitchenCard) => {
  const s = severity(card.sentAt);
  return s === "high"
    ? "bg-rose-50 border-rose-200"
    : s === "medium"
      ? "bg-orange-50/60 border-orange-200"
      : "bg-white border-slate-200";
};

const run = async (fn: () => Promise<void>) => {
  if (busy.value) return;
  busy.value = true;
  errorMsg.value = null;
  try {
    await fn();
  } catch (e) {
    errorMsg.value = parseApiError(e).message;
  } finally {
    busy.value = false;
  }
};

const sending = (items: KitchenItem[]) => {
  const ids = items.filter((i) => i.status === "COOKING").map((i) => i.id);
  if (ids.length) void run(() => store.markSending(ids));
};
const served = (items: KitchenItem[]) => {
  const ids = items.map((i) => i.id);
  if (ids.length) void run(() => store.markServed(ids));
};
</script>

<template>
  <div class="min-h-screen bg-[#F8FAFC] text-slate-900 font-sans">
    <header class="h-24 border-b border-slate-200 bg-white/70 backdrop-blur-3xl flex items-center justify-between px-10 sticky top-0 z-50">
      <div class="flex items-center space-x-6">
        <div class="relative">
          <div class="w-14 h-14 rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-700 flex items-center justify-center shadow-xl shadow-indigo-200 rotate-3">
            <ChefHat class="w-7 h-7 text-white" aria-hidden="true" />
          </div>
          <div v-if="cards.length > 0" class="absolute -top-1 -right-1 min-w-6 h-6 px-1 bg-rose-500 rounded-full border-2 border-white flex items-center justify-center text-[10px] font-black text-white shadow-lg">{{ cards.length }}</div>
        </div>
        <div>
          <h1 class="text-2xl font-[950] tracking-tight text-slate-800 italic uppercase">{{ t("kitchenModule.kds") }} <span class="text-indigo-600">KDS</span></h1>
          <div class="flex items-center text-[10px] font-black tracking-[0.2em] uppercase mt-0.5" :class="store.socketConnected ? 'text-slate-400' : 'text-rose-500'">
            <span class="w-2 h-2 rounded-full mr-2" :class="store.socketConnected ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'"></span>
            {{ store.socketConnected ? t("kitchenModule.online") : t("queue.offline") }}
          </div>
        </div>
      </div>

      <div class="flex bg-slate-100 p-1.5 rounded-[24px] border border-slate-200/50 shadow-inner" role="tablist">
        <button
          type="button"
          role="tab"
          :aria-selected="filter === 'active'"
          class="px-8 py-3 rounded-2xl font-[900] text-xs uppercase tracking-widest transition-all flex items-center"
          :class="filter === 'active' ? 'bg-white text-indigo-600 shadow-xl shadow-slate-200' : 'text-slate-500 hover:text-slate-800'"
          @click="filter = 'active'"
        >
          <LayoutGrid class="w-4 h-4 mr-2" aria-hidden="true" />
          {{ t("kitchenModule.activeOrders") }} ({{ cards.length }})
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="filter === 'history'"
          class="px-8 py-3 rounded-2xl font-[900] text-xs uppercase tracking-widest transition-all flex items-center ml-1"
          :class="filter === 'history' ? 'bg-white text-slate-800 shadow-xl shadow-slate-200 border border-slate-200/50' : 'text-slate-500 hover:text-slate-800'"
          @click="filter = 'history'"
        >
          <History class="w-4 h-4 mr-2" aria-hidden="true" />
          {{ t("kitchenModule.status.served") }}
        </button>
      </div>

      <div class="hidden xl:flex flex-col items-end">
        <span class="text-slate-400 text-[10px] font-black uppercase tracking-widest leading-none">{{ t("kitchenModule.serverTime") }}</span>
        <span class="text-slate-800 font-mono text-xl font-black mt-1">{{ new Date(now).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" }) }}</span>
      </div>
    </header>

    <main class="p-10">
      <p v-if="errorMsg" role="alert" class="mb-6 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-bold">{{ errorMsg }}</p>

      <div v-if="filter === 'active'">
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-8" aria-live="polite">
          <article
            v-for="card in cards"
            :key="card.orderId"
            :aria-label="`${t('posModule.table')} ${card.tableNumber}`"
            class="rounded-[32px] overflow-hidden flex flex-col border-2 shadow-xl"
            :class="cardClass(card)"
          >
            <div class="p-6 pb-4 border-b border-black/[0.04]">
              <div class="flex justify-between items-center mb-3">
                <span class="px-2.5 py-1 rounded-lg bg-black/5 text-black/60 text-[10px] font-[900] uppercase tracking-[0.15em]">{{ card.zone }}</span>
                <span class="flex items-center text-sm font-black font-mono px-3 py-1.5 rounded-2xl bg-white/70 border border-black/[0.05]" :class="severity(card.sentAt) === 'high' ? 'text-rose-600' : severity(card.sentAt) === 'medium' ? 'text-orange-500' : 'text-slate-500'">
                  <Timer class="w-4 h-4 mr-2" aria-hidden="true" />{{ minutesSince(card.sentAt, now) }}m
                </span>
              </div>
              <h2 class="text-5xl font-[1000] text-slate-900 italic tracking-tighter leading-none"><span class="text-indigo-600">T</span>{{ card.tableNumber }}</h2>
            </div>

            <ul class="flex-1 p-4 space-y-3 overflow-y-auto max-h-[380px]">
              <li v-for="item in card.items" :key="item.id" class="bg-white/70 rounded-2xl p-3 border border-white shadow-sm">
                <div class="flex items-start gap-3">
                  <span class="w-10 h-10 shrink-0 rounded-xl bg-indigo-600 text-white flex items-center justify-center text-lg font-[1000]">{{ item.quantity }}</span>
                  <div class="flex-1 min-w-0">
                    <p class="text-lg font-[900] leading-tight text-slate-800">{{ item.menu.name }}</p>
                    <ItemStatusChip :status="item.status" class="mt-1" />
                    <p v-if="item.note" class="mt-2 text-rose-700 bg-rose-100/60 border border-rose-200 px-2 py-1 rounded-lg text-[11px] font-black flex items-center">
                      <Info class="w-3.5 h-3.5 mr-1.5 shrink-0" aria-hidden="true" />{{ item.note }}
                    </p>
                  </div>
                </div>
                <div class="grid grid-cols-2 gap-2 mt-3">
                  <button
                    type="button"
                    :disabled="busy || item.status !== 'COOKING'"
                    class="py-2.5 rounded-xl text-xs font-black bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
                    @click="sending([item])"
                  >
                    <Truck class="w-4 h-4" aria-hidden="true" />{{ t("kitchenModule.status.sending") }}
                  </button>
                  <button
                    type="button"
                    :disabled="busy"
                    class="py-2.5 rounded-xl text-xs font-black bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-1.5"
                    @click="served([item])"
                  >
                    <UtensilsCrossed class="w-4 h-4" aria-hidden="true" />{{ t("kitchenModule.status.doneServed") }}
                  </button>
                </div>
              </li>
            </ul>

            <div v-if="card.items.length > 1" class="p-4 pt-0 grid grid-cols-2 gap-2">
              <button type="button" :disabled="busy || !card.items.some((i) => i.status === 'COOKING')" class="py-3 rounded-2xl text-[11px] font-black uppercase tracking-wider bg-sky-100 text-sky-800 hover:bg-sky-200 disabled:opacity-40" @click="sending(card.items)">
                {{ t("kitchenModule.sendingAll") }}
              </button>
              <button type="button" :disabled="busy" class="py-3 rounded-2xl text-[11px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 hover:bg-emerald-200 disabled:opacity-40" @click="served(card.items)">
                {{ t("kitchenModule.servedAll") }}
              </button>
            </div>
          </article>
        </div>

        <div v-if="cards.length === 0" class="py-40 flex flex-col items-center justify-center text-slate-400 bg-white/50 rounded-[60px] border-[6px] border-dashed border-slate-200/50 mt-10">
          <ChefHat class="w-20 h-20 text-indigo-600 mb-6" aria-hidden="true" />
          <h2 class="text-3xl font-[1000] uppercase tracking-[0.3em] text-slate-300 italic">{{ t("kitchenModule.emptyTitle") }}</h2>
          <p class="text-sm mt-4 font-bold opacity-70">{{ t("kitchenModule.emptySubtitle") }}</p>
        </div>
      </div>

      <div v-else class="bg-white border-2 border-slate-200/60 rounded-[40px] overflow-hidden shadow-xl">
        <table class="w-full text-left">
          <thead>
            <tr class="text-[11px] font-black text-slate-400 uppercase tracking-[0.2em]">
              <th class="px-8 py-5">{{ t("kitchenModule.tableHeaders.table") }}</th>
              <th class="px-8 py-5">{{ t("kitchenModule.tableHeaders.items") }}</th>
              <th class="px-8 py-5 text-right">{{ t("kitchenModule.tableHeaders.servedAt") }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="row in servedItems" :key="row.item.id">
              <td class="px-8 py-4 font-black text-slate-800">T-{{ row.tableNumber }} <span class="text-[10px] text-slate-400 ml-2">{{ row.zone }}</span></td>
              <td class="px-8 py-4 text-sm font-bold text-slate-700"><span class="text-indigo-600 mr-2">{{ row.item.quantity }}x</span>{{ row.item.menu.name }}</td>
              <td class="px-8 py-4 text-right font-mono text-xs text-slate-600">
                <CheckCircle2 class="w-4 h-4 inline mr-1 text-emerald-500" aria-hidden="true" />
                {{ new Date(row.item.servedAt ?? row.item.createdAt).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" }) }}
              </td>
            </tr>
            <tr v-if="servedItems.length === 0">
              <td colspan="3" class="px-8 py-12 text-center text-slate-400 text-sm">{{ t("kitchenModule.noServed") }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </main>
  </div>
</template>
