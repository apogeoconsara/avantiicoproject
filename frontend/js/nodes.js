/* Atlas — canvas topology: nodes, connections and the metadata shown by the Node Inspector.
   layer: ai = AI agent · det = deterministic automation · human = human in the loop · sys = enterprise system */
(function (A) {
  'use strict';
  A.nodes = {
    atlas: { id: 'atlas', name: 'Atlas', short: 'Atlas', sub: 'AI Project Operations Agent', layer: 'ai', icon: 'atlas', x: 500, y: 258, w: 232, h: 104,
      role: 'Orchestrator agent. Interprets goals, plans, selects tools, evaluates evidence and proposes actions.',
      auth: 'Agent identity (no direct write permission to any system of record)', scopes: ['tools.read', 'actions.propose', 'memory.read_write'], access: 'Read · Propose' },
    policy: { id: 'policy', name: 'Rules & Calc Engine', short: 'Rules Engine', sub: 'Calculations · validation · dedupe', layer: 'det', icon: 'policy', x: 500, y: 62, w: 214, h: 56,
      role: 'Deterministic code. Computes every number, validates policy, blocks duplicates and re-checks permissions before any write.',
      auth: 'Service identity · server-side', scopes: ['calc.*', 'policy.evaluate', 'idempotency.check'], access: 'Compute only',
      rules: [['POL-01', 'The agent identity is read-only on every system of record. Writes run only through an approved flow.'],
        ['POL-02', 'Posting, payments and budget changes are not available to the agent. Hard deny.'],
        ['POL-03', 'Forecast variance at or above the threshold flags a risk and requires Delivery Lead approval.'],
        ['POL-04', 'Duplicate guard: one idempotency key per target and business key.'],
        ['POL-05', 'Timesheets are drafts only, ≤ 24 h per day, period must be open, employee confirms.'],
        ['POL-06', 'Every recommendation must cite at least one evidence item.'],
        ['POL-07', 'Step, time and tool limits are enforced outside the model.']] },
    human: { id: 'human', name: 'Human approval', short: 'Human approval', sub: 'Approve · correct · reject', layer: 'human', icon: 'human', x: 215, y: 536, w: 188, h: 56,
      role: 'A named person reviews every proposed write. Approvals are bound to the exact payload.',
      auth: 'Entra ID user · adaptive card in Teams', scopes: ['approval.decide'], access: 'Decides' },
    teams: { id: 'teams', name: 'Microsoft Teams', short: 'Teams', sub: 'Requests · approvals · replies', layer: 'sys', icon: 'teams', x: 110, y: 100, w: 168, h: 56,
      role: 'Employee entry point and approval channel.', auth: 'Delegated user token + bot (simulated)', scopes: ['ChannelMessage.Read', 'Chat.ReadWrite'], access: 'Read · Notify' },
    outlook: { id: 'outlook', name: 'Outlook', short: 'Outlook', sub: 'Alerts & email', layer: 'sys', icon: 'outlook', x: 110, y: 236, w: 168, h: 56,
      role: 'Finance alert mailbox.', auth: 'Microsoft Graph · shared mailbox (simulated)', scopes: ['Mail.Read'], access: 'Read' },
    m365: { id: 'm365', name: 'Microsoft 365', short: 'Microsoft 365', sub: 'Calendar · Graph', layer: 'sys', icon: 'm365', x: 110, y: 372, w: 168, h: 56,
      role: 'Calendar and organisational context through Microsoft Graph.', auth: 'Delegated · on-behalf-of (simulated)', scopes: ['Calendars.Read', 'User.Read'], access: 'Read' },
    sharepoint: { id: 'sharepoint', name: 'SharePoint', short: 'SharePoint', sub: 'Plans · SOW · RAID · CRs', layer: 'sys', icon: 'sharepoint', x: 890, y: 100, w: 168, h: 56,
      role: 'Project knowledge: baseline plan, SOW, RAID log, change requests.', auth: 'Sites.Selected · project site only (simulated)', scopes: ['Sites.Selected'], access: 'Read' },
    asana: { id: 'asana', name: 'Asana', short: 'Asana', sub: 'Tasks · dependencies', layer: 'sys', icon: 'asana', x: 890, y: 236, w: 168, h: 56,
      role: 'Work management: tasks, owners, dependencies, time logs.', auth: 'OAuth app · scoped to the project (simulated)', scopes: ['tasks:read', 'tasks:write (flow only)'], access: 'Read · Write via flow' },
    d365: { id: 'd365', name: 'Dynamics 365 F&O', short: 'Dynamics 365', sub: 'Budget · costs · timesheets', layer: 'sys', icon: 'd365', x: 890, y: 372, w: 168, h: 56,
      role: 'Finance system of record: budgets, ledger, timesheets, periods.', auth: 'Entra app registration · OData data entities (simulated)', scopes: ['Budget.Read', 'Ledger.Read', 'Timesheet.Draft (flow only)'], access: 'Read · Draft via flow' },
    flow: { id: 'flow', name: 'Power Automate', short: 'Power Automate', sub: 'Approved execution flows', layer: 'det', icon: 'flow', x: 480, y: 536, w: 178, h: 56,
      role: 'Runs approved, idempotent flows. The only path to a write. Also hosts the weekly recurrence trigger.', auth: 'Service principal · connection references (simulated)', scopes: ['flow.run (approved payloads)'], access: 'Executes approved payloads' },
    dataverse: { id: 'dataverse', name: 'Dataverse', short: 'Dataverse', sub: 'Memory · runs · risks · audit', layer: 'sys', icon: 'dataverse', x: 790, y: 536, w: 168, h: 56,
      role: 'Agent state: memory, run records, risk items and audit trail.', auth: 'Application user · table-level security (simulated)', scopes: ['atl_agentmemory', 'atl_agentrun', 'atl_riskitem', 'atl_auditlog'], access: 'Read · Write own tables' }
  };

  /* kind: event (into Atlas) · tool (read) · exec (approved write path) · ctl (control) */
  A.edges = [
    { a: 'teams', b: 'atlas', kind: 'event' },
    { a: 'outlook', b: 'atlas', kind: 'event' },
    { a: 'm365', b: 'atlas', kind: 'tool' },
    { a: 'atlas', b: 'sharepoint', kind: 'tool' },
    { a: 'atlas', b: 'asana', kind: 'tool' },
    { a: 'atlas', b: 'd365', kind: 'tool' },
    { a: 'atlas', b: 'policy', kind: 'ctl' },
    { a: 'atlas', b: 'human', kind: 'ctl' },
    { a: 'human', b: 'flow', kind: 'exec' },
    { a: 'flow', b: 'atlas', kind: 'event' },
    { a: 'flow', b: 'asana', kind: 'exec' },
    { a: 'flow', b: 'd365', kind: 'exec' },
    { a: 'flow', b: 'dataverse', kind: 'exec' },
    { a: 'flow', b: 'teams', kind: 'exec' },
    { a: 'atlas', b: 'dataverse', kind: 'tool' }
  ];
  A.edgeId = (a, b) => A.edges.find((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
  A.nodeIconKey = (k) => (A.nodes[k] ? A.nodes[k].icon : k);

  A.scenarioMeta = {
    health: { n: 1, key: 'health', short: 'Project Health', title: 'Project Health Analysis', trigger: 'teams', triggerLabel: 'Teams request', start: '2026-12-18T10:42:07' },
    budget: { n: 2, key: 'budget', short: 'Budget Overrun', title: 'Budget Overrun', trigger: 'outlook', triggerLabel: 'Outlook alert', start: '2026-12-18T10:44:40' },
    free: { n: 4, key: 'free', short: 'Ask Atlas', title: 'Free request', trigger: 'teams', triggerLabel: 'Teams request', start: '2026-12-18T11:05:00' },
    timesheet: { n: 3, key: 'timesheet', short: 'Weekly Timesheet', title: 'Weekly Timesheet', trigger: 'schedule', triggerLabel: 'Weekly schedule', start: '2026-12-18T15:00:00' }
  };
  A.scenarios = A.scenarios || {};
})(window.Atlas = window.Atlas || {});
