<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { Timer, Printer, Check, Truck, UtensilsCrossed, Info } from "lucide-vue-next";
import { useKitchenStore } from "../stores/kitchen";
import type { KitchenOrderGroup, KitchenDisplayItem, ServiceMode } from "../stores/kitchen";
import { formatDateTime } from "../stores/bills";
import { minutesSince } from "../utils/session";

const props = defineProps<{
  group: KitchenOrderGroup;
  now: number;
  busy: boolean;
  fallbackMode: ServiceMode;
}>();

const emit = defineEmits<{
  (e: "print", group: KitchenOrderGroup): void;
  (e: "done", ids: string[]): void;
  (e: "served", ids: string[]): void;
}>();

const { t, locale } = useI18n();
const kitchenStore = useKitchenStore();

// Kitchen colour (UPOS kitchen look): first item's kitchen colorHex, else navy.
const accent = computed(() => {
  const kid = props.group.items.find((i) => i.kitchen?.id)?.kitchen?.id;
  const hex = kid ? kitchenStore.kitchens.find((k) => k.id === kid)?.colorHex : null;
  return hex || "#0d2137";
});

const modeOf = (i: KitchenDisplayItem): ServiceMode => i.kitchen?.serviceMode ?? props.fallbackMode;
const itemName = (i: KitchenDisplayItem) => (locale.value === "th" ? i.menu.nameTh || i.menu.name : i.menu.name);

const orderNo = computed(() => `#${String(props.group.orderNo).padStart(6, "0")}`);
const minutes = computed(() => minutesSince(props.group.sentAt, props.now));
const severity = computed(() => (minutes.value < 10 ? "low" : minutes.value < 20 ? "medium" : "high"));
const cardClass = computed(() =>
  severity.value === "high"
    ? "bg-rose-50 border-rose-200"
    : severity.value === "medium"
      ? "bg-orange-50/60 border-orange-200"
      : "bg-white border-slate-200",
);

const waiterCooking = computed(() =>
  props.group.items.filter((i) => i.status === "COOKING" && modeOf(i) === "waiter").map((i) => i.id),
);
const directCooking = computed(() =>
  props.group.items.filter((i) => i.status === "COOKING" && modeOf(i) === "direct").map((i) => i.id),
);
const sending = computed(() => props.group.items.filter((i) => i.status === "SENDING").map((i) => i.id));
</script>

<template>
  <article
    class="rounded-2xl overflow-hidden flex flex-col border-2 shadow-md bg-white"
    :class="cardClass"
    :style="{ borderTopColor: accent, borderTopWidth: '8px' }"
    :aria-label="`${t('kitchenAdmin.orderNo')} ${orderNo}`"
    :data-order-no="group.orderNo"
  >
    <div class="p-5 pb-3 border-b border-black/[0.05]">
      <div class="flex justify-between items-start gap-2">
        <div>
          <h2 class="text-3xl font-bold text-navy tracking-tight">{{ orderNo }}</h2>
          <p class="text-xs text-slate-500 font-semibold mt-0.5">
            {{ t("kitchenAdmin.orderedAt") }} {{ formatDateTime(group.createdAt) }}
          </p>
        </div>
        <div class="flex flex-col items-end gap-1.5">
          <span
            class="flex items-center text-base font-bold font-mono px-3 py-1.5 rounded-xl bg-white/80 border border-black/5"
            :class="severity === 'high' ? 'text-rose-600' : severity === 'medium' ? 'text-orange-600' : 'text-slate-600'"
          >
            <Timer class="w-4 h-4 mr-1.5" aria-hidden="true" />{{ t("kitchenAdmin.elapsed", { n: minutes }) }}
          </span>
          <span
            class="inline-flex items-center gap-1 text-[11px] font-black px-2 py-0.5 rounded-full"
            :class="group.printed ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'"
          >
            <Check v-if="group.printed" class="w-3 h-3" aria-hidden="true" />
            {{ group.printed ? t("kitchenAdmin.printedBadge") : t("kitchenAdmin.unprintedBadge") }}
          </span>
        </div>
      </div>
      <p class="mt-3 text-xl font-bold text-navy">
        {{ t("kitchenAdmin.table") }} <span class="inline-block px-2.5 py-0.5 rounded-lg text-white" :style="{ backgroundColor: accent }">{{ group.tableNumber }}</span>
        <span v-if="group.zone" class="ml-2 text-xs font-bold text-slate-500 bg-black/5 px-2 py-0.5 rounded-md">{{ group.zone }}</span>
      </p>
    </div>

    <ul class="flex-1 p-4 space-y-2 overflow-y-auto max-h-80">
      <li v-for="item in group.items" :key="item.id" class="bg-white/80 rounded-2xl p-3 border border-white shadow-sm">
        <div class="flex items-start gap-3">
          <span class="w-10 h-10 shrink-0 rounded-xl text-white flex items-center justify-center text-lg font-bold" :style="{ backgroundColor: accent }">{{ item.quantity }}</span>
          <div class="flex-1 min-w-0">
            <p class="font-extrabold leading-tight text-slate-800">{{ itemName(item) }}</p>
            <span
              class="inline-block mt-1 text-[10px] font-black px-2 py-0.5 rounded-full"
              :class="item.status === 'SENDING' ? 'bg-sky-100 text-sky-800' : 'bg-orange-100 text-orange-800'"
            >
              {{ item.status === "SENDING" ? t("kitchenAdmin.sendingLabel") : t("itemStatus.COOKING") }}
            </span>
            <p v-if="item.note" class="mt-1.5 text-rose-800 bg-rose-100 border border-rose-300 px-2.5 py-1.5 rounded-lg text-sm font-bold flex items-start">
              <Info class="w-3.5 h-3.5 mr-1.5 mt-0.5 shrink-0" aria-hidden="true" /><span><span class="sr-only">{{ t("kitchenAdmin.note") }}: </span>{{ item.note }}</span>
            </p>
          </div>
        </div>
      </li>
    </ul>

    <p v-if="group.remark" class="mx-4 mb-3 text-xs font-bold text-amber-900 bg-amber-100/70 border border-amber-200 rounded-xl px-3 py-2">
      <span class="font-black">{{ t("kitchenAdmin.remark") }}:</span> {{ group.remark }}
    </p>

    <div class="p-4 pt-0 flex flex-col gap-2">
      <button
        type="button"
        class="w-full py-2.5 rounded-xl text-sm font-black flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
        :class="group.printed ? 'bg-slate-100 text-slate-700 hover:bg-slate-200' : 'bg-brand-600 text-white hover:bg-brand-700'"
        :disabled="busy"
        @click="emit('print', group)"
      >
        <Printer class="w-4 h-4" aria-hidden="true" />
        {{ group.printed ? t("kitchenAdmin.reprint") : t("kitchenAdmin.printKot") }}
      </button>
      <button
        v-if="waiterCooking.length"
        type="button"
        class="w-full py-2.5 rounded-xl text-sm font-black bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-50 flex items-center justify-center gap-2"
        :disabled="busy"
        @click="emit('done', waiterCooking)"
      >
        <Truck class="w-4 h-4" aria-hidden="true" />{{ t("kitchenAdmin.doneWaiter") }}
      </button>
      <button
        v-if="directCooking.length"
        type="button"
        class="w-full py-2.5 rounded-xl text-sm font-black bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-2"
        :disabled="busy"
        @click="emit('done', directCooking)"
      >
        <UtensilsCrossed class="w-4 h-4" aria-hidden="true" />{{ t("kitchenAdmin.doneDirect") }}
      </button>
      <button
        v-if="sending.length"
        type="button"
        class="w-full py-2.5 rounded-xl text-sm font-black bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-2"
        :disabled="busy"
        @click="emit('served', sending)"
      >
        <UtensilsCrossed class="w-4 h-4" aria-hidden="true" />{{ t("kitchenAdmin.served") }}
      </button>
    </div>
  </article>
</template>
