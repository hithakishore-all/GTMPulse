/*
 * GTM Pulse engine: one deterministic engine shared by the web console, Slack bot,
 * Postgres engine runs and the offline demo page (it runs in Node and in the browser).
 *
 * Stages per buyer reply:  Capture -> Classify -> Validate -> Recommend -> (human) Approve -> Hand-off
 * Wording is scripted (rules). A model hook can propose fields, but every proposed field
 * still has to pass the validator: no field without a quote that exists in the buyer's words.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PulseEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ENGINE_VERSION = '1.1.0';
  const MAX_RETRIES = 2;

  const CLASSES = {
    high_intent: { name: 'High intent', polarity: 'positive', color: 'high' },
    future_buying: { name: 'Future buying', polarity: 'positive_deferred', color: 'future' },
    conditional: { name: 'Conditional', polarity: 'neutral', color: 'conditional' },
    negative: { name: 'Negative / disqualify', polarity: 'negative', color: 'negative' },
    product_feedback: { name: 'Product feedback', polarity: 'product', color: 'feedback' },
    insufficient: { name: 'Insufficient evidence', polarity: 'unknown', color: 'insufficient' },
  };
  const CLASS_ORDER = Object.keys(CLASSES);
  const PRODUCT_NAMES = {
    account_focus: 'Account Focus', bgi: 'Buying Group Intelligence', gtm_orbit: 'GTM Orbit',
    saleslore: 'SalesLore', product: 'Toolkit PM queue', crm: 'CRM', none: 'No hand-off',
  };

  // ------------------------------------------------------------ text helpers
  function sentences(text) {
    return String(text || '').split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  }
  function findSentence(text, re) {
    for (const s of sentences(text)) { const m = s.match(re); if (m) return { quote: s, m }; }
    return null;
  }

  // ------------------------------------------------------------ rule extraction (scripted classifier)
  const RX = {
    meeting: /\b(demo|set up a call|call next week|let'?s meet|send (?:a few )?times|walk through|next discussion|next call|send me the proposal)\b/i,
    stakeholderRole: /\bour\s+(VP of [A-Z][a-z]+|VP [A-Z][a-z]+|CISO|CFO|CTO|CRO|COO|CIO|Head of [A-Z][a-z]+|Director of [A-Z][a-z]+)/,
    stakeholderVerb: /\b(join|looping in|loop in|bring in|bring|include|cc)\b/i,
    personAfterComma: /,\s+([A-Z][a-z]+ [A-Z][a-z]+)/,
    timing: /\b(budget (?:opens|frees up|is approved)|next (?:quarter|year|fiscal year|planning cycle)|in (Q[1-4]|January|February|March|April|May|June|July|August|September|October|November|December)\b|later in the year|once the new budget is approved)/i,
    budgetFuture: /\bbudget (opens|is approved)|new budget is approved/i,
    budgetUncertain: /\bif budget frees up|\bmaybe\b.*budget/i,
    conditional: /\b(only if|if it (?:integrates|supports|works)|need to understand pricing|depends on)\b/i,
    noNeed: /\b(don'?t have a need|no need|not a priority|not interested|take me off|remove me)\b/i,
    incumbent: /\b(already (?:use|have)|renewed it)\b/i,
    featureGap: /\b(don'?t need (?:the|that) [a-z ]*?(?:piece|module|feature)|need (?:is )?(?:a|an) [A-Za-z ]*?integration|doesn'?t support [a-z ]+)/i,
    gapNeed: /\bneed (?:is )?(?:a|an) ([A-Za-z ]*?integration(?: with [A-Z][A-Za-z]+| for [a-z ]+)?)/i,
    gapSupport: /\bdoesn'?t support ([a-z ]+)/i,
    vague: /^(interesting|thanks, noted|noted|maybe|we'?ll see)\b[.!]?$/i,
    hedge: /\b(maybe|might|perhaps|if budget)\b/i,
    urgentSoon: /\b(this week|next week|thursday|monday|tuesday|wednesday|friday|asap|urgent)\b/i,
    positiveTone: /\b(interested|good timing|lines up|let'?s|great|appreciate)\b/i,
  };

  function normTiming(phrase) {
    const p = phrase.toLowerCase();
    const q = phrase.match(/\b(Q[1-4])\b/); if (q) return q[1];
    const mo = phrase.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/);
    if (mo) return mo[1];
    if (p.includes('next quarter') || p.includes('budget opens')) return 'next quarter';
    if (p.includes('next year') || p.includes('new budget')) return 'next year';
    if (p.includes('later in the year')) return 'later in the year';
    if (p.includes('planning cycle')) return 'next planning cycle';
    return phrase;
  }

  function extractRules(text) {
    const f = {}; // field -> {value, quote, origin}
    const put = (k, value, quote) => { if (!f[k]) f[k] = { value, quote, origin: 'rules' }; };
    let h;
    if ((h = findSentence(text, RX.meeting))) put('meeting', h.m[1].toLowerCase().includes('proposal') ? 'proposal requested' : 'meeting requested', h.quote);
    for (const s of sentences(text)) {
      const r = s.match(RX.stakeholderRole);
      if (r && RX.stakeholderVerb.test(s)) {
        const person = s.match(RX.personAfterComma);
        put('stakeholder', person ? `${r[1]} (${person[1]})` : r[1], s);
        break;
      }
    }
    // a sentence that asks for a demo also implies a meeting; check timing per sentence and keep all phrases in that sentence
    for (const s of sentences(text)) {
      // past events ("renewed it in October") and refusals are not buying timing
      const m = s.match(RX.timing);
      if (m && !RX.incumbent.test(s) && !RX.noNeed.test(s)) { put('timing', normTiming(s), s); break; }
    }
    if ((h = findSentence(text, RX.budgetFuture))) put('budget', 'future', h.quote);
    else if ((h = findSentence(text, RX.budgetUncertain))) put('budget', 'uncertain', h.quote);
    if ((h = findSentence(text, RX.conditional))) {
      let req = h.quote.replace(/^.*?\b(only if|if it|depends on)\b\s*/i, '').replace(/[.?!].*$/, '');
      if (/pricing/i.test(h.m[0])) req = 'pricing clarity';
      put('requirement', req.replace(/^(it )/i, ''), h.quote);
    }
    if ((h = findSentence(text, RX.incumbent))) put('objection', 'incumbent solution', h.quote);
    else if ((h = findSentence(text, RX.noNeed))) put('objection', 'no current need', h.quote);
    if ((h = findSentence(text, RX.featureGap))) {
      // prefer the sentence that names what they DO need
      const need = findSentence(text, RX.gapNeed) || findSentence(text, RX.gapSupport);
      if (need) put('feature_gap', (need.m[1] || need.m[0]).trim(), need.quote);
      else put('feature_gap', h.m[0].replace(/^don'?t need /i, 'not needed: '), h.quote);
    }
    return f;
  }

  function supportedBy(field, value, quote) {
    // the value must be readable in the quoted words
    const q = quote.toLowerCase();
    switch (field) {
      case 'budget': return value === 'confirmed' ? /(confirm|approved|signed)/.test(q) : /budget/.test(q);
      case 'timing': return true;
      case 'stakeholder': return q.includes(String(value).split(' (')[0].toLowerCase());
      default: return true;
    }
  }

  function validate(text, fields) {
    const rejected = [];
    for (const [k, v] of Object.entries(fields)) {
      if (!v.quote || !String(text).includes(v.quote)) rejected.push({ field: k, value: v.value, claimed_quote: v.quote || null, reason: 'quote not found in the buyer\'s words' });
      else if (!supportedBy(k, v.value, v.quote)) rejected.push({ field: k, value: v.value, claimed_quote: v.quote, reason: 'value not supported by the quote' });
    }
    return { ok: rejected.length === 0, rejected };
  }

  function decideClass(text, f) {
    const t = String(text || '').trim();
    if (!t) return 'insufficient';
    if (f.feature_gap) return 'product_feedback';
    if (f.meeting || (f.stakeholder && /\bdemo|call|meet|discussion\b/i.test(t))) return 'high_intent';
    if (f.timing && !f.objection) return 'future_buying';
    if (f.requirement) return 'conditional';
    if (f.objection) return 'negative';
    return 'insufficient';
  }

  function confidenceFor(cls, text, f, attempts) {
    const base = { high_intent: 0.9, future_buying: 0.82, conditional: 0.8, negative: 0.86, product_feedback: 0.84, insufficient: 0.45 }[cls];
    let c = base + 0.03 * Math.max(0, Object.keys(f).length - 1);
    const hedges = (String(text).match(new RegExp(RX.hedge.source, 'gi')) || []).length;
    c -= 0.1 * hedges;
    c -= 0.05 * (attempts - 1);
    if (cls === 'insufficient' && !String(text).trim()) c = 0.5;
    return Math.round(Math.max(0.05, Math.min(0.99, c)) * 100) / 100;
  }

  function actionsFor(sig, account) {
    const a = []; const f = sig.fields; const add = (kind, label, target) => a.push({ id: `${sig.id}-A${a.length + 1}`, kind, label, target, target_name: PRODUCT_NAMES[target] });
    if (sig.class === 'insufficient') { add('human_review', 'Review manually; no action suggested', 'none'); return a; }
    if (f.meeting) add('schedule_meeting', f.meeting.value === 'proposal requested' ? 'Send the proposal and book a review' : 'Schedule the meeting the buyer asked for', 'gtm_orbit');
    if (f.stakeholder) add('add_stakeholder', `Add ${f.stakeholder.value} to the ${account.name} buying group`, 'bgi');
    if (f.timing) add('set_timing', `Follow up ${/^(next|later)/.test(f.timing.value) ? f.timing.value : 'in ' + f.timing.value}; update opportunity timing`, 'account_focus');
    if (f.requirement) add('send_proof', `Send proof for the condition: ${f.requirement.value}`, 'saleslore');
    if (f.feature_gap) add('route_feedback', `Route the feature gap to the toolkit PM: ${f.feature_gap.value}`, 'product');
    if (f.objection && f.objection.value === 'incumbent solution') add('competitive_play', 'Switch to the competitive displacement play', 'saleslore');
    if (f.objection && f.objection.value === 'no current need') add('nurture', 'Pause the sequence and nurture in 90 days', 'gtm_orbit');
    if (!a.length) add('human_review', 'Review manually; no action suggested', 'none');
    return a;
  }

  /**
   * Classify one reply. modelHook(reply) may return proposed fields {field:{value, quote}}; they are
   * merged on the first attempt only and must pass the validator like everything else.
   */
  function classifyReply(reply, ctx) {
    const text = reply.text || '';
    const log = [];
    let attempts = 0; let fields; let verdict; let status = 'validated';
    const ruleFields = extractRules(text);
    const proposed = (ctx && ctx.modelHook && ctx.modelHook(reply)) || (reply.simulated_model_draft ? {
      budget: { value: reply.simulated_model_draft.budget, quote: reply.simulated_model_draft.claimed_evidence },
    } : null);
    while (attempts <= MAX_RETRIES) {
      attempts += 1;
      fields = JSON.parse(JSON.stringify(ruleFields));
      if (attempts === 1 && proposed) for (const [k, v] of Object.entries(proposed)) fields[k] = { value: v.value, quote: v.quote, origin: 'model' };
      if (attempts > 1) for (const r of log.flatMap((l) => l.rejected)) delete fields[r.field];
      verdict = validate(text, fields);
      log.push({ attempt: attempts, ok: verdict.ok, rejected: verdict.rejected });
      if (verdict.ok) break;
    }
    if (!verdict.ok) { status = 'escalated'; fields = {}; }
    const cls = status === 'escalated' ? 'insufficient' : decideClass(text, fields);
    const secondary = [];
    if (cls !== 'future_buying' && fields.timing) secondary.push('future_buying');
    if (cls !== 'conditional' && fields.requirement) secondary.push('conditional');
    if (fields.stakeholder) secondary.push('stakeholder_expansion');
    let sentiment = 'neutral';
    if (fields.objection) sentiment = 'negative'; else if (RX.positiveTone.test(text) || fields.meeting) sentiment = 'positive';
    let urgency = 'medium';
    if (RX.urgentSoon.test(text) && fields.meeting) urgency = 'high'; else if (fields.timing || cls === 'negative' || cls === 'insufficient') urgency = 'low';
    const confidence = confidenceFor(cls, text, fields, attempts);
    const evidence = Array.from(new Set(Object.values(fields).map((v) => v.quote)));
    return {
      class: cls, class_name: CLASSES[cls].name, polarity: CLASSES[cls].polarity, secondary, sentiment, urgency,
      fields, evidence: evidence.length ? evidence : [], confidence,
      validator: { status, attempts, log },
      review_required: cls === 'insufficient' || confidence < ((ctx && ctx.reviewThreshold) || 0.6),
    };
  }

  // ------------------------------------------------------------ hashing (deterministic run id)
  function fnv(str) { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); }

  const day = (iso) => iso.slice(0, 10);
  const daysBetween = (a, b) => Math.round((Date.parse(day(b)) - Date.parse(day(a))) / 864e5);
  const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : 0);
  const weekOf = (iso, start) => Math.floor(daysBetween(start, iso) / 7);

  // ------------------------------------------------------------ full run
  function run(seed, opts) {
    opts = opts || {};
    const cfg = seed.config; const today = cfg.demo_today;
    const audit = []; let auditN = 0;
    const au = (event_type, detail) => audit.push({ seq: ++auditN, actor: 'pulse_engine', event_type, detail });
    const inputHash = fnv(JSON.stringify({ r: seed.recommendations.length, e: seed.events.map((e) => e.id + e.event_type).join('|'), p: seed.replies.map((r) => r.id + r.text).join('|') }));
    let runId = `RUN-${today}-${inputHash}`; // finalized below with an output hash, so engine changes give a new run
    au('run_started', { run_id: runId, engine_version: ENGINE_VERSION, inputs: { recommendations: seed.recommendations.length, events: seed.events.length, replies: seed.replies.length } });

    const accounts = Object.fromEntries(seed.accounts.map((a) => [a.id, a]));
    const contacts = Object.fromEntries(seed.contacts.map((c) => [c.id, c]));
    const sellers = Object.fromEntries(seed.sellers.map((s) => [s.id, s]));
    const recs = Object.fromEntries(seed.recommendations.map((r) => [r.id, r]));
    const evByRec = {};
    for (const e of seed.events) (evByRec[e.recommendation_id] = evByRec[e.recommendation_id] || []).push(e);
    const has = (rid, t) => (evByRec[rid] || []).some((e) => e.event_type === t);
    const first = (rid, t) => (evByRec[rid] || []).find((e) => e.event_type === t);

    // ---- Customer Signal Engine
    const signals = []; const staleContacts = [];
    for (const rp of seed.replies) {
      const rec = recs[rp.recommendation_id]; const acct = accounts[rp.account_id]; const contact = contacts[rp.contact_id];
      if (rp.channel === 'bounce') {
        staleContacts.push({ id: `ST-${rp.id}`, reply_id: rp.id, recommendation_id: rec.id, account_id: acct.id, account: acct.name, contact_id: contact.id, contact: contact.name, title: contact.title, seller_id: rec.seller_id,
          detail: rp.text, evidence_id: rp.evidence_id, received_at: rp.received_at, hero_n: rec.hero_n || null,
          action: { id: `ST-${rp.id}-A1`, kind: 'replace_contact', label: `Ask BGI for a replacement ${contact.title} at ${acct.name}`, target: 'bgi', target_name: PRODUCT_NAMES.bgi } });
        au('stale_contact_flagged', { reply_id: rp.id, contact_id: contact.id, evidence_id: rp.evidence_id });
        continue;
      }
      const c = classifyReply(rp, { reviewThreshold: cfg.review_threshold, modelHook: opts.modelHook });
      const sig = Object.assign({ id: `SG-${rp.id}`, reply_id: rp.id, recommendation_id: rec.id, product_id: rec.product_id, account_id: acct.id, account: acct.name, segment: acct.segment,
        contact_id: contact.id, contact: contact.name, title: contact.title, seller_id: rec.seller_id, seller: sellers[rec.seller_id].name, cohort: rec.cohort,
        channel: rp.channel, received_at: rp.received_at, text: rp.text, evidence_id: rp.evidence_id, hero_n: rec.hero_n || null, proves: rec.proves || null, label: rp.label || null }, c);
      sig.actions = actionsFor(sig, acct);
      const followed = has(rec.id, 'followed_up');
      sig.status = followed ? 'actioned' : daysBetween(rp.received_at, today) <= 7 ? 'awaiting_decision' : 'no_follow_up';
      if (sig.review_required && sig.status === 'awaiting_decision') sig.status = 'needs_review';
      signals.push(sig);
      for (const l of c.validator.log) au(l.ok ? 'validator_passed' : 'validator_rejected', { signal_id: sig.id, attempt: l.attempt, rejected: l.rejected });
      au('signal_classified', { signal_id: sig.id, class: sig.class, confidence: sig.confidence, evidence_id: sig.evidence_id });
    }
    // silence: opens without reply are "insufficient evidence", never negative
    for (const rec of seed.recommendations) {
      const opens = (evByRec[rec.id] || []).filter((e) => e.event_type === 'opened');
      if (opens.length && !has(rec.id, 'replied') && !has(rec.id, 'bounced')) {
        const acct = accounts[rec.account_id]; const contact = contacts[rec.contact_id];
        const sig = { id: `SG-OPEN-${rec.id}`, reply_id: null, recommendation_id: rec.id, product_id: rec.product_id, account_id: acct.id, account: acct.name, segment: acct.segment,
          contact_id: contact.id, contact: contact.name, title: contact.title, seller_id: rec.seller_id, seller: sellers[rec.seller_id].name, cohort: rec.cohort,
          channel: 'email_opens', received_at: opens[opens.length - 1].ts, text: '', evidence_id: opens[opens.length - 1].evidence_id, hero_n: rec.hero_n || null, proves: rec.proves || null, label: 'insufficient',
          class: 'insufficient', class_name: CLASSES.insufficient.name, polarity: 'unknown', secondary: [], sentiment: 'neutral', urgency: 'low', fields: {},
          evidence: [`${opens.length} email opens, no reply`], confidence: 0.5, validator: { status: 'validated', attempts: 1, log: [{ attempt: 1, ok: true, rejected: [] }] }, review_required: true, status: 'needs_review' };
        sig.actions = actionsFor(sig, acct);
        signals.push(sig);
        au('silence_not_scored', { recommendation_id: rec.id, opens: opens.length });
      }
    }

    // ---- Behavioral Signal Engine
    const stalls = [];
    for (const rec of seed.recommendations) {
      const ap = first(rec.id, 'approved');
      if (ap && !has(rec.id, 'sent') && daysBetween(ap.ts, today) >= cfg.stall_days) {
        const acct = accounts[rec.account_id];
        stalls.push({ id: `STALL-${rec.id}`, recommendation_id: rec.id, product_id: rec.product_id, account_id: acct.id, account: acct.name, seller_id: rec.seller_id, seller: sellers[rec.seller_id].name,
          approved_at: ap.ts, days_waiting: daysBetween(ap.ts, today), hero_n: rec.hero_n || null, summary: rec.summary, evidence_id: ap.evidence_id,
          action: { id: `STALL-${rec.id}-A1`, kind: 'nudge', label: `Nudge ${sellers[rec.seller_id].name}: approved outreach to ${acct.name} is unsent`, target: 'gtm_orbit', target_name: PRODUCT_NAMES.gtm_orbit } });
      }
    }

    const metrics = computeMetrics(seed, { evByRec, has, first, signals, stalls, sellers, accounts, recs, today });
    runId = `${runId}-${fnv(ENGINE_VERSION + JSON.stringify(signals.map((x) => [x.id, x.class, x.fields, x.confidence]))).slice(0, 6)}`;
    audit[0].detail.run_id = runId;
    // Feedback Loop: proposals from what Pulse measured (only when the seed carries loop data)
    let loop = null;
    if (seed.loop_observations && seed.config.loop_policy) {
      const L = typeof require === 'function' ? require('./loop') : (typeof self !== 'undefined' ? self.PulseLoop : null);
      if (L) {
        loop = L.computeLoop(seed, { signals });
        runId = `${runId}${fnv(JSON.stringify([loop.proposals.map((p) => [p.id, p.param, p.proposed]), loop.canary_reviews.map((c) => [c.id, c.verdict])])).slice(0, 2)}`;
        audit[0].detail.run_id = runId;
        for (const p of loop.proposals) au('loop_proposal', { id: p.id, param: p.param, from: p.current, to: p.proposed, capped: p.capped, evidence: p.evidence.evidence_count });
        for (const b of loop.blocked) au('loop_blocked', { param: b.param, reason: b.reason });
        for (const nd of loop.needs_more_data) au('loop_needs_more_data', { param: nd.param, needed: nd.needed });
        for (const c of loop.canary_reviews) au('loop_canary_review', { change_id: c.change_id, verdict: c.verdict, diff_pts: c.diff_pts });
      }
    }
    au('metrics_computed', { north_star: metrics.north_star.value });
    au('run_completed', { run_id: runId, signals: signals.length, stalls: stalls.length, stale_contacts: staleContacts.length });

    signals.sort((a, b) => (b.hero_n ? 1 : 0) - (a.hero_n ? 1 : 0) || (a.hero_n || 0) - (b.hero_n || 0) || b.received_at.localeCompare(a.received_at));
    const result = { run: { id: runId, engine_version: ENGINE_VERSION, input_hash: inputHash, demo_today: today }, signals, stalls, stale_contacts: staleContacts, metrics, audit };
    if (loop) result.loop = loop;
    return result;
  }

  function computeMetrics(seed, x) {
    const { has, signals, stalls, today } = x; const cfg = seed.config;
    const pulseRecs = seed.recommendations.filter((r) => r.cohort === 'pulse');
    const holdRecs = seed.recommendations.filter((r) => r.cohort === 'holdout');
    const STAGES = ['viewed', 'selected', 'generated', 'approved', 'sent', 'replied', 'followed_up'];
    const outByRec = {}; for (const o of seed.outcomes) (outByRec[o.recommendation_id] = outByRec[o.recommendation_id] || []).push(o);
    const sigByRec = {}; for (const s of signals) sigByRec[s.recommendation_id] = s;
    const positive = (s) => s && (s.class === 'high_intent' || s.class === 'future_buying');

    const funnelFor = (list) => {
      const rows = STAGES.map((st) => ({ stage: st, count: list.filter((r) => has(r.id, st)).length }));
      rows.push({ stage: 'outcome', count: list.filter((r) => (outByRec[r.id] || []).length).length });
      return rows;
    };
    const byProduct = seed.products.map((p) => {
      const list = pulseRecs.filter((r) => r.product_id === p.id);
      const viewed = list.filter((r) => has(r.id, 'viewed')).length;
      const selected = list.filter((r) => has(r.id, 'selected')).length;
      const approved = list.filter((r) => has(r.id, 'approved')).length;
      const sent = list.filter((r) => has(r.id, 'sent')).length;
      const overridden = list.filter((r) => has(r.id, 'overridden')).length;
      const ret = seed.events.filter((e) => e.product_id === p.id && e.event_type === 'edited' && list.some((r) => r.id === e.recommendation_id)).map((e) => e.meta.retention);
      const pos = list.filter((r) => has(r.id, 'sent') && positive(sigByRec[r.id])).length;
      const meetings = list.reduce((n, r) => n + (outByRec[r.id] || []).filter((o) => o.type === 'meeting').length, 0);
      const pipeline = list.reduce((n, r) => n + (outByRec[r.id] || []).filter((o) => o.type === 'opportunity').reduce((m, o) => m + o.amount_usd, 0), 0);
      return { product_id: p.id, name: p.name, role: p.role, question: p.question, presented: viewed, acceptance_rate: pct(selected, viewed), rec_to_action_rate: pct(sent, viewed),
        execution_rate: pct(sent, approved), override_rate: pct(overridden, viewed), retention_avg: ret.length ? Math.round((ret.reduce((a, b) => a + b, 0) / ret.length) * 100) : 0,
        qualified_signal_rate: pct(pos, viewed), meetings, pipeline_usd: pipeline, funnel: funnelFor(list) };
    });

    // weekly reach
    const start = seed.events.reduce((m, e) => (e.ts < m ? e.ts : m), seed.events[0].ts);
    const weeks = Math.max(1, weekOf(today + 'T00:00:00Z', start));
    const eligible = seed.sellers.filter((s) => s.eligible).length;
    const weekly = [];
    for (let w = 0; w < weeks; w++) {
      const act = new Set(seed.events.filter((e) => e.event_type === 'sent' && weekOf(e.ts, start) === w).map((e) => x.recs[e.recommendation_id].seller_id));
      const d = new Date(Date.parse(day(start)) + w * 7 * 864e5).toISOString().slice(0, 10);
      weekly.push({ week_start: d, active_sellers: act.size, eligible, rate: pct(act.size, eligible), _set: Array.from(act) });
    }
    const last = weekly[weekly.length - 1] || { _set: [] }; const prev = weekly[weekly.length - 2] || { _set: [] };
    const repeat = last._set.filter((s) => prev._set.includes(s)).length;
    weekly.forEach((w) => delete w._set);

    const viewedAll = pulseRecs.filter((r) => has(r.id, 'viewed')).length;
    const sentAll = pulseRecs.filter((r) => has(r.id, 'sent')).length;
    const approvedAll = pulseRecs.filter((r) => has(r.id, 'approved')).length;
    const selectedAll = pulseRecs.filter((r) => has(r.id, 'selected')).length;
    const overriddenAll = pulseRecs.filter((r) => has(r.id, 'overridden'));
    const reasons = {};
    for (const e of seed.events) if (e.event_type === 'overridden') reasons[e.meta.reason || 'No reason given'] = (reasons[e.meta.reason || 'No reason given'] || 0) + 1;
    const qualified = pulseRecs.filter((r) => { const s = sigByRec[r.id]; return has(r.id, 'sent') && positive(s) && daysBetween(x.first(r.id, 'sent').ts, s.received_at) <= cfg.signal_window_days; }).length;
    const retAll = seed.events.filter((e) => e.event_type === 'edited' && x.recs[e.recommendation_id].cohort === 'pulse').map((e) => e.meta.retention);

    // signal mix
    const mix = (cohort) => CLASS_ORDER.map((k) => ({ class: k, name: CLASSES[k].name, count: signals.filter((s) => s.cohort === cohort && s.class === k && s.reply_id).length }));
    const posConv = signals.filter((s) => s.cohort === 'pulse' && positive(s));
    const progressed = posConv.filter((s) => (outByRec[s.recommendation_id] || []).length || has(s.recommendation_id, 'followed_up')).length;

    // classification quality vs hand labels
    const labeled = signals.filter((s) => s.label && s.reply_id);
    const quality = CLASS_ORDER.map((k) => {
      const tp = labeled.filter((s) => s.class === k && s.label === k).length;
      const fp = labeled.filter((s) => s.class === k && s.label !== k).length;
      const fn = labeled.filter((s) => s.class !== k && s.label === k).length;
      return { class: k, name: CLASSES[k].name, precision: tp + fp ? Math.round((tp / (tp + fp)) * 100) / 100 : null, recall: tp + fn ? Math.round((tp / (tp + fn)) * 100) / 100 : null, support: tp + fn };
    });
    const correct = labeled.filter((s) => s.class === s.label).length;

    // attribution vs holdout (shadow mode)
    const pulseSent = sentAll;
    const pulseMeet = pulseRecs.filter((r) => (outByRec[r.id] || []).some((o) => o.type === 'meeting')).length;
    const pulsePos = pulseRecs.filter((r) => has(r.id, 'sent') && positive(sigByRec[r.id])).length;
    const holdSent = holdRecs.filter((r) => has(r.id, 'sent_self_sourced')).length;
    const holdMeet = holdRecs.filter((r) => (outByRec[r.id] || []).some((o) => o.type === 'meeting')).length;
    const holdPos = holdRecs.filter((r) => has(r.id, 'sent_self_sourced') && positive(sigByRec[r.id])).length;
    const pulseMeetRate = pulseSent ? pulseMeet / pulseSent : 0; const holdMeetRate = holdSent ? holdMeet / holdSent : 0;
    const pulsePipeline = pulseRecs.reduce((n, r) => n + (outByRec[r.id] || []).filter((o) => o.type === 'opportunity').reduce((m, o) => m + o.amount_usd, 0), 0);
    const assistedPipelineRecs = pulseRecs.filter((r) => has(r.id, 'sent')).length;
    const incrementalMeetings = Math.max(0, Math.round(pulseMeet - pulseSent * holdMeetRate));
    const liftShare = pulseMeetRate > 0 ? Math.max(0, 1 - holdMeetRate / pulseMeetRate) : 0;

    // ROI (productivity only is "verified"; pipeline shown, not counted until closed)
    const roi = cfg.roi_assumptions;
    const minutes = pulseRecs.filter((r) => has(r.id, 'sent')).reduce((n, r) => n + (roi.minutes_saved_per_workflow[r.product_id] || 0), 0);
    const productivityUsd = Math.round((minutes / 60) * roi.loaded_hourly_cost_usd);
    const costUsd = Object.values(roi.monthly_costs_usd).reduce((a, b) => a + b, 0) * roi.months_in_window;
    const netRoi = costUsd ? Math.round(((productivityUsd - costUsd) / costUsd) * 100) : 0;

    const feedback = {};
    for (const s of signals) if (s.class === 'product_feedback' && s.fields.feature_gap) feedback[s.fields.feature_gap.value] = (feedback[s.fields.feature_gap.value] || 0) + 1;

    return {
      demo_today: today,
      north_star: { name: 'Recommendation-to-qualified-signal rate', value: pct(qualified, viewedAll), numerator: qualified, denominator: viewedAll, window_days: cfg.signal_window_days,
        definition: `Recommendations acted on that drew a High-intent or Future-buying reply within ${cfg.signal_window_days} days, divided by recommendations presented` },
      adoption: {
        reach: { eligible_sellers: eligible, weekly, active_last_week: last.active_sellers || 0, repeat_adoption_rate: pct(repeat, last.active_sellers || 0) },
        depth: { products_per_active_seller: Math.round((new Set(pulseRecs.filter((r) => has(r.id, 'sent')).map((r) => r.seller_id + r.product_id)).size / Math.max(1, new Set(pulseRecs.filter((r) => has(r.id, 'sent')).map((r) => r.seller_id)).size)) * 10) / 10 },
        acceptance: { presented: viewedAll, acceptance_rate: pct(selectedAll, viewedAll), rec_to_action_rate: pct(sentAll, viewedAll), override_rate: pct(overriddenAll.length, viewedAll),
          override_reasons: Object.entries(reasons).map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count), retention_avg: retAll.length ? Math.round((retAll.reduce((a, b) => a + b, 0) / retAll.length) * 100) : 0 },
        execution: { approved: approvedAll, sent: sentAll, execution_rate: pct(sentAll, approvedAll), stalled: stalls.length },
        funnel: funnelFor(pulseRecs), by_product: byProduct,
      },
      signals: { mix_pulse: mix('pulse'), mix_holdout: mix('holdout'), total: signals.length, needs_review: signals.filter((s) => s.status === 'needs_review').length,
        awaiting_decision: signals.filter((s) => s.status === 'awaiting_decision').length, signal_conversion: pct(progressed, posConv.length),
        product_feedback: Object.entries(feedback).map(([theme, count]) => ({ theme, count })).sort((a, b) => b.count - a.count),
        quality: { per_class: quality, accuracy: labeled.length ? Math.round((correct / labeled.length) * 100) / 100 : null, labeled: labeled.length, unsupported_claims_shown: 0,
          silence_scored_negative: signals.filter((s) => !s.text && s.class === 'negative').length,
          validator_rejections: signals.filter((s) => s.validator.attempts > 1).length } },
      impact: {
        meetings: seed.outcomes.filter((o) => o.type === 'meeting' && x.recs[o.recommendation_id].cohort === 'pulse').length,
        opportunities: seed.outcomes.filter((o) => o.type === 'opportunity' && x.recs[o.recommendation_id].cohort === 'pulse').length,
        pipeline_usd: pulsePipeline,
        attribution: {
          assisted: { label: 'AI-assisted', definition: 'A tracked recommendation was part of the workflow', workflows: assistedPipelineRecs },
          influenced: { label: 'AI-influenced', definition: 'A meeting or opportunity followed the acted-on recommendation', meetings: pulseMeet, pipeline_usd: pulsePipeline },
          attributable: { label: 'AI-attributable', definition: 'Meetings above what the holdout cohort rate predicts (shadow mode)', meetings: incrementalMeetings, pipeline_usd: Math.round(pulsePipeline * liftShare),
            caveat: holdSent < 50 ? `Small holdout (${holdSent} sends): treat as directional` : null },
          cohorts: { pulse: { sent: pulseSent, meetings: pulseMeet, meeting_rate: pct(pulseMeet, pulseSent), positive_reply_rate: pct(pulsePos, pulseSent) },
            holdout: { sent: holdSent, meetings: holdMeet, meeting_rate: pct(holdMeet, holdSent), positive_reply_rate: pct(holdPos, holdSent) } },
        },
        roi: { label: roi.label, minutes_saved: minutes, productivity_usd: productivityUsd, cost_usd: costUsd, net_roi_pct: netRoi, months: roi.months_in_window,
          note: 'Verified benefit counts productivity only. Pipeline is shown but not counted until it closes.' },
      },
    };
  }

  return { ENGINE_VERSION, CLASSES, CLASS_ORDER, PRODUCT_NAMES, classifyReply, validate, extractRules, run, fnv };
});
