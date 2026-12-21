/* Atlas — bootstrap, top bar, mode switch, views, keyboard shortcuts. */
(function (A) {
  'use strict';
  const { bus, $, $$ } = A;
  const VIEWS = [['workspace', 'Workspace'], ['builder', 'Agent Builder'], ['data', 'Data Explorer'], ['assess', 'Assessment']];
  let view = 'workspace';

  A.toast = (msg) => {
    const root = $('#toast-root'); const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; t.setAttribute('role', 'status');
    root.innerHTML = ''; root.appendChild(t); setTimeout(() => { if (t.parentNode) t.remove(); }, 5200);
  };

  /* what the connection indicators say is exactly what the backend reported */
  function llmChip() {
    const b = A.backend, l = b.llm;
    if (b.state === 'locked') return `<span class="mid" title="The server needs an access code"><i></i>Claude: locked</span>`;
    if (b.state !== 'online') return `<span class="bad" title="Live AI Agent needs the backend (python -m backend)"><i></i>Claude: not connected</span>`;
    if (l.provider === 'anthropic') return `<span class="mid" title="${A.esc(l.label)}"><i></i>Claude: key set · ${A.esc(l.model || '')}</span>`;
    if (l.provider === 'mock') return `<span class="warn" title="Scripted test double used by the test-suite. Not Claude."><i></i>MOCK model · not Claude</span>`;
    return `<span class="bad" title="${A.esc(l.label || '')}"><i></i>Claude: not connected (no API key)</span>`;
  }
  function topbar() {
    const b = A.backend, me = A.db.employee('E01'), live = A.cfg.mode === 'live', u = b.session();
    const tokens = (u.tokens_in || 0) + (u.tokens_out || 0);
    $('#topbar').innerHTML = `<button class="iconbtn" id="tgL" title="Show or hide configuration" aria-label="Toggle configuration panel">${A.ui.sidebarL}</button>
      <span class="bico">${A.brand.atlas}</span><div class="brand"><b>Atlas</b><small>AI Project Operations Agent</small></div>
      <nav aria-label="Sections">${VIEWS.map(([k, t]) => `<button data-view="${k}" class="${view === k ? 'on' : ''}">${t}</button>`).join('')}</nav>
      <span class="grow"></span>
      <div class="modesw ${live ? 'is-live' : ''}" role="group" aria-label="Agent mode"><button class="${live ? '' : 'on'}" data-mode="local" title="No API calls. Scripted agent over simulated connectors."><i></i>Local Simulation</button><button class="${live ? 'on' : ''}" data-mode="live" title="Real tool-calling loop in the backend. Needs a Claude API key."><i></i>Live AI Agent</button></div>
      <div class="conn" aria-label="Connection status"><span class="${b.cls() || 'mid'}"><i></i>Backend ${b.label()}</span>${llmChip()}<span class="opt-x"><i></i>Calls ${u.calls || 0} · Tokens ${tokens.toLocaleString()}${u.mock_calls ? ` · mock ${u.mock_calls}` : ''}</span></div>
      <div class="me"><span class="av" style="background:${me.color}">${me.initials}</span><span>${me.name}</span></div>
      <button class="iconbtn" id="tgR" title="Show or hide activity" aria-label="Toggle activity panel">${A.ui.sidebarR}</button>`;
    $('#tgL').addEventListener('click', () => { document.body.classList.toggle('hide-left'); setTimeout(() => A.canvas.fit(), 30); });
    $('#tgR').addEventListener('click', () => { document.body.classList.toggle('hide-right'); setTimeout(() => A.canvas.fit(), 30); });
    $$('#topbar [data-mode]').forEach((x) => x.addEventListener('click', () => setMode(x.dataset.mode)));
    $$('#topbar [data-view]').forEach((x) => x.addEventListener('click', () => setView(x.dataset.view)));
    const lb = $('#livebar');
    lb.hidden = !live;
    lb.className = 'livebar ' + (b.llm.provider === 'mock' ? 'lb-mock' : '');
    lb.innerHTML = live ? '<span>' + (b.llm.provider === 'mock'
      ? `<b>LIVE PIPELINE · MOCK MODEL</b> A scripted test double stands in for the model. It is <b>not Claude</b> and no API is called. The backend loop, policies, approvals and database are real.`
      : `<b>LIVE AI AGENT</b> Claude (${A.esc(b.llm.model || '')}) plans and calls tools through the backend. Systems of record are simulated over SQLite. Each run needs your authorisation because it is billed.`) + '</span>' : '';
  }
  A.topbar = topbar;

  function setMode(m) {
    if (m === A.cfg.mode) return;
    if (A.engine.running) return A.toast('Wait for the current run to finish or press Restart, then switch mode.');
    const b = A.backend;
    if (m === 'live') {
      if (b.state === 'locked') { A.api.unlock().then(async (ok) => { if (ok) { await adopt(); topbar(); A.leftInit(); A.centerRefresh(); A.toast('Unlocked. Pick Live AI Agent again.'); } }); return; }
      if (b.state !== 'online') return A.toast('Live AI Agent needs the backend. Start it with “python -m backend”, then reload this page. Nothing is connected, so Local Simulation stays active.');
      if (!b.llm.configured) return A.toast('The backend is online but ANTHROPIC_API_KEY is not set, so Claude is not connected. Local Simulation stays active.');
    }
    A.cfg.mode = m;
    if (m === 'local' && A.cfg.scenario === 'free') A.cfg.scenario = 'health';
    A.saveCfg();
    A.engine.reset(A.cfg.scenario);
    document.body.classList.toggle('live', m === 'live');
    topbar(); A.leftInit(); A.centerRefresh();
  }
  A.setMode = setMode;

  function setView(v) {
    if (v === view) return;
    view = v;
    $('#workspace').hidden = v !== 'workspace';
    VIEWS.slice(1).forEach(([k]) => { $('#view-' + k).hidden = v !== k; });
    if (v !== 'workspace' && A.views[v]) A.views[v]();
    topbar();
    if (v === 'workspace') setTimeout(() => A.canvas.fit(), 30);
  }
  A.setView = setView;
  A.views = A.views || {};

  /* when the backend is online its stored configuration is the source of truth for the Agent Builder fields */
  async function adopt() {
    try {
      const c = await A.api.get('/api/config');
      ['tools', 'triggers', 'memory', 'writeMode', 'thresholdPct', 'maxSteps', 'maxSeconds'].forEach((k) => { A.cfg[k] = c[k]; });
      const b = A.getBuilder(); ['name', 'description', 'instructions', 'objectives', 'model', 'knowledge', 'rules', 'maxHoursPerDay', 'maxTurns', 'maxTokens', 'security'].forEach((k) => { b[k] = c[k]; });
      A.saveCfg(); await A.api.hydrate();
    } catch (e) { /* offline: keep browser values */ }
  }

  async function connect() {
    const ok = await A.backend.probe();
    if (ok && !A.engine.running) await adopt();
    topbar(); A.leftInit(); A.centerRefresh();
  }

  function init() {
    A.clock.speed = A.cfg.speed || 1;
    document.documentElement.style.setProperty('--spd', String(1 / A.clock.speed));
    A.getBuilder();
    if (A.cfg.mode === 'live') { A.cfg.mode = 'local'; if (A.cfg.scenario === 'free') A.cfg.scenario = 'health'; } // a reload never silently resumes a paid mode
    topbar(); A.leftInit(); A.canvas.init($('#canvas')); A.centerInit(); A.feedInit();
    A.engine.reset(A.cfg.scenario || 'health');
    A.clock.start(); connect();
    bus.on('backend', () => { topbar(); });
    bus.on('data:changed', () => { A.centerRefresh(); });
    bus.on('ctl', ({ paused }) => document.body.classList.toggle('paused', paused));
    bus.on('cfg', () => { document.documentElement.style.setProperty('--spd', String(1 / A.clock.speed)); });
    document.addEventListener('keydown', (e) => {
      const t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
      if (typing || e.ctrlKey || e.metaKey || e.altKey || $('#modal-root').children.length || view !== 'workspace') return;
      if (e.key === ' ' && t.tagName !== 'BUTTON') { e.preventDefault(); if (A.engine.running) { if (A.clock.paused) A.engine.resume(); else A.engine.pause(); } }
      else if (e.key === 'Enter' && t.tagName !== 'BUTTON' && t.tagName !== 'A' && !(t.classList && t.classList.contains('node'))) { if (!A.engine.running) { const b = $('#bRun'); if (b) b.click(); } }
      else if (e.key === 'n' || e.key === 'N') A.engine.next();
      else if (e.key === 'r' || e.key === 'R') { if (A.engine.running || A.engine.state !== 'waiting') A.engine.restart(); }
      else if (e.key === 'i' || e.key === 'I') { A.dock.set('data', true); }
    });
    window.__atlas = A; // test hook
  }
  document.addEventListener('DOMContentLoaded', init);
})(window.Atlas = window.Atlas || {});
