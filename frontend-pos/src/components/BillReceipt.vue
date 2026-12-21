<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { Bill } from "../stores/bills";
import { billTableNumbers, formatDateTime, formatMoney } from "../stores/bills";

const props = defineProps<{ bill: Bill }>();
const { t, locale } = useI18n();

const tables = computed(() => billTableNumbers(props.bill).join(", "));
const when = computed(() => formatDateTime(props.bill.paidAt ?? props.bill.createdAt));
const name = (i: { name: string; nameTh?: string | null }) => (locale.value === "th" ? i.nameTh || i.name : i.name);
</script>

<template>
  <!-- Hidden on screen; shown by window.print() (print rules live in KotSlip.vue's global style block). -->
  <Teleport to="body">
    <div class="pos-print-root receipt" aria-hidden="true">
      <h1>{{ t("bills.receipt.shopName") }}</h1>
      <p class="center">{{ t("bills.receipt.title") }}</p>
      <p v-if="bill.status === 'VOIDED'" class="center strong">{{ t("bills.receipt.voidedNotice") }}</p>
      <hr />
      <p>{{ t("bills.receipt.billNo") }}: {{ bill.billNo }}</p>
      <p>{{ t("bills.receipt.date") }}: {{ when }}</p>
      <p>{{ t("bills.receipt.tables") }}: {{ tables }}</p>
      <hr />
      <table>
        <tbody>
          <tr v-if="bill.lines && bill.lines.buffetCharge > 0">
            <td>{{ t("bills.detail.buffet") }}</td>
            <td class="r">{{ formatMoney(bill.lines.buffetCharge) }}</td>
          </tr>
          <tr v-for="(it, idx) in bill.lines?.items ?? []" :key="idx">
            <td>{{ it.quantity }} x {{ name(it) }}</td>
            <td class="r">{{ formatMoney(it.total) }}</td>
          </tr>
        </tbody>
      </table>
      <hr />
      <table>
        <tbody>
          <tr>
            <td>{{ t("bills.charges.subtotal") }}</td>
            <td class="r">{{ formatMoney(bill.buffetCharge + bill.itemsSubtotal) }}</td>
          </tr>
          <tr v-if="bill.discount > 0">
            <td>{{ bill.discountRate ? t("bills.charges.discountRate", { rate: bill.discountRate }) : t("bills.charges.discount") }}</td>
            <td class="r">-{{ formatMoney(bill.discount) }}</td>
          </tr>
          <tr v-if="bill.serviceCharge > 0">
            <td>{{ t("bills.charges.service", { rate: bill.serviceChargeRate }) }}</td>
            <td class="r">{{ formatMoney(bill.serviceCharge) }}</td>
          </tr>
          <tr v-if="bill.vat > 0">
            <td>{{ t("bills.charges.vat", { rate: bill.vatRate }) }}</td>
            <td class="r">{{ formatMoney(bill.vat) }}</td>
          </tr>
          <tr class="strong">
            <td>{{ t("bills.charges.total") }}</td>
            <td class="r">{{ formatMoney(bill.total) }}</td>
          </tr>
        </tbody>
      </table>
      <hr />
      <table>
        <tbody>
          <tr>
            <td>{{ t("bills.detail.payment") }}</td>
            <td class="r">{{ t(`bills.kinds.${bill.kind}`) }}</td>
          </tr>
          <tr v-if="bill.kind === 'cash'">
            <td>{{ t("bills.detail.received") }}</td>
            <td class="r">{{ formatMoney(bill.received) }}</td>
          </tr>
          <tr v-if="bill.kind === 'cash'">
            <td>{{ t("bills.detail.change") }}</td>
            <td class="r">{{ formatMoney(bill.change) }}</td>
          </tr>
        </tbody>
      </table>
      <hr />
      <p class="center">{{ t("bills.receipt.thanks") }}</p>
    </div>
  </Teleport>
</template>

<style>
@media print {
  .pos-print-root.receipt table {
    width: 100%;
    border-collapse: collapse;
  }
  .pos-print-root.receipt td {
    padding: 0.5mm 0;
    vertical-align: top;
  }
  .pos-print-root.receipt td.r {
    text-align: right;
    white-space: nowrap;
    padding-left: 3mm;
  }
}
</style>
