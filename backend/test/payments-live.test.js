// Rule 1 with real (non-sandbox) keys: a browser cannot talk its way into a sandbox approval.
process.env.TEST_RAZORPAY = '1';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const h = require('./helpers');
const { config, assertSafeConfig } = require('../src/config');

let server;
before(async () => { server = await h.start(); });
after(() => server.close());

test('rule 1: with real keys, only a valid Razorpay signature marks an order paid', async () => {
  assert.equal(config.sandbox, false);
  const up = await h.uploadBuffer(await h.makePdf(2));
  const { orderId, trackingToken } = up.data;
  const hd = { 'x-tracking-token': trackingToken };
  await h.api('POST', '/orders/calculate-price', { body: { orderId, ...h.SETTINGS }, headers: hd });
  // Stand in for Razorpay's order API, which needs the network.
  const gid = 'order_TEST123';
  await h.store.update((d) => {
    d.payments[gid] = { id: gid, orderId, mode: 'razorpay', settings: d.orders[orderId].settings, quote: d.orders[orderId].quote, amount: 2, status: 'CREATED' };
  });

  const asks = [
    { razorpay_order_id: gid, sandbox: true },
    { razorpay_order_id: gid, razorpay_payment_id: 'pay_1', razorpay_signature: 'deadbeef' },
    { razorpay_order_id: gid, razorpay_payment_id: 'pay_1', razorpay_signature: crypto.createHmac('sha256', 'wrong').update(`${gid}|pay_1`).digest('hex') },
  ];
  for (const body of asks) assert.equal((await h.api('POST', '/payments/verify', { body: { orderId, ...body }, headers: hd })).status, 400);

  const sig = crypto.createHmac('sha256', 'real-secret-abc').update(`${gid}|pay_1`).digest('hex');
  const ok = await h.api('POST', '/payments/verify', { body: { orderId, razorpay_order_id: gid, razorpay_payment_id: 'pay_1', razorpay_signature: sig }, headers: hd });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.order.status, 'WAITING_IN_QUEUE');
});

test('rule 1: sandbox refuses to run in production', () => {
  const prod = { production: true, sandbox: true, jwtSecret: 'k'.repeat(40), agentKey: 'y'.repeat(40), ownerPassword: 'z'.repeat(20) };
  assert.throws(() => assertSafeConfig(prod), /sandbox/);
  assert.doesNotThrow(() => assertSafeConfig({ ...prod, sandbox: false }));
});
