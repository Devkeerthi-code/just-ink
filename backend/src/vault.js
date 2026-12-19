// Per-document AES-256-GCM encryption and burning.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { config } = require('./config');

const ID = /^[a-zA-Z0-9-]+$/;
const vaultPath = (documentId) => {
  if (!ID.test(documentId)) throw new Error('Bad document id');
  return path.join(config.vaultDir, `${documentId}.enc`);
};

async function encrypt(documentId, buffer) {
  const key = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(buffer), cipher.final()]);
  await fs.promises.writeFile(vaultPath(documentId), data, { mode: 0o600 });
  return { key: key.toString('base64'), iv: iv.toString('base64'), authTag: cipher.getAuthTag().toString('base64') };
}

async function decrypt(documentId, { key, iv, authTag }) {
  if (!key || !iv || !authTag) throw new Error('Document key has been destroyed');
  const data = await fs.promises.readFile(vaultPath(documentId));
  const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(key, 'base64'), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(authTag, 'base64'));
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

// Overwrite with random bytes of the same size, then unlink. A missing file counts as already gone.
async function shred(documentId) {
  const p = vaultPath(documentId);
  let handle;
  try {
    handle = await fs.promises.open(p, 'r+');
    const { size } = await handle.stat();
    if (size) await handle.write(crypto.randomBytes(size), 0, size, 0);
    await handle.sync();
  } catch (e) {
    if (e.code === 'ENOENT') return;
    throw e;
  } finally {
    await handle?.close();
  }
  await fs.promises.unlink(p).catch((e) => { if (e.code !== 'ENOENT') throw e; }); // a parallel burn may have won
}

const exists = (documentId) => fs.existsSync(vaultPath(documentId));

module.exports = { encrypt, decrypt, shred, exists, vaultPath };
