import { defineStore } from "pinia";
import { io, type Socket } from "socket.io-client";
import api from "../api";

export type BillStatus = "PENDING_PAYMENT" | "PAID" | "CANCELLED" | "VOIDED";
export type BillKind = "qr" | "cash" | "wallet" | "edc";

export interface BillLineItem {
  name: string;
  nameTh?: string | null;
  menuId?: string;
  quantity: number;
  unitPrice: number;
  total: number;
  isBuffetItem?: boolean;
}

export interface BillLineTable {
  number: string;
  sessionId?: string;
  mode?: string;
  tier?: { name?: string } | string | null;
  buffetCharge?: number;
  customerCount?: number;
}

export interface BillLines {
  tables: BillLineTable[];
  items: BillLineItem[];
  buffetCharge: number;
  itemsSubtotal: number;
  subtotal: number;
  customerCount: number;
}

export interface Bill {
  id: string;
  billNo: string;
  status: BillStatus;
  kind: BillKind;
  sessionIds: string[];
  buffetCharge: number;
  itemsSubtotal: number;
  serviceCharge: number;
  discount: number;
  vat: number;
  total: number;
  received: number;
  change: number;
  discountRate: number | null;
  serviceChargeRate: number;
  vatRate: number;
  lines?: BillLines | null;
  paidAt: string | null;
  voidReason: string | null;
  voidedAt: string | null;
  voidedBy: string | null;
  refundMethod: string | null;
  createdAt: string;
  session?: { table?: { number: string; zone?: { name: string } | null } | null } | null;
}

export interface VoidResult {
  bill: Bill;
  manualRefundRequired: boolean;
  refundAmount: number;
}

export interface BillSettings {
  serviceChargeEnabled: boolean;
  serviceChargeRate: number;
  vatEnabled: boolean;
  vatRate: number;
  edcEnabled: boolean;
  walletEnabled: boolean;
}

export const todayIso = (): string => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export const formatMoney = (n: number): string =>
  n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const pad = (n: number) => String(n).padStart(2, "0");
/** dd-MM-yyyy HH:mm */
export const formatDateTime = (iso: string | null | undefined): string => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const formatTime = (iso: string | null | undefined): string => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const billTableNumbers = (b: Bill): string[] => {
  const fromLines = b.lines?.tables?.map((t) => t.number).filter(Boolean) ?? [];
  if (fromLines.length) return fromLines;
  const n = b.session?.table?.number;
  return n ? [n] : [];
};

let socket: Socket | null = null;
let refreshTimer: number | null = null;

export const useBillsStore = defineStore("bills", {
  state: () => ({
    date: todayIso(),
    status: "" as "" | BillStatus,
    bills: [] as Bill[],
    selected: null as Bill | null,
    loading: false,
    loadError: false,
    socketConnected: false,
    settings: null as BillSettings | null,
  }),
  actions: {
    async fetchBills() {
      this.loading = true;
      try {
        const params: Record<string, string> = { date: this.date };
        if (this.status) params.status = this.status;
        const res = await api.get<Bill[]>("/bills", { params });
        this.bills = res.data;
        this.loadError = false;
        if (this.selected) {
          const id = this.selected.id;
          if (this.bills.some((b) => b.id === id)) await this.selectBill(id);
          else this.selected = null;
        }
      } catch (e) {
        this.loadError = true;
        console.warn("Failed to fetch bills", e);
      } finally {
        this.loading = false;
      }
    },
    async selectBill(id: string) {
      const res = await api.get<Bill>(`/bills/${id}`);
      this.selected = res.data;
    },
    clearSelection() {
      this.selected = null;
    },
    async voidBill(id: string, reason: string, supervisorCode: string): Promise<VoidResult> {
      const res = await api.post<VoidResult>(`/bills/${id}/void`, { reason, supervisorCode });
      this.selected = res.data.bill;
      const idx = this.bills.findIndex((b) => b.id === id);
      if (idx >= 0) this.bills[idx] = { ...this.bills[idx], ...res.data.bill };
      return res.data;
    },

    async fetchSettings() {
      const res = await api.get<BillSettings>("/settings");
      this.settings = res.data;
    },
    async saveSettings(payload: BillSettings) {
      const res = await api.patch<BillSettings>("/settings", payload);
      this.settings = res.data;
    },

    scheduleRefresh() {
      if (refreshTimer !== null) return;
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;
        void this.fetchBills();
      }, 200);
    },
    connectSocket() {
      if (socket) return;
      const s = io(import.meta.env.VITE_SOCKET_URL || "http://localhost:3000");
      socket = s;
      s.on("connect", () => {
        this.socketConnected = true;
        this.scheduleRefresh();
      });
      s.on("disconnect", () => {
        this.socketConnected = false;
      });
      for (const ev of ["bill:paid", "bill:voided", "bill:pending", "bill:cancelled"]) {
        s.on(ev, () => this.scheduleRefresh());
      }
    },
    disconnectSocket() {
      socket?.disconnect();
      socket = null;
      this.socketConnected = false;
      if (refreshTimer !== null) {
        clearTimeout(refreshTimer);
        refreshTimer = null;
      }
    },
  },
});
