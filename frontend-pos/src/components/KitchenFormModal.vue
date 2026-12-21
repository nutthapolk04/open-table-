<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, nextTick } from "vue";
import { useI18n } from "vue-i18n";
import { X } from "lucide-vue-next";
import type { Kitchen, KitchenFormPayload, ServiceMode } from "../stores/kitchen";

const props = defineProps<{ kitchen: Kitchen | null; saving: boolean; error: string | null }>();
const emit = defineEmits<{ (e: "close"): void; (e: "save", payload: KitchenFormPayload): void }>();

const { t } = useI18n();

const name = ref(props.kitchen?.name ?? "");
const nameEn = ref(props.kitchen?.nameEn ?? "");
const serviceMode = ref<ServiceMode>(props.kitchen?.serviceMode ?? "waiter");
const colorHex = ref<string | null>(props.kitchen?.colorHex ?? null);
const active = ref((props.kitchen?.status ?? "active") === "active");
const localError = ref<string | null>(null);

const dialogEl = ref<HTMLElement | null>(null);
const nameEl = ref<HTMLInputElement | null>(null);
let opener: HTMLElement | null = null;

const submit = () => {
  localError.value = null;
  if (!name.value.trim()) {
    localError.value = t("kitchenAdmin.settings.form.nameRequired");
    nameEl.value?.focus();
    return;
  }
  emit("save", {
    name: name.value.trim(),
    nameEn: nameEn.value.trim() || null,
    serviceMode: serviceMode.value,
    colorHex: colorHex.value,
    status: active.value ? "active" : "inactive",
  });
};

const focusables = (): HTMLElement[] =>
  Array.from(dialogEl.value?.querySelectorAll<HTMLElement>("button, input, select, textarea") ?? []).filter(
    (el) => !el.hasAttribute("disabled"),
  );

const onKeydown = (e: KeyboardEvent) => {
  if (e.key === "Escape" && !props.saving) {
    e.stopPropagation();
    emit("close");
    return;
  }
  if (e.key !== "Tab") return;
  const els = focusables();
  if (!els.length) return;
  const first = els[0];
  const last = els[els.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
};

onMounted(() => {
  opener = document.activeElement as HTMLElement | null;
  document.addEventListener("keydown", onKeydown);
  void nextTick(() => nameEl.value?.focus());
});
onBeforeUnmount(() => {
  document.removeEventListener("keydown", onKeydown);
  opener?.focus?.();
});
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div class="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" aria-hidden="true" @click="!saving && emit('close')"></div>
      <div ref="dialogEl" role="dialog" aria-modal="true" aria-labelledby="kitchen-form-title" class="relative bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden">
        <div class="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
          <h2 id="kitchen-form-title" class="text-lg font-black text-slate-800">
            {{ kitchen ? t("kitchenAdmin.settings.form.editTitle", { code: kitchen.code }) : t("kitchenAdmin.settings.form.createTitle") }}
          </h2>
          <button type="button" class="p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100" :aria-label="t('common.close')" @click="emit('close')">
            <X class="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form class="p-6 space-y-4" novalidate @submit.prevent="submit">
          <div class="grid grid-cols-2 gap-4">
            <div>
              <label for="kf-name" class="block text-sm font-bold text-slate-700 mb-1">{{ t("kitchenAdmin.settings.form.name") }}</label>
              <input id="kf-name" ref="nameEl" v-model="name" type="text" maxlength="80" class="w-full border border-slate-300 rounded-xl px-3 py-2.5 font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500" />
            </div>
            <div>
              <label for="kf-name-en" class="block text-sm font-bold text-slate-700 mb-1">{{ t("kitchenAdmin.settings.form.nameEn") }}</label>
              <input id="kf-name-en" v-model="nameEn" type="text" maxlength="80" class="w-full border border-slate-300 rounded-xl px-3 py-2.5 font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500" />
            </div>
          </div>

          <fieldset>
            <legend class="block text-sm font-bold text-slate-700 mb-2">{{ t("kitchenAdmin.settings.form.serviceMode") }}</legend>
            <div class="space-y-2">
              <label
                v-for="m in (['waiter', 'direct'] as const)"
                :key="m"
                class="flex items-start gap-3 p-3 rounded-xl border cursor-pointer"
                :class="serviceMode === m ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200 hover:bg-slate-50'"
              >
                <input v-model="serviceMode" type="radio" name="kf-mode" :value="m" class="mt-1 accent-indigo-600" />
                <span>
                  <span class="block font-bold text-sm text-slate-800">{{ t(`kitchenAdmin.serviceMode.${m}`) }}</span>
                  <span class="block text-xs text-slate-500 mt-0.5">{{ t(`kitchenAdmin.serviceMode.${m}Help`) }}</span>
                </span>
              </label>
            </div>
          </fieldset>

          <div class="flex items-end gap-4">
            <div>
              <label for="kf-color" class="block text-sm font-bold text-slate-700 mb-1">{{ t("kitchenAdmin.settings.form.color") }}</label>
              <input id="kf-color" type="color" :value="colorHex ?? '#6366f1'" class="h-10 w-16 rounded-lg border border-slate-300 cursor-pointer" @input="colorHex = ($event.target as HTMLInputElement).value" />
            </div>
            <button v-if="colorHex" type="button" class="text-xs font-bold text-slate-500 underline pb-2" @click="colorHex = null">{{ t("kitchenAdmin.settings.form.clearColor") }}</button>
            <label class="ml-auto flex items-center gap-2 text-sm font-bold text-slate-700 pb-2 cursor-pointer">
              <input v-model="active" type="checkbox" class="w-4 h-4 accent-indigo-600" />
              {{ t("kitchenAdmin.settings.form.status") }}
            </label>
          </div>

          <p v-if="localError || error" role="alert" class="text-sm font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{{ localError || error }}</p>

          <div class="flex gap-3 pt-1">
            <button type="button" class="flex-1 py-3 rounded-xl bg-slate-100 text-slate-700 font-black hover:bg-slate-200" :disabled="saving" @click="emit('close')">{{ t("kitchenAdmin.settings.form.cancel") }}</button>
            <button type="submit" class="flex-1 py-3 rounded-xl bg-indigo-600 text-white font-black hover:bg-indigo-700 disabled:opacity-60" :disabled="saving">{{ t("kitchenAdmin.settings.form.save") }}</button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>
