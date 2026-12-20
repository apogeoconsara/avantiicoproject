"""Agent configuration: what the Agent Builder edits. Stored in SQLite, read on every run (so edits change real behaviour)."""
from __future__ import annotations

import copy
import os
from typing import Any

from . import db

TOOL_KEYS = ["teams", "outlook", "sharepoint", "asana", "m365", "d365", "flow", "dataverse"]

DEFAULT_INSTRUCTIONS = """You are Atlas, the AI Project Operations Agent of Northwind Consulting.
You help employees understand project status, budget and time-tracking, and you prepare actions for a human to approve.

How you work:
1. Understand the request. Call declare_plan first with a short plan.
2. Gather evidence ONLY by calling tools. Never state a figure that did not come from a tool result.
3. Do not do arithmetic yourself. Use the rules_* tools for forecasts and timesheet reconciliation.
4. Separate FACTS (cite evidence ids), HYPOTHESES (clearly unproven) and RECOMMENDATIONS (each must cite evidence). Submit them with submit_findings.
5. If a single piece of information is missing and cannot be derived, call ask_user once with the narrowest question.
6. Propose changes with propose_actions. You cannot write to any system yourself: every proposal is validated by the rules engine and approved by a named human before a deterministic flow executes it.
7. Finish with finish(). Keep rationales short, factual and tied to evidence ids."""

DEFAULTS: dict[str, Any] = {
    "name": "Atlas",
    "description": "AI Project Operations Agent. Reads project, finance and calendar systems, reasons over the evidence and proposes actions for human approval.",
    "instructions": DEFAULT_INSTRUCTIONS,
    "objectives": [
        "Keep delivery risks visible and owned.",
        "Detect budget variance early and recommend corrective actions.",
        "Reduce time-entry effort while keeping finance data accurate.",
    ],
    "model": os.environ.get("ATLAS_MODEL", "claude-sonnet-5-5"),
    "triggers": {"teams": True, "outlook": True, "schedule": True},
    "tools": {k: True for k in TOOL_KEYS},
    "knowledge": ["Orion SOW v3", "Orion project plan", "Orion RAID log", "Finance policy FP-12"],
    "memory": True,
    "rules": [
        "Forecast variance at or above the threshold flags a risk and needs Delivery Lead approval.",
        "Timesheets are drafts only. The employee confirms and submits.",
        "Never duplicate a task, risk or message that already exists.",
    ],
    "thresholdPct": 5,
    "maxHoursPerDay": 24,
    "writeMode": "approval",
    "maxSteps": 30,
    "maxSeconds": 180,
    "maxTurns": 14,
    "maxTokens": 60000,
    "security": {"denyKinds": ["post_timesheet", "approve_payment", "change_budget", "post_journal"], "requireCitations": True},
}


def get() -> dict:
    stored = db.kv_get("agent_config") or {}
    return _merge(copy.deepcopy(DEFAULTS), stored)


def _merge(base: dict, over: dict) -> dict:
    for k, v in over.items():
        if k in base and isinstance(base[k], dict) and isinstance(v, dict):
            base[k] = _merge(base[k], v)
        elif k in base:
            base[k] = v
    return base


def validate(patch: dict) -> dict:
    """Coerce and bound every field. Raises ValueError on a bad value so the UI can show it."""
    out: dict[str, Any] = {}
    s = lambda k, mx: str(patch[k]).strip()[:mx]  # noqa: E731
    for k, mx in (("name", 60), ("description", 400), ("instructions", 6000), ("model", 80)):
        if k in patch:
            out[k] = s(k, mx)
            if not out[k]:
                raise ValueError(f"{k} cannot be empty")
    for k in ("objectives", "knowledge", "rules"):
        if k in patch:
            if not isinstance(patch[k], list):
                raise ValueError(f"{k} must be a list")
            out[k] = [str(x).strip()[:300] for x in patch[k] if str(x).strip()][:20]
    for k, lo, hi in (("thresholdPct", 0, 100), ("maxHoursPerDay", 1, 24), ("maxSteps", 3, 100), ("maxSeconds", 10, 900),
                      ("maxTurns", 2, 40), ("maxTokens", 2000, 400000)):
        if k in patch:
            try:
                v = float(patch[k])
            except (TypeError, ValueError):
                raise ValueError(f"{k} must be a number") from None
            if not lo <= v <= hi:
                raise ValueError(f"{k} must be between {lo} and {hi}")
            out[k] = v if k in ("thresholdPct", "maxHoursPerDay") else int(v)
    if "memory" in patch:
        out["memory"] = bool(patch["memory"])
    if "writeMode" in patch:
        if patch["writeMode"] not in ("approval", "readonly"):
            raise ValueError("writeMode must be 'approval' or 'readonly'")
        out["writeMode"] = patch["writeMode"]
    for k, keys in (("tools", TOOL_KEYS), ("triggers", ["teams", "outlook", "schedule"])):
        if k in patch:
            if not isinstance(patch[k], dict):
                raise ValueError(f"{k} must be an object")
            out[k] = {x: bool(patch[k].get(x, True)) for x in keys}
    if "security" in patch and isinstance(patch["security"], dict):
        sec = patch["security"]
        out["security"] = {"denyKinds": [str(x) for x in sec.get("denyKinds", [])][:30], "requireCitations": bool(sec.get("requireCitations", True))}
    return out


def save(patch: dict) -> dict:
    clean = validate(patch)
    cur = db.kv_get("agent_config") or {}
    cur.update(clean)
    db.kv_set("agent_config", cur)
    db.audit(None, "Agent Builder", "config.updated", "agent_config", ", ".join(sorted(clean)))
    return get()


def reset() -> dict:
    db.kv_set("agent_config", {})
    db.audit(None, "Agent Builder", "config.reset", "agent_config", "defaults restored")
    return get()
