# Architecture

## Components

| Component | File | Role |
| --- | --- | --- |
| Data generator | `data/generate_data.py` | Deterministically writes `seed.json`, `03_seed.sql`, `05_checks.sql`, `06_sync_salesforce.sample.sql` and `seed.apex` |
| Engine | `app/src/engine.js` | Classifies replies, validates, recommends, computes metrics. Runs in Node and the browser |
| Decision rules | `app/src/decisions.js` | Owner-only, idempotent decisions and hand-offs. Runs in Node and the browser |
| Feedback Loop | `app/src/loop.js` | Capped, evidence-backed proposals, stop rules and canary reviews. See [FEEDBACK_LOOP.md](FEEDBACK_LOOP.md) |
| Engine run | `app/src/engine-run.js` | Reads Postgres inputs in order, writes the run, signals and audit in one transaction |
| Stores | `app/src/store-live.js`, `store-offline.js` | The same interface over Postgres or `fixtures/run.json` |
| Web console + API | `app/src/server.js`, `app/public/` | Express API, static console |
| Slack bot | `app/src/slack.js`, `slack-blocks.js` | Bolt in Socket Mode, `/pulse`, buttons and modals |
| Static demo | `demo/index.html` | The console plus the decision rules plus the fixture, in one file |

## Data model (schema `gtm_pulse`)

| Table | Kind | Key columns |
| --- | --- | --- |
| `config` | input | `key`, `value jsonb` (`demo_today`, thresholds, ROI assumptions) |
| `inputs` | input | `kind` (product, seller, account, contact, recommendation, event, reply, outcome), `ord` (source order), `id`, `doc jsonb` |
| `runs` | output, append-only | `run_id`, `engine_version`, `input_hash`, `demo_today`, `output jsonb` |
| `run_signals` | output, append-only | `run_id`, `signal_id`, `class` (CHECK), `confidence` (CHECK 0–1), `evidence_id`, `doc` |
| `decisions` | output, append-only | `decision_id`, `action_id` UNIQUE, `decision` CHECK (approved, edited, dismissed), `reason` (required to dismiss), `actor_id` |
| `handoffs` | output, append-only | `handoff_id`, `decision_id`, `target_product` CHECK, `payload` |
| `audit_events` | output, append-only | `id`, `run_id`, `seq`, `actor`, `event_type`, `detail` |

Views: `v_events`, `v_recommendations`, `v_replies`, `v_latest_run`, `v_latest_decisions` (`DISTINCT ON (action_id)`), `v_signal_actions` (`CROSS JOIN LATERAL jsonb_array_elements`) and **`v_governed_signals`**, the one view other agents read.

### Governed view columns (`v_governed_signals`)

`run_id, signal_id, account, contact, contact_title, signal_class, confidence, review_required, field, value, buyer_quote, source, received_at, evidence_id, recommendation_id, product_id, cohort`. There is one row per extracted field, and every row carries its quote, source, date and evidence ID.

## Evidence ID patterns

| Pattern | Points to |
| --- | --- |
| `EV-REPLY-RPnnnn` | A buyer reply or meeting note |
| `EV-EVT-nnnnn` | A seller or system event (viewed, approved, sent…) |
| `EV-CRM-Onnnn` | A CRM outcome (meeting, opportunity) |

## The event contract

Every event has `id, ts, product_id, feature_id, actor_id, actor_type (seller | buyer | system), account_id, contact_id, recommendation_id, workflow_id, event_type, source, evidence_id, meta`.

Event types: `viewed, selected, generated, edited (meta.retention), approved, sent, opened, replied, bounced, followed_up, overridden (meta.reason), withheld, sent_self_sourced`.

## Item states

```mermaid
stateDiagram-v2
  [*] --> Captured: reply or meeting note arrives
  Captured --> Validating: classify
  Validating --> Validating: field rejected, retry (max 2)
  Validating --> Escalated: still unsupported
  Validating --> NeedsReview: insufficient evidence or confidence < 0.60
  Validating --> AwaitingDecision: validated
  NeedsReview --> AwaitingDecision: a person checks it
  AwaitingDecision --> Approved: owner approves or edits
  AwaitingDecision --> Dismissed: owner dismisses with a reason
  Approved --> HandedOff: hand-off record to the target product
  Escalated --> [*]
  Dismissed --> [*]
  HandedOff --> [*]
```

## Agents and stages

| Stage | What it does | Guardrail |
| --- | --- | --- |
| Capture | Joins replies, notes, opens and bounces to the originating recommendation | Bounces become stale-contact items, not signals |
| Classify | Rules extract `meeting, stakeholder, timing, budget, requirement, objection, feature_gap`; the class follows a fixed precedence | Past dates and refusals aren't read as timing |
| Validate | Each field's quote must appear in the reply, and the value must be readable in it | 2 retries, then escalate with no fields |
| Recommend | Maps fields to actions and target products | Insufficient evidence leads only to human review |
| Approve | Owner-only, idempotent | Dismiss needs a reason |
| Hand off | Record for BGI, Account Focus, GTM Orbit, SalesLore or the PM queue | Nothing is sent to a buyer |

## Signal JSON shape

```json
{
  "id": "SG-RP0068", "class": "high_intent", "class_name": "High intent", "secondary": ["future_buying", "stakeholder_expansion"],
  "sentiment": "positive", "urgency": "low", "confidence": 0.99, "review_required": false,
  "fields": { "stakeholder": { "value": "VP of Operations", "quote": "I'd also like our VP of Operations to join the next discussion.", "origin": "rules" } },
  "evidence": ["..."], "evidence_id": "EV-REPLY-RP0068",
  "validator": { "status": "validated", "attempts": 1, "log": [{ "attempt": 1, "ok": true, "rejected": [] }] },
  "actions": [{ "id": "SG-RP0068-A2", "kind": "add_stakeholder", "label": "Add VP of Operations to the Northwind Logistics buying group", "target": "bgi" }],
  "status": "awaiting_decision"
}
```

## Audit event catalog

`run_started, validator_passed, validator_rejected, signal_classified, stale_contact_flagged, silence_not_scored, metrics_computed, run_completed, decision_approved, decision_edited, decision_dismissed`.

## Security model

| Principal | Can |
| --- | --- |
| Owner connection (`GTM_PULSE_ADMIN_DATABASE_URL`) | Create the schema, load inputs, write runs. Used by `db:setup`, `engine` and `db:check` only |
| `gtm_pulse_app` (`DATABASE_URL`) | SELECT on outputs and views; INSERT on decisions, hand-offs and audit. No access to raw `inputs`, no UPDATE or DELETE |
| Triggers | Refuse UPDATE and DELETE on every output table, for every role |

## Design decisions

- **Rules first, model optional.** This keeps the demo deterministic and runnable offline. A model can only propose fields, and the validator disposes.
- **One engine for every front end.** The same code builds fixtures, Postgres runs and the static demo, and the tests check they're identical.
- **Pinned today.** `demo_today` makes every number reproducible.
- **Shadow-mode holdout.** Recommendations are computed but withheld for about 20% of work, which makes "attributable" possible without guesswork.
- **Productivity-only ROI.** Pipeline is reported but not counted as benefit until it closes.
