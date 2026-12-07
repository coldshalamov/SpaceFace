#!/usr/bin/env node
// node scripts/fleet/game-lock.mjs run -- node scripts/probe-continue-browser.mjs [--transfer] [--headless]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { startBenchServer } from './lib/benchServer.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { consumePageConditionValue, installCspSafePlaywrightPolling } from './lib/playwrightCspPolling.mjs';
import { bootToMenu, waitBootOverlayGone } from './player-truth/routes.mjs';
import { FIRST_ADVENTURE_PLAYER_RECIPE_KEY } from '../src/runtime/adventurePlayerPictureRecipe.js';

const transport = process.argv.includes('--transfer') ? 'transfer' : 'shared';
const headless = process.argv.includes('--headless');
const software = true;
const out = join('.devshots', 'runtime-continue-browser',
  `${transport}-${new Date().toISOString().replaceAll(':', '-')}`);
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
const report = { pass: false, transport, headless, expected, version: envelope.version,
  sha256: createHash('sha256').update(save).digest('hex'), errors: [] };
await mkdir(out, { recursive: true });
let server;
let browser;
let page;
try {
  server = await startBenchServer();
  const appUrl = new URL(server.baseUrl);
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
  page = await browser.newPage({ viewport: { width: 1284, height: 724 }, deviceScaleFactor: 1.25 });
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
  await page.addInitScript(({ origin, save, expected, envelope }) => {
    if (location.origin !== origin || sessionStorage.getItem('sf.continueBrowserSeeded')) return;
    localStorage.setItem('sf.save.1', save);
    localStorage.setItem('sf.save.index', JSON.stringify({ '1': { slot: '1', savedAt: envelope.savedAt,
      playtimeS: envelope.playtimeS, shipName: expected.defId, version: envelope.version } }));
    sessionStorage.setItem('sf.continueBrowserSeeded', '1');
  }, { origin: new URL(server.baseUrl).origin, save, expected,
    envelope: { version: envelope.version, savedAt: envelope.savedAt, playtimeS: envelope.playtimeS } });
  await bootToMenu(page, appUrl.href, (name, ok, detail) => console.log(name, ok, detail || ''));
  await waitBootOverlayGone(page, 15_000);
  report.crossOriginIsolated = await page.evaluate(() => crossOriginIsolated);
  assert.equal(report.crossOriginIsolated, transport === 'shared');
  report.bootLane = await page.evaluate(() => window.SF.ctx.simLane);
  assert.equal(report.bootLane, 'worker', 'Continue requires the requested live worker');
  await page.evaluate(() => {
    const { SF } = window;
    const trail = window.__sfContinueProbeTrail = [];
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
    SF.bus.on('combat:fire', (event = {}) => {
      if (event.ownerId !== SF.state.playerId) return;
      if (trail.length >= 48) trail.shift();
      trail.push({ type: 'player:fire', at: performance.now(), tick: SF.state.tick, mode: SF.state.mode,
        weaponId: event.weaponId, fireHeld: SF.state.input?.fire === true });
    }, { committedPresentation: true });
  });
  await page.locator('[data-screen="mainMenu"]').getByRole('button', { name: 'Continue', exact: true }).click();
  const result = await page.waitForFunction(({ expected, transport }) => {
    const failed = window.__sfContinueProbeTrail?.find(({ type }) => type === 'game:startFailed' || type === 'save:error');
    if (failed) return { failed };
    const { SF } = window;
    const { state } = SF;
    const { render } = state;
    const stage = render.continueAdmission;
    const packet = SF.simLaneDiag().combatDrawPackets;
    const line = render.combatLine?.tether;
    const player = state.entities.get(state.playerId);
    if (state.mode !== 'flight' || state.timeScale <= 0 || render.loadSession?.veil?.holdsSim === true
        || stage?.picture?.tick !== expected.tick || !stage.uncoveredFrame || stage.started !== true
        || packet?.mode !== transport || !(packet.tick > expected.tick) || packet.epoch !== stage.picture.epoch
        || player?.data?.defId !== expected.defId || line?.attachmentId !== expected.attachment) return false;
    const target = render.combatActors?.entities.get(line.targetId);
    const mesh = target && render.meshes?.get(target.id);
    if (!target || target.occupantGeneration !== line.targetGeneration
        || !mesh?.parent || !mesh.visible || mesh.userData.combatActorEpoch !== packet.epoch) return false;
    return { picture: stage.picture, uncoveredFrame: stage.uncoveredFrame,
      live: { tick: packet.tick, epoch: packet.epoch, actors: packet.actors, submitted: render.worldSubmittedFrames },
      attachment: { id: line.attachmentId, targetId: target.id, targetGeneration: target.occupantGeneration } };
  }, { expected, transport }, { timeout: 120000 });
  const outcome = await consumePageConditionValue(result);
  if (outcome.failed) throw new Error(`Continue failed at ${outcome.failed.stage ?? outcome.failed.type}: ${outcome.failed.error ?? outcome.failed.code ?? outcome.failed.reason}`);
  report.receipt = outcome;
  await page.screenshot({ path: join(out, 'flight.png') });
  report.trail = await page.evaluate(() => window.__sfContinueProbeTrail);
  const restored = report.trail.find(({ type }) => type === 'save:loaded');
  assert.deepEqual(restored?.restoredEconomy, expected.economy);
  assert.equal(await page.evaluate(() => localStorage.getItem('sf.save.1')), save);
  assert.deepEqual(report.errors, []);
  report.pass = true;
} catch (error) {
  report.failure = error.message;
  if (page && !page.isClosed()) {
    let snapshotDeadline;
    cons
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
        admission: render?.continueAdmission, hold: render?.loadSession?.veil?.holdsSim,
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
  await browser?.close();
  await server?.close();
  await writeFile(join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ out, pass: report.pass, failure: report.failure, receipt: report.receipt }));
}
