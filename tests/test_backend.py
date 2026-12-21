"""Backend tests. The model is the scripted MOCK test double (no network, no paid calls)."""
import time

import pytest
from fastapi.testclient import TestClient

from backend import agent, config, db
from backend.main import app

c = TestClient(app).__enter__()  # one event loop for the whole module: runs are background tasks


@pytest.fixture(autouse=True)
def fresh():
    agent.RUNS.clear()
    db.reset()
    config.reset()
    yield


def drive(run_id, approve=True, deselect=(), answer=None, comment="", timeout=15):
    """Plays the human: answers questions, decides approvals. Returns all events."""
    run = agent.RUNS[run_id]
    seen = 0
    t0 = time.time()
    while time.time() - t0 < timeout:
        while seen < len(run.events):
            ev = run.events[seen]
            seen += 1
            if ev["type"] == "ask":
                assert c.post(f"/api/runs/{run_id}/answer", json={"values": answer or {"hours": 4.5, "task": "ORN-109"}}).status_code == 200
            if ev["type"] == "approval_required":
                sel = [i["id"] for i in ev["items"] if i["id"] not in deselect]
                r = c.post(f"/api/runs/{run_id}/approval", json={"decision": "approved" if approve else "rejected", "selected": sel if approve else [], "comment": comment})
                assert r.status_code == 200
            if ev["type"] in ("completed", "failed", "cancelled"):
                return run.events
        time.sleep(0.02)
    raise AssertionError("run did not finish: " + str([e["type"] for e in run.events]))


def start(scenario="health", **kw):
    r = c.post("/api/runs", json={"scenario": scenario, **kw})
    assert r.status_code == 201, r.text
    return r.json()["run"]


def types(evs):
    return [e["type"] for e in evs]


# ---------------------------------------------------------------- honesty / authorisation
def test_health_is_honest_without_key(monkeypatch):
    monkeypatch.delenv("ATLAS_LLM")
    h = c.get("/api/health").json()
    assert h["llm"]["provider"] == "none" and h["llm"]["configured"] is False and "not connected" in h["llm"]["label"]
    r = c.post("/api/runs", json={"scenario": "health"})
    assert r.status_code == 409 and "not connected" in r.json()["detail"]
    assert c.post("/api/llm/check", json={}).status_code == 409


def test_paid_runs_need_explicit_authorisation(monkeypatch):
    monkeypatch.delenv("ATLAS_LLM")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-test-not-real")
    r = c.post("/api/runs", json={"scenario": "health"})
    assert r.status_code == 403 and "authorise" in r.json()["detail"].lower()
    assert c.post("/api/llm/check", json={}).status_code == 403
    assert "sk-test" not in c.get("/api/health").text  # the key is never returned


def test_mock_is_labelled_and_never_claude():
    h = c.get("/api/health").json()
    assert h["llm"]["provider"] == "mock" and "Not Claude" in h["llm"]["label"]


# ---------------------------------------------------------------- scenarios
def test_health_run_end_to_end():
    rid = start("health")
    evs = drive(rid)
    t = types(evs)
    for needed in ("run_started", "plan", "tool", "findings", "proposals", "approval_required", "approval_decided", "executed", "verified", "completed"):
        assert needed in t, needed
    assert t.index("findings") < t.index("proposals") < t.index("approval_required") < t.index("executed")
    tasks = {r["name"]: r for r in db.rows("tasks")}
    assert any("Escalate ORN-118" in n for n in tasks)
    assert len(db.rows("risks")) == 1 and db.rows("risks")[0]["severity"] == "High"
    assert [m for m in db.rows("teams_messages") if m["from"] == "ATLAS"]
    prop = next(e for e in evs if e["type"] == "proposals")
    dup = next(i for i in prop["items"] if "Chase client sign-off" in i["title"])
    assert dup["status"] == "duplicate" and dup["duplicate_of"] == "ORN-160"  # POL-04 against the existing ORN-160
    assert prop["approver"]["name"] == "Priya Shah"  # POL-03
    row = db.get("agent_runs", rid)
    assert row["status"] == "Completed" and row["llm_calls"] >= 4 and len(db.rows("tool_calls", "run_id=?", (rid,))) >= 5
    assert db.rows("audit_logs", "run_id=?", (rid,)) and db.rows("approvals", "run_id=?", (rid,))[0]["status"] == "Approved"


def test_evidence_ids_are_unique_and_cited():
    evs = drive(start("health"))
    ids = [e["id"] for ev in evs if ev["type"] == "tool" for e in ev.get("evidence", [])]
    assert len(ids) == len(set(ids)) and ids[0] == "E1"
    fin = next(e for e in evs if e["type"] == "findings")
    for item in fin["facts"] + fin["recs"]:
        assert item["cites"] and all(x in ids for x in item["cites"])


def test_reject_writes_nothing():
    rid = start("health")
    evs = drive(rid, approve=False)
    assert "executed" not in types(evs) and "completed" in types(evs)
    assert not db.rows("risks") and not [t for t in db.rows("tasks") if t["created_by"] == "ATLAS"]


def test_partial_approval_executes_only_selected():
    evs = drive(start("health"), deselect=("P4", "P5"))
    ex = next(e for e in evs if e["type"] == "executed")
    assert {j["id"] for j in ex["jobs"] if j["status"] == "done"} == {"P1", "P2"}
    assert not db.rows("risks")


def test_rerun_does_not_duplicate():
    drive(start("health"))
    n_tasks, n_risks = len(db.rows("tasks")), len(db.rows("risks"))
    evs = drive(start("health"))
    prop = next(e for e in evs if e["type"] == "proposals")
    assert {i["status"] for i in prop["items"] if i["kind"] in ("create_asana_task", "log_dataverse_risk")} == {"duplicate"}
    assert len(db.rows("tasks")) == n_tasks and len(db.rows("risks")) == n_risks


def test_budget_run_uses_ledger_not_alert_figure():
    evs = drive(start("budget"))
    fc = next(e for e in evs if e["type"] == "tool" and e["tool"] == "rules_forecast")
    assert fc["raw"]["eac"] == 132000 and round(fc["raw"]["pct"], 1) == 10.0 and fc["display"]["rows"][-1][0] == "Total"
    assert next(e for e in evs if e["type"] == "approval_required")["approver"]["name"] == "Priya Shah"
    assert len(db.rows("risks")) == 1


def test_timesheet_asks_one_question_and_creates_draft_only():
    evs = drive(start("timesheet"))
    asks = [e for e in evs if e["type"] == "ask"]
    assert len(asks) == 1 and "2026-12-16" in asks[0]["question"]
    d = db.rows("timesheets", "state='Draft'")
    assert len(d) == 1 and abs(d[0]["total"] - 30.5) < 0.01 and d[0]["run_id"]
    assert not db.rows("timesheets", "state='Posted'")
    assert next(e for e in evs if e["type"] == "approval_required")["approver"]["name"] == "Maya Chen"


# ---------------------------------------------------------------- data edits change conclusions
def test_data_edit_changes_conclusion():
    c.put("/api/tables/expenses/EXP-2217", json={"amount": 12000})
    evs = drive(start("budget"), approve=False)
    fc = next(e for e in evs if e["type"] == "tool" and e["tool"] == "rules_forecast")
    assert fc["raw"]["eac"] == 142000


def test_edit_that_removes_the_overrun_removes_the_risk_threshold():
    for rid in ("EXP-2204", "EXP-2208", "EXP-2213", "EXP-2217"):
        c.put(f"/api/tables/expenses/{rid}", json={"amount": 0})
    evs = drive(start("budget"), approve=True)
    prop = next(e for e in evs if e["type"] == "proposals")
    assert prop["approver"]["name"] != "Priya Shah" or any(i["kind"] == "log_dataverse_risk" for i in prop["items"])
    fc = next(e for e in evs if e["type"] == "tool" and e["tool"] == "rules_forecast")
    assert fc["raw"]["pct"] < 5


# ---------------------------------------------------------------- limits, tools, policy
def test_step_limit_stops_run_and_writes_nothing():
    c.put("/api/config", json={"maxSteps": 4})
    evs = drive(start("health"))
    f = next(e for e in evs if e["type"] == "failed")
    assert f["limit"] == "steps" and "POL-07" in f["message"]
    assert not db.rows("risks") and db.get("agent_runs", evs[0]["run"])["status"] == "Stopped (limit)"


def test_token_limit():
    c.put("/api/config", json={"maxTokens": 2000})
    evs = drive(start("health"))
    assert next(e for e in evs if e["type"] == "failed")["limit"] == "tokens"


def test_disabled_tool_is_not_offered_and_is_denied():
    c.put("/api/config", json={"tools": {"asana": False}})
    from backend import tools
    names = [s["name"] for s in tools.anthropic_tool_specs(config.get())]
    assert "asana_get_project_tasks" not in names and "d365_get_budget_and_costs" in names
    evs = drive(start("health"))
    t = next(e for e in evs if e["type"] == "tool" and e["tool"] == "asana_get_project_tasks")
    assert t["ok"] is False and t["denied"] is True


def test_readonly_mode_has_no_propose_tool_and_no_writes():
    c.put("/api/config", json={"writeMode": "readonly"})
    evs = drive(start("health"))
    assert "approval_required" not in types(evs) and not db.rows("risks")


def test_disabled_trigger_blocks_run():
    c.put("/api/config", json={"triggers": {"teams": False}})
    assert c.post("/api/runs", json={"scenario": "health"}).status_code == 409


def test_policy_denies_forbidden_kinds_and_uncited_actions():
    from backend import policy
    run = {"id": "R", "requester": "E01", "evidence": {"E1": {}}, "forecast_pct": 10.0}
    v = policy.validate(run, [
        {"kind": "post_timesheet", "title": "Post my timesheet", "because": "x", "cites": ["E1"], "params": {}},
        {"kind": "change_budget", "title": "Raise budget", "because": "x", "cites": ["E1"], "params": {}},
        {"kind": "create_asana_task", "title": "No evidence", "because": "x", "cites": [], "params": {"assignee_id": "E01", "due_date": "2026-12-21"}},
        {"kind": "create_asana_task", "title": "Fake evidence", "because": "x", "cites": ["E99"], "params": {"assignee_id": "E01", "due_date": "2026-12-21"}},
    ], config.get())
    assert [i["status"] for i in v["items"]] == ["denied"] * 4
    assert v["items"][0]["checks"][0]["rule"] == "POL-02" and v["items"][2]["checks"][-1]["rule"] == "POL-06"


def test_timesheet_policy():
    from backend import policy
    run = {"id": "R", "requester": "E01", "evidence": {"E1": {}}, "forecast_pct": None}
    base = {"kind": "create_timesheet_draft", "title": "t", "because": "b", "cites": ["E1"]}
    def p(lines, emp="E01", ws="2026-12-14"):
        return policy.validate(run, [{**base, "params": {"employee_id": emp, "week_start": ws, "lines": lines}}], config.get())["items"][0]
    assert p([{"date": "2026-12-15", "activity": "x", "hours": 25}])["status"] == "denied"      # > 24 h
    assert p([{"date": "2026-12-17", "activity": "x", "hours": 21}])["status"] == "denied"      # 21 + 4 existing > 24
    assert p([{"date": "2026-12-15", "activity": "x", "hours": 4}], emp="E02")["status"] == "denied"  # someone else's
    assert p([{"date": "2026-12-15", "activity": "x", "hours": 4}], ws="2026-12-15")["status"] == "denied"  # not a Monday
    assert p([{"date": "2026-12-15", "activity": "x", "hours": 4}])["status"] == "ok"
    db.update("periods", "P12-2026", {"status": "Closed"})
    assert p([{"date": "2026-12-15", "activity": "x", "hours": 4}])["status"] == "denied"      # closed period


def test_cancel_during_approval():
    rid = start("health")
    run = agent.RUNS[rid]
    t0 = time.time()
    while not any(e["type"] == "approval_required" for e in run.events) and time.time() - t0 < 10:
        time.sleep(0.02)
    assert c.post(f"/api/runs/{rid}/cancel").status_code == 200
    t0 = time.time()
    while run.status != "Cancelled" and time.time() - t0 < 5:
        time.sleep(0.02)
    assert run.status == "Cancelled" and not db.rows("risks")


def test_outage_persistent_blocks_tool():
    evs = drive(start("health", outages={"asana": "persistent"}))
    t = next(e for e in evs if e["type"] == "tool" and e["tool"] == "asana_get_project_tasks")
    assert t["ok"] is False and t["attempts"] == 3


# ---------------------------------------------------------------- config + data explorer
def test_config_validation_and_persistence():
    assert c.put("/api/config", json={"thresholdPct": 500}).status_code == 422
    assert c.put("/api/config", json={"writeMode": "yolo"}).status_code == 422
    assert c.put("/api/config", json={"instructions": "  "}).status_code == 422
    r = c.put("/api/config", json={"name": "Atlas v2", "thresholdPct": 7}).json()
    assert r["name"] == "Atlas v2" and c.get("/api/config").json()["thresholdPct"] == 7
    assert c.post("/api/config/reset").json()["thresholdPct"] == 5


def test_threshold_edit_changes_approver():
    c.put("/api/config", json={"thresholdPct": 50})
    evs = drive(start("budget"), approve=False)
    prop = next(e for e in evs if e["type"] == "proposals")
    assert prop["approver"]["name"] == "Priya Shah"  # a risk item still routes to the lead
    assert "threshold" not in prop["reason"] or "risk item" in prop["reason"]


def test_data_explorer_crud_and_validation():
    t = c.get("/api/tables").json()
    assert {x["name"] for x in t["tables"]} >= {"projects", "employees", "tasks", "budgets", "expenses", "timesheets", "calendar_events", "emails", "teams_messages", "agent_runs", "tool_calls", "approvals", "audit_logs", "agent_memory"}
    assert c.post("/api/tables/tasks", json={"id": "ORN-900", "project": "P-104", "name": "X", "assignee": "E09", "due": "2026-12-30", "status": "Not started"}).status_code == 422  # FK
    assert c.post("/api/tables/tasks", json={"id": "ORN-900", "project": "P-104", "name": "X", "assignee": "E01", "due": "2026-13-40", "status": "Not started"}).status_code == 422  # date
    assert c.post("/api/tables/tasks", json={"id": "ORN-900", "project": "P-104", "name": "X", "assignee": "E01", "due": "2026-12-30", "status": "Weird"}).status_code == 422  # enum
    assert c.post("/api/tables/tasks", json={"id": "ORN-900", "project": "P-104", "name": "X", "assignee": "E01", "due": "2026-12-30", "status": "Not started"}).status_code == 201
    assert c.post("/api/tables/tasks", json={"id": "ORN-900", "project": "P-104", "name": "X", "assignee": "E01", "due": "2026-12-30", "status": "Not started"}).status_code == 409
    assert c.put("/api/tables/tasks/ORN-900", json={"status": "Done"}).json()["done_on"] == "2026-12-18"
    assert c.put("/api/tables/tasks/ORN-900", json={"depends_on": ["ORN-900"]}).status_code == 422
    assert c.delete("/api/tables/employees/E01").status_code == 409  # still referenced
    assert c.delete("/api/tables/tasks/ORN-900").status_code == 200
    assert c.put("/api/tables/expenses/EXP-2101", json={"hours": 99}).status_code == 422
    assert c.put("/api/tables/audit_logs/1", json={"detail": "tamper"}).status_code == 403  # audit is read-only
    snap = c.get("/api/snapshot").json()
    assert snap["tasks"][0]["id"] == "ORN-101" and snap["burn"]["weeklyLabor"] == 7200 and snap["documents"][1]["milestones"][2]["id"] == "M3"


def test_db_reset_restores_seed():
    c.put("/api/tables/expenses/EXP-2217", json={"amount": 1})
    assert c.post("/api/db/reset").status_code == 200
    assert db.get("expenses", "EXP-2217")["amount"] == 2000


# ---------------------------------------------------------------- public deployment guards
def test_access_token_gate(monkeypatch):
    monkeypatch.setenv("ATLAS_ACCESS_TOKEN", "s3cret-code")
    h = c.get("/api/health").json()
    assert h["auth_required"] is True and h["authenticated"] is False and "llm" not in h and "db" not in h  # a locked server reveals nothing
    assert c.get("/api/config").status_code == 401
    assert c.get("/api/tables").status_code == 401
    assert c.post("/api/runs", json={"scenario": "budget"}).status_code == 401
    assert c.get("/api/config", headers={"X-Atlas-Token": "wrong"}).status_code == 401
    ok = {"X-Atlas-Token": "s3cret-code"}
    assert c.get("/api/config", headers=ok).status_code == 200
    h2 = c.get("/api/health", headers=ok).json()
    assert h2["authenticated"] is True and h2["llm"]["provider"] == "mock"
    monkeypatch.delenv("ATLAS_ACCESS_TOKEN")
    assert c.get("/api/config").status_code == 200  # no token configured: local use is unchanged


def test_paid_run_cap(monkeypatch):
    from backend import main as m
    monkeypatch.setenv("ATLAS_MAX_PAID_RUNS", "0")
    monkeypatch.setattr(m, "provider_name", lambda: "anthropic")
    r = c.post("/api/runs", json={"scenario": "budget", "authorize_paid": True})
    assert r.status_code == 429 and "cap" in r.json()["detail"].lower()
    assert c.get("/api/health").json()["paid_runs"]["cap"] == 0


def test_refuses_public_host_without_token():
    import subprocess, sys, os
    env = {**os.environ, "ATLAS_HOST": "0.0.0.0", "ATLAS_ACCESS_TOKEN": ""}
    r = subprocess.run([sys.executable, "-m", "backend"], env=env, capture_output=True, text=True, timeout=20, cwd=os.path.dirname(os.path.dirname(__file__)))
    assert r.returncode != 0 and "ATLAS_ACCESS_TOKEN" in (r.stdout + r.stderr)


def test_thinking_option_only_for_models_that_accept_it():
    from backend.llm import thinking_kwargs
    assert thinking_kwargs("claude-sonnet-5-5") == {"thinking": {"type": "between_tools"}}
    assert thinking_kwargs("claude-opus-5-5") == {}
    assert thinking_kwargs("claude-haiku-5-5") == {}
