<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Armchair, Ban, Hourglass } from 'lucide-vue-next'
import LanguageSwitch from './LanguageSwitch.vue'
import { useOrderingStore } from '../stores/ordering'

const { t } = useI18n()
const store = useOrderingStore()
const rejected = computed(() => store.deviceStatus === 'REJECTED')
const table = computed(() => store.session?.table)
const stillWaiting = ref(false)

async function check() {
  stillWaiting.value = false
  const status = await store.joinTable()
  stillWaiting.value = status === 'PENDING'
}
</script>

<template>
  <section class="min-h-[70vh] px-6 flex flex-col items-center justify-center text-center gap-3">
    <span
      class="w-16 h-16 rounded-full flex items-center justify-center"
      :class="rejected ? 'bg-red-50 text-[var(--ord-danger)]' : 'bg-[var(--ord-green-tint)] text-[var(--ord-green)]'"
      aria-hidden="true"
    >
      <Ban v-if="rejected" class="w-8 h-8" />
      <Hourglass v-else class="w-8 h-8" />
    </span>

    <p v-if="table" class="inline-flex items-center gap-2 px-3 py-1 rounded-full text-sm font-semibold bg-[var(--ord-green-tint)] text-[var(--ord-green-dark)]">
      <Armchair class="w-4 h-4" aria-hidden="true" />
      <span>{{ table.zone?.name ? `${table.zone.name} · ` : '' }}{{ t('header.table') }} {{ table.number }}</span>
    </p>

    <div aria-live="polite" aria-atomic="true" class="flex flex-col gap-2">
      <template v-if="rejected">
        <h1 class="ord-title">{{ t('states.deviceRejectedTitle') }}</h1>
        <p class="text-[var(--ord-muted)] font-semibold">{{ t('states.deviceRejectedBody') }}</p>
      </template>
      <template v-else>
        <h1 class="ord-title">{{ t('states.deviceWaitTitle') }}</h1>
        <p class="text-[var(--ord-muted)] font-semibold">{{ t('states.deviceWaitBody') }}</p>
        <p v-if="stillWaiting && !store.joining" class="text-sm font-semibold text-[var(--ord-muted)]">{{ t('states.deviceStillWaiting') }}</p>
      </template>
    </div>

    <button v-if="!rejected" type="button" class="ord-btn !w-auto px-8" :disabled="store.joining" @click="check">
      {{ store.joining ? t('states.deviceChecking') : t('states.deviceCheck') }}
    </button>
    <LanguageSwitch />
  </section>
</template>
