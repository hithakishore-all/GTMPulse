// Postgres test. Skipped unless TEST_DATABASE_URL points at a THROWAWAY database (owner rights).
// It drops and recreates the gtm_pulse schema, runs setup with the app role, checks the Postgres run equals
// the offline fixtures, checks the app role is refused writes it should not have, then walks the workflow live.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const { startServer } = require('./helpers');
const { walkWorkflow } = require('./workflow');

const URL_ = process.env.TEST_DATABASE_URL;
test('postgres: setup, parity with fixtures, least privilege, live workflow', { skip: !URL_ && 'set TEST_DATABASE_URL to a throwaway database to run' }, async () => {
  const owner = new Client({ connectionString: URL_ }); await owner.connect();
  await owner.query('DROP SCHEMA IF EXISTS gtm_pulse CASCADE');
  await owner.end();
  const { setup } = require('../src/db-setup');
  await setup(URL_, { appRole: true, log: () => {} });

  const c = new Client({ connectionString: URL_ }); await c.connect();
  const run = (await c.query('SELECT output FROM gtm_pulse.v_latest_run')).rows[0].output;
  const fx = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'run.json'), 'utf8'));
  assert.equal(run.run.id, fx.run.id);
  assert.deepEqual(run.signals, fx.signals, 'Postgres run equals the offline fixtures run');
  assert.deepEqual(run.metrics, fx.metrics);
  assert.deepEqual(run.loop, fx.loop, 'Feedback Loop output matches too');
  // roles are shared across databases on one server: reuse gtm_pulse_app, set a throwaway password for the test
  await c.query("ALTER ROLE gtm_pulse_app PASSWORD 'pulse_test_only'");
  await assert.rejects(c.query('UPDATE gtm_pulse.runs SET engine_version = $1', ['x']), /append-only/);
  await c.end();

  const u = new URL(URL_); u.username = 'gtm_pulse_app'; u.password = 'pulse_test_only';
  const app = new Client({ connectionString: u.toString() }); await app.connect();
  await assert.rejects(app.query('SELECT * FROM gtm_pulse.inputs LIMIT 1'), /permission denied/);
  await assert.rejects(app.query("INSERT INTO gtm_pulse.runs (run_id, engine_version, input_hash, demo_today, output) VALUES ('x','x','x','2026-01-01','{}')"), /permission denied/);
  await assert.rejects(app.query('DELETE FROM gtm_pulse.decisions'), /permission denied/);
  assert.ok((await app.query('SELECT count(*)::int AS n FROM gtm_pulse.v_governed_signals')).rows[0].n > 0);
  await app.end();

  const srv = await startServer({ env: { DATABASE_URL: u.toString() } });
  try { await walkWorkflow(srv, 'live'); } finally { await srv.stop(); }
});
