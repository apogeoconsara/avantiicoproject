/* Atlas — interactive agent canvas: draggable nodes, glowing connections, data packets travelling along edges. */
(function (A) {
  'use strict';
  const { bus, clock, nodes, edges } = A;
  const NS = 'http://www.w3.org/2000/svg';
  const W = 1000, H = 610, LKEY = 'atlas.layout.v1';
  const C = A.canvas = {};
  let root, stage, svg, view = { x: 0, y: 0, k: 1 }, auto = true, pos = {}, els = {}, edgeEls = [], packets = [], selected = null, counts = {};

  function loadPos() {
    pos = {}; Object.values(nodes).forEach((n) => { pos[n.id] = { x: n.x, y: n.y }; });
    try { const r = JSON.parse(localStorage.getItem(LKEY)); if (r) Object.keys(r).forEach((k) => { if (pos[k]) pos[k] = r[k]; }); } catch (e) { /* ignore */ }
  }
  let saveT; const savePos = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(LKEY, JSON.stringify(pos)); } catch (e) { /* ignore */ } }, 250); };

  function nodeHTML(n) {
    if (n.id === 'atlas') {
      return `<div class="n-orb"><span class="orb-ring"></span>${A.brand.atlas}</div>
        <div class="n-txt"><b>Atlas</b><small>AI Project Operations Agent</small>
        <span class="n-state" id="atlasState"><i></i><em>Waiting</em></span></div>`;
    }
    return `<span class="n-ico">${A.brand[n.icon]}</span><div class="n-txt"><b>${A.esc(n.name)}</b><small>${A.esc(n.sub)}</small></div><span class="n-st" title=""></span><span class="n-cnt"></span>`;
  }

  C.init = function (container) {
    root = container; root.classList.add('cv');
    root.innerHTML = `<div class="cv-stage" id="cvStage"><svg class="cv-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>
      <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M1 1.5 8 5 1 8.5" fill="none" stroke="#9AA3B2" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>
      <g id="cvEdges"></g><g id="cvPackets"></g></svg></div>
      <div class="cv-zoom"><button data-z="in" title="Zoom in">${A.ui.plus}</button><button data-z="out" title="Zoom out">${A.ui.minus}</button><button data-z="fit" title="Fit to view">${A.ui.fit}</button><button data-z="reset" title="Reset node layout">${A.ui.restart}</button></div>
      <div class="cv-legend"><span class="lg lg-ai"><i></i>AI agent</span><span class="lg lg-det"><i></i>Deterministic automation</span><span class="lg lg-human"><i></i>Human in the loop</span><span class="lg lg-sys"><i></i>Enterprise system</span></div>`;
    stage = A.$('#cvStage', root); svg = A.$('svg', stage);
    loadPos();
    // zone captions
    [['Events in', 110, 30], ['Systems of record', 890, 30], ['Controlled execution · the only path to a write', 520, 484]].forEach(([t, x, y]) => {
      const d = document.createElement('div'); d.className = 'zone'; d.textContent = t; d.style.left = x + 'px'; d.style.top = y + 'px'; stage.appendChild(d);
    });
    Object.values(nodes).forEach((n) => {
      const d = document.createElement('div');
      d.className = `node n-${n.layer} ${n.id === 'atlas' ? 'n-atlas' : ''}`; d.dataset.id = n.id; d.tabIndex = 0;
      d.style.width = n.w + 'px'; d.style.height = n.h + 'px'; d.innerHTML = nodeHTML(n);
      d.setAttribute('role', 'button'); d.setAttribute('aria-label', n.name + ': ' + n.sub);
      stage.appendChild(d); els[n.id] = d;
    });
    const eg = A.$('#cvEdges', svg);
    edges.forEach((e) => {
      const p = document.createElementNS(NS, 'path'); p.setAttribute('class', 'edge k-' + e.kind);
      if (e.kind === 'event' || e.kind === 'exec') p.setAttribute('marker-end', 'url(#arr)');
      eg.appendChild(p); edgeEls.push({ e, p });
    });
    layoutEdges(); applyCfg();
    bind(); fit();
    new ResizeObserver(() => { if (auto) fit(); }).observe(root);
  };

  function sideAnchor(n, o) {
    const dx = o.x - n.x, dy = o.y - n.y;
    if (Math.abs(dx) * n.h > Math.abs(dy) * n.w) { const s = Math.sign(dx) || 1; return { x: n.x + s * n.w / 2, y: n.y, nx: s, ny: 0 }; }
    const s = Math.sign(dy) || 1; return { x: n.x, y: n.y + s * n.h / 2, nx: 0, ny: s };
  }
  function geom(id) { const n = nodes[id]; return { x: pos[id].x, y: pos[id].y, w: n.w, h: n.h }; }
  function pathFor(e) {
    const A1 = geom(e.a), B1 = geom(e.b), a = sideAnchor(A1, B1), b = sideAnchor(B1, A1);
    const d = Math.hypot(b.x - a.x, b.y - a.y), k = Math.max(40, d * 0.38);
    return `M${a.x},${a.y} C${a.x + a.nx * k},${a.y + a.ny * k} ${b.x + b.nx * k},${b.y + b.ny * k} ${b.x},${b.y}`;
  }
  function layoutEdges() {
    Object.keys(els).forEach((id) => { els[id].style.left = pos[id].x - nodes[id].w / 2 + 'px'; els[id].style.top = pos[id].y - nodes[id].h / 2 + 'px'; });
    edgeEls.forEach(({ e, p }) => p.setAttribute('d', pathFor(e)));
  }

  /* ---------- view transform ---------- */
  function apply() { stage.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`; }
  function fit() {
    const r = root.getBoundingClientRect(); if (!r.width) return;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    Object.keys(pos).forEach((id) => { const n = nodes[id]; x0 = Math.min(x0, pos[id].x - n.w / 2); x1 = Math.max(x1, pos[id].x + n.w / 2); y0 = Math.min(y0, pos[id].y - n.h / 2 - 22); y1 = Math.max(y1, pos[id].y + n.h / 2); });
    const pad = 22, k = Math.min((r.width - pad * 2) / (x1 - x0), (r.height - pad * 2 - 18) / (y1 - y0), 1.25);
    view.k = k; view.x = (r.width - (x1 - x0) * k) / 2 - x0 * k; view.y = (r.height - 18 - (y1 - y0) * k) / 2 - y0 * k + 4; apply();
  }
  function zoomAt(f, cx, cy) {
    const r = root.getBoundingClientRect(); cx = cx == null ? r.width / 2 : cx; cy = cy == null ? r.height / 2 : cy;
    const nk = Math.max(0.35, Math.min(2.2, view.k * f)), s = nk / view.k;
    view.x = cx - (cx - view.x) * s; view.y = cy - (cy - view.y) * s; view.k = nk; auto = false; apply();
  }
  C.fit = () => { auto = true; fit(); };

  function bind() {
    A.$$('.cv-zoom button', root).forEach((b) => b.addEventListener('click', () => {
      const z = b.dataset.z;
      if (z === 'in') zoomAt(1.2); else if (z === 'out') zoomAt(1 / 1.2); else if (z === 'fit') C.fit();
      else if (z === 'reset') C.resetLayout();
    }));
    root.addEventListener('wheel', (ev) => { ev.preventDefault(); const r = root.getBoundingClientRect(); zoomAt(ev.deltaY < 0 ? 1.1 : 1 / 1.1, ev.clientX - r.left, ev.clientY - r.top); }, { passive: false });
    // pan + node drag
    let drag = null;
    root.addEventListener('pointerdown', (ev) => {
      if (ev.target.closest('.cv-zoom,.cv-legend')) return;
      const nd = ev.target.closest('.node');
      drag = { id: nd ? nd.dataset.id : null, sx: ev.clientX, sy: ev.clientY, ox: nd ? pos[nd.dataset.id].x : view.x, oy: nd ? pos[nd.dataset.id].y : view.y, moved: false };
      root.setPointerCapture(ev.pointerId);
    });
    root.addEventListener('pointermove', (ev) => {
      if (!drag) return;
      const dx = ev.clientX - drag.sx, dy = ev.clientY - drag.sy;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      if (drag.id) { pos[drag.id] = { x: drag.ox + dx / view.k, y: drag.oy + dy / view.k }; layoutEdges(); savePos(); }
      else { view.x = drag.ox + dx; view.y = drag.oy + dy; auto = false; apply(); }
      root.classList.add('dragging');
    });
    const up = () => { if (!drag) return; const d = drag; drag = null; root.classList.remove('dragging'); if (!d.moved && d.id) C.select(d.id); };
    root.addEventListener('pointerup', up); root.addEventListener('pointercancel', () => { drag = null; root.classList.remove('dragging'); });
    root.addEventListener('keydown', (ev) => { const nd = ev.target.closest && ev.target.closest('.node'); if (nd && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); C.select(nd.dataset.id); } });
  }
  function loadPosDefaults() { Object.values(nodes).forEach((n) => { pos[n.id] = { x: n.x, y: n.y }; }); try { localStorage.removeItem(LKEY); } catch (e) { /* ignore */ } }
  C.resetLayout = () => { if (!stage) return; loadPosDefaults(); layoutEdges(); C.fit(); };
  /* Active node gets a layer colour (AI / deterministic / human / system) while a step runs. */
  C.setLayer = (layer) => { const el = els.atlas; if (!el) return; ['ai', 'det', 'human', 'sys'].forEach((l) => el.classList.remove('act-' + l)); el.classList.add('act-' + layer); };
  C.clearAtlas = () => { const el = els.atlas; if (el) { el.classList.remove('act-ai', 'act-det', 'act-human', 'act-sys'); } };

  C.select = (id) => {
    selected = id;
    Object.keys(els).forEach((k) => els[k].classList.toggle('sel', k === id));
    bus.emit('node:select', id);
  };
  C.selected = () => selected;

  /* ---------- state from config ---------- */
  function applyCfg() {
    Object.keys(els).forEach((id) => {
      const off = A.cfg.tools[id] === false, out = A.cfg.outages[id];
      els[id].classList.toggle('off', off); els[id].classList.toggle('outage', !!out && !off);
      const st = els[id].querySelector('.n-st'); if (st) st.title = off ? 'Not authorized' : out ? 'Simulated outage (' + out + ')' : 'Connected';
    });
    edgeEls.forEach(({ e, p }) => { const off = A.cfg.tools[e.a] === false || A.cfg.tools[e.b] === false; p.classList.toggle('off', off); });
  }
  bus.on('cfg', applyCfg);

  /* ---------- run effects ---------- */
  function setNode(id, status) {
    const el = els[id]; if (!el) return;
    if (status === 'active') { el.classList.add('active'); el.classList.remove('err'); }
    else if (status === 'idle') { el.classList.remove('active'); }
    else if (status === 'used') { el.classList.remove('active', 'err'); el.classList.add('used'); counts[id] = (counts[id] || 0) + 1; const c = el.querySelector('.n-cnt'); if (c) c.textContent = '×' + counts[id]; }
    else if (status === 'error') { el.classList.add('err'); el.classList.remove('active'); }
  }
  bus.on('fx:node', (p) => setNode(p.id, p.status));
  bus.on('now', ({ node, layer }) => { Object.keys(els).forEach((k) => els[k].classList.remove('act-ai', 'act-det', 'act-human', 'act-sys')); if (node && els[node]) els[node].classList.add('act-' + layer); });
  bus.on('fx:edge', ({ a, b, layer, on }) => {
    const ed = edgeEls.find((x) => (x.e.a === a && x.e.b === b) || (x.e.a === b && x.e.b === a)); if (!ed) return;
    ['ai', 'det', 'human', 'sys'].forEach((l) => ed.p.classList.remove('on-' + l));
    if (on) { ed.p.classList.add('on', 'on-' + layer); } else { ed.p.classList.remove('on'); ed.p.classList.add('used'); }
  });
  bus.on('fx:packet', ({ a, b, layer, label, ms, back }) => {
    const ed = edgeEls.find((x) => (x.e.a === a && x.e.b === b) || (x.e.a === b && x.e.b === a)); if (!ed) return;
    const g = document.createElementNS(NS, 'g'); g.setAttribute('class', 'pk pk-' + layer);
    const txt = label || '', w = Math.max(18, txt.length * 5.8 + 12);
    g.innerHTML = `<circle r="6.5"/><g class="pk-lbl"><rect x="${-w / 2}" y="-27" width="${w}" height="16" rx="8"/><text y="-15.800" text-anchor="middle">${A.esc(txt)}</text></g>`;
    A.$('#cvPackets', svg).appendChild(g);
    packets.push({ g, p: ed.p, len: ed.p.getTotalLength(), start: clock.now(), dur: ms || 800, rev: ed.e.a !== a, b });
  });
  bus.on('tick', (vt) => {
    if (!packets.length) return;
    packets = packets.filter((k) => {
      const t = Math.min(1, (vt - k.start) / k.dur), e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const pt = k.p.getPointAtLength(k.len * (k.rev ? 1 - e : e));
      k.g.setAttribute('transform', `translate(${pt.x},${pt.y})`);
      if (t >= 1) { k.g.remove(); const el = els[k.b]; if (el) { el.classList.add('recv'); setTimeout(() => el.classList.remove('recv'), 450); } return false; }
      return true;
    });
  });
  bus.on('run:reset', reset);
  function reset() {
    packets.forEach((k) => k.g.remove()); packets = []; counts = {};
    Object.values(els).forEach((el) => { el.classList.remove('active', 'used', 'err', 'recv'); const c = el.querySelector('.n-cnt'); if (c) c.textContent = ''; });
    edgeEls.forEach(({ p }) => p.classList.remove('on', 'used', 'on-ai', 'on-det', 'on-human', 'on-sys'));
  }
  bus.on('state', ({ state, label }) => {
    const s = A.$('#atlasState'); if (!s) return;
    s.className = 'n-state st-' + state; s.querySelector('em').textContent = label;
    if (els.atlas) els.atlas.classList.toggle('working', !['waiting', 'completed', 'failed', 'approval'].includes(state));
  });
  C.reset = reset;
  window.addEventListener('beforeunload', () => { /* positions are already saved */ });
})(window.Atlas = window.Atlas || {});
