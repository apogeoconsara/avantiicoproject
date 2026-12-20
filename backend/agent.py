"""The live agent loop: Objective → Plan → Tool call → Observation → Re-evaluation → Action → Verification → Memory.

The model only sees read tools and control tools (plan, ask, findings, propose, finish). It cannot write anywhere.
Everything a human or auditor needs is emitted as events and persisted (agent_runs, tool_calls, approvals, audit_logs).
Limits (steps, wall-clock, tokens, turns) are enforced here, outside the model.
"""
from __future__ import annotations

import asyncio
import json
import time
from typing import Any

from . import config as cfgmod
from . import db, policy, tools
from .llm import LLMUnavailable, make_llm, provider_name

RUNS: dict[str, "Run"] = {}
SESSION = {"calls": 0, "tokens_in": 0, "tokens_out": 0, "runs": 0, "mock_calls": 0}


class LimitError(Exception):
    def __init__(self, kind: str, msg: str):
        super().__init__(msg)
        self.kind = kind


class Cancelled(Exception):
    pass


class Run:
    def __init__(self, run_id: str, prompt: str, scenario: str, cfg: dict, outages: dict, requester: str = "E01"):
        self.id, self.prompt, self.scenario, self.cfg, self.outages, self.requester = run_id, prompt, scenario, cfg, outages or {}, requester
        self.events: list[dict] = []
        self.cond = asyncio.Condition()
        self.status = "running"
        self.evidence: dict[str, dict] = {}
        self.ev_n = 0
        self.steps = 0
        self.llm_calls = 0
        self.tokens_in = self.tokens_out = 0
        self.t0 = time.monotonic()
        self.human_wait = 0.0
        self.futures: dict[str, asyncio.Future] = {}
        self.forecast_pct: float | None = None
        self.final: dict | None = None
        self.artifacts: list[dict] = []
        self.proposals_made = 0
        self.asked = False
        self.task: asyncio.Task | None = None
        self.provider = provider_name()
        self.model = ""

    # ---- events
    async def emit(self, type_: str, **data: Any) -> None:
        async with self.cond:
            self.events.append({"i": len(self.events), "type": type_, "at": db.now(), **data})
            self.cond.notify_all()

    def active_seconds(self) -> float:
        return time.monotonic() - self.t0 - self.human_wait

    def expect(self, key: str) -> None:
        """Register the pending human step BEFORE announcing it, so an instant reply cannot race past it."""
        self.futures[key] = asyncio.get_running_loop().create_future()

    async def wait_human(self, key: str) -> Any:
        fut = self.futures[key]
        t = time.monotonic()
        try:
            return await fut
        finally:
            self.human_wait += time.monotonic() - t
            self.futures.pop(key, None)

    def usage(self) -> dict:
        return {"llm_calls": self.llm_calls, "tokens_in": self.tokens_in, "tokens_out": self.tokens_out, "steps": self.steps}


def _bump_usage(r: Run, tin: int, tout: int) -> None:
    r.llm_calls += 1
    r.tokens_in += tin
    r.tokens_out += tout
    if r.provider == "mock":  # a test double is never counted as Claude usage
        SESSION["mock_calls"] += 1
    else:
        SESSION["calls"] += 1
        SESSION["tokens_in"] += tin
        SESSION["tokens_out"] += tout
    u = db.kv_get("usage", {"calls": 0, "tokens_in": 0, "tokens_out": 0, "runs": 0, "mock_calls": 0})
    k = "mock_calls" if r.provider == "mock" else "calls"
    u[k] = u.get(k, 0) + 1
    if r.provider != "mock":
        u["tokens_in"] += tin
        u["tokens_out"] += tout
    db.kv_set("usage", u)


# ------------------------------------------------------------------ prompts
def system_prompt(cfg: dict, run: Run) -> str:
    denied = [k for k, v in cfg["tools"].items() if not v]
    return "\n\n".join([
        cfg["instructions"],
        "Business objectives:\n- " + "\n- ".join(cfg["objectives"]),
        "Business rules (enforced by code as well):\n- " + "\n- ".join(cfg["rules"]),
        "Knowledge sources: " + ", ".join(cfg["knowledge"]),
        f"Today is {tools.today()} (Friday). The requesting employee is {tools.emp_name(run.requester)} ({run.requester}). Default project: P-104 (Orion). Week of Dec 14–18, 2026.",
        ("Systems NOT authorised for you right now: " + ", ".join(denied) + ". Do not plan around them; say so if they are needed.") if denied else "All connected systems are authorised.",
        "Memory is " + ("ON: call dataverse_recall_memory early and offer one memory_note at the end." if cfg["memory"] else "OFF: do not rely on memory."),
        "Write mode: " + ("READ-ONLY. You cannot propose changes; report findings and recommendations only." if cfg["writeMode"] == "readonly" else "APPROVAL. You may propose changes; a human approves them."),
        "Keep any text between tool calls to one short sentence. Rationales belong in tool calls and must cite evidence ids.",
    ])


def user_prompt(run: Run) -> str:
    sc = run.scenario
    if sc == "budget":
        return "Event: Outlook email EML-3301 (High importance) arrived in the finance alerts folder. Objective: verify the budget alert, find causes of the variance and propose corrective measures. Use outlook_get_email to read it."
    if sc == "timesheet":
        return "Event: Weekly schedule (Friday 15:00). Objective: prepare this employee's timesheet draft for the week Dec 14–18, 2026 from calendar, completed work and existing entries. Ask only for what is missing."
    if sc == "health":
        return f"Event: Microsoft Teams message MSG-9001 in Orion Delivery. Message text: \"{run.prompt}\""
    return f"Event: Microsoft Teams message in Orion Delivery from {tools.emp_name(run.requester)}. Message text: \"{run.prompt}\""


# ------------------------------------------------------------------ run lifecycle
def start_run(prompt: str, scenario: str, outages: dict | None) -> Run:
    cfg = cfgmod.get()
    run_id = f"RUN-20261218-{db.next_seq('run', 1):04d}"
    run = Run(run_id, prompt, scenario, cfg, outages or {})
    RUNS[run_id] = run
    SESSION["runs"] += 1
    db.insert("agent_runs", {"id": run_id, "mode": "live", "provider": run.provider, "model": cfg["model"] if run.provider == "anthropic" else "mock-test-double",
                             "prompt": prompt, "status": "Running", "steps": 0, "llm_calls": 0, "tokens_in": 0, "tokens_out": 0, "started": db.now()})
    run.task = asyncio.create_task(_main(run))
    return run


async def _main(run: Run) -> None:
    cfg = run.cfg
    try:
        llm = make_llm(cfg["model"])
        run.model = llm.model
        db.audit(run.id, "Atlas", "run.started", run.id, f"provider {run.provider} · model {llm.model} · limits {cfg['maxSteps']} steps / {cfg['maxSeconds']}s / {cfg['maxTokens']} tokens")
        await run.emit("run_started", run=run.id, provider=run.provider, model=llm.model, scenario=run.scenario, prompt=run.prompt, requester=run.requester,
                       limits={k: cfg[k] for k in ("maxSteps", "maxSeconds", "maxTokens", "maxTurns")}, write_mode=cfg["writeMode"])
        specs = tools.anthropic_tool_specs(cfg)
        system = system_prompt(cfg, run)
        messages: list[dict] = [{"role": "user", "content": user_prompt(run)}]
        for turn in range(cfg["maxTurns"]):
            _limits(run)
            resp = await llm.create(system, messages, specs, 2000)
            _bump_usage(run, resp.tokens_in, resp.tokens_out)
            text = " ".join(b["text"] for b in resp.content if b["type"] == "text").strip()
            await run.emit("model_turn", turn=turn + 1, text=text, usage=run.usage())
            messages.append({"role": "assistant", "content": resp.content})
            uses = [b for b in resp.content if b["type"] == "tool_use"]
            if run.tokens_in + run.tokens_out > cfg["maxTokens"]:
                raise LimitError("tokens", f"Token budget reached ({cfg['maxTokens']:,}). Stopped by POL-07 before any further action.")
            if not uses:
                break
            results = []
            for tu in uses:
                run.steps += 1
                _limits(run)
                content, err = await _handle(run, tu)
                results.append({"type": "tool_result", "tool_use_id": tu["id"], "content": content, **({"is_error": True} if err else {})})
            messages.append({"role": "user", "content": results})
            if run.final:
                break
        else:
            raise LimitError("turns", f"Turn limit reached ({cfg['maxTurns']}). Stopped by POL-07.")
        if not run.final:
            run.final = {"headline": "The model ended the run without calling finish().", "summary": (text or "No summary was provided."), "memory_note": None}
        await _complete(run)
    except Cancelled:
        run.status = "Cancelled"
        db.update("agent_runs", run.id, {"status": "Cancelled", "finished": db.now(), **_u(run)})
        db.audit(run.id, "Operator", "run.cancelled", run.id, "Cancelled from the workspace")
        await run.emit("cancelled")
    except LimitError as e:
        await _fail(run, str(e), e.kind, "Stopped (limit)")
    except LLMUnavailable as e:
        await _fail(run, str(e), "model", "Failed")
    except Exception as e:  # noqa: BLE001 - last resort, never leaks secrets: only the exception type and message
        await _fail(run, f"Unexpected error: {type(e).__name__}: {e}", None, "Failed")


def _u(run: Run) -> dict:
    return {"steps": run.steps, "llm_calls": run.llm_calls, "tokens_in": run.tokens_in, "tokens_out": run.tokens_out}


def _limits(run: Run) -> None:
    if run.status == "cancelling":
        raise Cancelled()
    c = run.cfg
    if run.steps > c["maxSteps"]:
        raise LimitError("steps", f"Step limit reached ({c['maxSteps']}). Stopped by policy POL-07 before taking further action. Nothing else was executed.")
    if run.active_seconds() > c["maxSeconds"]:
        raise LimitError("time", f"Time limit reached ({c['maxSeconds']}s of agent time). Stopped by POL-07.")


async def _fail(run: Run, msg: str, limit: str | None, status: str) -> None:
    run.status = status
    db.update("agent_runs", run.id, {"status": status, "finished": db.now(), "error": msg, "headline": msg[:200], **_u(run)})
    db.audit(run.id, "Rules engine", "run.failed", run.id, msg)
    await run.emit("failed", message=msg, limit=limit, usage=run.usage(), artifacts=run.artifacts)


async def _complete(run: Run) -> None:
    f = run.final or {}
    mem_id = None
    note = (f.get("memory_note") or "").strip()
    if note and run.cfg["memory"] and run.cfg["tools"].get("dataverse") and run.cfg["writeMode"] != "readonly":
        mem_id = f"MEM-{db.next_seq('mem', 2):04d}"
        db.insert("agent_memory", {"id": mem_id, "project": "P-104", "tags": ["live"], "created": tools.today(), "source": run.id, "text": note[:400]})
        db.audit(run.id, "Atlas", "memory.write", f"agent_memory/{mem_id}", note[:200])
        await run.emit("memory", id=mem_id, text=note[:400])
    run.status = "Completed"
    db.update("agent_runs", run.id, {"status": "Completed", "finished": db.now(), "headline": str(f.get("headline", ""))[:300], **_u(run)})
    run.artifacts.append({"app": "dataverse", "kind": "run", "id": run.id, "title": "Agent run record", "summary": str(f.get("headline", "")), "record": db.get("agent_runs", run.id)})
    for a in db.rows("approvals", "run_id=?", (run.id,)):
        run.artifacts.append({"app": "teams", "kind": "approval", "id": a["id"], "title": "Approval request and decision", "summary": f"{a['status']} by {a['approver']}", "record": a})
    run.artifacts.append({"app": "audit", "kind": "audit", "id": run.id, "title": "Audit trail", "summary": f"{len(db.rows('audit_logs', 'run_id=?', (run.id,)))} entries for this run"})
    db.audit(run.id, "Atlas", "run.completed", run.id, str(f.get("headline", "")))
    await run.emit("completed", headline=f.get("headline"), summary=f.get("summary"), usage=run.usage(), artifacts=run.artifacts)


# ------------------------------------------------------------------ tool handling
def _j(o: Any, limit: int = 24000) -> str:
    s = json.dumps(o, default=str, ensure_ascii=False)
    return s if len(s) <= limit else s[:limit] + '..."truncated"}'


async def _handle(run: Run, tu: dict) -> tuple[str, bool]:
    name, args = tu["name"], tu.get("input") or {}
    cfg = run.cfg
    if name in tools.READ_TOOLS:
        return await _read_tool(run, name, args)
    if name == "declare_plan":
        items = [{"id": f"s{i + 1}", "title": str(x.get("title", ""))[:120], "node": x.get("node")} for i, x in enumerate(args.get("items", [])[:8])]
        await run.emit("plan", items=items)
        return "Plan recorded.", False
    if name == "ask_user":
        if run.asked:
            return "You already asked once. Continue with what you have.", True
        run.asked = True
        fields = args.get("fields", [])[:4]
        run.expect("ask")
        await run.emit("ask", question=args.get("question", ""), why=args.get("why", ""), fields=fields)
        db.audit(run.id, "Atlas", "input.requested", run.id, str(args.get("question", ""))[:200])
        ans = await run.wait_human("ask")
        db.audit(run.id, tools.emp_name(run.requester), "input.provided", run.id, _j(ans, 300))
        await run.emit("answered", answers=ans)
        return _j(ans), False
    if name == "submit_findings":
        return await _findings(run, args)
    if name == "propose_actions":
        return await _propose(run, args)
    if name == "finish":
        run.final = {"headline": str(args.get("headline", ""))[:300], "summary": str(args.get("summary", ""))[:1200], "memory_note": args.get("memory_note")}
        return "Run will be closed.", False
    db.audit(run.id, "Rules engine", "tool.denied", name, "Unknown tool name requested by the model")
    return f"Unknown tool {name}.", True


async def _read_tool(run: Run, name: str, args: dict) -> tuple[str, bool]:
    t = tools.READ_TOOLS[name]
    node, cfg = t["node"], run.cfg
    seq = db.next_seq(f"tc:{run.id}", 1)
    tc = f"TC-{run.id[-4:]}-{seq:02d}"
    base = {"tc": tc, "tool": name, "node": node, "layer": t["layer"], "args": args}
    if node != "policy" and not cfg["tools"].get(node, False):
        msg = f"{node} is not authorised for Atlas (Agent Builder → tools). Blocked by POL-01."
        db.audit(run.id, "Rules engine", "tool.denied", node, f"{name}: not authorised")
        db.insert("tool_calls", {"id": tc, "run_id": run.id, "seq": seq, "tool": name, "args": args, "summary": msg, "response": None, "ok": False, "at": db.now()})
        await run.emit("tool", ok=False, error=msg, denied=True, **base)
        return msg, True
    mode = run.outages.get(node)
    if mode == "persistent":
        msg = f"{node} did not respond after 3 attempts (simulated persistent fault)."
        db.audit(run.id, "Atlas", "tool.error", node, f"{name}: {msg}")
        db.insert("tool_calls", {"id": tc, "run_id": run.id, "seq": seq, "tool": name, "args": args, "summary": msg, "response": None, "ok": False, "at": db.now()})
        await run.emit("tool", ok=False, error=msg, attempts=3, **base)
        return msg, True
    try:
        res = t["fn"](args)
    except (LookupError, KeyError, TypeError, ValueError) as e:
        msg = f"Tool error: {e}"
        db.audit(run.id, "Atlas", "tool.error", node, f"{name}: {msg}")
        db.insert("tool_calls", {"id": tc, "run_id": run.id, "seq": seq, "tool": name, "args": args, "summary": msg, "response": None, "ok": False, "at": db.now()})
        await run.emit("tool", ok=False, error=msg, **base)
        return msg, True
    evs = []
    for e in res.evidence:
        run.ev_n += 1
        item = {"id": f"E{run.ev_n}", "ref": e["ref"], "text": e["text"], "data": e.get("data"), "tc": tc, "source": node}
        run.evidence[item["id"]] = item
        evs.append(item)
    if name == "rules_forecast" and isinstance(res.raw, dict) and not args.get("delay_weeks"):
        run.forecast_pct = res.raw["pct"]
    db.insert("tool_calls", {"id": tc, "run_id": run.id, "seq": seq, "tool": name, "args": args, "summary": res.summary, "response": res.raw, "ok": True, "at": db.now()})
    db.audit(run.id, "Atlas", "tool.call", node, f"{name}({json.dumps(args)[:120]}) → {res.summary}")
    await run.emit("tool", ok=True, summary=res.summary, count=res.count, raw=res.raw, display=res.display, attempts=2 if mode == "transient" else 1,
                   evidence=[{k: v for k, v in e.items() if k != "tc"} for e in evs], **base)
    return _j({"summary": res.summary, "evidence": [{"id": e["id"], "ref": e["ref"], "text": e["text"]} for e in evs], "data": res.raw}), False


async def _findings(run: Run, args: dict) -> tuple[str, bool]:
    ev = run.evidence

    def norm(lst: list) -> list[dict]:
        return [{"text": str(x.get("text", ""))[:500], "cites": [c for c in (x.get("cites") or []) if c in ev]} for x in (lst or [])[:12] if x.get("text")]

    facts, hyps, recs = norm(args.get("facts")), norm(args.get("hypotheses")), norm(args.get("recommendations"))
    downgraded = [f for f in facts if not f["cites"]]
    facts = [f for f in facts if f["cites"]]
    hyps += [{"text": f["text"], "cites": [], "downgraded": True} for f in downgraded]
    dropped = [r for r in recs if not r["cites"]]
    recs = [r for r in recs if r["cites"]]
    if downgraded:
        db.audit(run.id, "Rules engine", "policy.downgrade", "findings", f"{len(downgraded)} fact(s) without evidence moved to hypotheses (POL-06)")
    if dropped:
        db.audit(run.id, "Rules engine", "policy.drop", "findings", f"{len(dropped)} recommendation(s) dropped: no evidence cited (POL-06)")
    await run.emit("findings", facts=facts, hypotheses=hyps, recs=recs, dropped=len(dropped), downgraded=len(downgraded))
    return _j({"accepted": {"facts": len(facts), "hypotheses": len(hyps), "recommendations": len(recs)}, "dropped_for_missing_evidence": len(dropped), "facts_downgraded": len(downgraded)}), False


async def _propose(run: Run, args: dict) -> tuple[str, bool]:
    cfg = run.cfg
    if cfg["writeMode"] == "readonly":
        return "Write mode is read-only: proposals are not accepted.", True
    run.proposals_made += 1
    if run.proposals_made > 2:
        return "You already proposed actions twice. Call finish().", True
    verdict = policy.validate({"id": run.id, "requester": run.requester, "evidence": run.evidence, "forecast_pct": run.forecast_pct}, args.get("actions") or [], cfg)
    items = verdict["items"]
    db.audit(run.id, "Rules engine", "policy.validate", run.id, " · ".join(f"{i['id']} {i['kind']}={i['status']}" for i in items))
    await run.emit("proposals", items=items, approver=verdict["approver"], reason=verdict["reason"])
    okitems = [i for i in items if i["status"] == "ok"]
    if not okitems:
        return _j({"result": "Nothing approvable.", "items": [{"id": i["id"], "status": i["status"], "checks": [c["text"] for c in i["checks"] if c["ok"] is False]} for i in items]}), False
    apr_id = f"APR-{db.next_seq('apr', 1):04d}"
    db.insert("approvals", {"id": apr_id, "run_id": run.id, "status": "Pending", "approver": verdict["approver"]["name"], "items": okitems, "created": db.now()})
    db.audit(run.id, "Atlas", "approval.requested", apr_id, f"{len(okitems)} item(s) · approver {verdict['approver']['name']}")
    run.expect("approval")
    await run.emit("approval_required", id=apr_id, approver=verdict["approver"], reason=verdict["reason"], items=okitems)
    res = await run.wait_human("approval")
    ids = {i["id"] for i in okitems}
    selected = [s for s in (res.get("selected") or []) if s in ids] if res.get("decision") == "approved" else []
    decision = "approved" if selected else "rejected"
    db.update("approvals", apr_id, {"status": decision.capitalize(), "selected": selected, "comment": str(res.get("comment", ""))[:500], "decided": db.now()})
    db.audit(run.id, verdict["approver"]["name"], f"approval.{decision}", apr_id, f"{len(selected)} of {len(okitems)} approved" + (f" · “{res.get('comment')}”" if res.get("comment") else ""))
    await run.emit("approval_decided", id=apr_id, decision=decision, selected=selected, comment=res.get("comment", ""), approver=verdict["approver"])
    if not selected:
        return _j({"approval": "rejected", "executed": [], "note": "Nothing was executed."}), False
    jobs = policy.execute(run.id, run.requester, [i for i in okitems if i["id"] in selected])
    await run.emit("executed", jobs=jobs)
    checks = policy.verify(jobs)
    db.audit(run.id, "Rules engine", "verify", run.id, " | ".join(("ok " if c["ok"] else "FAIL ") + c["text"] for c in checks)[:400])
    await run.emit("verified", checks=checks)
    for j in jobs:
        if j["status"] == "done":
            run.artifacts.append({"app": j["app"], "kind": j["kind"], "id": j["record_id"], "title": j["title"], "summary": j["summary"], "record": j["record"]})
    return _j({"approval": "approved", "executed": [{"id": j["id"], "status": j["status"], "record_id": j.get("record_id"), "message": j.get("message")} for j in jobs], "verification": [c["text"] for c in checks]}), False


# ------------------------------------------------------------------ control from the API
def resolve(run: Run, key: str, value: Any) -> bool:
    fut = run.futures.get(key)
    if fut and not fut.done():
        fut.set_result(value)
        return True
    return False


def cancel(run: Run) -> None:
    if run.status != "running":
        return
    run.status = "cancelling"
    for fut in list(run.futures.values()):
        if not fut.done():
            fut.set_exception(Cancelled())
