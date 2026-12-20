/* Atlas — data layer (Phase 1: browser localStorage; Phase 2 swaps this for the FastAPI + SQLite backend)
   and deterministic calculations. Nothing in here uses AI. */
(function (A) {
  'use strict';
  const KEY = 'atlas.data.v1';
  const blank = () => ({
    v: 1,
    seq: { run: 1, tc: 1, aud: 1, apr: 1, task: 161, tsh: 418, risk: 1, msg: 9101, mem: 2, rrec: 1 },
    tasks: [], drafts: [], risks: [], runRecs: [], msgs: [], audit: [], runs: [], approvals: [],
    memory: A.clone(A.seed.memory)
  });
  let S = (function () {
    try { const r = JSON.parse(localStorage.getItem(KEY)); if (r && r.v === 1) return r; } catch (e) { /* ignore */ }
    return blank();
  })();
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } };
  const seed = A.seed;

  A.calc = {
    daysBetween: (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5),
    overdue(tasks, today) {
      return tasks.filter((t) => t.status !== 'Done' && t.due < today).map((t) => Object.assign({}, t, { overdueDays: A.calc.daysBetween(t.due, today) }))
        .sort((a, b) => b.overdueDays - a.overdueDays);
    },
    /* transitive dependents of a blocker, in dependency order */
    chain(tasks, rootId) {
      const out = [rootId]; let frontier = [rootId];
      while (frontier.length) {
        const next = [];
        frontier.forEach((id) => tasks.filter((t) => (t.depends_on || []).includes(id) && t.status !== 'Done').forEach((t) => { if (!out.includes(t.id)) { out.push(t.id); next.push(t.id); } }));
        frontier = next;
      }
      return out;
    },
    forecast(budgets, expenses, commitments) {
      const cats = budgets.map((b) => {
        const actual = expenses.filter((e) => e.category === b.category).reduce((s, e) => s + e.amount, 0);
        const eac = actual + b.etc;
        return { category: b.category, approved: b.approved, actual, etc: b.etc, eac, variance: eac - b.approved, etcBasis: b.etc_basis };
      });
      const sum = (k) => cats.reduce((s, c) => s + c[k], 0);
      const approved = sum('approved'), actual = sum('actual'), etc = sum('etc'), eac = sum('eac');
      const rwLines = expenses.filter((e) => e.rework);
      const rework = { amount: rwLines.reduce((s, e) => s + e.amount, 0), hours: rwLines.reduce((s, e) => s + e.hours, 0), lines: rwLines };
      const variance = eac - approved;
      return { cats, approved, actual, etc, eac, variance, pct: approved ? (100 * variance) / approved : 0, rework,
        exRework: { eac: eac - rework.amount, variance: eac - rework.amount - approved, pct: approved ? (100 * (eac - rework.amount - approved)) / approved : 0 },
        commitments: commitments.reduce((s, c) => s + c.amount, 0) };
    },
    weekDays(from) {
      const d0 = new Date(from + 'T12:00:00Z');
      return Array.from({ length: 5 }, (_, i) => { const d = new Date(d0.getTime() + i * 864e5); return d.toISOString().slice(0, 10); });
    },
    /* day = Asana logged time + meetings not already covered by a log; existing finance entries are deducted per activity */
    reconcile(days, calendar, logs, existing, today) {
      return days.map((date) => {
        const cal = calendar.filter((e) => e.date === date), lg = logs.filter((l) => l.date === date), ex = existing.filter((x) => x.date === date);
        const covered = new Set(lg.flatMap((l) => l.covers || []));
        const meet = cal.reduce((s, e) => s + e.hours, 0);
        const meetNew = cal.filter((e) => !covered.has(e.id)).reduce((s, e) => s + e.hours, 0);
        const logged = lg.reduce((s, l) => s + l.hours, 0);
        const existingH = ex.reduce((s, x) => s + x.hours, 0);
        let status = 'ok', proposed = logged + meetNew;
        if (logged === 0 && meet > 0) status = 'missing';
        else if (date === today) status = 'partial';
        else if (existingH > 0) status = 'existing';
        return { date, meetings: meet, meetNew, logged, existing: existingH, proposed, add: Math.max(0, proposed - existingH), status, cal, lg, ex };
      });
    }
  };

  A.db = {
    get today() { return seed.today; },
    project: (id) => seed.projects.find((p) => p.id === id),
    employee: (id) => seed.employees.find((e) => e.id === id),
    tasks: (pid) => seed.tasks.concat(S.tasks).filter((t) => t.project === pid),
    task: (id) => seed.tasks.concat(S.tasks).find((t) => t.id === id),
    taskByKey: (k) => seed.tasks.concat(S.tasks).find((t) => t.key === k),
    documents: (pid) => seed.documents.filter((d) => d.project === pid),
    budgets: (pid) => seed.budgets.filter((b) => b.project === pid),
    expenses: (pid) => seed.expenses.filter((e) => e.project === pid),
    commitments: (pid) => seed.commitments.filter((c) => c.project === pid),
    burn: () => seed.burn,
    calendar: (emp, a, b) => seed.calendar.filter((e) => e.emp === emp && e.date >= a && e.date <= b),
    timeLogs: (emp, a, b) => seed.timeLogs.filter((e) => e.emp === emp && e.date >= a && e.date <= b),
    completed: (emp, a, b) => seed.tasks.concat(S.tasks).filter((t) => t.assignee === emp && t.status === 'Done' && t.done_on >= a && t.done_on <= b),
    timesheet: (emp, a, b) => seed.timesheets.filter((t) => t.emp === emp && t.date >= a && t.date <= b),
    draftByKey: (k) => S.drafts.find((d) => d.key === k),
    periodFor: (date) => seed.periods.find((p) => p.from <= date && p.to >= date),
    teamsMessage: (id) => seed.teamsMessages.find((m) => m.id === id),
    email: (id) => seed.emails.find((m) => m.id === id),
    memory: (pid) => S.memory.filter((m) => m.project === pid),
    riskByKey: (k) => S.risks.find((r) => r.key === k),
    msgByKey: (k) => S.msgs.find((m) => m.key === k)
  };

  A.store = {
    state: () => S,
    next(name) { const v = S.seq[name]++; persist(); return v; },
    addTask(t) { S.tasks.push(t); persist(); return t; },
    addDraft(d) { S.drafts.push(d); persist(); return d; },
    addRisk(r) { S.risks.push(r); persist(); return r; },
    addRunRec(r) { S.runRecs.push(r); persist(); return r; },
    addMsg(m) { S.msgs.push(m); persist(); return m; },
    addMemory(m) { S.memory.push(m); persist(); return m; },
    clearMemory() { S.memory = []; persist(); },
    addApproval(a) { S.approvals.push(a); persist(); return a; },
    audit(e) { const id = 'AUD-' + A.pad(this.next('aud'), 4); const row = Object.assign({ id, at: new Date().toISOString() }, e); S.audit.push(row); persist(); return row; },
    saveRun(r) { S.runs.push(r); persist(); },
    counts: () => ({ tasks: S.tasks.length, drafts: S.drafts.length, risks: S.risks.length, msgs: S.msgs.length, audit: S.audit.length, runs: S.runs.length, memory: S.memory.length }),
    reset() { S = blank(); persist(); A.bus.emit('store:reset'); }
  };
})(window.Atlas = window.Atlas || {});
