// Print agent routes, authenticated by the x-agent-key header.
const crypto = require('crypto');
const express = require('express');
const store = require('../store');
const vault = require('../vault');
const { config } = require('../config');
const printer = require('../printer');
const O = require('../orders');
const agentStatus = require('../agentStatus');
const { HttpError } = O;

const sha = (v) => crypto.createHash('sha256').update(String(v)).digest();

module.exports = function agentRoutes({ agentLimiter }) {
  const r = express.Router();

  r.use(agentLimiter, (req, res, next) => {
    if (!crypto.timingSafeEqual(sha(req.get('x-agent-key') || ''), sha(config.agentKey))) return next(new HttpError(401, 'Bad agent key.'));
    agentStatus.touch();
    next();
  });

  // One atomic claim: released jobs first, then (with auto-print on) waiting ones, oldest paid first.
  r.post('/claim-next', async (req, res) => {
    const job = await store.update((d) => {
      const s = d.printerSettings;
      const now = Date.now();
      const pick = Object.values(d.orders)
        .filter((o) => !O.isExpired(o, now) && (o.status === 'READY_TO_PRINT' || (s.autoPrint && o.status === 'WAITING_IN_QUEUE')))
        .sort((a, b) => (a.status === b.status ? 0 : a.status === 'READY_TO_PRINT' ? -1 : 1) || a.paidAt.localeCompare(b.paidAt))[0];
      if (!pick) return null;
      O.claim(d, pick, 'AGENT', now);
      return { orderId: pick.orderId, settings: pick.settings, pageCount: pick.pageCount, mode: pick.releaseMode || s.mode, printer: { ip: s.ip, port: s.port } };
    });
    res.json({ job });
  });

  r.get('/jobs/:orderId/payload', async (req, res) => {
    const d = store.get();
    const o = O.getOrder(d, req.params.orderId);
    if (o.status !== 'PRINTING' || o.claimedBy !== 'AGENT') throw new HttpError(409, 'This job is not claimed by the agent.');
    const doc = d.documents[o.documentId];
    const pdf = await vault.decrypt(doc.id, doc);
    const body = req.query.format === 'pjl' ? printer.buildPjl(pdf, o.orderId, o.settings) : pdf;
    res.set({ 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' }).send(body);
  });

  r.get('/jobs/:orderId/status', (req, res) => {
    const d = store.get();
    const o = O.getOrder(d, req.params.orderId);
    res.json({ orderId: o.orderId, status: o.status, documentStatus: d.documents[o.documentId]?.status });
  });

  r.post('/jobs/:orderId/status', async (req, res) => {
    const { status, reason } = req.body;
    if (!['SENT', 'FAILED'].includes(status)) throw new HttpError(400, 'status must be SENT or FAILED.');
    const out = await store.update((d) => {
      const o = O.getOrder(d, req.params.orderId);
      if (o.claimedBy !== 'AGENT') throw new HttpError(409, 'This job is not claimed by the agent.');
      if (status === 'SENT') {
        if (o.status !== 'PRINTING') throw new HttpError(409, 'This job is no longer printing.');
        o.sentAt = O.iso();
      } else {
        O.transition(o, 'PRINT_FAILED');
        o.failReason = `Print agent: ${String(reason || 'unknown error').slice(0, 300)}`;
        o.failCount = (o.failCount || 0) + 1;
        d.documents[o.documentId].status = 'READY_FOR_PRINTING';
      }
      return { status: o.status };
    });
    res.json(out);
  });

  return r;
};
