// Pure Block Kit builders for the Slack bot (tested without Slack).
const D = require('./decisions');

const EMOJI = { high_intent: ':large_orange_circle:', future_buying: ':large_green_circle:', conditional: ':large_purple_circle:', negative: ':red_circle:', product_feedback: ':large_blue_circle:', insufficient: ':white_circle:' };
const HELP = '*GTM Pulse*\n`/pulse` your inbox · `/pulse digest` team numbers · `/pulse loop` Feedback Loop proposals · `/pulse <account>` one account · Only the owner can approve. Pulse never contacts a buyer.';
const trunc = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '');

function decided(s, actionId) { return (s.decisions || []).find((d) => d.action_id === actionId); }

function card(s, sig, me) {
  const blocks = [];
  const owner = (s.sellers.find((x) => x.id === sig.seller_id) || {}).name || sig.seller_id;
  if (sig.class) {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `${EMOJI[sig.class]} *${sig.account}* · ${sig.class_name} · ${Math.round(sig.confidence * 100)}% confidence\n${sig.contact}, ${sig.title} · owner ${owner}` } });
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: sig.text ? '>' + trunc(sig.text, 600).replace(/\n/g, '\n>') : `_${sig.evidence[0]}. Silence is not scored as negative._` } });
    const f = Object.entries(sig.fields || {}).map(([k, v]) => `• *${k.replace('_', ' ')}*: ${v.value}  _“${trunc(v.quote, 90)}”_`).join('\n');
    if (f) blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: trunc(f, 1900) }] });
    if (sig.validator && sig.validator.attempts > 1) blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: `:shield: Validator rejected ${sig.validator.log[0].rejected.map((r) => `“${r.field} = ${r.value}”`).join(', ')} (not in the buyer's words) and retried.` }] });
  } else {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `:warning: *${sig.account}* · ${sig.days_waiting ? `approved ${sig.days_waiting} days ago, never sent` : 'contact bounced'} · owner ${owner}` } });
  }
  const acts = sig.actions || [sig.action];
  for (const a of acts) {
    const d = decided(s, a.id);
    if (d) { blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: `:white_check_mark: ${trunc(d.label, 200)} · *${d.decision}*` }] }); continue; }
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*${trunc(a.label, 200)}*  →  ${a.target_name}` } });
    if (me === sig.seller_id) {
      blocks.push({ type: 'actions', elements: [
        { type: 'button', style: 'primary', text: { type: 'plain_text', text: 'Approve' }, action_id: `approve|${sig.id}|${a.id}` },
        { type: 'button', text: { type: 'plain_text', text: 'Edit' }, action_id: `edit|${sig.id}|${a.id}` },
        { type: 'button', text: { type: 'plain_text', text: 'Dismiss' }, action_id: `dismiss|${sig.id}|${a.id}` },
      ] });
    }
  }
  if (me !== sig.seller_id) blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: `Only ${owner} can decide on these.` }] });
  blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: `evidence ${sig.evidence_id} · ${s.mode} · synthetic demo data` }] });
  blocks.push({ type: 'divider' });
  return blocks;
}

function inboxItems(s, me) {
  const sig = s.signals.filter((g) => (g.status === 'awaiting_decision' || g.status === 'needs_review') && (!me || g.seller_id === me));
  const extra = [...s.stalls.filter((x) => x.hero_n), ...s.stale_contacts].filter((x) => !me || x.seller_id === me);
  return [...sig, ...extra];
}

function inbox(s, me) {
  const items = inboxItems(s, me);
  const blocks = [{ type: 'header', text: { type: 'plain_text', text: me ? 'Your GTM Pulse inbox' : 'GTM Pulse inbox (all owners)' } }];
  if (!me) blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: 'You are not mapped to a seller, so this is read-only. Ask an admin to add you to PULSE_SLACK_OWNERS.' }] });
  if (!items.length) blocks.push({ type: 'section', text: { type: 'mrkdwn', text: 'Nothing waiting. :tada:' } });
  let used = blocks.length;
  for (const it of items) { const c = card(s, it, me); if (used + c.length > 48) break; blocks.push(...c); used += c.length; }
  return { blocks, text: `${items.length} items in your GTM Pulse inbox` };
}

function digest(s) {
  const m = s.metrics; const c = m.impact.attribution.cohorts; const A = m.adoption;
  const mix = m.signals.mix_pulse.map((x) => `${EMOJI[x.class]} ${x.name} ${x.count}`).join('  ');
  return {
    text: `GTM Pulse digest: north star ${m.north_star.value}%`,
    blocks: [
      { type: 'header', text: { type: 'plain_text', text: 'GTM Pulse digest' } },
      { type: 'section', fields: [
        { type: 'mrkdwn', text: `*North star*\n${m.north_star.value}% (${m.north_star.numerator}/${m.north_star.denominator}) recommendations drew a qualified signal` },
        { type: 'mrkdwn', text: `*Positive reply rate*\nPulse ${c.pulse.positive_reply_rate}% vs holdout ${c.holdout.positive_reply_rate}%` },
        { type: 'mrkdwn', text: `*Acted on*\n${A.acceptance.rec_to_action_rate}% of recommendations sent · ${A.execution.stalled} approved but unsent` },
        { type: 'mrkdwn', text: `*Attribution*\n${m.impact.attribution.influenced.meetings} meetings influenced · ~${m.impact.attribution.attributable.meetings} attributable` },
      ] },
      { type: 'section', text: { type: 'mrkdwn', text: `*Signal mix*\n${mix}` } },
      { type: 'context', elements: [{ type: 'mrkdwn', text: `run ${s.run.id} · ${s.mode} · synthetic demo data · influenced ≠ attributable` }] },
    ],
  };
}

function findByAccount(s, q) {
  const t = q.toLowerCase();
  return s.signals.find((g) => g.account.toLowerCase().includes(t) && g.hero_n) || s.signals.find((g) => g.account.toLowerCase().includes(t))
    || s.stalls.find((g) => g.account.toLowerCase().includes(t)) || s.stale_contacts.find((g) => g.account.toLowerCase().includes(t));
}
function actionLabel(s, itemId, actionId) {
  const all = [...s.signals.flatMap((g) => g.actions), ...s.stalls.map((g) => g.action), ...s.stale_contacts.map((g) => g.action)];
  const a = all.find((x) => x.id === actionId); return (a && a.label) || actionLabelAny(s, itemId, actionId);
}
function editModal(itemId, actionId, label) {
  return { type: 'modal', callback_id: 'edit_modal', private_metadata: JSON.stringify({ itemId, actionId }), title: { type: 'plain_text', text: 'Edit and approve' }, submit: { type: 'plain_text', text: 'Approve' },
    blocks: [{ type: 'input', block_id: 'label', label: { type: 'plain_text', text: 'Action' }, element: { type: 'plain_text_input', action_id: 'value', initial_value: label.slice(0, 300), max_length: 300 } }] };
}
function dismissModal(itemId, actionId, label) {
  return { type: 'modal', callback_id: 'dismiss_modal', private_metadata: JSON.stringify({ itemId, actionId }), title: { type: 'plain_text', text: 'Dismiss action' }, submit: { type: 'plain_text', text: 'Dismiss' },
    blocks: [{ type: 'section', text: { type: 'mrkdwn', text: `*${label.slice(0, 280)}*` } },
      { type: 'input', block_id: 'reason', label: { type: 'plain_text', text: 'Why?' }, element: { type: 'static_select', action_id: 'value', options: D.DISMISS_REASONS.map((r) => ({ text: { type: 'plain_text', text: r }, value: r })) } }] };
}
function result(out) {
  if (out.error) return `:no_entry: ${out.error}`;
  if (out.duplicate) return 'Already decided. Nothing changed.';
  return out.handoff ? `:white_check_mark: ${out.decision.decision === 'edited' ? 'Edited and approved' : 'Approved'}. Hand-off ${out.handoff.handoff_id} sent to ${out.handoff.target_name || out.handoff.target_product}. Nothing was sent to the buyer.`
    : `:white_check_mark: Recorded: ${out.decision.decision}.`;
}

function loop(s, me) {
  const L = s.loop;
  if (!L) return { text: 'Feedback Loop is not in this run.' };
  const blocks = [{ type: 'header', text: { type: 'plain_text', text: 'GTM Pulse Feedback Loop' } },
    { type: 'context', elements: [{ type: 'mrkdwn', text: `${L.proposals.length} proposals · ${L.canary_reviews.filter((c) => c.verdict === 'keep').length} canary to keep · ${L.canary_reviews.filter((c) => c.verdict === 'roll_back').length} to roll back · steps capped at ±${Math.round(L.policy.rules.max_step * 100)}% · approved changes start on a 50% canary` }] }];
  const items = [...L.proposals, ...L.canary_reviews.filter((c) => c.actions.length), ...L.data_fixes];
  for (const p of items) {
    if (blocks.length > 44) break;
    const owner = (s.owners || []).find((o) => o.id === p.owner_id) || { name: p.owner_id };
    const head = p.kind === 'proposal' ? `*${p.label}* · ${p.product_name}: ${p.current.toFixed(2)} → ${p.proposed.toFixed(2)}${p.capped ? ` (capped from ${p.uncapped_step_pct > 0 ? '+' : ''}${p.uncapped_step_pct}%)` : ''}`
      : p.kind === 'canary' ? `*${p.change_id} · ${p.label}*: treated ${p.treated.rate_pct}% vs control ${p.control.rate_pct}% → ${p.verdict === 'keep' ? 'keep' : 'roll back'}` : `*${p.label}* · data fix`;
    const q = p.evidence && p.evidence.quotes && p.evidence.quotes[0];
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: trunc(`${head}\n${p.why}${q ? `\n>“${q.quote}” (${q.account}, ${q.evidence_id})` : ''}`, 2900) } });
    const a = p.actions[0];
    const d = decided(s, a.id);
    if (d) blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: `:white_check_mark: ${trunc(d.label, 200)} · *${d.decision}*` }] });
    else if (me === p.owner_id) blocks.push({ type: 'actions', elements: [
      { type: 'button', style: 'primary', text: { type: 'plain_text', text: 'Approve' }, action_id: `approve|${p.id}|${a.id}` },
      { type: 'button', text: { type: 'plain_text', text: 'Edit' }, action_id: `edit|${p.id}|${a.id}` },
      { type: 'button', text: { type: 'plain_text', text: 'Dismiss' }, action_id: `dismiss|${p.id}|${a.id}` }] });
    else blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: `Only ${owner.name} can decide on this.` }] });
  }
  blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: `run ${s.run.id} · ${s.mode} · synthetic demo data` }] });
  return { blocks, text: `${L.proposals.length} Feedback Loop proposals` };
}
function actionLabelAny(s, itemId, actionId) {
  const L = s.loop; if (!L) return null;
  const a = [...L.proposals, ...L.canary_reviews, ...L.data_fixes].flatMap((x) => x.actions).find((x) => x.id === actionId);
  return a && a.label;
}

module.exports = { HELP, loop, actionLabelAny, card, inbox, inboxItems, digest, findByAccount, actionLabel, editModal, dismissModal, result };
