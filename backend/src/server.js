const cron = require('node-cron');
const { config, assertSafeConfig } = require('./config');
const store = require('./store');
const { createApp } = require('./app');
const { runCleanup } = require('./orders');

(async () => {
  assertSafeConfig();
  await store.init();
  const cleanup = () => runCleanup().catch((e) => console.error('Cleanup failed:', e));
  cron.schedule('*/2 * * * *', cleanup);
  cleanup();
  createApp().listen(config.port, () => {
    console.log(`JustInk API on http://localhost:${config.port} (${config.sandbox ? 'sandbox payments' : 'Razorpay'}, direct Wi-Fi ${config.directWifi ? 'on' : 'off'})`);
  });
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
