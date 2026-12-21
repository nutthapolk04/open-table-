const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const o = require('../src/services/ordering');

const NOW = new Date('2026-12-21T12:00:00Z');
const tier = { id: 't1', name: 'Standard', price: 299, duration: 90 };
const buffet = { id: 's1', status: 'ACTIVE', tierId: 't1', tier, customerCount: 2, startTime: new Date('2026-12-21T11:30:00Z') };
const alacarte = { id: 's2', status: 'ACTIVE', tierId: null, tier: null, customerCount: 3, startTime: NOW };

const pork = { id: 'm-pork', name: 'Pork', price: null, status: 'AVAILABLE' };
const coke = { id: 'm-coke', name: 'Coke', price: 35, status: 'AVAILABLE' };
const wagyu = { id: 'm-wagyu', name: 'Wagyu', price: 450, status: 'AVAILABLE' };
const soldOut = { id: 'm-out', name: 'Out', price: 50, status: 'SOLD_OUT' };
const menus = [pork, coke, wagyu, soldOut];
const tierMenuIds = new Set(['m-pork']);

function lines(session, items, orderedBy = 'CUSTOMER', now = NOW) {
    return o.buildOrderLines({ session, items, menus, tierMenuIds, orderedBy, now });
}

function expectCode(fn, code) {
    assert.throws(fn, (e) => e instanceof o.OrderingError && e.code === code);
}

describe('sessionMode / remainingMs', () => {
    it('a session with a tier is a buffet, without one is a la carte', () => {
        assert.equal(o.sessionMode(buffet), 'BUFFET');
        assert.equal(o.sessionMode(alacarte), 'A_LA_CARTE');
    });
    it('buffet counts down from the tier duration, a la carte has no limit', () => {
        assert.equal(o.remainingMs(buffet, NOW), 60 * 60000);
        assert.equal(o.remainingMs(buffet, new Date('2026-12-21T14:00:00Z')), 0);
        assert.equal(o.remainingMs(alacarte, NOW), null);
    });
});

describe('buildOrderLines', () => {
    it('buffet: tier menu is free, priced menu is a paid extra', () => {
        const rows = lines(buffet, [{ menuId: 'm-pork', quantity: 2 }, { menuId: 'm-coke', quantity: 3, note: ' no ice ' }]);
        assert.deepEqual(rows[0], { menuId: 'm-pork', quantity: 2, note: null, unitPrice: 0, price: 0, isBuffetItem: true });
        assert.deepEqual(rows[1], { menuId: 'm-coke', quantity: 3, note: 'no ice', unitPrice: 35, price: 105, isBuffetItem: false });
    });
    it('a la carte: priced menus are charged, unpriced buffet-only menus are refused', () => {
        const rows = lines(alacarte, [{ menuId: 'm-wagyu', quantity: 1 }]);
        assert.equal(rows[0].price, 450);
        assert.equal(rows[0].isBuffetItem, false);
        expectCode(() => lines(alacarte, [{ menuId: 'm-pork', quantity: 1 }]), 'MENU_NOT_ORDERABLE');
    });
    it('refuses closed sessions, sold out menus, unknown menus, bad quantities and empty orders', () => {
        expectCode(() => lines({ ...buffet, status: 'CLOSED' }, [{ menuId: 'm-pork', quantity: 1 }]), 'SESSION_CLOSED');
        expectCode(() => lines(buffet, [{ menuId: 'm-out', quantity: 1 }]), 'MENU_SOLD_OUT');
        expectCode(() => lines(buffet, [{ menuId: 'nope', quantity: 1 }]), 'MENU_NOT_FOUND');
        expectCode(() => lines(buffet, [{ menuId: 'm-pork', quantity: 0 }]), 'INVALID_QUANTITY');
        expectCode(() => lines(buffet, [{ menuId: 'm-pork', quantity: 1.5 }]), 'INVALID_QUANTITY');
        expectCode(() => lines(buffet, [{ menuId: 'm-pork', quantity: 51 }]), 'INVALID_QUANTITY');
        expectCode(() => lines(buffet, []), 'EMPTY_ORDER');
    });
    it('customers cannot order after buffet time is over, the cashier still can', () => {
        const late = new Date('2026-12-21T14:00:00Z');
        expectCode(() => lines(buffet, [{ menuId: 'm-coke', quantity: 1 }], 'CUSTOMER', late), 'SESSION_EXPIRED');
        assert.equal(lines(buffet, [{ menuId: 'm-coke', quantity: 1 }], 'CASHIER', late).length, 1);
    });
});

describe('item status', () => {
    it('follows PENDING -> COOKING -> SENDING -> SERVED; served items can only be voided', () => {
        assert.ok(o.canTransition('PENDING', 'COOKING'));
        assert.ok(o.canTransition('COOKING', 'SENDING'));
        assert.ok(o.canTransition('SENDING', 'SERVED'));
        assert.ok(o.canTransition('PENDING', 'CANCELLED'));
        assert.ok(!o.canTransition('SERVED', 'COOKING'));
        assert.ok(o.canTransition('SERVED', 'CANCELLED'));
        assert.ok(!o.canTransition('CANCELLED', 'PENDING'));
        assert.ok(!o.canTransition('COOKING', 'PENDING'));
    });
    it('derives the order status from its items', () => {
        const s = (...st) => o.deriveOrderStatus(st.map((status) => ({ status })));
        assert.equal(s('PENDING', 'PENDING'), 'PENDING');
        assert.equal(s('PENDING', 'COOKING'), 'COOKING');
        assert.equal(s('SENDING', 'SERVED'), 'COOKING');
        assert.equal(s('SERVED', 'CANCELLED'), 'SERVED');
        assert.equal(s('CANCELLED', 'CANCELLED'), 'CANCELLED');
    });
});

const NO_CHARGES = { serviceChargeEnabled: false, vatEnabled: false };

describe('computeBill', () => {
    const item = (menu, quantity, status, unitPrice, isBuffetItem) => ({
        menuId: menu.id, menu, quantity, status, unitPrice, isBuffetItem, price: unitPrice * quantity,
    });
    const orders = [{
        items: [
            item(pork, 4, 'SERVED', 0, true),
            item(coke, 2, 'SERVED', 35, false),
            item(coke, 1, 'COOKING', 35, false),
            item(wagyu, 1, 'CANCELLED', 450, false),
            item(coke, 5, 'PENDING', 35, false),
        ],
    }];

    it('buffet: guests x tier price + paid extras; cancelled and pending items are not billed', () => {
        const bill = o.computeBill({ session: buffet, orders, options: { settings: NO_CHARGES } });
        assert.equal(bill.buffetCharge, 598);
        assert.equal(bill.itemsSubtotal, 105);
        assert.equal(bill.total, 703);
        assert.equal(bill.pendingCount, 5);
        assert.deepEqual(bill.items.map((l) => [l.name, l.quantity, l.total]), [['Pork', 4, 0], ['Coke', 3, 105]]);
    });
    it('UPOS order: discount first, service charge on the discounted amount, then VAT on both', () => {
        const bill = o.computeBill({ session: buffet, orders, options: { discount: 20 } });
        assert.equal(bill.subtotal, 703);
        assert.equal(bill.discount, 20);
        assert.equal(bill.serviceCharge, 68.3); // (703 - 20) * 10%
        assert.equal(bill.vat, 52.59); // (683 + 68.3) * 7% = 52.591
        assert.equal(bill.total, 803.89);
        assert.equal(bill.serviceChargeRate, 10);
        assert.equal(bill.vatRate, 7);
    });
    it('discount as a percent, rates from branch settings', () => {
        const bill = o.computeBill({ session: alacarte, orders: [{ items: [item(wagyu, 2, 'SERVED', 450, false)] }], options: { discountRate: 10, settings: { serviceChargeEnabled: false, vatRate: 7 } } });
        assert.equal(bill.discount, 90);
        assert.equal(bill.discountRate, 10);
        assert.equal(bill.serviceCharge, 0);
        assert.equal(bill.vat, 56.7);
        assert.equal(bill.total, 866.7);
    });
    it('combined bill adds up every table: buffet per table, lines merged, charges once on the total', () => {
        const other = { ...alacarte, id: 's2', table: { number: 'B2' } };
        const bill = o.computeGroupBill([
            { session: { ...buffet, table: { number: 'A1' } }, orders },
            { session: other, orders: [{ items: [item(coke, 2, 'SERVED', 35, false), item(wagyu, 1, 'PENDING', 450, false)] }] },
        ], { settings: NO_CHARGES });
        assert.equal(bill.buffetCharge, 598);
        assert.equal(bill.itemsSubtotal, 175);
        assert.equal(bill.total, 773);
        assert.equal(bill.pendingCount, 6);
        assert.deepEqual(bill.tables.map((t) => t.number), ['A1', 'B2']);
        assert.equal(bill.items.find((l) => l.name === 'Coke').quantity, 5);
    });
    it('a la carte has no buffet charge', () => {
        const bill = o.computeBill({ session: alacarte, orders: [{ items: [item(wagyu, 2, 'SERVED', 450, false)] }], options: { settings: NO_CHARGES } });
        assert.equal(bill.buffetCharge, 0);
        assert.equal(bill.total, 900);
        assert.equal(bill.tier, null);
    });
    it('caps the discount at the amount due', () => {
        const bill = o.computeBill({ session: alacarte, orders: [{ items: [item(coke, 1, 'SERVED', 35, false)] }], options: { discount: 999, settings: NO_CHARGES } });
        assert.equal(bill.discount, 35);
        assert.equal(bill.total, 0);
    });
});

describe('kitchen routing', () => {
    it('items with a kitchen are cooked, items without one are handed over at once', () => {
        assert.equal(o.itemsStatusAfterSend('k1'), 'COOKING');
        assert.equal(o.itemsStatusAfterSend(null), 'SERVED');
    });
    it('kitchen done follows the service mode', () => {
        assert.equal(o.kitchenDoneStatus({ serviceMode: 'waiter' }), 'SENDING');
        assert.equal(o.kitchenDoneStatus({ serviceMode: 'direct' }), 'SERVED');
        assert.equal(o.kitchenDoneStatus(null), 'SENDING');
    });
    it('kitchen codes run KIT-0001, KIT-0002, ...', () => {
        assert.equal(o.nextKitchenCode([]), 'KIT-0001');
        assert.equal(o.nextKitchenCode(['KIT-0001', 'KIT-0009']), 'KIT-0010');
    });
});

describe('staff codes', () => {
    it('accepts 4-12 letters or digits and hashes them', () => {
        assert.ok(o.isValidStaffCode('2580'));
        assert.ok(!o.isValidStaffCode('12'));
        assert.ok(!o.isValidStaffCode('12 34'));
        assert.notEqual(o.hashStaffCode('2580'), '2580');
        assert.equal(o.hashStaffCode('2580'), o.hashStaffCode('2580'));
    });
    it('payment kinds match UPOS', () => {
        assert.deepEqual([...o.PAYMENT_KINDS], ['qr', 'cash', 'wallet', 'edc']);
    });
});

describe('demo supervisor', () => {
    const { demoSupervisorAllowed } = require('../src/services/setupDefaults');
    it('is created locally and on preview, never on production unless a code is given', () => {
        assert.equal(demoSupervisorAllowed({}), true);
        assert.equal(demoSupervisorAllowed({ RAILWAY_ENVIRONMENT_NAME: 'preview' }), true);
        assert.equal(demoSupervisorAllowed({ RAILWAY_ENVIRONMENT_NAME: 'production' }), false);
        assert.equal(demoSupervisorAllowed({ NODE_ENV: 'production' }), false);
        assert.equal(demoSupervisorAllowed({ NODE_ENV: 'production', DEMO_SUPERVISOR_CODE: '1111' }), true);
    });
});

describe('makeBillNo', () => {
    it('is BILL + date + running number', () => {
        assert.equal(o.makeBillNo(new Date(2026, 11, 21), 7), 'BILL202612210007');
    });
});

describe('table device join', () => {
    const opened = new Date('2026-12-21T12:00:00Z');
    const session = { id: 's1', startTime: opened };
    const at = (min) => new Date(opened.getTime() + min * 60000);

    it('trusts phones that join within the grace period', () => {
        assert.equal(o.initialDeviceStatus(session, at(0), 15), 'APPROVED');
        assert.equal(o.initialDeviceStatus(session, at(15), 15), 'APPROVED');
    });

    it('makes later phones wait for the cashier (e.g. an old link opened in the evening)', () => {
        assert.equal(o.initialDeviceStatus(session, at(16), 15), 'PENDING');
        assert.equal(o.initialDeviceStatus(session, at(6 * 60), 15), 'PENDING');
    });

    it('a grace period of 0 means every phone needs approval', () => {
        assert.equal(o.initialDeviceStatus(session, at(0.5), 0), 'PENDING');
    });

    it('always lets the public demo table in', () => {
        assert.equal(o.initialDeviceStatus({ id: 'demo', startTime: opened }, at(600), 15), 'APPROVED');
    });

    it('reads the grace period from env with a safe default', () => {
        assert.equal(o.joinGraceMinutes(undefined), 15);
        assert.equal(o.joinGraceMinutes('abc'), 15);
        assert.equal(o.joinGraceMinutes('-1'), 15);
        assert.equal(o.joinGraceMinutes('5'), 5);
    });

    it('accepts only reasonable device ids', () => {
        assert.ok(o.isValidDeviceId('3f2c9a10-1b2c-4d5e-8f90-123456789abc'));
        assert.ok(!o.isValidDeviceId('short'));
        assert.ok(!o.isValidDeviceId('has space in it'));
        assert.ok(!o.isValidDeviceId(42));
    });
});
