/*
 * GTM Pulse Feedback Loop: turns what Pulse measured into reviewable, capped change proposals for
 * Account Focus (industry priority), Buying Group Intelligence (persona weights) and SalesLore (play weights),
 * then reviews live canaries (treated vs control) to recommend keep or roll back.
 *
 * Nothing here changes anything. It proposes; the owner approves; approval becomes a hand-off record.
 * Runs in Node and in the browser (same code builds fixtures, Postgres runs and the static demo).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PulseLoop = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PRODUCT_NAMES = { account_focus: 'Account Focus', bgi: 'Buying Group Intelligence', saleslore: 'SalesLore', gtm_orbit: 'GTM Orbit' };
  const METRIC = {
    account_focus: { name: 'positive-reply rate', of: 'outreach sent', num: (r) => r.acted && r.outcome === 'positive', den: (r) => r.acted },
    bgi: { name: 'positive replies per contact recommended', of: 'contacts recommended', num: (r) => r.outcome === 'positive', den: (r) => r.presented },
    saleslore: { name: 'meeting rate', of: 'plays used', num: (r) => r.outcome === 'meeting', den: (r) => r.acted },
  };

  const r2 = (x) => Math.round(x * 100) / 100;
  const pct = (x) => Math.round(x * 1000) / 10;
  function wilson(k, n, z) {
    if (!n) return [0, 1];
    const p = k / n; const d = 1 + (z * z) / n;
    const c = (p + (z * z) / (2 * n)) / d;
    const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
    return [Math.max(0, c - h), Math.min(1, c + h)];
  }
  function label(param) {
    const [kind, rest] = param.split(':');
    if (kind === 'industry') return `${rest} accounts`;
    if (kind === 'persona') { const [ind, per] = rest.split('|'); return ind === '*' ? `${per} (all industries)` : `${per} in ${ind}`; }
    if (kind === 'play') { const [ind, play] = rest.split('|'); return `"${play}" play in ${ind}`; }
    if (kind === 'cadence') return 'Follow-up cadence (days)';
    return param;
  }
  const personaName = (param) => (param.startsWith('persona:') ? param.split('|')[1] : null);

  function computeLoop(seed, pulseOut) {
    const policy = seed.config.loop_policy; const R = policy.rules; const today = seed.config.demo_today;
    const owners = seed.owners || [];
    const ownerFor = (product) => (owners.find((o) => o.owns.includes(product)) || {}).id || null;
    const obs = seed.loop_observations || [];
    const used = obs.filter((o) => o.cohort === 'pulse' && !o.param.startsWith('contact_source:'));
    const excludedHoldout = obs.filter((o) => o.cohort !== 'pulse').length;

    const proposals = []; const needsData = []; const blocked = []; const steady = [];
    for (const product of ['bgi', 'account_focus', 'saleslore']) {
      const M = METRIC[product];
      const rows = used.filter((o) => o.product === product);
      const params = Array.from(new Set(rows.map((o) => o.param)));
      const groupKey = (p) => (product === 'saleslore' ? p.split('|')[0] : product); // plays compare within an industry
      for (const param of params) {
        const mine = rows.filter((o) => o.param === param);
        const peers = rows.filter((o) => groupKey(o.param) === groupKey(param));
        const n = mine.filter(M.den).length; const k = mine.filter(M.num).length;
        const N = peers.filter(M.den).length; const K = peers.filter(M.num).length;
        const base = N ? K / N : 0; const rate = n ? k / n : 0;
        const [lo, hi] = wilson(k, n, R.z);
        const current = (policy.weights[product] || {})[param] ?? 1.0;
        const overrides = {};
        for (const o of mine) if (o.overridden) overrides[o.overridden] = (overrides[o.overridden] || 0) + 1;
        const ev = { metric: M.name, of: M.of, n, k, rate_pct: pct(rate), baseline_pct: pct(base), interval_pct: [pct(lo), pct(hi)],
          overrides: Object.entries(overrides).map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count) };
        const sampleOK = mine.filter((o) => o.presented).length >= R.min_sample && n >= Math.min(R.min_sample, 10);
        if (!sampleOK) { needsData.push({ id: `FL-N-${param}`, product, product_name: PRODUCT_NAMES[product], param, label: label(param), evidence: ev, needed: R.min_sample - mine.filter((o) => o.presented).length }); continue; }
        const up = lo > base; const down = hi < base;
        if (!up && !down) { steady.push({ product, param, label: label(param), evidence: ev }); continue; }
        const raw = ((rate - base) / (base || 1)) * R.damping;
        const step = Math.max(-R.max_step, Math.min(R.max_step, raw));
        const proposed = r2(current * (1 + step));
        // evidence: buyer quotes (observations + matching Pulse signals), override reasons, observation IDs
        const quotes = mine.filter((o) => o.quote).map((o) => ({ quote: o.quote, account: o.account, evidence_id: o.evidence_id }));
        // buyers asking for this persona in GTM Pulse: supporting evidence for a promotion, counter-evidence for a demotion
        const per = personaName(param); const counter = [];
        if (per && pulseOut) {
          for (const s of pulseOut.signals) {
            const st = s.fields && s.fields.stakeholder;
            if (!st || !st.value.startsWith(per)) continue;
            const q = { quote: st.quote, account: s.account, evidence_id: s.evidence_id, from: 'GTM Pulse signal' };
            if (rate > base) quotes.unshift(q); else counter.push(q);
          }
        }
        const evIds = Array.from(new Set([...quotes.map((q) => q.evidence_id), ...mine.filter((o) => o.overridden || o.outcome !== 'none').map((o) => o.evidence_id)]));
        ev.quotes = quotes.slice(0, 4); ev.counter_evidence = counter.slice(0, 3); ev.evidence_ids = evIds.slice(0, 12); ev.evidence_count = evIds.length;
        const prot = (policy.protected || []).find((p) => p.product === product && p.param === param);
        const checks = [
          { name: `Sample of ${R.min_sample}+`, ok: true, detail: `${mine.filter((o) => o.presented).length} recommendations` },
          { name: `${R.min_evidence}+ evidence IDs`, ok: evIds.length >= R.min_evidence, detail: `${evIds.length} on file` },
          { name: 'Interval clears baseline (80% interval)', ok: true, detail: `${pct(lo)}–${pct(hi)}% vs ${pct(base)}%` },
          { name: `Step within ±${Math.round(R.max_step * 100)}%`, ok: Math.abs(raw) <= R.max_step, warn: Math.abs(raw) > R.max_step, detail: Math.abs(raw) > R.max_step ? `capped from ${raw > 0 ? '+' : ''}${Math.round(raw * 100)}%` : `${step > 0 ? '+' : ''}${Math.round(step * 100)}%` },
          { name: 'Not a protected segment', ok: !prot, detail: prot ? prot.reason : 'no floor applies' },
          { name: 'Holdout evidence excluded', ok: true, detail: `${excludedHoldout} holdout observations left out` },
        ];
        if (evIds.length < R.min_evidence) { blocked.push({ id: `FL-B-${param}`, product, product_name: PRODUCT_NAMES[product], param, label: label(param), reason: 'Fewer than 3 evidence IDs', evidence: ev, would_be: { from: current, to: proposed } }); continue; }
        if (prot && proposed < prot.floor) { blocked.push({ id: `FL-B-${param}`, product, product_name: PRODUCT_NAMES[product], param, label: label(param), reason: prot.reason, evidence: ev, checks, would_be: { from: current, to: proposed } }); continue; }
        const dir = step > 0 ? 'Promote' : 'Demote';
        const id = `FL-P${String(proposals.length + 1).padStart(2, '0')}`;
        const why = product === 'bgi'
          ? `${label(param)}: ${pct(rate)}% ${M.name} vs ${pct(base)}% baseline${ev.overrides.length ? `; overridden ${ev.overrides.map((o) => `${o.count}× "${o.reason}"`).join(', ')}` : ''}`
          : `${label(param)}: ${pct(rate)}% ${M.name} vs ${pct(base)}% baseline (n=${n})`;
        proposals.push({
          id, kind: 'proposal', product, product_name: PRODUCT_NAMES[product], param, label: label(param), direction: dir,
          current, proposed, step_pct: Math.round(step * 100), uncapped_step_pct: Math.round(raw * 100), capped: Math.abs(raw) > R.max_step,
          owner_id: ownerFor(product), seller_id: ownerFor(product), account: label(param), why, evidence: ev, checks, status: 'awaiting_decision',
          actions: [{ id: `${id}-A1`, kind: 'apply_change', label: `${dir} ${label(param)}: weight ${current.toFixed(2)} → ${proposed.toFixed(2)} on a ${Math.round(R.canary_share * 100)}% canary`, target: product, target_name: PRODUCT_NAMES[product] }],
        });
      }
    }

    // data problems are fixed at the source, never learned from
    const dataFixes = [];
    const left = obs.filter((o) => o.overridden === 'Contact left the company' && o.param.startsWith('contact_source:'));
    if (left.length >= 10) {
      const bySrc = {}; for (const o of left) bySrc[o.param.split(':')[1]] = (bySrc[o.param.split(':')[1]] || 0) + 1;
      const [src, cnt] = Object.entries(bySrc).sort((a, b) => b[1] - a[1])[0];
      if (cnt / left.length >= 0.7) {
        const id = 'FL-D01';
        dataFixes.push({ id, kind: 'data_fix', product: 'bgi', product_name: PRODUCT_NAMES.bgi, label: `Stale contacts from ${src}`, owner_id: ownerFor('bgi'), seller_id: ownerFor('bgi'), account: `Contacts from ${src}`,
          why: `${cnt} of ${left.length} "Contact left the company" overrides came from ${src}. This is a data problem, so persona weights are left alone.`,
          evidence: { by_source: Object.entries(bySrc).map(([source, count]) => ({ source, count })), evidence_ids: left.filter((o) => o.param.endsWith(src)).slice(0, 8).map((o) => o.evidence_id), evidence_count: cnt },
          status: 'awaiting_decision', actions: [{ id: `${id}-A1`, kind: 'data_fix', label: `Ask BGI to re-verify contacts sourced from ${src} before they are recommended again`, target: 'bgi', target_name: PRODUCT_NAMES.bgi }] });
      }
    }

    // canary reviews: treated vs control
    const canaryReviews = [];
    for (const c of seed.loop_changes || []) {
      const rows = (seed.canary_observations || []).filter((o) => o.change_id === c.id);
      const t = rows.filter((o) => o.arm === 'treated'); const ctl = rows.filter((o) => o.arm === 'control');
      const pt = t.filter((o) => o.positive).length / (t.length || 1); const pc = ctl.filter((o) => o.positive).length / (ctl.length || 1);
      const diff = pt - pc; const se = Math.sqrt((pt * (1 - pt)) / (t.length || 1) + (pc * (1 - pc)) / (ctl.length || 1));
      const lo = diff - R.z * se; const hi = diff + R.z * se;
      const days = Math.round((Date.parse(today) - Date.parse(c.approved_at)) / 864e5);
      const ready = days >= R.canary_min_days;
      const verdict = !ready ? 'wait' : lo > 0 ? 'keep' : 'roll_back';
      const id = `FL-C-${c.id}`;
      const act = verdict === 'keep'
        ? { kind: 'keep_change', label: `Keep ${c.id}: make ${label(c.param)} = ${c.to} the default for everyone` }
        : { kind: 'roll_back', label: `Roll back ${c.id}: restore ${label(c.param)} to ${c.from}` };
      canaryReviews.push({ id, kind: 'canary', change_id: c.id, product: c.product, product_name: PRODUCT_NAMES[c.product], param: c.param, label: label(c.param), from: c.from, to: c.to,
        approved_at: c.approved_at, days_live: days, owner_id: ownerFor(c.product), seller_id: ownerFor(c.product), account: `${c.id} · ${label(c.param)}`,
        treated: { n: t.length, rate_pct: pct(pt) }, control: { n: ctl.length, rate_pct: pct(pc) }, diff_pts: pct(diff), interval_pts: [pct(lo), pct(hi)], verdict,
        why: verdict === 'keep' ? `Treated beat control by ${pct(diff)} points (80% interval ${pct(lo)} to ${pct(hi)}).` : verdict === 'roll_back' ? `No lift: treated ${pct(pt)}% vs control ${pct(pc)}% (80% interval ${pct(lo)} to ${pct(hi)} points).` : `Live ${days} days; review after ${R.canary_min_days}.`,
        evidence: { evidence_ids: rows.slice(0, 6).map((o) => o.evidence_id), evidence_count: rows.length },
        status: verdict === 'wait' ? 'waiting' : 'awaiting_decision',
        actions: verdict === 'wait' ? [] : [{ id: `${id}-A1`, kind: act.kind, label: act.label, target: c.product, target_name: PRODUCT_NAMES[c.product] }] });
    }

    const kept = canaryReviews.filter((c) => c.verdict === 'keep');
    const reviewed = canaryReviews.filter((c) => c.verdict !== 'wait');
    return {
      policy: { version: policy.version, approved_at: policy.approved_at, rules: R, protected: policy.protected },
      owners, proposals, needs_more_data: needsData, blocked, data_fixes: dataFixes, canary_reviews: canaryReviews, steady,
      excluded_holdout: excludedHoldout,
      metrics: {
        north_star: { name: 'Lift from approved changes', value_pts: reviewed.length ? pct(reviewed.reduce((a, c) => a + c.diff_pts / 100, 0) / reviewed.length) : null,
          definition: 'Average treated minus control positive-reply rate, for canaries live 21+ days' },
        proposals: proposals.length, needs_more_data: needsData.length, blocked: blocked.length, data_fixes: dataFixes.length,
        canaries_reviewed: reviewed.length, keep: kept.length, roll_back: reviewed.length - kept.length,
        proposals_without_3_evidence: proposals.filter((p) => p.evidence.evidence_count < R.min_evidence).length,
      },
    };
  }

  return { computeLoop, wilson, label };
});
