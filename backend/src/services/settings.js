const { DEFAULT_BILL_SETTINGS } = require('./ordering');

const RECEIPT_DEFAULTS = {
    shopName: 'OPEN TABLE',
    branchName: '',
    posId: 'POS-01',
    taxId: '',
    address: '',
    phone: '',
    receiptFooter: 'ขอบคุณที่ใช้บริการ / Thank you',
};
const DEFAULTS = { ...DEFAULT_BILL_SETTINGS, edcEnabled: true, walletEnabled: false, ...RECEIPT_DEFAULTS };

async function loadSettings(prisma) {
    const row = await prisma.setting.findUnique({ where: { id: 'default' } });
    return row || { id: 'default', ...DEFAULTS };
}

module.exports = { DEFAULTS, RECEIPT_DEFAULTS, loadSettings };
