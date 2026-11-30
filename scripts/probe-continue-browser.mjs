#!/usr/bin/env node
// node scripts/fleet/game-lock.mjs run -- node scripts/probe-continue-browser.mjs [--transfer] [--headless] [--worker-presentation]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { startBenchServer } from './lib/benchServer.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { startBoundedDiagnosticTrace } from './lib/boundedDiagnosticTrace.mjs';
import { consumePageConditionValue, installCspSafePlaywrightPolling } from './lib/playwrightCspPolling.mjs';
import { bootToMenu, waitBootOverlayGone } from './player-truth/routes.mjs';
import { FIRST_ADVENTURE_PLAYER_RECIPE_KEY } from '../src/runtime/adventurePlayerPictureRecipe.js';

// The worker-picture render route was deleted (doc 23 R20). These flags drove it.
{
  const removed = ['--worker-presentation', '--exercise-line', '--trace-worker-stall', '--native-source-fault', '--picture-worker-fault', '--packet-handback']
    .filter(flag => process.argv.includes(flag));
  if (removed.length) throw new Error(`${removed.join(', ')}: the worker-picture route no longer exists`);
}
const exercisePictureWorkerFault = () => { throw new Error('The worker-picture route no longer exists'); };
const transport = process.argv.includes('--transfer') ? 'transfer' : 'shared';
const headless = process.argv.includes('--headless');
const workerPresentation = process.argv.includes('--worker-presentation');
const exerciseLine = process.argv.includes('--exercise-line');
const traceStall = process.argv.includes('--trace-worker-stall');
const nativeSourceFault = process.argv.includes('--native-source-fault');
const pictureFault = process.argv.includes('--picture-worker-fault') || nativeSourceFault;
const packetHandback = process.argv.includes('--packet-handback');
const beginsNative = nativeSourceFault && !packetHandback;
assert.ok(!packetHandback || pictureFault, '--packet-handback requires a picture fault');
assert.ok(!exerciseLine || workerPresentation, '--exercise-line requires the worker picture');
assert.ok(!traceStall || (workerPresentation && headless && !exerciseLine),
  '--trace-worker-stall requires a headless worker picture without the Line exercise');
const software = process.argv.includes('--software') || !workerPresentation;
assert.ok(!pictureFault || (transport === 'transfer' && headless && workerPresentation && !software
  && !exerciseLine && !traceStall),
'--picture-worker-fault requires headless hardware transfer worker presentation and its own Line witness');
const out = join('.devshots', 'runtime-continue-browser',
  `${transport}${workerPresentation ? '-worker-picture' : ''}-${new Date().toISOString().replaceAll(':', '-')}`);
const save = await readFile(new URL('../test/fixtures/saves/continue-v17-tether.json', import.meta.url), 'utf8');
const envelope = JSON.parse(save);
const savedTether = envelope.data.player.tether;
const savedTarget = envelope.data.entities.persistent.find(row => row.id === savedTether.targetId);
assert.ok(savedTether.active && savedTarget?.data?.fixtureMarker, 'The v17 fixture has its original attached crate');
const expected = { tick: envelope.data.entities.tick, defId: envelope.data.entities.player.data.defId,
  attachment: savedTether.attachmentId, restLength: savedTether.restLength,
  legacyFittings: envelope.data.entities.player.data.fittings, dynamicRecipeKey: FIRST_ADVENTURE_PLAYER_RECIPE_KEY,
  targetType: savedTarget.type, targetMarker: savedTarget.data.fixtureMarker,
  economy: { credits: envelope.data.player.credits, cargoItems: envelope.data.cargo.items } };
const report = { pass: false, transport, workerPresentation, headless, expected, version: envelope.version,
  sha256: createHash('sha256').update(save).digest('hex'), errors: [] };
await mkdir(out, { recursive: true });
let server;
let browser;
let page;
let reportWrites = Promise.resolve();
function persistFaultReport() {
  const snapshot = `${JSON.stringify(report, null, 2)}\n`;
  reportWrites = reportWrites.catch(() => {}).then(async () => {
    const temporary = join(out, 'report.partial.json');
    await writeFile(temporary, snapshot);
    await rename(temporary, join(out, 'report.json'));
  });
  return reportWrites;
}
try {
  server = await startBenchServer();
  const appUrl = new URL(server.baseUrl);
  if (workerPresentation) appUrl.searchParams.set('pictureHost', beginsNative ? 'adventure-window-packet' : 'adventure-worker');
  if (beginsNative) appUrl.searchParams.set('driveFlightFromWindowFrame', '1');
  if (packetHandback) appUrl.searchParams.set('packetHandback', '1');
  process.env.SPACEFACE_TEST_VISIBLE = headless ? '0' : '1';
  const { chromium } = await loadPlaywright({ disposableScratch: headless });
  browser = await chromium.launch({
    headless,
    ...(headless ? { channel: 'chromium' } : {}),
    args: ['--ignore-gpu-blocklist',
      ...(headless ? ['--use-gl=angle', '--mute-audio', ...(software
        ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
        : ['--use-angle=d3d11', '--enable-gpu', '--disable-software-rasterizer'])] : [])],
  });
  const viewport = workerPresentation ? { width: 1024, height: 576 } : { width: 1284, height: 724 };
  page = await browser.newPage({ viewport, deviceScaleFactor: workerPresentation ? 1 : 1.25 });
  installCspSafePlaywrightPolling(page);
  page.on('pageerror', error => report.errors.push(error.message));
  if (transport === 'transfer') {
    await page.route(appUrl.href, async route => {
      const response = await route.fetch();
      const headers = response.headers();
      delete headers['cross-origin-opener-policy'];
      delete headers['cross-origin-embedder-policy'];
      await route.fulfill({ response, headers });
    });
  }
  await page.addInitScript(({ origin, save, expected, envelope, workerPresentation }) => {
    if (location.origin !== origin || sessionStorage.getItem('sf.continueBrowserSeeded')) return;
    localStorage.setItem('sf.save.1', save);
    localStorage.setItem('sf.save.index', JSON.stringify({ '1': { slot: '1', savedAt: envelope.savedAt,
      playtimeS: envelope.playtimeS, shipName: expected.defId, version: envelope.version } }));
    if (workerPresentation) localStorage.setItem('sf.settings.profile.v1', JSON.stringify({ version: 1,
      settings: { video: { renderGraph: true, qualityMode: 'manual' }, gameplay: { pauseOnFocusLoss: false } } }));
    sessionStorage.setItem('sf.continueBrowserSeeded', '1');
  }, { origin: new URL(server.baseUrl).origin, save, expected, workerPresentation,
    envelope: { version: envelope.version, savedAt: envelope.savedAt, playtimeS: envelope.playtimeS } });
  await bootToMenu(page, appUrl.href, (name, ok, detail) => console.log(name, ok, detail || ''));
  await waitBootOverlayGone(page, 15_000);
  report.crossOriginIsolated = await page.evaluate(() => crossOriginIsolated);
  assert.equal(report.crossOriginIsolated, transport === 'shared');
  report.bootLane = await page.evaluate(() => window.SF.ctx.simLane);
  assert.equal(report.bootLane, 'worker', 'Continue requires the requested live worker');
  await page.evaluate(traceStall => {
    const { SF } = window;
    const trail = window.__sfContinueProbeTrail = [];
    if (traceStall) SF.state.render.traceWorkerPictureTimeline = true;
    for (const type of ['save:loaded', 'save:restoreCommitted', 'save:error', 'mode:changed', 'game:loadingProgress', 'game:started', 'game:startFailed']) {
      SF.bus.on(type, (payload = {}) => {
        const prior = trail.at(-1);
        if (type === 'game:loadingProgress' && prior?.type === type && prior.id === payload.id) return;
        if (trail.length >= 48) trail.shift();
        trail.push({ type, at: performance.now(), tick: SF.state.tick, mode: SF.state.mode,
          id: payload.id, code: payload.code, stage: payload.stage, reason: payload.reason, error: payload.error,
          continueAdmission: payload.continueAdmission, restoredEconomy: payload.restoredEconomy,
          shown: SF.state.render.continueAdmission?.submittedFrame });
      });
    }
    if (SF.state.render.workerOpeningPreferred) {
      SF.state.render.observeWorkerPictureStatus = ({ status, reason, tick, observation }) => {
        if (trail.length >= 48) trail.shift();
        trail.push({ type: 'worker:picture', at: performance.now(), status, reason, tick, observation });
      };
    }
    SF.bus.on('combat:fire', (event = {}) => {
      if (event.ownerId !== SF.state.playerId) return;
      if (trail.length >= 48) trail.shift();
      trail.push({ type: 'player:fire', at: performance.now(), tick: SF.state.tick, mode: SF.state.mode,
        weaponId: event.weaponId, fireHeld: SF.state.input?.fire === true });
    }, { committedPresentation: true });
  }, traceStall);
  await page.locator('[data-screen="mainMenu"]').getByRole('button', { name: 'Continue', exact: true }).click();
  const result = await page.waitForFunction(({ expected, transport, workerPresentation }) => {
    const failed = window.__sfContinueProbeTrail?.find(({ type }) => type === 'game:startFailed' || type === 'save:error');
    if (failed) return { failed };
    const { SF } = window;
    const { state } = SF;
    const { render } = state;
    const stage = render.continueAdmission;
    const packet = SF.simLaneDiag().combatDrawPackets;
    const line = render.combatLine?.tether;
    const player = state.entities.get(state.playerId);
    if (state.mode !== 'flight' || state.timeScale <= 0 || render.flightVeilHoldsSim === true
        || stage?.picture?.tick !== expected.tick || !stage.uncoveredFrame || stage.started !== true
        || packet?.mode !== transport || !(packet.tick > expected.tick) || packet.epoch !== stage.picture.epoch
        || player?.data?.defId !== expected.defId || line?.attachmentId !== expected.attachment) return false;
    if (workerPresentation) {
      const source = stage.picture;
      const held = stage.workerSubmission?.picture;
      const active = render.workerPicture?.receipt;
      const canvas = document.getElementById('gl-canvas');
      const cover = document.querySelector('#sf-world-hold, #sf-focus-pause');
      const target = state.entities.get(line.targetId);
      const packetPlayer = render.combatActors?.entities.get(source.playerId);
      function matchesReceipt(receipt) {
        const camera = receipt?.cameraFrame;
        const attached = receipt?.lineFrame?.attachment;
        return receipt?.epoch === source.epoch && receipt.admissionGeneration === source.admission
          && receipt.playerId === source.playerId && camera?.playerGeneration === source.playerGeneration
          && camera.sectorId === source.sectorId && camera.enterSerial === source.enterSerial
          && attached?.attachmentId === expected.attachment && attached.worldEpoch === source.epoch
          && attached.remote === false && attached.sourceId === source.playerId
          && attached.sourceGeneration === source.playerGeneration
          && attached.targetId === line.targetId && attached.targetGeneration === line.targetGeneration;
      }
      if (!canvas?.isConnected || !canvas.getClientRects().length || canvas === render.renderer?.domElement || cover
          || render.workerPictureStatus?.status !== 'worker' || render.windowGpuParked !== true
          || held?.coverageTick !== expected.tick || held.presentationSequence !== stage.workerSubmission.sequence
          || active?.coverageTick <= expected.tick || active?.presentationSequence <= held.presentationSequence
          || !matchesReceipt(held) || !matchesReceipt(active)
          || !(packetPlayer?.visualRecipe?.key >= expected.dynamicRecipeKey) || packetPlayer.data.appearance !== null
          || packetPlayer.data.fittings.length !== expected.legacyFittings.length
          || !packetPlayer.data.fittings.every((fitting, index) => fitting === expected.legacyFittings[index])
          || target?.occupantGeneration !== line.targetGeneration || target?.type !== expected.targetType
          || target?.data?.fixtureMarker !== expected.targetMarker
          || Math.abs(line.restLength - expected.restLength) > 0.001) return false;
      window.__sfContinueProbeCanvas = canvas;
      return { picture: source, uncoveredFrame: stage.uncoveredFrame, worker: { held, active },
        playerRecipe: { key: packetPlayer.visualRecipe.key, appearance: packetPlayer.data.appearance,
          fittings: packetPlayer.data.fittings },
        target: { id: target.id, generation: target.occupantGeneration, type: target.type, marker: target.data.fixtureMarker },
        attachment: active.lineFrame.attachment };
    }
    const target = render.combatActors?.entities.get(line.targetId);
    const mesh = target && render.meshes?.get(target.id);
    if (!target || target.occupantGeneration !== line.targetGeneration
        || !mesh?.parent || !mesh.visible || mesh.userData.combatActorEpoch !== packet.epoch) return false;
    return { picture: stage.picture, uncoveredFrame: stage.uncoveredFrame,
      live: { tick: packet.tick, epoch: packet.epoch, actors: packet.actors, submitted: render.worldSubmittedFrames },
      attachment: { id: line.attachmentId, targetId: target.id, targetGeneration: target.occupantGeneration } };
  }, { expected, transport, workerPresentation }, { timeout: 120000 });
  const outcome = await consumePageConditionValue(result);
  if (outcome.failed) throw new Error(`Continue failed at ${outcome.failed.stage ?? outcome.failed.type}: ${outcome.failed.error ?? outcome.failed.code ?? outcome.failed.reason}`);
  report.receipt = outcome;
  if (traceStall) {
    report.stallTrace = await traceRestoredFlight(browser, page);
    assert.equal(report.stallTrace.after.status, 'worker', 'The worker handed back during the traced wait before screenshot or control input');
  }
  if (!pictureFault) await page.screenshot({ path: join(out, 'flight.png') });
  report.trail = await page.evaluate(() => window.__sfContinueProbeTrail);
  const restored = report.trail.find(({ type }) => type === 'save:loaded');
  assert.deepEqual(restored?.restoredEconomy, expected.economy);
  if (workerPresentation && !pictureFault) {
    report.screenshotOwner = await page.evaluate(() => {
      const { render } = window.SF.state;
      const canvas = document.getElementById('gl-canvas');
      const receipt = render.workerPicture?.receipt;
      return canvas?.isConnected && canvas === window.__sfContinueProbeCanvas
        && !document.querySelector('#sf-world-hold, #sf-focus-pause')
        && render.workerPictureStatus?.status === 'worker' && receipt
        ? { epoch: receipt.epoch, tick: receipt.coverageTick, attachment: receipt.lineFrame?.attachment?.attachmentId }
        : null;
    });
    assert.equal(report.screenshotOwner?.epoch, outcome.worker.active.epoch);
    assert.ok(report.screenshotOwner.tick >= outcome.worker.active.coverageTick);
    assert.equal(report.screenshotOwner.attachment, expected.attachment);
  }
  if (pictureFault) {
    report.pictureFault = { before: await consumePageConditionValue(await page.waitForFunction(prior => {
      const { state } = window.SF;
      const { render } = state;
      const canvas = document.getElementById('gl-canvas');
      const receipt = render.workerPicture?.receipt;
      const line = render.combatLine?.tether;
      const handoff = render.workerPictureGpuHandoffs?.at(-1);
      const attached = receipt?.lineFrame?.attachment;
      const camera = receipt?.cameraFrame;
      const { picture, worker, attachment } = prior;
      if (state.mode !== 'flight' || state.timeScale <= 0 || camera?.playerGeneration !== picture.playerGeneration
          || camera.sectorId !== picture.sectorId || camera.enterSerial !== picture.enterSerial
          || receipt.playerId !== picture.playerId || receipt.epoch !== picture.epoch
          || receipt.admissionGeneration !== picture.admission
          || receipt.coverageTick <= worker.active.coverageTick
          || receipt.presentationSequence <= worker.active.presentationSequence
          || canvas !== window.__sfContinueProbeCanvas || !canvas?.isConnected || !canvas.getClientRects().length
          || document.querySelector('#sf-world-hold, #sf-focus-pause')
          || render.workerPictureStatus?.status !== 'worker' || render.windowGpuParked !== true
          || !Number.isSafeInteger(handoff?.generation) || handoff.admissionGeneration !== picture.admission
          || attached?.attachmentId !== attachment.attachmentId || line?.attachmentId !== attachment.attachmentId
          || attached.targetId !== attachment.targetId || attached.targetGeneration !== attachment.targetGeneration
          || line.targetId !== attachment.targetId || line.targetGeneration !== attachment.targetGeneration) return false;
      return { tick: state.tick, player: { id: picture.playerId, generation: picture.playerGeneration },
        line: { attachmentId: line.attachmentId, targetId: line.targetId, targetGeneration: line.targetGeneration },
        workerPicture: { active: receipt, gpuHandoffs: [handoff] }, worldSubmitted: render.worldSubmittedFrames };
    }, outcome, { timeout: 9_000 })) };
    await exercisePictureWorkerFault(page, out, report.pictureFault, persistFaultReport, undefined, {
      packetHandback, nativeSourceFault: beginsNative, verifyLine: !nativeSourceFault || beginsNative,
    });
    if (nativeSourceFault && packetHandback) {
      const { before, recovered } = report.pictureFault;
      const handoff = await page.evaluate(() => window.SF.state.render.workerPictureGpuHandoffs.at(-1));
      report.sourceFault = { before: { ...before, tick: recovered.tick,
        workerPicture: { active: recovered.receipt, gpuHandoffs: [handoff] } } };
      await exercisePictureWorkerFault(page, out, report.sourceFault, persistFaultReport, undefined, { nativeSourceFault: true });
    }
  }
  if (exerciseLine) report.lineExercise = await exerciseRestoredLine(page, outcome);
  assert.equal(await page.evaluate(() => localStorage.getItem('sf.save.1')), save);
  assert.deepEqual(report.errors, []);
  report.pass = true;
} catch (error) {
  report.failure = error.message;
  if (pictureFault) await persistFaultReport();
  if (page && !page.isClosed()) {
    let snapshotDeadline;
    const snapshot = page.evaluate(() => {
      const sf = window.SF;
      const state = sf?.state;
      const render = state?.render;
      const diag = sf?.simLaneDiag?.();
      const line = render?.combatLine?.tether;
      const target = line && render.combatActors?.entities.get(line.targetId);
      const mesh = target && render.meshes?.get(target.id);
      const panel = document.querySelector('#boot-overlay');
      return {
        lane: sf?.ctx?.simLane, mode: state?.mode, timeScale: state?.timeScale, tick: state?.tick,
        admission: render?.continueAdmission, hold: render?.flightVeilHoldsSim,
        workerPictureStatus: render?.workerPictureStatus,
        workerPictureObservation: render?.workerPictureObservation,
        workerPictureStall: render?.workerPictureStall,
        workerPictureReceipt: render?.workerPicture?.receipt,
        orbitWitness: window.__sfContinueOrbitWitness,
        playerDef: state?.entities.get(state.playerId)?.data?.defId,
        packet: diag?.combatDrawPackets, clock: diag?.workerClockLastDiagnostics?.flightStep,
        trail: window.__sfContinueProbeTrail,
        holdText: document.querySelector('#sf-world-hold')?.textContent?.trim().slice(0, 200),
        loading: panel && getComputedStyle(panel).display !== 'none' ? {
          startupFailure: panel.dataset.startupFailure, text: panel.innerText.trim().slice(0, 400),
        } : null,
        line: line && { id: line.attachmentId, targetId: line.targetId, targetGeneration: line.targetGeneration },
        targetGeneration: target?.occupantGeneration,
        mesh: mesh && { bound: Boolean(mesh.parent), visible: mesh.visible, epoch: mesh.userData.combatActorEpoch },
      };
    }).catch(() => null);
    try {
      report.failureSnapshot = await Promise.race([
        snapshot, new Promise(resolve => { snapshotDeadline = setTimeout(() => resolve(null), 7000); }),
      ]);
    } finally {
      clearTimeout(snapshotDeadline);
    }
  }
  process.exitCode = 1;
} finally {
  if (pictureFault) await persistFaultReport();
  await browser?.close();
  await server?.close();
  if (!pictureFault) await writeFile(join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ out, pass: report.pass, failure: report.failure, receipt: report.receipt }));
}

async function traceRestoredFlight(browser, page) {
  const cdp = await browser.newBrowserCDPSession();
  const file = 'continue-worker-timeline.pftrace';
  const describe = () => page.evaluate(() => {
    const { render, tick } = window.SF.state;
    return { tick, coverageTick: render.workerPicture?.receipt?.coverageTick ?? null,
      status: render.workerPictureStatus?.status ?? null, reason: render.workerPictureStatus?.reason ?? null,
      stale: render.workerPictureStall ?? null };
  });
  try {
    const finish = await startBoundedDiagnosticTrace(cdp, [
      'blink.user_timing', 'blink', 'viz', 'graphics.pipeline', 'gpu', 'toplevel.flow', 'disabled-by-default-v8.gc',
    ], { bufferSizeInKb: 12 * 1024, maxBytes: 32 * 1024 * 1024, requirePageEndMark: false, streamFormat: 'proto' });
    let before;
    try {
      before = await describe();
      await new Promise(resolve => setTimeout(resolve, 2600));
    } finally {
      const { nativeTrace } = await finish();
      await writeFile(join(out, file), nativeTrace);
      report.stallTrace = { file, bytes: nativeTrace.length, before };
    }
    return { ...report.stallTrace, after: await describe() };
  } finally {
    await cdp.detach().catch(() => {});
  }
}

async function exerciseRestoredLine(page, restored) {
  const leave = page.getByText('Leave it for now', { exact: true });
  if (await leave.isVisible()) await leave.click({ timeout: 3500 });
  report.lineExercise = { stage: 'before-orbit' };
  const identity = await page.evaluate(attachment => {
    window.__sfContinueThrows = [];
    const { state, bus } = window.SF;
    bus.on('massline:throw', event => {
      if (event?.cut?.accepted === true && window.__sfContinueThrows.length < 4) {
        const { tick, payloadId, payloadGeneration, cut } = event;
        window.__sfContinueThrows.push({ tick, payloadId, payloadGeneration, attachmentId: cut.attachmentId });
      }
    });
    const { render } = state;
    const receipt = render.workerPicture?.receipt;
    const line = render.combatLine?.tether;
    const source = line?.source?.pos;
    const target = line?.target?.pos;
    if (!source || !target || !receipt || receipt.lineFrame?.attachment?.attachmentId !== attachment.attachmentId) return null;
    return { ...attachment, startTick: receipt.coverageTick,
      angle: Math.atan2(target.z - source.z, target.x - source.x),
      focusX: receipt.cameraFrame.focusX, focusZ: receipt.cameraFrame.focusZ };
  }, restored.attachment);
  assert.ok(identity, 'The exact mounted Line must still be present before the exercise');
  report.lineExercise = { stage: 'orbit', before: identity };
  let orbit;
  await page.keyboard.down('w');
  await page.keyboard.down('d');
  try {
    orbit = await consumePageConditionValue(await page.waitForFunction(identity => {
      const { render, flightRuntime } = window.SF.state;
      const receipt = render.workerPicture?.receipt;
      const attached = receipt?.lineFrame?.attachment;
      const line = render.combatLine?.tether;
      const source = line?.source?.pos;
      const target = line?.target?.pos;
      const intent = flightRuntime?.angularIntent;
      if (intent?.active === true && intent.tick > identity.startTick) window.__sfContinueOrbitWitness = intent;
      if (attached?.attachmentId !== identity.attachmentId || attached.targetGeneration !== identity.targetGeneration
          || !source || !target || intent?.active !== true || (intent.kind !== 'orbit-assist' && intent.kind !== 'swing-carry')
          || intent.playerId !== identity.sourceId || intent.occupantGeneration !== identity.sourceGeneration
          || intent.tick <= identity.startTick || receipt.coverageTick < intent.tick
          || document.querySelector('#sf-world-hold, #sf-focus-pause')
          || Math.hypot(receipt.cameraFrame.focusX - identity.focusX, receipt.cameraFrame.focusZ - identity.focusZ) < 1) return false;
      const delta = Math.atan2(target.z - source.z, target.x - source.x) - identity.angle;
      const orbitRadians = Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta)));
      if (orbitRadians < 0.04) return false;
      return { tick: receipt.coverageTick, sequence: receipt.presentationSequence,
        intent, camera: receipt.cameraFrame, orbitRadians };
    }, identity, { timeout: 9000 }));
    await page.screenshot({ path: join(out, 'orbit.png'), timeout: 10000 });
  } finally {
    await page.keyboard.up('d');
    await page.keyboard.up('w');
  }
  report.lineExercise = { ...report.lineExercise, stage: 'throw', orbit };
  await page.keyboard.press('f');
  const release = await consumePageConditionValue(await page.waitForFunction(identity => {
    const receipt = window.SF.state.render.workerPicture?.receipt;
    const event = window.__sfContinueThrows.find(item => item.payloadId === identity.targetId
      && item.payloadGeneration === identity.targetGeneration && item.attachmentId === identity.attachmentId);
    if (!event || !receipt?.lineFrame || receipt.epoch !== identity.worldEpoch || receipt.lineFrame.attachment
        || receipt.coverageTick < event.tick || document.querySelector('#sf-world-hold, #sf-focus-pause')) return false;
    return { event, tick: receipt.coverageTick, sequence: receipt.presentationSequence };
  }, identity, { timeout: 9000 }));
  await page.screenshot({ path: join(out, 'throw.png'), timeout: 10000 });
  assert.ok(release.sequence > orbit.sequence, 'Worker rendered the orbit before drawing the release');
  return { ...report.lineExercise, stage: 'complete', release };
}
