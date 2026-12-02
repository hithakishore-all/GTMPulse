// Talks to the real server over stdio with the MCP client, offline (bundled run) and, if
// TEST_READER_DATABASE_URL is set, live against Postgres as the read-only reader role.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');

async function connect(env = {}) {
  const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(__dirname, '..', 'server', 'index.js')], env: Object.assign({}, process.env, { PULSE_MCP_DATABASE_URL: '' }, env), stderr: 'pipe' });
  const client = new Client({ name: 'pulse-test', version: '1.0.0' });
  await client.connect(transport);
  const call = async (name, args) => { const r = await client.callTool({ name, arguments: args }); assert.ok(!r.isError, r.content[0].text); return JSON.parse(r.content[0].text); };
  return { client, call };
}

async function exercise(call, client, expectSource) {
  const tools = (await client.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(tools, ['feedback_loop', 'get_account', 'list_pending_actions', 'pulse_metrics', 'search_signals']);
  const fl = await call('feedback_loop', {});
  assert.equal(fl.proposals[0].change, 'Promote VP of Operations in Logistics: 1.00 -> 1.18'); assert.ok(fl.proposals[0].buyer_quotes.some((q) => q.evidence_id === 'EV-REPLY-RP0068'));
  assert.deepEqual(fl.canary_reviews.map((c) => c.verdict), ['keep', 'roll_back']);
  const r = await call('search_signals', { query: 'budget opens next quarter' });
  assert.match(r.data_source, expectSource);
  assert.equal(r.signals[0].account, 'Northwind Logistics');
  const t = r.signals[0].extracted.find((x) => x.field === 'timing');
  assert.equal(t.value, 'next quarter'); assert.ok(r.signals[0].buyer_words.includes(t.buyer_quote)); assert.equal(r.signals[0].evidence_id, 'EV-REPLY-RP0068');
  const st = await call('search_signals', { field: 'stakeholder' });
  assert.ok(st.signals.some((s) => s.account === 'Halcyon Health'));
  const so = await call('get_account', { account: 'solano' });
  assert.equal(so.signals[0].validator.attempts, 2);
  const none = await call('get_account', { account: 'Acme Imaginary' });
  assert.equal(none.found, false);
  const p = await call('list_pending_actions', { owner: 'Maya Chen' });
  assert.ok(p.pending.every((x) => x.owner === 'Maya Chen')); assert.ok(p.pending.some((x) => x.account === 'Northwind Logistics'));
  const m = await call('pulse_metrics', {});
  assert.equal(m.north_star.value, 10.8); assert.match(m.labels, /Never call influenced pipeline attributable/);
  await assert.rejects(client.callTool({ name: 'search_signals', arguments: { signal_class: 'nope' } }), /Invalid arguments/);
}

test('offline: tools answer with quotes and evidence IDs', async () => {
  const { client, call } = await connect();
  try { await exercise(call, client, /offline/); } finally { await client.close(); }
});

test('live: read-only reader role', { skip: !process.env.TEST_READER_DATABASE_URL && 'set TEST_READER_DATABASE_URL to the gtm_pulse_reader login' }, async () => {
  const { client, call } = await connect({ PULSE_MCP_DATABASE_URL: process.env.TEST_READER_DATABASE_URL });
  try { await exercise(call, client, /live/); } finally { await client.close(); }
});
