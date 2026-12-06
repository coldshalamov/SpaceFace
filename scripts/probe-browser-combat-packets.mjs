#!/usr/bin/env node
// node scripts/fleet/game-lock.mjs run -- node scripts/probe-browser-combat-packets.mjs [--transfer | --local-fallback] [--recover [--replace-canvas] | --fire-latency] [--line] [--headless | --headless-hardware]
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { startBenchServer } from './lib/benchServer.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { installCspSafePlaywrightPolling, withPlaywrightDeadline } from './lib/playwrightCspPolling.mjs';
import { bootToMenu, waitUntilFlight } from './player-truth/routes.mjs';

const transfer = process.argv.includes('--transfer');
const localFallback = process.argv.includes('--local-fallback');
const recover = process.argv.includes('--recover');
const replaceCanvas = process.argv.includes('--replace-canvas');
const line = process.argv.includes('--line');
const fireLatency = process.argv.includes('--fire-latency');
const headlessHardware = process.argv.includes('--headless-hardware');
const headless = headlessHardware || process.argv.includes('--headless');
if (transfer && localFallback) throw new Error('Choose either transferable worker or local fallback');
if (replaceCanvas && !recover) throw new Error('--replace-canvas requires --recover');
if (fireLatency && (line || recover)) throw new Error('--fire-latency measures one pulse without the Line or recovery routes');
const transport = localFallback ? 'local' : transfer ? 'transfer' : 'shared';
const stamp = process.argv.find((arg) => /^--stamp=[\w-]+$/.test(arg))?.slice(8);
const out = join('.devshots', 'runtime-combat-packets',
  stamp ? `${transport}-${stamp}` : fireLatency ? `${transport}-fire-latency` : transport);
const report = { transport, headless, headlessHardware, replaceCanvas, fireLatency, errors: [], laneWarnings: [], steps: [] };
let server;
let browser;
const protocol = (label, operation, timeout = 10_000) => withPlaywrightDeadline(
  timeout, () => new Error(`${label} timed out after ${timeout}ms`), operation,
);

function step(name, ok, detail) {
  report.steps.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
}

await mkdir(out, { recursive: true });
try {
  const { chromium } = await loadPlaywright();
  server = await startBenchServer();
  process.env.SPACEFACE_TEST_VISIBLE = headless ? '0' : '1';
  browser = await chromium.launch({
    headless,
    ...(headless ? { channel: 'chromium' } : {}),
    args: ['--disable-background-timer-throttling',
      ...(headless ? ['--use-gl=angle', '--mute-audio'] : []),
      ...(headlessHardware ? ['--enable-gpu', '--use-angle=d3d11', '--disable-software-rasterizer']
        : headless ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [])],
  });
  const page = await browser.newPage(fireLatency
    ? { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 }
    : { viewport: { width: 1284, height: 724 }, deviceScaleFactor: 1.25 });
  installCspSafePlaywrightPolling(page);
  page.on('pageerror', (error) => { if (report.errors.length < 20) report.errors.push(error.message); });
  page.on('console', (message) => {
    if (message.type() !== 'warning' || report.laneWarnings.length >= 8) return;
    const value = message.text();
    if (value.startsWith('[simLane]')) report.laneWarnings.push(value.slice(0, 500));
  });
  if (recover) {
    report.graphicsMessages = [];
    page.on('console', (message) => {
      const value = message.text();
      if (report.graphicsMessages.length < 20 && /context (lost|restore)|restoreContext|WEBGL_lose_context/i.test(value)) {
        report.graphicsMessages.push(value.slice(0, 500));
      }
    });
  }
  if (transfer) {
    await page.route(server.baseUrl, async (route) => {
      const response = await route.fetch();
      const headers = response.headers();
      delete headers['cross-origin-opener-policy'];
      delete headers['cross-origin-embedder-policy'];
      await route.fulfill({ response, headers });
    });
  }
  if (localFallback) {
    await page.addInitScript(() => {
      window.__sfLocalWorkerFault = 0;
      window.Worker = new Proxy(window.Worker, {
        construct(Worker, args, target) {
          if (new URL(args[0], location.href).pathname.endsWith('/wholeSimBrowserWorker.js')) {
            window.__sfLocalWorkerFault++;
            throw new DOMException('Probe blocked simulation worker construction', 'SecurityError');
          }
          return Reflect.construct(Worker, args, target);
        },
      });
    });
  }

  await bootToMenu(page, server.baseUrl, step);
  report.crossOriginIsolated = await page.evaluate(() => globalThis.crossOriginIsolated === true);
  if (report.crossOriginIsolated === transfer) throw new Error('Browser did not enter the requested isolation mode');
  report.bootLane = await page.evaluate(() => window.SF.ctx.simLane);
  if (!localFallback && report.bootLane !== 'worker') {
    throw new Error(`Requested ${transport} worker boot selected ${report.bootLane}. ${report.laneWarnings.join(' ')}`);
  }
  if (localFallback) {
    report.fallback = await page.evaluate(() => ({
      constructionFailures: window.__sfLocalWorkerFault, lane: window.SF.ctx.simLane,
      hasWorkerDiagnostics: typeof window.SF.simLaneDiag === 'function',
    }));
    if (report.fallback.constructionFailures !== 1 || report.fallback.lane !== 'main' || report.fallback.hasWorkerDiagnostics) {
      throw new Error(`Ordinary boot did not switch to the local authority: ${JSON.stringify(report.fallback)}`);
    }
    step('ordinary boot recovers from simulation worker construction failure', true);
  }
  report.stage = 'ordinary Swarm title click';
  await page.locator('[data-screen="mainMenu"] [data-action="swarm"]').click({ timeout: 30_000 });
  step(report.stage, true);
  report.stage = 'ordinary Swarm Round 1 launch';
  const swarmSetup = page.locator('[data-screen="crucible"][data-door-view="play"] .sf-play');
  await swarmSetup.getByRole('button', { name: 'Launch round 1', exact: true }).click({ timeout: 30_000 });
  step(report.stage, true);
  report.stage = 'ordinary Swarm flight admission';
  await waitUntilFlight(page, { timeout: fireLatency ? 120_000 : 240_000, active: true });
  step(report.stage, true);
  report.stage = 'first playable combat picture';
  await page.waitForFunction(() => {
    const sf = window.SF;
    const { state } = sf;
    const packets = (sf.simLaneDiag?.() ?? sf.loop.getDiagnostics().simulation).combatDrawPackets;
    return Number.isFinite(state.render?.firstPlayableFrameAt)
      && state.timeScale > 0 && state.simTime >= 1 && state.ui?.screenStack?.length === 0
      && (packets?.accepted ?? packets?.sequence) > 0;
  }, null, { timeout: fireLatency ? 30_000 : 120_000 });
  step(report.stage, true);
  report.stage = null;
  const observe = () => protocol('combat picture query', () => page.evaluate(() => {
    const sf = window.SF;
    const { state } = sf;
    const diag = sf.simLaneDiag?.() ?? sf.loop.getDiagnostics().simulation;
    const actors = state.render.combatActors;
    const player = actors?.entities.get(state.playerId);
    const ship = state.render.meshes?.get(state.playerId);
    const bootOverlay = document.getElementById('boot-overlay');
    return {
      packets: sf.ctx.simLane === 'main'
        ? { ...diag.combatDrawPackets, mode: 'local', actors: actors?.entities.size ?? 0 } : diag.combatDrawPackets,
      poseSource: diag.poseTable && { tick: diag.poseTable.tick, ageMs: diag.poseTable.ageMs },
      cover: {
        worldHold: Boolean(document.getElementById('sf-world-hold')),
        focusPause: Boolean(document.getElementById('sf-focus-pause')),
        boot: !!bootOverlay && getComputedStyle(bootOverlay).display !== 'none',
      },
      step: diag.workerClockLastDiagnostics?.flightStep,
      worldSubmitted: state.render.worldSubmittedFrames,
      simTime: state.simTime,
      flight: {
        mode: state.mode,
        timeScale: state.timeScale,
        screens: state.ui?.screenStack,
        moveZ: state.input?.moveZ,
        fire: state.input?.fire === true,
      },
      playerShots: state.weaponVfxProjectiles?.filter((row) => row.ownerId === state.playerId)
        .map((row) => `${row.id}:${row.occupantGeneration}`) ?? [],
      actorPlayer: player && {
        id: player.id, generation: player.occupantGeneration, x: player.pos.x, z: player.pos.z,
        drawn: ship?.userData?.combatActorEpoch === actors.epoch && ship.visible,
      },
      replySequence: diag.workerClockLastReceivedSequence,
      nowMs: performance.now(),
    };
  }));
  report.before = await observe();
  step('usable projectile feed', report.before.packets.mode === transport, report.before.packets.mode);
  if (fireLatency) await exerciseFireLatency(page);
  else await exercisePacketRoute(page, observe);
} catch (error) {
  step(report.stage ?? 'probe', false, error.message);
} finally {
  let cleanupFailed = false;
  try { await protocol('browser teardown', () => browser?.close(), 5000); }
  catch (error) { cleanupFailed = true; step('browser teardown', false, error.message); }
  try { await protocol('server teardown', () => server?.close(), 5000); }
  catch (error) { cleanupFailed = true; step('server teardown', false, error.message); }
  report.ok = report.steps.length > 0 && report.steps.every((entry) => entry.ok) && report.errors.length === 0;
  try {
    await writeFile(join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  } finally {
    // Return ownership to game-lock if Chromium leaves handles or children alive.
    if (cleanupFailed) process.exit(1);
  }
  if (!report.ok) process.exitCode = 1;
}

async function exercisePacketRoute(page, observe) {
  if (line) await exerciseLine(page);

  await page.evaluate(() => {
    const { state, bus } = window.SF;
    const fires = window.__sfRuntimeCommittedFires = [];
    bus.on('combat:fire', receipt => {
      if (receipt?.ownerId !== state.playerId || receipt.presentationCommitted !== true) return;
      fires.push({ tick: receipt.tick, ownerId: receipt.ownerId, generation: receipt.ownerGeneration,
        weapon: receipt.weaponId, origin: receipt.origin });
      if (fires.length > 32) fires.shift();
    }, { committedPresentation: true });
  });

  const aim = { x: 710, y: 282 };
  report.aimElement = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.id ?? null, aim);
  await page.mouse.move(aim.x, aim.y);
  await page.keyboard.down('w');
  await page.mouse.down();
  try {
    await page.waitForFunction(() => {
      const { state } = window.SF;
      return state.weaponVfxProjectiles?.some((row) => row.ownerId === state.playerId);
    }, null, { timeout: 10000 });
    if (!localFallback) {
      report.stall = await page.evaluate(() => window.__SF_LANE_FORCE__?.({ holdRepliesMs: 4400 }) ?? null);
      if (!report.stall) throw new Error('Dev reply-stall injection unavailable');
    }
    report.afterArm = await observe();
    await page.waitForFunction(({ tick, seen }) => {
      const sf = window.SF;
      const packets = (sf.simLaneDiag?.() ?? sf.loop.getDiagnostics().simulation).combatDrawPackets;
      return packets?.tick >= tick + 2 && sf.state.weaponVfxProjectiles
        ?.some((row) => row.ownerId === sf.state.playerId && !seen.includes(`${row.id}:${row.occupantGeneration}`))
        && window.__sfRuntimeCommittedFires.some(fire => fire.tick > tick);
    }, { tick: report.afterArm.packets.tick, seen: report.afterArm.playerShots }, { timeout: 4100 });
    report.during = await observe();
    report.fired = await page.evaluate(() => window.__sfRuntimeCommittedFires.slice());
    if (!recover) await page.screenshot({ path: join(out, 'projectiles.png'), timeout: 12000 });
  } finally {
    report.last = await observe().catch(() => null);
    await page.mouse.up();
    await page.keyboard.up('w');
  }
  const noCompetingReply = localFallback || (report.during.replySequence === report.afterArm.replySequence
    && report.during.nowMs < report.stall.holdRepliesUntilMs);
  step(localFallback ? 'local authority publishes visible projectiles' : 'projectiles advance with reliable replies withheld',
    report.during.packets.tick > report.afterArm.packets.tick
    && report.during.worldSubmitted > report.afterArm.worldSubmitted
    && noCompetingReply);
  step('fire ignition arrives on the committed shooter life', noCompetingReply && report.fired.some(fire =>
    fire.tick > report.afterArm.packets.tick && fire.tick <= report.during.packets.tick
    && fire.generation === report.during.actorPlayer?.generation
    && Number.isFinite(fire.origin?.x) && Number.isFinite(fire.origin?.z)));
  if (report.afterArm.packets.actors > 0) {
    const from = report.afterArm.actorPlayer;
    const to = report.during.actorPlayer;
    step('same player life moves through the combat draw slot',
      !!from && !!to && from.generation === to.generation && to.drawn
      && Math.hypot(to.x - from.x, to.z - from.z) > 0.1);
  }

  if (recover) {
    report.recoveryRoute = [];
    let playedAgain = false;
    const resumeUncoveredFlight = async (beforeLoss = false) => {
      const deadline = Date.now() + 90_000;
      while (Date.now() < deadline) {
        const next = await page.waitForFunction((beforeLoss) => {
          const state = window.SF.state;
          const { render, ui, mode, timeScale, playerId, run } = state;
          const screen = ui?.screenStack?.at(-1);
          const activeScreen = screen && document.querySelector(`[data-screen="${screen}"]`);
          if ((screen === 'pilotCards' || screen === 'crucibleDraft' || screen === 'crucibleResults')
              && activeScreen?.getClientRects().length) {
            return screen;
          }
          const overlay = document.getElementById('boot-overlay');
          const player = render.combatActors?.entities.get(playerId) ?? state.entities.get(playerId);
          const submitted = render.worldSubmittedFrames ?? 0;
          const restored = render.contextRecovery?.lastWorldSubmit;
          return mode === 'flight' && timeScale > 0 && !screen
            && run?.phase === 'active' && player?.alive !== false && player?.hull > 0
            && (!overlay || getComputedStyle(overlay).display === 'none')
            && !document.getElementById('sf-world-hold') && !document.getElementById('sf-focus-pause')
            && (beforeLoss ? submitted > 0 : restored && submitted > restored.submissions + 1)
            && 'flight';
        }, beforeLoss, { timeout: Math.max(0, deadline - Date.now()) });
        if (next === 'flight') return;
        if (next === 'crucibleResults') {
          if (!beforeLoss || playedAgain) throw new Error('The run ended before live recovery could be verified');
          await page.locator('[data-screen="crucibleResults"]').getByRole('button', { name: /^Again\b/ }).click({ timeout: 8000 });
          playedAgain = true;
          report.recoveryRoute.push('Again');
        } else if (next === 'pilotCards') {
          await page.locator('[data-screen="pilotCards"] [data-action="later"]').click({ timeout: 8000 });
          report.recoveryRoute.push('Later');
        } else {
          await page.locator('[data-screen="crucibleDraft"]').getByRole('button', { name: /^Launch / }).click({ timeout: 8000 });
          report.recoveryRoute.push('Launch next round');
        }
        await page.waitForFunction(screen => !window.SF.state.ui?.screenStack?.includes(screen),
          next, { timeout: Math.max(0, deadline - Date.now()) });
      }
      throw new Error('Recovered flight never became active and uncovered');
    };
    // Release the injected reply fault before invalidating the graphics generation.
    report.stage = 'release-reliable-replies';
    await protocol('release reliable reply hold', () => page.evaluate(() => {
      window.__SF_LANE_FORCE__?.({ holdRepliesMs: 0 });
    }));
    if (!localFallback) {
      await page.waitForFunction((sequence) => window.SF.simLaneDiag().workerClockLastReceivedSequence > sequence,
        report.during.replySequence, { timeout: 10000 });
    }
    report.stage = 'wait-for-uncovered-flight-before-loss';
    await resumeUncoveredFlight(true);
    report.beforeRecovery = await observe();
    if (replaceCanvas) {
      await page.screenshot({ path: join(out, 'before-loss.png'), timeout: 12000 });
    }
    await page.mouse.down();
    await page.waitForFunction(() => window.SF.state.input?.fire === true
      || window.SF.state.run?.phase !== 'active', null, { timeout: 10000 });
    report.stage = 'inject-context-loss';
    const start = await protocol('inject context loss', () => page.evaluate((replaceCanvas) => {
      const sf = window.SF;
      const { render, simTime, mode, timeScale, run, playerId, entities, ui, input } = sf.state;
      const player = render.combatActors?.entities.get(playerId) ?? entities.get(playerId);
      if (mode !== 'flight' || timeScale <= 0 || run?.phase !== 'active'
          || ui?.screenStack?.length || player?.alive === false || !(player?.hull > 0)
          || input?.fire !== true) return { interrupted: true, mode, phase: run?.phase, screens: ui?.screenStack };
      const canvas = render.renderer?.domElement;
      const context = render.renderer?.getContext();
      const extension = context?.getExtension('WEBGL_lose_context');
      if (!extension) return null;
      const witness = window.__SF_PACKET_CONTEXT_WITNESS__ = {
        lostAt: null, restoreRequestedAt: null, restoredAt: null, restoreEventSubmissions: null,
        replacementAt: null, replacementSubmissions: null,
      };
      if (replaceCanvas) {
        const off = sf.bus.on('render:canvas-replaced', ({ previousCanvas, canvas: replacement }) => {
          if (previousCanvas !== canvas) return;
          witness.replacementAt = performance.now();
          witness.replacementSubmissions = render.worldSubmittedFrames;
          witness.replacementHeld = render.contextRecovery?.simPaused === true;
          witness.replacementIsLive = replacement === document.getElementById('gl-canvas')
            && replacement === render.renderer?.domElement && !canvas.isConnected;
          off();
        });
      }
      canvas.addEventListener('webglcontextlost', () => {
        witness.lostAt = performance.now();
        witness.simHeldAtLoss = render.contextRecovery?.simPaused === true;
        // The first restored submission can still carry a lagging main-mirror tick.
        // Observe the simulation while its graphics hold is in force to count new fire.
        const pausedTick = sf.ctx.simLane === 'main' ? Promise.resolve(sf.state.tick)
          : sf.laneRpc('probeState', {}).then(reply => reply?.result?.tick ?? null).catch(() => null);
        setTimeout(async () => {
          witness.pausedAuthorityTick = await Promise.race([
            pausedTick, new Promise(resolve => setTimeout(() => resolve(null), 2000)),
          ]);
          if (!replaceCanvas) {
            witness.restoreRequestedAt = performance.now();
            extension.restoreContext();
          }
        }, 450);
      }, { once: true });
      canvas.addEventListener('webglcontextrestored', () => {
        witness.restoredAt = performance.now();
        witness.restoreEventSubmissions = render.worldSubmittedFrames;
      }, { once: true });
      extension.loseContext();
      return { simTime, restores: render.contextRecovery?.restores ?? 0,
        playerId, playerGeneration: player.occupantGeneration };
    }, replaceCanvas));
    if (start === null) throw new Error('WebGL context-loss extension unavailable');
    if (start.interrupted) throw new Error(`Flight ended before injecting context loss: ${JSON.stringify(start)}`);
    let uncoveredAfterRestore = false;
    try {
      report.stage = 'wait-for-graphics-recovery';
      await page.waitForFunction(({ simTime, restores, replaceCanvas }) => {
        const witness = window.__SF_PACKET_CONTEXT_WITNESS__;
        const state = window.SF.state;
        const { contextRecovery } = state.render;
        const recoveryStarted = replaceCanvas ? witness?.replacementAt : witness?.restoredAt;
        return recoveryStarted && Number.isFinite(simTime)
          && contextRecovery?.pending === false && contextRecovery.restores > restores;
      }, { ...start, replaceCanvas }, { timeout: 90000 });
      report.stage = 'wait-for-uncovered-recovered-flight';
      await resumeUncoveredFlight();
      uncoveredAfterRestore = true;
    } finally {
      report.recovery = await protocol('read graphics recovery state', () => page.evaluate(() => {
        const state = window.SF.state;
        const { render } = state;
        const recovery = render.contextRecovery;
        return {
          ...window.__SF_PACKET_CONTEXT_WITNESS__,
          firstFresh: recovery?.lastWorldSubmit,
          stillHeld: recovery?.simPaused === true,
          sampledAt: performance.now(),
          lost: render.renderer?.getContext()?.isContextLost(),
          recovery: recovery && {
            pending: recovery.pending, terminal: recovery.terminal, lastError: recovery.lastError,
            losses: recovery.losses, restores: recovery.restores, restoreSource: recovery.restoreSource,
            canvasReplacements: recovery.canvasReplacements,
          },
          mode: state.mode, timeScale: state.timeScale, screens: state.ui?.screenStack,
          veilDisplay: document.getElementById('boot-overlay')?.style.display ?? null,
          worldHoldVisible: Boolean(document.getElementById('sf-world-hold')),
          firing: !!state.input?.fire,
          committedFiresAfterRecovery: (window.__sfRuntimeCommittedFires || [])
            .filter(fire => fire.tick > window.__SF_PACKET_CONTEXT_WITNESS__?.pausedAuthorityTick),
        };
      })).catch(() => null);
      report.afterRecovery = await observe().catch(() => null);
      await protocol('release held fire after graphics query', () => page.mouse.up()).catch(() => {});
      if (!uncoveredAfterRestore) {
        await page.screenshot({ path: join(out, 'restored.png'), timeout: 12000 }).catch(() => {});
      }
    }
    if (replaceCanvas) {
      step('a lost canvas is replaced while held without a browser restore event', report.recovery.replacementHeld
        && report.recovery.replacementIsLive && report.recovery.restoredAt === null
        && report.recovery.restoreRequestedAt === null && report.recovery.recovery?.restoreSource === 'replacement-canvas'
        && report.recovery.recovery.canvasReplacements === 1);
    }
    const recoverySubmissions = replaceCanvas ? report.recovery.replacementSubmissions : report.recovery.restoreEventSubmissions;
    step('context loss restores the same world on a fresh frame and cancels held fire', report.recovery.lostAt != null
      && report.recovery.simHeldAtLoss && report.recovery.firstFresh?.submissions > recoverySubmissions
      && !report.recovery.stillHeld && report.recovery.firing === false
      && Number.isSafeInteger(report.recovery.pausedAuthorityTick)
      && report.recovery.committedFiresAfterRecovery.length === 0
      && report.afterRecovery.packets.epoch === report.beforeRecovery.packets.epoch
      && report.afterRecovery.actorPlayer?.id === start.playerId
      && report.afterRecovery.actorPlayer?.generation === start.playerGeneration);
    report.stage = 'exercise-recovered-controls';
    const beforeThrust = report.afterRecovery.actorPlayer;
    if (!beforeThrust?.drawn) throw new Error('The recovered player is missing from the drawn world');
    await page.keyboard.down('w');
    try {
      await page.waitForFunction(({ actor, submitted }) => {
        const { state } = window.SF;
        const actors = state.render.combatActors;
        const player = actors?.entities.get(state.playerId);
        const mesh = state.render.meshes?.get(state.playerId);
        return state.mode === 'flight' && state.timeScale > 0 && state.input?.moveZ > 0
          && state.render.worldSubmittedFrames > submitted && mesh?.visible
          && player?.id === actor.id && player.occupantGeneration === actor.generation
          && Math.hypot(player.pos.x - actor.x, player.pos.z - actor.z) > 1;
      }, { actor: beforeThrust, submitted: report.afterRecovery.worldSubmitted }, { timeout: 15000 });
      report.recoveredThrust = await observe();
    } catch (error) {
      report.recoveredThrustFailure = await observe().catch(() => null);
      throw error;
    } finally {
      await page.keyboard.up('w');
    }
    step('recovered flight responds to thrust on the same player', report.recoveredThrust.actorPlayer?.drawn === true);
    let fireBefore;
    for (let attempt = 0; attempt < 2; attempt++) {
      await resumeUncoveredFlight();
      fireBefore = report.beforeRecoveredFire = await observe();
      await page.mouse.move(aim.x, aim.y);
      await page.mouse.down();
      let result;
      try {
        result = await page.waitForFunction(({ tick, generation }) => {
          if (window.__sfRuntimeCommittedFires.some(fire => fire.tick > tick && fire.generation === generation)) return 'fired';
          const { state } = window.SF;
          const screen = state.ui?.screenStack?.at(-1);
          if (state.timeScale === 0 && (screen === 'pilotCards' || screen === 'crucibleDraft')) return screen;
          return false;
        }, { tick: fireBefore.packets.tick, generation: fireBefore.actorPlayer.generation }, { timeout: 15000 });
      } catch (error) {
        report.recoveredFireFailure = await observe().catch(() => null);
        throw error;
      } finally {
        await page.mouse.up();
      }
      if (result === 'fired') {
        report.recoveredFire = await observe();
        break;
      }
      (report.recoveredFireInterruptions ??= []).push(result);
    }
    if (!report.recoveredFire) throw new Error('Authored choices interrupted both fresh trigger checks');
    step('fresh trigger press after recovery fires on the same life', report.recoveredFire.actorPlayer?.drawn === true
      && report.recoveredFire.packets.epoch === fireBefore.packets.epoch);
    await resumeUncoveredFlight();
    await page.evaluate(() => {
      const transientCovers = new Set();
      const liveCoverIds = new Set(['sf-world-hold', 'sf-focus-pause']);
      const bootOverlay = document.getElementById('boot-overlay');
      const sampleChanges = changes => {
        for (const change of changes) {
          for (const node of change.addedNodes) {
            if (liveCoverIds.has(node.id)) transientCovers.add(node.id);
          }
          if (change.target === bootOverlay && bootOverlay.isConnected
              && getComputedStyle(bootOverlay).display !== 'none') transientCovers.add(bootOverlay.id);
        }
      };
      const observer = new MutationObserver(sampleChanges);
      observer.observe(document.body, { childList: true });
      if (bootOverlay) observer.observe(bootOverlay, { attributes: true });
      window.__sfFinishRecoveryCoverCapture = () => {
        sampleChanges(observer.takeRecords());
        observer.disconnect();
        delete window.__sfFinishRecoveryCoverCapture;
        return [...transientCovers];
      };
    });
    try {
      report.beforeRecoveredPicture = await observe();
      await page.screenshot({ path: join(out, 'recovered-control.png'), timeout: 12000 });
    } finally {
      report.recoveredPictureCovers = await page.evaluate(() => window.__sfFinishRecoveryCoverCapture());
    }
    report.recoveredPicture = await observe();
    const pictures = [report.beforeRecoveredPicture, report.recoveredPicture];
    const covers = [report.afterRecovery, report.recoveredThrust, report.recoveredFire, ...pictures].map(sample => sample?.cover);
    step('recovered controls and captured flight are uncovered', !report.recovery.worldHoldVisible
      && covers.every(cover => cover && !Object.values(cover).some(Boolean))
      && report.recoveredPictureCovers.length === 0
      && pictures.every(({ flight }) => flight.mode === 'flight' && flight.timeScale > 0 && !flight.screens?.length),
    JSON.stringify({ covers, duringCapture: report.recoveredPictureCovers, flight: pictures.map(picture => picture.flight) }));
  }
}

async function exerciseFireLatency(page) {
  report.stage = 'isolated fire latency';
  // The existing ordinary combat arm aims here. Keep the cursor stationary through the pulse.
  await page.mouse.move(710, 282);
  await page.evaluate(() => {
    const sf = window.SF;
    const { state, bus, registry } = sf;
    const render = state.render;
    const world = registry.get('render');
    const bolts = registry.get('vfx')?._weaponPresenter?.bolts;
    const mesh = bolts?.mesh;
    const canvas = render.renderer?.domElement;
    const bloomTarget = world?.bloom?.contextLossResources?.()[0];
    if (!mesh || typeof bolts._presentedBodyIndex !== 'function' || typeof world?._renderPostRoute !== 'function'
      || !canvas || document.elementFromPoint(710, 282) !== canvas || window.__SF_WORLD_DRAW_WITNESS__) {
      throw new Error('The ordinary window color draw or a clear canvas pointer target is unavailable');
    }

    const playerId = state.playerId;
    const admission = render.admissionRunGeneration;
    const graphics = render.presentedContextGeneration;
    const actor = () => render.combatActors?.entities.get(playerId);
    const generation = actor()?.occupantGeneration;
    if (!Number.isSafeInteger(generation)) throw new Error('No committed shooter life');
    const playerShots = () => (state.weaponVfxProjectiles || []).filter(shot => shot.ownerId === playerId);
    const now = () => performance.timeOrigin + performance.now();
    const shotIdentity = shot => ({ id: shot.id, occupantGeneration: shot.occupantGeneration, epoch: shot.worldEpoch });
    const fenceClocks = () => {
      const fence = world._snapshotFence;
      return { presentedTimeS: fence?.presentedTimeS ?? null, leadTimeS: fence?.leadTimeS ?? null,
        newestPoseTimeS: fence?.newestSnapshot()?.simTime ?? null };
    };
    const fires = [];
    let firstProjected = null;
    let press = null, sample = null, failure = null, activeColor = null, pending = null, calls = null;
    const onPress = event => {
      if (!event.isTrusted || event.button !== 0 || event.target !== canvas) return;
      if (press || state.input?.fire || state.input?.autoFire || playerShots().length) {
        failure = 'Fire pulse overlapped other player fire';
        return;
      }
      press = { capturedAt: performance.timeOrigin + event.timeStamp, frame: render.worldSubmittedFrames };
    };
    const offFire = bus.on('combat:fire', event => {
      if (press && event.presentationCommitted === true && event.ownerId === playerId && fires.length < 2) {
        fires.push({ tick: event.tick, ownerId: event.ownerId, generation: event.ownerGeneration,
          weapon: event.weaponId, epoch: event.presentationEpoch,
          coverageTick: event.presentationCoverageTick ?? null, observedAt: now() });
      }
    }, { committedPresentation: true });

    const nativePost = world._renderPostRoute;
    const nativeBefore = mesh.onBeforeRender;
    const nativeAfter = mesh.onAfterRender;
    const post = function (route, scene, camera, ...args) {
      if (!press || sample || failure) return nativePost.call(this, route, scene, camera, ...args);
      pending = null;
      const target = route === 'bloom' ? bloomTarget : route === 'renderGraph' ? this._renderGraph?.sceneTarget : null;
      if (route !== 'straight' && !target) {
        failure = 'No exact world color target';
        return nativePost.call(this, route, scene, camera, ...args);
      }
      const color = { route, scene, camera, target, shot: null, routeStartedAt: now(), boltStartedAt: null };
      if (!firstProjected) {
        const shots = playerShots();
        if (shots.length === 1) {
          const shot = shots[0];
          firstProjected = { ...shotIdentity(shot), coverageTick: render.combatActors.coverageTick,
            observedAt: color.routeStartedAt, pooled: bolts._presentedBodyIndex(shot) >= 0,
            ...fenceClocks() };
        }
      }
      activeColor = color;
      try {
        const drew = nativePost.call(this, route, scene, camera, ...args);
        if (drew !== false && color.shot) pending = { route, ...color.shot };
        return drew;
      } finally {
        activeColor = null;
        calls = null;
      }
    };
    const before = function (renderer, scene, camera, geometry, material, group) {
      nativeBefore.call(this, renderer, scene, camera, geometry, material, group);
      const color = activeColor;
      calls = color && renderer === render.renderer && scene === color.scene && camera === color.camera
        && material === mesh.material && renderer.getRenderTarget() === color.target
        ? renderer.info.render.calls : null;
      if (calls != null) color.boltStartedAt = now();
    };
    const after = function (...args) {
      const beforeCalls = calls;
      calls = null;
      nativeAfter.apply(this, args);
      if (beforeCalls == null || args[0].info.render.calls <= beforeCalls || !activeColor) return;
      const shots = playerShots();
      if (shots.length > 1) { failure = 'More than one player projectile reached the isolated color draw'; return; }
      const shot = shots[0];
      if (shot && bolts._presentedBodyIndex(shot) >= 0) {
        activeColor.shot = { ...shotIdentity(shot), routeStartedAt: activeColor.routeStartedAt,
          boltStartedAt: activeColor.boltStartedAt, boltReturnedAt: now() };
      }
    };
    const submitted = sourceRender => {
      if (!press || sample || failure) return;
      const shot = pending;
      pending = null;
      if (sourceRender !== render || state.render !== render || state.playerId !== playerId
        || actor()?.occupantGeneration !== generation || render.admissionRunGeneration !== admission
        || render.presentedContextGeneration !== graphics) {
        failure = 'Shooter life or render ownership changed after the press';
        return;
      }
      if (!shot) return;
      if (!Number.isSafeInteger(shot.epoch) || render.combatActors.epoch !== shot.epoch) {
        failure = 'Shooter and projectile came from different picture epochs';
        return;
      }
      const veil = document.getElementById('boot-overlay');
      const covered = (veil && getComputedStyle(veil).display !== 'none')
        || document.getElementById('sf-world-hold') || document.getElementById('sf-focus-pause');
      if (covered || state.ui?.screenStack?.length || state.mode !== 'flight' || !(state.timeScale > 0)) {
        failure = 'The first matching world submission was covered';
        return;
      }
      sample = { ...shot, frame: render.worldSubmittedFrames, coverageTick: render.combatActors.coverageTick,
        shooterId: playerId, shooterGeneration: generation, submittedAt: now(), ...fenceClocks() };
    };

    world._renderPostRoute = post;
    mesh.onBeforeRender = before;
    mesh.onAfterRender = after;
    window.__SF_WORLD_DRAW_WITNESS__ = submitted;
    window.addEventListener('mousedown', onPress, true);
    window.__sfPacketFireLatency = {
      read() {
        const diag = sf.simLaneDiag?.(), local = diag ? null : sf.loop.getDiagnostics().simulation;
        const ledger = diag?.flightActions?.receipts ?? local?.flightActionReceipts;
        const receipt = press && ledger?.find(r => r.action === 'fire' && r.source === 'mouse'
          && r.pressed && r.capturedAt === press.capturedAt);
        const watermark = (diag ?? local)?.combatDrawPackets?.resolvedInputSequence;
        const shot = fires.length === 1 ? fires[0] : null;
        const reason = failure || (fires.length > 1 ? 'More than one committed ignition for one pulse' : null)
          || (receipt?.status === 'rejected' ? receipt.reason || 'Fire edge rejected' : null);
        return { press, receipt, watermark, fires: fires.slice(), firstProjected, sample, reason,
          ready: !!reason || !!(receipt && shot && sample && watermark >= receipt.sequence) };
      },
      stop() {
        offFire();
        window.removeEventListener('mousedown', onPress, true);
        if (window.__SF_WORLD_DRAW_WITNESS__ === submitted) delete window.__SF_WORLD_DRAW_WITNESS__;
        if (world._renderPostRoute === post) world._renderPostRoute = nativePost;
        if (mesh.onBeforeRender === before) mesh.onBeforeRender = nativeBefore;
        if (mesh.onAfterRender === after) mesh.onAfterRender = nativeAfter;
        delete window.__sfPacketFireLatency;
      },
    };
  });
  let held = false;
  try {
    held = true;
    await page.mouse.down();
    await page.mouse.up();
    held = false;
    await page.waitForFunction(() => window.__sfPacketFireLatency.read().ready,
      null, { polling: 50, timeout: 12_000 });
  } finally {
    if (held) await page.mouse.up().catch(() => {});
    report.fireLatencyWitness = await page.evaluate(() => {
      const witness = window.__sfPacketFireLatency;
      try { return witness.read(); }
      finally { witness.stop(); }
    }).catch(() => null);
  }
  const { press, receipt, fires, sample, reason } = report.fireLatencyWitness || {};
  const fire = fires?.[0];
  const exact = !reason && receipt?.status === 'applied' && Number.isSafeInteger(receipt.tick) && fire?.tick === receipt.tick
    && sample?.frame > press?.frame && sample.coverageTick >= fire.tick
    && fire.ownerId === sample.shooterId && fire.generation === sample.shooterGeneration
    && fire.epoch === sample.epoch && Number.isSafeInteger(sample.id) && Number.isSafeInteger(sample.occupantGeneration)
    && Number.isFinite(sample.submittedAt) && sample.submittedAt >= press.capturedAt;
  if (exact) {
    report.fireLatencyWitness.milliseconds = sample.submittedAt - press.capturedAt;
    report.fireLatencyWitness.basis = 'Trusted browser mousedown to accepted world color submission';
  }
  step('one accepted fire edge reaches its exact projectile color submission', exact,
    exact ? `${report.fireLatencyWitness.milliseconds.toFixed(2)} ms` : reason ?? 'Fire edge, shooter, or submitted projectile did not match');
}

async function exerciseLine(page) {
  await page.evaluate(async () => {
    window.__SF_LANE_FORCE__?.({ holdRepliesMs: 0 });
    const { flightKeyDownDescriptor } = await import('/src/core/inputCapture.js');
    window.__sfRuntimeDisplayedTarget = () => {
      const descriptor = flightKeyDownDescriptor(window.SF.state, { code: 'KeyF' });
      const preview = descriptor.tetherPreview;
      return preview?.displayed && preview.selected?.status === 'ready' ? preview.selected : null;
    };
    window.__sfObserveFPress = (event) => {
      if (event.code !== 'KeyF' || event.repeat) return;
      window.__sfRuntimeFPress = flightKeyDownDescriptor(window.SF.state, event);
      window.removeEventListener('keydown', window.__sfObserveFPress, true);
    };
  });
  let mark = await page.evaluate(() => window.__sfRuntimeDisplayedTarget());
  if (!mark) {
    const points = await page.evaluate(() => {
      const { state, ctx } = window.SF;
      const player = state.entities.get(state.playerId);
      return state.entityList.filter((body) => body.alive && body.id !== player.id
        && (['asteroid', 'payload'].includes(body.type) || (body.type === 'ship' && body.team !== player.team)))
        .map((body) => ({ point: ctx.helpers.worldToScreen(body.pos), distance: Math.hypot(body.pos.x - player.pos.x, body.pos.z - player.pos.z) }))
        .filter(({ point }) => point?.onScreen && !point.behind && document.elementFromPoint(point.x, point.y)?.id === 'gl-canvas')
        .sort((a, b) => a.distance - b.distance).slice(0, 6).map(({ point }) => ({ x: point.x, y: point.y }));
    });
    for (const point of points) {
      await page.mouse.move(point.x, point.y);
      try {
        await page.waitForFunction(() => window.__sfRuntimeDisplayedTarget(), null, { timeout: 1000 });
        mark = await page.evaluate(() => window.__sfRuntimeDisplayedTarget());
        if (mark) break;
      } catch { /* This body did not get a painted acquisition mark. */ }
    }
  }
  if (!mark) throw new Error('No ordinary displayed Line target in the current picture');
  report.lineMark = mark;
  const lineHoldMs = headless ? 10_000 : 4400;
  report.beforeLine = await page.evaluate((holdRepliesMs) => {
    const sf = window.SF;
    const hits = window.__sfRuntimeLineReceipts = [];
    const denials = window.__sfRuntimeLineDenials = [];
    sf.bus.on('tether:attached', (event) => {
      if (hits.length < 8) hits.push({ ...event, observedAtMs: performance.now(),
        mirrored: !!sf.state.combat?.attachments?.byId?.[event.attachmentId] });
    });
    sf.bus.on('tether:latchDenied', (event) => { if (denials.length < 8) denials.push(event); });
    window.addEventListener('keydown', window.__sfObserveFPress, true);
    const stall = window.__SF_LANE_FORCE__?.({ holdRepliesMs });
    return { stall, replySequence: sf.simLaneDiag?.().workerClockLastReceivedSequence };
  }, lineHoldMs);
  await page.keyboard.press('f');
  try {
    await page.waitForFunction(() => {
      const { state } = window.SF;
      const target = window.__sfRuntimeFPress?.tetherPreview?.selected;
      const tether = state.render.combatLine?.tether;
      return target?.status === 'ready' && tether?.targetId === target.targetId
        && tether.targetGeneration === target.occupantGeneration && window.__sfRuntimeLineReceipts.some((event) =>
          event.attachmentId === tether.attachmentId && event.targetId === tether.targetId
          && event.targetGeneration === tether.targetGeneration);
    }, null, { timeout: lineHoldMs });
  } finally {
    report.lineObservation = await page.evaluate(() => {
      const sf = window.SF;
      const { state } = sf;
      const attachmentId = state.player.tether?.attachmentId;
      const attachment = attachmentId && state.combat?.attachments?.byId?.[attachmentId];
      return { press: window.__sfRuntimeFPress, denials: window.__sfRuntimeLineDenials, receipts: window.__sfRuntimeLineReceipts,
        authoritative: sf.ctx.simLane === 'main' ? state.player.tether : null,
        attachment: attachment ? { attachmentId, targetId: attachment.targetId, targetGeneration: attachment.targetGeneration } : null,
        rendered: state.render.combatLine?.tether, mode: state.mode, timeScale: state.timeScale, tick: state.tick };
    }).catch(() => null);
  }
  report.line = await page.evaluate(() => {
    const sf = window.SF;
    const tether = sf.state.render.combatLine.tether;
    return { attachmentId: tether.attachmentId, targetId: tether.targetId, targetGeneration: tether.targetGeneration,
      receivedSequence: sf.simLaneDiag?.().workerClockLastReceivedSequence, nowMs: performance.now(),
      outcome: sf.simLaneDiag?.().combatDrawPackets?.requiredOutcomes };
  });
  const latchReceipt = report.lineObservation.receipts.find(event => event.attachmentId === report.line.attachmentId
    && event.targetGeneration === report.line.targetGeneration);
  step(localFallback ? 'local authority draws the same life named by the latch cue'
    : 'Line and its same-life latch cue arrive before the held reply',
  localFallback || (latchReceipt?.presentationCommitted === true && latchReceipt.mirrored === false
    && latchReceipt.observedAtMs < report.beforeLine.stall.holdRepliesUntilMs));
  const readResolution = () => {
    const sf = window.SF;
    const stamp = window.__sfRuntimeFPress?.capturedAt;
    const diagnostics = sf.simLaneDiag?.();
    const local = diagnostics ? null : sf.loop.getDiagnostics().simulation;
    const ledger = diagnostics?.flightActions?.receipts ?? local?.flightActionReceipts;
    const press = ledger?.find(r => r.action === 'tether' && r.pressed && r.capturedAt === stamp);
    const release = press && ledger.find(r => r.action === 'tether' && !r.pressed && r.sequence === press.sequence + 1);
    const watermark = (diagnostics ?? local)?.combatDrawPackets?.resolvedInputSequence ?? 0;
    return press && release && watermark >= release.sequence ? { press, release, watermark } : null;
  };
  await page.waitForFunction(readResolution, null, { timeout: 4500 });
  report.lineResolution = await page.evaluate(readResolution);
  const { press, release } = report.lineResolution;
  step('F press and release resolve on separate native commits', press.status === 'applied'
    && release.status === 'applied' && release.tick > press.tick
    && press.targetId === report.line.targetId && press.targetGeneration === report.line.targetGeneration);
  await page.screenshot({ path: join(out, 'line.png'), timeout: 12000 });
  if (!localFallback) {
    report.beforeLineRelease = await page.evaluate((holdRepliesMs) => {
      const sf = window.SF;
      const releases = window.__sfRuntimeLineRelease = [];
      sf.bus.on('tether:broken', (event) => {
        if (releases.length < 8) releases.push({ ...event, observedAtMs: performance.now(),
          observedReplySequence: sf.simLaneDiag().workerClockLastReceivedSequence });
      });
      const stall = window.__SF_LANE_FORCE__?.({ holdRepliesMs });
      return { replySequence: sf.simLaneDiag().workerClockLastReceivedSequence, stall };
    }, lineHoldMs);
    await page.keyboard.press('f');
    await page.waitForFunction(({ attachmentId, targetGeneration, outcome }) => {
      const sf = window.SF;
      const next = sf.simLaneDiag().combatDrawPackets?.requiredOutcomes;
      return sf.state.render.combatLine?.tether == null && next?.sequence > outcome.sequence
        && window.__sfRuntimeLineRelease.some(event => event.attachmentId === attachmentId
          && event.targetGeneration === targetGeneration);
    }, report.line, { timeout: lineHoldMs });
    report.lineRelease = await page.evaluate(() => {
      const diag = window.SF.simLaneDiag();
      return { receivedSequence: diag.workerClockLastReceivedSequence, nowMs: performance.now(),
        outcome: diag.combatDrawPackets.requiredOutcomes, events: window.__sfRuntimeLineRelease };
    });
    const releaseReceipt = report.lineRelease.events.find(event => event.attachmentId === report.line.attachmentId
      && event.targetGeneration === report.line.targetGeneration);
    step('the next ordered Line batch arrives after latch credit',
      releaseReceipt?.observedReplySequence === report.beforeLineRelease.replySequence
      && releaseReceipt?.observedAtMs < report.beforeLineRelease.stall.holdRepliesUntilMs);
    await page.screenshot({ path: join(out, 'line-release.png'), timeout: 12000 });
  }
}
