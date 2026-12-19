// Last time the print agent called in. Kept in memory: it refreshes within 5 seconds of a restart.
let lastSeenAt = null;
module.exports = {
  touch: () => { lastSeenAt = new Date().toISOString(); },
  get: () => ({ lastSeenAt, online: !!lastSeenAt && Date.now() - Date.parse(lastSeenAt) < 20_000 }),
};
