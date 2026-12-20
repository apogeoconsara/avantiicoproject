"""SQLite persistence for Atlas. One relational database; every table the agent reads or writes lives here.

Columns typed 'json' hold small lists/objects (tags, dependencies, evidence). Everything else is a plain column.
The Data Explorer edits these tables directly, so an edit changes what the agent reads on its next run.
"""
from __future__ import annotations

import json
import os
import re
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("ATLAS_DB", ROOT.parent / "data" / "atlas.db"))

# name -> {"pk": str, "cols": [(name, type)], "label": str, "group": str, "readonly": bool}
# types: text, int, real, bool, date, json
TABLES: dict[str, dict[str, Any]] = {
    "employees": {"label": "Employees", "group": "Master data", "pk": "id", "cols": [
        ("id", "text"), ("name", "text"), ("role", "text"), ("email", "text"), ("rate", "real"), ("initials", "text"), ("color", "text")]},
    "projects": {"label": "Projects", "group": "Master data", "pk": "id", "cols": [
        ("id", "text"), ("name", "text"), ("title", "text"), ("client", "text"), ("manager", "text"), ("start", "date"), ("golive", "date"),
        ("status", "text"), ("currency", "text"), ("weekly_labor_burn", "real"), ("burn_basis", "text")]},
    "tasks": {"label": "Tasks (Asana)", "group": "Work", "pk": "id", "cols": [
        ("id", "text"), ("project", "text"), ("name", "text"), ("assignee", "text"), ("due", "date"), ("status", "text"), ("pct", "int"),
        ("tags", "json"), ("depends_on", "json"), ("done_on", "date"), ("note", "text"), ("key", "text"), ("created_by", "text"), ("created", "date")]},
    "documents": {"label": "Documents (SharePoint)", "group": "Work", "pk": "id", "cols": [
        ("id", "text"), ("project", "text"), ("kind", "text"), ("name", "text"), ("site", "text"), ("modified", "date"), ("summary", "text"), ("data", "json")]},
    "budgets": {"label": "Budgets", "group": "Finance", "pk": "id", "cols": [
        ("id", "int"), ("project", "text"), ("category", "text"), ("approved", "real"), ("etc", "real"), ("etc_basis", "text")]},
    "expenses": {"label": "Expenses (ledger)", "group": "Finance", "pk": "id", "cols": [
        ("id", "text"), ("project", "text"), ("category", "text"), ("activity", "text"), ("amount", "real"), ("hours", "real"), ("date", "date"), ("rework", "bool")]},
    "commitments": {"label": "Commitments (POs)", "group": "Finance", "pk": "id", "cols": [
        ("id", "text"), ("project", "text"), ("vendor", "text"), ("amount", "real"), ("status", "text")]},
    "timesheets": {"label": "Timesheets (D365)", "group": "Time", "pk": "id", "cols": [
        ("id", "text"), ("emp", "text"), ("project", "text"), ("period_from", "date"), ("period_to", "date"), ("state", "text"),
        ("total", "real"), ("key", "text"), ("run_id", "text"), ("created", "date")]},
    "timesheet_lines": {"label": "Timesheet lines", "group": "Time", "pk": "id", "cols": [
        ("id", "int"), ("timesheet", "text"), ("date", "date"), ("task", "text"), ("activity", "text"), ("hours", "real")]},
    "time_logs": {"label": "Time logs (Asana)", "group": "Time", "pk": "id", "cols": [
        ("id", "text"), ("emp", "text"), ("date", "date"), ("task", "text"), ("activity", "text"), ("hours", "real"), ("covers", "json")]},
    "periods": {"label": "Financial periods", "group": "Time", "pk": "id", "cols": [
        ("id", "text"), ("from", "date"), ("to", "date"), ("status", "text"), ("timesheet_cutoff", "date")]},
    "calendar_events": {"label": "Calendar events (M365)", "group": "Communication", "pk": "id", "cols": [
        ("id", "text"), ("emp", "text"), ("date", "date"), ("start", "text"), ("end", "text"), ("title", "text"), ("hours", "real")]},
    "emails": {"label": "Emails (Outlook)", "group": "Communication", "pk": "id", "cols": [
        ("id", "text"), ("from_name", "text"), ("from_addr", "text"), ("to", "text"), ("time", "text"), ("importance", "text"),
        ("subject", "text"), ("body", "text"), ("data", "json")]},
    "teams_messages": {"label": "Teams messages", "group": "Communication", "pk": "id", "cols": [
        ("id", "text"), ("channel", "text"), ("team", "text"), ("from", "text"), ("time", "text"), ("text", "text"), ("key", "text"), ("run_id", "text")]},
    "risks": {"label": "Risk items (Dataverse)", "group": "Agent state", "pk": "id", "cols": [
        ("id", "text"), ("project", "text"), ("key", "text"), ("title", "text"), ("severity", "text"), ("status", "text"),
        ("detail", "text"), ("run_id", "text"), ("created", "date")]},
    "agent_memory": {"label": "Agent memory", "group": "Agent state", "pk": "id", "cols": [
        ("id", "text"), ("project", "text"), ("tags", "json"), ("created", "date"), ("source", "text"), ("text", "text")]},
    "agent_runs": {"label": "Agent runs", "group": "Agent state", "pk": "id", "readonly": True, "cols": [
        ("id", "text"), ("mode", "text"), ("provider", "text"), ("model", "text"), ("prompt", "text"), ("status", "text"), ("steps", "int"),
        ("llm_calls", "int"), ("tokens_in", "int"), ("tokens_out", "int"), ("started", "text"), ("finished", "text"), ("headline", "text"), ("error", "text")]},
    "tool_calls": {"label": "Tool calls", "group": "Agent state", "pk": "id", "readonly": True, "cols": [
        ("id", "text"), ("run_id", "text"), ("seq", "int"), ("tool", "text"), ("args", "json"), ("summary", "text"), ("response", "json"), ("ok", "bool"), ("at", "text")]},
    "approvals": {"label": "Approvals", "group": "Agent state", "pk": "id", "readonly": True, "cols": [
        ("id", "text"), ("run_id", "text"), ("status", "text"), ("approver", "text"), ("items", "json"), ("selected", "json"), ("comment", "text"),
        ("created", "text"), ("decided", "text")]},
    "audit_logs": {"label": "Audit log", "group": "Agent state", "pk": "id", "readonly": True, "cols": [
        ("id", "int"), ("run_id", "text"), ("at", "text"), ("actor", "text"), ("action", "text"), ("target", "text"), ("detail", "text")]},
}
GROUPS = ["Master data", "Work", "Finance", "Time", "Communication", "Agent state"]

_lock = threading.RLock()
_conn: sqlite3.Connection | None = None


def now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def q(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def conn() -> sqlite3.Connection:
    global _conn
    if _conn is None:
        DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        _conn = sqlite3.connect(DB_PATH, check_same_thread=False, isolation_level=None)
        _conn.row_factory = sqlite3.Row
        _conn.execute("PRAGMA journal_mode=WAL")
        _conn.execute("PRAGMA foreign_keys=OFF")
        init_schema()
        if not _conn.execute("SELECT 1 FROM employees LIMIT 1").fetchone():
            seed()
    return _conn


def close() -> None:
    global _conn
    with _lock:
        if _conn is not None:
            _conn.close()
        _conn = None


def init_schema() -> None:
    c = _conn
    assert c is not None
    for name, t in TABLES.items():
        cols = []
        for col, typ in t["cols"]:
            sql = {"text": "TEXT", "date": "TEXT", "json": "TEXT", "int": "INTEGER", "bool": "INTEGER", "real": "REAL"}[typ]
            if col == t["pk"]:
                sql += " PRIMARY KEY" + (" AUTOINCREMENT" if typ == "int" else "")
            cols.append(f"{q(col)} {sql}")
        c.execute(f"CREATE TABLE IF NOT EXISTS {q(name)} ({', '.join(cols)})")
    c.execute("CREATE TABLE IF NOT EXISTS sequences (name TEXT PRIMARY KEY, value INTEGER)")
    c.execute("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)")
    c.execute("CREATE INDEX IF NOT EXISTS ix_tasks_key ON tasks(\"key\")")
    c.execute("CREATE INDEX IF NOT EXISTS ix_tool_calls_run ON tool_calls(run_id)")
    c.execute("CREATE INDEX IF NOT EXISTS ix_audit_run ON audit_logs(run_id)")


# ---------- (de)serialisation ----------
def _enc(typ: str, v: Any) -> Any:
    if v is None or v == "":
        return None if typ in ("date", "json", "int", "real", "bool") else v
    if typ == "json":
        return v if isinstance(v, str) and v.lstrip()[:1] in "[{\"" and _is_json(v) else json.dumps(v)
    if typ == "bool":
        return 1 if v in (True, 1, "1", "true", "True") else 0
    if typ == "int":
        return int(float(v))
    if typ == "real":
        return float(v)
    return v


def _is_json(s: str) -> bool:
    try:
        json.loads(s)
        return True
    except ValueError:
        return False


def _dec(typ: str, v: Any) -> Any:
    if v is None:
        return None
    if typ == "json":
        try:
            return json.loads(v)
        except (TypeError, ValueError):
            return v
    if typ == "bool":
        return bool(v)
    return v


def row_out(table: str, row: sqlite3.Row | None) -> dict | None:
    if row is None:
        return None
    types = dict(TABLES[table]["cols"])
    return {k: _dec(types[k], row[k]) for k in row.keys() if k in types}


# ---------- generic access ----------
def query(sql: str, args: tuple = ()) -> list[sqlite3.Row]:
    with _lock:
        return conn().execute(sql, args).fetchall()


def rows(table: str, where: str = "", args: tuple = (), order: str | None = None) -> list[dict]:
    t = TABLES[table]
    sql = f"SELECT * FROM {q(table)}" + (f" WHERE {where}" if where else "") + f" ORDER BY {order or q(t['pk'])}"
    return [row_out(table, r) for r in query(sql, args)]  # type: ignore[misc]


def get(table: str, pk: Any) -> dict | None:
    r = query(f"SELECT * FROM {q(table)} WHERE {q(TABLES[table]['pk'])}=?", (pk,))
    return row_out(table, r[0]) if r else None


def insert(table: str, data: dict) -> dict:
    t = TABLES[table]
    types = dict(t["cols"])
    cols = [c for c, _ in t["cols"] if c in data and not (c == t["pk"] and types[c] == "int" and data[c] in (None, ""))]
    with _lock:
        c = conn()
        c.execute(f"INSERT INTO {q(table)} ({', '.join(q(x) for x in cols)}) VALUES ({', '.join('?' for _ in cols)})",
                  tuple(_enc(types[x], data[x]) for x in cols))
        pk = data.get(t["pk"]) if t["pk"] in cols else c.execute("SELECT last_insert_rowid()").fetchone()[0]
    return get(table, pk)  # type: ignore[return-value]


def update(table: str, pk: Any, data: dict) -> dict | None:
    t = TABLES[table]
    types = dict(t["cols"])
    cols = [c for c, _ in t["cols"] if c in data and c != t["pk"]]
    if cols:
        with _lock:
            conn().execute(f"UPDATE {q(table)} SET {', '.join(q(x) + '=?' for x in cols)} WHERE {q(t['pk'])}=?",
                           tuple(_enc(types[x], data[x]) for x in cols) + (pk,))
    return get(table, pk)


def delete(table: str, pk: Any) -> bool:
    with _lock:
        cur = conn().execute(f"DELETE FROM {q(table)} WHERE {q(TABLES[table]['pk'])}=?", (pk,))
        return cur.rowcount > 0


def count(table: str) -> int:
    return query(f"SELECT COUNT(*) n FROM {q(table)}")[0]["n"]


def next_seq(name: str, start: int) -> int:
    with _lock:
        c = conn()
        r = c.execute("SELECT value FROM sequences WHERE name=?", (name,)).fetchone()
        v = r["value"] if r else start
        c.execute("INSERT OR REPLACE INTO sequences(name,value) VALUES(?,?)", (name, v + 1))
        return v


def kv_get(k: str, default: Any = None) -> Any:
    r = query("SELECT v FROM kv WHERE k=?", (k,))
    return json.loads(r[0]["v"]) if r else default


def kv_set(k: str, v: Any) -> None:
    with _lock:
        conn().execute("INSERT OR REPLACE INTO kv(k,v) VALUES(?,?)", (k, json.dumps(v)))


def audit(run_id: str | None, actor: str, action: str, target: str, detail: str) -> dict:
    return insert("audit_logs", {"run_id": run_id, "at": now(), "actor": actor, "action": action, "target": target, "detail": detail})


# ---------- seed ----------
def seed() -> None:
    s = json.loads((ROOT / "seed.json").read_text(encoding="utf-8"))
    kv_set("today", s["today"])
    kv_set("company", s["company"])
    for e in s["employees"]:
        insert("employees", e)
    for p in s["projects"]:
        insert("projects", {**p, "weekly_labor_burn": s["burn"]["weeklyLabor"], "burn_basis": s["burn"]["basis"]})
    for t in s["tasks"]:
        insert("tasks", t)
    for d in s["documents"]:
        base = {k: d.get(k) for k in ("id", "project", "kind", "name", "site", "modified", "summary")}
        base["data"] = {k: d[k] for k in ("milestones", "risks", "cr") if k in d} or None
        insert("documents", base)
    for b in s["budgets"]:
        insert("budgets", b)
    for e in s["expenses"]:
        insert("expenses", e)
    for c in s["commitments"]:
        insert("commitments", c)
    for e in s["calendar"]:
        insert("calendar_events", e)
    for t in s["timeLogs"]:
        insert("time_logs", t)
    for t in s["timesheets"]:
        insert("timesheets", {"id": t["id"], "emp": t["emp"], "project": t["project"], "period_from": t["date"], "period_to": t["date"],
                              "state": t["state"], "total": t["hours"], "created": t["date"]})
        insert("timesheet_lines", {"timesheet": t["id"], "date": t["date"], "task": None, "activity": t["activity"], "hours": t["hours"]})
    for p in s["periods"]:
        insert("periods", {"id": p["id"], "from": p["from"], "to": p["to"], "status": p["status"], "timesheet_cutoff": p["timesheetCutoff"]})
    for m in s["teamsMessages"]:
        insert("teams_messages", {**m, "from": m["from"]})
    for m in s["emails"]:
        data = {k: m[k] for k in ("snapshot", "claimedForecast", "claimedVariance", "claimedPct", "threshold") if k in m}
        insert("emails", {"id": m["id"], "from_name": m["from"], "from_addr": m["fromAddr"], "to": m["to"], "time": m["time"],
                          "importance": m["importance"], "subject": m["subject"], "body": m["body"], "data": data})
    for m in s["memory"]:
        insert("agent_memory", m)
    # first ids handed out to new records
    c = conn()
    c.execute("DELETE FROM sequences")
    for k, v in {"task": 161, "tsh": 418, "risk": 1, "msg": 9101, "mem": 2, "run": 1, "apr": 1}.items():
        c.execute("INSERT INTO sequences(name,value) VALUES(?,?)", (k, v))


def reset() -> None:
    """Drop all data and reseed. Agent config is kept."""
    with _lock:
        c = conn()
        cfg = kv_get("agent_config")
        stats = kv_get("usage")
        for name in TABLES:
            c.execute(f"DELETE FROM {q(name)}")
        c.execute("DELETE FROM sqlite_sequence")
        c.execute("DELETE FROM kv")
        c.execute("DELETE FROM sequences")
        if cfg is not None:
            kv_set("agent_config", cfg)
        if stats is not None:
            kv_set("usage", stats)
        seed()


# ---------- snapshot: the exact shape the browser seed uses ----------
def snapshot() -> dict:
    today = kv_get("today", "2026-12-18")
    proj = rows("projects")
    docs = []
    for d in rows("documents"):
        data = d.pop("data") or {}
        docs.append({**{k: v for k, v in d.items() if v is not None}, **data})
    tasks = [{k: v for k, v in t.items() if v not in (None, "")} for t in rows("tasks")]
    for t in tasks:
        t.setdefault("tags", [])
        t.setdefault("depends_on", [])
    ts = []
    for h in rows("timesheets", "state != 'Draft'"):
        for ln in rows("timesheet_lines", "timesheet=?", (h["id"],)):
            ts.append({"id": h["id"], "emp": h["emp"], "project": h["project"], "date": ln["date"], "activity": ln["activity"],
                       "hours": ln["hours"], "state": h["state"]})
    emails = []
    for m in rows("emails"):
        d = m.pop("data") or {}
        emails.append({"id": m["id"], "from": m["from_name"], "fromAddr": m["from_addr"], "to": m["to"], "time": m["time"],
                       "importance": m["importance"], "subject": m["subject"], "body": m["body"], **d})
    p0 = proj[0] if proj else {}
    return {
        "today": today, "company": kv_get("company", ""),
        "employees": rows("employees"),
        "projects": [{k: v for k, v in p.items() if k not in ("weekly_labor_burn", "burn_basis")} for p in proj],
        "tasks": tasks, "documents": docs,
        "budgets": [{**b, "etc_basis": b["etc_basis"]} for b in rows("budgets")],
        "burn": {"project": p0.get("id"), "weeklyLabor": p0.get("weekly_labor_burn", 0), "basis": p0.get("burn_basis", "")},
        "expenses": rows("expenses"), "commitments": rows("commitments"),
        "calendar": [{**e} for e in rows("calendar_events")],
        "timeLogs": [{k: v for k, v in t.items() if v is not None} for t in rows("time_logs")],
        "timesheets": ts,
        "periods": [{"id": p["id"], "from": p["from"], "to": p["to"], "status": p["status"], "timesheetCutoff": p["timesheet_cutoff"]} for p in rows("periods")],
        "teamsMessages": rows("teams_messages"), "emails": emails,
        "memory": rows("agent_memory"),
    }


def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:60]
