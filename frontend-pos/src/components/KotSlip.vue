<script setup lang="ts">
import { useI18n } from "vue-i18n";
import type { KitchenOrderGroup } from "../stores/kitchen";
import { formatDateTime } from "../stores/bills";

defineProps<{
  group: KitchenOrderGroup;
  kitchenName: string;
  reprint: boolean;
}>();

const { t, locale } = useI18n();
const itemName = (m: { name: string; nameTh?: string | null }) => (locale.value === "th" ? m.nameTh || m.name : m.name);
const orderNo = (n: number) => `#${String(n).padStart(6, "0")}`;
</script>

<template>
  <!-- Hidden on screen; window.print() shows only this block (see the print rules below). -->
  <Teleport to="body">
    <div class="pos-print-root kot-slip" aria-hidden="true">
      <h1>{{ t("kitchenAdmin.kot.title") }}</h1>
      <p v-if="reprint" class="center strong">{{ t("kitchenAdmin.kot.reprintMark") }}</p>
      <p class="center">{{ kitchenName }}</p>
      <hr />
      <p class="strong big">{{ orderNo(group.orderNo) }}</p>
      <p>{{ t("kitchenAdmin.table") }} {{ group.tableNumber }}<span v-if="group.zone"> ({{ group.zone }})</span></p>
      <p>{{ t("kitchenAdmin.orderedAt") }} {{ formatDateTime(group.createdAt) }}</p>
      <hr />
      <ul>
        <li v-for="item in group.items" :key="item.id">
          <span class="strong">{{ item.quantity }} x {{ itemName(item.menu) }}</span>
          <span v-if="item.note" class="note"> * {{ item.note }}</span>
        </li>
      </ul>
      <template v-if="group.remark">
        <hr />
        <p>{{ t("kitchenAdmin.remark") }}: {{ group.remark }}</p>
      </template>
      <hr />
      <p class="center small">{{ t("kitchenAdmin.kot.printedAt") }} {{ formatDateTime(new Date().toISOString()) }}</p>
    </div>
  </Teleport>
</template>

<style>
.pos-print-root {
  display: none;
}
@media print {
  body > *:not(.pos-print-root) {
    display: none !important;
  }
  .pos-print-root {
    display: block !important;
    width: 72mm;
    margin: 0;
    padding: 2mm;
    color: #000;
    background: #fff;
    font-family: "Sarabun", "Noto Sans Thai", Tahoma, sans-serif;
    font-size: 12pt;
    line-height: 1.35;
  }
  .pos-print-root h1 {
    font-size: 14pt;
    text-align: center;
    margin: 0 0 2mm;
  }
  .pos-print-root p,
  .pos-print-root ul {
    margin: 1mm 0;
    padding: 0;
    list-style: none;
  }
  .pos-print-root hr {
    border: 0;
    border-top: 1px dashed #000;
    margin: 2mm 0;
  }
  .pos-print-root .center {
    text-align: center;
  }
  .pos-print-root .strong {
    font-weight: 700;
  }
  .pos-print-root .big {
    font-size: 16pt;
  }
  .pos-print-root .small {
    font-size: 9pt;
  }
  .pos-print-root .note {
    display: block;
    padding-left: 4mm;
  }
}
</style>
