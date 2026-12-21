const { DEFAULT_BILL_SETTINGS } = require('./ordering');

const DEFAULTS = { ...DEFAULT_BILL_SETTINGS, edcEnabled: true, walletEnabled: false };

async function loadSettings(prisma) {
    const row = await prisma.setting.findUnique({ where: { id: 'default' } });
    return row || { id: 'default', ...DEFAULTS };
}

module.exports = { DEFAULTS, loadSettings };
