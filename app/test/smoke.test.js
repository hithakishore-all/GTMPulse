// End-to-end smoke test, offline: starts the real server on a free port and walks the whole workflow.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer } = require('./helpers');
const { walkWorkflow } = require('./workflow');
const engine = require('../src/engine');
const B = require('../src/slack-blocks');
const { load } = require('../src/config');

test('engine is deterministic and matches the shipped fixtures', () => {
  const seed = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'data', 'seed.json'), 'utf8'));
  const a = engine.run(seed); const b = engine.run(seed);
  assert.deepEqual(a, b);
  const fx = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'run.json'), 'utf8'));
  assert.equal(fx.run.id, a.run.id, 'fixtures are stale: run `npm run fixtures`');
});

test('validator rejects a field whose quote is not in the buyer\'s words', () => {
  const r = engine.classifyReply({ text: 'We might look at this next year.' }, { modelHook: () => ({ budget: { value: 'confirmed', quote: 'budget is confirmed' } }) });
  assert.equal(r.validator.attempts, 2); assert.equal(r.fields.budget, undefined); assert.equal(r.class, 'future_buying');
  const v = engine.validate('Hello there.', { meeting: { value: 'x', quote: 'not here' } });
  assert.equal(v.ok, false);
});

test('config explains why the app stayed offline', () => {
  const c = load(['node', 'x'], { GTM_PULSE_ADMIN_DATABASE_URL: 'postgres://x' });
  assert.equal(c.mode, 'offline'); assert.match(c.notes.join(' '), /DATABASE_URL is not/);
  assert.equal(load(['node', 'x'], { DATABASE_URL: 'postgres://y' }).mode, 'live');
  assert.equal(load(['node', 'x', '--offline'], { DATABASE_URL: 'postgres://y' }).mode, 'offline');
  assert.match(load(['node', 'x'], { SLACK_BOT_TOKEN: 'xoxb-1' }).notes.join(' '), /both/);
});

test('slack blocks: owner sees buttons, others do not; inbox stays under 50 blocks', () => {
  const fx = Object.assign({ mode: 'offline', decisions: [], handoffs: [] }, JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'run.json'), 'utf8')));
  const nw = fx.signals.find((g) => g.hero_n === 1);
  assert.ok(B.card(fx, nw, 'S01').some((b) => b.type === 'actions'));
  assert.ok(!B.card(fx, nw, 'S04').some((b) => b.type === 'actions'));
  assert.ok(B.inbox(fx, null).blocks.length <= 50);
  assert.match(B.digest(fx).text, /north star/);
  assert.equal(B.findByAccount(fx, 'solano').hero_n, 8);
  const lb = B.loop(fx, 'R01');
  assert.ok(lb.blocks.some((b) => b.type === 'actions')); assert.ok(!B.loop(fx, 'S01').blocks.some((b) => b.type === 'actions')); assert.ok(lb.blocks.length <= 50);
});

test('offline server: full workflow through the API', async () => {
  const srv = await startServer({ args: ['--offline'] });
  try { await walkWorkflow(srv, 'offline'); } finally { await srv.stop(); }
});
