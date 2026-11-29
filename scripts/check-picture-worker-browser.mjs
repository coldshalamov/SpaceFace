#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { requireGameLock } from './lib/gameLockOwnership.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import gameServer from './lib/gameServer.cjs';

requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/check-picture-worker-browser.mjs');
const sharedPackets = process.argv.includes('--shared-packets');
const hardware = process.argv.includes('--hardware');
const swarmRoster = process.argv.includes('--swarm-roster');
const nativePackets = sharedPackets || swarmRoster || process.argv.includes('--native-packets');
const packetLine = process.argv.includes('--packet-line');
const fireRoster = process.argv.includes('--roster-fire');
const autonomousAim = process.argv.includes('--autonomous-aim');
const watchContinuity = process.argv.includes('--roster-continuity');
const watchArrival = process.argv.find(arg => arg.startsWith('--roster-arrival='))?.slice('--roster-arrival='.length)
  ?? (process.argv.includes('--roster-arrival') ? 'ship' : null);
assert.ok(!packetLine || nativePackets, '--packet-line needs --native-packets or --shared-packets');
assert.ok(!swarmRoster || !packetLine, 'Swarm roster and Adventure latch are separate fixtures');
assert.ok(!fireRoster || swarmRoster, '--roster-fire needs --swarm-roster');
assert.ok(!autonomousAim || fireRoster, '--autonomous-aim needs --roster-fire');
assert.ok(!(watchArrival || watchContinuity) || (swarmRoster && !fireRoster && !(watchArrival && watchContinuity)),
  'Arrival and continuity checks each use the Swarm roster fixture');
assert.ok(!watchArrival || ['ship', 'asteroid'].includes(watchArrival), 'Use --roster-arrival=ship or =asteroid');
const rosterArtifact = fireRoster ? '-fire' : watchArrival ? `-arrival-${watchArrival}` : watchContinuity ? '-continuity' : '';
const nativeArtifact = `${sharedPackets ? 'native-shared' : 'native-packet'}${swarmRoster ? '-swarm-roster' : packetLine ? '-line' : ''}${rosterArtifact}${autonomousAim ? '-autonomous' : ''}${hardware ? '-hardware' : ''}`;
const root = resolve('.');
const output = resolve(process.argv.find(arg => arg.startsWith('--output='))?.slice('--output='.length)
  || '.devshots/picture-worker-browser');
const html = await readFile(resolve(root, 'index.html'), 'utf8');
const importMap = html.match(/<script\s+type="importmap"[^>]*>[\s\S]*?<\/script>/)?.[0];
assert.ok(importMap, 'source import map');
const document = '<!doctype html>' + importMap + '<style>body{margin:0}canvas{display:block}</style>'
  + (nativePackets ? '' : '<canvas id="window" width="128" height="96"></canvas>')
  + '<canvas id="worker" width="128" height="96"></canvas>';
const server = gameServer.createGameServer({ root, devDiagnostics: false });
let browser;
const requests = new Map();
try {
  await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
  const { chromium } = await loadPlaywright({ disposableScratch: true });
  browser = await chromium.launch({ headless: true, channel: 'chromium',
    timeout: 12_000,
    args: hardware ? ['--use-gl=angle', '--use-angle=d3d11', '--mute-audio']
      : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] });
  const page = await browser.newPage({ viewport: { width: 128, height: watchContinuity ? 97 : nativePackets ? 96 : 192 }, deviceScaleFactor: 1 });
  page.on('console', message => { if (message.type() === 'error') console.error('[browser]', message.text()); });
  page.on('pageerror', error => console.error('[browser]', error.message));
  page.context().on('response', response => {
    const url = new URL(response.url());
    requests.set(url.pathname + url.search, response.status());
  });
  page.on('worker', worker => console.log('[picture worker] started', new URL(worker.url()).pathname));
  await page.route('**/__picture-fixture', route => route.fulfill({ contentType: 'text/html', body: document,
    ...(sharedPackets ? { headers: { 'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp' } } : {}),
  }));
  await page.goto(`http://127.0.0.1:${server.address().port}/__picture-fixture`, { timeout: 10_000 });
  const preparedAt = performance.now();
  await page.evaluate(async ({ nativePackets, sharedPackets, packetLine, swarmRoster }) => {
    const placeholder = document.querySelector('#worker');
    const quality = { contextAttributes: { alpha: false, antialias: false, preserveDrawingBuffer: true },
      graph: { ao: true, bloom: true, renderScale: 1, aoScale: 1 } };
    const viewport = { width: 128, height: 96, pixelRatio: 1 };
    const identity = { generation: 1, sceneRevision: 1 };
    if (nativePackets) {
      const { prepareLiveBrowserPicture } = await import('/test/fixtures/live-browser-picture.js');
      window.livePicture = await prepareLiveBrowserPicture({ canvas: placeholder, quality, viewport, identity,
        shared: sharedPackets, packetLine, swarmRoster });
      return;
    }
    const { prepareThreePicture } = await import('/src/render/worker/threePicturePipeline.js');
    const { preparePictureWorkerCandidate } = await import('/src/render/pictureWorkerCandidate.js');
    const windowSurface = document.querySelector('#window');
    // Keep the previous canvas-depth behavior for the matched color control.
    const getWindowContext = windowSurface.getContext.bind(windowSurface);
    windowSurface.getContext = (type, attributes) => getWindowContext(type, { ...attributes, depth: true });
    const recipe = { module: '/test/fixtures/picture-worker-recipe.js', data: {} };
    const windowOwner = await prepareThreePicture({ identity, recipe: { ...recipe, data: { windowLoader: true } }, quality, viewport,
      surface: windowSurface, signal: new AbortController().signal,
      invalidate: reason => { throw new Error(reason); } }, path => import(path));
    if (getWindowContext('webgl2')?.getContextAttributes()?.depth !== true) throw new Error('Control canvas did not allocate depth');
    let decline;
    const workerOwner = await preparePictureWorkerCandidate({ ...identity, recipe, quality, viewport,
      canvas: placeholder, timeoutMs: 30_000, onDeclined: reason => { decline = reason; } });
    if (!windowOwner || !workerOwner || workerOwner.readyCanvas) throw new Error(decline || 'Invalid prepared state');
    window.drawFixturePicture = async ({ sequence, x, beam }) => {
      if (!windowOwner.submit({ x, beam }, sequence)) throw new Error(`Window draw declined at ${sequence}`);
      const receipt = await workerOwner.draw(sequence, { x, beam });
      if (!receipt || receipt.sequence !== sequence || !workerOwner.readyCanvas) throw new Error(decline || 'Worker draw declined');
      if (placeholder.isConnected) placeholder.replaceWith(workerOwner.readyCanvas);
      // A draw receipt can arrive before the transferred surface reaches the document compositor.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    };
  }, { nativePackets, sharedPackets, packetLine, swarmRoster });
  console.log('[picture worker] compared-host preparation ms', Math.round(performance.now() - preparedAt));
  if (nativePackets) await checkNativePicture(page);
  else await checkScriptedPictures(page);
} catch (error) {
  console.error('[picture worker] recent responses', [...requests].slice(-12));
  throw error;
} finally {
  try { await browser?.close(); }
  finally {
    server.closeAllConnections();
    await new Promise(ok => server.close(ok));
  }
}

async function checkNativePicture(page) {
  async function captureUncovered(refresh = false) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const cover = page.locator('#sf-world-hold, #sf-focus-pause');
    if (refresh && await cover.count() > 0) {
      await page.evaluate(() => window.livePicture.refresh());
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    }
    assert.equal(await cover.count(), 0, 'worker picture is uncovered before capture');
    const picture = await page.screenshot({ timeout: 8000 });
    assert.equal(await cover.count(), 0, 'worker picture is uncovered after capture');
    return picture;
  }
  try {
    if (watchContinuity) {
      await checkRosterCompositor(page);
      return;
    }
    if (watchArrival) {
      const result = await page.evaluate(kind => window.livePicture.watchRoster(kind), watchArrival);
      const initial = await page.evaluate(() => ({ first: window.livePicture.first, before: window.livePicture.before,
        transport: window.livePicture.transport }));
      assert.equal(result.arrival.coverageTick, result.drawn.coverageTick);
      assert.ok(result.arrival.birthTick > initial.first.coverageTick);
      await mkdir(output, { recursive: true });
      const reportFile = resolve(output, `${nativeArtifact}.json`);
      const evidence = { ...initial, ...result, displayed: false };
      await writeFile(reportFile, JSON.stringify(evidence, null, 2));
      const displayed = await captureUncovered();
      await writeFile(resolve(output, `${nativeArtifact}.png`), displayed);
      await writeFile(reportFile, JSON.stringify({ ...evidence, displayed: true }, null, 2));
      console.log(`[picture worker] native ${initial.transport} prepared arrival drew at ${result.drawn.coverageTick}`);
      return;
    }
    if (fireRoster) {
      const fire = await page.evaluate(autonomous => window.livePicture.fire({ autonomous }), autonomousAim);
      assert.equal(fire.shot.coverageTick, fire.drawn.coverageTick);
      const initial = await page.evaluate(() => ({ first: window.livePicture.first, before: window.livePicture.before,
        transport: window.livePicture.transport, environment: window.livePicture.environment, sky: window.livePicture.sky }));
      assert.equal(fire.shot.ownerId, initial.first.playerId);
      assert.equal(initial.before.plates, 15);
      if (autonomousAim) assert.ok(fire.aim.presentationSequence > fire.autonomousStart.presentationSequence);
      const displayed = await captureUncovered();
      await mkdir(output, { recursive: true });
      await Promise.all([
        writeFile(resolve(output, `${nativeArtifact}-firing.png`), displayed),
        writeFile(resolve(output, `${nativeArtifact}-report.json`), JSON.stringify({ ...initial, fire }, null, 2)),
      ]);
      console.log(`[picture worker] native ${initial.transport} player projectile color submission confirmed`);
      return;
    }
    const before = await captureUncovered(true);
    const movement = await page.evaluate(() => window.livePicture.thrust());
    // Read the same transferred canvas after its accepted second submission reaches the compositor.
    const after = await captureUncovered();
    const [beforePixels, afterPixels] = await Promise.all([before, after].map(frame => sharp(frame).raw().toBuffer()));
    assert.notEqual(Buffer.compare(beforePixels, afterPixels), 0, 'native thrust changed the displayed authored picture');
    await mkdir(output, { recursive: true });
    await Promise.all([
      writeFile(resolve(output, `${nativeArtifact}-before.png`), before),
      writeFile(resolve(output, `${nativeArtifact}-after.png`), after),
    ]);
    let latch;
    if (packetLine) {
      latch = await page.evaluate(() => window.livePicture.latch());
      assert.equal(latch.line.worldEpoch, latch.drawn.epoch);
      assert.ok(latch.drawn.coverageTick >= latch.sample.header.coverageTick);
      const attached = await captureUncovered();
      const attachedPixels = await sharp(attached).raw().toBuffer();
      assert.notEqual(Buffer.compare(afterPixels, attachedPixels), 0, 'F latch changed the displayed picture');
      await writeFile(resolve(output, `${nativeArtifact}-latched.png`), attached);
    }
    const detached = await page.evaluate(() => window.livePicture.detach());
    const initial = await page.evaluate(() => ({ first: window.livePicture.first, before: window.livePicture.before,
      transport: window.livePicture.transport, target: window.livePicture.packetLineTarget }));
    assert.equal(initial.before.selector.id, movement.sample.selector.id);
    assert.equal(initial.before.selector.occupantGeneration, movement.sample.selector.occupantGeneration);
    if (swarmRoster) {
      assert.equal(initial.before.plates, 15);
      assert.ok(initial.before.roster > initial.before.plates, 'the committed room also owns its player and live actors');
      assert.equal(movement.sample.plates, 15);
    }
    if (latch) {
      assert.equal(latch.line.targetId, initial.target.id);
      assert.equal(latch.line.targetGeneration, initial.target.occupantGeneration);
    }
    assert.equal(detached.after.header.epoch, detached.autonomous.epoch);
    await writeFile(resolve(output, `${nativeArtifact}-report.json`), JSON.stringify({ ...initial, movement, latch, detached }, null, 2));
    console.log(`[picture worker] native ${initial.transport} thrust, authored motion, ${latch ? 'F latch, ' : ''}and source retirement confirmed`);
  } finally {
    await page.evaluate(() => window.livePicture.close());
  }
}

async function checkRosterCompositor(page) {
  // Receive frames Chromium already composited. Requesting a new surface copy after the
  // last draw can block in software GL while the independent reserve is still preparing.
  const cdp = await page.context().newCDPSession(page);
  const cover = page.locator('#sf-world-hold, #sf-focus-pause');
  let latest;
  let waiter;
  async function checkMarker(job, frame) {
    const image = Buffer.from(frame.data, 'base64');
    const pixel = await sharp(image).extract({ left: 0, top: 96, width: 1, height: 1 }).raw().toBuffer();
    if (waiter === job && job.color.every((channel, index) => channel === pixel[index])) {
      job.resolve({ wallMs: frame.wallMs, image });
    }
  }
  function considerFrame() {
    const job = waiter;
    const frame = latest;
    if (!job || job.busy || !frame || frame.wallMs < job.afterMs || frame === job.last) return;
    job.busy = true;
    job.last = frame;
    void checkMarker(job, frame).catch(job.reject).finally(() => {
      job.busy = false;
      if (waiter === job && latest !== frame) considerFrame();
    });
  }
  function onFrame(frame) {
    void cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => {});
    const wallMs = frame.metadata.timestamp * 1000;
    if (!Number.isFinite(wallMs)) return;
    latest = { wallMs, data: frame.data };
    considerFrame();
  }
  async function readUncovered(afterMs, color) {
    const stamp = await page.evaluate(async color => {
      await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
      if (document.querySelector('#sf-world-hold, #sf-focus-pause')) return false;
      let marker = document.querySelector('#compositor-capture-marker');
      if (!marker) {
        marker = document.createElement('div');
        marker.id = 'compositor-capture-marker';
        Object.assign(marker.style, { position: 'fixed', left: '0', top: '96px', width: '128px', height: '1px' });
        document.body.append(marker);
      }
      // This strip sits below the game canvas and tags the same compositor frame that
      // reflects removal of the loading cover. The saved image omits the strip.
      marker.style.background = `rgb(${color.join(',')})`;
      return true;
    }, color);
    assert.ok(stamp, 'worker picture is uncovered before tagging compositor output');
    let timer;
    let frame;
    try {
      frame = await new Promise((resolve, reject) => {
        waiter = { afterMs, color, resolve, reject };
        timer = setTimeout(() => reject(new Error(`No compositor frame after worker submission at ${afterMs}`)), 8000);
        considerFrame();
      });
    } finally {
      clearTimeout(timer);
      waiter = null;
    }
    assert.equal(await cover.count(), 0, 'worker picture is uncovered after reading compositor output');
    return { wallMs: frame.wallMs, image: await sharp(frame.image).extract({ left: 0, top: 0, width: 128, height: 96 }).png().toBuffer() };
  }
  cdp.on('Page.screencastFrame', onFrame);
  try {
    await cdp.send('Page.startScreencast', { format: 'png', maxWidth: 128, maxHeight: 97, everyNthFrame: 1 });
    const openingDraw = await page.evaluate(() => window.livePicture.refresh());
    const opening = await readUncovered(openingDraw.submittedAtMs, [24, 78, 214]);
    const result = await page.evaluate(() => window.livePicture.watchRoster(null));
    const initial = await page.evaluate(() => ({ first: window.livePicture.first, before: window.livePicture.before,
      transport: window.livePicture.transport, environment: window.livePicture.environment, sky: window.livePicture.sky }));
    assert.ok(result.drawn.coverageTick >= initial.first.coverageTick + 450);
    assert.ok(result.stockDraws.some(row => row.kind === 'ship'));
    assert.ok(['verified-f32', 'radiance-hdr'].includes(initial.environment?.source));
    if (hardware) assert.match(initial.environment.renderer, /Direct3D11|D3D11/i);
    await mkdir(output, { recursive: true });
    const reportFile = resolve(output, `${nativeArtifact}.json`);
    const evidence = { ...initial, ...result, openingDraw, displayed: false };
    await writeFile(reportFile, JSON.stringify(evidence, null, 2));
    const displayed = await readUncovered(result.drawn.submittedAtMs, [178, 24, 93]);
    const [before, after] = await Promise.all([opening.image, displayed.image].map(frame => sharp(frame).raw().toBuffer()));
    assert.notEqual(Buffer.compare(before, after), 0, 'the uncovered authored canvas changed across the flight');
    await Promise.all([
      writeFile(resolve(output, `${nativeArtifact}-before.png`), opening.image),
      writeFile(resolve(output, `${nativeArtifact}.png`), displayed.image),
      writeFile(reportFile, JSON.stringify({ ...evidence, displayed: true,
        compositor: { openingWallMs: opening.wallMs, finalWallMs: displayed.wallMs } }, null, 2)),
    ]);
    console.log(`[picture worker] native ${initial.transport} continuous roster drew at ${result.drawn.coverageTick}`);
  } finally {
    cdp.off('Page.screencastFrame', onFrame);
    await cdp.detach().catch(() => {});
  }
}

async function checkScriptedPictures(page) {
  async function compareFrame(sequence, x, beam = null) {
    await page.evaluate(frame => window.drawFixturePicture(frame), { sequence, x, beam });
    const composite = await page.screenshot({ timeout: 8_000 });
    const windowFrame = await sharp(composite).extract({ left: 0, top: 0, width: 128, height: 96 }).png().toBuffer();
    const workerFrame = await sharp(composite).extract({ left: 0, top: 96, width: 128, height: 96 }).png().toBuffer();
    const a = await sharp(windowFrame).raw().toBuffer();
    const b = await sharp(workerFrame).raw().toBuffer();
    if (Buffer.compare(a, b) !== 0) {
      await mkdir(output, { recursive: true });
      await writeFile(resolve(output, `mismatch-${sequence}.png`), composite);
      assert.fail(`Window and worker displayed different pixels at sequence ${sequence}`);
    }
    return { workerFrame, pixels: b };
  }
  const first = await compareFrame(1, -1.4);
  const second = await compareFrame(2, 1.4);
  assert.notEqual(Buffer.compare(first.pixels, second.pixels), 0, 'the transferred surface shows the authored actor move');
  const target = { x: 155, z: -100 };
  await compareFrame(3, 1.4, target);
  const armed = await compareFrame(10, 1.4, target);
  assert.notEqual(Buffer.compare(second.pixels, armed.pixels), 0, 'the armed beam reaches the picture');
  await compareFrame(11, 1.4);
  const cooled = await compareFrame(28, 1.4);
  assert.equal(Buffer.compare(second.pixels, cooled.pixels), 0, 'the released beam leaves the visible scene');
  await mkdir(output, { recursive: true });
  await writeFile(resolve(output, 'worker-frame.png'), second.workerFrame);
  await writeFile(resolve(output, 'worker-beam-frame.png'), armed.workerFrame);
  console.log('[picture worker] matching Foundry, authored actor motion, and beam start/release pictures');
}
