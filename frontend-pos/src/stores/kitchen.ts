import { defineStore } from "pinia";
import { io, type Socket } from "socket.io-client";
import api from "../api";

export type ServiceMode = "waiter" | "direct";
export type KitchenFilter = "all" | "unprinted" | "printed";

export interface Kitchen {
  id: string;
  code: string;
  name: string;
  nameEn?: string | null;
  serviceMode: ServiceMode;
  colorHex?: string | null;
  status: "active" | "inactive";
  _count?: { menus: number };
}

export interface KitchenFormPayload {
  name: string;
  nameEn?: string | null;
  serviceMode: ServiceMode;
  colorHex?: string | null;
  status?: "active" | "inactive";
}

export interface KitchenDisplayItem {
  id: string;
  orderId: string;
  quantity: number;
  note?: string | null;
  status: "COOKING" | "SENDING";
  sentToKitchenAt?: string | null;
  isKitchenPrinted: boolean;
  createdAt: string;
  menu: { id: string; name: string; nameTh?: string | null };
  kitchen?: { id: string; code?: string; name: string; nameEn?: string | null; serviceMode: ServiceMode } | null;
  order: {
    id: string;
    orderNo: number;
    createdAt: string;
    remark?: string | null;
    session: { table: { id: string; number: string; zone?: { id: string; name: string } | null } };
  };
}

export interface KitchenOrderGroup {
  orderId: string;
  orderNo: number;
  createdAt: string;
  sentAt: string;
  tableNumber: string;
  zone: string;
  remark: string | null;
  items: KitchenDisplayItem[];
  printed: boolean; // every item has a printed KOT
  anyUnprinted: boolean;
}

export interface MenuKitchenRow {
  id: string;
  name: string;
  nameTh?: string | null;
  kitchenId: string | null;
}

const LS_KITCHEN = "pos.kitchen.selected";
const LS_AUTOPRINT = "pos.kitchen.autoPrint";

const readLs = (k: string): string | null => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const writeLs = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* storage unavailable */
  }
};

let socket: Socket | null = null;
let refreshTimer: number | null = null;

export function groupByOrder(items: KitchenDisplayItem[]): KitchenOrderGroup[] {
  const map = new Map<string, KitchenOrderGroup>();
  for (const item of items) {
    const sentAt = item.sentToKitchenAt ?? item.createdAt;
    const g =
      map.get(item.orderId) ??
      ({
        orderId: item.orderId,
        orderNo: item.order.orderNo,
        createdAt: item.order.createdAt,
        sentAt,
        tableNumber: item.order.session.table.number,
        zone: item.order.session.table.zone?.name ?? "",
        remark: item.order.remark ?? null,
        items: [],
        printed: true,
        anyUnprinted: false,
      } satisfies KitchenOrderGroup);
    g.items.push(item);
    if (new Date(sentAt).getTime() < new Date(g.sentAt).getTime()) g.sentAt = sentAt;
    if (!item.isKitchenPrinted) {
      g.printed = false;
      g.anyUnprinted = true;
    }
    map.set(item.orderId, g);
  }
  const list = [...map.values()];
  list.forEach((g) => g.items.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)));
  return list.sort((a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime() || a.orderNo - b.orderNo);
}

export const useKitchenStore = defineStore("kitchen", {
  state: () => ({
    kitchens: [] as Kitchen[],
    menus: [] as MenuKitchenRow[],
    selectedKitchenId: readLs(LS_KITCHEN) ?? "all",
    autoPrint: readLs(LS_AUTOPRINT) === "1",
    items: [] as KitchenDisplayItem[],
    loading: false,
    socketConnected: false,
    loadError: false,
  }),
  getters: {
    selectedKitchen(state): Kitchen | null {
      return state.kitchens.find((k) => k.id === state.selectedKitchenId) ?? null;
    },
    groups(state): KitchenOrderGroup[] {
      return groupByOrder(state.items);
    },
  },
  actions: {
    setSelectedKitchen(id: string) {
      this.selectedKitchenId = id;
      writeLs(LS_KITCHEN, id);
      void this.fetchItems();
    },
    setAutoPrint(on: boolean) {
      this.autoPrint = on;
      writeLs(LS_AUTOPRINT, on ? "1" : "0");
    },

    async fetchKitchens() {
      const res = await api.get<Kitchen[]>("/kitchens");
      this.kitchens = res.data;
      // forget a remembered kitchen that no longer exists
      if (this.selectedKitchenId !== "all" && !this.kitchens.some((k) => k.id === this.selectedKitchenId)) {
        this.selectedKitchenId = "all";
        writeLs(LS_KITCHEN, "all");
      }
    },
    async fetchItems() {
      try {
        const params: Record<string, string> = {};
        if (this.selectedKitchenId !== "all") params.kitchenId = this.selectedKitchenId;
        const res = await api.get<KitchenDisplayItem[]>("/kitchen/items", { params });
        this.items = res.data;
        this.loadError = false;
      } catch (e) {
        this.loadError = true;
        console.warn("Failed to fetch kitchen items", e);
      }
    },
    async fetchMenus() {
      const res = await api.get<MenuKitchenRow[]>("/menus");
      this.menus = res.data.map((m) => ({ id: m.id, name: m.name, nameTh: m.nameTh ?? null, kitchenId: m.kitchenId ?? null }));
    },

    async markPrinted(orderItemIds: string[]) {
      if (!orderItemIds.length) return;
      await api.put("/orders/items/printed", { orderItemIds });
      const ids = new Set(orderItemIds);
      this.items.forEach((i) => {
        if (ids.has(i.id)) i.isKitchenPrinted = true;
      });
    },
    async kitchenDone(orderItemIds: string[]) {
      if (!orderItemIds.length) return;
      await api.put("/orders/items/kitchen-done", { orderItemIds });
      await this.fetchItems();
    },
    async markServed(orderItemIds: string[]) {
      if (!orderItemIds.length) return;
      await api.put("/orders/items/served", { orderItemIds });
      await this.fetchItems();
    },

    async createKitchen(payload: KitchenFormPayload) {
      await api.post("/kitchens", payload);
      await this.fetchKitchens();
    },
    async updateKitchen(id: string, payload: Partial<KitchenFormPayload>) {
      await api.patch(`/kitchens/${id}`, payload);
      await this.fetchKitchens();
    },
    async assignMenuKitchen(menuId: string, kitchenId: string | null) {
      await api.patch(`/menus/${menuId}/kitchen`, { kitchenId });
      const row = this.menus.find((m) => m.id === menuId);
      if (row) row.kitchenId = kitchenId;
      await this.fetchKitchens(); // refresh _count.menus
    },

    scheduleRefresh() {
      if (refreshTimer !== null) return;
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;
        void this.fetchItems();
      }, 150);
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
      const refresh = () => this.scheduleRefresh();
      s.on("order:items-updated", refresh);
      s.on("order-status-updated", refresh);
      s.on("kitchen:printed", refresh);
      s.on("order:created", refresh);
      s.on("new-order", refresh);
      s.on("order-voided", refresh);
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
