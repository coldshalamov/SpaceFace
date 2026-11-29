import assert from 'node:assert/strict';
import test from 'node:test';
import { createPictureWorkerHost, PICTURE_PROGRESS_INTERVAL_MS, PICTURE_PROTOCOL } from '../src/render/worker/pictureWorkerHost.js';
import { prepareThreePicture } from '../src/render/worker/threePicturePipeline.js';
import { preparePictureWindowCandidate } from '../src/render/windowPacketPictureCandidate.js';
import { preparePictureWorkerCandidate } from '../src/render/pictureWorkerCandidate.js';
import {
  COMBAT_DRAW_PACKET_SCHEMA, COMBAT_DRAW_ROW as ROW, createCombatDrawPacketWriter, createSharedCombatDrawPacket,
} from '../src/runtime/combatDrawPacket.js';
import { representativeCombatActorRecipe, REPRESENTATIVE_COMBAT_SCOPE } from '../src/runtime/representativeCombatActors.js';

const identity = { protocol: PICTURE_PROTOCOL, generation: 2, sceneRevision: 3 };
const retire = { ...identity, type: 'retire-picture', sequence: 7 };

test('native candidate renews its source without reviving old receipts or retiring its surface', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sent = [];
  const losses = [];
  const worker = new EventTarget();
  const candidate = { isConnected: true };
  let terminations = 0;
  worker.postMessage = message => sent.push(message);
  worker.terminate = () => { terminations++; };
  const source = token => ({
    token, admissionGeneration: 7, lifecycleGeneration: 4, closed: 0,
    port: { postMessage() {}, close() {} },
    close() { this.closed++; },
  });
  const before = source(11), after = source(12), refused = source(13);
  const receipt = (status, sequence, packetSourceToken, extra = {}) => {
    worker.dispatchEvent(new MessageEvent('message', { data: {
      ...identity, type: 'picture-receipt', status, sequence, packetSourceToken, ...extra,
    } }));
  };
  const submit = (sequence, token, status = 'submitted') => receipt(status, sequence, token, {
    packetReceipt: { admissionGeneration: 7, lifecycleGeneration: 4, epoch: 9, sequence: 90,
      submittedAtMs: performance.timeOrigin + performance.now(), presentationSequence: sequence },
  });
  const preparing = preparePictureWorkerCandidate({
    ...identity, canvas: {}, packetSource: before, onSourceLost: reason => losses.push(reason),
    createEndpoint: () => ({ worker, candidate, surface: candidate, canRenewSource: true }),
  });
  receipt('prepared', null, 11);
  const host = await preparing;
  try {
    const first = host.draw(1, { timeScale: 0 });
    submit(1, 11);
    assert.equal((await first).status, 'submitted');
    assert.equal(host.readyCanvas, candidate);
    const flight = host.startFlight();
    submit(2, 11);
    assert.equal((await flight).status, 'submitted');
    submit(6, 11, 'flight-progress');
    receipt('source-lost', null, 11, { reason: 'packet-source-retired' });
    receipt('source-lost', null, 11, { reason: 'packet-source-retired' });
    assert.deepEqual(losses, ['packet-source-retired']);
    assert.equal(host.readyCanvas, null);
    assert.equal(host.aimedPicture, null);
    assert.equal(before.closed, 1);

    const renewal = host.renewSource(after);
    const directive = sent.at(-1);
    assert.equal(directive.type, 'renew-picture-source');
    assert.equal(directive.packetPort, after.port);
    assert.equal(directive.packetSourceToken, 12);
    assert.equal(await host.draw(7), null, 'still held until the source token has a ready receipt');
    receipt('source-ready', null, 11, { sourceSequence: 100 });
    receipt('source-ready', null, 12, { sourceSequence: 8 });
    assert.equal(await renewal, 8);
    assert.equal(await host.draw(8), null);
    const fresh = host.draw(9, { timeScale: 0 });
    submit(9, 11);
    assert.equal(host.readyCanvas, null, 'old source cannot complete a new draw');
    submit(9, 12);
    assert.equal((await fresh).status, 'submitted');
    assert.equal(host.readyCanvas, candidate);
    assert.equal(terminations, 0);

    const restarted = host.startFlight();
    submit(10, 12);
    assert.equal((await restarted).status, 'submitted');
    t.mock.timers.tick(PICTURE_PROGRESS_INTERVAL_MS * 8);
    assert.deepEqual(losses, ['packet-source-retired', 'picture-flight-stalled']);
    assert.equal(sent.at(-1).type, 'set-picture-flight-time-scale');
    assert.equal(sent.at(-1).suspendPresentation, true);
    assert.equal(terminations, 0);

    const rejected = host.renewSource(refused);
    receipt('declined', null, 13, { reason: 'source-mismatch' });
    assert.equal(await rejected, null);
    assert.equal(after.closed, 1);
    assert.equal(refused.closed, 1);
    assert.equal(terminations, 0, 'source refusal leaves retirement to the route');
  } finally {
    host.close();
  }
  assert.equal(terminations, 1);
  assert.equal(before.closed, 1);
  assert.equal(after.closed, 1);
  assert.equal(refused.closed, 1);
});

test('retirement waits for the opted-in context loss even after preparation declined', async () => {
  const receipts = [];
  let lossRequests = 0;
  const surface = new EventTarget();
  surface.getContext = () => ({
    isContextLost: () => false,
    getExtension: name => name === 'WEBGL_lose_context'
      ? { loseContext: () => { lossRequests++; } }
      : null,
  });
  const receive = createPictureWorkerHost({
    prepare: options => prepareThreePicture(options, async () => ({ preparePictureScene() {} })),
    post: message => receipts.push(message),
  });
  await receive({
    ...identity,
    type: 'prepare-picture',
    surface,
    recipe: { data: { releaseGpuOnRetire: true } },
    quality: { graph: {}, contextAttributes: {} },
    viewport: { width: 1, height: 1, pixelRatio: 1 },
  });
  assert.equal(receipts[0].status, 'declined');
  assert.equal(lossRequests, 1);
  const retirement = receive(retire);
  await Promise.resolve();
  assert.equal(receipts.length, 1);
  surface.dispatchEvent(new Event('webglcontextlost'));
  await retirement;
  assert.deepEqual(receipts[1], { ...retire, type: 'picture-receipt', status: 'retired', contextReleased: true });
  assert.equal(lossRequests, 1);
});

test('retirement frees the worker without claiming a graphics context release that timed out', async () => {
  const receipts = [];
  const surface = new EventTarget();
  surface.getContext = () => ({
    isContextLost: () => false,
    getExtension: name => name === 'WEBGL_lose_context' ? { loseContext() {} } : null,
  });
  const receive = createPictureWorkerHost({
    prepare: options => prepareThreePicture(options, async () => ({ preparePictureScene() {} })),
    post: message => receipts.push(message),
  });
  await receive({ ...identity, type: 'prepare-picture', surface, recipe: { data: { releaseGpuOnRetire: true } },
    quality: { graph: {}, contextAttributes: {} }, viewport: { width: 1, height: 1, pixelRatio: 1 } });
  await receive(retire);
  assert.deepEqual(receipts[1], { ...retire, type: 'picture-receipt', status: 'retired', contextReleased: false });
});

test('retirement aborts pending preparation and disposes a late pipeline', async () => {
  const receipts = [];
  let resolvePreparation;
  let aborted = false;
  let disposals = 0;
  const receive = createPictureWorkerHost({
    prepare: ({ signal }) => {
      signal.addEventListener('abort', () => { aborted = true; });
      return new Promise(resolve => { resolvePreparation = resolve; });
    },
    post: message => receipts.push(message),
  });
  const preparing = receive({ ...identity, type: 'prepare-picture' });
  receive({ ...retire, sceneRevision: 99 });
  assert.equal(aborted, false);
  await receive(retire);
  assert.equal(aborted, true);
  assert.equal(receipts[0].status, 'retired');
  resolvePreparation({ dispose() { disposals++; } });
  await preparing;
  assert.equal(disposals, 1);
  assert.equal(receipts[1].reason, 'superseded');
});

test('window candidate keeps the HTML surface local and snapshots control metadata', async () => {
  const surface = new EventTarget();
  const canvas = { cloneNode() { return surface; } };
  surface.transferControlToOffscreen = () => assert.fail('window surface must never transfer');
  const recipe = { data: { quality: 'high' } };
  const submitted = [];
  const preparing = preparePictureWindowCandidate({
    canvas, generation: 1, sceneRevision: 1, recipe,
  }, {
    prepare: ({ surface: actual, recipe }) => {
      assert.equal(actual, surface);
      assert.equal(recipe.data.quality, 'high');
      return {
        submit(snapshot) { submitted.push(snapshot); return true; },
        dispose() {},
      };
    },
  });
  recipe.data.quality = 'low';
  const candidate = await preparing;
  assert.equal(candidate.readyCanvas, null);
  assert.equal(candidate.serviceFrame, undefined, 'baseline keeps the shared host scheduler');
  const snapshot = { sequence: 1 };
  const drawing = candidate.draw(1, snapshot);
  snapshot.sequence = 2;
  assert.equal((await drawing).status, 'submitted');
  assert.equal(candidate.readyCanvas, surface);
  assert.deepEqual(submitted, [{ sequence: 1 }]);
  candidate.close();
  assert.equal(candidate.readyCanvas, null);
});

test('opt-in window frames apply current controls, publish one receipt and fence suspension and retirement', async () => {
  const canvas = { cloneNode: () => ({ isConnected: true }) };
  const admissionGeneration = 7;
  const lifecycleGeneration = 4;
  const epoch = 9;
  const cameraFrame = {
    eyeX: 0, eyeY: 20, eyeZ: 2, quatX: 0, quatY: 0, quatZ: 0, quatW: 1,
    frameOriginX: 0, frameOriginZ: 0, displayFov: 50, displayNear: 1, displayFar: 100, aspect: 1,
    playerGeneration: 1, playerBirthTick: 0,
  };
  const cameraControls = { zoom: 235, fov: 50, fieldBuild: { active: false, panX: 0, panZ: 0, zoomMult: 1 } };
  const draws = [];
  const receipts = [];
  const sourceLost = Promise.withResolvers();
  let disposed = false;
  const port = { postMessage() {}, close() {} };
  const descriptor = createSharedCombatDrawPacket();
  const writer = createCombatDrawPacketWriter(descriptor);
  function publish(coverageTick) {
    assert.ok(writer.write({
      admissionGeneration, lifecycleGeneration, epoch, schema: COMBAT_DRAW_PACKET_SCHEMA,
      contentVersion: 1, scope: REPRESENTATIVE_COMBAT_SCOPE, coverageTick,
      gameplayCommit: coverageTick, physicsCommit: coverageTick, playerId: 1,
      timeOrigin: performance.timeOrigin, monotonicMs: performance.now(),
      simTime: coverageTick / 60, resolvedInputSequence: 1, outcomeSequence: 0,
    }, ({ rows }) => {
      rows[ROW.ID] = 1;
      rows[ROW.BIRTH_GENERATION] = 1;
      rows[ROW.VISUAL_KEY] = 1_000_000_000;
      rows[ROW.RADIUS] = representativeCombatActorRecipe(rows[ROW.VISUAL_KEY]).radius;
      return { rowCount: 1 };
    }));
  }
  let owner;
  owner = await preparePictureWindowCandidate({
    canvas, generation: 1, sceneRevision: 1, driveFlightFromWindowFrame: true,
    packetSource: { port, token: 11, admissionGeneration, lifecycleGeneration },
    onSourceLost: sourceLost.resolve,
    onSubmitted(receipt) {
      receipts.push(receipt);
      assert.equal(owner.serviceFrame(), false, 'receipt observers cannot reenter the host');
    },
  }, {
    prepare: () => ({
      isUsable: () => !disposed,
      submit(snapshot, _sequence, controls) {
        draws.push({ tick: snapshot.observation.coverageTick, zoom: controls?.zoom });
        return true;
      },
      readSubmittedCameraFrame: () => cameraFrame,
      dispose() { disposed = true; },
    }),
  });
  const sendSource = (endpoint, token, status) => endpoint.onmessage({ data: {
    kind: 'combatPictureSource', token, admissionGeneration, lifecycleGeneration, epoch, transport: 'shared', status,
  } });
  try {
    sendSource(port, 11, 'attached');
    port.onmessage({ data: { kind: 'combatDrawShared', admissionGeneration, epoch, descriptor } });
    publish(1);
    const staged = owner.draw(1, { timeScale: 0 });
    assert.equal(owner.serviceFrame(), false, 'manual staging remains asynchronous');
    assert.deepEqual(draws, []);
    assert.equal((await staged).status, 'submitted');
    const flight = owner.startFlight();
    assert.equal(owner.setCameraControls(cameraControls, 1), true);
    publish(2);
    assert.equal(owner.serviceFrame(), true);
    assert.deepEqual(draws, [{ tick: 1, zoom: undefined }, { tick: 2, zoom: 235 }]);
    assert.equal(owner.aimedPicture, receipts.at(-1));
    assert.equal(receipts.at(-1).coverageTick, 2);
    assert.equal((await flight).status, 'submitted');

    assert.equal(owner.setFlightTimeScale(0, true), true);
    publish(3);
    assert.equal(owner.serviceFrame(), false);
    assert.equal(draws.length, 2);
    assert.equal(owner.setFlightTimeScale(0), true);
    assert.equal(owner.setCameraControls({ ...cameraControls, zoom: 250 }, 2), true);
    assert.equal(owner.serviceFrame(), true);
    assert.deepEqual(draws.at(-1), { tick: 3, zoom: 250 });
    assert.equal(receipts.at(-1).coverageTick, 3, 'new paused camera receipt is visible before the next task');
    assert.equal(owner.serviceFrame(), true, 'the next host callback can skip an unchanged paused picture');
    assert.equal(draws.length, 3);

    sendSource(port, 11, 'retired');
    assert.equal(await sourceLost.promise, 'packet-source-retired');
    assert.equal(owner.serviceFrame(), false);
    assert.equal(disposed, false);
    const replacement = { postMessage() {}, close() {} };
    const base = await owner.renewSource({ port: replacement, token: 12, admissionGeneration, lifecycleGeneration });
    assert.ok(Number.isSafeInteger(base) && base >= receipts.at(-1).presentationSequence);
    assert.equal(typeof replacement.onmessage, 'function', 'the local host binds the original replacement endpoint');
    sendSource(replacement, 12, 'attached');
    replacement.onmessage({ data: { kind: 'combatDrawShared', admissionGeneration, epoch, descriptor } });
    publish(4);
    assert.equal((await owner.draw(base + 1, { timeScale: 0 })).status, 'submitted');
    assert.deepEqual(draws.at(-1), { tick: 4, zoom: 250 });
  } finally {
    owner.close();
  }
  assert.equal(owner.serviceFrame(), false);
  assert.equal(disposed, true);
  assert.equal(port.onmessage, null);
});

test('aborting a window candidate retires its exact packet endpoint and waits for context release', async () => {
  const surface = new EventTarget();
  const canvas = { cloneNode: () => surface };
  const { port1, port2 } = new MessageChannel();
  const abort = new AbortController();
  const began = Promise.withResolvers();
  const completed = Promise.withResolvers();
  const contextRelease = Promise.withResolvers();
  const disposing = Promise.withResolvers();
  let retiring;
  let sourceCloses = 0;
  const candidate = preparePictureWindowCandidate({
    canvas, generation: 1, sceneRevision: 1, recipe: { data: { releaseGpuOnRetire: true } },
    signal: abort.signal,
    packetSource: { port: port1, admissionGeneration: 1, lifecycleGeneration: 0, close() { sourceCloses++; } },
    onRetiring: completion => { retiring = completion; },
  }, {
    prepare: ({ signal, observeContextRelease }) => {
      signal.addEventListener('abort', () => observeContextRelease(contextRelease.promise), { once: true });
      began.resolve(signal);
      return completed.promise;
    },
  });
  try {
    const hostSignal = await began.promise;
    assert.equal(typeof port1.onmessage, 'function', 'shared host binds the original port');
    abort.abort();
    assert.equal(await candidate, null);
    let retired = false;
    retiring.then(() => { retired = true; });
    await Promise.resolve();
    assert.equal(hostSignal.aborted, true);
    assert.equal(port1.onmessage, null);
    assert.equal(sourceCloses, 1);
    assert.equal(retired, false);
    completed.resolve({ dispose: disposing.resolve });
    await disposing.promise;
    contextRelease.resolve(true);
    assert.equal(await retiring, true);
  } finally {
    port1.close();
    port2.close();
  }
});
