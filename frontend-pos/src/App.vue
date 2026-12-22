<script setup lang="ts">
import { onMounted } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import { Monitor, Settings, Globe, ChefHat, ClipboardList, Receipt } from "lucide-vue-next";
import { usePosStore } from "./stores/pos";
import { FEATURES } from "./utils/features";

const route = useRoute();
const { t, locale } = useI18n();
const store = usePosStore();

onMounted(() => {
  console.log("POS App Initialized - Path:", route.path);
  store.refreshAll();
});

const getPageTitle = () => {
  switch (route.path) {
    case "/tables":
      return t("posModule.tableOverview");
    case "/queue":
      return t("queue.title");
    default:
      if (route.path.startsWith("/order")) return t("posModule.title");
      return t("posModule.title");
  }
};

const toggleLanguage = () => {
  locale.value = locale.value === "en" ? "th" : "en";
};


</script>

<template>
  <div class="flex h-screen bg-app font-sans overflow-hidden">
    <!-- Professional Dark Sidebar -->
    <aside v-if="route.path !== '/kitchen'" class="w-24 bg-sidebar flex flex-col items-center py-6 shrink-0 z-20 shadow-2xl">
      <div class="mb-10 text-white flex flex-col items-center">
        <div class="w-12 h-12 bg-brand-600 rounded-xl flex items-center justify-center shadow-lg mb-2">
          <Monitor class="w-6 h-6" />
        </div>
        <span class="text-[10px] font-bold uppercase tracking-tight opacity-70">{{ t('shell.appName') }}</span>
      </div>

      <nav class="flex-1 flex flex-col space-y-4">
        <router-link to="/tables" :aria-label="t('shell.navPos')" class="w-14 h-14 rounded-2xl flex items-center justify-center transition-all group relative" :class="route.path.startsWith('/tables') || route.path.startsWith('/order') ? 'bg-sidebar-active text-white shadow-lg ring-2 ring-brand-500' : 'text-slate-400 hover:bg-sidebar-active hover:text-slate-300'">
          <Monitor class="w-6 h-6" />
          <div class="absolute left-full ml-4 px-3 py-1.5 bg-slate-900 text-white text-[10px] font-bold rounded-lg opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity whitespace-nowrap z-50 shadow-xl border border-slate-700">{{ t('shell.navPos') }}</div>
        </router-link>

        <router-link to="/queue" :aria-label="t('queue.title')" class="w-14 h-14 rounded-2xl flex items-center justify-center transition-all group relative" :class="route.path === '/queue' ? 'bg-sidebar-active text-white shadow-lg ring-2 ring-brand-500' : 'text-slate-400 hover:bg-sidebar-active hover:text-slate-300'">
          <ClipboardList class="w-6 h-6" aria-hidden="true" />
          <span v-if="store.pendingItemCount > 0" data-test="queue-badge" class="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center border-2 border-sidebar" :class="store.newOrderSignal ? 'animate-pulse' : ''">{{ store.pendingItemCount }}<span class="sr-only"> {{ t('queue.pendingSr') }}</span></span>
          <span v-if="store.openRequestCount > 0" data-test="request-badge" class="absolute -bottom-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-amber-400 text-slate-900 text-[10px] font-black flex items-center justify-center border-2 border-sidebar">{{ store.openRequestCount }}<span class="sr-only"> {{ t('queue.serviceRequests') }}</span></span>
          <span v-if="FEATURES.joinRequestsPanel && store.deviceRequestCount > 0" data-test="join-badge" class="absolute -bottom-1 -left-1 min-w-5 h-5 px-1 rounded-full bg-sky-500 text-white text-[10px] font-black flex items-center justify-center border-2 border-sidebar">{{ store.deviceRequestCount }}<span class="sr-only"> {{ t('queue.joinRequestsSr') }}</span></span>
          <div class="absolute left-full ml-4 px-3 py-1.5 bg-slate-900 text-white text-[10px] font-bold rounded-lg opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity whitespace-nowrap z-50 shadow-xl border border-slate-700">{{ t('queue.title') }}</div>
        </router-link>

        <router-link to="/kitchen" :aria-label="t('shell.navKitchen')" class="w-14 h-14 rounded-2xl flex items-center justify-center transition-all group relative" :class="route.path === '/kitchen' ? 'bg-sidebar-active text-white shadow-lg ring-2 ring-brand-500' : 'text-slate-400 hover:bg-sidebar-active hover:text-slate-300'">
          <ChefHat class="w-6 h-6" />
          <div class="absolute left-full ml-4 px-3 py-1.5 bg-slate-900 text-white text-[10px] font-bold rounded-lg opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity whitespace-nowrap z-50 shadow-xl border border-slate-700">{{ t('shell.navKitchen') }}</div>
        </router-link>

        <router-link v-if="FEATURES.billsPage" to="/bills" :aria-label="t('bills.title')" class="w-14 h-14 rounded-2xl flex items-center justify-center transition-all group relative" :class="route.path === '/bills' ? 'bg-sidebar-active text-white shadow-lg ring-2 ring-brand-500' : 'text-slate-400 hover:bg-sidebar-active hover:text-slate-300'">
          <Receipt class="w-6 h-6" />
          <div class="absolute left-full ml-4 px-3 py-1.5 bg-slate-900 text-white text-[10px] font-bold rounded-lg opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity whitespace-nowrap z-50 shadow-xl border border-slate-700">{{ t('bills.title') }}</div>
        </router-link>

        <router-link to="/settings" :aria-label="t('shell.navSettings')" class="w-14 h-14 rounded-2xl flex items-center justify-center transition-all group relative" :class="route.path.startsWith('/settings') ? 'bg-sidebar-active text-white shadow-lg ring-2 ring-brand-500' : 'text-slate-400 hover:bg-sidebar-active hover:text-slate-300'">
          <Settings class="w-6 h-6" aria-hidden="true" />
          <div class="absolute left-full ml-4 px-3 py-1.5 bg-slate-900 text-white text-[10px] font-bold rounded-lg opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity whitespace-nowrap z-50 shadow-xl border border-slate-700">{{ t('shell.navSettings') }}</div>
        </router-link>
      </nav>

      <div class="mt-auto flex flex-col space-y-4">
        <button type="button" :aria-label="t('shell.language')" @click="toggleLanguage" class="w-14 h-14 rounded-2xl flex flex-col items-center justify-center text-slate-400 hover:bg-sidebar-active transition-all">
          <Globe class="w-5 h-5 mb-1" />
          <span class="text-[9px] font-black uppercase">{{ locale }}</span>
        </button>
        <!-- Logout hidden: the POS has no login/session yet, so there is nothing to sign out of. -->
      </div>
    </aside>

    <!-- Main Content Area -->
    <div class="flex-1 flex flex-col overflow-hidden">
      <!-- Secondary Top Header -->
      <header v-if="route.path !== '/kitchen'" class="h-16 bg-white border-b border-slate-200 px-8 flex items-center justify-between z-10 shrink-0 shadow-sm">
        <div class="flex items-center space-x-4">
           <div class="p-2 bg-brand-50 rounded-xl">
             <Monitor class="w-5 h-5 text-brand-600" />
           </div>
           <div>
             <h1 class="text-base font-bold text-navy">{{ getPageTitle() }}</h1>
             <p class="text-xs text-slate-500 font-medium">{{ t('shell.branch') }}</p>
           </div>
        </div>


      </header>

      <main class="flex-1 overflow-hidden">
        <!-- explicit duration: do not depend on transitionend / computed styles, so a view without an element root can never leave the page blank -->
        <router-view v-slot="{ Component }">
          <transition name="fade" mode="out-in" :duration="{ enter: 150, leave: 150 }">
            <component :is="Component" />
          </transition>
        </router-view>
      </main>
    </div>
  </div>
</template>

<style>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.15s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
