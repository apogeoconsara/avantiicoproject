# Architecture

Two architectures live in this repository and they must not be confused:

1. **The prototype** (what runs here): browser UI → FastAPI → agent loop → SQLite. Real loop, real policies, real approvals, simulated enterprise systems.
2. **The proposed enterprise architecture** (what Avantiico would build): described in the Assessment section of the app and summarised below.

## 1. The prototype

```
Browser (frontend/, classic scripts, global window.Atlas)
  ├─ Workspace: canvas, activity feed, controls   ── Local Simulation: scripted "programs" over a ctx API (engine.js, scenarios.js)
  │                                               └─ Live: scenarios.live replays backend events through the same ctx steps (live.js)
  ├─ Agent Builder, Data Explorer, Assessment
  └─ api.js: fetch + server-sent events, health probe every 20 s
        │  HTTP / SSE (CORS restricted to localhost)
FastAPI (backend/main.py)
  ├─ /api/health        honest provider state: none | mock | anthropic, key configured?, calls, tokens (mock counted separately)
  ├─ /api/config        Agent Builder settings (validated, persisted)
  ├─ /api/tables…       Data Explorer CRUD with server-side validation; agent tables read-only
  ├─ /api/runs…         start a run, stream events (SSE), approval, answer, cancel
  └─ static             serves frontend/
Agent loop (backend/agent.py)
  Objective → Plan → Tool call → Observation → Re-evaluation → Proposal → Approval → Execution → Verification → Memory
  ├─ llm.py         AsyncAnthropic adapter; key only from environment; sanitised errors
  ├─ mock_llm.py    scripted test double (labelled MOCK, never counted as Claude)
  ├─ tools.py       read tools returning evidence statements with ids; deterministic calculators (forecast, timesheet reconciliation)
  ├─ policy.py      validation of proposals, duplicate detection, approver routing, approved-write executor, read-back verification
  └─ db.py          SQLite, 20 tables, seed, snapshot, audit
```

### What the model can and cannot do

- It receives **read tools** (Teams, Outlook, SharePoint, Asana, M365 calendar, D365 budget/ledger/timesheets, Dataverse memory), **deterministic calculators**, and **control tools**: `declare_plan`, `ask_user`, `submit_findings`, `propose_actions`, `finish`.
- It receives **no write tool**. `propose_actions` only describes a change in a typed structure.
- After the model proposes, code validates (POL-01…07), a human approves, and `policy.execute` performs idempotent writes, then `policy.verify` reads them back.
- Limits are enforced in the loop outside the model: steps, wall-clock time (human waiting excluded), model calls, tokens.

### Honesty rules built in

- `/api/health` reports `provider` (`none`, `mock`, `anthropic`) and whether a key is configured. It reports `connected_verified: false` until a paid check is explicitly authorised.
- A real-provider run requires `authorize_paid` in the request; the UI asks every time.
- Mock calls are stored with `provider = mock`, shown as "MOCK model · not Claude", and counted in `mock_calls`, never in `calls`.
- The API key is read from `ANTHROPIC_API_KEY` (process environment or a git-ignored `.env`). It is never returned by any endpoint.

### Events (SSE) → UI steps

`run_started`, `plan`, `tool` (request, response summary, evidence list), `findings`, `ask`, `proposals`, `approval_required`, `executed`, `verified`, `memory`, `completed` / `failed` / `cancelled`, `model_turn`.
The frontend maps them onto the same step functions the Local Simulation uses, so both modes look and behave alike while only one calls a model.

## 2. Proposed enterprise architecture (summary)

| Concern | Proposal |
|---|---|
| Host and channel | Copilot Studio agent in Teams, Entra SSO |
| Tools | Agent flows (Power Automate) with typed inputs and outputs; custom connectors / MCP where useful |
| Logic needing tests | Azure Functions: forecast, reconciliation, duplicate detection, transformations |
| Integration facade | Azure API Management in front of every system: auth, throttling, caching, schema validation, versioning |
| Per-system style | D365 F&O: OData data entities, app registration mapped to a minimum-duty service user, drafts only · Asana: REST + OAuth service account + webhooks · Graph: delegated/OBO for calendar, `Sites.Selected` for SharePoint |
| State and audit | Dataverse (runs, approvals, audit, memory); Purview / Sentinel for retention and SIEM |
| Async and retries | Service Bus with backoff, dead-letter queue; idempotency key on every write |
| Secrets and identity | Key Vault, one service principal per environment, connection references, environment variables |
| ALM | Managed solutions, Git, pipeline with solution checker, unit tests and agent evals, Test → UAT → Prod with approvals, ring rollout |
| Observability | Correlation id per run; Application Insights / Log Analytics dashboards and alerts |
| Governance | DLP policies, sensitivity labels, access reviews, centre of excellence, agent registry |

Platform claims in the Assessment are deliberately conservative; verify product capabilities, licensing and limits against current Microsoft documentation before committing to them.

## 3. Mapping prototype → enterprise

| Prototype | Enterprise |
|---|---|
| FastAPI loop with Claude tool calling | Copilot Studio orchestration (or a custom Azure agent if control is needed) |
| `tools.py` / `policy.py` | Agent flows + Azure Functions |
| SQLite tables for the systems | D365 F&O, Asana, SharePoint, Outlook, Teams |
| `agent_runs`, `tool_calls`, `approvals`, `audit_logs`, `agent_memory` | Dataverse tables with auditing |
| Approval card in the workspace | Teams Adaptive Card / Approvals bound to the payload |
| One process, one key | Separate agent and execution identities, Key Vault |
| pytest + Playwright | Pipeline tests + agent evals as a release gate |

## 4. Data model (20 tables)

Master data: employees, projects · Work: tasks, documents · Finance: budgets, expenses, commitments · Time: timesheets, timesheet_lines, time_logs, periods ·
Communication: calendar_events, emails, teams_messages · Agent state: risks, agent_memory, agent_runs, tool_calls, approvals, audit_logs.
