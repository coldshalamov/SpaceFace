#!/usr/bin/env node
/**
 * CX-182 — is a slow floor-marks call or slice its own work, a garbage collection, or the thread
 * taken away? Answered from the engine's trace instead of a guess.
 *
 * Boots the dev route into round 3 (the pack arrives about three seconds in, which is when every
 * slow call has been seen), records V8's garbage-collection events for the page's main thread
 * while marking every slow floor-marks update and every slow between-frame slice, then reports,
 * for each slow window, how much of it a collection covered and what an immediate repeat of the
 * same update cost.
 *
 *   node scripts/fleet/game-lock.mjs run -- node scripts/probe-cx182-hitch.mjs
 *
 * Writes .devshots/codex/CX-182/hitch.json.
 */
import { existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { freemem } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { requireGameLock } from './lib/gameLockOwnership.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { acquireVisualProbeServer } from './lib/visualProbeServer.mjs';
import { bootToMenu } from './player-truth/routes.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/probe-cx182-hitch.mjs');
const OUT = path.join(ROOT, '.devshots', 'codex', 'CX-182');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (message) => console.log(`[hitch] ${message}`);
const SLOW_UPDATE_MS = 1.2;
const SLOW_SLICE_MS = 3;
const FLIGHT_SECONDS = 20;

const executablePath = [
  process.env.SF_BROWSER_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean).find((c) => existsSync(c));
if (!executablePath) throw new Error('Chrome or Edge required');

const ownedServer = await acquireVisualProbeServer({ root: ROOT });
const { chromium } = await loadPlaywright();
const browser = await chromium.launch({
  headless: true,
  executablePath,
  args: ['--ignore-gpu-blocklist', '--enable-webgl', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--enable-precise-memory-info'],
});
const report = { packet: 'CX-182', round: Number(process.env.SF_HITCH_ROUND || 3), errors: [] };

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => report.errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') report.errors.push(`console.error: ${m.text()}`); });
  const cdp = await context.newCDPSession(page);
  // The machine beside the page: its load and its free memory every three seconds, so a stall can
  // be read against what the rest of the computer was doing at that moment.
  const machine = [];
  let sampler = setInterval(() => {
    const free = freemem();
    execFile('powershell.exe', ['-NoProfile', '-Command', '(Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average'], { timeout: 8000, windowsHide: true }, (error, stdout) => {
      const cpu = error ? null : Number(String(stdout).trim());
      machine.push({ unix: Date.now(), cpu: Number.isFinite(cpu) ? cpu : null, freeMiB: free / 1048576 });
    });
  }, 3000);
  sampler.unref?.();
  await page.addInitScript(() => {
    try { sessionStorage.setItem('sf.cinematicSeen', '1'); } catch (_) {}
    // Every idle callback is timed; the floor-marks slices are told apart by the system's own
    // slice counter moving while they run. Slow ones are marked for the trace.
    const native = window.requestIdleCallback;
    window.__hitch = { windows: [], slow: 0, beats: [], draws: [] };
    // A worker of this page beats every 4 ms on its own clock. If it kept beating through a slow
    // slice, only the main thread was held; if it fell silent too, the whole process was starved.
    try {
      const worker = new Worker(URL.createObjectURL(new Blob(
        ['const tick = () => { postMessage(performance.timeOrigin + performance.now()); setTimeout(tick, 4); }; tick();'],
        { type: 'text/javascript' },
      )));
      worker.onmessage = (e) => {
        window.__hitch.beats.push(e.data);
        if (window.__hitch.beats.length > 6000) window.__hitch.beats.splice(0, 2000);
      };
    } catch (_) { /* a page that forbids blob workers reports no beats */ }
    if (typeof native === 'function') {
      window.requestIdleCallback = (callback, options) => native((deadline) => {
        const fm = window.SF?.state?.render?.floorMarks;
        const slicesBefore = fm ? fm.stats.idleSlices : -1;
        const started = performance.now();
        callback(deadline);
        const ms = performance.now() - started;
        const slices = fm ? fm.stats.idleSlices - slicesBefore : 0;
        if (slices > 0 && ms > 3) {
          // What the slice was made of, from the system's own record of its last slice.
          const s = fm.stats;
          const t = fm.baker && fm.baker.timings ? fm.baker.timings.last : null;
          const r = (v) => Math.round(v * 100) / 100;
          window.__hitch.windows.push({
            kind: 'slice', ms: r(ms), start: started, end: started + ms, slices,
            mode: window.SF && window.SF.state ? window.SF.state.mode : null,
            pending: s.shadowPending, measureMs: r(s.lastMeasureMs),
            bakeMs: r(s.lastBakeMs), bakeStep: t ? { prepare: r(t.prepare), bind: r(t.bind), render: r(t.render), unbind: r(t.unbind) } : null,
            publishMs: r(s.lastPublishMs), admitMs: r(s.lastAdmitMs), drawMs: r(s.lastDrawMs),
          });
          window.__hitch.slow += 1;
        }
      }, options);
    }
  });
  const url = new URL(ownedServer.baseUrl);
  url.searchParams.set('swarmRound', String(report.round));
  await bootToMenu(page, url.toString(), (n, ok, d) => log(`${ok ? 'ok' : 'XX'} ${n}: ${d}`));

  // The engine's own record: V8's collections, this page's user-timing marks, and the main
  // thread's tasks, so a long one can be told from every other long one in the same run.
  await cdp.send('Tracing.start', {
    traceConfig: {
      includedCategories: ['disabled-by-default-v8.gc', 'blink.user_timing', 'toplevel', 'disabled-by-default-devtools.timeline', 'devtools.timeline'],
      recordMode: 'recordContinuously',
    },
    transferMode: 'ReturnAsStream',
  });

  // Wrap the GL calls that can block, so a slow slice can name the call. (A diagnostic run only:
  // every wrapped call costs a little.) Totals per call, and every single call over 2 ms with
  // its arguments, timed against the slow windows.
  await page.evaluate(() => {
    const install = () => {
      const renderSys = window.SF?.registry?.get?.('render');
      const gl = renderSys && renderSys.renderer && renderSys.renderer.getContext ? renderSys.renderer.getContext() : null;
      if (!gl || gl.__hitchWrapped) return !!gl;
      const h = window.__hitch;
      h.glTotals = {};
      h.glSlow = [];
      const describe = (name, args) => {
        switch (name) {
          case 'bufferData': return `target ${args[0]} size ${args[1] && args[1].byteLength != null ? args[1].byteLength : (args[1] && args[1].length != null ? args[1].length : args[1])} usage ${args[2]}`;
          case 'bufferSubData': return `target ${args[0]} offset ${args[1]} size ${args[2] && args[2].byteLength}`;
          case 'texImage2D': case 'texStorage2D': case 'texSubImage2D': return `${args[0]} ${args[1]} ${args[2]} ${args[3]} ${args[4]}`;
          case 'getProgramParameter': case 'getShaderParameter': return `program ${args[0]} pname ${args[1]}`;
          case 'drawElements': case 'drawArrays': case 'drawElementsInstanced': case 'drawArraysInstanced': return `${args[0]} count ${args[1]} ${name.includes('Instanced') ? `instances ${args[args.length - 1]}` : ''}`;
          default: return `${args[0]} ${args[1] ?? ''}`;
        }
      };
      // Every function of the context, so no call that can block is left out (a clear or a
      // viewport change can block as well as an upload can).
      const names = new Set();
      for (let proto = Object.getPrototypeOf(gl); proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
        for (const key of Object.getOwnPropertyNames(proto)) {
          try { if (key !== 'constructor' && typeof gl[key] === 'function') names.add(key); } catch (_) { /* a getter */ }
        }
      }
      for (const name of names) {
        const original = gl[name];
        if (typeof original !== 'function') continue;
        gl[name] = function hitchWrapped(...args) {
          const started = performance.now();
          try {
            return original.apply(this, args);
          } finally {
            const ms = performance.now() - started;
            const total = h.glTotals[name] || (h.glTotals[name] = { count: 0, ms: 0 });
            total.count += 1;
            total.ms += ms;
            // Every program link, however short: one during play is a program nobody warmed.
            if (name === 'linkProgram') {
              (h.glLinks || (h.glLinks = [])).push({ start: started, mode: window.SF && window.SF.state ? window.SF.state.mode : null });
            }
            // Every single call over 1 ms, with what it was asked for.
            if (ms > 1) h.glSlow.push({ name, ms: Math.round(ms * 100) / 100, start: started, end: started + ms, what: describe(name, args) });
          }
        };
      }
      gl.__hitchWrapped = true;
      return true;
    };
    window.__hitchGlInstall = install;
    install();
  });
  // Wrap the system's per-frame call: slow ones are marked, and repeated at once with no time
  // passed, which costs the work again but never the pause.
  await page.evaluate(() => {
    const install = () => {
      const fm = window.SF?.state?.render?.floorMarks;
      if (!fm || fm.__hitchWrapped) return !!fm;
      fm.__hitchWrapped = true;
      const own = fm.update;
      let n = 0;
      fm.update = function traced(dt, ctx) {
        const started = performance.now();
        const out = own.call(this, dt, ctx);
        const ms = performance.now() - started;
        n += 1;
        if (ms > 1.2) {
          const row = { kind: 'update', ms: Math.round(ms * 100) / 100, start: started, end: started + ms, dt,
            sim: ctx && ctx.state ? ctx.state.simTime : null, mode: ctx && ctx.state ? ctx.state.mode : null,
            pending: this.stats.shadowPending, kinds: this.stats.shadowKinds, bodies: this.stats.shadowBodies, marks: this.ring.activeCount };
          const again = performance.now();
          own.call(this, 0, ctx);
          row.againMs = Math.round((performance.now() - again) * 100) / 100;
          window.__hitch.windows.push(row);
        }
        return out;
      };
      // Every footprint draw, timed whole: a slice's cost is placed in a draw or outside them all.
      if (fm.baker && !fm.baker.__hitchWrapped) {
        fm.baker.__hitchWrapped = true;
        const ownBake = fm.baker.bake;
        fm.baker.bake = function tracedBake(box, slot, first, count) {
          const started = performance.now();
          try {
            return ownBake.call(this, box, slot, first, count);
          } finally {
            const t = fm.baker.timings.last;
            window.__hitch.draws.push({ start: started, ms: Math.round((performance.now() - started) * 100) / 100, first, count,
              leaves: box.leaves.length, prepare: t.prepare, bind: t.bind, render: t.render, unbind: t.unbind });
            if (window.__hitch.draws.length > 512) window.__hitch.draws.splice(0, 128);
          }
        };
      }
      return true;
    };
    window.__hitchInstall = install;
    install();
    new MutationObserver(install).observe(document, { childList: true, subtree: true });
  });

  await page.waitForFunction(() => {
    const run = window.SF?.state?.run;
    return !!(run && run.kind === 'survival');
  }, null, { timeout: 180_000 });
  await page.evaluate(() => { window.__hitchInstall && window.__hitchInstall(); window.__hitchGlInstall && window.__hitchGlInstall(); });
  const launchDeadline = Date.now() + 180_000;
  while (Date.now() < launchDeadline) {
    const button = page.locator('#screens button:visible').filter({ hasText: /^(Launch round \d+|Keep current loadout|Continue)\b/ }).first();
    if (await button.count().catch(() => 0) > 0 && await button.isVisible().catch(() => false)) {
      await button.click({ timeout: 30_000 });
      log('pressed the round\u2019s launch control');
      break;
    }
    const mode = await page.evaluate(() => window.SF?.state?.mode).catch(() => null);
    if (mode === 'flight') break;
    await sleep(500);
  }
  const waitStart = Date.now();
  for (;;) {
    const diag = await page.evaluate(() => {
      const st = window.SF?.state;
      const fm = st?.render?.floorMarks;
      return { mode: st?.mode, active: fm?.stats.active, bodies: fm?.stats.shadowBodies, wrapped: !!(fm && fm.__hitchWrapped) };
    }).catch(() => null);
    if (diag && diag.mode === 'flight' && diag.active === true) break;
    if (Date.now() - waitStart > 280_000) throw new Error(`timed out: ${JSON.stringify(diag)}`);
    await sleep(400);
  }
  // Dismiss whatever the round puts up between rounds, and let the pack arrive.
  for (let i = 0; i < FLIGHT_SECONDS * 2; i++) {
    await sleep(500);
    const draft = page.locator('[data-screen="crucibleDraft"]');
    if (await draft.count() > 0 && await draft.first().isVisible().catch(() => false)) {
      const button = draft.locator('button:visible').filter({ hasText: /^(Launch|Continue|Next|Take the win|Keep going)\b/ }).first();
      if (await button.count() > 0) await button.click({ timeout: 3000 }).catch(() => {});
      else await page.keyboard.press('Enter').catch(() => {});
    }
  }

  // One mark on the page's main thread ties the trace's clock to performance.now().
  const anchor = await page.evaluate(() => {
    const now = performance.now();
    performance.mark('cx182-hitch-clock');
    return { now, unix: Date.now(), windows: window.__hitch.windows, stats: { ...window.SF.state.render.floorMarks.stats }, bakeTimings: window.SF.state.render.floorMarks.baker ? JSON.parse(JSON.stringify(window.SF.state.render.floorMarks.baker.timings)) : null, glTotals: window.__hitch.glTotals || null, glSlow: window.__hitch.glSlow || [], glLinks: window.__hitch.glLinks || [], beats: window.__hitch.beats || [], draws: window.__hitch.draws || [] };
  });
  if (sampler) { clearInterval(sampler); }
  report.machine = machine;

  const complete = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve));
  await cdp.send('Tracing.end');
  const { stream } = await complete;
  let traceText = '';
  for (;;) {
    const chunk = await cdp.send('IO.read', { handle: stream });
    traceText += chunk.base64Encoded ? Buffer.from(chunk.data, 'base64').toString('utf8') : chunk.data;
    if (chunk.eof) break;
  }
  await cdp.send('IO.close', { handle: stream }).catch(() => {});
  const events = JSON.parse(traceText).traceEvents || [];

  const anchorEvent = events.find((e) => e.name === 'cx182-hitch-clock' && (e.ph === 'R' || e.ph === 'I' || e.ph === 'i' || e.ph === 'n'));
  if (!anchorEvent) throw new Error('the clock anchor never reached the trace');
  // Trace time is microseconds on the same monotonic clock as performance.now(), to within a constant.
  const traceToPerf = anchor.now - anchorEvent.ts / 1000;
  const tid = anchorEvent.tid;
  const pid = anchorEvent.pid;
  // Collections on this thread: the union of every V8 GC phase's interval, so nested phases count once.
  const gc = events
    .filter((e) => e.pid === pid && e.tid === tid && /^V8\.GC|GC_|MajorGC|MinorGC|BlinkGC/.test(e.name) && e.ph === 'X' && Number.isFinite(e.dur))
    .map((e) => ({ name: e.name, start: e.ts / 1000 + traceToPerf, end: (e.ts + e.dur) / 1000 + traceToPerf }))
    .sort((a, b) => a.start - b.start);
  const gcNames = {};
  for (const g of gc) gcNames[g.name] = (gcNames[g.name] || 0) + 1;
  const merged = [];
  for (const g of gc) {
    const last = merged[merged.length - 1];
    if (last && g.start <= last.end) { if (g.end > last.end) last.end = g.end; } else merged.push({ start: g.start, end: g.end });
  }
  const overlap = (w) => merged.reduce((sum, g) => sum + Math.max(0, Math.min(g.end, w.end) - Math.max(g.start, w.start)), 0);
  // What the worker's clock did across a window: its beats in and around it, and the longest
  // silence between two of them.
  const heartbeat = (w) => {
    const beats = (anchor.beats || []).filter((b) => b > w.start - 30 && b < w.end + 30);
    let gap = 0;
    for (let i = 1; i < beats.length; i++) gap = Math.max(gap, beats[i] - beats[i - 1]);
    return { beats: beats.length, inside: (anchor.beats || []).filter((b) => b >= w.start && b <= w.end).length, longestSilenceMs: Math.round(gap * 10) / 10 };
  };
  const windows = anchor.windows.map((w) => {
    const covered = overlap(w);
    const names = gc.filter((g) => g.start < w.end && g.end > w.start).map((g) => g.name);
    const accounted = w.kind === 'slice' ? (w.measureMs || 0) + (w.bakeMs || 0) * (w.slices || 1) : null;
    const draws = (anchor.draws || []).filter((d) => d.start < w.end && d.start + d.ms > w.start);
    const heart = heartbeat(w);
    return {
      kind: w.kind, ms: w.ms, start: Math.round(w.start), end: Math.round(w.end), dt: w.dt == null ? null : Number(w.dt.toFixed(4)), sim: w.sim, mode: w.mode,
      pending: w.pending, kinds: w.kinds, bodies: w.bodies, marks: w.marks, slices: w.slices, againMs: w.againMs,
      measureMs: w.measureMs, bakeMs: w.bakeMs, bakeStep: w.bakeStep, publishMs: w.publishMs, admitMs: w.admitMs, drawMs: w.drawMs,
      accountedMs: accounted == null ? null : Math.round(accounted * 100) / 100,
      // The GL calls over 1 ms that ran inside this window, worst first.
      glSlow: (anchor.glSlow || []).filter((g) => g.start < w.end && g.end > w.start).sort((a, b) => b.ms - a.ms).slice(0, 6),
      draws: { count: draws.length, ms: Math.round(draws.reduce((sum, d) => sum + d.ms, 0) * 100) / 100, worst: draws.sort((a, b) => b.ms - a.ms).slice(0, 3) },
      heartbeat: heart,
      gcInsideMs: Math.round(covered * 100) / 100, unexplainedMs: Math.round((w.ms - covered) * 100) / 100,
      verdict: covered > w.ms * 0.5 ? 'a collection ran inside it' : (w.againMs != null && w.againMs < w.ms * 0.25 ? 'a pause: the same call repeated at once is fast' : (w.kind === 'slice' ? 'slice work' : 'work or an untraced pause')),
      gcEvents: [...new Set(names)],
    };
  });
  const flight = windows.filter((w) => w.mode === 'flight');
  // Every long task of the page's main thread (20 ms and more), outermost ones only: the share of
  // each that a floor-marks slice covered, and the names of what ran longest inside the rest.
  const perfOf = (ts) => ts / 1000 + traceToPerf;
  const threadEvents = events.filter((e) => e.pid === pid && e.tid === tid && e.ph === 'X' && Number.isFinite(e.dur));
  const longTasks = threadEvents.filter((e) => e.dur >= 20000)
    .map((e) => ({ name: e.name, start: perfOf(e.ts), end: perfOf(e.ts + e.dur) }))
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const outermost = [];
  for (const task of longTasks) {
    const last = outermost[outermost.length - 1];
    if (last && task.start >= last.start && task.end <= last.end + 0.5) continue;
    outermost.push(task);
  }
  report.longTasks = outermost.map((task) => {
    const ms = task.end - task.start;
    const covered = windows.filter((w) => w.kind === 'slice').reduce((sum, w) => sum + Math.max(0, Math.min(w.end, task.end) - Math.max(w.start, task.start)), 0);
    const inside = threadEvents
      .filter((e) => perfOf(e.ts) >= task.start && perfOf(e.ts + e.dur) <= task.end && e.dur / 1000 < ms - 0.5)
      .sort((a, b) => b.dur - a.dur).slice(0, 3).map((e) => `${e.name} ${(e.dur / 1000).toFixed(1)}`);
    return { ms: Math.round(ms * 100) / 100, start: Math.round(task.start), floorMarksShare: Math.round((covered / ms) * 100) / 100, name: task.name, inside };
  });
  report.longTaskCount = report.longTasks.length;
  report.sliceWindowsAll = windows.filter((w) => w.kind === 'slice').length;
  report.gcEventsOnMainThread = gcNames;
  report.gcCoveredMsTotal = Math.round(merged.reduce((sum, g) => sum + g.end - g.start, 0) * 100) / 100;
  report.stats = anchor.stats;
  report.bakeStepMaxMs = anchor.bakeTimings ? anchor.bakeTimings.max : null;
  report.glTotals = anchor.glTotals;
  report.programLinksByMode = (anchor.glLinks || []).reduce((out, l) => { out[l.mode || '?'] = (out[l.mode || '?'] || 0) + 1; return out; }, {});
  report.windows = windows;
  report.traceClockOffsetMs = Math.round(traceToPerf * 1000) / 1000;

  log(`collections seen on the page's main thread: ${JSON.stringify(gcNames)}`);
  log(`floor-marks stats at the end: ${JSON.stringify({ maxUpdateMs: anchor.stats.maxUpdateMs, idleSlices: anchor.stats.idleSlices, maxIdleSliceMs: anchor.stats.maxIdleSliceMs, maxMeasureMs: anchor.stats.maxMeasureMs, maxMeasureKey: anchor.stats.maxMeasureKey, maxBakeMs: anchor.stats.maxBakeMs, maxBakeKey: anchor.stats.maxBakeKey, maxPublishMs: anchor.stats.maxPublishMs, maxPublishKey: anchor.stats.maxPublishKey })}`);
  log(`bake step maxima (ms): ${JSON.stringify(report.bakeStepMaxMs)}`);
  log(`program links by game mode: ${JSON.stringify(report.programLinksByMode)}`);
  const glByTime = Object.entries(anchor.glTotals || {}).sort((a, b) => b[1].ms - a[1].ms).slice(0, 8);
  log(`GL calls by main-thread time, whole run: ${glByTime.map(([name, t]) => `${name} ${Math.round(t.ms)} ms over ${t.count}`).join('; ')}`);
  log(`slow windows (update > ${SLOW_UPDATE_MS} ms, slice > ${SLOW_SLICE_MS} ms): ${windows.length} slices in all, ${windows.filter((w) => w.kind === 'update').length} updates; ${flight.length} of them in flight`);
  for (const w of windows.filter((x) => x.kind === 'slice' && x.mode !== 'flight')) {
    log(`  ${w.mode || '?'}: a ${w.ms} ms slice (measure ${w.measureMs}, bake ${w.bakeMs}, render step ${w.bakeStep ? w.bakeStep.render : '-'})`);
  }
  for (const w of flight) {
    log(`  ${w.kind.padEnd(6)} ${String(w.ms).padStart(7)} ms  sim ${String(w.sim == null ? '-' : w.sim.toFixed(2)).padStart(6)}  ${w.kind === 'slice' ? `measure ${String(w.measureMs).padStart(5)}  bake ${String(w.bakeMs).padStart(5)}  publish ${String(w.publishMs).padStart(5)} (admit ${String(w.admitMs).padStart(4)})  render-step ${String(w.bakeStep ? w.bakeStep.render : '-').padStart(5)}  draws ${w.draws.count} in ${w.draws.ms} ms  worker beats ${w.heartbeat.inside}, longest silence ${w.heartbeat.longestSilenceMs}  ` : `bodies ${String(w.bodies).padStart(2)}  again ${String(w.againMs ?? '-').padStart(5)}  `}gc inside ${String(w.gcInsideMs).padStart(5)}  ${w.verdict}${w.gcEvents.length ? `  [${w.gcEvents.slice(0, 3).join(', ')}]` : ''}`);
    for (const g of w.glSlow) log(`          gl.${g.name} ${g.ms} ms  ${g.what}`);
    for (const d of w.draws.worst) log(`          draw leaves ${d.first}+${d.count} of ${d.leaves}: ${d.ms} ms (prepare ${d.prepare}, bind ${d.bind}, render ${d.render}, unbind ${d.unbind})`);
    const m = machine.filter((s) => s.unix >= anchor.unix - anchor.now + w.start - 1500 && s.unix <= anchor.unix - anchor.now + w.end + 1500);
    if (m.length) log(`          machine then: ${m.map((s) => `cpu ${s.cpu}% free ${(s.freeMiB / 1024).toFixed(0)} MiB`).join('; ')}`);
  }
  log(`floor-marks stats at the end: ${JSON.stringify({ maxPublishMs: anchor.stats.maxPublishMs, maxPublishKey: anchor.stats.maxPublishKey, maxAdmitMs: anchor.stats.maxAdmitMs, maxAdmitKey: anchor.stats.maxAdmitKey, maxDrawMs: anchor.stats.maxDrawMs, maxDrawKey: anchor.stats.maxDrawKey })}`);
  // The flight began at about the first slice window the page reported in flight mode.
  const firstFlight = flight.length ? Math.min(...flight.map((w) => w.start)) : null;
  const longFlight = report.longTasks.filter((task) => firstFlight != null && task.start >= firstFlight - 3000);
  log(`long main-thread tasks (20 ms and more): ${report.longTaskCount} in the run, ${longFlight.length} of them in flight, ${longFlight.filter((task) => task.floorMarksShare >= 0.5).length} of those floor-marks slices`);
  for (const task of [...report.longTasks].sort((a, b) => b.ms - a.ms).slice(0, 14)) {
    log(`  ${String(task.ms).padStart(7)} ms  ${firstFlight != null && task.start >= firstFlight - 3000 ? 'flight' : 'before'}  floor-marks ${String(Math.round(task.floorMarksShare * 100)).padStart(3)}%  ${task.name}  [${task.inside.join('; ')}]`);
  }
  writeFileSync(path.join(OUT, 'hitch.json'), `${JSON.stringify(report, null, 1)}\n`);
  log(`errors: ${JSON.stringify(report.errors.slice(0, 6))}`);
} finally {
  await browser.close().catch(() => {});
  await ownedServer.close().catch(() => {});
}
