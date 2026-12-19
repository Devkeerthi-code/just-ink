// Shop owner routes: login, queue, print actions, printer settings, pricing.
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const store = require('../store');
const vault = require('../vault');
const { config } = require('../config');
const printer = require('../printer');
const O = require('../orders');
const agentStatus = require('../agentStatus');
const { HttpError } = O;

const FAIL_REASONS = { PAPER_JAM: 'Paper jam', OUT_OF_PAPER: 'Out of paper', OUT_OF_TONER: 'Out of toner', OTHER: 'Other problem' };
// Compared against when the email is unknown, so both paths take the same time.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

function requireOwner(req, res, next) {
  const [, t] = (req.get('authorization') || '').split(' ');
  try {
    req.user = jwt.verify(t, config.jwtSecret, { algorithms: ['HS256'] });
    next();
  } catch {
    next(new HttpError(401, 'Please log in again.'));
  }
}
const requireAdmin = (req, res, next) => (req.user.role === 'ADMIN' ? next() : next(new HttpError(403, 'Only an admin can do that.')));

async function sendDocument(orderId) {
  const d = store.get();
  const o = O.getOrder(d, orderId);
  const doc = d.documents[o.documentId];
  if (!doc?.key || doc.accessRevoked) throw new HttpError(410, 'This document has already been burned.');
  return { o, pdf: await vault.decrypt(doc.id, doc) };
}

module.exports = function ownerRoutes({ loginLimiter, ownerLimiter }) {
  const r = express.Router();

  r.post('/employee/login', loginLimiter, async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const user = store.get().users.find((u) => u.email === email);
    const ok = await bcrypt.compare(String(req.body.password || ''), user?.passwordHash || DUMMY_HASH);
    if (!user || !ok) throw new HttpError(401, 'That email and password do not match.');
    const token = jwt.sign({ sub: user.id, email: user.email, role: user.role }, config.jwtSecret, { expiresIn: '12h', algorithm: 'HS256' });
    res.json({ token, user: { email: user.email, role: user.role } });
  });

  r.use(['/employee', '/admin'], ownerLimiter, requireOwner);

  r.get('/employee/orders', (req, res) => {
    const d = store.get();
    const orders = Object.values(d.orders)
      .filter((o) => o.paidAt || o.refundNeeded)
      .sort((a, b) => (a.paidAt || a.createdAt).localeCompare(b.paidAt || b.createdAt))
      .map((o) => O.ownerView(d, o));
    const count = (fn) => orders.filter(fn).length;
    const stats = {
      paid: count((o) => o.paidAt),
      waiting: count((o) => ['WAITING_IN_QUEUE', 'READY_TO_PRINT'].includes(o.status)),
      printing: count((o) => o.status === 'PRINTING'),
      burned: count((o) => o.documentStatus === 'BURN_AFTER_PRINT_COMPLETED'),
      failed: count((o) => o.status === 'PRINT_FAILED'),
      revenue: orders.filter((o) => o.status === 'COMPLETED').reduce((s, o) => s + (o.amountPaid || 0), 0),
    };
    res.set('Cache-Control', 'no-store').json({ orders, stats, agent: agentStatus.get(), directWifi: config.directWifi });
  });

  const act = (fn) => async (req, res) => {
    const out = await store.update((d) => fn(d, O.getOrder(d, req.params.orderId), req));
    const d = store.get();
    res.json({ ...out, order: O.ownerView(d, d.orders[req.params.orderId]) });
  };

  // USB: release to the agent. It becomes PRINTING only once the agent claims it.
  r.post('/employee/orders/:orderId/start-print', act((d, o) => {
    if (O.isExpired(o)) throw new HttpError(409, 'This order has expired and can no longer be printed.');
    O.transition(o, 'READY_TO_PRINT');
    o.releaseMode = 'USB';
    o.releasedAt = O.iso();
  }));

  r.post('/employee/orders/:orderId/wifi-print', async (req, res) => {
    const { orderId } = req.params;
    const { ip, port } = store.get().printerSettings;
    if (!config.directWifi) {
      // Cloud backend cannot reach the shop LAN: hand the job to the agent, which prints over Wi-Fi.
      await store.update((d) => {
        const o = O.getOrder(d, orderId);
        if (O.isExpired(o)) throw new HttpError(409, 'This order has expired and can no longer be printed.');
        O.transition(o, 'READY_TO_PRINT');
        o.releaseMode = 'WIFI';
        o.releasedAt = O.iso();
      });
      const d = store.get();
      return res.json({ released: true, order: O.ownerView(d, d.orders[orderId]) });
    }
    printer.assertPrinterTarget(ip, port);
    await store.update((d) => O.claim(d, O.getOrder(d, orderId), 'WIFI_DIRECT'));
    try {
      const { o, pdf } = await sendDocument(orderId);
      await printer.sendRaw(ip, port, printer.buildPjl(pdf, orderId, o.settings));
      await store.update((d) => { d.orders[orderId].sentAt = O.iso(); });
    } catch (e) {
      await store.update((d) => {
        const o = d.orders[orderId];
        if (o.status !== 'PRINTING') return;
        O.transition(o, 'PRINT_FAILED');
        o.failReason = `Could not send to the printer: ${e.message}`;
        o.failCount = (o.failCount || 0) + 1;
        d.documents[o.documentId].status = 'READY_FOR_PRINTING';
      });
      throw new HttpError(502, `Could not reach the printer at ${ip}:${port}. The file is safe; try again or switch to USB mode.`);
    }
    const d = store.get();
    res.json({ sent: true, order: O.ownerView(d, d.orders[orderId]) });
  });

  r.post('/employee/orders/:orderId/complete', async (req, res) => {
    const { orderId } = req.params;
    const documentId = await store.update((d) => {
      const o = O.getOrder(d, orderId);
      O.transition(o, 'COMPLETED');
      o.completedAt = O.iso();
      o.needsConfirmationAt = null;
      d.documents[o.documentId].status = 'PRINT_COMPLETED';
      return o.documentId;
    });
    const burned = await O.burnDocument(documentId, 'BURN_AFTER_PRINT_COMPLETED');
    const d = store.get();
    res.json({ burned, order: O.ownerView(d, d.orders[orderId]) });
  });

  r.post('/employee/orders/:orderId/fail', act((d, o, req) => {
    const reason = FAIL_REASONS[req.body.reason];
    if (!reason) throw new HttpError(400, 'Choose what went wrong.');
    O.transition(o, 'PRINT_FAILED');
    const note = String(req.body.note || '').trim().slice(0, 200);
    o.failReason = note ? `${reason}: ${note}` : reason;
    o.failCount = (o.failCount || 0) + 1;
    d.documents[o.documentId].status = 'READY_FOR_PRINTING'; // a failed print never deletes the file
  }));

  r.post('/employee/orders/:orderId/retry', act((d, o) => {
    if (O.isExpired(o)) throw new HttpError(409, 'This order has expired and can no longer be printed.');
    O.transition(o, 'WAITING_IN_QUEUE');
    o.releaseMode = null;
    o.claimedBy = null;
  }));

  r.get('/employee/orders/:orderId/document', async (req, res) => {
    const { o, pdf } = await sendDocument(req.params.orderId);
    if (!o.paidAt) throw new HttpError(409, 'This order is not paid.');
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${o.orderId}.pdf"`, 'Cache-Control': 'no-store' }).send(pdf);
  });

  r.get('/employee/printer/settings', (req, res) => res.json({ ...store.get().printerSettings, directWifi: config.directWifi }));

  r.put('/employee/printer/settings', async (req, res) => {
    const { mode, ip = '', port = 9100, autoPrint } = req.body;
    if (!['WIFI', 'USB'].includes(mode)) throw new HttpError(400, 'Mode must be WIFI or USB.');
    if (ip || mode === 'WIFI') printer.assertPrinterTarget(ip, port);
    const saved = await store.update((d) => (d.printerSettings = { mode, ip, port: Number(port), autoPrint: !!autoPrint }));
    res.json({ ...saved, directWifi: config.directWifi });
  });

  r.post('/employee/printer/ping-wifi', async (req, res) => {
    const { ip, port } = { ...store.get().printerSettings, ...req.body };
    printer.assertPrinterTarget(ip, port);
    try {
      res.json({ ok: true, ms: await printer.ping(ip, port) });
    } catch (e) {
      res.json({ ok: false, error: e.message });
    }
  });

  r.get('/admin/pricing', requireAdmin, (req, res) => res.json(store.get().pricing));

  r.put('/admin/pricing', requireAdmin, async (req, res) => {
    const rates = {};
    for (const k of ['BW_SINGLE', 'BW_DOUBLE', 'COLOR_SINGLE', 'COLOR_DOUBLE']) {
      const v = Number(req.body.rates?.[k]);
      if (!Number.isFinite(v) || v < 0 || v > 1000) throw new HttpError(400, 'Each rate must be a number from 0 to 1000.');
      rates[k] = Math.round(v * 100) / 100;
    }
    res.json(await store.update((d) => { d.pricing.rates = rates; return d.pricing; }));
  });

  return r;
};
