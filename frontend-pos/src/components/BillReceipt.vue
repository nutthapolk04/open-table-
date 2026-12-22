<script setup lang="ts">
import { computed, onMounted } from "vue";
import type { Bill } from "../stores/bills";
import { fromBill, receiptSettings } from "../utils/receipt";
import ReceiptSlip from "./ReceiptSlip.vue";

// Bills-screen reprint: hidden on screen, shown by window.print(). Always marked REPRINT.
// BillsView prints right after mounting this, so it renders from the cached settings
// (prefetched below) and refreshes them in the background for the next reprint.
const props = defineProps<{ bill: Bill }>();
const data = computed(() => fromBill(props.bill, receiptSettings.value));
onMounted(() => void loadReceiptSettings());
</script>

<script lang="ts">
import { loadReceiptSettings } from "../utils/receipt";
void loadReceiptSettings(); // warm the cache when the bills screen loads
</script>

<template>
  <ReceiptSlip :data="data" reprint print />
</template>
