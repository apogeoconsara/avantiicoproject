# Atlas — AI Project Operations Agent

Interview prototype: a visible, controllable AI agent for project operations, built around a Microsoft stack
(Teams, Outlook, SharePoint, Asana, Microsoft 365, Dynamics 365 F&O, Power Automate, Dataverse).

> **Status: Phase 1 — interactive Agent Workspace (design validation).**
> Runs entirely in the browser in **Local Simulation** mode. No backend, no API calls, no API key.
> The **Live AI Agent** mode (FastAPI + Claude tool calling) is Phase 2 and is **not connected**; the UI says so.

## Open it

- Single file: `dist/atlas-workspace-preview.html` (double-click, no server needed).
- Or open `frontend/index.html`. Rebuild the single file with `python3 tools/bundle.py`.

## What Phase 1 shows

| Area | What it does |
|---|---|
| Left · Agent Configuration | Instructions, goals, model, tool access (toggle + simulated faults), knowledge, triggers, permissions, memory, approval policy and limits. Changes alter the next run. |
| Center · Canvas | Atlas and 8 enterprise systems. Draggable, zoom/pan. Connections light up and data packets travel when used. Click a node to inspect config, what it received and what it returned. |
| Center · Controls | Run Agent, Pause/Resume, Next Step, Restart, Auto / Step-by-step, speed 0.5–4×, Inspect Data. Trigger tab shows the Teams / Outlook / Power Automate event before the agent starts. |
| Right · Live Agent Activity | Objective, current action, loop stage, plan, tool calls, evidence (E1…, clickable), facts vs hypotheses vs recommendations, decisions with evidence and rule citations, approval gate, execution, verification, memory, outcome with openable records. |
| Responsibility colours | violet = AI agent · teal = deterministic automation · amber = human in the loop. |

Three scenarios are examples of one general agent: **Project Health** (Teams), **Budget Overrun** (Outlook), **Weekly Timesheet** (schedule).

## Guardrails (enforced in code, not in prompts)

POL-01 read-only agent; writes only through an approved flow · POL-02 no posting, payments or budget changes ·
POL-03 variance ≥ threshold needs Delivery Lead approval · POL-04 idempotency / duplicate guard ·
POL-05 timesheets are draft-only, ≤ 24 h/day, open period, employee confirms · POL-06 every recommendation must cite evidence ·
POL-07 step / time / tool limits.

## Honesty about what is simulated

- Enterprise apps are simulated over a seeded dataset (`frontend/js/seed.js`). Every number is computed from it.
- Phase 1 stores created records in the browser (`localStorage`). Phase 2 replaces this with SQLite behind FastAPI.
- The "AI" steps in Local Simulation are scripted programs over the same tool interface the live agent will use. They are labelled as simulation.
- The top bar reports real status: backend offline, Claude not connected, 0 calls, 0 tokens.

## Tests

```bash
node tests/e2e.js     # needs Node + Playwright (Chromium); 53 checks across all scenarios
```

Covers: all 3 scenarios, approval / reject / partial approval, duplicate guard on re-run, step mode, pause, resume,
speed, simulated outages (transient recovers, persistent holds until Retry), step limit, read-only mode, disabled tool,
persistence after reload, node/data inspectors, simulated app windows, no console errors.

## Roadmap (Phase 2, after design approval)

FastAPI + SQLite (Projects, Employees, Tasks, Budgets, Expenses, Timesheets, Calendar, Emails, Teams messages, Agent runs,
Tool calls, Approvals, Audit log, Agent memory) · real Claude tool-calling loop (API key only in backend env vars, hard
limits, no financial writes by the model) · Agent Builder · Data Explorer · Assessment section (the 7 interview topics with
prototype vs production architecture) · pytest · 25-minute presentation guide.

Keyboard: `Enter` run · `Space` pause/resume · `N` next step · `R` restart · `I` inspect data · `Esc` closes app windows.
