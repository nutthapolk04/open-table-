<script setup lang="ts">
import { ref, computed } from "vue";
import { useI18n } from "vue-i18n";
import { Smartphone, Check, X } from "lucide-vue-next";
import { usePosStore } from "../stores/pos";
import type { DeviceRequest } from "../stores/pos";
import { minutesSince } from "../utils/session";

const props = defineProps<{ now: number }>();
const store = usePosStore();
const { t } = useI18n();
const busyId = ref<string | null>(null);
const confirm = ref<{ id: string; action: "approve" | "reject" } | null>(null);
const confirmId = computed(() => confirm.value?.id ?? null);
const error = ref<string | null>(null);

const requests = computed(() => store.deviceRequests);
const tableLabel = (r: DeviceRequest) => {
  const tb = r.session?.table;
  if (!tb) return "?";
  return tb.zone?.name ? `${tb.number} · ${tb.zone.name}` : tb.number;
};
const tag = (r: DeviceRequest) => r.deviceId.slice(-4);
const allowText = (r: DeviceRequest) => t("queue.allowConfirm", { device: t("queue.deviceTag", { id: tag(r) }), table: tableLabel(r) });

const decide = async (r: DeviceRequest, action: "approve" | "reject") => {
  busyId.value = r.id;
  error.value = null;
  try {
    if (action === "approve") await store.approveDevice(r.id);
    else await store.rejectDevice(r.id);
    confirm.value = null;
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    busyId.value = null;
  }
};
</script>

<template>
  <section aria-labelledby="jr-title" data-test="join-requests" class="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
    <header class="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
      <h2 id="jr-title" class="text-sm font-black uppercase tracking-widest text-slate-700 flex items-center gap-2">
        <Smartphone class="w-4 h-4 text-sky-500" aria-hidden="true" />
        {{ t("queue.joinRequests") }}
      </h2>
      <span class="text-xs font-black px-2 py-0.5 rounded-full" :class="requests.length ? 'bg-sky-500 text-white' : 'bg-slate-100 text-slate-400'">{{ requests.length }}</span>
    </header>
    <p v-if="error" class="px-6 py-2 text-xs font-bold text-rose-600" role="alert">{{ error }}</p>
    <ul v-if="requests.length" class="divide-y divide-slate-100" aria-live="polite">
      <li v-for="r in requests" :key="r.id" class="px-6 py-4 space-y-3">
        <div class="flex items-center gap-4">
          <div class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-sky-100 text-sky-700">
            <Smartphone class="w-5 h-5" aria-hidden="true" />
          </div>
          <div class="flex-1 min-w-0">
            <p class="font-black text-slate-800 leading-tight">{{ t("posModule.table") }} {{ tableLabel(r) }}</p>
            <p class="text-xs text-slate-500">
              {{ t("queue.waitingMin", { m: minutesSince(r.createdAt, props.now) }) }}
              · <span class="font-mono">{{ t("queue.deviceTag", { id: tag(r) }) }}</span>
            </p>
          </div>
        </div>
        <p class="text-xs text-slate-600">{{ t("queue.joinExplain") }}</p>
        <div v-if="confirmId !== r.id" class="flex gap-2">
          <button
            type="button"
            :disabled="busyId === r.id"
            :aria-label="`${t('queue.allow')} ${t('posModule.table')} ${tableLabel(r)} ${t('queue.deviceTag', { id: tag(r) })}`"
            class="flex-1 px-3 py-2 rounded-xl text-xs font-black bg-slate-900 text-white hover:bg-black disabled:opacity-50 flex items-center justify-center gap-1 active:scale-95 transition"
            @click="confirm = { id: r.id, action: 'approve' }"
          >
            <Check class="w-3.5 h-3.5" aria-hidden="true" />{{ t("queue.allow") }}
          </button>
          <button
            type="button"
            :disabled="busyId === r.id"
            :aria-label="`${t('queue.decline')} ${t('posModule.table')} ${tableLabel(r)} ${t('queue.deviceTag', { id: tag(r) })}`"
            class="flex-1 px-3 py-2 rounded-xl text-xs font-black bg-white text-rose-600 border border-rose-200 hover:bg-rose-50 disabled:opacity-50 flex items-center justify-center gap-1 active:scale-95 transition"
            @click="confirm = { id: r.id, action: 'reject' }"
          >
            <X class="w-3.5 h-3.5" aria-hidden="true" />{{ t("queue.decline") }}
          </button>
        </div>
        <div
          v-else-if="confirm?.action === 'approve'"
          class="rounded-xl bg-emerald-50 border border-emerald-200 p-3 space-y-2"
          role="alertdialog"
          :aria-label="allowText(r)"
          data-test="allow-confirm"
        >
          <p class="text-xs font-bold text-emerald-800">{{ allowText(r) }}</p>
          <div class="flex gap-2">
            <button type="button" :disabled="busyId === r.id" class="flex-1 px-3 py-2 rounded-xl text-xs font-black bg-slate-900 text-white hover:bg-black disabled:opacity-50 active:scale-95 transition" @click="decide(r, 'approve')">
              {{ t("queue.allowYes") }}
            </button>
            <button type="button" :disabled="busyId === r.id" class="flex-1 px-3 py-2 rounded-xl text-xs font-black bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 active:scale-95 transition" @click="confirm = null">
              {{ t("queue.keep") }}
            </button>
          </div>
        </div>
        <div v-else class="rounded-xl bg-rose-50 border border-rose-200 p-3 space-y-2" role="alertdialog" :aria-label="t('queue.declineConfirm')">
          <p class="text-xs font-bold text-rose-700">{{ t("queue.declineConfirm") }}</p>
          <div class="flex gap-2">
            <button type="button" :disabled="busyId === r.id" class="flex-1 px-3 py-2 rounded-xl text-xs font-black bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50 active:scale-95 transition" @click="decide(r, 'reject')">
              {{ t("queue.declineYes") }}
            </button>
            <button type="button" :disabled="busyId === r.id" class="flex-1 px-3 py-2 rounded-xl text-xs font-black bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 active:scale-95 transition" @click="confirm = null">
              {{ t("queue.keep") }}
            </button>
          </div>
        </div>
      </li>
    </ul>
    <p v-else class="px-6 py-8 text-center text-sm text-slate-400">{{ t("queue.noJoinRequests") }}</p>
  </section>
</template>
