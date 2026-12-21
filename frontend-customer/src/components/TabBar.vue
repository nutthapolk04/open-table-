<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { ClipboardList, Utensils } from 'lucide-vue-next'

const props = defineProps<{ sessionId: string }>()
const { t } = useI18n()
const route = useRoute()
const isOrders = computed(() => route.name === 'orders')
const base = computed(() => `/table/${props.sessionId}`)
</script>

<template>
  <nav
    class="ord-tabbar fixed bottom-0 z-20 w-full max-w-[480px] h-16 flex justify-around items-center"
    :aria-label="t('tab.menu') + ' / ' + t('tab.orders')"
  >
    <router-link
      :to="base"
      class="ord-tab flex flex-col items-center gap-1 px-6 py-2 text-xs font-medium transition-colors"
      :class="{ 'is-on': !isOrders }"
      :aria-current="!isOrders ? 'page' : undefined"
    >
      <Utensils :class="['w-6 h-6', !isOrders ? 'stroke-[2.5]' : 'stroke-[2]']" aria-hidden="true" />
      <span>{{ t('tab.menu') }}</span>
    </router-link>
    <router-link
      :to="`${base}/orders`"
      class="ord-tab flex flex-col items-center gap-1 px-6 py-2 text-xs font-medium transition-colors"
      :class="{ 'is-on': isOrders }"
      :aria-current="isOrders ? 'page' : undefined"
    >
      <ClipboardList :class="['w-6 h-6', isOrders ? 'stroke-[2.5]' : 'stroke-[2]']" aria-hidden="true" />
      <span>{{ t('tab.orders') }}</span>
    </router-link>
  </nav>
</template>
