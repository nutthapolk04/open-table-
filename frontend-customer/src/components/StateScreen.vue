<script setup lang="ts">
defineProps<{ title: string; body?: string; tone?: 'ok' | 'warn' }>()
</script>

<template>
  <section class="min-h-[70vh] px-6 flex flex-col items-center justify-center text-center gap-3" role="status">
    <span
      class="w-16 h-16 rounded-full flex items-center justify-center"
      :class="tone === 'warn' ? 'bg-red-50 text-[var(--ord-danger)]' : 'bg-[var(--ord-green-tint)] text-[var(--ord-green)]'"
      aria-hidden="true"
    >
      <slot name="icon" />
    </span>
    <h1 class="ord-title">{{ title }}</h1>
    <p v-if="body" class="text-[var(--ord-muted)] font-semibold">{{ body }}</p>
    <slot />
  </section>
</template>
