<script setup lang="ts">
export interface ChipOption { id: string; label: string }
defineProps<{ options: ChipOption[]; modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [id: string] }>()
</script>

<template>
  <div class="ord-noscroll flex gap-2 overflow-x-auto px-4 py-3 border-b border-[var(--ord-border)]" role="group" aria-label="Categories">
    <button
      v-for="o in options"
      :key="o.id"
      type="button"
      :class="modelValue === o.id ? 'ord-chip-on' : 'ord-chip'"
      :aria-pressed="modelValue === o.id"
      @click="emit('update:modelValue', o.id)"
    >
      {{ o.label }}
    </button>
  </div>
</template>
