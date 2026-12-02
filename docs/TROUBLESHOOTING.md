# Troubleshooting

## Install and start

| Symptom | Cause | Fix |
| --- | --- | --- |
| `npm ci` errors about the engine or syntax | Node is too old | Install Node 22 (or 18+). With nvm: `nvm install && nvm use` |
| `EADDRINUSE: address already in use :::3000` | Something else uses port 3000 | `PORT=3001 npm run offline` |
| Page is blank | JavaScript blocked, or an old cached page | Hard reload. Check the browser console |
| Can't open the console from a phone on the same Wi-Fi | It binds to 127.0.0.1 on purpose | Set `PULSE_HOST=0.0.0.0` in `app/.env`, if you mean to |

## Postgres

| Symptom | Cause | Fix |
| --- | --- | --- |
| Log says "GTM_PULSE_ADMIN_DATABASE_URL is set but DATABASE_URL is not" | The app never uses the owner string | Set `DATABASE_URL` to the `gtm_pulse_app` login ([setup step 5](SETUP_POSTGRES.md#5-give-the-app-role-a-password-and-switch-to-live)) |
| `npm start` stops with "No engine run in the database yet" | Setup ran but no run was stored | `npm run engine` |
| `password authentication failed for user "gtm_pulse_app"` | Password not set or mistyped | Re-run `\password gtm_pulse_app` as the owner, then update `DATABASE_URL` |
| `no pg_hba.conf entry` or SSL errors on a hosted database | SSL is required | Add `?sslmode=require` to both strings |
| `permission denied for table inputs` | Expected: the app role can't read raw inputs | Use the views, or the owner string for admin work |
| `gtm_pulse.decisions is append-only` | Something tried to UPDATE or DELETE an output | By design. Add a new decision instead |
| `db:check` says DIFFERENT run | Inputs changed since the fixtures were built | `npm run engine`, then `npm run fixtures` if you want offline to match |
| Postgres test skipped | `TEST_DATABASE_URL` is not set | Point it at a throwaway database (it drops the `gtm_pulse` schema) |

## Slack

| Symptom | Cause | Fix |
| --- | --- | --- |
| Log: "Slack bot off (no tokens)" | Tokens are missing | Add both tokens ([SETUP_SLACK.md](SETUP_SLACK.md)) |
| Log: "Slack needs both…" | Only one token is set | Add the other |
| Log: "SLACK_APP_TOKEN should start with xapp-" | Tokens are swapped | Bot token is `xoxb-`, app token is `xapp-` |
| `/pulse` says "dispatch_failed" | The app isn't running, or Socket Mode is off | Start the app and enable Socket Mode in the app settings |
| No buttons on cards | You're not the owner, or not mapped | Set `PULSE_SLACK_OWNERS=<your member ID>=S01` and restart |
| `invalid_auth` | Token revoked or from another workspace | Reinstall the app and copy fresh tokens |

## Salesforce

| Symptom | Cause | Fix |
| --- | --- | --- |
| `FIELD_INTEGRITY_EXCEPTION` on state or country | Picklists expect codes | The seed already uses `BillingStateCode` and `BillingCountryCode`. Check that picklists are enabled |
| `sf: command not found` | CLI not installed | Install the Salesforce CLI and open a new terminal |
| `build_sync_sql.py` finds 0 IDs | The export came from another org, or before seeding | Re-run steps 4 and 5 in [SETUP_SALESFORCE.md](SETUP_SALESFORCE.md) |
