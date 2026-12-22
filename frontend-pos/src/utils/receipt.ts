// Receipt model shared by the checkout success print, the bills-screen reprint and the
// settings preview. Mirrors the UPOS V3 sale receipt (field order, labels, 2-decimal money,
// dd-MM-yyyy HH:mm in Asia/Bangkok). No money is recomputed here: every figure is copied
// from the bill / breakdown the server produced.
import { ref } from "vue";
import api from "../api";

export type ReceiptPayKind = "qr" | "cash" | "wallet" | "edc";

/** Receipt fields of GET/PATCH /settings. */
export interface ReceiptSettings {
  shopName: string;
  branchName: string;
  posId: string;
  taxId: string;
  address: string;
  phone: string;
  receiptFooter: string;
}

export const RECEIPT_MAX = {
  shopName: 80,
  branchName: 80,
  posId: 30,
  taxId: 20,
  address: 200,
  phone: 30,
  receiptFooter: 200,
} as const;

export const DEFAULT_RECEIPT_SETTINGS: ReceiptSettings = {
  shopName: "OPEN TABLE",
  branchName: "",
  posId: "",
  taxId: "",
  address: "",
  phone: "",
  receiptFooter: "",
};

export interface ReceiptBuffetLine {
  /** table number, only set when the bill covers several tables */
  table: string | null;
  tierName: string;
  unitPrice: number | null;
  guests: number;
  amount: number;
}

export interface ReceiptItemLine {
  name: string;
  nameTh: string | null;
  quantity: number;
  unitPrice: number;
  total: number;
}

/** Buffet-included item (isBuffetItem, 0 baht): printed as quantity only, never as a charge. */
export interface ReceiptIncludedLine {
  name: string;
  nameTh: string | null;
  quantity: number;
}

export interface ReceiptData {
  shopName: string;
  branchName: string;
  posId: string;
  taxId: string;
  address: string;
  phone: string;
  footer: string;

  billNo: string;
  /** ISO timestamp printed in DATE (paidAt, else createdAt) */
  date: string;
  /** SERVICE BY value: there is no cashier login, so this is the fixed label "Cashier". */
  serviceBy: string;
  tables: string[];

  voided: boolean;
  voidReason: string | null;

  buffet: ReceiptBuffetLine[];
  /** items covered by the buffet price; the server merges them across tables, so they are listed once under the buffet line(s) */
  included: ReceiptIncludedLine[];
  items: ReceiptItemLine[];

  /** AMOUNT: buffet + items before discount */
  amount: number;
  discount: number;
  serviceCharge: number;
  serviceChargeRate: number;
  vat: number;
  vatRate: number;
  total: number;

  kind: ReceiptPayKind;
  received: number;
  change: number;
}

/** Cashier label printed after SERVICE BY (no login in this POS). */
export const SERVICE_BY_CASHIER = "Cashier";

// ------------------------------------------------------------ structural inputs ----

interface LineItemInput {
  name: string;
  nameTh?: string | null;
  quantity: number;
  unitPrice: number;
  total: number;
  isBuffetItem?: boolean;
}

interface TableInput {
  number: string | null;
  customerCount?: number;
  buffetCharge?: number;
  tier?: { name?: string; price?: number } | string | null;
}

interface BillTotalsInput {
  billNo: string;
  kind: ReceiptPayKind;
  total: number;
  received?: number | null;
  change?: number | null;
  paidAt?: string | null;
  createdAt: string;
}

/** `Bill` from GET /bills/:id (stores/bills.ts). */
export interface BillInput extends BillTotalsInput {
  status?: string;
  buffetCharge: number;
  itemsSubtotal: number;
  discount: number;
  serviceCharge: number;
  serviceChargeRate: number;
  vat: number;
  vatRate: number;
  voidReason?: string | null;
  lines?: {
    tables: TableInput[];
    items: LineItemInput[];
    buffetCharge: number;
    itemsSubtotal: number;
    customerCount?: number;
  } | null;
  session?: { table?: { number: string } | null } | null;
}

/** `CheckoutResult` of the cashier checkout (stores/pos.ts). */
export interface CheckoutInput {
  bill: BillTotalsInput & { status?: string };
  breakdown: {
    tables: TableInput[];
    items: LineItemInput[];
    tier?: { name: string; price: number } | null;
    customerCount?: number;
    buffetCharge: number;
    itemsSubtotal: number;
    subtotal: number;
    discount: number;
    serviceCharge: number;
    serviceChargeRate: number;
    vat: number;
    vatRate: number;
    total: number;
  };
}

// ------------------------------------------------------------------ builders ----

function header(s: Partial<ReceiptSettings> | null | undefined) {
  const v = { ...DEFAULT_RECEIPT_SETTINGS, ...(s ?? {}) };
  return {
    shopName: v.shopName || DEFAULT_RECEIPT_SETTINGS.shopName,
    branchName: v.branchName ?? "",
    posId: v.posId ?? "",
    taxId: v.taxId ?? "",
    address: v.address ?? "",
    phone: v.phone ?? "",
    footer: v.receiptFooter ?? "",
  };
}

function buffetLines(tables: TableInput[], fallbackTier: { name: string; price: number } | null, fallbackAmount: number, guests: number): ReceiptBuffetLine[] {
  const multi = tables.length > 1;
  const out: ReceiptBuffetLine[] = [];
  for (const t of tables) {
    const tier = typeof t.tier === "string" ? { name: t.tier, price: undefined } : t.tier;
    const amount = t.buffetCharge ?? 0;
    if (!tier && amount <= 0) continue;
    out.push({
      table: multi ? t.number : null,
      tierName: tier?.name ?? "Buffet",
      unitPrice: tier?.price ?? null,
      guests: t.customerCount ?? 0,
      amount,
    });
  }
  if (out.length === 0 && fallbackAmount > 0) {
    out.push({ table: null, tierName: fallbackTier?.name ?? "Buffet", unitPrice: fallbackTier?.price ?? null, guests, amount: fallbackAmount });
  }
  return out;
}

const paidItems = (items: LineItemInput[]): ReceiptItemLine[] =>
  items
    .filter((i) => !i.isBuffetItem)
    .map((i) => ({ name: i.name, nameTh: i.nameTh ?? null, quantity: i.quantity, unitPrice: i.unitPrice, total: i.total }));

const includedItems = (items: LineItemInput[]): ReceiptIncludedLine[] =>
  items.filter((i) => i.isBuffetItem).map((i) => ({ name: i.name, nameTh: i.nameTh ?? null, quantity: i.quantity }));

const tableNumbers = (tables: TableInput[]): string[] => tables.map((t) => t.number).filter((n): n is string => !!n);

/** From a bill fetched with GET /bills/:id (bills screen reprint). */
export function fromBill(bill: BillInput, settings?: Partial<ReceiptSettings> | null): ReceiptData {
  const lines = bill.lines ?? null;
  const tables = lines?.tables ?? [];
  const nums = tableNumbers(tables);
  const sessionTable = bill.session?.table?.number;
  return {
    ...header(settings),
    billNo: bill.billNo,
    date: bill.paidAt ?? bill.createdAt,
    serviceBy: SERVICE_BY_CASHIER,
    tables: nums.length ? nums : sessionTable ? [sessionTable] : [],
    voided: bill.status === "VOIDED",
    voidReason: bill.voidReason ?? null,
    buffet: buffetLines(tables, null, lines?.buffetCharge ?? bill.buffetCharge, lines?.customerCount ?? 0),
    included: includedItems(lines?.items ?? []),
    items: paidItems(lines?.items ?? []),
    amount: bill.buffetCharge + bill.itemsSubtotal,
    discount: bill.discount,
    serviceCharge: bill.serviceCharge,
    serviceChargeRate: bill.serviceChargeRate,
    vat: bill.vat,
    vatRate: bill.vatRate,
    total: bill.total,
    kind: bill.kind,
    received: bill.received ?? 0,
    change: bill.change ?? 0,
  };
}

/** From the checkout result (`result.bill` + `result.breakdown`). */
export function fromCheckout(result: CheckoutInput, settings?: Partial<ReceiptSettings> | null): ReceiptData {
  const b = result.breakdown;
  return {
    ...header(settings),
    billNo: result.bill.billNo,
    date: result.bill.paidAt ?? result.bill.createdAt,
    serviceBy: SERVICE_BY_CASHIER,
    tables: tableNumbers(b.tables),
    voided: result.bill.status === "VOIDED",
    voidReason: null,
    buffet: buffetLines(b.tables, b.tier ?? null, b.buffetCharge, b.customerCount ?? 0),
    included: includedItems(b.items),
    items: paidItems(b.items),
    amount: b.subtotal,
    discount: b.discount,
    serviceCharge: b.serviceCharge,
    serviceChargeRate: b.serviceChargeRate,
    vat: b.vat,
    vatRate: b.vatRate,
    total: result.bill.total,
    kind: result.bill.kind,
    received: result.bill.received ?? 0,
    change: result.bill.change ?? 0,
  };
}

/** Bill-section values that drive the sample amounts (same fields as GET /settings). */
export interface SampleCharges {
  serviceChargeEnabled: boolean;
  serviceChargeRate: number | string;
  vatEnabled: boolean;
  vatRate: number | string;
}

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;
/** Same guard as the server: off or not a number -> 0, never negative; the form caps at 100. */
const effectiveRate = (enabled: boolean, rate: number | string): number => {
  const n = Number(rate);
  return enabled && Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 0;
};

/**
 * Sample for the settings preview. Amounts follow the server rule (backend applyCharges):
 * discount first, service charge on the discounted amount, VAT on discounted + service charge.
 * Defaults to the shipped defaults (SC 10%, VAT 7%) when no charges are given.
 */
export function sampleReceipt(settings?: Partial<ReceiptSettings> | null, charges?: SampleCharges | null): ReceiptData {
  const c = charges ?? { serviceChargeEnabled: true, serviceChargeRate: 10, vatEnabled: true, vatRate: 7 };
  const scRate = effectiveRate(c.serviceChargeEnabled, c.serviceChargeRate);
  const vatRate = effectiveRate(c.vatEnabled, c.vatRate);
  const buffet: ReceiptBuffetLine[] = [
    { table: "A1", tierName: "Premium", unitPrice: 399, guests: 2, amount: 798 },
    { table: "A2", tierName: "Standard", unitPrice: 299, guests: 3, amount: 897 },
  ];
  const items: ReceiptItemLine[] = [
    { name: "Thai Milk Tea", nameTh: "ชาไทย", quantity: 2, unitPrice: 45, total: 90 },
    { name: "Beer Singha", nameTh: "เบียร์สิงห์", quantity: 3, unitPrice: 85, total: 255 },
  ];
  const amount = round2(buffet.reduce((s, b) => s + b.amount, 0) + items.reduce((s, i) => s + i.total, 0));
  const discount = Math.min(40, amount);
  const discounted = round2(amount - discount);
  const serviceCharge = round2((discounted * scRate) / 100);
  const vat = round2(((discounted + serviceCharge) * vatRate) / 100);
  const total = round2(discounted + serviceCharge + vat);
  const received = Math.ceil(total / 100) * 100;
  return {
    ...header(settings),
    billNo: "B2612210042",
    date: "2026-12-21T12:30:00+07:00",
    serviceBy: SERVICE_BY_CASHIER,
    tables: ["A1", "A2"],
    voided: false,
    voidReason: null,
    buffet,
    included: [
      { name: "Crispy Pork Belly", nameTh: "หมูกรอบ", quantity: 4 },
      { name: "Fresh Salmon Sashimi", nameTh: "ซาชิมิแซลมอน", quantity: 2 },
    ],
    items,
    amount,
    discount,
    serviceCharge,
    serviceChargeRate: scRate,
    vat,
    vatRate,
    total,
    kind: "cash",
    received,
    change: round2(received - total),
  };
}

// ---------------------------------------------------------------- formatting ----

/** 2 decimals, no thousands separator (UPOS toStringAsFixed(2)). Zero is never signed. */
export function receiptMoney(n: number, negate = false): string {
  const s = (Number.isFinite(n) ? n : 0).toFixed(2);
  return negate && n !== 0 ? `-${s}` : s;
}

/** dd-MM-yyyy HH:mm in Asia/Bangkok, regardless of the browser's zone. */
export function receiptDate(input: string | Date | null | undefined): string {
  if (!input) return "";
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const p = (t: string) => parts.find((x) => x.type === t)?.value ?? "";
  return `${p("day")}-${p("month")}-${p("year")} ${p("hour")}:${p("minute")}`;
}

/** Headline number: last 4 characters of the bill number (whole string when shorter). */
export const receiptBigNo = (billNo: string): string => (billNo.length <= 4 ? billNo : billNo.slice(-4));

/** 10 -> "10", 12.5 -> "12.5" */
export const trimRate = (n: number): string => String(Number(n.toFixed(2)));

// ----------------------------------------------------------- settings cache ----

/** Shared, reactive copy of the receipt settings; kept fresh by loadReceiptSettings / setReceiptSettings. */
export const receiptSettings = ref<ReceiptSettings>({ ...DEFAULT_RECEIPT_SETTINGS });
export const receiptSettingsLoaded = ref(false);

export const pickReceiptSettings = (s: Partial<ReceiptSettings> | null | undefined): ReceiptSettings => ({
  ...DEFAULT_RECEIPT_SETTINGS,
  ...Object.fromEntries(Object.entries(s ?? {}).filter(([k, v]) => k in DEFAULT_RECEIPT_SETTINGS && typeof v === "string")),
});

export function setReceiptSettings(s: Partial<ReceiptSettings> | null | undefined): void {
  receiptSettings.value = pickReceiptSettings(s);
  receiptSettingsLoaded.value = true;
}

/** GET /settings and cache the receipt fields. Never throws (falls back to the cached/default values). */
export async function loadReceiptSettings(): Promise<ReceiptSettings> {
  try {
    const res = await api.get<Partial<ReceiptSettings>>("/settings");
    setReceiptSettings(res.data);
  } catch (e) {
    console.warn("Failed to load receipt settings", e);
  }
  return receiptSettings.value;
}
