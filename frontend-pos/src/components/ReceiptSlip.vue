<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { receiptBigNo, receiptDate, receiptMoney, trimRate, type ReceiptData } from "../utils/receipt";

/**
 * 80mm receipt in the UPOS V3 layout.
 * - default: renders inline (settings preview).
 * - `print`: teleports to <body> as a hidden `.pos-print-root`, shown only by window.print().
 * Labels are fixed (UPOS prints the same labels whatever the UI language); only item names follow the locale.
 */
const props = defineProps<{
  data: ReceiptData;
  /** marks the slip REPRINT / สำเนา */
  reprint?: boolean;
  /** render as the hidden print root */
  print?: boolean;
  /** "print date time" shown at the bottom; defaults to now */
  printedAt?: string | Date;
}>();

const { t, locale } = useI18n();
const printedAtText = computed(() => receiptDate(props.printedAt ?? new Date()));
const voided = computed(() => props.data.voided);
const m = (n: number) => receiptMoney(n, voided.value);
const itemName = (i: { name: string; nameTh: string | null }) => (locale.value === "th" ? i.nameTh || i.name : i.name);
const showSc = computed(() => props.data.serviceCharge > 0);
const showVat = computed(() => props.data.vat > 0);
const kindLabel = computed(() => t(`receipt.slip.kinds.${props.data.kind}`));
const buffetText = (b: ReceiptData["buffet"][number]) => {
  const tier = t("receipt.slip.buffetLine", { tier: b.tierName, price: b.unitPrice == null ? "" : receiptMoney(b.unitPrice), guests: b.guests }).replace(/\s+/g, " ").trim();
  return b.table ? `${b.table}: ${tier}` : tier;
};
</script>

<template>
  <Teleport to="body" :disabled="!print">
    <div class="receipt-slip" :class="{ 'pos-print-root receipt-slip-print': print }" :aria-hidden="print ? 'true' : undefined" data-test="receipt-slip">
      <header class="rs-center">
        <h1 class="rs-shop">{{ data.shopName }}</h1>
        <p v-if="data.branchName">{{ data.branchName }}</p>
        <p v-if="data.address" class="rs-small">{{ data.address }}</p>
        <p v-if="data.phone" class="rs-small">{{ t("receipt.slip.tel") }}: {{ data.phone }}</p>
        <p v-if="data.taxId" class="rs-small">{{ t("receipt.slip.taxId") }}: {{ data.taxId }}</p>
        <p class="rs-title">{{ t("receipt.slip.title") }}</p>
        <p v-if="reprint" class="rs-mark" data-test="reprint-mark">{{ t("receipt.slip.reprint") }}</p>
        <template v-if="voided">
          <p class="rs-mark rs-box" data-test="void-mark">{{ t("receipt.slip.voidMark") }}</p>
          <p class="rs-small">{{ t("receipt.slip.voidNotice") }}</p>
          <p v-if="data.voidReason" class="rs-small">{{ t("receipt.slip.voidReason") }}: {{ data.voidReason }}</p>
        </template>
        <p class="rs-big">{{ receiptBigNo(data.billNo) }}</p>
      </header>

      <dl class="rs-fields">
        <div v-if="data.posId"><dt>{{ t("receipt.slip.posId") }}</dt><dd>{{ data.posId }}</dd></div>
        <div><dt>{{ t("receipt.slip.date") }}</dt><dd>{{ receiptDate(data.date) }}</dd></div>
        <div><dt>{{ t("receipt.slip.receiptNo") }}</dt><dd>{{ data.billNo }}</dd></div>
        <div><dt>{{ t("receipt.slip.serviceBy") }}</dt><dd>{{ data.serviceBy }}</dd></div>
        <div v-if="data.tables.length"><dt>{{ t("receipt.slip.table") }}</dt><dd>{{ data.tables.join(", ") }}</dd></div>
      </dl>

      <hr />
      <ul class="rs-rows">
        <li v-for="(b, i) in data.buffet" :key="`b${i}`"><span>{{ buffetText(b) }}</span><span class="rs-r">{{ m(b.amount) }}</span></li>
        <li v-if="data.included.length" class="rs-inc-head" data-test="receipt-included-head"><span class="rs-small">{{ t("receipt.slip.included") }}</span></li>
        <li v-for="(it, i) in data.included" :key="`n${i}`" class="rs-inc" data-test="receipt-included"><span>{{ it.quantity }} x {{ itemName(it) }}</span></li>
        <li v-for="(it, i) in data.items" :key="`i${i}`"><span>{{ it.quantity }} x {{ itemName(it) }}</span><span class="rs-r">{{ m(it.total) }}</span></li>
      </ul>
      <hr />

      <ul class="rs-rows">
        <li><span>{{ t("receipt.slip.amount") }}</span><span class="rs-r">{{ m(data.amount) }}</span></li>
        <!-- DISCOUNT keeps its sign on a void slip (UPOS) -->
        <li><span>{{ t("receipt.slip.discount") }}</span><span class="rs-r">{{ receiptMoney(data.discount) }}</span></li>
        <li v-if="showSc"><span>{{ t("receipt.slip.serviceCharge", { rate: trimRate(data.serviceChargeRate) }) }}</span><span class="rs-r">{{ m(data.serviceCharge) }}</span></li>
        <li v-if="showVat"><span>{{ t("receipt.slip.vat", { rate: trimRate(data.vatRate) }) }}</span><span class="rs-r">{{ m(data.vat) }}</span></li>
        <li class="rs-total"><span>{{ t("receipt.slip.grandTotal") }}</span><span class="rs-r">{{ m(data.total) }}</span></li>
      </ul>
      <p v-if="!showSc || !showVat" class="rs-center rs-small">{{ t("receipt.slip.vatIncluded") }}</p>

      <ul class="rs-rows">
        <li><span>{{ t("receipt.slip.payment", { method: kindLabel }) }}</span><span class="rs-r">{{ m(data.total) }}</span></li>
        <template v-if="data.kind === 'cash' && !voided">
          <li><span>{{ t("receipt.slip.received") }}</span><span class="rs-r">{{ receiptMoney(data.received) }}</span></li>
          <li><span>{{ t("receipt.slip.change") }}</span><span class="rs-r">{{ receiptMoney(data.change) }}</span></li>
        </template>
      </ul>

      <hr />
      <footer class="rs-center">
        <p>{{ data.footer || t("receipt.slip.thanks") }}</p>
        <p class="rs-small">{{ t("receipt.slip.printedAt") }}: {{ printedAtText }}</p>
      </footer>
    </div>
  </Teleport>
</template>

<style>
.receipt-slip {
  width: 72mm;
  box-sizing: border-box;
  padding: 3mm;
  background: #fff;
  color: #000;
  font-family: "IBM Plex Mono", "IBM Plex Sans Thai", "Sarabun", "Noto Sans Thai", ui-monospace, Menlo, monospace;
  font-size: 11pt;
  line-height: 1.35;
}
.receipt-slip p,
.receipt-slip ul,
.receipt-slip dl,
.receipt-slip h1 { margin: 1mm 0; padding: 0; list-style: none; }
.receipt-slip hr { border: 0; border-top: 1px dashed #000; margin: 2mm 0; }
.receipt-slip .rs-center { text-align: center; }
.receipt-slip .rs-shop { font-size: 14pt; font-weight: 700; }
.receipt-slip .rs-title { font-weight: 700; }
.receipt-slip .rs-small { font-size: 9pt; }
.receipt-slip .rs-big { font-size: 22pt; font-weight: 700; letter-spacing: 1px; }
.receipt-slip .rs-mark { font-weight: 700; letter-spacing: 1px; }
.receipt-slip .rs-box { border: 2px solid #000; padding: 1mm; }
.receipt-slip .rs-fields > div,
.receipt-slip .rs-rows > li { display: flex; justify-content: space-between; gap: 3mm; }
.receipt-slip .rs-fields dd { margin: 0; text-align: right; }
.receipt-slip .rs-r { text-align: right; white-space: nowrap; }
.receipt-slip .rs-inc-head { margin-top: 0.5mm; }
.receipt-slip .rs-inc { padding-left: 3mm; font-size: 10pt; }
.receipt-slip .rs-total { font-weight: 700; font-size: 13pt; }

.receipt-slip-print { display: none; }
@media print {
  body > *:not(.pos-print-root) { display: none !important; }
  .receipt-slip-print { display: block !important; margin: 0; padding: 2mm; }
}
</style>
