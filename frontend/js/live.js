/* Atlas — LIVE AI AGENT program. The backend runs the real tool-calling loop (Claude); this module plays its events
   through the same visible steps as Local Simulation, so pause, step mode, evidence chips and approvals work identically.
   Nothing here decides anything: it renders what the backend did. The approval and the answers are real HTTP calls. */
(function (A) {
  'use strict';
  const { esc } = A;
  const L = A.live = { authorized: false, prompt: localStorage.getItem('atlas.live.prompt') || '' };
  L.PRESETS = [
    ['Status + actions + time entries', 'Review the status of Project Orion, list my outstanding actions and prepare my time entries for this week.'],
    ['What is blocked?', 'Which Orion tasks are blocked, who owns them, and what do they block?'],
    ['Budget exposure', 'How much budget is left on Orion and what is driving the forecast? Anything I should escalate?']
  ];
  L.setPrompt = (t) => { L.prompt = t; try { localStorage.setItem('atlas.live.prompt', t); } catch (e) { /* ignore */ } };

  const OBJ = {
    health: () => 'Review the status of Orion · D365 F&O Finance Rollout, list Maya Chen’s outstanding actions and highlight delivery risks.',
    budget: () => 'Verify the budget alert for Orion · D365 F&O Finance Rollout, find the causes of the variance and propose corrective measures.',
    timesheet: () => 'Prepare Maya Chen’s timesheet draft for Dec 14–18 from calendar, completed work and existing entries. Ask only for what is missing.',
    free: (p) => p
  };

  /* paid-call authorisation: every real Claude run is confirmed by the operator. The mock never asks (it costs nothing). */
  L.confirm = () => new Promise((resolve) => {
    const llm = A.backend.llm;
    if (llm.provider !== 'anthropic') { L.authorized = false; return resolve(true); }
    const c = A.cfg.builder || {};
    const root = A.$('#modal-root');
    root.innerHTML = `<div class="modal-back"><div class="confirm" role="dialog" aria-modal="true" aria-label="Authorise paid run">
      <h3>${A.ui.key} Authorise a real Claude run?</h3>
      <p>This run calls the <b>Claude API</b> from the backend and <b>costs money</b>. Atlas will make up to <b>${c.maxTurns || 14} model calls</b> within a budget of <b>${(c.maxTokens || 60000).toLocaleString()} tokens</b> and <b>${A.cfg.maxSteps} steps</b>.</p>
      <p class="muted">Model: <code>${esc(llm.model || '—')}</code> · enterprise systems stay simulated over the database · the model can never write: you approve every change.</p>
      <div class="acts"><button class="btn primary" id="cfOk">Authorise and run</button><button class="btn" id="cfNo">Cancel</button></div></div></div>`;
    const done = (v) => { root.innerHTML = ''; L.authorized = v; resolve(v); };
    A.$('#cfOk').addEventListener('click', () => done(true)); A.$('#cfNo').addEventListener('click', () => done(false));
    A.$('#cfNo').focus();
  });

  /* ordered queue over the SSE stream */
  function open(runId, signal) {
    const q = []; let wake = null, finished = false, error = null;
    A.api.stream(`/api/runs/${runId}/events`, (ev) => { q.push(ev); if (wake) wake(); }, signal)
      .catch((e) => { if (e.name !== 'AbortError') error = e; }).finally(() => { finished = true; if (wake) wake(); });
    return { async next() {
      while (!q.length) { if (finished) { if (error) throw error; return null; } await new Promise((r) => { wake = r; }); wake = null; }
      return q.shift();
    } };
  }
  const fnOf = (t) => t.replace(/^[a-z0-9]+_/, '');
  const owner = (id) => { const e = A.db.employee(id); return e ? e.name : id; };
  const detail = (it) => {
    const p = it.params || {};
    if (it.kind === 'create_asana_task') return `${owner(p.assignee_id)} · due ${A.fmtDate(p.due_date)}`;
    if (it.kind === 'log_dataverse_risk') return `atl_riskitem · severity ${p.severity}`;
    if (it.kind === 'post_teams_reply') return (p.text || '').slice(0, 140);
    return `${it.total != null ? it.total.toFixed(1) + ' h' : ''} · saved as Draft, not submitted`;
  };
  function tsTable(it) {
    const p = it.params || {}, lines = p.lines || [], days = A.calc.weekDays(p.week_start);
    const key = (l) => (l.activity || '') + '|' + (l.task || ''), rows = {};
    lines.forEach((l) => { const k = key(l); rows[k] = rows[k] || { a: l.activity, t: l.task, h: {} }; rows[k].h[l.date] = (rows[k].h[l.date] || 0) + Number(l.hours); });
    const body = Object.values(rows).map((r) => [r.a, r.t || '—'].concat(days.map((d) => (r.h[d] ? r.h[d].toFixed(1) : '·'))).concat([Object.values(r.h).reduce((s, v) => s + v, 0).toFixed(1)]));
    const tot = days.map((d) => lines.filter((l) => l.date === d).reduce((s, l) => s + Number(l.hours), 0));
    body.push(['Total', ''].concat(tot.map((v) => v.toFixed(1))).concat([tot.reduce((s, v) => s + v, 0).toFixed(1)]));
    return { head: ['Activity', 'Task'].concat(days.map((d) => A.fmtDow(d))).concat(['Total']), rows: body };
  }

  A.scenarios.live = { async program(c) {
    const E = A.engine, sc = E.scenario;
    if (!(await L.confirm())) { setTimeout(() => E.reset(), 0); throw new A.AbortErr(); }
    try { await A.api.pushConfig(); } catch (e) { c.fail('Could not send the configuration to the backend: ' + e.message); }
    let started;
    try { started = await A.api.post('/api/runs', { scenario: sc, prompt: sc === 'free' ? L.prompt : '', outages: A.cfg.outages, authorize_paid: L.authorized }); }
    catch (e) { c.fail(e.network ? 'The backend is not reachable. Start it with: python -m backend' : e.message); }
    const ctl = new AbortController(), s = open(started.run, ctl.signal);
    let terminal = false;
    const planFor = (node) => { const it = (c.run.plan || []).find((p) => p.node === node && p.status !== 'done' && p.status !== 'skipped' && p.status !== 'blocked'); return it ? it.id : undefined; };
    try {
      for (;;) {
        const ev = await s.next();
        if (!ev) break;
        if (ev.type === 'run_started') {
          c.run.id = ev.run; A.bus.emit('counts', c.run);
          const me = A.db.employee('E01'), meta = A.scenarioMeta[sc];
          const quote = sc === 'health' ? (A.db.teamsMessage('MSG-9001') || {}).text || ev.prompt : sc === 'budget' ? (A.db.email('EML-3301') || {}).subject : sc === 'timesheet' ? 'Run “Weekly timesheet review” for Maya Chen · week 2026-W51 (Dec 14–18)' : ev.prompt;
          await c.event({ from: sc === 'timesheet' ? 'flow' : meta.trigger, title: sc === 'timesheet' ? 'Scheduled trigger fired' : sc === 'budget' ? 'Outlook alert received' : 'Teams message received',
            detail: sc === 'timesheet' ? 'Power Automate · Recurrence · every Friday 3:00 PM' : sc === 'budget' ? `Finance Operations → ${me.name} · High importance` : `${me.name} · Project Orion › Orion Delivery`, quote, payload: { run: ev.run, prompt: ev.prompt } });
          await c.interpret({ objective: OBJ[sc](ev.prompt), fields: [['Mode', 'Live AI Agent · real tool-calling loop'], ['Model', `${ev.model} (${ev.provider === 'mock' ? 'MOCK test double, not Claude' : 'Claude API'})`], ['Requester', `${me.name} · ${me.id}`],
            ['Tools', 'Read-only. Writes only after approval'], ['Limits', `${ev.limits.maxSteps} steps · ${ev.limits.maxSeconds}s · ${ev.limits.maxTokens.toLocaleString()} tokens`]] });
        } else if (ev.type === 'plan') {
          await c.plan(ev.items.map((i) => ({ id: i.id, text: i.title, node: A.nodes[i.node] ? i.node : undefined, layer: i.node === 'policy' ? 'det' : i.node === 'human' ? 'human' : 'ai' })));
        } else if (ev.type === 'tool') {
          await onTool(c, ev, planFor);
        } else if (ev.type === 'findings') {
          await c.findings({ facts: ev.facts, hypotheses: ev.hypotheses, recs: ev.recs, dropped: ev.dropped, plan: planFor('atlas') });
        } else if (ev.type === 'ask') {
          const who = A.db.employee('E01').name;
          const fields = ev.fields.map((f) => f.type === 'number' ? { id: f.id, label: f.label, type: 'number', min: f.min != null ? f.min : 0, max: f.max != null ? f.max : 24, step: 0.5, value: f.default != null ? f.default : 0 } : { id: f.id, label: f.label, type: 'text', value: f.default != null ? f.default : '' });
          const res = await c.ask({ title: 'Missing data', who, question: ev.question, fields, why: ev.why || 'This cannot be derived from any connected system.', plan: planFor('human') });
          await A.api.post(`/api/runs/${started.run}/answer`, { values: res });
        } else if (ev.type === 'proposals') {
          const okItems = ev.items.filter((i) => i.status === 'ok');
          await c.decide({ title: 'Proposing actions', items: ev.items.filter((i) => i.status !== 'denied').map((i) => ({ app: i.app, title: i.title, owner: i.params && i.params.assignee_id ? owner(i.params.assignee_id) : null, due: i.params && i.params.due_date, because: [{ text: i.because, cites: i.cites }] })), plan: planFor('human') });
          const checks = [];
          ev.items.forEach((i) => {
            checks.push({ ok: i.status === 'ok' ? true : false, text: `${i.id} · ${i.title}: ${i.status === 'ok' ? 'passes policy' : i.status === 'duplicate' ? 'blocked as a duplicate' + (i.duplicate_of ? ' of ' + i.duplicate_of : '') : 'denied'}` });
            i.checks.filter((k) => k.ok !== true).forEach((k) => checks.push({ ok: k.ok, text: '   ' + k.text, rule: k.rule }));
          });
          if (!checks.length) checks.push({ ok: 'warn', text: 'No actions were proposed.' });
          await c.validate({ title: 'Policy check on proposed actions', checks, plan: planFor('policy') });
          c.run.lastProposals = okItems;
        } else if (ev.type === 'approval_required') {
          const res = await c.approve({ title: 'Approval requested', approver: ev.approver, reason: ev.reason, summary: `${ev.items.length} proposed change(s). Nothing is written until you decide.`,
            items: ev.items.map((i) => ({ id: i.id, app: i.app, title: i.title, detail: detail(i), why: i.because, cites: i.cites })),
            table: ev.items.some((i) => i.kind === 'create_timesheet_draft') ? tsTable(ev.items.find((i) => i.kind === 'create_timesheet_draft')) : null, plan: planFor('human') });
          await A.api.post(`/api/runs/${started.run}/approval`, { decision: res.decision === 'approved' ? 'approved' : 'rejected', selected: res.selected || [], comment: res.comment || '' });
        } else if (ev.type === 'executed') {
          await c.execute({ flow: 'Approved payload · idempotent flows', plan: planFor('flow'), jobs: ev.jobs.map((j) => ({ app: j.app, title: j.title,
            check: () => (j.status === 'skipped' ? { id: 'existing record' } : null), run: () => ({ id: j.record_id, summary: j.summary, kind: j.kind, record: j.record, live: true }) })) });
          try { await A.api.hydrate(); } catch (e) { /* the run itself is unaffected */ }
        } else if (ev.type === 'verified') {
          await c.verify({ readback: Array.from(new Set((c.run.artifacts || []).map((a) => a.app))), checks: () => ev.checks.map((k) => ({ ok: k.ok, text: k.text })) });
        } else if (ev.type === 'memory') {
          await c.remember({ text: ev.text, tags: ['live'], external: { id: ev.id } });
        } else if (ev.type === 'completed') {
          terminal = true;
          const u = ev.usage;
          await c.finish({ headline: ev.headline || 'Run complete', summary: ev.summary || '', external: ev.artifacts.filter((a) => ['run', 'approval', 'audit'].includes(a.kind)).map((a) => Object.assign({ live: true }, a)),
            notes: [`${u.llm_calls} model call(s) · ${(u.tokens_in + u.tokens_out).toLocaleString()} tokens · ${u.steps} tool steps`] });
          A.backend.probe();
        } else if (ev.type === 'failed') {
          terminal = true; A.backend.probe(); c.fail(ev.message);
        } else if (ev.type === 'cancelled') { terminal = true; throw new A.AbortErr(); }
        else if (ev.type === 'model_turn') { A.bus.emit('live:usage', ev.usage); }
      }
      if (!terminal) c.fail('The connection to the backend was lost before the run finished.');
    } finally {
      ctl.abort();
      if (!terminal) { try { await A.api.post(`/api/runs/${started.run}/cancel`, {}); } catch (e) { /* already finished */ } A.backend.probe(); }
    }
  } };

  async function onTool(c, ev, planFor) {
    const plan = planFor(ev.node);
    const fn = fnOf(ev.tool);
    if (ev.node === 'policy') {
      if (!ev.ok) { await c.validate({ title: `${fn} failed`, checks: [{ ok: false, text: ev.error }], plan }); return; }
      c.addEvidence(ev.evidence, ev.tc, 'policy');
      c.recordTool({ id: ev.tc, node: 'policy', fn, args: ev.args, response: ev.raw, summary: ev.summary, evidence: ev.evidence });
      const d = ev.display || { title: fn, formula: '', head: ['Result'], rows: [[ev.summary]], result: ev.summary };
      await c.calc({ title: d.title, formula: d.formula, head: d.head, rows: d.rows, result: d.result, cites: ev.evidence.map((e) => e.id), plan });
      return;
    }
    if (!ev.ok && !(ev.denied || ev.attempts === 3)) { await c.validate({ title: `${A.nodes[ev.node].short} · ${fn} failed`, checks: [{ ok: false, text: ev.error }], plan }); return; }
    await c.tool(ev.node, fn, ev.args, () => ({ evidence: ev.evidence.map((e) => ({ id: e.id, ref: e.ref, text: e.text, data: e.data })), raw: ev.raw, summary: ev.summary, count: ev.count }), { plan, tc: ev.tc });
  }
})(window.Atlas = window.Atlas || {});
