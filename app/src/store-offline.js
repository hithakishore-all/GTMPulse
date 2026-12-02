// Offline store: the engine snapshot in fixtures/run.json plus in-memory decisions. No database needed.
const fs = require('fs');
const path = require('path');
const D = require('./decisions');

class OfflineStore {
  constructor(fixturePath = path.join(__dirname, '..', 'fixtures', 'run.json')) {
    this.mode = 'offline';
    this.f = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
    this.items = D.indexItems(this.f);
    this.decisions = []; this.handoffs = []; this.audit = this.f.audit.slice();
  }
  async health() { return { ok: true, run_id: this.f.run.id }; }
  async state() {
    return Object.assign({}, this.f, { mode: this.mode, decisions: this.decisions, handoffs: this.handoffs, audit: this.audit.slice(-200) });
  }
  async decide(req) {
    const p = D.plan(this.items, this.decisions, req);
    if (p.error) return p;
    if (!p.duplicate) {
      this.decisions.push(p.decision);
      if (p.handoff) this.handoffs.push(p.handoff);
      this.audit.push({ seq: this.audit.length + 1, actor: req.actor_id, event_type: 'decision_' + p.decision.decision,
        detail: { action_id: p.decision.action_id, decision_id: p.decision.decision_id, handoff_id: p.handoff ? p.handoff.handoff_id : null } });
    }
    return { decision: p.decision, handoff: p.handoff, duplicate: !!p.duplicate, decisions: this.decisions, handoffs: this.handoffs, audit: this.audit.slice(-200) };
  }
  async close() {}
}
module.exports = { OfflineStore };
