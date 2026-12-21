<script setup lang="ts">
import { ref, onMounted } from "vue";
import { useI18n } from "vue-i18n";
import { Plus, Pencil } from "lucide-vue-next";
import { useKitchenStore } from "../stores/kitchen";
import type { Kitchen, KitchenFormPayload } from "../stores/kitchen";
import { parseApiError } from "../utils/api-error";
import KitchenFormModal from "./KitchenFormModal.vue";

const store = useKitchenStore();
const { t, locale } = useI18n();

const showForm = ref(false);
const editing = ref<Kitchen | null>(null);
const saving = ref(false);
const formError = ref<string | null>(null);
const pageError = ref<string | null>(null);
const savedMenuId = ref<string | null>(null);
let savedTimer: number | null = null;

const kName = (k: { name: string; nameEn?: string | null }) => (locale.value === "th" ? k.name : k.nameEn || k.name);
const menuName = (m: { name: string; nameTh?: string | null }) => (locale.value === "th" ? m.nameTh || m.name : m.name);

const load = async () => {
  pageError.value = null;
  try {
    await Promise.all([store.fetchKitchens(), store.fetchMenus()]);
  } catch (e) {
    pageError.value = parseApiError(e).message;
  }
};
onMounted(load);

const openCreate = () => {
  editing.value = null;
  formError.value = null;
  showForm.value = true;
};
const openEdit = (k: Kitchen) => {
  editing.value = k;
  formError.value = null;
  showForm.value = true;
};

const save = async (payload: KitchenFormPayload) => {
  saving.value = true;
  formError.value = null;
  try {
    if (editing.value) await store.updateKitchen(editing.value.id, payload);
    else await store.createKitchen(payload);
    showForm.value = false;
  } catch (e) {
    formError.value = `${t("kitchenAdmin.settings.saveFailed")}: ${parseApiError(e).message}`;
  } finally {
    saving.value = false;
  }
};

const onAssign = async (menuId: string, e: Event) => {
  const v = (e.target as HTMLSelectElement).value;
  pageError.value = null;
  try {
    await store.assignMenuKitchen(menuId, v === "" ? null : v);
    savedMenuId.value = menuId;
    if (savedTimer) clearTimeout(savedTimer);
    savedTimer = window.setTimeout(() => (savedMenuId.value = null), 2000);
  } catch (err) {
    pageError.value = `${t("kitchenAdmin.settings.saveFailed")}: ${parseApiError(err).message}`;
    await store.fetchMenus(); // reset the select to what the server has
  }
};
</script>

<template>
  <div class="space-y-12">
    <p v-if="pageError" role="alert" class="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-bold">{{ pageError }}</p>

    <section aria-labelledby="kitchens-heading">
      <div class="flex justify-between items-end mb-6 gap-4">
        <div>
          <h3 id="kitchens-heading" class="text-2xl font-black text-slate-800">{{ t("kitchenAdmin.settings.kitchensTitle") }}</h3>
          <p class="text-sm text-slate-500 mt-1 font-medium">{{ t("kitchenAdmin.settings.kitchensDesc") }}</p>
        </div>
        <button type="button" class="bg-indigo-600 text-white h-12 px-6 rounded-xl font-bold shadow-lg shadow-indigo-100 hover:bg-indigo-700 flex items-center" @click="openCreate">
          <Plus class="w-5 h-5 mr-2" aria-hidden="true" />{{ t("kitchenAdmin.settings.addKitchen") }}
        </button>
      </div>

      <ul v-if="store.kitchens.length" class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <li v-for="k in store.kitchens" :key="k.id" class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-start gap-4">
          <span class="w-3 self-stretch rounded-full shrink-0" :style="{ backgroundColor: k.colorHex || '#e2e8f0' }" aria-hidden="true"></span>
          <div class="flex-1 min-w-0">
            <p class="text-xs font-mono font-bold text-slate-400">{{ k.code }}</p>
            <h4 class="font-black text-slate-800 text-lg leading-tight">{{ kName(k) }}</h4>
            <p v-if="k.nameEn && locale === 'th'" class="text-xs text-slate-400">{{ k.nameEn }}</p>
            <div class="flex flex-wrap gap-2 mt-2 text-xs font-bold">
              <span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">{{ t(`kitchenAdmin.serviceMode.${k.serviceMode}`) }}</span>
              <span class="px-2 py-0.5 rounded-full" :class="k.status === 'active' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'">
                {{ k.status === "active" ? t("kitchenAdmin.settings.active") : t("kitchenAdmin.settings.inactive") }}
              </span>
              <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{{ t("kitchenAdmin.settings.menusCount", { n: k._count?.menus ?? 0 }) }}</span>
            </div>
          </div>
          <button type="button" class="p-2 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-slate-50 flex items-center gap-1 text-sm font-bold" :aria-label="t('kitchenAdmin.settings.editKitchenAria', { name: kName(k) })" @click="openEdit(k)">
            <Pencil class="w-4 h-4" aria-hidden="true" />{{ t("kitchenAdmin.settings.editKitchen") }}
          </button>
        </li>
      </ul>
      <p v-else class="text-slate-400 font-semibold">{{ t("kitchenAdmin.settings.noKitchens") }}</p>
    </section>

    <section aria-labelledby="routing-heading">
      <h3 id="routing-heading" class="text-2xl font-black text-slate-800">{{ t("kitchenAdmin.settings.routingTitle") }}</h3>
      <p class="text-sm text-slate-500 mt-1 mb-6 font-medium">{{ t("kitchenAdmin.settings.routingDesc") }}</p>
      <div class="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <table class="w-full text-left text-sm">
          <thead class="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
            <tr>
              <th scope="col" class="px-5 py-3">{{ t("kitchenAdmin.settings.menuCol") }}</th>
              <th scope="col" class="px-5 py-3">{{ t("kitchenAdmin.settings.kitchenCol") }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="m in store.menus" :key="m.id">
              <th scope="row" class="px-5 py-2.5 font-semibold text-slate-800">{{ menuName(m) }}</th>
              <td class="px-5 py-2.5">
                <div class="flex items-center gap-3">
                  <select
                    :value="m.kitchenId ?? ''"
                    :aria-label="t('kitchenAdmin.settings.menuKitchenAria', { name: menuName(m) })"
                    class="border border-slate-300 rounded-lg px-3 py-1.5 font-semibold bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    @change="onAssign(m.id, $event)"
                  >
                    <option value="">{{ t("kitchenAdmin.settings.noKitchen") }}</option>
                    <option v-for="k in store.kitchens" :key="k.id" :value="k.id" :disabled="k.status === 'inactive' && k.id !== m.kitchenId">
                      {{ k.code }} {{ kName(k) }}
                    </option>
                  </select>
                  <span v-if="savedMenuId === m.id" role="status" class="text-xs font-bold text-emerald-600">{{ t("kitchenAdmin.settings.routingSaved") }}</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <KitchenFormModal v-if="showForm" :kitchen="editing" :saving="saving" :error="formError" @close="showForm = false" @save="save" />
  </div>
</template>
