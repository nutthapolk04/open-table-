// Shared session loading, payload shaping and socket emits used by the controllers.
const { remainingMs, sessionMode, deriveOrderStatus, OrderingError } = require('./ordering');

const SESSION_INCLUDE = {
    table: { include: { zone: true } },
    tier: true,
    orders: {
        include: { items: { include: { menu: true }, orderBy: { createdAt: 'asc' } } },
        orderBy: { createdAt: 'asc' },
    },
};

function demoAllowed() {
    return process.env.ALLOW_DEMO !== 'false';
}

// Adds the fields every client needs to render a session without recomputing rules.
function sessionPayload(session, now = new Date()) {
    if (!session) return session;
    const ms = remainingMs(session, now);
    return {
        ...session,
        mode: sessionMode(session),
        remainingMs: ms,
        expiresAt: ms === null ? null : new Date(new Date(now).getTime() + ms).toISOString(),
    };
}

async function loadSession(prisma, id) {
    return prisma.session.findUnique({ where: { id }, include: SESSION_INCLUDE });
}

async function requireSession(prisma, id) {
    const session = await loadSession(prisma, id);
    if (!session) throw new OrderingError('SESSION_NOT_FOUND', 'Session not found', 404);
    return session;
}

async function tierMenuIds(prisma, session) {
    if (!session.tierId) return new Set();
    const tier = await prisma.buffetTier.findUnique({
        where: { id: session.tierId },
        select: { menus: { select: { id: true } } },
    });
    return new Set((tier ? tier.menus : []).map((m) => m.id));
}

// Re-derives Order.status for the given orders after their items changed.
async function syncOrderStatuses(tx, orderIds) {
    for (const orderId of new Set(orderIds)) {
        const items = await tx.orderItem.findMany({ where: { orderId }, select: { status: true } });
        await tx.order.update({ where: { id: orderId }, data: { status: deriveOrderStatus(items) } });
    }
}

async function emitSessionUpdated(io, prisma, sessionId) {
    const session = await loadSession(prisma, sessionId);
    if (session) io.to(`session-${sessionId}`).emit('session-updated', sessionPayload(session));
    return session;
}

function sendError(res, error) {
    if (error instanceof OrderingError) {
        return res.status(error.status).json({ error: error.message, code: error.code, details: error.details });
    }
    console.error(error);
    return res.status(500).json({ error: error.message, code: 'INTERNAL_ERROR' });
}

module.exports = {
    SESSION_INCLUDE,
    demoAllowed,
    sessionPayload,
    loadSession,
    requireSession,
    tierMenuIds,
    syncOrderStatuses,
    emitSessionUpdated,
    sendError,
};
