<!-- <script> tag here -->
<script setup lang="ts">
/// <reference types="vite/client" />
import { ref, computed, watch, onMounted, onUnmounted } from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { Monitor, UserPlus, Receipt, Printer, ArrowRightLeft, GitMerge, Users, Sparkles, Minus, Plus, Bell, Info, Check, Library, ClipboardList, Utensils, Timer, Link2, Unlink, DoorClosed, Pencil, QrCode, X } from "lucide-vue-next";
import QrcodeVue from "qrcode.vue";
import { usePosStore } from "../stores/pos";
import CheckoutModal from "../components/CheckoutModal.vue";
import TableDialog from "../components/TableDialog.vue";
import type { Table } from "../stores/pos";
import { remainingMsFor, formatDuration } from "../utils/session";
import { useErrorText } from "../composables/useErrorText";
import { parseApiError } from "../utils/api-error";
import { statusStyle, type TableStatus } from "../utils/tableStatus";

const router = useRouter();
const store = usePosStore();
const { t } = useI18n();
const errorText = useErrorText();

const now = ref(Date.now());
let clock: number | null = null;
onMounted(() => {
  clock = window.setInterval(() => (now.value = Date.now()), 15000);
});
onUnmounted(() => {
  if (clock) clearInterval(clock);
});

const getStatusColor = (status: TableStatus) => statusStyle[status]?.badge ?? "bg-slate-50 text-slate-500 border-slate-200";

const getStatusLabel = (status: string) => {
  const key = `posModule.status.${status}`;
  return t(key);
};

// Active Table interaction
const activeTable = computed(() => store.activeTable);
const pax = ref(2);
const selectedZone = ref<string | null>(null);

const setActiveTable = (id: string | null) => {
  store.setActiveTable(id);
};

// Open-table choice: buffet (with a tier) or à la carte (no tier).
const openMode = ref<"BUFFET" | "A_LA_CARTE">("BUFFET");
const selectedTierId = ref<string | null>(null);

watch(() => store.tiers, (newTiers) => {
  if (newTiers.length > 0 && !newTiers.some((x) => x.id === selectedTierId.value)) {
    selectedTierId.value = newTiers[0].id;
  }
  if (newTiers.length === 0) openMode.value = "A_LA_CARTE";
}, { immediate: true });

type NoticeType = "success" | "error" | "warning";
const notification = ref<{ show: boolean; message: string; type: NoticeType }>({ show: false, message: "", type: "error" });
const showNotification = (msg: string, type: NoticeType = "error") => {
  notification.value = { show: true, message: msg, type };
};
const noticeTitle = computed(() =>
  notification.value.type === "error" ? t("common.errorTitle") : notification.value.type === "success" ? t("common.successTitle") : t("common.noticeTitle"),
);
const dialogOpen = (get: () => boolean, set: (v: boolean) => void) => computed({ get, set });
const notificationOpen = dialogOpen(() => notification.value.show, (v) => (notification.value.show = v));

const confirmModal = ref({ show: false, title: "", message: "", onConfirm: () => {} });
const showConfirm = (title: string, message: string, onConfirm: () => void) => {
  confirmModal.value = { show: true, title, message, onConfirm };
};
const confirmOpen = dialogOpen(() => confirmModal.value.show, (v) => (confirmModal.value.show = v));

const seatsOf = (tb: Table | null) => Math.max(1, tb?.seats ?? 4);
// keep the guest stepper within the table's seats whenever another table is picked
watch(
  () => activeTable.value?.id,
  () => {
    const cap = seatsOf(activeTable.value);
    if (pax.value > cap) pax.value = cap;
    editPax.value = activeTable.value?.pax ?? 1;
  },
);
const incPax = () => {
  if (pax.value < seatsOf(activeTable.value)) pax.value++;
};

const openTable = async () => {
  if (!activeTable.value) return;
  const tierId = openMode.value === "BUFFET" ? selectedTierId.value : null;
  if (openMode.value === "BUFFET" && !tierId) {
    showNotification(t("session.pickTier"), 'warning');
    return;
  }
  try {
    await store.openTable(activeTable.value.id, Math.min(pax.value, seatsOf(activeTable.value)), tierId);
  } catch (err) {
    if (parseApiError(err).code === "TABLE_OCCUPIED") {
      showNotification(t("errors.TABLE_OCCUPIED"), 'warning');
    } else {
      showNotification(t("session.openFailed") + ": " + errorText(err), 'error');
    }
  }
};

const goToOrderList = () => {
  if (activeTable.value) {
    router.push(`/order/${activeTable.value.id}`);
  }
};

// Checkout flow
const frontendCustomerUrl = import.meta.env.VITE_CUSTOMER_FRONTEND_URL || "http://localhost:5175";
const showCheckoutModal = ref(false);
const openCheckout = () => {
  if (activeTable.value) {
    combineBillIds.value = [];
    showCheckoutModal.value = true;
  }
};

const handleCheckoutSuccess = () => {
  // The server already closed the session and billed it; just reload.
  void store.refreshAll();
};

const copyOrderLink = () => {
  if (activeTable.value?.sessionId) {
    const link = `${frontendCustomerUrl}/table/${activeTable.value.sessionId}`;
    navigator.clipboard.writeText(link);
    showNotification(t("posModule.linkCopied"), "success");
  }
};


const tablesByZoneAll = computed(() => {
  const groups: Record<string, Table[]> = {};
  store.zones.forEach(zone => {
    const zoneTables = store.tables.filter(t => t.zone === zone.name);
    if (zoneTables.length > 0) {
      groups[zone.name] = zoneTables;
    }
  });
  return groups;
});

const orderTotal = computed(() =>
  (activeTable.value?.orders ?? []).reduce((sum, line) => sum + line.total, 0),
);
const MAX_SUMMARY_LINES = 5;
const visibleOrders = computed(() => (activeTable.value?.orders ?? []).slice(0, MAX_SUMMARY_LINES));
const hiddenOrderCount = computed(() => Math.max(0, (activeTable.value?.orders?.length ?? 0) - MAX_SUMMARY_LINES));
const remaining = computed(() => (activeTable.value ? remainingMsFor(activeTable.value, now.value) : null));

const tablesByZone = computed(() => {
  const groups: Record<string, Table[]> = {};
  
  // Use store.zones to maintain the creation order from backend
  store.zones.forEach(zone => {
    if (selectedZone.value && zone.name !== selectedZone.value) return;
    
    const zoneTables = store.tables.filter(t => t.zone === zone.name);
    if (zoneTables.length > 0) {
      groups[zone.name] = zoneTables;
    }
  });

  return groups;
});

// Zone expansion state
const TABLES_PER_ZONE = 5;

const goToZoneTables = (zone: string) => {
  router.push(`/tables/zone/${encodeURIComponent(zone)}`);
};

const getVisibleTables = (tables: Table[]) => {
  return tables.slice(0, TABLES_PER_ZONE);
};

const isPrinting = ref(false);
const handlePrintQr = async () => {
  isPrinting.value = true;
  // Wait for next tick and a small delay for QR to render
  setTimeout(() => {
    window.print();
    isPrinting.value = false;
  }, 500);
};

// ---- Group labels: tables combined with "รวมโต๊ะ" share a groupId; show a small G1, G2... badge
const groupLabel = computed(() => {
  const ids = [...new Set(store.tables.map((x) => x.groupId).filter((g): g is string => !!g))].sort();
  return new Map(ids.map((id, i) => [id, i + 1]));
});
const groupNo = (tb: Table) => (tb.groupId ? groupLabel.value.get(tb.groupId) : undefined);
const groupMates = computed(() =>
  activeTable.value?.groupId ? store.tables.filter((x) => x.groupId === activeTable.value?.groupId && x.id !== activeTable.value?.id) : [],
);
const isQrPending = (tb: Table) => !!tb.sessionId && store.qrPendingSessionIds.includes(tb.sessionId);

const isOpenTable = (tb: Table) => tb.status === "OCCUPIED" && !!tb.sessionId;
/** other open tables the cashier can bill / group with this one */
const otherOpenTables = computed(() => store.tables.filter((x) => isOpenTable(x) && x.sessionId !== activeTable.value?.sessionId));

// ---- Move table: only free tables (FREE, or CLEANING with no session)
const showMoveModal = ref(false);
const selectedMoveTableId = ref("");
const availableToMove = computed(() => store.tables.filter((x) => (x.status === "FREE" || x.status === "CLEANING") && !x.sessionId));

const handleMoveTableClick = () => {
  selectedMoveTableId.value = "";
  showMoveModal.value = true;
};
const confirmMoveTable = async () => {
  if (!activeTable.value?.sessionId || !selectedMoveTableId.value) return;
  const target = selectedMoveTableId.value;
  try {
    await store.moveTable(activeTable.value.sessionId, target);
    showMoveModal.value = false;
    setActiveTable(target);
    showNotification(t("posModule.movedOk"), "success");
  } catch (err) {
    showMoveModal.value = false;
    showNotification(errorText(err), "error");
  }
};

// ---- Combine bills (รวมบิล) and combine tables (รวมโต๊ะ): pick other open tables
const showCombineBillModal = ref(false);
const showCombineTableModal = ref(false);
const pickedSessionIds = ref<string[]>([]);
const combineBillIds = ref<string[]>([]);
const combineBusy = ref(false);

const preselectGroup = () => {
  const gid = activeTable.value?.groupId;
  pickedSessionIds.value = gid ? otherOpenTables.value.filter((x) => x.groupId === gid).map((x) => x.sessionId as string) : [];
};
const handleCombineBillClick = () => {
  preselectGroup();
  showCombineBillModal.value = true;
};
const handleCombineTableClick = () => {
  preselectGroup();
  showCombineTableModal.value = true;
};
const togglePicked = (sessionId: string) => {
  pickedSessionIds.value = pickedSessionIds.value.includes(sessionId)
    ? pickedSessionIds.value.filter((x) => x !== sessionId)
    : [...pickedSessionIds.value, sessionId];
};

// รวมบิล: one combined bill, paid once through the same checkout modal
const goCombinedCheckout = () => {
  if (pickedSessionIds.value.length === 0) return;
  combineBillIds.value = [...pickedSessionIds.value];
  showCombineBillModal.value = false;
  showCheckoutModal.value = true;
};

// รวมโต๊ะ: only groups the tables (orders and bills stay per table)
const confirmCombineTables = async () => {
  if (!activeTable.value?.sessionId || pickedSessionIds.value.length === 0 || combineBusy.value) return;
  combineBusy.value = true;
  try {
    await store.combineTables(activeTable.value.sessionId, pickedSessionIds.value);
    showCombineTableModal.value = false;
    showNotification(t("posModule.combinedOk"), "success");
  } catch (err) {
    showCombineTableModal.value = false;
    showNotification(errorText(err), "error");
  } finally {
    combineBusy.value = false;
  }
};
const ungroup = async () => {
  if (!activeTable.value?.sessionId) return;
  try {
    await store.ungroupTable(activeTable.value.sessionId);
    showNotification(t("posModule.ungroupedOk"), "success");
  } catch (err) {
    showNotification(errorText(err), "error");
  }
};

// ---- Guests on an open table (1..seats)
const editPax = ref(1);
const paxChanged = computed(() => editPax.value !== (activeTable.value?.pax ?? editPax.value));
watch(() => activeTable.value?.pax, (v) => {
  if (v) editPax.value = v;
});
const incEditPax = () => {
  if (editPax.value < seatsOf(activeTable.value)) editPax.value++;
};
const savePax = async () => {
  if (!activeTable.value?.sessionId || !paxChanged.value) return;
  try {
    await store.updateGuests(activeTable.value.sessionId, editPax.value);
    showNotification(t("posModule.guestsSaved"), "success");
  } catch (err) {
    editPax.value = activeTable.value?.pax ?? 1;
    showNotification(errorText(err), "error");
  }
};

// ---- Close an empty table (UPOS "ปิดโต๊ะ"): only when nothing was ordered; differs from paying
const hasOrderedItems = computed(() =>
  (activeTable.value?.rawOrders ?? []).some((o) => o.items.some((i) => i.status !== "CANCELLED")),
);
const canCloseEmpty = computed(() => !!activeTable.value?.sessionId && activeTable.value.status === "OCCUPIED" && !hasOrderedItems.value);
const showCloseModal = ref(false);
const closeBusy = ref(false);
const confirmCloseTable = async () => {
  if (!activeTable.value?.sessionId || closeBusy.value) return;
  closeBusy.value = true;
  try {
    await store.closeEmptyTable(activeTable.value.sessionId);
    showCloseModal.value = false;
    showNotification(t("posModule.closedOk"), "success");
  } catch (err) {
    showCloseModal.value = false;
    showNotification(errorText(err), "error"); // e.g. HAS_ITEMS if an order arrived meanwhile
  } finally {
    closeBusy.value = false;
  }
};

const cleanTable = async () => {
  if (activeTable.value && activeTable.value.status === "CLEANING") {
    showConfirm(t("posModule.cleanConfirmTitle"), t("posModule.cleanConfirmBody", { n: activeTable.value.number }), async () => {
      try {
        await store.markTableCleaned(activeTable.value!.id);
        showNotification(t("posModule.cleanDone"), "success");
      } catch (err) {
        showNotification(errorText(err), "error");
      }
    });
  }
};
</script>

<template>
  <div class="h-full">
    <!-- single root: a fragment root cannot be animated by <transition mode="out-in"> in App.vue (leave never ends -> blank page) -->
    <div class="h-full flex" style="overflow: hidden;">
      <div class="flex-1 min-w-0 p-6 overflow-y-auto hidden-scrollbar">
        <div class="flex justify-between items-center mb-8">
          <div>
            <h2 class="text-2xl font-bold text-navy">{{ t("posModule.tableOverview") }}</h2>
            <p class="text-sm text-slate-500 mt-1">{{ t("posModule.liveStatus") }}</p>
            <ul class="flex flex-wrap gap-3 mt-3 text-xs font-semibold text-slate-600" aria-hidden="true">
              <li v-for="st in (['FREE', 'OCCUPIED', 'CLEANING'] as const)" :key="st" class="inline-flex items-center gap-1.5"><span class="w-3 h-3 rounded-full" :class="statusStyle[st].bar"></span>{{ getStatusLabel(st) }}</li>
            </ul>
          </div>
          <div class="relative bg-white rounded-xl shadow-sm border border-slate-200">
            <select 
              v-model="selectedZone"
              class="w-48 pl-4 pr-10 py-2.5 text-sm font-semibold text-slate-700 bg-transparent focus:outline-none focus:ring-2 focus:ring-brand-500 rounded-xl appearance-none cursor-pointer"
              style="background-image: url('data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22292.4%22%20height%3D%22292.4%22%3E%3Cpath%20fill%3D%22%2364748b%22%20d%3D%22M287%2069.4a17.6%2017.6%200%200%200-13-5.4H18.4c-5%200-9.3%201.8-12.9%205.4A17.6%2017.6%200%200%200%200%2082.2c0%205%201.8%209.3%205.4%2012.9l128%20127.9c3.6%203.6%207.8%205.4%2012.8%205.4s9.2-1.8%2012.8-5.4L287%2095c3.5-3.5%205.4-7.8%205.4-12.8%200-5-1.9-9.2-5.5-12.8z%22%2F%3E%3C%2Fsvg%3E'); background-repeat: no-repeat, repeat; background-position: right .7em top 50%, 0 0; background-size: .65em auto, 100%;"
            >
              <option :value="null">{{ t("posModule.allZones") }}</option>
              <option 
                v-for="zone in Object.keys(tablesByZoneAll)" 
                :key="zone"
                :value="zone"
              >
                {{ zone }}
              </option>
            </select>
          </div>
        </div>
        <div v-if="store.error" class="mb-4 p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 font-medium">
          {{ store.error }}
          <button type="button" class="ml-4 underline" @click="store.fetchInitialData">{{ t("posModule.retry") }}</button>
        </div>

        <div v-if="!store.loading && Object.keys(tablesByZone).length === 0" class="flex flex-col items-center justify-center py-24 text-slate-400">
          <Monitor class="w-16 h-16 opacity-10 mb-4" />
          <h3 class="text-xl font-bold text-slate-400">{{ t("posModule.noZones") }}</h3>
          <p class="mt-2">{{ t("posModule.noZonesHint") }}</p>
        </div>

        <div class="space-y-12">
          <div v-for="(tables, zone) in tablesByZone" :key="zone">
            <h3 class="text-lg font-bold text-navy mb-4 flex items-center">
              <span class="w-1.5 h-6 rounded bg-brand-600 mr-3"></span>
              {{ zone }}
              <span class="ml-3 text-xs font-medium text-slate-500">{{ t("posModule.tablesCount", { n: tables.length }) }}</span>
              <button v-if="tables.length > TABLES_PER_ZONE" type="button" class="ml-4 px-4 py-1.5 text-xs font-bold bg-brand-100 text-brand-700 rounded-lg hover:bg-brand-200 transition-all active:scale-95" @click="goToZoneTables(zone as string)">
                {{ t("posModule.viewAllTables", { n: tables.length }) }}
              </button>
            </h3>
            <div class="grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-4">
              <div v-for="table in getVisibleTables(tables)" :key="table.id"
                class="card group cursor-pointer hover:shadow-lg hover:-translate-y-1 transform transition-all duration-200 relative border-2 rounded-2xl"
                :class="[statusStyle[table.status].card, activeTable?.id === table.id ? 'ring-4 ring-brand-200 !border-brand-600' : '']"
                role="button" tabindex="0" :aria-pressed="activeTable?.id === table.id"
                :aria-label="`${t('posModule.table')} ${table.number} ${getStatusLabel(table.status)}`"
                @click="setActiveTable(table.id)" @keydown.enter.prevent="setActiveTable(table.id)" @keydown.space.prevent="setActiveTable(table.id)">
                <div class="absolute left-0 top-0 bottom-0 w-1.5" :class="statusStyle[table.status].bar"></div>
                <div class="p-5 pl-6">
                  <div class="flex justify-between items-start mb-5">
                    <div class="flex flex-col">
                      <span class="text-3xl font-bold tracking-tight" :class="statusStyle[table.status].num">{{ table.number }}</span>
                      <span v-if="table.status === 'OCCUPIED'" class="text-[10px] font-bold text-busy-700 tracking-widest mt-0.5">{{ t("posModule.activeSession") }}</span>
                      <span class="flex flex-wrap gap-1 mt-1">
                        <span v-if="groupNo(table)" class="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-teal-100 text-teal-800" data-test="group-badge"><Link2 class="w-3 h-3" aria-hidden="true" />{{ t("posModule.groupBadge", { g: groupNo(table) }) }}</span>
                        <span v-if="isQrPending(table)" class="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800"><QrCode class="w-3 h-3" aria-hidden="true" />{{ t("posModule.qrWaitingBadge") }}</span>
                      </span>
                    </div>
                    <span :class="['text-xs font-semibold px-2.5 py-1 rounded-lg border whitespace-nowrap', getStatusColor(table.status)]">
                      {{ getStatusLabel(table.status) }}
                    </span>
                  </div>

                  <div class="flex items-center justify-between">
                    <div class="px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5"
                      :class="table.status === 'OCCUPIED' ? 'bg-busy-600 text-white' : 'bg-slate-100 text-slate-600'">
                      <Users class="w-3.5 h-3.5" aria-hidden="true" />
                      <span v-if="table.pax">{{ table.pax }}/{{ table.seats }}</span>
                      <span v-else>{{ table.seats }}</span>
                    </div>
                    <div v-if="table.status === 'OCCUPIED'" class="flex items-center gap-1 text-sm font-bold text-busy-700 font-mono whitespace-nowrap" :title="t('posModule.elapsedTime')">
                      <Timer class="w-3.5 h-3.5" aria-hidden="true" />{{ table.time }}
                    </div>
                    <UserPlus v-else class="w-5 h-5 text-slate-300" aria-hidden="true" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <aside class="w-[30%] min-w-[340px] max-w-[420px] shrink-0 my-4 mr-4 bg-white rounded-2xl shadow-sm flex flex-col overflow-hidden" data-test="table-panel">
        <div v-if="!activeTable" class="flex-1 flex flex-col p-5">
          <h3 class="text-lg font-bold text-navy">{{ t("posModule.selectATable") }}</h3>
          <div class="flex-1 flex items-center justify-center text-center px-6">
            <p class="text-sm text-slate-400">{{ t("posModule.tapToView") }}</p>
          </div>
        </div>
        <div v-else class="flex-1 flex flex-col overflow-hidden min-h-0">
          <div class="px-5 py-4 bg-white border-b border-slate-200 flex items-start justify-between gap-3">
            <div class="min-w-0">
              <h3 class="text-[26px] leading-tight font-bold text-navy truncate">{{ t("posModule.table") }} {{ activeTable?.number }}</h3>
              <p class="text-sm text-slate-500 truncate">{{ t("posModule.zoneLabel") }} {{ activeTable?.zone }}</p>
            </div>
            <button type="button" :aria-label="t('common.close')" class="shrink-0 w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" @click="setActiveTable(null)"><X class="w-5 h-5" aria-hidden="true" /></button>
          </div>
          <div class="p-5 space-y-3 custom-scrollbar" style="flex: 1; overflow-y: auto; min-height: 0;">
            <div v-if="activeTable.status === 'FREE' || activeTable.status === 'CLEANING'" class="space-y-3">
              <button v-if="activeTable.status === 'CLEANING'" type="button" @click="cleanTable" class="w-full bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl h-[52px] flex items-center justify-center gap-2 text-base font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 focus-visible:ring-offset-2">
                <Sparkles class="w-5 h-5" aria-hidden="true" />
                <span>{{ t("posModule.cleanDone") }}</span>
              </button>
              <template v-if="activeTable.status === 'FREE'">
              <div class="p-4 rounded-xl border border-slate-200">
                <p id="open-guests-label" class="text-sm text-slate-500 text-center mb-3">{{ t("posModule.adults") }}</p>
                <div class="flex items-center justify-center gap-5" role="group" aria-labelledby="open-guests-label">
                  <button type="button" :disabled="pax <= 1" :aria-label="t('order.decrease')" @click="pax > 1 ? pax-- : null" class="w-11 h-11 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-30 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                    <Minus class="w-5 h-5" aria-hidden="true" />
                  </button>
                  <span class="text-[40px] leading-none font-bold text-navy min-w-[3ch] text-center" aria-live="polite">{{ pax }}</span>
                  <button type="button" :disabled="pax >= seatsOf(activeTable)" :aria-label="t('order.increase')" @click="incPax" class="w-11 h-11 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-30 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                    <Plus class="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>
                <p class="mt-3 text-xs text-slate-400 text-center" data-test="capacity">{{ t("posModule.capacity", { n: seatsOf(activeTable) }) }}</p>
              </div>

              <fieldset class="p-4 rounded-xl border border-slate-200">
                <legend class="sr-only">{{ t("session.mode") }}</legend>
                <p class="text-xs text-slate-500 mb-2" aria-hidden="true">{{ t("session.mode") }}</p>
                <div class="grid grid-cols-2 gap-2">
                  <label class="flex items-center justify-center text-center px-2 py-2.5 rounded-lg border text-xs font-bold cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-[#6366F1]/40" :class="[openMode === 'BUFFET' ? 'border-[#6366F1] bg-[#6366F1]/10 text-[#4F46E5]' : 'border-slate-200 bg-white text-slate-500', store.tiers.length === 0 ? 'opacity-40 cursor-not-allowed' : '']">
                    <input v-model="openMode" type="radio" name="open-mode" value="BUFFET" class="sr-only" :disabled="store.tiers.length === 0" />
                    {{ t("session.buffetOption") }}
                  </label>
                  <label class="flex items-center justify-center text-center px-2 py-2.5 rounded-lg border text-xs font-bold cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-[#6366F1]/40" :class="openMode === 'A_LA_CARTE' ? 'border-[#6366F1] bg-[#6366F1]/10 text-[#4F46E5]' : 'border-slate-200 bg-white text-slate-500'">
                    <input v-model="openMode" type="radio" name="open-mode" value="A_LA_CARTE" class="sr-only" />
                    {{ t("session.alacarteOption") }}
                  </label>
                </div>
                <div v-if="openMode === 'BUFFET'" class="mt-3">
                  <label for="tier-select" class="block text-xs text-slate-500 mb-1">{{ t("posModule.buffetTier") }}</label>
                  <select id="tier-select" v-model="selectedTierId" class="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500">
                    <option v-for="tier in store.tiers" :key="tier.id" :value="tier.id">{{ t("posModule.tierOption", { name: tier.name, price: tier.price, min: tier.duration }) }}</option>
                  </select>
                </div>
                <p v-else class="mt-3 text-xs text-slate-400">{{ t("session.alacarteHint") }}</p>
              </fieldset>

              <button type="button" @click="openTable" class="w-full bg-[#6366F1] hover:bg-[#4F46E5] text-white rounded-xl h-[52px] flex items-center justify-center gap-2 text-base font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1]/50 focus-visible:ring-offset-2">
                <UserPlus class="w-5 h-5" aria-hidden="true" />
                <span>{{ t("posModule.openTable") }}</span>
              </button>
              </template>
            </div>
            <div v-else-if="activeTable.status === 'OCCUPIED'" class="space-y-3">
              <p v-if="activeTable.mode === 'BUFFET' || remaining !== null" class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500" data-test="session-info">
                <span class="inline-flex items-center gap-1"><Utensils class="w-3.5 h-3.5" aria-hidden="true" />{{ activeTable.mode === "BUFFET" ? `${t("session.buffet")} · ${activeTable.tierName ?? ""}` : t("session.alacarte") }}</span>
                <span v-if="remaining !== null" class="inline-flex items-center gap-1" :class="remaining === 0 ? 'text-red-600 font-semibold' : ''"><Timer class="w-3.5 h-3.5" aria-hidden="true" />{{ remaining === 0 ? t("session.timeUp") : t("session.remaining", { time: formatDuration(remaining) }) }}</span>
              </p>
              <div v-else class="text-xs text-slate-500 inline-flex items-center gap-1"><Utensils class="w-3.5 h-3.5" aria-hidden="true" />{{ t("session.alacarte") }}</div>
              <div v-if="activeTable.groupId" class="p-3 rounded-xl bg-teal-50 border border-teal-100 flex items-center justify-between gap-2" data-test="group-info">
                <p class="text-xs font-bold text-teal-800 flex items-center gap-1.5"><Link2 class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />{{ t("posModule.groupWith", { tables: groupMates.map((x) => x.number).join(", ") }) }}</p>
                <button type="button" class="shrink-0 flex items-center gap-1 text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-white border border-teal-200 text-teal-700 hover:bg-teal-100" @click="ungroup"><Unlink class="w-3 h-3" aria-hidden="true" />{{ t("posModule.ungroup") }}</button>
              </div>
              <router-link v-if="activeTable.pendingCount > 0" to="/queue" class="px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-center justify-between hover:bg-amber-100">
                <span class="flex items-center gap-2"><ClipboardList class="w-4 h-4" aria-hidden="true" />{{ t("order.pendingBanner", { n: activeTable.pendingCount }) }}</span>
                <span class="underline">{{ t("order.openQueue") }}</span>
              </router-link>

              <!-- customer ordering link / QR -->
              <div class="p-4 bg-[#EDE9FE] rounded-xl flex flex-col items-center">
                <p class="text-sm font-bold text-[#5B21B6] mb-3">{{ t("posModule.customerOrdering") }}</p>
                <div class="bg-white p-2 rounded-lg mb-3">
                  <qrcode-vue v-if="activeTable.sessionId" :value="`${frontendCustomerUrl}/table/${activeTable.sessionId}`" :size="110" level="H" render-as="svg" />
                </div>
                <button type="button" @click="handlePrintQr" class="w-full h-10 flex items-center justify-center gap-2 bg-emerald-500 text-white rounded-lg hover:bg-emerald-600 transition-colors font-bold text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 focus-visible:ring-offset-2">
                  <Printer class="w-4 h-4" aria-hidden="true" />
                  <span>{{ t("posModule.checkout.printQr") }}</span>
                </button>
                <p class="text-[11px] text-[#5B21B6]/80 mt-2 text-center">{{ t("posModule.checkout.printQrSub") }}</p>
              </div>

              <div class="grid grid-cols-2 gap-3">
                <button type="button" class="h-12 flex items-center justify-center gap-2 text-sm font-bold text-[#4F46E5] bg-[#6366F1]/10 hover:bg-[#6366F1]/20 rounded-xl transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1]/50" @click="handleMoveTableClick">
                  <ArrowRightLeft class="w-4 h-4" aria-hidden="true" />
                  <span>{{ t('posModule.moveTable') }}</span>
                </button>
                <button type="button" class="h-12 flex items-center justify-center gap-2 text-sm font-bold text-emerald-600 bg-emerald-500/10 hover:bg-emerald-500/20 rounded-xl transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400" @click="handleCombineTableClick">
                  <GitMerge class="w-4 h-4" aria-hidden="true" />
                  <span>{{ t('posModule.combineTable') }}</span>
                </button>
              </div>
              <button type="button" class="w-full h-12 flex items-center justify-center gap-2 text-sm font-bold text-pink-600 bg-pink-500/10 hover:bg-pink-500/20 rounded-xl transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-400" @click="handleCombineBillClick">
                <Library class="w-4 h-4" aria-hidden="true" />
                <span>{{ t('posModule.combineBill') }}</span>
              </button>

              <!-- สรุปรายการอาหาร -->
              <section class="rounded-xl border border-slate-200 bg-white p-4" aria-labelledby="order-summary-h">
                <div class="flex justify-between items-center">
                  <h4 id="order-summary-h" class="text-sm font-bold text-navy">{{ t("posModule.orderSummary") }}</h4>
                  <span class="text-sm font-bold text-navy"><span class="sr-only">{{ t("posModule.totalLabel") }} </span>฿{{ orderTotal }}</span>
                </div>
                <div v-if="activeTable?.orders && activeTable?.orders.length > 0" class="mt-3 space-y-1.5">
                  <div v-for="item in visibleOrders" :key="item.key" class="flex justify-between gap-2 text-sm text-slate-500">
                    <span class="truncate">{{ item.qty }}× {{ item.name }}</span>
                    <span class="font-bold text-navy shrink-0">{{ item.isBuffetItem ? t("queue.buffet") : `฿${item.total}` }}</span>
                  </div>
                  <p v-if="hiddenOrderCount > 0" class="text-xs text-slate-400 pt-1">{{ t("posModule.moreItems", { n: hiddenOrderCount }) }}</p>
                </div>
                <p v-else class="mt-3 text-sm text-slate-400 text-center py-2">{{ t("posModule.noItemsOrdered") }}</p>
              </section>

              <button type="button" @click="goToOrderList" class="w-full bg-amber-500 hover:bg-amber-600 text-white rounded-xl h-[52px] font-bold text-base transition-colors flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2">
                <Utensils class="w-5 h-5" aria-hidden="true" /><span>{{ t("posModule.manageOrders") }}</span>
              </button>
              <button v-if="hasOrderedItems" type="button" @click="openCheckout" class="w-full bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl h-[52px] flex items-center justify-center gap-2 transition-colors font-bold text-base focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 focus-visible:ring-offset-2">
                <Receipt class="w-5 h-5" aria-hidden="true" />
                <span>{{ t("posModule.pay") }}</span>
              </button>
              <template v-else>
                <div class="grid gap-3" :class="canCloseEmpty ? 'grid-cols-2' : 'grid-cols-1'">
                  <button v-if="canCloseEmpty" type="button" class="h-[52px] flex items-center justify-center gap-2 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 font-bold text-base transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400" data-test="close-empty" @click="showCloseModal = true">
                    <DoorClosed class="w-5 h-5" aria-hidden="true" /><span>{{ t("posModule.closeTable") }}</span>
                  </button>
                  <button type="button" @click="openCheckout" class="h-[52px] bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl flex items-center justify-center gap-2 transition-colors font-bold text-base focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 focus-visible:ring-offset-2">
                    <Receipt class="w-5 h-5" aria-hidden="true" />
                    <span>{{ t("posModule.pay") }}</span>
                  </button>
                </div>
                <p v-if="canCloseEmpty" class="text-[11px] text-slate-400 leading-snug">{{ t("posModule.closeTableExplain") }}</p>
              </template>

              <!-- guests on this open table: 1..seats -->
              <div class="p-4 rounded-xl border border-slate-200">
                <p id="edit-guests-label" class="text-sm text-slate-500 text-center mb-2">{{ t("posModule.adults") }}</p>
                <div class="flex items-center justify-center gap-4" role="group" aria-labelledby="edit-guests-label">
                  <button type="button" :disabled="editPax <= 1" :aria-label="t('order.decrease')" class="w-11 h-11 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-30 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" @click="editPax > 1 ? editPax-- : null"><Minus class="w-4 h-4" aria-hidden="true" /></button>
                  <span class="text-[32px] leading-none font-bold text-navy min-w-[3ch] text-center" aria-live="polite" data-test="edit-pax">{{ editPax }}</span>
                  <button type="button" :disabled="editPax >= seatsOf(activeTable)" :aria-label="t('order.increase')" class="w-11 h-11 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-30 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" @click="incEditPax"><Plus class="w-4 h-4" aria-hidden="true" /></button>
                </div>
                <div class="mt-3 flex items-center justify-between gap-2">
                  <span class="text-xs text-slate-400">{{ t("posModule.capacity", { n: seatsOf(activeTable) }) }}</span>
                  <button type="button" :disabled="!paxChanged" class="px-4 h-9 rounded-lg bg-slate-700 text-white text-sm font-bold hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2" @click="savePax">{{ t("posModule.saveGuests") }}</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </aside>
    </div>

    <!-- Move table: only free tables -->
    <TableDialog v-model="showMoveModal" :title="`${t('posModule.moveTable')} ${activeTable?.number ?? ''}`" :subtitle="t('posModule.moveHint')">
      <p v-if="availableToMove.length === 0" class="py-6 text-center text-sm font-bold text-slate-400" data-test="move-empty">{{ t("posModule.noTablesToPick") }}</p>
      <div v-else>
        <label for="move-target" class="block text-[10px] text-slate-400 mb-1 font-bold uppercase tracking-widest">{{ t("posModule.selectTargetTable") }}</label>
        <select id="move-target" v-model="selectedMoveTableId" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-slate-700 font-bold focus:outline-none focus:ring-2 focus:ring-brand-500">
          <option value="" disabled>{{ t("posModule.selectTargetTable") }}...</option>
          <option v-for="tbl in availableToMove" :key="tbl.id" :value="tbl.id">{{ t("posModule.table") }} {{ tbl.number }} ({{ tbl.zone }})</option>
        </select>
      </div>
      <template #footer>
        <div class="flex space-x-3">
          <button type="button" class="flex-1 py-3 px-4 rounded-xl font-bold bg-slate-100 text-slate-500 hover:bg-slate-200 transition-colors" @click="showMoveModal = false">{{ t("common.cancel") }}</button>
          <button type="button" :disabled="!selectedMoveTableId" class="flex-1 py-3 px-4 rounded-xl font-bold bg-brand-600 text-white shadow-lg shadow-brand-200 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-brand-700 transition-colors active:scale-95" @click="confirmMoveTable">{{ t("posModule.moveConfirm") }}</button>
        </div>
      </template>
    </TableDialog>

    <!-- Combine bills (รวมบิล) -->
    <TableDialog v-model="showCombineBillModal" :title="t('posModule.combineBillTitle', { n: activeTable?.number ?? '' })" :subtitle="t('posModule.combineBillHint')">
      <p v-if="otherOpenTables.length === 0" class="py-6 text-center text-sm font-bold text-slate-400" data-test="combine-empty">{{ t("posModule.noTablesToPick") }}</p>
      <fieldset v-else class="space-y-2">
        <legend class="sr-only">{{ t("posModule.pickTables") }}</legend>
        <label v-for="tbl in otherOpenTables" :key="tbl.id" class="flex items-center gap-3 px-4 py-3 rounded-xl border cursor-pointer text-sm font-bold transition-colors focus-within:ring-2 focus-within:ring-purple-300" :class="pickedSessionIds.includes(tbl.sessionId as string) ? 'border-purple-400 bg-purple-50 text-purple-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'">
          <input type="checkbox" class="w-4 h-4 accent-purple-600" :checked="pickedSessionIds.includes(tbl.sessionId as string)" @change="togglePicked(tbl.sessionId as string)" />
          <span class="flex-1">{{ t("posModule.table") }} {{ tbl.number }} <span class="text-xs font-medium text-slate-400">({{ tbl.zone }})</span></span>
          <span v-if="activeTable?.groupId && tbl.groupId === activeTable.groupId" class="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-teal-100 text-teal-700">{{ t("posModule.inGroup") }}</span>
        </label>
      </fieldset>
      <template #footer>
        <div class="flex space-x-3">
          <button type="button" class="flex-1 py-3 px-4 rounded-xl font-bold bg-slate-100 text-slate-500 hover:bg-slate-200 transition-colors" @click="showCombineBillModal = false">{{ t("common.cancel") }}</button>
          <button type="button" :disabled="pickedSessionIds.length === 0" class="flex-1 py-3 px-4 rounded-xl font-bold bg-purple-600 text-white shadow-lg shadow-purple-200 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-purple-700 transition-colors active:scale-95" @click="goCombinedCheckout">{{ t("posModule.combineBillGo", { n: pickedSessionIds.length + 1 }) }}</button>
        </div>
      </template>
    </TableDialog>

    <!-- Combine tables (รวมโต๊ะ): group only -->
    <TableDialog v-model="showCombineTableModal" :title="t('posModule.combineTableTitle', { n: activeTable?.number ?? '' })" :subtitle="t('posModule.combineTableHint')">
      <p v-if="otherOpenTables.length === 0" class="py-6 text-center text-sm font-bold text-slate-400">{{ t("posModule.noTablesToPick") }}</p>
      <fieldset v-else class="space-y-2">
        <legend class="sr-only">{{ t("posModule.pickTables") }}</legend>
        <label v-for="tbl in otherOpenTables" :key="tbl.id" class="flex items-center gap-3 px-4 py-3 rounded-xl border cursor-pointer text-sm font-bold transition-colors focus-within:ring-2 focus-within:ring-teal-300" :class="pickedSessionIds.includes(tbl.sessionId as string) ? 'border-teal-400 bg-teal-50 text-teal-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'">
          <input type="checkbox" class="w-4 h-4 accent-teal-600" :checked="pickedSessionIds.includes(tbl.sessionId as string)" @change="togglePicked(tbl.sessionId as string)" />
          <span class="flex-1">{{ t("posModule.table") }} {{ tbl.number }} <span class="text-xs font-medium text-slate-400">({{ tbl.zone }})</span></span>
          <span v-if="activeTable?.groupId && tbl.groupId === activeTable.groupId" class="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-teal-100 text-teal-700">{{ t("posModule.inGroup") }}</span>
        </label>
      </fieldset>
      <template #footer>
        <div class="flex space-x-3">
          <button type="button" class="flex-1 py-3 px-4 rounded-xl font-bold bg-slate-100 text-slate-500 hover:bg-slate-200 transition-colors" @click="showCombineTableModal = false">{{ t("common.cancel") }}</button>
          <button type="button" :disabled="pickedSessionIds.length === 0 || combineBusy" class="flex-1 py-3 px-4 rounded-xl font-bold bg-teal-600 text-white shadow-lg shadow-teal-200 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-teal-700 transition-colors active:scale-95" @click="confirmCombineTables">{{ t("posModule.combineTableGo", { n: pickedSessionIds.length + 1 }) }}</button>
        </div>
      </template>
    </TableDialog>

    <!-- Close an empty table -->
    <TableDialog v-model="showCloseModal" :title="t('posModule.closeTableTitle', { n: activeTable?.number ?? '' })" :subtitle="t('posModule.closeTableBody')">
      <p class="text-xs text-slate-500 leading-relaxed">{{ t("posModule.closeTableExplain") }}</p>
      <template #footer>
        <div class="flex space-x-3">
          <button type="button" class="flex-1 py-3 px-4 rounded-xl font-bold bg-slate-100 text-slate-500 hover:bg-slate-200 transition-colors" @click="showCloseModal = false">{{ t("common.cancel") }}</button>
          <button type="button" :disabled="closeBusy" class="flex-1 py-3 px-4 rounded-xl font-bold bg-slate-800 text-white hover:bg-slate-900 disabled:opacity-50 transition-colors active:scale-95" data-test="close-confirm" @click="confirmCloseTable">{{ t("posModule.closeTable") }}</button>
        </div>
      </template>
    </TableDialog>

    <CheckoutModal v-model="showCheckoutModal" :table="activeTable" :with-session-ids="combineBillIds" @checkout-success="handleCheckoutSuccess" />

    <!-- Generic confirm -->
    <TableDialog v-model="confirmOpen" :title="confirmModal.title" :subtitle="confirmModal.message" z="z-[130]">
      <template #footer>
        <div class="grid grid-cols-2 gap-3">
          <button type="button" class="py-3 bg-slate-100 text-slate-500 rounded-xl font-bold hover:bg-slate-200 transition-all" @click="confirmModal.show = false">{{ t("common.cancel") }}</button>
          <button type="button" class="py-3 bg-brand-600 text-white rounded-xl font-bold shadow-lg hover:bg-brand-700 transition-all" @click="confirmModal.onConfirm(); confirmModal.show = false">{{ t("common.confirm") }}</button>
        </div>
      </template>
    </TableDialog>

    <!-- Notice (success / error / warning) -->
    <TableDialog v-model="notificationOpen" :title="noticeTitle" z="z-[200]" hide-close>
      <div class="flex items-start gap-4" role="alert">
        <div :class="['w-12 h-12 shrink-0 rounded-2xl flex items-center justify-center', notification.type === 'error' ? 'bg-red-50 text-red-500' : notification.type === 'success' ? 'bg-emerald-50 text-emerald-500' : 'bg-amber-50 text-amber-500']">
          <component :is="notification.type === 'success' ? Check : (notification.type === 'error' ? Bell : Info)" class="w-6 h-6" aria-hidden="true" />
        </div>
        <p class="text-slate-600 font-bold text-sm leading-relaxed pt-1">{{ notification.message }}</p>
      </div>
      <template #footer>
        <button type="button" class="w-full h-12 bg-navy hover:bg-navy-light text-white rounded-xl font-bold shadow-xl transition-all" @click="notification.show = false">{{ t("common.ok") }}</button>
      </template>
    </TableDialog>

    <div v-if="isPrinting" class="hidden print:block print:fixed print:inset-0 print:bg-white print:z-[9999]">
      <div class="flex flex-col items-center justify-center h-full p-8 text-center bg-white" v-if="activeTable">
        <h1 class="text-6xl font-bold mb-4">{{ t("posModule.table") }} {{ activeTable?.number }}</h1>
        <p class="text-2xl mb-8 opacity-60">{{ t("posModule.scanToOrder") }}</p>
        <div class="border-[16px] border-black p-8 rounded-[40px] mb-12 bg-white shadow-2xl">
          <qrcode-vue v-if="activeTable?.sessionId" :value="`${frontendCustomerUrl}/table/${activeTable.sessionId}`" :size="500" level="H" render-as="svg" />
        </div>
        <p class="text-xl font-mono opacity-40 uppercase tracking-widest">{{ t("posModule.printFooter") }}</p>
        <div class="mt-4 text-sm opacity-30 italic">{{ t("posModule.printThanks") }}</div>
      </div>
    </div>
  </div>
</template>

<style>
.hidden-scrollbar::-webkit-scrollbar {
  display: none;
}
.hidden-scrollbar {
  -ms-overflow-style: none;
  scrollbar-width: none;
}

/* Custom Scrollbar for Sidebar */
.custom-scrollbar::-webkit-scrollbar {
  width: 6px;
}
.custom-scrollbar::-webkit-scrollbar-track {
  background: transparent;
}
.custom-scrollbar::-webkit-scrollbar-thumb {
  background: #e2e8f0;
  border-radius: 10px;
}
.custom-scrollbar::-webkit-scrollbar-thumb:hover {
  background: #cbd5e1;
}

@media print {
  body * { 
    visibility: hidden !important; 
  }
  .print\:block, .print\:block * { 
    visibility: visible !important; 
  }
}
</style>
