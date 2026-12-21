<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Clock, Armchair } from 'lucide-vue-next'
import { useOrderingStore } from '../stores/ordering'
import { formatDuration } from '../utils/format'

const { t } = useI18n()
const store = useOrderingStore()
const s = computed(() => store.session)
const countdown = computed(() => formatDuration(store.remainingMs ?? 0))
const low = computed(() => store.remainingMs !== null && store.remainingMs > 0 && store.remainingMs <= 10 * 60 * 1000)
</script>

<template>
  <div v-if="s" class="ord-card mx-4 mt-3 px-4 py-3">
    <div class="flex items-center gap-3">
      <Armchair class="shrink-0 w-5 h-5 text-[var(--ord-green)]" aria-hidden="true" />
      <div class="flex-1 min-w-0">
        <p class="text-xs text-[var(--ord-muted)]">{{ s.table.zone?.name || t('header.table') }}</p>
        <p class="font-bold truncate">{{ t('header.table') }} {{ s.table.number }}</p>
      </div>
      <span class="shrink-0 px-3 py-1 rounded-full text-sm font-semibold bg-[var(--ord-green-tint)] text-[var(--ord-green-dark)]">
        {{ store.isBuffet ? t('header.buffet') : t('header.alaCarte') }}
      </span>
    </div>

    <div v-if="store.isBuffet" class="mt-3 pt-3 border-t border-[var(--ord-border)] flex items-center justify-between gap-3">
      <div class="min-w-0">
        <p class="font-semibold truncate">{{ s.tier?.name }}</p>
        <p class="text-xs text-[var(--ord-muted)]">{{ t('header.guests', { n: s.customerCount }) }}</p>
      </div>
      <div v-if="store.timeUp" class="flex items-center gap-1.5 text-[#B42318] font-bold">
        <Clock class="w-4 h-4" aria-hidden="true" />
        <span>{{ t('header.expired') }}</span>
      </div>
      <div v-else class="text-right">
        <p class="text-xs text-[var(--ord-muted)]">{{ t('header.timeLeft') }}</p>
        <p
          class="font-bold tabular-nums text-lg flex items-center justify-end gap-1.5"
          :class="low ? 'text-[#B42318]' : 'text-[var(--ord-green-dark)]'"
          role="timer"
        >
          <Clock class="w-4 h-4" aria-hidden="true" />{{ countdown }}
        </p>
      </div>
    </div>
  </div>
</template>
