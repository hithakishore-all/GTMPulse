# Set up the Slack bot (optional)

The bot uses **Socket Mode**, so it needs no public URL and works from your laptop. Use a workspace where you're allowed to install apps (a free personal workspace is ideal).

1. **Create the app from the manifest.** Go to <https://api.slack.com/apps>, click **Create New App**, choose **From a manifest**, pick your workspace, then paste the contents of `app/slack-manifest.yml`. Click **Create**.
2. **Check the settings.** The manifest turns on Socket Mode, Interactivity and the `/pulse` command. Bot scopes: `commands`, `chat:write`, `chat:write.public`, `app_mentions:read`.
3. **Install it.** Go to **Install App**, click **Install to Workspace**, then click **Allow**.
4. **Copy the bot token.** On the same page, copy the **Bot User OAuth Token** (it starts with `xoxb-`) and paste it into `app/.env` after `SLACK_BOT_TOKEN=`.
5. **Create the app-level token.** Go to **Basic Information**, find **App-Level Tokens**, then click **Generate Token and Scopes**. Name it `socket`, add the scope `connections:write` and click **Generate**. Copy the token (it starts with `xapp-`) into `app/.env` after `SLACK_APP_TOKEN=`.
6. **Find your Slack user ID.** In Slack, click your profile picture, choose **Profile**, open the **⋯** menu and click **Copy member ID**. It looks like `U0123ABCD`.
7. **Map yourself to a demo seller** so you can approve. In `app/.env`: `PULSE_SLACK_OWNERS=U0123ABCD=S01`. That makes you Maya Chen, who owns Northwind Logistics, Quillon Retail and Solano Energy. Add more pairs with commas, for example `U0123ABCD=S01,U0456EFGH=S04`.
8. **Start the app.** Run `npm start` or `npm run offline`. The log should say `Slack bot connected (Socket Mode)`.

## Try it

| Type in Slack | Expect |
| --- | --- |
| `/pulse` | Your inbox with Approve, Edit and Dismiss buttons on your accounts |
| `/pulse northwind` | Northwind Logistics card: high intent, 3 actions |
| `/pulse solano` | Solano Energy card with the validator note (a "budget confirmed" claim was rejected) |
| `/pulse halcyon` | Read-only card unless you're mapped to S04 (owner rule) |
| `/pulse digest` | Team numbers |
| `/pulse loop` | Feedback Loop proposals; buttons if you're mapped to `R01` (RevOps) or `R02` (Enablement) |

To check a token without printing it: `grep SLACK_BOT_TOKEN app/.env | cut -c1-21` shows only the prefix.
