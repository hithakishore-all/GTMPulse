// Walkthrough overlay: caption card, highlight box, cursor, title card. Top window only; every id/class is fw- prefixed.
(() => {
  if (window.top !== window) return;
  const css = `
  #fw-cap{position:fixed;left:24px;bottom:24px;width:480px;z-index:2147483600;background:#0e1d33;color:#eef5fc;border-radius:14px;padding:16px 18px 16px 20px;border-left:6px solid var(--fw-c,#ff7a1a);box-shadow:0 14px 40px rgba(0,0,0,.35);font:15px/1.45 Inter,system-ui,sans-serif;opacity:0;transform:translateY(10px);transition:opacity .35s,transform .35s}
  #fw-cap.fw-on{opacity:1;transform:none}
  #fw-cap .fw-k{font:600 12px/1 ui-monospace,Menlo,monospace;color:#ffb35c;letter-spacing:.02em;margin-bottom:8px}
  #fw-cap .fw-t{font:700 20px/1.2 Outfit,Inter,sans-serif;margin-bottom:4px}
  #fw-cap .fw-b{color:#c6d6e6}
  #fw-hl{position:fixed;z-index:2147483500;border:3px solid #ffb020;border-radius:12px;box-shadow:0 0 0 6px rgba(255,176,32,.18),0 0 28px rgba(255,176,32,.45);pointer-events:none;opacity:0;transition:left .55s,top .55s,width .55s,height .55s,opacity .3s}
  #fw-hl.fw-on{opacity:1}
  #fw-hl .fw-tab{position:absolute;left:-3px;top:-30px;background:#ffb020;color:#1d1200;font:700 13px/1 Inter,sans-serif;padding:7px 10px;border-radius:8px 8px 8px 0;white-space:nowrap}
  #fw-hl.fw-below .fw-tab{top:auto;bottom:-30px;border-radius:0 8px 8px 8px}
  #fw-cur{position:fixed;z-index:2147483647;width:26px;height:26px;left:640px;top:400px;pointer-events:none;transition:left .75s cubic-bezier(.3,.7,.3,1),top .75s cubic-bezier(.3,.7,.3,1);filter:drop-shadow(0 3px 4px rgba(0,0,0,.45))}
  #fw-cur.fw-hide{opacity:0}
  .fw-rip{position:fixed;z-index:2147483646;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;border:3px solid #ffb020;pointer-events:none;animation:fw-rip .6s ease-out forwards}
  @keyframes fw-rip{to{transform:scale(3.2);opacity:0}}
  #fw-card{position:fixed;inset:0;z-index:2147483640;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#0b1726 0%,#123f66 55%,#4fb3e8 130%);color:#f2f7fc;opacity:0;pointer-events:none;transition:opacity .5s}
  #fw-card.fw-on{opacity:1}
  #fw-card .fw-in{max-width:820px;padding:0 40px}
  #fw-card .fw-logo{display:flex;align-items:center;gap:14px;font:700 30px/1 Outfit,sans-serif;margin-bottom:26px}
  #fw-card h1{font:700 54px/1.05 Outfit,sans-serif;letter-spacing:-.02em;margin:0 0 18px}
  #fw-card p{font:20px/1.5 Inter,sans-serif;color:#cfe2f3;margin:0 0 12px}
  #fw-card .fw-small{font:14px/1.4 ui-monospace,Menlo,monospace;color:#ffb35c;margin-top:26px}`;
  const boot = () => {
    if (document.getElementById('fw-cap')) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const cap = document.createElement('div'); cap.id = 'fw-cap'; cap.innerHTML = '<div class="fw-k"></div><div class="fw-t"></div><div class="fw-b"></div>';
    const hl = document.createElement('div'); hl.id = 'fw-hl'; hl.innerHTML = '<span class="fw-tab"></span>';
    const cur = document.createElement('div'); cur.id = 'fw-cur';
    cur.innerHTML = '<svg viewBox="0 0 26 26" width="26" height="26"><path d="M3 2l18 10-8 2-4 8z" fill="#fff" stroke="#10223a" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    const card = document.createElement('div'); card.id = 'fw-card';
    document.body.append(cap, hl, card, cur);
    const save = (k, v) => { try { localStorage.setItem('fw-' + k, JSON.stringify(v)); } catch (_) {} };
    const load = (k) => { try { return JSON.parse(localStorage.getItem('fw-' + k)); } catch (_) { return null; } };
    const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    const fw = {
      cap(k, t, b, color, instant) {
        cap.style.setProperty('--fw-c', color || '#ff7a1a');
        const set = () => { cap.querySelector('.fw-k').textContent = k; cap.querySelector('.fw-t').textContent = t; cap.querySelector('.fw-b').textContent = b; cap.classList.add('fw-on'); };
        if (instant || !cap.classList.contains('fw-on')) set(); else { cap.classList.remove('fw-on'); setTimeout(set, 220); }
        save('cap', [k, t, b, color]);
      },
      nocap() { cap.classList.remove('fw-on'); save('cap', null); },
      cur(x, y) { cur.style.left = x + 'px'; cur.style.top = y + 'px'; save('cur', [x, y]); },
      ripple(x, y) { const r = document.createElement('div'); r.className = 'fw-rip'; r.style.left = x + 'px'; r.style.top = y + 'px'; document.body.appendChild(r); setTimeout(() => r.remove(), 700); },
      hl(x, y, w, h, label) { hl.style.left = (x - 8) + 'px'; hl.style.top = (y - 8) + 'px'; hl.style.width = (w + 16) + 'px'; hl.style.height = (h + 16) + 'px'; hl.querySelector('.fw-tab').textContent = label || ''; hl.classList.toggle('fw-below', y < 60); hl.classList.add('fw-on'); },
      nohl() { hl.classList.remove('fw-on'); },
      card(html) { card.innerHTML = '<div class="fw-in">' + html + '</div>'; card.classList.add('fw-on'); cur.classList.add('fw-hide'); },
      nocard() { card.classList.remove('fw-on'); cur.classList.remove('fw-hide'); },
      esc,
    };
    window.__fw = fw;
    const c = load('cap'); if (c) fw.cap(c[0], c[1], c[2], c[3], true);
    const p = load('cur'); if (p) { cur.style.transition = 'none'; fw.cur(p[0], p[1]); requestAnimationFrame(() => { cur.style.transition = ''; }); }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
