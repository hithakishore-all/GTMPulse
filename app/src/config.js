// Reads .env and works out how the app should run. Never prints secrets.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

function parseOwners(s) {
  // PULSE_SLACK_OWNERS="U0123ABCD=S01,U0456EFGH=S04" maps Slack users to demo sellers (owner-only approvals)
  const map = {};
  for (const pair of String(s || '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const [u, sid] = pair.split('=').map((x) => (x || '').trim());
    if (u && sid) map[u] = sid;
  }
  return map;
}

function load(argv = process.argv, env = process.env) {
  const offlineFlag = argv.includes('--offline');
  const dbUrl = env.DATABASE_URL || '';
  const adminUrl = env.GTM_PULSE_ADMIN_DATABASE_URL || '';
  const notes = [];
  let mode = 'offline';
  if (offlineFlag) notes.push('Started with --offline: using fixtures/run.json. Decisions are kept in memory only.');
  else if (dbUrl) mode = 'live';
  else if (adminUrl) notes.push('GTM_PULSE_ADMIN_DATABASE_URL is set but DATABASE_URL is not, so the app stayed offline. The app never connects as the owner; set DATABASE_URL to the gtm_pulse_app login (docs/SETUP_POSTGRES.md, step 5).');
  else notes.push('No DATABASE_URL: running offline on fixtures/run.json. To go live, follow docs/SETUP_POSTGRES.md.');
  const bot = env.SLACK_BOT_TOKEN || ''; const app = env.SLACK_APP_TOKEN || '';
  const slack = { enabled: !!(bot && app), bot, app, owners: parseOwners(env.PULSE_SLACK_OWNERS) };
  if (bot && !bot.startsWith('xoxb-')) notes.push('SLACK_BOT_TOKEN should start with xoxb- (docs/SETUP_SLACK.md, step 4).');
  if (app && !app.startsWith('xapp-')) notes.push('SLACK_APP_TOKEN should start with xapp- (docs/SETUP_SLACK.md, step 5).');
  if ((bot && !app) || (!bot && app)) notes.push('Slack needs both SLACK_BOT_TOKEN and SLACK_APP_TOKEN; the bot is off (docs/SETUP_SLACK.md).');
  if (slack.enabled && !Object.keys(slack.owners).length) notes.push('PULSE_SLACK_OWNERS is empty, so nobody can approve from Slack yet (docs/SETUP_SLACK.md, step 7).');
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT must be a number between 0 and 65535');
  return { mode, host: env.PULSE_HOST || '127.0.0.1', port, dbUrl, adminUrl, slack, notes };
}

module.exports = { load, parseOwners };
