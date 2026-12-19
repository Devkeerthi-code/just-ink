const crypto = require('crypto');
const Razorpay = require('razorpay');
const { config } = require('./config');

let client;

async function createGatewayOrder(amountInr, receipt) {
  if (config.sandbox) return { id: `sandbox_order_${crypto.randomBytes(12).toString('hex')}`, mode: 'sandbox' };
  client ??= new Razorpay({ key_id: config.razorpayKeyId, key_secret: config.razorpayKeySecret });
  const o = await client.orders.create({ amount: Math.round(amountInr * 100), currency: 'INR', receipt });
  return { id: o.id, mode: 'razorpay' };
}

// Razorpay checkout signature: HMAC-SHA256(order_id|payment_id) with the key secret, compared in constant time.
function verifySignature(orderId, paymentId, signature, secret = config.razorpayKeySecret) {
  if (!secret || typeof signature !== 'string') return false;
  const expected = Buffer.from(crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex'));
  const given = Buffer.from(signature);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

module.exports = { createGatewayOrder, verifySignature };
