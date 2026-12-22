'use strict';
// Read-only UPOS facade. Standalone: NOT wired into controllers/routes yet.
const { createClient, UposError, uposEnabled } = require('./client');
const { CONTRACTS, resolvePath } = require('./contracts');
const m = require('./mappers');

const DEFAULT_TTL_MS = 30_000;

function createAdapter({ client, env, ttlMs, now = Date.now } = {}) {
    const e = () => env || process.env;
    const api = client || createClient({ env });
    const ttl = () => (ttlMs ?? (e().UPOS_CACHE_TTL_MS !== undefined && e().UPOS_CACHE_TTL_MS !== '' ? Number(e().UPOS_CACHE_TTL_MS) : DEFAULT_TTL_MS));
    const store = new Map();

    // Cache the RAW payload per endpoint+args (zones feeds both listZones and listTables); mapping is cheap.
    async function cached(key, opts, loader) {
        const hit = store.get(key);
        if (!opts?.fresh && hit && hit.exp > now()) return hit.value;
        const value = await loader();
        if (ttl() > 0) store.set(key, { value, exp: now() + ttl() });
        return value;
    }
    const need = (v, name) => { if (!v) throw new UposError({ code: 'VALIDATION_ERROR', message: `${name} is required` }); return v; };

    const zonesRaw = (branchId, opts) => cached(`zones:${branchId}`, opts,
        () => api.get(resolvePath(CONTRACTS.zones), { branchId: need(branchId, 'branchId') }));

    return {
        // `opts.fresh: true` bypasses the cache for that call (and refreshes it).
        async listZones(branchId, opts) {
            const raw = await zonesRaw(branchId, opts);
            return (Array.isArray(raw) ? raw : []).map(m.mapZone).filter(Boolean);
        },
        async listTables(branchId, opts) {
            const raw = await zonesRaw(branchId, opts);
            return (Array.isArray(raw) ? raw : []).map(m.mapZone).filter(Boolean).flatMap((z) => z.tables);
        },
        async getMenu(branchId, opts) {
            const raw = await cached(`menu:${branchId}`, opts, () => api.get(resolvePath(CONTRACTS.menu, need(branchId, 'branchId'))));
            return m.mapMenu(raw, { imageBase: e().UPOS_IMAGE_BASE_URL });
        },
        async listKitchens(branchId, opts) {
            const raw = await cached(`kitchens:${branchId}`, opts, () => api.get(resolvePath(CONTRACTS.kitchens), { branchId: need(branchId, 'branchId') }));
            return (Array.isArray(raw) ? raw : []).map(m.mapKitchen).filter(Boolean);
        },
        async getBranchSettings(branchId, opts) {
            const raw = await cached(`settings:${branchId}`, opts, () => api.get(resolvePath(CONTRACTS.branchSettings, need(branchId, 'branchId'))));
            return m.mapBranchSettings(raw);
        },
        async getPaymentOptions(uposId, opts) {
            const raw = await cached(`pay:${uposId}`, opts, () => api.get(resolvePath(CONTRACTS.paymentOptions, need(uposId, 'uposId'))));
            return m.mapPaymentOptions(raw);
        },
        // Never cached, never logged. Wrong code = false; 401/403/429 propagate as UposError (429 carries retryAfter).
        async verifySupervisor(code) {
            if (!code) return false;
            const data = await api.post(resolvePath(CONTRACTS.verifySupervisor), { code: String(code) });
            return data === true || data?.valid === true;
        },
        clearCache() { store.clear(); },
    };
}

const defaultAdapter = createAdapter();

module.exports = {
    createAdapter, UposError, uposEnabled, CONTRACTS,
    listZones: defaultAdapter.listZones, listTables: defaultAdapter.listTables, getMenu: defaultAdapter.getMenu,
    listKitchens: defaultAdapter.listKitchens, getBranchSettings: defaultAdapter.getBranchSettings,
    getPaymentOptions: defaultAdapter.getPaymentOptions, verifySupervisor: defaultAdapter.verifySupervisor,
    clearCache: defaultAdapter.clearCache,
};
