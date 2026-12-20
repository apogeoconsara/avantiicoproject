"""TEST DOUBLE. A scripted stand-in for the model so the backend loop, policy engine, approvals and UI can be tested
without paid API calls. It is NOT Claude and the UI labels it as such. It only exists when ATLAS_LLM=mock.
It reads tool results like a model would (evidence ids come from the results), but its plan is fixed per request type.
"""
from __future__ import annotations

import json
import re
from typing import Any

from .llm import LLMResponse


def _tu(i: int, name: str, **inp: Any) -> dict:
    return {"type": "tool_use", "id": f"mock_{i}_{name}", "name": name, "input": inp}


class MockLLM:
    provider = "mock"

    def __init__(self, model: str):
        self.model = "mock-test-double"

    async def create(self, system: str, messages: list[dict], tools: list[dict], max_tokens: int = 2000) -> LLMResponse:
        prompt = messages[0]["content"]
        memo, calls = self._memo(messages)
        turn = sum(1 for m in messages if m["role"] == "assistant")
        kind = self._kind(prompt)
        steps = {"health": self._health, "budget": self._budget, "timesheet": self._timesheet}[kind]
        blocks = steps(turn, memo, prompt)
        return LLMResponse(blocks, "tool_use" if any(b["type"] == "tool_use" for b in blocks) else "end_turn", 900 + 140 * turn, 120 + 40 * len(blocks))

    # ---- helpers
    @staticmethod
    def _kind(p: str) -> str:
        s = p.lower()
        if "timesheet" in s or "time entries" in s or "weekly schedule" in s:
            return "timesheet"
        if "budget" in s or "forecast" in s:
            return "budget"
        return "health"

    @staticmethod
    def _memo(messages: list[dict]) -> tuple[dict, list]:
        names: dict[str, str] = {}
        memo: dict[str, Any] = {}
        calls = []
        for m in messages[1:]:
            if m["role"] == "assistant":
                for b in m["content"]:
                    if b["type"] == "tool_use":
                        names[b["id"]] = b["name"]
                        calls.append(b)
            else:
                for b in m["content"]:
                    if b.get("type") == "tool_result":
                        try:
                            memo[names[b["tool_use_id"]]] = json.loads(b["content"])
                        except (ValueError, KeyError):
                            memo[names.get(b["tool_use_id"], "?")] = {"text": b.get("content")}
        return memo, calls

    @staticmethod
    def ev(memo: dict, tool: str, ref_prefix: str) -> str | None:
        for e in (memo.get(tool) or {}).get("evidence", []):
            if e["ref"].startswith(ref_prefix):
                return e["id"]
        return None

    def cites(self, memo: dict, *pairs: tuple[str, str]) -> list[str]:
        return [x for x in (self.ev(memo, t, r) for t, r in pairs) if x]

    # ---- scenario 1: project health
    def _health(self, turn: int, memo: dict, prompt: str, final: bool = True) -> list[dict]:
        if turn == 0:
            return [{"type": "text", "text": "I'll gather evidence from Asana, SharePoint, finance and memory."},
                    _tu(0, "declare_plan", items=[{"title": "Recall what I already know", "node": "dataverse"}, {"title": "Read tasks and dependencies", "node": "asana"},
                                                  {"title": "Read plan, RAID and change requests", "node": "sharepoint"}, {"title": "Check budget exposure", "node": "d365"},
                                                  {"title": "Propose corrective actions for approval", "node": "human"}]),
                    _tu(0, "dataverse_recall_memory", project="P-104"), _tu(0, "asana_get_project_tasks", project="P-104"), _tu(0, "sharepoint_get_project_documents", project="P-104")]
        if turn == 1:
            return [_tu(1, "d365_get_budget_and_costs", project="P-104"), _tu(1, "rules_forecast", project="P-104")]
        if turn == 2:
            c = self.cites
            facts = [{"text": "Client sign-off ORN-118 is overdue and blocks the retest chain ORN-112 → ORN-130.", "cites": c(memo, ("asana_get_project_tasks", "asana:ORN-118"), ("asana_get_project_tasks", "asana:ORN-112"))},
                     {"text": "The requester owns several open tasks and two are late.", "cites": c(memo, ("asana_get_project_tasks", "asana:assigned-to-requester"))},
                     {"text": "The UAT retest milestone is at risk.", "cites": c(memo, ("sharepoint_get_project_documents", "sharepoint:DOC-PLAN/M3"))},
                     {"text": "The forecast exceeds the approved budget.", "cites": c(memo, ("rules_forecast", "rules:forecast/"))}]
            hyp = [{"text": "Weekly chasing is not enough; the sponsor may need to be engaged directly.", "cites": c(memo, ("dataverse_recall_memory", "dataverse:memory"))}]
            recs = [{"text": "Escalate ORN-118 to the client sponsor.", "cites": c(memo, ("asana_get_project_tasks", "asana:ORN-118"))},
                    {"text": "Log a schedule and budget risk and agree a UAT re-baseline.", "cites": c(memo, ("sharepoint_get_project_documents", "sharepoint:DOC-PLAN/M3"), ("rules_forecast", "rules:forecast/"))}]
            return [_tu(2, "submit_findings", facts=facts, hypotheses=hyp, recommendations=recs)]
        if turn == 3:
            c = self.cites
            f = (memo.get("rules_forecast") or {}).get("data") or {}
            pct = f.get("pct", 0)
            ev_chain = c(memo, ("asana_get_project_tasks", "asana:ORN-118"), ("asana_get_project_tasks", "asana:ORN-112"))
            ev_m3 = c(memo, ("sharepoint_get_project_documents", "sharepoint:DOC-PLAN/M3"))
            ev_fc = c(memo, ("rules_forecast", "rules:forecast/"))
            acts = [
                {"kind": "create_asana_task", "title": "Escalate ORN-118 sign-off to client sponsor", "because": "ORN-118 is overdue and blocks the retest chain; weekly chasing has not unblocked it.",
                 "cites": ev_chain, "params": {"assignee_id": "E02", "due_date": "2026-12-21", "description": "Escalate to Tom Becker (Fabrikam) with the retest dependency chain."}},
                {"kind": "create_asana_task", "title": "Agree UAT retest re-baseline with Fabrikam", "because": "M3 is at risk while ORN-112 is blocked.",
                 "cites": ev_m3 + ev_chain[:1], "params": {"assignee_id": "E01", "due_date": "2026-12-21"}},
                {"kind": "create_asana_task", "title": "Chase client sign-off on retest data (ORN-118)", "because": "Keep the client aware of the dependency.",
                 "cites": ev_chain[:1], "params": {"assignee_id": "E02", "due_date": "2026-12-21"}},
                {"kind": "log_dataverse_risk", "title": "Orion: schedule and budget exposure", "because": f"M3 at risk and forecast variance {pct:+.1f}%.",
                 "cites": ev_m3 + ev_fc, "params": {"severity": "High", "detail": f"UAT retest at risk; forecast variance {pct:+.1f}% vs approved budget."}},
                {"kind": "post_teams_reply", "title": "Reply in the Orion Delivery thread", "because": "Close the loop with the requester.", "cites": ev_chain + ev_m3 + ev_fc,
                 "params": {"text": f"Orion status: UAT retest (M3) is at risk because ORN-118 (client sign-off) is overdue and blocks ORN-112 → ORN-130. Forecast variance is {pct:+.1f}%. I proposed an escalation, a re-baseline task and a risk item for approval."}}]
            return [_tu(3, "propose_actions", actions=acts)]
        if final:
            return [_tu(4, "finish", headline="Orion is at risk: client sign-off blocks the UAT retest chain.", summary="Evidence gathered from Asana, SharePoint and finance. Approved actions were executed by the flow.", memory_note="Orion: ORN-118 escalation to the sponsor proposed on 2026-12-18.")]
        return []

    # ---- scenario 2: budget alert
    def _budget(self, turn: int, memo: dict, prompt: str) -> list[dict]:
        if turn == 0:
            return [_tu(0, "declare_plan", items=[{"title": "Read the alert", "node": "outlook"}, {"title": "Read approved budget and ledger", "node": "d365"}, {"title": "Compute the forecast", "node": "policy"}, {"title": "Propose measures", "node": "human"}]),
                    _tu(0, "outlook_get_email", email_id="EML-3301")]
        if turn == 1:
            return [_tu(1, "d365_get_budget_and_costs", project="P-104"), _tu(1, "rules_forecast", project="P-104", delay_weeks=1), _tu(1, "asana_get_project_tasks", project="P-104")]
        if turn == 2:
            c = self.cites
            facts = [{"text": "The alert's snapshot is stale: the ledger already shows a higher forecast.", "cites": c(memo, ("outlook_get_email", "outlook:"), ("rules_forecast", "rules:forecast/"))},
                     {"text": "Rework-tagged labor drives the overrun.", "cites": c(memo, ("d365_get_budget_and_costs", "d365:ledger/rework"))}]
            hyp = [{"text": "Part of the rework may be client-driven scope that a change request could recover.", "cites": c(memo, ("d365_get_budget_and_costs", "d365:ledger/rework"))}]
            recs = [{"text": "Log a budget risk and review the forecast with Finance.", "cites": c(memo, ("rules_forecast", "rules:forecast/"))}]
            return [_tu(2, "submit_findings", facts=facts, hypotheses=hyp, recommendations=recs)]
        if turn == 3:
            c = self.cites
            f = (memo.get("rules_forecast") or {}).get("data") or {}
            ev_fc = c(memo, ("rules_forecast", "rules:forecast/"))
            acts = [{"kind": "log_dataverse_risk", "title": "Orion: forecast above approved budget", "because": f"Forecast {f.get('pct', 0):+.1f}% vs threshold.", "cites": ev_fc,
                     "params": {"severity": "High", "detail": "Rework drives the variance; alert snapshot is stale."}},
                    {"kind": "create_asana_task", "title": "Review Orion forecast overrun with Finance", "because": "Variance is above the approval threshold.", "cites": ev_fc,
                     "params": {"assignee_id": "E02", "due_date": "2026-12-22"}},
                    {"kind": "post_teams_reply", "title": "Notify the requester", "because": "Close the loop.", "cites": ev_fc,
                     "params": {"text": f"Budget alert checked: ledger forecast is ${f.get('eac', 0):,.0f} ({f.get('pct', 0):+.1f}%), above the alert's snapshot. I proposed a risk item and a finance review task."}}]
            return [_tu(3, "propose_actions", actions=acts)]
        return [_tu(4, "finish", headline="Forecast exceeds budget by more than the alert said.", summary="Recomputed from the ledger; measures approved and executed.", memory_note="Orion: alert snapshot was stale; real forecast higher.")]

    # ---- scenario 3: timesheet
    def _timesheet(self, turn: int, memo: dict, prompt: str, final: bool = True) -> list[dict]:
        if turn == 0 or (turn >= 1 and not memo.get("m365_get_calendar")):
            return [_tu(0, "declare_plan", items=[{"title": "Read calendar, time logs and existing entries", "node": "m365"}, {"title": "Reconcile the week", "node": "policy"}, {"title": "Ask only for what is missing", "node": "human"}, {"title": "Prepare the draft for confirmation", "node": "d365"}]),
                    _tu(0, "m365_get_calendar", employee_id="E01", from_date="2026-12-14", to_date="2026-12-18"),
                    _tu(0, "asana_get_time_and_completed", employee_id="E01", from_date="2026-12-14", to_date="2026-12-18"),
                    _tu(0, "d365_get_timesheets_and_period", employee_id="E01", from_date="2026-12-14", to_date="2026-12-18")]
        if not memo.get("rules_reconcile_timesheet"):
            return [_tu(1, "rules_reconcile_timesheet", employee_id="E01", week_start="2026-12-14")]
        rec = memo["rules_reconcile_timesheet"]["data"]
        missing = rec.get("missing_days", [])
        if missing and not memo.get("ask_user"):
            return [_tu(2, "ask_user", question=f"{missing[0]} has meetings but no recorded work. How many hours of other work did you do, and on which task?",
                        why="Only this day cannot be derived from calendar, Asana or finance.",
                        fields=[{"id": "hours", "label": "Other work hours", "type": "number", "min": 0, "max": 24, "default": 4.5},
                                {"id": "task", "label": "Task", "type": "text", "default": "ORN-109"}])]
        if not memo.get("propose_actions"):
            ans = memo.get("ask_user") or {}
            lines: list[dict] = []
            entries = (memo.get("d365_get_timesheets_and_period") or {}).get("data", {}).get("entries", [])
            for d in rec["days"]:
                items: list[dict] = [{"task": l["task"], "activity": l["activity"], "hours": l["hours"]} for l in d["log_lines"]]
                mt = sum(x["hours"] for x in d["meeting_lines"] if not x["covered_by_log"])
                if mt:
                    items.append({"task": None, "activity": "Project meetings", "hours": mt})
                if d["status"] == "missing":
                    items.append({"task": ans.get("task", "ORN-109"), "activity": "Other work", "hours": float(ans.get("hours", 0))})
                ex = d["existing_in_finance"]
                if ex and items:
                    tgt = next((i for i in items if any(e["activity"] == i["activity"] for e in entries if e["date"] == d["date"])), max(items, key=lambda i: i["hours"]))
                    tgt["hours"] = round(tgt["hours"] - ex, 2)
                lines += [{"date": d["date"], **i} for i in items if i["hours"] > 0]
            cites = self.cites(memo, ("rules_reconcile_timesheet", "rules:reconcile/"), ("d365_get_timesheets_and_period", "d365:period/"))
            return [_tu(3, "propose_actions", actions=[{"kind": "create_timesheet_draft", "title": "Save timesheet draft for Dec 14-18", "because": "Reconciled from calendar, Asana and existing finance entries.",
                                                       "cites": cites, "params": {"employee_id": "E01", "week_start": "2026-12-14", "lines": lines}}])]
        if final:
            return [_tu(4, "finish", headline="Timesheet draft prepared for your confirmation.", summary="Draft saved in Dynamics 365 (not submitted).", memory_note="Weekly timesheet: Wednesday needed manual input.")]
        return []
