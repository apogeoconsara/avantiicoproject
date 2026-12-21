/* Atlas — right panel: Live Agent Activity. Renders the agent's work as it happens. */
(function (A) {
  'use strict';
  const { esc, bus, $, $$, h } = A;
  const E = () => A.engine;
  const STAGES = [['objective', 'Objective'], ['plan', 'Plan'], ['tool', 'Tool'], ['observation', 'Observe'], ['reeval', 'Re-eval'], ['action', 'Action'], ['verify', 'Verify'], ['memory', 'Memory']];
  const LAY = { ai: ['AI agent', 'ai'], det: ['Deterministic', 'det'], human: ['Human', 'human'], sys: ['Event', 'sys'] };
  let visited = new Set(), stage = null, feed, stick = true, elapsedT = 0;
  const els = {};

  const lay = (l) => `<span class="lay lay-${LAY[l][1]}">${LAY[l][0]}</span>`;
  const evChip = (id) => { const r = E().run, e = r && r.evidence[id]; return `<button class="ev" data-ev="${id}" title="${esc(e ? e.text : id)}">${id}</button>`; };
  const cites = (arr, rule) => ((arr || []).map(evChip).join('') + (rule ? `<code class="rule">${rule}</code>` : ''));
  const dot = (b) => {
    if (b.kind === 'event') return `<span class="rdot sys"><span class="bico sm">${A.brand[b.node] || A.brand.flow}</span></span>`;
    if (b.kind === 'tool' || b.kind === 'memory') return `<span class="rdot sys"><span class="bico sm">${A.brand[A.nodes[b.node].icon]}</span></span>`;
    if (b.kind === 'exec') return `<span class="rdot det"><span class="bico sm">${A.brand.flow}</span></span>`;
    if (b.kind === 'error') return `<span class="rdot err">${A.ui.warn}</span>`;
    const ic = { ai: 'sparkle', det: 'cog', human: 'user', sys: 'info' }[b.layer];
    return `<span class="rdot ${b.layer}">${A.ui[ic]}</span>`;
  };
  const head = (b, title, extra) => `<div class="hd"><b>${title}</b>${lay(b.layer)}${extra || ''}<time>${b.t || ''}</time></div>`;
  const appIcon = (a) => `<span class="bico sm">${A.brand[a === 'audit' ? 'policy' : a] || ''}</span>`;
  const cksvg = { true: A.ui.check, warn: A.ui.warn, false: A.ui.x };

  const R = {
    event: (b) => head(b, esc(b.title)) + `<div class="bd"><div class="quote">${esc(b.quote)}</div><div class="sub">${esc(b.detail)}</div></div>`,
    objective: (b) => head(b, esc(b.title)) + `<div class="bd"><p class="obj-t">${esc(b.text)}</p><dl class="kv tight">${b.fields.map(([k, v], i) => `<dt>${esc(k)}</dt><dd style="--i:${i}">${esc(v)}</dd>`).join('')}</dl></div>`,
    plan: (b) => head(b, 'Execution plan') + `<div class="bd"><ol class="plan">${b.items.map((p, i) => `<li data-pid="${p.id}" class="p-${p.status}" style="--i:${i}"><span class="pi"></span><span class="pt">${esc(p.text)}</span>${p.node ? `<span class="bico xs">${A.brand[A.nodes[p.node].icon]}</span>` : ''}</li>`).join('')}</ol></div>`,
    tool: (b) => {
      const n = A.nodes[b.node], st = { running: ['Running', 'run'], ok: ['OK', 'ok'], retry: ['Retrying', 'warn'], failed: ['Failed', 'err'], denied: ['Blocked', 'err'] }[b.status];
      const args = Object.entries(b.args || {}).map(([k, v]) => `<i>${esc(k)}</i>=<s>${esc(typeof v === 'string' ? '"' + v + '"' : v)}</s>`).join(', ');
      return head(b, `${esc(n.short)} <span class="fn">${esc(b.fn)}</span>`, `<span class="stt stt-${st[1]}">${st[1] === 'run' ? '<i class="spin"></i>' : ''}${st[0]}${b.count != null && b.status === 'ok' ? ' · ' + b.count + ' records' : ''}</span>`)
        + `<div class="bd"><div class="call"><code>${esc(n.short.toLowerCase().replace(/\s+/g, '_'))}.${esc(b.fn)}(${args})</code><small>${b.tc}</small></div>${b.message ? `<div class="msgline ${b.status}">${A.ui[b.status === 'denied' ? 'lock' : 'warn']}${esc(b.message)}</div>` : ''}
        ${b.status === 'ok' ? `<div class="obs"><b>Observation</b> ${esc(b.summary)}<button class="lnk" data-tc="${b.tc}">Inspect data</button></div><div class="evs"><div class="evh">Evidence collected</div>${(b.evidence || []).map((e, i) => `<div class="evr" style="--i:${i}">${evChip(e.id)}<span>${esc(e.text)}</span></div>`).join('')}</div>` : ''}</div>`;
    },
    calc: (b) => head(b, esc(b.title)) + `<div class="bd"><div class="formula">${esc(b.formula)}</div><div class="tw"><table class="tbl sm"><thead><tr>${b.head.map((x) => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${b.rows.map((r, i) => `<tr style="--i:${i}" class="${/^Total/.test(r[0]) ? 'tot' : ''}">${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div><div class="res"><b>Result</b> ${esc(b.result)} ${cites(b.cites)}</div></div>`,
    validate: (b) => head(b, esc(b.title)) + `<div class="bd"><ul class="checks">${b.checks.map((c, i) => `<li class="ck ck-${c.ok}" style="--i:${i}"><span>${cksvg[c.ok]}</span><span class="ct">${esc(c.text)}</span>${c.rule ? `<code class="rule">${c.rule}</code>` : ''}</li>`).join('')}</ul></div>`,
    reeval: (b) => head(b, 'Re-evaluation: the plan changes with the evidence') + `<div class="bd"><div class="rv"><b>Observed</b><ul>${b.observed.map((o) => `<li>${esc(o)}</li>`).join('')}</ul></div><div class="rv"><b>Gap</b><p>${esc(b.gap)}</p></div><div class="rv"><b>Change</b><p>${esc(b.change)}</p></div>${(b.add || []).length ? `<div class="added">${b.add.map((a) => `<span class="plus">+ ${esc(a.text)}</span>`).join('')}</div>` : ''}</div>`,
    findings: (b) => {
      const grp = (t, ic, arr, cls) => arr.length ? `<div class="fg fg-${cls}"><div class="fgh"><span>${A.ui[ic]}</span>${t}</div>${arr.map((f, i) => `<div class="fi" style="--i:${i}"><span class="ft">${esc(f.text)}</span><span class="fc">${cites(f.cites)}</span></div>`).join('')}</div>` : '';
      return head(b, 'Findings') + `<div class="bd">${grp('Facts · verified in the data', 'check', b.facts, 'fact')}${grp('Hypotheses · not proven', 'info', b.hypotheses, 'hyp')}${grp('Recommendations', 'route', b.recs, 'rec')}${b.dropped ? `<div class="msgline warn">${A.ui.warn}${b.dropped} recommendation(s) dropped: no evidence cited (POL-06)</div>` : ''}</div>`;
    },
    decision: (b) => head(b, esc(b.title)) + `<div class="bd">${b.items.map((it, i) => `<div class="dec" style="--i:${i}"><div class="dh">${appIcon(it.app)}<b>${esc(it.title)}</b></div>${it.owner ? `<small>${esc(it.owner)} · due ${esc(A.fmtDate(it.due))}</small>` : ''}<ul>${it.because.map((x) => `<li><span class="bc">Because</span> ${esc(x.text)} ${cites(x.cites, x.rule)}</li>`).join('')}</ul></div>`).join('')}</div>`,
    approval: (b) => {
      const done = b.status !== 'pending', ro = b.status === 'readonly';
      const items = b.items.map((it) => `<label class="ai ${done ? 'locked' : ''}"><input type="checkbox" data-it="${it.id}" ${done ? (b.selected || []).includes(it.id) ? 'checked' : '' : 'checked'} ${done ? 'disabled' : ''}><span class="bico sm">${A.brand[it.app]}</span><span class="at"><b>${esc(it.title)}</b><small>${esc(it.detail)}</small><em>${esc(it.why)}</em><span class="fc">${cites(it.cites)}</span></span></label>`).join('');
      const table = b.table ? `<div class="tw"><table class="tbl sm d3"><thead><tr>${b.table.head.map((x) => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${b.table.rows.map((r) => `<tr class="${r[0] === 'Total' ? 'tot' : ''}">${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '';
      const res = done ? `<div class="decided d-${b.status}">${b.status === 'approved' ? A.ui.check : b.status === 'rejected' ? A.ui.x : A.ui.lock}<span>${ro ? 'Read-only mode: nothing will be executed' : `${b.status === 'approved' ? 'Approved' : 'Rejected'} by <b>${esc(b.decidedBy)}</b> · ${(b.selected || []).length} of ${b.items.length} item(s)${b.comment ? ' · “' + esc(b.comment) + '”' : ''}`}</span></div>` : '';
      return `<div class="hd"><b>${esc(b.title)}</b>${lay('human')}<time>${b.t}</time></div><div class="bd"><div class="tcard ${done ? 'done' : 'live'}"><div class="tch"><span class="bico sm">${A.brand.teams}</span><b>Atlas · Approval request</b><code>${b.aprId}</code></div>
        <p class="who">Approver: <b>${esc(b.approver.name)}</b> <small>${esc(b.approver.role)}</small>${done ? '' : '<small class="demo"> · you act as the approver in this demo</small>'}</p><p class="why"><span>${A.ui.shield}</span>${esc(b.reason)}</p>${b.summary ? `<p class="sumry">${esc(b.summary)}</p>` : ''}${table}<div class="ais">${items}</div>
        ${done ? res : `<textarea class="cmt" placeholder="Comment for the audit trail (optional)" rows="1"></textarea><div class="acts"><button class="btn primary" data-act="approve">Approve selected</button><button class="btn" data-act="reject">Reject</button></div><p class="fine">Uncheck an item to remove it: that is a recorded exception. Approval is bound to exactly what is shown here.</p>`}</div></div>`;
    },
    ask: (b) => {
      const done = b.status === 'answered';
      return head(b, esc(b.title)) + `<div class="bd"><div class="tcard ${done ? 'done' : 'live'}"><div class="tch"><span class="bico sm">${A.brand.teams}</span><b>Atlas · Question for ${esc(b.who)}</b></div><p class="q">${esc(b.question)}</p>
        ${done ? `<div class="decided d-approved">${A.ui.check}<span>Answered: ${b.answers.hours != null && b.answers.task != null ? `<b>${esc(b.answers.hours)} h</b> on <b>${esc(b.answers.task)}</b>` : Object.entries(b.answers).map(([k, v]) => `<b>${esc(v)}</b> (${esc(k)})`).join(' · ')}</span></div>` : `<p class="why"><span>${A.ui.info}</span>${esc(b.why)}</p><div class="flds">${b.fields.map((f) => f.type === 'select' ? `<label>${esc(f.label)}<select data-f="${f.id}">${f.options.map(([v, t]) => `<option value="${esc(v)}" ${v === f.value ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>` : f.type === 'text' ? `<label>${esc(f.label)}<input data-f="${f.id}" type="text" maxlength="60" value="${esc(f.value)}"></label>` : `<label>${esc(f.label)}<input data-f="${f.id}" type="number" min="${f.min}" max="${f.max}" step="${f.step}" value="${f.value}"></label>`).join('')}</div><div class="acts"><button class="btn primary" data-act="answer">Send answer</button></div><p class="fine err" hidden></p>`}</div></div>`;
    },
    exec: (b) => head(b, 'Executing approved actions') + `<div class="bd"><div class="flowl">${A.ui.shield}<span>${esc(b.flow)}</span></div><ul class="jobs">${b.jobs.map((j) => `<li class="j-${j.status}"><span class="bico sm">${A.brand[j.app]}</span><span class="jt">${esc(j.title)}<small>${esc(j.message || '')}</small></span><span class="jst">${j.status === 'running' ? '<i class="spin"></i>' : ''}${j.id ? `<code>${esc(j.id)}</code>` : esc(j.status)}</span></li>`).join('')}</ul>${b.message ? `<div class="msgline warn">${A.ui.warn}${esc(b.message)}</div>` : ''}</div>`,
    memory: (b) => head(b, 'Memory updated', b.status === 'ok' ? `<span class="stt stt-ok">${esc(b.memId)}</span>` : '') + `<div class="bd"><div class="mnote"><span class="bico sm">${A.brand.dataverse}</span><span>${esc(b.text)}</span></div>${b.message ? `<div class="msgline warn">${A.ui.warn}${esc(b.message)}</div>` : ''}</div>`,
    error: (b) => `<div class="hd"><b>${esc(b.title)}</b><span class="lay lay-err">Stopped</span><time>${b.t || ''}</time></div><div class="bd"><div class="errcard"><p>${esc(b.message)}</p>${b.recoverable ? `<div class="acts"><button class="btn primary" data-act="retry">Retry step</button><button class="btn" data-act="restart">Restart run</button></div><p class="fine">Retry works once the fault is cleared under Agent configuration → Connected tools.</p>` : b.resolved ? `<p class="fine">Operator chose: ${esc(b.resolved)}</p>` : b.final ? `<p class="fine">${b.noActions ? 'No write was executed.' : 'Writes executed before the stop remain recorded.'}</p><div class="acts"><button class="btn" data-act="restart">Restart run</button></div>` : ''}</div></div>`,
    outcome: (b) => {
      const tot = b.counts.ai + b.counts.det + b.counts.human + b.counts.sys || 1, seg = (k, c) => b.counts[k] ? `<i class="sg sg-${c}" style="flex:${b.counts[k]}" title="${b.counts[k]} steps"></i>` : '';
      return head(b, 'Final outcome') + `<div class="bd"><p class="headline">${esc(b.headline)}</p><p class="osum">${esc(b.summary)}</p>
        <button class="btn primary chatbtn" data-chat>${appIcon('teams')}<span>View the result as a Teams chat</span></button>
        <div class="whl">Where the result lives <small>click to open the simulated app</small></div><div class="arts">${b.artifacts.map((a, i) => `<button class="art" data-art="${i}" style="--i:${i}">${appIcon(a.app)}<span class="ai2"><b>${esc(a.id)}</b><small>${esc(a.title)}</small><em>${esc(a.summary || '')}</em></span><span class="ico">${A.ui.link}</span></button>`).join('')}</div>
        ${b.gaps.length ? `<div class="msgline warn">${A.ui.warn}Coverage gaps: ${esc(b.gaps.join('; '))}</div>` : ''}
        <div class="stats"><div class="bar">${seg('ai', 'ai')}${seg('det', 'det')}${seg('human', 'human')}${seg('sys', 'sys')}</div><div class="lgd"><span><i class="sg sg-ai"></i>${b.counts.ai} AI</span><span><i class="sg sg-det"></i>${b.counts.det} deterministic</span><span><i class="sg sg-human"></i>${b.counts.human} human</span><span><i class="sg sg-sys"></i>${b.counts.sys} event</span><span class="grow"></span><span>${b.steps} steps · ${b.audit} audit entries</span></div></div></div>`;
    }
  };

  function build(b, anim) {
    const el = h(`<div class="blk blk-${b.kind} bl-${b.layer} ${anim ? 'enter' : ''}" data-id="${b.id}"><div class="rail">${dot(b)}</div><div class="cnt">${R[b.kind](b)}</div></div>`);
    bindBlock(el, b); return el;
  }
  function bindBlock(el, b) {
    $$('[data-ev]', el).forEach((x) => x.addEventListener('click', () => bus.emit('inspect:ev', x.dataset.ev)));
    $$('[data-tc]', el).forEach((x) => x.addEventListener('click', () => bus.emit('inspect:tc', x.dataset.tc)));
    $$('[data-chat]', el).forEach((x) => x.addEventListener('click', () => A.apps.chat(b)));
    $$('[data-art]', el).forEach((x) => x.addEventListener('click', () => { const a = b.artifacts[+x.dataset.art]; A.apps.open(a.app, a.id, a); }));
    if (b.kind === 'approval' && b.status === 'pending') {
      const upd = () => { const n = $$('[data-it]:checked', el).length; const ap = $('[data-act=approve]', el); ap.textContent = `Approve selected (${n})`; ap.disabled = n === 0; };
      $$('[data-it]', el).forEach((c) => c.addEventListener('change', upd)); upd();
      $('[data-act=approve]', el).addEventListener('click', () => E().resolveApproval(b.aprId, { decision: 'approved', selected: $$('[data-it]:checked', el).map((c) => c.dataset.it), comment: $('.cmt', el).value.trim() }));
      $('[data-act=reject]', el).addEventListener('click', () => E().resolveApproval(b.aprId, { decision: 'rejected', selected: [], comment: $('.cmt', el).value.trim() }));
    }
    if (b.kind === 'ask' && b.status === 'pending') {
      $('[data-act=answer]', el).addEventListener('click', () => {
        const v = {}; b.fields.forEach((f) => { const i = $(`[data-f=${f.id}]`, el); v[f.id] = f.type === 'number' ? parseFloat(i.value) : i.value.trim(); });
        const nf = b.fields.find((f) => f.type === 'number'), msg = $('.fine.err', el);
        if (nf && (!isFinite(v[nf.id]) || v[nf.id] < nf.min || v[nf.id] > nf.max)) { msg.hidden = false; msg.textContent = `Enter a value between ${nf.min} and ${nf.max}.`; return; }
        E().resolveAsk(v);
      });
    }
    if (b.kind === 'error') {
      const r = $('[data-act=retry]', el); if (r) r.addEventListener('click', () => E().resolveFailure('retry'));
      const s = $('[data-act=restart]', el); if (s) s.addEventListener('click', () => E().restart());
    }
  }

  function scrollDown(force) { if (stick || force) feed.scrollTop = feed.scrollHeight; }

  /* ---------- header widgets ---------- */
  function waitingCard() {
    const k = E().scenario, m = A.scenarioMeta[k];
    const src = { health: 'a Teams message from Maya Chen in Orion Delivery', budget: 'an Outlook alert from Finance Operations', timesheet: 'the Friday 3 PM Power Automate recurrence' }[k];
    return `<div class="idle"><div class="idle-h"><span class="bico lg">${A.brand.atlas}</span><div><b>Atlas is armed</b><p>Waiting for ${src}. Press <b>Run Agent</b>.</p></div></div>
      <div class="resp"><div class="rr rr-ai"><span>${A.ui.sparkle}</span><div><b>AI agent</b><small>Understands the goal, plans, picks tools, weighs evidence, recommends.</small></div></div>
      <div class="rr rr-det"><span>${A.ui.cog}</span><div><b>Deterministic automation</b><small>Calculates, validates, blocks duplicates, executes approved writes.</small></div></div>
      <div class="rr rr-human"><span>${A.ui.user}</span><div><b>Human in the loop</b><small>Approves, corrects and decides exceptions.</small></div></div></div></div>`;
  }
  function setObjective(text, sub) { els.obj.innerHTML = `<label>Current objective</label><p>${esc(text)}</p>${sub ? `<small>${esc(sub)}</small>` : ''}`; els.obj.classList.toggle('set', !!text && text !== 'No active objective'); }
  function waitingObj() {
    const k = E().scenario; const t = { health: 'Armed · trigger: Teams request', budget: 'Armed · trigger: Outlook alert', timesheet: 'Armed · trigger: weekly schedule' }[k];
    els.obj.classList.remove('set'); els.obj.innerHTML = `<label>Current objective</label><p class="ph">No objective yet. Atlas derives it from the incoming event.</p><small>${t}</small>`;
  }
  function setNow(text, layer, state) {
    const cls = state === 'approval' ? 'human' : state === 'failed' ? 'err' : state === 'completed' ? 'ok' : (layer || 'sys');
    els.now.className = 'ra-now n-' + cls;
    els.now.innerHTML = `<span class="nw-i">${state === 'completed' ? A.ui.check : state === 'failed' ? A.ui.warn : state === 'approval' ? A.ui.user : state === 'waiting' ? A.ui.clock : '<i class="spin"></i>'}</span><div><label>Current action</label><p>${esc(text)}</p></div>`;
  }
  function loop() { els.loop.innerHTML = STAGES.map(([k, t]) => `<span class="lp ${visited.has(k) ? 'v' : ''} ${stage === k ? 'c' : ''}"><i></i><em>${t}</em></span>`).join(''); }
  function planStrip() {
    const run = E().run, pl = run ? run.plan : [];
    if (!pl.length) { els.plan.innerHTML = `<button class="ps-h" disabled><span class="ico">${A.ui.list}</span><b>Execution plan</b><em>Not built yet</em></button>`; return; }
    const done = pl.filter((p) => p.status === 'done').length, act = pl.find((p) => p.status === 'active') || pl.find((p) => p.status === 'todo');
    const open = els.plan.classList.contains('open');
    els.plan.innerHTML = `<button class="ps-h" aria-expanded="${open}"><span class="ico">${A.ui.list}</span><b>Execution plan</b><em>${done}/${pl.length} · ${act ? esc(act.text) : 'complete'}</em><span class="ico chev">${A.ui.chevD}</span></button><ol class="ps-b">${pl.map((p) => `<li class="p-${p.status}"><span class="pi"></span><span class="pt">${esc(p.text)}${p.added ? ' <small class="plus">added after re-evaluation</small>' : ''}${p.note ? ' <small class="warn-t">' + esc(p.note) + '</small>' : ''}</span>${p.node ? `<span class="bico xs">${A.brand[A.nodes[p.node].icon]}</span>` : ''}</li>`).join('')}</ol>`;
    $('.ps-h', els.plan).addEventListener('click', () => { els.plan.classList.toggle('open'); });
  }
  function updatePlanBlocks() {
    const run = E().run; if (!run) return;
    $$('.blk-plan [data-pid]', feed).forEach((li) => { const p = run.plan.find((x) => x.id === li.dataset.pid); if (p) li.className = 'p-' + p.status; });
  }
  function counts() {
    const run = E().run;
    els.step.textContent = run ? `Step ${run.step} / ${A.cfg.maxSteps}` : `Limit ${A.cfg.maxSteps} steps`;
    els.runid.textContent = run ? run.id : 'No active run';
  }
  function approvals() {
    const run = E().run, n = run ? run.approvals.filter((a) => a.status === 'pending').length : 0;
    els.apr.hidden = !n; els.apr.textContent = n + ' pending approval' + (n > 1 ? 's' : '');
  }
  function tickTime() {
    const ms = E().run ? E().activeMs() : 0, s = Math.max(0, Math.floor(ms / 1000));
    els.time.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }

  A.feedInit = function () {
    $('#right').innerHTML = `<div class="ra-head"><div class="ra-t"><b>Live Agent Activity</b><small id="raRun"></small></div><div class="ra-b"><span class="bdg amber" id="raApr" hidden></span><span class="bdg" id="raStep"></span><span class="bdg mono" id="raTime">00:00</span></div></div>
      <div class="ra-obj" id="raObj"></div><div class="ra-now" id="raNow"></div><div class="ra-loop" id="raLoop" aria-label="Agent loop"></div><div class="ra-plan" id="raPlan"></div>
      <div class="ra-feed" id="feed" aria-live="polite"></div>`;
    Object.assign(els, { obj: $('#raObj'), now: $('#raNow'), loop: $('#raLoop'), plan: $('#raPlan'), step: $('#raStep'), runid: $('#raRun'), apr: $('#raApr'), time: $('#raTime') });
    feed = $('#feed');
    feed.addEventListener('scroll', () => { stick = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 60; });
    reset();
    bus.on('run:reset', reset);
    bus.on('run:start', () => { feed.innerHTML = ''; visited = new Set(); stage = null; loop(); planStrip(); counts(); stick = true; });
    bus.on('objective', ({ text }) => { const r = E().run; setObjective(text, `From ${A.scenarioMeta[E().scenario].triggerLabel} · ${r ? r.id : ''}`); });
    bus.on('now', ({ text, layer }) => { setNow(text, layer, E().state); });
    bus.on('state', ({ state }) => { if (state === 'completed') setNow('Run complete. Review the outcome below.', 'sys', 'completed'); else if (state === 'failed') setNow('Run stopped. See the message below.', 'sys', 'failed'); else if (state === 'approval') els.now.classList.add('n-human'); });
    bus.on('stage', ({ stage: s }) => { stage = s; visited.add(s); loop(); });
    bus.on('plan', () => { planStrip(); updatePlanBlocks(); });
    bus.on('counts', counts); bus.on('approvals', approvals); bus.on('cfg', counts);
    bus.on('block', (b) => { feed.appendChild(build(b, true)); scrollDown(b.kind === 'approval' || b.kind === 'ask' || b.kind === 'outcome' || b.kind === 'error'); });
    bus.on('block:update', ({ id, block }) => { const old = $(`.blk[data-id="${id}"]`, feed); if (!old) return; const nw = build(block, false); old.replaceWith(nw); if (['approval', 'ask'].includes(block.kind)) scrollDown(true); else scrollDown(); });
    bus.on('stepwait', ({ on, label }) => { if (on) setNow(`Step complete: ${label}. Press Next Step to continue.`, 'sys', 'waiting'); });
    bus.on('run:end', () => { approvals(); });
    bus.on('tick', () => { const t = performance.now(); if (t - elapsedT > 250) { elapsedT = t; tickTime(); } });
  };
  function reset() {
    visited = new Set(); stage = null; feed.innerHTML = waitingCard(); waitingObj(); setNow('Idle. Waiting for an event.', 'sys', 'waiting'); loop(); planStrip(); counts(); approvals(); tickTime(); stick = true;
  }
  bus.on('cfg', () => { if (E().state === 'waiting' && feed) { /* refresh idle card */ } });
})(window.Atlas = window.Atlas || {});
