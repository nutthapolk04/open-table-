# Plugging table ordering into UPOS center

Status: design draft. Source of truth for the analysis is
`/private/tmp/claude-501/s/407661023554/scratchpad/integration/notes.md` (UPOS backend source was NOT available;
items marked UNVERIFIED must be checked against the `schooneycentral/upos-*` repos or a running `upos-stask`).

## Decisions

| # | Decision | Status |
|---|---|---|
| 1 | Customers scan the table QR and get in **without login** (no OTP, no UPOS account). Identity = table-session token + device approval (already built). | Decided by owner |
| 2 | Table ordering becomes a **new UPOS service** (`upos-table-ordering-services`, feature key `TABLE_ORDERING`) instead of extending order/tables services. | Recommended, not yet confirmed |
| 3 | Access to UPOS repos / `upos-stask` so contracts can be verified. | Open |

## Principle

UPOS owns Order, Bill, Payment, Product, Kitchen, Table, Auth, branch settings.
The new service owns only what UPOS lacks:

1. Public QR resolution (table QR token -> branch + table + session)
2. Table session (guests, start time, token, group)
3. Device join + late-phone approval
4. Customer cart inbox with per-item cashier accept (then pushed into the table's UPOS dineIn order)
5. Call staff / request bill
6. Table buffet (per-head tier, countdown, included items)
7. Per-item cancel after send (needs order-services support)

## Anonymous QR flow (decision 1)

- `GET /table-ordering/public/:qrToken` (no JWT, rate limited, **fail-closed**): resolves `Table.qrCode` to
  `{branchId, tableId, session?}` and returns a short-lived, scoped token (`role: TABLE_GUEST`, only this
  session). It never reuses the VIS/OTP flow.
- The scoped token is accepted only by `/table-ordering/*` customer endpoints. Menu comes from UPOS Product/Panel;
  **prices are recomputed server-side**, never trusted from the client.
- Later phones go through the existing device-join approval (15 min grace window, then cashier approval).
- Abuse limits: per-IP/per-table rate limit, session expiry on table close, token revoked when session closes.

## Mapping (open-table -> UPOS), all under `/api/v1`

| open-table | UPOS | Action |
|---|---|---|
| Zone / Table | `/order/zones/*`, `/order/tables/*` | read from UPOS; drop ours |
| Menu / Category | `/center/ordering/branches/:id/menu`, Product, Panel | read from UPOS |
| Kitchen (serviceMode, colorHex) | `/center/kitchen/*` | read from UPOS |
| Bill settings (VAT/SC) | `GET /center/branch/:id/settings` | read from UPOS |
| Payment options (EDC/wallet) | `GET /center/upos/:id/payment-options` | read from UPOS |
| Staff / supervisor code | `POST /auth/verify-supervisor` | use UPOS |
| Orders, send-kitchen/sending/served | `/order/orders/*` | call UPOS on accept |
| Bill, checkout, QR confirm, void, combine | `/order/orders/bill/:tableId`, `/orders/:id/payments`, `/order/bills/:id/void`, `bill-combine` | use UPOS |
| Move / combine tables | `PUT /order/orders/table-move|table-combine` | use UPOS |
| Session, device join, service requests, buffet | MISSING | **new service** |
| Cashier accept queue | `staff:subscribe` -> `orders:waiting` (order-level only) | new per-item queue event |

## What happens to the current code

- `backend/` (Express + Prisma + Postgres): becomes the prototype for the new service logic
  (`services/ordering.js` pure rules are portable). Prisma/Postgres is replaced by Bun/Elysia/Mongoose.
- `frontend-customer`: kept; calls the gateway only; entry becomes `/t/:qrToken`.
- `frontend-pos`: replaced by the UPOS Flutter center-app + center-frontend; three new screens are needed:
  accept queue, service requests, device approvals. Our POS web stays as a reference.
- `frontend-admin`: replaced by center-frontend (Branch, Product, Kitchen, Table) plus a small buffet-tier page.

## Migration order (each step shippable)

1. Run `upos-stask`; read real order/center/gateway source; confirm UNVERIFIED contracts.
2. Read-only adapter: zones/tables, menu, kitchens, branch settings from UPOS.
3. Swap auth to gateway JWT + `verify-supervisor`.
4. Swap orders/bills/payments to order-services.
5. New service: public QR endpoint + session + device join.
6. Cashier accept queue + realtime in center-app.
7. Service requests (call staff / request bill).
8. Buffet (hardest; needs order-services support for price-0 or per-head lines, or a Product convention).
9. Retire the open-table backend.

## Risks / open questions

- Docs are ~3 months older than the FE/app code; EDC, FulfillmentType and the order socket port contradict.
- UPOS docs say table management is "designed, not live at site" and web ordering is "internal test".
- UPOS sockets are not JWT-authenticated and `featureGuard` is fail-open; our endpoints must be fail-closed.
- Does `POST /order/orders/` recompute price? Can a scoped guest token create dineIn orders?
- Buffet: no UPOS representation of per-head fees + free items; needs an owner decision.
- UPOS team must agree to register the service in the gateway (`proxyGroup`, `UPOS_FEATURE_KEYS`).
