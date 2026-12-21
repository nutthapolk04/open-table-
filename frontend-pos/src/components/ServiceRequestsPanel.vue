<script setup lang="ts">
import { ref, computed } from "vue";
import { useI18n } from "vue-i18n";
import { BellRing, Receipt, Check } from "lucide-vue-next";
import { usePosStore } from "../stores/pos";
import type { ServiceRequest } from "../stores/pos";
import { minutesSince } from "../utils/session";

const props = defineProps<{ now: number }>();
const store = usePosStore();
const { t } = useI18n();
const busyId = ref<string | null>(null);
const error = ref<string | null>(null);

const requests = computed(() => store.serviceRequests);
const tableOf = (r: ServiceRequest) => r.table ?? r.session?.table;

const resolve = async (r: ServiceRequest) => {
  busyId.value = r.id;
  error.value = null;
  try {
    await store.resolveServiceRequest(r.id);
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    busyId.value = null;
  }
};
</script>

<template>
  <section aria-labelledby="sr-title" class="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
    <header class="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
      <h2 id="sr-title" class="text-sm font-black uppercase tracking-widest text-slate-700 flex items-center gap-2">
        <BellRing class="w-4 h-4 text-amber-500" aria-hidden="true" />
        {{ t("queue.serviceRequests") }}
      </h2>
      <span class="text-xs font-black px-2 py-0.5 rounded-full" :class="requests.length ? 'bg-amber-500 text-white' : 'bg-slate-100 text-slate-400'">{{ requests.length }}</span>
    </header>
    <p v-if="error" class="px-6 py-2 text-xs font-bold text-rose-600" role="alert">{{ error }}</p>
    <ul v-if="requests.length" class="divide-y divide-slate-100" aria-live="polite">
      <li v-for="r in requests" :key="r.id" class="px-6 py-4 flex items-center gap-4">
        <div class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" :class="r.type === 'REQUEST_BILL' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'">
          <Receipt v-if="r.type === 'REQUEST_BILL'" class="w-5 h-5" aria-hidden="true" />
          <BellRing v-else class="w-5 h-5" aria-hidden="true" />
        </div>
        <div class="flex-1 min-w-0">
          <p class="font-black text-slate-800 leading-tight">{{ t("posModule.table") }} {{ tableOf(r)?.number ?? "?" }}</p>
          <p class="text-xs text-slate-500">
            {{ r.type === "REQUEST_BILL" ? t("queue.requestBill") : t("queue.callStaff") }}
            · {{ t("queue.waitingMin", { m: minutesSince(r.createdAt, props.now) }) }}
          </p>
          <p v-if="r.note" class="text-xs italic text-amber-700 truncate">{{ r.note }}</p>
        </div>
        <button
          type="button"
          :disabled="busyId === r.id"
          :aria-label="`${t('queue.resolve')} ${t('posModule.table')} ${tableOf(r)?.number ?? ''}`"
          class="px-3 py-2 rounded-xl text-xs font-black bg-slate-900 text-white hover:bg-black disabled:opacity-50 flex items-center gap-1 active:scale-95 transition"
          @click="resolve(r)"
        >
          <Check class="w-3.5 h-3.5" aria-hidden="true" />
          {{ t("queue.resolve") }}
        </button>
      </li>
    </ul>
    <p v-else class="px-6 py-8 text-center text-sm text-slate-400">{{ t("queue.noRequests") }}</p>
  </section>
</template>
