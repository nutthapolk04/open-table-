// Table ordering flow: table (QR) -> cashier at the central counter -> kitchen -> serve -> bill.
// Item statuses follow UPOS V3: PENDING -> COOKING (send-kitchen) -> SENDING (optional) -> SERVED, or CANCELLED.
const {
    ITEM_STATUS,
    ORDERED_BY,
    SERVICE_REQUEST_TYPES,
    PAYMENT_KINDS,
    OrderingError,
    canTransition,
    sessionMenu,
    buildOrderLines,
    computeBill,
    makeBillNo,
    round2,
} = require('../services/ordering');
const {
    sessionPayload,
    requireSession,
    tierMenuIds,
    syncOrderStatuses,
    emitSessionUpdated,
    sendError,
} = require('../services/sessionStore');
const { deviceIdFrom, requireApprovedDevice } = require('./deviceController');

const ITEM_INCLUDE = {
    menu: true,
    order: { include: { session: { include: { table: { include: { zone: true } } } } } },
};

function itemIdsFrom(body) {
    const ids = body && body.orderItemIds;
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 200 || ids.some((id) => typeof id !== 'string')) {
        throw new OrderingError('INVALID_ITEM_IDS', 'orderItemIds must be a non-empty list of ids (max 200)');
    }
    return [...new Set(ids)];
}

function billOptions(src) {
    const flag = (v) => !(v === false || v === 'false' || v === '0' || v === 0);
    return {
        includeServiceCharge: flag(src.includeServiceCharge ?? true),
        includeVat: flag(src.includeVat ?? true),
        discount: Number(src.discount) || 0,
    };
}

// GET /sessions/:id/menu - what this table may order and how each item is charged.
exports.getSessionMenu = async (req, res) => {
    const prisma = req.app.get('prisma');
    try {
        const session = await requireSession(prisma, req.params.id);
        const [menus, ids, categories] = await Promise.all([
            prisma.menu.findMany({ include: { category: true }, orderBy: { name: 'asc' } }),
            tierMenuIds(prisma, session),
            prisma.category.findMany({ orderBy: { name: 'asc' } }),
        ]);
        const items = sessionMenu(menus, session, ids);
        const usedCategoryIds = new Set(items.map((m) => m.categoryId));
        res.json({
            session: sessionPayload(session),
            categories: categories.filter((c) => usedCategoryIds.has(c.id)),
            items,
        });
    } catch (error) {
        sendError(res, error);
    }
};

// POST /orders - a table (CUSTOMER) or the cashier (CASHIER) places an order.
// Customer orders wait as PENDING for the cashier; cashier orders can go straight to the kitchen.
exports.placeOrder = async (req, res) => {
    const prisma = req.app.get('prisma');
    const io = req.app.get('io');
    const { sessionId, items, remark } = req.body || {};
    const orderedBy = req.body && req.body.orderedBy === ORDERED_BY.CASHIER ? ORDERED_BY.CASHIER : ORDERED_BY.CUSTOMER;
    const sendToKitchen = orderedBy === ORDERED_BY.CASHIER && req.body.sendToKitchen === true;
    try {
        if (typeof sessionId !== 'string' || !sessionId) throw new OrderingError('SESSION_NOT_FOUND', 'sessionId is required', 400);
        const session = await requireSession(prisma, sessionId);
        if (orderedBy === ORDERED_BY.CUSTOMER) await requireApprovedDevice(prisma, io, session, deviceIdFrom(req));
        const menuIds = Array.isArray(items) ? items.map((i) => i && i.menuId).filter((id) => typeof id === 'string') : [];
        const [menus, ids] = await Promise.all([
            prisma.menu.findMany({ where: { id: { in: menuIds } } }),
            tierMenuIds(prisma, session),
        ]);
        const lines = buildOrderLines({ session, items, menus, tierMenuIds: ids, orderedBy });
        const now = new Date();
        const status = sendToKitchen ? ITEM_STATUS.COOKING : ITEM_STATUS.PENDING;

        const order = await prisma.order.create({
            data: {
                sessionId,
                orderedBy,
                status,
                remark: typeof remark === 'string' && remark.trim() ? remark.trim().slice(0, 300) : null,
                items: {
                    create: lines.map((l) => ({ ...l, status, sentToKitchenAt: sendToKitchen ? now : null })),
                },
            },
            include: { items: { include: { menu: true } } },
        });

        const payload = { ...order, table: session.table, sessionId };
        io.emit('order:created', payload);
        io.emit('new-order', payload); // legacy event still read by the current POS/kitchen
        await emitSessionUpdated(io, prisma, sessionId);
        res.status(201).json(order);
    } catch (error) {
        sendError(res, error);
    }
};

// Moves items to a new status, refusing any item that cannot make that move.
async function moveItems(req, res, target, extra = () => ({})) {
    const prisma = req.app.get('prisma');
    const io = req.app.get('io');
    try {
        const ids = itemIdsFrom(req.body);
        const items = await prisma.orderItem.findMany({ where: { id: { in: ids } }, include: ITEM_INCLUDE });
        const missing = ids.filter((id) => !items.some((i) => i.id === id));
        if (missing.length) throw new OrderingError('ITEM_NOT_FOUND', 'Some items were not found', 404, { orderItemIds: missing });

        // Retrying the same call is a no-op for items already in the target status.
        const toMove = items.filter((i) => i.status !== target);
        const blocked = toMove.filter((i) => !canTransition(i.status, target));
        if (blocked.length) {
            throw new OrderingError('INVALID_TRANSITION', `Cannot change these items to ${target}`, 409, {
                items: blocked.map((i) => ({ id: i.id, status: i.status })),
            });
        }

        const now = new Date();
        if (toMove.length) {
            await prisma.$transaction(async (tx) => {
                await tx.orderItem.updateMany({
                    where: { id: { in: toMove.map((i) => i.id) } },
                    data: { status: target, ...extra(now) },
                });
                await syncOrderStatuses(tx, toMove.map((i) => i.orderId));
            });
        }

        const sessionIds = [...new Set(items.map((i) => i.order.sessionId))];
        const event = {
            status: target,
            orderItemIds: toMove.map((i) => i.id),
            orderIds: [...new Set(toMove.map((i) => i.orderId))],
            sessionIds,
        };
        if (toMove.length) {
            io.emit('order:items-updated', event);
            io.emit('order-status-updated', event); // legacy listeners refresh on this
            for (const sid of sessionIds) await emitSessionUpdated(io, prisma, sid);
        }
        res.json({ updated: toMove.length, ...event });
    } catch (error) {
        sendError(res, error);
    }
}

// PUT /orders/items/send-kitchen - cashier accepts the items and sends them to the kitchen.
exports.sendKitchen = (req, res) => moveItems(req, res, ITEM_STATUS.COOKING, (now) => ({ sentToKitchenAt: now }));

// PUT /orders/items/sending - kitchen finished cooking, a waiter is taking it to the table.
exports.markSending = (req, res) => moveItems(req, res, ITEM_STATUS.SENDING);

// PUT /orders/items/served - item reached the table.
exports.markServed = (req, res) => moveItems(req, res, ITEM_STATUS.SERVED, (now) => ({ servedAt: now }));

// POST /orders/items/cancel - cashier rejects pending items, or voids items later on. Reason is required.
exports.cancelItems = (req, res) => {
    const reason = req.body && typeof req.body.reason === 'string' ? req.body.reason.trim().slice(0, 200) : '';
    if (!reason) return sendError(res, new OrderingError('REASON_REQUIRED', 'A cancel reason is required'));
    return moveItems(req, res, ITEM_STATUS.CANCELLED, (now) => ({ cancelledAt: now, cancelReason: reason }));
};

// GET /orders/pending - the cashier queue: orders from tables waiting to be sent to the kitchen.
exports.listPending = async (req, res) => {
    const prisma = req.app.get('prisma');
    try {
        const orders = await prisma.order.findMany({
            where: { items: { some: { status: ITEM_STATUS.PENDING } }, session: { status: 'ACTIVE' } },
            include: {
                items: { where: { status: ITEM_STATUS.PENDING }, include: { menu: true }, orderBy: { createdAt: 'asc' } },
                session: { include: { table: { include: { zone: true } }, tier: true } },
            },
            orderBy: { createdAt: 'asc' },
        });
        res.json(orders);
    } catch (error) {
        sendError(res, error);
    }
};

// GET /kitchen/items - what the kitchen should be working on (sent by the cashier, not served yet).
exports.listKitchenItems = async (req, res) => {
    const prisma = req.app.get('prisma');
    try {
        const items = await prisma.orderItem.findMany({
            where: { status: { in: [ITEM_STATUS.COOKING, ITEM_STATUS.SENDING] } },
            include: ITEM_INCLUDE,
            orderBy: { sentToKitchenAt: 'asc' },
        });
        res.json(items);
    } catch (error) {
        sendError(res, error);
    }
};

// GET /sessions/:id/bill - bill preview for the cashier (and the table, read only).
exports.getBill = async (req, res) => {
    const prisma = req.app.get('prisma');
    try {
        const session = await requireSession(prisma, req.params.id);
        res.json(computeBill({ session, orders: session.orders, options: billOptions(req.query) }));
    } catch (error) {
        sendError(res, error);
    }
};

// POST /sessions/:id/checkout - settle the bill, close the session and free the table for cleaning.
exports.checkout = async (req, res) => {
    const prisma = req.app.get('prisma');
    const io = req.app.get('io');
    const body = req.body || {};
    try {
        if (!PAYMENT_KINDS.includes(body.kind)) {
            throw new OrderingError('INVALID_PAYMENT_KIND', `kind must be one of ${PAYMENT_KINDS.join(', ')}`);
        }
        const session = await requireSession(prisma, req.params.id);
        if (session.status !== 'ACTIVE') throw new OrderingError('SESSION_CLOSED', 'This table is already closed', 409);

        const bill = computeBill({ session, orders: session.orders, options: billOptions(body) });
        if (bill.pendingCount > 0 && body.force !== true) {
            throw new OrderingError('PENDING_ITEMS', 'Send or cancel the pending items before checkout', 409, { pendingCount: bill.pendingCount });
        }
        let received = null;
        let change = null;
        if (body.kind === 'cash') {
            received = round2(body.received ?? bill.total);
            if (received < bill.total) {
                throw new OrderingError('INSUFFICIENT_CASH', 'Cash received is less than the total', 400, { total: bill.total });
            }
            change = round2(received - bill.total);
        }

        const now = new Date();
        const created = await prisma.$transaction(async (tx) => {
            const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            const todayCount = await tx.bill.count({ where: { createdAt: { gte: startOfDay } } });
            const record = await tx.bill.create({
                data: {
                    billNo: makeBillNo(now, todayCount + 1),
                    sessionId: session.id,
                    kind: body.kind,
                    buffetCharge: bill.buffetCharge,
                    itemsSubtotal: bill.itemsSubtotal,
                    serviceCharge: bill.serviceCharge,
                    discount: bill.discount,
                    vat: bill.vat,
                    total: bill.total,
                    received,
                    change,
                },
            });
            await tx.session.update({ where: { id: session.id }, data: { status: 'CLOSED', endTime: now } });
            await tx.table.update({ where: { id: session.tableId }, data: { status: 'CLEANING' } });
            await tx.serviceRequest.updateMany({
                where: { sessionId: session.id, status: 'OPEN' },
                data: { status: 'DONE', resolvedAt: now },
            });
            return record;
        });

        io.emit('bill:paid', { sessionId: session.id, tableId: session.tableId, billId: created.id });
        await emitSessionUpdated(io, prisma, session.id);
        res.status(201).json({ bill: created, breakdown: bill });
    } catch (error) {
        sendError(res, error);
    }
};

async function createServiceRequest(prisma, io, sessionId, type, note) {
    if (!SERVICE_REQUEST_TYPES.includes(type)) {
        throw new OrderingError('INVALID_REQUEST_TYPE', `type must be one of ${SERVICE_REQUEST_TYPES.join(', ')}`);
    }
    const session = await requireSession(prisma, sessionId);
    if (session.status !== 'ACTIVE') throw new OrderingError('SESSION_CLOSED', 'This table is closed', 409);

    // One open request per type per table, so repeated taps don't flood the counter.
    const existing = await prisma.serviceRequest.findFirst({ where: { sessionId, type, status: 'OPEN' } });
    if (existing) return { request: existing, created: false };

    const request = await prisma.serviceRequest.create({
        data: { sessionId, type, note: typeof note === 'string' && note.trim() ? note.trim().slice(0, 200) : null },
    });
    io.emit('service-request:created', { ...request, table: session.table });
    return { request, created: true };
}
exports.createServiceRequest = createServiceRequest;

// POST /sessions/:id/service-requests - table taps "call staff" or "request bill".
exports.requestService = async (req, res) => {
    const prisma = req.app.get('prisma');
    const io = req.app.get('io');
    try {
        const session = await requireSession(prisma, req.params.id);
        await requireApprovedDevice(prisma, io, session, deviceIdFrom(req));
        const { request, created } = await createServiceRequest(prisma, io, req.params.id, req.body && req.body.type, req.body && req.body.note);
        res.status(created ? 201 : 200).json(request);
    } catch (error) {
        sendError(res, error);
    }
};

// GET /service-requests?status=OPEN - the counter's list of tables asking for something.
exports.listServiceRequests = async (req, res) => {
    const prisma = req.app.get('prisma');
    const status = req.query.status === 'DONE' ? 'DONE' : 'OPEN';
    try {
        const requests = await prisma.serviceRequest.findMany({
            where: { status },
            include: { session: { include: { table: { include: { zone: true } } } } },
            orderBy: { createdAt: status === 'OPEN' ? 'asc' : 'desc' },
            take: 200,
        });
        res.json(requests);
    } catch (error) {
        sendError(res, error);
    }
};

// PATCH /service-requests/:id/resolve
exports.resolveServiceRequest = async (req, res) => {
    const prisma = req.app.get('prisma');
    const io = req.app.get('io');
    try {
        const existing = await prisma.serviceRequest.findUnique({ where: { id: req.params.id } });
        if (!existing) throw new OrderingError('REQUEST_NOT_FOUND', 'Request not found', 404);
        const request = existing.status === 'DONE'
            ? existing
            : await prisma.serviceRequest.update({ where: { id: existing.id }, data: { status: 'DONE', resolvedAt: new Date() } });
        io.emit('service-request:resolved', request);
        res.json(request);
    } catch (error) {
        sendError(res, error);
    }
};
