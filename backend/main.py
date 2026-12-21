"""Atlas backend (FastAPI). Serves the API and, from the same origin, the workspace UI.

Run:  python -m backend         (http://127.0.0.1:8000)
The Claude API key is read from the backend environment (ANTHROPIC_API_KEY, or a local .env) and never leaves this process.
"""
from __future__ import annotations

import asyncio
import hmac
import json
import os
import re
from datetime import date
from pathlib import Path
from typing import Any

from fastapi import Body, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

ROOT = Path(__file__).resolve().parent.parent


def _load_dotenv() -> None:
    p = ROOT / ".env"
    if p.exists():
        for line in p.read_text(encoding="utf-8").splitlines():
            m = re.match(r"\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$", line)
            if m and not line.lstrip().startswith("#"):
                os.environ.setdefault(m.group(1), m.group(2).strip().strip('"').strip("'"))


_load_dotenv()

from . import agent, config as cfgmod, db  # noqa: E402  (after .env is loaded)
from .llm import LLMUnavailable, make_llm, provider_name  # noqa: E402

app = FastAPI(title="Atlas backend", version="2.0")
app.add_middleware(CORSMiddleware, allow_origins=["null"], allow_origin_regex=r"^http://(127\.0\.0\.1|localhost)(:\d+)?$",
                   allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["Content-Type", "X-Atlas-Token"])



# ------------------------------------------------------------------ access control for public deployments
# ATLAS_ACCESS_TOKEN (backend env var): when set, every /api call except a minimal /api/health needs the header X-Atlas-Token.
# Static files carry no data and no secret, so they stay open. Without the variable (local use) nothing changes.
def _token() -> str:
    return os.environ.get("ATLAS_ACCESS_TOKEN", "").strip()


def _authed(request: Request) -> bool:
    t = _token()
    return not t or hmac.compare_digest(request.headers.get("x-atlas-token", ""), t)


@app.middleware("http")
async def access_gate(request: Request, call_next):
    path = request.url.path
    if path.startswith("/api/") and path != "/api/health" and request.method != "OPTIONS" and not _authed(request):
        return JSONResponse({"detail": "Access code required."}, status_code=401)
    return await call_next(request)


PAID_RUNS = {"n": 0}  # paid runs started by this process; capped by ATLAS_MAX_PAID_RUNS (default 30)


def _paid_cap() -> int:
    try:
        return int(os.environ.get("ATLAS_MAX_PAID_RUNS", "30"))
    except ValueError:
        return 30


SCENARIOS = {"health", "budget", "timesheet", "free"}
ENUMS: dict[str, dict[str, list[str]]] = {
    "tasks": {"status": ["Not started", "In progress", "Blocked", "Done"]},
    "periods": {"status": ["Open", "Closed"]},
    "timesheets": {"state": ["Draft", "Submitted", "Approved", "Posted"]},
    "risks": {"severity": ["Low", "Medium", "High"], "status": ["Open", "Mitigated", "Closed"]},
    "projects": {"status": ["Active", "On hold", "Closed"]},
    "emails": {"importance": ["Low", "Normal", "High"]},
}
FKS: dict[str, dict[str, str]] = {
    "projects": {"manager": "employees"}, "tasks": {"project": "projects", "assignee": "employees"}, "documents": {"project": "projects"},
    "budgets": {"project": "projects"}, "expenses": {"project": "projects"}, "commitments": {"project": "projects"},
    "timesheets": {"emp": "employees", "project": "projects"}, "timesheet_lines": {"timesheet": "timesheets"},
    "time_logs": {"emp": "employees"}, "calendar_events": {"emp": "employees"}, "risks": {"project": "projects"},
    "agent_memory": {"project": "projects"},
}


# ------------------------------------------------------------------ health / config
@app.get("/api/health")
def health(request: Request) -> dict:
    if not _authed(request):  # a locked backend reveals nothing but the fact that it needs an access code
        return {"status": "ok", "backend": "online", "auth_required": True, "authenticated": False}
    p = provider_name()
    cfg = cfgmod.get()
    u = db.kv_get("usage", {"calls": 0, "tokens_in": 0, "tokens_out": 0, "runs": 0, "mock_calls": 0})
    s = agent.SESSION
    return {
        "status": "ok", "backend": "online", "auth_required": bool(_token()), "authenticated": True,
        "paid_runs": {"used": PAID_RUNS["n"], "cap": _paid_cap()},
        "llm": {"provider": p, "configured": p != "none", "connected_verified": False, "model": cfg["model"] if p == "anthropic" else ("mock-test-double" if p == "mock" else None),
                "label": {"anthropic": "Claude API key configured (verified at first call)", "mock": "MOCK test double. Not Claude.", "none": "No API key configured: Claude is not connected"}[p]},
        "usage": {"session": {"calls": s["calls"], "tokens_in": s["tokens_in"], "tokens_out": s["tokens_out"], "runs": s["runs"], "mock_calls": s["mock_calls"]}, "lifetime": u},
        "db": {"path": str(db.DB_PATH.name), "rows": {t: db.count(t) for t in db.TABLES}},
    }


@app.get("/api/config")
def get_config() -> dict:
    return cfgmod.get()


@app.put("/api/config")
def put_config(patch: dict = Body(...)) -> dict:
    try:
        return cfgmod.save(patch)
    except ValueError as e:
        raise HTTPException(422, str(e)) from None


@app.post("/api/config/reset")
def reset_config() -> dict:
    return cfgmod.reset()


@app.get("/api/snapshot")
def snapshot() -> dict:
    return db.snapshot()


@app.post("/api/llm/check")
async def llm_check(body: dict = Body(default={})) -> dict:
    """One tiny real call to verify the key. Paid, so it needs explicit authorisation from the UI."""
    p = provider_name()
    if p == "none":
        raise HTTPException(409, "No ANTHROPIC_API_KEY in the backend environment. Claude is not connected.")
    if p == "mock":
        return {"ok": True, "provider": "mock", "message": "Mock test double responded. This is not Claude."}
    if not body.get("authorize_paid"):
        raise HTTPException(403, "This makes a real (paid) Claude API call. Authorisation required.")
    try:
        llm = make_llm(cfgmod.get()["model"])
        r = await llm.create("Reply with the single word: ok", [{"role": "user", "content": "ping"}], [], 8)
        agent.SESSION["calls"] += 1
        agent.SESSION["tokens_in"] += r.tokens_in
        agent.SESSION["tokens_out"] += r.tokens_out
        u = db.kv_get("usage", {"calls": 0, "tokens_in": 0, "tokens_out": 0, "runs": 0, "mock_calls": 0})
        u["calls"] += 1; u["tokens_in"] += r.tokens_in; u["tokens_out"] += r.tokens_out
        db.kv_set("usage", u)
        return {"ok": True, "provider": "anthropic", "model": llm.model, "tokens_in": r.tokens_in, "tokens_out": r.tokens_out}
    except LLMUnavailable as e:
        raise HTTPException(502, str(e)) from None


# ------------------------------------------------------------------ Data Explorer
def _table(name: str) -> dict:
    if name not in db.TABLES:
        raise HTTPException(404, f"Unknown table {name}")
    return db.TABLES[name]


@app.get("/api/tables")
def tables() -> dict:
    return {"groups": db.GROUPS, "tables": [{"name": n, "label": t["label"], "group": t["group"], "rows": db.count(n), "readonly": bool(t.get("readonly")), "pk": t["pk"]} for n, t in db.TABLES.items()]}


@app.get("/api/tables/{name}")
def table_rows(name: str, q: str = "", limit: int = Query(200, le=1000), offset: int = 0) -> dict:
    t = _table(name)
    rows = db.rows(name)
    if q:
        ql = q.lower()
        rows = [r for r in rows if ql in json.dumps(r, default=str).lower()]
    return {"name": name, "label": t["label"], "pk": t["pk"], "readonly": bool(t.get("readonly")),
            "columns": [{"name": c, "type": ty, "enum": ENUMS.get(name, {}).get(c), "fk": FKS.get(name, {}).get(c), "pk": c == t["pk"],
                         "auto": c == t["pk"] and ty == "int"} for c, ty in t["cols"]],
            "total": len(rows), "rows": rows[offset: offset + limit]}


def _check_row(name: str, data: dict, creating: bool, current: dict | None = None) -> dict:
    t = _table(name)
    if t.get("readonly"):
        raise HTTPException(403, f"{t['label']} is written by the agent and is read-only here (audit integrity).")
    types = dict(t["cols"])
    clean: dict[str, Any] = {}
    for col, v in data.items():
        if col not in types:
            raise HTTPException(422, f"Unknown column {col}")
        ty = types[col]
        if v in ("", None):
            if col == t["pk"] and creating and ty != "int":
                raise HTTPException(422, f"{col} is required")
            clean[col] = None if ty != "text" else ""
            continue
        try:
            if ty == "int":
                clean[col] = int(float(v))
            elif ty == "real":
                clean[col] = float(v)
            elif ty == "bool":
                clean[col] = v in (True, 1, "1", "true", "True", "yes")
            elif ty == "date":
                date.fromisoformat(str(v)[:10]); clean[col] = str(v)[:10]
            elif ty == "json":
                clean[col] = json.loads(v) if isinstance(v, str) else v
            else:
                clean[col] = str(v)
        except (ValueError, TypeError, json.JSONDecodeError):
            raise HTTPException(422, f"{col}: expected {ty}") from None
        en = ENUMS.get(name, {}).get(col)
        if en and clean[col] not in en:
            raise HTTPException(422, f"{col} must be one of: {', '.join(en)}")
        fk = FKS.get(name, {}).get(col)
        if fk and clean[col] and not db.get(fk, clean[col]):
            raise HTTPException(422, f"{col}: {clean[col]} does not exist in {fk}")
    for col in ("hours", "amount", "approved", "etc", "pct", "rate"):
        if col in clean and clean[col] is not None and clean[col] < 0:
            raise HTTPException(422, f"{col} cannot be negative")
    if "hours" in clean and clean["hours"] is not None and clean["hours"] > 24:
        raise HTTPException(422, "hours cannot exceed 24 in one row")
    if name == "tasks":
        merged = {**(current or {}), **clean}
        if clean.get("depends_on"):
            if merged.get("id") in clean["depends_on"]:
                raise HTTPException(422, "A task cannot depend on itself")
            for d in clean["depends_on"]:
                if not db.get("tasks", d):
                    raise HTTPException(422, f"depends_on: {d} does not exist")
        if merged.get("status") == "Done" and not merged.get("done_on"):
            clean["done_on"] = db.kv_get("today")
        if merged.get("pct") is not None and not 0 <= merged["pct"] <= 100:
            raise HTTPException(422, "pct must be between 0 and 100")
    return clean


@app.post("/api/tables/{name}", status_code=201)
def row_create(name: str, data: dict = Body(...)) -> dict:
    clean = _check_row(name, data, True)
    pk = _table(name)["pk"]
    if clean.get(pk) not in (None, "") and db.get(name, clean[pk]):
        raise HTTPException(409, f"{pk} {clean[pk]} already exists")
    row = db.insert(name, clean)
    db.audit(None, "Data Explorer", "row.created", f"{name}/{row[pk]}", json.dumps(clean, default=str)[:300])
    return row


@app.put("/api/tables/{name}/{pk}")
def row_update(name: str, pk: str, data: dict = Body(...)) -> dict:
    t = _table(name)
    cur = db.get(name, int(pk) if dict(t["cols"])[t["pk"]] == "int" else pk)
    if not cur:
        raise HTTPException(404, "Row not found")
    data = {k: v for k, v in data.items() if k != t["pk"]}
    clean = _check_row(name, data, False, cur)
    row = db.update(name, cur[t["pk"]], clean)
    db.audit(None, "Data Explorer", "row.updated", f"{name}/{pk}", json.dumps({k: [cur.get(k), v] for k, v in clean.items() if cur.get(k) != v}, default=str)[:300])
    return row  # type: ignore[return-value]


@app.delete("/api/tables/{name}/{pk}")
def row_delete(name: str, pk: str) -> dict:
    t = _table(name)
    if t.get("readonly"):
        raise HTTPException(403, "Read-only table")
    key = int(pk) if dict(t["cols"])[t["pk"]] == "int" else pk
    for tn, fks in FKS.items():
        for col, parent in fks.items():
            if parent == name and db.rows(tn, f'"{col}"=?', (key,)):
                raise HTTPException(409, f"Cannot delete: {tn}.{col} still references {key}")
    if not db.delete(name, key):
        raise HTTPException(404, "Row not found")
    db.audit(None, "Data Explorer", "row.deleted", f"{name}/{pk}", "")
    return {"deleted": pk}


@app.post("/api/db/reset")
def db_reset() -> dict:
    live = [r for r in agent.RUNS.values() if r.status == "running"]
    if live:
        raise HTTPException(409, "A live run is in progress. Cancel it first.")
    db.reset()
    agent.RUNS.clear()
    return {"reset": True}


# ------------------------------------------------------------------ runs
def _run(run_id: str) -> agent.Run:
    r = agent.RUNS.get(run_id)
    if not r:
        raise HTTPException(404, "Run not found (runs live in memory; completed history is in agent_runs)")
    return r


@app.post("/api/runs", status_code=201)
async def create_run(body: dict = Body(...)) -> dict:
    p = provider_name()
    if p == "none":
        raise HTTPException(409, "Claude is not connected: ANTHROPIC_API_KEY is not set in the backend environment. Use Local Simulation instead.")
    if p == "anthropic" and not body.get("authorize_paid"):
        raise HTTPException(403, "This run makes paid Claude API calls. The operator must authorise it explicitly (authorize_paid).")
    if p == "anthropic" and PAID_RUNS["n"] >= _paid_cap():
        raise HTTPException(429, f"Paid-run cap reached for this server process ({_paid_cap()}). Restart the service or raise ATLAS_MAX_PAID_RUNS.")
    scenario = body.get("scenario", "free")
    if scenario not in SCENARIOS:
        raise HTTPException(422, "scenario must be one of " + ", ".join(sorted(SCENARIOS)))
    prompt = str(body.get("prompt", "")).strip()
    if scenario == "free" and not prompt:
        raise HTTPException(422, "Type a request for Atlas.")
    if len(prompt) > 1200:
        raise HTTPException(422, "Request is too long (max 1200 characters).")
    if any(r.status == "running" for r in agent.RUNS.values()):
        raise HTTPException(409, "Another live run is in progress.")
    cfg = cfgmod.get()
    trig = {"health": "teams", "free": "teams", "budget": "outlook", "timesheet": "schedule"}[scenario]
    if not cfg["triggers"].get(trig, True):
        raise HTTPException(409, f"The {trig} trigger is disabled in Agent Builder, so Atlas does not react to this event.")
    if scenario == "health" and not prompt:
        prompt = (db.get("teams_messages", "MSG-9001") or {}).get("text", "Review the current status of Project Orion.")
    if scenario == "free":  # the free-text request arrives as a real Teams message
        mid = f"MSG-{db.next_seq('msg', 9101)}"
        db.insert("teams_messages", {"id": mid, "channel": "Orion Delivery", "team": "Project Orion", "from": "E01", "time": db.kv_get("today") + "T" + db.now()[11:19], "text": prompt, "key": f"req:{mid}"})
    run = agent.start_run(prompt, scenario, body.get("outages") or {})
    if run.provider == "anthropic":
        PAID_RUNS["n"] += 1
    return {"run": run.id, "provider": run.provider}


@app.get("/api/runs")
def list_runs() -> list[dict]:
    return db.rows("agent_runs", order="started DESC")[:50]


@app.get("/api/runs/{run_id}")
def get_run(run_id: str) -> dict:
    row = db.get("agent_runs", run_id)
    if not row:
        raise HTTPException(404, "Run not found")
    return {**row, "tool_calls": db.rows("tool_calls", "run_id=?", (run_id,), "seq"), "approvals": db.rows("approvals", "run_id=?", (run_id,)),
            "audit": db.rows("audit_logs", "run_id=?", (run_id,))}


@app.get("/api/runs/{run_id}/events")
async def run_events(run_id: str, request: Request, after: int = -1) -> StreamingResponse:
    run = _run(run_id)

    async def gen():
        i = after + 1
        while True:
            async with run.cond:
                while i >= len(run.events) and run.status in ("running", "cancelling"):
                    try:
                        await asyncio.wait_for(run.cond.wait(), 15)
                    except asyncio.TimeoutError:
                        yield ": keep-alive\n\n"
                    if await request.is_disconnected():
                        return
                batch = run.events[i:]
            for ev in batch:
                yield f"data: {json.dumps(ev, default=str)}\n\n"
            i += len(batch)
            if not batch and run.status not in ("running", "cancelling"):
                return

    return StreamingResponse(gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.post("/api/runs/{run_id}/approval")
def run_approval(run_id: str, body: dict = Body(...)) -> dict:
    run = _run(run_id)
    if body.get("decision") not in ("approved", "rejected"):
        raise HTTPException(422, "decision must be approved or rejected")
    if not agent.resolve(run, "approval", {"decision": body["decision"], "selected": body.get("selected") or [], "comment": body.get("comment", "")}):
        raise HTTPException(409, "No approval is pending for this run")
    return {"ok": True}


@app.post("/api/runs/{run_id}/answer")
def run_answer(run_id: str, body: dict = Body(...)) -> dict:
    run = _run(run_id)
    vals = body.get("values")
    if not isinstance(vals, dict):
        raise HTTPException(422, "values required")
    if not agent.resolve(run, "ask", vals):
        raise HTTPException(409, "No question is pending for this run")
    return {"ok": True}


@app.post("/api/runs/{run_id}/cancel")
def run_cancel(run_id: str) -> dict:
    agent.cancel(_run(run_id))
    return {"ok": True}


# ------------------------------------------------------------------ UI (same origin)
app.mount("/", StaticFiles(directory=str(ROOT / "frontend"), html=True), name="ui")
