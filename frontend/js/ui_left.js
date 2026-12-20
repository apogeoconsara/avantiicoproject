/* Atlas — left panel: Agent Configuration. Every control that is editable here changes real run behaviour. */
(function (A) {
  'use strict';
  const { esc, bus, $, $$ } = A;
  const INSTR = [
    'You are Atlas, an AI project-operations agent for Northwind Consulting.',
    '1. Use only evidence returned by tools. Cite evidence IDs.',
    '2. Separate facts, hypotheses and recommendations.',
    '3. Never perform or initiate postings, payments or budget changes.',
    '4. Propose writes. A human approves. A deterministic flow executes.',
    '5. Ask the user only for data you cannot retrieve.',
    '6. If evidence is insufficient, call another tool or say so.',
    '7. Stay inside step, time and tool limits.'
  ];
  const GOALS = ['Keep project delivery visible and on plan', 'Protect financial accuracy of time and cost', 'Cut manual project administration'];
  const TOOLS = [['teams', 'Microsoft Teams', 'Read · Notify'], ['outlook', 'Outlook', 'Read'], ['sharepoint', 'SharePoint', 'Read'], ['asana', 'Asana', 'Read · Write via flow'], ['m365', 'Microsoft 365', 'Read'], ['d365', 'Dynamics 365 F&O', 'Read · Draft via flow'], ['flow', 'Power Automate', 'Executes approved flows'], ['dataverse', 'Dataverse', 'Read · Write own tables']];
  const open = { tools: true };
  const OUT_LABEL = { transient: 'Transient fault', persistent: 'Persistent outage' };

  function sec(k, icon, title, summary, body) {
    return `<section class="acc ${open[k] ? 'open' : ''}" data-k="${k}"><button class="acc-h" aria-expanded="${!!open[k]}"><span class="ico">${A.ui[icon]}</span><b>${title}</b><em>${summary}</em><span class="ico chev">${A.ui.chevR}</span></button><div class="acc-b">${body}</div></section>`;
  }
  const sw = (id, on, label, dis) => `<label class="sw ${dis ? 'dis' : ''}"><input type="checkbox" id="${id}" ${on ? 'checked' : ''} ${dis ? 'disabled' : ''} aria-label="${esc(label)}"><i></i></label>`;

  function render() {
    const c = A.cfg, mem = A.db.memory('P-104'), B = A.getBuilder(), bk = A.backend, live = c.mode === 'live';
    const INS = (B.instructions || '').split('\n').filter((x) => x.trim()), GL = B.objectives || GOALS;
    const toolsOn = TOOLS.filter((t) => c.tools[t[0]]).length;
    const trigOn = Object.values(c.triggers).filter(Boolean).length;
    const html = [
      sec('instr', 'file', 'Instructions', INS.length + ' lines', `<pre class="instr">${INS.map(esc).join('\n')}</pre><p class="note">${live ? 'Sent to Claude as the system prompt on every Live run.' : 'Used by the Live agent. Local Simulation follows scripted programs and ignores free text.'} Edit them in the <button class="lnk" data-go="builder">Agent Builder</button>.</p>`),
      sec('goals', 'target', 'Goals', GL.length + ' goals', `<ul class="plain">${GL.map((g) => `<li>${esc(g)}</li>`).join('')}</ul>`),
      sec('model', 'brain', 'AI model', live ? (bk.llm.provider === 'mock' ? 'MOCK (not Claude)' : 'Claude') : 'Local simulation', `<div class="opt ${live ? 'dis' : 'on'}"><b>Local Simulation</b><small>Scripted planner over the browser dataset. No model, no API calls, no cost.</small></div><div class="opt ${live ? 'on' : 'dis'}"><b>Live AI Agent · ${esc(B.model || 'Claude')}</b><small id="modelNote">Backend and key status: <span class="bk-state">checking…</span></small></div>`),
      sec('tools', 'cog', 'Connected tools', `${toolsOn} of ${TOOLS.length} on`, `<div class="trow th"><span></span><span>Tool · access</span><span>On</span><span>Fault</span></div>` + TOOLS.map(([k, n, a]) => `<div class="trow ${c.tools[k] ? '' : 'off'}" data-tool="${k}"><span class="bico sm">${A.brand[k === 'teams' ? 'teams' : k]}</span><span class="tn"><b>${n}</b><small>${a}</small></span>${sw('tool-' + k, c.tools[k], 'Authorize ' + n)}<button class="fault ${c.outages[k] || ''}" data-fault="${k}" title="Simulate a ${c.outages[k] ? 'change' : 'fault'}: off → transient → persistent" aria-label="Simulate fault on ${n}">${A.ui.bolt}</button></div>`).join('') + `<p class="note">Switch a tool off to remove Atlas’s permission. The bolt simulates a fault: <b>transient</b> recovers on retry, <b>persistent</b> blocks until cleared.${Object.keys(c.outages).length ? ' <b class="warn-t">Active: ' + Object.entries(c.outages).map(([k, v]) => k + ' ' + v).join(', ') + '</b>' : ''}</p>`),
      sec('knowledge', 'book', 'Knowledge', `${A.seed.documents.length} sources`, A.seed.documents.map((d) => `<div class="krow"><span class="bico sm">${A.brand.sharepoint}</span><span class="tn"><b>${esc(d.name)}</b><small>${esc(d.site)} · ${esc(A.fmtDate(d.modified))}</small></span></div>`).join('') + '<p class="note">Atlas reads these through the SharePoint tool only. Retrieved text is treated as untrusted data.</p>'),
      sec('triggers', 'bolt', 'Triggers', `${trigOn} of 3 active`, [['teams', 'Teams request', 'teams'], ['outlook', 'Outlook alert', 'outlook'], ['schedule', 'Weekly schedule', 'clock']].map(([k, n, ic]) => `<div class="trow" data-trig="${k}"><span class="bico sm">${A.brand[ic]}</span><span class="tn"><b>${n}</b><small>${{ teams: 'Message in a project channel', outlook: 'Mail to the finance alert box', schedule: 'Power Automate recurrence · Fri 3 PM' }[k]}</small></span>${sw('trig-' + k, c.triggers[k], 'Enable ' + n)}</div>`).join('') + '<p class="note">A disabled trigger means its scenario cannot start.</p>'),
      sec('perm', 'lock', 'Permissions', c.writeMode === 'approval' ? 'Read · Propose' : 'Read-only', `<table class="perm"><tbody>
        <tr><td>Read systems</td><td class="y">${A.ui.check}</td></tr><tr><td>Propose actions</td><td class="y">${A.ui.check}</td></tr>
        <tr><td>Write (after human approval)</td><td class="${c.writeMode === 'approval' ? 'y' : 'n'}">${c.writeMode === 'approval' ? A.ui.check : A.ui.x}</td></tr>
        <tr class="lk"><td>Post journals, payments</td><td class="n">${A.ui.lock}</td></tr><tr class="lk"><td>Change budgets</td><td class="n">${A.ui.lock}</td></tr></tbody></table>
        <label class="fld">Write mode<select id="writeMode"><option value="approval" ${c.writeMode === 'approval' ? 'selected' : ''}>Propose, then write after approval</option><option value="readonly" ${c.writeMode === 'readonly' ? 'selected' : ''}>Read-only (proposals are recorded)</option></select></label><p class="note">The locked rows cannot be enabled: no tool exists for them.</p>`),
      sec('memory', 'db', 'Memory', c.memory ? mem.length + ' notes' : 'Off', `<div class="trow"><span class="tn"><b>Use memory</b><small>Recall at the start, write at the end of a run</small></span>${sw('memory', c.memory, 'Use memory')}</div>${mem.slice(-3).reverse().map((m) => `<div class="mem"><b>${esc(m.id)}</b> <small>${esc(m.created)}</small><p>${esc(m.text)}</p></div>`).join('') || '<p class="note">No notes stored.</p>'}<button class="btn sm" id="clearMem">Clear memory</button>`),
      sec('policy', 'shield', 'Approval policies & limits', `variance ≥ ${c.thresholdPct}%`, `<label class="fld">Escalate forecast variance at<div class="num"><input type="number" id="thr" min="1" max="50" step="0.5" value="${c.thresholdPct}"><span>%</span></div></label>
        <label class="fld">Maximum execution steps<div class="num"><input type="number" id="maxSteps" min="5" max="60" value="${c.maxSteps}"><span>steps</span></div></label>
        <label class="fld">Maximum agent time<div class="num"><input type="number" id="maxSec" min="20" max="600" value="${c.maxSeconds}"><span>sec</span></div></label>
        <ul class="plain sm"><li>Every write needs a named human decision.</li><li>No financial posting, payment or budget change.</li><li>Duplicates are blocked by idempotency keys.</li></ul>`)
    ].join('');
    $('#lpBody').innerHTML = html;
    bindLeft(); probeBadge();
  }

  function bindLeft() {
    $$('#lpBody [data-go]').forEach((b) => b.addEventListener('click', () => A.setView(b.dataset.go)));
    $$('#lpBody .acc-h').forEach((b) => b.addEventListener('click', () => { const s = b.closest('.acc'); const k = s.dataset.k; open[k] = !open[k]; s.classList.toggle('open', open[k]); b.setAttribute('aria-expanded', !!open[k]); }));
    $$('#lpBody [id^=tool-]').forEach((i) => i.addEventListener('change', () => { A.cfg.tools[i.id.slice(5)] = i.checked; A.saveCfg(); render(); }));
    $$('#lpBody [data-fault]').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.fault, cur = A.cfg.outages[k], nx = !cur ? 'transient' : cur === 'transient' ? 'persistent' : null; if (nx) A.cfg.outages[k] = nx; else delete A.cfg.outages[k]; A.saveCfg(); render(); }));
    $$('#lpBody [id^=trig-]').forEach((i) => i.addEventListener('change', () => { A.cfg.triggers[i.id.slice(5)] = i.checked; A.saveCfg(); render(); }));
    const wm = $('#writeMode'); if (wm) wm.addEventListener('change', () => { A.cfg.writeMode = wm.value; A.saveCfg(); render(); });
    const me = $('#memory'); if (me) me.addEventListener('change', () => { A.cfg.memory = me.checked; A.saveCfg(); render(); });
    const cm = $('#clearMem'); if (cm) cm.addEventListener('click', () => { A.store.clearMemory(); render(); A.toast('Memory cleared. The next run starts without prior context.'); });
    const num = (id, key, lo, hi) => { const e = $('#' + id); if (e) e.addEventListener('change', () => { let v = parseFloat(e.value); if (!isFinite(v)) v = A.defaults[key]; v = Math.max(lo, Math.min(hi, v)); A.cfg[key] = v; A.saveCfg(); render(); }); };
    num('thr', 'thresholdPct', 1, 50); num('maxSteps', 'maxSteps', 5, 60); num('maxSec', 'maxSeconds', 20, 600);
  }
  function probeBadge() { const e = $('.bk-state'); if (e) { e.textContent = A.backend.label(); e.className = 'bk-state ' + A.backend.cls(); } }

  A.leftInit = function () {
    $('#left').innerHTML = `<div class="lp-id"><span class="bico lg">${A.brand.atlas}</span><div><h2>Atlas</h2><p>AI Project Operations Agent</p></div></div>
      <div class="lp-chips"><span class="chip">Northwind Consulting</span><span class="chip">Orion · P-104</span></div>
      <div class="lp-title"><span>Agent configuration</span><button class="lnk" id="resetAll" title="Restore default settings and demo data">Reset</button></div><div id="lpBody" class="lp-body"></div>`;
    $('#resetAll').addEventListener('click', () => { A.engine.reset(A.engine.scenario); A.resetCfg(); A.store.reset(); try { localStorage.removeItem('atlas.layout.v1'); } catch (e) { /* ignore */ } A.canvas.fit(); render(); A.toast('Settings and demo data restored to defaults.'); });
    render();
    bus.on('store:reset', render); bus.on('run:end', render); bus.on('backend', () => { render(); });
  };
})(window.Atlas = window.Atlas || {});
