#!/usr/bin/env node
// SOAK-1: repeated live-event run loop in the real Electron shell.
// boot -> title attract -> Swarm -> End run -> Again xN -> menu -> Adventure -> menu -> Swarm.
// Metrics include process memory, JS heap, DOM, entity and renderer counts, Again-to-control time,
// p99 frame gaps, post-veil frame pacing, audio voices, and console errors. The Again series fails
// when steady p99 grows past 10% or the settled Run Over DOM moves past 2% (CX-008).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { requireGameLock } from './lib/gameLockOwnership.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { createIsolatedElectronLaunch, assertIsolatedElectronRootUrl } from './lib/electronTestIsolation.mjs';
import { closeOwnedElectronRuntime, createElectronCanonicalUrlTracker, createElectronProcessMonitor } from './lib/alphaLiveBaselineElectronContracts.mjs';
import { installCspSafePlaywrightPolling } from './lib/playwrightCspPolling.mjs';
import { installSoakFrameRecorder } from './lib/soakFrameRecorder.mjs';
import { launchSwarmRoundOne, leaveAdventure, leaveSwarmRunOver, settleSwarmRunOver,
  SWARM_RUN_OVER_AGAIN, swarmRunOverDomVerdict } from './lib/soakRunover.mjs';
import { installFirstLightPromptHandler, answerFirstRunPrompt, dismissCinematicIntro, clickText, adventureToFlight, waitBootOverlayGone } from './player-truth/routes.mjs';

export { swarmRunOverDomVerdict } from './lib/soakRunover.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const invokedDirectly = import.meta.main ?? (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url);
const argv = Object.fromEntries((invokedDirectly ? process.argv.slice(2) : []).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));
if (argv.help) {
  console.log('node scripts/fleet/game-lock.mjs run -- node scripts/soak-runloop.mjs [--runs=5] [--play-s=60] [--adventure-s=60] [--title-s=20] [--out=.devshots/fleet/soak/SOAK-1]');
  process.exit(0);
}
const RUNS = Math.max(1, Number(argv.runs || 5) | 0);
const PLAY_S = Number(argv['play-s'] || 60);
const ADVENTURE_S = Number(argv['adventure-s'] || 60);
const TITLE_S = Number(argv['title-s'] || 20);
const CONTROL_TIMEOUT_S = Number(argv['control-timeout-s'] || 45);
const ROUTE = String(argv.route || 'full');
const TITLE_ONLY = argv['title-only'] === true || argv['title-only'] === '1';
const TITLE_SWEEP = argv['title-sweep'] !== false && argv['title-sweep'] !== '0';
// Measurement-only page hook (evaluated once the title is up): an A/B can disable a warm
// without editing the tree, so before and after boot identical files.
const PAGE_HOOK = argv['page-hook'] ? String(argv['page-hook']) : null;
const OUT = path.resolve(ROOT, String(argv.out || '.devshots/fleet/soak/SOAK-1'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t00 = Date.now();
const round = (v, n = 2) => Number.isFinite(v) ? +v.toFixed(n) : null;
const report = {
  schema: 'spaceface.soakRunloop.v1', startedAt: new Date().toISOString(),
  args: { runs: RUNS, playS: PLAY_S, adventureS: ADVENTURE_S, titleS: TITLE_S, route: ROUTE },
  samples: [], transitions: [], consoleErrors: [], notes: [], failures: [], cleanup: null,
};
const save = () => {
  writeFileSync(path.join(OUT, 'report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  writeFileSync(path.join(OUT, 'table.md'), renderTable(report), 'utf8');
};
const note = (text) => { report.notes.push({ atS: round((Date.now() - t00) / 1000, 1), text }); console.log(`[soak +${round((Date.now() - t00) / 1000, 1)}s] ${text}`); };
const fail = (text) => { report.failures.push(text); note(`FAIL ${text}`); };

function renderTable(rep) {
  const rows = ['| step | private MB | JS heap MB | DOM elements | entities | programs | geometries | textures | audio voices | frame p95 ms | frame p99 ms | long frames | console errors |', '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|'];
  for (const s of rep.samples) {
    rows.push(`| ${s.step} | ${round(s.memory?.totalPrivateMB, 1) ?? ''} | ${round(s.jsHeap?.usedMB, 1) ?? ''} | ${s.dom?.nodes ?? ''} | ${s.entities ?? ''} | ${s.renderer?.programs ?? ''} | ${s.renderer?.geometries ?? ''} | ${s.renderer?.textures ?? ''} | ${s.audioVoices ?? ''} | ${round(s.frames?.p95Ms, 1) ?? ''} | ${round(s.frames?.p99Ms, 1) ?? ''} | ${s.frames?.longFrames ?? ''} | ${s.consoleErrors ?? ''} |`);
  }
  rows.push('', '## Transitions', '', '| transition | seconds |', '|---|---:|');
  for (const t of rep.transitions) rows.push(`| ${t.name} | ${round(t.seconds, 2) ?? ''} |`);
  if (rep.againHitch) {
    if (rep.againHitch.runs?.length) {
      rows.push('', '## Again pacing', '', '| sample | rAF gap p99 ms | frame count | flight DOM nodes |', '|---|---:|---:|---:|');
      for (const r of rep.againHitch.runs) {
        rows.push(`| ${r.label} | ${round(r.p99Ms, 1) ?? ''} | ${r.frameCount ?? ''} | ${r.domNodes ?? ''} |`);
      }
    }
    rows.push('', `**${rep.againHitch.verdict}** — ${rep.againHitch.detail}`);
  }
  return `${rows.join('\n')}\n`;
}

/** The long-session question for the ordinary alternating route: after the first Swarm run, does
 *  Again still reach the same frame pacing and settled Run Over DOM? CX-008 targets 10% p99 growth
 *  and 2% DOM growth. The check fails closed: a missing or too-short window is a data gap, not a
 *  pass. The first Swarm sample is the baseline, so a hitch introduced by the first Again shows. */
export function againHitchVerdict(report, dom = undefined) {
  const args = report?.args;
  const samples = Array.isArray(report?.samples) ? report.samples : [];
  const runs = Number(args?.runs);
  if (!Number.isInteger(runs) || runs < 1) {
    return { verdict: 'FAIL', limitPct: 10, minFrames: 100, runs: [], missingRuns: [],
      missingInitial: true, baselineRun: null, baselineP99Ms: null, lastRun: 0, lastP99Ms: null,
      growthPct: null, firstHitchRun: null, dom: null, detail: 'report is missing args.runs' };
  }
  if (runs < 2 || args?.route === 'adventure') return null;

  const limitPct = 10;
  const minFrames = 100;
  const read = (step, run, label) => {
    const sample = samples.find((row) => row?.step === step);
    const count = sample?.frames?.count;
    const p99Ms = sample?.frames?.p99Ms;
    const nodes = sample?.dom?.nodes;
    const activeFlight = sample?.mode === 'flight' && sample?.runPhase === 'active';
    const usable = activeFlight && Number.isFinite(p99Ms) && p99Ms > 0
      && Number.isFinite(count) && count >= minFrames;
    return {
      run, label,
      p99Ms: usable ? p99Ms : null,
      frameCount: Number.isFinite(count) ? count : null,
      domNodes: Number.isSafeInteger(nodes) && nodes > 0 ? nodes : null,
      usable,
    };
  };
  const rows = [read('swarm1-after-60s', 0, 'initial Swarm')];
  for (let run = 1; run <= runs; run++) rows.push(read(`again${run}-after-60s`, run, `Again ${run}`));
  const missingInitial = !rows[0].usable;
  const missingRuns = rows.filter((row) => row.run > 0 && !row.usable).map((row) => row.run);

  const domVerdict = dom === undefined ? swarmRunOverDomVerdict({ args, samples }) : dom;
  const domRequired = runs >= 5;
  const baseline = rows[0].p99Ms;
  const last = rows[rows.length - 1].p99Ms;
  const atLimit = Number.isFinite(baseline) ? baseline * (1 + limitPct / 100) : null;
  const complete = !missingInitial && !missingRuns.length;
  const p99Fail = complete && Number.isFinite(atLimit) && last > atLimit;
  const firstHitch = complete ? rows.findIndex((row) => row.run > 0 && row.p99Ms > atLimit) : -1;
  const firstHitchRun = firstHitch > 0 ? rows[firstHitch].run : null;
  const growthPct = complete && baseline > 0 ? +(((last - baseline) * 100) / baseline).toFixed(2) : null;

  const parts = [];
  if (missingInitial) parts.push('initial Swarm p99 evidence missing');
  if (missingRuns.length) parts.push(`Again p99 evidence missing for run ${missingRuns.join(', ')}`);
  if (complete) {
    const signed = growthPct >= 0 ? `+${growthPct}` : String(growthPct);
    let p99Detail = `Swarm p99 ${round(baseline, 2)} → Again ${runs} ${round(last, 2)} ms (${signed}%, limit ${limitPct}%)`;
    if (firstHitchRun != null) p99Detail += p99Fail ? `; first over the limit at Again ${firstHitchRun}` : `; Again ${firstHitchRun} spiked over the limit and recovered`;
    parts.push(p99Detail);
  }
  if (!domRequired) parts.push('Run Over DOM comparison needs five runs');
  else if (!domVerdict) parts.push('Run Over DOM evidence missing');
  else if (domVerdict.verdict === 'FAIL') {
    parts.push(domVerdict.missingRuns.length
      ? `Run Over DOM evidence missing for run ${domVerdict.missingRuns.join(', ')}`
      : `Run Over DOM ${domVerdict.run1Nodes} → ${domVerdict.run5Nodes} nodes (${round(domVerdict.changePct, 2)}%, limit ±${domVerdict.limitPct}%)`);
  } else {
    parts.push(`Run Over DOM ${domVerdict.run1Nodes} → ${domVerdict.run5Nodes} nodes (${round(domVerdict.changePct, 2)}%, limit ±${domVerdict.limitPct}%)`);
  }

  const verdict = !complete || p99Fail || (domRequired && (!domVerdict || domVerdict.verdict === 'FAIL'))
    ? 'FAIL' : 'PASS';
  return {
    verdict, limitPct, minFrames, runs: rows, missingRuns, missingInitial,
    baselineRun: 0, baselineP99Ms: baseline, lastRun: runs, lastP99Ms: last,
    growthPct, firstHitchRun, dom: domVerdict ?? null, detail: parts.join('; '),
  };
}

let app = null;
let page = null;
let ownedRuntime = null;
let iso = null;

async function installDebugger() {
  return app.evaluate(async ({ BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows()[0].webContents;
    const D = globalThis.__soakDbg = { sessions: new Map(), errors: [] };
    const dbg = wc.debugger;
    if (!dbg.isAttached()) dbg.attach('1.3');
    dbg.on('message', (_e, method, params) => {
      try {
        if (method === 'Target.attachedToTarget') {
          D.sessions.set(params.sessionId, params.targetInfo);
          dbg.sendCommand('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, params.sessionId).catch(() => {});
          if (params.waitingForDebugger) dbg.sendCommand('Runtime.runIfWaitingForDebugger', {}, params.sessionId).catch(() => {});
        } else if (method === 'Target.detachedFromTarget') D.sessions.delete(params.sessionId);
      } catch (e) { D.errors.push(String(e).slice(0, 160)); }
    });
    await dbg.sendCommand('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
    await new Promise((r) => setTimeout(r, 500));
    return { attached: dbg.isAttached(), sessions: [...D.sessions.values()].map((t) => ({ type: t.type, url: String(t.url).slice(-80) })) };
  }).catch((e) => ({ error: String(e).slice(0, 160) }));
}

async function isolateUsage() {
  return app.evaluate(async ({ BrowserWindow }) => {
    const D = globalThis.__soakDbg; if (!D) return { error: 'debugger not installed' };
    const dbg = BrowserWindow.getAllWindows()[0].webContents.debugger;
    const MB = (b) => +(b / 1048576).toFixed(2);
    const fmt = (u) => ({ usedMB: MB(u.usedSize), totalMB: MB(u.totalSize), backingStorageMB: u.backingStorageSize != null ? MB(u.backingStorageSize) : null });
    const out = { page: null, workers: [] };
    try { await dbg.sendCommand('HeapProfiler.collectGarbage', {}); } catch (_) {}
    try { out.page = fmt(await dbg.sendCommand('Runtime.getHeapUsage', {})); } catch (e) { out.page = { error: String(e).slice(0, 100) }; }
    for (const [sid, t] of D.sessions) {
      try { await dbg.sendCommand('HeapProfiler.collectGarbage', {}, sid); } catch (_) {}
      try { out.workers.push({ type: t.type, url: String(t.url).replace(/^.*\/\/[^/]+/, '').slice(0, 100), ...fmt(await dbg.sendCommand('Runtime.getHeapUsage', {}, sid)) }); }
      catch (e) { out.workers.push({ type: t.type, url: String(t.url).slice(-80), error: String(e).slice(0, 100) }); }
    }
    return out;
  }).catch((e) => ({ error: String(e).slice(0, 160) }));
}

async function appMetrics() {
  return app.evaluate(({ app: a }) => a.getAppMetrics().map((m) => ({
    pid: m.pid, type: m.type,
    privateMB: m.memory && Number.isFinite(m.memory.privateBytes) ? m.memory.privateBytes / 1024 : null,
    workingSetMB: m.memory && Number.isFinite(m.memory.workingSetSize) ? m.memory.workingSetSize / 1024 : null,
  }))).catch((e) => ({ error: String(e).slice(0, 160) }));
}

async function installFrameRecorder() {
  // The recorder lives in scripts/lib/soakFrameRecorder.mjs (self-contained, unit-tested).
  await page.evaluate(installSoakFrameRecorder);
}

async function sample(step) {
  // The frame window is read BEFORE the forced collection below. HITCH-HUNT-2: a full
  // HeapProfiler.collectGarbage blocks the page for one 150-400 ms frame (it scales with the JS
  // heap), and reading the window after it stamped that harness-made frame into every sample as
  // "1 very long frame" (title, control, after-60s alike). The game never asked for that GC.
  const framesBeforeGc = await page.evaluate(() => (window.__soakFrames ? window.__soakFrames.snapshot(10000) : null)).catch(() => null);
  const gcStartedAt = await page.evaluate(() => performance.now()).catch(() => null);
  const cdp = await page.context().newCDPSession(page).catch(() => null);
  if (cdp) {
    await cdp.send('HeapProfiler.enable').catch(() => {});
    await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
    await cdp.detach().catch(() => {});
  }
  await sleep(250);
  const harnessGcFrame = Number.isFinite(gcStartedAt)
    ? await page.evaluate((a) => {
      const F = window.__soakFrames;
      if (!F) return null;
      const end = performance.now();
      const out = F.snapshotRange(a, end);
      F.dropRange(a, end);
      return out;
    }, gcStartedAt).catch(() => null)
    : null;
  const pageMetrics = await page.evaluate((runOverAgainSelector) => {
    const S = window.SF?.state;
    const R = S?.render || {};
    const renderer = R.renderer || null;
    const scene = R.scene || null;
    let foundryRoots = 0;
    let meshCount = 0;
    if (scene) scene.traverse((o) => {
      if (o.name === 'Foundry industrial deck') foundryRoots++;
      if (o.isMesh || o.isInstancedMesh) meshCount++;
    });
    const audio = window.SF?.registry?.get?.('audio');
    const renderOwner = window.SF?.registry?.get?.('renderer') || null;
    const me = S?.entities?.get?.(S.playerId);
    const settledAgain = [...document.querySelectorAll(runOverAgainSelector)]
      .find((button) => button.getClientRects().length > 0 && getComputedStyle(button).visibility !== 'hidden');
    return {
      mode: S?.mode || null,
      // The pacing the frame numbers are read against: a 30 fps cap makes 33 ms the normal frame.
      frameCap: S?.render?.frameCap ?? null,
      displayHz: S?.render?.displayHz ?? null,
      runKind: S?.run?.kind || null,
      runPhase: S?.run?.phase || null,
      runRuleset: S?.run?.ruleset || null,
      runOverPlate: settledAgain?.closest('[data-screen="crucibleResults"]')?.dataset.plate ?? null,
      wave: S?.run?.wave ?? null,
      entities: S?.entities?.size ?? null,
      playerAlive: me ? me.alive !== false : null,
      playerSpeed: me?.vel ? Math.hypot(me.vel.x || 0, me.vel.z || 0) : null,
      jsHeap: performance.memory ? {
        usedMB: performance.memory.usedJSHeapSize / 1048576,
        totalMB: performance.memory.totalJSHeapSize / 1048576,
        limitMB: performance.memory.jsHeapSizeLimit / 1048576,
      } : null,
      renderer: renderer ? {
        programs: renderer.info?.programs?.length ?? null,
        geometries: renderer.info?.memory?.geometries ?? null,
        textures: renderer.info?.memory?.textures ?? null,
        programList: (renderer.info?.programs || []).map((p) => {
          const key = String(p.cacheKey || '');
          let hash = 0;
          for (let i = 0; i < key.length; i++) hash = ((hash * 31) + key.charCodeAt(i)) >>> 0;
          return { name: String(p.name || ''), id: p.id, usedTimes: p.usedTimes || 0, keyHash: hash.toString(16) };
        }),
      } : null,
      scene: scene ? { children: scene.children.length, meshes: meshCount, foundryRoots } : null,
      // HAZARD-TOW-1: a measurement-only page hook may expose a hazard census (coils per run).
      hazard: window.__blHazard && typeof window.__blHazard.census === 'function'
        ? window.__blHazard.census() : null,
      audioVoices: Array.isArray(audio?.rt?.voices) ? audio.rt.voices.length : null,
      dom: { nodes: document.getElementsByTagName('*').length, images: document.images.length, canvases: document.querySelectorAll('canvas').length, buttons: document.querySelectorAll('button').length },
      uiStageFrames: R.uiStageFrames ?? null,
      witness: window.__SF_WITNESS__?.verdict?.() || null,
      renderInfo: window.SF?.perf?.renderInfo?.getSummary?.(120) || null,
      renderAnomalies: window.SF?.perf?.renderInfo?.anomalies?.slice?.(-12) || null,
      openingCookLedger: Array.isArray(R.loadSession?.census?.cookLedger) ? R.loadSession?.census?.cookLedger.slice(-80) : null,
      titleSwarmWarm: R.titleSwarmWarm || null,
      titleFoundryWarm: R.titleFoundryWarm || null,
      menuSceneWarm: R.menuSceneWarm || null,
      flightReserveRefusal: R.flightReserveRefusal || null,
      titleFlightReserve: R.titleFlightReserve ? {
        target: R.titleFlightReserve.target ?? null, staged: R.titleFlightReserve.staged ?? null,
        missing: R.titleFlightReserve.missing ?? null, retained: R.titleFlightReserve.retained ?? null,
      } : null,
      openingEffectWarm: R.openingEffectWarm || null,
      openingPreSubmit: R.loadSession?.picture.preSubmitValidation || null,
      pendingPipelineAdmissions: typeof R.pendingPipelineAdmissions === 'function' ? R.pendingPipelineAdmissions() : null,
      staticMergeGeometryCache: R.staticMergeGeometryCache || null,
      staticBatchGeometryCache: R.staticBatchGeometryCache || null,
      renderOwner: renderOwner ? {
        meshMapSize: renderOwner._meshes?.size ?? null,
        despawnDisposeQueued: Array.isArray(renderOwner._despawnDisposeQueue) ? renderOwner._despawnDisposeQueue.length - (renderOwner._despawnDisposeHead || 0) : null,
        warmDisposeQueued: Array.isArray(renderOwner._warmDisposeQueue) ? renderOwner._warmDisposeQueue.length - (renderOwner._warmDisposeHead || 0) : null,
        meshBuildQueued: Array.isArray(renderOwner._meshBuildQueue) ? renderOwner._meshBuildQueue.length - (renderOwner._meshBuildQueueHead || 0) : null,
        sessionLiveSectorCookedId: renderOwner._sessionLiveSectorCookedId ?? null,
        sessionRecookKeepGpu: renderOwner.loadSession?.keepGpu ?? null,
      } : null,
      world: S?.world ? { sectorId: S.world.currentSectorId ?? null, enterSerial: S.world.enterSerial ?? null } : null,
      screen: window.SF?.ctx?.screenManager?.top?.() || null,
    };
  }, SWARM_RUN_OVER_AGAIN).catch((e) => ({ error: String(e).slice(0, 240) }));
  const procs = await appMetrics();
  const isolates = await isolateUsage();
  const totals = Array.isArray(procs) ? procs.reduce((acc, p) => {
    acc.totalPrivateMB += p.privateMB || 0;
    acc.totalWorkingSetMB += p.workingSetMB || 0;
    acc.byType[p.type || '?'] = (acc.byType[p.type || '?'] || 0) + (p.privateMB || 0);
    return acc;
  }, { totalPrivateMB: 0, totalWorkingSetMB: 0, byType: {} }) : null;
  const debuggerHeap = isolates && isolates.page && Number.isFinite(isolates.page.usedMB) ? isolates.page : null;
  const row = { step, atS: round((Date.now() - t00) / 1000, 1), memory: totals, processes: procs, consoleErrors: report.consoleErrors.length, isolates, ...pageMetrics };
  row.frames = framesBeforeGc;
  // The harness's own forced GC, kept as evidence and out of the game's frame window.
  row.harnessGcFrame = harnessGcFrame ? { maxMs: harnessGcFrame.maxMs, count: harnessGcFrame.count } : null;
  row.performanceMemory = pageMetrics.jsHeap || null;
  if (debuggerHeap) row.jsHeap = debuggerHeap;
  report.samples.push(row);
  console.log(`[soak] ${step}: private=${round(totals?.totalPrivateMB, 1)}MB heap=${round(row.jsHeap?.usedMB, 1)}MB ent=${row.entities} prog=${row.renderer?.programs} geo=${row.renderer?.geometries} tex=${row.renderer?.textures} voices=${row.audioVoices} p95=${round(row.frames?.p95Ms, 1)} p99=${round(row.frames?.p99Ms, 1)} long=${row.frames?.longFrames}`);
  save();
  return row;
}

async function resetFrameWindow() {
  await page.evaluate(() => window.__soakFrames?.reset()).catch(() => {});
}

async function waitTitle() {
  await page.waitForLoadState('domcontentloaded', { timeout: 180000 }).catch(() => {});
  await page.waitForFunction(() => !!(window.SF && window.SF.state && window.SF.bus), null, { timeout: 240000 });
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-screen="mainMenu"]');
    if (!el) return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getClientRects().length > 0;
  }, null, { timeout: 240000 });
  await dismissCinematicIntro(page, () => {}, { timeout: 30000 }).catch(() => {});
  await answerFirstRunPrompt(page, () => {}).catch(() => {});
  return page.evaluate(() => performance.now()).catch(() => null);
}

async function status() {
  return page.evaluate(() => {
    const S = window.SF?.state;
    const me = S?.entities?.get?.(S.playerId);
    return {
      mode: S?.mode || null,
      timeScale: S?.timeScale ?? null,
      runKind: S?.run?.kind || null,
      runPhase: S?.run?.phase || null,
      wave: S?.run?.wave ?? null,
      retireToken: S?.run?.retireToken ?? null,
      playable: Number.isFinite(S?.render?.loadSession?.paint?.firstPlayableFrameAt),
      playableAt: Number.isFinite(S?.render?.loadSession?.paint?.firstPlayableFrameAt) ? S.render.loadSession?.paint?.firstPlayableFrameAt : null,
      hold: typeof S?.render?.releaseOpeningPresentationHold === 'function',
      speed: me?.vel ? Math.hypot(me.vel.x || 0, me.vel.z || 0) : null,
      alive: me ? me.alive !== false : null,
      now: performance.now(),
      screen: window.SF?.ctx?.screenManager?.top?.() || null,
      runOver: (() => {
        const root = [...document.querySelectorAll('[data-screen="crucibleResults"]')].find((x) => x.getClientRects().length > 0);
        const x = root && root.querySelector('.sf-runover__again');
        return !!(x && x.getClientRects().length > 0 && getComputedStyle(x).visibility !== 'hidden');
      })(),
    };
  }).catch(() => null);
}

/** The same press, with the page clock reading taken at the click itself (HITCH-HUNT-3: the launch
 *  press is measured from here, not from the first frame some later report happened to carry). */
async function clickVisibleAt(pattern) {
  return page.evaluate((src) => {
    const re = new RegExp(src, 'i');
    const nodes = [...document.querySelectorAll('#screens button, #screens [role="button"], .sf-confirm button, #sf-confirm-root button')];
    const b = nodes.find((x) => x.getClientRects().length && !x.disabled && re.test((x.getAttribute('aria-label') || x.textContent || '').replace(/\s+/g, ' ').trim()));
    if (!b) return { clicked: false, at: null };
    const at = performance.now();
    b.click();
    return { clicked: String(b.getAttribute('aria-label') || b.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80), at };
  }, pattern).catch(() => ({ clicked: false, at: null }));
}

/** HITCH-HUNT-3: what the press and the lift actually cost the player.
 *  `clickAt` is the button press, `shownAt` the moment the loading picture reached the screen
 *  (loadingPresenter stamps it), `liftAt` the moment it lifted. Frames come from the recorder by
 *  those instants: the press window is what the player stares at, the lift window is what they
 *  feel right after the picture is uncovered. */
async function pressAndLift(clickAt) {
  if (!Number.isFinite(clickAt)) return null;
  return page.evaluate((at) => {
    const R = window.SF?.state?.render || {};
    const num = (v) => (Number.isFinite(v) ? v : null);
    const F = window.__soakFrames;
    const shownAt = num(R.loadSession?.veil.shownAt);
    const liftAt = num(R.loadSession?.veil.liftAt);
    const shows = Array.isArray(R.loadSession?.veil.shows) ? R.loadSession?.veil.shows.slice(-4) : null;
    // The press is the first veil raised after the click, whatever raised it (the press itself, or
    // the worker's reply before this change). A launch can raise the shell again after the opening
    // armory, so the *last* show is not the press.
    const pressShow = shows ? shows.find((row) => row && row.at >= at - 2) || null : null;
    const pressEnd = shownAt != null && shownAt > at ? shownAt : at + 1500;
    return {
      clickAt: Math.round(at), shownAt, shownSource: R.loadSession?.veil.shownSource || null, shows,
      pressShowAt: pressShow ? pressShow.at : null,
      pressShowSource: pressShow ? pressShow.source : null,
      pressToVeilMs: pressShow ? Math.round(pressShow.at - at) : null,
      veilUpMs: shownAt != null ? Math.round(shownAt - at) : null,
      pressFrames: F ? F.firstFrames(at, 6) : null,
      pressWindow: F ? F.snapshotRange(at, pressEnd) : null,
      liftAt, liftReason: R.loadSession?.veil.liftReason || null, preroll: R.loadSession?.veil.preroll || null,
      liftCost: R.loadSession?.veil.liftCost || null, hideCost: R.loadSession?.veil.hideCost || null,
      pollCost: R.loadSession?.veil.pollCost || null, veilReadiness: R.loadSession?.veil.readiness || null, veilDrain: R.loadSession?.veil.drain || null,
      liftFrames: liftAt != null && F ? F.firstFrames(liftAt, 5) : null,
      liftWindow: liftAt != null && F ? F.snapshotRange(liftAt, liftAt + 2000) : null,
      liftOwners: liftAt != null && F ? F.longFrameOwners(liftAt, liftAt + 2000) : null,
    };
  }, clickAt).catch(() => null);
}

async function waitForControl(name, timeoutS = CONTROL_TIMEOUT_S) {
  const started = Date.now();
  await page.keyboard.down('w').catch(() => {});
  let baseSpeed = null;
  let activeSince = null;
  let clickAt = null;
  let clicked = null;
  const timeline = [];
  let lastKey = null;
  try {
    while ((Date.now() - started) / 1000 < timeoutS) {
      const st = await status();
      if (!st) { await sleep(200); continue; }
      const key = [st.mode, st.runKind, st.runPhase, st.playable, st.hold, st.screen].join("|");
      if (key !== lastKey) { timeline.push({ atS: round((Date.now() - started) / 1000, 2), mode: st.mode, phase: st.runPhase, playable: st.playable, hold: st.hold, screen: st.screen }); lastKey = key; }
      if (st.screen === 'crucible' || st.screen === 'crucibleDraft') {
        // Only the first landing press is the "press": later passes re-poll the same screen.
        const press = await clickVisibleAt('^(Launch round 1|Launch|Play|Keep current loadout|Continue)$');
        if (press.clicked && clickAt === null) { clickAt = press.at; clicked = press.clicked; }
      }
      if (st.mode === 'flight' && st.runKind === 'survival' && st.runPhase === 'active' && st.playable && !st.hold) {
        if (activeSince == null) {
          activeSince = Number.isFinite(st.playableAt) ? st.playableAt : st.now;
          baseSpeed = st.speed || 0;
          const controlHostAt = Date.now();
          const seconds = (controlHostAt - started) / 1000;
          const transitionRow = { name, seconds, timeline };
          report.transitions.push(transitionRow);
          note(`${name}: control in ${round(seconds, 2)}s`);
          // Control is the phase/veil boundary itself. Separately verify thrust input actually
          // moves the ship in the first beat; refresh the key because a key held through loading
          // may predate the input owner's tracking. That check must not inflate the timing.
          await page.keyboard.up('w').catch(() => {});
          await page.keyboard.down('w').catch(() => {});
          const verifyUntil = Date.now() + 1200;
          let verifySpeed = st.speed || 0;
          while (Date.now() < verifyUntil) {
            await sleep(150);
            const nowSt = await status();
            if (nowSt && Number.isFinite(nowSt.speed)) verifySpeed = nowSt.speed;
          }
          transitionRow.inputCheck = { speedAtControl: round(baseSpeed, 2), speedAfter1200Ms: round(verifySpeed, 2), responsive: verifySpeed > 8 || Math.abs(verifySpeed - baseSpeed) > 5 };
          const afterVerify = await status();
          const elapsedSinceControl = ((afterVerify && Number.isFinite(afterVerify.now) ? afterVerify.now : activeSince + 1200) - activeSince);
          const waitMs = Math.max(0, 10000 - elapsedSinceControl);
          if (waitMs > 0) await sleep(waitMs);
          const postVeilFrames = await page.evaluate(([a, b]) => window.__soakFrames?.snapshotRange(a, b), [activeSince, activeSince + 10000]).catch(() => null);
          transitionRow.postVeilFrames = postVeilFrames;
          // HITCH-HUNT-2: the first frames after the lift, in order, and the owners (LoAF entries
          // >= 100 ms with their top scripts) of every very long frame in the window.
          const owners = await page.evaluate(([a, b]) => ({
            firstFrames: window.__soakFrames?.firstFrames?.(a, 5) ?? null,
            longFrameOwners: window.__soakFrames?.longFrameOwners?.(a, b) ?? null,
          }), [activeSince, activeSince + 10000]).catch(() => null);
          if (owners) {
            transitionRow.firstPostVeilFrames = owners.firstFrames;
            transitionRow.postVeilLongFrameOwners = owners.longFrameOwners;
          }
          // HITCH-HUNT-3: the press and the true lift, read by their own instants.
          transitionRow.clicked = clicked;
          transitionRow.pressLift = await pressAndLift(clickAt);
          return { seconds, status: st, controlHostAt, postVeilFrames, timeline, clickAt, clicked, row: transitionRow };
        }
      }
      await sleep(150);
    }
  } finally {
    await page.keyboard.up('w').catch(() => {});
  }
  const st = await status();
  // The start failure's own reason: without it a failed Again looks like a silent stall.
  const why = await page.evaluate(() => {
    const r = window.SF?.state?.render;
    const cut = (v) => (v == null ? null : JSON.parse(JSON.stringify(v, (k, x) => (typeof x === 'string' ? x.slice(0, 200) : x))));
    return cut({ planFailure: r?.openingFirstPicturePlanFailure, captureFailure: r?.openingPlanCaptureFailure,
      currentSectorFailure: r?.openingCurrentSectorFailure, phase: r?.loadSession?.picture?.phase,
      admissionRunGeneration: r?.admissionRunGeneration });
  }).catch(() => null);
  throw new Error(`${name}: control not reached in ${timeoutS}s; last=${JSON.stringify(st)}; why=${JSON.stringify(why).slice(0, 6000)}`);
}

async function flyFor(seconds, label, startAt = Date.now()) {
  const end = startAt + seconds * 1000;
  let toggle = false;
  await page.keyboard.down('w').catch(() => {});
  while (Date.now() < end) {
    toggle = !toggle;
    if (toggle) await page.keyboard.down('a').catch(() => {}); else await page.keyboard.up('a').catch(() => {});
    await page.keyboard.down(' ').catch(() => {});
    await sleep(450);
    await page.keyboard.up(' ').catch(() => {});
    const st = await status();
    if (st?.runOver) break;
  }
  await page.keyboard.up('w').catch(() => {});
  await page.keyboard.up('a').catch(() => {});
  await page.keyboard.up(' ').catch(() => {});
  note(`${label}: flew ${seconds}s`);
}

async function endRunAndWaitPlate(index) {
  await settleSwarmRunOver(page);
  await sample(`run${index}-runover`);
}

async function pressAgain(index) {
  await resetFrameWindow();
  const before = Date.now();
  const click = await clickVisibleAt('^Again$');
  if (!click.clicked) throw new Error(`run ${index}: Again button not clickable`);
  const control = await waitForControl(`again${index}-to-control`, CONTROL_TIMEOUT_S);
  // The Again press is the transition's own button: measure from that click, not from the launch
  // screen's (Again never visits one).
  if (control.row) control.row.pressLift = await pressAndLift(click.at);
  return { ...control, wallSinceClick: (Date.now() - before) / 1000, pressClickAt: click.at };
}

async function launchSwarmFromMenu(name) {
  await launchSwarmRoundOne(page);
  await resetFrameWindow();
  return waitForControl(name, CONTROL_TIMEOUT_S * 2);
}

async function runSoak() {
  iso = createIsolatedElectronLaunch({
    root: ROOT,
    taskId: 'soak-runloop',
    timeout: 180000,
    baseEnv: {
      ...process.env,
      SPACEFACE_EVIDENCE_SHOW_INACTIVE: '1',
      SPACEFACE_EVIDENCE_ALLOW_BACKGROUND_EXECUTION: '1',
      SPACEFACE_EVIDENCE_PLAYER_WORKER_BUNDLE: '1',
    },
  });
  const { _electron: electron } = await loadPlaywright({ disposableScratch: true });
  app = await electron.launch(iso.options);
  ownedRuntime = { electronApp: app, childProcess: app.process() };
  ownedRuntime.processMonitor = createElectronProcessMonitor(ownedRuntime);
  page = await app.firstWindow({ timeout: 180000 });
  ownedRuntime.page = page;
  const tracker = createElectronCanonicalUrlTracker(page, { bootstrapTimeoutMs: 90000, allowAnyLoopbackPort: true });
  ownedRuntime.canonicalUrlTracker = tracker;
  ownedRuntime.rootUrl = assertIsolatedElectronRootUrl(await tracker.waitForCanonicalRoot(90000));
  installCspSafePlaywrightPolling(page);
  report.debugger = await installDebugger();
  await installFirstLightPromptHandler(page, () => {});
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    if (report.consoleErrors.length < 200) report.consoleErrors.push({ atS: round((Date.now() - t00) / 1000, 1), text: msg.text().slice(0, 500) });
  });
  page.on('pageerror', (error) => {
    if (report.consoleErrors.length < 200) report.consoleErrors.push({ atS: round((Date.now() - t00) / 1000, 1), text: `pageerror: ${String(error?.message || error).slice(0, 500)}` });
  });

  await installFrameRecorder();
  const titleVeilAt = await waitTitle();
  if (PAGE_HOOK) {
    report.pageHook = await page.evaluate(readFileSync(path.resolve(ROOT, PAGE_HOOK), 'utf8'))
      .catch((error) => ({ error: String(error && error.message || error).slice(0, 300) }));
    note(`page hook ${PAGE_HOOK}`);
  }
  await page.evaluate(() => {
    if (window.SF?.perf?.renderInfo) {
      window.SF.perf.renderInfo.enable();
      window.SF.perf.renderInfo.reset();
      window.SF.perf.renderInfo.markWarmupComplete(window.SF.state?.render?.renderer?.info?.programs?.length || 0);
    }
  }).catch(() => {});
  await sample('boot-title');
  note(`title attract dwell ${TITLE_S}s`);
  const sweepUntil = Date.now() + TITLE_S * 1000;
  if (TITLE_SWEEP) {
    await page.evaluate(() => {
      window.__soakTitleInputCount = 0;
      for (const type of ['pointermove', 'mousemove', 'pointerdown', 'keydown']) {
        window.addEventListener(type, () => { window.__soakTitleInputCount += 1; }, { capture: true, passive: true });
      }
    }).catch(() => {});
    // Player-shaped input during the warm: continuous trusted cursor sweeps across both door
    // cards, with a clickless pause reversal. Frame gaps in this window are the title-warm input cost.
    while (Date.now() < sweepUntil) {
      for (const selector of ['[data-screen="mainMenu"] [data-action="swarm"]', '[data-screen="mainMenu"] button:has-text("New Game")']) {
        const box = await page.locator(selector).first().boundingBox().catch(() => null);
        if (!box) continue;
        const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
        for (let i = 0; i <= 8; i++) await page.mouse.move(cx - box.width * .35 + box.width * .7 * (i / 8), cy, { steps: 1 }).catch(() => {});
        for (let i = 8; i >= 0; i--) await page.mouse.move(cx - box.width * .35 + box.width * .7 * (i / 8), cy, { steps: 1 }).catch(() => {});
      }
    }
  } else await sleep(TITLE_S * 1000);
  const titleSample = await sample('title-attract');
  report.titleSweepInputEvents = await page.evaluate(() => window.__soakTitleInputCount || 0).catch(() => null);
  if (!titleSample.uiStageFrames) note('uiStageFrames was zero/null after title attract dwell');
  // LOAD-2: the title's own stock warm window (marks are performance.now()-based, the same
  // clock as the frame recorder). Report the title's frames while that warm ran.
  const titleWarmFrames = await page.evaluate(() => {
    const marks = (window.__SF_BOOT_TIMELINE__ && window.__SF_BOOT_TIMELINE__.marks) || [];
    const starts = marks.filter((m) => m && m.name === 'title-swarm-warm-start');
    const start = starts.length ? starts[0] : null;
    if (!start) return null;
    const dones = marks.filter((m) => m && m.name === 'title-swarm-warm-done' && m.t >= start.t);
    const done = dones.length ? dones[0] : null;
    const end = done ? done.t : performance.now();
    return {
      fromMs: Math.round(start.t), toMs: Math.round(end), done: !!done,
      detail: done ? done.detail : null, offers: starts.length,
      frames: window.__soakFrames?.snapshotRange(start.t, end) || null,
      owners: window.__soakFrames?.longFrameOwners?.(start.t, end)?.slice(0, 80) || [],
    };
  }).catch(() => null);
  if (titleWarmFrames) report.transitions.push({ name: 'title-stock-warm', seconds: null, ...titleWarmFrames });
  else note('no title-swarm-warm marks: the title warm did not start in this boot');
  const titleHallFrames = await page.evaluate(() => {
    const marks = (window.__SF_BOOT_TIMELINE__ && window.__SF_BOOT_TIMELINE__.marks) || [];
    const starts = marks.filter((m) => m && m.name === 'title-foundry-warm-start');
    const start = starts.length ? starts[0] : null;
    if (!start) return null;
    const dones = marks.filter((m) => m && m.name === 'title-foundry-warm-done' && m.t >= start.t);
    const done = dones.length ? dones[0] : null;
    const end = done ? done.t : performance.now();
    return {
      fromMs: Math.round(start.t), toMs: Math.round(end), done: !!done,
      detail: done ? done.detail : null, offers: starts.length,
      frames: window.__soakFrames?.snapshotRange(start.t, end) || null,
    };
  }).catch(() => null);
  if (titleHallFrames) report.transitions.push({ name: 'title-foundry-warm', seconds: null, ...titleHallFrames });
  if (Number.isFinite(titleVeilAt)) {
    report.transitions.push({ name: 'boot-title-post-veil-frames', seconds: null,
      postVeilFrames: await page.evaluate(([a, b]) => window.__soakFrames?.snapshotRange(a, b), [titleVeilAt, titleVeilAt + 10000]).catch(() => null) });
  }

  if (TITLE_ONLY) {
    save();
    note('title-only measurement complete');
    return;
  }
  if (ROUTE !== 'adventure') {
    const initialSwarm = await launchSwarmFromMenu('initial-swarm-launch');
    await sample('swarm1-control');
    await flyFor(PLAY_S, 'swarm1', initialSwarm.controlHostAt);
    await sample('swarm1-after-60s');
    await endRunAndWaitPlate(1);

    for (let i = 1; i <= RUNS; i++) {
      const againControl = await pressAgain(i);
      await sample(`again${i}-control`);
      await flyFor(PLAY_S, `again${i}`, againControl.controlHostAt);
      await sample(`again${i}-after-60s`);
      await endRunAndWaitPlate(i + 1);
    }

    await leaveSwarmRunOver(page);
    await sample('menu-after-swarm');
  }
  if (ROUTE !== 'swarm') {
    await resetFrameWindow();
    const adventureStartedAt = Date.now();
    await adventureToFlight(page, () => {}, {});
    report.transitions.push({ name: 'title-to-adventure-control',
      seconds: round((Date.now() - adventureStartedAt) / 1000, 2) });
    const adventureControlAt = Date.now();
    const adventureVeilAt = await page.evaluate(() => Number.isFinite(window.SF?.state?.render?.loadSession?.paint?.firstPlayableFrameAt) ? window.SF.state.render.loadSession?.paint?.firstPlayableFrameAt : performance.now()).catch(() => null);
    await sleep(10000);
    const adventurePostVeilFrames = Number.isFinite(adventureVeilAt)
      ? await page.evaluate(([a, b]) => window.__soakFrames?.snapshotRange(a, b), [adventureVeilAt, adventureVeilAt + 10000]).catch(() => null)
      : null;
    report.transitions.push({ name: 'adventure-post-veil-frames', seconds: null, postVeilFrames: adventurePostVeilFrames });
    await sample('adventure-control');
    await flyFor(ADVENTURE_S, 'adventure', adventureControlAt);
    await sample('adventure-after-60s');
    await leaveAdventure(page);
    await sample('menu-after-adventure');
    await launchSwarmFromMenu('post-adventure-swarm-launch');
    await sample('post-adventure-swarm-control');
  }

  const againTransitions = report.transitions.filter((t) => /^again\d+-to-control$/.test(t.name)).map((t) => t.seconds);
  for (const [i, s] of againTransitions.entries()) if (s > 5) fail(`Again ${i + 1} control took ${round(s, 2)}s (>5s target)`);
  const runSamples = report.samples.filter((s) => /^again\d+-after-60s$/.test(s.step));
  if (runSamples.length >= 2) {
    const baseline = runSamples[0];
    for (const s of runSamples.slice(1)) {
      const growth = (s.memory?.totalPrivateMB || 0) / Math.max(1, baseline.memory?.totalPrivateMB || 1) - 1;
      if (growth > 0.05) fail(`${s.step} private memory grew ${round(growth * 100, 1)}% over ${baseline.step}`);
    }
  }
  for (const s of report.samples) {
    if ((s.scene?.foundryRoots || 0) > 1) fail(`${s.step}: ${s.scene.foundryRoots} Foundry hall roots in the flight scene`);
  }
  // The first post-veil window is the transition's own 10 s range from the control moment
  // (recorded before any sample's forced GC), not the sample taken after it.
  for (const t of report.transitions) {
    const pv = t.postVeilFrames;
    if (!pv) continue;
    if ((pv.veryLongFrames || 0) > 0) note(`${t.name}: ${pv.veryLongFrames} very long frame(s) (>=100 ms) in first post-veil window, max ${round(pv.maxMs, 1)} ms`);
    if ((pv.longFrames || 0) > 0) note(`${t.name}: ${pv.longFrames} long frame(s) (>=50 ms) in first post-veil window, p95 ${round(pv.p95Ms, 1)} ms, p99 ${round(pv.p99Ms, 1)} ms`);
  }
}

if (invokedDirectly) {
  requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/soak-runloop.mjs');
  mkdirSync(OUT, { recursive: true });
  await runSoak().catch((error) => {
    fail(String(error?.stack || error).slice(0, 1000));
    process.exitCode = 1;
  }).finally(async () => {
    const dom = swarmRunOverDomVerdict(report);
    report.swarmRunOverDom = dom;
    let again = null;
    try {
      again = againHitchVerdict(report, dom);
    } catch (error) {
      again = { verdict: 'FAIL', detail: `Again pacing check threw: ${String(error?.message || error).slice(0, 200)}` };
    }
    report.againHitch = again;
    if (again?.verdict === 'FAIL') {
      fail(again.detail);
      process.exitCode = 1;
    } else if (dom?.verdict === 'FAIL') {
      fail(dom.missingRuns.length
        ? `Missing settled Swarm Run Over DOM samples for run ${dom.missingRuns.join(' and ')}`
        : `Swarm Run Over DOM changed ${round(dom.changePct, 2)}% from run 1 to run 5 (limit ±${dom.limitPct}%)`);
      process.exitCode = 1;
    }
    save();
    try {
      if (ownedRuntime) report.cleanup = await closeOwnedElectronRuntime(ownedRuntime);
      else if (app) await app.close();
    } catch (error) {
      note(`cleanup error: ${String(error).slice(0, 200)}`);
      try { if (app) await app.close(); } catch (_) {}
    }
    try { iso?.cleanup({ runtimeClosed: true }); } catch (_) {}
    save();
  });
}
