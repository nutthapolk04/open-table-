// Data the P1 features need, created once and safe to run on every start:
// - a first kitchen (KIT-0001) that every menu without a kitchen is routed to, so existing menus keep
//   reaching the kitchen display;
// - outside production, a demo supervisor so voids can be tried (code DEMO_SUPERVISOR_CODE, default 2580).
//   Real staff are added with `node scripts/staff.js add --name ... --role SPV --code ...`.
const { hashStaffCode } = require('./ordering');

function demoSupervisorAllowed(env = process.env) {
    if (env.DEMO_SUPERVISOR_CODE) return true;
    if (env.RAILWAY_ENVIRONMENT_NAME) return env.RAILWAY_ENVIRONMENT_NAME !== 'production';
    return env.NODE_ENV !== 'production';
}

async function ensureDefaults(prisma, env = process.env) {
    const result = { kitchen: null, menusRouted: 0, demoSupervisor: false };
    if ((await prisma.kitchen.count()) === 0) {
        const kitchen = await prisma.kitchen.create({ data: { code: 'KIT-0001', name: 'ครัวหลัก', nameEn: 'Main kitchen', serviceMode: 'waiter' } });
        const routed = await prisma.menu.updateMany({ where: { kitchenId: null }, data: { kitchenId: kitchen.id } });
        result.kitchen = kitchen.code;
        result.menusRouted = routed.count;
    }
    if (demoSupervisorAllowed(env) && (await prisma.staff.count()) === 0) {
        await prisma.staff.create({
            data: { name: 'หัวหน้ากะ (demo)', role: 'SPV', codeHash: hashStaffCode(env.DEMO_SUPERVISOR_CODE || '2580') },
        });
        result.demoSupervisor = true;
    }
    return result;
}

module.exports = { ensureDefaults, demoSupervisorAllowed };
