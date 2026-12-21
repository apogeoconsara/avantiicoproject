/* Atlas — Local Simulation end-to-end checks (backend deliberately unreachable) (headless Chromium via Playwright).
   Run:  node tests/e2e.js          (uses frontend/index.html over file://)
   Every test starts from a fresh browser context, so localStorage is empty. */
const { chromium } = require('playwright');
const path = require('path');
const URL = 'file://' + path.resolve(__dirname, '../frontend/index.html');
const FAST = 40; // virtual-clock multiplier so waits are short; pause/step logic is unaffected

let browser, passed = 0, failed = 0; const failures = [];
const ok = (cond, name) => { if (cond) { passed++; console.log('  ✓ ' + name); } else { failed++; failures.push(name); console.log('  ✗ ' + name); } };

async function fresh(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  await ctx.route('http://127.0.0.1:8000/**', (r) => r.abort()); // this file tests the offline (file://) experience, whatever is running locally
  const p = await ctx.newPage(); p.errors = [];
  p.on('pageerror', (e) => p.errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/ERR_FAILED|ERR_CONNECTION|Failed to load resource/.test(m.text())) p.errors.push(m.text()); });
  await p.goto(URL); await p.waitForSelector('#bRun');
  await p.evaluate((f) => { __atlas.clock.speed = f; }, opts.speed || FAST);
  return p;
}
const state = (p) => p.evaluate(() => __atlas.engine.state);
const counts = (p) => p.evaluate(() => __atlas.store.counts());
const waitState = (p, s, t = 30000) => p.waitForFunction((x) => __atlas.engine.state === x, s, { timeout: t });
const cfg = (p, patch) => p.evaluate((x) => { Object.assign(__atlas.cfg, x); __atlas.saveCfg(); }, patch);
async function pick(p, sc) { await p.click(`#toolbar [data-sc=${sc}]`); }
async function approve(p, uncheck = []) {
  // After a re-run everything may already exist (duplicate guard) and no approval is needed: then the run just completes.
  await p.waitForFunction(() => document.querySelector('[data-act=approve]:not([disabled])') || __atlas.engine.state === 'completed', null, { timeout: 30000 });
  if (!(await p.locator('[data-act=approve]').count())) return false;
  for (const id of uncheck) await p.uncheck(`[data-it="${id}"]`);
  await p.click('[data-act=approve]'); return true;
}
async function runToEnd(p, sc, { uncheck } = {}) {
  await pick(p, sc); await p.click('#bRun');
  if (sc === 'timesheet') { await p.waitForSelector('[data-act=answer]', { timeout: 30000 }); await p.click('[data-act=answer]'); }
  await approve(p, uncheck); await waitState(p, 'completed');
}
async function test(name, fn) {
  console.log('\n' + name); const p = await fresh();
  try { await fn(p); ok(p.errors.length === 0, 'no console or page errors' + (p.errors.length ? ': ' + p.errors[0] : '')); }
  catch (e) { failed++; failures.push(name + ' → ' + e.message); console.log('  ✗ exception: ' + e.message.split('\n')[0]); }
  await p.context().close();
}

(async () => {
  browser = await chromium.launch();

  await test('1. Honest connection indicators', async (p) => {
    const t = await p.textContent('#topbar');
    ok(/Backend offline/.test(t) && /Claude: not connected/.test(t) && /Calls 0/.test(t) && /Tokens 0/.test(t), 'top bar reports backend offline, Claude not connected, 0 calls, 0 tokens');
    await p.click('[data-mode=live]'); await p.waitForSelector('.toast');
    ok(/Local Simulation stays active/.test(await p.textContent('.toast')), 'Live AI Agent click does not fake a connection');
    ok(await p.evaluate(() => __atlas.cfg.mode) === 'local', 'mode remains local');
  });

  await test('2. Scenario 1 · Project Health, approval, outputs, duplicate guard', async (p) => {
    await p.click('#bRun'); await waitState(p, 'approval');
    await p.waitForSelector('[data-it]');
    ok(await p.locator('[data-it]').count() >= 3, 'approval card lists proposed actions as selectable items');
    ok(await p.evaluate(() => Object.keys(__atlas.engine.run.evidence).length) >= 5, 'evidence was collected (E1…)');
    ok(await p.evaluate(() => __atlas.engine.run.toolCalls.length) >= 4, 'multiple tool calls were made');
    ok((await counts(p)).tasks === 0, 'nothing was written before approval');
    await approve(p); await waitState(p, 'completed');
    let c = await counts(p);
    ok(c.tasks >= 2 && c.risks === 1 && c.msgs === 1 && c.runs === 1, `writes after approval (tasks ${c.tasks}, risks ${c.risks}, msgs ${c.msgs})`);
    ok(await p.locator('.art, [data-open]').count() > 0, 'outcome shows openable records');
    const before = c.tasks;
    await p.click('#bRestart'); await approve(p); await waitState(p, 'completed');
    c = await counts(p);
    ok(c.tasks === before, `re-run creates no duplicate Asana tasks (${before} → ${c.tasks})`);
    ok(c.risks === 1, 'no duplicate Dataverse risk record');
  });

  await test('3. Scenario 1 · reject writes nothing; unchecking an item excludes it', async (p) => {
    await p.click('#bRun'); await p.waitForSelector('[data-act=reject]'); await p.click('[data-act=reject]'); await waitState(p, 'completed');
    let c = await counts(p); ok(c.tasks === 0 && c.risks === 0 && c.msgs === 0, 'reject: no records created');
    await p.click('#bRestart'); await p.waitForSelector('[data-it]');
    const total = await p.locator('[data-it]').count(); const first = await p.locator('[data-it]').first().getAttribute('data-it');
    await approve(p, [first]); await waitState(p, 'completed'); c = await counts(p);
    ok(c.tasks + c.risks < total + 1, 'approved subset only (unchecked item skipped)');
  });

  await test('4. Scenario 2 · Budget Overrun reconciles the stale alert', async (p) => {
    await runToEnd(p, 'budget');
    const txt = await p.textContent('#right');
    ok(/132,000/.test(txt), 'forecast $132,000 computed from ledger');
    ok(/130,000/.test(txt), 'alert figure $130,000 shown and reconciled');
    ok(/Hypothes/i.test(txt) && /Fact/i.test(txt) && /Recommend/i.test(txt), 'facts, hypotheses and recommendations are separated');
    const c = await counts(p); ok(c.risks === 1 && c.tasks >= 1, 'risk record and tasks created after approval');
  });

  await test('5. Scenario 3 · Timesheet asks only for the missing data and drafts only', async (p) => {
    await pick(p, 'timesheet'); await p.click('#bRun'); await p.waitForSelector('[data-act=answer]');
    ok(await p.locator('[data-f]').count() === 2, 'one question (hours + task) for the single gap');
    await p.fill('[data-f=hours]', '30'); await p.click('[data-act=answer]');
    ok(await p.locator('.fine.err:not([hidden])').count() === 1, 'out-of-range answer is rejected');
    await p.fill('[data-f=hours]', '4.5'); await p.click('[data-act=answer]');
    await approve(p); await waitState(p, 'completed');
    const d = await p.evaluate(() => __atlas.store.state().drafts);
    ok(d.length === 1 && d[0].state === 'Draft', 'D365 timesheet created in Draft state, not posted');
    const tot = d[0].total;
    ok(Math.abs(tot - 30.5) < 0.01, `draft totals 30.5 new hours (got ${tot})`);
  });

  await test('6. Step mode, pause / resume, next step, restart, speed', async (p) => {
    await p.evaluate(() => { __atlas.clock.speed = 1; });
    await p.click('[data-rm=step]'); await p.click('#bRun'); await p.waitForTimeout(900);
    const s1 = await p.evaluate(() => __atlas.engine.run.step); await p.waitForTimeout(1500);
    ok(await p.evaluate(() => __atlas.engine.run.step) === s1, 'step mode holds at the gate');
    await p.click('#bNext'); await p.waitForTimeout(1500);
    ok(await p.evaluate(() => __atlas.engine.run.step) === s1 + 1, 'Next Step advances exactly one step');
    await p.click('[data-rm=auto]'); await p.click('#bPause'); const sp = await p.evaluate(() => __atlas.engine.run.step); await p.waitForTimeout(1200);
    ok(await p.evaluate(() => document.body.classList.contains('paused')), 'paused state shown');
    ok(await p.evaluate(() => __atlas.engine.run.step) === sp, 'Pause freezes the agent');
    await p.click('#bPause'); await p.waitForTimeout(1500);
    ok(await p.evaluate(() => __atlas.engine.run.step) > sp, 'Resume continues');
    await p.click('[data-sp="4"]'); ok(await p.evaluate(() => __atlas.clock.speed) === 4, 'speed control changes the virtual clock');
    await p.click('#bRestart'); await p.waitForTimeout(400);
    ok(await p.evaluate(() => __atlas.engine.run.step) <= 3, 'Restart begins a fresh run');
  });

  await test('7. Outage: transient recovers, persistent stops until retry', async (p) => {
    await p.evaluate(() => { __atlas.cfg.outages.asana = 'transient'; __atlas.saveCfg(); });
    await p.click('#bRun'); await waitState(p, 'approval');
    ok(await p.evaluate(() => __atlas.engine.run.blocks.some((b) => /retry|attempt/i.test(JSON.stringify(b)))), 'transient fault is retried with backoff and recovered');
    await approve(p); await waitState(p, 'completed');
    await p.click('#bRestart'); await p.evaluate(() => { __atlas.cfg.outages.asana = 'persistent'; __atlas.saveCfg(); });
    await p.waitForSelector('[data-act=retry]', { timeout: 30000 });
    ok(await state(p) !== 'completed', 'persistent fault holds the run and offers Retry');
    await p.evaluate(() => { __atlas.cfg.outages.asana = null; __atlas.saveCfg(); }); await p.click('[data-act=retry]');
    await approve(p); await waitState(p, 'completed'); ok(true, 'clearing the fault and retrying recovers the run');
  });

  await test('8. Limits and permissions are enforced outside the agent', async (p) => {
    await cfg(p, { maxSteps: 5 }); await p.click('#bRun'); await waitState(p, 'failed');
    ok(/POL-07/.test(await p.textContent('#right')), 'step limit stops the run (POL-07)');
    ok((await counts(p)).tasks === 0, 'nothing written after a limit stop');
    await cfg(p, { maxSteps: 30, writeMode: 'readonly' }); await p.click('#bRestart');
    await waitState(p, 'completed'); const c = await counts(p);
    ok(c.tasks === 0 && c.risks === 0 && c.msgs === 0, 'read-only mode: no approval gate, no writes (POL-01)');
    ok(await p.locator('[data-act=approve]').count() === 0, 'no approval requested in read-only mode');
  });

  await test('9. Disabled tool is not used', async (p) => {
    await p.evaluate(() => { __atlas.cfg.tools.asana = false; __atlas.saveCfg(); });
    await p.click('#bRun'); await p.waitForTimeout(6000);
    const st = await state(p); ok(['failed', 'approval', 'completed'].includes(st), 'run ends in a defined state (' + st + ')');
    ok(!(await p.evaluate(() => __atlas.engine.run.toolCalls.some((t) => t.node === 'asana' && t.status === 'ok'))), 'no successful Asana call while Asana is not authorized');
  });

  await test('10. Persistence across reload and reset', async (p) => {
    await runToEnd(p, 'health'); const c = await counts(p);
    await p.reload(); await p.waitForSelector('#bRun');
    const c2 = await counts(p); ok(c2.tasks === c.tasks && c2.runs === 1, 'created records and run history survive reload');
    await p.evaluate(() => __atlas.store.reset()); ok((await counts(p)).tasks === 0, 'data reset clears created records');
  });

  await test('11. Node inspector, data inspector and simulated apps', async (p) => {
    await runToEnd(p, 'health');
    await p.click('.node[data-id=asana]'); await p.waitForTimeout(200);
    ok(/Asana/.test(await p.textContent('#dock')), 'clicking a node opens the inspector');
    await p.click('[data-open], .art'); await p.waitForSelector('.appwin, .app-win, .sim-app', { timeout: 3000 }).catch(() => {});
    ok(await p.locator('#modal-root > *').count() > 0, 'record opens in a simulated app window');
    await p.keyboard.press('Escape'); ok(await p.locator('#modal-root > *').count() === 0, 'ESC closes it');
  });

  for (const sc of ['health', 'budget', 'timesheet']) {
    await test('12. Result as a Teams chat · ' + sc, async (p) => {
      await runToEnd(p, sc);
      await p.locator('[data-chat]').last().click(); await p.waitForSelector('.tm-chat');
      const t = await p.textContent('.tm-chat'), head = (await p.locator('.blk-outcome .headline').last().textContent()).trim();
      ok(/Atlas · Approval request APR-/.test(t) && /APPROVED/.test(t), 'chat shows the approval card with the decision');
      ok((await p.locator('.tm-chat .tm-res > b').textContent()).trim() === head, 'chat shows the same final outcome headline as the feed');
      ok(/Nothing was sent to a real Teams tenant/.test(t), 'chat states that nothing was sent to real Teams');
      await p.keyboard.press('Escape'); ok(await p.locator('#modal-root > *').count() === 0, 'ESC closes the chat');
    });
  }

  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) { console.log('\nFailures:\n - ' + failures.join('\n - ')); process.exit(1); }
})();
