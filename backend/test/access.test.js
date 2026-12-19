// Rules 15–18 and upload validation.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const h = require('./helpers');
const { assertSafeConfig } = require('../src/config');
const { isPrivateLan } = require('../src/printer');
const { PDFDocument, PDFName } = require('pdf-lib');

let server;
before(async () => { server = await h.start(); });
after(() => server.close());

test('rule 16: without the token, tracking shows only status, queue and times', async () => {
  const { orderId, h: hd } = await h.paidOrder();
  assert.match(orderId, /^JIK-[0-9A-F]{20}$/);
  const anon = await h.api('GET', `/orders/${orderId}`);
  assert.equal(anon.status, 200);
  for (const k of ['filename', 'quote', 'amountPaid', 'settings', 'pageCount']) assert.equal(k in anon.data, false, k);
  assert.ok('ordersAhead' in anon.data && 'createdAt' in anon.data);
  const mine = await h.api('GET', `/orders/${orderId}`, { headers: hd });
  assert.equal(mine.data.filename, 'notes.pdf');
  assert.equal(mine.data.amountPaid, 3);
  assert.equal((await h.api('GET', '/orders/JIK-NOPE')).status, 404);
  // The token is never stored in plain text.
  assert.equal(JSON.stringify(h.store.get()).includes(hd['x-tracking-token']), false);
});

test('rule 15: tracking is generous for a shared college IP', async () => {
  const { orderId } = await h.paidOrder();
  const results = await Promise.all(Array.from({ length: 120 }, () => h.api('GET', `/orders/${orderId}`)));
  assert.ok(results.every((r) => r.status === 200));
});

test('rule 17: printer targets must be private LAN addresses on printer ports', async () => {
  const owner = await h.ownerHeaders();
  for (const ip of ['10.0.0.5', '172.16.0.1', '172.31.255.1', '192.168.1.9']) assert.equal(isPrivateLan(ip), true, ip);
  for (const ip of ['8.8.8.8', '127.0.0.1', '172.32.0.1', '169.254.169.254', 'printer.local', '::1', '']) assert.equal(isPrivateLan(ip), false, ip);
  assert.equal((await h.api('POST', '/employee/printer/ping-wifi', { headers: owner, body: { ip: '8.8.8.8', port: 9100 } })).status, 400);
  assert.equal((await h.api('POST', '/employee/printer/ping-wifi', { headers: owner, body: { ip: '192.168.1.9', port: 22 } })).status, 400);
  assert.equal((await h.api('PUT', '/employee/printer/settings', { headers: owner, body: { mode: 'WIFI', ip: '169.254.169.254', port: 9100 } })).status, 400);
  assert.equal((await h.api('PUT', '/employee/printer/settings', { headers: owner, body: { mode: 'WIFI', ip: '192.168.0.20', port: 631, autoPrint: true } })).status, 200);
  const s = await h.api('GET', '/employee/printer/settings', { headers: owner });
  assert.deepEqual([s.data.mode, s.data.ip, s.data.port, s.data.autoPrint], ['WIFI', '192.168.0.20', 631, true]);
  // Settings survive a restart: they are in the store file.
  assert.equal(JSON.parse(fs.readFileSync(`${process.env.DATA_DIR}/store.json`, 'utf8')).printerSettings.ip, '192.168.0.20');
});

test('rule 18: refuses to start in production with missing or placeholder secrets', () => {
  const good = { production: true, sandbox: false, jwtSecret: 'a'.repeat(40), agentKey: 'b'.repeat(40), ownerPassword: 'c'.repeat(20) };
  assert.doesNotThrow(() => assertSafeConfig(good));
  assert.throws(() => assertSafeConfig({ ...good, jwtSecret: undefined }), /JWT_SECRET/);
  assert.throws(() => assertSafeConfig({ ...good, agentKey: 'change-me-agent-key' }), /AGENT_API_KEY/);
  assert.throws(() => assertSafeConfig({ ...good, ownerPassword: '' }), /SEED_OWNER_PASSWORD/);
});

test('rule 18: passwords are bcrypt hashes; owner and admin routes need a valid login', async () => {
  const user = h.store.get().users[0];
  assert.match(user.passwordHash, /^\$2[aby]\$12\$/);
  assert.equal(JSON.stringify(h.store.get()).includes('test-owner-password'), false);
  assert.equal((await h.api('GET', '/employee/orders')).status, 401);
  assert.equal((await h.api('GET', '/employee/orders', { headers: { authorization: 'Bearer forged' } })).status, 401);
  const owner = await h.ownerHeaders();
  const p = await h.api('PUT', '/admin/pricing', { headers: owner, body: { rates: { BW_SINGLE: 2, BW_DOUBLE: 1.5, COLOR_SINGLE: 6, COLOR_DOUBLE: 5 } } });
  assert.equal(p.data.rates.BW_SINGLE, 2);
  assert.equal((await h.api('GET', '/pricing')).data.rates.BW_DOUBLE, 1.5);
  assert.equal((await h.api('PUT', '/admin/pricing', { headers: owner, body: { rates: { BW_SINGLE: -1 } } })).status, 400);
});

async function encryptedPdf() {
  const doc = await PDFDocument.create();
  doc.addPage();
  doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({ Filter: PDFName.of('Standard'), V: 2, R: 3 }));
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

test('upload rejects wrong type, corrupt, password-protected and oversized files with clear messages', async () => {
  const cases = [
    [Buffer.from('just some text'), 415, /not a PDF/],
    [Buffer.from('%PDF-1.7\n this is not really a pdf at all'), 422, /damaged|no pages/],
    [await encryptedPdf(), 422, /password-protected/],
    [Buffer.alloc(25 * 1024 * 1024 + 1, 0x20), 413, /larger than 25 MB/],
  ];
  for (const [buf, status, msg] of cases) {
    const r = await h.uploadBuffer(buf);
    assert.equal(r.status, status, String(msg));
    assert.match(r.data.error, msg);
  }
  assert.equal((await h.uploadBuffer(await h.makePdf(4))).data.pageCount, 4);
});

test('rule 15: login is rate limited strictly', async () => {
  const tries = [];
  for (let i = 0; i < 12; i++) tries.push((await h.api('POST', '/employee/login', { body: { email: 'x@y.z', password: 'nope' } })).status);
  assert.ok(tries.includes(401));
  assert.equal(tries.at(-1), 429);
});
