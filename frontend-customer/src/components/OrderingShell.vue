<script setup lang="ts">
// Mobile shell: centred 480px column, same structure as UPOS OrderingLayout.
</script>

<template>
  <div class="min-h-screen flex justify-center bg-[#EAF3F3]">
    <div class="ord-root w-full max-w-[480px] flex flex-col min-h-screen relative">
      <slot />
    </div>
  </div>
</template>
