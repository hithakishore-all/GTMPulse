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
// DEMO_OUT, DEMO_VIDEO_SRC and DEMO_POSTER_SRC let the same page be built for another host (for example the
// portfolio site, which keeps videos in img/). Defaults suit demo/ in this repo.
const target = process.env.DEMO_OUT ? path.resolve(process.env.DEMO_OUT) : outDir;
const videoSrc = process.env.DEMO_VIDEO_SRC || 'video/gtm-pulse-walkthrough.mp4';
const posterSrc = process.env.DEMO_POSTER_SRC || 'video/poster.jpg';
// Optional walkthrough video (demo/video/, made by `make video`): goes at the top with clickable chapters.
const vdir = path.join(outDir, 'video');
const escH = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
if (fs.existsSync(path.join(vdir, 'chapters.json')) && fs.existsSync(path.join(vdir, 'gtm-pulse-walkthrough.mp4'))) {
  const ch = JSON.parse(fs.readFileSync(path.join(vdir, 'chapters.json'), 'utf8'));
  const COLORS = { 'Maya Chen': '#ff9a4d', 'Sam Okafor': '#a693ff', 'Jordan Blake': '#6cc4ef' };
  const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const items = ch.map((c, i) => `<li><button data-t="${c.t}" data-i="${i}"><span class="tm">${mmss(c.t)}</span><span><span class="who" style="color:${COLORS[c.persona] || '#a9c1d8'}">${escH(c.persona)}</span>${escH(c.title)}</span></button></li>`).join('');
  const block = `<section class="band walk" id="watch" aria-label="Walkthrough video"><div class="wrap">
  <h2>Watch GTM Pulse in under 3 minutes</h2>
  <p class="sub">A captioned walkthrough of the real app (no sound): an AE acts on buyer signals, an owner rule holds, and RevOps checks adoption and attributable impact. All data is fictional.</p>
  <div class="wgrid"><video id="walk" controls playsinline preload="metadata" poster="${escH(posterSrc)}"><source src="${escH(videoSrc)}" type="video/mp4"></video>
  <ol class="chap" id="chap" aria-label="Chapters">${items}</ol></div>
  <a class="trylink" href="#inbox" id="tryit">Try it yourself below</a></div></section>
<script>{const v=document.getElementById('walk');const bs=[...document.querySelectorAll('#chap button')];
document.getElementById('chap').addEventListener('click',(e)=>{const b=e.target.closest('button');if(!b)return;v.currentTime=Number(b.dataset.t);v.play().catch(()=>{});});
v.addEventListener('timeupdate',()=>{let k=0;bs.forEach((b,i)=>{if(Number(b.dataset.t)<=v.currentTime+0.2)k=i;});bs.forEach((b,i)=>b.setAttribute('aria-current',String(i===k)));});
const chap=document.getElementById('chap');const fit=()=>{chap.style.maxHeight=innerWidth>900?v.clientHeight+'px':'';};new ResizeObserver(fit).observe(v);fit();
document.getElementById('tryit').addEventListener('click',(e)=>{e.preventDefault();location.hash='inbox';document.getElementById('try').scrollIntoView({behavior:'smooth'});});}</script>`;
  html = html.replace('<!--VIDEO-->', block);
}
fs.mkdirSync(target, { recursive: true });
fs.writeFileSync(path.join(target, 'index.html'), html);
console.log(`${path.relative(path.join(root, '..'), path.join(target, 'index.html')) || 'index.html'} written (${Math.round(html.length / 1024)} KB)`);
