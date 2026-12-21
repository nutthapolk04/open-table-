<script setup lang="ts">
import { ref, watch, nextTick, useId } from "vue";
import { useI18n } from "vue-i18n";
import { X } from "lucide-vue-next";

const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    title: string;
    subtitle?: string;
    /** tailwind z-index class, so a notice can sit above another dialog */
    z?: string;
    /** hide the X button (for notices that have their own OK button) */
    hideClose?: boolean;
  }>(),
  { z: "z-[110]", subtitle: undefined, hideClose: false },
);
const emit = defineEmits<{ (e: "update:modelValue", value: boolean): void }>();

const { t } = useI18n();
const titleId = `table-dialog-${useId()}`;
const dialog = ref<HTMLElement | null>(null);
let opener: HTMLElement | null = null;

const close = () => emit("update:modelValue", false);

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Keep Tab inside the dialog while it is open.
const trap = (e: KeyboardEvent) => {
  if (e.key !== "Tab" || !dialog.value) return;
  const nodes = Array.from(dialog.value.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null);
  if (nodes.length === 0) {
    e.preventDefault();
    dialog.value.focus();
    return;
  }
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

watch(
  () => props.modelValue,
  async (open) => {
    if (open) {
      opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      await nextTick();
      dialog.value?.focus();
    } else if (opener) {
      opener.focus?.();
      opener = null;
    }
  },
);
</script>

<template>
  <Teleport to="body">
    <div v-if="modelValue" class="fixed inset-0 flex items-center justify-center p-4" :class="z" @keydown.esc.stop="close" @keydown="trap">
      <div class="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" @click="close"></div>
      <div ref="dialog" role="dialog" aria-modal="true" :aria-labelledby="titleId" tabindex="-1" class="relative bg-white w-full max-w-md rounded-3xl shadow-2xl p-8 outline-none max-h-[90vh] overflow-y-auto">
        <div class="flex items-start justify-between gap-3 mb-1">
          <h3 :id="titleId" class="text-xl font-black text-slate-800 tracking-tight">{{ title }}</h3>
          <button v-if="!hideClose" type="button" :aria-label="t('common.close')" class="p-1 -mr-1 text-slate-400 hover:text-slate-700 rounded-lg" @click="close">
            <X class="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <p v-if="subtitle" class="text-sm text-slate-500 mb-5">{{ subtitle }}</p>
        <div :class="subtitle ? '' : 'mt-4'"><slot /></div>
        <div v-if="$slots.footer" class="mt-6"><slot name="footer" /></div>
      </div>
    </div>
  </Teleport>
</template>
