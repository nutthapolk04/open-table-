// Supervisor codes for voids (UPOS Void flow: a cashier needs an SPV/ADM code; the POS has no login yet,
// so every void here is treated as coming from a cashier). Codes are compared by hash.
const { OrderingError, hashStaffCode, isValidStaffCode } = require('./ordering');

const SUPERVISOR_ROLES = ['SPV', 'ADM'];
const MAX_FAILURES = 5;
const WINDOW_MS = 5 * 60 * 1000;
const failures = new Map(); // key -> { count, until }

function attemptKey(req) {
    return req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
}

async function verifySupervisor(prisma, req, code) {
    const key = attemptKey(req);
    const now = Date.now();
    const entry = failures.get(key);
    if (entry && entry.until > now && entry.count >= MAX_FAILURES) {
        throw new OrderingError('TOO_MANY_ATTEMPTS', 'Too many wrong supervisor codes, try again in a few minutes', 429);
    }
    if (code === undefined || code === null || code === '') {
        throw new OrderingError('SUPERVISOR_CODE_REQUIRED', 'A supervisor code is required', 403);
    }
    const staff = isValidStaffCode(String(code))
        ? await prisma.staff.findUnique({ where: { codeHash: hashStaffCode(String(code)) } })
        : null;
    if (!staff || !staff.active || !SUPERVISOR_ROLES.includes(staff.role)) {
        const next = entry && entry.until > now ? entry.count + 1 : 1;
        failures.set(key, { count: next, until: now + WINDOW_MS });
        throw new OrderingError('SUPERVISOR_CODE_INVALID', 'The supervisor code is not valid', 403);
    }
    failures.delete(key);
    return staff;
}

function resetAttempts() {
    failures.clear();
}

module.exports = { SUPERVISOR_ROLES, verifySupervisor, resetAttempts };
