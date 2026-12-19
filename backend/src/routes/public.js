// Student routes: pricing, upload, price, payment, tracking.
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const { PDFDocument } = require('pdf-lib');
const store = require('../store');
const vault = require('../vault');
const { config } = require('../config');
const payments = require('../payments');
const O = require('../orders');
const { HttpError } = O;

const MAX_BYTES = 25 * 1024 * 1024;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1 } });

module.exports = function publicRoutes({ uploadLimiter, trackingLimiter, publicLimiter }) {
  const r = express.Router();
  const token = (req) => req.get('x-tracking-token');

  r.get('/health', publicLimiter, (req, res) => res.json({ ok: true, sandbox: config.sandbox, time: O.iso() }));

  r.get('/pricing', publicLimiter, (req, res) => res.json(store.get().pricing));

  r.post('/upload', uploadLimiter, (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err?.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, 'That file is larger than 25 MB. Try compressing it first.'));
      if (err) return next(new HttpError(400, 'Upload failed. Please choose one PDF file.'));
      next();
    });
  }, async (req, res) => {
    const f = req.file;
    if (!f) throw new HttpError(400, 'Choose a PDF file to upload.');
    if (f.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw new HttpError(415, 'That is not a PDF. Save or export your file as PDF and try again.');
    let pageCount;
    try {
      pageCount = (await PDFDocument.load(f.buffer, { updateMetadata: false })).getPageCount();
    } catch (e) {
      if (/encrypt/i.test(e.message) || e.name === 'EncryptedPDFError') throw new HttpError(422, 'This PDF is password-protected. Remove the password and upload it again.');
      throw new HttpError(422, 'This PDF looks damaged and cannot be read. Try exporting it again.');
    }
    if (!pageCount) throw new HttpError(422, 'This PDF has no pages.');

    const documentId = crypto.randomUUID();
    const orderId = O.newOrderId();
    const trackingToken = O.newToken();
    const filename = (f.originalname || 'document.pdf').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(-120);
    const secret = await vault.encrypt(documentId, f.buffer);
    const now = Date.now();
    const order = await store.update((d) => {
      d.documents[documentId] = { id: documentId, orderId, filename, sizeBytes: f.size, status: 'TEMPORARILY_STORED', ...secret, accessRevoked: false, createdAt: O.iso(now) };
      d.orders[orderId] = {
        orderId, documentId, trackingTokenHash: O.hashToken(trackingToken).toString('base64'), status: 'AWAITING_PAYMENT', pageCount,
        settings: null, quote: null, createdAt: O.iso(now), updatedAt: O.iso(now), expiresAt: O.iso(now + config.unpaidExpiryMs),
      };
      return d.orders[orderId];
    });
    res.status(201).json({ orderId, trackingToken, filename, pageCount, expiresAt: order.expiresAt });
  });

  r.post('/orders/calculate-price', publicLimiter, async (req, res) => {
    const result = await store.update((d) => {
      const o = O.getOwnedOrder(d, req.body.orderId, token(req));
      if (o.status !== 'AWAITING_PAYMENT') throw new HttpError(409, 'This order is already paid, so its settings are locked.');
      o.settings = O.validateSettings(req.body, d.pricing);
      o.quote = O.quote(d.pricing, o.settings, o.pageCount);
      o.updatedAt = O.iso();
      return { settings: o.settings, quote: o.quote, expiresAt: o.expiresAt };
    });
    res.json(result);
  });

  r.post('/payments/create', publicLimiter, async (req, res) => {
    const { orderId } = req.body;
    const snap = store.get();
    const o = O.getOwnedOrder(snap, orderId, token(req));
    if (o.status !== 'AWAITING_PAYMENT') throw new HttpError(409, 'This order is not waiting for payment.');
    if (!o.settings) throw new HttpError(400, 'Choose your print settings first.');
    if (O.isExpired(o)) throw new HttpError(409, 'This upload has expired. Please upload the file again.');
    const q = O.quote(snap.pricing, o.settings, o.pageCount);
    const gateway = await payments.createGatewayOrder(q.amount, orderId);
    const now = Date.now();
    await store.update((d) => {
      const live = O.getOwnedOrder(d, orderId, token(req));
      if (live.status !== 'AWAITING_PAYMENT') throw new HttpError(409, 'This order is not waiting for payment.');
      d.payments[gateway.id] = { id: gateway.id, orderId, mode: gateway.mode, settings: o.settings, quote: q, amount: q.amount, status: 'CREATED', createdAt: O.iso(now) };
      // Leave the student at least 15 minutes to finish paying.
      live.expiresAt = O.iso(Math.max(Date.parse(live.expiresAt), now + 15 * 60_000));
      live.updatedAt = O.iso(now);
    });
    res.status(201).json({
      razorpayOrderId: gateway.id, amount: q.amount, amountPaise: Math.round(q.amount * 100), currency: 'INR',
      sandbox: gateway.mode === 'sandbox', keyId: gateway.mode === 'sandbox' ? null : config.razorpayKeyId, quote: q,
    });
  });

  r.post('/payments/verify', publicLimiter, async (req, res) => {
    const { orderId, razorpay_order_id: gid, razorpay_payment_id: pid, razorpay_signature: sig } = req.body;
    O.getOwnedOrder(store.get(), orderId, token(req));
    const pay = store.get().payments[gid];
    if (!pay || pay.orderId !== orderId) throw new HttpError(400, 'Payment not recognised for this order.');
    // Sandbox approval depends only on the server's own mode, never on anything the browser sends.
    const valid = config.sandbox ? pay.mode === 'sandbox' : pay.mode === 'razorpay' && payments.verifySignature(gid, pid, sig);
    if (!valid) throw new HttpError(400, 'Payment could not be verified. You have not been charged twice; contact the shop if money left your account.');
    const now = Date.now();
    const result = await store.update((d) => {
      const p = d.payments[gid];
      const o = O.getOwnedOrder(d, orderId, token(req));
      if (p.status !== 'CREATED') return { duplicate: true };
      p.gatewayPaymentId = config.sandbox ? `sandbox_pay_${gid.slice(-8)}` : pid;
      p.paidAt = O.iso(now);
      const doc = d.documents[o.documentId];
      if (o.status !== 'AWAITING_PAYMENT' || !doc?.key) {
        // Paid too late (burned, expired or already paid): record it for a refund, never queue it.
        p.status = 'PAID_REFUND_NEEDED';
        o.refundNeeded = true;
        o.refundAmount = (o.refundAmount || 0) + p.amount;
        o.updatedAt = O.iso(now);
        return { refundNeeded: true };
      }
      p.status = 'PAID';
      // Apply exactly what was paid for, even if settings changed after the payment was created.
      o.settings = p.settings;
      o.quote = p.quote;
      o.amountPaid = p.amount;
      O.transition(o, 'WAITING_IN_QUEUE', now);
      o.paidAt = O.iso(now);
      o.expiresAt = O.iso(now + config.paidExpiryMs);
      doc.status = 'READY_FOR_PRINTING';
      return {};
    });
    const d = store.get();
    res.json({ ...result, order: O.trackingView(d, d.orders[orderId], true) });
  });

  r.get('/orders/:orderId', trackingLimiter, (req, res) => {
    const d = store.get();
    const o = O.getOrder(d, req.params.orderId);
    res.set('Cache-Control', 'no-store').json(O.trackingView(d, o, O.tokenMatches(o, token(req))));
  });

  return r;
};
