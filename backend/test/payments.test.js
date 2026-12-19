// Rules 1–4: payments.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const { config } = require('../src/config');
const { verifySignature } = require('../src/payments');
const crypto = require('crypto');

let server;
before(async () => { server = await h.start(); });
after(() => server.close());

test('rule 1: signature check is HMAC-SHA256 and rejects tampering', () => {
  const sig = crypto.createHmac('sha256', 's3cret').update('order_1|pay_1').digest('hex');
  assert.equal(verifySignature('order_1', 'pay_1', sig, 's3cret'), true);
  assert.equal(verifySignature('order_1', 'pay_2', sig, 's3cret'), false);
  assert.equal(verifySignature('order_1', 'pay_1', sig.slice(0, -1), 's3cret'), false);
  assert.equal(verifySignature('order_1', 'pay_1', undefined, 's3cret'), false);
});

test('rule 1: sandbox approval works only because the server is in sandbox mode', async () => {
  assert.equal(config.sandbox, true);
  const { orderId } = await h.paidOrder();
  const r = await h.api('GET', `/orders/${orderId}`);
  assert.equal(r.data.status, 'WAITING_IN_QUEUE');
});

test('rule 2: settings, payment creation and verification need the tracking token', async () => {
  const up = await h.uploadBuffer(await h.makePdf(1));
  const { orderId, trackingToken } = up.data;
  const bad = { 'x-tracking-token': 'wrong' };
  assert.equal((await h.api('POST', '/orders/calculate-price', { body: { orderId, ...h.SETTINGS } })).status, 403);
  assert.equal((await h.api('POST', '/orders/calculate-price', { body: { orderId, ...h.SETTINGS }, headers: bad })).status, 403);
  const good = { 'x-tracking-token': trackingToken };
  assert.equal((await h.api('POST', '/orders/calculate-price', { body: { orderId, ...h.SETTINGS }, headers: good })).status, 200);
  assert.equal((await h.api('POST', '/payments/create', { body: { orderId }, headers: bad })).status, 403);
  const pay = await h.api('POST', '/payments/create', { body: { orderId }, headers: good });
  assert.equal(pay.status, 201);
  assert.equal((await h.api('POST', '/payments/verify', { body: { orderId, razorpay_order_id: pay.data.razorpayOrderId }, headers: bad })).status, 403);
});

test('rule 3: the student gets exactly what they paid for even if settings change after payment starts', async () => {
  const up = await h.uploadBuffer(await h.makePdf(4));
  const { orderId, trackingToken } = up.data;
  const hd = { 'x-tracking-token': trackingToken };
  await h.api('POST', '/orders/calculate-price', { body: { orderId, ...h.SETTINGS, copies: 1 }, headers: hd });
  const pay = await h.api('POST', '/payments/create', { body: { orderId }, headers: hd });
  assert.equal(pay.data.amount, 4);
  const edited = await h.api('POST', '/orders/calculate-price', { body: { orderId, ...h.SETTINGS, colorMode: 'COLOR', copies: 10 }, headers: hd });
  assert.equal(edited.data.quote.amount, 200);
  const v = await h.api('POST', '/payments/verify', { body: { orderId, razorpay_order_id: pay.data.razorpayOrderId }, headers: hd });
  assert.equal(v.status, 200);
  assert.equal(v.data.order.settings.copies, 1);
  assert.equal(v.data.order.settings.colorMode, 'BW');
  assert.equal(v.data.order.amountPaid, 4);
});

test('price comes from the server: B&W 1/side, colour 5/side, double-sided halves sheets', async () => {
  const up = await h.uploadBuffer(await h.makePdf(5));
  const hd = { 'x-tracking-token': up.data.trackingToken };
  const r = await h.api('POST', '/orders/calculate-price', { body: { orderId: up.data.orderId, colorMode: 'COLOR', sides: 'DOUBLE', paperSize: 'A3', copies: 2 }, headers: hd });
  assert.deepEqual([r.data.quote.sidesPrinted, r.data.quote.sheets, r.data.quote.amount], [10, 6, 50]);
  for (const copies of [0, 501, 1.5]) {
    assert.equal((await h.api('POST', '/orders/calculate-price', { body: { orderId: up.data.orderId, ...h.SETTINGS, copies }, headers: hd })).status, 400);
  }
});

test('rule 4: creating a payment leaves at least 15 minutes; a late payment is recorded for refund, never queued', async () => {
  const up = await h.uploadBuffer(await h.makePdf(1));
  const { orderId, trackingToken } = up.data;
  const hd = { 'x-tracking-token': trackingToken };
  await h.api('POST', '/orders/calculate-price', { body: { orderId, ...h.SETTINGS }, headers: hd });
  await h.store.update((d) => { d.orders[orderId].expiresAt = new Date(Date.now() + 60_000).toISOString(); });
  const pay = await h.api('POST', '/payments/create', { body: { orderId }, headers: hd });
  const left = Date.parse(h.store.get().orders[orderId].expiresAt) - Date.now();
  assert.ok(left >= 14.9 * 60_000, `only ${left}ms left`);

  // Burn it before the payment lands.
  const { runCleanup } = require('../src/orders');
  await runCleanup(Date.now() + 16 * 60_000);
  assert.equal(h.store.get().orders[orderId].status, 'EXPIRED');
  const v = await h.api('POST', '/payments/verify', { body: { orderId, razorpay_order_id: pay.data.razorpayOrderId }, headers: hd });
  assert.equal(v.status, 200);
  assert.equal(v.data.refundNeeded, true);
  assert.equal(v.data.order.status, 'EXPIRED');
  assert.equal(h.store.get().payments[pay.data.razorpayOrderId].status, 'PAID_REFUND_NEEDED');
  const owner = await h.api('GET', '/employee/orders', { headers: await h.ownerHeaders() });
  assert.equal(owner.data.orders.find((o) => o.orderId === orderId).refundNeeded, true);
});

test('verifying the same payment twice does not double-apply', async () => {
  const up = await h.uploadBuffer(await h.makePdf(1));
  const { orderId, trackingToken } = up.data;
  const hd = { 'x-tracking-token': trackingToken };
  await h.api('POST', '/orders/calculate-price', { body: { orderId, ...h.SETTINGS }, headers: hd });
  const pay = await h.api('POST', '/payments/create', { body: { orderId }, headers: hd });
  const body = { orderId, razorpay_order_id: pay.data.razorpayOrderId };
  const [a, b] = await Promise.all([h.api('POST', '/payments/verify', { body, headers: hd }), h.api('POST', '/payments/verify', { body, headers: hd })]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.equal([a.data, b.data].filter((x) => x.duplicate).length, 1);
});
