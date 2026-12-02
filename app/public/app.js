/* GTM Pulse console. Runs against the API (live or offline server) or, in the static demo, against an embedded run. */
{
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString('en-US');
  const usd = (n) => (n >= 1000 ? '$' + (Math.round(n / 100) / 10).toLocaleString('en-US') + 'K' : '$' + fmt(n));
  const day = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const KEY = { high_intent: 'high', future_buying: 'future', conditional: 'conditional', negative: 'negative', product_feedback: 'feedback', insufficient: 'insufficient' };
  const col = (cls) => `var(--c-${KEY[cls] || 'insufficient'})`;
  const STAGE_NAMES = { viewed: 'Viewed', selected: 'Selected', generated: 'Generated', approved: 'Approved', sent: 'Sent', replied: 'Buyer replied', followed_up: 'Followed up', outcome: 'Meeting or opp' };
  const FIELD_NAMES = { meeting: 'Meeting', stakeholder: 'Stakeholder', timing: 'Timing', budget: 'Budget', requirement: 'Requirement', objection: 'Objection', feature_gap: 'Feature gap' };
  const STATIC = !!window.PULSE_FIXTURE;
  let S = null; let sel = null; let productFilter = 'all'; let classFilter = 'all';
  let viewAs = null;

  // ------------------------------------------------------------ data access
  const api = {
    async load() {
      if (STATIC) {
        const f = window.PULSE_FIXTURE;
        return Object.assign({ mode: 'static', decisions: [], handoffs: [] }, f, { audit: f.audit.slice() });
      }
      const r = await fetch('api/state'); if (!r.ok) throw new Error('Could not load state: ' + r.status);
      return r.json();
    },
    async decide(body) {
      if (STATIC) {
        const items = window.PulseDecisions.indexItems(S);
        const p = window.PulseDecisions.plan(items, S.decisions, Object.assign({ now: new Date().toISOString() }, body));
        if (p.error) return { ok: false, error: p.error };
        if (!p.duplicate) {
          S.decisions.push(p.decision); if (p.handoff) S.handoffs.push(p.handoff);
          S.audit.push({ seq: S.audit.length + 1, actor: body.actor_id, event_type: 'decision_' + p.decision.decision, detail: { action_id: body.action_id, handoff: p.handoff && p.handoff.handoff_id } });
        }
        return { ok: true, decision: p.decision, handoff: p.handoff, duplicate: !!p.duplicate };
      }
      const r = await fetch('api/decisions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return { ok: false, error: j.error || 'Request failed (' + r.status + ')' };
      S.decisions = j.decisions || S.decisions; S.handoffs = j.handoffs || S.handoffs; if (j.audit) S.audit = j.audit;
      return Object.assign({ ok: true }, j);
    },
  };

  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 3200); }
  const sellerName = (id) => (S.sellers.find((s) => s.id === id) || {}).name || id;
  const decisionFor = (actionId) => S.decisions.find((d) => d.action_id === actionId);
  const handoffFor = (actionId) => S.handoffs.find((h) => h.handoff_id === 'H-' + actionId);

  // ------------------------------------------------------------ hero band
  function renderHero() {
    const m = S.metrics;
    const c = m.impact.attribution.cohorts;
    $('#headline').textContent = `${m.north_star.numerator} of ${fmt(m.north_star.denominator)} recommendations drew a buying signal`;
    const awaiting = S.signals.filter((s) => s.status === 'awaiting_decision').length + S.stalls.filter((s) => s.hero_n).length + S.stale_contacts.length;
    $('#figs').innerHTML = [
      [`${m.north_star.value}%`, `North star: recommendation to qualified signal within ${m.north_star.window_days} days`, ''],
      [`${c.pulse.positive_reply_rate}% vs ${c.holdout.positive_reply_rate}%`, 'Positive reply rate: Pulse-tracked vs holdout sends', ''],
      [`${awaiting}`, 'Items awaiting a seller decision', 'hot'],
      [`${m.impact.attribution.influenced.meetings} · ${usd(m.impact.attribution.influenced.pipeline_usd)}`, 'Meetings and pipeline influenced (not attributable)', ''],
    ].map(([b, s, k]) => `<div class="figbox ${k}"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join('');
    $('#legend').innerHTML = window.PULSE_CLASSES.map((k) => `<span><i style="background:${col(k)}"></i>${esc(className(k))}</span>`).join('');
    drawStrip();
  }
  const className = (k) => ({ high_intent: 'High intent', future_buying: 'Future buying', conditional: 'Conditional', negative: 'Negative', product_feedback: 'Product feedback', insufficient: 'Insufficient evidence' }[k]);
  const HEIGHT = { high_intent: 1, future_buying: 0.68, conditional: 0.36, product_feedback: -0.3, negative: -0.62, insufficient: 0.14 };

  const strip = $('#strip'); const stripFig = $('#stripFig');
  function drawStrip() {
    const W = stripFig.clientWidth; const H = stripFig.clientHeight; if (!W) return;
    const sigs = S.signals.filter((s) => s.cohort === 'pulse').slice().sort((a, b) => a.received_at.localeCompare(b.received_at));
    const t0 = Date.parse(S.metrics.adoption.reach.weekly[0].week_start); const t1 = Date.parse(S.metrics.demo_today) + 864e5;
    const L = 8, R = 8, top = 16, bot = 26; const mid = top + (H - top - bot) * 0.55; const amp = (H - top - bot) * 0.5;
    const X = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
    let d = `M${L} ${mid}`; const dots = [];
    for (const s of sigs) {
      const x = X(Date.parse(s.received_at)); const h = HEIGHT[s.class] * amp;
      d += ` L${(x - 9).toFixed(1)} ${mid} L${(x - 5).toFixed(1)} ${(mid + h * 0.18).toFixed(1)} L${x.toFixed(1)} ${(mid - h).toFixed(1)} L${(x + 5).toFixed(1)} ${(mid + h * 0.28).toFixed(1)} L${(x + 9).toFixed(1)} ${mid}`;
      dots.push(`<circle cx="${x.toFixed(1)}" cy="${(mid - h).toFixed(1)}" r="${s.hero_n ? 6 : 4.2}" fill="${col(s.class)}" stroke="#0f2a44" stroke-width="2"><title>${esc(s.account)}: ${esc(s.class_name)} (${day(s.received_at)})</title></circle>`);
    }
    d += ` L${W - R} ${mid}`;
    const ticks = S.metrics.adoption.reach.weekly.map((w, i) => (W < 520 && i % 2) ? '' : `<text x="${X(Date.parse(w.week_start)).toFixed(1)}" y="${H - 6}" fill="#9fb8cf" font-size="12">${esc(day(w.week_start + 'T00:00:00Z'))}</text>`).join('');
    strip.innerHTML = `<line x1="${L}" x2="${W - R}" y1="${mid}" y2="${mid}" stroke="#2c4a68" stroke-dasharray="3 5"/><path d="${d}" fill="none" stroke="#e7f2fb" stroke-width="1.6" stroke-linejoin="round" opacity=".9"/>${dots.join('')}${ticks}`;
  }
  const stripObs = new ResizeObserver(() => S && drawStrip());

  // ------------------------------------------------------------ inbox
  function inboxItems() {
    const groups = [
      ['Awaiting a decision', S.signals.filter((s) => s.status === 'awaiting_decision').map((s) => ({ kind: 'signal', id: s.id, o: s }))],
      ['Needs human review', S.signals.filter((s) => s.status === 'needs_review').map((s) => ({ kind: 'signal', id: s.id, o: s }))],
      ['Generated, not adopted', S.stalls.filter((s) => s.hero_n || s.days_waiting <= 14).map((s) => ({ kind: 'stall', id: s.id, o: s }))],
      ['Stale contact data', S.stale_contacts.map((s) => ({ kind: 'stale', id: s.id, o: s }))],
    ];
    return groups.filter(([, l]) => l.length);
  }
  function renderList() {
    const html = inboxItems().map(([g, l]) => `<div class="group"><span>${esc(g)}</span><span>${l.length}</span></div>` + l.map((it) => {
      const o = it.o; const k = it.kind === 'signal' ? col(o.class) : it.kind === 'stall' ? 'var(--warn)' : 'var(--c-negative)';
      const title = o.account; const sub = it.kind === 'signal' ? (o.text ? o.text : o.evidence[0]) : it.kind === 'stall' ? `Approved ${o.days_waiting} days ago, never sent` : 'Contact bounced: ' + o.contact;
      const tagline = it.kind === 'signal' ? o.class_name : it.kind === 'stall' ? 'Stalled outreach' : 'Stale contact';
      const decided = (it.kind === 'signal' ? o.actions : [o.action]).every((a) => decisionFor(a.id));
      return `<button class="item" role="option" data-id="${esc(it.id)}" aria-selected="${sel === it.id}"><span class="bar" style="background:${k}"></span><span><span class="t">${esc(title)}</span><span class="s">${esc(tagline)} · ${esc(sub)}</span></span><span class="m">${decided ? '<b style="color:var(--ok)">Done</b><br>' : ''}${esc(sellerName(o.seller_id).split(' ')[0])}<br>${esc(day(o.received_at || o.approved_at))}</span></button>`;
    }).join('')).join('');
    $('#list').innerHTML = html || '<div class="empty">No signals in this run.</div>';
  }
  function findItem(id) {
    let o = S.signals.find((s) => s.id === id); if (o) return { kind: 'signal', o };
    o = S.stalls.find((s) => s.id === id); if (o) return { kind: 'stall', o };
    o = S.stale_contacts.find((s) => s.id === id); if (o) return { kind: 'stale', o };
    return null;
  }

  function highlight(text, fields) {
    let out = esc(text);
    const seen = new Set();
    for (const [k, v] of Object.entries(fields)) {
      if (!v.quote || seen.has(v.quote)) continue; seen.add(v.quote);
      const q = esc(v.quote); const kk = k === 'objection' ? 'negative' : k === 'feature_gap' ? 'feedback' : k === 'requirement' ? 'conditional' : (k === 'timing' || k === 'budget') ? 'future' : 'high';
      out = out.replace(q, `<mark style="--k:var(--c-${kk})" title="Evidence for ${esc(FIELD_NAMES[k] || k)}">${q}</mark>`);
    }
    return out;
  }

  function railFor(it) {
    const o = it.o; const acts = it.kind === 'signal' ? o.actions : [o.action];
    const anyDecided = acts.some((a) => decisionFor(a.id)); const handed = acts.some((a) => handoffFor(a.id));
    const rejected = it.kind === 'signal' && o.validator.attempts > 1;
    const steps = [
      ['Capture', it.kind === 'signal' ? (o.channel === 'meeting_note' ? 'Meeting note' : o.channel === 'email_opens' ? 'Opens only' : 'Email reply') : it.kind === 'stall' ? 'Seller funnel' : 'Bounce'],
      ['Classify', it.kind === 'signal' ? o.class_name : it.kind === 'stall' ? 'Not adopted' : 'Stale data'],
      ['Validate', it.kind === 'signal' ? (rejected ? `Rejected, retry ${o.validator.attempts - 1}` : 'Quotes check out') : 'Evidence on file'],
      ['Recommend', `${acts.length} action${acts.length > 1 ? 's' : ''}`],
      ['Approve', anyDecided ? 'Owner decided' : 'Waiting on owner'],
      ['Hand off', handed ? 'Sent to product' : 'Nothing sent'],
    ];
    return `<div class="rail" id="rail">${steps.map(([b, s], i) => `<div class="step" data-i="${i}" data-state="${i < 4 ? (i === 2 && rejected ? 'warn' : 'lit') : i === 4 ? (anyDecided ? 'lit' : 'wait') : (handed ? 'lit' : '')}"><b>${esc(b)}</b>${esc(s)}</div>`).join('')}</div>`;
  }
  function animateRail() {
    const steps = [...document.querySelectorAll('#rail .step')];
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    steps.forEach((st, i) => { const go = () => { if (st.dataset.state) st.classList.add(st.dataset.state); }; if (reduce) go(); else setTimeout(go, 120 * i); });
  }

  function actionRows(it, acts) {
    const owner = it.o.seller_id; const canAct = viewAs === owner;
    return acts.map((a) => {
      const d = decisionFor(a.id); const h = handoffFor(a.id);
      const chip = `<span class="chip">${esc(a.target_name || a.target)}</span>`;
      if (d) {
        return `<div class="act"><div class="row"><span class="lbl">${esc(d.label)}</span>${chip}</div><div class="done"><b>${esc(d.decision[0].toUpperCase() + d.decision.slice(1))}</b> by ${esc(sellerName(d.actor_id))}${d.reason ? ' · ' + esc(d.reason) : ''}${h ? ` · hand-off <b>${esc(h.handoff_id)}</b> to ${esc(h.target_name || h.target_product)}` : ' · nothing handed off'}</div></div>`;
      }
      const dis = canAct ? '' : 'disabled';
      return `<div class="act" data-action="${esc(a.id)}"><div class="row"><span class="lbl">${esc(a.label)}</span>${chip}</div>
        <div class="row"><button class="btn go" data-do="approved" ${dis}>Approve</button><button class="btn" data-do="edit" ${dis}>Edit</button><button class="btn" data-do="dismiss" ${dis}>Dismiss</button></div>
        <div class="row editor" hidden><input type="text" aria-label="Edit action" value="${esc(a.label)}" style="flex:1 1 260px"><button class="btn go" data-do="edited">Save and approve</button></div>
        <div class="row dismisser" hidden><select aria-label="Reason">${window.PulseDecisions.DISMISS_REASONS.map((r) => `<option>${esc(r)}</option>`).join('')}</select><button class="btn" data-do="dismissed">Confirm dismiss</button></div></div>`;
    }).join('') + (canAct ? '' : `<div class="owner">Only ${String(it.o.id || '').startsWith('FL-') ? 'the owner of these settings' : 'the account owner'}, ${esc(sellerName(owner))}, can approve ${acts.length > 1 ? 'these' : 'this'}. Switch “Viewing as” to act.</div>`);
  }

  function renderDetail() {
    const it = findItem(sel); const el = $('#detail');
    if (!it) { el.innerHTML = '<div class="empty">Pick an item on the left.</div>'; return; }
    const o = it.o;
    if (it.kind === 'signal') {
      const f = o.fields; const rows = Object.entries(f);
      const vlog = o.validator.log.map((l) => l.ok ? `<div>Attempt ${l.attempt}: every field is backed by the buyer's words.</div>` : `<div>Attempt ${l.attempt}: rejected ${l.rejected.map((r) => `<s>${esc(FIELD_NAMES[r.field] || r.field)} = “${esc(r.value)}”</s> (${esc(r.reason)}${r.claimed_quote ? `: claimed “${esc(r.claimed_quote)}”` : ''})`).join('; ')}</div>`).join('');
      el.innerHTML = `<div class="dhead"><div><h2>${esc(o.account)}</h2><div class="meta">${esc(o.contact)}, ${esc(o.title)} · owner ${esc(o.seller)} · ${esc(o.segment)} · ${esc(day(o.received_at))}</div></div>
        <span class="chip solid" style="background:${col(o.class)}">${esc(o.class_name)}</span></div>
        ${railFor(it)}
        <blockquote style="--k:${col(o.class)}">${o.text ? highlight(o.text, f) : `<em>${esc(o.evidence[0])}. Silence and opens are not scored as negative.</em>`}</blockquote>
        <div class="meta">Source ${esc(o.channel.replace('_', ' '))} · evidence ${esc(o.evidence_id)} · recommendation ${esc(o.recommendation_id)} from ${esc(window.PULSE_PRODUCTS[o.product_id] || o.product_id)}</div>
        <div class="cols"><div>
          <h3>What the buyer told us</h3>
          ${rows.length ? `<div class="scroll"><table><thead><tr><th>Signal</th><th>Value</th><th>Backed by</th></tr></thead><tbody>${rows.map(([k, v]) => `<tr><td>${esc(FIELD_NAMES[k] || k)}</td><td><b>${esc(v.value)}</b></td><td>“${esc(v.quote)}”</td></tr>`).join('')}</tbody></table></div>` : '<p class="note">No field could be backed by a quote, so nothing is claimed.</p>'}
          <p class="note">Secondary: ${o.secondary.length ? o.secondary.map((x) => esc(x.replace('_', ' '))).join(', ') : 'none'} · sentiment ${esc(o.sentiment)} · urgency ${esc(o.urgency)}</p>
        </div><div>
          <h3>Confidence ${Math.round(o.confidence * 100)}%</h3>
          <div class="meter"><i style="width:${Math.round(o.confidence * 100)}%;background:${o.review_required ? 'var(--warn)' : col(o.class)}"></i></div>
          <p class="note">How sure the classifier is about the class, not the chance the deal closes.${o.review_required ? ' Below the review line or insufficient evidence, so a person checks it first.' : ''}</p>
          <h3 style="margin-top:14px">Validator</h3><div class="vlog">${vlog}</div>
        </div></div>
        <h3 style="margin-top:22px">Next best actions</h3><p class="note">Approving creates a hand-off to the product that owns the next step. Pulse never contacts the buyer.</p>
        <div class="actions">${actionRows(it, o.actions)}</div>
        ${o.proves ? `<p class="note" style="margin-top:14px">Demo record ${o.hero_n}: ${esc(o.proves)}</p>` : ''}`;
    } else if (it.kind === 'stall') {
      el.innerHTML = `<div class="dhead"><div><h2>${esc(o.account)}</h2><div class="meta">Owner ${esc(o.seller)} · approved ${esc(day(o.approved_at))} · ${o.days_waiting} days waiting</div></div><span class="chip solid" style="background:var(--warn);color:#1b1100">Generated, not adopted</span></div>
        ${railFor(it)}<blockquote style="--k:var(--warn)">${esc(o.summary)}. The draft was approved but never sent.</blockquote>
        <p class="note">Generated is not adopted. Pulse counts an outreach as adopted only when it is sent and followed up. Evidence ${esc(o.evidence_id)}.</p>
        <h3 style="margin-top:18px">Next best action</h3><div class="actions">${actionRows(it, [o.action])}</div>
        ${o.hero_n ? `<p class="note" style="margin-top:14px">Demo record ${o.hero_n}: this proves that approved but unsent outreach is not counted as adoption.</p>` : ''}`;
    } else {
      el.innerHTML = `<div class="dhead"><div><h2>${esc(o.account)}</h2><div class="meta">${esc(o.contact)}, ${esc(o.title)} · owner ${esc(sellerName(o.seller_id))} · ${esc(day(o.received_at))}</div></div><span class="chip solid" style="background:var(--c-negative)">Stale contact</span></div>
        ${railFor(it)}<blockquote style="--k:var(--c-negative)">${esc(o.detail)}</blockquote>
        <p class="note">A bounce says nothing about buying intent, so no signal is claimed. Evidence ${esc(o.evidence_id)}.</p>
        <h3 style="margin-top:18px">Next best action</h3><div class="actions">${actionRows(it, [o.action])}</div>
        ${o.hero_n ? `<p class="note" style="margin-top:14px">Demo record ${o.hero_n}: stale data goes back to BGI for a replacement contact.</p>` : ''}`;
    }
    animateRail();
  }

  $('#list').addEventListener('click', (e) => { const b = e.target.closest('.item'); if (!b) return; sel = b.dataset.id; renderList(); renderDetail(); if (innerWidth < 900) $('#detail').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  async function onDecide(e) {
    const b = e.target.closest('button[data-do]'); if (!b || b.disabled) return;
    const box = b.closest('.act'); const actionId = box.dataset.action; const what = b.dataset.do;
    const itemId = (b.closest('[data-item]') || {}).dataset ? b.closest('[data-item]').dataset.item : sel;
    if (what === 'edit') { box.querySelector('.editor').hidden = false; box.querySelector('.dismisser').hidden = true; box.querySelector('.editor input').focus(); return; }
    if (what === 'dismiss') { box.querySelector('.dismisser').hidden = false; box.querySelector('.editor').hidden = true; return; }
    const body = { item_id: itemId, action_id: actionId, decision: what, actor_id: viewAs };
    if (what === 'edited') body.edited_label = box.querySelector('.editor input').value;
    if (what === 'dismissed') body.reason = box.querySelector('.dismisser select').value;
    b.disabled = true;
    const r = await api.decide(body);
    if (!r.ok) { toast(r.error); b.disabled = false; return; }
    toast(r.handoff ? `${r.decision.decision === 'edited' ? 'Edited and approved' : 'Approved'}. Hand-off ${r.handoff.handoff_id} sent to ${r.handoff.target_name || r.handoff.target_product}${r.handoff.payload && r.handoff.payload.canary ? ' as a 50% canary' : ''}.` : r.duplicate ? 'Already decided. Nothing changed.' : `Recorded: ${r.decision.decision}.`);
    renderList(); renderDetail(); renderHow(); renderLoop();
  }
  $('#detail').addEventListener('click', onDecide);
  $('#loop').addEventListener('click', onDecide);

  // ------------------------------------------------------------ adoption
  function renderAdoption() {
    const A = S.metrics.adoption;
    const prods = A.by_product;
    const p = productFilter === 'all' ? null : prods.find((x) => x.product_id === productFilter);
    const funnel = p ? p.funnel : A.funnel; const top = funnel[0].count || 1;
    const k = p ? [[p.acceptance_rate + '%', 'Acceptance: selected ÷ presented'], [p.rec_to_action_rate + '%', 'Recommendation to action: sent ÷ presented'], [p.execution_rate + '%', 'Execution: sent ÷ approved'], [p.retention_avg + '%', 'AI text kept in the sent version'], [p.override_rate + '%', 'Override rate'], [p.qualified_signal_rate + '%', 'Drew a qualified buyer signal']]
      : [[A.acceptance.acceptance_rate + '%', 'Acceptance: selected ÷ presented'], [A.acceptance.rec_to_action_rate + '%', 'Recommendation to action: sent ÷ presented'], [A.execution.execution_rate + '%', 'Execution: sent ÷ approved'], [A.acceptance.retention_avg + '%', 'AI text kept in the sent version'], [A.acceptance.override_rate + '%', 'Override rate, every one with a reason'], [A.reach.repeat_adoption_rate + '%', 'Repeat adoption: active two weeks running']];
    const maxW = Math.max(...A.reach.weekly.map((w) => w.active_sellers), 1);
    const maxR = Math.max(...A.acceptance.override_reasons.map((r) => r.count), 1);
    $('#adoption').innerHTML = `<h2>${p ? esc(p.name) + ': ' + esc(p.question) : `Sellers act on ${A.acceptance.rec_to_action_rate}% of recommendations; ${A.execution.stalled} approved drafts were never sent`}</h2>
      <p class="note">Generated is not adopted. A recommendation counts as adopted when it is sent; the funnel shows where each one stops. Seller-level data is for coaching, not ranking.</p>
      <div class="chips" role="group" aria-label="Product">${[['all', 'All products'], ...prods.map((x) => [x.product_id, x.name])].map(([id, n]) => `<button data-p="${esc(id)}" aria-pressed="${productFilter === id}">${esc(n)}</button>`).join('')}</div>
      <div class="kpis">${k.map(([b, s]) => `<div class="kpi"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join('')}</div>
      <h3>Recommendation funnel${p ? '' : ', all products'}</h3>
      <div class="funnel" style="margin-top:10px">${funnel.map((r, i) => { const prev = i ? funnel[i - 1].count : null; const w = Math.max(1.5, (r.count / top) * 100); return `<div class="frow"><span>${esc(STAGE_NAMES[r.stage] || r.stage)}</span><div class="ftrack"><i class="${r.stage === 'outcome' ? 'end' : ''}" style="width:${w}%"></i></div><span class="n" style="text-align:right"><b>${fmt(r.count)}</b>${prev ? ` <span class="drop">${Math.round((r.count / prev) * 100)}% of prior</span>` : ''}</span></div>`; }).join('')}</div>
      <div class="two"><div><h3>Weekly active sellers, of ${A.reach.eligible_sellers} eligible</h3><div class="weeks">${A.reach.weekly.map((w) => `<div class="wk"><b>${w.active_sellers}</b><i style="height:${(w.active_sellers / maxW) * 100}px"></i>${esc(day(w.week_start + 'T00:00:00Z'))}</div>`).join('')}</div><p class="note">Active means at least one recommendation sent that week. Products used per active seller: ${A.depth.products_per_active_seller}.</p></div>
      <div><h3>Why sellers override</h3>${A.acceptance.override_reasons.map((r) => `<div class="hbar"><span>${esc(r.reason)}</span><div class="t2"><i style="width:${(r.count / maxR) * 100}%"></i></div><span class="n">${r.count}</span></div>`).join('')}<p class="note">“Contact left the company” is a data problem for BGI, not a seller problem.</p></div></div>
      <h3 style="margin-top:28px">By product</h3><div class="scroll"><table><thead><tr><th>Product</th><th>Core question</th><th class="n">Presented</th><th class="n">Acted on</th><th class="n">Text kept</th><th class="n">Qualified signal</th><th class="n">Meetings</th></tr></thead><tbody>${prods.map((x) => `<tr><td><b>${esc(x.name)}</b></td><td>${esc(x.question)}</td><td class="n">${x.presented}</td><td class="n">${x.rec_to_action_rate}%</td><td class="n">${x.retention_avg}%</td><td class="n">${x.qualified_signal_rate}%</td><td class="n">${x.meetings}</td></tr>`).join('')}</tbody></table></div>`;
  }
  $('#adoption').addEventListener('click', (e) => { const b = e.target.closest('button[data-p]'); if (!b) return; productFilter = b.dataset.p; renderAdoption(); });

  // ------------------------------------------------------------ customer signals
  function renderSignals() {
    const G = S.metrics.signals;
    const bar = (mix) => { const t = mix.reduce((a, b) => a + b.count, 0) || 1; return `<div class="stack100">${mix.map((m) => `<i style="width:${(m.count / t) * 100}%;background:${col(m.class)}" title="${esc(m.name)}: ${m.count}"></i>`).join('')}</div>`; };
    const pos = (mix) => { const t = mix.reduce((a, b) => a + b.count, 0) || 1; return Math.round(((mix[0].count + mix[1].count) / t) * 100); };
    const list = S.signals.filter((s) => s.reply_id && (classFilter === 'all' || s.class === classFilter));
    $('#signals').innerHTML = `<h2>${pos(G.mix_pulse)}% of replies to Pulse-tracked outreach carry buying intent, vs ${pos(G.mix_holdout)}% in the holdout</h2>
      <p class="note">Six classes, not a sentiment score. “Budget opens next quarter” is a timing signal, not a neutral reply; silence is never scored negative.</p>
      <div class="two" style="margin-top:18px"><div><h3>Signal mix</h3>
        <p class="meta" style="margin-top:8px">Pulse-tracked (${G.mix_pulse.reduce((a, b) => a + b.count, 0)} replies)</p>${bar(G.mix_pulse)}
        <p class="meta">Holdout, seller's own outreach (${G.mix_holdout.reduce((a, b) => a + b.count, 0)} replies)</p>${bar(G.mix_holdout)}
        <div class="legend" style="margin-top:10px">${G.mix_pulse.map((m, i) => `<span><i style="background:${col(m.class)}"></i>${esc(m.name)} ${m.count} / ${G.mix_holdout[i].count}</span>`).join('')}</div>
        <p class="note">Signal conversion: ${G.signal_conversion}% of positive signals were followed up or led to a meeting.</p></div>
      <div><h3>Classifier quality</h3><div class="scroll"><table><thead><tr><th>Class</th><th class="n">Precision</th><th class="n">Recall</th><th class="n">Labeled</th></tr></thead><tbody>${G.quality.per_class.map((q) => `<tr><td><span class="dot" style="background:${col(q.class)}"></span>${esc(q.name)}</td><td class="n">${q.precision ?? '–'}</td><td class="n">${q.recall ?? '–'}</td><td class="n">${q.support}</td></tr>`).join('')}</tbody></table></div>
        <p class="note">Measured on ${G.quality.labeled} hand-labeled synthetic replies, which are templated, so these scores are a ceiling. Real replies need the 200-per-class labeled set from the PRD. Unsupported claims shown: ${G.quality.unsupported_claims_shown}. Validator rejections: ${G.quality.validator_rejections}.</p></div></div>
      <div class="two"><div><h3>Product feedback for the toolkit PM</h3>${G.product_feedback.map((f) => `<div class="hbar"><span>${esc(f.theme)}</span><div class="t2"><i style="width:${(f.count / G.product_feedback[0].count) * 100}%;background:var(--c-feedback)"></i></div><span class="n">${f.count}</span></div>`).join('') || '<p class="note">None yet.</p>'}</div>
      <div><h3>Review queue</h3><p class="note">${G.needs_review} signals are below the ${Math.round(((S.config && S.config.review_threshold) || 0.6) * 100)}% confidence line or have insufficient evidence. A person checks them before any action is suggested.</p></div></div>
      <h3 style="margin-top:28px">All replies</h3>
      <div class="chips" role="group" aria-label="Class filter">${[['all', 'All'], ...window.PULSE_CLASSES.map((c) => [c, className(c)])].map(([id, n]) => `<button data-c="${esc(id)}" aria-pressed="${classFilter === id}">${esc(n)}</button>`).join('')}</div>
      <div class="scroll"><table><thead><tr><th>Account</th><th>Buyer's words</th><th>Class</th><th class="n">Conf.</th><th>Cohort</th><th>Received</th></tr></thead><tbody>${list.map((s) => `<tr><td><b>${esc(s.account)}</b><br><span class="meta">${esc(s.contact)}</span></td><td>${esc(s.text)}</td><td><span class="dot" style="background:${col(s.class)}"></span>${esc(s.class_name)}</td><td class="n">${Math.round(s.confidence * 100)}%</td><td>${esc(s.cohort)}</td><td class="n">${esc(day(s.received_at))}</td></tr>`).join('')}</tbody></table></div>`;
  }
  $('#signals').addEventListener('click', (e) => { const b = e.target.closest('button[data-c]'); if (!b) return; classFilter = b.dataset.c; renderSignals(); });

  // ------------------------------------------------------------ impact
  function renderImpact() {
    const I = S.metrics.impact; const A = I.attribution; const c = A.cohorts; const R = I.roi;
    const dumb = (label, a, b) => { const mx = Math.max(a, b, 1) * 1.15; return `<div class="dumb"><span>${esc(label)}</span><div class="dtrack"><span class="ln" style="left:${(Math.min(a, b) / mx) * 100}%;width:${(Math.abs(a - b) / mx) * 100}%"></span><span class="pt" style="left:${(b / mx) * 100}%;background:var(--c-insufficient)"></span><span class="pl" style="left:${(b / mx) * 100}%">Holdout ${b}%</span><span class="pt" style="left:${(a / mx) * 100}%;background:var(--accent)"></span><span class="pl" style="left:${(a / mx) * 100}%;top:26px">Pulse ${a}%</span></div></div>`; };
    $('#impact').innerHTML = `<h2>${A.influenced.meetings} meetings followed Pulse recommendations; about ${A.attributable.meetings} are attributable over the holdout</h2>
      <p class="note">Pipeline that AI touched is not pipeline AI created. Every number carries its label.</p>
      <div class="ladder">
        <div class="rung"><span class="chip">${esc(A.assisted.label)}</span><b>${fmt(A.assisted.workflows)}</b><span class="meta">workflows sent with a tracked recommendation</span><p class="note">${esc(A.assisted.definition)}.</p></div>
        <div class="rung"><span class="chip">${esc(A.influenced.label)}</span><b>${A.influenced.meetings} · ${usd(A.influenced.pipeline_usd)}</b><span class="meta">meetings · opportunity pipeline</span><p class="note">${esc(A.influenced.definition)}.</p></div>
        <div class="rung l3"><span class="chip">${esc(A.attributable.label)}</span><b>${A.attributable.meetings} · ${usd(A.attributable.pipeline_usd)}</b><span class="meta">incremental meetings · pipeline share</span><p class="note">${esc(A.attributable.definition)}.${A.attributable.caveat ? ' ' + esc(A.attributable.caveat) + '.' : ''}</p></div>
      </div>
      <div class="two"><div><h3>Pulse-tracked vs holdout sends</h3>${dumb('Positive reply rate', c.pulse.positive_reply_rate, c.holdout.positive_reply_rate)}${dumb('Meeting rate', c.pulse.meeting_rate, c.holdout.meeting_rate)}
        <p class="note">Holdout: recommendations computed but withheld (shadow mode); sellers worked those accounts their own way. ${c.pulse.sent} Pulse sends vs ${c.holdout.sent} holdout sends.</p></div>
      <div><h3>ROI, worked out</h3><table class="sum"><tbody>
        <tr><td>Minutes saved on ${fmt(A.assisted.workflows)} sent workflows</td><td class="n">${fmt(R.minutes_saved)} min</td></tr>
        <tr><td>Productivity value at the loaded hourly cost</td><td class="n">${usd(R.productivity_usd)}</td></tr>
        <tr><td>Cost over ${R.months} months: inference, infrastructure, integration, human review</td><td class="n">−${usd(R.cost_usd)}</td></tr>
        <tr class="tot"><td>Net ROI on verified benefit</td><td class="n">${R.net_roi_pct}%</td></tr></tbody></table>
        <p class="note">${esc(R.note)} ${esc(R.label)}.</p></div></div>`;
  }

  // ------------------------------------------------------------ how it works
  function renderHow() {
    const recent = S.audit.slice(-40).reverse();
    $('#how').innerHTML = `<h2>One event contract, two engines, a human on every action</h2>
      <p class="note">Every product writes the same event shape, so one recommendation ID follows the work from suggestion to CRM outcome.</p>
      <div class="stations">${[['Capture', 'Email replies and meeting notes join the seller funnel events from all four products.'], ['Classify', 'Six classes with secondary signals; scripted rules, with a model hook.'], ['Validate', 'Every field must quote the buyer. Up to 2 retries, then escalate.'], ['Recommend', 'Next best actions mapped to the product that owns the step.'], ['Approve', 'Account owner only. Approve, edit or dismiss with a reason.'], ['Hand off', 'A record to BGI, Account Focus, SalesLore, GTM Orbit or the PM. Nothing is sent to buyers.']].map(([b, s]) => `<div class="station"><b>${esc(b)}</b>${esc(s)}</div>`).join('')}</div>
      <div class="two"><div><h3>Run</h3><table><tbody><tr><td>Run</td><td>${esc(S.run.id)}</td></tr><tr><td>Engine</td><td>${esc(S.run.engine_version)}</td></tr><tr><td>Demo “today”</td><td>${esc(S.run.demo_today)}</td></tr><tr><td>Mode</td><td>${esc(S.mode)}</td></tr><tr><td>Decisions</td><td>${S.decisions.length}</td></tr><tr><td>Hand-offs</td><td>${S.handoffs.length}</td></tr></tbody></table>
        <h3 style="margin-top:18px">Hand-offs this session</h3>${S.handoffs.length ? `<div class="scroll"><table><thead><tr><th>ID</th><th>To</th><th>What</th></tr></thead><tbody>${S.handoffs.slice().reverse().map((h) => `<tr><td>${esc(h.handoff_id)}</td><td>${esc(h.target_name || h.target_product)}</td><td>${esc(h.payload.label)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="note">Approve an action in the inbox to create one.</p>'}</div>
      <div><h3>Audit trail, latest first</h3><div class="audit"><table><tbody>${recent.map((a) => `<tr><td class="n">${a.seq}</td><td>${esc(a.event_type)}</td><td>${esc(a.actor)}</td><td>${esc(JSON.stringify(a.detail)).slice(0, 160)}</td></tr>`).join('')}</tbody></table></div></div></div>`;
  }


  // ------------------------------------------------------------ feedback loop
  const PCOLOR = { account_focus: 'var(--c-future)', bgi: 'var(--c-conditional)', saleslore: 'var(--c-feedback)', gtm_orbit: 'var(--c-high)' };
  function wbar(lbl, v, max, color) { return `<div class="wbar"><span>${esc(lbl)}</span><div class="t2"><i style="width:${Math.min(100, (v / max) * 100)}%;background:${color}"></i></div><span class="n">${v.toFixed(2)}</span></div>`; }
  function quoteHtml(q, counter) { return `<div class="quote ${counter ? 'counter' : ''}">“${esc(q.quote)}”<small>${esc(q.account)} · ${esc(q.evidence_id)}${q.from ? ' · ' + esc(q.from) : ''}</small></div>`; }
  function renderLoop() {
    const el = $('#loop'); const L = S.loop;
    if (!L) { el.innerHTML = '<div class="empty">Feedback Loop data is not in this run.</div>'; return; }
    const m = L.metrics;
    const card = (p) => {
      const ev = p.evidence; const c = PCOLOR[p.product];
      return `<article class="lcard" data-item="${esc(p.id)}"><div class="lhead"><div><span class="chip" style="color:#fff;background:${c}">${esc(p.product_name)}</span> <span class="chip">${esc(p.direction)}</span>${p.capped ? ' <span class="chip" style="background:color-mix(in srgb,var(--warn) 25%,transparent)">capped</span>' : ''}<h3 style="margin-top:8px">${esc(p.label)}</h3></div>
        <div class="wt">${p.current.toFixed(2)} → ${p.proposed.toFixed(2)}<small>${p.step_pct > 0 ? '+' : ''}${p.step_pct}%${p.capped ? ` (uncapped ${p.uncapped_step_pct > 0 ? '+' : ''}${p.uncapped_step_pct}%)` : ''}</small></div></div>
        ${wbar('Now', p.current, 1.4, 'var(--muted)')}${wbar('Proposed', p.proposed, 1.4, c)}
        <p class="note" style="margin:0">${esc(ev.rate_pct)}% ${esc(ev.metric)} (${ev.k} of ${ev.n} ${esc(ev.of)}) vs ${esc(ev.baseline_pct)}% baseline · 80% interval ${ev.interval_pct[0]}–${ev.interval_pct[1]}%</p>
        ${ev.overrides && ev.overrides.length ? `<p class="note" style="margin:0">Seller overrides: ${ev.overrides.map((o) => `${o.count}× “${esc(o.reason)}”`).join(', ')}</p>` : ''}
        ${(ev.quotes || []).slice(0, 2).map((q) => quoteHtml(q)).join('')}
        ${(ev.counter_evidence || []).length ? `<p class="note" style="margin:0">Counter-evidence, shown so the owner can weigh it:</p>${ev.counter_evidence.slice(0, 1).map((q) => quoteHtml(q, true)).join('')}` : ''}
        <ul class="checks">${p.checks.map((k) => `<li class="${k.warn ? 'warn' : k.ok ? '' : 'no'}">${esc(k.name)}: ${esc(k.detail)}</li>`).join('')}</ul>
        <p class="note" style="margin:0">${ev.evidence_count} evidence IDs, e.g. ${ev.evidence_ids.slice(0, 3).map(esc).join(', ')}</p>
        <div class="actions" style="margin-top:0">${actionRows({ o: p }, p.actions)}</div></article>`;
    };
    const canary = (c) => {
      const max = Math.max(c.treated.rate_pct, c.control.rate_pct, 1) * 1.2;
      return `<article class="lcard ${c.verdict === 'keep' ? 'kept' : c.verdict === 'roll_back' ? 'back' : ''}" data-item="${esc(c.id)}"><div class="lhead"><div><span class="chip" style="color:#fff;background:${PCOLOR[c.product]}">${esc(c.product_name)}</span> <span class="chip">${esc(c.change_id)} · live ${c.days_live} days</span><h3 style="margin-top:8px">${esc(c.label)}: ${esc(c.from)} → ${esc(c.to)}</h3></div>
        <span class="chip solid" style="background:${c.verdict === 'keep' ? 'var(--ok)' : c.verdict === 'roll_back' ? 'var(--c-negative)' : 'var(--muted)'}">${c.verdict === 'keep' ? 'Keep' : c.verdict === 'roll_back' ? 'Roll back' : 'Waiting'}</span></div>
        <div class="wbar"><span>Treated</span><div class="t2"><i style="width:${(c.treated.rate_pct / max) * 100}%;background:var(--accent)"></i></div><span class="n">${c.treated.rate_pct}%</span></div>
        <div class="wbar"><span>Control</span><div class="t2"><i style="width:${(c.control.rate_pct / max) * 100}%;background:var(--muted)"></i></div><span class="n">${c.control.rate_pct}%</span></div>
        <p class="note" style="margin:0">${esc(c.why)} Treated n=${c.treated.n}, control n=${c.control.n}.</p>
        <div class="actions" style="margin-top:0">${actionRows({ o: c }, c.actions)}</div></article>`;
    };
    const fix = (d) => `<article class="lcard" data-item="${esc(d.id)}"><div class="lhead"><div><span class="chip" style="color:#fff;background:${PCOLOR[d.product]}">${esc(d.product_name)}</span> <span class="chip">Data fix, not a weight change</span><h3 style="margin-top:8px">${esc(d.label)}</h3></div></div>
        <p class="note" style="margin:0">${esc(d.why)}</p>${d.evidence.by_source.map((x) => `<div class="wbar"><span>${esc(x.source)}</span><div class="t2"><i style="width:${(x.count / d.evidence.evidence_count) * 100}%;background:var(--c-negative)"></i></div><span class="n">${x.count}</span></div>`).join('')}
        <div class="actions" style="margin-top:0">${actionRows({ o: d }, d.actions)}</div></article>`;
    const keep = L.canary_reviews.filter((c) => c.verdict === 'keep').length; const back = L.canary_reviews.filter((c) => c.verdict === 'roll_back').length;
    el.innerHTML = `<h2>${L.proposals.length} changes proposed from what buyers and sellers said; ${keep} canary to keep, ${back} to roll back</h2>
      <p class="note">Feedback Loop turns GTM Pulse results into small, capped changes for Account Focus, Buying Group Intelligence and SalesLore. Nothing changes until the owner approves; every approved change starts on 50% of new recommendations, and Pulse compares it with the other 50%.</p>
      <div class="lflow"><span><b>${L.proposals.length}</b>proposed</span><i>→</i><span>owner approves</span><i>→</i><span>50% canary</span><i>→</i><span><b>${keep}</b>keep · <b>${back}</b>roll back</span><i>·</i><span><b>${L.needs_more_data.length}</b>need more data</span><span><b>${L.blocked.length}</b>blocked</span><span><b>${L.data_fixes.length}</b>data fix</span><span><b>${m.north_star.value_pts > 0 ? '+' : ''}${m.north_star.value_pts}</b>pts average lift from reviewed changes</span></div>
      <h3>Proposals awaiting approval</h3><p class="note" style="margin-bottom:12px">Policy ${esc(L.policy.version)} · steps capped at ±${Math.round(L.policy.rules.max_step * 100)}% · ${L.excluded_holdout} holdout observations left out of the learning.</p>
      <div class="lgrid">${L.proposals.map(card).join('')}</div>
      <h3 style="margin-top:28px">Canary reviews</h3><div class="lgrid" style="margin-top:12px">${L.canary_reviews.map(canary).join('')}</div>
      <h3 style="margin-top:28px">Stopped before approval</h3>
      <div class="lgrid" style="margin-top:12px">${L.data_fixes.map(fix).join('')}
        <article class="lcard"><h3>Not proposed</h3>${L.needs_more_data.map((n) => `<p class="note" style="margin:0"><b>${esc(n.label)}</b>: needs more data. ${n.evidence.n} outreach so far, ${n.needed} more needed before any change.</p>`).join('')}
        ${L.blocked.map((b) => `<p class="note" style="margin:0"><b>${esc(b.label)}</b>: blocked. ${esc(b.reason)}. It would have moved ${b.would_be.from.toFixed(2)} → ${b.would_be.to.toFixed(2)} (${esc(b.evidence.rate_pct)}% vs ${esc(b.evidence.baseline_pct)}% baseline).</p>`).join('')}
        <details><summary class="note">${L.steady.length} settings with no clear difference: left alone</summary><div class="scroll"><table><tbody>${L.steady.map((x) => `<tr><td>${esc(x.label)}</td><td class="n">${x.evidence.rate_pct}% vs ${x.evidence.baseline_pct}%</td></tr>`).join('')}</tbody></table></div></details></article></div>`;
  }

  // ------------------------------------------------------------ routing
  const TABS = ['inbox', 'adoption', 'signals', 'impact', 'loop', 'how'];
  function route() {
    const h = location.hash.replace('#', ''); const t = TABS.includes(h) ? h : 'inbox';
    for (const id of TABS) $('#' + id).classList.toggle('on', id === t);
    for (const a of document.querySelectorAll('nav.tabs a')) { if (a.dataset.tab === t) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  }
  addEventListener('hashchange', route);
  $('#viewAs').addEventListener('change', (e) => { viewAs = e.target.value; try { localStorage.setItem('pulse.viewAs', viewAs); } catch (_) {} renderDetail(); renderLoop(); });

  async function start() {
    try { S = await api.load(); } catch (err) { $('#detail').innerHTML = `<div class="empty">${esc(err.message)}</div>`; return; }
    window.PULSE_CLASSES = ['high_intent', 'future_buying', 'conditional', 'negative', 'product_feedback', 'insufficient'];
    window.PULSE_PRODUCTS = Object.fromEntries(S.products.map((p) => [p.id, p.name]));
    let saved = null; try { saved = localStorage.getItem('pulse.viewAs'); } catch (_) {}
    const owners = (S.owners || []).map((o) => ({ id: o.id, name: o.name, role: o.role }));
    S.sellers = S.sellers.concat(owners.filter((o) => !S.sellers.some((x) => x.id === o.id)));
    viewAs = S.sellers.some((s) => s.id === saved) ? saved : 'S01';
    $('#viewAs').innerHTML = S.sellers.filter((s) => ['S01', 'S02', 'S03', 'S04'].includes(s.id) || owners.some((o) => o.id === s.id) || S.signals.some((g) => g.seller_id === s.id && g.hero_n)).map((s) => `<option value="${esc(s.id)}" ${s.id === viewAs ? 'selected' : ''}>${esc(s.name)}${s.role && s.id.startsWith('R') ? ' (' + esc(s.role) + ')' : ''}</option>`).join('');
    if (S.mode !== 'static') $('#modeTag').textContent = (S.mode === 'live' ? 'Live: Postgres' : 'Offline fixtures') + ' · all data fictional';
    sel = (S.signals.find((s) => s.hero_n === 1) || S.signals[0] || {}).id;
    renderHero(); renderList(); renderDetail(); renderAdoption(); renderSignals(); renderImpact(); renderLoop(); renderHow(); route(); scrollTo(0, 0);
    stripObs.observe(stripFig);
  }
  start();
}
