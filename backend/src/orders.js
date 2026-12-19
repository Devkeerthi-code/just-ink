// Order rules: statuses, the one transition table, pricing, queue position, burning and cleanup.
const crypto = require('crypto');
const store = require('./store');
const vault = require('./vault');
const { config } = require('./config');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// The only place allowed status changes are defined. Anything else is a 409.
const TRANSITIONS = {
  AWAITING_PAYMENT: ['WAITING_IN_QUEUE', 'EXPIRED'],
  WAITING_IN_QUEUE: ['READY_TO_PRINT', 'PRINTING', 'EXPIRED'],
  READY_TO_PRINT: ['PRINTING', 'PRINT_FAILED', 'EXPIRED'],
  PRINTING: ['COMPLETED', 'PRINT_FAILED', 'EXPIRED'],
  PRINT_FAILED: ['WAITING_IN_QUEUE', 'COMPLETED', 'EXPIRED'],
  COMPLETED: [],
  EXPIRED: [],
};
const ACTIVE = ['WAITING_IN_QUEUE', 'READY_TO_PRINT', 'PRINTING', 'PRINT_FAILED'];
const DOC_FINAL = ['BURN_AFTER_PRINT_COMPLETED', 'EXPIRED'];
const HOUR = 3_600_000;

const iso = (t = Date.now()) => new Date(t).toISOString();
const isExpired = (o, now = Date.now()) => Date.parse(o.expiresAt) <= now;

function transition(order, to, now = Date.now()) {
  if (!TRANSITIONS[order.status]?.includes(to)) {
    throw new HttpError(409, `This order is ${order.status.toLowerCase().replace(/_/g, ' ')} and cannot move to ${to.toLowerCase().replace(/_/g, ' ')}.`);
  }
  order.status = to;
  order.updatedAt = iso(now);
}

const newOrderId = () => `JIK-${crypto.randomBytes(10).toString('hex').toUpperCase()}`;
const newToken = () => crypto.randomBytes(24).toString('base64url');
const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest();

function tokenMatches(order, token) {
  if (!token || !order) return false;
  return crypto.timingSafeEqual(hashToken(token), Buffer.from(order.trackingTokenHash, 'base64'));
}

function getOrder(d, orderId) {
  const o = d.orders[orderId];
  if (!o) throw new HttpError(404, 'Order not found.');
  return o;
}

function getOwnedOrder(d, orderId, token) {
  const o = getOrder(d, orderId);
  if (!tokenMatches(o, token)) throw new HttpError(403, 'This order belongs to a different browser. Open it from the device you used to upload.');
  return o;
}

function validateSettings(body, pricing) {
  const s = {
    colorMode: body.colorMode,
    sides: body.sides,
    paperSize: body.paperSize,
    copies: Number(body.copies),
  };
  if (!['BW', 'COLOR'].includes(s.colorMode)) throw new HttpError(400, 'Choose black & white or colour.');
  if (!['SINGLE', 'DOUBLE'].includes(s.sides)) throw new HttpError(400, 'Choose single- or double-sided.');
  if (!pricing.paperSizes.includes(s.paperSize)) throw new HttpError(400, `Paper size must be ${pricing.paperSizes.join(', ')}.`);
  if (!Number.isInteger(s.copies) || s.copies < 1 || s.copies > 500) throw new HttpError(400, 'Copies must be a whole number from 1 to 500.');
  return s;
}

function quote(pricing, s, pageCount) {
  const ratePerSide = pricing.rates[`${s.colorMode}_${s.sides}`];
  const sidesPrinted = pageCount * s.copies;
  const sheets = (s.sides === 'DOUBLE' ? Math.ceil(pageCount / 2) : pageCount) * s.copies;
  return { ratePerSide, sidesPrinted, sheets, amount: Math.round(sidesPrinted * ratePerSide * 100) / 100, currency: pricing.currency };
}

function ordersAhead(d, o) {
  if (!ACTIVE.includes(o.status)) return 0;
  return Object.values(d.orders).filter((x) => ACTIVE.includes(x.status) && x.paidAt < o.paidAt).length;
}

// Student-facing view. Without the token: status, queue and timestamps only.
function trackingView(d, o, withDetails) {
  const ahead = ordersAhead(d, o);
  const view = {
    orderId: o.orderId,
    status: o.status,
    ordersAhead: ahead,
    // shortcut: flat 2 minutes per job ahead, replace with measured print times once there is history
    estimatedWaitMinutes: ACTIVE.includes(o.status) ? (ahead + 1) * 2 : 0,
    expiredAfterPayment: o.status === 'EXPIRED' && !!o.paidAt,
    refundNeeded: !!o.refundNeeded,
    createdAt: o.createdAt, paidAt: o.paidAt || null, printingAt: o.printingAt || null,
    completedAt: o.completedAt || null, burnedAt: o.burnedAt || null, expiresAt: o.expiresAt, updatedAt: o.updatedAt,
  };
  if (!withDetails) return view;
  const doc = d.documents[o.documentId];
  return {
    ...view,
    filename: doc?.filename, pageCount: o.pageCount, settings: o.settings, quote: o.quote,
    amountPaid: o.amountPaid ?? null, failReason: o.failReason || null, documentStatus: doc?.status, sandbox: config.sandbox,
  };
}

function ownerView(d, o) {
  const doc = d.documents[o.documentId];
  return {
    orderId: o.orderId, status: o.status, pageCount: o.pageCount, settings: o.settings, amountPaid: o.amountPaid ?? null,
    filename: doc?.filename, documentStatus: doc?.status, releaseMode: o.releaseMode || null, claimedBy: o.claimedBy || null,
    failReason: o.failReason || null, failCount: o.failCount || 0, refundNeeded: !!o.refundNeeded, refundAmount: o.refundAmount ?? null,
    needsConfirmation: !!o.needsConfirmationAt, ordersAhead: ordersAhead(d, o),
    createdAt: o.createdAt, paidAt: o.paidAt || null, printingAt: o.printingAt || null, sentAt: o.sentAt || null,
    completedAt: o.completedAt || null, burnedAt: o.burnedAt || null, expiresAt: o.expiresAt,
  };
}

// Puts an order into PRINTING for one claimant. Call inside store.update so it is atomic.
function claim(d, o, claimedBy, now = Date.now()) {
  if (isExpired(o, now)) throw new HttpError(409, 'This order has expired and can no longer be printed.');
  transition(o, 'PRINTING', now);
  o.claimedBy = claimedBy;
  o.printingAt = iso(now);
  o.failReason = null;
  d.documents[o.documentId].status = 'PRINTING';
}

// Revoke access, destroy the key, overwrite and delete the file, redact the name.
async function burnDocument(documentId, finalStatus) {
  const doc = await store.update((d) => {
    const doc = d.documents[documentId];
    if (!doc || DOC_FINAL.includes(doc.status)) return null;
    doc.burnTarget = finalStatus || doc.burnTarget || 'EXPIRED';
    doc.status = 'BURNING_DOCUMENT';
    doc.burnStartedAt = iso();
    doc.accessRevoked = true;
    doc.key = null;
    doc.iv = null;
    doc.authTag = null;
    return doc;
  });
  if (!doc) return false;
  try {
    await vault.shred(documentId);
  } catch (e) {
    await store.update((d) => {
      d.documents[documentId].status = 'DELETION_FAILED_RETRY_REQUIRED';
      d.documents[documentId].lastError = e.message;
    });
    return false;
  }
  await store.update((d) => {
    const doc = d.documents[documentId];
    doc.status = doc.burnTarget;
    doc.filename = '[REDACTED_AFTER_PRINT]';
    doc.burnedAt = iso();
    doc.lastError = null;
    const o = d.orders[doc.orderId];
    if (o) o.burnedAt = doc.burnedAt;
  });
  return true;
}

// Runs every 2 minutes: expire stale orders, flag stuck prints, retry interrupted burns.
async function runCleanup(now = Date.now()) {
  const toBurn = await store.update((d) => {
    const list = [];
    for (const o of Object.values(d.orders)) {
      if (!isExpired(o, now)) continue;
      if (o.status === 'AWAITING_PAYMENT' || (ACTIVE.includes(o.status) && o.status !== 'PRINTING')) {
        transition(o, 'EXPIRED', now);
        list.push([o.documentId, 'EXPIRED']);
      } else if (o.status === 'PRINTING') {
        if (!o.needsConfirmationAt) o.needsConfirmationAt = iso(now);
        else if (now - Date.parse(o.needsConfirmationAt) >= 24 * HOUR) {
          transition(o, 'EXPIRED', now);
          list.push([o.documentId, 'EXPIRED']);
        }
      }
    }
    for (const doc of Object.values(d.documents)) {
      const stale = doc.status === 'BURNING_DOCUMENT' && now - Date.parse(doc.burnStartedAt) > 60_000;
      if (doc.status === 'DELETION_FAILED_RETRY_REQUIRED' || stale) list.push([doc.id, null]);
      if (doc.status === 'PRINT_COMPLETED') list.push([doc.id, 'BURN_AFTER_PRINT_COMPLETED']);
    }
    return list;
  });
  for (const [id, target] of toBurn) await burnDocument(id, target);
  return toBurn.length;
}

module.exports = {
  HttpError, TRANSITIONS, ACTIVE, iso, isExpired, transition, newOrderId, newToken, hashToken, tokenMatches,
  getOrder, getOwnedOrder, validateSettings, quote, ordersAhead, trackingView, ownerView, claim, burnDocument, runCleanup, HOUR,
};
