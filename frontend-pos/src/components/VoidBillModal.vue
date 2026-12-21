<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from "vue";
import { useI18n } from "vue-i18n";
import { X, AlertTriangle, CheckCircle2 } from "lucide-vue-next";
import type { Bill, VoidResult } from "../stores/bills";
import { useBillsStore, formatMoney } from "../stores/bills";
import { parseApiError } from "../utils/api-error";

const props = defineProps<{ bill: Bill }>();
const emit = defineEmits<{ (e: "close"): void }>();

const store = useBillsStore();
const { t, te } = useI18n();

const presets = ["wrongAmount", "wrongItems", "customerRequest", "paymentError", "other"] as const;
const preset = ref<string>("");
const otherText = ref("");
const code = ref("");
const submitting = ref(false);
const errorMsg = ref<string | null>(null);
const result = ref<VoidResult | null>(null);

const dialogEl = ref<HTMLElement | null>(null);
const reasonEl = ref<HTMLSelectElement | null>(null);
const doneEl = ref<HTMLButtonElement | null>(null);
let opener: HTMLElement | null = null;

const reasonText = computed(() =>
  preset.value === "other" ? otherText.value.trim() : preset.value ? t(`bills.void.reasons.${preset.value}`) : "",
);

// UPOS: refunds are never automatic, so name every manual channel.
const methodLabel = computed(() => t("bills.void.methods.other"));

const errorText = (e: unknown) => {
  const info = parseApiError(e);
  const key = `bills.errors.${info.code}`;
  return te(key) ? t(key) : info.message;
};

const submit = async () => {
  if (submitting.value) return;
  errorMsg.value = null;
  if (!reasonText.value) {
    errorMsg.value = t("bills.void.reasonRequired");
    return;
  }
  if (!code.value.trim()) {
    errorMsg.value = t("bills.void.codeRequired");
    return;
  }
  submitting.value = true;
  try {
    result.value = await store.voidBill(props.bill.id, reasonText.value, code.value.trim());
    code.value = "";
    await nextTick();
    doneEl.value?.focus();
  } catch (e) {
    errorMsg.value = errorText(e);
    code.value = "";
  } finally {
    submitting.value = false;
  }
};

const close = () => emit("close");

const focusables = (): HTMLElement[] =>
  Array.from(
    dialogEl.value?.querySelectorAll<HTMLElement>('button, input, select, textarea, [href], [tabindex]:not([tabindex="-1"])') ?? [],
  ).filter((el) => !el.hasAttribute("disabled"));

const onKeydown = (e: KeyboardEvent) => {
  if (e.key === "Escape" && !submitting.value) {
    e.stopPropagation();
    close();
    return;
  }
  if (e.key !== "Tab") return;
  const els = focusables();
  if (!els.length) return;
  const first = els[0];
  const last = els[els.length - 1];
  const active = document.activeElement;
  if (e.shiftKey && active === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
};

onMounted(() => {
  opener = document.activeElement as HTMLElement | null;
  document.addEventListener("keydown", onKeydown);
  void nextTick(() => reasonEl.value?.focus());
});
onBeforeUnmount(() => {
  document.removeEventListener("keydown", onKeydown);
  opener?.focus?.();
});
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div class="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" aria-hidden="true" @click="!submitting && close()"></div>
      <div
        ref="dialogEl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="void-title"
        class="relative bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden"
      >
        <div class="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
          <h2 id="void-title" class="text-lg font-black text-slate-800 flex items-center gap-2">
            <component :is="result ? CheckCircle2 : AlertTriangle" class="w-5 h-5" :class="result ? 'text-emerald-600' : 'text-rose-600'" aria-hidden="true" />
            {{ result ? t("bills.void.successTitle") : t("bills.void.modalTitle") }}
          </h2>
          <button type="button" class="p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100" :aria-label="t('common.close')" :disabled="submitting" @click="close">
            <X class="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div v-if="result" class="p-6 space-y-4" role="status">
          <p class="text-sm text-slate-600 font-semibold">{{ bill.billNo }}</p>
          <p
            v-if="result.manualRefundRequired"
            class="text-lg font-black text-rose-700 bg-rose-50 border-2 border-rose-200 rounded-2xl px-4 py-4 leading-snug"
          >
            {{ t("bills.void.refundManual", { amount: formatMoney(result.refundAmount), method: methodLabel }) }}
          </p>
          <p v-else class="text-sm font-bold text-slate-700">{{ t("bills.void.refundNone") }}</p>
          <button ref="doneEl" type="button" class="w-full py-3 rounded-xl bg-slate-900 text-white font-black hover:bg-black" @click="close">
            {{ t("bills.void.done") }}
          </button>
        </div>

        <form v-else class="p-6 space-y-4" novalidate @submit.prevent="submit">
          <p class="text-sm text-slate-600 font-semibold">{{ t("bills.void.modalDesc", { billNo: bill.billNo, amount: formatMoney(bill.total) }) }}</p>

          <div>
            <label for="void-reason" class="block text-sm font-bold text-slate-700 mb-1">{{ t("bills.void.reasonLabel") }}</label>
            <select
              id="void-reason"
              ref="reasonEl"
              v-model="preset"
              class="w-full border border-slate-300 rounded-xl px-3 py-2.5 font-semibold focus:outline-none focus:ring-2 focus:ring-rose-500"
            >
              <option value="" disabled>{{ t("bills.void.reasonPlaceholder") }}</option>
              <option v-for="p in presets" :key="p" :value="p">{{ t(`bills.void.reasons.${p}`) }}</option>
            </select>
          </div>

          <div v-if="preset === 'other'">
            <label for="void-other" class="block text-sm font-bold text-slate-700 mb-1">{{ t("bills.void.otherLabel") }}</label>
            <input
              id="void-other"
              v-model="otherText"
              type="text"
              maxlength="200"
              class="w-full border border-slate-300 rounded-xl px-3 py-2.5 font-semibold focus:outline-none focus:ring-2 focus:ring-rose-500"
            />
          </div>

          <div>
            <label for="void-code" class="block text-sm font-bold text-slate-700 mb-1">{{ t("bills.void.codeLabel") }}</label>
            <input
              id="void-code"
              v-model="code"
              type="password"
              inputmode="numeric"
              autocomplete="off"
              maxlength="12"
              aria-describedby="void-code-hint"
              class="w-full border border-slate-300 rounded-xl px-3 py-2.5 font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-rose-500"
            />
            <p id="void-code-hint" class="text-xs text-slate-500 mt-1">{{ t("bills.void.codeHint") }}</p>
          </div>

          <p v-if="errorMsg" role="alert" class="text-sm font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{{ errorMsg }}</p>

          <div class="flex gap-3 pt-1">
            <button type="button" class="flex-1 py-3 rounded-xl bg-slate-100 text-slate-700 font-black hover:bg-slate-200" :disabled="submitting" @click="close">
              {{ t("bills.void.cancel") }}
            </button>
            <button type="submit" class="flex-1 py-3 rounded-xl bg-rose-600 text-white font-black hover:bg-rose-700 disabled:opacity-60" :disabled="submitting">
              {{ submitting ? t("bills.void.submitting") : t("bills.void.confirm") }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>
