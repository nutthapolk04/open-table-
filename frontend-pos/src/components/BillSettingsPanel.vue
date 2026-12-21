<script setup lang="ts">
import { ref, onMounted } from "vue";
import { useI18n } from "vue-i18n";
import { useBillsStore } from "../stores/bills";
import type { BillSettings } from "../stores/bills";
import { parseApiError } from "../utils/api-error";

const store = useBillsStore();
const { t } = useI18n();

const form = ref<BillSettings>({
  serviceChargeEnabled: true,
  serviceChargeRate: 10,
  vatEnabled: true,
  vatRate: 7,
  edcEnabled: false,
  walletEnabled: false,
});
const loaded = ref(false);
const saving = ref(false);
const message = ref<{ type: "ok" | "error"; text: string } | null>(null);

onMounted(async () => {
  try {
    await store.fetchSettings();
    if (store.settings) form.value = { ...form.value, ...store.settings };
    loaded.value = true;
  } catch (e) {
    message.value = { type: "error", text: parseApiError(e).message };
  }
});

const validRate = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100;

const save = async () => {
  message.value = null;
  const f = form.value;
  f.serviceChargeRate = Number(f.serviceChargeRate);
  f.vatRate = Number(f.vatRate);
  if (!validRate(f.serviceChargeRate) || !validRate(f.vatRate)) {
    message.value = { type: "error", text: t("kitchenAdmin.settings.rateInvalid") };
    return;
  }
  saving.value = true;
  try {
    await store.saveSettings({
      serviceChargeEnabled: f.serviceChargeEnabled,
      serviceChargeRate: f.serviceChargeRate,
      vatEnabled: f.vatEnabled,
      vatRate: f.vatRate,
      edcEnabled: f.edcEnabled,
      walletEnabled: f.walletEnabled,
    });
    if (store.settings) form.value = { ...form.value, ...store.settings };
    message.value = { type: "ok", text: t("kitchenAdmin.settings.saved") };
  } catch (e) {
    message.value = { type: "error", text: `${t("kitchenAdmin.settings.saveFailed")}: ${parseApiError(e).message}` };
  } finally {
    saving.value = false;
  }
};
</script>

<template>
  <section aria-labelledby="bill-settings-heading" class="max-w-2xl">
    <h3 id="bill-settings-heading" class="text-2xl font-black text-slate-800">{{ t("kitchenAdmin.settings.billTitle") }}</h3>
    <p class="text-sm text-slate-500 mt-1 mb-6 font-medium">{{ t("kitchenAdmin.settings.billDesc") }}</p>

    <form class="space-y-4" novalidate @submit.prevent="save">
      <fieldset class="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center gap-x-8 gap-y-3">
        <legend class="sr-only">{{ t("kitchenAdmin.settings.serviceCharge") }}</legend>
        <label class="flex items-center gap-3 font-bold text-slate-800 cursor-pointer">
          <input v-model="form.serviceChargeEnabled" type="checkbox" class="w-5 h-5 accent-indigo-600" />
          {{ t("kitchenAdmin.settings.serviceCharge") }}
        </label>
        <div class="flex items-center gap-2 ml-auto">
          <label for="bs-sc-rate" class="text-sm font-semibold text-slate-600">{{ t("kitchenAdmin.settings.serviceChargeRate") }}</label>
          <input id="bs-sc-rate" v-model.number="form.serviceChargeRate" type="number" min="0" max="100" step="0.01" inputmode="decimal" :disabled="!form.serviceChargeEnabled" class="w-24 border border-slate-300 rounded-lg px-3 py-2 font-mono text-right disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
        </div>
      </fieldset>

      <fieldset class="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center gap-x-8 gap-y-3">
        <legend class="sr-only">{{ t("kitchenAdmin.settings.vat") }}</legend>
        <label class="flex items-center gap-3 font-bold text-slate-800 cursor-pointer">
          <input v-model="form.vatEnabled" type="checkbox" class="w-5 h-5 accent-indigo-600" />
          {{ t("kitchenAdmin.settings.vat") }}
        </label>
        <div class="flex items-center gap-2 ml-auto">
          <label for="bs-vat-rate" class="text-sm font-semibold text-slate-600">{{ t("kitchenAdmin.settings.vatRate") }}</label>
          <input id="bs-vat-rate" v-model.number="form.vatRate" type="number" min="0" max="100" step="0.01" inputmode="decimal" :disabled="!form.vatEnabled" class="w-24 border border-slate-300 rounded-lg px-3 py-2 font-mono text-right disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
        </div>
      </fieldset>

      <div class="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
        <label class="flex items-center gap-3 font-bold text-slate-800 cursor-pointer">
          <input v-model="form.edcEnabled" type="checkbox" class="w-5 h-5 accent-indigo-600" />
          {{ t("kitchenAdmin.settings.edc") }}
        </label>
        <label class="flex items-center gap-3 font-bold text-slate-800 cursor-pointer">
          <input v-model="form.walletEnabled" type="checkbox" class="w-5 h-5 accent-indigo-600" />
          {{ t("kitchenAdmin.settings.wallet") }}
        </label>
      </div>

      <p v-if="message" :role="message.type === 'error' ? 'alert' : 'status'" class="text-sm font-bold rounded-xl px-4 py-3 border" :class="message.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-700'">{{ message.text }}</p>

      <button type="submit" class="bg-indigo-600 text-white h-12 px-8 rounded-xl font-bold shadow-lg shadow-indigo-100 hover:bg-indigo-700 disabled:opacity-60" :disabled="saving || !loaded">
        {{ saving ? t("kitchenAdmin.settings.saving") : t("kitchenAdmin.settings.saveBill") }}
      </button>
    </form>
  </section>
</template>
