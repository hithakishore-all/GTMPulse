-- GTM Pulse views. Safe to re-run.
SET search_path TO gtm_pulse;

CREATE OR REPLACE VIEW v_demo_today AS
SELECT (value #>> '{}')::date AS demo_today FROM config WHERE key = 'demo_today';

CREATE OR REPLACE VIEW v_events AS
SELECT ord, id, (doc->>'ts')::timestamptz AS ts, doc->>'product_id' AS product_id, doc->>'feature_id' AS feature_id,
       doc->>'actor_id' AS actor_id, doc->>'actor_type' AS actor_type, doc->>'account_id' AS account_id,
       doc->>'contact_id' AS contact_id, doc->>'recommendation_id' AS recommendation_id, doc->>'workflow_id' AS workflow_id,
       doc->>'event_type' AS event_type, doc->>'source' AS source, doc->>'evidence_id' AS evidence_id, doc->'meta' AS meta
FROM inputs WHERE kind = 'event';

CREATE OR REPLACE VIEW v_recommendations AS
SELECT ord, id, doc->>'product_id' AS product_id, doc->>'account_id' AS account_id, doc->>'seller_id' AS seller_id,
       doc->>'cohort' AS cohort, (doc->>'created_at')::timestamptz AS created_at, doc->>'summary' AS summary
FROM inputs WHERE kind = 'recommendation';

CREATE OR REPLACE VIEW v_replies AS
SELECT ord, id, doc->>'recommendation_id' AS recommendation_id, doc->>'account_id' AS account_id,
       doc->>'channel' AS channel, (doc->>'received_at')::timestamptz AS received_at, doc->>'text' AS text, doc->>'evidence_id' AS evidence_id
FROM inputs WHERE kind = 'reply';

CREATE OR REPLACE VIEW v_latest_run AS
SELECT * FROM runs ORDER BY created_at DESC, run_id DESC LIMIT 1;

CREATE OR REPLACE VIEW v_latest_decisions AS
SELECT DISTINCT ON (action_id) * FROM decisions ORDER BY action_id, decided_at DESC;

-- Every recommended action in the latest run, with its decision if one exists.
CREATE OR REPLACE VIEW v_signal_actions AS
SELECT r.run_id, s->>'id' AS signal_id, s->>'account' AS account, s->>'seller_id' AS owner_id,
       a->>'id' AS action_id, a->>'kind' AS action_kind, a->>'label' AS action_label, a->>'target' AS target_product,
       d.decision, d.actor_id, d.decided_at
FROM v_latest_run r
CROSS JOIN LATERAL jsonb_array_elements(r.output->'signals') s
CROSS JOIN LATERAL jsonb_array_elements(s->'actions') a
LEFT JOIN v_latest_decisions d ON d.action_id = a->>'id';

-- The governed view other agents read (Claude via MCP, BI tools). Every fact carries a source, a date and an evidence ID.
CREATE OR REPLACE VIEW v_governed_signals AS
SELECT r.run_id, s->>'id' AS signal_id, s->>'account' AS account, s->>'contact' AS contact, s->>'title' AS contact_title,
       s->>'class' AS signal_class, (s->>'confidence')::numeric AS confidence, (s->>'review_required')::boolean AS review_required,
       f.key AS field, f.value->>'value' AS value, f.value->>'quote' AS buyer_quote,
       s->>'channel' AS source, (s->>'received_at')::timestamptz AS received_at, s->>'evidence_id' AS evidence_id,
       s->>'recommendation_id' AS recommendation_id, s->>'product_id' AS product_id, s->>'cohort' AS cohort
FROM v_latest_run r
CROSS JOIN LATERAL jsonb_array_elements(r.output->'signals') s
CROSS JOIN LATERAL jsonb_each(CASE WHEN s->'fields' = '{}'::jsonb THEN '{"none":{"value":null,"quote":null}}'::jsonb ELSE s->'fields' END) f;

-- Feedback Loop: every approved change, keep or rollback, as the policy history products read.
CREATE OR REPLACE VIEW v_policy_changes AS
SELECT h.handoff_id, h.created_at, h.target_product, h.payload->>'kind' AS change_kind, h.payload->>'label' AS change,
       (h.payload->>'canary')::numeric AS canary_share, d.item_id, d.actor_id AS approved_by, d.decision
FROM handoffs h JOIN decisions d ON d.decision_id = h.decision_id
WHERE h.payload->>'kind' IN ('apply_change', 'keep_change', 'roll_back', 'data_fix');

-- Feedback Loop proposals in the latest run, with their evidence, for agents and BI.
CREATE OR REPLACE VIEW v_loop_proposals AS
SELECT r.run_id, p->>'id' AS proposal_id, p->>'product' AS product, p->>'param' AS parameter, p->>'label' AS label,
       (p->>'current')::numeric AS current_weight, (p->>'proposed')::numeric AS proposed_weight, (p->>'capped')::boolean AS capped,
       p->>'why' AS why, (p->'evidence'->>'evidence_count')::int AS evidence_count, p->'evidence'->'quotes' AS buyer_quotes,
       p->'evidence'->'overrides' AS override_reasons, d.decision, d.actor_id AS decided_by
FROM v_latest_run r
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(r.output->'loop'->'proposals', '[]'::jsonb)) p
LEFT JOIN v_latest_decisions d ON d.action_id = p->>'id' || '-A1';
