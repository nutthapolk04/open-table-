'use strict';
// Single source of truth for every UPOS endpoint this adapter touches.
//
// ALL ENTRIES ARE UNVERIFIED. They were written from documentation only (UPOS backend source was not
// available). When `upos-stask` / the real repos are checked, fix the path or flip `verified` here and
// nothing else needs to change. Paths are relative to the gateway base `<UPOS_GATEWAY_URL>/api/v1`.
//
// `source` points at the doc that justified the entry:
//   notes = /private/tmp/claude-501/s/407661023554/scratchpad/integration/notes.md (section in brackets)
//   vault = UPOS V3/envarionment/docs-vault, schema = UPOS V3/envarionment/db-schema.md,
//   fe    = upos-center-frontend src (caller only; backend not confirmed)

const CONTRACTS = Object.freeze({
    zones: {
        // Assumption: zones list returns zones with nested `tables[]` (notes C). Tables are derived from this
        // same call, so listTables needs no separate endpoint. Gateway strips /api/v1/order -> tables-services.
        method: 'GET', path: '/order/zones/',
        // Assumption: ADM/SUP/SPV carry no branch in the token and must pass branchId; branch roles ignore it.
        query: ['branchId'],
        verified: false, source: 'notes [C], vault API/tables-services API.md',
    },
    menu: {
        method: 'GET', path: (branchId) => `/center/ordering/branches/${encodeURIComponent(branchId)}/menu`,
        verified: false, source: 'notes [D], fe ordering module (not in docs-vault gateway table)',
    },
    kitchens: {
        // Assumption: /center/kitchen/list filters by branchId query and may be paginated {data,total,page,limit}.
        method: 'GET', path: '/center/kitchen/list', query: ['branchId'],
        verified: false, source: 'notes [D]',
    },
    branchSettings: {
        method: 'GET', path: (branchId) => `/center/branch/${encodeURIComponent(branchId)}/settings`,
        verified: false, source: 'notes [F], fe BranchView (not in docs-vault)',
    },
    paymentOptions: {
        method: 'GET', path: (uposId) => `/center/upos/${encodeURIComponent(uposId)}/payment-options`,
        verified: false, source: 'notes [F], fe (not in docs-vault)',
    },
    verifySupervisor: {
        // The only non-GET: it is a check, not a mutation. Needs a JWT; wrong code is 200 {valid:false}; 429 has Retry-After.
        method: 'POST', path: '/auth/verify-supervisor', body: ['code'],
        verified: false, source: 'notes [B]',
    },
});

// Unit of UPOS tax/service rates. Docs say percent (7 = 7%), same as our settings, so no conversion.
// If the real API returns fractions (0.07), change this to 'fraction' and re-run the mapper tests.
const RATE_UNIT = 'percent';

function resolvePath(contract, arg) {
    return typeof contract.path === 'function' ? contract.path(arg) : contract.path;
}

module.exports = { CONTRACTS, RATE_UNIT, resolvePath };
