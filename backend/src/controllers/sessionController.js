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

exports.openSession = async (req, res) => {
    const prisma = req.app.get('prisma');
    const { tableId, tierId, customerCount } = req.body;
    try {
        const active = await prisma.session.findFirst({ where: { tableId, status: 'ACTIVE' } });
        if (active) {
            return res.status(409).json({ error: 'This table already has an open session', code: 'TABLE_OCCUPIED', sessionId: active.id });
        }
        const token = crypto.randomBytes(16).toString('hex');
        const sessionData = {
            tableId,
            customerCount: parseInt(customerCount) || 1,
            token,
            status: 'ACTIVE'
        };

        if (tierId && tierId !== 'undefined' && tierId !== 'null') {
            sessionData.tierId = tierId;
        }

        const session = await prisma.session.create({
            data: sessionData
        });

        // Update table status
        await prisma.table.update({
            where: { id: tableId },
            data: { status: 'OCCUPIED' }
        });

        res.json(session);
    } catch (error) {
        console.error('Session Open Error:', error);
        res.status(500).json({ error: error.message });
    }
};

exports.closeSession = async (req, res) => {
    const prisma = req.app.get('prisma');
    const { sessionId } = req.body;
    try {
        const session = await prisma.session.update({
            where: { id: sessionId },
            data: { status: 'CLOSED', endTime: new Date() }
        });

        await prisma.table.update({
            where: { id: session.tableId },
            data: { status: 'CLEANING' }
        });

        res.json(session);
    } catch (error) {
        res.status(500).json({ error: error.message });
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

exports.moveSession = async (req, res) => {
    const prisma = req.app.get('prisma');
    const io = req.app.get('io');
    const { sessionId, newTableId } = req.body;
    try {
        const session = await prisma.session.findUnique({ where: { id: sessionId } });
        if (!session) return res.status(404).json({ error: 'Session not found' });

        const oldTableId = session.tableId;

        await prisma.$transaction([
            prisma.session.update({
                where: { id: sessionId },
                data: { tableId: newTableId }
            }),
            prisma.table.update({
                where: { id: oldTableId },
                data: { status: 'CLEANING' }
            }),
            prisma.table.update({
                where: { id: newTableId },
                data: { status: 'OCCUPIED' }
            })
        ]);

        const updatedSession = await prisma.session.findUnique({
            where: { id: sessionId },
            include: SESSION_INCLUDE
        });

        io.to(`session-${sessionId}`).emit('session-updated', sessionPayload(updatedSession));
        io.emit('table-moved');

        res.json({ success: true, updatedSession });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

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
