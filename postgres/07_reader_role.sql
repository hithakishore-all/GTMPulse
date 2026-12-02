-- Read-only login for Claude (the GTM Pulse MCP server) and BI tools.
-- It can read ONLY the governed views: no raw inputs, no writes of any kind.
-- Created WITHOUT a password. Set one yourself:  psql "<owner connection string>" -c "\password gtm_pulse_reader"
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gtm_pulse_reader') THEN
    CREATE ROLE gtm_pulse_reader LOGIN;
  END IF;
END $$;
ALTER ROLE gtm_pulse_reader SET default_transaction_read_only = on;
ALTER ROLE gtm_pulse_reader SET statement_timeout = '10s';
GRANT USAGE ON SCHEMA gtm_pulse TO gtm_pulse_reader;
REVOKE ALL ON ALL TABLES IN SCHEMA gtm_pulse FROM gtm_pulse_reader;
GRANT SELECT ON gtm_pulse.v_governed_signals, gtm_pulse.v_signal_actions, gtm_pulse.v_latest_run, gtm_pulse.v_loop_proposals, gtm_pulse.v_policy_changes TO gtm_pulse_reader;
