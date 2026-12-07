#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { requireGameLock } from './lib/gameLockOwnership.mjs';
import { startBenchServer } from './lib/benchServer.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { consumePageConditionValue, installCspSafePlaywrightPolling } from './lib/playwrightCspPolling.mjs';
import { bootToMenu, waitBootOverlayGone, waitUntilFlight } from './player-truth/routes.mjs';
import { createGameState } from '../src/core/gameState.js';
import { applyQualityPreset } from '../src/core/videoSettingsDefaults.js';

requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/check-live-combat-picture-source.mjs');
const transport = process.argv.includes('--transfer') ? 'transfer' : 'shared';
const software = process.argv.includes('--software');
const firstPicture = process.argv.includes('--first-picture');
const high = process.argv.includes('--high');
const label = process.argv.find(arg => arg.startsWith('--label='))?.slice(8);
const sourceOverlay = process.argv.find(arg => arg.startsWith('--source-overlay='))?.slice('--source-overlay='.length);
if (label !== undefined && !/^[a-z0-9-]+$/.test(label)) throw new Error('Invalid picture source label');
const directory = '.devshots/picture-source-live';
const reportPath = `${directory}/${transport}${software ? '-software' : ''}${label ? `-${label}` : ''}.json`;
const report = { transport, requestedBackend: software ? 'SwiftShader' : 'D3D11',
  route: 'title-to-swarm', high, sourceOverlay,
  viewport: { width: 1024, height: 576 }, firstPicture, status: 'running', stage: 'browser',
  errors: [], opening: [] };
const { chromium } = await loadPlaywright({ disposableScratch: true });
let server;
let browser;
let page;
let openingWrites = Promise.resolve();
let routeFailure;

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
  await inTime(page.evaluate(() => {
    const { state, bus } = window.SF;
    let previousKey;
    bus.on('game:loadingProgress', stage => {
      const render = state.render;
      const phase = render?.loadSession?.picture?.phase;
      const step = render?.loadSession?.census?.cookLedger?.at(-1);
      const key = `${stage?.id}|${phase?.stage}|${phase?.outcome}|${step?.step}|${step?.outcome}`;
      if (key === previousKey) return;
      previousKey = key;
      void window.__sfOpeningSample({ atMs: performance.now(), stage: stage?.id, phase: phase?.stage,
        outcome: phase?.outcome, step: step?.step, stepOutcome: step?.outcome });
    });
  }), 5000);
  await writeReport();
  await page.locator('[data-screen="mainMenu"] [data-action="swarm"]').click({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Launch round 1', exact: true }).click({ timeout: 15_000 });
  await inTime(waitUntilFlight(page, { timeout: 90_000, active: true }), 95_000);

  report.stage = 'picture-source';
  report.contextRecovery = await inTime(page.evaluate(() => {
    const recovery = window.SF.state.render?.contextRecovery;
    return recovery ? { generation: recovery.generation, losses: recovery.losses, pending: recovery.pending } : null;
  }), 5000);
  await openingWrites.catch(() => {});
  await writeReport();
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
    openingStage: window.SF?.state?.render?.loadSession?.census?.cookLedger?.at(-1)?.step,
    startup: document.body?.innerText?.trim().slice(0, 200),
  })), 3000).catch(() => null);
} finally {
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
