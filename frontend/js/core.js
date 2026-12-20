/* Atlas — core: helpers, event bus, virtual clock, persisted configuration. */
(function (A) {
  'use strict';

  A.$ = (s, r = document) => r.querySelector(s);
  A.$$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  A.views = A.views || {};
  A.esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  A.h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  A.money = (n) => (n < 0 ? '−$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US');
  A.signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + '$' + Math.abs(Math.round(n)).toLocaleString('en-US');
  A.pct = (n, d = 1) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(d) + '%';
  A.pad = (n, w = 3) => String(n).padStart(w, '0');
  A.hrs = (n) => (Math.round(n * 10) / 10).toFixed(1) + ' h';
  A.clone = (o) => JSON.parse(JSON.stringify(o));
  A.fmtDate = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  A.fmtDow = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' });

  /* ---------- event bus ---------- */
  const handlers = {};
  A.bus = {
    on(t, f) { (handlers[t] = handlers[t] || []).push(f); },
    emit(t, p) { (handlers[t] || []).slice().forEach((f) => { try { f(p); } catch (e) { console.error('[bus]', t, e); } }); }
  };

  /* ---------- virtual clock: every animation and wait uses this, so Pause / Speed are real ---------- */
  class AbortErr extends Error { constructor() { super('aborted'); this.name = 'AbortErr'; } }
  A.AbortErr = AbortErr;
  A.clock = {
    vt: 0, speed: 1, paused: false, _last: performance.now(), _timers: [], _token: 0,
    now() { return this.vt; },
    wait(ms) {
      const token = this._token;
      return new Promise((res, rej) => this._timers.push({ at: this.vt + ms, res, rej, token }));
    },
    abortAll() {
      this._token++;
      const t = this._timers; this._timers = [];
      t.forEach((x) => x.rej(new AbortErr()));
    },
    _tick(ts) {
      const dt = Math.min(120, ts - this._last); this._last = ts;
      if (!this.paused) this.vt += dt * this.speed;
      if (this._timers.length) {
        const due = this._timers.filter((x) => x.at <= this.vt);
        if (due.length) { this._timers = this._timers.filter((x) => x.at > this.vt); due.forEach((x) => x.res()); }
      }
      A.bus.emit('tick', this.vt);
      requestAnimationFrame((t) => this._tick(t));
    },
    start() { requestAnimationFrame((t) => { this._last = t; this._tick(t); }); }
  };

  /* ---------- configuration (persisted) — these settings change real behaviour of the run ---------- */
  const CKEY = 'atlas.cfg.v1';
  A.defaults = {
    mode: 'local',
    tools: { teams: true, outlook: true, sharepoint: true, asana: true, m365: true, d365: true, flow: true, dataverse: true },
    outages: {},
    triggers: { teams: true, outlook: true, schedule: true },
    writeMode: 'approval',
    memory: true,
    thresholdPct: 5,
    maxSteps: 30,
    maxSeconds: 180,
    runMode: 'auto',
    speed: 1,
    scenario: 'health'
  };
  A.cfg = (function () {
    let c = A.clone(A.defaults);
    try { const r = JSON.parse(localStorage.getItem(CKEY)); if (r && r.tools) c = Object.assign(c, r, { tools: Object.assign(c.tools, r.tools), triggers: Object.assign(c.triggers, r.triggers) }); } catch (e) { /* storage unavailable */ }
    c.outages = {}; // faults never persist across reloads
    return c;
  })();
  A.saveCfg = () => { try { localStorage.setItem(CKEY, JSON.stringify(A.cfg)); } catch (e) { /* ignore */ } A.bus.emit('cfg', A.cfg); };
  A.resetCfg = () => { Object.assign(A.cfg, A.clone(A.defaults)); A.saveCfg(); };
})(window.Atlas = window.Atlas || {});
