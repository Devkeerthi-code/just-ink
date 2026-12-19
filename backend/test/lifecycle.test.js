// Burn after print, expiry and cleanup (rules 12, 13 and the document lifecycle).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const h = require('./helpers');
const vault = require('../src/vault');
const printer = require('../src/printer');
const { runCleanup, HOUR } = require('../src/orders');

let server;
let owner;
before(async () => {
  server = await h.start();
  owner = await h.ownerHeaders();
  printer.sendRaw = async () => 1;
  await h.api('PUT', '/employee/printer/settings', { headers: owner, body: { mode: 'WIFI', ip: '192.168.1.50', port: 9100, autoPrint: false } });
});
after(() => server.close());

const docOf = (orderId) => h.store.get().documents[h.store.get().orders[orderId].documentId];

test('upload is encrypted at rest with its own key', async () => {
  const pdf = await h.makePdf(2);
  const up = await h.uploadBuffer(pdf);
  const doc = docOf(up.data.orderId);
  assert.equal(doc.status, 'TEMPORARILY_STORED');
  const onDisk = fs.readFileSync(vault.vaultPath(doc.id));
  assert.ok(!onDisk.includes(Buffer.from('%PDF-')));
  assert.equal(Buffer.from(doc.key, 'base64').length, 32);
  assert.equal(Buffer.from(doc.iv, 'base64').length, 12);
  assert.deepEqual(await vault.decrypt(doc.id, doc), pdf);
});

test('confirm printed burns: key nulled, file gone, name redacted', async () => {
  const { orderId, h: hd } = await h.paidOrder();
  assert.equal(docOf(orderId).status, 'READY_FOR_PRINTING');
  await h.api('POST', `/employee/orders/${orderId}/wifi-print`, { headers: owner });
  assert.equal(docOf(orderId).status, 'PRINTING');
  const r = await h.api('POST', `/employee/orders/${orderId}/complete`, { headers: owner });
  assert.equal(r.data.burned, true);
  const doc = docOf(orderId);
  assert.equal(doc.status, 'BURN_AFTER_PRINT_COMPLETED');
  assert.deepEqual([doc.key, doc.iv, doc.authTag], [null, null, null]);
  assert.equal(doc.filename, '[REDACTED_AFTER_PRINT]');
  assert.equal(fs.existsSync(vault.vaultPath(doc.id)), false);
  const t = await h.api('GET', `/orders/${orderId}`, { headers: hd });
  assert.equal(t.data.status, 'COMPLETED');
  assert.ok(t.data.burnedAt);
  assert.equal((await h.api('GET', `/employee/orders/${orderId}/document`, { headers: owner })).status, 410);
});

test('cleanup burns an expired unpaid order', async () => {
  const up = await h.uploadBuffer(await h.makePdf(1));
  const id = docOf(up.data.orderId).id;
  await runCleanup(Date.now() + 29 * 60_000);
  assert.equal(h.store.get().orders[up.data.orderId].status, 'AWAITING_PAYMENT');
  await runCleanup(Date.now() + 31 * 60_000);
  assert.equal(h.store.get().orders[up.data.orderId].status, 'EXPIRED');
  assert.equal(docOf(up.data.orderId).status, 'EXPIRED');
  assert.equal(docOf(up.data.orderId).key, null);
  assert.equal(fs.existsSync(vault.vaultPath(id)), false);
});

test('rule 12: expired paid orders leave the queue, cannot be claimed and say refund at counter', async () => {
  const { orderId } = await h.paidOrder();
  await h.store.update((d) => { d.orders[orderId].expiresAt = new Date(Date.now() - 1000).toISOString(); });
  // Even before cleanup runs, nobody can claim it.
  assert.equal((await h.api('POST', `/employee/orders/${orderId}/start-print`, { headers: owner })).status, 409);
  await runCleanup();
  const t = await h.api('GET', `/orders/${orderId}`);
  assert.equal(t.data.status, 'EXPIRED');
  assert.equal(t.data.expiredAfterPayment, true);
  assert.equal(t.data.ordersAhead, 0);
  assert.equal((await h.api('POST', '/agent/claim-next', { headers: h.AGENT })).data.job, null);
});

test('rule 13: PRINTING past expiry is flagged Needs confirmation, then burned 24 hours later', async () => {
  const { orderId } = await h.paidOrder();
  await h.api('POST', `/employee/orders/${orderId}/wifi-print`, { headers: owner });
  const expiry = Date.parse(h.store.get().orders[orderId].expiresAt);
  await runCleanup(expiry + 1000);
  const list = await h.api('GET', '/employee/orders', { headers: owner });
  const row = list.data.orders.find((o) => o.orderId === orderId);
  assert.equal(row.status, 'PRINTING');
  assert.equal(row.needsConfirmation, true);
  assert.ok(docOf(orderId).key, 'still there while waiting for confirmation');
  await runCleanup(expiry + 23 * HOUR);
  assert.equal(h.store.get().orders[orderId].status, 'PRINTING');
  await runCleanup(expiry + 25 * HOUR);
  assert.equal(h.store.get().orders[orderId].status, 'EXPIRED');
  assert.equal(docOf(orderId).status, 'EXPIRED');
});

test('rule 13: cleanup retries interrupted and failed burns', async () => {
  const a = await h.paidOrder();
  const b = await h.paidOrder();
  await h.store.update((d) => {
    const da = d.documents[d.orders[a.orderId].documentId];
    da.status = 'BURNING_DOCUMENT'; da.burnTarget = 'EXPIRED'; da.burnStartedAt = new Date(Date.now() - 5 * 60_000).toISOString(); da.key = null;
    d.documents[d.orders[b.orderId].documentId].status = 'DELETION_FAILED_RETRY_REQUIRED';
  });
  await runCleanup();
  for (const { orderId } of [a, b]) {
    assert.equal(fs.existsSync(vault.vaultPath(docOf(orderId).id)), false);
    assert.equal(docOf(orderId).filename, '[REDACTED_AFTER_PRINT]');
  }
});

test('store writes are atomic: no temp files left and the file is valid JSON', async () => {
  await Promise.all(Array.from({ length: 20 }, (_, i) => h.store.update((d) => { d.counter = i; })));
  const dir = process.env.DATA_DIR;
  assert.deepEqual(fs.readdirSync(dir), ['store.json']);
  JSON.parse(fs.readFileSync(`${dir}/store.json`, 'utf8'));
  // A failing update leaves state untouched.
  await assert.rejects(h.store.update((d) => { d.counter = 'bad'; throw new Error('boom'); }));
  assert.equal(h.store.get().counter, 19);
});
