const crypto = require('crypto');
const { ITEM_STATUS, OrderingError, canTransition, round2 } = require('../services/ordering');
const {
    SESSION_INCLUDE,
    demoAllowed,
    sessionPayload,
    syncOrderStatuses,
    emitSessionUpdated,
    sendError,
} = require('../services/sessionStore');

// POST /sessions/open { tableId, tierId?, customerCount } - guests are capped at the table's seats (UPOS
// "ความจุสูงสุด N ที่นั่ง"); a table waiting for cleaning may be opened straight away, as in UPOS.
exports.openSession = async (req, res) => {
    const prisma = req.app.get('prisma');
    const { tableId, tierId } = req.body || {};
    try {
        const table = tableId ? await prisma.table.findUnique({ where: { id: String(tableId) } }) : null;
        if (!table) throw new OrderingError('TABLE_NOT_FOUND', 'Table not found', 404);
        const guests = guestCount(req.body && req.body.customerCount, table.seats);
        const active = await prisma.session.findFirst({ where: { tableId: table.id, status: 'ACTIVE' } });
        if (active) {
            return res.status(409).json({ error: 'This table already has an open session', code: 'TABLE_OCCUPIED', sessionId: active.id });
        }
        const data = {
            tableId: table.id,
            customerCount: guests,
            token: crypto.randomBytes(16).toString('hex'),
            status: 'ACTIVE',
        };
        if (tierId && tierId !== 'undefined' && tierId !== 'null') data.tierId = tierId;

        const session = await prisma.$transaction(async (tx) => {
            const created = await tx.session.create({ data });
            await tx.table.update({ where: { id: table.id }, data: { status: 'OCCUPIED' } });
            return created;
        });
        req.app.get('io').emit('table:updated', { tableId: table.id });
        res.json(session);
    } catch (error) {
        sendError(res, error);
    }
};

function guestCount(value, seats) {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1) throw new OrderingError('INVALID_GUESTS', 'Number of guests must be at least 1');
    const max = Math.max(1, Number(seats) || 1);
    if (n > max) throw new OrderingError('TOO_MANY_GUESTS', `This table seats at most ${max}`, 400, { seats: max });
    return n;
}

// PATCH /sessions/:id { customerCount } - fix the number of guests after opening (buffet bills per head).
exports.updateSession = async (req, res) => {
    const prisma = req.app.get('prisma');
    const io = req.app.get('io');
    try {
        const session = await prisma.session.findUnique({ where: { id: req.params.id }, include: { table: true } });
        if (!session) throw new OrderingError('SESSION_NOT_FOUND', 'Session not found', 404);
        if (session.status !== 'ACTIVE') throw new OrderingError('SESSION_CLOSED', 'This table is already closed', 409);
        const customerCount = guestCount(req.body && req.body.customerCount, session.table.seats);
        await prisma.session.update({ where: { id: session.id }, data: { customerCount } });
        await emitSessionUpdated(io, prisma, session.id);
        io.emit('table:updated', { tableId: session.tableId });
        res.json({ id: session.id, customerCount });
    } catch (error) {
        sendError(res, error);
    }
};

// POST /sessions/close { sessionId } - UPOS "ปิดโต๊ะ": only for a table that ordered nothing (opened by
// mistake). Anything ordered must be paid through checkout. The table goes back to free.
exports.closeSession = async (req, res) => {
    const prisma = req.app.get('prisma');
    const io = req.app.get('io');
    const { sessionId } = req.body || {};
    try {
        const session = await prisma.session.findUnique({ where: { id: String(sessionId || '') } });
        if (!session) throw new OrderingError('SESSION_NOT_FOUND', 'Session not found', 404);
        if (session.status !== 'ACTIVE') throw new OrderingError('SESSION_CLOSED', 'This table is already closed', 409);
        const ordered = await prisma.orderItem.count({
            where: { order: { sessionId: session.id }, status: { not: ITEM_STATUS.CANCELLED } },
        });
        if (ordered > 0) {
            throw new OrderingError('HAS_ITEMS', 'This table has ordered items; take payment instead', 409, { items: ordered });
        }
        const now = new Date();
        const closed = await prisma.$transaction(async (tx) => {
            const updated = await tx.session.update({ where: { id: session.id }, data: { status: 'CLOSED', endTime: now, groupId: null } });
            await tx.table.update({ where: { id: session.tableId }, data: { status: 'FREE' } });
            await tx.serviceRequest.updateMany({ where: { sessionId: session.id, status: 'OPEN' }, data: { status: 'DONE', resolvedAt: now } });
            await tx.bill.updateMany({ where: { status: 'PENDING_PAYMENT', sessionIds: { has: session.id } }, data: { status: 'CANCELLED' } });
            return updated;
        });
        await emitSessionUpdated(io, prisma, session.id);
        io.emit('table:updated', { tableId: session.tableId });
        res.json(closed);
    } catch (error) {
        sendError(res, error);
    }
};

// POST /sessions/combine-tables { sessionId, withSessionIds } - UPOS "รวมโต๊ะ": group open tables of one
// party. Orders and bills stay per table; the group is offered together when combining bills.
exports.combineTables = async (req, res) => {
    const prisma = req.app.get('prisma');
    const io = req.app.get('io');
    const body = req.body || {};
    try {
        const others = Array.isArray(body.withSessionIds) ? body.withSessionIds.filter((id) => typeof id === 'string' && id !== body.sessionId) : [];
        if (!others.length) throw new OrderingError('INVALID_SESSION_IDS', 'Pick at least one other open table');
        const ids = [body.sessionId, ...new Set(others)];
        const sessions = await prisma.session.findMany({ where: { id: { in: ids } } });
        if (sessions.length !== ids.length) throw new OrderingError('SESSION_NOT_FOUND', 'Session not found', 404);
        if (sessions.some((s) => s.status !== 'ACTIVE')) throw new OrderingError('SESSION_CLOSED', 'Only open tables can be combined', 409);
        const main = sessions.find((s) => s.id === body.sessionId);
        // Joining an existing group pulls the whole group in.
        const groupIds = [...new Set(sessions.map((s) => s.groupId).filter(Boolean))];
        const groupId = main.groupId || groupIds[0] || main.id;
        await prisma.session.updateMany({
            where: { OR: [{ id: { in: ids } }, { groupId: { in: groupIds } }], status: 'ACTIVE' },
            data: { groupId },
        });
        const group = await prisma.session.findMany({ where: { groupId, status: 'ACTIVE' }, include: { table: true } });
        io.emit('table:updated', { groupId });
        res.json({ groupId, sessions: group });
    } catch (error) {
        sendError(res, error);
    }
};

// POST /sessions/:id/ungroup - take one table out of its group.
exports.ungroupSession = async (req, res) => {
    const prisma = req.app.get('prisma');
    try {
        const session = await prisma.session.findUnique({ where: { id: req.params.id } });
        if (!session) throw new OrderingError('SESSION_NOT_FOUND', 'Session not found', 404);
        const groupId = session.groupId;
        await prisma.session.update({ where: { id: session.id }, data: { groupId: null } });
        if (groupId) {
            const left = await prisma.session.findMany({ where: { groupId, status: 'ACTIVE' } });
            if (left.length < 2) await prisma.session.updateMany({ where: { groupId }, data: { groupId: null } });
        }
        req.app.get('io').emit('table:updated', { groupId });
        res.json({ id: session.id, groupId: null });
    } catch (error) {
        sendError(res, error);
    }
};

exports.getSessionById = async (req, res) => {
    const prisma = req.app.get('prisma');
    try {
        let session = await prisma.session.findUnique({
            where: { id: req.params.id },
            include: SESSION_INCLUDE
        });

        // AUTO-CREATE DEMO SESSION IF REQUESTED BUT MISSING (turn off with ALLOW_DEMO=false)
        if (!session && req.params.id === 'demo' && demoAllowed()) {
            console.log('Session "demo" not found, creating on-the-fly...');
            const firstTable = await prisma.table.findFirst({ include: { zone: true } });
            const firstTier = await prisma.buffetTier.findFirst();
            if (firstTable && firstTier) {
                session = await prisma.session.create({
                    data: {
                        id: 'demo',
                        tableId: firstTable.id,
                        tierId: firstTier.id,
                        customerCount: 2,
                        token: 'demo-token',
                        status: 'ACTIVE'
                    },
                    include: SESSION_INCLUDE
                });
            }
        }

        // The public demo link must keep working after someone checks the demo table out:
        // reopen it with a clean slate (bills are kept), unless its table is in use by a real session.
        if (session && session.id === 'demo' && session.status !== 'ACTIVE' && demoAllowed()) {
            const busy = await prisma.session.findFirst({ where: { tableId: session.tableId, status: 'ACTIVE' } });
            if (!busy) {
                await prisma.$transaction([
                    prisma.order.deleteMany({ where: { sessionId: 'demo' } }),
                    prisma.serviceRequest.deleteMany({ where: { sessionId: 'demo' } }),
                    prisma.sessionDevice.deleteMany({ where: { sessionId: 'demo' } }),
                    prisma.session.update({
                        where: { id: 'demo' },
                        data: { status: 'ACTIVE', startTime: new Date(), endTime: null }
                    }),
                    prisma.table.update({ where: { id: session.tableId }, data: { status: 'OCCUPIED' } })
                ]);
                session = await prisma.session.findUnique({ where: { id: 'demo' }, include: SESSION_INCLUDE });
            }
        }

        if (!session) return res.status(404).json({ error: 'Session not found', code: 'SESSION_NOT_FOUND' });

        res.json(sessionPayload(session));
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

// Legacy POS void (by menu + quantity). Items are kept as CANCELLED for the audit trail
// instead of being deleted; a partial void splits the line.
exports.voidOrderItem = async (req, res) => {
    const prisma = req.app.get('prisma');
    const io = req.app.get('io');
    const { sessionId, menuId, quantity } = req.body;
    const reason = typeof req.body.reason === 'string' && req.body.reason.trim() ? req.body.reason.trim().slice(0, 200) : 'VOID';
    try {
        const items = await prisma.orderItem.findMany({
            where: { menuId, status: { not: ITEM_STATUS.CANCELLED }, order: { sessionId } },
            orderBy: { createdAt: 'desc' }
        });
        const now = new Date();
        let remainingToVoid = Math.max(1, parseInt(quantity) || 1);
        await prisma.$transaction(async (tx) => {
            for (const item of items) {
                if (remainingToVoid <= 0) break;
                const cancelled = { status: ITEM_STATUS.CANCELLED, cancelledAt: now, cancelReason: reason };
                if (item.quantity <= remainingToVoid) {
                    remainingToVoid -= item.quantity;
                    await tx.orderItem.update({ where: { id: item.id }, data: cancelled });
                } else {
                    const keep = item.quantity - remainingToVoid;
                    await tx.orderItem.update({
                        where: { id: item.id },
                        data: { quantity: keep, price: round2(item.unitPrice * keep) }
                    });
                    await tx.orderItem.create({
                        data: {
                            orderId: item.orderId,
                            menuId: item.menuId,
                            quantity: remainingToVoid,
                            note: item.note,
                            unitPrice: item.unitPrice,
                            price: round2(item.unitPrice * remainingToVoid),
                            isBuffetItem: item.isBuffetItem,
                            sentToKitchenAt: item.sentToKitchenAt,
                            servedAt: item.servedAt,
                            ...cancelled
                        }
                    });
                    remainingToVoid = 0;
                }
            }
            await syncOrderStatuses(tx, items.map((i) => i.orderId));
        });

        const updatedSession = await emitSessionUpdated(io, prisma, sessionId);
        io.emit('order-voided', { sessionId, menuId });

        res.json({ success: true, updatedSession: sessionPayload(updatedSession) });
    } catch (error) {
        sendError(res, error);
    }
};

// Legacy order-level status change used by the current POS/kitchen screens.
// Applies the status to every item of the order that can make that move.
exports.updateOrderStatus = async (req, res) => {
    const prisma = req.app.get('prisma');
    const io = req.app.get('io');
    const { orderId, status } = req.body;
    try {
        if (!Object.values(ITEM_STATUS).includes(status)) {
            throw new OrderingError('INVALID_STATUS', `Unknown status ${status}`);
        }
        const order = await prisma.order.findUnique({ where: { id: orderId }, include: { items: true } });
        if (!order) throw new OrderingError('ORDER_NOT_FOUND', 'Order not found', 404);

        const movable = order.items.filter((i) => canTransition(i.status, status));
        const now = new Date();
        const stamp = status === ITEM_STATUS.COOKING ? { sentToKitchenAt: now }
            : status === ITEM_STATUS.SERVED ? { servedAt: now }
            : status === ITEM_STATUS.CANCELLED ? { cancelledAt: now, cancelReason: 'CANCELLED' }
            : {};
        await prisma.$transaction(async (tx) => {
            if (movable.length) {
                await tx.orderItem.updateMany({ where: { id: { in: movable.map((i) => i.id) } }, data: { status, ...stamp } });
            }
            await syncOrderStatuses(tx, [order.id]);
        });

        const updated = await prisma.order.findUnique({ where: { id: orderId }, include: { session: true, items: true } });
        await emitSessionUpdated(io, prisma, order.sessionId);
        io.emit('order-status-updated', updated);
        io.emit('order:items-updated', {
            status,
            orderItemIds: movable.map((i) => i.id),
            orderIds: [order.id],
            sessionIds: [order.sessionId]
        });

        res.json(updated);
    } catch (error) {
        sendError(res, error);
    }
};

// POST /sessions/move { sessionId, newTableId } - UPOS "ย้ายโต๊ะ": everything moves to a free table and the
// old table goes back to free.
exports.moveSession = async (req, res) => {
    const prisma = req.app.get('prisma');
    const io = req.app.get('io');
    const { sessionId, newTableId } = req.body || {};
    try {
        const session = await prisma.session.findUnique({ where: { id: String(sessionId || '') } });
        if (!session) throw new OrderingError('SESSION_NOT_FOUND', 'Session not found', 404);
        if (session.status !== 'ACTIVE') throw new OrderingError('SESSION_CLOSED', 'This table is already closed', 409);
        const target = await prisma.table.findUnique({ where: { id: String(newTableId || '') } });
        if (!target) throw new OrderingError('TABLE_NOT_FOUND', 'Table not found', 404);
        const busy = await prisma.session.findFirst({ where: { tableId: target.id, status: 'ACTIVE' } });
        if (busy || target.id === session.tableId) throw new OrderingError('TABLE_OCCUPIED', 'Pick a free table', 409);

        const oldTableId = session.tableId;
        await prisma.$transaction([
            prisma.session.update({ where: { id: session.id }, data: { tableId: target.id } }),
            prisma.table.update({ where: { id: oldTableId }, data: { status: 'FREE' } }),
            prisma.table.update({ where: { id: target.id }, data: { status: 'OCCUPIED' } }),
        ]);
        const updatedSession = await prisma.session.findUnique({ where: { id: session.id }, include: SESSION_INCLUDE });
        io.to(`session-${session.id}`).emit('session-updated', sessionPayload(updatedSession));
        io.emit('table-moved');
        res.json({ success: true, updatedSession });
    } catch (error) {
        sendError(res, error);
    }
};

// Legacy: moves one table's orders into another and closes it. The POS now combines bills at checkout
// (POST /sessions/:id/checkout with withSessionIds) as UPOS does.
exports.mergeSessions = async (req, res) => {
    const prisma = req.app.get('prisma');
    const io = req.app.get('io');
    const { sourceSessionId, targetSessionId } = req.body;

    if (sourceSessionId === targetSessionId) {
        return res.status(400).json({ error: 'Cannot merge a session into itself' });
    }

    try {
        const sourceSession = await prisma.session.findUnique({ where: { id: sourceSessionId } });
        const targetSession = await prisma.session.findUnique({ where: { id: targetSessionId } });

        if (!sourceSession || !targetSession) {
            return res.status(404).json({ error: 'Session not found' });
        }

        await prisma.$transaction([
            // Move all orders from source to target
            prisma.order.updateMany({
                where: { sessionId: sourceSessionId },
                data: { sessionId: targetSessionId }
            }),
            // Add customer count
            prisma.session.update({
                where: { id: targetSessionId },
                data: { customerCount: targetSession.customerCount + sourceSession.customerCount }
            }),
            // Close source session
            prisma.session.update({
                where: { id: sourceSessionId },
                data: { status: 'CLOSED', endTime: new Date() }
            }),
            // Mark old table as cleaning
            prisma.table.update({
                where: { id: sourceSession.tableId },
                data: { status: 'CLEANING' }
            })
        ]);

        const updatedTargetSession = await prisma.session.findUnique({
            where: { id: targetSessionId },
            include: SESSION_INCLUDE
        });

        io.to(`session-${targetSessionId}`).emit('session-updated', sessionPayload(updatedTargetSession));
        io.emit('table-merged');

        res.json({ success: true, updatedTargetSession });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.getActiveSessionByTable = async (req, res) => {
    const prisma = req.app.get('prisma');
    const { tableId } = req.params;
    try {
        const session = await prisma.session.findFirst({
            where: { 
                tableId, 
                status: 'ACTIVE' 
            }
        });
        
        if (!session) return res.status(404).json({ error: 'No active session found for this table' });

        res.json(session);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};
