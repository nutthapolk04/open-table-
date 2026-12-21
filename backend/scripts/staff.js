// Manage staff who can authorize voids.
//   node scripts/staff.js add --name "Somchai" --role SPV --code 4821
//   node scripts/staff.js list
//   node scripts/staff.js disable --name "Somchai"
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const { hashStaffCode, isValidStaffCode } = require('../src/services/ordering');

function arg(name) {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
    const prisma = new PrismaClient();
    const cmd = process.argv[2];
    try {
        if (cmd === 'add') {
            const name = arg('name');
            const role = (arg('role') || 'SPV').toUpperCase();
            const code = arg('code');
            if (!name || !['SPV', 'ADM', 'CSH'].includes(role) || !isValidStaffCode(code || '')) {
                throw new Error('Usage: add --name <name> --role SPV|ADM|CSH --code <4-12 letters or digits>');
            }
            await prisma.staff.create({ data: { name, role, codeHash: hashStaffCode(code) } });
            console.log(`Added ${role} ${name}`);
        } else if (cmd === 'disable') {
            const r = await prisma.staff.updateMany({ where: { name: arg('name') }, data: { active: false } });
            console.log(`Disabled ${r.count}`);
        } else {
            const staff = await prisma.staff.findMany({ select: { name: true, role: true, active: true }, orderBy: { name: 'asc' } });
            console.table(staff);
        }
    } finally {
        await prisma.$disconnect();
    }
}

main().catch((e) => {
    console.error(e.message);
    process.exit(1);
});
