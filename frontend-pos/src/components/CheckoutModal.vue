<script setup lang="ts">
import { ref, computed, watch, onUnmounted, nextTick } from "vue";
import { useI18n } from "vue-i18n";
import { Receipt, Banknote, CreditCard, QrCode, Wallet, Printer, CheckCircle2, ChevronRight, X, AlertTriangle, Loader2 } from "lucide-vue-next";
import QrcodeVue from "qrcode.vue";
import { usePosStore } from "../stores/pos";
import type { Bill, BillRecord, CheckoutResult, PaymentKind, Table } from "../stores/pos";
import { PosApiError } from "../utils/api-error";
import { useErrorText } from "../composables/useErrorText";

const store = usePosStore();
const { t } = useI18n();
const errorText = useErrorText();

const props = defineProps<{
  modelValue: boolean;
  table: Table | null;
  /** other tables paid on the same bill (รวมบิล) */
  withSessionIds?: string[];
}>();

const emit = defineEmits<{
  (e: "update:modelValue", value: boolean): void;
  (e: "checkout-success"): void;
}>();

// --- State ---
type Step = "bill" | "payment" | "qr" | "success";
const step = ref<Step>("bill");
const paymentKind = ref<PaymentKind>("cash");
const discountMode = ref<"amount" | "percent">("amount");
const discountInput = ref<number | null>(null);
const receivedAmount = ref<number | null>(null);
const isProcessing = ref(false);

// The numbers all come from the server.
const bill = ref<Bill | null>(null);
const billLoading = ref(false);
const billError = ref<string | null>(null);
const checkoutError = ref<string | null>(null);
const notice = ref<string | null>(null);
const pendingBlock = ref<{ count: number } | null>(null);
const result = ref<CheckoutResult | null>(null);
/** QR bill waiting for the customer */
const qrBill = ref<BillRecord | null>(null);
const qrChanged = ref(false);

// Which session pays and which tables ride along (a resumed QR bill can have a different set).
const paySessionId = ref<string | undefined>(undefined);
const extraIds = ref<string[]>([]);

const dialog = ref<HTMLElement | null>(null);
let opener: HTMLElement | null = null;

const discountNumber = computed(() => Math.max(0, Number(discountInput.value) || 0));
const discountOpts = computed(() =>
  discountMode.value === "percent"
    ? { discount: 0, discountRate: Math.min(100, discountNumber.value) }
    : { discount: discountNumber.value },
);

let billSeq = 0;
let debounce: number | null = null;

const loadBill = async () => {
  if (!paySessionId.value) return;
  const seq = ++billSeq;
  billLoading.value = true;
  billError.value = null;
  try {
    const b = await store.fetchBill(paySessionId.value, { ...discountOpts.value, withSessionIds: extraIds.value });
    if (seq !== billSeq) return; // ignore stale responses
    bill.value = b;
    if (!b.paymentKinds.includes(paymentKind.value)) paymentKind.value = b.paymentKinds.includes("cash") ? "cash" : (b.paymentKinds[0] ?? "cash");
    // a QR bill is already waiting for this table: resume it instead of starting another
    if (b.pendingPayment && step.value === "bill" && !qrBill.value) resumeQr(b.pendingPayment);
  } catch (e) {
    if (seq === billSeq) billError.value = errorText(e);
  } finally {
    if (seq === billSeq) billLoading.value = false;
  }
};

const resumeQr = (pending: BillRecord) => {
  const ids = pending.sessionIds?.length ? pending.sessionIds : [paySessionId.value as string];
  const changed = ids[0] !== paySessionId.value || ids.length !== extraIds.value.length + 1;
  paySessionId.value = ids[0];
  extraIds.value = ids.slice(1);
  qrBill.value = pending;
  qrChanged.value = false;
  step.value = "qr";
  if (changed) void loadBill();
};

// Reset + load when the modal opens
watch(
  () => props.modelValue,
  async (isOpen) => {
    if (!isOpen) {
      opener?.focus?.();
      opener = null;
      return;
    }
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    step.value = "bill";
    paymentKind.value = "cash";
    discountMode.value = "amount";
    discountInput.value = null;
    receivedAmount.value = null;
    isProcessing.value = false;
    bill.value = null;
    result.value = null;
    qrBill.value = null;
    qrChanged.value = false;
    checkoutError.value = null;
    notice.value = null;
    pendingBlock.value = null;
    paySessionId.value = props.table?.sessionId;
    extraIds.value = [...(props.withSessionIds ?? [])];
    void loadBill();
    await nextTick();
    dialog.value?.focus();
  },
);

// Re-ask the server whenever the discount changes (debounced while typing)
watch([discountMode, discountNumber], () => {
  if (!props.modelValue || step.value === "success" || step.value === "qr") return;
  if (debounce) clearTimeout(debounce);
  debounce = window.setTimeout(loadBill, 250);
});

// Pending items may be sent/cancelled in another tab: refresh the bill when the table's items change.
watch(
  () => props.table?.pendingCount,
  () => {
    if (props.modelValue && (step.value === "bill" || step.value === "payment")) {
      pendingBlock.value = null;
      void loadBill();
    }
  },
);
onUnmounted(() => {
  if (debounce) clearTimeout(debounce);
});

const total = computed(() => bill.value?.total ?? 0);
const kinds = computed(() => bill.value?.paymentKinds ?? []);
const kindIcons: Record<PaymentKind, typeof Banknote> = { qr: QrCode, cash: Banknote, wallet: Wallet, edc: CreditCard };
const buffetItems = computed(() => (bill.value?.items ?? []).filter((i) => i.isBuffetItem));
const paidItems = computed(() => (bill.value?.items ?? []).filter((i) => !i.isBuffetItem));
const buffetItemCount = computed(() => buffetItems.value.reduce((s, i) => s + i.quantity, 0));
const tableNames = computed(() => (bill.value?.tables ?? []).map((x) => x.number).filter(Boolean).join(", "));
const isCombined = computed(() => (bill.value?.tables.length ?? 0) > 1);

// Preview only: the server decides the real change when the payment is recorded.
const changePreview = computed(() =>
  receivedAmount.value !== null && receivedAmount.value >= total.value ? receivedAmount.value - total.value : 0,
);
const cashShort = computed(() => paymentKind.value === "cash" && (receivedAmount.value ?? 0) < total.value);

// --- Actions ---
const nextStep = () => {
  if (step.value === "bill") {
    if (bill.value) step.value = "payment";
  } else {
    void confirmCheckout(false);
  }
};

const finish = (res: CheckoutResult) => {
  result.value = res;
  qrBill.value = null;
  step.value = "success";
  emit("checkout-success");
};

const confirmCheckout = async (force: boolean) => {
  if (!paySessionId.value || isProcessing.value) return;
  isProcessing.value = true;
  checkoutError.value = null;
  notice.value = null;
  pendingBlock.value = null;
  try {
    const res = await store.checkout(paySessionId.value, {
      kind: paymentKind.value,
      received: paymentKind.value === "cash" ? (receivedAmount.value ?? total.value) : undefined,
      ...discountOpts.value,
      withSessionIds: extraIds.value,
      ...(force ? { force: true } : {}),
    });
    if (res.bill.status === "PENDING_PAYMENT") {
      // QR: the table stays open until the customer has paid
      qrBill.value = res.bill;
      qrChanged.value = false;
      step.value = "qr";
    } else {
      finish(res);
    }
  } catch (err) {
    if (err instanceof PosApiError && err.code === "PENDING_ITEMS") {
      const count = Number(err.details?.pendingCount ?? bill.value?.pendingCount ?? 0);
      pendingBlock.value = { count };
      step.value = "bill";
      void loadBill();
    } else {
      checkoutError.value = errorText(err);
      if (err instanceof PosApiError && (err.code === "INSUFFICIENT_CASH" || err.code === "PAYMENT_KIND_DISABLED")) void loadBill();
    }
  } finally {
    isProcessing.value = false;
  }
};

const confirmQr = async () => {
  if (!qrBill.value || isProcessing.value) return;
  isProcessing.value = true;
  checkoutError.value = null;
  try {
    finish(await store.confirmBill(qrBill.value.id));
  } catch (err) {
    if (err instanceof PosApiError && err.code === "BILL_CHANGED") qrChanged.value = true;
    else if (err instanceof PosApiError && err.code === "BILL_NOT_PENDING") {
      // cancelled or paid on another screen: start over from the bill
      qrBill.value = null;
      step.value = "bill";
      void loadBill();
      checkoutError.value = errorText(err);
    } else checkoutError.value = errorText(err);
  } finally {
    isProcessing.value = false;
  }
};

/** "ยกเลิก" (customer did not scan) or "start again" after BILL_CHANGED: back to the payment choice, table stays open. */
const cancelQr = async (afterChange = false) => {
  if (!qrBill.value || isProcessing.value) return;
  isProcessing.value = true;
  checkoutError.value = null;
  try {
    await store.cancelBillPayment(qrBill.value.id);
  } catch (err) {
    if (!(err instanceof PosApiError && err.code === "BILL_NOT_PENDING")) {
      checkoutError.value = errorText(err);
      isProcessing.value = false;
      return;
    }
  }
  qrBill.value = null;
  qrChanged.value = false;
  notice.value = afterChange ? null : t("posModule.checkout.qrCancelled");
  step.value = afterChange ? "bill" : "payment";
  void loadBill();
  isProcessing.value = false;
};

const handlePrint = () => window.print();
const close = () => emit("update:modelValue", false);

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const trap = (e: KeyboardEvent) => {
  if (e.key !== "Tab" || !dialog.value) return;
  const nodes = Array.from(dialog.value.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null);
  if (nodes.length === 0) return;
  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  const active = document.activeElement;
  if (e.shiftKey && (active === first || active === dialog.value)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
};

const formatDate = (date: Date = new Date()) =>
  date.toLocaleString("th-TH", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

// Receipt is fed from the server bill (the final one after checkout).
const receipt = computed(() => result.value?.breakdown ?? null);
const receiptTables = computed(() => (receipt.value?.tables ?? []).map((x) => x.number).filter(Boolean).join(", "));
const baht = (n: number | null | undefined) => (n ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
const qrValue = computed(() => (qrBill.value ? `OPENTABLE-DEMO-QR|${qrBill.value.billNo}|${qrBill.value.total}` : ""));
</script>

<template>
  <div class="checkout-modal-root">
    <div v-if="modelValue" class="fixed inset-0 z-50 flex items-center justify-center p-4 print:hidden" @keydown.esc="close" @keydown="trap">
      <div class="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" @click="close"></div>

      <div ref="dialog" role="dialog" aria-modal="true" aria-labelledby="checkout-title" tabindex="-1" class="relative bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden outline-none">
        <div class="px-8 py-6 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 id="checkout-title" class="text-xl font-black text-slate-800 tracking-tight">{{ t("posModule.checkout.title") }}</h3>
            <p v-if="table" class="text-xs font-bold text-slate-400 uppercase tracking-widest mt-0.5">
              <template v-if="isCombined">{{ t("posModule.checkout.combined", { n: bill?.tables.length ?? 0, tables: tableNames }) }}</template>
              <template v-else>{{ t("posModule.table") }} {{ table.number }} • {{ table.zone }}</template>
            </p>
          </div>
          <button type="button" :aria-label="t('common.close')" class="p-2 text-slate-300 hover:text-slate-500 transition-colors" @click="close"><X class="w-6 h-6" aria-hidden="true" /></button>
        </div>

        <div class="p-8 max-h-[70vh] overflow-y-auto hidden-scrollbar">
          <!-- Pending items block (409 PENDING_ITEMS) -->
          <div v-if="pendingBlock || (bill && bill.pendingCount > 0 && (step === 'bill' || step === 'payment'))" role="alert" class="mb-6 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900">
            <p class="flex items-start gap-2 text-sm font-black"><AlertTriangle class="w-5 h-5 shrink-0 text-amber-500" aria-hidden="true" />{{ t("posModule.checkout.pendingTitle", { n: pendingBlock?.count ?? bill?.pendingCount ?? 0 }) }}</p>
            <p class="text-xs mt-1 ml-7">{{ t("posModule.checkout.pendingBody") }}</p>
            <div class="flex flex-wrap gap-2 mt-3 ml-7">
              <router-link to="/queue" class="px-3 py-2 rounded-lg bg-amber-500 text-white text-xs font-black hover:bg-amber-600" @click="close">{{ t("posModule.checkout.goToQueue") }}</router-link>
              <button v-if="pendingBlock" type="button" :disabled="isProcessing" class="px-3 py-2 rounded-lg bg-white border border-amber-300 text-amber-800 text-xs font-black hover:bg-amber-100 disabled:opacity-50" @click="confirmCheckout(true)">{{ t("posModule.checkout.forceCheckout") }}</button>
            </div>
          </div>

          <p v-if="billError" role="alert" class="mb-4 text-sm font-bold text-rose-600">{{ billError }}</p>
          <p v-if="notice" role="status" class="mb-4 text-sm font-bold text-emerald-700">{{ notice }}</p>

          <!-- Step 1: Bill review. Order: subtotal, discount, service charge, VAT, total (UPOS) -->
          <div v-if="step === 'bill'" class="space-y-6">
            <div v-if="!bill" class="py-12 text-center text-slate-400 text-sm font-bold" aria-live="polite">{{ t("posModule.checkout.loadingBill") }}</div>
            <div v-else class="bg-slate-50 border border-slate-100 rounded-2xl p-6" :class="billLoading ? 'opacity-70' : ''">
              <div class="flex items-center space-x-2 mb-4">
                <div class="w-8 h-8 rounded-lg bg-indigo-100 flex items-center justify-center text-indigo-600"><Receipt class="w-4 h-4" aria-hidden="true" /></div>
                <h4 class="font-bold text-slate-800 uppercase text-xs tracking-wider">{{ t("posModule.checkout.summary") }}</h4>
              </div>

              <div class="space-y-3 mb-6 text-sm">
                <template v-if="isCombined">
                  <div v-for="tb in bill.tables" :key="tb.sessionId" class="flex justify-between items-center">
                    <span class="text-slate-600 font-medium"><span class="text-slate-800 font-bold mr-2">{{ t("posModule.checkout.tableCol", { n: tb.number ?? "" }) }}</span><template v-if="tb.tier"><span class="text-emerald-600 font-bold mr-1">{{ t("posModule.checkout.buffetCharge") }}</span>{{ tb.tier.name }} ฿{{ baht(tb.tier.price) }} × {{ tb.customerCount }}</template><template v-else>{{ t("session.alacarte") }}</template></span>
                    <span class="font-bold text-slate-800">฿{{ baht(tb.buffetCharge) }}</span>
                  </div>
                </template>
                <template v-else>
                  <div v-if="bill.mode === 'BUFFET' && bill.tier" class="flex justify-between items-center">
                    <span class="text-slate-600 font-medium"><span class="text-emerald-600 font-bold mr-2">{{ t("posModule.checkout.buffetCharge") }}</span>{{ bill.tier.name }} ฿{{ baht(bill.tier.price) }} × {{ bill.customerCount }}</span>
                    <span class="font-bold text-slate-800">฿{{ baht(bill.buffetCharge) }}</span>
                  </div>
                  <div v-else-if="bill.mode === 'A_LA_CARTE'" class="text-xs font-bold text-slate-400">{{ t("session.alacarte") }}</div>
                </template>

                <div v-if="buffetItemCount > 0" class="flex justify-between items-center text-slate-400 text-xs">
                  <span>{{ t("posModule.checkout.buffetItems", { n: buffetItemCount }) }}</span><span>{{ t("queue.buffet") }}</span>
                </div>

                <div v-for="item in paidItems" :key="`${item.menuId}-${item.unitPrice}`" class="flex justify-between items-center">
                  <span class="text-slate-600 font-medium"><span class="text-indigo-600 font-bold mr-2">{{ item.quantity }}x</span>{{ item.name }}<span v-if="bill.buffetCharge > 0" class="ml-2 text-[10px] font-black text-amber-600">{{ t("posModule.checkout.paidExtra") }}</span></span>
                  <span class="font-bold text-slate-800">฿{{ baht(item.total) }}</span>
                </div>
              </div>

              <div class="pt-4 border-t border-slate-200 space-y-3">
                <div class="flex justify-between text-sm font-medium text-slate-500"><span>{{ t("posModule.checkout.subtotal") }}</span><span>฿{{ baht(bill.subtotal) }}</span></div>

                <!-- discount: amount or percent -->
                <div class="flex items-center justify-between gap-3">
                  <span id="checkout-discount-label" class="text-sm font-medium text-red-500 uppercase tracking-wider">{{ t("posModule.checkout.discount") }}</span>
                  <div class="flex items-center gap-2">
                    <div class="flex rounded-lg border border-red-100 overflow-hidden text-xs font-black" role="radiogroup" :aria-label="t('posModule.checkout.discountMode')">
                      <button type="button" role="radio" :aria-checked="discountMode === 'amount'" class="px-2.5 h-8" :class="discountMode === 'amount' ? 'bg-red-500 text-white' : 'bg-red-50 text-red-500'" @click="discountMode = 'amount'">{{ t("posModule.checkout.discountBaht") }}</button>
                      <button type="button" role="radio" :aria-checked="discountMode === 'percent'" class="px-2.5 h-8" :class="discountMode === 'percent' ? 'bg-red-500 text-white' : 'bg-red-50 text-red-500'" @click="discountMode = 'percent'">%</button>
                    </div>
                    <input id="checkout-discount" v-model.number="discountInput" type="number" min="0" :max="discountMode === 'percent' ? 100 : undefined" inputmode="decimal" :aria-label="discountMode === 'percent' ? t('posModule.checkout.discountPercentLabel') : t('posModule.checkout.discountBahtLabel')" placeholder="0" class="w-20 px-2 py-1 bg-red-50 border border-red-100 rounded-lg text-right text-sm font-black text-red-600 outline-none focus:ring-1 focus:ring-red-300 h-8" />
                  </div>
                </div>
                <div v-if="bill.discount > 0" class="flex justify-between text-sm font-bold text-red-500"><span>{{ discountMode === "percent" && bill.discountRate ? `${t("posModule.checkout.discount")} (${bill.discountRate}%)` : t("posModule.checkout.discount") }}</span><span>-฿{{ baht(bill.discount) }}</span></div>

                <div v-if="bill.serviceChargeRate > 0 || bill.serviceCharge > 0" class="flex justify-between text-sm font-medium text-slate-500"><span>{{ t("posModule.checkout.serviceCharge", { n: bill.serviceChargeRate }) }}</span><span class="font-bold text-slate-800">฿{{ baht(bill.serviceCharge) }}</span></div>

                <div v-if="bill.vatRate > 0 || bill.vat > 0" class="flex justify-between text-sm font-medium text-slate-500"><span>{{ t("posModule.checkout.vat", { n: bill.vatRate }) }}</span><span class="font-bold text-slate-800">฿{{ baht(bill.vat) }}</span></div>

                <div class="pt-4 flex justify-between items-end">
                  <span class="text-base font-black text-slate-400 uppercase tracking-[0.2em]">{{ t("posModule.checkout.total") }}</span>
                  <span class="text-4xl font-black text-indigo-600" aria-live="polite">฿{{ baht(bill.total) }}</span>
                </div>
              </div>
            </div>
          </div>

          <!-- Step 2: Payment -->
          <div v-else-if="step === 'payment'" class="space-y-8">
            <p v-if="kinds.length === 0" class="text-sm font-bold text-slate-500">{{ t("posModule.checkout.noKinds") }}</p>
            <div v-else class="grid grid-cols-2 sm:grid-cols-4 gap-3" role="radiogroup" :aria-label="t('posModule.checkout.paymentMethod')">
              <button v-for="k in kinds" :key="k" type="button" role="radio" :aria-checked="paymentKind === k" class="flex flex-col items-center justify-center p-4 border-2 rounded-2xl transition-all group" :class="paymentKind === k ? 'bg-indigo-600 border-indigo-600 text-white shadow-lg' : 'bg-white border-slate-100 text-slate-400 hover:border-slate-200'" @click="paymentKind = k">
                <component :is="kindIcons[k]" class="w-7 h-7 mb-2" aria-hidden="true" />
                <span class="text-[11px] font-black uppercase tracking-wider">{{ t(`posModule.checkout.kind.${k}`) }}</span>
              </button>
            </div>

            <div class="flex justify-between items-end">
              <span class="text-sm font-black text-slate-400 uppercase tracking-widest">{{ t("posModule.checkout.total") }}</span>
              <span class="text-3xl font-black text-indigo-600">฿{{ baht(total) }}</span>
            </div>

            <div v-if="paymentKind === 'cash'" class="bg-emerald-50 border border-emerald-100 rounded-2xl p-8 space-y-6">
              <div class="flex justify-between items-center">
                <label for="cash-received" class="text-sm font-black text-emerald-800 uppercase tracking-wider italic">{{ t("posModule.checkout.received") }}</label>
                <div class="relative flex items-center">
                  <span class="mr-3 text-2xl font-black text-emerald-400">฿</span>
                  <input id="cash-received" v-model.number="receivedAmount" type="number" min="0" class="w-44 bg-white border-2 border-emerald-200 rounded-xl px-4 py-3 text-right font-black text-3xl text-emerald-700 focus:ring-4 focus:ring-emerald-500 shadow-sm outline-none" placeholder="0" />
                </div>
              </div>
              <div class="flex gap-2">
                <button v-for="amt in [100, 500, 1000]" :key="amt" type="button" class="flex-1 py-3 bg-white border border-emerald-200 rounded-xl text-sm font-black text-emerald-700 hover:bg-emerald-50 transition-colors shadow-sm" @click="receivedAmount = (receivedAmount || 0) + amt">+{{ amt }}</button>
                <button type="button" class="flex-1 py-3 bg-emerald-600 text-white rounded-xl text-sm font-black hover:bg-emerald-700 shadow-lg" @click="receivedAmount = total">{{ t("posModule.checkout.exact") }}</button>
              </div>
              <div class="pt-6 border-t border-emerald-200 flex justify-between items-center">
                <span class="text-sm font-black text-emerald-800 uppercase tracking-widest">{{ t("posModule.checkout.change") }}</span>
                <span class="text-5xl font-black text-emerald-600">฿{{ baht(changePreview) }}</span>
              </div>
            </div>

            <div v-else-if="paymentKind === 'qr'" class="text-center py-8 px-8 bg-slate-50 border border-dashed border-slate-200 rounded-2xl">
              <QrCode class="w-10 h-10 mx-auto text-slate-300 mb-2" aria-hidden="true" />
              <p class="text-slate-500 font-bold">{{ t("posModule.checkout.qrHint") }}</p>
            </div>

            <div v-else class="text-center py-10 px-8 bg-slate-50 border border-dashed border-slate-200 rounded-2xl">
              <p class="text-slate-500 font-bold">{{ paymentKind === "edc" ? t("posModule.checkout.noteEdc") : t("posModule.checkout.noteWallet") }}</p>
            </div>

            <p v-if="checkoutError" role="alert" class="text-sm font-bold text-rose-600">{{ checkoutError }}</p>
          </div>

          <!-- Step 2b: QR waiting for the customer to scan -->
          <div v-else-if="step === 'qr' && qrBill" class="text-center flex flex-col items-center" data-test="qr-waiting">
            <p class="flex items-center gap-2 text-lg font-black text-indigo-700" role="status"><Loader2 class="w-5 h-5 animate-spin" aria-hidden="true" />{{ t("posModule.checkout.qrWaiting") }}</p>
            <div class="my-5 p-4 bg-white border-2 border-slate-100 rounded-2xl shadow-sm" role="img" :aria-label="t('posModule.checkout.qrPlaceholder')">
              <qrcode-vue :value="qrValue" :size="176" level="M" render-as="svg" />
            </div>
            <p class="text-[11px] text-slate-400 mb-5">{{ t("posModule.checkout.qrPlaceholder") }}</p>
            <p class="text-xs font-black text-slate-400 uppercase tracking-widest">{{ t("posModule.checkout.qrAmount") }}</p>
            <p class="text-5xl font-black text-indigo-600 mb-1" data-test="qr-amount">฿{{ baht(qrBill.total) }}</p>
            <p class="text-xs font-mono text-slate-400 mb-4">{{ qrBill.billNo }}</p>
            <p class="text-xs text-slate-500 mb-2">{{ t("posModule.checkout.qrHint") }}</p>
            <div v-if="qrChanged" role="alert" class="w-full mt-3 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-bold">
              <p>{{ t("posModule.checkout.billChanged") }}</p>
              <button type="button" :disabled="isProcessing" class="mt-3 px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-black hover:bg-rose-700 disabled:opacity-50" @click="cancelQr(true)">{{ t("posModule.checkout.startAgain") }}</button>
            </div>
            <p v-if="checkoutError" role="alert" class="mt-3 text-sm font-bold text-rose-600">{{ checkoutError }}</p>
          </div>

          <!-- Step 3: Success -->
          <div v-else-if="step === 'success' && result" class="text-center py-8 flex flex-col items-center">
            <div class="w-24 h-24 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mb-6 shadow-xl shadow-emerald-50"><CheckCircle2 class="w-12 h-12" aria-hidden="true" /></div>
            <h3 class="text-3xl font-black text-slate-800 mb-2 italic">{{ t("posModule.checkout.paidOk") }}</h3>
            <p class="text-slate-500 font-medium mb-6">{{ receiptTables.includes(",") ? t("posModule.checkout.closedTables", { tables: receiptTables }) : t("posModule.checkout.tableCleared", { n: receiptTables || table?.number || "" }) }}</p>
            <dl class="w-full max-w-xs space-y-2 text-sm mb-8">
              <div class="flex justify-between"><dt class="text-slate-400 font-bold">{{ t("posModule.checkout.billNo") }}</dt><dd class="font-black text-slate-800 font-mono" data-test="bill-no">{{ result.bill.billNo }}</dd></div>
              <div class="flex justify-between"><dt class="text-slate-400 font-bold">{{ t("posModule.checkout.total") }}</dt><dd class="font-black text-slate-800">฿{{ baht(result.bill.total) }}</dd></div>
              <template v-if="result.bill.kind === 'cash'">
                <div class="flex justify-between"><dt class="text-slate-400 font-bold">{{ t("posModule.checkout.received") }}</dt><dd class="font-black text-slate-800">฿{{ baht(result.bill.received) }}</dd></div>
                <div class="flex justify-between text-lg"><dt class="text-emerald-700 font-black">{{ t("posModule.checkout.change") }}</dt><dd class="font-black text-emerald-600" data-test="change">฿{{ baht(result.bill.change) }}</dd></div>
              </template>
            </dl>
            <div class="flex gap-3">
              <button type="button" class="flex items-center space-x-2 px-6 py-3 bg-slate-800 text-white rounded-xl font-black text-sm hover:bg-slate-900 transition-all shadow-xl shadow-slate-200 active:scale-95" @click="handlePrint"><Printer class="w-4 h-4" aria-hidden="true" /><span>{{ t("posModule.checkout.print") }}</span></button>
              <button type="button" class="px-6 py-3 bg-slate-100 text-slate-600 rounded-xl font-black text-sm hover:bg-slate-200" @click="close">{{ t("common.close") }}</button>
            </div>
          </div>
        </div>

        <!-- QR waiting footer: cancel / payment received -->
        <div v-if="step === 'qr'" class="px-8 py-6 bg-slate-50/50 border-t border-slate-100 grid grid-cols-2 gap-3">
          <button type="button" :disabled="isProcessing" class="py-3 rounded-2xl font-black text-sm bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-50" @click="cancelQr()">{{ t("posModule.checkout.qrCancel") }}</button>
          <button type="button" :disabled="isProcessing || qrChanged" class="py-3 rounded-2xl font-black text-sm bg-emerald-600 text-white hover:bg-emerald-700 shadow-lg shadow-emerald-100 disabled:opacity-50 flex items-center justify-center" @click="confirmQr">
            <span v-if="isProcessing" class="animate-spin w-4 h-4 border-2 border-white/20 border-t-white rounded-full mr-2"></span>{{ t("posModule.checkout.qrReceived") }}
          </button>
        </div>

        <div v-else-if="step !== 'success'" class="px-8 py-6 bg-slate-50/50 border-t border-slate-100 flex items-center justify-between">
          <button type="button" class="text-sm font-bold text-slate-400 hover:text-slate-600 px-4 py-2 transition-colors uppercase tracking-widest" @click="step === 'payment' ? (step = 'bill') : close()">
            {{ step === "payment" ? t("common.back") : t("posModule.checkout.cancel") }}
          </button>
          <button type="button" :disabled="isProcessing || !bill || billLoading || (step === 'bill' && kinds.length === 0) || (step === 'payment' && (cashShort || kinds.length === 0))" class="px-8 py-3 bg-indigo-600 text-white rounded-2xl font-black text-base flex items-center justify-center transition-all shadow-xl shadow-indigo-100 disabled:opacity-50 disabled:shadow-none hover:bg-indigo-700 group active:scale-95" @click="nextStep">
            <span v-if="isProcessing" class="animate-spin w-5 h-5 border-2 border-white/20 border-t-white rounded-full mr-2"></span>
            <span>{{ step === "bill" ? t("posModule.checkout.next") : t("posModule.checkout.pay") }}</span>
            <ChevronRight class="ml-2 w-5 h-5 group-hover:translate-x-1 transition-transform" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>

    <!-- Printable receipt, fed from the server bill (layout is handled separately) -->
    <div v-if="receipt && result" class="receipt-print-area hidden print:block">
      <div class="receipt-container text-[12px] leading-tight font-mono p-4 max-w-[80mm] mx-auto text-black">
        <div class="text-center mb-4">
          <h2 class="text-xl font-black uppercase mb-1">OPEN TABLE</h2>
          <p class="text-[10px] mb-2 opacity-70 italic font-sans">Premium Buffet Experience</p>
          <div class="border-y border-dashed border-black py-1 my-2 flex justify-between text-[10px]">
            <span>Date: {{ formatDate(new Date(result.bill.createdAt)) }}</span>
            <span>Table: {{ receiptTables || table?.number }}</span>
          </div>
          <p class="text-[10px]">Bill No: {{ result.bill.billNo }}</p>
        </div>

        <div class="space-y-1 mb-4">
          <template v-if="receipt.tables.length > 1">
            <div v-for="tb in receipt.tables.filter((x) => x.tier)" :key="tb.sessionId" class="flex justify-between">
              <span class="w-[70%] text-left">{{ tb.number }}: {{ tb.tier?.name }} {{ tb.tier?.price }} x {{ tb.customerCount }}</span>
              <span class="w-[30%] text-right">{{ baht(tb.buffetCharge) }}</span>
            </div>
          </template>
          <div v-else-if="receipt.mode === 'BUFFET' && receipt.tier" class="flex justify-between">
            <span class="w-[70%] text-left">{{ receipt.tier.name }} {{ receipt.tier.price }} x {{ receipt.customerCount }}</span>
            <span class="w-[30%] text-right">{{ baht(receipt.buffetCharge) }}</span>
          </div>
          <div v-for="item in receipt.items.filter((i) => !i.isBuffetItem)" :key="`${item.menuId}-${item.unitPrice}`" class="flex justify-between">
            <span class="w-[70%] text-left">{{ item.quantity }}x {{ item.name }}</span>
            <span class="w-[30%] text-right">{{ baht(item.total) }}</span>
          </div>
        </div>

        <div class="border-t border-dashed border-black pt-2 space-y-1">
          <div class="flex justify-between"><span>Subtotal:</span><span>{{ baht(receipt.subtotal) }}</span></div>
          <div v-if="receipt.discount > 0" class="flex justify-between"><span>Discount{{ receipt.discountRate ? ` (${receipt.discountRate}%)` : "" }}:</span><span>-{{ baht(receipt.discount) }}</span></div>
          <div v-if="receipt.serviceCharge > 0" class="flex justify-between italic"><span>Service Charge ({{ receipt.serviceChargeRate }}%):</span><span>{{ baht(receipt.serviceCharge) }}</span></div>
          <div v-if="receipt.vat > 0" class="flex justify-between italic"><span>VAT ({{ receipt.vatRate }}%):</span><span>{{ baht(receipt.vat) }}</span></div>
          <div class="flex justify-between text-lg font-black pt-1 my-1 border-t border-double border-black"><span>GRAND TOTAL:</span><span>฿{{ baht(receipt.total) }}</span></div>
        </div>

        <div class="mt-4 border-t border-dashed border-black pt-2 space-y-1 text-[10px]">
          <div class="flex justify-between"><span>Payment Type:</span><span class="uppercase">{{ result.bill.kind }}</span></div>
          <div v-if="result.bill.kind === 'cash'" class="flex justify-between"><span>Received:</span><span>{{ baht(result.bill.received) }}</span></div>
          <div v-if="result.bill.kind === 'cash'" class="flex justify-between font-bold"><span>Change:</span><span>{{ baht(result.bill.change) }}</span></div>
        </div>

        <div class="text-center mt-8 space-y-1 opacity-60">
          <p class="uppercase text-[10px]">Thank you for your visit!</p>
          <p class="text-[8px]">Please keep your receipt for reference.</p>
          <p class="text-[8px] pt-2">Powered by OpenTable POS</p>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.hidden-scrollbar::-webkit-scrollbar { display: none; }
.hidden-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }

@media print {
  body * { visibility: hidden; }
  .receipt-print-area, .receipt-print-area * { visibility: visible; }
  .receipt-print-area { position: fixed; left: 0; top: 0; width: 100%; margin: 0; padding: 0; }
  .receipt-container { padding: 20px; width: 80mm; margin: auto; }
}

.checkout-modal-root { font-family: "Inter", system-ui, -apple-system, sans-serif; }
</style>
