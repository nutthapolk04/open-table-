<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { setLocale, type Locale } from '../locales'

const { locale } = useI18n()
const options: Locale[] = ['th', 'en']
</script>

<template>
  <div class="ord-lang" role="group" aria-label="Language / ภาษา">
    <button
      v-for="l in options"
      :key="l"
      type="button"
      :class="{ 'is-on': locale === l }"
      :aria-pressed="locale === l"
      @click="setLocale(l)"
    >
      {{ l.toUpperCase() }}
    </button>
  </div>
</template>
