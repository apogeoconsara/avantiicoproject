/* Atlas — Data Explorer over the backend SQLite database. Edits are validated server-side and change what Atlas concludes next run. */
(function (A) {
  'use strict';
  const { esc, $, $$ } = A;
  let list = null, cur = null, data = null, sel = null, q = '', adding = false, err = '';

  const short = (v) => { if (v === null || v === undefined || v === '') return '<span class="nil">—</span>'; const t = typeof v === 'object' ? JSON.stringify(v) : String(v); return esc(t.length > 46 ? t.slice(0, 44) + '…' : t); };
  function impact() {
    const f = A.calc.forecast(A.db.budgets('P-104'), A.db.expenses('P-104'), A.db.commitments('P-104'));
    const tasks = A.db.tasks('P-104'), late = A.calc.overdue(tasks, A.db.today), blocked = tasks.filter((t) => t.status === 'Blocked').length;
    const flag = f.pct >= A.cfg.thresholdPct;
    return `<div class="impact"><b>What Atlas will compute from this data</b>
      <span class="im"><small>Forecast at completion</small><b>${A.money(f.eac)}</b></span><span class="im ${flag ? 'bad' : 'ok'}"><small>Variance vs approved</small><b>${A.signed(f.variance)} (${A.pct(f.pct)})</b></span>
      <span class="im ${flag ? 'bad' : 'ok'}"><small>Threshold ${A.cfg.thresholdPct}%</small><b>${flag ? 'Risk flagged · Delivery Lead approves' : 'Below threshold'}</b></span>
      <span class="im"><small>Overdue open tasks</small><b>${late.length}</b></span><span class="im"><small>Blocked tasks</small><b>${blocked}</b></span><span class="im"><small>Rework labor</small><b>${A.money(f.rework.amount)}</b></span></div>`;
  }

  async function loadList() { list = await A.api.get('/api/tables'); }
  async function loadTable(name) { cur = name; data = await A.api.get(`/api/tables/${name}?limit=500&q=${encodeURIComponent(q)}`); }

  function field(c, v, isNew) {
    const id = 'e_' + c.name, ro = (c.pk && !isNew) || (c.auto && isNew);
    const val = v == null ? '' : v;
    if (c.enum) return `<select id="${id}" ${ro ? 'disabled' : ''}>${isNew && !val ? '<option value="">—</option>' : ''}${c.enum.map((o) => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    if (c.type === 'bool') return `<input type="checkbox" id="${id}" ${val ? 'checked' : ''}>`;
    if (c.type === 'json') return `<textarea id="${id}" rows="3" class="mono">${esc(v == null ? '' : JSON.stringify(v))}</textarea>`;
    if (c.type === 'date') return `<input type="date" id="${id}" value="${esc(String(val).slice(0, 10))}" ${ro ? 'disabled' : ''}>`;
    if (c.type === 'int' || c.type === 'real') return `<input type="number" step="any" id="${id}" value="${esc(val)}" ${ro ? 'disabled' : ''} ${c.auto && isNew ? 'placeholder="auto"' : ''}>`;
    return `<input id="${id}" value="${esc(val)}" ${ro ? 'disabled' : ''}>`;
  }
  function editor() {
    if (!data) return '';
    if (data.readonly) return sel ? `<div class="ed"><h4>${esc(sel[data.pk])}</h4><p class="muted">Written by the agent. Read-only here so the audit trail cannot be edited.</p><dl class="kv tight">${data.columns.map((c) => `<dt>${c.name}</dt><dd>${sel[c.name] == null ? '—' : `<code>${esc(typeof sel[c.name] === 'object' ? JSON.stringify(sel[c.name]) : sel[c.name])}</code>`}</dd>`).join('')}</dl></div>` : `<div class="ed empty">Select a row to inspect it.<br><small>${esc(data.label)} is written by the agent.</small></div>`;
    if (!sel && !adding) return `<div class="ed empty">Select a row to edit it, or add one.<br><small>Changes are saved to SQLite and used by Atlas on its next run.</small></div>`;
    const row = adding ? {} : sel;
    return `<div class="ed"><h4>${adding ? 'New row · ' + esc(data.label) : esc(row[data.pk])}</h4>
      ${data.columns.map((c) => `<label class="fld"><span>${c.name}${c.fk ? ` <em>→ ${c.fk}</em>` : ''}<i>${c.type}</i></span>${field(c, row[c.name], adding)}</label>`).join('')}
      ${err ? `<p class="fine err">${esc(err)}</p>` : ''}
      <div class="acts"><button class="btn primary" id="edSave">${adding ? 'Add row' : 'Save row'}</button>${adding ? '' : '<button class="btn danger" id="edDel">Delete</button>'}<button class="btn" id="edCancel">Close</button></div></div>`;
  }
  function gridHtml() {
    if (!data) return '<div class="empty">Loading…</div>';
    const cols = data.columns.slice(0, 9);
    return `<table class="tbl dx"><thead><tr>${cols.map((c) => `<th>${c.name}</th>`).join('')}</tr></thead><tbody>${data.rows.map((r) => `<tr data-pk="${esc(r[data.pk])}" class="${sel && sel[data.pk] === r[data.pk] ? 'hl' : ''}">${cols.map((c) => `<td>${short(r[c.name])}</td>`).join('')}</tr>`).join('')}</tbody></table>${data.rows.length ? '' : '<div class="empty">No rows.</div>'}`;
  }

  async function shell() {
    const root = $('#view-data');
    if (A.backend.state === 'locked') {
      root.innerHTML = `<div class="vw-h"><div><h2>Data Explorer</h2><p>The relational database behind the agent.</p></div></div><div class="offline"><b>This server is locked.</b><p>Enter the access code to read and edit the database.</p><p><button class="btn primary" id="dxUnlock">Enter access code</button></p></div>`;
      $('#dxUnlock').addEventListener('click', async () => { if (await A.api.unlock()) { await A.api.hydrate(); A.topbar(); list = null; cur = null; shell(); } });
      return;
    }
    if (A.backend.state !== 'online') {
      root.innerHTML = `<div class="vw-h"><div><h2>Data Explorer</h2><p>The relational database behind the agent.</p></div></div><div class="offline"><b>The backend is offline.</b><p>The Data Explorer edits the SQLite database owned by the backend. Start it and reload:</p><pre>pip install -r requirements.txt\npython -m backend</pre><p class="muted">Local Simulation keeps working without it, on the browser dataset.</p></div>`;
      return;
    }
    try { if (!list) await loadList(); if (!cur) await loadTable('tasks'); } catch (e) { root.innerHTML = `<div class="offline"><b>Could not load the database.</b><p>${esc(e.message)}</p></div>`; return; }
    root.innerHTML = `<div class="vw-h"><div><h2>Data Explorer</h2><p>SQLite · ${list.tables.length} related tables. Edit a row and run Atlas again: its conclusions change because it reads this data.</p></div>
      <div class="vw-acts"><button class="btn" id="dxReset">Reset database to seed</button></div></div>
      <div id="dxImpact">${impact()}</div>
      <div class="dx-wrap"><nav class="dx-nav">${list.groups.map((g) => `<h5>${g}</h5>${list.tables.filter((t) => t.group === g).map((t) => `<button data-t="${t.name}" class="${t.name === cur ? 'on' : ''}"><span>${esc(t.label)}</span><em>${t.rows}</em>${t.readonly ? '<i title="Written by the agent">auto</i>' : ''}</button>`).join('')}`).join('')}</nav>
      <div class="dx-main"><div class="dx-bar"><b>${data ? esc(data.label) : ''}</b><span class="muted">${data ? data.total + ' row(s)' : ''}</span><input id="dxQ" placeholder="Search rows…" value="${esc(q)}">${data && !data.readonly ? '<button class="btn" id="dxAdd">' + A.ui.plus + '<span>Add row</span></button>' : '<span class="tagro">read-only</span>'}</div>
      <div class="dx-grid" id="dxGrid">${gridHtml()}</div></div><aside class="dx-ed" id="dxEd">${editor()}</aside></div>`;
    wire();
  }
  function wire() {
    $$('#view-data [data-t]').forEach((b) => b.addEventListener('click', async () => { sel = null; adding = false; err = ''; q = ''; await loadTable(b.dataset.t); shell(); }));
    const grid = $('#dxGrid');
    $$('#view-data tr[data-pk]').forEach((tr) => tr.addEventListener('click', () => { sel = data.rows.find((r) => String(r[data.pk]) === tr.dataset.pk); adding = false; err = ''; $('#dxEd').innerHTML = editor(); wireEd(); $$('#view-data tr[data-pk]').forEach((x) => x.classList.toggle('hl', x === tr)); }));
    const sq = $('#dxQ'); let t; sq.addEventListener('input', () => { clearTimeout(t); t = setTimeout(async () => { q = sq.value; await loadTable(cur); $('#dxGrid').innerHTML = gridHtml(); wire2(); }, 250); });
    const add = $('#dxAdd'); if (add) add.addEventListener('click', () => { adding = true; sel = null; err = ''; $('#dxEd').innerHTML = editor(); wireEd(); });
    $('#dxReset').addEventListener('click', async () => {
      if (A.engine.running) return A.toast('Wait for the current run to finish first.');
      if (!confirm('Reset the whole database to the original seed? Records created by Atlas and your edits will be removed.')) return;
      try { await A.api.post('/api/db/reset', {}); A.store.reset(); await A.api.hydrate(); list = null; cur = null; sel = null; await shell(); A.toast('Database reset to the seed.'); } catch (e) { A.toast(e.message); }
    });
    wireEd(); void grid;
  }
  function wire2() { $$('#view-data tr[data-pk]').forEach((tr) => tr.addEventListener('click', () => { sel = data.rows.find((r) => String(r[data.pk]) === tr.dataset.pk); adding = false; err = ''; $('#dxEd').innerHTML = editor(); wireEd(); })); }
  function collect() {
    const out = {};
    data.columns.forEach((c) => {
      const el = $('#e_' + c.name); if (!el || el.disabled) return;
      if (c.type === 'bool') out[c.name] = el.checked; else out[c.name] = el.value;
    });
    return out;
  }
  function wireEd() {
    const s = $('#edSave'), d = $('#edDel'), c = $('#edCancel');
    if (c) c.addEventListener('click', () => { sel = null; adding = false; err = ''; $('#dxEd').innerHTML = editor(); wireEd(); $$('#view-data tr.hl').forEach((x) => x.classList.remove('hl')); });
    if (s) s.addEventListener('click', async () => {
      try {
        const body = collect();
        const r = adding ? await A.api.post(`/api/tables/${cur}`, body) : await A.api.put(`/api/tables/${cur}/${encodeURIComponent(sel[data.pk])}`, body);
        err = ''; adding = false; sel = r; await after('Saved. Atlas will use this on its next run.');
      } catch (e) { err = e.message; $('#dxEd').innerHTML = editor(); wireEd(); }
    });
    if (d) d.addEventListener('click', async () => {
      if (!confirm(`Delete ${sel[data.pk]}?`)) return;
      try { await A.api.delete(`/api/tables/${cur}/${encodeURIComponent(sel[data.pk])}`); sel = null; err = ''; await after('Row deleted.'); }
      catch (e) { err = e.message; $('#dxEd').innerHTML = editor(); wireEd(); }
    });
  }
  async function after(msg) {
    await A.api.hydrate(); await loadList(); await loadTable(cur); await shell();
    A.toast(msg);
  }
  A.views.data = () => { list = null; err = ''; sel = null; adding = false; return shell(); };
  A.bus.on('backend', () => { if (!$('#view-data').hidden) { list = null; shell(); } });
})(window.Atlas = window.Atlas || {});
