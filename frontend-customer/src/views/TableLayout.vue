<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { AlertCircle, HeartHandshake, SearchX } from 'lucide-vue-next'
import OrderingShell from '../components/OrderingShell.vue'
import DeviceGateScreen from '../components/DeviceGateScreen.vue'
import StateScreen from '../components/StateScreen.vue'
import TabBar from '../components/TabBar.vue'
import ToastMessage from '../components/ToastMessage.vue'
import LanguageSwitch from '../components/LanguageSwitch.vue'
import { useOrderingStore } from '../stores/ordering'

const { t } = useI18n()
const route = useRoute()
const store = useOrderingStore()

const showTabs = computed(() =>
  store.loadState !== 'notfound' && store.loadState !== 'error' && !store.closed && store.deviceStatus !== 'PENDING' && store.deviceStatus !== 'REJECTED')

watch(
  () => route.params.sessionId as string,
  (id) => { if (id && id !== store.sessionId) void store.init(id) },
  { immediate: true },
)
onBeforeUnmount(() => store.dispose())
</script>

<template>
  <OrderingShell>
    <ToastMessage />
    <main class="flex-1" :class="showTabs ? 'pb-20' : ''">
      <StateScreen v-if="store.loadState === 'notfound'" :title="t('states.notFoundTitle')" :body="t('states.notFoundBody')" tone="warn">
        <template #icon><SearchX class="w-8 h-8" /></template>
        <LanguageSwitch />
      </StateScreen>
      <StateScreen v-else-if="store.loadState === 'error'" :title="t('states.loadFailedTitle')" :body="t('states.loadFailedBody')" tone="warn">
        <template #icon><AlertCircle class="w-8 h-8" /></template>
        <button type="button" class="ord-btn !w-auto px-8" @click="store.init(store.sessionId)">{{ t('common.retry') }}</button>
      </StateScreen>
      <StateScreen v-else-if="store.closed" :title="t('states.thanksTitle')" :body="t('states.thanksBody')">
        <template #icon><HeartHandshake class="w-8 h-8" /></template>
        <LanguageSwitch />
      </StateScreen>
      <DeviceGateScreen v-else-if="store.deviceStatus === 'PENDING' || store.deviceStatus === 'REJECTED'" />
      <router-view v-else />
    </main>
    <TabBar v-if="showTabs" :session-id="store.sessionId" />
  </OrderingShell>
</template>
