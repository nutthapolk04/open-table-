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
| POST | `/orders/items/cancel` | `{ orderItemIds, reason }` | cashier (reject or void) |
| GET | `/kitchen/items` | | kitchen |
| GET | `/sessions/:id/bill` | `?includeServiceCharge&includeVat&discount` | POS, table |
| POST | `/sessions/:id/checkout` | `{ kind: cash\|qr\|card\|transfer, received?, discount?, includeServiceCharge?, includeVat?, force? }` | POS |
| POST | `/sessions/:id/service-requests` | `{ type: CALL_STAFF\|REQUEST_BILL, note? }` | table |
| GET | `/service-requests` | `?status=OPEN\|DONE` | counter |
| PATCH | `/service-requests/:id/resolve` | | counter |

Bill math (same order as the POS): `subtotal = buffetCharge + itemsSubtotal`, service charge 10% of subtotal,
then discount, then VAT 7% on `subtotal + serviceCharge − discount`. Pending items are not billed;
checkout returns `409 PENDING_ITEMS` until they are sent or cancelled (or `force: true`).

Errors: `{ error, code, details? }`, e.g. `SESSION_CLOSED`, `SESSION_EXPIRED`, `MENU_SOLD_OUT`,
`MENU_NOT_ORDERABLE`, `INVALID_QUANTITY`, `INVALID_TRANSITION`, `REASON_REQUIRED`, `PENDING_ITEMS`,
`INSUFFICIENT_CASH`, `TABLE_OCCUPIED`.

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

The legacy socket event `call-staff` is no longer handled; use the REST endpoint with a device id.

## Still compatible

`PATCH /orders/status` and `POST /orders/void` keep working for the current POS/kitchen screens;
void now marks items `CANCELLED` (reason `VOID`) instead of deleting them.

## Deploy notes

- Schema changes are additive. Run `npx prisma db push` then `npm run db:backfill` once, so older
  items get their status and price snapshot.
- `ALLOW_DEMO=false` stops the `/table/demo` session from being auto-created.
- Tests: `npm test` (pure rules in `src/services/ordering.js`).
