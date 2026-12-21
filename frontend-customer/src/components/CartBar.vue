<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { ShoppingBasket } from 'lucide-vue-next'
import { money } from '../utils/format'

defineProps<{ count: number; total: number }>()
const emit = defineEmits<{ open: [] }>()
const { t } = useI18n()
</script>

<template>
  <!-- Sits above the tab bar -->
  <div class="fixed bottom-16 inset-x-0 z-30 flex justify-center pointer-events-none">
    <div class="w-full max-w-[480px] px-4 py-3 bg-white border-t border-[var(--ord-border)] pointer-events-auto">
      <button type="button" class="ord-btn !h-[3.25rem] !justify-between px-5 text-lg font-bold" @click="emit('open')">
        <span class="flex items-center gap-2">
          <ShoppingBasket class="w-5 h-5" aria-hidden="true" />
          {{ count }} {{ t('common.items') }}
        </span>
        <span>{{ t('cart.view') }}<template v-if="total > 0"> · ฿{{ money(total) }}</template></span>
      </button>
    </div>
  </div>
</template>
