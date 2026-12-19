const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const BACKEND = path.resolve(__dirname, '..');
// Tests set JUSTINK_ENV_FILE to '' so the developer's .env never leaks in. Real env vars always win.
const envFile = process.env.JUSTINK_ENV_FILE ?? path.join(ROOT, '.env');
if (envFile && fs.existsSync(envFile)) process.loadEnvFile(envFile);

const env = process.env;
const isPlaceholder = (v) => !v || /change[-_]?me|placeholder|your[-_]|xxxx/i.test(v);

const config = {
  port: Number(env.PORT || 5000),
  production: env.NODE_ENV === 'production',
  frontendUrl: env.FRONTEND_URL || 'http://localhost:3000',
  jwtSecret: env.JWT_SECRET,
  agentKey: env.AGENT_API_KEY,
  razorpayKeyId: env.RAZORPAY_KEY_ID,
  razorpayKeySecret: env.RAZORPAY_KEY_SECRET,
  sandbox: isPlaceholder(env.RAZORPAY_KEY_ID) || isPlaceholder(env.RAZORPAY_KEY_SECRET),
  ownerEmail: (env.SEED_OWNER_EMAIL || 'owner@example.com').toLowerCase(),
  ownerPassword: env.SEED_OWNER_PASSWORD,
  unpaidExpiryMs: Number(env.UNPAID_EXPIRY_MINUTES || 30) * 60_000,
  paidExpiryMs: Number(env.PAID_ABANDONED_EXPIRY_MINUTES || 1440) * 60_000,
  directWifi: (env.DIRECT_WIFI_ENABLED ?? 'true') !== 'false',
  pjlGrayscale: env.PJL_GRAYSCALE_COMMAND || '@PJL SET RENDERMODE=GRAYSCALE',
  dataDir: env.DATA_DIR || path.join(BACKEND, '.data'),
  vaultDir: env.VAULT_DIR || path.join(BACKEND, '.secure_vault'),
  printer: {
    mode: env.CONNECTION_MODE === 'WIFI' ? 'WIFI' : 'USB',
    ip: env.WIFI_PRINTER_IP || '',
    port: Number(env.WIFI_PRINTER_PORT || 9100),
  },
};

// Refuse to start with secrets that would make the deployment unsafe.
function assertSafeConfig(c = config) {
  const problems = [];
  if (c.production) {
    if (isPlaceholder(c.jwtSecret)) problems.push('JWT_SECRET');
    if (isPlaceholder(c.agentKey)) problems.push('AGENT_API_KEY');
    if (isPlaceholder(c.ownerPassword)) problems.push('SEED_OWNER_PASSWORD');
    if (c.sandbox) problems.push('RAZORPAY_KEY_ID/RAZORPAY_KEY_SECRET (sandbox payments are disabled in production)');
  } else {
    if (!c.jwtSecret) problems.push('JWT_SECRET');
    if (!c.agentKey) problems.push('AGENT_API_KEY');
    if (!c.ownerPassword) problems.push('SEED_OWNER_PASSWORD');
  }
  if (problems.length) throw new Error(`Refusing to start: set a real value for ${problems.join(', ')}`);
}

module.exports = { config, assertSafeConfig, isPlaceholder };
