// Live store: reads the latest engine run from Postgres as the least-privilege app role,
// and writes decisions, hand-offs and audit events (append-only) in one transaction.
const { Pool } = require('pg');
const D = require('./decisions');
const { PRODUCT_NAMES } = require('./engine');

class LiveStore {
  constructor(url) {
    this.mode = 'live';
    this.pool = new Pool({ connectionString: url, max: 5 });
    this.cache = null;
  }
  async latest() {
    const r = await this.pool.query('SELECT run_id, output FROM gtm_pulse.v_latest_run');
    if (!r.rows.length) throw Object.assign(new Error('No engine run in the database yet. Run: npm run engine (docs/SETUP_POSTGRES.md, step 4).'), { status: 503 });
    if (!this.cache || this.cache.run_id !== r.rows[0].run_id) {
      const out = r.rows[0].output;
      this.cache = { run_id: r.rows[0].run_id, out, items: D.indexItems(out) };
    }
    return this.cache;
  }
  async health() { const c = await this.latest(); return { ok: true, run_id: c.run_id }; }
  async lists() {
    const [d, h, a] = await Promise.all([
      this.pool.query('SELECT decision_id, item_id, action_id, decision, reason, label, actor_id, decided_at FROM gtm_pulse.decisions ORDER BY decided_at, decision_id'),
      this.pool.query('SELECT handoff_id, decision_id, target_product, payload, created_at FROM gtm_pulse.handoffs ORDER BY created_at, handoff_id'),
      this.pool.query('SELECT id AS seq, actor, event_type, detail FROM gtm_pulse.audit_events ORDER BY id DESC LIMIT 200'),
    ]);
    return {
      decisions: d.rows.map((x) => Object.assign(x, { decided_at: new Date(x.decided_at).toISOString() })),
      handoffs: h.rows.map((x) => Object.assign(x, { target_name: PRODUCT_NAMES[x.target_product] || x.target_product, created_at: new Date(x.created_at).toISOString() })),
      audit: a.rows.reverse().map((x) => Object.assign(x, { seq: Number(x.seq) })),
    };
  }
  async state() {
    const c = await this.latest();
    return Object.assign({}, c.out, { mode: this.mode }, await this.lists());
  }
  async decide(req) {
    const c = await this.latest();
    const prior = await this.pool.query('SELECT decision_id, item_id, action_id, decision, reason, label, actor_id, decided_at FROM gtm_pulse.decisions WHERE action_id = $1', [req.action_id || '']);
    const p = D.plan(c.items, prior.rows, req);
    if (p.error) return p;
    if (!p.duplicate) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        const ins = await client.query(
          `INSERT INTO gtm_pulse.decisions (decision_id, run_id, item_id, action_id, decision, reason, label, actor_id, decided_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (action_id) DO NOTHING RETURNING decision_id`,
          [p.decision.decision_id, c.run_id, p.decision.item_id, p.decision.action_id, p.decision.decision, p.decision.reason, p.decision.label, p.decision.actor_id, p.decision.decided_at]);
        if (ins.rowCount) {
          if (p.handoff) await client.query('INSERT INTO gtm_pulse.handoffs (handoff_id, decision_id, target_product, payload, created_at) VALUES ($1,$2,$3,$4,$5)',
            [p.handoff.handoff_id, p.handoff.decision_id, p.handoff.target_product, p.handoff.payload, p.handoff.created_at]);
          await client.query('INSERT INTO gtm_pulse.audit_events (run_id, actor, event_type, detail) VALUES ($1,$2,$3,$4)',
            [c.run_id, req.actor_id, 'decision_' + p.decision.decision, { action_id: p.decision.action_id, decision_id: p.decision.decision_id, handoff_id: p.handoff ? p.handoff.handoff_id : null }]);
        } else {
          const ex = await client.query('SELECT decision_id, item_id, action_id, decision, reason, label, actor_id, decided_at FROM gtm_pulse.decisions WHERE action_id = $1', [p.decision.action_id]);
          p.duplicate = true; p.handoff = null; p.decision = ex.rows[0];
        }
        await client.query('COMMIT');
      } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
    }
    return Object.assign({ decision: p.decision, handoff: p.handoff, duplicate: !!p.duplicate }, await this.lists());
  }
  async close() { await this.pool.end(); }
}
module.exports = { LiveStore };
