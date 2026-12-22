# Table ordering flow

Table (QR) → cashier at the central counter → kitchen → serve → bill.
Status names follow UPOS V3 `order-services`.

## Session modes

| Mode | When | Menu | Bill |
| --- | --- | --- | --- |
| `BUFFET` | session opened with a `tierId` | tier menus are free (`isBuffetItem: true`, `unitPrice: 0`); menus with a `price` that are not in the tier are paid extras | `tier.price × customerCount` + paid extras |
| `A_LA_CARTE` | session opened without a tier | only menus with a `price` | sum of items |

`GET /sessions/:id` now also returns `mode`, `remainingMs` (`null` for à la carte) and `expiresAt`.
Customers cannot order after buffet time is over (`SESSION_EXPIRED`); the cashier still can.

## Item status

```
PENDING ──send-kitchen──▶ COOKING ──▶ SENDING (optional) ──▶ SERVED
   │                         │            │                    │
   └──────────── cancel (reason required) ─────────────────────┘──▶ CANCELLED
```

- Customer orders start `PENDING` and wait for the cashier. The kitchen only sees `COOKING`/`SENDING`.
- Cashier orders (`orderedBy: "CASHIER"`, `sendToKitchen: true`) start at `COOKING`.
- `PENDING → SERVED` is allowed for items that need no cooking (drinks).
- `Order.status` is derived from its items (all served → `SERVED`, any in kitchen → `COOKING`).
- Items keep a price snapshot: `unitPrice`, `price` (line total), `isBuffetItem`.

## Endpoints

| Method | Path | Body / query | Used by |
| --- | --- | --- | --- |
| GET | `/sessions/:id/menu` | | table |
| POST | `/orders` | `{ sessionId, items: [{ menuId, quantity, note? }], remark?, orderedBy?: "CUSTOMER"\|"CASHIER", sendToKitchen? }` | table, POS |
| GET | `/orders/pending` | | cashier queue |
| PUT | `/orders/items/send-kitchen` | `{ orderItemIds }` (idempotent) | cashier |
| PUT | `/orders/items/sending` | `{ orderItemIds }` | kitchen |
| PUT | `/orders/items/served` | `{ orderItemIds }` | kitchen / waiter |
| POST | `/orders/items/cancel` | `{ orderItemIds, reason, supervisorCode? }` — code needed once an item left PENDING | cashier (reject or void) |
| PUT | `/orders/items/kitchen-done` | `{ orderItemIds }` — COOKING → SENDING (waiter kitchen) or SERVED (direct) | kitchen |
| PUT | `/orders/items/printed` | `{ orderItemIds }` — KOT printed | kitchen |
| GET | `/kitchen/items` | `?kitchenId=<id>\|none&printed=true\|false` | kitchen |
| GET/POST | `/kitchens` | `{ name, nameEn?, serviceMode: waiter\|direct, colorHex? }` (code `KIT-0001`… assigned) | settings |
| PATCH | `/kitchens/:id`, `/menus/:id/kitchen` | kitchen fields / `{ kitchenId \| null }` | settings |
| GET/PATCH | `/settings` | `serviceChargeEnabled, serviceChargeRate, vatEnabled, vatRate, edcEnabled, walletEnabled` (rates in %), receipt `shopName, branchName, posId, taxId, address, phone, receiptFooter` | POS |
| GET | `/sessions/:id/bill` | `?discount&discountRate&withSessionIds=a,b` → bill + `paymentKinds` + `pendingPayment` | POS, table |
| POST | `/sessions/:id/checkout` | `{ kind: qr\|cash\|wallet\|edc, received?, discount?, discountRate?, withSessionIds?, force? }` | POS |
| POST | `/bills/:id/confirm`, `/bills/:id/cancel-payment` | QR paid ("รับเงินสำเร็จ") / customer did not scan | POS |
| GET | `/bills`, `/bills/:id` | `?date=YYYY-MM-DD&status=` / one bill with saved `lines` for reprint | POS |
| POST | `/bills/:id/void` | `{ reason, supervisorCode }` — PAID → VOIDED, refund by hand | POS |
| PATCH | `/sessions/:id` | `{ customerCount }` (1…table seats) | POS |
| POST | `/sessions/open`, `/sessions/close` | open: guests 1…seats, FREE or CLEANING table; close: only a table with no items → FREE | POS |
| POST | `/sessions/move` | `{ sessionId, newTableId }` — target must be free; old table → FREE | POS |
| POST | `/sessions/combine-tables`, `/sessions/:id/ungroup` | `{ sessionId, withSessionIds }` — group tables, orders stay separate | POS |
| POST | `/sessions/:id/service-requests` | `{ type: CALL_STAFF\|REQUEST_BILL, note? }` | table |
| GET | `/service-requests` | `?status=OPEN\|DONE` | counter |
| PATCH | `/service-requests/:id/resolve` | | counter |

Bill math (UPOS order): `subtotal = buffetCharge + itemsSubtotal`; discount (amount or %) first;
service charge on `subtotal − discount`; VAT on `(subtotal − discount) + serviceCharge`. Rates and on/off come
from branch `/settings` (default 10% / 7%). Pending items are not billed; checkout returns
`409 PENDING_ITEMS` until they are sent or cancelled (or `force: true`).

Payment (UPOS kinds): `cash`, `edc`, `wallet` settle at once (EDC/wallet only when enabled in settings; there is
no wallet or EDC integration, the cashier confirms). `qr` creates a `PENDING_PAYMENT` bill and the table stays
open until `POST /bills/:id/confirm`; confirm returns `409 BILL_CHANGED` if items changed after the QR was
shown. Starting another payment cancels an unscanned QR bill.

Combined bill (UPOS "รวมบิล"): pass `withSessionIds` to bill/checkout; one bill pays every table, all of them go
to CLEANING. "รวมโต๊ะ" only groups tables (`Session.groupId`) so the POS can offer them together.

Kitchens (UPOS Kitchen): each menu may point at a kitchen. On send-kitchen, items with a kitchen go COOKING (the
kitchen is snapshotted on the item); items without one go straight to SERVED. A first kitchen `KIT-0001`
is created on start and every menu without a kitchen is routed to it, once.

Voids (UPOS Void flow): the POS has no login yet, so every void counts as a cashier's and needs a supervisor
code (staff role SPV or ADM): voiding items already sent to the kitchen and voiding a paid bill. Rejecting
PENDING items needs only a reason. 5 wrong codes from one address block it for 5 minutes. Staff:
`node scripts/staff.js add --name <name> --role SPV --code <code>`. Outside production a demo supervisor is
created with code `DEMO_SUPERVISOR_CODE` (default `2580`); never on Railway `production` unless that env is set.

Errors: `{ error, code, details? }`, e.g. `SESSION_CLOSED`, `SESSION_EXPIRED`, `MENU_SOLD_OUT`,
`MENU_NOT_ORDERABLE`, `INVALID_QUANTITY`, `INVALID_TRANSITION`, `REASON_REQUIRED`, `PENDING_ITEMS`,
`INSUFFICIENT_CASH`, `TABLE_OCCUPIED`, `TOO_MANY_GUESTS`, `HAS_ITEMS`, `INVALID_PAYMENT_KIND`,
`PAYMENT_KIND_DISABLED`, `BILL_CHANGED`, `BILL_NOT_PENDING`, `BILL_NOT_PAID`, `SUPERVISOR_CODE_REQUIRED`,
`SUPERVISOR_CODE_INVALID`, `TOO_MANY_ATTEMPTS`, `ITEM_CHANGED`.

## Phones joining a table

A fixed table QR always leads to the group seated now, so a phone that kept the link from an
earlier visit could order onto the next group's bill. Every customer request carries a device id
(header `x-device-id`, a random id the table page keeps in localStorage):

- `POST /sessions/:id/join` → `{ sessionId, deviceId, status }` with `status` `APPROVED`, `PENDING` or `REJECTED`.
- Phones joining within `JOIN_GRACE_MINUTES` (default 15) after the table is opened are `APPROVED`;
  later ones are `PENDING` until the cashier decides. The `demo` table lets everyone in.
- Customer `POST /orders` and `POST /sessions/:id/service-requests` need an `APPROVED` device:
  `400 DEVICE_REQUIRED`, `403 DEVICE_NOT_APPROVED`, `403 DEVICE_REJECTED`. Cashier orders need none.
- Counter: `GET /device-requests` (pending, with `session.table`), `PATCH /device-requests/:id/approve`,
  `PATCH /device-requests/:id/reject`.

## Socket events

| Event | Payload | Listeners |
| --- | --- | --- |
| `order:created` (+ legacy `new-order`) | order with items, `table`, `sessionId` | POS cashier queue |
| `order:items-updated` (+ legacy `order-status-updated`) | `{ status, orderItemIds, orderIds, sessionIds }` | POS, kitchen |
| `session-updated` (room `session-<id>`) | session payload (with `mode`, `remainingMs`) | table |
| `service-request:created` / `service-request:resolved` | request (+ `table` on create) | counter |
| `bill:paid` | `{ sessionId, tableId, billId }` | POS, table |
| `device-request:created` / `device-request:resolved` | device request (+ `session.table` on create) | counter |
| `device:decided` (room `session-<id>`) | `{ deviceId, status }` | table |
| `bill:pending` / `bill:cancelled` / `bill:voided` | `{ billId, sessionIds }` | POS |
| `kitchen:printed` | `{ orderItemIds }` | kitchen |
| `table:updated` | `{ tableId? , groupId? }` | POS table map |
| `settings:updated` | settings row | POS |

The legacy socket event `call-staff` is no longer handled; use the REST endpoint with a device id.

## Still compatible

`PATCH /orders/status` and `POST /orders/void` were removed: they let anyone void without a supervisor code.
`POST /sessions/merge` (move one table's orders into another) still exists but the POS uses combined bills.

## Deploy notes

- Schema changes are additive. Run `npx prisma db push` then `npm run db:backfill` once, so older
  items get their status and price snapshot.
- `ALLOW_DEMO=false` stops the `/table/demo` session from being auto-created.
- Tests: `npm test` (pure rules in `src/services/ordering.js`).
