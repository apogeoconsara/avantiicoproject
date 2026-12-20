/* Atlas — seed dataset (fictional). Mirrors the tables the Phase 2 SQLite database will hold.
   Simulated "today" is Friday, 18 Dec 2026. All amounts in USD. */
(function (A) {
  'use strict';
  A.seed = {
    today: '2026-12-18',
    company: 'Northwind Consulting',
    employees: [
      { id: 'E01', name: 'Maya Chen', role: 'Senior Consultant', email: 'maya.chen@northwind.example', rate: 100, initials: 'MC', color: '#0F6CBD' },
      { id: 'E02', name: 'Priya Shah', role: 'Delivery Lead', email: 'priya.shah@northwind.example', rate: 130, initials: 'PS', color: '#8764B8' },
      { id: 'E03', name: 'Luis Romero', role: 'Technical Consultant', email: 'luis.romero@northwind.example', rate: 95, initials: 'LR', color: '#107C41' },
      { id: 'E04', name: 'Dana Whitfield', role: 'Finance Controller', email: 'dana.whitfield@northwind.example', rate: 0, initials: 'DW', color: '#C239B3' },
      { id: 'E05', name: 'Tom Becker', role: 'Client Sponsor · Fabrikam', email: 'tom.becker@fabrikam.example', rate: 0, initials: 'TB', color: '#CA5010' }
    ],
    projects: [
      { id: 'P-104', name: 'Orion', title: 'Orion · D365 F&O Finance Rollout', client: 'Fabrikam Industries', manager: 'E02', start: '2026-09-07', golive: '2027-01-15', status: 'Active', currency: 'USD' }
    ],
    tasks: [
      { id: 'ORN-101', project: 'P-104', name: 'Finalize integration test scripts', assignee: 'E01', due: '2026-12-09', status: 'Done', pct: 100, tags: [], depends_on: [], done_on: '2026-12-09' },
      { id: 'ORN-105', project: 'P-104', name: 'Prepare retest scripts', assignee: 'E01', due: '2026-12-15', status: 'Done', pct: 100, tags: [], depends_on: [], done_on: '2026-12-15' },
      { id: 'ORN-108', project: 'P-104', name: 'Update test traceability matrix', assignee: 'E01', due: '2026-12-17', status: 'Done', pct: 100, tags: [], depends_on: [], done_on: '2026-12-17' },
      { id: 'ORN-109', project: 'P-104', name: 'Document integration test evidence', assignee: 'E01', due: '2026-12-16', status: 'In progress', pct: 40, tags: ['documentation'], depends_on: [] },
      { id: 'ORN-112', project: 'P-104', name: 'Retest payment journal posting defect', assignee: 'E01', due: '2026-12-14', status: 'Blocked', pct: 70, tags: ['rework', 'defect'], depends_on: ['ORN-118'], note: 'Defect reopened three times. Retest data awaits client sign-off.' },
      { id: 'ORN-118', project: 'P-104', name: 'Client sign-off on retest data set', assignee: 'E05', due: '2026-12-11', status: 'Blocked', pct: 0, tags: ['client'], depends_on: [], note: 'Waiting on Fabrikam since Dec 4.' },
      { id: 'ORN-123', project: 'P-104', name: 'Migrate vendor master data (wave 2)', assignee: 'E03', due: '2026-12-17', status: 'In progress', pct: 60, tags: ['migration', 'rework'], depends_on: [] },
      { id: 'ORN-130', project: 'P-104', name: 'Prepare UAT retest plan', assignee: 'E01', due: '2026-12-21', status: 'Not started', pct: 0, tags: [], depends_on: ['ORN-112'] },
      { id: 'ORN-141', project: 'P-104', name: 'Update RAID log and steering deck', assignee: 'E02', due: '2026-12-22', status: 'Not started', pct: 0, tags: [], depends_on: [] },
      { id: 'ORN-150', project: 'P-104', name: 'Configure intercompany elimination', assignee: 'E03', due: '2026-12-28', status: 'In progress', pct: 20, tags: [], depends_on: [] },
      { id: 'ORN-160', project: 'P-104', name: 'Chase client sign-off on retest data (ORN-118)', assignee: 'E02', due: '2026-12-18', status: 'In progress', pct: 30, tags: ['client'], depends_on: [], key: 'chase-signoff-ORN-118', created_by: 'E02', created: '2026-12-17' }
    ],
    documents: [
      { id: 'DOC-SOW', project: 'P-104', kind: 'sow', name: 'Orion SOW v3.docx', site: 'Orion Project', modified: '2026-10-02', summary: 'Approved fixed budget USD 120,000. Go-live 15 Jan 2027.' },
      { id: 'DOC-PLAN', project: 'P-104', kind: 'plan', name: 'Orion Project Plan.xlsx', site: 'Orion Project', modified: '2026-12-11', milestones: [
        { id: 'M1', name: 'Integration tests complete', due: '2026-12-11', status: 'Done' },
        { id: 'M2', name: 'Data migration complete', due: '2026-12-17', status: 'Late' },
        { id: 'M3', name: 'UAT retest complete', due: '2026-12-22', status: 'At risk' },
        { id: 'M4', name: 'Go-live', due: '2027-01-15', status: 'Planned' } ] },
      { id: 'DOC-RAID', project: 'P-104', kind: 'raid', name: 'Orion RAID Log.xlsx', site: 'Orion Project', modified: '2026-12-04', risks: [
        { id: 'R-07', title: 'Client sign-off delays on test data', status: 'Open', opened: '2026-12-04', mitigation: 'Weekly escalation to client PMO' } ] },
      { id: 'DOC-CR07', project: 'P-104', kind: 'cr', name: 'CR-07 Payment journal validation (Draft).docx', site: 'Orion Project', modified: '2026-12-09', cr: { id: 'CR-07', amount: 9500, status: 'Draft', submitted: false, reason: 'Additional payment-journal validation rules requested by the client.' } }
    ],
    budgets: [
      { project: 'P-104', category: 'Labor', approved: 88000, etc: 26500, etc_basis: 'PM estimate of remaining effort' },
      { project: 'P-104', category: 'Vendor', approved: 22000, etc: 4000, etc_basis: 'Open PO-7781 · final partner milestone' },
      { project: 'P-104', category: 'Other', approved: 10000, etc: 0, etc_basis: 'No further travel planned' }
    ],
    burn: { project: 'P-104', weeklyLabor: 7200, basis: 'Average labor cost per week, last 4 closed weeks' },
    expenses: [
      { id: 'EXP-2101', project: 'P-104', category: 'Labor', activity: 'Design & build', amount: 38000, hours: 400, date: '2026-11-30', rework: false },
      { id: 'EXP-2120', project: 'P-104', category: 'Labor', activity: 'Testing', amount: 22000, hours: 220, date: '2026-12-11', rework: false },
      { id: 'EXP-2130', project: 'P-104', category: 'Labor', activity: 'Project management', amount: 7000, hours: 56, date: '2026-12-11', rework: false },
      { id: 'EXP-2204', project: 'P-104', category: 'Labor', activity: 'Rework · posting defect cycle 1', amount: 4200, hours: 42, date: '2026-12-04', rework: true },
      { id: 'EXP-2208', project: 'P-104', category: 'Labor', activity: 'Rework · posting defect cycle 2', amount: 4000, hours: 40, date: '2026-12-11', rework: true },
      { id: 'EXP-2213', project: 'P-104', category: 'Labor', activity: 'Rework · vendor master mapping', amount: 3800, hours: 38, date: '2026-12-14', rework: true },
      { id: 'EXP-2217', project: 'P-104', category: 'Labor', activity: 'Rework · vendor master re-run', amount: 2000, hours: 20, date: '2026-12-17', rework: true },
      { id: 'EXP-2150', project: 'P-104', category: 'Vendor', activity: 'Integration partner · milestone invoices', amount: 18000, hours: 0, date: '2026-12-01', rework: false },
      { id: 'EXP-2180', project: 'P-104', category: 'Other', activity: 'Travel · on-site workshops', amount: 2500, hours: 0, date: '2026-11-18', rework: false }
    ],
    commitments: [ { id: 'PO-7781', project: 'P-104', vendor: 'Integration partner', amount: 4000, status: 'Open' } ],
    calendar: [
      { id: 'EV-01', emp: 'E01', date: '2026-12-14', start: '09:00', end: '09:30', title: 'Orion daily stand-up', hours: 0.5 },
      { id: 'EV-02', emp: 'E01', date: '2026-12-14', start: '14:00', end: '15:30', title: 'Vendor data mapping workshop', hours: 1.5 },
      { id: 'EV-03', emp: 'E01', date: '2026-12-15', start: '09:00', end: '09:30', title: 'Orion daily stand-up', hours: 0.5 },
      { id: 'EV-04', emp: 'E01', date: '2026-12-15', start: '11:00', end: '12:00', title: 'Orion weekly review', hours: 1.0 },
      { id: 'EV-05', emp: 'E01', date: '2026-12-16', start: '09:00', end: '09:30', title: 'Orion daily stand-up', hours: 0.5 },
      { id: 'EV-06', emp: 'E01', date: '2026-12-16', start: '10:00', end: '12:00', title: 'Client UAT planning workshop', hours: 2.0 },
      { id: 'EV-07', emp: 'E01', date: '2026-12-16', start: '15:00', end: '16:00', title: 'Steering committee prep', hours: 1.0 },
      { id: 'EV-08', emp: 'E01', date: '2026-12-17', start: '09:00', end: '09:30', title: 'Orion daily stand-up', hours: 0.5 },
      { id: 'EV-09', emp: 'E01', date: '2026-12-17', start: '13:00', end: '14:00', title: 'Defect triage', hours: 1.0 },
      { id: 'EV-10', emp: 'E01', date: '2026-12-18', start: '09:00', end: '09:30', title: 'Orion daily stand-up', hours: 0.5 },
      { id: 'EV-11', emp: 'E01', date: '2026-12-18', start: '11:00', end: '11:30', title: 'Client sync', hours: 0.5 }
    ],
    timeLogs: [
      { id: 'TL-01', emp: 'E01', date: '2026-12-14', task: 'ORN-109', activity: 'Documentation', hours: 3.0 },
      { id: 'TL-02', emp: 'E01', date: '2026-12-14', task: 'ORN-123', activity: 'Data migration', hours: 2.5 },
      { id: 'TL-03', emp: 'E01', date: '2026-12-15', task: 'ORN-112', activity: 'Testing', hours: 6.5, covers: ['EV-04'] },
      { id: 'TL-04', emp: 'E01', date: '2026-12-17', task: 'ORN-112', activity: 'Testing', hours: 4.5 },
      { id: 'TL-05', emp: 'E01', date: '2026-12-17', task: 'ORN-109', activity: 'Documentation', hours: 2.0 },
      { id: 'TL-06', emp: 'E01', date: '2026-12-18', task: 'ORN-130', activity: 'Planning', hours: 3.0 }
    ],
    timesheets: [
      { id: 'TSH-000401', emp: 'E01', project: 'P-104', date: '2026-12-17', activity: 'Testing', hours: 4.0, state: 'Submitted' }
    ],
    periods: [ { id: 'P12-2026', from: '2026-12-01', to: '2026-12-31', status: 'Open', timesheetCutoff: '2026-12-22' } ],
    teamsMessages: [
      { id: 'MSG-9001', channel: 'Orion Delivery', team: 'Project Orion', from: 'E01', time: '2026-12-18T10:42:07',
        text: 'Review the current status of Project Orion, identify outstanding actions assigned to me and highlight delivery risks.' },
      { id: 'MSG-8990', channel: 'Orion Delivery', team: 'Project Orion', from: 'E02', time: '2026-12-17T16:05:00',
        text: 'Chasing Fabrikam on ORN-118 again. Will update the RAID log once they reply.' }
    ],
    emails: [
      { id: 'EML-3301', from: 'Finance Operations', fromAddr: 'finance.ops@northwind.example', to: 'E01', time: '2026-12-18T10:44:31', importance: 'High',
        subject: '[Budget alert] Orion (P-104): forecast exceeds approved budget',
        snapshot: '2026-12-16T06:00', claimedForecast: 130000, claimedVariance: 10000, claimedPct: 8.3, threshold: 5,
        body: 'Automated alert · snapshot Dec 16, 06:00. Project Orion (P-104) forecast at completion exceeds the approved budget. Please investigate the variance and recommend corrective actions.' }
    ],
    memory: [
      { id: 'MEM-0001', project: 'P-104', tags: ['risk', 'client'], created: '2026-12-11', source: 'Weekly review (RUN seed)', text: 'Client sign-off on test data has delayed retests since Dec 4 (RAID R-07). Weekly escalation is the agreed mitigation.' }
    ]
  };
})(window.Atlas = window.Atlas || {});
