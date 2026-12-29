// The page half behind crowd-test.mjs --page: the real game in a browser, the same held
// crowd as the headless arm, one measured window per fight. Built from the two page shoes
// that already fit: crowd-draw.mjs (server, ?swarmRound= door, worker rig, GL counters)
// and playframes.mjs (the hitch-recorder observeFrame hook). Differences from crowd-draw:
// both doors (?swarmRound= and ?sector=), powers and the Rope in the hand, the five-way
// frame split, GPU-timer window deltas, and the invalid rules in pageBenchMath.mjs.
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  colSummary, gpuWindowDelta, invalidReasons, longestGapMs, presentedIntervalsMs, splitFrameMs,
  summarizeTurns, under16_7,
} from './pageBenchMath.mjs';

// The same fixed arithmetic lump the headless arm prints (crowd-test.mjs controlMs):
// beside every fight, so a slow laptop is never read as a slow frame.
let controlSink = 0;
function controlMs() {
  const run = () => {
    const t = performance.now();
    let x = 1;
    for (let i = 0; i < 4e6; i++) x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    controlSink ^= x;
    return performance.now() - t;
  };
  run(); run();
  const runs = [run(), run(), run(), run(), run()].sort((a, b) => a - b);
  return Math.round(runs[2] * 1000) / 1000;
}
const pct = (v) => (v == null || !Number.isFinite(v) ? 'null' : `${(v * 100).toFixed(1)}%`);

// Counts what GL is actually asked to draw, every pass, since renderer.info resets per pass
// (crowd-draw.mjs:29-70, kept so draws/triangles are the driver's truth, not one pass's).
const INIT = `(() => {
  const d = window.__pageBenchGl = { calls: 0, tris: 0, on: false, rows: [] };
  const P = WebGL2RenderingContext.prototype;
  const tris = (mode, n) => mode === 4 ? n / 3 : (mode === 5 || mode === 6) ? Math.max(0, n - 2) : 0;
  const wrap = (name, count) => { const f = P[name]; P[name] = function (...a) { d.calls++; d.tris += count(a); return f.apply(this, a); }; };
  wrap('drawArrays', (a) => tris(a[0], a[2]));
  wrap('drawElements', (a) => tris(a[0], a[1]));
  wrap('drawArraysInstanced', (a) => tris(a[0], a[2]) * a[3]);
  wrap('drawElementsInstanced', (a) => tris(a[0], a[1]) * a[4]);
  wrap('drawRangeElements', (a) => tris(a[0], a[3]));
  const getExtension = P.getExtension;
  P.getExtension = function (name) {
    const ext = getExtension.call(this, name);
    if (ext && name === 'WEBGL_multi_draw' && !ext.__pageBench) {
      ext.__pageBench = true;
      for (const [m, c, n] of [['multiDrawArraysWEBGL', 3], ['multiDrawElementsWEBGL', 1],
        ['multiDrawArraysInstancedWEBGL', 3, 5], ['multiDrawElementsInstancedWEBGL', 1, 6]]) {
        const f = ext[m];
        ext[m] = function (...a) {
          d.calls++;
          for (let i = 0; i < a[a.length - 1]; i++) d.tris += tris(a[0], a[c][a[c + 1] + i]) * (n ? a[n][a[n + 1] + i] : 1);
          return f.apply(ext, a);
        };
      }
    }
    return ext;
  };
  let last = performance.now();
  const tick = () => {
    const t = performance.now();
    if (d.on) d.rows.push({ interval: t - last, calls: d.calls, tris: d.tris });
    last = t; d.calls = 0; d.tris = 0;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})();`;

// Runs inside the sim worker. The rig's hold keeps the pilot alive and the crowd at
// target (crowdRig.mjs:161-167); the counters only listen while measuring.
async function installInWorker({ target, keepBrood }) {
  const at = (p) => import(new URL(p, self.location.origin).href);
  const host = (await import(self.location.href)).currentWorkerHost?.();
  if (!host) throw new Error('currentWorkerHost() gave no host');
  const rigMod = await at('/scripts/lib/crowdRig.mjs');
  const helpers = host.runtime.getHelpers();
  if (target.light > 0 && !rigMod.lightSupport(helpers.pack)) return { built: false };
  const { materializeWaveBatch } = await at('/src/systems/waveMaterialization.js');
  const { activeFoundryHall } = await at('/src/systems/foundryHallRuntime.js');
  const { rankFoundryDoors } = await at('/src/data/foundryHall.js');
  const layout = await at('/src/core/battle/battleLayout.js'); // the census reads the light side's fire through it
  const rig = rigMod.createCrowdRig(host, { helpers, materializeWaveBatch, activeFoundryHall, rankFoundryDoors, layout },
    { ...target, keepBrood });
  // prepare() quiets the survival owners (crowdRig.mjs:88-109); an Adventure sector has
  // no survival run to quiet, and hold() caps the spawn budget on every tick anyway.
  const isSurvival = host.state.run?.kind === 'survival';
  if (isSurvival) rig.prepare();
  const crowd = self.__crowd = { rig, host, errors: [], measuring: false, shotsFired: 0, grabs: 0,
    hits: 0, bounces: 0, deaths: 0, isSurvival };
  host.bus.on('entity:spawned', ({ entity: e } = {}) => {
    if (crowd.measuring && e?.type === 'projectile' && e.ownerId === host.state.playerId) crowd.shotsFired++;
  });
  host.bus.on('tether:latched', () => { if (crowd.measuring) crowd.grabs++; });
  // What the fight contained, counted on the same bus facts the headless arm counts:
  // projectile impacts, announced bounces, entity deaths (see ASSUMPTIONS.md).
  host.bus.on('projectile:hit', () => { if (crowd.measuring) crowd.hits++; });
  host.bus.on('projectile:bounced', () => { if (crowd.measuring) crowd.bounces++; });
  host.bus.on('entity:killed', () => { if (crowd.measuring) crowd.deaths++; });
  crowd.timer = setInterval(() => {
    try { rig.hold(); } catch (e) { if (crowd.errors.length < 5) crowd.errors.push(String(e?.stack || e)); }
  }, 16);
  return { built: true, isSurvival };
}
const readWorker = () => {
  const { rig, host, errors, shotsFired, grabs, hits, bounces, deaths } = self.__crowd;
  const st = host.state, p = st.entities.get(st.playerId);
  return { ...rig.census(), tick: st.tick, simTime: st.simTime, phase: st.run?.phase ?? null, mode: st.mode,
    docked: st.ui?.docked === true,
    playerAlive: !!p && p.alive !== false, playerHull: p?.hull ?? null,
    playerSpeed: p ? Math.hypot(p.vel?.x || 0, p.vel?.z || 0) : 0,
    tetherActive: !!(st.player?.tether?.active || st.player?.remoteMassline?.active),
    shotsFired, grabs, hits, bounces, deaths, aim: rig.aimPoint(), errors };
};

async function freePort(start) {
  for (let port = start; port < start + 80; port++) {
    if (await new Promise((done) => {
      const s = createServer();
      s.once('error', () => done(false));
      s.listen(port, '127.0.0.1', () => s.close(() => done(true)));
    })) return port;
  }
  throw new Error('no free port');
}

async function startServer(root) {
  const port = await freePort(8730);
  const url = `http://127.0.0.1:${port}/`;
  const child = spawn(process.execPath, ['server.js', String(port)], {
    cwd: root, stdio: 'ignore', windowsHide: true,
    env: { ...process.env, SPACEFACE_PLAYER_STORE_DIR: '', SPACEFACE_USER_CONTENT_DIR: '', SPACEFACE_DEV_SIM_WORKER_BUNDLE: '0' },
  });
  for (let i = 0; i < 80; i++) {
    if (child.exitCode != null) throw new Error('dev server exited');
    try { if ((await fetch(url)).ok) return { url, kill: () => child.kill() }; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  child.kill();
  throw new Error('dev server never became reachable');
}

const gpuSnapOf = (page) => page.evaluate(() => {
  const t = window.SF?.state?.render?.gpuTimers;
  if (!t) return { status: 'unavailable', summary: null, capability: null };
  try { t.poll?.(); } catch { /* readback is best-effort */ }
  return { status: t.status ?? null, summary: t.getSplitSummary?.(null) ?? null, capability: t.getCapability?.() ?? null };
}).catch(() => ({ status: 'unavailable', summary: null, capability: null }));

const resolutionOf = (page) => page.evaluate(() => {
  // getSize/getDrawingBufferSize write into a caller vector (three.module.js:18066-18123):
  // called bare they throw, which is why the recorded resolution used to read null.
  const render = window.SF?.state?.render;
  const r = render?.renderer;
  const vec = () => ({ x: 0, y: 0, set(x, y) { this.x = x; this.y = y; return this; },
    floor() { this.x = Math.floor(this.x); this.y = Math.floor(this.y); return this; } });
  const size = r?.getSize?.(vec()) ?? null;
  const buf = r?.getDrawingBufferSize?.(vec()) ?? null;
  const sceneTarget = render?._renderGraph?.sceneTarget ?? r?.getRenderTarget?.() ?? null;
  const c = document.getElementById('gl-canvas');
  return { cssWidth: size?.x ?? innerWidth, cssHeight: size?.y ?? innerHeight,
    bufferWidth: buf?.x ?? c?.width ?? null, bufferHeight: buf?.y ?? c?.height ?? null,
    pixelRatio: r?.getPixelRatio?.() ?? devicePixelRatio ?? 1,
    devicePixelRatio: devicePixelRatio || 1, viewportWidth: innerWidth, viewportHeight: innerHeight,
    sceneTargetWidth: sceneTarget?.width ?? null, sceneTargetHeight: sceneTarget?.height ?? null };
}).catch(() => null);

async function runFight(browser, url, fight, opts) {
  const { target, seconds, warmSeconds, pageCpu, holdFire = false } = opts;
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const load = { bootSpans: null, timedOutStages: null };
  try {
    await context.addInitScript(INIT);
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => { if (pageErrors.length < 8) pageErrors.push(String(e.message || e).slice(0, 300)); });
    const tNav = Date.now();
    await page.goto(`${url}?${fight.query}&gpuTimers=1`, { waitUntil: 'domcontentloaded', timeout: 240000 });
    load.domContentLoadedMs = Date.now() - tNav;
    const deadline = Date.now() + 420000;
    for (;;) {
      const s = await page.evaluate(() => {
        const st = window.SF?.state;
        return { mode: st?.mode, phase: st?.run?.phase,
          player: !!(st?.playerId != null && st?.entities?.get?.(st.playerId)) };
      }).catch(() => ({}));
      const ready = fight.ready(s);
      if (ready) { load.readyMs = Date.now() - tNav; break; }
      if (Date.now() > deadline) throw new Error(`never reached flight: ${JSON.stringify(s)} ${pageErrors.join(' | ')}`);
      if (fight.draft && s.mode === 'flight') await page.evaluate(() => {
        window.SF.bus.emit('run:draftPickRequested', { offerId: null });
        const b = [...document.querySelectorAll('#screens button')]
          .find((x) => /launch|fight|deploy|skip|continue/i.test(x.textContent) && !x.disabled);
        b?.click();
      }).catch(() => {});
      await page.waitForTimeout(700);
    }
    const worker = page.workers().find((w) => w.url().includes('wholeSimBrowserWorker'));
    if (!worker) throw new Error(`sim worker not found among ${page.workers().map((w) => w.url())}`);
    const installed = await worker.evaluate(installInWorker, { target, keepBrood: opts.keepBrood === true });
    if (!installed.built) return { status: 'not built yet', reason: 'helpers.pack.spawn / count are absent', load, pageErrors };

    // Every presented frame's own numbers, through the recorder the game already fills
    // (playframes.mjs:18-22): renderPrepare/Draw/Post, ui, vfx and the worker step cost.
    const hook = await page.evaluate(() => {
      const r = window.SF?.state?.hitchRecorder;
      if (!r || typeof r.observeFrame !== 'function') return { installed: false };
      const was = r.observeFrame;
      window.__pageBenchRows = [];
      window.__pageBenchTurns = [];
      r.observeFrame = function benchRows(s, at) {
        const o = { at };
        for (const k in s) if (typeof s[k] === 'number' || typeof s[k] === 'boolean') o[k] = s[k];
        window.__pageBenchRows.push(o);
        return was.apply(this, arguments);
      };
      // Per-turn truth beside the per-frame rows: stepsMs held stepsExecuted steps
      // (laneSimulationService.js:2757-2763 via frameTruth.js:376-385), which the
      // presented rows never carry — their steps count stays 0 on the worker lane.
      let turnHook = false;
      if (typeof r.noteWorkerReply === 'function') {
        const wasTurn = r.noteWorkerReply;
        r.noteWorkerReply = function benchTurns(s) {
          if (window.__pageBenchGl?.on) window.__pageBenchTurns?.push({
            stepsMs: s?.stepsMs ?? null, steps: s?.stepsExecuted ?? s?.steps ?? null, workMs: s?.workMs ?? null });
          return wasTurn.apply(this, arguments);
        };
        turnHook = true;
      }
      return { installed: true, turnHook };
    }).catch(() => ({ installed: false }));

    // The busy hand: thrust and trigger held, aim on the worker's nearest enemy, turns,
    // the five powers cycled (Digit1-5, inputBindingLabels.js:26-29,76) and the Rope
    // double-tapped (KeyF, swarmControls.js:39). Playwright sends real trusted keys, so
    // the game's own capture stamps pressed:true on each descriptor (inputCapture.js:275).
    await page.mouse.move(900, 360);
    if (!holdFire) await page.mouse.down();
    await page.keyboard.down('KeyW');
    let beat = 0;
    const hand = async () => {
      const w = await worker.evaluate(readWorker);
      if (w.aim) {
        const at = await page.evaluate(({ x, z }) => {
          const v = window.SF.helpers?.worldToScreen?.({ x, z });
          return v && !v.behind ? { x: v.x, y: v.y } : null;
        }, w.aim).catch(() => null);
        if (at) await page.mouse.move(Math.min(1270, Math.max(10, at.x)), Math.min(710, Math.max(10, at.y)));
      }
      // A press swallowed by a closing menu would leave the trigger up for the whole fight.
      if (!holdFire && beat % 8 === 0) { await page.mouse.up(); await page.mouse.down(); }
      const turn = beat % 8 < 2 ? 'KeyA' : beat % 8 < 4 ? null : beat % 8 < 6 ? 'KeyD' : null;
      if (turn) await page.keyboard.press(turn, { delay: 100 });
      if (beat % 14 === 13) await page.keyboard.press(`Digit${1 + (Math.floor(beat / 14) % 5)}`);
      if (beat % 28 === 27) {
        await page.keyboard.press('KeyF');
        await page.waitForTimeout(250);
        await page.keyboard.press('KeyF');
      }
      beat++;
      return w;
    };

    const fillStart = Date.now();
    const fillBy = fillStart + 120000;
    for (;;) {
      const w = await hand();
      if (w.errors.length) throw new Error(`crowd rig failed in the worker: ${w.errors[0]}`);
      if (w.full >= target.full * 0.95 && w.light >= target.light * 0.95) break;
      if (Date.now() > fillBy) throw new Error(`crowd never filled: full ${w.full}/${target.full}, light ${w.light}/${target.light}`);
      await page.waitForTimeout(100);
    }
    load.fillMs = Date.now() - fillStart;
    await page.waitForTimeout(warmSeconds * 1000); // pipelines compile, the fight closes in

    const gpuStart = await gpuSnapOf(page);
    const resStart = await resolutionOf(page);
    await worker.evaluate(() => { const c = self.__crowd; c.shotsFired = 0; c.grabs = 0; c.hits = 0; c.bounces = 0; c.deaths = 0; c.measuring = true; });
    await page.evaluate(() => { window.__pageBenchRows.length = 0; window.__pageBenchTurns.length = 0; window.__pageBenchGl.rows.length = 0; window.__pageBenchGl.on = true; });
    const cdp = pageCpu ? await context.newCDPSession(page) : null;
    if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 250 }); await cdp.send('Profiler.start'); }
    const samples = [];
    const t0 = Date.now();
    while (Date.now() - t0 < seconds * 1000) { samples.push(await hand()); await page.waitForTimeout(150); }
    const wallSeconds = (Date.now() - t0) / 1000;
    if (cdp) writeFileSync(pageCpu, JSON.stringify((await cdp.send('Profiler.stop')).profile));
    await worker.evaluate(() => { self.__crowd.measuring = false; }).catch(() => {});
    const end = samples.at(-1) || {};
    const rows = await page.evaluate(() => { window.__pageBenchGl.on = false; return window.__pageBenchRows || []; }).catch(() => []);
    const turns = await page.evaluate(() => window.__pageBenchTurns || []).catch(() => []);
    const glRows = await page.evaluate(() => window.__pageBenchGl?.rows || []).catch(() => []);
    const gpuEnd = await gpuSnapOf(page);
    const resEnd = await resolutionOf(page);
    const boot = await page.evaluate(() => {
      const b = window.SF?.state?.hitchRecorder?.ringReport?.('page-bench')?.boot;
      return b ? { spans: b.spans, timedOutStages: b.timedOutStages } : null;
    }).catch(() => null);
    if (boot) { load.bootSpans = boot.spans; load.timedOutStages = boot.timedOutStages; }
    const gpuName = await page.evaluate(() => {
      const gl = window.SF?.state?.render?.renderer?.getContext?.();
      const ext = gl?.getExtension('WEBGL_debug_renderer_info');
      return gl ? String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : null;
    }).catch(() => null);
    return finishFight({ fight, target, seconds, wallSeconds, samples, rows, turns, glRows, end,
      gpuStart, gpuEnd, resStart, resEnd, hook, gpuName, load, pageErrors, holdFire });
  } finally {
    await context.close().catch(() => {});
  }
}

function finishFight({ fight, target, seconds, wallSeconds, samples, rows, turns, glRows, end,
  gpuStart, gpuEnd, resStart, resEnd, hook, gpuName, load, pageErrors, holdFire }) {
  const presented = rows.filter((r) => r.framePresented !== false);
  const splits = presented.map(splitFrameMs);
  const intervals = presentedIntervalsMs(rows);
  const under = under16_7(intervals);
  const turnSummary = summarizeTurns(turns);
  let flownWu = 0;
  for (let i = 1; i < samples.length; i++) {
    const dt = (samples[i].simTime ?? 0) - (samples[i - 1].simTime ?? 0);
    if (dt > 0) flownWu += (samples[i].playerSpeed + samples[i - 1].playerSpeed) / 2 * dt;
  }
  const evidence = {
    seconds, flownWu: Math.round(flownWu),
    burningMax: samples.reduce((m, s) => Math.max(m, (s.burningFull || 0) + (s.burningLight || 0)), 0),
    shotsFired: end.shotsFired || 0, grabs: end.grabs || 0,
    playerDied: samples.some((s) => !s.playerAlive || (Number.isFinite(s.playerHull) && s.playerHull <= 0)),
    resultsSeen: samples.some(fight.results),
    frameCount: presented.length, holdFire: holdFire === true,
    targetFull: target.full, targetLight: target.light,
    liveMeanFull: colSummary(samples, 'full').mean, liveMeanLight: colSummary(samples, 'light').mean,
  };
  const problems = invalidReasons(evidence);
  if (!hook?.installed) problems.push('hitch-recorder hook not installed; no frame rows could be read');
  const softwareRenderer = !gpuName || /swiftshader|llvmpipe|basic render|software/i.test(gpuName);
  if (softwareRenderer) problems.push(`software renderer: ${gpuName}`);
  if (samples.some((s) => s.errors?.length)) problems.push(`crowd rig errors: ${samples.find((s) => s.errors?.length).errors[0]}`);
  const rowStepMs = colSummary(presented, 'workerStepsMs');
  const stepMs = turnSummary.turns ? turnSummary.stepMs : rowStepMs;
  const turnMs = turnSummary.turns ? turnSummary.turnMs : rowStepMs;
  const frame = {
    syncMs: colSummary(splits, 'syncMs'), drawMs: colSummary(splits, 'drawMs'),
    effectsMs: colSummary(splits, 'effectsMs'), hudMs: colSummary(splits, 'hudMs'),
    restMs: colSummary(splits, 'restMs'), callbackMs: colSummary(splits, 'callbackMs'),
    renderMs: colSummary(presented, 'renderMs'), intervalMs: colSummary(presented, 'rawFrameDtMs'),
  };
  const gpuWindow = gpuWindowDelta(gpuStart?.summary, gpuEnd?.summary);
  return {
    status: problems.length ? 'invalid' : 'measured', problems, query: fight.query,
    seconds, wallSeconds, target, hookInstalled: !!hook?.installed,
    stepMs, turnMs, turns: turnSummary.turns, turnHookInstalled: hook?.turnHook === true,
    workerWorkMs: colSummary(presented, 'workerWorkMs'), frame,
    frames: presented.length,
    under16_7: under.share, under16_7_time_share: under.timeShare, longestGapMs: longestGapMs(intervals),
    gpu: { status: gpuEnd?.status ?? 'unavailable', capability: gpuEnd?.capability,
      window: gpuWindow, totalAvgMs: gpuWindow?.total?.avgMs ?? null, renderer: gpuName, softwareRenderer },
    drawCalls: colSummary(glRows, 'calls'), triangles: colSummary(glRows, 'tris'),
    drawCallsSampled: colSummary(presented, 'drawCalls'), trianglesSampledK: colSummary(presented, 'trianglesK'),
    programs: colSummary(presented, 'programCount'),
    resolution: { start: resStart, end: resEnd },
    load, live: { full: colSummary(samples, 'full'), light: colSummary(samples, 'light'),
      burningFull: colSummary(samples, 'burningFull'), burningLight: colSummary(samples, 'burningLight'),
      playerShots: colSummary(samples, 'playerShots'), enemyShots: colSummary(samples, 'enemyShots'),
      wrecks: colSummary(samples, 'wrecks') },
    fight: { pilotShotsMean: colSummary(samples, 'playerShots').mean,
      enemyShotsMean: colSummary(samples, 'enemyShots').mean,
      hits: end.hits || 0, bounces: end.bounces || 0, deaths: end.deaths || 0,
      wrecksMean: colSummary(samples, 'wrecks').mean },
    hits: end.hits || 0, bounces: end.bounces || 0, deaths: end.deaths || 0, holdFire: holdFire === true,
    liveFullMean: evidence.liveMeanFull, liveLightMean: evidence.liveMeanLight,
    burningMax: evidence.burningMax, shotsFired: evidence.shotsFired, grabs: evidence.grabs,
    flownWu: evidence.flownWu, playerDied: evidence.playerDied, resultsSeen: evidence.resultsSeen,
    ticksAdvanced: (end.tick || 0) - (samples[0]?.tick || 0),
    stepP95Ms: stepMs.p95, frameP95Ms: frame.intervalMs.p95,
    gpuTotalAvgMs: gpuWindow?.total?.avgMs ?? null,
    drawCallsP50: colSummary(glRows, 'calls').p50, trianglesP50: colSummary(glRows, 'tris').p50,
    programsP50: colSummary(presented, 'programCount').p50,
    pageErrors,
  };
}

/**
 * Both fights on one browser: Swarm through its ?swarmRound= door, Adventure through
 * ?sector= (main.js:1124-1172). Verdict mirrors crowd-test.mjs:320-322.
 */
export async function runPageBench({ root, commit = 'unknown', seconds = 60, warmSeconds = 5,
  full = 20, light = 500, round = 20, arena = 'helios_core', sector = 'helios_core', seed = 73311,
  headed = false, keepBrood = false, minFreeGb = 6, pageCpu = null, holdFire = false } = {}) {
  const target = { full, light };
  const report = { schema: 'spaceface.pageBench.v1', commit, root, startedAtIso: new Date().toISOString(),
    secondsPerFight: seconds, target, fights: {} };
  const freeGb = os.freemem() / 2 ** 30;
  if (freeGb < minFreeGb) {
    const notRun = { status: 'not run', reason: `only ${freeGb.toFixed(1)} GB free` };
    report.fights = { swarm: notRun, adventure: { ...notRun } };
    report.verdict = 'incomplete';
    return report;
  }
  const { loadPlaywright } = await import(pathToFileURL(join(root, 'scripts/lib/load-playwright.mjs')).href);
  const { chromium } = await loadPlaywright();
  const server = await startServer(root);
  let browser = null;
  const fights = [
    ['swarm', { query: `swarmRound=${round}&swarmArena=${arena}`, draft: true,
      ready: (s) => s.mode === 'flight' && s.phase === 'active',
      results: (s) => s.phase !== 'active' }],
    ['adventure', { query: `sector=${sector}&seed=${seed}`, draft: false,
      ready: (s) => s.mode === 'flight' && s.player === true,
      results: (s) => s.mode !== 'flight' || s.docked === true }],
  ];
  try {
    const executablePath = process.env.SF_PROBE_BROWSER || [
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    ].find((c) => existsSync(c));
    browser = await chromium.launch({ headless: headed !== true, executablePath,
      args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding',
        '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows'] });
    for (const [name, fight] of fights) {
      const control = { before: controlMs(), after: null };
      try {
        report.fights[name] = await runFight(browser, server.url, fight, { target, seconds, warmSeconds, keepBrood, holdFire,
          pageCpu: pageCpu && pageCpu.replace(/(\.\w+)?$/, `-${name}$1`) });
      } catch (e) {
        report.fights[name] = { status: 'invalid', problems: [String(e?.message || e).slice(0, 1500)] };
      }
      control.after = controlMs();
      const f = report.fights[name];
      f.controlMs = control;
      console.error(`[page-bench] ${name}: ${f.status}`
        + (f.stepMs ? ` step p95=${f.stepMs.p95}ms turn p95=${f.turnMs?.p95}ms frame p95=${f.frameP95Ms}ms`
          + ` under16.7=${pct(f.under16_7)} time=${pct(f.under16_7_time_share)} gpu=${f.gpuTotalAvgMs}ms` : '')
        + ` control=${control.before}/${control.after}ms`
        + (f.problems?.length ? ` ${f.problems.join('; ')}` : '') + (f.reason ? ` (${f.reason})` : ''));
      if (f.fight) console.error(`[page-bench] ${name} fight: pilotShotsMean=${f.fight.pilotShotsMean}`
        + ` enemyShotsMean=${f.fight.enemyShotsMean} hits=${f.fight.hits} bounces=${f.fight.bounces}`
        + ` deaths=${f.fight.deaths} wrecksMean=${f.fight.wrecksMean}`);
    }
  } finally {
    await browser?.close().catch(() => {});
    server.kill();
  }
  const all = Object.values(report.fights);
  report.verdict = all.some((f) => f.status === 'invalid') ? 'fail'
    : all.some((f) => f.status !== 'measured') ? 'incomplete' : 'pass';
  report.finishedAtIso = new Date().toISOString();
  return report;
}
