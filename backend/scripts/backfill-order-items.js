// One-off, idempotent backfill for order items created before item-level status and price snapshots.
// - item status copied from its order (orders used to carry the only status)
// - unitPrice / price / isBuffetItem filled from the menu and the session's buffet tier
// Run after `prisma db push`:  node scripts/backfill-order-items.js
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const { priceMenu, round2, deriveOrderStatus } = require('../src/services/ordering');
const { ensureDefaults } = require('../src/services/setupDefaults');

const LEGACY_ORDER_STATUSES = ['COOKING', 'SERVED', 'CANCELLED'];

async function main() {
    const prisma = new PrismaClient();
    try {
        const items = await prisma.orderItem.findMany({
            where: { unitPrice: 0, isBuffetItem: false, sentToKitchenAt: null, servedAt: null, cancelledAt: null },
            include: {
                menu: true,
                order: { include: { session: { include: { tier: { include: { menus: { select: { id: true } } } } } } } },
            },
        });

        let updated = 0;
        const touchedOrders = new Set();
        for (const item of items) {
            const session = item.order.session;
            const tierIds = new Set(session.tier ? session.tier.menus.map((m) => m.id) : []);
            const pricing = priceMenu(item.menu, session, tierIds) || { unitPrice: 0, isBuffetItem: true };
            const data = {
                unitPrice: pricing.unitPrice,
                price: round2(pricing.unitPrice * item.quantity),
                isBuffetItem: pricing.isBuffetItem,
            };
            if (item.status === 'PENDING' && LEGACY_ORDER_STATUSES.includes(item.order.status)) {
                data.status = item.order.status;
                if (data.status !== 'CANCELLED') data.sentToKitchenAt = item.order.updatedAt;
                if (data.status === 'SERVED') data.servedAt = item.order.updatedAt;
                if (data.status === 'CANCELLED') data.cancelledAt = item.order.updatedAt;
            }
            await prisma.orderItem.update({ where: { id: item.id }, data });
            touchedOrders.add(item.orderId);
            updated += 1;
        }

        for (const orderId of touchedOrders) {
            const rows = await prisma.orderItem.findMany({ where: { orderId }, select: { status: true } });
            await prisma.order.update({ where: { id: orderId }, data: { status: deriveOrderStatus(rows) } });
        }
        console.log(`Backfilled ${updated} order items across ${touchedOrders.size} orders`);

        // autoSeed stores image URLs with BACKEND_URL, falling back to localhost when it was unset.
        const backendUrl = (process.env.BACKEND_URL || '').replace(/\/$/, '');
        if (backendUrl && backendUrl !== 'http://localhost:3000') {
            const fixed = await prisma.$executeRaw`
                UPDATE "Menu" SET image = ${backendUrl} || substring(image from 22)
                WHERE image LIKE 'http://localhost:3000/%'`;
            console.log(`Rewrote ${fixed} menu image URLs to ${backendUrl}`);
        }
        console.log('Defaults:', JSON.stringify(await ensureDefaults(prisma)));
    } finally {
        await prisma.$disconnect();
    }
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
