<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { Clock } from 'lucide-vue-next'
import CartBar from '../components/CartBar.vue'
import CartSheet from '../components/CartSheet.vue'
import CategoryChips from '../components/CategoryChips.vue'
import LanguageSwitch from '../components/LanguageSwitch.vue'
import MenuSkeleton from '../components/MenuSkeleton.vue'
import ProductCard from '../components/ProductCard.vue'
import ProductSheet from '../components/ProductSheet.vue'
import SearchInput from '../components/SearchInput.vue'
import SessionHeader from '../components/SessionHeader.vue'
import SubmittedSheet from '../components/SubmittedSheet.vue'
import { useLocalized } from '../composables/useLocalized'
import { loadOrdersView } from '../router'
import { useOrderingStore } from '../stores/ordering'
import type { MenuItem } from '../types'

const { t, te } = useI18n()
const pick = useLocalized()
const router = useRouter()
const route = useRoute()
const store = useOrderingStore()

const ALL = '__all'
const query = ref('')
const activeId = ref(ALL)
const selected = ref<MenuItem | null>(null)
const cartOpen = ref(false)

const chips = computed(() => [
  { id: ALL, label: t('common.all') },
  ...store.categories.map((c) => ({ id: c.id, label: te(`categories.${c.name}`) ? t(`categories.${c.name}`) : c.name })),
])

const visible = computed(() => {
  const q = query.value.trim().toLowerCase()
  return store.items.filter((i) => {
    if (activeId.value !== ALL && i.categoryId !== activeId.value) return false
    if (!q) return true
    return i.name.toLowerCase().includes(q) || (i.nameTh ?? '').toLowerCase().includes(q)
  })
})

function onSelect(item: MenuItem) {
  if (!store.canOrder || item.status === 'SOLD_OUT') return
  selected.value = item
}
function onConfirm(p: { quantity: number; note: string }) {
  if (selected.value) store.addToCart(selected.value, p.quantity, p.note)
  selected.value = null
}
const navigating = ref(false)
onMounted(() => { void loadOrdersView().catch(() => {}) })
async function viewOrders() {
  if (navigating.value) return
  navigating.value = true
  try {
    // route param (not store.sessionId) so we always stay on the session in the address bar;
    // keep the sheet up until the orders page has really loaded so the tap never looks dead
    await router.push({ name: 'orders', params: { sessionId: String(route.params.sessionId || store.sessionId) } })
  } finally {
    navigating.value = false
    store.submittedOpen = false
  }
}
</script>

<template>
  <section :class="store.cartCount > 0 ? 'pb-24' : 'pb-4'">
    <div class="px-4 pt-4 flex items-center justify-between gap-3">
      <h1 class="ord-title">{{ t('menu.title') }}</h1>
      <LanguageSwitch />
    </div>

    <SessionHeader />

    <div
      v-if="store.timeUp"
      class="mx-4 mt-3 rounded-2xl bg-red-50 border border-red-200 text-[#B42318] text-sm font-semibold px-4 py-3 flex items-start gap-3"
      role="alert"
    >
      <Clock class="w-5 h-5 shrink-0" aria-hidden="true" />
      <p>{{ t('header.expiredHelp') }}</p>
    </div>

    <MenuSkeleton v-if="store.loadState === 'loading'" />

    <template v-else>
      <SearchInput v-model="query" />
      <CategoryChips v-model="activeId" :options="chips" />

      <p v-if="!visible.length" class="text-center text-[var(--ord-muted)] font-bold py-16">
        {{ query.trim() ? t('menu.noMatch') : t('menu.empty') }}
      </p>
      <div class="px-4 pt-4 grid grid-cols-2 gap-3">
        <ProductCard
          v-for="i in visible"
          :key="i.id"
          :item="i"
          :qty="store.qtyInCart(i.id)"
          :buffet="store.isBuffet"
          :disabled="!store.canOrder"
          @select="onSelect(i)"
        />
      </div>
    </template>

    <ProductSheet v-if="selected" :item="selected" :buffet="store.isBuffet" @close="selected = null" @confirm="onConfirm" />
    <CartSheet v-if="cartOpen" @close="cartOpen = false" />
    <SubmittedSheet v-if="store.submittedOpen" :busy="navigating" @close="store.submittedOpen = false" @view-orders="viewOrders" />
    <CartBar v-if="store.cartCount > 0 && !cartOpen" :count="store.cartCount" :total="store.cartTotal" @open="cartOpen = true" />
  </section>
</template>
