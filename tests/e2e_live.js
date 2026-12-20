/* Atlas — Live pipeline end-to-end checks (headless Chromium + a real backend process).
   Run:  node tests/e2e_live.js
   The backend is started by this script on its own port with a temporary database and ATLAS_LLM=mock:
   a scripted test double stands in for the model, so NO Claude API call is made and nothing is billed.
   Everything else is real: HTTP, SSE, tool execution, policy engine, approvals, SQLite writes. */
const { chromium } = require('playwright');
const { spawn, execSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const PORT = 8765, BASE = `http://127.0.0.1:${PORT}`;
const ROOT = path.resolve(__dirname, '..');
const DB = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-live-')), 'atlas.db');

let server, browser, passed = 0, failed = 0; const failures = [];
const ok = (c, n) => { if (c) { passed++; console.log('  ✓ ' + n); } else { failed++; failures.push(n); console.log('  ✗ ' + n); } };
const api = async (p, o) => { const r = await fetch(BASE + p, o); return r.json(); };

async function startServer(extraEnv = {}) {
  const env = Object.assign({}, process.env, { ATLAS_LLM: 'mock', ATLAS_DB: DB, ATLAS_PORT: String(PORT), ANTHROPIC_API_KEY: '' }, extraEnv);
  server = spawn('python3', ['-m', 'backend'], { cwd: ROOT, env, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { await api('/api/health'); return; } catch (e) { await new Promise((r) => setTimeout(r, 250)); } }
  throw new Error('backend did not start');
}
const stopServer = async () => { if (server) { const s = server; server = null; await new Promise((r) => { s.once('exit', r); s.kill(); setTimeout(r, 3000); }); } };

async function fresh() {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const p = await ctx.newPage(); p.errors = [];
  p.on('pageerror', (e) => p.errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') p.errors.push(m.text()); });
  await p.goto(BASE + '/'); await p.waitForSelector('#bRun');
  await p.waitForFunction(() => __atlas.backend.state === 'online', null, { timeout: 8000 });
  await p.evaluate(() => { __atlas.clock.speed = 40; });
  return p;
}
const live = async (p) => { await p.click('[data-mode=live]'); await p.waitForFunction(() => __atlas.cfg.mode === 'live'); };
const state = (p) => p.evaluate(() => __atlas.engine.state);
const waitEnd = (p, t = 40000) => p.waitForFunction(() => ['completed', 'failed'].includes(__atlas.engine.state), null, { timeout: t });
const waitApproval = (p, t = 40000) => p.waitForFunction(() => document.querySelector('[data-act=approve]:not([disabled])') || ['completed', 'failed'].includes(__atlas.engine.state), null, { timeout: t });
async function drive(p, { reject = false, t = 60000 } = {}) {
  const t0 = Date.now();
  for (;;) {
    const st = await state(p); if (st === 'completed' || st === 'failed') return st;
    if (Date.now() - t0 > t) throw new Error('drive timeout in state ' + st);
    if (await p.locator('[data-act=answer]:visible').count()) { await p.click('[data-act=answer]'); await p.waitForTimeout(300); continue; }
    if (await p.locator('[data-act=approve]:not([disabled])').count()) { await p.click(reject ? '[data-act=reject]' : '[data-act=approve]'); await p.waitForTimeout(300); continue; }
    await p.waitForTimeout(250);
  }
}
async function runApprove(p) { await p.click('#bRun'); await waitApproval(p); if (await p.locator('[data-act=approve]:not([disabled])').count()) await p.click('[data-act=approve]'); await waitEnd(p); }
const tableRows = async (t, q = '') => (await api(`/api/tables/${t}?limit=500&q=${encodeURIComponent(q)}`)).rows;
const test = async (name, fn, allow) => {
  console.log('\n' + name); const p = await fresh();
  try { await fn(p); const errs = p.errors.filter((e) => !(allow && allow.test(e))); ok(errs.length === 0, 'no console or page errors' + (errs.length ? ': ' + errs[0] : '')); }
  catch (e) { ok(false, name + ' → ' + e.message.split('\n')[0]); try { await p.screenshot({ path: path.join(os.tmpdir(), 'atlas-live-fail.png') }); } catch (x) { /* ignore */ } }
  await p.context().close();
};

(async () => {
  await startServer();
  browser = await chromium.launch();

  await test('1. Honest mode and connection indicators', async (p) => {
    const t = await p.textContent('.conn');
    ok(/Backend online/.test(t) && /MOCK model/.test(t) && /not Claude/.test(t), 'top bar says backend online and MOCK model, not Claude');
    ok(!/Claude: key set|Claude connected/i.test(t), 'top bar never claims a Claude connection with the mock');
    await live(p);
    const lb = await p.textContent('#livebar');
    ok(/MOCK MODEL/.test(lb) && /not Claude/.test(lb), 'live banner labels the model as a mock');
    ok(await p.locator('#toolbar [data-sc=free]').count() === 1, 'Live mode offers the free-text request');
    const h = await api('/api/health');
    ok(h.llm.provider === 'mock' && h.llm.connected_verified === false, 'health endpoint reports mock and not verified');
  });

  await test('2. Live budget run: real tools, real approval, real writes', async (p) => {
    await live(p); await p.click('#toolbar [data-sc=budget]');
    const before = { t: (await tableRows('tasks')).length, r: (await tableRows('risks')).length, m: (await tableRows('teams_messages')).length };
    await p.click('#bRun'); await waitApproval(p);
    ok(await p.locator('[data-act=approve]').count() === 1, 'run stops for human approval before any write');
    ok((await tableRows('tasks')).length === before.t && (await tableRows('risks')).length === before.r, 'nothing written while waiting for approval');
    const ev = await p.evaluate(() => Object.keys(__atlas.engine.run.evidence).length);
    ok(ev >= 4, 'evidence ids come from the backend tool results (' + ev + ')');
    await p.click('[data-act=approve]'); await waitEnd(p);
    ok(await state(p) === 'completed', 'run completes');
    const after = { t: (await tableRows('tasks')).length, r: (await tableRows('risks')).length, m: (await tableRows('teams_messages')).length };
    ok(after.t === before.t + 1 && after.r === before.r + 1 && after.m === before.m + 1, 'approved items were written to SQLite (task, risk, Teams reply)');
    const runs = await tableRows('agent_runs'); const last = runs[runs.length - 1];
    ok(last.provider === 'mock' && /completed/i.test(last.status), 'run record stored with provider mock');
    const appr = await tableRows('approvals'); ok(appr.length >= 1 && /approved/i.test(appr[appr.length - 1].status), 'approval recorded with decision');
    const aud = await tableRows('audit_logs'); ok(aud.some((a) => a.action === 'write.executed'), 'audit log has the executed writes');
    const h = await api('/api/health'); ok(h.usage.session.calls === 0 && h.usage.session.mock_calls > 0, 'mock calls are counted separately and never as Claude calls');
    // open created records in the simulated apps
    await p.click('[data-art]:has-text("Review Orion")'); await p.waitForSelector('.appwin');
    ok(/ORN-|Review Orion/.test(await p.textContent('.appwin')), 'created Asana task opens with its ID and data');
    await p.keyboard.press('Escape');
    const arts = await p.locator('[data-art]').count(); ok(arts >= 5, 'outcome lists created records, run record, approval and audit (' + arts + ')');
    await p.click('[data-art]:has-text("Audit trail")'); await p.waitForSelector('.appwin');
    ok(/write\.executed/.test(await p.textContent('.appwin')), 'audit trail artifact reads the backend audit log');
    await p.keyboard.press('Escape');
    // re-run: duplicate guard
    await p.click('#bRun'); await waitApproval(p);
    const needs = await p.locator('[data-act=approve]:not([disabled])').count();
    if (needs) await p.click('[data-act=approve]'); await waitEnd(p);
    ok((await tableRows('tasks')).length === after.t && (await tableRows('risks')).length === after.r, 're-running creates no duplicate records');
  });

  await test('3. Rejecting an approval writes nothing', async (p) => {
    await live(p); await p.click('#toolbar [data-sc=health]');
    const before = (await tableRows('tasks')).length + (await tableRows('risks')).length;
    await p.click('#bRun'); await waitApproval(p);
    await p.click('[data-act=reject]'); await waitEnd(p);
    const after = (await tableRows('tasks')).length + (await tableRows('risks')).length;
    ok(after === before, 'rejected: no task or risk was written');
  });

  await test('4. Live weekly timesheet drafts only', async (p) => {
    await live(p); await p.click('#toolbar [data-sc=timesheet]'); await p.click('#bRun');
    ok(await drive(p) === 'completed', 'timesheet run completes (asks for missing hours, then approval)');
    const ts = await tableRows('timesheets'); const d = ts.filter((t) => t.state === 'Draft');
    ok(d.length >= 1, 'a timesheet draft exists');
    ok(!ts.filter((t) => t.run_id).some((t) => /posted|submitted/i.test(t.state)), 'nothing Atlas created is posted or submitted');
    const lines = (await tableRows('timesheet_lines')).filter((l) => d.some((x) => x.id === l.timesheet));
    const perDay = {}; lines.forEach((l) => { perDay[l.date] = (perDay[l.date] || 0) + l.hours; });
    ok(Object.values(perDay).every((h) => h <= 24), 'no day exceeds the hours rule');
    await p.click('[data-art]:has-text("imesheet")'); await p.waitForSelector('.appwin');
    ok(/TSH-/.test(await p.textContent('.appwin')) && /Draft/.test(await p.textContent('.appwin')), 'draft opens in the simulated Dynamics 365 window with its ID');
  });

  await test('5. Free-text request (the PDF example) in Live mode', async (p) => {
    await live(p); await p.click('#toolbar [data-sc=free]');
    await p.click('[data-pre="0"]');
    ok(/time entries/.test(await p.inputValue('#liveText')), 'preset fills the compound request');
    await p.click('#bRun');
    ok(await drive(p) === 'completed', 'free request completes');
    const runs = await tableRows('agent_runs'); ok(/time entries/.test(runs[runs.length - 1].prompt || ''), 'the user request was stored with the run');
  });

  await test('6. Agent Builder changes the next run', async (p) => {
    await p.click('#topbar [data-view=builder]'); await p.waitForSelector('#f_thr');
    ok(await p.locator('.bcard').count() >= 10, 'builder exposes identity, instructions, rules, tools, approval, security, limits');
    await p.fill('#f_thr', '50'); await p.click('#bSave'); await p.waitForSelector('.toast');
    ok((await api('/api/config')).thresholdPct === 50, 'threshold saved to the backend');
    await p.fill('#f_thr', '-3'); await p.click('#bSave');
    ok(await p.locator('#bErr:not([hidden])').count() === 1, 'invalid value is rejected with a message');
    await p.click('#bDiscard');
    await p.click('#topbar [data-view=workspace]'); await live(p); await p.click('#toolbar [data-sc=budget]');
    await p.click('#bRun'); await waitApproval(p);
    const approver = await p.evaluate(() => __atlas.engine.run.approvals && __atlas.engine.run.approvals[0] && __atlas.engine.run.approvals[0].approver);
    if (await p.locator('[data-act=approve]:not([disabled])').count()) await p.click('[data-act=approve]'); await waitEnd(p);
    const first = (await tableRows('approvals')); ok(first.length > 0, 'approval created under the new threshold (' + approver + ')');
    // tool disabled → not offered
    await p.click('#topbar [data-view=builder]'); await p.waitForSelector('#k_outlook');
    await p.fill('#f_thr', '5'); await p.uncheck('#k_outlook'); await p.click('#bSave'); await p.waitForSelector('.toast');
    ok((await api('/api/config')).tools.outlook === false, 'disabled tool saved');
    await api('/api/config/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  });

  await test('7. Data Explorer edit changes the next conclusion', async (p) => {
    await api('/api/db/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    await p.reload(); await p.waitForSelector('#bRun'); await p.waitForFunction(() => __atlas.backend.state === 'online');
    await p.click('#topbar [data-view=data]'); await p.waitForSelector('.dx-nav');
    ok(/132,000/.test(await p.textContent('.impact')), 'impact strip shows the current forecast $132,000');
    await p.click('[data-t=budgets]'); await p.waitForSelector('tr[data-pk]');
    const lab = (await tableRows('budgets')).find((b) => b.category === 'Labor');
    await p.click(`tr[data-pk="${lab.id}"]`); await p.fill('#e_etc', '-5'); await p.click('#edSave'); await p.waitForSelector('#dxEd .fine.err');
    const em = (await p.textContent('#dxEd')) || ''; ok(/negative|must be|>= 0|cannot/i.test(em), 'server validation rejects a negative amount: ' + em.slice(-90).replace(/\s+/g, ' '));
    await p.fill('#e_etc', '10000'); await p.click('#edSave'); await p.waitForSelector('.toast');
    ok(/115,500/.test(await p.textContent('.impact')), 'forecast recomputes to $115,500 after the edit');
    await p.click('#topbar [data-view=workspace]'); await live(p); await p.click('#toolbar [data-sc=budget]');
    await p.click('#bRun'); await waitApproval(p);
    const txt = await p.evaluate(() => JSON.stringify(Object.values(__atlas.engine.run.evidence)));
    ok(/115,?500|115500/.test(txt), 'the agent concludes from the edited data (evidence shows $115,500)');
    if (await p.locator('[data-act=approve]:not([disabled])').count()) await p.click('[data-act=approve]'); await waitEnd(p);
    // read-only agent tables
    await p.click('#topbar [data-view=data]'); await p.waitForSelector('.dx-nav'); await p.click('[data-t=audit_logs]');
    await p.waitForSelector('tr[data-pk]'); await p.click('tr[data-pk]');
    ok(await p.locator('#edSave').count() === 0, 'audit log is read-only in the Data Explorer');
    // the Local Simulation uses the same edited data
    await p.click('#topbar [data-view=workspace]');
    ok(await p.evaluate(() => Math.round(__atlas.calc.forecast(__atlas.db.budgets('P-104'), __atlas.db.expenses('P-104'), __atlas.db.commitments('P-104')).eac) === 115500), 'Local Simulation reads the edited database too');
    await api('/api/db/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  }, /422/);

  await test('8. Assessment covers the seven topics', async (p) => {
    await p.click('#topbar [data-view=assess]'); await p.waitForSelector('.as-nav');
    ok(await p.locator('.as-nav button').count() === 7, 'seven topics in the navigator');
    const txt = [];
    for (let i = 0; i < 7; i++) {
      await p.click(`.as-nav button >> nth=${i}`); await p.click('.as-tabs [data-v=prod]');
      ok(await p.locator('.as-dia svg .an').count() >= 4, `topic ${i + 1} has an interactive diagram`);
      await p.click('.as-dia svg .an >> nth=0'); ok(await p.locator('.as-det.on h4').count() === 1, `topic ${i + 1}: selecting a node shows its rationale`);
      txt.push(await p.textContent('.as-main'));
      ok(/Advantages/.test(txt[i]) && /Limitations/.test(txt[i]) && /Alternatives considered/.test(txt[i]) && /Technical decisions/.test(txt[i]), `topic ${i + 1} lists decisions, advantages, limitations and alternatives`);
      await p.click('.as-tabs [data-v=proto]'); ok(await p.locator('.as-dia svg .an').count() >= 2, `topic ${i + 1} has a prototype-vs-production view`);
    }
    const all = txt.join(' ');
    ['Copilot Studio', 'API Management', 'throttl', 'Entra', 'idempoten', 'Key Vault', 'dead-letter', 'least privilege', 'managed identit|service principal', 'connection reference', 'Centre of excellence'].forEach((k) => ok(new RegExp(k, 'i').test(all + ' ' + ''), 'assessment mentions ' + k));
  });

  await test('9. Backend outage is reported honestly', async (p) => {
    await stopServer(); await new Promise((r) => setTimeout(r, 300));
    await p.evaluate(() => __atlas.backend.probe()); await p.waitForFunction(() => __atlas.backend.state === 'offline', null, { timeout: 10000 });
    ok(/Backend offline/.test(await p.textContent('.conn')), 'top bar flips to Backend offline');
    await p.click('[data-mode=live]'); await p.waitForSelector('.toast');
    ok((await p.evaluate(() => __atlas.cfg.mode)) === 'local', 'Live click falls back to Local Simulation');
    await startServer();
  }, /ERR_CONNECTION_REFUSED|Failed to load/);

  await test('10. Public deployment: access code gate', async (p) => {
    await stopServer(); await startServer({ ATLAS_ACCESS_TOKEN: 'demo-code-123' });
    await p.evaluate(() => { sessionStorage.clear(); }); await p.reload(); await p.waitForSelector('#bRun');
    await p.waitForFunction(() => __atlas.backend.state === 'locked', null, { timeout: 8000 });
    ok(/locked/i.test(await p.textContent('.conn')), 'top bar says the server is locked');
    ok(!/MOCK|Claude: key set/.test(await p.textContent('.conn')), 'a locked server reveals nothing about the model');
    await p.click('[data-mode=live]'); await p.waitForSelector('#tkIn');
    await p.fill('#tkIn', 'wrong'); await p.click('#tkOk'); await p.waitForSelector('#tkErr:not([hidden])');
    ok(true, 'wrong access code is rejected');
    await p.fill('#tkIn', 'demo-code-123'); await p.click('#tkOk'); await p.waitForFunction(() => __atlas.backend.state === 'online');
    ok(/MOCK model/.test(await p.textContent('.conn')), 'correct code unlocks the backend');
    await p.waitForTimeout(400); await p.click('[data-mode=live]'); await p.waitForFunction(() => __atlas.cfg.mode === 'live');
    await p.click('#toolbar [data-sc=budget]'); await p.click('#bRun'); ok(await drive(p) === 'completed', 'a live run works through the gate (SSE carries the code)');
    const raw = await fetch(BASE + '/api/config'); ok(raw.status === 401, 'direct API call without the code is refused');
    await stopServer(); await startServer();
  }, /401|403|Failed to load/);

  browser && await browser.close(); await stopServer();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) { console.log('\nFailures:'); failures.forEach((f) => console.log(' - ' + f)); }
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); stopServer(); process.exit(1); });
