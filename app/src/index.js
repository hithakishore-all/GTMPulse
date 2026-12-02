// Entry point: `npm start` (live if DATABASE_URL is set, else offline) or `npm run offline`.
const { load } = require('./config');
const { createApp } = require('./server');
const { OfflineStore } = require('./store-offline');

async function main() {
  const cfg = load();
  for (const n of cfg.notes) console.log('[pulse] ' + n);
  let store;
  if (cfg.mode === 'live') {
    const { LiveStore } = require('./store-live');
    store = new LiveStore(cfg.dbUrl);
    try { await store.health(); }
    catch (e) {
      console.error(`[pulse] Could not use the database: ${e.message}`);
      console.error('[pulse] Check DATABASE_URL (docs/SETUP_POSTGRES.md) or run `npm run offline`.');
      await store.close(); process.exit(1);
    }
  } else store = new OfflineStore();

  const app = createApp(store, cfg);
  const server = app.listen(cfg.port, cfg.host, () => {
    const a = server.address();
    console.log(`[pulse] ${store.mode} mode · web console on http://${a.address === '::' ? 'localhost' : a.address}:${a.port}`);
  });
  let slack = null;
  if (cfg.slack.enabled) {
    try { slack = await require('./slack').startSlack(store, cfg); console.log('[pulse] Slack bot connected (Socket Mode). Try /pulse in Slack.'); }
    catch (e) { console.error('[pulse] Slack did not start: ' + e.message + ' (docs/SETUP_SLACK.md)'); }
  } else console.log('[pulse] Slack bot off (no tokens). Web console only.');

  const stop = async (sig) => {
    console.log(`[pulse] ${sig}: shutting down`);
    server.close();
    if (slack) await slack.stop().catch(() => {});
    await store.close();
    process.exit(0);
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));
}
main().catch((e) => { console.error('[pulse] ' + e.message); process.exit(1); });
