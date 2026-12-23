<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { 
  Settings, 
  Layers, 
  Table as TableIcon, 
  Menu as MenuIcon, 
  Clock, 
  Trash2, 
  Plus, 
  ChevronRight,
  TrendingUp,
  Bell,
  Check,
  Info,
  ChefHat,
  Receipt
} from 'lucide-vue-next';
import api from '../api';
import { usePosStore } from '../stores/pos';
import KitchenSettingsPanel from '../components/KitchenSettingsPanel.vue';
import BillSettingsPanel from '../components/BillSettingsPanel.vue';
import { FEATURES } from '../utils/features';

const { t } = useI18n();
const store = usePosStore();
const activeTab = ref<'zones' | 'tiers' | 'menu' | 'kitchens' | 'bill'>('zones');

// Form States
const showAddModal = ref(false);
const loading = ref(false);
// first load only: later refreshes (after adding a zone/table) keep the content on screen
const initialLoading = ref(true);
const showSkeleton = computed(() => initialLoading.value && (activeTab.value === 'zones' || activeTab.value === 'tiers'));

const fetchData = async () => {
    loading.value = true;
    try {
        await store.fetchInitialData();
    } finally {
        loading.value = false;
        initialLoading.value = false;
    }
};

onMounted(() => {
    fetchData();
});

const notification = ref({ show: false, message: '', type: 'error' });
const showNotification = (msg: string, type: 'success' | 'error' | 'warning' = 'error') => {
    notification.value = { show: true, message: msg, type };
};

// Zone & Table Forms
const zoneName = ref('');
const addZone = async () => {
    if (!zoneName.value) {
        showNotification(t('settings.zoneNameRequired'), 'warning');
        return;
    }
    try {
        console.log('Creating zone:', zoneName.value);
        const res = await api.post('/zones', { name: zoneName.value });
        console.log('Zone created:', res.data);
        zoneName.value = '';
        await fetchData();
    } catch (err: any) {
        console.error('Failed to create zone:', err);
        showNotification(t('settings.zoneCreateFailed') + ': ' + (err?.response?.data?.error || err.message), 'error');
    }
};

const tableName = ref('');
const tableZoneId = ref('');
const addTable = async () => {
    if (!tableName.value || !tableZoneId.value) {
        showNotification(t('settings.tableRequired'), 'warning');
        return;
    }
    try {
        console.log('Creating table:', tableName.value, 'in zone:', tableZoneId.value);
        const res = await api.post('/tables', { number: tableName.value, zoneId: tableZoneId.value });
        console.log('Table created:', res.data);
        tableName.value = '';
        await fetchData();
    } catch (err: any) {
        console.error('Failed to create table:', err);
        showNotification(t('settings.tableCreateFailed') + ': ' + (err?.response?.data?.error || err.message), 'error');
    }
};

// Tier Forms
const tierForm = ref({ name: '', price: 399, duration: 90 });
const addTier = async () => {
    await api.post('/tiers', tierForm.value);
    tierForm.value = { name: '', price: 399, duration: 90 };
    fetchData();
};

// Menu Forms
const menuForm = ref({ name: '', categoryId: '', price: 0, buffetTierIds: [] as string[] });
const addMenu = async () => {
    await api.post('/menus', menuForm.value);
    menuForm.value = { name: '', categoryId: '', price: 0, buffetTierIds: [] };
    fetchData();
};

const selectTab = (tab: any) => activeTab.value = tab;

</script>

<template>
  <div class="flex-1 flex flex-col overflow-hidden bg-app font-sans">
    <!-- Navbar -->
    <div class="h-16 bg-white border-b border-slate-200 px-8 flex items-center justify-between shrink-0 shadow-sm z-20">
      <div class="flex items-center space-x-3">
        <div class="p-2 bg-brand-600 rounded-lg shadow-lg shadow-brand-200">
          <Settings class="w-5 h-5 text-white" />
        </div>
        <h2 class="text-xl font-bold text-slate-800 tracking-tight ">{{ t('settings.title') }}</h2>
      </div>
    </div>

    <div class="flex-1 flex overflow-hidden">
      <!-- Sidebar Tabs -->
      <aside class="w-72 bg-white border-r border-slate-200 p-6 flex flex-col space-y-2 shrink-0">
        <button 
          @click="selectTab('zones')"
          :class="activeTab === 'zones' ? 'bg-brand-50 text-brand-600' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'"
          class="flex items-center space-x-3 px-4 py-3 rounded-xl transition-all font-bold text-sm tracking-wide"
        >
          <TableIcon class="w-5 h-5" />
          <span>{{ t('settings.tabZones') }}</span>
          <ChevronRight v-if="activeTab === 'zones'" class="ml-auto w-4 h-4" />
        </button>
        <button 
          @click="selectTab('tiers')"
          :class="activeTab === 'tiers' ? 'bg-brand-50 text-brand-600' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'"
          class="flex items-center space-x-3 px-4 py-3 rounded-xl transition-all font-bold text-sm tracking-wide"
        >
          <Clock class="w-5 h-5" />
          <span>{{ t('settings.tabTiers') }}</span>
          <ChevronRight v-if="activeTab === 'tiers'" class="ml-auto w-4 h-4" />
        </button>
        <button 
          v-if="FEATURES.menuEditorTab"
          @click="selectTab('menu')"
          :class="activeTab === 'menu' ? 'bg-brand-50 text-brand-600' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'"
          class="flex items-center space-x-3 px-4 py-3 rounded-xl transition-all font-bold text-sm tracking-wide"
        >
          <MenuIcon class="w-5 h-5" />
          <span>{{ t('settings.tabMenu') }}</span>
          <ChevronRight v-if="activeTab === 'menu'" class="ml-auto w-4 h-4" />
        </button>
        <button
          type="button"
          @click="selectTab('kitchens')"
          :aria-current="activeTab === 'kitchens' ? 'page' : undefined"
          :class="activeTab === 'kitchens' ? 'bg-brand-50 text-brand-600' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'"
          class="flex items-center space-x-3 px-4 py-3 rounded-xl transition-all font-bold text-sm tracking-wide"
        >
          <ChefHat class="w-5 h-5" aria-hidden="true" />
          <span>{{ t('kitchenAdmin.settings.tabKitchens') }}</span>
          <ChevronRight v-if="activeTab === 'kitchens'" class="ml-auto w-4 h-4" aria-hidden="true" />
        </button>
        <button
          v-if="FEATURES.billSettingsTab"
          type="button"
          @click="selectTab('bill')"
          :aria-current="activeTab === 'bill' ? 'page' : undefined"
          :class="activeTab === 'bill' ? 'bg-brand-50 text-brand-600' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'"
          class="flex items-center space-x-3 px-4 py-3 rounded-xl transition-all font-bold text-sm tracking-wide"
        >
          <Receipt class="w-5 h-5" aria-hidden="true" />
          <span>{{ t('kitchenAdmin.settings.tabBill') }}</span>
          <ChevronRight v-if="activeTab === 'bill'" class="ml-auto w-4 h-4" aria-hidden="true" />
        </button>
      </aside>

      <!-- Main Config Area -->
      <main class="flex-1 overflow-y-auto p-12 custom-scrollbar">
        <!-- shell is rendered immediately; placeholder until the first data load finishes -->
        <div v-if="showSkeleton" role="status" aria-busy="true" class="space-y-8 animate-pulse" data-test="settings-skeleton">
          <span class="sr-only">{{ t('settings.loading') }}</span>
          <div class="h-8 w-64 bg-slate-200 rounded-xl" aria-hidden="true"></div>
          <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-8" aria-hidden="true">
            <div v-for="n in 3" :key="n" class="h-44 bg-slate-200/70 rounded-[40px]"></div>
          </div>
        </div>
        <!-- Zones & Tables Content -->
        <div v-if="activeTab === 'zones' && !showSkeleton" class="space-y-12 animate-in fade-in slide-in-from-bottom-2 duration-300">
          <section>
            <div class="flex justify-between items-center mb-8">
              <div>
                <h3 class="text-2xl font-bold text-slate-800">{{ t('settings.zonesTitle') }}</h3>
                <p class="text-sm text-slate-500 mt-1 font-medium">{{ t('settings.zonesHint') }}</p>
              </div>
            </div>
            <div class="flex flex-col space-y-4">
              <div class="flex space-x-3 bg-white p-4 rounded-2xl border border-slate-200">
                <input v-model="zoneName" :placeholder="t('settings.newZonePlaceholder')" class="flex-1 bg-slate-50 border border-slate-100 rounded-xl px-4 py-3 outline-none focus:bg-white focus:ring-2 focus:ring-brand-500 transition-all font-bold text-slate-700" />
                <button @click="addZone" class="bg-brand-600 text-white h-14 px-8 rounded-xl font-bold shadow-lg shadow-brand-100 active:scale-95 transition-all flex items-center">
                  <Plus class="w-5 h-5 mr-2" />
                  <span>{{ t('settings.createZone') }}</span>
                </button>
              </div>
            </div>
            <!-- Zones Table -->
            <div class="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              <div v-for="zone in store.zones" :key="zone.id" class="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm relative overflow-hidden group">
                 <div class="absolute top-0 right-0 p-4 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button type="button" :aria-label="t('settings.delete')" class="p-2 text-slate-500 hover:text-red-600 bg-slate-50 rounded-lg"><Trash2 class="w-4 h-4" /></button>
                 </div>
                 <div class="flex items-center space-x-4">
                    <div class="w-12 h-12 bg-brand-50 rounded-2xl flex items-center justify-center">
                       <Layers class="w-6 h-6 text-brand-600" />
                    </div>
                    <div>
                        <h4 class="font-bold text-slate-800 text-lg ">{{ zone.name }}</h4>
                    </div>
                 </div>
              </div>
            </div>
          </section>

          <section>
            <div class="flex justify-between items-center mb-8">
              <div>
                <h3 class="text-2xl font-bold text-slate-800">{{ t('settings.tablesTitle') }}</h3>
                <p class="text-sm text-slate-500 mt-1 font-medium">{{ t('settings.tablesHint') }}</p>
              </div>
            </div>
            <div class="flex flex-col space-y-4">
              <div class="flex space-x-3 bg-white p-4 rounded-2xl border border-slate-200">
                <input v-model="tableName" :placeholder="t('settings.tablePlaceholder')" class="flex-1 bg-slate-50 border border-slate-100 rounded-xl px-4 py-3 outline-none focus:bg-white focus:ring-2 focus:ring-brand-500 transition-all font-bold text-slate-700" />
                <select v-model="tableZoneId" class="w-64 bg-slate-50 border border-slate-100 rounded-xl px-4 py-3 outline-none focus:bg-white font-bold text-slate-700">
                   <option value="" disabled>{{ t('settings.selectZone') }}</option>
                   <option v-for="z in store.zones" :key="z.id" :value="z.id">{{ z.name }}</option>
                </select>
                <button @click="addTable" class="bg-brand-600 text-white h-14 px-8 rounded-xl font-bold shadow-lg shadow-brand-100 active:scale-95 transition-all flex items-center">
                  <Plus class="w-5 h-5 mr-2" />
                  <span>{{ t('settings.addTable') }}</span>
                </button>
              </div>
            </div>
          </section>
        </div>

        <!-- Buffet Tiers Content -->
        <div v-if="activeTab === 'tiers' && !showSkeleton" class="space-y-12 animate-in fade-in slide-in-from-bottom-2 duration-300">
          <section>
            <div class="flex justify-between items-center mb-8 border-b border-slate-200 pb-8">
              <div>
                <h3 class="text-3xl font-bold text-slate-800">{{ t('settings.tiersTitle') }}</h3>
                <p class="text-sm text-slate-500 mt-1 font-medium ">{{ t('settings.tiersHint') }}</p>
              </div>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-8">
               <div v-for="tier in store.tiers" :key="tier.id" class="bg-white p-8 rounded-[40px] border border-slate-200 shadow-xl relative overflow-hidden group">
                  <div class="absolute top-0 right-0 p-6 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button type="button" :aria-label="t('settings.delete')" class="p-3 text-slate-500 hover:text-red-600 bg-slate-50 rounded-2xl"><Trash2 class="w-5 h-5" /></button>
                 </div>
                 <h4 class="text-2xl font-bold text-slate-800 ">{{ tier.name }}</h4>
                 <div class="mt-6 flex items-baseline">
                    <span class="text-4xl font-bold text-brand-600">฿{{ tier.price }}</span>
                    <span class="text-slate-400 font-bold ml-2 text-sm">{{ t('settings.perPax') }}</span>
                 </div>
                 <div class="mt-8 flex items-center space-x-6">
                    <div class="flex items-center text-slate-600 font-bold text-sm">
                       <Clock class="w-4 h-4 mr-2 opacity-50" />
                       {{ t('settings.minutes', { n: tier.duration }) }}
                    </div>
                 </div>
               </div>
               
               <div class="bg-slate-100/50 border-4 border-dashed border-slate-200 rounded-[40px] flex flex-col items-center justify-center p-12 hover:bg-slate-100/80 transition-all cursor-pointer group active:scale-95 shadow-inner">
                  <div class="w-16 h-16 bg-white rounded-3xl flex items-center justify-center shadow-lg mb-4 transform group-hover:rotate-12 transition-transform">
                     <Plus class="w-8 h-8 text-brand-600" />
                  </div>
                  <span class="font-bold text-slate-400   text-xs">{{ t('settings.createTier') }}</span>
               </div>
            </div>
          </section>
        </div>

        <div v-if="FEATURES.menuEditorTab && activeTab === 'menu'" class="space-y-12 animate-in fade-in slide-in-from-bottom-2 duration-300">
            <h2 class="text-4xl font-bold text-slate-800 opacity-20  tracking-[0.2em] py-24 text-center">{{ t('settings.menuSoon') }}</h2>
        </div>

        <KitchenSettingsPanel v-if="activeTab === 'kitchens'" />
        <BillSettingsPanel v-if="FEATURES.billSettingsTab && activeTab === 'bill'" />
      </main>
    </div>

    <!-- Premium Notification Modal -->
    <Teleport to="body">
        <div v-if="notification.show" class="fixed inset-0 z-[200] flex items-center justify-center p-6 text-slate-900">
            <div class="absolute inset-0 bg-slate-900/60 backdrop-blur-md animate-in fade-in duration-300" @click="notification.show = false"></div>
            <div class="bg-white w-full max-w-md rounded-[40px] shadow-2xl relative overflow-hidden animate-in zoom-in-95 duration-300 p-10 flex flex-col items-center text-center">
                <div :class="[
                    'w-20 h-20 rounded-[32px] flex items-center justify-center mb-6 shadow-xl',
                    notification.type === 'error' ? 'bg-red-50 text-red-500 shadow-red-100/50' : 
                    notification.type === 'success' ? 'bg-emerald-50 text-emerald-500 shadow-emerald-100/50' : 
                    'bg-amber-50 text-amber-500 shadow-amber-100/50'
                ]">
                    <component :is="notification.type === 'success' ? Check : (notification.type === 'error' ? Bell : Info)" class="w-10 h-10" />
                </div>
                <h3 class="text-xl font-bold text-slate-800 tracking-tighter  mb-2">
                    {{ notification.type === 'error' ? t('common.errorTitle') : notification.type === 'success' ? t('common.successTitle') : t('common.noticeTitle') }}
                </h3>
                <p class="text-slate-500 font-bold text-sm leading-relaxed mb-8">
                    {{ notification.message }}
                </p>
                <button @click="notification.show = false" class="w-full h-16 bg-slate-900 hover:bg-black text-white rounded-3xl font-bold   text-xs shadow-xl transition-all">
                    {{ t('common.ok') }}
                </button>
            </div>
        </div>
    </Teleport>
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
</style>
