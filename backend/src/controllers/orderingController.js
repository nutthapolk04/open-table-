// Table ordering flow: table (QR) -> cashier at the central counter -> kitchen -> serve -> bill.
// Item statuses follow UPOS V3: PENDING -> COOKING (send-kitchen) -> SENDING (optional) -> SERVED, or CANCELLED.
const {
    ITEM_STATUS,
    ORDERED_BY,
    SERVICE_REQUEST_TYPES,
    OrderingError,
    canTransition,
    sessionMenu,
    buildOrderLines,
    itemsStatusAfterSend,
    kitchenDoneStatus,
    deriveOrderStatus,
} = require('../services/ordering');
const { verifySupervisor } = require('../services/staffAuth');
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
    kitchen: true,
    order: { include: { session: { include: { table: { include: { zone: true } } } } } },
};

function itemIdsFrom(body) {
    const ids = body && body.orderItemIds;
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 200 || ids.some((id) => typeof id !== 'string')) {
        throw new OrderingError('INVALID_ITEM_IDS', 'orderItemIds must be a non-empty list of ids (max 200)');
    }
    return [...new Set(ids)];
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
        const kitchenOf = new Map(menus.map((m) => [m.id, m.kitchenId || null]));
        // Sent at once: same routing as send-kitchen (kitchen -> COOKING, no kitchen -> SERVED).
        const itemData = (l) => {
            if (!sendToKitchen) return { ...l, status: ITEM_STATUS.PENDING, sentToKitchenAt: null };
            const kitchenId = kitchenOf.get(l.menuId) || null;
            const st = itemsStatusAfterSend(kitchenId);
            return { ...l, status: st, kitchenId, sentToKitchenAt: now, servedAt: st === ITEM_STATUS.SERVED ? now : null };
        };
        const created = lines.map(itemData);
        const status = deriveOrderStatus(created);

        const order = await prisma.order.create({
            data: {
                sessionId,
                orderedBy,
                status,
                remark: typeof remark === 'string' && remark.trim() ? remark.trim().slice(0, 300) : null,
                items: {
                    create: created,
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
// target: a status, or a function item -> status. extra(now, item, status, ctx) -> extra columns.
async function moveItems(req, res, target, extra = () => ({}), opts = {}) {
    const targetOf = typeof target === 'function' ? target : () => target;
    const prisma = req.app.get('prisma');
    const io = req.app.get('io');
    try {
        const ids = itemIdsFrom(req.body);
        const items = await prisma.orderItem.findMany({ where: { id: { in: ids } }, include: ITEM_INCLUDE });
        const missing = ids.filter((id) => !items.some((i) => i.id === id));
        if (missing.length) throw new OrderingError('ITEM_NOT_FOUND', 'Some items were not found', 404, { orderItemIds: missing });

        // Retrying the same call is a no-op for items already in the target status.
        // opts.allowFrom limits the starting statuses; opts.skip lists statuses that are already past this step.
        const planned = items.map((i) => {
            if (opts.allowFrom && !opts.allowFrom.includes(i.status)) {
                return { item: i, to: (opts.skip || []).includes(i.status) ? i.status : null };
            }
            return { item: i, to: targetOf(i) };
        });
        const toMoveP = planned.filter((p) => p.to && p.item.status !== p.to);
        const blocked = planned.filter((p) => !p.to).concat(toMoveP.filter((p) => !canTransition(p.item.status, p.to)));
        if (blocked.length) {
            throw new OrderingError('INVALID_TRANSITION', 'Cannot change these items to the requested status', 409, {
                items: blocked.map((p) => ({ id: p.item.id, status: p.item.status })),
            });
        }
        const toMove = toMoveP.map((p) => p.item);
        const ctx = opts.authorize ? await opts.authorize(prisma, toMove) : {};

        const now = new Date();
        if (toMove.length) {
            await prisma.$transaction(async (tx) => {
                for (const p of toMoveP) {
                    // Guarded by the current status so two cashiers can't move the same item twice.
                    const done = await tx.orderItem.updateMany({
                        where: { id: p.item.id, status: p.item.status },
                        data: { status: p.to, ...extra(now, p.item, p.to, ctx) },
                    });
                    if (done.count !== 1) {
                        throw new OrderingError('ITEM_CHANGED', 'An item changed meanwhile, refresh and try again', 409, { id: p.item.id });
                    }
                }
                await syncOrderStatuses(tx, toMove.map((i) => i.orderId));
            });
        }
        const statuses = [...new Set(toMoveP.map((p) => p.to))];

        const sessionIds = [...new Set(items.map((i) => i.order.sessionId))];
        const event = {
            status: statuses.length === 1 ? statuses[0] : (typeof target === 'string' ? target : 'MIXED'),
            statuses: Object.fromEntries(toMoveP.map((p) => [p.item.id, p.to])),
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

// PUT /orders/items/send-kitchen - cashier accepts the items. Items whose menu has a kitchen go to that
// kitchen (COOKING, kitchen snapshotted on the item); items with no kitchen are handed over at once (SERVED).
exports.sendKitchen = (req, res) => moveItems(req, res, (item) => itemsStatusAfterSend(item.menu && item.menu.kitchenId), (now, item, target) => (
    target === ITEM_STATUS.COOKING
        ? { sentToKitchenAt: now, kitchenId: item.menu.kitchenId, isKitchenPrinted: false }
        : { sentToKitchenAt: now, servedAt: now }
));

// PUT /orders/items/sending - kitchen finished cooking, a waiter is taking it to the table.
exports.markSending = (req, res) => moveItems(req, res, ITEM_STATUS.SENDING);

// PUT /orders/items/served - item reached the table.
exports.markServed = (req, res) => moveItems(req, res, ITEM_STATUS.SERVED, (now) => ({ servedAt: now }));

// PUT /orders/items/kitchen-done - kitchen finished cooking. Each item follows its kitchen's serviceMode:
// waiter -> SENDING (a server takes it out), direct -> SERVED (customer collects at the counter).
exports.kitchenDone = (req, res) => moveItems(req, res, (item) => kitchenDoneStatus(item.kitchen), (now, item, target) => (
    target === ITEM_STATUS.SERVED ? { servedAt: now } : {}
), { allowFrom: [ITEM_STATUS.COOKING], skip: [ITEM_STATUS.SENDING, ITEM_STATUS.SERVED] });

// POST /orders/items/cancel { orderItemIds, reason, supervisorCode? } - cashier rejects pending items freely;
// voiding items already sent to the kitchen needs a supervisor code (UPOS Void flow). Reason is required.
exports.cancelItems = (req, res) => {
    const reason = req.body && typeof req.body.reason === 'string' ? req.body.reason.trim().slice(0, 200) : '';
    if (!reason) return sendError(res, new OrderingError('REASON_REQUIRED', 'A cancel reason is required'));
    return moveItems(req, res, ITEM_STATUS.CANCELLED, (now, item, target, ctx) => ({
        cancelledAt: now,
        cancelReason: reason,
        cancelledBy: item.status === ITEM_STATUS.PENDING ? null : ctx.supervisor && ctx.supervisor.name,
    }), {
        authorize: async (prisma, toMove) => {
            if (!toMove.some((i) => i.status !== ITEM_STATUS.PENDING)) return {};
            return { supervisor: await verifySupervisor(prisma, req, req.body.supervisorCode) };
        },
    });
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
