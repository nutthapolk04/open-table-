<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import {
  ArrowLeft,
  Search,
  Minus,
  Plus,
  ShoppingBag,
  Send,
  Trash2,
  History,
  ListChecks,
  XCircle,
  CheckCircle2,
  Timer,
  Utensils,
  ClipboardList,
  ConciergeBell,
} from "lucide-vue-next";
import { usePosStore } from "../stores/pos";
import type { CartItem, SessionMenu, SessionMenuItem, OrderItemRow } from "../stores/pos";
import { isSupervisorError } from "../utils/api-error";
import { remainingMsFor, formatDuration } from "../utils/session";
import { useErrorText } from "../composables/useErrorText";
import CancelReasonModal from "../components/CancelReasonModal.vue";
import ItemStatusChip from "../components/ItemStatusChip.vue";

const route = useRoute();
const router = useRouter();
const store = usePosStore();
const { t } = useI18n();
const errorText = useErrorText();

const viewMode = ref<"timeline" | "summary">("timeline");
const tableId = route.params.id as string;
if (tableId) store.setActiveTable(tableId);

const activeTable = computed(() => store.getTableById(tableId) || null);
const sessionId = computed(() => activeTable.value?.sessionId);

// ---- clock for the buffet countdown
const now = ref(Date.now());
let ticker: number | null = null;

// ---- session menu (what this table may order and how it is charged)
const sessionMenu = ref<SessionMenu | null>(null);
const menuError = ref<string | null>(null);

const loadMenu = async () => {
  if (!sessionId.value) {
    sessionMenu.value = null;
    return;
  }
  try {
    sessionMenu.value = await store.fetchSessionMenu(sessionId.value);
    menuError.value = null;
  } catch (e) {
    menuError.value = errorText(e);
  }
};

onMounted(async () => {
  ticker = window.setInterval(() => (now.value = Date.now()), 15000);
  if (store.tables.length === 0) await store.fetchInitialData();
  else void store.fetchPending();
  if (!store.getTableById(tableId)) {
    router.push("/tables");
    return;
  }
  await loadMenu();
});
onUnmounted(() => {
  if (ticker) clearInterval(ticker);
});
watch(sessionId, () => void loadMenu());

const remaining = computed(() => (activeTable.value ? remainingMsFor(activeTable.value, now.value) : null));

// ---- menu browsing
const categories = computed(() => [{ id: "all", name: t("posModule.all") }, ...(sessionMenu.value?.categories ?? [])]);
const activeCategory = ref("all");
const searchQuery = ref("");

const filteredMenu = computed<SessionMenuItem[]>(() => {
  let items = sessionMenu.value?.items ?? [];
  if (activeCategory.value !== "all") items = items.filter((i) => i.categoryId === activeCategory.value);
  const q = searchQuery.value.trim().toLowerCase();
  if (q) items = items.filter((i) => i.name.toLowerCase().includes(q) || (i.nameTh ?? "").toLowerCase().includes(q));
  return items;
});

// ---- cashier basket
const cart = ref<CartItem[]>([]);
const cartTotal = computed(() => cart.value.reduce((s, i) => s + i.price * i.qty, 0));
const cartQty = (id: string) => cart.value.find((i) => i.id === id)?.qty;

const addToCart = (m: SessionMenuItem) => {
  const existing = cart.value.find((i) => i.id === m.id);
  if (existing) existing.qty++;
  else cart.value.push({ id: m.id, name: m.name, price: m.unitPrice, qty: 1, isBuffetItem: m.isBuffetItem });
};
const updateCartQty = (item: CartItem, delta: number) => {
  item.qty += delta;
  if (item.qty <= 0) cart.value = cart.value.filter((i) => i.id !== item.id);
};

// ---- toast
const toast = ref<{ text: string; type: "success" | "error" } | null>(null);
let toastTimer: number | null = null;
const notify = (text: string, type: "success" | "error" = "error") => {
  toast.value = { text, type };
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.value = null), 5000);
};

const busy = ref(false);

const sendOrderToKitchen = async () => {
  if (cart.value.length === 0 || !sessionId.value || busy.value) return;
  busy.value = true;
  try {
    await store.placeCashierOrder(
      sessionId.value,
      cart.value.map((i) => ({ menuId: i.id, quantity: i.qty, note: i.note?.trim() || undefined })),
    );
    cart.value = [];
    notify(t("order.sentToKitchen"), "success");
  } catch (e) {
    notify(errorText(e));
    void loadMenu(); // sold-out / not-orderable changes
  } finally {
    busy.value = false;
  }
};

// ---- item-level actions
const sendItems = async (ids: string[]) => {
  if (!ids.length || busy.value) return;
  busy.value = true;
  try {
    await store.sendToKitchen(ids);
    notify(t("queue.sentOk", { n: ids.length }), "success");
  } catch (e) {
    notify(errorText(e));
  } finally {
    busy.value = false;
  }
};

const cancelIds = ref<string[]>([]);
const cancelSubject = ref("");
const cancelOpen = ref(false);
const cancelError = ref<string | null>(null);

const cancelNeedsCode = ref(false);

const askCancel = (item: OrderItemRow) => {
  cancelIds.value = [item.id];
  // rejecting a PENDING item needs a reason only; anything already sent needs a supervisor code
  cancelNeedsCode.value = item.status !== "PENDING";
  cancelSubject.value = `${item.quantity}x ${item.menu.name}`;
  cancelError.value = null;
  cancelOpen.value = true;
};
const confirmCancel = async (reason: string, supervisorCode?: string) => {
  busy.value = true;
  cancelError.value = null;
  try {
    await store.cancelItems(cancelIds.value, reason, supervisorCode);
    cancelOpen.value = false;
    notify(t("queue.cancelledOk", { n: cancelIds.value.length }), "success");
  } catch (e) {
    cancelError.value = errorText(e);
    // the item moved on meanwhile (e.g. now in the kitchen): ask for the code next time
    if (!cancelNeedsCode.value && isSupervisorError(e)) cancelNeedsCode.value = true;
  } finally {
    busy.value = false;
  }
};

const toggleSoldOut = async (item: SessionMenuItem) => {
  await store.toggleMenuStatus(item.id, item.status || "AVAILABLE");
  await loadMenu();
};

// ---- derived views of what the table has ordered
const consolidated = computed(() => activeTable.value?.orders ?? []);
const consolidatedTotal = computed(() => consolidated.value.reduce((s, l) => s + l.total, 0));
const orders = computed(() => activeTable.value?.rawOrders ?? []);
const pendingCount = computed(() => activeTable.value?.pendingCount ?? 0);
const pendingIds = (items: OrderItemRow[]) => items.filter((i) => i.status === "PENDING").map((i) => i.id);

// ---- serve (COOKING / SENDING -> SERVED), picked from the order history
const servable = (i: OrderItemRow) => i.status === "COOKING" || i.status === "SENDING";
const selectedServe = ref<string[]>([]);
const servableIds = computed(() => orders.value.flatMap((o) => o.items.filter(servable).map((i) => i.id)));
// drop picks that were served / cancelled meanwhile (other screen, socket refresh)
watch(servableIds, (ids) => {
  selectedServe.value = selectedServe.value.filter((id) => ids.includes(id));
});
const toggleServe = (id: string) => {
  selectedServe.value = selectedServe.value.includes(id) ? selectedServe.value.filter((x) => x !== id) : [...selectedServe.value, id];
};
const allServeSelected = computed(() => servableIds.value.length > 0 && selectedServe.value.length === servableIds.value.length);
const toggleAllServe = () => {
  selectedServe.value = allServeSelected.value ? [] : [...servableIds.value];
};
const serveSelected = async () => {
  const ids = [...selectedServe.value];
  if (!ids.length || busy.value) return;
  busy.value = true;
  try {
    await store.markServed(ids);
    selectedServe.value = [];
    notify(t("order.servedOk", { n: ids.length }), "success");
  } catch (e) {
    notify(errorText(e));
  } finally {
    busy.value = false;
  }
};


const formatTime = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const backToTables = () => router.push("/tables");
</script>

<template>
  <div class="h-full">
    <!-- stable element root (the v-if below would otherwise render a comment root inside <transition mode="out-in">) -->
    <div v-if="activeTable" class="h-full flex flex-col font-sans">
      <div class="bg-white border-b border-slate-200 px-6 h-16 flex items-center justify-between shrink-0 shadow-sm z-10">
        <div class="flex items-center space-x-4">
          <button type="button" :aria-label="t('common.back')" class="p-2 -ml-2 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-all" @click="backToTables">
            <ArrowLeft class="w-6 h-6" aria-hidden="true" />
          </button>
          <h2 class="text-lg font-black text-slate-800">{{ t("posModule.table") }} {{ activeTable.number }}</h2>
        </div>
        <div class="relative w-72">
          <Search class="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" aria-hidden="true" />
          <input v-model="searchQuery" type="search" :aria-label="t('posModule.search')" :placeholder="t('posModule.search')" class="block w-full pl-11 pr-4 py-2.5 border border-slate-200 rounded-xl bg-slate-50 placeholder-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 sm:text-sm transition-all" />
        </div>
      </div>

      <p v-if="toast" role="status" class="px-6 py-2 text-sm font-bold shrink-0" :class="toast.type === 'error' ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'">{{ toast.text }}</p>

      <div class="flex-1 flex overflow-hidden">
        <!-- menu -->
        <div class="flex-1 flex flex-col bg-slate-50 min-w-0">
          <div class="px-6 py-4 overflow-x-auto whitespace-nowrap shrink-0 border-b border-slate-200">
            <div class="flex space-x-2">
              <button v-for="cat in categories" :key="cat.id" type="button" :aria-pressed="activeCategory === cat.id" class="px-4 py-2 rounded-full text-sm font-medium transition-colors" :class="activeCategory === cat.id ? 'bg-brand-600 text-white shadow-sm' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'" @click="activeCategory = cat.id">
                {{ cat.name }}
              </button>
            </div>
          </div>
          <div class="flex-1 overflow-y-auto p-6 hidden-scrollbar">
            <p v-if="menuError" role="alert" class="mb-4 text-sm font-bold text-rose-600">{{ menuError }}</p>
            <p v-else-if="sessionMenu && sessionMenu.items.length === 0" class="text-center text-slate-400 py-16">{{ t("order.noOrderableMenus") }}</p>
            <div class="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
              <div v-for="item in filteredMenu" :key="item.id" class="relative group h-64">
                <button type="button" :aria-label="item.status === 'SOLD_OUT' ? t('order.markAvailable') : t('order.markSoldOut')" class="absolute top-2 right-2 p-2 rounded-xl z-20 transition-all shadow-lg opacity-0 group-hover:opacity-100 focus:opacity-100 bg-white/90 border border-slate-100 text-slate-600 hover:text-brand-600" @click.stop="toggleSoldOut(item)">
                  <XCircle v-if="item.status !== 'SOLD_OUT'" class="w-4 h-4" aria-hidden="true" />
                  <CheckCircle2 v-else class="w-4 h-4" aria-hidden="true" />
                </button>
                <button type="button" :disabled="item.status === 'SOLD_OUT'" :aria-label="`${item.name} ${item.isBuffetItem ? t('queue.buffet') : '฿' + item.unitPrice}`" class="w-full h-full relative rounded-[2rem] overflow-hidden shadow-lg transition-all border-4" :class="item.status === 'SOLD_OUT' ? 'opacity-40 grayscale' : 'hover:scale-[1.02] active:scale-95 border-transparent hover:border-brand-400'" @click="addToCart(item)">
                  <img v-if="item.image && item.image.startsWith('http')" :src="item.image" :alt="item.name" class="w-full h-full object-cover" />
                  <div v-else class="w-full h-full bg-slate-200 flex items-center justify-center text-6xl">{{ item.image || "🍽️" }}</div>

                  <div class="absolute top-4 left-4 z-10 px-3 py-1.5 rounded-xl shadow-md border border-white/50" :class="item.isBuffetItem ? 'bg-emerald-500 text-white' : 'bg-white/90 text-slate-800'">
                    <div class="text-sm font-black leading-none">{{ item.isBuffetItem ? t("queue.buffet") : `฿${item.unitPrice}` }}</div>
                  </div>

                  <div class="absolute bottom-0 inset-x-0 p-4 pt-10 bg-gradient-to-t from-black/80 via-black/40 to-transparent">
                    <h4 class="text-white font-black text-sm leading-tight text-center">{{ item.name }}</h4>
                    <div v-if="item.nameTh" class="text-white/60 text-[10px] font-medium text-center mt-1 truncate">{{ item.nameTh }}</div>
                  </div>

                  <div v-if="item.status === 'SOLD_OUT'" class="absolute inset-0 bg-slate-900/40 flex items-center justify-center">
                    <div class="bg-red-600 text-white font-black text-xs px-5 py-2 rounded-full uppercase tracking-widest -rotate-12">{{ t("order.soldOut") }}</div>
                  </div>

                  <div v-if="cartQty(item.id)" class="absolute top-4 right-4 bg-brand-600 text-white w-7 h-7 rounded-lg flex items-center justify-center font-black text-xs shadow-lg border-2 border-white">{{ cartQty(item.id) }}</div>
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- side panel -->
        <div class="w-[26rem] bg-white border-l border-slate-200 flex flex-col shrink-0">
          <div class="p-5 border-b border-slate-200 bg-brand-50 shrink-0">
            <div class="flex justify-between items-start">
              <div>
                <h3 class="text-xl font-bold text-slate-800">{{ t("posModule.table") }} {{ activeTable.number }}</h3>
                <p class="text-sm text-slate-500">{{ activeTable.zone }}</p>
              </div>
              <span class="bg-brand-100 text-brand-800 text-xs font-bold px-2 py-1 rounded-md">{{ activeTable.pax || 0 }} {{ t("posModule.paxUnit") }}</span>
            </div>
            <div class="mt-3 flex flex-wrap items-center gap-2" data-test="session-mode">
              <span v-if="activeTable.mode === 'BUFFET'" class="inline-flex items-center gap-1.5 text-xs font-black px-2.5 py-1 rounded-lg bg-emerald-600 text-white">
                <Utensils class="w-3.5 h-3.5" aria-hidden="true" />{{ t("session.buffet") }} · {{ activeTable.tierName }}
              </span>
              <span v-else-if="activeTable.mode === 'A_LA_CARTE'" class="inline-flex items-center gap-1.5 text-xs font-black px-2.5 py-1 rounded-lg bg-slate-700 text-white">
                <Utensils class="w-3.5 h-3.5" aria-hidden="true" />{{ t("session.alacarte") }}
              </span>
              <span v-if="remaining !== null" class="inline-flex items-center gap-1.5 text-xs font-black px-2.5 py-1 rounded-lg" :class="remaining === 0 ? 'bg-rose-600 text-white' : remaining < 15 * 60000 ? 'bg-amber-500 text-white' : 'bg-white text-brand-700 border border-brand-200'">
                <Timer class="w-3.5 h-3.5" aria-hidden="true" />
                {{ remaining === 0 ? t("session.timeUp") : t("session.remaining", { time: formatDuration(remaining) }) }}
              </span>
            </div>
            <p v-if="activeTable.mode === 'A_LA_CARTE'" class="mt-2 text-[11px] text-slate-500">{{ t("session.alacarteHint") }}</p>
          </div>

          <router-link v-if="pendingCount > 0" to="/queue" class="mx-4 mt-4 px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-black flex items-center justify-between hover:bg-amber-100 shrink-0">
            <span class="flex items-center gap-2"><ClipboardList class="w-4 h-4" aria-hidden="true" />{{ t("order.pendingBanner", { n: pendingCount }) }}</span>
            <span class="underline">{{ t("order.openQueue") }}</span>
          </router-link>

          <div class="flex-1 overflow-y-auto p-4 space-y-6 hidden-scrollbar">
            <div class="flex p-1 bg-slate-100 rounded-lg" role="tablist">
              <button type="button" role="tab" :aria-selected="viewMode === 'timeline'" class="flex-1 flex items-center justify-center space-x-2 py-2 rounded-md text-xs font-bold transition-all" :class="viewMode === 'timeline' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'" @click="viewMode = 'timeline'">
                <History class="w-3.5 h-3.5" aria-hidden="true" /><span>{{ t("posModule.orderTimeline") }}</span>
              </button>
              <button type="button" role="tab" :aria-selected="viewMode === 'summary'" class="flex-1 flex items-center justify-center space-x-2 py-2 rounded-md text-xs font-bold transition-all" :class="viewMode === 'summary' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'" @click="viewMode = 'summary'">
                <ListChecks class="w-3.5 h-3.5" aria-hidden="true" /><span>{{ t("posModule.orderTotalConsumed") }}</span>
              </button>
            </div>

            <!-- timeline: item-level statuses -->
            <div v-if="viewMode === 'timeline'">
              <p v-if="orders.length === 0" class="text-center text-sm text-slate-400 py-4">{{ t("posModule.noItemsOrdered") }}</p>
              <div v-if="servableIds.length > 0" class="mb-4 p-3 rounded-2xl bg-emerald-50 border border-emerald-100 flex items-center justify-between gap-2" data-test="serve-bar">
                <label class="flex items-center gap-2 text-xs font-bold text-emerald-800 cursor-pointer">
                  <input type="checkbox" class="w-4 h-4 accent-emerald-600" :checked="allServeSelected" :aria-label="t('order.selectAllServable')" @change="toggleAllServe" />
                  {{ t("order.selectToServe") }}
                </label>
                <button type="button" :disabled="selectedServe.length === 0 || busy" class="text-xs font-black px-3 py-2 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5" @click="serveSelected">
                  <ConciergeBell class="w-3.5 h-3.5" aria-hidden="true" />{{ t("order.serveN", { n: selectedServe.length }) }}
                </button>
              </div>
              <div class="space-y-5">
                <section v-for="order in orders" :key="order.id" class="border border-slate-100 rounded-2xl p-3">
                  <header class="flex justify-between items-center mb-2">
                    <span class="text-xs font-bold text-slate-400">
                      {{ formatTime(order.createdAt) }}
                      <span class="ml-1 text-[10px] font-black px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">{{ order.orderedBy === "CASHIER" ? t("order.byCashier") : t("order.byCustomer") }}</span>
                    </span>
                    <button v-if="pendingIds(order.items).length" type="button" :disabled="busy" class="text-[11px] font-black px-2.5 py-1 rounded-lg bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-50 flex items-center gap-1" @click="sendItems(pendingIds(order.items))">
                      <Send class="w-3 h-3" aria-hidden="true" />{{ t("queue.sendAllN", { n: pendingIds(order.items).length }) }}
                    </button>
                  </header>
                  <ul class="space-y-2">
                    <li v-for="item in order.items" :key="item.id" class="flex items-start gap-2">
                      <input v-if="servable(item)" type="checkbox" class="mt-0.5 w-4 h-4 accent-emerald-600 shrink-0" :checked="selectedServe.includes(item.id)" :aria-label="t('order.selectItem', { name: item.menu.name })" @change="toggleServe(item.id)" />
                      <div class="flex-1 min-w-0" :class="item.status === 'CANCELLED' ? 'opacity-60' : ''">
                        <div class="flex items-center gap-2 flex-wrap">
                          <span class="text-xs font-bold text-slate-700">{{ item.quantity }}x</span>
                          <span class="text-xs font-medium text-slate-700" :class="item.status === 'CANCELLED' ? 'line-through' : ''">{{ item.menu.name }}</span>
                          <ItemStatusChip :status="item.status" />
                        </div>
                        <p v-if="item.note" class="text-[10px] italic text-amber-600 leading-tight mt-0.5">{{ item.note }}</p>
                        <p v-if="item.status === 'CANCELLED' && item.cancelReason" class="text-[10px] font-bold text-rose-600 leading-tight mt-0.5">{{ t("order.cancelReason") }}: {{ item.cancelReason }}</p>
                      </div>
                      <span class="text-[11px] font-black whitespace-nowrap mt-0.5" :class="item.isBuffetItem ? 'text-emerald-600' : 'text-slate-700'">{{ item.isBuffetItem ? t("queue.buffet") : `฿${item.price.toLocaleString()}` }}</span>
                      <button v-if="item.status === 'PENDING'" type="button" :disabled="busy" :aria-label="`${t('queue.sendKitchen')} ${item.menu.name}`" class="p-1.5 rounded-lg bg-brand-50 text-brand-600 hover:bg-brand-100 disabled:opacity-50" @click="sendItems([item.id])">
                        <Send class="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button v-if="item.status !== 'CANCELLED'" type="button" :disabled="busy" :aria-label="`${item.status === 'PENDING' ? t('queue.reject') : t('order.voidItem')} ${item.menu.name}`" class="p-1.5 rounded-lg text-rose-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-50" @click="askCancel(item)">
                        <Trash2 class="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  </ul>
                </section>
              </div>
            </div>

            <!-- summary -->
            <div v-else-if="consolidated.length > 0" class="bg-brand-50/50 border border-brand-100 rounded-2xl overflow-hidden">
              <table class="w-full text-sm">
                <thead>
                  <tr class="bg-brand-100/50 text-brand-900 border-b border-brand-100">
                    <th class="text-left px-4 py-3 font-black uppercase text-[10px] tracking-widest">{{ t("posModule.menuItem") }}</th>
                    <th class="text-center px-2 py-3 font-black uppercase text-[10px] tracking-widest w-14">{{ t("posModule.qty") }}</th>
                    <th class="text-right px-4 py-3 font-black uppercase text-[10px] tracking-widest">{{ t("posModule.amount") }}</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-brand-100 text-brand-900 font-medium">
                  <tr v-for="line in consolidated" :key="line.key">
                    <td class="px-4 py-3 text-xs">{{ line.name }}</td>
                    <td class="px-2 py-3 text-center font-bold text-brand-600 font-mono">{{ line.qty }}</td>
                    <td class="px-4 py-3 text-right font-black text-xs">{{ line.isBuffetItem ? t("queue.buffet") : `฿${line.total.toLocaleString()}` }}</td>
                  </tr>
                </tbody>
              </table>
              <div class="p-4 bg-brand-100/30 border-t border-brand-100 flex justify-between items-center">
                <span class="text-[10px] font-black uppercase text-brand-400 tracking-widest">{{ t("order.extrasTotal") }}</span>
                <span class="text-lg font-black text-brand-700">฿{{ consolidatedTotal.toLocaleString() }}</span>
              </div>
            </div>
            <p v-else class="text-center text-sm text-slate-400 py-4">{{ t("posModule.noItemsOrdered") }}</p>

            <!-- basket -->
            <div>
              <h4 class="text-xs font-bold text-brand-600 uppercase tracking-wider mb-3 flex items-center"><ShoppingBag class="w-3 h-3 mr-1" aria-hidden="true" /> {{ t("posModule.newItems") }}</h4>
              <div v-if="cart.length === 0" class="text-center py-8 text-slate-400 text-sm border-2 border-dashed border-slate-200 rounded-xl">{{ t("posModule.emptyCart") }}</div>
              <div v-else class="space-y-4">
                <div v-for="item in cart" :key="'new-' + item.id" class="flex flex-col p-3 bg-brand-50/50 rounded-lg border border-brand-100">
                  <div class="flex justify-between items-start mb-2">
                    <span class="font-bold text-brand-900 leading-tight pr-2">{{ item.name }}</span>
                    <span class="font-bold" :class="item.isBuffetItem ? 'text-emerald-600' : 'text-brand-700'">{{ item.isBuffetItem ? t("queue.buffet") : `฿${item.price * item.qty}` }}</span>
                  </div>
                  <div class="flex items-center justify-between">
                    <span class="text-xs text-brand-400 font-medium">{{ item.isBuffetItem ? t("queue.buffet") : t("order.perUnit", { price: item.price }) }}</span>
                    <div class="flex items-center space-x-3 bg-white border border-brand-100 rounded-md px-1 py-1">
                      <button type="button" :aria-label="t('order.decrease')" class="p-1 text-slate-400 hover:text-brand-600 hover:bg-brand-50 rounded transition-colors" @click="updateCartQty(item, -1)"><Minus class="w-3 h-3" aria-hidden="true" /></button>
                      <span class="font-bold text-brand-900 w-4 text-center text-sm" aria-live="polite">{{ item.qty }}</span>
                      <button type="button" :aria-label="t('order.increase')" class="p-1 text-slate-400 hover:text-brand-600 hover:bg-brand-50 rounded transition-colors" @click="updateCartQty(item, 1)"><Plus class="w-3 h-3" aria-hidden="true" /></button>
                    </div>
                  </div>
                  <input v-model="item.note" type="text" :aria-label="t('posModule.addNote')" :placeholder="t('posModule.addNote')" class="mt-2 w-full bg-white/50 border border-brand-100 rounded-lg px-3 py-1.5 text-xs text-brand-900 placeholder-brand-300 outline-none focus:bg-white focus:ring-1 focus:ring-brand-300 transition-all" />
                </div>
              </div>
            </div>
          </div>

          <div class="p-4 border-t border-slate-200 bg-white shrink-0">
            <div class="flex justify-between items-end mb-3 pr-2">
              <span class="text-sm font-medium text-slate-500">{{ t("order.extrasTotal") }}</span>
              <div class="text-2xl font-black text-brand-600">฿{{ cartTotal.toLocaleString() }}</div>
            </div>
            <button type="button" :disabled="cart.length === 0 || busy" class="w-full py-3 px-4 rounded-xl font-bold flex items-center justify-center transition-all shadow-sm" :class="cart.length > 0 && !busy ? 'bg-brand-600 text-white hover:bg-brand-700 hover:shadow-md' : 'bg-slate-100 text-slate-400 cursor-not-allowed'" @click="sendOrderToKitchen">
              <Send class="w-4 h-4 mr-2" aria-hidden="true" />{{ t("posModule.sendOrder") }}
            </button>
          </div>
        </div>
      </div>

      <CancelReasonModal v-model="cancelOpen" :subject="cancelSubject" :busy="busy" :error="cancelError" :needs-supervisor="cancelNeedsCode" @confirm="confirmCancel" />
    </div>
  </div>
</template>

<style scoped>
.hidden-scrollbar::-webkit-scrollbar { display: none; }
.hidden-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
</style>
