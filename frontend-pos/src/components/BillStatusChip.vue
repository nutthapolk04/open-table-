<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { BillStatus, BillKind } from "../stores/bills";

const props = defineProps<{ status: BillStatus; kind?: BillKind }>();
const { t } = useI18n();

const label = computed(() =>
  props.status === "PENDING_PAYMENT" && props.kind === "qr"
    ? t("bills.statuses.PENDING_QR")
    : t(`bills.statuses.${props.status}`),
);
const cls = computed(
  () =>
    ({
      PAID: "bg-emerald-100 text-emerald-800",
      VOIDED: "bg-rose-100 text-rose-800",
      PENDING_PAYMENT: "bg-amber-100 text-amber-800",
      CANCELLED: "bg-slate-200 text-slate-700",
    })[props.status],
);
</script>

<template>
  <span class="inline-block px-2.5 py-0.5 rounded-full text-xs font-black whitespace-nowrap" :class="cls">{{ label }}</span>
</template>
