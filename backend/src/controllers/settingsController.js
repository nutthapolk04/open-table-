const { OrderingError } = require('../services/ordering');
const { sendError } = require('../services/sessionStore');
const { loadSettings } = require('../services/settings');

const BOOLEAN_FIELDS = ['serviceChargeEnabled', 'vatEnabled', 'edcEnabled', 'walletEnabled'];
const RATE_FIELDS = ['serviceChargeRate', 'vatRate'];
const TEXT_FIELDS = { shopName: 80, branchName: 80, posId: 30, taxId: 20, address: 200, phone: 30, receiptFooter: 200 };

// GET /settings - branch bill settings and enabled payment kinds.
exports.getSettings = async (req, res) => {
    try {
        res.json(await loadSettings(req.app.get('prisma')));
    } catch (error) {
        sendError(res, error);
    }
};

// PATCH /settings
exports.updateSettings = async (req, res) => {
    const prisma = req.app.get('prisma');
    const body = req.body || {};
    try {
        const data = {};
        for (const f of BOOLEAN_FIELDS) {
            if (body[f] === undefined) continue;
            if (typeof body[f] !== 'boolean') throw new OrderingError('INVALID_SETTING', `${f} must be true or false`);
            data[f] = body[f];
        }
        for (const f of RATE_FIELDS) {
            if (body[f] === undefined) continue;
            const n = Number(body[f]);
            if (!Number.isFinite(n) || n < 0 || n > 100) throw new OrderingError('INVALID_SETTING', `${f} must be a percent from 0 to 100`);
            data[f] = n;
        }
        for (const [f, max] of Object.entries(TEXT_FIELDS)) {
            if (body[f] === undefined) continue;
            if (typeof body[f] !== 'string' || body[f].length > max) throw new OrderingError('INVALID_SETTING', `${f} must be text up to ${max} characters`);
            data[f] = body[f].trim();
        }
        if (data.shopName === '') throw new OrderingError('INVALID_SETTING', 'shopName cannot be empty');
        const row = await prisma.setting.upsert({ where: { id: 'default' }, create: { id: 'default', ...data }, update: data });
        req.app.get('io').emit('settings:updated', row);
        res.json(row);
    } catch (error) {
        sendError(res, error);
    }
};
