// Where the MCP server reads from. Read-only in both modes.
//  - Live:    PULSE_MCP_DATABASE_URL = the gtm_pulse_reader login (governed views only, read-only transactions)
//  - Offline: the bundled engine run (fixtures), so it works the moment it is installed
const fs = require('fs');
const path = require('path');

function fixturePath() {
  const c = [process.env.PULSE_MCP_FIXTURE, path.join(__dirname, '..', 'data', 'run.json'), path.join(__dirname, '..', '..', 'app', 'fixtures', 'run.json')].filter(Boolean);
  const hit = c.find((p) => fs.existsSync(p));
  if (!hit) throw new Error('No GTM Pulse data found. Set PULSE_MCP_DATABASE_URL or PULSE_MCP_FIXTURE.');
  return hit;
}

class OfflineSource {
  constructor() { this.mode = 'offline (bundled synthetic demo run)'; this.run = JSON.parse(fs.readFileSync(fixturePath(), 'utf8')); }
  async load() { return { run: this.run, decisions: {} }; }
  async close() {}
}

class LiveSource {
  constructor(url) {
    const { Pool } = require('pg');
    this.mode = 'live (Postgres, read-only reader role)';
    this.pool = new Pool({ connectionString: url, max: 2, statement_timeout: 10000 });
  }
  async q(sql) {
    const c = await this.pool.connect();
    try { await c.query('BEGIN READ ONLY'); const r = await c.query(sql); await c.query('COMMIT'); return r.rows; } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  }
  async load() {
    const run = await this.q('SELECT output FROM gtm_pulse.v_latest_run');
    if (!run.length) throw new Error('The database has no GTM Pulse run yet. Run `npm run engine` in the app.');
    const ds = await this.q('SELECT action_id, decision, actor_id, decided_at FROM gtm_pulse.v_signal_actions WHERE decision IS NOT NULL');
    return { run: run[0].output, decisions: Object.fromEntries(ds.map((d) => [d.action_id, d])) };
  }
  async close() { await this.pool.end(); }
}

function makeSource(env = process.env) {
  const url = String(env.PULSE_MCP_DATABASE_URL || '').trim();
  // An unfilled optional setting can arrive empty or as a literal placeholder: both mean offline.
  return url && !url.startsWith('${') ? new LiveSource(url) : new OfflineSource();
}
module.exports = { makeSource, OfflineSource, LiveSource };
