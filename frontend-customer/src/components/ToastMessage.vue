<script setup lang="ts">
import { useOrderingStore } from '../stores/ordering'
const store = useOrderingStore()
</script>

<template>
  <div class="fixed top-4 inset-x-0 z-50 flex justify-center px-4 pointer-events-none" aria-live="polite" role="status">
    <div
      v-if="store.toast"
      :key="store.toast.id"
      class="ord-fade-in max-w-[448px] w-full rounded-2xl px-4 py-3 text-sm font-semibold shadow-lg pointer-events-auto"
      :class="store.toast.kind === 'success' ? 'bg-[var(--ord-green-dark)] text-white' : 'bg-white text-[#B42318] border border-[var(--ord-danger)]'"
    >
      {{ store.toast.message }}
    </div>
  </div>
</template>
