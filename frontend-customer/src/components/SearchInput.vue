<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { Search } from 'lucide-vue-next'

defineProps<{ modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const { t } = useI18n()
</script>

<template>
  <div class="relative mx-4 mt-4">
    <Search class="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-[var(--ord-muted)] pointer-events-none" aria-hidden="true" />
    <input
      :value="modelValue"
      type="search"
      class="ord-input !pl-12"
      :aria-label="t('menu.search')"
      :placeholder="t('menu.search')"
      @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
    />
  </div>
</template>
