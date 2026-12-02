# Ask Claude about GTM Pulse (MCP)

GTM Pulse ships a **read-only MCP server** (`mcp/`), so Claude can answer questions like:

- "Which accounts said budget opens next quarter?"
- "Who asked to bring a new stakeholder into the deal?"
- "What's waiting on Maya Chen?"
- "How many meetings are attributable, not just influenced?"

Every answer comes back with the buyer's exact words, the quote behind each extracted field and an evidence ID (for example `EV-REPLY-RP0068`). Claude is told to quote and cite rather than paraphrase. The server cannot approve, edit or send anything.

| Tool | What it answers |
| --- | --- |
| `search_signals` | Find replies by what the buyer said, signal class, extracted field (timing, budget, stakeholder…) or account |
| `get_account` | Everything about one account: signals, next actions and whether the owner approved them, stalled outreach, bounced contacts |
| `list_pending_actions` | What is waiting on each seller |
| `pulse_metrics` | North star, adoption, signal mix vs. holdout, classifier quality, impact with assisted / influenced / attributable labels |
| `feedback_loop` | Proposed changes with their evidence, what was not proposed and why, and canary keep or roll-back verdicts |

## Option A: one-click Claude Desktop extension (easiest)

1. Get `gtm-pulse.mcpb`: download [mcp/dist/gtm-pulse.mcpb](../mcp/dist/gtm-pulse.mcpb) from the repo (on GitHub, open it and click **Download raw file**), or build it yourself with `cd mcp && npm ci && npm run pack`.
2. Double-click `gtm-pulse.mcpb`. Claude Desktop opens an install screen. Click **Install**.
3. Leave **Postgres reader connection string** empty to use the bundled demo data (fictional). That's all you need to try it.
4. In a new chat, ask: *"Using GTM Pulse, which accounts said budget opens next quarter? Quote them."*

Needs the Claude Desktop app (macOS or Windows). Node is built into Claude Desktop, so you don't need to install it.

## Option B: Claude Code

```bash
cd GTMPulse/mcp && npm ci
claude mcp add gtm-pulse -- node "$(pwd)/server/index.js"
# live data instead of the bundled demo run:
claude mcp add gtm-pulse -e PULSE_MCP_DATABASE_URL="postgresql://gtm_pulse_reader:PASSWORD@HOST/DB?sslmode=require" -- node "$(pwd)/server/index.js"
```

## Option C: any MCP client (JSON config)

```json
{
  "mcpServers": {
    "gtm-pulse": {
      "command": "node",
      "args": ["/absolute/path/to/GTMPulse/mcp/server/index.js"],
      "env": { "PULSE_MCP_DATABASE_URL": "" }
    }
  }
}
```

## Point it at your own database (live)

Claude gets its **own** login, `gtm_pulse_reader`, which is separate from the app's:

| Role | Can do |
| --- | --- |
| `gtm_pulse_reader` (Claude) | SELECT on `v_governed_signals`, `v_signal_actions`, `v_latest_run`, `v_loop_proposals` and `v_policy_changes` only. Read-only transactions and a 10-second statement timeout are forced on the role |
| `gtm_pulse_app` (web console, Slack) | Reads outputs, inserts decisions, hand-offs and audit |
| Owner | Setup and engine runs only |

1. Create the role (with the owner connection in `app/.env`):
   ```bash
   cd app && npm run db:setup -- --reader-role
   ```
2. Set its password yourself, so it never passes through anyone else:
   ```bash
   psql "<owner connection string>" -c "\password gtm_pulse_reader"
   ```
3. Put `postgresql://gtm_pulse_reader:<password>@<host>/<db>?sslmode=require` in the extension's **Postgres reader connection string** setting (Claude Desktop → Settings → Extensions → GTM Pulse → Configure), or in `PULSE_MCP_DATABASE_URL` for options B and C.

Every answer says which source it used: `offline (bundled synthetic demo run)` or `live (Postgres, read-only reader role)`.

## Test it

```bash
cd mcp && npm ci && npm test                       # offline, through a real MCP client
TEST_READER_DATABASE_URL="postgresql://gtm_pulse_reader:...@host/db" npm test   # also live
```

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Claude doesn't use the tools | Start a new chat and say "Using GTM Pulse, …" once. Check the extension is enabled in Settings → Extensions |
| "The database has no GTM Pulse run yet" | Run `npm run engine` in `app/` |
| `permission denied for table inputs` | Expected. The reader role only sees governed views |
| `password authentication failed for user "gtm_pulse_reader"` | Re-run step 2, then update the setting |
| Answers say `offline` when you set a URL | The setting is empty or still a placeholder. Re-enter it and restart Claude Desktop |
