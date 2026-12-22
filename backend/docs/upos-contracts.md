# UPOS adapter contracts (read-only, UNVERIFIED)

Code: `src/services/upos/` (`client.js`, `contracts.js`, `mappers.js`, `index.js`), tests: `test/upos.test.js`.
Written from docs only (UPOS backend source unavailable). Every row is **VERIFIED: no**. To correct a contract,
edit the path in `contracts.js` (one place) and the matching mapper; tests use doc-typed fixtures that must be updated too.
The module is standalone and is not wired into any controller or route.

Config (env, read at call time, never logged): `UPOS_GATEWAY_URL`, `UPOS_TOKEN` (bearer), `UPOS_TIMEOUT_MS` (8000),
`UPOS_CACHE_TTL_MS` (30000, 0 = off), `UPOS_IMAGE_BASE_URL` (optional, prefixes relative `/uploads/..` image paths).
`uposEnabled()` is true only if the first two are set. Paths below are relative to `<gateway>/api/v1`.

| Our function | UPOS method + path | Expected response fields | Mapped fields | Source doc | VERIFIED? | Check once `upos-stask` runs |
|---|---|---|---|---|---|---|
| `listZones(branchId)` | `GET /order/zones/?branchId=` | `[{id,name,isActive,tables[]}]` | `{id,name,isActive,tables[]}` | notes C; vault tables-services API | no | Does the zone list take `branchId` for ADM/SUP? Is it nested with tables? Is the machine token role allowed? Pagination? |
| `listTables(branchId)` | same call as zones (flattened) | table: `{id,number\|name,seats,availability,condition,customers,startTime,qrCode,zoneId,zone{name}}` | `{id,number,seats,zoneId,zoneName,status,customers,startTime,qrCode}` | notes C | no | Exact `availability`/`condition` enum casing; whether `status` also exists; `qrCode` still a bare UUID |
| `getMenu(branchId)` | `GET /center/ordering/branches/:id/menu` | `{branchId,panels[{id,code,name,nameEn,imageUrl,productIds}],products[{id,categoryId,code,name,nameEn,price,imageUrl,iconsPath,unit,description,attributes,soldOut}]}` | `{branchId,categories[{id,name}],items[{id,name,nameTh,description,price,image,categoryId,kitchenId,status,...}],panels}` | notes D; FE ordering module (not in vault) | no | Is `kitchenId` present on products here? Category names source? Sold-out field (`soldOut` vs `status`)? Requires a customer/VIS role? Image URL base |
| `listKitchens(branchId)` | `GET /center/kitchen/list?branchId=` | `{id,code,name,nameEn,serviceMode,colorHex,status}` (maybe paginated) | `{id,code,name,nameEn,serviceMode,colorHex,status}` (no `channelKey`) | notes D; db-schema Kitchen | no | `branchId` query accepted? Pagination default limit; token must not expose `channelKey` |
| `getBranchSettings(branchId)` | `GET /center/branch/:id/settings` | `{vatEnabled,vatRate,serviceChargeEnabled,serviceChargeRate,acceptsBenefit}` | `{vatEnabled,vatRate,serviceChargeEnabled,serviceChargeRate}` (only fields present) | notes F; FE BranchView | no | Rate unit (percent vs fraction); `RATE_UNIT` in `contracts.js` |
| `getPaymentOptions(uposId)` | `GET /center/upos/:uposId/payment-options` | `{paymentMethods{PROMPTPAY,CREDIT,TRUEMONEY,ALIPAY,WECHAT,COUPON,MAEMANEE,EDC,CASH},fundingChannels,...}` | `{edcEnabled,walletEnabled}` | notes F | no | Value shape (bool vs `{enabled}`); where wallet is signalled |
| `verifySupervisor(code)` | `POST /auth/verify-supervisor {code}` | `{data:{valid:boolean}}`; 429 + `Retry-After` | `boolean`; 429 -> `UposError.retryAfter` | notes B | no | Machine token vs user JWT; wrong code really 200 `valid:false`; lockout/rate-limit window |

Envelope: `{data}` / `{data,total,page,limit}` / `{error:{code,message,details,traceId}}`. Failures become `UposError`
(`status, code, message, traceId, retryAfter`); network and timeout use status `0` with codes `UPOS_UNREACHABLE` / `UPOS_TIMEOUT`.

## Mapping rules and assumptions

- Table status: `OCCUPIED` -> OCCUPIED (even when DIRTY); `AVAILABLE`+`DIRTY` -> CLEANING; otherwise FREE. No CHECKING_BILL (not in UPOS).
- Names: UPOS `name` is Thai and `nameEn` English; ours is the reverse (`name`=EN, `nameTh`=TH). Falls back to Thai when `nameEn` is missing. `descriptionTh` is left null (language unknown).
- Sold out: `soldOut === true` or `status` in sold_out/closed/inactive/unavailable -> SOLD_OUT.
- Rates: UPOS percent == our percent (`ordering.js` divides by 100), so conversion is the identity. `rateUnit: 'fraction'` multiplies by 100 (float noise stripped). Nothing rounds money; `round2` in `ordering.js` is untouched.
- Missing settings fields are omitted so callers can spread over `DEFAULT_BILL_SETTINGS`.
- Zones and tables share one cached call. Cache is raw-payload, per branch/upos, TTL 30 s, `{fresh:true}` bypass; errors and `verifySupervisor` are never cached.
- `GET` only, plus the single `POST` check. `branchId` is always sent as a query param (ADM/SUP/SPV tokens carry no branch).

## Open questions (notes.md sections F and I) that affect this layer

1. Contracts for `/center/ordering/*`, `/center/branch/:id/settings`, `/center/upos/:id/payment-options` are absent from docs-vault (docs <= 2026-09-14); only FE callers confirm them.
2. Server totals: unverified whether the real formula equals ours (discount, then SC, then VAT on discounted+SC); app mock mirrors it. Rate unit is "percent" per docs only.
3. Does a service token (access-key machine login) pass `verify-supervisor` ("JWT required") and the zone/menu routes, and which tenant/branch does it resolve to?
4. Customer JWT roles (VIS/MEM/PAR) may be gated; menu route might need a customer role, not a staff/machine token.
5. EDC: docs-vault says not implemented, app 1.6.x implements it; `payment-options.EDC` meaning needs confirming.
6. Dine-in/table management is "not live at the site"; tables API may still change (zones/tables routes also lack role guards).
7. Menu image URLs are relative `/uploads/...`; which public base (gateway path vs center) serves them is unknown.
8. `featureGuard` fail-open and per-upos feature flags (TABLES, ORDERING default OFF) may make routes 403/404 on some tenants.
