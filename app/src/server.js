// Express web console + JSON API. Same store interface for live (Postgres) and offline (fixtures).
const path = require('path');
const express = require('express');

function createApp(store, cfg = { notes: [] }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', async (req, res) => {
    try { const h = await store.health(); res.json({ ok: true, mode: store.mode, run_id: h.run_id, notes: cfg.notes || [] }); }
    catch (e) { res.status(503).json({ ok: false, mode: store.mode, error: e.message }); }
  });
  app.get('/api/state', wrap(async (req, res) => res.json(await store.state())));
  app.get('/api/metrics', wrap(async (req, res) => res.json((await store.state()).metrics)));
  app.get('/api/signals', wrap(async (req, res) => {
    const s = await store.state();
    const cls = req.query.class;
    if (cls && !['high_intent', 'future_buying', 'conditional', 'negative', 'product_feedback', 'insufficient'].includes(cls)) return res.status(400).json({ error: 'Unknown class' });
    res.json(s.signals.filter((g) => !cls || g.class === cls).map((g) => ({ id: g.id, account: g.account, class: g.class, confidence: g.confidence, status: g.status, evidence_id: g.evidence_id, received_at: g.received_at })));
  }));
  app.post('/api/decisions', wrap(async (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return res.status(400).json({ error: 'Send a JSON object' });
    const b = req.body;
    const out = await store.decide({ item_id: str(b.item_id), action_id: str(b.action_id), decision: str(b.decision), reason: str(b.reason), edited_label: str(b.edited_label), actor_id: str(b.actor_id), now: new Date().toISOString() });
    if (out.error) return res.status(out.status || 400).json({ error: out.error });
    res.status(out.duplicate ? 200 : 201).json(out);
  }));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  app.get('/decisions.js', (req, res) => res.sendFile(path.join(__dirname, 'decisions.js')));
  app.use(express.static(path.join(__dirname, '..', 'public')));
  // malformed JSON and other errors -> clear JSON responses
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Body is not valid JSON' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Body too large' });
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Internal error' });
    if (!err.status) console.error('[pulse] error:', err.message);
  });
  return app;
}
const str = (v) => (v === undefined || v === null ? undefined : String(v).slice(0, 500));
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);

module.exports = { createApp };
