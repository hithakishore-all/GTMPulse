// The full workflow, walked through the HTTP API. Shared by the offline and the Postgres tests.
const assert = require('node:assert/strict');

async function walkWorkflow(srv, expectMode) {
  const h = await srv.json('/api/health');
  assert.equal(h.status, 200); assert.equal(h.body.mode, expectMode);

  const st = await srv.json('/api/state');
  assert.equal(st.status, 200);
  const s = st.body;
  const hero = (n) => s.signals.find((g) => g.hero_n === n);
  // hero 1: two signals in one reply, three actions, owned by S01
  const nw = hero(1);
  assert.equal(nw.account, 'Northwind Logistics'); assert.equal(nw.class, 'high_intent');
  assert.deepEqual(nw.actions.map((a) => a.target), ['gtm_orbit', 'bgi', 'account_focus']);
  for (const v of Object.values(nw.fields)) assert.ok(nw.text.includes(v.quote), 'every field quotes the buyer');
  // hero 8: the validator caught an unsupported claim and retried
  const so = hero(8);
  assert.equal(so.validator.attempts, 2); assert.equal(so.class, 'future_buying'); assert.equal(so.fields.budget, undefined); assert.equal(so.review_required, true);
  // hero 7: silence is not negative
  assert.equal(hero(7).class, 'insufficient');
  // hero 9 and 10
  assert.ok(s.stalls.some((x) => x.hero_n === 9)); assert.ok(s.stale_contacts.some((x) => x.hero_n === 10));
  assert.equal(s.metrics.signals.quality.silence_scored_negative, 0);

  const A = (i) => nw.actions[i].id;
  // failure paths
  assert.equal((await srv.post('/api/decisions', null, '{not json')).status, 400);
  assert.equal((await srv.post('/api/decisions', { item_id: nw.id })).status, 400);
  assert.equal((await srv.post('/api/decisions', { item_id: nw.id, action_id: A(0), decision: 'maybe', actor_id: 'S01' })).status, 400);
  assert.equal((await srv.post('/api/decisions', { item_id: 'NOPE', action_id: A(0), decision: 'approved', actor_id: 'S01' })).status, 404);
  assert.equal((await srv.post('/api/decisions', { item_id: nw.id, action_id: hero(2).actions[0].id, decision: 'approved', actor_id: 'S01' })).status, 404);
  const notOwner = await srv.post('/api/decisions', { item_id: nw.id, action_id: A(0), decision: 'approved', actor_id: 'S04' });
  assert.equal(notOwner.status, 403);
  assert.equal((await srv.post('/api/decisions', { item_id: nw.id, action_id: A(2), decision: 'dismissed', actor_id: 'S01' })).status, 400, 'dismiss needs a reason');
  assert.equal((await srv.json('/api/nope')).status, 404);
  assert.equal((await srv.json('/api/signals?class=bogus')).status, 400);

  // happy path: approve -> hand-off to BGI
  const ok = await srv.post('/api/decisions', { item_id: nw.id, action_id: A(1), decision: 'approved', actor_id: 'S01' });
  assert.equal(ok.status, 201); assert.equal(ok.body.handoff.target_product, 'bgi'); assert.equal(ok.body.handoff.handoff_id, 'H-' + A(1));
  // idempotent
  const again = await srv.post('/api/decisions', { item_id: nw.id, action_id: A(1), decision: 'approved', actor_id: 'S01' });
  assert.equal(again.status, 200); assert.equal(again.body.duplicate, true); assert.equal(again.body.decision.decision_id, 'D-' + A(1));
  // edit -> hand-off with the edited label
  const ed = await srv.post('/api/decisions', { item_id: nw.id, action_id: A(0), decision: 'edited', edited_label: 'Book a 45-minute discovery call with Elena and the VP', actor_id: 'S01' });
  assert.equal(ed.status, 201); assert.equal(ed.body.handoff.payload.label, 'Book a 45-minute discovery call with Elena and the VP');
  // dismiss with a reason -> no hand-off
  const dm = await srv.post('/api/decisions', { item_id: nw.id, action_id: A(2), decision: 'dismissed', reason: 'Already handled', actor_id: 'S01' });
  assert.equal(dm.status, 201); assert.equal(dm.body.handoff, null);
  // stall nudge by its owner (S02)
  const stall = s.stalls.find((x) => x.hero_n === 9);
  assert.equal((await srv.post('/api/decisions', { item_id: stall.id, action_id: stall.action.id, decision: 'approved', actor_id: 'S02' })).status, 201);

  const after = (await srv.json('/api/state')).body;
  assert.equal(after.decisions.length, 4); assert.equal(after.handoffs.length, 3);
  assert.ok(after.audit.some((a) => a.event_type === 'decision_dismissed'));
  // Feedback Loop: owner-only, capped, canary hand-offs, rollback, data fix
  const L = after.loop;
  assert.equal(L.proposals[0].param, 'persona:Logistics|VP of Operations');
  assert.ok(L.proposals[0].evidence.quotes.some((q) => q.evidence_id === 'EV-REPLY-RP0068'), 'Northwind reply is evidence for the persona change');
  assert.ok(L.proposals.every((p) => p.evidence.evidence_count >= 3 && Math.abs(p.step_pct) <= 20));
  assert.ok(L.proposals.some((p) => p.capped)); assert.equal(L.blocked[0].param, 'industry:Insurance'); assert.equal(L.needs_more_data[0].param, 'industry:Education');
  const P1 = L.proposals[0]; const A1 = P1.actions[0].id;
  assert.equal((await srv.post('/api/decisions', { item_id: P1.id, action_id: A1, decision: 'approved', actor_id: 'S01' })).status, 403, 'a seller cannot change persona weights');
  const ap = await srv.post('/api/decisions', { item_id: P1.id, action_id: A1, decision: 'approved', actor_id: 'R01' });
  assert.equal(ap.status, 201); assert.equal(ap.body.handoff.target_product, 'bgi'); assert.equal(ap.body.handoff.payload.canary, 0.5);
  const play = L.proposals.find((p) => p.product === 'saleslore');
  assert.equal((await srv.post('/api/decisions', { item_id: play.id, action_id: play.actions[0].id, decision: 'approved', actor_id: 'R01' })).status, 403, 'plays belong to enablement');
  assert.equal((await srv.post('/api/decisions', { item_id: play.id, action_id: play.actions[0].id, decision: 'dismissed', reason: 'Not relevant for this deal', actor_id: 'R02' })).status, 201);
  const back = L.canary_reviews.find((c) => c.verdict === 'roll_back');
  const rb = await srv.post('/api/decisions', { item_id: back.id, action_id: back.actions[0].id, decision: 'approved', actor_id: 'R01' });
  assert.equal(rb.status, 201); assert.equal(rb.body.handoff.payload.kind, 'roll_back');
  const fx = L.data_fixes[0];
  assert.equal((await srv.post('/api/decisions', { item_id: fx.id, action_id: fx.actions[0].id, decision: 'approved', actor_id: 'R01' })).body.handoff.payload.kind, 'data_fix');

  const page = await fetch(srv.base + '/'); assert.equal(page.status, 200); assert.match(await page.text(), /GTM Pulse/);
  const dj = await fetch(srv.base + '/decisions.js'); assert.equal(dj.status, 200);
  return s;
}
module.exports = { walkWorkflow };
