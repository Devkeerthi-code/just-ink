const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { rateLimit } = require('express-rate-limit');
const { config } = require('./config');
const { HttpError } = require('./orders');

const limiter = (windowMinutes, limit, message) => rateLimit({
  windowMs: windowMinutes * 60_000, limit, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: message },
});

function createApp() {
  const app = express();
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
  app.use(helmet());
  app.use(cors({ origin: config.frontendUrl.split(',').map((s) => s.trim()) }));
  app.use(express.json({ limit: '50kb' }));

  // A whole college can share one IP, so student limits are generous except login and upload.
  const limiters = {
    loginLimiter: limiter(15, 10, 'Too many login attempts. Wait 15 minutes and try again.'),
    uploadLimiter: limiter(5, 60, 'Too many uploads from this network right now. Try again in a few minutes.'),
    trackingLimiter: limiter(1, 1500, 'Too many tracking requests. Slow down a little.'),
    publicLimiter: limiter(1, 600, 'Too many requests. Try again in a minute.'),
    ownerLimiter: limiter(1, 1000, 'Too many requests from the dashboard.'),
    agentLimiter: limiter(1, 600, 'Too many requests from the print agent.'),
  };

  app.use('/api', require('./routes/public')(limiters));
  app.use('/api', require('./routes/owner')(limiters));
  app.use('/api/agent', require('./routes/agent')(limiters));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON.' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
  });
  return app;
}

module.exports = { createApp };
