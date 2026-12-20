/* Atlas — backend client. Everything the UI says about the backend comes from real responses here. */
(function (A) {
  'use strict';
  const { bus } = A;
  const base = location.protocol === 'file:' ? 'http://127.0.0.1:8000' : '';
  const api = A.api = { base };
  const TK = 'atlas.token';
  api.token = () => { try { return sessionStorage.getItem(TK) || ''; } catch (e) { return ''; } };
  api.setToken = (t) => { try { if (t) sessionStorage.setItem(TK, t); else sessionStorage.removeItem(TK); } catch (e) { /* ignore */ } };
  const hdr = (h) => { const t = api.token(); return t ? Object.assign({ 'X-Atlas-Token': t }, h) : h; };
  A.builderDefaults = () => JSON.parse("{\"name\": \"Atlas\", \"description\": \"AI Project Operations Agent. Reads project, finance and calendar systems, reasons over the evidence and proposes actions for human approval.\", \"instructions\": \"You are Atlas, the AI Project Operations Agent of Northwind Consulting.\\nYou help employees understand project status, budget and time-tracking, and you prepare actions for a human to approve.\\n\\nHow you work:\\n1. Understand the request. Call declare_plan first with a short plan.\\n2. Gather evidence ONLY by calling tools. Never state a figure that did not come from a tool result.\\n3. Do not do arithmetic yourself. Use the rules_* tools for forecasts and timesheet reconciliation.\\n4. Separate FACTS (cite evidence ids), HYPOTHESES (clearly unproven) and RECOMMENDATIONS (each must cite evidence). Submit them with submit_findings.\\n5. If a single piece of information is missing and cannot be derived, call ask_user once with the narrowest question.\\n6. Propose changes with propose_actions. You cannot write to any system yourself: every proposal is validated by the rules engine and approved by a named human before a deterministic flow executes it.\\n7. Finish with finish(). Keep rationales short, factual and tied to evidence ids.\", \"objectives\": [\"Keep delivery risks visible and owned.\", \"Detect budget variance early and recommend corrective actions.\", \"Reduce time-entry effort while keeping finance data accurate.\"], \"model\": \"claude-sonnet-5-5\", \"knowledge\": [\"Orion SOW v3\", \"Orion project plan\", \"Orion RAID log\", \"Finance policy FP-12\"], \"rules\": [\"Forecast variance at or above the threshold flags a risk and needs Delivery Lead approval.\", \"Timesheets are drafts only. The employee confirms and submits.\", \"Never duplicate a task, risk or message that already exists.\"], \"maxHoursPerDay\": 24, \"maxTurns\": 14, \"maxTokens\": 60000, \"security\": {\"denyKinds\": [\"post_timesheet\", \"approve_payment\", \"change_budget\", \"post_journal\"], \"requireCitations\": true}}");
  A.getBuilder = () => { A.cfg.builder = Object.assign(A.builderDefaults(), A.cfg.builder || {}); return A.cfg.builder; };

  api.req = async (method, path, body, opts) => {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), (opts && opts.timeout) || 8000);
    let r;
    try {
      r = await fetch(base + path, { method, headers: hdr(body !== undefined ? { 'Content-Type': 'application/json' } : {}), body: body !== undefined ? JSON.stringify(body) : undefined, signal: ctl.signal });
    } catch (e) { clearTimeout(t); const err = new Error('Backend unreachable'); err.network = true; throw err; }
    clearTimeout(t);
    let data = null; try { data = await r.json(); } catch (e) { /* empty body */ }
    if (r.status === 401) { api.setToken(''); B.state = 'locked'; bus.emit('backend', B); }
    if (!r.ok) { const err = new Error((data && (typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail))) || r.statusText); err.status = r.status; throw err; }
    return data;
  };
  ['get', 'post', 'put', 'delete'].forEach((m) => { api[m] = (path, body, o) => api.req(m.toUpperCase(), path, body, o); });

  /* ---- backend state: probed for real, never assumed ---- */
  const B = A.backend = {
    state: 'checking', info: null,
    get llm() { return (this.info && this.info.llm) || { provider: 'none', configured: false }; },
    label() { return { checking: 'checking…', offline: 'offline', online: 'online', locked: 'locked' }[this.state]; },
    cls() { return this.state === 'online' ? 'ok' : this.state === 'offline' ? 'bad' : this.state === 'locked' ? 'mid' : ''; },
    async probe() {
      try { this.info = await api.get('/api/health', undefined, { timeout: 2500 }); this.state = this.info.auth_required && !this.info.authenticated ? 'locked' : 'online'; }
      catch (e) { this.state = 'offline'; this.info = null; }
      bus.emit('backend', this); return this.state === 'online';
    },
    session() { return (this.info && this.info.usage && this.info.usage.session) || { calls: 0, tokens_in: 0, tokens_out: 0 }; }
  };

  /* ---- public deployments: the backend asks for an access code (set in its environment); the code stays in this tab only ---- */
  api.unlock = () => new Promise((resolve) => {
    const root = A.$('#modal-root');
    root.innerHTML = `<div class="modal-back"><div class="confirm" role="dialog" aria-modal="true" aria-label="Access code">
      <h3>${A.ui.lock} Access code required</h3><p>This Atlas server is public, so its Live mode is protected. Enter the access code you set in the server environment (<code>ATLAS_ACCESS_TOKEN</code>).</p>
      <label class="fld"><span>Access code</span><input type="password" id="tkIn" autocomplete="off"></label><p class="fine err" id="tkErr" hidden>That code was not accepted.</p>
      <div class="acts"><button class="btn primary" id="tkOk">Unlock</button><button class="btn" id="tkNo">Cancel</button></div></div></div>`;
    const done = (v) => { root.innerHTML = ''; resolve(v); };
    const go = async () => { api.setToken(A.$('#tkIn').value.trim()); const ok = await B.probe(); if (ok) done(true); else { api.setToken(''); A.$('#tkErr').hidden = false; B.state = 'locked'; } };
    A.$('#tkOk').addEventListener('click', go); A.$('#tkIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); }); A.$('#tkNo').addEventListener('click', () => done(false)); A.$('#tkIn').focus();
  });

  /* ---- the browser's dataset mirrors the backend database when it is online (Data Explorer edits reach Local Simulation too) ---- */
  api.hydrate = async () => {
    const snap = await api.get('/api/snapshot');
    Object.keys(snap).forEach((k) => { A.seed[k] = snap[k]; });
    bus.emit('data:changed'); return snap;
  };

  /* ---- Agent Builder fields that live in the backend config ---- */
  api.pushConfig = async () => {
    if (B.state !== 'online') return;
    const c = A.cfg, b = c.builder || {};
    const patch = Object.assign({}, b, { tools: c.tools, triggers: c.triggers, memory: c.memory, writeMode: c.writeMode, thresholdPct: c.thresholdPct, maxSteps: c.maxSteps, maxSeconds: c.maxSeconds });
    try { await api.put('/api/config', patch); return true; } catch (e) { A.toast('Backend rejected the configuration: ' + e.message); throw e; }
  };

  /* ---- server-sent events over fetch (so a body and abort are possible) ---- */
  api.stream = (path, onEvent, signal) => (async () => {
    const r = await fetch(base + path, { signal, headers: hdr({}) });
    if (!r.ok) throw new Error('stream ' + r.status);
    const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '';
    for (;;) {
      const { done, value } = await rd.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
        const line = chunk.split('\n').find((l) => l.startsWith('data: '));
        if (line) onEvent(JSON.parse(line.slice(6)));
      }
    }
  })();

  setInterval(() => { if (!document.hidden && !(A.engine && A.engine.running)) B.probe(); }, 20000);
})(window.Atlas = window.Atlas || {});
