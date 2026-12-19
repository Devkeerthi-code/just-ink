// Zero-DB data access. The only module that touches store.json; swap this file to move to a real database.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { config } = require('./config');

const DEFAULT_PRICING = {
  currency: 'INR',
  rates: { BW_SINGLE: 1, BW_DOUBLE: 1, COLOR_SINGLE: 5, COLOR_DOUBLE: 5 }, // per printed side
  paperSizes: ['A4', 'A3', 'Letter'],
};

let state = null;
let chain = Promise.resolve();
const file = () => path.join(config.dataDir, 'store.json');

async function persist(next) {
  const tmp = `${file()}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.promises.writeFile(tmp, JSON.stringify(next, null, 2));
  await fs.promises.rename(tmp, file()); // rename is atomic, so a crash leaves the old or the new file, never half of one
}

async function init() {
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(config.vaultDir, { recursive: true });
  state = fs.existsSync(file()) ? JSON.parse(fs.readFileSync(file(), 'utf8')) : {};
  state.users ??= [];
  state.pricing ??= structuredClone(DEFAULT_PRICING);
  state.orders ??= {};
  state.payments ??= {};
  state.documents ??= {};
  state.printerSettings ??= { ...config.printer, autoPrint: false };
  if (!state.users.some((u) => u.email === config.ownerEmail)) {
    state.users.push({
      id: crypto.randomUUID(),
      email: config.ownerEmail,
      passwordHash: await bcrypt.hash(config.ownerPassword, 12),
      role: 'ADMIN',
      createdAt: new Date().toISOString(),
    });
  }
  await persist(state);
}

// Read-only snapshot.
const get = () => structuredClone(state);

// The single write path. Writes run one at a time; fn sees a draft and its changes
// are kept only if it returns without throwing and the file is saved.
// fn must be synchronous so every read-check-write inside it is atomic.
function update(fn) {
  const run = chain.then(async () => {
    const draft = structuredClone(state);
    const result = fn(draft);
    await persist(draft);
    state = draft;
    return result;
  });
  chain = run.catch(() => {});
  return run;
}

module.exports = { init, get, update, DEFAULT_PRICING };
