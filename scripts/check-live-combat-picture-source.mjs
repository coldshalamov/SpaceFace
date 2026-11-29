#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { requireGameLock } from './lib/gameLockOwnership.mjs';
import { startBenchServer } from './lib/benchServer.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { consumePageConditionValue, installCspSafePlaywrightPolling } from './lib/playwrightCspPolling.mjs';
import { adventureToFlight, bootToMenu, waitBootOverlayGone, waitUntilFlight } from './player-truth/routes.mjs';
import { TRAVEL_PUBLIC_HELPERS } from './lib/professionalTravelPublicRoute.mjs';
import { createGameState } from '../src/core/gameState.js';
import { applyQualityPreset } from '../src/render/adaptiveQuality.js';

requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/check-live-combat-picture-source.mjs');
// The worker-picture render route was deleted (doc 23 R20). These flags drove it.
{
  const removed = ['--worker-presentation', '--adventure', '--adventure-arrival', '--line', '--adventure-spatial-live-actors', '--adventure-memory-dump']
    .filter(flag => process.argv.includes(flag));
  if (removed.length) throw new Error(`${removed.join(', ')}: the worker-picture route no longer exists`);
}
const transport = process.argv.includes('--transfer') ? 'transfer' : 'shared';
const software = process.argv.includes('--software');
const firstPicture = process.argv.includes('--first-picture');
const workerPresentation = process.argv.includes('--worker-presentation');
const adventure = process.argv.includes('--adventure');
const adventureArrival = process.argv.includes('--adventure-arrival');
const prefetchArgument = process.argv.find(arg => arg.startsWith('--adventure-prefetch-limit='));
const adventurePrefetchLimit = prefetchArgument == null ? null : Number(prefetchArgument.split('=')[1]);
const adventureSpatialLiveActors = process.argv.includes('--adventure-spatial-live-actors');
const adventureMemoryDump = process.argv.includes('--adventure-memory-dump');
const line = process.argv.includes('--line');
if (line && !workerPresentation) throw new Error('--line requires --worker-presentation');
if (adventure && (!workerPresentation || firstPicture)) {
  throw new Error('--adventure requires --worker-presentation and its own opening route');
}
if (adventureArrival && !adventure) throw new Error('--adventure-arrival requires --adventure --worker-presentation');
if (prefetchArgument != null && (!adventureArrival || ![3, 6].includes(adventurePrefetchLimit))) {
  throw new Error('--adventure-prefetch-limit requires --adventure-arrival and a value of 3 or 6');
}
if (adventureSpatialLiveActors && !adventureArrival) {
  throw new Error('--adventure-spatial-live-actors requires --adventure-arrival');
}
if (adventureMemoryDump && !adventureArrival) {
  throw new Error('--adventure-memory-dump requires --adventure-arrival');
}
const traceAdventureResidency = adventurePrefetchLimit != null || adventureSpatialLiveActors;
const arrivalApproachMs = Number(process.argv.find(arg => arg.startsWith('--arrival-approach-ms='))?.split('=')[1] ?? 360_000);
if (!Number.isSafeInteger(arrivalApproachMs) || arrivalApproachMs <= 0) throw new Error('Invalid arrival approach timeout');
const high = workerPresentation || process.argv.includes('--high');
const label = process.argv.find(arg => arg.startsWith('--label='))?.slice(8);
const sourceOverlay = process.argv.find(arg => arg.startsWith('--source-overlay='))?.slice('--source-overlay='.length);
if (label !== undefined && !/^[a-z0-9-]+$/.test(label)) throw new Error('Invalid picture source label');
const directory = '.devshots/picture-source-live';
const reportPath = `${directory}/${transport}${software ? '-software' : ''}${label ? `-${label}` : ''}.json`;
const report = { transport, requestedBackend: software ? 'SwiftShader' : 'D3D11',
  route: adventure ? 'title-to-adventure' : 'title-to-swarm', workerPresentation, high, sourceOverlay,
  ...(traceAdventureResidency ? { adventurePrefetchLimit: adventurePrefetchLimit ?? 6,
    adventureSpatialLiveActors, optionalResidency: [], artRevisions: {} } : null),
  viewport: { width: 1024, height: 576 }, firstPicture, status: 'running', stage: 'browser',
  errors: [], opening: [] };
const { chromium } = await loadPlaywright({ disposableScratch: true });
let server;
let browser;
let page;
let memoryTrace;
let openingWrites = Promise.resolve();
let routeFailure;
const approachHandback = adventureArrival ? Promise.withResolvers() : null;

await mkdir(directory, { recursive: true });
const writeReport = () => writeFile(reportPath, JSON.stringify(report, null, 2));

function inTime(action, limit) {
  let timer;
  return Promise.race([action, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Browser operation exceeded ${limit} ms`)), limit);
  })]).finally(() => clearTimeout(timer));
}

try {
  server = await startBenchServer({ sourceOverlay });
  const appUrl = new URL(server.baseUrl);
  if (firstPicture) appUrl.searchParams.set('swarmFirstPicture', '1');
  if (workerPresentation) appUrl.searchParams.set('pictureHost', adventure ? 'adventure-worker' : 'worker');
  browser = await chromium.launch({ headless: true, channel: 'chromium',
    timeout: 15_000, args: ['--use-gl=angle', '--mute-audio',
      ...(software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
        : ['--use-angle=d3d11', '--enable-gpu', '--disable-software-rasterizer'])] });
  page = await browser.newPage({ viewport: report.viewport });
  installCspSafePlaywrightPolling(page);
  page.on('pageerror', error => { if (report.errors.length < 8) report.errors.push(error.message); });
  if (sourceOverlay) page.on('console', message => {
    const prefix = 'SF_ACTOR_HANDOFF ';
    const text = message.text();
    if (!text.startsWith(prefix) || (report.authorityHandoffs?.length ?? 0) >= 8) return;
    try {
      (report.authorityHandoffs ??= []).push(JSON.parse(text.slice(prefix.length)));
      openingWrites = openingWrites.catch(() => {}).then(writeReport);
    } catch { /* A diagnostic overlay cannot change the route result. */ }
  });
  page.on('response', response => {
    const pathname = new URL(response.url()).pathname;
    if (pathname.endsWith('/modelTruthCensus.json')) report.modelCensusStatus = response.status();
    if (report.artRevisions && pathname.startsWith('/assets/') && response.status() < 400) {
      const etag = response.headers().etag;
      if (etag && Object.keys(report.artRevisions).length < 512) report.artRevisions[pathname] = etag;
    }
    if (response.status() >= 400 && pathname.startsWith('/src/')) {
      report.sourceLoadFailures ??= [];
      if (report.sourceLoadFailures.length < 12) report.sourceLoadFailures.push({ pathname, status: response.status() });
    }
  });
  if (transport === 'transfer') await page.route(appUrl.href, async route => {
    const response = await route.fetch();
    const headers = response.headers();
    delete headers['cross-origin-opener-policy'];
    delete headers['cross-origin-embedder-policy'];
    await route.fulfill({ response, headers });
  });
  let video = null;
  if (high) {
    const settings = createGameState(1).settings;
    applyQualityPreset(settings, 'high');
    video = { ...settings.video, frameCap: 60, dynamicResolution: false, renderScale: 1 };
  }
  await page.addInitScript(video => {
    sessionStorage.setItem('sf.cinematicSeen', '1');
    if (video) localStorage.setItem('sf.settings.profile.v1', JSON.stringify({ version: 1,
      settings: { video, gameplay: { pauseOnFocusLoss: false } } }));
  }, video);
  report.stage = 'title';
  await writeReport();
  await inTime(bootToMenu(page, appUrl.href, (name, ok) => console.log(name, ok)), 130_000);
  await waitBootOverlayGone(page, 15_000);
  report.stage = 'launch';
  await page.exposeBinding('__sfOpeningSample', (_source, sample) => {
    if (report.stage !== 'launch') return;
    if (report.opening.length === 28) report.opening.shift();
    report.opening.push(sample);
    openingWrites = openingWrites.catch(() => {}).then(writeReport);
  });
  if (workerPresentation) {
    report.pictureTransitions = [];
    await page.exposeBinding('__sfPictureTransition', (_source, sample) => {
      if (report.pictureTransitions.length >= 16) return;
      report.pictureTransitions.push(sample);
      openingWrites = openingWrites.catch(() => {}).then(writeReport);
      if (approachHandback && report.stage === 'adventure-gate-approach' && sample.status === 'recovering') {
        approachHandback.resolve(sample.reason);
      }
    });
  }
  if (traceAdventureResidency) {
    await page.exposeBinding('__sfAdventureResidency', (_source, sample) => {
      if (report.optionalResidency.length < 192) report.optionalResidency.push(sample);
    });
  }
  await inTime(page.evaluate(({ watchWorker, traceResidency, prefetchLimit, spatialLiveActors }) => {
    const { state, bus } = window.SF;
    if (watchWorker) {
      state.render.observeWorkerPictureStatus = detail => {
        const fault = detail.observation;
        const unowned = fault?.stage === 'adventure-picture-unowned-actors'
          ? fault.details.ids.map(id => {
            const actor = state.entities.get(id);
            if (!actor) return { id };
            const { type, alive, occupantGeneration, birthTick, homeSectorId, factionId, radius,
              collides, data, physicsBody } = actor;
            return { id, type, alive, occupantGeneration, birthTick, homeSectorId, factionId, radius,
              collides, data, physicsBody };
          }) : null;
        window.__sfPictureTransition({ atMs: performance.now(), ...detail,
          ...(unowned ? { unowned, sectorId: state.world.currentSectorId } : null) }).catch(() => {});
      };
    }
    if (traceResidency) {
      state.render.traceAdventureResidency = true;
      state.render.adventurePrefetchLimit = prefetchLimit;
      state.render.adventureSpatialLiveActors = spatialLiveActors;
      state.render.observeAdventureResidency = detail => {
        window.__sfAdventureResidency(detail).catch(() => {});
      };
    }
    let previousKey;
    bus.on('game:loadingProgress', stage => {
      const render = state.render;
      const phase = render?.openingFirstPicturePhase;
      const step = render?.openingCookLedger?.at(-1);
      const key = `${stage?.id}|${phase?.stage}|${phase?.outcome}|${step?.step}|${step?.outcome}`;
      if (key === previousKey) return;
      previousKey = key;
      void window.__sfOpeningSample({ atMs: performance.now(), stage: stage?.id, phase: phase?.stage,
        outcome: phase?.outcome, step: step?.step, stepOutcome: step?.outcome });
    });
  }, { watchWorker: workerPresentation, traceResidency: traceAdventureResidency,
    prefetchLimit: adventurePrefetchLimit, spatialLiveActors: adventureSpatialLiveActors }), 5000);
  await writeReport();
  if (adventure) {
    const workerDeclined = page.waitForFunction(() => {
      const render = window.SF?.state?.render;
      const status = render?.workerPictureStatus;
      return status?.status === 'window' && status.reason
        ? { status, observation: render.workerPictureObservation } : false;
    }, null, { timeout: 105_000, polling: 200 }).then(consumePageConditionValue).then(result => {
      throw new Error(`Adventure opening worker declined: ${JSON.stringify(result)}`);
    });
    report.launched = await inTime(Promise.race([
      adventureToFlight(page, (name, ok) => console.log(name, ok), { seed: 8008 }), workerDeclined,
    ]), 105_000);
  } else {
    await page.locator('[data-screen="mainMenu"] [data-action="swarm"]').click({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Launch round 1', exact: true }).click({ timeout: 15_000 });
  }
  if (!workerPresentation) await inTime(waitUntilFlight(page, { timeout: 90_000, active: true }), 95_000);

  report.stage = workerPresentation ? 'worker-presentation' : 'picture-source';
  report.contextRecovery = await inTime(page.evaluate(() => {
    const recovery = window.SF.state.render?.contextRecovery;
    return recovery ? { generation: recovery.generation, losses: recovery.losses, pending: recovery.pending } : null;
  }), 5000);
  await openingWrites.catch(() => {});
  await writeReport();
  if (workerPresentation) {
    await checkOrdinaryWorkerPicture();
  } else {
    report.live = await inTime(page.evaluate(async transport => {
    const { createCommittedCombatFrameReceiver, createCommittedCombatFrameView } = await import('/src/runtime/committedCombatFrame.js');
    const { loop, state } = window.SF;
    const readPicture = () => loop.getPresentationFrame()?.pictureReceipt ?? null;
    const deadline = performance.now() + 5000;
    let before;
    while (!(before = readPicture()) && performance.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    if (!before) throw new Error('The ordinary Swarm canvas did not submit a committed picture');
    const source = loop.openCombatPictureSource();
    if (!source) throw new Error('The active worker refused to open a picture source');
    const { port, token, admissionGeneration, lifecycleGeneration } = source;
    const view = createCommittedCombatFrameView();
    const receiver = createCommittedCombatFrameReceiver(view, () => admissionGeneration, () => lifecycleGeneration);
    const samples = [];
    const result = { before, wave: state.run.wave, samples, isolated: crossOriginIsolated, credits: 0 };
    try {
      await new Promise((resolve, reject) => {
        const fail = message => reject(new Error(message));
        port.onmessage = ({ data }) => {
          if (data?.kind === 'combatPictureSource' && data.token === token) {
            result.source = data;
            if (data.status !== 'attached') fail(`Picture source ${data.status}: ${data.reason}`);
          }
          if (data?.kind === 'combatDrawShared' && !receiver.bindShared(data)) fail('Shared picture descriptor was refused');
          if (data?.kind === 'combatDrawPacket') {
            const credit = receiver.acceptTransfer(data);
            if (!credit) return fail('Invalid transferable picture');
            port.postMessage({ ...credit, kind: 'combatDrawCredit' }, [credit.buffer]);
            result.credits++;
          }
        };
        port.onmessageerror = () => fail('Picture source message could not be decoded');
        const until = performance.now() + 8000;
        function read() {
          const sample = receiver.read();
          if (sample && sample.sequence !== samples.at(-1)?.sequence) {
            if (!view.applyAccepted(sample, admissionGeneration)) return fail('Live packet failed view admission');
            samples.push({ ...view.observation, rowCount: sample.rowCount });
          }
          const during = readPicture();
          if (samples.length >= 3 && during?.coverageTick > before.coverageTick) {
            result.during = during;
            resolve();
            return;
          }
          if (performance.now() >= until) return fail(`No live picture progress (${result.source?.status ?? 'no source status'}, ${samples.length} packets)`);
          setTimeout(read, 30);
        }
        read();
      });
    } finally {
      port.onmessage = port.onmessageerror = null;
      source.close();
    }
    const afterDeadline = performance.now() + 5000;
    while (performance.now() < afterDeadline) {
      const after = readPicture();
      if (after?.coverageTick > result.during.coverageTick) {
        return { ...result, after, receivedTransport: receiver.getStats()?.mode };
      }
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    throw new Error(`The ordinary window picture failed to advance after ${transport} detach`);
    }, transport), 20_000);
    assert.equal(report.live.receivedTransport, transport);
    assert.equal(report.live.source.transport, transport);
    assert.ok(report.live.samples.at(-1).coverageTick > report.live.samples[0].coverageTick);
    assert.ok(report.live.samples.some(sample => sample.rowCount > 0));
    assert.ok(report.live.credits >= (transport === 'transfer' ? 3 : 0));
    assert.equal(report.live.after.lifecycleGeneration, report.live.samples.at(-1).lifecycleGeneration);
    const screenshot = reportPath.replace(/\.json$/, '.png');
    await page.screenshot({ path: screenshot, timeout: 8000 });
    report.screenshot = screenshot;
    console.log(`Live ${transport} source advanced on Swarm round ${report.live.wave} while the ordinary canvas continued across detach`);
  }
  report.status = 'passed';
  report.stage = 'done';
} catch (error) {
  routeFailure = error;
  report.status = 'failed';
  report.error = String(error.stack || error);
  if (page) report.page = await inTime(page.evaluate(() => ({
    ready: document.readyState, hasGame: Boolean(window.SF?.state), mode: window.SF?.state?.mode,
    screen: window.SF?.ctx?.screenManager?.top?.(),
    openDialog: document.querySelector('#sf-confirm-root.sf-confirm--in #sf-confirm-title')?.textContent,
    newGameDisabled: document.querySelector('[data-screen="mainMenu"] [data-action="newGame"]')
      ?.matches(':disabled, [aria-disabled="true"]'),
    headline: document.getElementById('runtime-failure-headline')?.textContent,
    terminalFailure: window.SF?.loop?.getDiagnostics?.()?.presentationFailure,
    contextRecovery: (() => {
      const recovery = window.SF?.state?.render?.contextRecovery;
      return recovery ? { generation: recovery.generation, losses: recovery.losses, pending: recovery.pending } : null;
    })(),
    openingStage: window.SF?.state?.render?.openingCookLedger?.at(-1)?.step,
    workerPictureStatus: window.SF?.state?.render?.workerPictureStatus,
    workerPictureObservation: window.SF?.state?.render?.workerPictureObservation,
    startup: document.body?.innerText?.trim().slice(0, 200),
  })), 3000).catch(() => null);
} finally {
  await cleanUp('memory trace', finishAdventureMemoryTrace);
  if (browser) await cleanUp('browser close', () => inTime(browser.close(), 8000));
  if (server) await cleanUp('server close', () => server.close());
  await openingWrites.catch(() => {});
  await writeReport();
}
if (routeFailure) throw routeFailure;

async function cleanUp(step, run) {
  try {
    await run();
  } catch (error) {
    (report.cleanupErrors ??= []).push({ step, error: String(error.message || error) });
    if (!routeFailure) {
      routeFailure = error;
      report.status = 'failed';
      report.stage = 'cleanup';
      report.error = String(error.stack || error);
    }
  }
}

async function finishAdventureMemoryTrace() {
  if (!memoryTrace) return;
  const trace = memoryTrace;
  memoryTrace = null;
  try {
    const { events, ...receipt } = await trace.finish();
    report.browserMemory = receipt;
    if (events.length) {
      const file = reportPath.replace(/\.json$/, '-memory-trace.json');
      await writeFile(file, JSON.stringify({ traceEvents: events }));
      report.browserMemory.trace = file;
    }
  } catch (error) {
    report.browserMemory = { status: 'unavailable', reason: String(error.message || error) };
  }
}

async function checkOrdinaryWorkerPicture() {
  const read = () => page.evaluate(() => {
    const { state, loop } = window.SF;
    const render = state.render;
    const canvas = document.getElementById('gl-canvas');
    const observation = render.workerPictureObservation ?? null;
    return { mode: state.mode, wave: state.run.wave, worker: render.workerPictureStatus ?? null,
      arena: state.run.arenaId, phase: state.run.phase, opening: render.workerOpening ?? null,
      sector: state.world?.currentSectorId ?? null, enterSerial: state.world?.enterSerial ?? null,
      windowGpuParked: render.windowGpuParked === true, observation,
      veilHeld: render.flightVeilHoldsSim === true, timeScale: state.timeScale, graph: state.settings.video.renderGraph,
      owner: render.workerPicture ? 'worker' : 'window',
      coverage: loop.getPresentationFrame()?.pictureReceipt?.coverageTick ?? null,
      receiptEpoch: render.workerPicture?.receipt?.epoch ?? null,
      camera: render.workerPicture?.receipt?.cameraFrame ?? null,
      viewportRevision: render.workerPicture?.receipt?.viewportRevision ?? null,
      covered: !!document.querySelector('#sf-world-hold, #sf-focus-pause'),
      canvasOwner: canvas && canvas !== render.renderer?.domElement ? 'worker' : 'window',
      windowCanvasConnected: render.renderer?.domElement?.isConnected === true };
  });
  async function waitFor(label, accept, timeout) {
    const until = Date.now() + timeout;
    let sample;
    let lastStatus;
    do {
      sample = await inTime(read(), 3500);
      const status = `${sample.mode}|${sample.opening}|${sample.worker?.status}`;
      if (label === 'mount' && status !== lastStatus) {
        lastStatus = status;
        report.lastWorkerSample = sample;
        await writeReport();
      }
      if (label === 'resize' && status !== lastStatus) {
        lastStatus = status;
        report.lastResizeSample = sample;
        await writeReport();
      }
      if (accept(sample)) return sample;
      if (sample.worker?.status === 'window' && label === 'mount') break;
      await new Promise(resolve => setTimeout(resolve, 100));
    } while (Date.now() < until);
    report.lastWorkerSample = sample;
    throw new Error(`Ordinary worker ${label} did not advance: ${JSON.stringify(sample)}`);
  }
  const mounted = await waitFor('mount', sample => sample.owner === 'worker' && sample.canvasOwner === 'worker'
    && sample.windowCanvasConnected && sample.camera && !sample.covered && !sample.veilHeld && sample.coverage > 0, 75_000);
  if (adventure) {
    assert.equal(mounted.sector, 'sector_helios_prime');
    assert.equal(mounted.camera.sectorId, mounted.sector);
    assert.equal(mounted.camera.enterSerial, mounted.enterSerial);
  }
  report.ordinary = { mounted };
  await writeReport();
  if (adventureArrival) {
    await Promise.race([checkAdventureArrival(read), approachHandback.promise.then(reason => {
      throw new Error(`Worker ceased publishing before gate range (${reason})`);
    })]);
    console.log(`Ordinary ${transport} Adventure mounted, jumped through the native gate, and drew destination movement`);
    return;
  }
  if (adventure && line) {
    report.stage = 'worker-line';
    await checkOrdinaryWorkerLine();
    report.stage = 'worker-presentation';
  }
  await page.keyboard.down('w');
  try {
    report.ordinary.moving = await waitFor('thrust', sample => sample.owner === 'worker' && !sample.covered
      && sample.coverage > mounted.coverage && sample.camera
      && Math.hypot(sample.camera.focusX - mounted.camera.focusX, sample.camera.focusZ - mounted.camera.focusZ) > 10, 8_000);
  } finally { await page.keyboard.up('w'); }
  const screenshot = reportPath.replace(/\.json$/, '.png');
  await page.screenshot({ path: screenshot, timeout: 8000 });
  report.screenshot = screenshot;
  await writeReport();
  if (adventure) {
    const before = await inTime(read(), 3500);
    await page.keyboard.press('Minus');
    report.ordinary.zoomed = await waitFor('zoom', sample => sample.owner === 'worker'
      && sample.canvasOwner === 'worker' && sample.camera.zoom > before.camera.zoom + 1, 8000);
  }
  const resizeStarted = performance.now();
  const nextViewport = { width: report.viewport.width + 16, height: report.viewport.height };
  await page.setViewportSize(nextViewport);
  report.ordinary.resized = await waitFor('resize', sample => sample.owner === 'worker'
    && sample.canvasOwner === 'worker' && sample.windowCanvasConnected && !sample.covered
    && sample.viewportRevision > 0 && sample.coverage > mounted.coverage
    && Math.abs(sample.camera?.aspect - nextViewport.width / nextViewport.height) < .001, 8_000);
  report.ordinary.resizeMs = Math.round(performance.now() - resizeStarted);
  if (line && !adventure) {
    report.stage = 'worker-line';
    await checkOrdinaryWorkerLine();
  }
  console.log(`Ordinary ${transport} ${adventure ? 'Adventure' : 'Swarm'} mounted the worker, drew thrust, and resized the running worker`);
}

async function selectChartResult(name, kind) {
  await page.keyboard.press('/');
  await page.waitForFunction(() => document.activeElement?.matches('.gm-search-input'), null, { timeout: 5_000 });
  await page.keyboard.press('Control+A');
  await page.keyboard.type(name);
  const readSelection = ({ name, kind }) => {
    const normalize = value => value?.trim().replace(/\s+/g, ' ').toLowerCase();
    const rows = [...document.querySelectorAll('.gm-search-item')].filter(row => row.getClientRects().length);
    const target = rows.findIndex(row => normalize(row.querySelector('.gm-search-item-name')?.textContent) === normalize(name)
      && normalize(row.querySelector('.gm-search-item-detail')?.textContent?.split('·')[0]) === kind);
    if (target < 0) return null;
    return { target, selected: rows.findIndex(row => row.classList.contains('selected')), count: rows.length };
  };
  const desired = { name, kind };
  await page.waitForFunction(readSelection, desired, { timeout: 10_000 });
  let selected = await page.evaluate(readSelection, desired);
  for (let move = 0; selected && selected.selected !== selected.target && move < selected.count; move++) {
    await page.keyboard.press('ArrowDown');
    selected = await page.evaluate(readSelection, desired);
  }
  assert.ok(selected && selected.target === selected.selected, `Chart did not select exact ${kind} ${name}`);
  assert.equal(await page.evaluate(() => document.activeElement?.matches('.gm-search-input')), true);
  await inTime(page.keyboard.press('Enter'), 8000);
}

async function checkAdventureArrival(readPicture) {
  const travel = TRAVEL_PUBLIC_HELPERS;
  const prior = await inTime(readPicture(), 3500);
  assert.equal(prior.canvasOwner, 'worker');
  assert.equal(prior.covered, false);
  await travel.installTravelObservers(page);
  const gate = await travel.readNearestGate(page);
  assert.ok(gate?.gateTo && gate.name, 'An ordinary jump requires a live native gate');
  const arrival = report.ordinary.arrival = { departure: prior, gate, approachTimeoutMs: arrivalApproachMs };
  const routeEvents = () => page.evaluate(to => (window.__TRAVEL_ROUTE__?.events ?? [])
    .filter(row => ['jump:chargeStart', 'jump:start', 'jump:arrive', 'jump:chargeAbort', 'sector:enter'].includes(row.event)
      && (row.event === 'jump:chargeAbort'
        || [row.payload?.sectorId, row.payload?.toSectorId, row.payload?.to,
          row.payload?.targetSectorId, row.payload?.target].includes(to)))
    .map(({ event, at, tick, payload }) => ({ event, at, tick, sectorId: payload?.sectorId,
      targetSectorId: payload?.targetSectorId ?? payload?.target, toSectorId: payload?.toSectorId ?? payload?.to,
      fromSectorId: payload?.fromSectorId ?? payload?.from, via: payload?.via, enterEpoch: payload?.enterEpoch,
      enterTick: payload?.enterTick, reason: payload?.reason })), gate.gateTo);
  const chart = page.locator('[data-screen="galaxyMap"]').first();
  report.stage = 'adventure-gate-approach';
  await writeReport();
  if (adventureMemoryDump) {
    const { startAdventureChromeMemoryTrace } = await import('./lib/adventureChromeMemoryTrace.mjs');
    memoryTrace = await startAdventureChromeMemoryTrace(browser);
    await memoryTrace.checkpoint('mounted-flight');
  }
  await page.keyboard.press('KeyN');
  await chart.waitFor({ state: 'visible', timeout: 20_000 });
  await memoryTrace?.checkpoint('chart-visible');
  await selectChartResult(gate.name, 'gate');
  const setWaypoint = page.getByRole('button', { name: 'Set Waypoint', exact: true });
  await setWaypoint.waitFor({ state: 'visible', timeout: 10_000 });
  if (memoryTrace) {
    await memoryTrace.checkpoint('gate-selected');
    await finishAdventureMemoryTrace();
    await writeReport();
  }
  await setWaypoint.press('Enter');
  await chart.waitFor({ state: 'hidden', timeout: 10_000 });
  await page.waitForFunction(() => window.SF?.state?.nav?.autopilot?.active === true, null, { timeout: 10_000 });
  const approachDeadline = Date.now() + arrivalApproachMs;
  let nextProgress = 0;
  do {
    arrival.approach = await inTime(travel.readNearestGate(page, gate.gateTo), 3500);
    if (arrival.approach?.inRange) break;
    if (Date.now() >= nextProgress) {
      nextProgress = Date.now() + 5000;
      arrival.lastApproachPicture = await inTime(readPicture(), 3500);
      await writeReport();
      assert.ok(arrival.lastApproachPicture.canvasOwner === 'worker' && arrival.lastApproachPicture.owner === 'worker',
        `Worker ceased publishing before gate range: ${JSON.stringify(arrival.lastApproachPicture.worker)}`);
      assert.equal(arrival.lastApproachPicture.sector, prior.sector, 'Gate jump has not begun yet');
    }
    await page.waitForTimeout(280);
  } while (Date.now() < approachDeadline);
  assert.ok(arrival.approach?.inRange,
    `Native gate approach needs longer than ${arrivalApproachMs} ms or stopped progressing; last=${JSON.stringify(arrival.approach)}`);

  report.stage = 'adventure-jump';
  await page.keyboard.press('KeyM');
  await chart.waitFor({ state: 'visible', timeout: 20_000 });
  await selectChartResult(gate.gateToName ?? gate.gateTo, 'sector');
  const jump = page.getByRole('button', { name: /Set Course & Jump|^Jump$/i }).first();
  await jump.waitFor({ state: 'visible', timeout: 10_000 });
  arrival.jumpControl = (await jump.innerText()).trim();
  arrival.beforeJump = await inTime(readPicture(), 3500);
  assert.ok(Number.isSafeInteger(arrival.beforeJump.receiptEpoch), 'Missing departing worker epoch');
  await jump.press('Enter');
  await chart.waitFor({ state: 'hidden', timeout: 10_000 });
  await writeReport();

  const readDestination = () => page.evaluate(() => {
    const { state, loop } = window.SF;
    const render = state.render;
    const active = document.getElementById('gl-canvas');
    const worker = render.workerPicture;
    const receipt = worker?.receipt;
    const player = state.entities.get(state.playerId);
    const anchors = [];
    const actorView = render.combatActors;
    for (const entity of actorView?.entities.values() ?? []) {
      if (entity.type !== 'station' || !entity.visualRecipe || !actorView.owns(entity.id, entity.occupantGeneration)) continue;
      const screen = worker?.worldToScreen(entity.pos);
      if (screen?.onScreen) anchors.push({ id: entity.id, generation: entity.occupantGeneration,
        stationId: entity.data.stationId, gateTo: entity.data.gateTo, asset: entity.data.archetypeGlb,
        recipe: entity.visualRecipe.key, x: screen.x, y: screen.y });
    }
    const modal = document.querySelector('#sf-world-hold, #sf-focus-pause');
    return {
      mode: state.mode, sector: state.world.currentSectorId, enterSerial: state.world.enterSerial,
      tick: state.tick, jumpState: state.jump?.state, worker: render.workerPictureStatus,
      shell: render.sectorShellAdmission === true, covered: Boolean(modal),
      canvasOwner: active && active !== render.renderer?.domElement ? 'worker' : 'window',
      visibleCanvas: !!active?.isConnected && active.getClientRects().length > 0,
      windowGpuParked: render.windowGpuParked === true, timeScale: state.timeScale,
      submittedEpoch: loop.getPresentationFrame()?.pictureReceipt?.epoch ?? null,
      receipt: receipt ? { epoch: receipt.epoch, coverageTick: receipt.coverageTick,
        presentationSequence: receipt.presentationSequence, playerId: receipt.playerId,
        camera: receipt.cameraFrame } : null,
      player: player?.alive !== false && player?.pos ? { x: player.pos.x, z: player.pos.z } : null,
      anchors: anchors.slice(0, 12),
    };
  });
  const fromEpoch = arrival.beforeJump.receiptEpoch;
  let nextWrite = 0;
  async function waitDestination(accept, timeout) {
    const deadline = Date.now() + timeout;
    do {
      arrival.lastDestination = await inTime(readDestination(), 3500);
      if (accept(arrival.lastDestination)) return arrival.lastDestination;
      if (Date.now() >= nextWrite) {
        nextWrite = Date.now() + 2_000;
        arrival.events = await inTime(routeEvents(), 3500);
        await writeReport();
      }
      await page.waitForTimeout(100);
    } while (Date.now() < deadline);
    throw new Error(`Destination worker picture did not arrive: ${JSON.stringify(arrival.lastDestination)}`);
  }
  const destinationReady = sample => sample.mode === 'flight' && sample.sector === gate.gateTo
    && sample.enterSerial > prior.enterSerial && sample.receipt?.epoch > fromEpoch
    && sample.submittedEpoch === sample.receipt.epoch
    && sample.receipt.camera?.sectorId === sample.sector
    && sample.receipt.camera?.enterSerial === sample.enterSerial
    && sample.canvasOwner === 'worker' && sample.windowGpuParked && sample.visibleCanvas
    && sample.worker?.status === 'worker' && !sample.shell && !sample.covered && sample.timeScale > 0
    && sample.player && sample.anchors.length > 0;
  arrival.arrived = await waitDestination(destinationReady, 90_000);
  arrival.events = await inTime(routeEvents(), 3500);
  assert.ok(arrival.events.some(row => row.event === 'jump:chargeStart' && row.via === 'gate'), 'Missing native gate charge');
  assert.ok(arrival.events.some(row => row.event === 'jump:start' && row.via === 'gate' && row.fromSectorId === prior.sector),
    'Missing ordinary gate jump commit');
  assert.ok(arrival.events.some(row => row.event === 'jump:arrive'), 'Missing ordinary jump arrival');
  const entered = arrival.events.findLast(row => row.event === 'sector:enter' && row.enterEpoch === arrival.arrived.enterSerial);
  assert.ok(entered && arrival.arrived.receipt.coverageTick >= entered.enterTick, 'Worker receipt predates native sector enter');
  arrival.screenshot = reportPath.replace(/\.json$/, '-arrival.png');
  await page.screenshot({ path: arrival.screenshot, timeout: 8000 });
  await writeReport();
  report.stage = 'adventure-arrival-thrust';
  if (await page.evaluate(() => document.activeElement?.matches('input, textarea, [contenteditable="true"]'))) {
    await page.keyboard.press('Tab');
  }
  await page.keyboard.down('w');
  try {
    arrival.moving = await waitDestination(sample => destinationReady(sample)
      && sample.receipt.coverageTick > arrival.arrived.receipt.coverageTick
      && Math.hypot(sample.player.x - arrival.arrived.player.x, sample.player.z - arrival.arrived.player.z) > 10, 8_000);
  } finally { await page.keyboard.up('w'); }
  arrival.movingScreenshot = reportPath.replace(/\.json$/, '-arrival-moving.png');
  await page.screenshot({ path: arrival.movingScreenshot, timeout: 8000 });
  await writeReport();
}

async function checkOrdinaryWorkerLine() {
  await inTime(page.evaluate(async adventureMode => {
    const { flightKeyDownDescriptor } = await import('/src/systems/input.js');
    const { state, ctx, bus } = window.SF;
    const breaks = [];
    const throws = [];
    const presses = [];
    let firstLatch = null;
    let firstRelease = null;
    const read = () => {
      const render = state.render;
      const canvas = document.getElementById('gl-canvas');
      const expectedFlight = adventureMode ? state.run.kind === 'adventure' : state.run.wave === 1;
      if (state.mode !== 'flight' || !expectedFlight || !canvas?.isConnected
          || canvas === render.renderer?.domElement || document.querySelector('#sf-world-hold, #sf-focus-pause')) return null;
      const receipt = render.workerPicture?.receipt;
      return receipt?.cameraFrame && receipt.lineFrame ? receipt : null;
    };
    const ready = (descriptor, receipt) => {
      const preview = descriptor.tetherPreview;
      const acquisition = receipt?.lineFrame.acquisition;
      const selected = preview?.selected;
      if (!acquisition || receipt.lineFrame.attachment || descriptor.blocked || !preview?.displayed
          || preview.id !== acquisition.id || preview.worldEpoch !== receipt.epoch
          || preview.sourceGeneration !== receipt.cameraFrame.playerGeneration
          || selected?.status !== 'ready' || acquisition.selected?.status !== 'ready'
          || selected.targetId !== acquisition.selected.targetId
          || selected.occupantGeneration !== acquisition.selected.occupantGeneration) return null;
      return selected;
    };
    const sameFlight = (a, b) => a?.epoch === b.epoch && a.playerId === b.playerId
      && a.admissionGeneration === b.admissionGeneration && a.lifecycleGeneration === b.lifecycleGeneration
      && a.cameraFrame.playerGeneration === b.cameraFrame.playerGeneration;
    const sameAttachment = (a, b) => a?.attachmentId === b.attachmentId && a.targetId === b.targetId
      && a.targetGeneration === b.targetGeneration;
    const afterPress = (receipt, press) => receipt && sameFlight(receipt, press.before)
      && receipt.presentationSequence > press.before.presentationSequence
      && receipt.submittedAtMs - performance.timeOrigin >= press.keydownMs;
    const timings = (receipt, press) => {
      const pressedAt = performance.timeOrigin + press.keydownMs;
      const publishedAt = receipt.timeOrigin + receipt.monotonicMs;
      return {
        keydownToSubmitMs: receipt.submittedAtMs - pressedAt,
        keydownToDrawPacketPublicationMs: Number.isFinite(publishedAt) ? publishedAt - pressedAt : null,
        drawPacketPublicationToSubmitMs: Number.isFinite(publishedAt) ? receipt.submittedAtMs - publishedAt : null,
      };
    };
    const observeWorkerPicture = state.render.observeWorkerPicture;
    state.render.observeWorkerPicture = receipt => {
      observeWorkerPicture?.(receipt);
      if (receipt !== read()) return;
      if (!firstLatch && presses.length === 1 && afterPress(receipt, presses[0]) && receipt.lineFrame.attachment) {
        firstLatch = receipt;
      } else if (!firstRelease && presses.length === 2 && afterPress(receipt, presses[1]) && !receipt.lineFrame.attachment) {
        firstRelease = receipt;
      }
    };
    window.addEventListener('keydown', event => {
      if (event.code !== 'KeyF' || event.repeat || !event.isTrusted) return;
      const before = read();
      const descriptor = flightKeyDownDescriptor(state, event);
      presses.push({ keydownMs: event.timeStamp, before, selected: ready(descriptor, before),
        attachment: descriptor.blocked ? null : descriptor.tetherAttachment });
    }, true);
    bus.on('tether:broken', event => { if (breaks.length < 16) breaks.push(event); });
    bus.on('massline:throw', event => {
      if (throws.length < 16) {
        const { payloadId, payloadGeneration, aimTargetId, tick, exitSpeed, physicsEarned } = event;
        throws.push({ payloadId, payloadGeneration, aimTargetId, tick, exitSpeed, physicsEarned });
      }
    });
    window.__sfWorkerLineWitness = {
      read, presses, sameFlight, sameAttachment,
      mark: () => ready(flightKeyDownDescriptor(state, { code: 'KeyF' }), read()),
      diagnostic() {
        const descriptor = flightKeyDownDescriptor(state, { code: 'KeyF' });
        const receipt = read();
        const preview = descriptor.tetherPreview;
        return { blocked: descriptor.blocked, displayed: preview?.displayed, preview: preview?.selected,
          acquisition: receipt?.lineFrame.acquisition, coverageTick: receipt?.coverageTick };
      },
      points() {
        const player = state.entities.get(state.playerId);
        if (!player) return [];
        return state.entityList.filter(body => body.alive && body.id !== player.id
          && (['asteroid', 'payload'].includes(body.type) || (body.type === 'ship' && body.team !== player.team)))
          .map(body => ({ point: ctx.helpers.worldToScreen(body.pos),
            distance: Math.hypot(body.pos.x - player.pos.x, body.pos.z - player.pos.z) }))
          .filter(({ point }) => point?.onScreen && !point.behind && document.elementFromPoint(point.x, point.y)?.id === 'gl-canvas')
          .sort((a, b) => a.distance - b.distance).slice(0, 6).map(({ point }) => ({ x: point.x, y: point.y }));
      },
      latched() {
        const press = presses[0];
        if (!press) return null;
        if (!press.selected) throw new Error('First F keydown had no exact submitted ready target');
        const receipt = firstLatch;
        if (!afterPress(receipt, press)) return null;
        const attachment = receipt.lineFrame.attachment;
        if (!attachment) return null;
        if (attachment.remote || attachment.sourceId !== press.before.playerId
            || attachment.sourceGeneration !== press.before.cameraFrame.playerGeneration
            || attachment.targetId !== press.selected.targetId
            || attachment.targetGeneration !== press.selected.occupantGeneration) {
          throw new Error('Submitted Line attached to a different life than the visible ready target at keydown');
        }
        return { press, receipt, ...timings(receipt, press) };
      },
      released(attachment) {
        const press = presses[1];
        if (!press) return null;
        if (!sameAttachment(press.attachment, attachment)) throw new Error('Second F keydown had no matching submitted attachment');
        const receipt = firstRelease;
        if (!afterPress(receipt, press) || receipt.lineFrame.attachment !== null) return null;
        return { press, receipt, ...timings(receipt, press) };
      },
      cut(attachment) {
        return breaks.find(event => event.reason === 'tether_cut' && sameAttachment(event, attachment));
      },
      breaks, throws,
    };
  }, adventure), 5000);

  let mark = await inTime(page.evaluate(() => window.__sfWorkerLineWitness.mark()), 3500);
  if (!mark) {
    const points = await inTime(page.evaluate(() => window.__sfWorkerLineWitness.points()), 3500);
    for (const point of points) {
      await inTime(page.mouse.move(point.x, point.y), 3500);
      try {
        mark = await page.waitForFunction(() => window.__sfWorkerLineWitness.mark(), null, { timeout: 1000 });
        break;
      } catch (error) {
        if (error.name !== 'TimeoutError') throw error;
      }
    }
  }
  if (!mark) {
    report.ordinary.lineUnavailable = await inTime(page.evaluate(() => window.__sfWorkerLineWitness.diagnostic()), 2000);
    await writeReport();
  }
  assert.ok(mark, `No exact displayed ready Line target in ordinary worker ${adventure ? 'Adventure' : 'Round 1'}`);
  report.ordinary.line = { mark };
  await writeReport();
  await inTime(page.keyboard.press('f'), 3500);
  const latched = await page.waitForFunction(() => window.__sfWorkerLineWitness.latched(), null, { timeout: 8000 });
  report.ordinary.line.latched = latched;
  const attachment = latched.receipt.lineFrame.attachment;
  const screenshot = reportPath.replace(/\.json$/, '-line-latched.png');
  await page.screenshot({ path: screenshot, timeout: 8000 });
  report.ordinary.line.screenshot = screenshot;
  report.ordinary.line.afterScreenshot = await inTime(page.evaluate(({ receipt, attachment }) => {
    const witness = window.__sfWorkerLineWitness;
    const after = witness.read();
    return witness.sameFlight(after, receipt) && witness.sameAttachment(after.lineFrame.attachment, attachment) ? after : null;
  }, { receipt: latched.receipt, attachment }), 3500);
  assert.ok(report.ordinary.line.afterScreenshot, 'Worker did not keep drawing the same attachment through the screenshot');
  await writeReport();
  await inTime(page.keyboard.press('f'), 3500);
  report.ordinary.line.released = await page.waitForFunction(target => window.__sfWorkerLineWitness.released(target),
    attachment, { timeout: 8000 });
  try {
    report.ordinary.line.released.cut = await page.waitForFunction(target => window.__sfWorkerLineWitness.cut(target),
      attachment, { timeout: 4500 });
  } finally {
    const events = await inTime(page.evaluate(() => {
      const { breaks, throws } = window.__sfWorkerLineWitness;
      return { breaks, throws };
    }), 2500).catch(() => ({ breaks: [], throws: [] }));
    report.ordinary.line.breaks = events.breaks;
    report.ordinary.line.throw = events.throws.find(event =>
      event.payloadId === attachment.targetId && event.payloadGeneration === attachment.targetGeneration) ?? null;
  }
  console.log(`Ordinary worker ${adventure ? 'Adventure' : 'Swarm'} submitted the marked target life and removed its rope after a second F tap`);
}
