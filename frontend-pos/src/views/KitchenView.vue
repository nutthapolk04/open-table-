<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from "vue";
import { useI18n } from "vue-i18n";
import { ChefHat } from "lucide-vue-next";
import { useKitchenStore } from "../stores/kitchen";
import type { KitchenFilter, KitchenOrderGroup } from "../stores/kitchen";
import { parseApiError } from "../utils/api-error";
import KitchenOrderCard from "../components/KitchenOrderCard.vue";
import KotSlip from "../components/KotSlip.vue";

const store = useKitchenStore();
const { t, locale } = useI18n();

const filter = ref<KitchenFilter>("all");
const now = ref(Date.now());
const busy = ref(false);
const errorMsg = ref<string | null>(null);
let ticker: number | null = null;

const printing = ref<KitchenOrderGroup | null>(null);
const printingReprint = ref(false);

const kitchenName = (k: { name: string; nameEn?: string | null }) =>
  locale.value === "th" ? k.name : k.nameEn || k.name;

const fallbackMode = computed(() => store.selectedKitchen?.serviceMode ?? "waiter");
const slipKitchenName = computed(() =>
  store.selectedKitchen ? `${store.selectedKitchen.code} ${kitchenName(store.selectedKitchen)}` : t("kitchenAdmin.allKitchens"),
);

const counts = computed(() => ({
  all: store.groups.length,
  unprinted: store.groups.filter((g) => g.anyUnprinted).length,
  printed: store.groups.filter((g) => g.printed).length,
}));
const visible = computed(() =>
  store.groups.filter((g) => (filter.value === "unprinted" ? g.anyUnprinted : filter.value === "printed" ? g.printed : true)),
);

const fail = (e: unknown, fallbackKey: string) => {
  const info = parseApiError(e);
  errorMsg.value = info.code === "NETWORK_ERROR" ? t("bills.errors.NETWORK_ERROR") : `${t(fallbackKey)}: ${info.message}`;
};

// ---- printing -------------------------------------------------------------
const printGroup = async (g: KitchenOrderGroup, reprint: boolean) => {
  printing.value = g;
  printingReprint.value = reprint;
  await nextTick();
  try {
    window.print(); // blocks until the print dialog is closed in most browsers
  } catch (e) {
    fail(e, "kitchenAdmin.printFailed");
    printing.value = null;
    return;
  }
  printing.value = null;
  if (!reprint) {
    const ids = g.items.filter((i) => !i.isKitchenPrinted).map((i) => i.id);
    try {
      await store.markPrinted(ids);
    } catch (e) {
      fail(e, "kitchenAdmin.actionFailed");
    }
  }
};

const onPrint = (g: KitchenOrderGroup) => {
  if (busy.value) return;
  busy.value = true;
  errorMsg.value = null;
  void printGroup(g, g.printed).finally(() => (busy.value = false));
};

// ---- auto print -----------------------------------------------------------
// Orders already on screen when auto print is switched on (or the kitchen changes) are not printed.
const autoSeen = new Set<string>();
let needBaseline = true;
let autoRunning = false;

const runAuto = async () => {
  if (autoRunning) return;
  autoRunning = true;
  try {
    for (;;) {
      const next = store.groups.find((g) => g.anyUnprinted && !autoSeen.has(g.orderId));
      if (!next) break;
      autoSeen.add(next.orderId);
      await printGroup(next, false);
    }
  } finally {
    autoRunning = false;
  }
};

watch(
  () => store.groups,
  (groups) => {
    if (needBaseline) {
      groups.forEach((g) => autoSeen.add(g.orderId));
      needBaseline = false;
      return;
    }
    if (store.autoPrint) void runAuto();
  },
);
watch(
  () => store.autoPrint,
  (on) => {
    if (on) {
      store.groups.forEach((g) => autoSeen.add(g.orderId));
    }
  },
);

const onKitchenChange = (e: Event) => {
  const v = (e.target as HTMLSelectElement).value;
  autoSeen.clear();
  needBaseline = true;
  store.setSelectedKitchen(v);
};
const onAutoToggle = (e: Event) => store.setAutoPrint((e.target as HTMLInputElement).checked);

// ---- status actions ---------------------------------------------------------
const run = async (fn: () => Promise<void>) => {
  if (busy.value) return;
  busy.value = true;
  errorMsg.value = null;
  try {
    await fn();
  } catch (e) {
    fail(e, "kitchenAdmin.actionFailed");
  } finally {
    busy.value = false;
  }
};
const onDone = (ids: string[]) => void run(() => store.kitchenDone(ids));
const onServed = (ids: string[]) => void run(() => store.markServed(ids));

onMounted(async () => {
  ticker = window.setInterval(() => (now.value = Date.now()), 30000);
  store.connectSocket();
  try {
    await store.fetchKitchens();
  } catch (e) {
    fail(e, "kitchenAdmin.loadFailed");
  }
  await store.fetchItems();
});
onUnmounted(() => {
  if (ticker) clearInterval(ticker);
  store.disconnectSocket();
});

const tabs: { key: KitchenFilter; label: string }[] = [
  { key: "all", label: "kitchenAdmin.tabs.all" },
  { key: "unprinted", label: "kitchenAdmin.tabs.unprinted" },
  { key: "printed", label: "kitchenAdmin.tabs.printed" },
];
</script>

<template>
  <div class="min-h-screen bg-[#F8FAFC] text-slate-900 font-sans">
    <header class="border-b border-slate-200 bg-white/80 backdrop-blur px-6 py-4 flex flex-wrap items-center gap-x-6 gap-y-3 sticky top-0 z-40">
      <div class="flex items-center gap-4">
        <div class="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-700 flex items-center justify-center shadow-lg shadow-indigo-200">
          <ChefHat class="w-6 h-6 text-white" aria-hidden="true" />
        </div>
        <div>
          <h1 class="text-xl font-black tracking-tight text-slate-800">{{ t("kitchenAdmin.title") }}</h1>
          <p class="flex items-center text-[11px] font-bold mt-0.5" :class="store.socketConnected ? 'text-slate-500' : 'text-rose-600'">
            <span class="w-2 h-2 rounded-full mr-1.5" :class="store.socketConnected ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'"></span>
            {{ store.socketConnected ? t("kitchenAdmin.live") : t("kitchenAdmin.offline") }}
          </p>
        </div>
      </div>

      <div class="flex items-center gap-2">
        <label for="kitchen-select" class="text-sm font-bold text-slate-600">{{ t("kitchenAdmin.kitchen") }}</label>
        <select
          id="kitchen-select"
          :value="store.selectedKitchenId"
          class="bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          @change="onKitchenChange"
        >
          <option value="all">{{ t("kitchenAdmin.allKitchens") }}</option>
          <option v-for="k in store.kitchens" :key="k.id" :value="k.id">
            {{ k.code }} {{ kitchenName(k) }}{{ k.status === "inactive" ? ` (${t("kitchenAdmin.settings.inactive")})` : "" }}
          </option>
        </select>
      </div>

      <div class="flex bg-slate-100 p-1 rounded-2xl border border-slate-200" role="group" :aria-label="t('kitchenAdmin.title')">
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          :aria-pressed="filter === tab.key"
          class="px-4 py-2 rounded-xl text-sm font-black transition-all"
          :class="filter === tab.key ? 'bg-white text-indigo-600 shadow' : 'text-slate-500 hover:text-slate-800'"
          @click="filter = tab.key"
        >
          {{ t(tab.label) }} ({{ counts[tab.key] }})
        </button>
      </div>

      <div class="ml-auto max-w-md">
        <label class="flex items-center gap-2 text-sm font-bold text-slate-700 cursor-pointer">
          <input type="checkbox" class="w-4 h-4 accent-indigo-600" :checked="store.autoPrint" aria-describedby="auto-print-hint" @change="onAutoToggle" />
          {{ t("kitchenAdmin.autoPrint") }}
        </label>
        <p id="auto-print-hint" class="text-[11px] text-slate-500 leading-snug mt-0.5">
          {{ t("kitchenAdmin.autoPrintHint") }} {{ t("kitchenAdmin.autoPrintSkipNote") }}
        </p>
      </div>
    </header>

    <main class="p-6">
      <p v-if="errorMsg" role="alert" class="mb-4 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-bold">{{ errorMsg }}</p>
      <p v-if="store.loadError" role="alert" class="mb-4 px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm font-bold">{{ t("kitchenAdmin.loadFailed") }}</p>

      <div v-if="visible.length" class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-6" aria-live="polite">
        <KitchenOrderCard
          v-for="g in visible"
          :key="g.orderId"
          :group="g"
          :now="now"
          :busy="busy"
          :fallback-mode="fallbackMode"
          @print="onPrint"
          @done="onDone"
          @served="onServed"
        />
      </div>
      <div v-else class="py-32 flex flex-col items-center justify-center text-slate-400 bg-white/60 rounded-3xl border-4 border-dashed border-slate-200">
        <ChefHat class="w-16 h-16 text-indigo-500 mb-4" aria-hidden="true" />
        <h2 class="text-2xl font-black text-slate-400">{{ t("kitchenAdmin.empty") }}</h2>
        <p class="text-sm mt-2 font-semibold">{{ t("kitchenAdmin.emptyHint") }}</p>
      </div>
    </main>

    <KotSlip v-if="printing" :group="printing" :kitchen-name="slipKitchenName" :reprint="printingReprint" />
  </div>
</template>
