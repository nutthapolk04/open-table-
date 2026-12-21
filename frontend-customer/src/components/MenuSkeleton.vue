<template>
  <div class="p-4 grid grid-cols-2 gap-3" aria-hidden="true">
    <div v-for="n in 4" :key="n" class="h-56 rounded-2xl bg-[var(--ord-green-tint)] animate-pulse" />
  </div>
</template>
