<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { AlertCircle, Loader } from 'lucide-vue-next'
import api from '../api'
import LanguageSwitch from '../components/LanguageSwitch.vue'
import OrderingShell from '../components/OrderingShell.vue'
import StateScreen from '../components/StateScreen.vue'
import { parseApiError } from '../utils/apiError'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const errorKey = ref('')
const loading = ref(true)

onMounted(async () => {
    const tableId = route.params.tableId
    try {
        const response = await api.get<{ id?: string }>(`/tables/${tableId}/session/active`)
        if (response.data && response.data.id) {
            router.replace(`/table/${response.data.id}`)
            return
        }
        errorKey.value = 'states.fixedNone'
    } catch (err) {
        errorKey.value = parseApiError(err).status === 403 ? 'states.fixedZoneClosed' : 'states.fixedFailed'
    } finally {
        loading.value = false
    }
})
</script>

<template>
    <OrderingShell>
        <StateScreen v-if="loading" :title="t('states.checking')" role="status">
            <template #icon><Loader class="w-8 h-8 animate-spin" /></template>
        </StateScreen>
        <StateScreen v-else :title="t('states.sorry')" :body="t(errorKey)" tone="warn">
            <template #icon><AlertCircle class="w-8 h-8" /></template>
            <button type="button" class="ord-btn !w-auto px-8" @click="router.go(0)">{{ t('common.retry') }}</button>
            <LanguageSwitch />
        </StateScreen>
    </OrderingShell>
</template>
