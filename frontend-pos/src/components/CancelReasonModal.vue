<script setup lang="ts">
import { ref, computed, watch, nextTick } from "vue";
import { useI18n } from "vue-i18n";
import { X } from "lucide-vue-next";

const props = defineProps<{
  modelValue: boolean;
  /** what is being cancelled, e.g. "โต๊ะ A1 · 3 รายการ" */
  subject: string;
  busy?: boolean;
  error?: string | null;
  /** some selected item already left PENDING: the API wants a supervisor code */
  needsSupervisor?: boolean;
}>();

const emit = defineEmits<{
  (e: "update:modelValue", value: boolean): void;
  (e: "confirm", reason: string, supervisorCode?: string): void;
}>();

const { t } = useI18n();

// Stored as plain Thai text on the item (shown to staff in the order history).
const PRESETS = [
  { value: "ของหมด", key: "soldOut" },
  { value: "สั่งซ้ำ", key: "duplicate" },
  { value: "ลูกค้ายกเลิก", key: "customerCancelled" },
] as const;

const OTHER = "__other__";
const selected = ref<string>(PRESETS[0].value);
const custom = ref("");
const customInput = ref<HTMLTextAreaElement | null>(null);
const dialog = ref<HTMLElement | null>(null);
const supervisorCode = ref("");
const codeInput = ref<HTMLInputElement | null>(null);
let opener: HTMLElement | null = null;

watch(
  () => props.modelValue,
  async (open) => {
    if (!open) {
      supervisorCode.value = "";
      opener?.focus?.();
      opener = null;
      return;
    }
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    selected.value = PRESETS[0].value;
    custom.value = "";
    supervisorCode.value = "";
    await nextTick();
    dialog.value?.focus();
  },
);

// A wrong / missing code: clear it and put the cursor back in the field.
watch(
  () => props.error,
  async (err) => {
    if (!err || !props.needsSupervisor) return;
    supervisorCode.value = "";
    await nextTick();
    codeInput.value?.focus();
  },
);

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const trap = (e: KeyboardEvent) => {
  if (e.key !== "Tab" || !dialog.value) return;
  const nodes = Array.from(dialog.value.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null);
  if (nodes.length === 0) return;
  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  const active = document.activeElement;
  if (e.shiftKey && (active === first || active === dialog.value)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
};

watch(selected, async (v) => {
  if (v === OTHER) {
    await nextTick();
    customInput.value?.focus();
  }
});

const reason = computed(() => {
  if (selected.value !== OTHER) return selected.value;
  return custom.value.trim();
});

const codeOk = computed(() => !props.needsSupervisor || supervisorCode.value.trim().length > 0);
const canConfirm = computed(() => reason.value.length > 0 && codeOk.value && !props.busy);

const close = () => emit("update:modelValue", false);
const confirm = () => {
  if (!canConfirm.value) return;
  emit("confirm", reason.value.slice(0, 200), props.needsSupervisor ? supervisorCode.value.trim() : undefined);
};
</script>

<template>
  <Teleport to="body">
    <div v-if="modelValue" class="fixed inset-0 z-[120] flex items-center justify-center p-4" @keydown.esc="close" @keydown="trap">
      <div class="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" @click="close"></div>
      <div
        ref="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cancel-reason-title"
        tabindex="-1"
        class="relative bg-white w-full max-w-md rounded-3xl shadow-2xl p-8 outline-none"
      >
        <div class="flex items-start justify-between mb-1">
          <h3 id="cancel-reason-title" class="text-xl font-black text-slate-800">{{ t("queue.cancelTitle") }}</h3>
          <button type="button" :aria-label="t('common.close')" class="p-1 text-slate-400 hover:text-slate-700 rounded-lg" @click="close">
            <X class="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <p class="text-sm text-slate-500 mb-5">{{ subject }}</p>

        <fieldset class="space-y-2">
          <legend class="text-[11px] font-black text-slate-400 uppercase tracking-widest mb-2">{{ t("queue.reasonLabel") }}</legend>
          <label
            v-for="p in PRESETS"
            :key="p.value"
            class="flex items-center gap-3 px-4 py-3 rounded-xl border cursor-pointer text-sm font-bold transition-colors focus-within:ring-2 focus-within:ring-rose-300"
            :class="selected === p.value ? 'border-rose-400 bg-rose-50 text-rose-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'"
          >
            <input v-model="selected" type="radio" name="cancel-reason" :value="p.value" class="accent-rose-600" />
            {{ t(`reasons.${p.key}`) }}
          </label>
          <label
            class="flex items-center gap-3 px-4 py-3 rounded-xl border cursor-pointer text-sm font-bold transition-colors focus-within:ring-2 focus-within:ring-rose-300"
            :class="selected === OTHER ? 'border-rose-400 bg-rose-50 text-rose-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'"
          >
            <input v-model="selected" type="radio" name="cancel-reason" :value="OTHER" class="accent-rose-600" />
            {{ t("reasons.other") }}
          </label>
          <textarea
            v-if="selected === OTHER"
            ref="customInput"
            v-model="custom"
            rows="2"
            maxlength="200"
            required
            :aria-label="t('queue.reasonPlaceholder')"
            :placeholder="t('queue.reasonPlaceholder')"
            class="w-full mt-1 px-4 py-3 rounded-xl border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-rose-300"
          ></textarea>
        </fieldset>
        <div v-if="needsSupervisor" class="mt-5">
          <label for="supervisor-code" class="block text-[11px] font-black text-slate-400 uppercase tracking-widest mb-1">{{ t("supervisor.label") }}</label>
          <input
            id="supervisor-code"
            ref="codeInput"
            v-model="supervisorCode"
            type="password"
            inputmode="numeric"
            autocomplete="off"
            maxlength="12"
            aria-describedby="supervisor-hint"
            class="w-full px-4 py-3 rounded-xl border border-slate-200 text-lg font-mono tracking-[0.4em] outline-none focus:ring-2 focus:ring-rose-300"
            @keydown.enter.prevent="confirm"
          />
          <p id="supervisor-hint" class="text-xs text-slate-500 mt-1">{{ t("supervisor.hint") }}</p>
        </div>
        <p v-if="selected === OTHER && !custom.trim()" class="text-xs text-rose-600 font-bold mt-2" role="alert">{{ t("queue.reasonRequired") }}</p>
        <p v-if="error" class="text-xs text-rose-600 font-bold mt-3" role="alert">{{ error }}</p>

        <div class="grid grid-cols-2 gap-3 mt-6">
          <button type="button" class="py-3 rounded-xl font-bold bg-slate-100 text-slate-500 hover:bg-slate-200 transition-colors" @click="close">{{ t("common.back") }}</button>
          <button
            type="button"
            :disabled="!canConfirm"
            class="py-3 rounded-xl font-bold bg-rose-600 text-white hover:bg-rose-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            @click="confirm"
          >{{ t("queue.confirmCancel") }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
