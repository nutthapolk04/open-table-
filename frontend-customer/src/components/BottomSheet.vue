<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { X } from 'lucide-vue-next'

defineProps<{ title: string; subtitle?: string }>()
const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const panel = ref<HTMLElement | null>(null)
let opener: HTMLElement | null = null

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') { emit('close'); return }
  if (e.key !== 'Tab' || !panel.value) return
  const els = Array.from(panel.value.querySelectorAll<HTMLElement>(FOCUSABLE))
  if (!els.length) return
  const first = els[0]
  const last = els[els.length - 1]
  const active = document.activeElement
  if (e.shiftKey && active === first) { e.preventDefault(); last.focus() }
  else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus() }
}

onMounted(async () => {
  opener = document.activeElement as HTMLElement | null
  document.addEventListener('keydown', onKey)
  document.body.style.overflow = 'hidden'
  await nextTick()
  panel.value?.focus()
})
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKey)
  document.body.style.overflow = ''
  opener?.focus?.()
})
</script>

<template>
  <div class="fixed inset-0 z-40 flex items-end justify-center">
    <div class="absolute inset-0 bg-black/40" aria-hidden="true" @click="emit('close')" />
    <div
      ref="panel"
      role="dialog"
      aria-modal="true"
      :aria-label="title"
      tabindex="-1"
      class="ord-sheet-up relative w-full max-w-[480px] bg-white rounded-t-[1.5rem] max-h-[92vh] overflow-y-auto focus:outline-none"
    >
      <div class="p-4 pb-2 flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h2 class="text-xl font-bold text-[var(--ord-text)] leading-tight">{{ title }}</h2>
          <p v-if="subtitle" class="text-[var(--ord-muted)] mt-0.5">{{ subtitle }}</p>
        </div>
        <button
          type="button"
          class="shrink-0 w-11 h-11 -mr-2 rounded-full flex items-center justify-center active:scale-95"
          :aria-label="t('common.close')"
          @click="emit('close')"
        >
          <X class="w-6 h-6 text-[var(--ord-text)]" aria-hidden="true" />
        </button>
      </div>
      <div class="px-4 pb-4"><slot /></div>
      <div v-if="$slots.footer" class="sticky bottom-0 bg-white border-t border-[var(--ord-border)] p-4">
        <slot name="footer" />
      </div>
    </div>
  </div>
</template>
