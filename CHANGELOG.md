# Changelog

## 1.1.0 (2026-12-01)

- **Feedback Loop:** capped, evidence-backed change proposals for Account Focus, BGI and SalesLore; owner-only approval; 50% canary; keep or roll back against control; stop rules (needs more data, protected segments, data fixes).
- New console tab, `/pulse loop` in Slack, `feedback_loop` tool for Claude, views `v_loop_proposals` and `v_policy_changes`.

## 1.0.1 (2026-12-01)

- Timing values come from the whole sentence ("budget opens in Q1" is Q1, not "next quarter"); run IDs now change when engine output changes.
- Read-only `gtm_pulse_reader` role and a Claude MCP server / Desktop extension (`mcp/`).

## 1.0.0 (2026-12-01)

- First prototype: shared event contract across Account Focus, Buying Group Intelligence, GTM Orbit and SalesLore.
- Customer Signal Engine: 6 classes, quote-backed fields, confidence, validator with up to 2 retries.
- Behavioral Signal Engine: funnel from viewed to outcome, acceptance, retention, overrides with reasons, stalled approvals.
- Outcome layer: AI-assisted, AI-influenced and AI-attributable labels against a shadow-mode holdout; ROI worked out.
- Web console (Signal inbox, Adoption, Customer signals, Impact, How it works), Slack bot (`/pulse`), Postgres with a least-privilege app role, offline mode, static demo page.
