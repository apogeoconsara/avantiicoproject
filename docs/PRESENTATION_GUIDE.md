# Presentation guide · 25 minutes

**Goal.** Show that you design AI solutions the way a production owner would: clear boundaries between AI and deterministic code,
human control over anything consequential, and a platform view beyond the first use case.
Avantiico has said it does not expect working code. The prototype is a *prop for the reasoning*, so keep it subordinate to the argument.

**One sentence to anchor everything.** *"The model understands and proposes; code calculates, validates and executes; a person decides."*

## Before you start (5 minutes, not in the 25)

- `python -m backend` (add `ATLAS_LLM=mock` if you do not want a real, billed Claude run), open <http://127.0.0.1:8000>.
- Check the top bar: *Backend online*. State aloud which model is behind it (**MOCK · not Claude** or the real model). Never blur this.
- Workspace in **Local Simulation**, scenario **Budget Overrun**, speed 2×. Keep **Assessment** one click away.
- Run **Database reset** in Data Explorer so numbers match this script (forecast $132,000, +10.0%).
- Have the PDF's example request ready as the **Ask Atlas** preset (Live mode).

## Timeline

| Min | Block | Screen | What you say / do |
|---|---|---|---|
| 0:00–2:00 | **Framing** | Workspace | Who Atlas is: an employee agent in Teams for project status, budget and time entries. The three-colour legend. Say what is simulated (all enterprise systems) and what is real (loop, policies, approvals, database). |
| 2:00–5:00 | **1 · Solution architecture** | Assessment → 1 | Production view first: Copilot Studio agent in Teams → agent flows → Azure Functions → APIM → systems; Dataverse for state; observability. Then toggle **This prototype** and map each box to what you built. Why Copilot Studio (Teams, SSO, makers, ALM) and where you would leave it (orchestration control). |
| 5:00–8:30 | **Live demo: one run** | Workspace | Run **Budget Overrun** in step mode. Point at: trigger, tool calls with evidence IDs, the stale alert ($130k) vs recomputed forecast ($132k), facts vs hypotheses, policy checks, **approval card** (uncheck one item), execution, verification, memory. Open the created Asana task and the audit trail. |
| 8:30–11:00 | **3 · AI vs deterministic** | Assessment → 3, then Agent Builder | The seven layers. Key line: *the model has no write tool, so a bad prompt cannot move money*. In Agent Builder show the locked hard-denies. Edit nothing yet. |
| 11:00–13:30 | **2 · Integration approach** | Assessment → 2 | Per-system style: D365 via OData data entities with an app registration; Asana REST + webhooks; Graph delegated/OBO for calendar; SharePoint Sites.Selected. APIM in front: throttling, caching, contract. Transformation to a canonical model in Functions. Logic placement rule. |
| 13:30–15:30 | **6 · Reliability and supportability** | Workspace → ⚡ fault → run; Assessment → 6 | Toggle a **persistent** fault on D365, run: the agent holds and asks, nothing half-written. Re-run the approved scenario: duplicate guard blocks. Then the production design: retry with jitter, Retry-After, circuit breaker, dead-letter, idempotency keys, correlation id, API contract tests. |
| 15:30–17:30 | **5 · Security and governance** | Assessment → 5 | Reads as the user (OBO), writes as a locked-down identity reachable only from the approved flow. Least privilege, DLP, labels, audit. Prompt-injection stance: untrusted text can at most produce a bad proposal that a person rejects. |
| 17:30–19:30 | **Data changes conclusions** | Data Explorer → Workspace | Edit the Labor `etc` to 10000: the impact strip shows $115,500. Run again (Live): the agent now concludes from the edited data. Message: behaviour is driven by data and configuration, not hard-coded. |
| 19:30–21:30 | **4 · Production deployment** | Assessment → 4 | Dev → Git → pipeline (solution checker, unit tests, **agent evals**) → Test → UAT → Prod, managed solutions only. Environment variables and connection references, Key Vault, one service principal per environment, rollout by rings. |
| 21:30–23:30 | **7 · Scaling to 20 solutions** | Assessment → 7 | Standardise: landing zone, ALM template, integration catalogue, shared policy/approval/audit services, run-record schema, eval harness. Federate: instructions, tool selection, thresholds, owners. A small centre of excellence. Metric: reuse and time-to-production. |
| 23:30–25:00 | **Close** | Workspace outcome | Answer the PDF's compound request in Live mode (or show a prepared result): status + outstanding actions + time entries. Recap the anchor sentence. Name two limits honestly (see below). |

If you are running late, cut the fault demo and the Data Explorer block; keep topics 3, 1, 2, 5 on screen time.

## Slide-free talking points per topic

1. **Architecture.** Components are chosen for who maintains them: makers own instructions in Copilot Studio; engineers own Functions and APIM; the platform team owns environments and DLP. Alternatives: custom agent on Azure (more control, more ops), Power Automate only (no reasoning), M365 declarative agent (write-path governance is the hard part).
2. **Integration.** Typed tool contract between agent and systems; each backend gets the style that fits it; throttling and auth solved once in APIM; transformations are code, not prompts.
3. **AI vs deterministic.** AI: interpret, choose tools, summarise, draft rationale, ask one question. Code: every number, policy, approver routing, duplicates, writes. Human: approve and submit. Prevention is layered: no write tools, proposal schema, allow-list + hard deny, evidence rule, approval bound to the payload, separate execution identity, idempotency/verify/audit.
4. **Deployment.** Evals as a release gate because prompts and models regress silently. Config out of the package. Rollback = redeploy previous managed solution.
5. **Security.** Inherit user permissions, least privilege per site/scope, audit every step, approvals above a threshold, data stays within tenant boundaries and is minimised before it reaches a model.
6. **Reliability.** Assume at-least-once delivery and make writes idempotent. One correlation id from agent to audit row. Monitor success rate, p95, tool errors by system, throttling, approval time, cost per run.
7. **Scaling.** Marginal cost of solution N+1 should fall; measure reuse.

## Questions you should expect

- **"Is this really using Claude?"** Say exactly what the top bar says. With a key it is the configured model; with the test double it is labelled MOCK. Systems of record are always simulated.
- **"Why not let the model write directly, with a limit?"** Possible later for low-risk, reversible actions once you have error-rate data. Not for finance data on day one.
- **"Why Copilot Studio and not code?"** Teams, SSO, maker-maintainable, ALM and DLP come built in. Move orchestration to code if Copilot Studio constrains planning; the tool contract keeps that move cheap.
- **"What if the model is wrong?"** Numbers come from code; claims must cite evidence; a person approves. The failure mode is a rejected proposal, not a bad write.
- **"What does this cost to run?"** Cost per run is tracked (calls, tokens); limits cap it per run. Enterprise estimate needs usage data and licensing review.
- **"Prompt injection?"** Tool output is treated as data; the model cannot write; approval shows the exact payload.

## Be explicit about limits (it builds trust)

- No real Microsoft, Asana or D365 connection; everything is simulated over SQLite.
- Single process and a single user: no SSO, no per-user permissions, no load testing.
- The "separate execution identity" layer is a design in the prototype, not a demonstration.
- Licensing, security review and data-residency decisions are outside the prototype.

## Pre-flight checklist

- [ ] `python -m pytest tests/test_backend.py` green
- [ ] `node tests/e2e.js` and `node tests/e2e_live.js` green
- [ ] Top bar matches what you will say about the model
- [ ] Database reset to seed
- [ ] Fault toggles off, tools all on, threshold 5%
- [ ] Browser zoom 100%, window ≥ 1440 px wide
