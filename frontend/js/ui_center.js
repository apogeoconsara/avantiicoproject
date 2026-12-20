/* Atlas — centre column: run controls and the bottom dock (Trigger · Node inspector · Data). */
(function (A) {
  'use strict';
  const { esc, bus, $, $$, db } = A;
  const E = () => A.engine;
  const SC = ['health', 'budget', 'timesheet'];
  let dockTab = 'trigger', dockOpen = true, inspectTc = null, inspectEv = null, nodeTab = 'config';

  /* ============================== toolbar ============================== */
  function toolbar() {
    const c = A.cfg, e = E();
    const SCL = c.mode === 'live' ? SC.concat('free') : SC;
    $('#toolbar').innerHTML = `<div class="tb-row">
      ${c.mode === 'live' ? `<span class="livetag" title="${A.backend.llm.provider === 'mock' ? 'MOCK test double. Not Claude.' : 'Real Claude calls through the backend'}">${A.backend.llm.provider === 'mock' ? 'LIVE · MOCK MODEL' : 'LIVE AI AGENT'}</span>` : ''}
      <div class="seg sc" role="tablist" aria-label="Scenario">${SCL.map((k, i) => { const m = A.scenarioMeta[k], off = !c.triggers[m.trigger]; return `<button role="tab" class="${e.scenario === k ? 'on' : ''} ${off ? 'trg-off' : ''}" data-sc="${k}" aria-selected="${e.scenario === k}" title="${m.title}${off ? ' · trigger disabled' : ''}"><i>${m.n}</i>${m.short}</button>`; }).join('')}</div>
      <span class="grow"></span>
      <span class="spill" id="statePill"><i></i><em>Waiting</em></span><span class="pausedtag" id="pausedTag" hidden>Paused</span></div>
    <div class="tb-row ctl">
      <div class="seg mode" role="group" aria-label="Execution mode"><button data-rm="auto" class="${c.runMode === 'auto' ? 'on' : ''}" title="Runs to the end, pausing only for humans">Auto</button><button data-rm="step" class="${c.runMode === 'step' ? 'on' : ''}" title="Stops after every step so you can explain it">Step by step</button></div>
      <button class="btn primary" id="bRun" title="Deliver the event to Atlas and start (Enter)">${A.ui.play}<span>Run Agent</span></button>
      <button class="btn" id="bPause" title="Pause or resume (Space)">${A.ui.pause}<span>Pause</span></button>
      <button class="btn" id="bNext" title="Advance one step (N)">${A.ui.next}<span>Next Step</span></button>
      <button class="btn" id="bRestart" title="Abort and run again from the start (R)">${A.ui.restart}<span>Restart</span></button>
      <span class="grow"></span>
      <div class="seg spd" role="group" aria-label="Execution speed"><label>Speed</label>${[0.5, 1, 2, 4].map((s) => `<button data-sp="${s}" class="${c.speed === s ? 'on' : ''}">${s}×</button>`).join('')}</div>
      <button class="btn" id="bInspect" title="Open the raw request and response of the latest tool call (I)">${A.ui.search}<span>Inspect Data</span></button></div>`;
    $$('#toolbar [data-sc]').forEach((b) => b.addEventListener('click', () => { if (e.running) return A.toast('Restart or wait for the run to finish before switching scenario.'); e.reset(b.dataset.sc); buildTrigger(); toolbar(); syncCtl(); }));
    $$('#toolbar [data-rm]').forEach((b) => b.addEventListener('click', () => { A.cfg.runMode = b.dataset.rm; A.saveCfg(); toolbar(); syncCtl(); }));
    $$('#toolbar [data-sp]').forEach((b) => b.addEventListener('click', () => { e.setSpeed(+b.dataset.sp); toolbar(); syncCtl(); }));
    $('#bRun').addEventListener('click', runClick);
    $('#bPause').addEventListener('click', () => { if (A.clock.paused) e.resume(); else e.pause(); });
    $('#bNext').addEventListener('click', () => e.next());
    $('#bRestart').addEventListener('click', () => e.restart());
    $('#bInspect').addEventListener('click', () => { inspectTc = null; setDock('data', true); });
    syncCtl(); setPill(e.state);
  }
  function runClick() { const e = E(); if (e.running) return; if (A.cfg.mode === 'live' && e.scenario === 'free' && !A.live.prompt.trim()) { A.toast('Type a request for Atlas first.'); const t = $('#liveText'); if (t) t.focus(); return; } if (e.state !== 'waiting') { e.restart(); } else e.start(); }
  function syncCtl() {
    const e = E(), run = e.running, paused = A.clock.paused;
    const r = $('#bRun'); if (!r) return;
    r.disabled = run; r.querySelector('span').textContent = e.state === 'waiting' ? 'Run Agent' : run ? 'Running…' : 'Run again';
    const p = $('#bPause'); p.disabled = !run; p.querySelector('span').textContent = paused ? 'Resume' : 'Pause'; p.innerHTML = (paused ? A.ui.play : A.ui.pause) + `<span>${paused ? 'Resume' : 'Pause'}</span>`; p.classList.toggle('on', paused);
    const n = $('#bNext'); n.disabled = !(run && (e.waitingNext || paused)); n.classList.toggle('pulse', !!e.waitingNext);
    $('#bRestart').disabled = !(run || e.state !== 'waiting');
    $('#pausedTag').hidden = !(run && paused);
  }
  function setPill(s) { const p = $('#statePill'); if (!p) return; p.className = 'spill s-' + s; p.querySelector('em').textContent = A.STATES[s]; }
  bus.on('state', ({ state }) => { setPill(state); syncCtl(); });
  bus.on('ctl', syncCtl); bus.on('stepwait', syncCtl); bus.on('run:start', syncCtl); bus.on('run:end', syncCtl); bus.on('run:reset', syncCtl);
  bus.on('cfg', () => { /* toolbar scenario markers */ const e = E(); $$('#toolbar [data-sc]').forEach((b) => b.classList.toggle('trg-off', !A.cfg.triggers[A.scenarioMeta[b.dataset.sc].trigger])); });

  /* ============================== dock ============================== */
  function dock() {
    $('#dock').innerHTML = `<div class="dk-tabs" role="tablist"><button data-dt="trigger" role="tab">${A.ico('mail')}<span>Trigger</span></button><button data-dt="node" role="tab">${A.ico('cog')}<span>Node inspector</span></button><button data-dt="data" role="tab">${A.ico('search')}<span>Data</span></button><span class="grow"></span><button class="dk-col" id="dkCol" title="Collapse or expand">${A.ico('chevD')}</button></div><div class="dk-body" id="dkBody"></div>`;
    $$('#dock [data-dt]').forEach((b) => b.addEventListener('click', () => setDock(b.dataset.dt, true)));
    $('#dkCol').addEventListener('click', () => { dockOpen = !dockOpen; layoutDock(); });
    layoutDock(); renderDock();
  }
  function layoutDock() { $('#dock').classList.toggle('closed', !dockOpen); $('#dkCol').innerHTML = A.ui[dockOpen ? 'chevD' : 'chevR']; $$('#dock [data-dt]').forEach((b) => { b.classList.toggle('on', b.dataset.dt === dockTab); b.setAttribute('aria-selected', b.dataset.dt === dockTab); }); setTimeout(() => A.canvas && A.canvas.fit && A.canvas.fit(), 30); }
  function setDock(t, open) { dockTab = t; if (open) dockOpen = true; layoutDock(); renderDock(); }
  function renderDock() { const f = { trigger: buildTrigger, node: buildNode, data: buildData }[dockTab]; f(); }

  /* ---- trigger: realistic input events ---- */
  function buildTrigger() {
    if (dockTab !== 'trigger' || !$('#dkBody')) return;
    const k = E().scenario, delivered = E().running || E().state === 'completed' || E().state === 'failed';
    const off = !A.cfg.triggers[A.scenarioMeta[k].trigger];
    let body = '';
    if (k === 'health') {
      const m = db.teamsMessage('MSG-9001'), prev = db.teamsMessage('MSG-8990'), pe = db.employee(prev.from), me = db.employee(m.from);
      body = `<div class="mock teams"><div class="mk-bar"><span class="bico sm">${A.brand.teams}</span><b>Microsoft Teams</b><span class="mk-crumb">Project Orion › <b>Orion Delivery</b></span><span class="mk-tabs"><i class="on">Posts</i><i>Files</i><i>Tasks</i></span></div>
        <div class="mk-body"><div class="tm-msg dim"><span class="av" style="background:${pe.color}">${pe.initials}</span><div><div class="tm-meta"><b>${esc(pe.name)}</b> <span>Yesterday 4:05 PM</span></div><div class="tm-text">${esc(prev.text)}</div></div></div>
        <div class="tm-msg new"><span class="av" style="background:${me.color}">${me.initials}</span><div><div class="tm-meta"><b>${esc(me.name)}</b> <span>10:42 AM</span></div><div class="tm-text"><span class="mention">@Atlas</span> ${esc(m.text)}</div></div></div>
        <div class="deliv ${delivered ? 'ok' : ''}">${delivered ? A.ui.check + ' Delivered to Atlas' : A.ui.clock + ' Waiting: press Run Agent to deliver this message'}</div></div></div>`;
    } else if (k === 'budget') {
      const m = db.email('EML-3301');
      body = `<div class="mock outlook"><div class="mk-bar"><span class="bico sm">${A.brand.outlook}</span><b>Outlook</b><span class="mk-crumb">Inbox › <b>Finance Alerts</b></span><span class="flag">High importance</span></div>
        <div class="mk-body ol"><h4>${esc(m.subject)}</h4><div class="ol-from"><span class="av" style="background:#C239B3">FO</span><div><b>${esc(m.from)}</b> &lt;${esc(m.fromAddr)}&gt;<br><small>To: Maya Chen · Fri 10:44 AM</small></div></div>
        <p>${esc(m.body)}</p><table class="mini"><tr><td>Approved budget</td><td>${A.money(120000)}</td><td>Forecast (alert)</td><td>${A.money(m.claimedForecast)}</td></tr><tr><td>Variance (alert)</td><td>${A.signed(m.claimedVariance)} (${A.pct(m.claimedPct)})</td><td>Threshold</td><td>${m.threshold}%</td></tr></table>
        <div class="deliv ${delivered ? 'ok' : ''}">${delivered ? A.ui.check + ' Delivered to Atlas' : A.ui.clock + ' Waiting: press Run Agent to deliver this email'}</div></div></div>`;
    } else if (k === 'free') {
      const me = db.employee('E01');
      body = `<div class="mock teams"><div class="mk-bar"><span class="bico sm">${A.brand.teams}</span><b>Microsoft Teams</b><span class="mk-crumb">Project Orion › <b>Orion Delivery</b></span><span class="flag ok">New message</span></div>
        <div class="mk-body"><div class="tm-msg new"><span class="av" style="background:${me.color}">${me.initials}</span><div style="flex:1"><div class="tm-meta"><b>${esc(me.name)}</b> <span>now</span></div>
        <div class="composer"><span class="mention">@Atlas</span><textarea id="liveText" rows="2" maxlength="1200" placeholder="Ask Atlas anything about Orion: status, risks, budget, time entries…" ${delivered ? 'disabled' : ''}>${esc(A.live.prompt)}</textarea></div>
        <div class="presets">${A.live.PRESETS.map(([t], i) => `<button class="chip" data-pre="${i}" ${delivered ? 'disabled' : ''}>${esc(t)}</button>`).join('')}</div></div></div>
        <div class="deliv ${delivered ? 'ok' : ''}">${delivered ? A.ui.check + ' Delivered to Atlas' : A.ui.clock + ' Type a request, then press Run Agent. Any request works: the agent plans its own tool calls.'}</div></div></div>`;
    } else {
      body = `<div class="mock flow"><div class="mk-bar"><span class="bico sm">${A.brand.flow}</span><b>Power Automate</b><span class="mk-crumb">Cloud flow › <b>Weekly timesheet review</b></span><span class="flag ok">On</span></div>
        <div class="mk-body fl"><div class="fl-step"><span class="bico sm">${A.brand.clock}</span><div><b>Recurrence</b><small>Every 1 week · Friday · 3:00 PM</small></div><span class="fl-next">Next run: Fri Dec 18, 3:00 PM</span></div><div class="fl-arrow"></div>
        <div class="fl-step"><span class="bico sm">${A.brand.atlas}</span><div><b>Run agent · Atlas</b><small>employee = E01 (Maya Chen) · week = 2026-W51 · from = 2026-12-14 · to = 2026-12-18</small></div></div>
        <div class="deliv ${delivered ? 'ok' : ''}">${delivered ? A.ui.check + ' Trigger fired' : A.ui.clock + ' Armed: press Run Agent to fire the trigger now'}</div></div></div>`;
    }
    setTimeout(() => {
      const ta = $('#liveText'); if (!ta) return;
      ta.addEventListener('input', () => A.live.setPrompt(ta.value));
      $$('#dkBody [data-pre]').forEach((b) => b.addEventListener('click', () => { ta.value = A.live.PRESETS[+b.dataset.pre][1]; A.live.setPrompt(ta.value); ta.focus(); }));
    }, 0);
    $('#dkBody').innerHTML = (off ? `<div class="banner warn">${A.ui.warn}<span>This trigger is disabled in Agent configuration. Atlas will not receive the event.</span></div>` : '') + body;
  }

  /* ---- node inspector ---- */
  const LAYER = { ai: 'AI agent', det: 'Deterministic', human: 'Human in the loop', sys: 'Enterprise system' };
  function buildNode() {
    if (dockTab !== 'node' || !$('#dkBody')) return;
    const id = A.canvas.selected();
    if (!id) { $('#dkBody').innerHTML = `<div class="empty">${A.ui.info}<p>Select any node on the canvas to see its configuration, what it received and what it returned.</p></div>`; return; }
    const n = A.nodes[id], run = E().run, log = (run && run.nodeLog[id]) || [];
    const off = A.cfg.tools[id] === false, out = A.cfg.outages[id];
    const status = off ? ['Not authorized', 'red'] : out ? ['Simulated ' + out, 'amber'] : ['Connected', 'green'];
    const recv = log.filter((l) => l.kind === 'received'), sent = log.filter((l) => l.kind === 'sent'), info = log.filter((l) => l.kind === 'info');
    let cfg = `<dl class="kv">${[['Role', esc(n.role)], ['Layer', `<span class="lay lay-${n.layer}">${LAYER[n.layer]}</span>`], ['Access', esc(n.access)], ['Authentication', esc(n.auth)], ['Scopes', n.scopes.map((s) => `<code>${esc(s)}</code>`).join(' ')], ['Status', `<span class="pl pl-${status[1]}">${status[0]}</span> <small>Prototype connector, simulated</small>`]].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
    if (n.rules) cfg += `<h5>Policies enforced in code</h5><ul class="rules">${n.rules.map(([i, t]) => `<li><code>${i}</code>${esc(t)}</li>`).join('')}</ul>`;
    if (id === 'atlas') cfg += `<h5>Run limits</h5><p class="sm">${A.cfg.maxSteps} steps · ${A.cfg.maxSeconds}s · tools authorized: ${Object.values(A.cfg.tools).filter(Boolean).length} of 8 · write mode: ${A.cfg.writeMode}</p>`;
    const lst = (arr, empty) => arr.length ? arr.map((l) => `<div class="lg"><div class="lg-h"><b>${esc(l.title)}</b><small>${l.t} · step ${l.step}</small></div><pre class="json">${esc(JSON.stringify(l.data, null, 1)).slice(0, 1400)}</pre></div>`).join('') : `<p class="note">${empty}</p>`;
    const tabs = [['config', 'Configuration'], ['recv', `Received${recv.length ? ' (' + recv.length + ')' : ''}`], ['res', `Results${sent.length + info.length ? ' (' + (sent.length + info.length) + ')' : ''}`]];
    const bodies = { config: cfg, recv: lst(recv, 'Nothing received in this run yet.'), res: lst(sent.concat(info).sort((a, b) => a.step - b.step), 'No results produced in this run yet.') };
    const canOpen = ['asana', 'd365', 'dataverse', 'teams', 'outlook', 'sharepoint', 'm365', 'flow'].includes(id);
    $('#dkBody').innerHTML = `<div class="ni-h"><span class="bico">${A.brand[n.icon]}</span><div><b>${esc(n.name)}</b><small>${esc(n.sub)}</small></div>${canOpen ? `<button class="btn sm" id="niOpen">${A.ui.link}<span>Open app</span></button>` : ''}</div><div class="subtabs">${tabs.map(([k, t]) => `<button data-nt="${k}" class="${nodeTab === k ? 'on' : ''}">${t}</button>`).join('')}</div><div class="ni-b">${bodies[nodeTab]}</div>`;
    $$('#dkBody [data-nt]').forEach((b) => b.addEventListener('click', () => { nodeTab = b.dataset.nt; buildNode(); }));
    const op = $('#niOpen'); if (op) op.addEventListener('click', () => A.apps.home(id));
  }
  bus.on('node:select', () => { setDock('node', true); });
  bus.on('nodelog', () => { if (dockTab === 'node') buildNode(); });

  /* ---- data inspector ---- */
  function buildData() {
    if (dockTab !== 'data' || !$('#dkBody')) return;
    const run = E().run;
    if (!run || !run.toolCalls.length) { $('#dkBody').innerHTML = `<div class="empty">${A.ui.search}<p>Run the agent, then inspect the exact request Atlas sent and the data each tool returned. Click any evidence chip (E1, E2…) in the activity panel to see its source record.</p></div>`; return; }
    let body;
    if (inspectEv && run.evidence[inspectEv]) {
      const ev = run.evidence[inspectEv];
      body = `<div class="di-h"><span class="ev big">${ev.id}</span><b>Evidence from ${esc(A.nodes[ev.source].name)}</b><small>${esc(ev.ref)} · ${ev.tc}</small></div><p class="di-t">${esc(ev.text)}</p><h5>Source record</h5><pre class="json">${esc(JSON.stringify(ev.data, null, 2))}</pre>`;
    } else {
      const tc = run.toolCalls.find((t) => t.id === inspectTc) || run.toolCalls[run.toolCalls.length - 1];
      body = `<div class="di-h"><span class="bico sm">${A.brand[tc.node]}</span><b>${esc(A.nodes[tc.node].name)} · ${esc(tc.fn)}</b><small>${tc.id} · ${tc.t}</small></div><p class="di-t">${esc(tc.summary)}</p><div class="di-cols"><div><h5>Request (sent by Atlas)</h5><pre class="json">${esc(JSON.stringify({ tool: tc.node + '.' + tc.fn, arguments: tc.args }, null, 2))}</pre></div><div><h5>Response (observation)</h5><pre class="json">${esc(JSON.stringify(tc.response, null, 2)).slice(0, 3200)}</pre></div></div>`;
    }
    const sel = inspectEv ? null : (inspectTc || run.toolCalls[run.toolCalls.length - 1].id);
    $('#dkBody').innerHTML = `<div class="di-list">${run.toolCalls.map((t) => `<button data-tc="${t.id}" class="${sel === t.id ? 'on' : ''}"><span class="bico sm">${A.brand[t.node]}</span>${t.id}</button>`).join('')}</div>${body}`;
    $$('#dkBody [data-tc]').forEach((b) => b.addEventListener('click', () => { inspectTc = b.dataset.tc; inspectEv = null; buildData(); }));
  }
  bus.on('inspect:tc', (id) => { inspectTc = id; inspectEv = null; setDock('data', true); });
  bus.on('inspect:ev', (id) => { inspectEv = id; setDock('data', true); });
  bus.on('block:update', ({ block }) => { if (dockTab === 'data' && block.kind === 'tool' && block.status === 'ok') buildData(); });
  bus.on('run:start', () => { inspectTc = null; inspectEv = null; buildTrigger(); setDock('trigger', false); });
  bus.on('run:reset', () => { inspectTc = null; inspectEv = null; if (dockTab !== 'trigger') setDock('trigger', true); else buildTrigger(); });
  bus.on('state', ({ state }) => { if (state === 'receiving' || state === 'completed' || state === 'failed') { if (dockTab === 'trigger') buildTrigger(); } });
  bus.on('cfg', () => { if (dockTab === 'trigger') buildTrigger(); if (dockTab === 'node') buildNode(); });

  A.centerInit = function () { toolbar(); dock(); };
  A.centerRefresh = function () { toolbar(); buildTrigger(); };
  A.dock = { set: setDock };
})(window.Atlas = window.Atlas || {});
