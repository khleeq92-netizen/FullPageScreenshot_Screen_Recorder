// Area / element selector – injected on demand when the user chooses "Select area" or "Capture element".
// Area mode: drag a rectangle. Element mode: hover to highlight, ↑/↓ for parent/child, click to pick.
// The overlay removes itself before reporting the selection, so it never appears in the capture.
(() => {
  if (window.__fphdSelector) { window.__fphdSelector.restart?.(); return; }

  const host = document.createElement('div');
  host.id = '__fphd_select__';
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
  <style>
    * { box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
    .layer { position: fixed; inset: 0; cursor: crosshair; }
    .dim { position: fixed; background: rgba(15, 23, 42, .45); pointer-events: none; }
    .sel { position: fixed; border: 2px solid #3b82f6; box-shadow: 0 0 0 1px rgba(255,255,255,.7) inset; pointer-events: none; display: none; }
    .el { position: fixed; border: 2px solid #f59e0b; background: rgba(245, 158, 11, .14); pointer-events: none; display: none; transition: all .05s; }
    .size { position: fixed; background: #111827; color: #fff; font: 600 12px/1 system-ui; padding: 5px 7px; border-radius: 6px; pointer-events: none; display: none; white-space: nowrap; }
    .hint { position: fixed; top: 14px; left: 50%; transform: translateX(-50%); display: flex; gap: 8px; align-items: center;
      background: rgba(17,24,39,.94); color: #fff; padding: 7px 8px 7px 14px; border-radius: 12px; font-size: 13px; box-shadow: 0 8px 30px rgba(0,0,0,.35); cursor: default; }
    .hint b { font-weight: 600; }
    .seg { display: inline-flex; background: rgba(255,255,255,.12); border-radius: 8px; padding: 2px; }
    .seg button, .bar button { all: unset; cursor: pointer; padding: 6px 11px; border-radius: 7px; font: 600 12px system-ui; color: #fff; }
    .seg button.on { background: #3b82f6; }
    .bar { position: fixed; display: none; gap: 4px; background: rgba(17,24,39,.96); padding: 5px; border-radius: 10px; box-shadow: 0 8px 30px rgba(0,0,0,.35); }
    .bar button:hover { background: rgba(255,255,255,.14); }
    .bar button.primary { background: #2563eb; }
    .bar button.primary:hover { background: #1d4ed8; }
    kbd { font: 11px ui-monospace, monospace; background: rgba(255,255,255,.15); padding: 1px 5px; border-radius: 4px; }
  </style>
  <div class="layer"></div>
  <div class="dim d1"></div><div class="dim d2"></div><div class="dim d3"></div><div class="dim d4"></div>
  <div class="sel"></div><div class="el"></div><div class="size"></div>
  <div class="hint"><span class="msg"></span><span class="seg"><button data-mode="region" title="Drag to select an area (A)">Area</button><button data-mode="element" title="Pick an element (E)">Element</button></span><span class="seg"><button data-shot="visible" title="Capture the visible screen (W)">Visible</button><button data-shot="full" title="Capture the full page (F)">Full page</button></span><button class="x" title="Cancel (Esc)" style="all:unset;cursor:pointer;padding:4px 8px;color:#fff">✕</button></div>
  <div class="bar">
    <button class="primary" data-act="copy" title="Copy to clipboard (Enter)">Copy</button>
    <button data-act="edit" title="Open in the editor (Shift+Enter)">Edit</button>
    <button data-act="redo" title="Select again">Reselect</button>
    <button data-act="cancel" title="Cancel (Esc)">✕</button>
  </div>`;
  const $ = (s) => root.querySelector(s);
  const layer = $('.layer'); const sel = $('.sel'); const elBox = $('.el'); const size = $('.size'); const bar = $('.bar');
  const dims = [$('.d1'), $('.d2'), $('.d3'), $('.d4')];

  const st = { mode: 'region', start: null, rect: null, el: null, picked: false, done: false };

  function setMode(mode) {
    st.mode = mode; st.rect = null; st.el = null; st.picked = false; st.start = null;
    for (const b of root.querySelectorAll('.seg button')) b.classList.toggle('on', b.dataset.mode === mode);
    $('.msg').innerHTML = mode === 'region'
      ? '<b>Drag</b> to select an area · <kbd>F</kbd> full page · <kbd>W</kbd> visible · <kbd>Esc</kbd> cancel'
      : '<b>Click</b> an element · <kbd>↑</kbd>/<kbd>↓</kbd> parent/child · <kbd>Esc</kbd> cancel';
    layer.style.cursor = mode === 'region' ? 'crosshair' : 'default';
    sel.style.display = 'none'; elBox.style.display = 'none'; bar.style.display = 'none'; size.style.display = 'none';
    shade(null);
  }

  function shade(r) {
    const W = innerWidth; const H = innerHeight;
    if (!r) { dims[0].style.cssText = 'left:0;top:0;width:100vw;height:100vh'; for (const d of dims.slice(1)) d.style.cssText = 'display:none'; return; }
    dims[0].style.cssText = `left:0;top:0;width:${W}px;height:${Math.max(0, r.y)}px`;
    dims[1].style.cssText = `left:0;top:${r.y + r.h}px;width:${W}px;height:${Math.max(0, H - r.y - r.h)}px`;
    dims[2].style.cssText = `left:0;top:${r.y}px;width:${Math.max(0, r.x)}px;height:${r.h}px`;
    dims[3].style.cssText = `left:${r.x + r.w}px;top:${r.y}px;width:${Math.max(0, W - r.x - r.w)}px;height:${r.h}px`;
  }

  function showSize(r, label) {
    size.style.display = 'block';
    size.textContent = label || `${Math.round(r.w * devicePixelRatio)} × ${Math.round(r.h * devicePixelRatio)} px`;
    const below = r.y + r.h + 30 < innerHeight;
    size.style.left = `${Math.max(4, Math.min(innerWidth - 220, r.x))}px`;
    size.style.top = `${below ? r.y + r.h + 6 : Math.max(4, r.y - 28)}px`;
  }

  function showBar(r) {
    bar.style.display = 'flex';
    const bw = 260; const bh = 40;
    const x = Math.max(6, Math.min(innerWidth - bw - 6, r.x + r.w - bw));
    let y = r.y + r.h + 36; if (y + bh > innerHeight) y = Math.max(6, r.y - bh - 34); if (y < 6) y = Math.min(innerHeight - bh - 6, r.y + 8);
    bar.style.left = `${x}px`; bar.style.top = `${y}px`;
  }

  function clipRect(r) {
    const x = Math.max(0, r.x); const y = Math.max(0, r.y);
    return { x, y, w: Math.max(0, Math.min(innerWidth, r.x + r.w) - x), h: Math.max(0, Math.min(innerHeight, r.y + r.h) - y) };
  }

  function elementAt(x, y) {
    host.style.pointerEvents = 'none';
    const e = document.elementFromPoint(x, y);
    host.style.pointerEvents = '';
    return e && e !== document.documentElement ? e : document.body;
  }

  function highlight(e) {
    st.el = e;
    const r = e.getBoundingClientRect();
    const v = clipRect({ x: r.left, y: r.top, w: r.width, h: r.height });
    elBox.style.display = 'block';
    Object.assign(elBox.style, { left: `${v.x}px`, top: `${v.y}px`, width: `${v.w}px`, height: `${v.h}px` });
    shade(v);
    const name = e.tagName.toLowerCase() + (e.id ? `#${e.id}` : '') + (e.classList.length ? `.${[...e.classList].slice(0, 2).join('.')}` : '');
    showSize(v, `${name}  ${Math.round(r.width * devicePixelRatio)} × ${Math.round(r.height * devicePixelRatio)} px${r.height > innerHeight ? ' (taller than the screen – captured in full)' : ''}`);
    return v;
  }

  // ---- area mode
  layer.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    if (st.mode === 'element') {
      if (!st.el) highlight(elementAt(e.clientX, e.clientY));
      st.picked = true; bar.style.display = 'flex'; showBar(clipRect(rectOf(st.el)));
      return;
    }
    bar.style.display = 'none';
    st.start = { x: e.clientX, y: e.clientY };
    layer.setPointerCapture(e.pointerId);
  });
  layer.addEventListener('pointermove', (e) => {
    if (st.mode === 'element') { if (!st.picked) highlight(elementAt(e.clientX, e.clientY)); return; }
    if (!st.start) return;
    const r = { x: Math.min(st.start.x, e.clientX), y: Math.min(st.start.y, e.clientY), w: Math.abs(e.clientX - st.start.x), h: Math.abs(e.clientY - st.start.y) };
    st.rect = clipRect(r);
    sel.style.display = 'block';
    Object.assign(sel.style, { left: `${st.rect.x}px`, top: `${st.rect.y}px`, width: `${st.rect.w}px`, height: `${st.rect.h}px` });
    shade(st.rect); showSize(st.rect);
  });
  layer.addEventListener('pointerup', () => {
    if (st.mode !== 'region' || !st.start) return;
    st.start = null;
    if (!st.rect || st.rect.w < 4 || st.rect.h < 4) { st.rect = null; sel.style.display = 'none'; size.style.display = 'none'; shade(null); return; }
    showBar(st.rect);
  });

  const rectOf = (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };

  // ---- actions
  async function finish(action) {
    if (st.done) return;
    if (action === 'cancel') { teardown(); chrome.runtime.sendMessage({ type: 'select:result', action: 'cancel' }).catch(() => {}); return; }
    let payload;
    if (st.mode === 'region') {
      if (!st.rect) return;
      payload = { mode: 'region', rect: st.rect };
    } else {
      if (!st.el) return;
      document.querySelectorAll('[data-fphd-target]').forEach((x) => x.removeAttribute('data-fphd-target'));
      st.el.setAttribute('data-fphd-target', '1');
      payload = { mode: 'element' };
    }
    st.done = true;
    teardown();
    // Wait until the overlay is gone from the screen before the capture happens.
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    chrome.runtime.sendMessage({ type: 'select:result', action, ...payload }).catch(() => {});
  }

  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.act === 'redo') setMode(st.mode); else finish(b.dataset.act);
  });
  $('.hint').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.classList.contains('x')) finish('cancel'); else if (b.dataset.mode) setMode(b.dataset.mode); else if (b.dataset.shot) shoot(b.dataset.shot);
  });

  /** Whole-page / visible captures chosen from the bar: hand over to the normal capture flow. */
  async function shoot(mode) {
    if (st.done) return;
    st.done = true; teardown();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    chrome.runtime.sendMessage({ type: 'select:result', action: 'auto', mode }).catch(() => {});
  }

  function onKey(e) {
    e.stopPropagation();
    if (!e.ctrlKey && !e.metaKey && !e.altKey && !(st.mode === 'region' && st.rect)) {
      const k = e.key.toLowerCase();
      if (k === 'f') { e.preventDefault(); shoot('full'); return; }
      if (k === 'w') { e.preventDefault(); shoot('visible'); return; }
      if (k === 'e' && st.mode !== 'element') { e.preventDefault(); setMode('element'); return; }
      if (k === 'a' && st.mode !== 'region') { e.preventDefault(); setMode('region'); return; }
    }
    if (e.key === 'Escape') { e.preventDefault(); finish('cancel'); return; }
    if (e.key === 'Enter') { e.preventDefault(); if (st.mode === 'element' && st.el) st.picked = true; finish(e.shiftKey ? 'edit' : 'copy'); return; }
    if (st.mode === 'element' && st.el) {
      if (e.key === 'ArrowUp' && st.el.parentElement && st.el.parentElement !== document.documentElement) { e.preventDefault(); const v = highlight(st.el.parentElement); if (st.picked) showBar(v); }
      if (e.key === 'ArrowDown' && st.el.firstElementChild) { e.preventDefault(); const v = highlight(st.el.firstElementChild); if (st.picked) showBar(v); }
    }
  }

  function teardown() {
    chrome.runtime.onMessage.removeListener(onMsg); // a later injection gets its own fresh instance
    removeEventListener('keydown', onKey, true);
    removeEventListener('scroll', onScroll, true);
    host.remove();
    delete window.__fphdSelector;
  }

  function onScroll() { if (st.mode === 'element' && st.el) { const v = highlight(st.el); if (st.picked) showBar(v); } }

  function start(mode) {
    st.done = false;
    (document.body || document.documentElement).appendChild(host);
    setMode(mode === 'element' ? 'element' : 'region');
  }

  addEventListener('keydown', onKey, true);
  addEventListener('scroll', onScroll, true);
  function onMsg(msg) {
    if (msg?.type === 'select:start') start(msg.mode);
    if (msg?.type === 'select:cancel') finish('cancel');
  }
  chrome.runtime.onMessage.addListener(onMsg);
  window.__fphdSelector = { restart: () => {} };
})();
