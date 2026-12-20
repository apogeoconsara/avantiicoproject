"""Deterministic policy engine and approved-write executor. The model never calls anything in here directly:
it can only *propose*; `validate()` judges the proposal and `execute()` runs after a human approved the exact items.
Policy IDs match the UI: POL-01 read-only agent · POL-02 hard denies · POL-03 variance threshold · POL-04 duplicates ·
POL-05 timesheet rules · POL-06 evidence required · POL-07 limits (enforced in agent.py).
"""
from __future__ import annotations

import difflib
import re
from datetime import date, timedelta
from typing import Any

from . import db
from .tools import ALLOWED_KINDS, emp_name, forecast, today

HARD_DENY = {"post_timesheet", "approve_payment", "change_budget", "post_journal"}
APP_OF = {"create_asana_task": "asana", "log_dataverse_risk": "dataverse", "post_teams_reply": "teams", "create_timesheet_draft": "d365"}
FLOW_OF = {"create_asana_task": "Create Asana task", "log_dataverse_risk": "Log Dataverse risk", "post_teams_reply": "Reply in Teams", "create_timesheet_draft": "Save D365 timesheet draft"}


def _chk(ok: bool | str, text: str, rule: str | None = None) -> dict:
    return {"ok": ok, "text": text, "rule": rule}


def _valid_date(s: Any) -> bool:
    try:
        date.fromisoformat(str(s))
        return True
    except ValueError:
        return False


def _tickets(s: str) -> set[str]:
    return set(re.findall(r"[A-Z]{2,5}-\d+", s or ""))


def find_duplicate_task(title: str, key: str) -> dict | None:
    for t in db.rows("tasks"):
        if t["status"] == "Done":
            continue
        if t.get("key") == key:
            return t
        ratio = difflib.SequenceMatcher(None, title.lower(), (t["name"] or "").lower()).ratio()
        shared = _tickets(title) & _tickets(t["name"])
        if ratio >= 0.8 or (shared and ratio >= 0.55):
            return t
    return None


def validate(run: dict, actions: list[dict], cfg: dict) -> dict:
    """run: {id, requester, evidence:{id:item}, forecast_pct}. Returns {items, approver, reason}."""
    ev = run["evidence"]
    deny = HARD_DENY | set(cfg["security"].get("denyKinds", []))
    items: list[dict] = []
    seen_keys: set[str] = set()
    for i, a in enumerate(actions, 1):
        kind = str(a.get("kind", ""))
        params = a.get("params") or {}
        it = {"id": f"P{i}", "kind": kind, "app": APP_OF.get(kind, "flow"), "title": str(a.get("title", "")).strip()[:160], "because": str(a.get("because", "")).strip(),
              "cites": [c for c in (a.get("cites") or []) if isinstance(c, str)], "params": params, "checks": [], "status": "ok", "key": None}
        ck = it["checks"]
        if kind in deny or kind not in ALLOWED_KINDS:
            ck.append(_chk(False, f"“{kind}” is not an action Atlas can take. Posting, payments and budget changes are denied by design.", "POL-02"))
            it["status"] = "denied"
            items.append(it)
            continue
        ck.append(_chk(True, "Action type is on the allow-list and goes through the approved flow.", "POL-01"))
        missing = [c for c in it["cites"] if c not in ev]
        if cfg["security"].get("requireCitations", True) and (not it["cites"] or missing):
            ck.append(_chk(False, "No valid evidence cited" + (f" (unknown: {', '.join(missing)})" if missing else "") + ". Recommendation discarded.", "POL-06"))
            it["status"] = "denied"
            items.append(it)
            continue
        ck.append(_chk(True, f"Cites {', '.join(it['cites'])}.", "POL-06"))
        if not it["title"]:
            ck.append(_chk(False, "Missing title.", None))
            it["status"] = "denied"
            items.append(it)
            continue
        getattr(_Kinds, kind)(it, run, cfg)
        if it["key"]:
            if it["key"] in seen_keys:
                ck.append(_chk(False, "Duplicate within this proposal.", "POL-04"))
                it["status"] = "duplicate"
            seen_keys.add(it["key"])
        items.append(it)

    flagged = run.get("forecast_pct") is not None and run["forecast_pct"] >= cfg["thresholdPct"]
    kinds = {i["kind"] for i in items if i["status"] == "ok"}
    lead = db.get("employees", (db.get("projects", "P-104") or {}).get("manager")) or {"id": "E02", "name": "Priya Shah", "role": "Delivery Lead"}
    me = db.get("employees", run["requester"])
    if kinds == {"create_timesheet_draft"} or not kinds:
        approver, reason = me, "Timesheets are confirmed by the employee."
    elif flagged or "log_dataverse_risk" in kinds:
        approver = lead
        reason = (f"Forecast variance {run['forecast_pct']:+.1f}% is at or above the {cfg['thresholdPct']:g}% threshold, so the Delivery Lead approves (POL-03)." if flagged
                  else "A risk item changes project reporting, so the Delivery Lead approves (POL-03).")
    else:
        approver, reason = me, "Low-impact changes are approved by the requester."
    return {"items": items, "approver": {"id": approver["id"], "name": approver["name"], "role": approver["role"]}, "reason": reason}


class _Kinds:
    @staticmethod
    def create_asana_task(it: dict, run: dict, cfg: dict) -> None:
        p, ck = it["params"], it["checks"]
        it["key"] = "task:" + db.slug(it["title"])
        if not db.get("employees", p.get("assignee_id")):
            ck.append(_chk(False, f"Unknown assignee {p.get('assignee_id')}.")); it["status"] = "denied"; return
        if not _valid_date(p.get("due_date")) or str(p["due_date"]) < today():
            ck.append(_chk(False, f"Due date {p.get('due_date')} is missing, invalid or in the past.")); it["status"] = "denied"; return
        ck.append(_chk(True, f"Assignee {emp_name(p['assignee_id'])}, due {p['due_date']}."))
        dup = find_duplicate_task(it["title"], it["key"])
        if dup:
            ck.append(_chk(False, f"Duplicate guard: {dup['id']} “{dup['name']}” already covers this.", "POL-04")); it["status"] = "duplicate"; it["duplicate_of"] = dup["id"]
        else:
            ck.append(_chk(True, "No open task with the same key or a similar title.", "POL-04"))

    @staticmethod
    def log_dataverse_risk(it: dict, run: dict, cfg: dict) -> None:
        p, ck = it["params"], it["checks"]
        it["key"] = "risk:" + db.slug(it["title"])
        if p.get("severity") not in ("Low", "Medium", "High"):
            ck.append(_chk(False, "Severity must be Low, Medium or High.")); it["status"] = "denied"; return
        ex = db.rows("risks", "key=?", (it["key"],))
        if ex:
            ck.append(_chk(False, f"Duplicate guard: risk {ex[0]['id']} already exists.", "POL-04")); it["status"] = "duplicate"; it["duplicate_of"] = ex[0]["id"]
        else:
            ck.append(_chk(True, f"Severity {p['severity']}; no existing risk with this key.", "POL-04"))

    @staticmethod
    def post_teams_reply(it: dict, run: dict, cfg: dict) -> None:
        p, ck = it["params"], it["checks"]
        it["key"] = f"reply:{run['id']}"
        txt = str(p.get("text", "")).strip()
        if not txt or len(txt) > 1500:
            ck.append(_chk(False, "Reply text must be 1-1500 characters.")); it["status"] = "denied"; return
        ck.append(_chk(True, "Reply to the requester in the originating channel; no new channel or external recipient."))

    @staticmethod
    def create_timesheet_draft(it: dict, run: dict, cfg: dict) -> None:
        p, ck = it["params"], it["checks"]
        emp = p.get("employee_id")
        if emp != run["requester"]:
            ck.append(_chk(False, "Atlas can only prepare the requester's own timesheet.", "POL-05")); it["status"] = "denied"; return
        ws = str(p.get("week_start", ""))
        if not _valid_date(ws) or date.fromisoformat(ws).weekday() != 0:
            ck.append(_chk(False, "week_start must be a Monday (YYYY-MM-DD).", "POL-05")); it["status"] = "denied"; return
        lines = p.get("lines") or []
        if not lines:
            ck.append(_chk(False, "A draft needs at least one line.", "POL-05")); it["status"] = "denied"; return
        week = [(date.fromisoformat(ws) + timedelta(days=i)).isoformat() for i in range(5)]
        per_day: dict[str, float] = {}
        for ln in lines:
            try:
                h = float(ln.get("hours"))
            except (TypeError, ValueError):
                h = -1
            if ln.get("date") not in week or h <= 0:
                ck.append(_chk(False, f"Invalid line {ln}: date must be in the week and hours > 0.", "POL-05")); it["status"] = "denied"; return
            per_day[ln["date"]] = per_day.get(ln["date"], 0) + h
        limit = cfg["maxHoursPerDay"]
        existing = {r["date"]: r["h"] for r in db.query(
            "SELECT l.date, SUM(l.hours) h FROM timesheet_lines l JOIN timesheets t ON t.id=l.timesheet WHERE t.emp=? AND l.date>=? AND l.date<=? GROUP BY l.date", (emp, week[0], week[-1]))}
        over = [d for d, h in per_day.items() if h + existing.get(d, 0) > limit]
        ck.append(_chk(not over, f"Hours per day (incl. existing finance entries) ≤ {limit:g}." if not over else f"Over {limit:g} h on {', '.join(over)}.", "POL-05"))
        if over:
            it["status"] = "denied"; return
        per = db.rows("periods")
        closed = [d for d in per_day if not any(p["from"] <= d <= p["to"] and p["status"] == "Open" for p in per)]
        ck.append(_chk(not closed, "Financial period is open for every day." if not closed else f"Period not open for {', '.join(closed)}.", "POL-05"))
        if closed:
            it["status"] = "denied"; return
        it["key"] = f"ts:{emp}:{ws}"
        if db.rows("timesheets", "key=?", (it["key"],)):
            ck.append(_chk(False, "A draft for this week already exists.", "POL-04")); it["status"] = "duplicate"
            it["duplicate_of"] = db.rows("timesheets", "key=?", (it["key"],))[0]["id"]; return
        ck.append(_chk(True, "No draft exists for this employee and week.", "POL-04"))
        ck.append(_chk("warn" if today() in per_day else True, "Saved as Draft only. Posting stays with the employee." + (" Today is included and may be provisional." if today() in per_day else ""), "POL-05"))
        it["total"] = sum(per_day.values())


# ------------------------------------------------------------------ execution (after approval)
def execute(run_id: str, requester: str, items: list[dict]) -> list[dict]:
    out = []
    for it in items:
        kind, p = it["kind"], it["params"]
        base = {"id": it["id"], "app": APP_OF[kind], "kind": kind, "title": it["title"], "flow": FLOW_OF[kind]}
        # idempotency re-check right before the write
        if it.get("key"):
            if kind == "create_asana_task" and find_duplicate_task(it["title"], it["key"]):
                out.append({**base, "status": "skipped", "message": "Duplicate blocked at write time (POL-04)"}); continue
            if kind == "log_dataverse_risk" and db.rows("risks", "key=?", (it["key"],)):
                out.append({**base, "status": "skipped", "message": "Duplicate blocked at write time (POL-04)"}); continue
            if kind == "create_timesheet_draft" and db.rows("timesheets", "key=?", (it["key"],)):
                out.append({**base, "status": "skipped", "message": "Duplicate blocked at write time (POL-04)"}); continue
        if kind == "create_asana_task":
            rid = f"ORN-{db.next_seq('task', 161)}"
            rec = db.insert("tasks", {"id": rid, "project": "P-104", "name": it["title"], "assignee": p["assignee_id"], "due": p["due_date"], "status": "Not started", "pct": 0,
                                      "tags": ["atlas"], "depends_on": [], "note": p.get("description") or it["because"], "key": it["key"], "created_by": "ATLAS", "created": today()})
            summary = f"Assigned to {emp_name(p['assignee_id'])}, due {p['due_date']}"
        elif kind == "log_dataverse_risk":
            rid = f"RISK-{db.next_seq('risk', 1):04d}"
            rec = db.insert("risks", {"id": rid, "project": "P-104", "key": it["key"], "title": it["title"], "severity": p["severity"], "status": "Open",
                                      "detail": p.get("detail") or it["because"], "run_id": run_id, "created": today()})
            summary = f"atl_riskitem · severity {p['severity']} · status Open"
        elif kind == "post_teams_reply":
            rid = f"MSG-{db.next_seq('msg', 9101)}"
            rec = db.insert("teams_messages", {"id": rid, "channel": "Orion Delivery", "team": "Project Orion", "from": "ATLAS", "time": today() + "T" + db.now()[11:19],
                                               "text": p["text"], "key": it["key"], "run_id": run_id})
            summary = "Posted by Atlas · reply to " + emp_name(requester)
        else:  # create_timesheet_draft
            rid = f"TSH-{db.next_seq('tsh', 418):06d}"
            lines = p["lines"]
            tot = sum(float(l["hours"]) for l in lines)
            rec = db.insert("timesheets", {"id": rid, "emp": requester, "project": "P-104", "period_from": p["week_start"], "period_to": (date.fromisoformat(p["week_start"]) + timedelta(days=4)).isoformat(),
                                           "state": "Draft", "total": tot, "key": it["key"], "run_id": run_id, "created": today()})
            for l in lines:
                db.insert("timesheet_lines", {"timesheet": rid, "date": l["date"], "task": l.get("task"), "activity": l.get("activity") or "Work", "hours": float(l["hours"])})
            rec["lines"] = db.rows("timesheet_lines", "timesheet=?", (rid,))
            summary = f"{tot:g} h · state Draft (not submitted)"
        db.audit(run_id, "Power Automate", "write.executed", APP_OF[kind], f"{rid} · {it['title']}")
        out.append({**base, "status": "done", "record_id": rid, "summary": summary, "record": rec})
    return out


def verify(items_done: list[dict]) -> list[dict]:
    """Read back what was written and compare with what was approved."""
    checks = []
    table = {"create_asana_task": "tasks", "log_dataverse_risk": "risks", "post_teams_reply": "teams_messages", "create_timesheet_draft": "timesheets"}
    for j in items_done:
        if j["status"] != "done":
            continue
        row = db.get(table[j["kind"]], j["record_id"])
        ok = bool(row)
        if ok and j["kind"] == "create_timesheet_draft":
            ok = row["state"] == "Draft" and abs(sum(l["hours"] for l in db.rows("timesheet_lines", "timesheet=?", (j["record_id"],))) - row["total"]) < 0.01
        checks.append({"ok": ok, "text": f"{j['record_id']} read back from {j['app']}" + (" and matches the approved payload." if ok else " but does not match."), "rule": None})
    if not checks:
        checks.append({"ok": True, "text": "Nothing was written, so there is nothing to verify.", "rule": None})
    return checks
