// `npm run db:check`: runs postgres/05_checks.sql and compares the latest Postgres run with fixtures/run.json.
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
require('./config');

async function main() {
  const url = process.env.GTM_PULSE_ADMIN_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) { console.error('[db:check] Set GTM_PULSE_ADMIN_DATABASE_URL or DATABASE_URL in app/.env.'); process.exit(1); }
  const client = new Client({ connectionString: url });
  await client.connect();
  let bad = 0;
  try {
    const sql = fs.readFileSync(path.join(__dirname, '..', '..', 'postgres', '05_checks.sql'), 'utf8');
    const res = await client.query(sql);
    for (const r of [].concat(res)) if (r.rows && r.rows.length) { console.table(r.rows); bad += r.rows.filter((x) => x.status === 'MISMATCH').length; }
    const fx = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'run.json'), 'utf8'));
    const run = await client.query('SELECT run_id, output->\'metrics\'->\'north_star\'->>\'value\' AS ns FROM gtm_pulse.v_latest_run');
    const same = run.rows[0] && run.rows[0].run_id === fx.run.id;
    console.log(`[db:check] latest run ${run.rows[0] ? run.rows[0].run_id : '(none)'} vs fixtures ${fx.run.id}: ${same ? 'same' : 'DIFFERENT'}`);
    if (!same) bad += 1;
  } finally { await client.end(); }
  if (bad) { console.error(`[db:check] ${bad} problem(s)`); process.exit(1); }
  console.log('[db:check] all checks ok');
}
main().catch((e) => { console.error('[db:check] ' + e.message); process.exit(1); });
