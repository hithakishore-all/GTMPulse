# Security

GTM Pulse is a portfolio prototype that runs on fictional data. If you find a security issue, please open a private security advisory on this repository (Security tab → Report a vulnerability) rather than a public issue.

## How the prototype protects data

- **Least privilege.** The app connects as `gtm_pulse_app`, which can read views and outputs and can only *insert* decisions, hand-offs and audit events. Setup and engine runs use a separate owner connection that the app never uses.
- **Append-only outputs.** Database triggers refuse updates and deletes on runs, signals, decisions, hand-offs and audit events.
- **No outbound actions.** Pulse never emails, books meetings or edits a CRM. Approving an action writes a hand-off record for the owning product.
- **Owner-only decisions.** Only the account's seller can approve, edit or dismiss an action, in the web console and in Slack.
- **Local by default.** The web console binds to `127.0.0.1`. Set `PULSE_HOST` only if you mean to open it to your network.
- **Secrets stay out of git.** `.env`, `.keys/`, Salesforce exports and the generated sync SQL are git-ignored. You paste tokens and connection strings into `app/.env` yourself.
