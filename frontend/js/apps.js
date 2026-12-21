/* Atlas — simulated enterprise apps. Open any record Atlas created and check its ID and fields.
   These are read-only views over the same data layer the agent writes to. */
(function (A) {
  'use strict';
  const { esc, db, store } = A;
  const emp = (id) => (id === 'ATLAS' || id === 'Atlas (approved flow)' ? { name: 'Atlas', initials: 'AT', color: '#6B4FE0' } : db.employee(id) || { name: id || '—', initials: '?', color: '#8A8886' });
  const av = (id, s) => { const e = emp(id); return `<span class="av" style="background:${e.color};${s ? 'width:' + s + 'px;height:' + s + 'px;font-size:' + Math.round(s * 0.4) + 'px' : ''}">${esc(e.initials)}</span>`; };
  const NAMES = { asana: 'Asana', d365: 'Dynamics 365 Finance & Operations', dataverse: 'Microsoft Dataverse', teams: 'Microsoft Teams', outlook: 'Outlook', sharepoint: 'SharePoint', m365: 'Microsoft 365 · Calendar', audit: 'Atlas · Audit log', flow: 'Power Automate' };
  const kv = (rows) => `<dl class="kv">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v == null || v === '' ? '—' : v}</dd>`).join('')}</dl>`;
  const pill = (t, c) => `<span class="pl pl-${c || 'gray'}">${esc(t)}</span>`;
  const mark = (txt) => `<span class="sim-mark">${esc(txt)}</span>`;

  function frame(app, title, body, cls) {
    return `<div class="modal-back" data-close><div class="appwin ${cls || ''} aw-${app}" role="dialog" aria-modal="true" aria-label="${esc(NAMES[app] || app)}">
      <div class="aw-bar">${A.brand[app] ? `<span class="bico sm">${A.brand[app]}</span>` : `<span class="ico">${A.ui.shield}</span>`}<b>${esc(NAMES[app] || app)}</b><span class="aw-title">${title}</span><span class="aw-sim">SIMULATED APP</span><button class="aw-x" data-close aria-label="Close">${A.ui.x}</button></div>
      <div class="aw-body">${body}</div></div></div>`;
  }

  const V = {};
  V.task = (t) => {
    const stat = { Done: 'green', 'In progress': 'blue', Blocked: 'red', 'Not started': 'gray' }[t.status] || 'gray';
    const deps = (t.depends_on || []).map((d) => { const x = db.task(d); return `<div class="dep"><b>${d}</b> ${x ? esc(x.name) : ''} ${x ? pill(x.status, 'gray') : ''}</div>`; }).join('');
    const fromAtlas = (t.created_by || '').toLowerCase().startsWith('atlas');
    return `<div class="as-task"><div class="as-head"><span class="as-check ${t.status === 'Done' ? 'done' : ''}">${A.ui.check}</span><h2>${esc(t.name)}</h2></div>
      <div class="as-grid">${kv([['Task ID', `<b>${t.id}</b>`], ['Assignee', `${av(t.assignee, 20)} ${esc(emp(t.assignee).name)}`], ['Due date', esc(A.fmtDate(t.due)) + ', 2026'], ['Status', pill(t.status, stat)], ['Project', 'Orion · P-104'], ['Tags', (t.tags || []).map((x) => pill(x, 'gray')).join(' ') || '—'], ['Depends on', deps || '—']])}</div>
      ${t.notes || t.note ? `<h4>Description</h4><p class="as-desc">${esc(t.notes || t.note)}</p>` : ''}
      ${fromAtlas ? `<div class="prov"><b>Created by Atlas</b> through an approved Power Automate flow<br>Run <code>${esc(t.run || '')}</code> · idempotency key <code>${esc(t.key || '')}</code> · created ${esc(t.created)}</div>` : `<div class="prov muted">Created by ${esc(emp(t.created_by || t.assignee).name)}${t.created ? ' · ' + esc(t.created) : ''}${t.key ? ' · key <code>' + esc(t.key) + '</code>' : ''}</div>`}</div>`;
  };
  V.asanaHome = (hl) => {
    const rows = db.tasks('P-104').map((t) => `<tr class="${t.id === hl ? 'hl' : ''} ${(t.created_by || '').toLowerCase().startsWith('atlas') ? 'atl' : ''}" data-open="asana:${t.id}"><td><b>${t.id}</b></td><td>${esc(t.name)}</td><td>${av(t.assignee, 18)} ${esc(emp(t.assignee).name)}</td><td>${esc(A.fmtDate(t.due))}</td><td>${pill(t.status, { Done: 'green', 'In progress': 'blue', Blocked: 'red' }[t.status] || 'gray')}</td></tr>`).join('');
    return `<h3 class="aw-h">Orion · P-104 · List</h3><table class="tbl"><thead><tr><th>ID</th><th>Task</th><th>Assignee</th><th>Due</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table><p class="muted sm">Rows created by Atlas are tinted. Click a row to open it.</p>`;
  };
  V.draft = (d) => {
    const days = d.dayTotals.map((x) => x.date);
    return `<div class="d3-hdr"><div><div class="d3-crumb">Timesheets › All timesheets</div><h2>${d.id} ${pill(d.state, 'amber')}</h2></div><div class="d3-note">${A.ui.info}<span>Draft. Not submitted. Posting stays with the employee.</span></div></div>
      ${kv([['Worker', `${av(d.emp, 20)} ${esc(emp(d.emp).name)}`], ['Period', 'Dec 14 – Dec 18, 2026 (2026-W51)'], ['Project', 'P-104 · Orion'], ['Created by', 'Atlas (approved flow) · run <code>' + esc(d.run) + '</code>'], ['Idempotency key', '<code>' + esc(d.key) + '</code>'], ['Existing entries', d.existing ? A.hrs(d.existing) + ' kept (TSH-000401)' : 'none']])}
      <table class="tbl d3"><thead><tr><th>Activity</th><th>Task</th>${days.map((x) => `<th class="num">${A.fmtDow(x)}</th>`).join('')}<th class="num">Total</th></tr></thead><tbody>
      ${d.lines.map((l) => `<tr><td>${esc(l.activity)}</td><td>${esc(l.task || '—')}</td>${days.map((x) => `<td class="num">${l.hours[x] ? l.hours[x].toFixed(1) : '·'}</td>`).join('')}<td class="num"><b>${Object.values(l.hours).reduce((s, v) => s + v, 0).toFixed(1)}</b></td></tr>`).join('')}
      <tr class="tot"><td colspan="2">Total to add</td>${d.dayTotals.map((x) => `<td class="num">${x.hours.toFixed(1)}</td>`).join('')}<td class="num"><b>${d.total.toFixed(1)}</b></td></tr></tbody></table>`;
  };
  V.d365Home = (hl) => {
    const rows = db.timesheet('E01', '2026-12-14', '2026-12-18').map((t) => `<tr><td><b>${t.id}</b></td><td>${esc(emp(t.emp).name)}</td><td>${esc(A.fmtDate(t.date))}</td><td>${esc(t.activity)}</td><td class="num">${t.hours.toFixed(1)}</td><td>${pill(t.state, 'green')}</td></tr>`).join('')
      + store.state().drafts.map((d) => `<tr class="atl ${d.id === hl ? 'hl' : ''}" data-open="d365:${d.id}"><td><b>${d.id}</b></td><td>${esc(emp(d.emp).name)}</td><td>Dec 14–18</td><td>Weekly draft</td><td class="num">${d.total.toFixed(1)}</td><td>${pill('Draft', 'amber')}</td></tr>`).join('');
    return `<h3 class="aw-h">Timesheets · Maya Chen</h3><table class="tbl"><thead><tr><th>ID</th><th>Worker</th><th>Date</th><th>Activity</th><th class="num">Hours</th><th>State</th></tr></thead><tbody>${rows}</tbody></table>`;
  };
  V.record = (a) => {
    const r = a.record || {}, tbl = a.table || (a.kind === 'run' ? 'atl_agentrun' : 'atl_record');
    const rows = Object.entries(r).filter(([k]) => !['evidence', 'lines'].includes(k)).map(([k, v]) => [k, typeof v === 'object' ? '<code>' + esc(JSON.stringify(v)) + '</code>' : esc(v)]);
    if (r.evidence) rows.push(['evidence', (r.evidence || []).map((e) => pill(e, 'violet')).join(' ')]);
    return `<div class="dv-head"><span class="dv-tbl">${esc(tbl)}</span><h2>${esc(a.id)}</h2></div>${kv(rows)}`;
  };
  V.dvHome = (hl) => {
    const S = store.state();
    const tabs = [['atl_agentrun', S.runRecs], ['atl_riskitem', S.risks], ['atl_agentmemory', S.memory], ['atl_auditlog', S.audit]];
    return tabs.map(([n, rows]) => `<h3 class="aw-h">${n} <span class="muted sm">${rows.length} row(s)</span></h3>${rows.length ? `<table class="tbl"><thead><tr>${Object.keys(rows[0]).filter((k) => !['evidence', 'counts', 'record'].includes(k)).slice(0, 5).map((k) => `<th>${esc(k)}</th>`).join('')}</tr></thead><tbody>${rows.slice(-6).map((x) => `<tr class="${x.id === hl ? 'hl' : ''}">${Object.keys(rows[0]).filter((k) => !['evidence', 'counts', 'record'].includes(k)).slice(0, 5).map((k) => `<td>${esc(typeof x[k] === 'object' ? JSON.stringify(x[k]) : x[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p class="muted sm">No rows yet.</p>'}`).join('');
  };
  V.msg = (m) => {
    const orig = m.replyTo ? db.teamsMessage(m.replyTo) : null;
    const bub = (who, id, time, text, atlas) => `<div class="tm-msg ${atlas ? 'atl' : ''}">${av(id, 28)}<div><div class="tm-meta"><b>${esc(who)}</b> <span>${esc(time)}</span></div><div class="tm-text">${esc(text)}</div></div></div>`;
    return `<div class="tm-chan">${esc(m.team || '')} › <b>${esc(m.channel || '')}</b></div>${orig ? bub(emp(orig.from).name, orig.from, 'Fri 10:42 AM', orig.text) : ''}${bub('Atlas', 'ATLAS', m.time, m.text, true)}<div class="prov"><b>${esc(m.id)}</b> posted by Atlas through an approved flow · run <code>${esc(m.run || '')}</code></div>`;
  };
  V.approval = (a) => {
    const r = a.record;
    return `<div class="tm-card"><div class="tm-card-h"><span class="bico sm">${A.brand.teams}</span><b>Atlas · Approval request ${esc(r.id)}</b></div>
      <p class="muted">${esc(r.reason || '')}</p>
      ${(r.items || []).map((i) => `<div class="tm-line">${(r.selected || []).includes(i.id) ? '<span class="okc">' + A.ui.check + '</span>' : '<span class="nc">' + A.ui.x + '</span>'}<div><b>${esc(i.title)}</b><div class="muted sm">${esc(i.detail || '')}</div></div></div>`).join('')}
      <div class="tm-dec">${pill(r.status.toUpperCase(), r.status === 'approved' ? 'green' : 'red')} <span>by <b>${esc(r.approver)}</b>${r.decidedAt ? ' at ' + esc(r.decidedAt) : ''}</span></div>${r.comment ? `<p class="sm">Comment: “${esc(r.comment)}”</p>` : ''}</div>`;
  };
  /* The result as the requester would see it in Microsoft Teams: request, approval card, Atlas reply. Same data as the feed. */
  V.chat = (b) => {
    const me = db.employee('E01') || { name: 'Maya Chen' }, req = b.request || {};
    const msg = (who, id, time, inner, atlas) => `<div class="tm-msg ${atlas ? 'atl' : ''}">${av(id, 30)}<div><div class="tm-meta"><b>${esc(who)}</b>${atlas ? ' <span class="tm-bot">Atlas · app</span>' : ''} <span>${esc(time || '')}</span></div>${inner}</div></div>`;
    const first = req.from === 'teams'
      ? msg(me.name, 'E01', '', `<div class="tm-text">${esc(req.quote || '')}</div>`)
      : `<div class="tm-sys">${esc(req.title || 'Event received')}${req.quote ? ': <b>' + esc(req.quote) + '</b>' : ''}<small>${esc(req.detail || '')}</small></div>`;
    const arts = b.artifacts || [];
    const apr = arts.filter((a) => a.kind === 'approval' && a.record).map((a) => msg('Atlas', 'ATLAS', '', V.approval({ record: Object.assign({}, a.record, { status: String(a.record.status || '').toLowerCase(), decidedAt: a.record.decidedAt || a.record.decided }) }), true)).join('');
    const made = arts.filter((a) => ['asana', 'd365', 'dataverse', 'teams'].includes(a.app) && a.kind !== 'approval').map((a) => `<li><span class="bico sm">${A.brand[a.app] || ''}</span><b>${esc(a.id)}</b> ${esc(a.title || '')}</li>`).join('');
    const aud = arts.find((a) => a.kind === 'audit');
    const reply = msg('Atlas', 'ATLAS', '', `<div class="tm-text tm-res"><b>${esc(b.headline)}</b><p>${esc(b.summary)}</p>${made ? `<ul class="tm-made">${made}</ul>` : ''}<p class="tm-foot">Evidence and audit trail: ${esc(aud ? aud.id : 'in the app')}</p></div>`, true);
    return `<div class="tm-chat"><div class="tm-chan">Chat · <b>Atlas</b> with ${esc(me.name)}</div>${first}${apr}${reply}<p class="muted sm tm-note">This is how the result would arrive in Teams in production (message plus adaptive card). Nothing was sent to a real Teams tenant.</p></div>`;
  };
  V.audit = (a) => {
    const rows = store.state().audit.filter((x) => !a || !a.id || x.run === a.id || a.id === '*');
    return `<h3 class="aw-h">Audit trail ${a && a.id && a.id !== '*' ? '· ' + esc(a.id) : ''} <span class="muted sm">${rows.length} entries</span></h3><table class="tbl aud"><thead><tr><th>ID</th><th>Actor</th><th>Action</th><th>Target</th><th>Detail</th></tr></thead><tbody>${rows.map((x) => `<tr><td><b>${esc(x.id)}</b></td><td>${esc(x.actor)}</td><td><code>${esc(x.action)}</code></td><td>${esc(x.target)}</td><td>${esc(x.detail)}</td></tr>`).join('')}</tbody></table>`;
  };
  V.outlook = () => { const m = db.email('EML-3301'); return `<div class="ol-list"><div class="ol-row sel"><b>${esc(m.from)}</b><span>${esc(m.subject)}</span></div></div><p class="muted sm">${esc(m.body)}</p>`; };
  V.sharepoint = () => `<h3 class="aw-h">Orion Project · Documents</h3><table class="tbl"><thead><tr><th>Name</th><th>Modified</th><th>Summary</th></tr></thead><tbody>${db.documents('P-104').map((d) => `<tr><td><b>${esc(d.name)}</b></td><td>${esc(A.fmtDate(d.modified))}</td><td>${esc(d.summary || (d.cr ? d.cr.id + ' · ' + A.money(d.cr.amount) + ' · ' + d.cr.status : d.risks ? d.risks.length + ' open risk' : d.milestones ? d.milestones.length + ' milestones' : ''))}</td></tr>`).join('')}</tbody></table>`;
  V.m365 = () => `<h3 class="aw-h">Maya Chen · Dec 14–18</h3><table class="tbl"><thead><tr><th>Day</th><th>Time</th><th>Event</th><th class="num">Hours</th></tr></thead><tbody>${db.calendar('E01', '2026-12-14', '2026-12-18').map((e) => `<tr><td>${A.fmtDow(e.date)} ${A.fmtDate(e.date)}</td><td>${e.start}–${e.end}</td><td>${esc(e.title)}</td><td class="num">${e.hours.toFixed(1)}</td></tr>`).join('')}</tbody></table>`;
  V.flow = () => `<h3 class="aw-h">Approved flows</h3><table class="tbl"><tbody>${['Create Asana tasks (approved payload)', 'Write Dataverse record', 'Save timesheet draft (Dynamics 365)', 'Post Teams message', 'Recurrence · Weekly timesheet review'].map((f) => `<tr><td><b>${f}</b></td><td>${pill('On', 'green')}</td></tr>`).join('')}</tbody></table>`;

  A.apps = {
    /* open a record Atlas created (artifact) or an app home */
    open(app, id, art) {
      if (art && art.live && (art.kind === 'audit' || (app === 'd365' && art.record))) return openLive(app, id, art);
      if (art && art.live && art.record) {
        const r = art.record;
        if (app === 'asana') return show(frame('asana', esc(id), V.task(Object.assign({}, r, { run: r.run_id || '', notes: r.note }))));
        if (app === 'teams' && art.kind !== 'approval') return show(frame('teams', esc(id), V.msg(Object.assign({}, r, { run: r.run_id }))));
        if (art.kind === 'approval') return show(frame('teams', esc(id), V.approval(Object.assign({}, art, { record: Object.assign({}, r, { decidedAt: r.decided }) }))));
        if (app === 'dataverse') return show(frame('dataverse', esc(id), V.record(Object.assign({}, art, { table: art.kind === 'run' ? 'agent_runs' : 'risks' }))));
      }
      let body, title = id || 'Home';
      if (app === 'asana') { const t = id && db.task(id); body = t ? V.task(t) : V.asanaHome(); title = t ? t.id : 'Orion'; }
      else if (app === 'd365') { const d = store.state().drafts.find((x) => x.id === id); body = d ? V.draft(d) : V.d365Home(); title = d ? d.id : 'Timesheets'; }
      else if (app === 'dataverse') { const rec = art ? art : (id ? findDv(id) : null); body = rec ? V.record(rec) : V.dvHome(id); title = id || 'Tables'; }
      else if (app === 'teams') {
        if (art && art.kind === 'approval') body = V.approval(art);
        else { const m = store.state().msgs.find((x) => x.id === id); body = m ? V.msg(m) : '<p class="muted">Open a Teams record from the outcome list.</p>'; }
      }
      else if (app === 'audit') { body = V.audit({ id }); title = id && id !== '*' ? id : 'All runs'; }
      else if (V[app]) body = V[app]();
      else body = '<p class="muted">No simulated view.</p>';
      show(frame(app, esc(title), body, app === 'audit' ? 'wide' : ''));
    },
    chat(b) { show(frame('teams', 'Chat with Atlas', V.chat(b), 'wide')); },
    home(app) { this.open(app, null); }
  };
  /* live artifacts whose detail lives in the backend database: timesheet drafts and the audit trail */
  async function openLive(app, id, art) {
    try {
      if (art.kind === 'audit') {
        const r = await A.api.get('/api/runs/' + encodeURIComponent(id));
        const rows = (r.audit || []).map((x) => `<tr><td><b>${esc(x.id)}</b></td><td>${esc(x.actor)}</td><td><code>${esc(x.action)}</code></td><td>${esc(x.target)}</td><td>${esc(x.detail)}</td></tr>`).join('');
        return show(frame('audit', esc(id), `<h3 class="aw-h">Audit trail · ${esc(id)} <span class="muted sm">${(r.audit || []).length} entries</span></h3><table class="tbl aud"><thead><tr><th>ID</th><th>Actor</th><th>Action</th><th>Target</th><th>Detail</th></tr></thead><tbody>${rows}</tbody></table>`, 'wide'));
      }
      const t = art.record, L = (await A.api.get('/api/tables/timesheet_lines?limit=500&q=' + encodeURIComponent(t.id))).rows.filter((x) => x.timesheet === t.id);
      const dates = Array.from(new Set(L.map((x) => x.date))).sort(), by = {};
      L.forEach((x) => { const k = x.activity + '|' + x.task; (by[k] = by[k] || { activity: x.activity, task: x.task, hours: {} }).hours[x.date] = (by[k].hours[x.date] || 0) + x.hours; });
      const d = { id: t.id, emp: t.emp, state: t.state, total: t.total, run: t.run_id, key: t.key, existing: 0, dayTotals: dates.map((x) => ({ date: x, hours: L.filter((l) => l.date === x).reduce((a, l) => a + l.hours, 0) })), lines: Object.values(by) };
      show(frame('d365', esc(id), V.draft(d)));
    } catch (e) { show(frame(app, esc(id), `<p class="muted">Could not read this record from the backend: ${esc(e.message)}</p>`)); }
  }
  function findDv(id) {
    const S = store.state();
    const r = S.risks.find((x) => x.id === id); if (r) return { id, table: 'atl_riskitem', record: r };
    const q = S.runRecs.find((x) => x.id === id); if (q) return { id, table: 'atl_agentrun', record: q, kind: 'run' };
    const m = S.memory.find((x) => x.id === id); if (m) return { id, table: 'atl_agentmemory', record: m };
    return null;
  }
  function show(html) {
    const rootEl = A.$('#modal-root'); rootEl.innerHTML = html;
    const close = () => { rootEl.innerHTML = ''; document.removeEventListener('keydown', esc2); };
    const esc2 = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esc2);
    rootEl.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', (e) => { if (e.target === b || b.classList.contains('aw-x') || b.closest('.aw-x')) close(); }));
    rootEl.querySelectorAll('[data-open]').forEach((r) => r.addEventListener('click', () => { const [a, i] = r.dataset.open.split(':'); A.apps.open(a, i); }));
    const x = rootEl.querySelector('.aw-x'); if (x) x.focus();
  }
})(window.Atlas = window.Atlas || {});
