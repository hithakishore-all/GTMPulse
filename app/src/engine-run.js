// `npm run engine`: reads inputs from Postgres (ordered by ord), runs the engine, and writes the run,
// its signals and its audit events in ONE transaction, using the owner connection. Safe to re-run:
// the same inputs give the same run id, and an existing run is left alone.
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
require('./config');
const engine = require('./engine');

const KINDS = { product: 'products', seller: 'sellers', account: 'accounts', contact: 'contacts', recommendation: 'recommendations', event: 'events', reply: 'replies', outcome: 'outcomes',
  owner: 'owners', loop_observation: 'loop_observations', loop_change: 'loop_changes', canary_observation: 'canary_observations' };

async function readSeed(client) {
  const seed = { config: {} };
  for (const k of Object.values(KINDS)) seed[k] = [];
  const cfg = await client.query('SELECT key, value FROM gtm_pulse.config ORDER BY key');
  for (const r of cfg.rows) seed.config[r.key] = r.value;
  const rows = await client.query('SELECT kind, doc FROM gtm_pulse.inputs ORDER BY kind, ord');
  for (const r of rows.rows) seed[KINDS[r.kind]].push(r.doc);
  if (!seed.recommendations.length) throw new Error('No inputs found. Run `npm run db:setup` first.');
  return seed;
}

async function runEngine(adminUrl, log = console.log) {
  const client = new Client({ connectionString: adminUrl });
  await client.connect();
  try {
    const seed = await readSeed(client);
    const out = engine.run(seed);
    const output = Object.assign({ config: seed.config, sellers: seed.sellers, owners: seed.owners || [], products: seed.products }, out);
    await client.query('BEGIN');
    const ins = await client.query('INSERT INTO gtm_pulse.runs (run_id, engine_version, input_hash, demo_today, output) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (run_id) DO NOTHING',
      [out.run.id, out.run.engine_version, out.run.input_hash, out.run.demo_today, output]);
    if (!ins.rowCount) { await client.query('ROLLBACK'); log(`[engine] ${out.run.id} already stored; inputs unchanged.`); return out; }
    for (const s of out.signals) await client.query('INSERT INTO gtm_pulse.run_signals (run_id, signal_id, class, confidence, evidence_id, doc) VALUES ($1,$2,$3,$4,$5,$6)', [out.run.id, s.id, s.class, s.confidence, s.evidence_id, s]);
    for (const a of out.audit) await client.query('INSERT INTO gtm_pulse.audit_events (run_id, seq, actor, event_type, detail) VALUES ($1,$2,$3,$4,$5)', [out.run.id, a.seq, a.actor, a.event_type, a.detail]);
    await client.query('COMMIT');
    log(`[engine] stored ${out.run.id}: ${out.signals.length} signals, ${out.stalls.length} stalls, ${out.stale_contacts.length} stale contacts, ${out.audit.length} audit events`);
    return out;
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { await client.end(); }
}

module.exports = { runEngine, readSeed };

if (require.main === module) {
  const url = process.env.GTM_PULSE_ADMIN_DATABASE_URL;
  if (!url) { console.error('[engine] Set GTM_PULSE_ADMIN_DATABASE_URL in app/.env (docs/SETUP_POSTGRES.md, step 2).'); process.exit(1); }
  runEngine(url).catch((e) => { console.error('[engine] ' + e.message); process.exit(1); });
}
