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
}>();

const emit = defineEmits<{
  (e: "update:modelValue", value: boolean): void;
  (e: "confirm", reason: string): void;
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

watch(
  () => props.modelValue,
  async (open) => {
    if (!open) return;
    selected.value = PRESETS[0].value;
    custom.value = "";
    await nextTick();
    dialog.value?.focus();
  },
);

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

const canConfirm = computed(() => reason.value.length > 0 && !props.busy);

const close = () => emit("update:modelValue", false);
const confirm = () => {
  if (canConfirm.value) emit("confirm", reason.value.slice(0, 200));
};
</script>

<template>
  <Teleport to="body">
    <div v-if="modelValue" class="fixed inset-0 z-[120] flex items-center justify-center p-4" @keydown.esc="close">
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
