<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ItemStatus } from '../types'

const props = defineProps<{ status: ItemStatus }>()
const { t } = useI18n()

// Colours keep >= 4.5:1 contrast on their backgrounds.
const tone = computed(() => {
  switch (props.status) {
    case 'PENDING': return 'bg-amber-100 text-amber-900'
    case 'COOKING': return 'bg-orange-100 text-orange-900'
    case 'SENDING': return 'bg-sky-100 text-sky-900'
    case 'SERVED': return 'bg-[var(--ord-green-tint)] text-[var(--ord-green-dark)]'
    case 'CANCELLED': return 'bg-red-100 text-red-800'
    default: return 'bg-slate-100 text-slate-700'
  }
})
</script>

<template>
  <span class="ord-chip-status" :class="tone">{{ t(`status.${status}`) }}</span>
</template>
