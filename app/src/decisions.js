/*
 * GTM Pulse decision rules, shared by the server (live and offline stores) and the static demo page.
 * - Owner-only: only the seller who owns the item may approve, edit or dismiss its actions.
 * - Idempotent: one decision per action; repeating it returns the first decision.
 * - Never sends anything: an approved action becomes a hand-off record for the target product.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PulseDecisions = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DECISIONS = ['approved', 'edited', 'dismissed'];
  const DISMISS_REASONS = ['Wrong classification', 'Already handled', 'Not relevant for this deal', 'Other'];

  /** Build {itemId: {owner_id, account, actions:{actionId: action}}} from an engine run. */
  function indexItems(runOut) {
    const items = {};
    const addItem = (id, owner, account, actions) => { items[id] = { id, owner_id: owner, account, actions: Object.fromEntries(actions.map((a) => [a.id, a])) }; };
    for (const s of runOut.signals) addItem(s.id, s.seller_id, s.account, s.actions);
    for (const s of runOut.stalls) addItem(s.id, s.seller_id, s.account, [s.action]);
    for (const s of runOut.stale_contacts) addItem(s.id, s.seller_id, s.account, [s.action]);
    if (runOut.loop) {
      // Feedback Loop items are owned by the product owner (RevOps or enablement), not a seller
      for (const p of [...runOut.loop.proposals, ...runOut.loop.data_fixes, ...runOut.loop.canary_reviews]) if (p.actions && p.actions.length) addItem(p.id, p.owner_id, p.account, p.actions);
    }
    return items;
  }

  /**
   * Check a decision request. Returns {error, status} or {decision, handoff} (not yet stored).
   * existing: array of decisions already stored.
   */
  function plan(items, existing, req) {
    const { item_id, action_id, decision, reason, edited_label, actor_id, now } = req || {};
    if (!item_id || !action_id || !decision || !actor_id) return { status: 400, error: 'item_id, action_id, decision and actor_id are required' };
    if (!DECISIONS.includes(decision)) return { status: 400, error: `decision must be one of ${DECISIONS.join(', ')}` };
    const item = items[item_id];
    if (!item) return { status: 404, error: `Unknown item ${item_id}` };
    const action = item.actions[action_id];
    if (!action) return { status: 404, error: `Action ${action_id} does not belong to ${item_id}` };
    if (actor_id !== item.owner_id) return { status: 403, error: item_id.startsWith('FL-') ? 'Only the owner of this product\'s settings can decide on this change' : 'Only the account owner can decide on this action' };
    if (decision === 'dismissed' && !reason) return { status: 400, error: 'A reason is required to dismiss' };
    if (decision === 'edited' && !(edited_label && String(edited_label).trim())) return { status: 400, error: 'edited_label is required for an edit' };
    const prior = existing.find((d) => d.action_id === action_id);
    if (prior) return { duplicate: true, decision: prior, handoff: null };
    const d = { decision_id: `D-${action_id}`, item_id, action_id, decision, reason: reason || null,
      label: decision === 'edited' ? String(edited_label).trim().slice(0, 300) : action.label, actor_id, decided_at: now || new Date().toISOString() };
    let handoff = null;
    if (decision !== 'dismissed' && action.target && action.target !== 'none') {
      handoff = { handoff_id: `H-${action_id}`, decision_id: d.decision_id, target_product: action.target, target_name: action.target_name,
        payload: { item_id, account: item.account, kind: action.kind, label: d.label }, created_at: d.decided_at };
      if (item_id.startsWith('FL-')) handoff.payload.canary = action.kind === 'apply_change' ? 0.5 : null;
    }
    return { decision: d, handoff };
  }

  return { DECISIONS, DISMISS_REASONS, indexItems, plan };
});
