-- Least-privilege login for the app: reads views and outputs, inserts decisions, hand-offs and audit events only.
-- Created WITHOUT a password. Set one yourself:  psql "<owner connection string>" -c "\password gtm_pulse_app"
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gtm_pulse_app') THEN
    CREATE ROLE gtm_pulse_app LOGIN;
  END IF;
END $$;
GRANT USAGE ON SCHEMA gtm_pulse TO gtm_pulse_app;
REVOKE ALL ON ALL TABLES IN SCHEMA gtm_pulse FROM gtm_pulse_app;
GRANT SELECT ON gtm_pulse.config, gtm_pulse.runs, gtm_pulse.run_signals, gtm_pulse.decisions, gtm_pulse.handoffs, gtm_pulse.audit_events,
  gtm_pulse.v_demo_today, gtm_pulse.v_events, gtm_pulse.v_recommendations, gtm_pulse.v_replies, gtm_pulse.v_latest_run,
  gtm_pulse.v_latest_decisions, gtm_pulse.v_signal_actions, gtm_pulse.v_governed_signals, gtm_pulse.v_policy_changes, gtm_pulse.v_loop_proposals TO gtm_pulse_app;
GRANT INSERT ON gtm_pulse.decisions, gtm_pulse.handoffs, gtm_pulse.audit_events TO gtm_pulse_app;
GRANT USAGE ON SEQUENCE gtm_pulse.audit_events_id_seq TO gtm_pulse_app;
