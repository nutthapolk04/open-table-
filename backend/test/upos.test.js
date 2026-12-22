const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createClient, UposError, uposEnabled, parseRetryAfter } = require('../src/services/upos/client');
const m = require('../src/services/upos/mappers');
const { createAdapter } = require('../src/services/upos');
const { CONTRACTS } = require('../src/services/upos/contracts');

const ENV = { UPOS_GATEWAY_URL: 'http://upos.test:9300', UPOS_TOKEN: 'test-token-not-real' };
const json = (body, status = 200, headers = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

// Fake fetch: records calls, replies from a queue / function.
function fakeFetch(reply) {
    const calls = [];
    const f = async (url, init) => { calls.push({ url, init }); const r = typeof reply === 'function' ? reply(url, init, calls.length) : reply; return r instanceof Response ? r.clone() : r; };
    f.calls = calls;
    return f;
}
const clientWith = (reply, extra = {}) => { const f = fakeFetch(reply); return { f, c: createClient({ fetch: f, env: ENV, ...extra }) }; };

// Fixtures typed from docs (notes C, D, F).
const zonesFixture = { data: [{ id: 'z1', name: 'Garden', isActive: true, tables: [
    { id: 't1', number: 'A1', seats: 4, availability: 'AVAILABLE', condition: 'CLEAN', customers: 0, qrCode: 'uuid-1', zoneId: 'z1' },
    { id: 't2', name: 'A2', seats: 2, availability: 'OCCUPIED', condition: 'DIRTY', customers: 2, qrCode: 'uuid-2', zone: { name: 'Garden' }, startTime: '2026-12-21T10:00:00Z' },
    { id: 't3', number: 'A3', availability: 'AVAILABLE', condition: 'DIRTY', qrCode: 'uuid-3' },
] }] };
const menuFixture = { data: { branchId: 'b1',
    panels: [{ id: 'pn1', code: 'P1', name: 'หมู', nameEn: 'Pork', imageUrl: '/uploads/p.png', productIds: ['p1', 'p2'] }],
    products: [
        { id: 'p1', categoryId: 'c1', kitchenId: 'k1', code: 'PK', name: 'หมูสไลซ์', nameEn: 'Sliced pork', price: '120.50', imageUrl: '/uploads/pk.png', soldOut: false, attributes: [{ name: 'x' }] },
        { id: 'p2', categoryId: 'c1', name: 'โค้ก', price: { $numberDecimal: '35' }, status: 'inactive' },
        { _id: { $oid: 'abc' }, name: 'ไม่มีราคา', surprise: { deep: true } },
    ] } };

describe('uposEnabled', () => {
    it('is on only when both env vars are set', () => {
        assert.equal(uposEnabled(ENV), true);
        assert.equal(uposEnabled({ UPOS_GATEWAY_URL: 'x' }), false);
        assert.equal(uposEnabled({ UPOS_TOKEN: 'x' }), false);
        assert.equal(uposEnabled({}), false);
    });
    it('client refuses to call when disabled and never hits fetch', async () => {
        const f = fakeFetch(json({ data: 1 }));
        const c = createClient({ fetch: f, env: {} });
        await assert.rejects(() => c.get('/x'), (e) => e instanceof UposError && e.code === 'UPOS_NOT_CONFIGURED');
        assert.equal(f.calls.length, 0);
    });
});

describe('client envelope + request shape', () => {
    it('unwraps {data} and sends bearer, request id, query', async () => {
        const { f, c } = clientWith(json({ data: [1, 2] }));
        assert.deepEqual(await c.get('/order/zones/', { branchId: 'b1', skip: undefined }), [1, 2]);
        const { url, init } = f.calls[0];
        assert.equal(url, 'http://upos.test:9300/api/v1/order/zones/?branchId=b1');
        assert.equal(init.method, 'GET');
        assert.equal(init.headers.Authorization, 'Bearer test-token-not-real');
        assert.match(init.headers['X-Request-Id'], /^[0-9a-f-]{36}$/);
        assert.equal(init.body, undefined);
    });
    it('does not double the /api/v1 prefix', async () => {
        const f = fakeFetch(json({ data: 1 }));
        await createClient({ fetch: f, env: { ...ENV, UPOS_GATEWAY_URL: 'http://h/api/v1/' } }).get('/a');
        assert.equal(f.calls[0].url, 'http://h/api/v1/a');
    });
    it('getPage keeps total/page/limit', async () => {
        const { c } = clientWith(json({ data: [1], total: 9, page: 2, limit: 1 }));
        assert.deepEqual(await c.getPage('/p'), { data: [1], total: 9, page: 2, limit: 1 });
    });
    it('returns raw body when there is no envelope', async () => {
        const { c } = clientWith(json({ valid: true }));
        assert.deepEqual(await c.get('/p'), { valid: true });
    });
});

describe('client error mapping', () => {
    const fail = (status, body, headers) => clientWith(json(body, status, headers)).c.get('/x').then(() => null, (e) => e);
    it('maps 401 and 403 with envelope fields', async () => {
        const e = await fail(401, { error: { code: 'UNAUTHORIZED', message: 'expired', details: { a: 1 }, traceId: 'tr-1' } });
        assert.ok(e instanceof UposError);
        assert.deepEqual([e.status, e.code, e.message, e.traceId, e.details], [401, 'UNAUTHORIZED', 'expired', 'tr-1', { a: 1 }]);
        const f = await fail(403, { error: { code: 'FORBIDDEN', message: 'no' } });
        assert.deepEqual([f.status, f.code], [403, 'FORBIDDEN']);
    });
    it('maps 429 with Retry-After seconds', async () => {
        const e = await fail(429, { error: { code: 'TOO_MANY_REQUESTS', message: 'slow' } }, { 'retry-after': '17' });
        assert.deepEqual([e.status, e.code, e.retryAfter], [429, 'TOO_MANY_REQUESTS', 17]);
    });
    it('maps 5xx, also without a JSON error body', async () => {
        const e = await clientWith(new Response('<html>bad gateway</html>', { status: 502 })).c.get('/x').catch((x) => x);
        assert.deepEqual([e.status, e.code], [502, 'UPSTREAM_UNAVAILABLE']);
        const g = await fail(500, {});
        assert.equal(g.code, 'INTERNAL_ERROR');
        assert.ok(g.traceId, 'falls back to our own request id');
    });
    it('maps timeout and network failure to status 0', async () => {
        const slow = (url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('x'), { name: 'AbortError' }))));
        const t = await clientWith(slow, { timeoutMs: 15 }).c.get('/x').catch((x) => x);
        assert.deepEqual([t.status, t.code], [0, 'UPOS_TIMEOUT']);
        const n = await clientWith(() => { throw new TypeError('fetch failed'); }).c.get('/x').catch((x) => x);
        assert.deepEqual([n.status, n.code], [0, 'UPOS_UNREACHABLE']);
    });
    it('never leaks the token in error text', async () => {
        const e = await clientWith(() => { throw new Error('boom Bearer test-token-not-real'); }).c.get('/x').catch((x) => x);
        assert.ok(!JSON.stringify({ m: e.message, c: e.code }).includes('test-token-not-real'));
    });
    it('parseRetryAfter handles seconds, dates, junk', () => {
        assert.equal(parseRetryAfter('5'), 5);
        assert.equal(parseRetryAfter('Wed, 21 Oct 2026 07:28:10 GMT', Date.parse('Wed, 21 Oct 2026 07:28:00 GMT')), 10);
        assert.equal(parseRetryAfter('soon'), null);
        assert.equal(parseRetryAfter(null), null);
    });
});

describe('mappers', () => {
    it('table status = availability x condition', () => {
        assert.equal(m.mapTableStatus('AVAILABLE', 'CLEAN'), 'FREE');
        assert.equal(m.mapTableStatus('AVAILABLE', 'DIRTY'), 'CLEANING');
        assert.equal(m.mapTableStatus('OCCUPIED', 'DIRTY'), 'OCCUPIED');
        assert.equal(m.mapTableStatus('occupied', 'clean'), 'OCCUPIED');
        assert.equal(m.mapTableStatus(undefined, undefined), 'FREE');
    });
    it('mapZone/mapTable keep qrCode, accept number or name, tolerate odd fields', () => {
        const [z] = zonesFixture.data.map(m.mapZone);
        assert.equal(z.tables.length, 3);
        assert.deepEqual([z.tables[0].number, z.tables[0].status, z.tables[0].qrCode], ['A1', 'FREE', 'uuid-1']);
        assert.deepEqual([z.tables[1].number, z.tables[1].status, z.tables[1].zoneName, z.tables[1].zoneId], ['A2', 'OCCUPIED', 'Garden', 'z1']);
        assert.deepEqual([z.tables[2].status, z.tables[2].seats, z.tables[2].customers], ['CLEANING', 0, 0]);
        assert.equal(m.mapZone({ status: 'INA' }).isActive, false);
        assert.equal(m.mapZone({ tables: 'nope' }).tables.length, 0);
        assert.equal(m.mapZone(null), null);
        assert.equal(m.mapTable({ id: 5, number: 7, qrCode: '' }).qrCode, null);
    });
    it('mapMenuItem: names, price, kitchen, sold out, image base', () => {
        const [a, b, c] = menuFixture.data.products.map((p) => m.mapMenuItem(p));
        assert.deepEqual([a.name, a.nameTh, a.price, a.kitchenId, a.status], ['Sliced pork', 'หมูสไลซ์', 120.5, 'k1', 'AVAILABLE']);
        assert.equal(b.price, 35);
        assert.equal(b.status, 'SOLD_OUT');
        assert.equal(b.name, 'โค้ก', 'falls back to Thai name when nameEn missing');
        assert.deepEqual([c.id, c.price, c.kitchenId, c.categoryId], ['abc', null, null, null]);
        assert.equal(m.mapMenuItem({ id: 1, imageUrl: '/uploads/x.png' }, { imageBase: 'http://cdn/' }).image, 'http://cdn/uploads/x.png');
        assert.equal(m.mapMenuItem({ id: 1, soldOut: true }).status, 'SOLD_OUT');
    });
    it('mapMenu derives categories and panels, survives garbage', () => {
        const menu = m.mapMenu(menuFixture.data);
        assert.equal(menu.items.length, 3);
        assert.deepEqual(menu.categories, [{ id: 'c1', name: null }]);
        assert.deepEqual(menu.panels[0].productIds, ['p1', 'p2']);
        assert.deepEqual(m.mapMenu(null), { branchId: null, categories: [], items: [], panels: [] });
    });
    it('mapKitchen: mode, colour, no secret leak, defaults', () => {
        const k = m.mapKitchen({ id: 'k1', code: 'KIT-0001', name: 'ครัว', nameEn: 'Hot', serviceMode: 'direct', colorHex: '#f00', channelKey: 'SECRET', status: 'inactive' });
        assert.deepEqual([k.code, k.serviceMode, k.colorHex, k.status], ['KIT-0001', 'direct', '#f00', 'inactive']);
        assert.ok(!('channelKey' in k));
        assert.deepEqual([m.mapKitchen({ _id: 'x' }).serviceMode, m.mapKitchen({ _id: 'x' }).status], ['waiter', 'active']);
    });
    it('mapBranchSettings: percent passthrough, partial, fraction option', () => {
        assert.deepEqual(m.mapBranchSettings({ vatEnabled: true, vatRate: 7, serviceChargeEnabled: false, serviceChargeRate: '10', acceptsBenefit: true }),
            { vatEnabled: true, vatRate: 7, serviceChargeEnabled: false, serviceChargeRate: 10 });
        assert.deepEqual(m.mapBranchSettings({ vatRate: 'abc' }), {}, 'unknown fields omitted so our defaults stay');
        assert.equal(m.mapBranchSettings({ vatRate: 0.07 }, { rateUnit: 'fraction' }).vatRate, 7);
        assert.deepEqual(m.mapBranchSettings(null), {});
    });
    it('mapPaymentOptions: edc/wallet toggles in several shapes', () => {
        assert.deepEqual(m.mapPaymentOptions({ paymentMethods: { EDC: true, CASH: true } }), { edcEnabled: true, walletEnabled: false });
        assert.deepEqual(m.mapPaymentOptions({ paymentMethods: { EDC: { enabled: false }, WALLET: true } }), { edcEnabled: false, walletEnabled: true });
        assert.equal(m.mapPaymentOptions({ fundingChannels: ['CARD', 'WALLET_TOPUP'] }).walletEnabled, true);
        assert.deepEqual(m.mapPaymentOptions(undefined), { edcEnabled: false, walletEnabled: false });
    });
});

describe('adapter facade + cache', () => {
    const adapterWith = (reply, opts = {}) => { const f = fakeFetch(reply); return { f, a: createAdapter({ client: createClient({ fetch: f, env: ENV }), env: ENV, ...opts }) }; };

    it('listZones/listTables share one cached zones call', async () => {
        const { f, a } = adapterWith(json(zonesFixture));
        assert.equal((await a.listZones('b1')).length, 1);
        assert.equal((await a.listTables('b1')).length, 3);
        assert.equal(f.calls.length, 1, 'cache hit');
        await a.listTables('b1', { fresh: true });
        assert.equal(f.calls.length, 2, 'bypass');
        await a.listTables('b2');
        assert.equal(f.calls.length, 3, 'different branch is a miss');
    });
    it('cache expires after ttl and can be disabled', async () => {
        let t = 1000;
        const { f, a } = adapterWith(() => json(zonesFixture), { ttlMs: 30000, now: () => t });
        await a.listZones('b1'); t += 29999; await a.listZones('b1');
        assert.equal(f.calls.length, 1);
        t += 2; await a.listZones('b1');
        assert.equal(f.calls.length, 2);
        const off = adapterWith(() => json(zonesFixture), { ttlMs: 0 });
        await off.a.listZones('b1'); await off.a.listZones('b1');
        assert.equal(off.f.calls.length, 2);
    });
    it('does not cache failures', async () => {
        const { f, a } = adapterWith((u, i, n) => (n === 1 ? json({ error: { code: 'INTERNAL_ERROR', message: 'x' } }, 500) : json(zonesFixture)));
        await assert.rejects(() => a.listZones('b1'), (e) => e.status === 500);
        assert.equal((await a.listZones('b1')).length, 1);
        assert.equal(f.calls.length, 2);
    });
    it('menu, kitchens, settings, payment options hit contract paths and map', async () => {
        const routes = {
            '/api/v1/center/ordering/branches/b1/menu': menuFixture,
            '/api/v1/center/kitchen/list': { data: [{ id: 'k1', code: 'KIT-0001', name: 'K' }], total: 1, page: 1, limit: 50 },
            '/api/v1/center/branch/b1/settings': { data: { vatEnabled: true, vatRate: 7 } },
            '/api/v1/center/upos/u1/payment-options': { data: { paymentMethods: { EDC: true } } },
        };
        const { f, a } = adapterWith((url) => json(routes[new URL(url).pathname] ?? {}, routes[new URL(url).pathname] ? 200 : 404));
        assert.equal((await a.getMenu('b1')).items[0].name, 'Sliced pork');
        assert.equal((await a.listKitchens('b1'))[0].code, 'KIT-0001');
        assert.equal((await a.getBranchSettings('b1')).vatRate, 7);
        assert.equal((await a.getPaymentOptions('u1')).edcEnabled, true);
        assert.ok(f.calls.every((c) => c.init.method === 'GET'));
        assert.equal(CONTRACTS.menu.verified, false);
    });
    it('requires ids', async () => {
        const { a } = adapterWith(json({}));
        await assert.rejects(() => a.getMenu(''), (e) => e.code === 'VALIDATION_ERROR');
    });
});

describe('verifySupervisor', () => {
    const adapterWith = (reply) => { const f = fakeFetch(reply); return { f, a: createAdapter({ client: createClient({ fetch: f, env: ENV }), env: ENV }) }; };
    it('valid / invalid, POST body, never cached', async () => {
        const { f, a } = adapterWith((u, i, n) => json({ data: { valid: n === 1 } }));
        assert.equal(await a.verifySupervisor('1234'), true);
        assert.equal(await a.verifySupervisor('1234'), false, 'second call is a fresh request');
        assert.equal(f.calls.length, 2);
        assert.equal(f.calls[0].init.method, 'POST');
        assert.deepEqual(JSON.parse(f.calls[0].init.body), { code: '1234' });
        assert.ok(!f.calls[0].url.includes('1234'));
    });
    it('empty code is false without a request', async () => {
        const { f, a } = adapterWith(json({ data: { valid: true } }));
        assert.equal(await a.verifySupervisor(''), false);
        assert.equal(f.calls.length, 0);
    });
    it('propagates 429 retryAfter and 401', async () => {
        const e = await adapterWith(json({ error: { code: 'TOO_MANY_REQUESTS', message: 'x' } }, 429, { 'retry-after': '30' })).a.verifySupervisor('1').catch((x) => x);
        assert.deepEqual([e.status, e.retryAfter], [429, 30]);
        const u = await adapterWith(json({ error: { code: 'UNAUTHORIZED', message: 'x' } }, 401)).a.verifySupervisor('1').catch((x) => x);
        assert.equal(u.status, 401);
    });
});
