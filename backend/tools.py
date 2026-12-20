"""Read tools exposed to the model, plus the deterministic calculations behind the rules_* tools.

Every tool returns a ToolResult. `evidence` items become E1, E2... for the run; the model must cite them.
No tool here writes anything. Writes only exist in policy.execute(), after human approval.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any, Callable

from . import db


@dataclass
class ToolResult:
    summary: str
    raw: Any
    evidence: list[dict] = field(default_factory=list)  # {ref, text, data?}
    count: int | None = None
    display: dict | None = None  # for rules_* tools: {title, formula, head, rows, result}


def money(n: float) -> str:
    return ("-$" if n < 0 else "$") + f"{abs(round(n)):,}"


def signed(n: float) -> str:
    return ("+" if n >= 0 else "-") + "$" + f"{abs(round(n)):,}"


def days_between(a: str, b: str) -> int:
    return (date.fromisoformat(b) - date.fromisoformat(a)).days


def today() -> str:
    return db.kv_get("today", "2026-12-18")


def emp_name(eid: str | None) -> str:
    e = db.get("employees", eid) if eid else None
    return e["name"] if e else (eid or "unassigned")


# ------------------------------------------------------------------ deterministic calculations
def forecast(project: str, delay_weeks: float = 0.0) -> dict:
    budgets = db.rows("budgets", "project=?", (project,))
    exps = db.rows("expenses", "project=?", (project,))
    comm = db.rows("commitments", "project=?", (project,))
    p = db.get("projects", project) or {}
    burn = p.get("weekly_labor_burn") or 0
    cats = []
    for b in budgets:
        actual = sum(e["amount"] for e in exps if e["category"] == b["category"])
        eac = actual + (b["etc"] or 0)
        cats.append({"category": b["category"], "approved": b["approved"], "actual": actual, "etc": b["etc"] or 0, "eac": eac,
                     "variance": eac - b["approved"], "etc_basis": b["etc_basis"]})
    tot = lambda k: sum(c[k] for c in cats)  # noqa: E731
    approved, actual, etc, eac = tot("approved"), tot("actual"), tot("etc"), tot("eac")
    rw = [e for e in exps if e["rework"]]
    rework = sum(e["amount"] for e in rw)
    var = eac - approved
    pct = 100 * var / approved if approved else 0
    delay_cost = delay_weeks * burn
    return {"cats": cats, "approved": approved, "actual": actual, "etc": etc, "eac": eac, "variance": var, "pct": pct,
            "rework_amount": rework, "rework_hours": sum(e["hours"] for e in rw), "rework_lines": [e["id"] for e in rw],
            "ex_rework_eac": eac - rework, "ex_rework_variance": eac - rework - approved,
            "ex_rework_pct": 100 * (eac - rework - approved) / approved if approved else 0,
            "weekly_burn": burn, "delay_weeks": delay_weeks, "delay_cost": delay_cost, "eac_with_delay": eac + delay_cost,
            "variance_with_delay": eac + delay_cost - approved, "commitments": sum(c["amount"] for c in comm)}


def week_days(start: str) -> list[str]:
    d0 = date.fromisoformat(start)
    return [(d0 + timedelta(days=i)).isoformat() for i in range(5)]


def reconcile(emp: str, start: str) -> list[dict]:
    """Per day: Asana logged time + meetings not already covered by a log; existing finance entries are deducted."""
    days = week_days(start)
    cal = db.rows("calendar_events", "emp=? AND date>=? AND date<=?", (emp, days[0], days[-1]))
    logs = db.rows("time_logs", "emp=? AND date>=? AND date<=?", (emp, days[0], days[-1]))
    ex = db.query(
        "SELECT t.id tid, t.state, l.date, l.activity, l.hours FROM timesheet_lines l JOIN timesheets t ON t.id=l.timesheet "
        "WHERE t.emp=? AND l.date>=? AND l.date<=?", (emp, days[0], days[-1]))
    out = []
    for d in days:
        c = [e for e in cal if e["date"] == d]
        lg = [l for l in logs if l["date"] == d]
        e = [x for x in ex if x["date"] == d]
        covered = {i for l in lg for i in (l["covers"] or [])}
        meet = sum(x["hours"] for x in c)
        meet_new = sum(x["hours"] for x in c if x["id"] not in covered)
        logged = sum(l["hours"] for l in lg)
        existing = sum(x["hours"] for x in e)
        proposed = logged + meet_new
        status = "ok"
        if logged == 0 and meet > 0:
            status = "missing"
        elif d == today():
            status = "partial"
        elif existing > 0:
            status = "existing"
        out.append({"date": d, "meetings": meet, "meetings_not_logged": meet_new, "logged": logged, "existing_in_finance": existing,
                    "proposed": proposed, "to_add": max(0, proposed - existing), "status": status,
                    "log_lines": [{"task": l["task"], "activity": l["activity"], "hours": l["hours"]} for l in lg],
                    "meeting_lines": [{"id": x["id"], "title": x["title"], "hours": x["hours"], "covered_by_log": x["id"] in covered} for x in c]})
    return out


# ------------------------------------------------------------------ tools
def teams_get_message(a: dict) -> ToolResult:
    m = db.get("teams_messages", a.get("message_id"))
    if not m:
        raise LookupError(f"Teams message {a.get('message_id')} not found")
    return ToolResult(f"Message from {emp_name(m['from'])} in {m['channel']}", m, [{"ref": f"teams:{m['id']}", "text": f"{emp_name(m['from'])} asked: \"{m['text']}\"", "data": m}], 1)


def outlook_get_email(a: dict) -> ToolResult:
    m = db.get("emails", a.get("email_id"))
    if not m:
        raise LookupError(f"Email {a.get('email_id')} not found")
    d = m.get("data") or {}
    ev = [{"ref": f"outlook:{m['id']}", "text": f"Alert \"{m['subject']}\" (snapshot {d.get('snapshot', '?')}) claims forecast {money(d.get('claimedForecast', 0))}, "
                                              f"variance {signed(d.get('claimedVariance', 0))} ({d.get('claimedPct', 0)}%), threshold {d.get('threshold', '?')}%.", "data": m}]
    return ToolResult(f"Alert from {m['from_name']}: {m['subject']}", m, ev, 1)


def asana_get_project_tasks(a: dict) -> ToolResult:
    pid = a.get("project", "P-104")
    tasks = db.rows("tasks", "project=?", (pid,))
    t0 = today()
    open_ = [t for t in tasks if t["status"] != "Done"]
    out = []
    for t in tasks:
        late = days_between(t["due"], t0) if t["status"] != "Done" and t["due"] and t["due"] < t0 else 0
        out.append({"id": t["id"], "name": t["name"], "assignee_id": t["assignee"], "assignee": emp_name(t["assignee"]), "due": t["due"], "status": t["status"],
                    "percent_complete": t["pct"], "depends_on": t["depends_on"] or [], "days_overdue": late, "note": t["note"], "tags": t["tags"] or []})
    ev = []
    for t in out:
        if t["status"] != "Done" and (t["days_overdue"] or t["status"] == "Blocked"):
            blocked = f" Blocked by {', '.join(t['depends_on'])}." if t["depends_on"] else ""
            ev.append({"ref": f"asana:{t['id']}", "text": f"{t['id']} \"{t['name']}\" ({t['assignee']}) is {t['days_overdue']} days overdue, status {t['status']}.{blocked}"
                       + (f" Note: {t['note']}" if t["note"] else ""), "data": t})
    mine = [t for t in out if t["status"] != "Done" and t["assignee_id"] == "E01"]
    if mine:
        ev.append({"ref": "asana:assigned-to-requester", "text": f"{emp_name('E01')} owns {len(mine)} open tasks: "
                   + "; ".join(f"{t['id']}{' (' + str(t['days_overdue']) + 'd late)' if t['days_overdue'] else ''}" for t in mine) + ".", "data": mine})
    return ToolResult(f"{len(tasks)} tasks · {len(open_)} open · {sum(1 for t in out if t['days_overdue'])} overdue", {"tasks": out}, ev, len(tasks))


def sharepoint_get_project_documents(a: dict) -> ToolResult:
    pid = a.get("project", "P-104")
    docs = db.rows("documents", "project=?", (pid,))
    ev = []
    for d in docs:
        data = d.get("data") or {}
        for m in data.get("milestones", []):
            if m["status"] in ("Late", "At risk"):
                ev.append({"ref": f"sharepoint:{d['id']}/{m['id']}", "text": f"Milestone {m['id']} \"{m['name']}\" due {m['due']} is {m['status']}.", "data": m})
        for r in data.get("risks", []):
            if r["status"] == "Open":
                ev.append({"ref": f"sharepoint:{d['id']}/{r['id']}", "text": f"RAID {r['id']} \"{r['title']}\" open since {r['opened']}. Mitigation: {r['mitigation']}.", "data": r})
        if "cr" in data:
            c = data["cr"]
            ev.append({"ref": f"sharepoint:{d['id']}", "text": f"{c['id']} ({money(c['amount'])}) is {c['status']}{'' if c.get('submitted') else ' and not submitted'}. {c.get('reason', '')}", "data": c})
        if d["kind"] == "sow":
            ev.append({"ref": f"sharepoint:{d['id']}", "text": f"SOW: {d['summary']}", "data": d})
    return ToolResult(f"{len(docs)} documents · plan, SOW, RAID, change requests", {"documents": docs}, ev, len(docs))


def d365_get_budget_and_costs(a: dict) -> ToolResult:
    pid = a.get("project", "P-104")
    budgets = db.rows("budgets", "project=?", (pid,))
    exps = db.rows("expenses", "project=?", (pid,))
    comm = db.rows("commitments", "project=?", (pid,))
    ev = []
    for b in budgets:
        actual = sum(e["amount"] for e in exps if e["category"] == b["category"])
        ev.append({"ref": f"d365:budget/{b['category']}", "text": f"{b['category']}: approved {money(b['approved'])}, actual posted {money(actual)}, estimate to complete {money(b['etc'] or 0)} ({b['etc_basis']}).", "data": {**b, "actual": actual}})
    rw = [e for e in exps if e["rework"]]
    if rw:
        ev.append({"ref": "d365:ledger/rework", "text": f"Rework-tagged labor is {money(sum(e['amount'] for e in rw))} ({sum(e['hours'] for e in rw):g} h) across {len(rw)} ledger lines "
                   f"({', '.join(e['id'] for e in rw)}). Latest posting {max(e['date'] for e in rw)}.", "data": rw})
    for c in comm:
        ev.append({"ref": f"d365:commitment/{c['id']}", "text": f"Open commitment {c['id']} ({c['vendor']}) {money(c['amount'])}.", "data": c})
    return ToolResult(f"{len(budgets)} budget lines · {len(exps)} ledger lines · {len(comm)} commitments", {"budgets": budgets, "expenses": exps, "commitments": comm}, ev, len(exps))


def rules_forecast(a: dict) -> ToolResult:
    pid = a.get("project", "P-104")
    dw = float(a.get("delay_weeks", 0) or 0)
    f = forecast(pid, dw)
    head = ["Category", "Approved", "Actual", "ETC", "Forecast", "Variance"]
    rows = [[c["category"], money(c["approved"]), money(c["actual"]), money(c["etc"]), money(c["eac"]), signed(c["variance"])] for c in f["cats"]]
    rows.append(["Total", money(f["approved"]), money(f["actual"]), money(f["etc"]), money(f["eac"]), signed(f["variance"])])
    result = f"Forecast {money(f['eac'])} · variance {signed(f['variance'])} ({f['pct']:+.1f}%)"
    ev = [{"ref": f"rules:forecast/{pid}", "text": f"Forecast at completion {money(f['eac'])} vs approved {money(f['approved'])}: variance {signed(f['variance'])} ({f['pct']:+.1f}%). Computed by the rules engine from ledger + ETC.", "data": f},
          {"ref": f"rules:forecast-ex-rework/{pid}", "text": f"Excluding rework ({money(f['rework_amount'])}) the forecast would be {money(f['ex_rework_eac'])} ({f['ex_rework_pct']:+.1f}%).", "data": {k: f[k] for k in ('rework_amount', 'ex_rework_eac', 'ex_rework_pct')}}]
    if dw:
        ev.append({"ref": f"rules:forecast-delay/{pid}", "text": f"If delivery slips {dw:g} more week(s) at {money(f['weekly_burn'])}/week, the forecast becomes {money(f['eac_with_delay'])} ({signed(f['variance_with_delay'])}).", "data": {k: f[k] for k in ('delay_weeks', 'delay_cost', 'eac_with_delay', 'variance_with_delay')}})
    disp = {"title": "Forecast at completion", "formula": "Forecast = Actual posted + Estimate to complete  ·  Variance = Forecast − Approved", "head": head, "rows": rows, "result": result}
    return ToolResult(result, f, ev, len(rows), disp)


def m365_get_calendar(a: dict) -> ToolResult:
    emp = a.get("employee_id", "E01")
    ev_rows = db.rows("calendar_events", "emp=? AND date>=? AND date<=?", (emp, a["from_date"], a["to_date"]), "date, start")
    tot = sum(e["hours"] for e in ev_rows)
    ev = [{"ref": f"m365:calendar/{emp}/{a['from_date']}", "text": f"{len(ev_rows)} meetings, {tot:g} h between {a['from_date']} and {a['to_date']}: "
           + "; ".join(f"{e['date'][5:]} {e['title']} ({e['hours']:g}h)" for e in ev_rows) + ".", "data": ev_rows}] if ev_rows else []
    return ToolResult(f"{len(ev_rows)} events · {tot:g} h", {"events": ev_rows}, ev, len(ev_rows))


def asana_get_time_and_completed(a: dict) -> ToolResult:
    emp = a.get("employee_id", "E01")
    logs = db.rows("time_logs", "emp=? AND date>=? AND date<=?", (emp, a["from_date"], a["to_date"]), "date")
    done = db.rows("tasks", "assignee=? AND status='Done' AND done_on>=? AND done_on<=?", (emp, a["from_date"], a["to_date"]))
    ev = []
    if logs:
        ev.append({"ref": f"asana:timelog/{emp}", "text": f"{len(logs)} time logs, {sum(l['hours'] for l in logs):g} h: "
                   + "; ".join(f"{l['date'][5:]} {l['task']} {l['activity']} {l['hours']:g}h" for l in logs) + ".", "data": logs})
    if done:
        ev.append({"ref": f"asana:completed/{emp}", "text": f"{len(done)} tasks completed: " + ", ".join(f"{t['id']} ({t['done_on'][5:]})" for t in done) + ".", "data": done})
    return ToolResult(f"{len(logs)} time logs · {len(done)} completed tasks", {"time_logs": logs, "completed_tasks": done}, ev, len(logs))


def d365_get_timesheets_and_period(a: dict) -> ToolResult:
    emp = a.get("employee_id", "E01")
    lines = db.query("SELECT t.id, t.state, t.key, l.date, l.task, l.activity, l.hours FROM timesheet_lines l JOIN timesheets t ON t.id=l.timesheet "
                     "WHERE t.emp=? AND l.date>=? AND l.date<=? ORDER BY l.date", (emp, a["from_date"], a["to_date"]))
    ent = [dict(r) for r in lines]
    per = next((p for p in db.rows("periods") if p["from"] <= a["from_date"] <= p["to"]), None)
    ev = []
    if ent:
        ev.append({"ref": f"d365:timesheet/{emp}", "text": f"{len(ent)} existing entr{'y' if len(ent) == 1 else 'ies'}, {sum(e['hours'] for e in ent):g} h: "
                   + "; ".join(f"{e['id']} {e['date'][5:]} {e['activity']} {e['hours']:g}h {e['state']}" for e in ent) + ".", "data": ent})
    if per:
        ev.append({"ref": f"d365:period/{per['id']}", "text": f"Financial period {per['id']} is {per['status']}; timesheet cutoff {per['timesheet_cutoff']}.", "data": per})
    return ToolResult(f"{len(ent)} existing entries · period {per['id'] + ' ' + per['status'] if per else 'not found'}", {"entries": ent, "period": per}, ev, len(ent))


def rules_reconcile_timesheet(a: dict) -> ToolResult:
    emp, start = a.get("employee_id", "E01"), a["week_start"]
    days = reconcile(emp, start)
    head = ["Day", "Meetings", "Logged", "In finance", "Proposed", "To add", "Status"]
    rows = [[d["date"][5:], f"{d['meetings']:g}", f"{d['logged']:g}", f"{d['existing_in_finance']:g}", f"{d['proposed']:g}", f"{d['to_add']:g}", d["status"]] for d in days]
    missing = [d["date"] for d in days if d["status"] == "missing"]
    total = sum(d["to_add"] for d in days)
    result = f"{total:g} h to add · {len(missing)} day(s) need input" + (f": {', '.join(missing)}" if missing else "")
    ev = [{"ref": f"rules:reconcile/{emp}/{start}", "text": f"Reconciled week {start}: {total:g} h to add. " + ("Missing information for " + ", ".join(missing) + "." if missing else "No gaps."), "data": days}]
    for d in days:
        if d["status"] == "missing":
            ev.append({"ref": f"rules:gap/{d['date']}", "text": f"{d['date']}: {d['meetings']:g} h of meetings but no recorded task time and no finance entry.", "data": d})
        if d["status"] == "partial":
            ev.append({"ref": f"rules:partial/{d['date']}", "text": f"{d['date']} is today: the day is not finished, so its hours are provisional.", "data": d})
    disp = {"title": "Reconcile week", "formula": "Proposed = Asana logged time + meetings not already covered by a log  ·  To add = Proposed − hours already in finance", "head": head, "rows": rows, "result": result}
    return ToolResult(result, {"days": days, "total_to_add": total, "missing_days": missing}, ev, len(days), disp)


def dataverse_recall_memory(a: dict) -> ToolResult:
    pid = a.get("project", "P-104")
    mem = db.rows("agent_memory", "project=?", (pid,))
    ev = [{"ref": f"dataverse:memory/{m['id']}", "text": f"Memory {m['id']} ({m['created']}): {m['text']}", "data": m} for m in mem[-4:]]
    return ToolResult(f"{len(mem)} memory notes for {pid}", {"memories": mem}, ev, len(mem))


# name -> (fn, node, layer, description, input_schema)
def _s(props: dict, req: list[str]) -> dict:
    return {"type": "object", "properties": props, "required": req}


_P = {"project": {"type": "string", "description": "Project id, e.g. P-104"}}
_RNG = {"employee_id": {"type": "string", "description": "Employee id, e.g. E01"}, "from_date": {"type": "string", "description": "YYYY-MM-DD"}, "to_date": {"type": "string", "description": "YYYY-MM-DD"}}

READ_TOOLS: dict[str, dict] = {
    "teams_get_message": dict(fn=teams_get_message, node="teams", layer="sys", description="Read a Teams message by id.", schema=_s({"message_id": {"type": "string"}}, ["message_id"])),
    "outlook_get_email": dict(fn=outlook_get_email, node="outlook", layer="sys", description="Read an Outlook email by id (alerts).", schema=_s({"email_id": {"type": "string"}}, ["email_id"])),
    "asana_get_project_tasks": dict(fn=asana_get_project_tasks, node="asana", layer="sys", description="List all tasks of a project with owners, due dates, status, dependencies and days overdue.", schema=_s(_P, ["project"])),
    "sharepoint_get_project_documents": dict(fn=sharepoint_get_project_documents, node="sharepoint", layer="sys", description="Read the project plan milestones, SOW summary, RAID log and change requests.", schema=_s(_P, ["project"])),
    "d365_get_budget_and_costs": dict(fn=d365_get_budget_and_costs, node="d365", layer="sys", description="Read approved budget lines, posted ledger expenses (incl. rework tags) and open commitments from Dynamics 365. Does not compute forecasts.", schema=_s(_P, ["project"])),
    "rules_forecast": dict(fn=rules_forecast, node="policy", layer="det", description="Deterministic forecast at completion, variance, rework split and optional delay sensitivity. Use this instead of doing arithmetic.", schema=_s({**_P, "delay_weeks": {"type": "number", "description": "Optional extra weeks of delay to price at the weekly burn"}}, ["project"])),
    "m365_get_calendar": dict(fn=m365_get_calendar, node="m365", layer="sys", description="Read an employee's meetings between two dates.", schema=_s(_RNG, ["employee_id", "from_date", "to_date"])),
    "asana_get_time_and_completed": dict(fn=asana_get_time_and_completed, node="asana", layer="sys", description="Read an employee's Asana time logs and completed tasks between two dates.", schema=_s(_RNG, ["employee_id", "from_date", "to_date"])),
    "d365_get_timesheets_and_period": dict(fn=d365_get_timesheets_and_period, node="d365", layer="sys", description="Read existing Dynamics 365 timesheet entries and the financial period status.", schema=_s(_RNG, ["employee_id", "from_date", "to_date"])),
    "rules_reconcile_timesheet": dict(fn=rules_reconcile_timesheet, node="policy", layer="det", description="Deterministic weekly reconciliation of meetings, logged time and existing finance entries. Returns days that still need information.", schema=_s({"employee_id": {"type": "string"}, "week_start": {"type": "string", "description": "Monday, YYYY-MM-DD"}}, ["employee_id", "week_start"])),
    "dataverse_recall_memory": dict(fn=dataverse_recall_memory, node="dataverse", layer="sys", description="Recall the agent's memory notes about a project.", schema=_s(_P, ["project"])),
}

ALLOWED_KINDS = ["create_asana_task", "log_dataverse_risk", "post_teams_reply", "create_timesheet_draft"]

CONTROL_TOOLS: dict[str, dict] = {
    "declare_plan": dict(description="Declare your execution plan before gathering evidence. 3-7 short steps.", schema=_s({"items": {"type": "array", "items": _s({"title": {"type": "string"}, "node": {"type": "string", "description": "teams|outlook|sharepoint|asana|m365|d365|dataverse|policy|human"}}, ["title"])}}, ["items"])),
    "ask_user": dict(description="Ask the requesting employee ONE narrow question for information that no tool can provide. Use at most once.", schema=_s({"question": {"type": "string"}, "why": {"type": "string"}, "fields": {"type": "array", "items": _s({"id": {"type": "string"}, "label": {"type": "string"}, "type": {"type": "string", "enum": ["number", "text"]}, "min": {"type": "number"}, "max": {"type": "number"}, "default": {}}, ["id", "label", "type"])}}, ["question", "fields"])),
    "submit_findings": dict(description="Submit what you found, separated into facts, hypotheses and recommendations. Facts and recommendations MUST cite evidence ids (E1, E2...) from tool results. Uncited recommendations are discarded.", schema=_s({k: {"type": "array", "items": _s({"text": {"type": "string"}, "cites": {"type": "array", "items": {"type": "string"}}}, ["text"])} for k in ("facts", "hypotheses", "recommendations")}, ["facts", "recommendations"])),
    "propose_actions": dict(description="Propose changes for human approval. You cannot execute them. Each needs a reason ('because') and evidence ids. Allowed kinds: create_asana_task {title, assignee_id, due_date, description}, log_dataverse_risk {title, severity: Low|Medium|High, detail}, post_teams_reply {text}, create_timesheet_draft {employee_id, week_start, lines:[{date, task, activity, hours}]}.", schema=_s({"actions": {"type": "array", "items": _s({"kind": {"type": "string"}, "title": {"type": "string"}, "because": {"type": "string"}, "cites": {"type": "array", "items": {"type": "string"}}, "params": {"type": "object"}}, ["kind", "title", "because", "cites", "params"])}}, ["actions"])),
    "finish": dict(description="Finish the run with a one-line headline, a short summary and (optionally) one memory note worth keeping.", schema=_s({"headline": {"type": "string"}, "summary": {"type": "string"}, "memory_note": {"type": "string"}}, ["headline", "summary"])),
}


def anthropic_tool_specs(cfg: dict) -> list[dict]:
    """Only tools whose system is authorised in the Agent Builder are offered to the model."""
    specs = []
    for name, t in READ_TOOLS.items():
        if t["node"] != "policy" and not cfg["tools"].get(t["node"], False):
            continue
        specs.append({"name": name, "description": t["description"], "input_schema": t["schema"]})
    for name, t in CONTROL_TOOLS.items():
        if name == "propose_actions" and cfg["writeMode"] == "readonly":
            continue
        specs.append({"name": name, "description": t["description"], "input_schema": t["schema"]})
    return specs
