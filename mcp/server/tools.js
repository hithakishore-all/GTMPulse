// Tool logic (pure functions over an engine run). Every signal comes back with the buyer's exact words
// and an evidence ID, so Claude can quote and cite instead of paraphrasing.
const CLASS_NAMES = { high_intent: 'High intent', future_buying: 'Future buying', conditional: 'Conditional', negative: 'Negative / disqualify', product_feedback: 'Product feedback', insufficient: 'Insufficient evidence' };
const CLASSES = Object.keys(CLASS_NAMES);
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const STOP = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'is', 'are', 'was', 'that', 'which', 'who', 'what', 'said', 'say', 'says', 'accounts', 'account', 'buyer', 'buyers', 'their', 'our', 'we', 'they']);

function sellerName(run, id) { return (run.sellers.find((s) => s.id === id) || {}).name || id; }
function productName(run, id) { return (run.products.find((p) => p.id === id) || {}).name || id; }

function signalView(run, s, decisions) {
  return {
    account: s.account, contact: s.contact, contact_title: s.title, owner: sellerName(run, s.seller_id),
    signal_class: s.class, class_name: CLASS_NAMES[s.class], confidence: s.confidence, review_required: s.review_required, status: s.status,
    received_at: s.received_at, source: s.channel, evidence_id: s.evidence_id, buyer_words: s.text || null,
    extracted: Object.entries(s.fields || {}).map(([field, v]) => ({ field, value: v.value, buyer_quote: v.quote })),
    validator: s.validator.attempts > 1 ? { attempts: s.validator.attempts, rejected: s.validator.log.flatMap((l) => l.rejected) } : 'every field backed by a quote on the first attempt',
    recommendation_id: s.recommendation_id, from_product: productName(run, s.product_id), cohort: s.cohort,
    next_actions: (s.actions || []).map((a) => ({ action: a.label, hands_off_to: a.target_name, decision: decisions[a.id] ? `${decisions[a.id].decision} by ${sellerName(run, decisions[a.id].actor_id)}` : 'pending owner approval' })),
  };
}

function haystack(s) {
  return norm([s.account, s.contact, s.title, s.text, ...Object.values(s.fields || {}).map((v) => `${v.value} ${v.quote}`)].join(' '));
}

function searchSignals(run, decisions, a = {}) {
  let list = run.signals.slice();
  if (a.signal_class) list = list.filter((s) => s.class === a.signal_class);
  if (a.field) list = list.filter((s) => s.fields && s.fields[a.field]);
  if (a.account) list = list.filter((s) => norm(s.account).includes(norm(a.account)));
  if (a.include_holdout === false) list = list.filter((s) => s.cohort === 'pulse');
  let ranked = list.map((s) => ({ s, score: 1 }));
  if (a.query) {
    const phrase = norm(a.query);
    const toks = phrase.split(' ').filter((t) => t && !STOP.has(t));
    ranked = list.map((s) => {
      const h = haystack(s);
      const hits = toks.filter((t) => h.includes(t)).length;
      return { s, score: (h.includes(phrase) ? 100 : 0) + hits / Math.max(1, toks.length) };
    }).filter((x) => x.score >= (toks.length > 2 ? 0.75 : 1));
  }
  ranked.sort((x, y) => y.score - x.score || y.s.received_at.localeCompare(x.s.received_at));
  const limit = Math.min(Math.max(a.limit || 20, 1), 50);
  return { matches: ranked.length, showing: Math.min(limit, ranked.length), signals: ranked.slice(0, limit).map((x) => signalView(run, x.s, decisions)) };
}

function getAccount(run, decisions, a) {
  const q = norm(a.account);
  const sig = run.signals.filter((s) => norm(s.account).includes(q));
  const stalls = run.stalls.filter((s) => norm(s.account).includes(q));
  const stale = run.stale_contacts.filter((s) => norm(s.account).includes(q));
  if (!sig.length && !stalls.length && !stale.length) {
    const names = Array.from(new Set(run.signals.map((s) => s.account))).sort();
    return { found: false, message: `No account matches "${a.account}".`, accounts_with_signals: names };
  }
  return {
    found: true,
    signals: sig.map((s) => signalView(run, s, decisions)),
    generated_not_adopted: stalls.map((s) => ({ account: s.account, owner: s.seller, approved_at: s.approved_at, days_waiting: s.days_waiting, summary: s.summary, evidence_id: s.evidence_id })),
    stale_contacts: stale.map((s) => ({ account: s.account, contact: s.contact, title: s.title, detail: s.detail, evidence_id: s.evidence_id, next_action: s.action.label })),
  };
}

function pendingActions(run, decisions, a = {}) {
  const owner = a.owner ? norm(a.owner) : null;
  const okOwner = (id) => !owner || norm(sellerName(run, id)).includes(owner) || norm(id) === owner;
  const sig = run.signals.filter((s) => (s.status === 'awaiting_decision' || s.status === 'needs_review') && okOwner(s.seller_id))
    .filter((s) => s.actions.some((x) => !decisions[x.id]));
  return {
    pending: sig.map((s) => ({ account: s.account, owner: sellerName(run, s.seller_id), signal_class: s.class, confidence: s.confidence, review_required: s.review_required, evidence_id: s.evidence_id,
      buyer_words: s.text || s.evidence[0], open_actions: s.actions.filter((x) => !decisions[x.id]).map((x) => ({ action: x.label, hands_off_to: x.target_name })) })),
    stalled_outreach: run.stalls.filter((s) => s.hero_n || s.days_waiting <= 14).filter((s) => okOwner(s.seller_id)).map((s) => ({ account: s.account, owner: s.seller, days_waiting: s.days_waiting, evidence_id: s.evidence_id })),
    stale_contacts: run.stale_contacts.filter((s) => okOwner(s.seller_id)).map((s) => ({ account: s.account, contact: s.contact, evidence_id: s.evidence_id })),
    note: 'Only the account owner can approve, in the GTM Pulse console or Slack. This connection is read-only.',
  };
}

function metrics(run, a = {}) {
  const m = run.metrics; const sec = a.section || 'summary';
  const labels = 'Attribution labels: AI-assisted = a tracked recommendation was part of the workflow; AI-influenced = a meeting or opportunity followed; AI-attributable = above what the holdout cohort predicts. Never call influenced pipeline attributable.';
  if (sec === 'adoption') return { adoption: m.adoption };
  if (sec === 'signals') return { signals: m.signals };
  if (sec === 'impact') return { impact: m.impact, labels };
  return {
    run_id: run.run.id, demo_today: run.run.demo_today, north_star: m.north_star,
    adoption: { rec_to_action_rate_pct: m.adoption.acceptance.rec_to_action_rate, acceptance_rate_pct: m.adoption.acceptance.acceptance_rate, execution_rate_pct: m.adoption.execution.execution_rate, ai_text_retained_pct: m.adoption.acceptance.retention_avg, override_rate_pct: m.adoption.acceptance.override_rate, approved_never_sent: m.adoption.execution.stalled },
    signals: { mix_pulse: m.signals.mix_pulse, mix_holdout: m.signals.mix_holdout, needs_review: m.signals.needs_review },
    impact: { cohorts: m.impact.attribution.cohorts, influenced: m.impact.attribution.influenced, attributable: m.impact.attribution.attributable, roi: m.impact.roi },
    labels,
  };
}

function feedbackLoop(run, decisions, a = {}) {
  const L = run.loop;
  if (!L) return { available: false, message: 'This GTM Pulse run has no Feedback Loop data.' };
  const owner = (id) => ((run.owners || []).find((o) => o.id === id) || {}).name || id;
  const dec = (p) => { const d = p.actions && p.actions[0] && decisions[p.actions[0].id]; return d ? `${d.decision} by ${owner(d.actor_id)}` : (p.actions && p.actions.length ? 'pending owner approval' : 'no action needed'); };
  const want = (p) => !a.product || p.product === a.product;
  return {
    how_it_works: 'Feedback Loop proposes capped weight changes from GTM Pulse results. Nothing changes until the owner approves; an approved change runs on a 50% canary and is kept or rolled back on treated vs control.',
    policy_version: L.policy.version, max_step_pct: Math.round(L.policy.rules.max_step * 100),
    proposals: L.proposals.filter(want).map((p) => ({ id: p.id, product: p.product_name, change: `${p.direction} ${p.label}: ${p.current.toFixed(2)} -> ${p.proposed.toFixed(2)}`, capped: p.capped, uncapped_step_pct: p.uncapped_step_pct,
      why: p.why, interval_pct: p.evidence.interval_pct, buyer_quotes: p.evidence.quotes, counter_evidence: p.evidence.counter_evidence || [], override_reasons: p.evidence.overrides,
      evidence_count: p.evidence.evidence_count, owner: owner(p.owner_id), decision: dec(p) })),
    canary_reviews: L.canary_reviews.filter(want).map((c) => ({ change: `${c.change_id} ${c.label}: ${c.from} -> ${c.to}`, days_live: c.days_live, treated_pct: c.treated.rate_pct, control_pct: c.control.rate_pct, verdict: c.verdict, why: c.why, decision: dec(c) })),
    not_proposed: { needs_more_data: L.needs_more_data.map((n) => ({ setting: n.label, have: n.evidence.n, needed_more: n.needed })), blocked: L.blocked.map((b) => ({ setting: b.label, reason: b.reason })) },
    data_fixes: L.data_fixes.map((d) => ({ finding: d.why, decision: dec(d) })),
    north_star: L.metrics.north_star,
  };
}

module.exports = { CLASSES, CLASS_NAMES, searchSignals, getAccount, pendingActions, metrics, feedbackLoop };
