// Pure ordering rules, kept free of Prisma/Express so they can be unit tested.
// Status names follow UPOS V3 order-services (OrderStatus: PENDING, COOKING, SENDING, SERVED, CANCELLED).

const ITEM_STATUS = Object.freeze({
    PENDING: 'PENDING', // ordered, waiting for the cashier to send it to the kitchen
    COOKING: 'COOKING', // sent to the kitchen
    SENDING: 'SENDING', // cooked, on the way to the table (optional step)
    SERVED: 'SERVED',
    CANCELLED: 'CANCELLED',
});

const ORDERED_BY = Object.freeze({ CUSTOMER: 'CUSTOMER', CASHIER: 'CASHIER' });

const SESSION_MODE = Object.freeze({ BUFFET: 'BUFFET', A_LA_CARTE: 'A_LA_CARTE' });

const SERVICE_REQUEST_TYPES = Object.freeze(['CALL_STAFF', 'REQUEST_BILL']);

const PAYMENT_KINDS = Object.freeze(['cash', 'qr', 'card', 'transfer']);

const TRANSITIONS = Object.freeze({
    PENDING: ['COOKING', 'SERVED', 'CANCELLED'],
    COOKING: ['SENDING', 'SERVED', 'CANCELLED'],
    SENDING: ['SERVED', 'CANCELLED'],
    SERVED: ['CANCELLED'], // void before checkout (wrong item, complaint)
    CANCELLED: [],
});

const DEFAULT_RATES = Object.freeze({ serviceChargeRate: 0.1, vatRate: 0.07 });

const MAX_QUANTITY_PER_LINE = 50;

class OrderingError extends Error {
    constructor(code, message, status = 400, details) {
        super(message);
        this.code = code;
        this.status = status;
        this.details = details;
    }
}

function canTransition(from, to) {
    return (TRANSITIONS[from] || []).includes(to);
}

function sessionMode(session) {
    return session && session.tierId ? SESSION_MODE.BUFFET : SESSION_MODE.A_LA_CARTE;
}

// Remaining buffet time in ms; null for a la carte (no time limit).
function remainingMs(session, now = new Date()) {
    if (sessionMode(session) !== SESSION_MODE.BUFFET) return null;
    const durationMin = (session.tier && session.tier.duration) || 90;
    const start = new Date(session.startTime).getTime();
    return Math.max(0, start + durationMin * 60000 - new Date(now).getTime());
}

function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
}

// How a menu is charged in a session:
// - buffet session + menu included in the tier -> free buffet item
// - menu with a price -> charged per unit (a la carte, or paid extra on a buffet)
// - otherwise the menu cannot be ordered in this session
function priceMenu(menu, session, tierMenuIds) {
    const inBuffet = sessionMode(session) === SESSION_MODE.BUFFET && tierMenuIds.has(menu.id);
    if (inBuffet) return { unitPrice: 0, isBuffetItem: true };
    if (menu.price !== null && menu.price !== undefined) {
        return { unitPrice: round2(menu.price), isBuffetItem: false };
    }
    return null;
}

// Menus a session may order from, each tagged with how it is charged.
function sessionMenu(menus, session, tierMenuIds) {
    return menus
        .map((m) => {
            const pricing = priceMenu(m, session, tierMenuIds);
            return pricing ? { ...m, ...pricing } : null;
        })
        .filter(Boolean);
}

// Validates an incoming order and returns the item rows to create.
// `menus` must contain every requested menu (looked up by the caller).
function buildOrderLines({ session, items, menus, tierMenuIds, orderedBy, now = new Date() }) {
    if (!session) throw new OrderingError('SESSION_NOT_FOUND', 'Session not found', 404);
    if (session.status !== 'ACTIVE') throw new OrderingError('SESSION_CLOSED', 'This table is closed', 409);
    if (orderedBy === ORDERED_BY.CUSTOMER && remainingMs(session, now) === 0) {
        throw new OrderingError('SESSION_EXPIRED', 'Buffet time is over', 409);
    }
    if (!Array.isArray(items) || items.length === 0) {
        throw new OrderingError('EMPTY_ORDER', 'Order has no items');
    }

    const byId = new Map(menus.map((m) => [m.id, m]));
    return items.map((item) => {
        const quantity = Number(item.quantity);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY_PER_LINE) {
            throw new OrderingError('INVALID_QUANTITY', `Quantity must be 1-${MAX_QUANTITY_PER_LINE}`, 400, { menuId: item.menuId });
        }
        const menu = byId.get(item.menuId);
        if (!menu) throw new OrderingError('MENU_NOT_FOUND', 'Menu not found', 404, { menuId: item.menuId });
        if (menu.status === 'SOLD_OUT') {
            throw new OrderingError('MENU_SOLD_OUT', `${menu.name} is sold out`, 409, { menuId: menu.id });
        }
        const pricing = priceMenu(menu, session, tierMenuIds);
        if (!pricing) {
            throw new OrderingError('MENU_NOT_ORDERABLE', `${menu.name} cannot be ordered at this table`, 409, { menuId: menu.id });
        }
        const note = typeof item.note === 'string' && item.note.trim() ? item.note.trim().slice(0, 200) : null;
        return {
            menuId: menu.id,
            quantity,
            note,
            unitPrice: pricing.unitPrice,
            price: round2(pricing.unitPrice * quantity),
            isBuffetItem: pricing.isBuffetItem,
        };
    });
}

// Same rule as UPOS deriveOrderStatus: all served -> SERVED, any in the kitchen -> COOKING.
function deriveOrderStatus(items) {
    const live = items.filter((i) => i.status !== ITEM_STATUS.CANCELLED);
    if (live.length === 0) return ITEM_STATUS.CANCELLED;
    if (live.every((i) => i.status === ITEM_STATUS.SERVED)) return ITEM_STATUS.SERVED;
    if (live.some((i) => i.status === ITEM_STATUS.COOKING || i.status === ITEM_STATUS.SENDING)) return ITEM_STATUS.COOKING;
    if (live.some((i) => i.status === ITEM_STATUS.PENDING)) return ITEM_STATUS.PENDING;
    return ITEM_STATUS.COOKING;
}

// Bill for a session. Pending items are not billed yet; the cashier must send or cancel them first.
function computeBill({ session, orders, options = {} }) {
    const includeServiceCharge = options.includeServiceCharge !== false;
    const includeVat = options.includeVat !== false;
    const serviceChargeRate = options.serviceChargeRate ?? DEFAULT_RATES.serviceChargeRate;
    const vatRate = options.vatRate ?? DEFAULT_RATES.vatRate;

    const mode = sessionMode(session);
    const tierPrice = mode === SESSION_MODE.BUFFET && session.tier ? Number(session.tier.price) || 0 : 0;
    const guests = mode === SESSION_MODE.BUFFET ? Math.max(0, Number(session.customerCount) || 0) : 0;
    const buffetCharge = round2(tierPrice * guests);

    const lines = new Map();
    let pendingCount = 0;
    for (const order of orders) {
        for (const item of order.items) {
            if (item.status === ITEM_STATUS.CANCELLED) continue;
            if (item.status === ITEM_STATUS.PENDING) {
                pendingCount += item.quantity;
                continue;
            }
            const key = `${item.menuId}|${item.unitPrice}|${item.isBuffetItem}`;
            const line = lines.get(key) || {
                menuId: item.menuId,
                name: item.menu ? item.menu.name : item.menuId,
                nameTh: item.menu ? item.menu.nameTh : null,
                unitPrice: item.unitPrice,
                isBuffetItem: item.isBuffetItem,
                quantity: 0,
                total: 0,
            };
            line.quantity += item.quantity;
            line.total = round2(line.total + item.price);
            lines.set(key, line);
        }
    }

    const items = [...lines.values()];
    const itemsSubtotal = round2(items.reduce((s, l) => s + l.total, 0));
    const subtotal = round2(buffetCharge + itemsSubtotal);
    const serviceCharge = includeServiceCharge ? round2(subtotal * serviceChargeRate) : 0;
    const discount = Math.min(round2(Math.max(0, Number(options.discount) || 0)), round2(subtotal + serviceCharge));
    const taxable = round2(subtotal + serviceCharge - discount);
    const vat = includeVat ? round2(taxable * vatRate) : 0;
    const total = round2(taxable + vat);

    return {
        mode,
        tier: mode === SESSION_MODE.BUFFET && session.tier
            ? { id: session.tier.id, name: session.tier.name, price: tierPrice }
            : null,
        customerCount: session.customerCount,
        buffetCharge,
        items,
        itemsSubtotal,
        subtotal,
        serviceCharge,
        discount,
        vat,
        total,
        pendingCount,
    };
}

function makeBillNo(now = new Date(), seq) {
    const d = new Date(now);
    const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    return `BILL${ymd}${String(seq).padStart(4, '0')}`;
}

// ---- Who may order at a table --------------------------------------------------------
// A fixed table QR always leads to whoever sits there now, so a phone that kept the link from
// an earlier visit could order onto the next group's bill. Phones that join soon after the table
// is opened are trusted; later ones wait for the cashier to approve them.
const DEVICE_STATUS = Object.freeze({ PENDING: 'PENDING', APPROVED: 'APPROVED', REJECTED: 'REJECTED' });
const DEFAULT_JOIN_GRACE_MINUTES = 15;
const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

function isValidDeviceId(id) {
    return typeof id === 'string' && DEVICE_ID_PATTERN.test(id);
}

function joinGraceMinutes(value) {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : DEFAULT_JOIN_GRACE_MINUTES;
}

// Status a phone gets the first time it joins a session.
function initialDeviceStatus(session, now = new Date(), graceMinutes = DEFAULT_JOIN_GRACE_MINUTES) {
    if (session.id === 'demo') return DEVICE_STATUS.APPROVED; // public demo link
    const openedAt = new Date(session.startTime).getTime();
    return now.getTime() - openedAt <= graceMinutes * 60000 ? DEVICE_STATUS.APPROVED : DEVICE_STATUS.PENDING;
}

module.exports = {
    DEVICE_STATUS,
    DEFAULT_JOIN_GRACE_MINUTES,
    isValidDeviceId,
    joinGraceMinutes,
    initialDeviceStatus,
    ITEM_STATUS,
    ORDERED_BY,
    SESSION_MODE,
    SERVICE_REQUEST_TYPES,
    PAYMENT_KINDS,
    TRANSITIONS,
    DEFAULT_RATES,
    MAX_QUANTITY_PER_LINE,
    OrderingError,
    canTransition,
    sessionMode,
    remainingMs,
    round2,
    priceMenu,
    sessionMenu,
    buildOrderLines,
    deriveOrderStatus,
    computeBill,
    makeBillNo,
};
