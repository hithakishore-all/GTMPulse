#!/usr/bin/env node
// Builds ../demo/index.html: one self-contained page (no backend) from the console, the shared
// decision rules and the offline fixture. Same UI as the web console, labeled as a synthetic demo.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const fixture = JSON.parse(read('fixtures/run.json'));
const safe = (s) => s.replace(/<\/script/gi, '<\\/script');
let html = read('public/index.html');
html = html.replace('<!--DATA-->', `<script>window.PULSE_FIXTURE=${safe(JSON.stringify(fixture))};</script>`);
html = html.replace('<script src="decisions.js"></script>', () => `<script>${safe(read('src/decisions.js'))}</script>`);
html = html.replace('<script src="app.js"></script>', () => `<script>${safe(read('public/app.js'))}</script>`);
const outDir = path.join(root, '..', 'demo');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'index.html'), html);
console.log(`demo/index.html written (${Math.round(html.length / 1024)} KB)`);
