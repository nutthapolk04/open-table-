// Kitchen stations (UPOS Kitchen), menu routing, the kitchen display and KOT print acks.
const { ITEM_STATUS, OrderingError, nextKitchenCode } = require('../services/ordering');
const { sendError } = require('../services/sessionStore');

const SERVICE_MODES = ['waiter', 'direct'];
const COLOR = /^#[0-9A-Fa-f]{6}$/;

function kitchenData(body, partial) {
    const data = {};
    if (body.name !== undefined || !partial) {
        const name = typeof body.name === 'string' ? body.name.trim().slice(0, 100) : '';
        if (!name) throw new OrderingError('NAME_REQUIRED', 'Kitchen name is required');
        data.name = name;
    }
    if (body.nameEn !== undefined) data.nameEn = typeof body.nameEn === 'string' ? body.nameEn.trim().slice(0, 100) || null : null;
    if (body.serviceMode !== undefined) {
        if (!SERVICE_MODES.includes(body.serviceMode)) throw new OrderingError('INVALID_SERVICE_MODE', 'serviceMode must be waiter or direct');
        data.serviceMode = body.serviceMode;
    }
    if (body.colorHex !== undefined) {
        if (body.colorHex !== null && !COLOR.test(body.colorHex)) throw new OrderingError('INVALID_COLOR', 'colorHex must look like #RRGGBB');
        data.colorHex = body.colorHex;
    }
    if (body.status !== undefined) {
        if (!['active', 'inactive'].includes(body.status)) throw new OrderingError('INVALID_STATUS', 'status must be active or inactive');
        data.status = body.status;
    }
    return data;
}

// GET /kitchens
exports.listKitchens = async (req, res) => {
    try {
        const kitchens = await req.app.get('prisma').kitchen.findMany({
            orderBy: { code: 'asc' },
            include: { _count: { select: { menus: true } } },
        });
        res.json(kitchens);
    } catch (error) {
        sendError(res, error);
    }
};

// POST /kitchens { name, nameEn?, serviceMode?, colorHex? } - code is assigned (KIT-0001, ...).
exports.createKitchen = async (req, res) => {
    const prisma = req.app.get('prisma');
    try {
        const data = kitchenData(req.body || {}, false);
        for (let attempt = 0; attempt < 3; attempt += 1) {
            const codes = (await prisma.kitchen.findMany({ select: { code: true } })).map((k) => k.code);
            try {
                const kitchen = await prisma.kitchen.create({ data: { ...data, code: nextKitchenCode(codes) } });
                return res.status(201).json(kitchen);
            } catch (error) {
                if (error.code !== 'P2002') throw error;
            }
        }
        throw new OrderingError('CODE_CONFLICT', 'Could not assign a kitchen code, try again', 409);
    } catch (error) {
        sendError(res, error);
    }
};

// PATCH /kitchens/:id
exports.updateKitchen = async (req, res) => {
    const prisma = req.app.get('prisma');
    try {
        const exists = await prisma.kitchen.findUnique({ where: { id: req.params.id } });
        if (!exists) throw new OrderingError('KITCHEN_NOT_FOUND', 'Kitchen not found', 404);
        const kitchen = await prisma.kitchen.update({ where: { id: req.params.id }, data: kitchenData(req.body || {}, true) });
        res.json(kitchen);
    } catch (error) {
        sendError(res, error);
    }
};

// PATCH /menus/:id/kitchen { kitchenId | null } - route a menu to a kitchen (null: nothing to cook).
exports.setMenuKitchen = async (req, res) => {
    const prisma = req.app.get('prisma');
    try {
        const kitchenId = req.body ? req.body.kitchenId ?? null : null;
        if (kitchenId !== null) {
            const kitchen = await prisma.kitchen.findUnique({ where: { id: String(kitchenId) } });
            if (!kitchen) throw new OrderingError('KITCHEN_NOT_FOUND', 'Kitchen not found', 404);
        }
        const menu = await prisma.menu.findUnique({ where: { id: req.params.id } });
        if (!menu) throw new OrderingError('MENU_NOT_FOUND', 'Menu not found', 404);
        res.json(await prisma.menu.update({ where: { id: menu.id }, data: { kitchenId }, include: { kitchen: true } }));
    } catch (error) {
        sendError(res, error);
    }
};

// GET /kitchen/items?kitchenId=&printed=true|false - cards for the kitchen display: items being cooked
// (COOKING) and, for waiter kitchens, items waiting for a server (SENDING).
exports.listKitchenItems = async (req, res) => {
    const prisma = req.app.get('prisma');
    try {
        // Items of closed sessions never show: a closed table has nothing left to cook.
        const where = { status: { in: [ITEM_STATUS.COOKING, ITEM_STATUS.SENDING] }, order: { session: { status: { not: 'CLOSED' } } } };
        if (typeof req.query.kitchenId === 'string' && req.query.kitchenId) {
            where.kitchenId = req.query.kitchenId === 'none' ? null : req.query.kitchenId;
        }
        if (req.query.printed === 'true') where.isKitchenPrinted = true;
        if (req.query.printed === 'false') where.isKitchenPrinted = false;
        const items = await prisma.orderItem.findMany({
            where,
            include: {
                menu: true,
                kitchen: true,
                order: { include: { session: { include: { table: { include: { zone: true } } } } } },
            },
            orderBy: { sentToKitchenAt: 'asc' },
        });
        res.json(items);
    } catch (error) {
        sendError(res, error);
    }
};

// PUT /orders/items/printed { orderItemIds } - the kitchen printed the KOT for these items.
exports.markPrinted = async (req, res) => {
    const prisma = req.app.get('prisma');
    try {
        const ids = req.body && req.body.orderItemIds;
        if (!Array.isArray(ids) || ids.length === 0 || ids.length > 200 || ids.some((id) => typeof id !== 'string')) {
            throw new OrderingError('INVALID_ITEM_IDS', 'orderItemIds must be a non-empty list of ids (max 200)');
        }
        const result = await prisma.orderItem.updateMany({ where: { id: { in: ids } }, data: { isKitchenPrinted: true } });
        req.app.get('io').emit('kitchen:printed', { orderItemIds: ids });
        res.json({ updated: result.count });
    } catch (error) {
        sendError(res, error);
    }
};
