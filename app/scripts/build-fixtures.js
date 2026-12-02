#!/usr/bin/env node
// Builds fixtures/run.json: the offline snapshot, produced by the same engine code the server deploys.
const fs = require('fs');
const path = require('path');
const engine = require('../src/engine');
const seedPath = path.join(__dirname, '..', '..', 'data', 'seed.json');
const seed = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
const out = engine.run(seed);
const fixture = Object.assign({ config: seed.config, sellers: seed.sellers, owners: seed.owners || [], products: seed.products }, out);
const dest = path.join(__dirname, '..', 'fixtures', 'run.json');
fs.writeFileSync(dest, JSON.stringify(fixture, null, 1) + '\n');
console.log(`fixtures/run.json written: ${out.run.id}, ${out.signals.length} signals, ${out.stalls.length} stalls, ${out.stale_contacts.length} stale contacts`);
