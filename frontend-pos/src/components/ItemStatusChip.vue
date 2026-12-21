<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { ItemStatus } from "../stores/pos";

const props = defineProps<{ status: ItemStatus }>();
const { t } = useI18n();

const classes: Record<ItemStatus, string> = {
  PENDING: "bg-amber-100 text-amber-800",
  COOKING: "bg-orange-100 text-orange-800",
  SENDING: "bg-sky-100 text-sky-800",
  SERVED: "bg-emerald-100 text-emerald-800",
  CANCELLED: "bg-rose-100 text-rose-700",
};
const cls = computed(() => classes[props.status] ?? "bg-slate-100 text-slate-600");
</script>

<template>
  <span class="inline-block text-[10px] font-black px-2 py-0.5 rounded-md whitespace-nowrap" :class="cls">{{ t(`itemStatus.${status}`) }}</span>
</template>
