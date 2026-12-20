/* Atlas — bootstrap, top bar, backend probe, keyboard shortcuts. */
(function (A) {
  'use strict';
  const { bus, $, $$ } = A;

  /* Real connection state. In Phase 1 there is no backend, so this honestly reports offline. */
  A.backend = {
    state: 'checking', info: null,
    label() { return { checking: 'checking…', offline: 'offline (Phase 2)', online: 'online' }[this.state]; },
    cls() { return this.state === 'online' ? 'ok' : this.state === 'offline' ? 'bad' : ''; },
    async probe() {
      if (location.protocol === 'file:') { this.state = 'offline'; this.info = null; bus.emit('backend', this); topbar(); return; }
      try {
        const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 1500);
        const r = await fetch('/api/health', { signal: ctl.signal }); clearTimeout(t);
        if (!r.ok) throw new Error('bad status');
        this.info = await r.json(); this.state = 'online';
      } catch (e) { this.state = 'offline'; this.info = null; }
      bus.emit('backend', this); topbar();
    }
  };

  A.toast = (msg) => {
    const root = $('#toast-root'); const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; t.setAttribute('role', 'status');
    root.innerHTML = ''; root.appendChild(t); setTimeout(() => { if (t.parentNode) t.remove(); }, 4200);
  };

  function topbar() {
    const b = A.backend, me = A.db.employee('E01'), local = A.cfg.mode === 'local';
    $('#topbar').innerHTML = `<button class="iconbtn" id="tgL" title="Show or hide configuration" aria-label="Toggle configuration panel">${A.ui.sidebarL}</button>
      <span class="bico">${A.brand.atlas}</span><div class="brand"><b>Atlas</b><small>AI Project Operations Agent</small></div>
      <nav aria-label="Sections"><button class="on">Workspace</button><button disabled title="Arrives in Phase 2, after you approve this design">Agent Builder</button><button disabled title="Arrives in Phase 2">Data Explorer</button><button disabled title="Arrives in Phase 2">Assessment</button></nav>
      <span class="grow"></span>
      <div class="modesw" role="group" aria-label="Agent mode"><button class="${local ? 'on' : ''}" data-mode="local" title="No API calls. Simulated enterprise connectors."><i></i>Local Simulation</button><button data-mode="live" title="Real Claude API with tool calling. Needs the Phase 2 backend."><i></i>Live AI Agent</button></div>
      <div class="conn" aria-label="Connection status"><span class="${b.cls() === 'ok' ? 'ok' : b.cls() === 'bad' ? 'bad' : 'mid'}"><i></i>Backend ${b.label()}</span><span class="opt-x"><i></i>Claude: not connected</span><span class="opt-x">Calls 0 · Tokens 0</span></div>
      <div class="me"><span class="av" style="background:${me.color}">${me.initials}</span><span>${me.name}</span></div>
      <button class="iconbtn" id="tgR" title="Show or hide activity" aria-label="Toggle activity panel">${A.ui.sidebarR}</button>`;
    $('#tgL').addEventListener('click', () => { document.body.classList.toggle('hide-left'); setTimeout(() => A.canvas.fit(), 30); });
    $('#tgR').addEventListener('click', () => { document.body.classList.toggle('hide-right'); setTimeout(() => A.canvas.fit(), 30); });
    $$('#topbar [data-mode]').forEach((x) => x.addEventListener('click', () => {
      if (x.dataset.mode === 'live') A.toast(b.state === 'online' ? 'Live AI Agent is part of Phase 2. Local Simulation stays active.' : 'Live AI Agent needs the Phase 2 backend (FastAPI + Claude API). Nothing is connected, so Local Simulation stays active.');
    }));
  }

  function init() {
    A.clock.speed = A.cfg.speed || 1;
    document.documentElement.style.setProperty('--spd', String(1 / A.clock.speed));
    topbar(); A.leftInit(); A.canvas.init($('#canvas')); A.centerInit(); A.feedInit();
    A.engine.reset(A.cfg.scenario || 'health');
    A.clock.start(); A.backend.probe();
    bus.on('ctl', ({ paused }) => document.body.classList.toggle('paused', paused));
    bus.on('cfg', () => { document.documentElement.style.setProperty('--spd', String(1 / A.clock.speed)); });
    document.addEventListener('keydown', (e) => {
      const t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
      if (typing || e.ctrlKey || e.metaKey || e.altKey || $('#modal-root').children.length) return;
      if (e.key === ' ' && t.tagName !== 'BUTTON') { e.preventDefault(); if (A.engine.running) { if (A.clock.paused) A.engine.resume(); else A.engine.pause(); } }
      else if (e.key === 'Enter' && t.tagName !== 'BUTTON' && t.tagName !== 'A' && !(t.classList && t.classList.contains('node'))) { if (!A.engine.running) A.engine.start(); }
      else if (e.key === 'n' || e.key === 'N') A.engine.next();
      else if (e.key === 'r' || e.key === 'R') { if (A.engine.running || A.engine.state !== 'waiting') A.engine.restart(); }
      else if (e.key === 'i' || e.key === 'I') { A.dock.set('data', true); }
    });
    window.__atlas = A; // test hook
  }
  document.addEventListener('DOMContentLoaded', init);
})(window.Atlas = window.Atlas || {});
