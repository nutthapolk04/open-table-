<script setup lang="ts">
import { ref, computed, watch, onMounted } from "vue";
import { useRouter, useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import { Monitor, UserPlus, ArrowLeft, Link2, Users } from "lucide-vue-next";
import { usePosStore } from "../stores/pos";
import { statusStyle, type TableStatus } from "../utils/tableStatus";

const router = useRouter();
const route = useRoute();
const store = usePosStore();
const { t } = useI18n();

const zoneName = computed(() => decodeURIComponent(route.params.zone as string));

const tables = computed(() => {
  return store.tables.filter(table => table.zone === zoneName.value);
});

const getStatusColor = (status: TableStatus) => statusStyle[status]?.badge ?? "bg-slate-50 text-slate-500";

const getStatusLabel = (status: string) => {
  const key = `posModule.status.${status}`;
  return t(key);
};

// small G1, G2... badge for tables combined with "รวมโต๊ะ"
const groupNo = (groupId?: string | null) => {
  if (!groupId) return undefined;
  const ids = [...new Set(store.tables.map((x) => x.groupId).filter((g): g is string => !!g))].sort();
  return ids.indexOf(groupId) + 1;
};

const setActiveTable = (id: string | null) => {
  store.setActiveTable(id);
  if (id) {
    router.push('/tables');
  }
};

const goBack = () => {
  router.push('/tables');
};

onMounted(() => {
  if (store.tables.length === 0) {
    store.fetchInitialData();
  }
});
</script>

<template>
  <div class="h-full flex flex-col bg-app font-sans" style="overflow: hidden;">
    <!-- Top Header -->
    <header class="h-20 bg-white/80 backdrop-blur-md border-b border-slate-200/60 px-10 flex items-center shrink-0 z-20 sticky top-0">
      <button type="button" :aria-label="t('common.back')" @click="goBack" class="mr-6 w-10 h-10 bg-white border border-slate-200 rounded-2xl flex items-center justify-center text-slate-400 hover:bg-slate-50 hover:text-brand-600 hover:border-brand-200 transition-all active:scale-95 shadow-sm">
        <ArrowLeft class="w-5 h-5" aria-hidden="true" />
      </button>
      <div>
        <h1 class="text-xl font-bold text-navy">{{ zoneName }}</h1>
        <p class="text-xs font-medium text-slate-500 mt-0.5">{{ t("posModule.tablesInZone", { n: tables.length }) }}</p>
      </div>
    </header>

    <div class="flex-1 p-10 overflow-y-auto custom-scrollbar animate-in">
      <!-- No tables -->
      <div v-if="tables.length === 0" class="flex flex-col items-center justify-center py-24 text-slate-300">
        <div class="w-20 h-20 bg-white rounded-3xl flex items-center justify-center shadow-brand-100 shadow-xl mb-6">
          <Monitor class="w-10 h-10 opacity-20" />
        </div>
        <h3 class="text-lg font-black text-slate-400 uppercase tracking-widest">{{ t("posModule.noTablesInZone") }}</h3>
      </div>

      <!-- Tables Grid -->
      <div class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-8">
        <div
          v-for="table in tables"
          :key="table.id"
          class="card group cursor-pointer hover:shadow-lg hover:-translate-y-1 transform transition-all duration-200 relative border-2 rounded-2xl"
          :class="[statusStyle[table.status].card, store.activeTable?.id === table.id ? 'ring-4 ring-brand-200 !border-brand-600' : '']"
          role="button"
          tabindex="0"
          :aria-label="`${t('posModule.table')} ${table.number} ${getStatusLabel(table.status)}`"
          @click="setActiveTable(table.id)"
          @keydown.enter.prevent="setActiveTable(table.id)"
          @keydown.space.prevent="setActiveTable(table.id)"
        >
          <div class="absolute left-0 top-0 bottom-0 w-1.5" :class="statusStyle[table.status].bar"></div>
          <div class="p-6 pl-7 relative z-10">
            <div class="flex justify-between items-start mb-4">
              <div class="flex flex-col">
                <span class="text-3xl font-bold" :class="statusStyle[table.status].num">{{ table.number }}</span>
                <span v-if="table.status === 'OCCUPIED'" class="text-[10px] font-bold text-busy-700 tracking-widest mt-0.5">{{ t("posModule.activeSession") }}</span>
              </div>
              <span :class="['text-xs font-semibold px-2.5 py-1 rounded-lg border whitespace-nowrap', getStatusColor(table.status)]">{{ getStatusLabel(table.status) }}</span>
            </div>
            <div class="flex items-center justify-between">
              <span class="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-lg" :class="table.status === 'OCCUPIED' ? 'bg-busy-600 text-white' : 'bg-slate-100 text-slate-600'">
                <Users class="w-3.5 h-3.5" aria-hidden="true" />
                <template v-if="table.pax">{{ table.pax }}/{{ table.seats }}</template><template v-else>{{ table.seats }}</template>
              </span>
              <span v-if="table.status === 'OCCUPIED'" class="text-sm font-bold text-busy-700 font-mono">{{ table.time }}</span>
              <UserPlus v-else class="w-5 h-5 text-slate-300" aria-hidden="true" />
            </div>
            <div v-if="groupNo(table.groupId)" class="mt-3">
              <span class="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-teal-100 text-teal-800"><Link2 class="w-3 h-3" aria-hidden="true" />{{ t("posModule.groupBadge", { g: groupNo(table.groupId) }) }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.custom-scrollbar::-webkit-scrollbar {
  width: 6px;
}
.custom-scrollbar::-webkit-scrollbar-track {
  background: transparent;
}
.custom-scrollbar::-webkit-scrollbar-thumb {
  background: #e2e8f0;
  border-radius: 10px;
}
.custom-scrollbar::-webkit-scrollbar-thumb:hover {
  background: #cbd5e1;
}

.animate-in {
  animation: fadeIn 0.6s cubic-bezier(0.4, 0, 0.2, 1);
}

@keyframes fadeIn {
  from { opacity: 0; transform: translateY(20px); }
  to { opacity: 1; transform: translateY(0); }
}
</style>
