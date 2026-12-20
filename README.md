# Atlas — AI Project Operations Agent

Interview prototype: a visible, controllable AI agent for project operations, built around a Microsoft stack
(Teams, Outlook, SharePoint, Asana, Microsoft 365, Dynamics 365 F&O, Power Automate, Dataverse).

Avantiico asked for architecture, reasoning and trade-offs, not a production build. This prototype exists to **show**
those decisions working: what the agent reads, what it concludes and why, what only a human may authorise, and what
was executed and where it is stored. The **Assessment** section answers the seven interview topics.

## Two modes, never confused

| | Local Simulation | Live AI Agent |
|---|---|---|
| Model | none: scripted programs over the same tool interface | Claude through the Python backend (tool calling) |
| Data | browser dataset (mirrors the database when the backend is online) | SQLite behind FastAPI |
| Needs | nothing, works from `file://` | backend running and `ANTHROPIC_API_KEY` set in the backend environment |
| Cost | none | **billed**: every run asks for your authorisation first |

The top bar reports the real state: *Backend online/offline*, *Claude: not connected / key set*, calls and tokens.
If the backend is down or has no key, clicking **Live AI Agent** shows a message and stays in Local Simulation.
It never pretends to be connected. Test runs use a scripted double that is labelled **MOCK · not Claude** and counted separately.

## Run it

```bash
pip install -r requirements.txt
cp .env.example .env            # optional: add ANTHROPIC_API_KEY for the real model (read by the backend only)
python -m backend               # http://127.0.0.1:8000 serves the API and the workspace
```

Open <http://127.0.0.1:8000>. Without a key, Live mode stays disabled; everything else works.
To try the full Live pipeline without any API call or cost: `ATLAS_LLM=mock python -m backend`.

Public hosting (Render, with the real Claude API behind an access code and a paid-run cap): see `docs/DEPLOY_RENDER.md` and `render.yaml`.

Offline preview (Local Simulation only, no backend views): `dist/atlas-workspace-preview.html`, rebuilt with `python3 tools/bundle.py`.

## What is in it

| View | What it does |
|---|---|
| **Workspace** | Left: Agent Configuration. Centre: interactive canvas (Atlas + 8 systems), trigger view, run controls (Run, Pause, Resume, Next step, Restart, Auto/Step, speed, Inspect Data). Right: Live Agent Activity with objective, current action, plan, tool calls, evidence (E1…), facts vs hypotheses vs recommendations, policy checks, approval gate, execution, verification, memory and outcome with openable records. |
| **Agent Builder** | Edit name, instructions, objectives, rules, knowledge, triggers, tools, memory, approval policy, allowed action kinds and limits. Saved to the backend; the next run uses them. Hard denies (posting, payments, budget changes, journals) cannot be switched on. |
| **Data Explorer** | 20 related SQLite tables with search, add, edit and delete, validated by the server (types, enums, foreign keys, dates, negatives, ≤ 24 h/day). Agent tables are read-only. A strip shows what Atlas will compute from the data, so an edit visibly changes the next conclusion. |
| **Assessment** | The seven interview topics, each with an interactive diagram, a switch between *proposed enterprise architecture* and *this prototype*, per-box rationale, decisions, advantages, limitations and alternatives. |

Responsibility colours: violet = AI agent · teal = deterministic automation · amber = human in the loop.

Scenarios (examples of **one** general agent): Project Health (Teams), Budget Overrun (Outlook), Weekly Timesheet (schedule),
and in Live mode **Ask Atlas**, a free-text request (preset: project status + outstanding actions + prepare my time entries).

## Guardrails (enforced in code, not in prompts)

POL-01 read-only agent; writes only through an approved flow · POL-02 no posting, payments or budget changes (hard deny) ·
POL-03 variance ≥ threshold needs Delivery Lead approval · POL-04 idempotency / duplicate guard ·
POL-05 timesheets are draft-only, ≤ 24 h/day, open period, employee confirms · POL-06 every recommendation must cite evidence ·
POL-07 step / time / model-call / token limits, enforced outside the model.

The model is given read tools and *proposal* tools only. It has no tool that writes.

## Honesty about what is simulated

- Teams, Outlook, SharePoint, Asana, M365, D365 F&O and Dataverse are **simulated over SQLite**. Every number is computed from that data.
- No real Microsoft, Asana or D365 connection exists. The Assessment describes how those would be built.
- Local Simulation "AI" steps are scripted and labelled as simulation.
- The API key lives only in backend environment variables / a local `.env` that git ignores. The browser never receives it.
- Live runs against the real provider need your explicit confirmation each time and are billed by Anthropic.

## Tests

```bash
python -m pytest tests/test_backend.py   # 28 backend tests (scripted model double, no network)
node tests/e2e.js                        # 53 browser checks, Local Simulation (backend deliberately unreachable)
node tests/e2e_live.js                   # 96 browser checks, Live pipeline against a real backend process + mock model
```

`e2e_live.js` starts its own backend on port 8765 with a temporary database. No Claude call is made.
It covers honest indicators, real tool calls and evidence ids, approval gating, writes to SQLite, rejection, duplicate guard,
timesheet draft-only, free-text request, Agent Builder changes, Data Explorer edits changing the next conclusion, the seven Assessment
topics, and the backend-outage path.

## Layout

```
backend/    FastAPI app, SQLite layer, tools, policy engine, agent loop, LLM adapter, mock double
frontend/   static workspace (classic scripts, no build step)
tests/      pytest + Playwright suites
docs/       PRESENTATION_GUIDE.md (25 min), ARCHITECTURE.md
tools/      bundle.py (single-file offline preview)
```

Keyboard: `Enter` run · `Space` pause/resume · `N` next step · `R` restart · `I` inspect data · `Esc` closes app windows.
