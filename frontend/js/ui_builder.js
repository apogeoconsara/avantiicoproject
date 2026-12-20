/* Atlas — Agent Builder. Every field is saved to the backend config (and the browser) and changes the next run. */
(function (A) {
  'use strict';
  const { esc, $, $$ } = A;
  const KINDS = [['create_asana_task', 'Create Asana task', 'asana'], ['log_dataverse_risk', 'Log Dataverse risk', 'dataverse'], ['post_teams_reply', 'Reply in Teams', 'teams'], ['create_timesheet_draft', 'Save D365 timesheet draft', 'd365']];
  const HARD = ['post_timesheet', 'approve_payment', 'change_budget', 'post_journal'];
  const TOOLS = [['teams', 'Microsoft Teams', 'Requests, approvals, replies'], ['outlook', 'Outlook', 'Finance alert mailbox'], ['sharepoint', 'SharePoint', 'Plan, SOW, RAID, change requests'], ['asana', 'Asana', 'Tasks, dependencies, time logs'],
    ['m365', 'Microsoft 365', 'Calendar via Graph'], ['d365', 'Dynamics 365 F&O', 'Budget, ledger, timesheets'], ['flow', 'Power Automate', 'The only path to a write'], ['dataverse', 'Dataverse', 'Memory, runs, risks, audit']];
  const TRIG = [['teams', 'Teams request'], ['outlook', 'Outlook alert'], ['schedule', 'Weekly schedule']];
  let d = null, dirty = false;

  const snap = () => {
    const b = A.getBuilder(), c = A.cfg;
    return JSON.parse(JSON.stringify({ name: b.name, description: b.description, instructions: b.instructions, objectives: b.objectives, model: b.model, knowledge: b.knowledge, rules: b.rules,
      maxHoursPerDay: b.maxHoursPerDay, maxTurns: b.maxTurns, maxTokens: b.maxTokens, security: b.security, tools: c.tools, triggers: c.triggers, memory: c.memory, writeMode: c.writeMode, thresholdPct: c.thresholdPct, maxSteps: c.maxSteps, maxSeconds: c.maxSeconds }));
  };
  const lines = (t) => t.split('\n').map((x) => x.trim()).filter(Boolean);
  const tag = (l, v) => `<span class="aff"><i class="${l ? 'on' : ''}">Local</i><i class="${v ? 'on' : ''}">Live</i></span>`;
  const sec = (title, sub, aff, body) => `<section class="bcard"><header><div><h3>${title}</h3><p>${sub}</p></div>${aff || ''}</header>${body}</section>`;
  const sw = (id, on, label, small) => `<label class="sw-row"><span class="swt"><b>${label}</b>${small ? `<small>${small}</small>` : ''}</span><span class="switch"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><i></i></span></label>`;
  const num = (id, label, v, min, max, step, hint) => `<label class="fld"><span>${label}</span><input type="number" id="${id}" value="${v}" min="${min}" max="${max}" step="${step || 1}"><small>${hint || ''}</small></label>`;

  function render() {
    const root = $('#view-builder'); if (!root) return;
    if (!d) d = snap();
    const live = A.backend.state === 'online';
    const denied = new Set(d.security.denyKinds);
    root.innerHTML = `<div class="vw-h"><div><h2>Agent Builder</h2><p>Define Atlas. Saved changes alter the next run: instructions, tools, triggers, thresholds and limits are read by the agent loop on every run.</p></div>
      <div class="vw-acts"><span class="dirty" id="bDirty" ${dirty ? '' : 'hidden'}>Unsaved changes</span><span class="sync ${live ? 'ok' : ''}">${live ? 'Saved to backend database' : 'Backend offline: saved in this browser only'}</span>
      <button class="btn" id="bReset">Reset to defaults</button><button class="btn" id="bDiscard">Discard</button><button class="btn primary" id="bSave">Save changes</button></div></div>
      <p class="fine err" id="bErr" hidden></p>
      <div class="legend-aff"><span class="aff"><i class="on">Local</i></span> used by Local Simulation · <span class="aff"><i class="on">Live</i></span> used by the Live AI Agent (backend). Fields marked Live only reach the model.</div>
      <div class="bgrid">
      ${sec('Identity', 'Who the agent is.', tag(1, 1), `<label class="fld"><span>Name</span><input id="f_name" value="${esc(d.name)}" maxlength="60"></label><label class="fld"><span>Description</span><textarea id="f_desc" rows="2" maxlength="400">${esc(d.description)}</textarea></label>
        <label class="fld"><span>Model (Live only)</span><input id="f_model" value="${esc(d.model)}" maxlength="80"><small>Local Simulation runs no model. The Live agent calls this model through the backend.</small></label>`)}
      ${sec('System instructions', 'The standing prompt the model receives on every run.', tag(1, 1), `<textarea id="f_instr" rows="12" maxlength="6000" class="mono">${esc(d.instructions)}</textarea><small class="fine">Instructions guide the model. Safety does not depend on them: policies below are enforced in code.</small>`)}
      ${sec('Business objectives', 'One per line. Shown in Agent Configuration and given to the model.', tag(1, 1), `<textarea id="f_obj" rows="4">${esc(d.objectives.join('\n'))}</textarea>`)}
      ${sec('Business rules', 'One per line. Given to the model as rules. The ones with a threshold are also enforced by the rules engine.', tag(1, 1), `<textarea id="f_rules" rows="4">${esc(d.rules.join('\n'))}</textarea>`)}
      ${sec('Knowledge', 'Sources the agent may cite. One per line.', tag(1, 1), `<textarea id="f_know" rows="3">${esc(d.knowledge.join('\n'))}</textarea>`)}
      ${sec('Triggers', 'Events Atlas reacts to. A disabled trigger means the event is ignored.', tag(1, 1), TRIG.map(([k, t]) => sw('t_' + k, d.triggers[k], t)).join(''))}
      ${sec('Tools and systems', 'Least privilege: a system that is off is not offered to the model and is blocked by POL-01.', tag(1, 1), TOOLS.map(([k, t, s]) => sw('k_' + k, d.tools[k], t, s)).join(''))}
      ${sec('Memory', 'Lets Atlas recall and write project notes in Dataverse.', tag(1, 1), sw('f_mem', d.memory, 'Agent memory enabled'))}
      ${sec('Approval policy', 'Thresholds the rules engine applies. The model cannot change them.', tag(1, 1), `<label class="fld"><span>Write mode</span><select id="f_wm"><option value="approval" ${d.writeMode === 'approval' ? 'selected' : ''}>Propose, human approves, flow executes</option><option value="readonly" ${d.writeMode === 'readonly' ? 'selected' : ''}>Read-only: no proposals at all</option></select></label>
        ${num('f_thr', 'Variance threshold (%)', d.thresholdPct, 0, 100, 0.5, 'At or above this the Delivery Lead approves and a risk is flagged (POL-03).')}${num('f_mh', 'Max hours per day on a timesheet', d.maxHoursPerDay, 1, 24, 0.5, 'Includes hours already in Dynamics 365 (POL-05).')}`)}
      ${sec('Security policies', 'What the agent may even propose. Posting, payments and budget changes are denied by design and cannot be enabled.', tag(1, 1),
        `<div class="kinds">${KINDS.map(([k, t, app]) => sw('a_' + k, !denied.has(k), t, '<span class="bico xs">' + A.brand[app] + '</span> ' + k)).join('')}</div>
        <div class="hard">${HARD.map((k) => `<span class="lock">${A.ui.lock}${k}</span>`).join('')}<small>Hard-denied (POL-02)</small></div>${sw('f_cite', d.security.requireCitations, 'Require evidence for every recommendation', 'POL-06. Uncited recommendations are dropped.')}`)}
      ${sec('Limits', 'Enforced outside the model. A run that hits a limit stops and writes nothing more.', tag(1, 1),
        `${num('f_steps', 'Max steps', d.maxSteps, 3, 100, 1, 'Visible agent steps (tool calls, calculations, approvals).')}${num('f_secs', 'Max agent seconds', d.maxSeconds, 10, 900, 10, 'Human waiting time is not counted.')}${num('f_turns', 'Max model calls (Live)', d.maxTurns, 2, 40, 1, '')}${num('f_tok', 'Token budget per run (Live)', d.maxTokens, 2000, 400000, 1000, 'Input + output tokens. The run stops when exceeded.')}`)}
      </div>`;
    wire();
  }

  function read() {
    const g = (id) => $('#' + id);
    const n = { ...d };
    n.name = g('f_name').value.trim(); n.description = g('f_desc').value.trim(); n.model = g('f_model').value.trim(); n.instructions = g('f_instr').value.trim();
    n.objectives = lines(g('f_obj').value); n.rules = lines(g('f_rules').value); n.knowledge = lines(g('f_know').value);
    n.triggers = {}; TRIG.forEach(([k]) => { n.triggers[k] = g('t_' + k).checked; });
    n.tools = {}; TOOLS.forEach(([k]) => { n.tools[k] = g('k_' + k).checked; });
    n.memory = g('f_mem').checked; n.writeMode = g('f_wm').value;
    n.thresholdPct = parseFloat(g('f_thr').value); n.maxHoursPerDay = parseFloat(g('f_mh').value);
    n.maxSteps = parseInt(g('f_steps').value, 10); n.maxSeconds = parseInt(g('f_secs').value, 10); n.maxTurns = parseInt(g('f_turns').value, 10); n.maxTokens = parseInt(g('f_tok').value, 10);
    n.security = { requireCitations: g('f_cite').checked, denyKinds: HARD.concat(KINDS.filter(([k]) => !g('a_' + k).checked).map(([k]) => k)) };
    return n;
  }
  function check(n) {
    const rng = (v, lo, hi, name) => (!(v >= lo && v <= hi) ? `${name} must be between ${lo} and ${hi}.` : '');
    return [!n.name && 'Name cannot be empty.', !n.instructions && 'Instructions cannot be empty.', !n.model && 'Model cannot be empty.', rng(n.thresholdPct, 0, 100, 'Variance threshold'), rng(n.maxHoursPerDay, 1, 24, 'Max hours per day'),
      rng(n.maxSteps, 3, 100, 'Max steps'), rng(n.maxSeconds, 10, 900, 'Max agent seconds'), rng(n.maxTurns, 2, 40, 'Max model calls'), rng(n.maxTokens, 2000, 400000, 'Token budget')].filter(Boolean)[0] || '';
  }
  function wire() {
    const mark = () => { dirty = true; $('#bDirty').hidden = false; };
    $$('#view-builder input, #view-builder textarea, #view-builder select').forEach((el) => el.addEventListener('input', mark));
    $('#bSave').addEventListener('click', async () => {
      const n = read(), err = check(n), box = $('#bErr');
      if (err) { box.hidden = false; box.textContent = err; return; }
      if (A.engine.running) { box.hidden = false; box.textContent = 'A run is in progress. Wait for it to finish, then save.'; return; }
      box.hidden = true;
      const prev = JSON.stringify(snap());
      const b = A.getBuilder();
      ['name', 'description', 'instructions', 'objectives', 'model', 'knowledge', 'rules', 'maxHoursPerDay', 'maxTurns', 'maxTokens', 'security'].forEach((k) => { b[k] = n[k]; });
      ['tools', 'triggers', 'memory', 'writeMode', 'thresholdPct', 'maxSteps', 'maxSeconds'].forEach((k) => { A.cfg[k] = n[k]; });
      A.saveCfg();
      try { await A.api.pushConfig(); }
      catch (e) { box.hidden = false; box.textContent = 'The backend rejected this: ' + e.message; return; }
      d = snap(); dirty = false; render(); A.leftInit(); A.centerRefresh();
      A.toast(A.backend.state === 'online' ? 'Saved. Atlas uses this from its next run.' : 'Saved in this browser. The backend is offline, so Live runs are unavailable.');
      void prev;
    });
    $('#bDiscard').addEventListener('click', () => { d = snap(); dirty = false; render(); });
    $('#bReset').addEventListener('click', async () => {
      if (!confirm('Restore the default agent configuration?')) return;
      A.cfg.builder = A.builderDefaults(); const D = A.defaults || {};
      ['tools', 'triggers', 'memory', 'writeMode', 'thresholdPct', 'maxSteps', 'maxSeconds'].forEach((k) => { if (D[k] !== undefined) A.cfg[k] = JSON.parse(JSON.stringify(D[k])); });
      A.cfg.outages = {}; A.saveCfg();
      if (A.backend.state === 'online') { try { await A.api.post('/api/config/reset', {}); } catch (e) { /* ignore */ } }
      d = snap(); dirty = false; render(); A.leftInit(); A.centerRefresh(); A.toast('Defaults restored.');
    });
  }
  A.views.builder = () => { d = dirty ? d : snap(); render(); };
})(window.Atlas = window.Atlas || {});
