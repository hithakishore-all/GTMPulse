-- GTM Pulse schema. Safe to re-run.
-- Inputs are jsonb documents with an ord column that keeps source order.
-- Outputs (runs, signals, decisions, hand-offs, audit) are append-only.
CREATE SCHEMA IF NOT EXISTS gtm_pulse;
SET search_path TO gtm_pulse;

CREATE TABLE IF NOT EXISTS config (
  key   text PRIMARY KEY,
  value jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS inputs (
  kind text NOT NULL,
  ord  int  NOT NULL,
  id   text NOT NULL,
  doc  jsonb NOT NULL,
  PRIMARY KEY (kind, id)
);
CREATE INDEX IF NOT EXISTS inputs_kind_ord ON inputs (kind, ord);
-- kinds are (re)declared here so older databases pick up the Feedback Loop kinds on re-run
ALTER TABLE inputs DROP CONSTRAINT IF EXISTS inputs_kind_check;
ALTER TABLE inputs ADD CONSTRAINT inputs_kind_check CHECK (kind IN ('product','seller','account','contact','recommendation','event','reply','outcome','owner','loop_observation','loop_change','canary_observation'));

CREATE TABLE IF NOT EXISTS runs (
  run_id         text PRIMARY KEY,
  engine_version text NOT NULL,
  input_hash     text NOT NULL,
  demo_today     date NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  output         jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS run_signals (
  run_id      text NOT NULL REFERENCES runs (run_id),
  signal_id   text NOT NULL,
  class       text NOT NULL CHECK (class IN ('high_intent','future_buying','conditional','negative','product_feedback','insufficient')),
  confidence  numeric(3,2) NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  evidence_id text NOT NULL,
  doc         jsonb NOT NULL,
  PRIMARY KEY (run_id, signal_id)
);

CREATE TABLE IF NOT EXISTS decisions (
  decision_id text PRIMARY KEY,
  run_id      text NOT NULL REFERENCES runs (run_id),
  item_id     text NOT NULL,
  action_id   text NOT NULL UNIQUE,            -- one decision per action (idempotent)
  decision    text NOT NULL CHECK (decision IN ('approved','edited','dismissed')),
  reason      text,
  label       text NOT NULL,
  actor_id    text NOT NULL,
  decided_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (decision <> 'dismissed' OR reason IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS handoffs (
  handoff_id     text PRIMARY KEY,
  decision_id    text NOT NULL REFERENCES decisions (decision_id),
  target_product text NOT NULL CHECK (target_product IN ('account_focus','bgi','gtm_orbit','saleslore','product','crm')),
  payload        jsonb NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_events (
  id         bigserial PRIMARY KEY,
  run_id     text,
  seq        int,
  ts         timestamptz NOT NULL DEFAULT now(),
  actor      text NOT NULL,
  event_type text NOT NULL,
  detail     jsonb NOT NULL DEFAULT '{}'::jsonb
);

-- Append-only: outputs can be added, never changed or removed.
CREATE OR REPLACE FUNCTION gtm_pulse.append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'gtm_pulse.% is append-only', TG_TABLE_NAME;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['runs','run_signals','decisions','handoffs','audit_events'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = t || '_append_only') THEN
      EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON gtm_pulse.%I FOR EACH ROW EXECUTE FUNCTION gtm_pulse.append_only()', t || '_append_only', t);
    END IF;
  END LOOP;
END $$;
