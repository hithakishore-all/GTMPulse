// `npm run db:setup` runs postgres/01-03 with the owner connection, then builds a run.
// `npm run db:setup -- --app-role` also runs 04 (creates the least-privilege gtm_pulse_app login, no password).
// `--reader-role` also runs 07 (gtm_pulse_reader: read-only, governed views only, for Claude via MCP).
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
require('./config');
const { runEngine } = require('./engine-run');

async function setup(adminUrl, { appRole = false, readerRole = false, log = console.log } = {}) {
  const dir = path.join(__dirname, '..', '..', 'postgres');
  const files = ['01_schema.sql', '02_views.sql', '03_seed.sql'].concat(appRole ? ['04_app_role.sql'] : [], readerRole ? ['07_reader_role.sql'] : []);
  const client = new Client({ connectionString: adminUrl });
  await client.connect();
  try {
    for (const f of files) { await client.query(fs.readFileSync(path.join(dir, f), 'utf8')); log(`[db:setup] ran postgres/${f}`); }
  } finally { await client.end(); }
  await runEngine(adminUrl, log);
}
module.exports = { setup };

if (require.main === module) {
  const url = process.env.GTM_PULSE_ADMIN_DATABASE_URL;
  if (!url) { console.error('[db:setup] Set GTM_PULSE_ADMIN_DATABASE_URL in app/.env (docs/SETUP_POSTGRES.md, step 2).'); process.exit(1); }
  const appRole = process.argv.includes('--app-role');
  const readerRole = process.argv.includes('--reader-role');
  setup(url, { appRole, readerRole }).then(() => {
    console.log('[db:setup] done.');
    if (readerRole) console.log('[db:setup] Claude reader role created. Set its password:  psql "$GTM_PULSE_ADMIN_DATABASE_URL" -c "\\password gtm_pulse_reader"  (docs/SETUP_CLAUDE.md)');
    if (appRole) console.log('[db:setup] Next: set the app password yourself:  psql "$GTM_PULSE_ADMIN_DATABASE_URL" -c "\\password gtm_pulse_app"  then put the gtm_pulse_app connection string in DATABASE_URL.');
  }).catch((e) => { console.error('[db:setup] ' + e.message); process.exit(1); });
}
