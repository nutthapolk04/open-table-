<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { BellRing, Receipt } from 'lucide-vue-next'
import { useOrderingStore } from '../stores/ordering'
import type { ServiceRequestType } from '../types'

const { t } = useI18n()
const store = useOrderingStore()
const busy = ref<ServiceRequestType | null>(null)

async function send(type: ServiceRequestType) {
  if (busy.value) return
  busy.value = type
  try { await store.sendServiceRequest(type) } finally { busy.value = null }
}
</script>

<template>
  <div class="grid grid-cols-2 gap-3">
    <button type="button" class="ord-btn ord-btn-ghost" :disabled="busy !== null" @click="send('CALL_STAFF')">
      <BellRing class="w-5 h-5" aria-hidden="true" />{{ t('actions.callStaff') }}
    </button>
    <button type="button" class="ord-btn" :disabled="busy !== null" @click="send('REQUEST_BILL')">
      <Receipt class="w-5 h-5" aria-hidden="true" />{{ t('actions.requestBill') }}
    </button>
  </div>
</template>
