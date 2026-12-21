// Phones joining a table. See initialDeviceStatus in services/ordering.js for the rule.
const {
    DEVICE_STATUS,
    OrderingError,
    isValidDeviceId,
    joinGraceMinutes,
    initialDeviceStatus,
} = require('../services/ordering');
const { requireSession, sendError } = require('../services/sessionStore');

const TABLE_INCLUDE = { session: { include: { table: { include: { zone: true } } } } };

function deviceIdFrom(req) {
    return req.get('x-device-id') || (req.body && req.body.deviceId) || (req.query && req.query.deviceId);
}

// Returns this phone's record for the session, creating it on first contact.
async function ensureDevice(prisma, io, session, deviceId) {
    if (session.status !== 'ACTIVE') throw new OrderingError('SESSION_CLOSED', 'This table is closed', 409);
    if (!isValidDeviceId(deviceId)) throw new OrderingError('DEVICE_REQUIRED', 'A device id is required', 400);

    const where = { sessionId_deviceId: { sessionId: session.id, deviceId } };
    const existing = await prisma.sessionDevice.findUnique({ where });
    if (existing) return existing;

    const status = initialDeviceStatus(session, new Date(), joinGraceMinutes(process.env.JOIN_GRACE_MINUTES));
    let device;
    try {
        device = await prisma.sessionDevice.create({
            data: { sessionId: session.id, deviceId, status, decidedAt: status === DEVICE_STATUS.APPROVED ? new Date() : null },
        });
    } catch (error) {
        if (error.code !== 'P2002') throw error; // two requests from the same phone at once
        return prisma.sessionDevice.findUnique({ where });
    }
    if (status === DEVICE_STATUS.PENDING) {
        io.emit('device-request:created', { ...device, session: { id: session.id, table: session.table } });
    }
    return device;
}

// Throws unless this phone may act for the table (order, call staff, ask for the bill).
async function requireApprovedDevice(prisma, io, session, deviceId) {
    const device = await ensureDevice(prisma, io, session, deviceId);
    if (device.status === DEVICE_STATUS.APPROVED) return device;
    if (device.status === DEVICE_STATUS.REJECTED) {
        throw new OrderingError('DEVICE_REJECTED', 'Staff declined this device for this table', 403);
    }
    throw new OrderingError('DEVICE_NOT_APPROVED', 'Waiting for staff to let this device join the table', 403);
}

// POST /sessions/:id/join - the table page calls this first; answers APPROVED, PENDING or REJECTED.
exports.join = async (req, res) => {
    const prisma = req.app.get('prisma');
    const io = req.app.get('io');
    try {
        const session = await requireSession(prisma, req.params.id);
        const device = await ensureDevice(prisma, io, session, deviceIdFrom(req));
        res.json({ sessionId: session.id, deviceId: device.deviceId, status: device.status });
    } catch (error) {
        sendError(res, error);
    }
};

// GET /device-requests - phones waiting for approval at open tables, oldest first.
exports.listRequests = async (req, res) => {
    const prisma = req.app.get('prisma');
    try {
        const requests = await prisma.sessionDevice.findMany({
            where: { status: DEVICE_STATUS.PENDING, session: { status: 'ACTIVE' } },
            include: TABLE_INCLUDE,
            orderBy: { createdAt: 'asc' },
            take: 200,
        });
        res.json(requests);
    } catch (error) {
        sendError(res, error);
    }
};

async function decide(req, res, status) {
    const prisma = req.app.get('prisma');
    const io = req.app.get('io');
    try {
        const existing = await prisma.sessionDevice.findUnique({ where: { id: req.params.id } });
        if (!existing) throw new OrderingError('DEVICE_NOT_FOUND', 'Device request not found', 404);
        const device = existing.status === status
            ? existing
            : await prisma.sessionDevice.update({ where: { id: existing.id }, data: { status, decidedAt: new Date() } });
        io.to(`session-${device.sessionId}`).emit('device:decided', { deviceId: device.deviceId, status: device.status });
        io.emit('device-request:resolved', device);
        res.json(device);
    } catch (error) {
        sendError(res, error);
    }
}

// PATCH /device-requests/:id/approve and /reject - the cashier's answer.
exports.approve = (req, res) => decide(req, res, DEVICE_STATUS.APPROVED);
exports.reject = (req, res) => decide(req, res, DEVICE_STATUS.REJECTED);

exports.deviceIdFrom = deviceIdFrom;
exports.requireApprovedDevice = requireApprovedDevice;
