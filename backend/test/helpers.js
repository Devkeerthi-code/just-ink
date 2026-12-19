// Test harness: isolated temp store/vault, real HTTP server on a random port.
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'justink-test-'));
Object.assign(process.env, {
  JUSTINK_ENV_FILE: '',
  NODE_ENV: 'test',
  DATA_DIR: path.join(tmp, 'data'),
  VAULT_DIR: path.join(tmp, 'vault'),
  JWT_SECRET: 'test-jwt-secret-0123456789',
  AGENT_API_KEY: 'test-agent-key-0123456789',
  SEED_OWNER_EMAIL: 'owner@test.local',
  SEED_OWNER_PASSWORD: 'test-owner-password',
  ...(process.env.TEST_RAZORPAY ? { RAZORPAY_KEY_ID: 'rzp_test_realkey123', RAZORPAY_KEY_SECRET: 'real-secret-abc' } : {}),
});

const { PDFDocument } = require('pdf-lib');
const store = require('../src/store');
const { createApp } = require('../src/app');

let base;
async function start() {
  await store.init();
  const server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
  return server;
}

async function api(method, url, { body, headers = {}, raw } = {}) {
  const isForm = body instanceof FormData;
  const res = await fetch(base + url, {
    method,
    headers: { ...(body && !isForm ? { 'content-type': 'application/json' } : {}), ...headers },
    body: isForm ? body : body ? JSON.stringify(body) : undefined,
  });
  const data = raw ? Buffer.from(await res.arrayBuffer()) : await res.json().catch(() => null);
  return { status: res.status, data };
}

async function makePdf(pages = 3) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage().drawText(`Page ${i + 1}`);
  return Buffer.from(await doc.save());
}

async function uploadBuffer(buf, name = 'notes.pdf') {
  const form = new FormData();
  form.append('file', new Blob([buf], { type: 'application/pdf' }), name);
  return api('POST', '/upload', { body: form });
}

const SETTINGS = { colorMode: 'BW', sides: 'SINGLE', paperSize: 'A4', copies: 1 };

// Upload -> settings -> sandbox pay. Returns { orderId, token }.
async function paidOrder(settings = SETTINGS, pages = 3) {
  const up = await uploadBuffer(await makePdf(pages));
  const { orderId, trackingToken: token } = up.data;
  const h = { 'x-tracking-token': token };
  await api('POST', '/orders/calculate-price', { body: { orderId, ...settings }, headers: h });
  const pay = await api('POST', '/payments/create', { body: { orderId }, headers: h });
  const v = await api('POST', '/payments/verify', { body: { orderId, razorpay_order_id: pay.data.razorpayOrderId }, headers: h });
  if (v.status !== 200) throw new Error(`verify failed ${JSON.stringify(v.data)}`);
  return { orderId, token, h };
}

async function ownerHeaders() {
  const r = await api('POST', '/employee/login', { body: { email: 'owner@test.local', password: 'test-owner-password' } });
  return { authorization: `Bearer ${r.data.token}` };
}
const AGENT = { 'x-agent-key': 'test-agent-key-0123456789' };

module.exports = { start, api, makePdf, uploadBuffer, paidOrder, ownerHeaders, AGENT, SETTINGS, store, tmp };
