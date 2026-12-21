import { defineStore } from "pinia";
import api from "../api";
import { io, Socket } from "socket.io-client";
import { PosApiError, parseApiError } from "../utils/api-error";
import { playBeep } from "../utils/beep";

// ---------------------------------------------------------------- types ----

export type ItemStatus = "PENDING" | "COOKING" | "SENDING" | "SERVED" | "CANCELLED";
export type SessionMode = "BUFFET" | "A_LA_CARTE";
export type PaymentKind = "cash" | "qr" | "card" | "transfer";
export type ServiceRequestType = "CALL_STAFF" | "REQUEST_BILL";

export interface MenuRef {
  id: string;
  name: string;
  nameTh?: string | null;
  price?: number | null;
}

export interface OrderItemRow {
  id: string;
  orderId: string;
  menuId: string;
  quantity: number;
  note?: string | null;
  status: ItemStatus;
  unitPrice: number;
  price: number;
  isBuffetItem: boolean;
  cancelReason?: string | null;
  sentToKitchenAt?: string | null;
  servedAt?: string | null;
  createdAt: string;
  menu: MenuRef;
}

export interface OrderRow {
  id: string;
  sessionId: string;
  status: ItemStatus;
  orderedBy?: "CUSTOMER" | "CASHIER";
  remark?: string | null;
  createdAt: string;
  items: OrderItemRow[];
}

/** One aggregated line of what the table has consumed (cancelled items excluded). */
export interface SummaryLine {
  key: string;
  name: string;
  qty: number;
  unitPrice: number;
  total: number;
  isBuffetItem: boolean;
}

/** An item in the cashier's not-yet-sent basket. */
export interface CartItem {
  id: string;
  name: string;
  price: number;
  qty: number;
  note?: string;
  isBuffetItem: boolean;
}

export interface Table {
  id: string;
  number: string;
  status: "FREE" | "OCCUPIED" | "CHECKING_BILL" | "CLEANING";
  zone: string;
  time?: string;
  pax?: number;
  seats?: number;
  orders: SummaryLine[];
  rawOrders: OrderRow[];
  timeSeated?: string;
  startTimeIso?: string;
  sessionId?: string;
  tierId?: string | null;
  mode: SessionMode | null;
  tierName?: string;
  tierDuration?: number;
  pendingCount: number;
}

export interface Tier {
  id: string;
  name: string;
  price: number;
  /** buffet time in minutes */
  duration: number;
}

export interface MenuItem {
  id: string;
  name: string;
  nameTh?: string;
  categoryId: string;
  category: string;
  price: number;
  image: string;
  status?: "AVAILABLE" | "SOLD_OUT";
}

/** Menu as returned by GET /sessions/:id/menu (how it is charged in that session). */
export interface SessionMenuItem {
  id: string;
  name: string;
  nameTh?: string | null;
  categoryId: string;
  image?: string | null;
  status?: "AVAILABLE" | "SOLD_OUT";
  unitPrice: number;
  isBuffetItem: boolean;
}

export interface SessionMenu {
  session: { id: string; mode: SessionMode; remainingMs: number | null; expiresAt: string | null };
  categories: { id: string; name: string }[];
  items: SessionMenuItem[];
}

export interface TableRef {
  id: string;
  number: string;
  zone?: { id: string; name: string } | null;
}

export interface PendingOrder {
  id: string;
  sessionId: string;
  createdAt: string;
  orderedBy?: "CUSTOMER" | "CASHIER";
  remark?: string | null;
  items: OrderItemRow[]; // only PENDING items
  session: { id: string; tableId: string; table: TableRef; tier?: { name: string } | null };
}

export interface KitchenItem extends OrderItemRow {
  order: {
    id: string;
    createdAt: string;
    sessionId: string;
    session: { table: TableRef };
  };
}

export interface ServiceRequest {
  id: string;
  sessionId: string;
  type: ServiceRequestType;
  status: "OPEN" | "DONE";
  note?: string | null;
  createdAt: string;
  session?: { table: TableRef };
  table?: TableRef;
}

export interface DeviceRequest {
  id: string;
  sessionId?: string;
  deviceId: string;
  status?: string;
  createdAt: string;
  session?: { id?: string; table: TableRef };
}

export interface BillLine {
  menuId: string;
  name: string;
  nameTh?: string | null;
  unitPrice: number;
  isBuffetItem: boolean;
  quantity: number;
  total: number;
}

export interface Bill {
  mode: SessionMode;
  tier: { id: string; name: string; price: number } | null;
  customerCount: number;
  buffetCharge: number;
  items: BillLine[];
  itemsSubtotal: number;
  subtotal: number;
  serviceCharge: number;
  discount: number;
  vat: number;
  total: number;
  pendingCount: number;
}

export interface BillOptions {
  includeServiceCharge: boolean;
  includeVat: boolean;
  discount: number;
}

export interface CheckoutBody extends BillOptions {
  kind: PaymentKind;
  received?: number;
  force?: boolean;
}

export interface CheckoutResult {
  bill: {
    id: string;
    billNo: string;
    kind: PaymentKind;
    total: number;
    received: number | null;
    change: number | null;
    createdAt: string;
  };
  breakdown: Bill;
}

export interface CashierOrderItem {
  menuId: string;
  quantity: number;
  note?: string;
}

// -------------------------------------------------------------- helpers ----

function summarise(orders: OrderRow[]): SummaryLine[] {
  const map = new Map<string, SummaryLine>();
  for (const order of orders) {
    for (const item of order.items) {
      if (item.status === "CANCELLED") continue;
      const key = `${item.menuId}|${item.unitPrice}|${item.isBuffetItem}`;
      const line = map.get(key);
      if (line) {
        line.qty += item.quantity;
        line.total += item.price;
      } else {
        map.set(key, {
          key,
          name: item.menu?.name ?? item.menuId,
          qty: item.quantity,
          unitPrice: item.unitPrice,
          total: item.price,
          isBuffetItem: item.isBuffetItem,
        });
      }
    }
  }
  return Array.from(map.values());
}

let refreshTimer: number | null = null;
const seenOrderIds = new Set<string>();

// ---------------------------------------------------------------- store ----

export const usePosStore = defineStore("pos", {
  state: () => ({
    tables: [] as Table[],
    tiers: [] as Tier[],
    zones: [] as { id: string; name: string }[],
    categories: [] as { id: string; name: string }[],
    menuItems: [] as MenuItem[],
    activeTableId: null as string | null,
    loading: false,
    error: null as string | null,
    socket: null as Socket | null,
    socketConnected: false,
    pendingOrders: [] as PendingOrder[],
    serviceRequests: [] as ServiceRequest[],
    deviceRequests: [] as DeviceRequest[],
    kitchenItems: [] as KitchenItem[],
    /** bumps on every new customer order -> views flash / animate */
    newOrderSignal: 0,
  }),
  getters: {
    activeTable: (state) => state.tables.find((t) => t.id === state.activeTableId) || null,
    getTableById: (state) => (id: string) => state.tables.find((t) => t.id === id),
    pendingItemCount: (state) =>
      state.pendingOrders.reduce((sum, o) => sum + o.items.length, 0),
    openRequestCount: (state) => state.serviceRequests.length,
    deviceRequestCount: (state) => state.deviceRequests.length,
  },
  actions: {
    // ---------------------------------------------------------- loading ----
    async fetchInitialData() {
      this.loading = true;
      this.error = null;
      try {
        const fetchRes = async (url: string) => {
          try {
            return await api.get(url);
          } catch (e) {
            console.warn(`Failed to fetch ${url}`, e);
            return { data: [] };
          }
        };

        const [tablesRes, tiersRes, categoriesRes, zonesRes] = await Promise.all([
          fetchRes("/tables"),
          fetchRes("/tiers"),
          fetchRes("/categories"),
          fetchRes("/zones"),
        ]);

        this.initSocket();

        this.tiers = (tiersRes.data || []) as Tier[];

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        this.tables = (tablesRes.data || []).map((t: any): Table => {
          const activeSession = t.sessions && t.sessions[0];
          const rawOrders: OrderRow[] = activeSession?.orders || [];
          const tier = activeSession?.tierId
            ? this.tiers.find((x) => x.id === activeSession.tierId)
            : undefined;
          const pendingCount = rawOrders.reduce(
            (sum, o) =>
              sum + o.items.filter((i) => i.status === "PENDING").reduce((s, i) => s + i.quantity, 0),
            0,
          );
          return {
            id: t.id,
            number: t.number,
            status: t.status,
            zone: t.zone?.name || "No Zone",
            seats: t.seats || 4,
            pax: activeSession?.customerCount,
            sessionId: activeSession?.id,
            tierId: activeSession?.tierId ?? null,
            mode: activeSession ? (activeSession.tierId ? "BUFFET" : "A_LA_CARTE") : null,
            tierName: tier?.name,
            tierDuration: tier?.duration,
            orders: summarise(rawOrders),
            rawOrders,
            pendingCount,
            startTimeIso: activeSession?.startTime,
            timeSeated: activeSession?.startTime
              ? new Date(activeSession.startTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
              : undefined,
            time: activeSession?.startTime
              ? `${Math.floor((Date.now() - new Date(activeSession.startTime).getTime()) / 60000)} min`
              : undefined,
          };
        });

        // Use unique categories by name to avoid duplications in UI
        const categoriesMap = new Map<string, { id: string; name: string }>();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ((categoriesRes.data || []) as any[]).forEach((c) => {
          if (!categoriesMap.has(c.name)) categoriesMap.set(c.name, { id: c.id, name: c.name });
        });
        this.categories = Array.from(categoriesMap.values());

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        this.zones = ((zonesRes.data || []) as any[]).map((z) => ({ id: z.id, name: z.name }));

        const allItems: MenuItem[] = [];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ((categoriesRes.data || []) as any[]).forEach((cat) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (cat.menus || []).forEach((m: any) => {
            allItems.push({
              id: m.id,
              name: m.name,
              nameTh: m.nameTh,
              price: m.price || 0,
              categoryId: cat.id,
              category: cat.name,
              image: m.image || "🍽️",
              status: m.status || "AVAILABLE",
            });
          });
        });
        this.menuItems = allItems;
      } catch (err) {
        console.error("Critical Fetch Error:", err);
        this.error = "Technical error while loading data.";
      } finally {
        this.loading = false;
      }
    },

    /** Reload everything the cashier/kitchen screens show. */
    async refreshAll() {
      await Promise.all([
        this.fetchInitialData(),
        this.fetchPending(),
        this.fetchServiceRequests(),
        this.fetchDeviceRequests(),
        this.fetchKitchenItems(),
      ]);
    },

    /** Coalesces bursts of socket events (legacy + new event names) into one reload. */
    scheduleRefresh() {
      if (refreshTimer !== null) return;
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;
        void this.refreshAll();
      }, 150);
    },

    async fetchPending() {
      try {
        const res = await api.get<PendingOrder[]>("/orders/pending");
        this.pendingOrders = res.data;
        res.data.forEach((o) => seenOrderIds.add(o.id));
      } catch (e) {
        console.warn("Failed to fetch pending orders", e);
      }
    },
    async fetchServiceRequests() {
      try {
        const res = await api.get<ServiceRequest[]>("/service-requests", { params: { status: "OPEN" } });
        this.serviceRequests = res.data;
      } catch (e) {
        console.warn("Failed to fetch service requests", e);
      }
    },
    async fetchDeviceRequests() {
      try {
        const res = await api.get<DeviceRequest[]>("/device-requests");
        this.deviceRequests = res.data;
      } catch (e) {
        console.warn("Failed to fetch device requests", e);
      }
    },
    async fetchKitchenItems() {
      try {
        const res = await api.get<KitchenItem[]>("/kitchen/items");
        this.kitchenItems = res.data;
      } catch (e) {
        console.warn("Failed to fetch kitchen items", e);
      }
    },

    initSocket() {
      if (this.socket) return;

      const socketUrl = import.meta.env.VITE_SOCKET_URL || "http://localhost:3000";
      const socket = io(socketUrl);
      this.socket = socket;

      socket.on("connect", () => {
        this.socketConnected = true;
        // pick up anything missed while offline
        this.scheduleRefresh();
      });
      socket.on("disconnect", () => {
        this.socketConnected = false;
      });

      const refresh = () => this.scheduleRefresh();
      socket.on("table-moved", refresh);
      socket.on("table-merged", refresh);
      socket.on("order-voided", refresh);
      socket.on("session-opened", refresh);
      socket.on("session-closed", refresh);
      socket.on("table-status-updated", refresh);
      socket.on("bill:paid", refresh);
      socket.on("order:items-updated", refresh);

      // `order:created` and the legacy `new-order` carry the same payload: handle once per order.
      const onNewOrder = (order?: { id?: string; orderedBy?: string }) => {
        const id = order?.id;
        if (id && seenOrderIds.has(id)) return;
        if (id) seenOrderIds.add(id);
        if (order?.orderedBy !== "CASHIER") {
          this.newOrderSignal++;
          playBeep("order");
        }
        refresh();
      };
      socket.on("order:created", onNewOrder);
      socket.on("new-order", onNewOrder);

      socket.on("service-request:created", () => {
        playBeep("request");
        this.newOrderSignal++;
        refresh();
      });
      socket.on("service-request:resolved", refresh);

      socket.on("device-request:created", (req?: DeviceRequest) => {
        if (req?.id && !this.deviceRequests.some((r) => r.id === req.id)) {
          this.deviceRequests = [...this.deviceRequests, req];
          // payload may lack the table; reload to be sure it resolves
          if (!req.session?.table) refresh();
        } else if (!req?.id) {
          refresh();
        }
        playBeep("request");
        this.newOrderSignal++;
      });
      socket.on("device-request:resolved", (req?: { id?: string }) => {
        if (req?.id) this.deviceRequests = this.deviceRequests.filter((r) => r.id !== req.id);
        else refresh();
      });
    },

    setActiveTable(id: string | null) {
      this.activeTableId = id;
    },

    // ----------------------------------------------------------- tables ----
    /** à la carte = no tierId. Throws PosApiError (e.g. code TABLE_OCCUPIED). */
    async openTable(id: string, pax: number, tierId?: string | null) {
      try {
        await api.post("/sessions/open", {
          tableId: id,
          ...(tierId ? { tierId } : {}),
          customerCount: pax,
        });
        await this.refreshAll();
      } catch (err) {
        const info = parseApiError(err);
        this.error = info.message;
        if (info.code === "TABLE_OCCUPIED") await this.refreshAll();
        throw new PosApiError(info);
      }
    },

    // ----------------------------------------------------------- orders ----
    /** Cashier adds items: they go straight to the kitchen. */
    async placeCashierOrder(sessionId: string, items: CashierOrderItem[]) {
      try {
        await api.post("/orders", { sessionId, items, orderedBy: "CASHIER", sendToKitchen: true });
        await this.refreshAll();
      } catch (err) {
        throw new PosApiError(parseApiError(err));
      }
    },
    async sendToKitchen(orderItemIds: string[]) {
      await this.itemAction("put", "/orders/items/send-kitchen", { orderItemIds });
    },
    async cancelItems(orderItemIds: string[], reason: string) {
      await this.itemAction("post", "/orders/items/cancel", { orderItemIds, reason });
    },
    async markSending(orderItemIds: string[]) {
      await this.itemAction("put", "/orders/items/sending", { orderItemIds });
    },
    async markServed(orderItemIds: string[]) {
      await this.itemAction("put", "/orders/items/served", { orderItemIds });
    },
    async itemAction(method: "put" | "post", url: string, body: Record<string, unknown>) {
      try {
        await api[method](url, body);
        await this.refreshAll();
      } catch (err) {
        // the item may already have moved (another screen) -> resync, then let the view report it
        void this.refreshAll();
        throw new PosApiError(parseApiError(err));
      }
    },

    async resolveServiceRequest(id: string) {
      try {
        await api.patch(`/service-requests/${id}/resolve`);
        this.serviceRequests = this.serviceRequests.filter((r) => r.id !== id);
      } catch (err) {
        throw new PosApiError(parseApiError(err));
      }
    },

    async decideDevice(id: string, action: "approve" | "reject") {
      try {
        await api.patch(`/device-requests/${id}/${action}`);
        this.deviceRequests = this.deviceRequests.filter((r) => r.id !== id);
      } catch (err) {
        void this.fetchDeviceRequests();
        throw new PosApiError(parseApiError(err));
      }
    },
    approveDevice(id: string) {
      return this.decideDevice(id, "approve");
    },
    rejectDevice(id: string) {
      return this.decideDevice(id, "reject");
    },

    async fetchSessionMenu(sessionId: string): Promise<SessionMenu> {
      try {
        const res = await api.get<SessionMenu>(`/sessions/${sessionId}/menu`);
        return res.data;
      } catch (err) {
        throw new PosApiError(parseApiError(err));
      }
    },

    // ------------------------------------------------------------- bill ----
    async fetchBill(sessionId: string, opts: BillOptions): Promise<Bill> {
      try {
        const res = await api.get<Bill>(`/sessions/${sessionId}/bill`, {
          params: {
            includeServiceCharge: opts.includeServiceCharge,
            includeVat: opts.includeVat,
            discount: opts.discount,
          },
        });
        return res.data;
      } catch (err) {
        throw new PosApiError(parseApiError(err));
      }
    },
    async checkout(sessionId: string, body: CheckoutBody): Promise<CheckoutResult> {
      try {
        const res = await api.post<CheckoutResult>(`/sessions/${sessionId}/checkout`, body);
        await this.refreshAll();
        return res.data;
      } catch (err) {
        throw new PosApiError(parseApiError(err));
      }
    },

    // ------------------------------------------------------------ misc -----
    async toggleMenuStatus(menuId: string, currentStatus: string) {
      const newStatus = currentStatus === "AVAILABLE" ? "SOLD_OUT" : "AVAILABLE";
      try {
        await api.patch(`/menus/${menuId}/status`, { status: newStatus });
        await this.fetchInitialData();
      } catch (err) {
        this.error = parseApiError(err).message;
      }
    },
    async moveTable(sessionId: string, newTableId: string) {
      try {
        await api.post("/sessions/move", { sessionId, newTableId });
        await this.fetchInitialData();
      } catch (err) {
        this.error = parseApiError(err).message;
        throw err;
      }
    },
    async mergeTables(sourceSessionId: string, targetSessionId: string) {
      try {
        await api.post("/sessions/merge", { sourceSessionId, targetSessionId });
        await this.fetchInitialData();
      } catch (err) {
        this.error = parseApiError(err).message;
        throw err;
      }
    },
    async markTableCleaned(tableId: string) {
      try {
        await api.patch(`/tables/${tableId}`, { status: "FREE" });
        await this.fetchInitialData();
      } catch (err) {
        this.error = parseApiError(err).message;
        throw err;
      }
    },
  },
});
