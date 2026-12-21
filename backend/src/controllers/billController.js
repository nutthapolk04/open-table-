// Bills: preview, checkout (QR waits for the scan), combined bills, bill list / reprint and void.
const {
    PAYMENT_KINDS,
    BILL_STATUS,
    OrderingError,
    computeGroupBill,
    makeBillNo,
    round2,
} = require('../services/ordering');
const { requireSession, emitSessionUpdated, sendError } = require('../services/sessionStore');
const { loadSettings } = require('../services/settings');
const { verifySupervisor } = require('../services/staffAuth');

const BILL_INCLUDE = { session: { include: { table: { include: { zone: true } } } } };

function idList(value) {
    if (value === undefined || value === null || value === '') return [];
    const list = Array.isArray(value) ? value : String(value).split(',');
    if (list.length > 20 || list.some((id) => typeof id !== 'string' || !id)) {
        throw new OrderingError('INVALID_SESSION_IDS', 'withSessionIds must be a list of session ids (max 20)');
    }
    return list;
}

function discountOptions(src) {
    return {
        discount: Number(src.discount) || 0,
        discountRate: src.discountRate === undefined || src.discountRate === '' ? undefined : Number(src.discountRate),
    };
}

// Loads the paying table plus any tables whose bills are combined into it. All must be open.
async function loadBillSessions(prisma, mainId, withIds) {
    const ids = [mainId, ...withIds.filter((id) => id !== mainId)];
    const unique = [...new Set(ids)];
    const sessions = [];
    for (const id of unique) {
        const session = await requireSession(prisma, id);
        if (session.status !== 'ACTIVE') {
            throw new OrderingError('SESSION_CLOSED', 'This table is already closed', 409, { sessionId: id });
        }
        sessions.push(session);
    }
    return sessions;
}

async function billFor(prisma, sessions, src) {
    const settings = await loadSettings(prisma);
    const bill = computeGroupBill(sessions.map((s) => ({ session: s, orders: s.orders })), { ...discountOptions(src), settings });
    return { bill, settings };
}

function snapshot(bill) {
    return {
        tables: bill.tables,
        items: bill.items,
        buffetCharge: bill.buffetCharge,
        itemsSubtotal: bill.itemsSubtotal,
        subtotal: bill.subtotal,
        customerCount: bill.customerCount,
    };
}

async function settle(tx, bill, sessionIds, now) {
    await tx.session.updateMany({ where: { id: { in: sessionIds } }, data: { status: 'CLOSED', endTime: now, groupId: null } });
    const sessions = await tx.session.findMany({ where: { id: { in: sessionIds } }, select: { tableId: true } });
    await tx.table.updateMany({ where: { id: { in: sessions.map((s) => s.tableId) } }, data: { status: 'CLEANING' } });
    await tx.serviceRequest.updateMany({ where: { sessionId: { in: sessionIds }, status: 'OPEN' }, data: { status: 'DONE', resolvedAt: now } });
    return sessions;
}

async function announcePaid(io, prisma, record) {
    for (const sid of record.sessionIds) {
        const s = await emitSessionUpdated(io, prisma, sid);
        io.emit('bill:paid', { sessionId: sid, tableId: s ? s.tableId : null, billId: record.id });
    }
}

// GET /sessions/:id/bill?withSessionIds=a,b&discount=&discountRate=
exports.getBill = async (req, res) => {
    const prisma = req.app.get('prisma');
    try {
        const withIds = idList(req.query.withSessionIds);
        let sessions;
        if (withIds.length) sessions = await loadBillSessions(prisma, req.params.id, withIds);
        else sessions = [await requireSession(prisma, req.params.id)];
        const { bill, settings } = await billFor(prisma, sessions, req.query);
        const pending = await prisma.bill.findFirst({
            where: { status: BILL_STATUS.PENDING_PAYMENT, sessionIds: { has: req.params.id } },
            orderBy: { createdAt: 'desc' },
        });
        res.json({
            ...bill,
            paymentKinds: PAYMENT_KINDS.filter((k) => (k !== 'edc' || settings.edcEnabled) && (k !== 'wallet' || settings.walletEnabled)),
            pendingPayment: pending,
        });
    } catch (error) {
        sendError(res, error);
    }
};

// POST /sessions/:id/checkout { kind, received?, discount?, discountRate?, withSessionIds?, force? }
// cash / wallet / edc settle at once. qr creates a PENDING_PAYMENT bill and the table stays open
// until the cashier confirms the customer has paid (POST /bills/:id/confirm).
exports.checkout = async (req, res) => {
    const prisma = req.app.get('prisma');
    const io = req.app.get('io');
    const body = req.body || {};
    try {
        if (!PAYMENT_KINDS.includes(body.kind)) {
            throw new OrderingError('INVALID_PAYMENT_KIND', `kind must be one of ${PAYMENT_KINDS.join(', ')}`);
        }
        const sessions = await loadBillSessions(prisma, req.params.id, idList(body.withSessionIds));
        const { bill, settings } = await billFor(prisma, sessions, body);
        if ((body.kind === 'edc' && !settings.edcEnabled) || (body.kind === 'wallet' && !settings.walletEnabled)) {
            throw new OrderingError('PAYMENT_KIND_DISABLED', `${body.kind} is not enabled for this branch`);
        }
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

        const sessionIds = sessions.map((s) => s.id);
        const now = new Date();
        const isQr = body.kind === 'qr';
        const created = await prisma.$transaction(async (tx) => {
            // Starting a new payment drops an earlier QR that was never scanned.
            await tx.bill.updateMany({
                where: { status: BILL_STATUS.PENDING_PAYMENT, sessionIds: { hasSome: sessionIds } },
                data: { status: BILL_STATUS.CANCELLED },
            });
            const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            const todayCount = await tx.bill.count({ where: { createdAt: { gte: startOfDay } } });
            const record = await tx.bill.create({
                data: {
                    billNo: makeBillNo(now, todayCount + 1),
                    sessionId: sessionIds[0],
                    sessionIds,
                    status: isQr ? BILL_STATUS.PENDING_PAYMENT : BILL_STATUS.PAID,
                    kind: body.kind,
                    buffetCharge: bill.buffetCharge,
                    itemsSubtotal: bill.itemsSubtotal,
                    serviceCharge: bill.serviceCharge,
                    serviceChargeRate: bill.serviceChargeRate,
                    discount: bill.discount,
                    discountRate: bill.discountRate,
                    vat: bill.vat,
                    vatRate: bill.vatRate,
                    total: bill.total,
                    received,
                    change,
                    lines: snapshot(bill),
                    paidAt: isQr ? null : now,
                },
            });
            if (!isQr) await settle(tx, bill, sessionIds, now);
            return record;
        });

        if (isQr) io.emit('bill:pending', { billId: created.id, sessionIds, total: created.total });
        else await announcePaid(io, prisma, created);
        res.status(201).json({ bill: created, breakdown: bill });
    } catch (error) {
        sendError(res, error);
    }
};

// POST /bills/:id/confirm - the QR payment arrived ("รับเงินสำเร็จ"). Rejected if the bill changed meanwhile.
exports.confirmPayment = async (req, res) => {
    const prisma = req.app.get('prisma');
    const io = req.app.get('io');
    try {
        const record = await prisma.bill.findUnique({ where: { id: req.params.id } });
        if (!record) throw new OrderingError('BILL_NOT_FOUND', 'Bill not found', 404);
        if (record.status === BILL_STATUS.PAID) return res.json({ bill: record });
        if (record.status !== BILL_STATUS.PENDING_PAYMENT) {
            throw new OrderingError('BILL_NOT_PENDING', 'This bill is not waiting for payment', 409, { status: record.status });
        }
        const sessions = await loadBillSessions(prisma, record.sessionIds[0], record.sessionIds);
        const { bill } = await billFor(prisma, sessions, { discount: record.discountRate ? 0 : record.discount, discountRate: record.discountRate ?? undefined });
        if (round2(bill.total) !== round2(record.total)) {
            throw new OrderingError('BILL_CHANGED', 'The bill changed after the QR was shown; start the payment again', 409, { total: bill.total, billed: record.total });
        }
        const now = new Date();
        const updated = await prisma.$transaction(async (tx) => {
            const claimed = await tx.bill.updateMany({
                where: { id: record.id, status: BILL_STATUS.PENDING_PAYMENT },
                data: { status: BILL_STATUS.PAID, paidAt: now },
            });
            if (claimed.count !== 1) throw new OrderingError('BILL_NOT_PENDING', 'This bill is not waiting for payment', 409);
            await settle(tx, bill, record.sessionIds, now);
            return tx.bill.findUnique({ where: { id: record.id } });
        });
        await announcePaid(io, prisma, updated);
        res.json({ bill: updated, breakdown: bill });
    } catch (error) {
        sendError(res, error);
    }
};

// POST /bills/:id/cancel-payment - customer did not scan; the table stays open.
exports.cancelPayment = async (req, res) => {
    const prisma = req.app.get('prisma');
    try {
        const result = await prisma.bill.updateMany({
            where: { id: req.params.id, status: BILL_STATUS.PENDING_PAYMENT },
            data: { status: BILL_STATUS.CANCELLED },
        });
        if (result.count !== 1) throw new OrderingError('BILL_NOT_PENDING', 'This bill is not waiting for payment', 409);
        const bill = await prisma.bill.findUnique({ where: { id: req.params.id } });
        req.app.get('io').emit('bill:cancelled', { billId: bill.id, sessionIds: bill.sessionIds });
        res.json({ bill });
    } catch (error) {
        sendError(res, error);
    }
};

// GET /bills?date=YYYY-MM-DD&status= - bills of a day (local server day), newest first.
exports.listBills = async (req, res) => {
    const prisma = req.app.get('prisma');
    try {
        const where = {};
        const day = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : null;
        const start = day ? new Date(`${day}T00:00:00`) : new Date(new Date().setHours(0, 0, 0, 0));
        const end = new Date(start.getTime() + 24 * 3600 * 1000);
        where.createdAt = { gte: start, lt: end };
        if (typeof req.query.status === 'string' && Object.values(BILL_STATUS).includes(req.query.status)) where.status = req.query.status;
        const bills = await prisma.bill.findMany({ where, include: BILL_INCLUDE, orderBy: { createdAt: 'desc' }, take: 500 });
        res.json(bills);
    } catch (error) {
        sendError(res, error);
    }
};

// GET /bills/:id - one bill with its saved lines, for reprints.
exports.getBillById = async (req, res) => {
    const prisma = req.app.get('prisma');
    try {
        const bill = await prisma.bill.findUnique({ where: { id: req.params.id }, include: BILL_INCLUDE });
        if (!bill) throw new OrderingError('BILL_NOT_FOUND', 'Bill not found', 404);
        res.json(bill);
    } catch (error) {
        sendError(res, error);
    }
};

// POST /bills/:id/void { reason, supervisorCode } - UPOS Void flow (O-12). There is no wallet system here,
// so every refund is by hand (UPOS manualCashRefundRequired): the bill is flagged and staff return the money.
exports.voidBill = async (req, res) => {
    const prisma = req.app.get('prisma');
    const io = req.app.get('io');
    const body = req.body || {};
    try {
        const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 200) : '';
        if (!reason) throw new OrderingError('REASON_REQUIRED', 'A void reason is required');
        const record = await prisma.bill.findUnique({ where: { id: req.params.id } });
        if (!record) throw new OrderingError('BILL_NOT_FOUND', 'Bill not found', 404);
        if (record.status !== BILL_STATUS.PAID) {
            throw new OrderingError('BILL_NOT_PAID', 'Only a paid bill can be voided', 409, { status: record.status });
        }
        const staff = await verifySupervisor(prisma, req, body.supervisorCode);
        const result = await prisma.bill.updateMany({
            where: { id: record.id, status: BILL_STATUS.PAID },
            data: {
                status: BILL_STATUS.VOIDED,
                voidReason: reason,
                voidedAt: new Date(),
                voidedBy: staff.name,
                refundMethod: 'manual',
            },
        });
        if (result.count !== 1) throw new OrderingError('BILL_NOT_PAID', 'Only a paid bill can be voided', 409);
        const bill = await prisma.bill.findUnique({ where: { id: record.id }, include: BILL_INCLUDE });
        io.emit('bill:voided', { billId: bill.id, sessionIds: bill.sessionIds });
        res.json({ bill, manualRefundRequired: bill.refundMethod === 'manual', refundAmount: bill.total });
    } catch (error) {
        sendError(res, error);
    }
};
