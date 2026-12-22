'use strict';
// Pure UPOS payload -> open-table shape. Tolerant: unknown/missing fields never throw; extras are ignored.
// Every field name here is an assumption from docs (see ../../../docs/upos-contracts.md).
const { RATE_UNIT } = require('./contracts');

const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (v == null || v === '' ? null : String(v));
const up = (v) => String(v ?? '').trim().toUpperCase();
const low = (v) => String(v ?? '').trim().toLowerCase();

// Mongo ids may arrive as id, _id or {$oid}.
function pickId(o) {
    const v = o && (o.id ?? o._id);
    if (v && typeof v === 'object' && v.$oid) return String(v.$oid);
    return v == null ? null : String(v);
}

// Decimal128 can serialize as number, numeric string or {$numberDecimal}.
function num(v) {
    if (v && typeof v === 'object' && v.$numberDecimal !== undefined) v = v.$numberDecimal;
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}

// availability x condition (independent axes in UPOS) -> our single status.
// OCCUPIED wins (guests still seated); AVAILABLE+DIRTY = CLEANING; otherwise FREE.
// CHECKING_BILL has no UPOS equivalent and is never produced here.
function mapTableStatus(availability, condition) {
    if (up(availability) === 'OCCUPIED') return 'OCCUPIED';
    if (up(condition) === 'DIRTY') return 'CLEANING';
    return 'FREE';
}

function mapTable(t, zone) {
    if (!t || typeof t !== 'object') return null;
    const zoneId = str(t.zoneId ?? (typeof t.zone === 'object' ? pickId(t.zone) : t.zone) ?? zone?.id);
    return {
        id: pickId(t),
        number: str(t.number ?? t.name) || '',
        seats: num(t.seats) ?? 0,
        zoneId,
        zoneName: str(t.zone?.name ?? zone?.name),
        status: mapTableStatus(t.availability, t.condition),
        customers: num(t.customers) ?? 0,
        startTime: t.startTime ?? null,
        qrCode: str(t.qrCode), // random token, NOT a URL (public resolver does not exist in UPOS)
    };
}

function mapZone(z) {
    if (!z || typeof z !== 'object') return null;
    const base = { id: pickId(z), name: str(z.name) || '' };
    return {
        ...base,
        isActive: typeof z.isActive === 'boolean' ? z.isActive : up(z.status) !== 'INA',
        tables: arr(z.tables).map((t) => mapTable(t, base)).filter(Boolean),
    };
}

function mapKitchen(k) {
    if (!k || typeof k !== 'object') return null;
    return {
        id: pickId(k),
        code: str(k.code),
        name: str(k.name) || '',
        nameEn: str(k.nameEn),
        serviceMode: low(k.serviceMode) === 'direct' ? 'direct' : 'waiter', // our default is waiter
        colorHex: str(k.colorHex),
        status: low(k.status) === 'inactive' ? 'inactive' : 'active',
        // channelKey is a secret and intentionally never mapped.
    };
}

const SOLD_OUT_STATES = new Set(['sold_out', 'soldout', 'out_of_stock', 'unavailable', 'closed', 'inactive']);

function mapMenuItem(p, opts = {}) {
    if (!p || typeof p !== 'object') return null;
    const soldOut = p.soldOut === true || SOLD_OUT_STATES.has(low(p.status));
    const img = str(p.imageUrl);
    const base = str(opts.imageBase)?.replace(/\/+$/, '');
    return {
        id: pickId(p),
        // UPOS `name` is Thai, `nameEn` English; open-table is the reverse (name = EN, nameTh = TH).
        name: str(p.nameEn) || str(p.name) || '',
        nameTh: str(p.name),
        description: str(p.description),
        descriptionTh: null, // language of UPOS description is unknown; do not guess
        price: num(p.price),
        image: img && base && img.startsWith('/') ? base + img : img,
        categoryId: str(p.categoryId ?? p.category?.id),
        kitchenId: str(p.kitchenId),
        status: soldOut ? 'SOLD_OUT' : 'AVAILABLE',
        code: str(p.code),
        unit: str(p.unit),
        attributes: arr(p.attributes), // passed through untouched until the option contract is verified
    };
}

// Menu payload: {branchId, panels[{id,code,name,nameEn,imageUrl,productIds}], products[...]}.
// Categories are only referenced by id on products; names are used if the payload happens to carry them.
function mapMenu(payload, opts = {}) {
    const p = payload && typeof payload === 'object' ? payload : {};
    const items = arr(p.products).map((x) => mapMenuItem(x, opts)).filter(Boolean);
    const cats = new Map();
    for (const raw of arr(p.products)) {
        const id = str(raw?.categoryId ?? raw?.category?.id);
        if (id && !cats.has(id)) cats.set(id, { id, name: str(raw.category?.name ?? raw.categoryName) });
    }
    return {
        branchId: str(p.branchId),
        categories: [...cats.values()],
        items,
        panels: arr(p.panels).map((x) => ({
            id: pickId(x), code: str(x?.code), name: str(x?.name) || '', nameEn: str(x?.nameEn),
            image: str(x?.imageUrl), productIds: arr(x?.productIds).map(String),
        })),
    };
}

// UPOS stores rates as percent (7 = 7%), the same unit as our settings (ordering.js divides by 100),
// so the default conversion is the identity. RATE_UNIT / opts.rateUnit = 'fraction' multiplies by 100.
// Rounding stays in ordering.js (round2 on server totals); nothing here rounds.
function toPercent(v, unit) {
    const n = num(v);
    if (n === null) return null;
    return unit === 'fraction' ? Math.round(n * 100 * 1e6) / 1e6 : n; // 1e6 only strips float noise (0.07*100)
}

function mapBranchSettings(s, opts = {}) {
    const x = s && typeof s === 'object' ? s : {};
    const unit = opts.rateUnit || RATE_UNIT;
    const out = {};
    if (typeof x.vatEnabled === 'boolean') out.vatEnabled = x.vatEnabled;
    if (typeof x.serviceChargeEnabled === 'boolean') out.serviceChargeEnabled = x.serviceChargeEnabled;
    const vat = toPercent(x.vatRate, unit);
    const sc = toPercent(x.serviceChargeRate, unit);
    if (vat !== null) out.vatRate = vat;
    if (sc !== null) out.serviceChargeRate = sc;
    // Only fields UPOS actually sent are returned, so callers can spread over DEFAULT_BILL_SETTINGS.
    return out;
}

const enabled = (v) => v === true || (Boolean(v) && typeof v === 'object' && v.enabled === true);

// Assumption: paymentMethods is a map {EDC: bool|{enabled}}. A wallet toggle is not in the documented key list;
// we accept paymentMethods.WALLET or a fundingChannels entry containing "wallet".
function mapPaymentOptions(o) {
    const x = o && typeof o === 'object' ? o : {};
    const pm = x.paymentMethods && typeof x.paymentMethods === 'object' ? x.paymentMethods : {};
    const fc = x.fundingChannels;
    const fcWallet = Array.isArray(fc)
        ? fc.some((c) => low(typeof c === 'object' ? c?.code ?? c?.name : c).includes('wallet'))
        : enabled(fc?.WALLET ?? fc?.wallet);
    return { edcEnabled: enabled(pm.EDC), walletEnabled: enabled(pm.WALLET) || fcWallet };
}

module.exports = {
    pickId, num, mapTableStatus, mapTable, mapZone, mapKitchen,
    mapMenuItem, mapMenu, mapBranchSettings, mapPaymentOptions,
};
