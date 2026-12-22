<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from "vue";
import { useI18n } from "vue-i18n";
import { ClipboardList, Send, XCircle, Clock, Volume2, VolumeX, Inbox, StickyNote } from "lucide-vue-next";
import { usePosStore } from "../stores/pos";
import type { PendingOrder } from "../stores/pos";
import { isSoundEnabled, setSoundEnabled, playBeep } from "../utils/beep";
import { minutesSince } from "../utils/session";
import { parseApiError } from "../utils/api-error";
import CancelReasonModal from "../components/CancelReasonModal.vue";
import ServiceRequestsPanel from "../components/ServiceRequestsPanel.vue";
import JoinRequestsPanel from "../components/JoinRequestsPanel.vue";
import { FEATURES } from "../utils/features";

const store = usePosStore();
const { t } = useI18n();

const now = ref(Date.now());
let ticker: number | null = null;
const soundOn = ref(isSoundEnabled());
const flash = ref(false);
let flashTimer: number | null = null;
const selected = ref<Set<string>>(new Set());
const busy = ref(false);
const message = ref<{ text: string; type: "error" | "success" } | null>(null);

onMounted(() => {
  void store.refreshAll();
  ticker = window.setInterval(() => (now.value = Date.now()), 15000);
});
onUnmounted(() => {
  if (ticker) clearInterval(ticker);
  if (flashTimer) clearTimeout(flashTimer);
});

// Visual flash whenever a new customer order / service request arrives.
watch(
  () => store.newOrderSignal,
  () => {
    flash.value = true;
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = window.setTimeout(() => (flash.value = false), 2500);
  },
);

// Drop selections that no longer exist (sent / cancelled from another screen).
watch(
  () => store.pendingOrders,
  (orders) => {
    const alive = new Set(orders.flatMap((o) => o.items.map((i) => i.id)));
    const next = new Set([...selected.value].filter((id) => alive.has(id)));
    if (next.size !== selected.value.size) selected.value = next;
  },
);

const toggleSound = () => {
  soundOn.value = !soundOn.value;
  setSoundEnabled(soundOn.value);
  if (soundOn.value) playBeep("order"); // also confirms the speaker works
};

interface TableGroup {
  tableId: string;
  tableNumber: string;
  zone: string;
  orders: PendingOrder[];
  oldest: number;
}

// Grouped by table, tables ordered by their oldest waiting order.
const groups = computed<TableGroup[]>(() => {
  const map = new Map<string, TableGroup>();
  for (const order of store.pendingOrders) {
    if (order.items.length === 0) continue;
    const table = order.session.table;
    const ts = new Date(order.createdAt).getTime();
    const g = map.get(table.id) ?? {
      tableId: table.id,
      tableNumber: table.number,
      zone: table.zone?.name ?? "",
      orders: [],
      oldest: ts,
    };
    g.orders.push(order);
    g.oldest = Math.min(g.oldest, ts);
    map.set(table.id, g);
  }
  const list = [...map.values()];
  list.forEach((g) => g.orders.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()));
  return list.sort((a, b) => a.oldest - b.oldest);
});

const waitClass = (iso: string) => {
  const m = minutesSince(iso, now.value);
  return m >= 10 ? "text-rose-600" : m >= 5 ? "text-orange-500" : "text-slate-500";
};

const itemIds = (order: PendingOrder) => order.items.map((i) => i.id);
const selectedIn = (order: PendingOrder) => order.items.filter((i) => selected.value.has(i.id)).map((i) => i.id);

const toggle = (id: string) => {
  const next = new Set(selected.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  selected.value = next;
};
const toggleAllIn = (order: PendingOrder) => {
  const ids = itemIds(order);
  const all = ids.every((id) => selected.value.has(id));
  const next = new Set(selected.value);
  ids.forEach((id) => (all ? next.delete(id) : next.add(id)));
  selected.value = next;
};

const show = (text: string, type: "error" | "success" = "error") => {
  message.value = { text, type };
  window.setTimeout(() => {
    if (message.value?.text === text) message.value = null;
  }, 5000);
};

const send = async (ids: string[]) => {
  if (ids.length === 0 || busy.value) return;
  busy.value = true;
  try {
    await store.sendToKitchen(ids);
    show(t("queue.sentOk", { n: ids.length }), "success");
  } catch (e) {
    show(t("queue.actionFailed", { msg: parseApiError(e).message }));
  } finally {
    busy.value = false;
  }
};

// ---- reject / cancel with reason
const cancelTarget = ref<{ ids: string[]; subject: string } | null>(null);
const cancelOpen = ref(false);
const cancelError = ref<string | null>(null);

const askCancel = (ids: string[], tableNumber: string) => {
  if (ids.length === 0) return;
  cancelTarget.value = { ids, subject: `${t("posModule.table")} ${tableNumber} · ${t("queue.itemsCount", { n: ids.length })}` };
  cancelError.value = null;
  cancelOpen.value = true;
};

const confirmCancel = async (reason: string) => {
  if (!cancelTarget.value) return;
  busy.value = true;
  cancelError.value = null;
  try {
    await store.cancelItems(cancelTarget.value.ids, reason);
    cancelOpen.value = false;
    show(t("queue.cancelledOk", { n: cancelTarget.value.ids.length }), "success");
  } catch (e) {
    cancelError.value = parseApiError(e).message;
  } finally {
    busy.value = false;
  }
};
</script>

<template>
  <div class="h-full overflow-y-auto bg-slate-50">
    <div class="max-w-[1500px] mx-auto p-8 grid grid-cols-1 xl:grid-cols-[1fr_24rem] gap-8 items-start">
      <section aria-labelledby="queue-title" class="min-w-0">
        <header
          class="flex items-center justify-between mb-6 rounded-3xl bg-white border px-6 py-4 shadow-sm transition-all duration-300"
          :class="flash ? 'border-amber-400 ring-4 ring-amber-300/60 animate-pulse' : 'border-slate-200'"
        >
          <div class="flex items-center gap-4">
            <div class="w-12 h-12 rounded-2xl bg-brand-600 text-white flex items-center justify-center shadow-lg">
              <ClipboardList class="w-6 h-6" aria-hidden="true" />
            </div>
            <div>
              <h1 id="queue-title" class="text-xl font-black text-slate-800">{{ t("queue.title") }}</h1>
              <p class="text-xs font-bold text-slate-400">
                {{ t("queue.summary", { items: store.pendingItemCount, tables: groups.length }) }}
                <span class="mx-1">·</span>
                <span :class="store.socketConnected ? 'text-emerald-600' : 'text-rose-500'">{{ store.socketConnected ? t("queue.live") : t("queue.offline") }}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            :aria-pressed="soundOn"
            :aria-label="soundOn ? t('queue.soundOn') : t('queue.soundOff')"
            class="flex items-center gap-2 px-4 py-2 rounded-xl border text-xs font-black transition-colors"
            :class="soundOn ? 'bg-brand-50 border-brand-200 text-brand-700' : 'bg-slate-100 border-slate-200 text-slate-500'"
            @click="toggleSound"
          >
            <Volume2 v-if="soundOn" class="w-4 h-4" aria-hidden="true" />
            <VolumeX v-else class="w-4 h-4" aria-hidden="true" />
            {{ soundOn ? t("queue.soundOn") : t("queue.soundOff") }}
          </button>
        </header>

        <p
          v-if="message"
          role="status"
          class="mb-4 px-4 py-3 rounded-xl text-sm font-bold"
          :class="message.type === 'error' ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'"
        >{{ message.text }}</p>

        <div v-if="groups.length === 0" class="py-24 flex flex-col items-center text-slate-400 bg-white rounded-3xl border-2 border-dashed border-slate-200">
          <Inbox class="w-14 h-14 mb-4 opacity-40" aria-hidden="true" />
          <p class="font-black text-slate-500">{{ t("queue.empty") }}</p>
          <p class="text-sm">{{ t("queue.emptySub") }}</p>
        </div>

        <div class="space-y-6" aria-live="polite">
          <article
            v-for="g in groups"
            :key="g.tableId"
            :aria-label="`${t('posModule.table')} ${g.tableNumber}`"
            class="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden"
          >
            <header class="px-6 py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
              <div class="flex items-baseline gap-3">
                <h2 class="text-3xl font-black text-slate-900">{{ t("posModule.table") }} {{ g.tableNumber }}</h2>
                <span class="text-xs font-black text-slate-500 bg-slate-200/60 px-2 py-0.5 rounded-md">{{ g.zone }}</span>
              </div>
              <button
                v-if="g.orders.length > 1"
                type="button"
                :disabled="busy"
                class="px-4 py-2 rounded-xl text-xs font-black bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-50 flex items-center gap-2"
                @click="send(g.orders.flatMap(itemIds))"
              >
                <Send class="w-4 h-4" aria-hidden="true" />{{ t("queue.sendTable") }}
              </button>
            </header>

            <div class="divide-y divide-slate-100">
              <div v-for="order in g.orders" :key="order.id" class="p-6">
                <div class="flex items-center justify-between mb-3">
                  <div class="flex items-center gap-3 text-sm font-bold" :class="waitClass(order.createdAt)">
                    <Clock class="w-4 h-4" aria-hidden="true" />
                    {{ t("queue.waitingMin", { m: minutesSince(order.createdAt, now) }) }}
                    <span class="text-xs font-medium text-slate-400">
                      ({{ new Date(order.createdAt).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" }) }})
                    </span>
                  </div>
                  <label class="flex items-center gap-2 text-xs font-bold text-slate-500 cursor-pointer">
                    <input
                      type="checkbox"
                      class="w-4 h-4 accent-brand-600"
                      :checked="itemIds(order).every((id) => selected.has(id))"
                      @change="toggleAllIn(order)"
                    />
                    {{ t("queue.selectAll") }}
                  </label>
                </div>

                <ul class="space-y-2 mb-4">
                  <li v-for="item in order.items" :key="item.id">
                    <label class="flex items-start gap-3 p-3 rounded-2xl border cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-brand-300" :class="selected.has(item.id) ? 'bg-brand-50 border-brand-300' : 'border-slate-100 hover:bg-slate-50'">
                      <input type="checkbox" class="w-5 h-5 mt-1 accent-brand-600" :checked="selected.has(item.id)" @change="toggle(item.id)" />
                      <span class="w-9 h-9 shrink-0 rounded-xl bg-slate-900 text-white font-black flex items-center justify-center">{{ item.quantity }}</span>
                      <span class="flex-1 min-w-0">
                        <span class="block font-bold text-slate-800 leading-tight">{{ item.menu.name }}</span>
                        <span v-if="item.note" class="mt-1 inline-flex items-center gap-1 text-xs font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-md">
                          <StickyNote class="w-3 h-3" aria-hidden="true" />{{ item.note }}
                        </span>
                      </span>
                      <span class="text-sm font-black whitespace-nowrap" :class="item.isBuffetItem ? 'text-emerald-600' : 'text-slate-800'">
                        {{ item.isBuffetItem ? t("queue.buffet") : `฿${item.price.toLocaleString()}` }}
                      </span>
                    </label>
                  </li>
                </ul>

                <div class="flex flex-wrap gap-2 justify-end">
                  <button
                    type="button"
                    :disabled="busy"
                    class="px-4 py-2.5 rounded-xl text-xs font-black bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 disabled:opacity-50 flex items-center gap-2"
                    @click="askCancel(selectedIn(order).length ? selectedIn(order) : itemIds(order), g.tableNumber)"
                  >
                    <XCircle class="w-4 h-4" aria-hidden="true" />
                    {{ selectedIn(order).length ? t("queue.rejectSelected", { n: selectedIn(order).length }) : t("queue.rejectAll") }}
                  </button>
                  <button
                    v-if="selectedIn(order).length && selectedIn(order).length < order.items.length"
                    type="button"
                    :disabled="busy"
                    class="px-4 py-2.5 rounded-xl text-xs font-black bg-white text-brand-700 border border-brand-300 hover:bg-brand-50 disabled:opacity-50 flex items-center gap-2"
                    @click="send(selectedIn(order))"
                  >
                    <Send class="w-4 h-4" aria-hidden="true" />{{ t("queue.sendSelected", { n: selectedIn(order).length }) }}
                  </button>
                  <button
                    type="button"
                    :disabled="busy"
                    class="px-5 py-2.5 rounded-xl text-xs font-black bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-50 flex items-center gap-2 shadow-md"
                    @click="send(itemIds(order))"
                  >
                    <Send class="w-4 h-4" aria-hidden="true" />{{ t("queue.sendAll") }}
                  </button>
                </div>
              </div>
            </div>
          </article>
        </div>
      </section>

      <aside class="xl:sticky xl:top-8 space-y-6">
        <JoinRequestsPanel v-if="FEATURES.joinRequestsPanel" :now="now" />
        <ServiceRequestsPanel :now="now" />
      </aside>
    </div>

    <CancelReasonModal
      v-model="cancelOpen"
      :subject="cancelTarget?.subject ?? ''"
      :busy="busy"
      :error="cancelError"
      @confirm="confirmCancel"
    />
  </div>
</template>
