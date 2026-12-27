#!/usr/bin/env node
// The drawing half of the crowd test: the real game in a browser, the same held crowd, frame times.
// Server, free port and temporary saves follow scripts/probe-crucible-stress.mjs. The room is opened
// with the game's own ?swarmRound= route. The crowd is made inside the sim worker (the page only has
// a mirror), through the worker's exported currentWorkerHost(). Run by the director only:
//
//   node C:/Users/93rob/Documents/GitHub/SpaceFace/scripts/fleet/game-lock.mjs run -- node scripts/engine/crowd-draw.mjs
//
//   --full= --light= --arms=  as crowd-test.mjs     --seconds=30 --round=12 --arena=helios_core
//   --headed   --keep-brood   --min-free-gb=6   --out=<file>   --root=<worktree>
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { intArg, parseArgs, parseArms, summary } from '../lib/crowdRig.mjs';

const argv = parseArgs(process.argv.slice(2));
const root = resolve(typeof argv.root === 'string' ? argv.root : join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const arms = parseArms(argv);
const seconds = intArg(argv, 'seconds', 30, 1);
const round = intArg(argv, 'round', 12, 1);
const arena = typeof argv.arena === 'string' ? argv.arena : 'helios_core';
const out = resolve(typeof argv.out === 'string' ? argv.out : join(root, '.devshots', 'crowd-test', 'crowd-draw.json'));
const minFree = Number(argv['min-free-gb'] ?? 6);
if (argv['dry-run']) { console.log(JSON.stringify({ root, arms, seconds, round, arena, out })); process.exit(0); }

// Counts what GL is actually asked to draw, every pass, since renderer.info resets per pass.
const INIT = `(() => {
  const d = window.__crowdDraw = { calls: 0, tris: 0, on: false, rows: [] };
  const P = WebGL2RenderingContext.prototype;
  const tris = (mode, n) => mode === 4 ? n / 3 : (mode === 5 || mode === 6) ? Math.max(0, n - 2) : 0;
  const wrap = (name, count) => { const f = P[name]; P[name] = function (...a) { d.calls++; d.tris += count(a); return f.apply(this, a); }; };
  wrap('drawArrays', (a) => tris(a[0], a[2]));
  wrap('drawElements', (a) => tris(a[0], a[1]));
  wrap('drawArraysInstanced', (a) => tris(a[0], a[2]) * a[3]);
  wrap('drawElementsInstanced', (a) => tris(a[0], a[1]) * a[4]);
  wrap('drawRangeElements', (a) => tris(a[0], a[3]));
  // BatchedMesh draws through WEBGL_multi_draw, whose calls are not on the context.
  const getExtension = P.getExtension;
  P.getExtension = function (name) {
    const ext = getExtension.call(this, name);
    if (ext && name === 'WEBGL_multi_draw' && !ext.__crowd) {
      ext.__crowd = true;
      // [method, counts list argument, instance list argument]; the draw count is the last one.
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
  let last = performance.now(); const sample = {};
  const tick = () => {
    const t = performance.now();
    if (d.on) {
      window.__SPACEFACE_PERF__?.readFrameSample?.(sample);
      d.rows.push({ interval: t - last, work: sample.callbackMs, render: sample.renderMs, calls: d.calls, tris: d.tris });
    }
    last = t; d.calls = 0; d.tris = 0;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})();`;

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

async function startServer() {
  const port = await freePort(8730);
  const url = `http://127.0.0.1:${port}/`;
  const child = spawn(process.execPath, ['server.js', String(port)], {
    cwd: root, stdio: 'ignore', windowsHide: true,
    // Temporary saves. No worker bundle: the rig's imports must be the very modules the sim runs.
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

// Runs inside the sim worker.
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
  const rig = rigMod.createCrowdRig(host, { helpers, materializeWaveBatch, activeFoundryHall, rankFoundryDoors },
    { ...target, keepBrood });
  rig.prepare();
  const crowd = self.__crowd = { rig, host, errors: [] };
  crowd.timer = setInterval(() => {
    try { rig.hold(); } catch (e) { if (crowd.errors.length < 5) crowd.errors.push(String(e?.stack || e)); }
  }, 16);
  return { built: true };
}
const readWorker = () => {
  const { rig, host, errors } = self.__crowd;
  return { ...rig.census(), tick: host.state.tick, phase: host.state.run?.phase, aim: rig.aimPoint(), errors };
};

async function runArm(browser, url, target) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  try {
    await context.addInitScript(INIT);
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => { if (pageErrors.length < 8) pageErrors.push(String(e.message || e).slice(0, 300)); });
    await page.goto(`${url}?swarmRound=${round}&swarmArena=${arena}`, { waitUntil: 'domcontentloaded', timeout: 240000 });
    const deadline = Date.now() + 420000;
    for (;;) {
      const s = await page.evaluate(() => ({ mode: window.SF?.state?.mode, phase: window.SF?.state?.run?.phase }));
      if (s.mode === 'flight' && s.phase === 'active') break;
      if (Date.now() > deadline) throw new Error(`no active round: ${JSON.stringify(s)} ${pageErrors.join(' | ')}`);
      if (s.mode === 'flight') await page.evaluate(() => {
        window.SF.bus.emit('run:draftPickRequested', { offerId: null });
        const b = [...document.querySelectorAll('#screens button')]
          .find((x) => /launch|fight|deploy|skip|continue/i.test(x.textContent) && !x.disabled);
        b?.click();
      });
      await page.waitForTimeout(700);
    }
    const worker = page.workers().find((w) => w.url().includes('wholeSimBrowserWorker'));
    if (!worker) throw new Error(`sim worker not found among ${page.workers().map((w) => w.url())}`);
    const installed = await worker.evaluate(installInWorker, { target, keepBrood: argv['keep-brood'] === true });
    if (!installed.built) return { target, status: 'not built yet', reason: 'helpers.pack.spawn / count are absent' };

    // The busy hand. The cursor follows the worker's nearest enemy through the page's own camera.
    await page.mouse.move(900, 360);
    await page.mouse.down();
    await page.keyboard.down('KeyW');
    let beat = 0;
    const hand = async () => {
      const w = await worker.evaluate(readWorker);
      if (w.aim) {
        // The game's own projection: the camera lives in a floating frame, the crowd in world coordinates.
        const at = await page.evaluate(({ x, z }) => {
          const v = window.SF.helpers?.worldToScreen?.({ x, z });
          return v && !v.behind ? { x: v.x, y: v.y } : null;
        }, w.aim);
        if (at) await page.mouse.move(Math.min(1270, Math.max(10, at.x)), Math.min(710, Math.max(10, at.y)));
      }
      const turn = beat % 8 < 2 ? 'KeyA' : beat % 8 < 4 ? null : beat % 8 < 6 ? 'KeyD' : null;
      if (turn) await page.keyboard.press(turn, { delay: 100 });
      beat++;
      return w;
    };

    const fillBy = Date.now() + 120000;
    for (;;) {
      const w = await hand();
      if (w.errors.length) throw new Error(`crowd rig failed in the worker: ${w.errors[0]}`);
      if (w.full >= target.full * 0.95 && w.light >= target.light * 0.95) break;
      if (Date.now() > fillBy) throw new Error(`crowd never filled: full ${w.full}/${target.full}, light ${w.light}/${target.light}`);
      await page.waitForTimeout(100);
    }
    await page.waitForTimeout(5000); // let pipelines compile and the fight close in
    const start = await worker.evaluate(readWorker);
    const t0 = Date.now();
    await page.evaluate(() => { window.__crowdDraw.rows.length = 0; window.__crowdDraw.on = true; });
    const samples = [];
    while (Date.now() - t0 < seconds * 1000) { samples.push(await hand()); await page.waitForTimeout(150); }
    const end = samples.at(-1);
    const wall = (Date.now() - t0) / 1000;
    const rows = await page.evaluate(() => { window.__crowdDraw.on = false; return window.__crowdDraw.rows; });
    const gpu = await page.evaluate(() => {
      const gl = window.SF.state.render?.renderer?.getContext?.();
      const ext = gl?.getExtension('WEBGL_debug_renderer_info');
      return gl ? String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : null;
    });
    const col = (k) => summary(rows.map((r) => r[k]).filter(Number.isFinite));
    const live = {};
    for (const k of ['full', 'light', 'playerShots', 'enemyShots', 'pieces', 'burningFull', 'brood']) {
      live[k] = summary(samples.map((s) => s[k]).filter(Number.isFinite));
    }
    const problems = [];
    if (samples.some((s) => s.phase !== 'active')) problems.push('run left active');
    for (const k of ['full', 'light']) {
      if (target[k] ? !(live[k].mean >= target[k] * 0.95) : live[k].worst > 0) problems.push(`${k} not held at ${target[k]}: mean ${live[k].mean}`);
    }
    if (!(live.playerShots.worst > 0)) problems.push('the player never fired');
    if (!rows.length) problems.push('no frames recorded');
    if (!(end.tick > start.tick)) problems.push('the sim did not advance while frames were recorded');
    const software = !gpu || /swiftshader|llvmpipe|basic render|software/i.test(gpu);
    if (software) problems.push(`software renderer: ${gpu}`);
    if (!rows.some((r) => Number.isFinite(r.work))) problems.push('no work time: __SPACEFACE_PERF__.readFrameSample gave nothing');
    return {
      target, status: problems.length ? 'invalid' : 'measured', problems, gpu,
      softwareRenderer: software,
      frames: rows.length, seconds: wall, simPace: (end.tick - start.tick) / 60 / wall,
      frameIntervalMs: col('interval'), workMs: col('work'), renderMs: col('render'),
      framesOver16_9ms: rows.filter((r) => r.interval > 16.9).length, drawCalls: col('calls'), triangles: col('tris'),
      live, pageErrors,
    };
  } finally {
    await context.close().catch(() => {});
  }
}

const { loadPlaywright } = await import(pathToFileURL(join(root, 'scripts/lib/load-playwright.mjs')).href);
const { chromium } = await loadPlaywright();
const server = await startServer();
let browser = null;
const report = { schema: 'spaceface.crowdDraw.v1', root, arena, round, seconds, arms: [] };
try {
  const executablePath = process.env.SF_PROBE_BROWSER || [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].find((c) => existsSync(c));
  // Headless unless asked: a test window must not take the owner's focus.
  browser = await chromium.launch({ headless: argv.headed !== true, executablePath,
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding',
      '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows'] });
  for (const target of arms) {
    let result;
    const freeGb = os.freemem() / 2 ** 30;
    try {
      result = freeGb < minFree ? { target, status: 'not run', reason: `only ${freeGb.toFixed(1)} GB free` }
        : await runArm(browser, server.url, target);
    }
    catch (e) { result = { target, status: 'invalid', problems: [String(e?.message || e).slice(0, 1500)] }; }
    report.arms.push(result);
    console.error(`full=${target.full} light=${target.light}: ${result.status} ${result.frameIntervalMs
      ? `interval p95=${result.frameIntervalMs.p95} work p95=${result.workMs.p95} draws=${result.drawCalls.p50} gpu=${result.gpu}` : result.reason || ''} ${(result.problems || []).join('; ')}`);
  }
} finally {
  await browser?.close().catch(() => {});
  server.kill();
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));
console.log(JSON.stringify(report));
process.exit(report.arms.some((a) => a.status === 'invalid') ? 1 : report.arms.some((a) => a.status !== 'measured') ? 3 : 0);
