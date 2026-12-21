/* Atlas — agent execution engine (Local Simulation).
   Runs an async "program" through a ctx API. Every ctx call is one visible step of the loop
   Objective → Plan → Tool call → Observation → Re-evaluation → Action → Verification → Memory.
   Limits (steps, time, authorized tools) are enforced here, outside any model. */
(function (A) {
  'use strict';
  const { bus, clock, store, db, nodes } = A;
  class FailErr extends Error { constructor(msg, o) { super(msg); this.name = 'FailErr'; Object.assign(this, o || {}); } }

  const STATES = { waiting: 'Waiting', receiving: 'Receiving event', planning: 'Planning', tools: 'Calling tools', analyzing: 'Analyzing evidence', validating: 'Validating', approval: 'Awaiting approval', executing: 'Executing', completed: 'Completed', failed: 'Failed' };
  A.STATES = STATES;
  const E = A.engine = { state: 'waiting', run: null, running: false, waitingNext: false, scenario: A.cfg.scenario };
  let run = null;
  const ctl = { next: null, holdAtGate: false };
  const pend = { approval: null, ask: null, failure: null, gate: null };
  let humanSince = null;

  const wait = (ms) => clock.wait(ms);
  const argStr = (a) => Object.entries(a || {}).map(([k, v]) => `${k}=${typeof v === 'string' ? '"' + v + '"' : v}`).join(', ');
  const fx = {
    node: (id, status, extra) => bus.emit('fx:node', Object.assign({ id, status }, extra)),
    edge: (a, b, layer, on) => bus.emit('fx:edge', { a, b, layer, on }),
    packet(a, b, o) { bus.emit('fx:packet', Object.assign({ a, b }, o)); return wait((o && o.ms) || 800); }
  };
  const setState = (s) => { E.state = s; bus.emit('state', { state: s, label: STATES[s] }); };
  E.activeMs = () => (run ? clock.vt - run.t0 - run.humanWait - (humanSince != null ? clock.vt - humanSince : 0) : 0);
  const simStamp = () => {
    const base = Date.parse(A.scenarioMeta[E.scenario].start + 'Z') + (clock.vt - run.t0);
    return new Date(base).toISOString().slice(11, 19);
  };
  E.simStamp = () => (run ? simStamp() : '');
  const humanStart = () => { humanSince = clock.vt; };
  const humanEnd = () => { if (humanSince != null) { run.humanWait += clock.vt - humanSince; humanSince = null; } };

  function emitBlock(b) { b.t = simStamp(); b.step = run.step; run.blocks.push(b); bus.emit('block', b); return b; }
  function patch(b, p) { Object.assign(b, p); bus.emit('block:update', { id: b.id, patch: p, block: b }); }
  function log(node, kind, title, data) { (run.nodeLog[node] = run.nodeLog[node] || []).push({ t: simStamp(), kind, title, data, step: run.step }); bus.emit('nodelog', { node }); }
  function audit(action, target, detail, actor) { const row = store.audit({ run: run.id, actor: actor || 'Atlas', action, target, detail }); run.audit.push(row); return row; }
  function planSet(id, status) {
    const it = run.plan.find((p) => p.id === id); if (!it) return;
    if (status === 'done' && it.status !== 'active') return;
    it.status = status; bus.emit('plan', run.plan);
  }

  function begin(o) {
    run.step++;
    run.counts[o.layer] = (run.counts[o.layer] || 0) + 1;
    run.cur = o;
    if (run.step > A.cfg.maxSteps) throw new FailErr(`Step limit reached (${A.cfg.maxSteps}). Atlas was stopped by policy POL-07 before taking further action. Nothing else was executed.`, { limit: 'steps' });
    if (E.activeMs() > A.cfg.maxSeconds * 1000) throw new FailErr(`Time limit reached (${A.cfg.maxSeconds}s of agent time). Stopped by policy POL-07.`, { limit: 'time' });
    setState(o.phase);
    bus.emit('now', { text: o.now || o.title, node: o.node, step: run.step, layer: o.layer });
    if (o.stage) bus.emit('stage', { stage: o.stage });
    if (run.activePlan && run.activePlan !== o.plan) planSet(run.activePlan, 'done');
    run.activePlan = o.plan || null;
    if (o.plan) planSet(o.plan, 'active');
    bus.emit('counts', run);
  }
  async function end(label) {
    const o = run.cur;
    bus.emit('step:done', { step: run.step, label: label || (o && o.title) });
    if (A.cfg.runMode === 'step' || ctl.holdAtGate) { ctl.holdAtGate = false; await gate(label || (o && o.title)); }
  }
  function gate(label) {
    return new Promise((resolve, reject) => {
      E.waitingNext = true; humanStart(); bus.emit('stepwait', { on: true, label });
      ctl.next = () => { ctl.next = null; E.waitingNext = false; humanEnd(); bus.emit('stepwait', { on: false }); resolve(); };
      pend.gate = reject;
    });
  }

  /* shared connection logic for tools and the execution flow: authorization, simulated faults, retries, recoverable hold */
  async function connect(key, blk, required, what) {
    const n = nodes[key];
    if (!A.cfg.tools[key]) {
      patch(blk, { status: 'denied', message: `${n.name} is not authorized for Atlas in Connected tools. Blocked by POL-01.` });
      audit('tool.denied', key, `${what}: tool not authorized`);
      if (required) throw new FailErr(`${n.name} is required for this objective but is not authorized. Enable it under Connected tools, then restart.`, { tool: key });
      run.gaps.push(`${n.short} not authorized`);
      return false;
    }
    let attempt = 0;
    for (;;) {
      attempt++;
      const mode = A.cfg.outages[key];
      const fails = mode === 'persistent' || (mode === 'transient' && attempt === 1);
      if (!fails) { if (attempt > 1) patch(blk, { status: 'running', message: `Recovered after ${attempt - 1} retr${attempt === 2 ? 'y' : 'ies'}.` }); return true; }
      fx.node(key, 'error');
      patch(blk, { status: 'retry', message: `${n.short} did not respond (simulated ${mode} fault). Attempt ${attempt} of 3.` });
      audit('tool.error', key, `${what}: attempt ${attempt} failed (simulated ${mode})`);
      if (attempt < 3) { await wait(650 * attempt); fx.node(key, 'active'); continue; }
      if (!required) {
        patch(blk, { status: 'failed', message: `${n.short} unavailable after 3 attempts. Continuing without it; this is recorded as a coverage gap.` });
        run.gaps.push(`${n.short} unavailable`);
        return false;
      }
      patch(blk, { status: 'failed', message: `${n.short} unavailable after 3 attempts.` });
      setState('failed');
      const eb = emitBlock({ id: 'e' + run.step + '-' + attempt, kind: 'error', layer: 'sys', title: `${n.short} is required and unavailable`, message: 'Atlas cannot continue safely without this source. Clear the fault under Connected tools and retry, or restart the run.', recoverable: true });
      humanStart();
      const choice = await new Promise((resolve, reject) => { pend.failure = { resolve }; pend.failureReject = reject; });
      humanEnd();
      patch(eb, { recoverable: false, resolved: choice });
      if (choice !== 'retry') throw new A.AbortErr();
      attempt = 0; fx.node(key, 'active');
      setState('tools');
      patch(blk, { status: 'running', message: 'Retrying…' });
      audit('tool.retry', key, 'Operator retried after failure');
    }
  }

  const ctx = {
    get cfg() { return A.cfg; }, db, calc: A.calc,
    avail: (k) => !!A.cfg.tools[k],
    gap: (t) => run.gaps.push(t),
    fail(msg) { throw new FailErr(msg); },
    get run() { return run; },

    async event({ from, title, detail, quote, payload }) {
      const meta = A.scenarioMeta[E.scenario];
      begin({ phase: 'receiving', layer: 'sys', title, now: title, node: from, stage: 'objective' });
      if (!A.cfg.triggers[meta.trigger]) throw new FailErr(`The trigger “${meta.triggerLabel}” is disabled in Agent Configuration → Triggers. No event was delivered to Atlas.`);
      if (!A.cfg.tools[from]) throw new FailErr(`${nodes[from].name} is not authorized in Connected tools, so the event cannot be received.`);
      if (A.cfg.outages[from] === 'persistent') throw new FailErr(`${nodes[from].name} is unavailable (simulated outage). The event could not be received.`);
      emitBlock({ id: 'b' + run.step, kind: 'event', layer: 'sys', node: from, title, detail, quote });
      run.request = { from, title, detail, quote };
      fx.node(from, 'active'); fx.edge(from, 'atlas', 'sys', true);
      log(from, 'sent', title, payload);
      audit('event.received', from, title, nodes[from].short);
      await fx.packet(from, 'atlas', { layer: 'sys', label: 'event', ms: 1000 });
      fx.node(from, 'used'); fx.edge(from, 'atlas', 'sys', false);
      await wait(350);
      await end(title);
    },

    async interpret({ objective, fields, chips }) {
      begin({ phase: 'planning', layer: 'ai', title: 'Interpreting objective', now: 'Interpreting the request into a goal', node: 'atlas', stage: 'objective' });
      fx.node('atlas', 'active');
      run.objective = objective;
      bus.emit('objective', { text: objective, fields, chips });
      emitBlock({ id: 'b' + run.step, kind: 'objective', layer: 'ai', title: 'Objective interpreted', text: objective, fields });
      log('atlas', 'info', 'Objective interpreted', { objective, fields });
      await wait(1500 + fields.length * 160);
      await end('Objective interpreted');
    },

    async plan(items) {
      begin({ phase: 'planning', layer: 'ai', title: 'Building execution plan', now: 'Building an execution plan', node: 'atlas', stage: 'plan' });
      run.plan = items.map((i) => Object.assign({ status: 'todo', layer: 'ai' }, i));
      run.plan.forEach((p) => { if (p.node && nodes[p.node] && nodes[p.node].layer === 'sys' && !A.cfg.tools[p.node]) { p.status = 'blocked'; p.note = 'not authorized'; } });
      emitBlock({ id: 'b' + run.step, kind: 'plan', layer: 'ai', title: 'Execution plan', items: A.clone(run.plan) });
      bus.emit('plan', run.plan);
      await wait(1300 + items.length * 190);
      await end('Plan ready');
    },

    async tool(key, fn, args, compute, opts) {
      opts = opts || {};
      const n = nodes[key];
      begin({ phase: 'tools', layer: 'ai', title: `Calling ${n.short}`, now: `Calling ${n.short} · ${fn}(${argStr(args)})`, node: key, stage: 'tool', plan: opts.plan });
      const tc = opts.tc || 'TC-' + A.pad(store.next('tc'), 4);
      const blk = emitBlock({ id: 'b' + run.step, kind: 'tool', layer: 'ai', node: key, fn, args, status: 'running', tc, plan: opts.plan });
      fx.node(key, 'active'); fx.edge('atlas', key, 'ai', true);
      const ok = await connect(key, blk, !!opts.required, `${fn}(${argStr(args)})`);
      if (!ok) { fx.node(key, A.cfg.tools[key] ? 'error' : 'idle'); fx.edge('atlas', key, 'ai', false); if (opts.plan) planSet(opts.plan, 'blocked'); await wait(500); await end(); return null; }
      log(key, 'received', `${fn}`, { tc, args });
      await fx.packet('atlas', key, { layer: 'ai', label: fn, ms: 800 });
      await wait(350);
      const res = compute();
      const ids = {};
      const evs = res.evidence.map((e) => {
        const id = e.id || 'E' + (++run.evN); ids[e.key || id] = id; if (e.id) run.evN = Math.max(run.evN, +e.id.slice(1) || 0);
        const it = { id, source: key, ref: e.ref, text: e.text, data: e.data || null, tc };
        run.evidence[id] = it; return it;
      });
      run.toolCalls.push({ id: tc, node: key, fn, args, response: res.raw, summary: res.summary, t: simStamp(), evidence: evs.map((e) => e.id) });
      log(key, 'sent', res.summary, res.raw);
      bus.emit('stage', { stage: 'observation' });
      await fx.packet(key, 'atlas', { layer: 'ai', label: res.count != null ? res.count + ' records' : 'result', ms: 800, back: true });
      patch(blk, { status: 'ok', summary: res.summary, evidence: evs, tcData: { request: { tool: `${key}.${fn}`, arguments: args }, response: res.raw } });
      audit('tool.call', key, `${fn}(${argStr(args)}) → ${res.summary}`);
      await wait(evs.length * 230 + 300);
      fx.node(key, 'used'); fx.edge('atlas', key, 'ai', false);
      await end();
      return { ids, evidence: evs, raw: res.raw, summary: res.summary };
    },

    /* live mode: evidence produced by a deterministic tool call (ids are assigned by the backend) */
    addEvidence(list, tc, source) {
      list.forEach((e) => { run.evidence[e.id] = { id: e.id, source: source || 'policy', ref: e.ref, text: e.text, data: e.data || null, tc }; run.evN = Math.max(run.evN, +e.id.slice(1) || 0); });
    },
    recordTool({ id, node, fn, args, response, summary, evidence }) {
      run.toolCalls.push({ id, node, fn, args, response, summary, t: simStamp(), evidence: evidence.map((e) => e.id) });
      audit('tool.call', node, `${fn}(${argStr(args)}) → ${summary}`, 'Rules engine');
    },

    async calc({ title, formula, head, rows, result, cites, plan, stage }) {
      begin({ phase: 'analyzing', layer: 'det', title, now: `Rules engine · ${title}`, node: 'policy', stage: stage || 'observation', plan });
      fx.node('policy', 'active'); fx.edge('atlas', 'policy', 'det', true);
      log('policy', 'received', title, { formula });
      await fx.packet('atlas', 'policy', { layer: 'det', label: 'compute', ms: 650 });
      emitBlock({ id: 'b' + run.step, kind: 'calc', layer: 'det', node: 'policy', title, formula, head, rows, result, cites });
      await wait(700 + (rows ? rows.length * 150 : 0));
      log('policy', 'sent', result, { head, rows });
      await fx.packet('policy', 'atlas', { layer: 'det', label: 'result', ms: 650, back: true });
      audit('calc', 'policy', `${title}: ${result}`, 'Rules engine');
      fx.node('policy', 'used'); fx.edge('atlas', 'policy', 'det', false);
      await end();
    },

    async validate({ title, checks, plan }) {
      begin({ phase: 'validating', layer: 'det', title, now: `Rules engine · ${title}`, node: 'policy', stage: 'observation', plan });
      fx.node('policy', 'active'); fx.edge('atlas', 'policy', 'det', true);
      await fx.packet('atlas', 'policy', { layer: 'det', label: 'validate', ms: 650 });
      emitBlock({ id: 'b' + run.step, kind: 'validate', layer: 'det', node: 'policy', title, checks });
      log('policy', 'received', title, checks);
      await wait(600 + checks.length * 260);
      await fx.packet('policy', 'atlas', { layer: 'det', label: checks.some((c) => c.ok === false) ? 'blocked' : 'verdict', ms: 600, back: true });
      audit('validate', 'policy', `${title}: ${checks.filter((c) => c.ok === true).length} ok · ${checks.filter((c) => c.ok === 'warn').length} warn · ${checks.filter((c) => c.ok === false).length} blocked`, 'Rules engine');
      fx.node('policy', 'used'); fx.edge('atlas', 'policy', 'det', false);
      await end();
    },

    async reeval({ observed, gap, change, add, plan }) {
      begin({ phase: 'analyzing', layer: 'ai', title: 'Re-evaluating plan', now: 'Re-evaluating the plan against the evidence', node: 'atlas', stage: 'reeval', plan });
      fx.node('atlas', 'active');
      emitBlock({ id: 'b' + run.step, kind: 'reeval', layer: 'ai', title: 'Re-evaluation', observed, gap, change, add });
      if (add && add.length) {
        add.forEach((a) => { const it = Object.assign({ status: 'todo', layer: 'ai', added: true }, a); if (it.node && nodes[it.node].layer === 'sys' && !A.cfg.tools[it.node]) { it.status = 'blocked'; it.note = 'not authorized'; } run.plan.push(it); });
        bus.emit('plan', run.plan);
      }
      log('atlas', 'info', 'Plan revised', { observed, gap, change });
      await wait(1400 + observed.length * 260);
      await end('Plan revised');
    },

    async findings({ facts, hypotheses, recs, plan, dropped: extraDropped }) {
      begin({ phase: 'analyzing', layer: 'ai', title: 'Drawing findings', now: 'Separating facts, hypotheses and recommendations', node: 'atlas', stage: 'observation', plan });
      fx.node('atlas', 'active');
      const dropped = recs.filter((r) => !r.cites || !r.cites.length);
      recs = recs.filter((r) => r.cites && r.cites.length);
      emitBlock({ id: 'b' + run.step, kind: 'findings', layer: 'ai', title: 'Findings', facts, hypotheses, recs, dropped: dropped.length + (extraDropped || 0) });
      if (dropped.length) audit('policy.drop', 'findings', `${dropped.length} recommendation(s) dropped: no evidence cited (POL-06)`, 'Rules engine');
      log('atlas', 'info', 'Findings', { facts, hypotheses, recs });
      await wait(1100 + (facts.length + hypotheses.length + recs.length) * 280);
      await end('Findings drawn');
    },

    async decide({ title, items, plan }) {
      begin({ phase: 'analyzing', layer: 'ai', title: title || 'Proposing actions', now: 'Deciding what to propose and why', node: 'atlas', stage: 'action', plan });
      fx.node('atlas', 'active');
      emitBlock({ id: 'b' + run.step, kind: 'decision', layer: 'ai', title: title || 'Decision rationale', items });
      log('atlas', 'info', 'Decision rationale', items);
      await wait(1200 + items.length * 520);
      await end('Actions proposed');
    },

    /* human gate: waits for a real click. Approval is bound to the exact items shown. */
    async approve({ title, approver, reason, items, table, summary, plan }) {
      begin({ phase: 'approval', layer: 'human', title: 'Requesting approval', now: `Awaiting approval · ${approver.name}`, node: 'human', stage: 'action', plan });
      fx.node('human', 'active'); fx.edge('atlas', 'human', 'human', true);
      const id = 'APR-' + A.pad(store.next('apr'), 4);
      const readonly = A.cfg.writeMode === 'readonly';
      await fx.packet('atlas', 'human', { layer: 'human', label: 'approval', ms: 800 });
      const apr = { id, run: run.id, status: readonly ? 'readonly' : 'pending', approver: approver.name, role: approver.role, items: A.clone(items), reason };
      run.approvals.push(apr);
      audit('approval.requested', id, `${items.length} item(s) · approver ${approver.name} · ${reason}`);
      const blk = emitBlock({ id: 'b' + run.step, kind: 'approval', layer: 'human', node: 'human', title: title || 'Approval requested', approver, reason, items, table, summary, aprId: id, status: apr.status });
      log('human', 'received', 'Approval request ' + id, { items, approver: approver.name });
      bus.emit('approvals', run.approvals);
      if (readonly) {
        audit('approval.blocked', id, 'Write mode is Read-only: proposals recorded, nothing executed');
        fx.node('human', 'idle'); fx.edge('atlas', 'human', 'human', false);
        await wait(900); await end('Read-only: proposals recorded');
        return { decision: 'none', selected: [], comment: '' };
      }
      humanStart();
      const res = await new Promise((resolve, reject) => { pend.approval = { id, resolve, blk }; pend.approvalReject = reject; });
      humanEnd();
      apr.status = res.decision; apr.selected = res.selected; apr.comment = res.comment; apr.decidedAt = simStamp();
      store.addApproval({ id, run: run.id, decision: res.decision, selected: res.selected, approver: approver.name, comment: res.comment, items });
      patch(blk, { status: res.decision, selected: res.selected, comment: res.comment, decidedBy: approver.name });
      audit('approval.' + res.decision, id, `${approver.name}: ${res.selected.length} of ${items.length} approved${res.comment ? ' · “' + res.comment + '”' : ''}`, approver.name);
      log('human', 'sent', 'Decision ' + res.decision, res);
      bus.emit('approvals', run.approvals);
      await fx.packet('human', 'atlas', { layer: 'human', label: res.decision, ms: 700, back: true });
      fx.node('human', 'used'); fx.edge('atlas', 'human', 'human', false);
      await end('Decision recorded');
      return res;
    },

    /* human correction: asks only for the data that is missing */
    async ask({ title, who, question, fields, why, table, plan }) {
      begin({ phase: 'approval', layer: 'human', title: 'Requesting missing data', now: `Awaiting input · ${who}`, node: 'human', stage: 'action', plan });
      fx.node('human', 'active'); fx.edge('atlas', 'human', 'human', true);
      await fx.packet('atlas', 'human', { layer: 'human', label: 'question', ms: 800 });
      const id = 'ASK-' + A.pad(store.next('apr'), 4);
      audit('input.requested', id, question);
      const blk = emitBlock({ id: 'b' + run.step, kind: 'ask', layer: 'human', node: 'human', title, who, question, fields, why, table, status: 'pending' });
      log('human', 'received', question, fields);
      humanStart();
      const res = await new Promise((resolve, reject) => { pend.ask = { resolve, blk }; pend.askReject = reject; });
      humanEnd();
      patch(blk, { status: 'answered', answers: res });
      audit('input.provided', id, JSON.stringify(res), who);
      log('human', 'sent', 'Answer', res);
      await fx.packet('human', 'atlas', { layer: 'human', label: 'answer', ms: 700, back: true });
      fx.node('human', 'used'); fx.edge('atlas', 'human', 'human', false);
      await end('Input received');
      return res;
    },

    /* the only path to a write: an approved, idempotent job list run by the flow */
    async execute({ flow, jobs, plan }) {
      begin({ phase: 'executing', layer: 'det', title: 'Executing approved actions', now: `Power Automate · ${flow}`, node: 'flow', stage: 'action', plan });
      fx.node('flow', 'active'); fx.edge('human', 'flow', 'det', true);
      const blk = emitBlock({ id: 'b' + run.step, kind: 'exec', layer: 'det', node: 'flow', title: 'Executing approved actions', flow, jobs: jobs.map((j) => ({ app: j.app, title: j.title, status: 'queued' })) });
      const okc = await connect('flow', blk, true, flow);
      if (!okc) throw new FailErr('Power Automate is not authorized. Approved actions were NOT executed.');
      log('flow', 'received', flow, jobs.map((j) => j.title));
      await fx.packet('human', 'flow', { layer: 'det', label: 'approved payload', ms: 900 });
      fx.edge('human', 'flow', 'det', false);
      const out = [];
      for (let i = 0; i < jobs.length; i++) {
        const j = jobs[i];
        const dup = j.check ? j.check() : null;
        const upd = (p) => { blk.jobs[i] = Object.assign(blk.jobs[i], p); patch(blk, { jobs: blk.jobs }); };
        upd({ status: 'running' });
        fx.edge('flow', j.app, 'det', true); fx.node(j.app, 'active');
        await fx.packet('flow', j.app, { layer: 'det', label: dup ? 'dup check' : 'create', ms: 800 });
        if (dup) {
          upd({ status: 'skipped', id: dup.id, message: 'Duplicate blocked (POL-04): already exists' });
          audit('write.blocked', j.app, `${j.title}: duplicate of ${dup.id}`, 'Power Automate');
        } else {
          const r = j.run();
          const art = Object.assign({ app: j.app, title: j.title }, r);
          out.push(art); run.artifacts.push(art);
          upd({ status: 'done', id: r.id, message: r.summary || 'Created' });
          const row = audit('write.executed', j.app, `${r.id} · ${j.title}`, 'Power Automate');
          art.audit = row.id;
          log(j.app, 'received', `${r.id} created`, r);
        }
        await wait(350);
        fx.node(j.app, 'used'); fx.edge('flow', j.app, 'det', false);
      }
      fx.node('flow', 'used');
      await end('Executed');
      return out;
    },

    async verify({ title, readback, checks, plan }) {
      begin({ phase: 'validating', layer: 'det', title: title || 'Verifying result', now: 'Verifying the written records', node: 'policy', stage: 'verify', plan });
      fx.node('policy', 'active');
      await Promise.all((readback || []).map((app) => { fx.edge('atlas', app, 'det', true); return fx.packet('atlas', app, { layer: 'det', label: 'read-back', ms: 700 }); }));
      const list = checks();
      emitBlock({ id: 'b' + run.step, kind: 'validate', layer: 'det', node: 'policy', title: title || 'Verification', checks: list, verify: true });
      await Promise.all((readback || []).map((app) => fx.packet(app, 'atlas', { layer: 'det', label: 'match', ms: 700, back: true })));
      (readback || []).forEach((app) => fx.edge('atlas', app, 'det', false));
      await wait(500 + list.length * 240);
      audit('verify', 'policy', list.map((c) => (c.ok === true ? '✓ ' : '✕ ') + c.text).join(' | '), 'Rules engine');
      fx.node('policy', 'used');
      await end();
      return list;
    },

    async remember({ text, tags, plan, external: ext }) {
      if (!A.cfg.memory || !A.cfg.tools.dataverse) { run.memorySkipped = true; return null; }
      begin({ phase: 'executing', layer: 'ai', title: 'Updating memory', now: 'Writing a memory note to Dataverse', node: 'dataverse', stage: 'memory', plan });
      fx.node('dataverse', 'active'); fx.edge('atlas', 'dataverse', 'ai', true);
      const blk = emitBlock({ id: 'b' + run.step, kind: 'memory', layer: 'ai', node: 'dataverse', title: 'Memory updated', text, tags, status: 'running' });
      const ok = await connect('dataverse', blk, false, 'write_memory');
      if (!ok) { fx.edge('atlas', 'dataverse', 'ai', false); await end(); return null; }
      await fx.packet('atlas', 'dataverse', { layer: 'ai', label: 'memory', ms: 800 });
      const id = ext && ext.id ? ext.id : 'MEM-' + A.pad(store.next('mem'), 4);
      if (!ext) store.addMemory({ id, project: 'P-104', tags, created: A.db.today, source: run.id, text });
      patch(blk, { status: 'ok', memId: id });
      log('dataverse', 'received', 'Memory ' + id, { text });
      audit('memory.write', 'atl_agentmemory/' + id, text);
      run.memId = id;
      await wait(700);
      fx.node('dataverse', 'used'); fx.edge('atlas', 'dataverse', 'ai', false);
      await end('Memory saved');
      return id;
    },

    async finish({ headline, summary, artifacts, notes, external }) {
      begin({ phase: 'completed', layer: 'det', title: 'Recording outcome', now: 'Recording the outcome', node: 'dataverse', stage: 'memory' });
      if (run.activePlan) planSet(run.activePlan, 'done');
      run.plan.forEach((p) => { if (p.status === 'todo') { p.status = 'skipped'; } });
      bus.emit('plan', run.plan);
      const recId = 'RUN-REC-' + A.pad(store.next('rrec'), 4);
      const rec = { id: recId, run: run.id, scenario: E.scenario, status: 'Completed', steps: run.step, counts: Object.assign({}, run.counts), headline, finished: simStamp() };
      let recArt = null;
      if (external) {
        /* live run: records, approvals and audit already live in the backend database; show exactly those */
        external.forEach((a) => run.artifacts.push(a));
      } else if (A.cfg.tools.dataverse) {
        store.addRunRec(rec);
        recArt = { app: 'dataverse', kind: 'run', id: recId, title: 'Agent run record', summary: headline, table: 'atl_agentrun', record: rec };
        run.artifacts.push(recArt);
        audit('write.executed', 'dataverse', `${recId} · agent run record`, 'Rules engine');
      } else run.gaps.push('Dataverse not authorized: run record not stored');
      if (!external) run.approvals.forEach((a) => { if (a.status === 'approved' || a.status === 'rejected') run.artifacts.push({ app: 'teams', kind: 'approval', id: a.id, title: 'Approval request and decision', summary: `${a.status} by ${a.approver}`, record: a }); });
      if (!external) run.artifacts.push({ app: 'audit', kind: 'audit', id: run.id, title: 'Audit trail', summary: `${run.audit.length + 1} entries for this run` });
      const all = run.artifacts.slice();
      run.final = { headline, summary, notes };
      emitBlock({ id: 'b' + run.step, kind: 'outcome', layer: 'det', title: 'Final outcome', headline, summary, notes, request: run.request || null, artifacts: all, gaps: run.gaps.slice(), counts: Object.assign({}, run.counts), steps: run.step, audit: run.audit.length + 1 });
      audit('run.completed', run.id, headline);
      setState('completed');
      bus.emit('outcome', { artifacts: all });
      if (!external) store.saveRun({ id: run.id, scenario: E.scenario, status: 'Completed', steps: run.step, counts: run.counts, artifacts: all.map((a) => ({ app: a.app, id: a.id })), headline });
    }
  };
  E.ctx = ctx;

  /* ---------- lifecycle & controls ---------- */
  function rejectAll() {
    clock.abortAll();
    ['gate', 'approvalReject', 'askReject', 'failureReject'].forEach((k) => { const f = pend[k]; if (f) { try { f(new A.AbortErr()); } catch (e) { /* ignore */ } } });
    Object.keys(pend).forEach((k) => { pend[k] = null; });
    ctl.next = null; ctl.holdAtGate = false; E.waitingNext = false; humanSince = null;
  }
  E.reset = function (scenario) {
    rejectAll(); E.running = false; run = null; E.run = null;
    if (scenario) { E.scenario = scenario; A.cfg.scenario = scenario; A.saveCfg(); }
    clock.paused = false; bus.emit('ctl', { paused: false });
    setState('waiting');
    bus.emit('run:reset', { scenario: E.scenario });
  };
  E.start = async function () {
    if (E.running) return;
    const sc = A.cfg.mode === 'live' ? A.scenarios.live : A.scenarios[E.scenario];
    clock.paused = false; bus.emit('ctl', { paused: false });
    const meta = A.scenarioMeta[E.scenario];
    const seq = store.next('run');
    run = E.run = { id: 'RUN-20261218-' + A.pad(seq, 4), scenario: E.scenario, t0: clock.vt, humanWait: 0, step: 0, counts: { ai: 0, det: 0, human: 0, sys: 0 }, evidence: {}, evN: 0, toolCalls: [], nodeLog: {}, blocks: [], approvals: [], artifacts: [], audit: [], plan: [], gaps: [], cur: null };
    E.running = true;
    bus.emit('run:start', { run, meta });
    audit('run.started', run.id, `${meta.title} · mode ${A.cfg.mode} · limits ${A.cfg.maxSteps} steps / ${A.cfg.maxSeconds}s`, 'Rules engine');
    const myRun = run;
    try { await sc.program(ctx); }
    catch (e) {
      if (e instanceof A.AbortErr || run !== myRun) { return; }
      const msg = e instanceof FailErr ? e.message : 'Unexpected error: ' + (e && e.message);
      if (!(e instanceof FailErr)) console.error(e);
      setState('failed');
      run.final = { failed: true, message: msg };
      emitBlock({ id: 'x' + run.step, kind: 'error', layer: 'sys', title: e && e.limit ? 'Run stopped by limit' : 'Run failed', message: msg, final: true, noActions: run.artifacts.length === 0 });
      audit('run.failed', run.id, msg, 'Rules engine');
      store.saveRun({ id: run.id, scenario: E.scenario, status: 'Failed', steps: run.step, counts: run.counts, artifacts: run.artifacts.map((a) => ({ app: a.app, id: a.id })), headline: msg });
      bus.emit('outcome', { artifacts: run.artifacts, failed: true });
    } finally { if (run === myRun) { E.running = false; humanSince = null; bus.emit('run:end', { run }); } }
  };
  E.pause = () => { if (!E.running) return; clock.paused = true; bus.emit('ctl', { paused: true }); };
  E.resume = () => { clock.paused = false; bus.emit('ctl', { paused: false }); };
  E.next = () => {
    if (ctl.next) { ctl.next(); return; }
    if (E.running && clock.paused) { ctl.holdAtGate = true; E.resume(); }
  };
  E.restart = () => { const sc = E.scenario; E.reset(sc); setTimeout(() => E.start(), 60); };
  E.setSpeed = (x) => { clock.speed = x; A.cfg.speed = x; A.saveCfg(); };
  E.resolveApproval = (id, res) => { const p = pend.approval; if (p && p.id === id) { pend.approval = null; p.resolve(res); } };
  E.resolveAsk = (res) => { const p = pend.ask; if (p) { pend.ask = null; p.resolve(res); } };
  E.resolveFailure = (choice) => { const p = pend.failure; if (p) { pend.failure = null; p.resolve(choice); } };
  E.pendingApproval = () => !!pend.approval;
  E.FailErr = FailErr;
})(window.Atlas = window.Atlas || {});
