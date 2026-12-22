<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { Hourglass } from 'lucide-vue-next'
import BottomSheet from './BottomSheet.vue'

defineProps<{ busy?: boolean }>()
const emit = defineEmits<{ close: []; viewOrders: [] }>()
const { t } = useI18n()
</script>

<template>
  <BottomSheet :title="t('submitted.title')" @close="emit('close')">
    <div class="flex flex-col items-center text-center gap-3 py-4" role="status">
      <span class="w-16 h-16 rounded-full bg-[var(--ord-green-tint)] text-[var(--ord-green)] flex items-center justify-center" aria-hidden="true">
        <Hourglass class="w-8 h-8" />
      </span>
      <p class="text-lg font-bold text-[var(--ord-green-dark)]">{{ t('submitted.waiting') }}</p>
      <p class="text-[var(--ord-muted)]">{{ t('submitted.help') }}</p>
    </div>
    <template #footer>
      <div class="flex flex-col gap-2">
        <button type="button" class="ord-btn" :disabled="busy" :aria-busy="busy ? 'true' : undefined" @click="emit('viewOrders')">{{ t('submitted.viewOrders') }}</button>
        <button type="button" class="ord-btn ord-btn-ghost" @click="emit('close')">{{ t('submitted.keepOrdering') }}</button>
      </div>
    </template>
  </BottomSheet>
</template>
