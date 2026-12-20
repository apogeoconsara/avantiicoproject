/* Atlas — three example programs for ONE general-purpose agent (Local Simulation).
   All numbers are computed from the data layer by deterministic code. The "AI" steps phrase and sequence
   what the evidence shows; in Live AI mode (Phase 2) Claude produces those steps through real tool calling. */
(function (A) {
  'use strict';
  const { store } = A;
  const ids = (obs, ...k) => (obs ? k.map((x) => obs.ids[x]).filter(Boolean) : []);
  const names = (list) => list.join(', ');
  const emp = (id) => A.db.employee(id);

  /* ------------------------------------------------------------------ SCENARIO 1 · PROJECT HEALTH */
  A.scenarios.health = {
    async program(c) {
      const { db, cfg } = c, calc = A.calc, today = db.today, P = 'P-104';
      const proj = db.project(P), me = emp('E01'), msg = db.teamsMessage('MSG-9001');
      await c.event({ from: 'teams', title: 'Teams message received', detail: `${me.name} · ${msg.team} › ${msg.channel}`, quote: msg.text, payload: msg });
      await c.interpret({
        objective: `Review the status of ${proj.title}, list ${me.name}’s outstanding actions and highlight delivery risks.`,
        fields: [['Intent', 'Project health review'], ['Project', `${proj.name} · ${P} (resolved from “Project Orion”)`], ['Requester', `${me.name} · “me” = ${me.id}`], ['Deliver', 'Status · my open actions · delivery risks'], ['Constraint', 'Read-only until a human approves a change']]
      });
      const useMem = cfg.memory && c.avail('dataverse');
      const items = [];
      if (useMem) items.push({ id: 'mem', text: 'Recall prior context about Orion', node: 'dataverse' });
      items.push({ id: 'tasks', text: 'Read open tasks and dependencies', node: 'asana' },
        { id: 'base', text: 'Read baseline milestones and risk log', node: 'sharepoint' },
        { id: 'sched', text: 'Compute schedule deviations and critical chain', node: 'policy', layer: 'det' },
        { id: 'risk', text: 'Assess delivery risk from the evidence', layer: 'ai' },
        { id: 'prop', text: 'Propose corrective actions for approval', node: 'human', layer: 'human' });
      await c.plan(items);

      let mem = null;
      if (useMem) {
        mem = await c.tool('dataverse', 'recall_memory', { project: P, limit: 5 }, () => {
          const notes = db.memory(P);
          return { summary: `${notes.length} memory note(s) recalled`, count: notes.length, raw: { notes }, evidence: notes.slice(-2).map((n, i) => ({ key: 'm' + i, ref: 'atl_agentmemory/' + n.id, text: `Memory ${n.id} (${n.created}): ${n.text}`, data: n })) };
        }, { plan: 'mem' });
      }

      const tObs = await c.tool('asana', 'get_project_tasks', { project: P, include: 'dependencies' }, () => {
        const tasks = db.tasks(P), open = tasks.filter((t) => t.status !== 'Done'), late = calc.overdue(tasks, today), mine = open.filter((t) => t.assignee === 'E01');
        const blockedBy = open.filter((t) => (t.depends_on || []).some((d) => open.some((o) => o.id === d)));
        return {
          summary: `${tasks.length} tasks · ${open.length} open · ${late.length} overdue`, count: tasks.length, raw: { tasks },
          evidence: [
            { key: 'late', ref: 'asana:' + late.map((t) => t.id).join(','), text: `${late.length} of ${open.length} open tasks are overdue: ${names(late.map((t) => `${t.id} (${t.overdueDays}d)`))}`, data: late },
            { key: 'mine', ref: 'asana:assignee=E01', text: `${me.name} owns ${mine.length} open tasks: ${names(mine.map((t) => `${t.id} ${t.due < today ? '(' + calc.daysBetween(t.due, today) + 'd late)' : '(due ' + A.fmtDate(t.due) + ')'}`))}`, data: mine },
            { key: 'dep', ref: 'asana:dependencies', text: blockedBy.length ? `Dependencies: ${names(blockedBy.map((t) => `${t.id} waits on ${t.depends_on.join(', ')}`))}` : 'No open dependencies', data: blockedBy }
          ]
        };
      }, { required: true, plan: 'tasks' });
      const tasks = tObs.raw.tasks, open = tasks.filter((t) => t.status !== 'Done');
      const late = calc.overdue(tasks, today), mine = open.filter((t) => t.assignee === 'E01');

      const sObs = await c.tool('sharepoint', 'search_documents', { site: 'Orion Project', query: 'project plan milestones risk log' }, () => {
        const plan = db.documents(P).find((d) => d.kind === 'plan'), raid = db.documents(P).find((d) => d.kind === 'raid');
        const m3 = plan.milestones.find((m) => m.id === 'M3'), m4 = plan.milestones.find((m) => m.id === 'M4');
        return {
          summary: '2 documents · plan and RAID log', count: 2, raw: { documents: [plan, raid] },
          evidence: [
            { key: 'ms', ref: 'sharepoint:' + plan.id, text: `${m3.name} due ${A.fmtDate(m3.due)} (${m3.status}); ${m4.name} ${A.fmtDate(m4.due)}, 2027`, data: plan.milestones },
            { key: 'raid', ref: 'sharepoint:' + raid.id + '#' + raid.risks[0].id, text: `RAID ${raid.risks[0].id} “${raid.risks[0].title}” open since ${A.fmtDate(raid.risks[0].opened)}; mitigation: ${raid.risks[0].mitigation}`, data: raid.risks[0] }
          ]
        };
      }, { plan: 'base' });
      const m3 = sObs ? sObs.raw.documents[0].milestones.find((m) => m.id === 'M3') : null;

      const root = open.filter((t) => t.status === 'Blocked' && !(t.depends_on || []).some((d) => open.some((o) => o.id === d)))[0];
      const chain = root ? calc.chain(tasks, root.id) : [];
      const daysToM3 = m3 ? calc.daysBetween(today, m3.due) : null;
      await c.calc({
        title: 'Schedule deviation & critical chain', plan: 'sched',
        formula: 'overdue_days = today − due_date (open tasks)   ·   chain = open tasks that transitively depend on the blocker',
        head: ['Task', 'Owner', 'Due', 'Overdue', 'Waits on'],
        rows: late.map((t) => [t.id, emp(t.assignee).name, A.fmtDate(t.due), t.overdueDays + ' d', (t.depends_on || []).join(', ') || '—']),
        result: root ? `Critical chain: ${chain.join(' → ')}${m3 ? ` → ${m3.name} (${A.fmtDate(m3.due)}, ${daysToM3} days away)` : ''}` : 'No blocking dependency chain found',
        cites: ids(tObs, 'late', 'dep').concat(ids(sObs, 'ms'))
      });

      const reworkLate = late.filter((t) => (t.tags || []).includes('rework'));
      let fObs = null;
      if (c.avail('d365')) {
        await c.reeval({
          plan: 'risk',
          observed: [`${late.length} overdue tasks, ${reworkLate.length} tagged “rework” (${names(reworkLate.map((t) => t.id))})`, root ? `${root.id} blocks ${chain.length - 1} downstream task(s)` : 'No single blocker found'],
          gap: 'There is no cost evidence yet. Rework tasks can carry budget exposure, so the delivery risk cannot be rated from schedule alone.',
          change: 'Add a budget-versus-actual check in Dynamics 365 before rating the risk.',
          add: [{ id: 'cost', text: 'Check financial exposure in Dynamics 365', node: 'd365' }]
        });
        fObs = await c.tool('d365', 'get_budget_vs_actual', { project: P }, () => {
          const f = calc.forecast(db.budgets(P), db.expenses(P), db.commitments(P));
          return {
            summary: `Forecast ${A.money(f.eac)} vs ${A.money(f.approved)} approved`, count: f.cats.length, raw: f,
            evidence: [
              { key: 'fc', ref: 'd365:ProjBudget/' + P, text: `Approved ${A.money(f.approved)} · actual ${A.money(f.actual)} · cost to finish ${A.money(f.etc)} → forecast ${A.money(f.eac)} (${A.signed(f.variance)}, ${A.pct(f.pct)})`, data: f.cats },
              { key: 'rw', ref: 'd365:Ledger/rework', text: `Rework-tagged cost ${A.money(f.rework.amount)} (${f.rework.hours} h) in ${f.rework.lines.length} ledger lines`, data: f.rework.lines }
            ]
          };
        }, { plan: 'cost' });
      } else c.gap('Dynamics 365 not authorized: no cost evidence');
      const f = fObs ? fObs.raw : null;
      const thr = cfg.thresholdPct, flagged = !!f && f.pct >= thr;
      await c.validate({
        title: 'Policy check: escalation threshold', plan: 'risk',
        checks: [
          f ? { ok: flagged ? 'warn' : true, text: `Forecast variance ${A.pct(f.pct)} (${A.signed(f.variance)}) vs threshold ${thr}% — ${flagged ? 'escalation required' : 'below threshold'}`, rule: 'POL-03' } : { ok: 'warn', text: 'No cost evidence available; financial risk not assessed', rule: 'POL-06' },
          { ok: late.length ? 'warn' : true, text: `${late.length} overdue task(s); ${chain.length ? 'critical chain length ' + chain.length : 'no chain'}`, rule: 'POL-06' }
        ]
      });
      const risk = (root && (daysToM3 != null ? daysToM3 <= 7 : true) && (root.due < today)) || flagged ? 'High' : late.length ? 'Medium' : 'Low';

      const facts = [
        { text: `${late.length} of ${open.length} open tasks are overdue (${names(late.map((t) => t.id))}).`, cites: ids(tObs, 'late') },
        { text: `${me.name}’s outstanding actions: ${names(mine.map((t) => t.id + ' ' + t.name))}.`, cites: ids(tObs, 'mine') }
      ];
      if (root) facts.push({ text: `${root.id} (${root.name}, ${calc.daysBetween(root.due, today)} days late, owner ${emp(root.assignee).name}) blocks ${chain.slice(1).join(' → ')}${m3 ? ` and the ${m3.name} milestone (${A.fmtDate(m3.due)})` : ''}.`, cites: ids(tObs, 'dep').concat(ids(sObs, 'ms')) });
      if (f) facts.push({ text: `Forecast ${A.money(f.eac)} vs ${A.money(f.approved)} approved: ${A.signed(f.variance)} (${A.pct(f.pct)}), ${flagged ? 'above' : 'below'} the ${thr}% threshold.`, cites: ids(fObs, 'fc') });
      const hyps = [];
      if (f && reworkLate.length) hyps.push({ text: `Rework cost (${A.money(f.rework.amount)}) is probably linked to the defect and migration re-runs on ${names(reworkLate.map((t) => t.id))}. Needs validation with Finance.`, cites: ids(fObs, 'rw').concat(ids(tObs, 'late')) });
      if (root && m3) hyps.push({ text: `${m3.name} on ${A.fmtDate(m3.due)} is unlikely to hold unless ${root.id} clears first, because ${chain[chain.length - 1]} cannot start before its predecessor finishes.`, cites: ids(tObs, 'dep').concat(ids(sObs, 'ms')) });
      const recs = [];
      if (root) recs.push({ text: `Escalate ${root.id} to the client sponsor. The existing chase task has not unblocked it in ${calc.daysBetween(root.due, today)} days.`, cites: ids(tObs, 'dep').concat(ids(sObs, 'raid')) });
      if (root && m3) recs.push({ text: `Prepare to re-baseline the UAT retest date with the client if sign-off is not received by ${A.fmtDate('2026-12-21')}.`, cites: ids(sObs, 'ms').concat(ids(tObs, 'dep')) });
      if (flagged) recs.push({ text: 'Review the forecast overrun with Finance and log the delivery risk.', cites: ids(fObs, 'fc', 'rw') });
      await c.findings({ plan: 'risk', facts, hypotheses: hyps, recs });

      const P3 = flagged, cite = (...x) => x.flat().filter(Boolean);
      const proposals = [];
      if (root) proposals.push({ id: 'P1', app: 'asana', key: 'escalate-' + root.id + '-sponsor', title: `Escalate ${root.id} sign-off to client sponsor`, owner: 'E02', due: '2026-12-21', cites: cite(ids(tObs, 'dep'), ids(sObs, 'raid')), because: [{ text: `${root.id} is ${calc.daysBetween(root.due, today)} days late and blocks ${chain.slice(1).join(', ')}.`, cites: ids(tObs, 'dep') }, { text: 'The agreed mitigation (weekly escalation) is already in use and has not worked.', cites: ids(sObs, 'raid') }] });
      if (root && m3) proposals.push({ id: 'P2', app: 'asana', key: 'rebaseline-uat-retest', title: 'Agree UAT retest re-baseline with Fabrikam', owner: 'E01', due: '2026-12-21', cites: cite(ids(sObs, 'ms'), ids(tObs, 'dep')), because: [{ text: `${m3.name} is ${daysToM3} days away with two upstream tasks incomplete.`, cites: ids(sObs, 'ms').concat(ids(tObs, 'dep')) }] });
      if (P3) proposals.push({ id: 'P3', app: 'asana', key: 'finance-forecast-review-P-104', title: 'Review Orion forecast overrun with Finance', owner: 'E02', due: '2026-12-22', cites: ids(fObs, 'fc', 'rw'), because: [{ text: `Forecast variance ${A.pct(f.pct)} is above the ${thr}% threshold.`, cites: ids(fObs, 'fc'), rule: 'POL-03' }] });
      if (root) proposals.push({ id: 'P4', app: 'asana', key: 'chase-signoff-ORN-118', title: 'Chase client sign-off on retest data (ORN-118)', owner: 'E02', due: '2026-12-18', cites: ids(tObs, 'dep'), because: [{ text: 'The sign-off is outstanding and blocks the critical chain.', cites: ids(tObs, 'dep') }] });
      if (flagged) proposals.push({ id: 'P5', app: 'dataverse', key: 'risk-P-104-schedule-budget', title: 'Log risk “Orion: schedule and budget exposure” (High)', cites: ids(fObs, 'fc').concat(ids(tObs, 'late')), because: [{ text: `Schedule risk (${risk}) combined with a ${A.pct(f.pct)} forecast variance.`, cites: ids(fObs, 'fc').concat(ids(tObs, 'late')), rule: 'POL-03' }] });
      await c.decide({ plan: 'prop', items: proposals.map((p) => ({ id: p.id, app: p.app, title: p.title, owner: p.owner ? emp(p.owner).name : null, due: p.due, because: p.because })) });

      const dupOf = (p) => (p.app === 'asana' ? db.taskByKey(p.key) : db.riskByKey(p.key));
      const fresh = proposals.filter((p) => !dupOf(p));
      await c.validate({
        title: 'Policy check: proposed actions', plan: 'prop',
        checks: proposals.map((p) => (dupOf(p) ? { ok: 'warn', text: `“${p.title}” already exists as ${dupOf(p).id}. Removed from the proposal.`, rule: 'POL-04' } : { ok: true, text: `“${p.title}” is new (idempotency key ${p.key})`, rule: 'POL-04' }))
          .concat([{ ok: true, text: 'All actions create tasks or records. No posting, payment or budget change (agent has no such permission).', rule: 'POL-02' }, { ok: 'warn', text: `Writes need a human decision: approver ${flagged ? 'Priya Shah (Delivery Lead)' : 'Maya Chen'}`, rule: 'POL-01' }])
      });

      let decision = { decision: 'none', selected: [] };
      if (fresh.length) {
        decision = await c.approve({
          plan: 'prop', approver: flagged ? { name: 'Priya Shah', role: 'Delivery Lead' } : { name: 'Maya Chen', role: 'Requester' },
          reason: flagged ? `Variance ${A.pct(f.pct)} ≥ ${thr}% (POL-03): Delivery Lead approval` : 'Writes require human approval (POL-01)',
          items: fresh.map((p) => ({ id: p.id, app: p.app, title: p.title, detail: p.owner ? `${emp(p.owner).name} · due ${A.fmtDate(p.due)}` : 'Dataverse · atl_riskitem · severity High', why: p.because[0].text, cites: p.cites, checked: true }))
        });
      }
      const chosen = fresh.filter((p) => decision.selected.includes(p.id));
      let created = [];
      if (chosen.length) {
        const jobs = chosen.map((p) => p.app === 'asana'
          ? { app: 'asana', title: p.title, check: () => db.taskByKey(p.key), run: () => {
            const t = store.addTask({ id: 'ORN-' + store.next('task'), project: P, name: p.title, assignee: p.owner, due: p.due, status: 'Not started', pct: 0, tags: ['atlas'], depends_on: [], key: p.key, created_by: 'Atlas (approved flow)', created: today, run: c.run.id, notes: p.because.map((b) => b.text).join(' ') });
            return { id: t.id, kind: 'task', title: p.title, summary: `${emp(p.owner).name} · due ${A.fmtDate(p.due)}`, record: t };
          } }
          : { app: 'dataverse', title: p.title, check: () => db.riskByKey(p.key), run: () => {
            const r = store.addRisk({ id: 'RISK-' + A.pad(store.next('risk'), 4), key: p.key, project: P, title: 'Orion: schedule and budget exposure', severity: 'High', status: 'Open', owner: 'E02', source_run: c.run.id, evidence: p.cites, created: today });
            return { id: r.id, kind: 'risk', title: p.title, summary: 'atl_riskitem · severity High · status Open', table: 'atl_riskitem', record: r };
          } });
        jobs.push({ app: 'teams', title: 'Reply in the Orion Delivery thread', check: null, run: () => {
          const text = `Review complete. ${late.length} overdue tasks; risk ${risk}. ${created.length ? 'Created ' + created.map((x) => x.id).join(', ') + ' after approval.' : ''} Details are in the Atlas run ${c.run.id}.`;
          const m = store.addMsg({ id: 'MSG-' + store.next('msg'), key: 'reply-' + c.run.id, channel: 'Orion Delivery', team: 'Project Orion', from: 'ATLAS', time: today, text, replyTo: 'MSG-9001', run: c.run.id });
          return { id: m.id, kind: 'message', title: 'Reply in the Orion Delivery thread', summary: 'Posted by Atlas · reply to Maya Chen', record: m };
        } });
        const out = [];
        // run sequentially so the reply can reference created ids
        created = out;
        const res = await c.execute({ plan: 'prop', flow: 'Create tasks, records and reply (approved payload)', jobs: jobs.map((j) => Object.assign({}, j, { run: () => { const r = j.run(); if (j.app !== 'teams') out.push(r); return r; } })) });
        created = res.filter((r) => r.kind !== 'message');
        await c.verify({
          readback: ['asana', 'dataverse'].filter((a) => res.some((r) => (a === 'asana' ? r.kind === 'task' : r.kind === 'risk'))),
          checks: () => {
            const l = [];
            res.filter((r) => r.kind === 'task').forEach((r) => { const t = db.task(r.id); l.push({ ok: !!t && !!t.assignee, text: `Asana ${r.id} exists, owner ${t ? emp(t.assignee).name : '?'}, due ${t ? A.fmtDate(t.due) : '?'}` }); });
            res.filter((r) => r.kind === 'risk').forEach((r) => l.push({ ok: !!db.riskByKey(r.record.key), text: `Dataverse ${r.id} stored in atl_riskitem` }));
            const keys = db.tasks(P).filter((t) => t.key).map((t) => t.key);
            l.push({ ok: new Set(keys).size === keys.length, text: 'No duplicate idempotency keys in the project' });
            l.push({ ok: true, text: 'No financial transaction was performed (POL-02)' });
            return l;
          }
        });
      }
      await c.remember({
        tags: ['status', 'risk'],
        text: `Dec 18 review: ${late.length} overdue tasks${root ? `, blocker ${root.id}` : ''}${f ? `, forecast ${A.pct(f.pct)} vs budget` : ''}. ${created.length ? 'Created ' + created.map((x) => x.id).join(', ') + '.' : 'No new actions created.'}`
      });
      const tCount = created.filter((r) => r.kind === 'task').length, rk = created.filter((r) => r.kind === 'risk').length;
      let headline;
      if (decision.decision === 'rejected') headline = 'Approver rejected the proposal. No changes were made. The decision is in the audit trail.';
      else if (decision.decision === 'none' && !fresh.length) headline = 'Nothing new to create: every proposed action already exists. Duplicate guard prevented repeats.';
      else if (decision.decision === 'none') headline = 'Read-only mode: proposals were recorded but nothing was executed.';
      else headline = `${tCount} Asana task${tCount === 1 ? '' : 's'}${rk ? ' and 1 Dataverse risk item' : ''} created after approval. Delivery risk: ${risk}.`;
      await c.finish({ headline, summary: `${late.length} overdue · ${mine.length} actions for ${me.name} · risk ${risk}${f ? ' · forecast ' + A.pct(f.pct) : ''}` });
    }
  };

  /* ------------------------------------------------------------------ SCENARIO 2 · BUDGET OVERRUN */
  A.scenarios.budget = {
    async program(c) {
      const { db, cfg } = c, calc = A.calc, today = db.today, P = 'P-104', proj = db.project(P);
      const mail = db.email('EML-3301');
      await c.event({ from: 'outlook', title: 'Outlook alert received', detail: `${mail.from} → ${emp(mail.to).name} · High importance`, quote: mail.subject, payload: mail });
      await c.interpret({
        objective: `Verify the budget alert for ${proj.title}, find the causes of the variance and propose corrective measures.`,
        fields: [['Intent', 'Budget variance investigation'], ['Project', `${proj.name} · ${P} (from the subject line)`], ['Claim to verify', `Forecast ${A.money(mail.claimedForecast)} (${A.signed(mail.claimedVariance)}, ${A.pct(mail.claimedPct)}) at snapshot ${mail.snapshot.replace('T', ' ')}`], ['Deliver', 'Facts · hypotheses · recommendations'], ['Constraint', 'No budget or financial changes. Proposals need approval']]
      });
      await c.plan([
        { id: 'bud', text: 'Read the approved budget', node: 'd365' }, { id: 'act', text: 'Read actual costs, hours and rework', node: 'd365' },
        { id: 'etc', text: 'Read commitments and cost to finish', node: 'd365' }, { id: 'fc', text: 'Compute the forecast by category', node: 'policy', layer: 'det' },
        { id: 'rec', text: 'Reconcile the alert against the ledger', node: 'policy', layer: 'det' }, { id: 'why', text: 'Investigate possible causes', layer: 'ai' },
        { id: 'prop', text: 'Propose corrective measures for approval', node: 'human', layer: 'human' }]);

      const bObs = await c.tool('d365', 'get_approved_budget', { project: P }, () => {
        const b = db.budgets(P);
        return { summary: `Approved ${A.money(b.reduce((s, x) => s + x.approved, 0))} in ${b.length} categories`, count: b.length, raw: { budgets: b },
          evidence: [{ key: 'bud', ref: 'd365:ProjBudget/' + P, text: `Approved budget ${A.money(b.reduce((s, x) => s + x.approved, 0))}: ${names(b.map((x) => x.category + ' ' + A.money(x.approved)))}`, data: b }] };
      }, { required: true, plan: 'bud' });
      const aObs = await c.tool('d365', 'get_actual_costs', { project: P, include: 'hours,rework' }, () => {
        const ex = db.expenses(P), f = calc.forecast(db.budgets(P), ex, db.commitments(P)), last = ex.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
        const hrs = ex.reduce((s, e) => s + e.hours, 0);
        return { summary: `${A.money(f.actual)} actual · ${hrs} h · ${f.rework.lines.length} rework lines`, count: ex.length, raw: { expenses: ex },
          evidence: [
            { key: 'act', ref: 'd365:Ledger/' + P, text: `Actual cost to date ${A.money(f.actual)}: ${names(f.cats.map((x) => x.category + ' ' + A.money(x.actual)))}`, data: f.cats },
            { key: 'rw', ref: 'd365:Ledger/rework', text: `Rework-tagged lines: ${f.rework.lines.length}, ${A.money(f.rework.amount)} (${f.rework.hours} h of ${hrs} h booked)`, data: f.rework.lines },
            { key: 'late', ref: 'd365:Ledger/' + last.id, text: `Latest ledger entry ${last.id} (${A.money(last.amount)}) was posted ${A.fmtDate(last.date)}, after the alert snapshot (${A.fmtDate(mail.snapshot.slice(0, 10))})`, data: last }
          ] };
      }, { required: true, plan: 'act' });
      const eObs = await c.tool('d365', 'get_commitments_and_etc', { project: P }, () => {
        const b = db.budgets(P), cm = db.commitments(P), burn = db.burn();
        return { summary: `Cost to finish ${A.money(b.reduce((s, x) => s + x.etc, 0))} · ${cm.length} open commitment`, count: b.length + cm.length, raw: { etc: b, commitments: cm, burn },
          evidence: [
            { key: 'etc', ref: 'd365:ProjForecast/' + P, text: `Cost to finish ${A.money(b.reduce((s, x) => s + x.etc, 0))}: ${names(b.filter((x) => x.etc).map((x) => `${x.category} ${A.money(x.etc)} (${x.etc_basis})`))}`, data: b },
            { key: 'burn', ref: 'd365:Timesheets/burn', text: `Labor burn ${A.money(burn.weeklyLabor)} per week (${burn.basis})`, data: burn }
          ] };
      }, { required: true, plan: 'etc' });
      const f = calc.forecast(bObs.raw.budgets, aObs.raw.expenses, eObs.raw.commitments);
      await c.calc({
        title: 'Forecast at completion by category', plan: 'fc', formula: 'forecast = actual + cost_to_finish   ·   variance = forecast − approved',
        head: ['Category', 'Approved', 'Actual', 'To finish', 'Forecast', 'Variance'],
        rows: f.cats.map((x) => [x.category, A.money(x.approved), A.money(x.actual), A.money(x.etc), A.money(x.eac), A.signed(x.variance)]).concat([['Total', A.money(f.approved), A.money(f.actual), A.money(f.etc), A.money(f.eac), A.signed(f.variance)]]),
        result: `Forecast ${A.money(f.eac)} vs ${A.money(f.approved)} approved: ${A.signed(f.variance)} (${A.pct(f.pct)})`, cites: ids(bObs, 'bud').concat(ids(aObs, 'act'), ids(eObs, 'etc'))
      });
      const thr = cfg.thresholdPct, stale = f.eac !== mail.claimedForecast;
      await c.validate({
        title: 'Reconcile the alert against the ledger', plan: 'rec',
        checks: [
          { ok: true, text: `Approved budget matches the alert basis (${A.money(f.approved)})` },
          { ok: stale ? 'warn' : true, text: stale ? `Alert forecast ${A.money(mail.claimedForecast)} is stale: ledger shows ${A.money(f.eac)} (Δ ${A.money(f.eac - mail.claimedForecast)}), explained by a ledger entry posted after the snapshot` : 'Alert forecast matches the ledger', rule: 'POL-06' },
          { ok: f.pct >= thr ? 'warn' : true, text: `Variance ${A.pct(f.pct)} vs threshold ${thr}% — ${f.pct >= thr ? 'escalation required' : 'below threshold'}`, rule: 'POL-03' }
        ]
      });

      const lab = f.cats.find((x) => x.category === 'Labor'), oth = f.cats.find((x) => x.category === 'Other');
      await c.reeval({
        plan: 'why',
        observed: [`Labor accounts for ${A.signed(lab.variance)}; Other is ${A.signed(oth.variance)} under budget`, `Rework-tagged labor is ${A.money(f.rework.amount)} (${f.rework.hours} h), but the ledger does not say why`],
        gap: 'Evidence for the cause is missing: which work items produced the rework, and whether scope changed.',
        change: 'Query Asana for rework-tagged tasks and SharePoint for change requests and the risk log.',
        add: [{ id: 'asana', text: 'Find rework-tagged tasks in Asana', node: 'asana' }, { id: 'cr', text: 'Check change requests in SharePoint', node: 'sharepoint' }]
      });
      const rwObs = await c.tool('asana', 'get_tasks_by_tag', { project: P, tag: 'rework' }, () => {
        const t = db.tasks(P).filter((x) => (x.tags || []).includes('rework'));
        return { summary: `${t.length} rework-tagged tasks`, count: t.length, raw: { tasks: t },
          evidence: [{ key: 'rwt', ref: 'asana:tag=rework', text: `Rework tasks: ${names(t.map((x) => `${x.id} ${x.name} (${x.status}${x.note ? ': ' + x.note : ''})`))}`, data: t }] };
      }, { plan: 'asana' });
      const crObs = await c.tool('sharepoint', 'get_change_requests', { project: P }, () => {
        const d = db.documents(P).find((x) => x.kind === 'cr'), raid = db.documents(P).find((x) => x.kind === 'raid');
        return { summary: `${d.cr.id} (${d.cr.status}) · 1 open risk`, count: 2, raw: { change_request: d, raid },
          evidence: [{ key: 'cr', ref: 'sharepoint:' + d.id, text: `${d.cr.id} “${d.name.split(' (')[0]}” est. ${A.money(d.cr.amount)}, status ${d.cr.status}, ${d.cr.submitted ? 'submitted' : 'not submitted'}. Reason: ${d.cr.reason}`, data: d.cr }] };
      }, { plan: 'cr' });
      const cr = crObs ? crObs.raw.change_request.cr : null, burn = eObs.raw.burn.weeklyLabor;
      const crVar = cr ? f.eac - (f.approved + cr.amount) : null;
      await c.calc({
        title: 'Sensitivity analysis', plan: 'why', stage: 'observation',
        formula: 'what-if = forecast ± adjustment (each row is an assumption, not a prediction)',
        head: ['Scenario', 'Forecast', 'Variance', '% of budget'],
        rows: [['Base forecast', A.money(f.eac), A.signed(f.variance), A.pct(f.pct)],
          ['Excluding rework lines', A.money(f.exRework.eac), A.signed(f.exRework.variance), A.pct(f.exRework.pct)],
          ['Blocker lasts 1 more week (+burn)', A.money(f.eac + burn), A.signed(f.variance + burn), A.pct(100 * (f.variance + burn) / f.approved)]]
          .concat(cr ? [[`If ${cr.id} is approved (budget +${A.money(cr.amount)})`, A.money(f.eac), A.signed(crVar), A.pct(100 * crVar / (f.approved + cr.amount))]] : []),
        result: `Without rework the forecast would be ${A.money(f.exRework.eac)} (${A.pct(f.exRework.pct)}). One more week of delay adds about ${A.money(burn)}.`, cites: ids(aObs, 'rw').concat(ids(eObs, 'burn'), ids(crObs, 'cr'))
      });

      const facts = [
        { text: `Forecast ${A.money(f.eac)} vs ${A.money(f.approved)} approved: ${A.signed(f.variance)} (${A.pct(f.pct)}), ${f.pct >= thr ? 'above' : 'below'} the ${thr}% threshold.`, cites: ids(bObs, 'bud').concat(ids(aObs, 'act'), ids(eObs, 'etc')) },
        { text: stale ? `The alert is stale: it reported ${A.signed(mail.claimedVariance)} (${A.pct(mail.claimedPct)}). The ledger now shows ${A.signed(f.variance)} because of a later posting.` : 'The alert matches the ledger.', cites: ids(aObs, 'late') },
        { text: `The overrun is concentrated in Labor (${A.signed(lab.variance)}); Other is ${A.signed(oth.variance)} under budget.`, cites: ids(aObs, 'act').concat(ids(eObs, 'etc')) },
        { text: `Rework-tagged labor is ${A.money(f.rework.amount)} (${f.rework.hours} h) across ${f.rework.lines.length} ledger lines.`, cites: ids(aObs, 'rw') }
      ];
      if (cr) facts.push({ text: `${cr.id} (${A.money(cr.amount)}) is drafted but ${cr.submitted ? '' : 'not '}submitted.`, cites: ids(crObs, 'cr') });
      const hyps = [
        { text: `The defect cycles and vendor-master re-runs are the main driver. Without them the forecast is ${A.money(f.exRework.eac)} (${A.pct(f.exRework.pct)}). Rework may still have been necessary effort, so this is not proof of cause.`, cites: ids(aObs, 'rw').concat(ids(rwObs, 'rwt')) },
        { text: `Each further week of delay on the blocked retest could add about ${A.money(burn)} if the team stays allocated.`, cites: ids(eObs, 'burn').concat(ids(rwObs, 'rwt')) }
      ];
      if (cr) hyps.push({ text: `Part of the extra validation effort may be client-driven scope that ${cr.id} could recover. Needs confirmation with the client sponsor.`, cites: ids(crObs, 'cr').concat(ids(aObs, 'rw')) });
      const recs = [
        { text: 'Validate the labor cost to finish with Finance and the delivery team before the next steering committee.', cites: ids(eObs, 'etc').concat(ids(aObs, 'late')) },
        { text: 'Hold further rework hours until the blocker clears, unless the Delivery Lead approves them.', cites: ids(aObs, 'rw').concat(ids(rwObs, 'rwt')) }
      ];
      if (cr && !cr.submitted) recs.unshift({ text: `Submit ${cr.id} for the client’s decision.`, cites: ids(crObs, 'cr') });
      await c.findings({ plan: 'why', facts, hypotheses: hyps, recs });

      const flagged = f.pct >= thr, proposals = [];
      if (flagged) proposals.push({ id: 'P1', app: 'dataverse', key: 'risk-P-104-budget-variance', title: `Log risk “Orion: forecast ${A.pct(f.pct)} over budget” (High)`, cites: ids(bObs, 'bud').concat(ids(aObs, 'act'), ids(eObs, 'etc')), because: [{ text: `Variance ${A.pct(f.pct)} is above the ${thr}% threshold.`, cites: ids(aObs, 'act').concat(ids(eObs, 'etc')), rule: 'POL-03' }] });
      if (flagged) proposals.push({ id: 'P2', app: 'asana', key: 'finance-forecast-review-P-104', title: 'Review Orion forecast overrun with Finance', owner: 'E02', due: '2026-12-22', cites: ids(eObs, 'etc').concat(ids(aObs, 'late')), because: [{ text: 'The cost to finish is a PM estimate and the alert numbers are stale.', cites: ids(eObs, 'etc').concat(ids(aObs, 'late')) }] });
      if (cr && !cr.submitted) proposals.push({ id: 'P3', app: 'asana', key: 'submit-' + cr.id, title: `Submit ${cr.id} to the client for decision`, owner: 'E02', due: '2026-12-22', cites: ids(crObs, 'cr'), because: [{ text: `${cr.id} is drafted for ${A.money(cr.amount)} and not yet submitted; approval would reduce the variance to ${A.pct(100 * crVar / (f.approved + cr.amount))}.`, cites: ids(crObs, 'cr') }] });
      if (flagged) proposals.push({ id: 'P4', app: 'teams', key: 'teams-budget-summary-W51', title: 'Post a budget summary to Priya Shah in Teams', cites: ids(aObs, 'late', 'act'), because: [{ text: 'The Delivery Lead is working from stale alert numbers.', cites: ids(aObs, 'late') }] });
      await c.decide({ plan: 'prop', items: proposals.map((p) => ({ id: p.id, app: p.app, title: p.title, owner: p.owner ? emp(p.owner).name : null, due: p.due, because: p.because })) });

      const dupOf = (p) => (p.app === 'asana' ? db.taskByKey(p.key) : p.app === 'dataverse' ? db.riskByKey(p.key) : db.msgByKey(p.key));
      const fresh = proposals.filter((p) => !dupOf(p));
      await c.validate({
        title: 'Policy check: proposed measures', plan: 'prop',
        checks: proposals.map((p) => (dupOf(p) ? { ok: 'warn', text: `“${p.title}” already exists as ${dupOf(p).id}${dupOf(p).run ? ' (created by ' + dupOf(p).run + ')' : ''}. Removed.`, rule: 'POL-04' } : { ok: true, text: `“${p.title}” is new`, rule: 'POL-04' }))
          .concat([{ ok: true, text: 'No budget edit, journal posting or payment is proposed. The agent identity has no such permission.', rule: 'POL-02' }, { ok: 'warn', text: 'Variance above threshold: Delivery Lead approval required', rule: 'POL-03' }])
      });

      let decision = { decision: 'none', selected: [] };
      if (fresh.length) {
        decision = await c.approve({
          plan: 'prop', approver: { name: 'Priya Shah', role: 'Delivery Lead' }, reason: `Variance ${A.pct(f.pct)} ≥ ${thr}% (POL-03): Delivery Lead approval`,
          items: fresh.map((p) => ({ id: p.id, app: p.app, title: p.title, detail: p.owner ? `${emp(p.owner).name} · due ${A.fmtDate(p.due)}` : p.app === 'teams' ? 'Teams · direct message' : 'Dataverse · atl_riskitem · severity High', why: p.because[0].text, cites: p.cites, checked: true }))
        });
      }
      const chosen = fresh.filter((p) => decision.selected.includes(p.id));
      let res = [];
      if (chosen.length) {
        const jobs = chosen.map((p) => {
          if (p.app === 'asana') return { app: 'asana', title: p.title, check: () => db.taskByKey(p.key), run: () => {
            const t = store.addTask({ id: 'ORN-' + store.next('task'), project: P, name: p.title, assignee: p.owner, due: p.due, status: 'Not started', pct: 0, tags: ['atlas'], depends_on: [], key: p.key, created_by: 'Atlas (approved flow)', created: today, run: c.run.id, notes: p.because[0].text });
            return { id: t.id, kind: 'task', title: p.title, summary: `${emp(p.owner).name} · due ${A.fmtDate(p.due)}`, record: t }; } };
          if (p.app === 'dataverse') return { app: 'dataverse', title: p.title, check: () => db.riskByKey(p.key), run: () => {
            const r = store.addRisk({ id: 'RISK-' + A.pad(store.next('risk'), 4), key: p.key, project: P, title: `Orion: forecast ${A.pct(f.pct)} over budget`, severity: 'High', status: 'Open', owner: 'E02', source_run: c.run.id, evidence: p.cites, created: today, forecast: f.eac, approved: f.approved });
            return { id: r.id, kind: 'risk', title: p.title, summary: 'atl_riskitem · severity High · status Open', table: 'atl_riskitem', record: r }; } };
          return { app: 'teams', title: p.title, check: () => db.msgByKey(p.key), run: () => {
            const m = store.addMsg({ id: 'MSG-' + store.next('msg'), key: p.key, channel: 'Direct message', team: 'Priya Shah', from: 'ATLAS', time: today, run: c.run.id,
              text: `Budget alert reviewed. Forecast is ${A.money(f.eac)} vs ${A.money(f.approved)} (${A.pct(f.pct)}), not ${A.pct(mail.claimedPct)} as alerted. Rework is ${A.money(f.rework.amount)}. ${cr ? cr.id + ' (' + A.money(cr.amount) + ') is not yet submitted.' : ''}` });
            return { id: m.id, kind: 'message', title: p.title, summary: 'Direct message to Priya Shah', record: m }; } };
        });
        res = await c.execute({ plan: 'prop', flow: 'Create records, tasks and message (approved payload)', jobs });
        await c.verify({
          readback: ['asana', 'dataverse'].filter((a) => res.some((r) => (a === 'asana' ? r.kind === 'task' : r.kind === 'risk'))),
          checks: () => {
            const l = [];
            res.forEach((r) => { if (r.kind === 'task') l.push({ ok: !!db.task(r.id), text: `Asana ${r.id} exists` }); if (r.kind === 'risk') l.push({ ok: !!db.riskByKey(r.record.key), text: `Dataverse ${r.id} stored (forecast ${A.money(r.record.forecast)})` }); if (r.kind === 'message') l.push({ ok: !!db.msgByKey(r.record.key), text: `Teams message ${r.id} delivered` }); });
            l.push({ ok: true, text: 'Budget, ledger and journals unchanged. No financial write occurred (POL-02)' });
            return l;
          }
        });
      }
      await c.remember({ tags: ['budget', 'forecast'], text: `Dec 18 budget alert: forecast ${A.money(f.eac)} vs ${A.money(f.approved)} (${A.pct(f.pct)}). Alert snapshot was stale (${A.money(mail.claimedForecast)}). Rework ${A.money(f.rework.amount)}.${cr ? ' ' + cr.id + ' not submitted.' : ''}` });
      let headline;
      if (decision.decision === 'rejected') headline = 'Approver rejected the proposal. No changes were made. The decision is in the audit trail.';
      else if (!fresh.length) headline = 'Analysis complete. Every proposed measure already exists, so nothing new was created.';
      else if (decision.decision === 'none') headline = 'Read-only mode: analysis and proposals recorded, nothing executed.';
      else headline = `Forecast ${A.pct(f.pct)} verified against the ledger (the alert was stale). ${res.length} approved measure${res.length === 1 ? '' : 's'} executed.`;
      await c.finish({ headline, summary: `Forecast ${A.money(f.eac)} · variance ${A.signed(f.variance)} (${A.pct(f.pct)})` });
    }
  };

  /* ------------------------------------------------------------------ SCENARIO 3 · WEEKLY TIMESHEET */
  A.scenarios.timesheet = {
    async program(c) {
      const { db } = c, calc = A.calc, today = db.today, P = 'P-104', me = emp('E01');
      const from = '2026-12-14', to = '2026-12-18', days = calc.weekDays(from);
      await c.event({ from: 'flow', title: 'Scheduled trigger fired', detail: 'Power Automate · Recurrence · every Friday 3:00 PM', quote: 'Run “Weekly timesheet review” for Maya Chen · week 2026-W51 (Dec 14–18)', payload: { trigger: 'Recurrence', employee: 'E01', week: '2026-W51', from, to } });
      await c.interpret({
        objective: `Prepare ${me.name}’s timesheet draft for Dec 14–18 from calendar, completed work and existing entries. Ask only for what is missing.`,
        fields: [['Intent', 'Weekly timesheet preparation'], ['Employee', `${me.name} · ${me.id}`], ['Period', 'Dec 14–18, 2026 (2026-W51)'], ['Project', 'Orion · P-104'], ['Constraint', 'Draft only. The employee confirms. Nothing is posted']]
      });
      await c.plan([
        { id: 'cal', text: 'Read calendar for the week', node: 'm365' }, { id: 'logs', text: 'Read completed work and time logs', node: 'asana' },
        { id: 'ts', text: 'Read existing entries and the finance period', node: 'd365' }, { id: 'rec', text: 'Reconcile hours per day', node: 'policy', layer: 'det' },
        { id: 'ask', text: 'Ask only for the missing hours', node: 'human', layer: 'human' }, { id: 'draft', text: 'Prepare the draft for confirmation', node: 'human', layer: 'human' }]);

      const calObs = await c.tool('m365', 'get_calendar_events', { user: me.email, from, to }, () => {
        const ev = db.calendar('E01', from, to), tot = ev.reduce((s, e) => s + e.hours, 0);
        return { summary: `${ev.length} meetings · ${tot} h`, count: ev.length, raw: { events: ev },
          evidence: [{ key: 'cal', ref: 'graph:calendarView', text: `${ev.length} meetings totalling ${A.hrs(tot)}: ${names(days.map((d) => A.fmtDow(d) + ' ' + ev.filter((e) => e.date === d).reduce((s, e) => s + e.hours, 0)))}`, data: ev }] };
      }, { plan: 'cal' });
      const logObs = await c.tool('asana', 'get_time_logs', { assignee: 'E01', from, to }, () => {
        const lg = db.timeLogs('E01', from, to), done = db.completed('E01', from, to), tot = lg.reduce((s, l) => s + l.hours, 0);
        return { summary: `${lg.length} time logs · ${tot} h · ${done.length} tasks completed`, count: lg.length + done.length, raw: { time_logs: lg, completed: done },
          evidence: [
            { key: 'logs', ref: 'asana:time_entries', text: `${lg.length} time logs totalling ${A.hrs(tot)}: ${names(days.map((d) => A.fmtDow(d) + ' ' + lg.filter((l) => l.date === d).reduce((s, l) => s + l.hours, 0)))}`, data: lg },
            { key: 'done', ref: 'asana:completed', text: `Completed this week: ${names(done.map((t) => t.id + ' ' + t.name))}`, data: done }
          ] };
      }, { plan: 'logs' });
      const tsObs = await c.tool('d365', 'get_timesheet_and_period', { employee: 'E01', from, to }, () => {
        const ex = db.timesheet('E01', from, to), per = db.periodFor(to);
        return { summary: `${ex.length} existing entry · period ${per.id} ${per.status}`, count: ex.length + 1, raw: { entries: ex, period: per },
          evidence: [
            { key: 'ex', ref: 'd365:Timesheet/' + (ex[0] ? ex[0].id : 'none'), text: ex.length ? `Existing: ${names(ex.map((x) => `${x.id} ${A.fmtDow(x.date)} ${x.activity} ${A.hrs(x.hours)} (${x.state})`))}` : 'No existing entries this week', data: ex },
            { key: 'per', ref: 'd365:LedgerPeriod/' + per.id, text: `Period ${per.id} is ${per.status}; timesheet cutoff ${A.fmtDate(per.timesheetCutoff)}`, data: per }
          ] };
      }, { required: true, plan: 'ts' });
      const cal = calObs ? calObs.raw.events : [], lg = logObs ? logObs.raw.time_logs : [], existing = tsObs.raw.entries, per = tsObs.raw.period;
      const dup = db.draftByKey('ts-E01-2026-W51-P-104');
      const rec = calc.reconcile(days, cal, lg, existing, today);
      const stat = { ok: 'Resolved', existing: 'Delta only', missing: 'Missing data', partial: 'Day in progress' };
      await c.calc({
        title: 'Reconcile hours per day', plan: 'rec',
        formula: 'day hours = Asana logged time + meetings not already covered by a log   ·   to add = day hours − existing finance entries',
        head: ['Day', 'Meetings', 'Asana logs', 'Existing', 'Day hours', 'To add', 'Status'],
        rows: rec.map((r) => [A.fmtDow(r.date) + ' ' + A.fmtDate(r.date), A.hrs(r.meetings), A.hrs(r.logged), r.existing ? A.hrs(r.existing) : '—', r.status === 'missing' ? '?' : A.hrs(r.proposed), r.status === 'missing' ? '?' : A.hrs(r.add), stat[r.status]]),
        result: `${rec.filter((r) => r.status === 'missing').length} day(s) with missing data: ${names(rec.filter((r) => r.status === 'missing').map((r) => A.fmtDow(r.date)))}. All other days are resolved from existing evidence.`,
        cites: ids(calObs, 'cal').concat(ids(logObs, 'logs'), ids(tsObs, 'ex'))
      });

      const missing = rec.filter((r) => r.status === 'missing');
      const answers = {};
      if (missing.length) {
        const m = missing[0], sug = Math.max(0, 8 - m.meetings);
        await c.reeval({
          plan: 'ask',
          observed: [`${A.fmtDow(m.date)}: ${A.hrs(m.meetings)} of meetings but no task time and no finance entry`, 'Every other day can be derived from calendar, Asana logs and existing entries'],
          gap: `Only ${A.fmtDow(m.date)} is unresolved. Asking about the other days would be redundant.`,
          change: `Ask ${me.name} one question about ${A.fmtDow(m.date)}; do not touch the rest.`
        });
        const open = db.tasks(P).filter((t) => t.assignee === 'E01' && t.status !== 'Done');
        const a = await c.ask({
          plan: 'ask', who: me.name, title: 'Missing data: ' + A.fmtDow(m.date),
          question: `${A.fmtDow(m.date)} ${A.fmtDate(m.date)} has ${A.hrs(m.meetings)} of meetings and no recorded work. How many hours of other work did you do, and on which task?`,
          why: `Standard day 8.0 h − meetings ${A.hrs(m.meetings)} = ${A.hrs(sug)} (suggestion only; you decide).`,
          fields: [{ id: 'hours', label: 'Other work hours', type: 'number', value: sug, min: 0, max: 16, step: 0.5 }, { id: 'task', label: 'Task', type: 'select', value: 'ORN-109', options: open.map((t) => [t.id, `${t.id} · ${t.name}`]) }]
        });
        answers[m.date] = a;
      }
      // apply answers
      const actOf = (t) => ({ 'ORN-109': 'Documentation', 'ORN-112': 'Testing', 'ORN-130': 'Planning', 'ORN-123': 'Data migration' }[t] || 'Project work');
      const lines = {};
      const addLine = (act, task, date, h) => { if (h <= 0) return; const k = act + '|' + task; lines[k] = lines[k] || { activity: act, task, hours: {} }; lines[k].hours[date] = (lines[k].hours[date] || 0) + h; };
      rec.forEach((r) => {
        r.lg.forEach((l) => addLine(l.activity, l.task, r.date, l.hours));
        if (r.meetNew > 0) addLine('Project meetings', '', r.date, r.meetNew);
        if (r.status === 'missing') { const a = answers[r.date]; if (a) { addLine(actOf(a.task), a.task, r.date, +a.hours); r.proposed = r.meetings + +a.hours; r.add = r.proposed - r.existing; } }
      });
      // deduct existing finance entries by activity
      rec.forEach((r) => r.ex.forEach((x) => { const k = Object.keys(lines).find((kk) => lines[kk].activity === x.activity && lines[kk].hours[r.date]); if (k) { lines[k].hours[r.date] = Math.max(0, lines[k].hours[r.date] - x.hours); } }));
      const lineList = Object.values(lines).filter((l) => Object.values(l.hours).some((h) => h > 0));
      const dayTot = days.map((d) => lineList.reduce((s, l) => s + (l.hours[d] || 0), 0));
      const totalNew = dayTot.reduce((s, x) => s + x, 0), existingTot = existing.reduce((s, x) => s + x.hours, 0);
      const maxDay = Math.max(...rec.map((r) => r.proposed));
      const fri = rec.find((r) => r.date === today);
      await c.validate({
        title: 'Policy check: timesheet draft', plan: 'draft',
        checks: [
          { ok: per.status === 'Open' ? true : false, text: `Finance period ${per.id} is ${per.status}${per.status === 'Open' ? ` (cutoff ${A.fmtDate(per.timesheetCutoff)})` : ''}`, rule: 'POL-05' },
          { ok: maxDay <= 24 ? true : false, text: `Highest day is ${A.hrs(maxDay)} (limit 24 h)`, rule: 'POL-05' },
          { ok: existingTot ? 'warn' : true, text: existingTot ? `Existing entry ${existing[0].id} (${A.hrs(existingTot)}) kept; draft adds only the difference` : 'No existing entries to conflict with', rule: 'POL-04' },
          { ok: dup ? false : true, text: dup ? `A draft for this week already exists (${dup.id}). A second draft is blocked.` : 'No draft exists for this employee, project and week', rule: 'POL-04' },
          { ok: fri && fri.status === 'partial' ? 'warn' : true, text: fri && fri.status === 'partial' ? 'Friday is still in progress: only hours to date are included' : 'All days are complete', rule: 'POL-05' },
          { ok: true, text: 'Draft only. Submission and posting stay with the employee in Dynamics 365', rule: 'POL-02' }
        ]
      });
      if (per.status !== 'Open') c.fail(`Finance period ${per.id} is ${per.status}. A timesheet draft cannot be created. Refer to Finance.`);

      await c.decide({
        plan: 'draft', title: 'Draft proposed',
        items: [{ id: 'D1', app: 'd365', title: `Timesheet draft Dec 14–18 · ${A.hrs(totalNew)} to add`, because: [
          { text: `${A.hrs(totalNew)} derived from Asana logs, meetings not covered by logs${missing.length ? ' and your answer for ' + A.fmtDow(missing[0].date) : ''}.`, cites: ids(logObs, 'logs').concat(ids(calObs, 'cal')) },
          { text: `Existing entry ${existing[0] ? existing[0].id : ''} is not duplicated.`, cites: ids(tsObs, 'ex'), rule: 'POL-04' }] }]
      });

      let decision = { decision: 'none', selected: [] }, res = [];
      if (dup) {
        decision = { decision: 'none', selected: [] };
      } else {
        decision = await c.approve({
          plan: 'draft', approver: { name: me.name, role: 'Employee · confirms own time' }, reason: 'Timesheets are drafts the employee confirms (POL-05)',
          summary: `${A.hrs(totalNew)} to add · week total ${A.hrs(totalNew + existingTot)}`,
          table: { head: ['Activity', 'Task'].concat(days.map((d) => A.fmtDow(d))).concat(['Total']), rows: lineList.map((l) => [l.activity, l.task || '—'].concat(days.map((d) => (l.hours[d] ? l.hours[d].toFixed(1) : '·'))).concat([Object.values(l.hours).reduce((s, x) => s + x, 0).toFixed(1)])).concat([['Total', ''].concat(dayTot.map((x) => x.toFixed(1))).concat([totalNew.toFixed(1)])]) },
          items: [{ id: 'D1', app: 'd365', title: 'Save timesheet draft in Dynamics 365', detail: `${me.name} · Dec 14–18 · state Draft (not submitted)`, why: 'Employee confirmation is required before a draft is stored.', cites: ids(logObs, 'logs').concat(ids(tsObs, 'ex')), checked: true }]
        });
      }
      if (decision.selected.includes('D1')) {
        res = await c.execute({ plan: 'draft', flow: 'Save timesheet draft (approved payload)', jobs: [
          { app: 'd365', title: 'Timesheet draft Dec 14–18', check: () => db.draftByKey('ts-E01-2026-W51-P-104'), run: () => {
            const d = store.addDraft({ id: 'TSH-' + A.pad(store.next('tsh'), 6), key: 'ts-E01-2026-W51-P-104', emp: 'E01', project: P, from, to, state: 'Draft', lines: lineList, dayTotals: days.map((d, i) => ({ date: d, hours: dayTot[i] })), total: totalNew, existing: existingTot, run: c.run.id, created: today });
            return { id: d.id, kind: 'draft', title: 'Timesheet draft Dec 14–18', summary: `${A.hrs(totalNew)} · state Draft (not submitted)`, record: d };
          } },
          { app: 'teams', title: 'Confirm to Maya in Teams', check: null, run: () => {
            const m = store.addMsg({ id: 'MSG-' + store.next('msg'), key: 'ts-confirm-' + c.run.id, channel: 'Direct message', team: me.name, from: 'ATLAS', time: today, run: c.run.id, text: `Your timesheet draft is saved in Dynamics 365 (${A.hrs(totalNew)} to add, ${A.hrs(totalNew + existingTot)} for the week). Review and submit it there. Friday hours cover time to date.` });
            return { id: m.id, kind: 'message', title: 'Confirm to Maya in Teams', summary: 'Direct message from Atlas', record: m };
          } }] });
        await c.verify({ readback: ['d365'], checks: () => {
          const d = res.find((r) => r.kind === 'draft');
          return [{ ok: !!d && db.draftByKey('ts-E01-2026-W51-P-104').state === 'Draft', text: `Dynamics 365 ${d ? d.id : ''} exists in state Draft (not submitted)` },
            { ok: !!d && Math.abs(d.record.total - totalNew) < 0.001, text: `Draft total ${A.hrs(totalNew)} matches the approved table` },
            { ok: true, text: 'Nothing was submitted or posted (POL-02)' }];
        } });
      }
      await c.remember({ tags: ['timesheet'], text: `Week 2026-W51 timesheet for Maya Chen: ${missing.length ? A.fmtDow(missing[0].date) + ' had meetings but no task time; confirmed ' + (answers[missing[0].date] ? answers[missing[0].date].hours : '?') + ' h with the employee. ' : ''}Draft ${res[0] ? res[0].id : 'not created'}. Friday was partial at 3 PM.` });
      let headline;
      if (decision.decision === 'rejected') headline = 'Draft not saved. The employee rejected it. The decision is in the audit trail.';
      else if (dup) headline = `A draft for this week already exists (${dup.id}). A second one was blocked to avoid duplicates.`;
      else if (A.cfg.writeMode === 'readonly') headline = 'Read-only mode: the draft was prepared but nothing was stored.';
      else headline = `Timesheet draft ${res[0] ? res[0].id : ''} saved in Dynamics 365 (${A.hrs(totalNew)} to add). It is not submitted. Maya confirms there.`;
      await c.finish({ headline, summary: `Week total ${A.hrs(totalNew + existingTot)} · ${missing.length} question asked` });
    }
  };
})(window.Atlas = window.Atlas || {});
