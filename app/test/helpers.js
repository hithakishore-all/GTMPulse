// Starts the real server (node src/index.js) on a free port and waits until it answers.
const { spawn } = require('child_process');
const net = require('net');
const path = require('path');

function freePort() {
  return new Promise((resolve, reject) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); s.on('error', reject); });
}
async function startServer({ args = [], env = {} } = {}) {
  const port = await freePort();
  const childEnv = Object.assign({}, process.env, { PORT: String(port), PULSE_HOST: '127.0.0.1', SLACK_BOT_TOKEN: '', SLACK_APP_TOKEN: '', DATABASE_URL: '', GTM_PULSE_ADMIN_DATABASE_URL: '' }, env);
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'index.js'), ...args], { env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(base + '/api/health'); if (r.ok) break; } catch (_) { /* not up yet */ }
    if (child.exitCode !== null) throw new Error('server exited: ' + log);
    await new Promise((r) => setTimeout(r, 100));
  }
  const stop = () => new Promise((resolve) => { if (child.exitCode !== null) return resolve(); child.once('exit', resolve); child.kill('SIGTERM'); });
  const json = async (p, opts) => { const r = await fetch(base + p, opts); return { status: r.status, body: await r.json().catch(() => null) }; };
  const post = (p, body, raw) => json(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw || JSON.stringify(body) });
  return { base, stop, json, post, log: () => log };
}
module.exports = { startServer };
