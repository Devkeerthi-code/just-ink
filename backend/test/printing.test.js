// Rules 5–9 and 14: queue, release, claims, Wi-Fi PJL, transitions.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const { config } = require('../src/config');
const printer = require('../src/printer');

let server;
let owner;
let sent;
const realSend = printer.sendRaw;
before(async () => {
  server = await h.start();
  owner = await h.ownerHeaders();
  await h.api('PUT', '/employee/printer/settings', { headers: owner, body: { mode: 'USB', ip: '192.168.1.50', port: 9100, autoPrint: false } });
});
after(() => server.close());
beforeEach(async () => {
  sent = [];
  printer.sendRaw = async (ip, port, data) => { sent.push({ ip, port, data }); return 1; };
  config.directWifi = true;
  // Start each test with an empty queue.
  await h.store.update((d) => { for (const o of Object.values(d.orders)) if (o.status !== 'COMPLETED') o.status = 'EXPIRED'; });
});

const claim = () => h.api('POST', '/agent/claim-next', { headers: h.AGENT });
const status = async (id) => h.store.get().orders[id].status;

test('rule 5: paid orders wait; Print in USB mode releases; PRINTING only once claimed', async () => {
  const { orderId } = await h.paidOrder();
  assert.equal(await status(orderId), 'WAITING_IN_QUEUE');
  assert.equal((await claim()).data.job, null, 'auto-print off: waiting orders are not claimed');
  const r = await h.api('POST', `/employee/orders/${orderId}/start-print`, { headers: owner });
  assert.equal(r.data.order.status, 'READY_TO_PRINT');
  const job = (await claim()).data.job;
  assert.equal(job.orderId, orderId);
  assert.equal(job.mode, 'USB');
  assert.equal(await status(orderId), 'PRINTING');
});

test('rule 5: with auto-print on the agent also claims waiting orders, oldest paid first', async () => {
  const a = await h.paidOrder();
  const b = await h.paidOrder();
  await h.api('PUT', '/employee/printer/settings', { headers: owner, body: { mode: 'USB', ip: '192.168.1.50', port: 9100, autoPrint: true } });
  assert.equal((await claim()).data.job.orderId, a.orderId);
  assert.equal((await claim()).data.job.orderId, b.orderId);
  await h.api('PUT', '/employee/printer/settings', { headers: owner, body: { mode: 'USB', ip: '192.168.1.50', port: 9100, autoPrint: false } });
});

test('rule 6: two simultaneous claims on one order, exactly one wins', async () => {
  const { orderId } = await h.paidOrder();
  await h.api('POST', `/employee/orders/${orderId}/start-print`, { headers: owner });
  const results = await Promise.all([claim(), claim(), claim()]);
  assert.equal(results.filter((r) => r.data.job?.orderId === orderId).length, 1);
});

test('rule 6: the agent and the Wi-Fi button never both print an order', async () => {
  const { orderId } = await h.paidOrder();
  await h.api('POST', `/employee/orders/${orderId}/start-print`, { headers: owner });
  const [agent, wifi] = await Promise.all([claim(), h.api('POST', `/employee/orders/${orderId}/wifi-print`, { headers: owner })]);
  const agentWon = agent.data.job?.orderId === orderId;
  const wifiWon = wifi.status === 200;
  assert.equal(agentWon + wifiWon, 1, `agent ${agentWon} wifi ${wifi.status}`);
  if (!wifiWon) assert.equal(wifi.status, 409);
});

test('rule 7: Wi-Fi print wraps the PDF in PJL with copies, sides, paper and grayscale', async () => {
  const { orderId } = await h.paidOrder({ colorMode: 'BW', sides: 'DOUBLE', paperSize: 'A3', copies: 7 });
  const r = await h.api('POST', `/employee/orders/${orderId}/wifi-print`, { headers: owner });
  assert.equal(r.status, 200);
  assert.equal(r.data.order.status, 'PRINTING');
  const text = sent[0].data.toString('latin1');
  assert.match(text, /^\x1b%-12345X@PJL\r\n/);
  for (const line of ['@PJL SET COPIES=7', '@PJL SET DUPLEX=ON', '@PJL SET PAPER=A3', config.pjlGrayscale, '@PJL ENTER LANGUAGE=PDF\r\n%PDF-']) assert.ok(text.includes(line), line);
  // The PDF bytes arrive intact between the header and the trailer.
  const start = text.indexOf('%PDF-');
  const end = text.lastIndexOf('%%EOF') + 5;
  const { PDFDocument } = require('pdf-lib');
  assert.equal((await PDFDocument.load(sent[0].data.subarray(start, end))).getPageCount(), 3);

  const colour = await h.paidOrder({ colorMode: 'COLOR', sides: 'SINGLE', paperSize: 'Letter', copies: 1 });
  await h.api('POST', `/employee/orders/${colour.orderId}/wifi-print`, { headers: owner });
  const t2 = sent[1].data.toString('latin1');
  assert.ok(t2.includes('@PJL SET DUPLEX=OFF') && t2.includes('@PJL SET PAPER=LETTER') && !t2.includes(config.pjlGrayscale));
});

test('rule 7: an unreachable printer fails the job but keeps the file', async () => {
  printer.sendRaw = async () => { throw new Error('connect ETIMEDOUT'); };
  const { orderId } = await h.paidOrder();
  const r = await h.api('POST', `/employee/orders/${orderId}/wifi-print`, { headers: owner });
  assert.equal(r.status, 502);
  const o = h.store.get().orders[orderId];
  assert.equal(o.status, 'PRINT_FAILED');
  assert.ok(h.store.get().documents[o.documentId].key);
});

test('rule 8: with DIRECT_WIFI_ENABLED=false, Send via Wi-Fi releases the job to the agent in Wi-Fi mode', async () => {
  config.directWifi = false;
  const { orderId } = await h.paidOrder();
  const r = await h.api('POST', `/employee/orders/${orderId}/wifi-print`, { headers: owner });
  assert.equal(r.data.order.status, 'READY_TO_PRINT');
  assert.equal(sent.length, 0);
  const job = (await claim()).data.job;
  assert.deepEqual([job.mode, job.printer.ip, job.printer.port], ['WIFI', '192.168.1.50', 9100]);
  const pjl = await h.api('GET', `/agent/jobs/${orderId}/payload?format=pjl`, { headers: h.AGENT, raw: true });
  assert.ok(pjl.data.toString('latin1').includes('@PJL ENTER LANGUAGE=PDF'));
});

test('rule 9: agent reports a failure after claiming, so the job never sticks in PRINTING', async () => {
  const { orderId } = await h.paidOrder();
  await h.api('POST', `/employee/orders/${orderId}/start-print`, { headers: owner });
  await claim();
  const r = await h.api('POST', `/agent/jobs/${orderId}/status`, { headers: h.AGENT, body: { status: 'FAILED', reason: 'download failed' } });
  assert.equal(r.data.status, 'PRINT_FAILED');
  assert.equal((await h.api('GET', `/agent/jobs/${orderId}/status`, { headers: h.AGENT })).data.status, 'PRINT_FAILED');
  assert.equal((await h.api('POST', '/agent/claim-next', { headers: { 'x-agent-key': 'nope' } })).status, 401);
});

test('rule 14: a finished order can never be failed, retried or restarted (409)', async () => {
  const { orderId } = await h.paidOrder();
  await h.api('POST', `/employee/orders/${orderId}/wifi-print`, { headers: owner });
  assert.equal((await h.api('POST', `/employee/orders/${orderId}/complete`, { headers: owner })).status, 200);
  for (const action of ['fail', 'retry', 'start-print', 'wifi-print', 'complete']) {
    const r = await h.api('POST', `/employee/orders/${orderId}/${action}`, { headers: owner, body: { reason: 'PAPER_JAM' } });
    assert.equal(r.status, 409, action);
  }
  // Unpaid orders cannot be printed either.
  const up = await h.uploadBuffer(await h.makePdf(1));
  assert.equal((await h.api('POST', `/employee/orders/${up.data.orderId}/start-print`, { headers: owner })).status, 409);
});

test('failed print keeps the file and Retry puts it back in the queue', async () => {
  const { orderId } = await h.paidOrder();
  await h.api('POST', `/employee/orders/${orderId}/wifi-print`, { headers: owner });
  const f = await h.api('POST', `/employee/orders/${orderId}/fail`, { headers: owner, body: { reason: 'OUT_OF_TONER' } });
  assert.equal(f.data.order.status, 'PRINT_FAILED');
  assert.equal(f.data.order.failReason, 'Out of toner');
  const vault = require('../src/vault');
  assert.ok(vault.exists(h.store.get().orders[orderId].documentId));
  const r = await h.api('POST', `/employee/orders/${orderId}/retry`, { headers: owner });
  assert.equal(r.data.order.status, 'WAITING_IN_QUEUE');
  const doc = await h.api('GET', `/employee/orders/${orderId}/document`, { headers: owner, raw: true });
  assert.equal(doc.data.subarray(0, 5).toString(), '%PDF-');
});
