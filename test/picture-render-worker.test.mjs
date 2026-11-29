import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { MessageChannel } from 'node:worker_threads';
import * as THREE from 'three';
import { createPictureWorkerHost, PICTURE_PROTOCOL } from '../src/render/worker/pictureWorkerHost.js';
import { createPicturePacketIngress } from '../src/render/worker/picturePacketIngress.js';
import { prepareThreePicture } from '../src/render/worker/threePicturePipeline.js';
import { PICTURE_ASSETS_PENDING } from '../src/render/worker/pictureSubmission.js';
import { preparePictureWorkerCandidate } from '../src/render/pictureWorkerCandidate.js';
import {
  COMBAT_DRAW_PACKET_SCHEMA, COMBAT_DRAW_ATTACHMENT as ATTACHMENT, COMBAT_DRAW_ROW as ROW,
  createCombatDrawPacketWriter, createSharedCombatDrawPacket,
} from '../src/runtime/combatDrawPacket.js';
import { REPRESENTATIVE_COMBAT_SCOPE, representativeCombatActorRecipe } from '../src/runtime/representativeCombatActors.js';

function message(type, fields = {}) {
  return { protocol: PICTURE_PROTOCOL, generation: 1, sceneRevision: 2, type, ...fields };
}

const cameraControls = { zoom: 182, fov: 57, fieldBuild: { active: true, panX: 42, panZ: -12, zoomMult: 2.3 } };

test('the window retains its surface until a complete matching draw and cancels a retired candidate', async () => {
  const signal = new AbortController();
  const surface = {};
  const candidate = { transferControlToOffscreen: () => surface };
  const canvas = { cloneNode: () => candidate, transferControlToOffscreen: () => assert.fail('active surface transferred') };
  const requests = [];
  let terminated = 0;
  const worker = new EventTarget();
  worker.postMessage = (data, transfer) => requests.push({ data, transfer });
  worker.terminate = () => { terminated++; };
  const started = preparePictureWorkerCandidate({ canvas, generation: 1, sceneRevision: 2,
    signal: signal.signal, workerUrl: '/worker.js', startWorker: () => worker });
  const reply = fields => worker.dispatchEvent(new MessageEvent('message', { data: message('picture-receipt', fields) }));
  assert.deepEqual(requests[0].transfer, [surface]);
  reply({ sequence: null, status: 'prepared' });
  const owner = await started;
  assert.equal(owner.readyCanvas, null);

  const draw = owner.draw(3, {});
  reply({ generation: 2, sequence: 3, status: 'submitted' });
  assert.equal(owner.readyCanvas, null);
  reply({ sequence: 3, status: 'submitted' });
  assert.equal((await draw).sequence, 3);
  assert.equal(owner.readyCanvas, candidate);

  const pending = owner.draw(4, {});
  signal.abort();
  assert.equal(await pending, null);
  assert.equal(owner.readyCanvas, null);
  assert.equal(terminated, 1);
});

test('a window handback waits for retirement of the exact worker graphics surface', async () => {
  const requests = [];
  let terminations = 0;
  const worker = new EventTarget();
  worker.postMessage = data => requests.push(data);
  worker.terminate = () => { terminations++; };
  const canvas = { cloneNode: () => ({ transferControlToOffscreen: () => ({}) }) };
  const send = fields => worker.dispatchEvent(new MessageEvent('message', { data: message('picture-receipt', fields) }));
  const pending = preparePictureWorkerCandidate({ canvas, generation: 1, sceneRevision: 2,
    recipe: { data: { releaseGpuOnRetire: true } }, workerUrl: '/worker.js', startWorker: () => worker });
  send({ status: 'prepared', sequence: null });
  const owner = await pending;
  const retired = owner.close();
  assert.equal(owner.close(), retired);
  assert.equal(requests.at(-1).type, 'retire-picture');
  send({ status: 'retired', sceneRevision: 8 });
  assert.equal(terminations, 0);
  send({ status: 'retired', contextReleased: true });
  assert.equal(await retired, true);
  assert.equal(terminations, 1);
});

test('worker declines stale and superseded scene work and only credits a completed snapshot', async () => {
  const receipts = [];
  let finishFirst;
  let disposed = 0;
  let invalidate;
  const receive = createPictureWorkerHost({
    post: receipt => receipts.push(receipt),
    prepare: ({ identity, invalidate: onFailure }) => {
      if (identity.generation === 1) return new Promise(resolve => { finishFirst = resolve; });
      invalidate = onFailure;
      return {
        submit: snapshot => snapshot.complete === true,
        dispose: () => { disposed++; },
      };
    },
  });
  const first = receive(message('prepare-picture'));
  receive(message('draw-picture', { sequence: 1 }));
  await receive(message('prepare-picture', { generation: 2 }));
  finishFirst({ dispose: () => { disposed++; } });
  await first;
  receive(message('draw-picture', { generation: 2, sceneRevision: 7, sequence: 1 }));
  receive(message('draw-picture', { generation: 2, sequence: 1, snapshot: { complete: true } }));
  receive(message('draw-picture', { generation: 2, sequence: 1, snapshot: { complete: true } }));
  invalidate('context-lost');
  assert.deepEqual(receipts.map(({ status, reason }) => [status, reason]), [
    ['declined', 'not-prepared'],
    ['prepared', undefined],
    ['declined', 'superseded'],
    ['declined', 'stale-scene'],
    ['submitted', undefined],
    ['declined', 'stale-snapshot'],
    ['invalidated', 'context-lost'],
  ]);
  assert.equal(disposed, 2);
});

test('packet-backed window candidate keeps its current canvas while the worker waits', async t => {
  const { port1, port2 } = new MessageChannel();
  t.after(() => { port1.close(); port2.close(); });
  const surface = {};
  const candidate = { transferControlToOffscreen: () => surface };
  const canvas = { cloneNode: () => candidate };
  const requests = [];
  const worker = new EventTarget();
  worker.postMessage = (data, transfer) => requests.push({ data, transfer });
  worker.terminate = () => {};
  let sourceCloses = 0;
  let declined = null;
  let owner;
  const started = preparePictureWorkerCandidate({
    canvas, generation: 1, sceneRevision: 2, workerUrl: '/worker.js', startWorker: () => worker,
    packetSource: {
      port: port2, admissionGeneration: 7, lifecycleGeneration: 4, token: 12,
      close() { sourceCloses++; port2.close(); },
    },
    onDeclined: reason => { declined = reason; owner.close(); },
  });
  const reply = fields => worker.dispatchEvent(new MessageEvent('message', { data: message('picture-receipt', fields) }));
  assert.deepEqual(requests[0].transfer, [surface, port2]);
  assert.equal(requests[0].data.packetPort, port2);
  assert.equal(requests[0].data.packetSourceToken, 12);
  reply({ sequence: null, status: 'prepared' });
  owner = await started;
  const waiting = owner.draw(1, { timeScale: 0, x: 100 });
  assert.deepEqual(requests[1].data, message('draw-picture', { sequence: 1, timeScale: 0 }));
  reply({ sequence: 1, status: 'waiting-for-assets' });
  assert.equal(await waiting, null);
  assert.equal(owner.readyCanvas, null);
  assert.equal(await owner.startFlight(), null);
  const drawn = owner.draw(2, {});
  const packetReceipt = { admissionGeneration: 7, lifecycleGeneration: 4, epoch: 9,
    sequence: 3, presentationSequence: 2, submittedAtMs: 123 };
  reply({ sequence: 2, status: 'submitted', packetReceipt });
  assert.deepEqual((await drawn).packetReceipt, packetReceipt);
  assert.equal(owner.readyCanvas, candidate);
  const flight = owner.startFlight({ timeScale: 0.5, coverageTimeoutMs: 400 });
  assert.deepEqual(requests[3].data, message('start-picture-flight', {
    sequence: 3, timeScale: 0.5, coverageTimeoutMs: 400,
  }));
  reply({ sequence: 3, status: 'submitted', packetReceipt: { ...packetReceipt, presentationSequence: 3 } });
  assert.equal((await flight).sequence, 3);
  assert.equal(await owner.draw(4, {}), null);
  assert.equal(owner.setFlightTimeScale(0), true);
  assert.deepEqual(requests[4].data, message('set-picture-flight-time-scale', { timeScale: 0 }));
  assert.equal(owner.setCameraControls(cameraControls, 1), true);
  assert.deepEqual(requests[5].data, message('set-picture-camera', {
    cameraControls, cameraRevision: 1, admissionGeneration: 7, lifecycleGeneration: 4,
  }));
  assert.equal(owner.setFlightTimeScale(1, true), false, 'suspension requires zero simulation time');
  assert.equal(owner.setFlightTimeScale(0, true), true);
  assert.deepEqual(requests[6].data, message('set-picture-flight-time-scale', { timeScale: 0, suspendPresentation: true }));
  assert.equal(owner.setFlightTimeScale(1, false), true);
  assert.deepEqual(requests[7].data, message('set-picture-flight-time-scale', { timeScale: 1 }));
  reply({ sequence: null, status: 'invalidated', reason: 'packet-source-retired' });
  assert.equal(owner.readyCanvas, null);
  assert.equal(owner.setCameraControls(cameraControls, 2), false);
  assert.equal(declined, 'packet-source-retired');
  assert.equal(sourceCloses, 1);
});

test('the visible window revokes stalled autonomous flight and suspends the deadline while hidden or paused', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ownerDocument = new EventTarget();
  ownerDocument.hidden = false;
  const surface = {};
  const canvas = { ownerDocument, cloneNode: () => ({ transferControlToOffscreen: () => surface }) };
  const worker = new EventTarget();
  worker.postMessage = () => {};
  let terminated = 0;
  worker.terminate = () => { terminated++; };
  let sourceCloses = 0;
  const reasons = [];
  const port = { postMessage() {}, close() { sourceCloses++; } };
  const candidate = preparePictureWorkerCandidate({
    canvas, generation: 1, sceneRevision: 2, workerUrl: '/worker.js', startWorker: () => worker,
    packetSource: { port, admissionGeneration: 7, lifecycleGeneration: 4 },
    onDeclined: reason => reasons.push(reason),
  });
  function reply(fields) {
    worker.dispatchEvent(new MessageEvent('message', { data: message('picture-receipt', fields) }));
  }
  function acknowledge(status, sequence, overrides = {}) {
    reply({ status, sequence, packetReceipt: {
      admissionGeneration: 7, lifecycleGeneration: 4, epoch: 9, sequence: 3,
      presentationSequence: sequence, submittedAtMs: performance.timeOrigin + performance.now(), ...overrides,
    } });
  }
  reply({ sequence: null, status: 'prepared' });
  const owner = await candidate;
  const initial = owner.draw(1, {});
  acknowledge('submitted', 1);
  assert.ok(await initial);
  const flight = owner.startFlight();
  acknowledge('submitted', 2);
  assert.ok(await flight);

  t.mock.timers.tick(1500);
  acknowledge('flight-progress', 3);
  t.mock.timers.tick(1500);
  assert.ok(owner.readyCanvas);

  assert.equal(owner.setFlightTimeScale(0), true);
  t.mock.timers.tick(3000);
  assert.ok(owner.readyCanvas);
  assert.equal(owner.setFlightTimeScale(1), true);
  ownerDocument.hidden = true;
  ownerDocument.dispatchEvent(new Event('visibilitychange'));
  t.mock.timers.tick(3000);
  assert.ok(owner.readyCanvas);
  ownerDocument.hidden = false;
  ownerDocument.dispatchEvent(new Event('visibilitychange'));

  t.mock.timers.tick(1500);
  acknowledge('flight-progress', 3); // replay
  acknowledge('flight-progress', 4, { lifecycleGeneration: 3 });
  acknowledge('flight-progress', 5, { submittedAtMs: performance.timeOrigin - 10 });
  assert.equal(owner.setFlightTimeScale(0.5), true);
  t.mock.timers.tick(500);
  assert.equal(owner.readyCanvas, null);
  assert.deepEqual(reasons, ['picture-flight-stalled']);
  owner.close();
  t.mock.timers.tick(10_000);
  assert.equal(sourceCloses, 1);
  assert.equal(terminated, 1);
});

test('native lifecycle accepts worker receipts through stale DOM visibility without extending the flight deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ownerDocument = new EventTarget();
  ownerDocument.hidden = false;
  let nativePresenting = true;
  const worker = new EventTarget();
  worker.postMessage = () => {};
  worker.terminate = () => {};
  const canvas = { ownerDocument, cloneNode: () => ({ transferControlToOffscreen: () => ({}) }) };
  const pending = preparePictureWorkerCandidate({
    canvas, generation: 1, sceneRevision: 2, workerUrl: '/worker.js', startWorker: () => worker,
    isPresentationActive: () => nativePresenting,
    packetSource: { port: { postMessage() {}, close() {} }, admissionGeneration: 7, lifecycleGeneration: 4 },
  });
  const send = (status, sequence) => worker.dispatchEvent(new MessageEvent('message', {
    data: message('picture-receipt', { status, sequence, packetReceipt: {
      admissionGeneration: 7, lifecycleGeneration: 4, epoch: 9, sequence: 3,
      playerId: 5, cameraFrame: { playerGeneration: 1, playerBirthTick: 0, eyeX: 0, eyeY: 10, eyeZ: 0,
        quatX: 0, quatY: 0, quatZ: 0, quatW: 1, frameOriginX: 0, frameOriginZ: 0,
        displayFov: 60, aspect: 1, displayNear: 0.1, displayFar: 1000 },
      presentationSequence: sequence, submittedAtMs: performance.timeOrigin + performance.now(),
    } }),
  }));
  send('prepared', null);
  const owner = await pending;
  const drawing = owner.draw(1, {});
  send('submitted', 1);
  assert.ok(await drawing);
  const flight = owner.startFlight();
  send('submitted', 2);
  assert.ok(await flight);
  ownerDocument.hidden = true;
  ownerDocument.dispatchEvent(new Event('visibilitychange'));
  assert.equal(owner.stagedPicture.presentationSequence, 2);
  send('flight-progress', 3);
  assert.equal(owner.stagedPicture.presentationSequence, 3);

  nativePresenting = false;
  ownerDocument.dispatchEvent(new Event('visibilitychange'));
  send('flight-progress', 4);
  assert.equal(owner.stagedPicture, null);
  t.mock.timers.tick(3000);
  assert.ok(owner.readyCanvas);

  nativePresenting = true;
  ownerDocument.dispatchEvent(new Event('visibilitychange'));
  t.mock.timers.tick(1500);
  ownerDocument.dispatchEvent(new Event('visibilitychange'));
  t.mock.timers.tick(1500);
  assert.equal(owner.readyCanvas, null);
});

test('candidate closes its packet source on early cancellation, worker setup failure and normal retirement', async () => {
  for (const outcome of ['cancelled', 'setup-failed', 'retired', 'raw-retired']) {
    const controller = new AbortController();
    if (outcome === 'cancelled') controller.abort();
    const worker = new EventTarget();
    worker.terminate = () => {};
    worker.postMessage = () => worker.dispatchEvent(new MessageEvent('message', {
      data: message('picture-receipt', { sequence: null, status: 'prepared' }),
    }));
    let sourceCloses = 0;
    let portCloses = 0;
    const packetSource = {
      port: { postMessage() {}, close() { portCloses++; } },
      admissionGeneration: 7, lifecycleGeneration: 4,
    };
    if (outcome !== 'raw-retired') packetSource.close = () => { sourceCloses++; };
    const owner = await preparePictureWorkerCandidate({
      canvas: { cloneNode: () => ({ transferControlToOffscreen: () => ({}) }) },
      generation: 1, sceneRevision: 2, workerUrl: '/worker.js', signal: controller.signal,
      startWorker() {
        if (outcome === 'setup-failed') throw new Error('unavailable');
        return worker;
      },
      packetSource,
    });
    if (outcome.endsWith('retired')) {
      owner.close();
      owner.close();
    } else {
      assert.equal(owner, null);
    }
    assert.equal(sourceCloses, outcome === 'raw-retired' ? 0 : 1, outcome);
    assert.equal(portCloses, outcome === 'raw-retired' ? 1 : 0, outcome);
  }
});

for (const transport of ['shared', 'transfer']) {
  test(`worker draws coherent ${transport} packets and retires the port on failed coverage`, async t => {
    const { port1, port2 } = new MessageChannel();
    t.after(() => { port1.close(); port2.close(); });
    const receipts = [];
    const submissions = [];
    const cameraReadSequences = [];
    const frame = { eyeX: 12, displayFov: 50 };
    const selected = {
      targetId: 2, occupantGeneration: 7, status: 'ready', targetType: 'station', targetLabel: 'Target', reason: null,
    };
    const acquisition = {
      schemaVersion: 1, id: 'massline-acquisition:3', publishedTick: 11, publishedAt: 11 / 60, validUntil: 1,
      selected, alternatives: [],
    };
    let complete = true;
    let disposed = false;
    const receive = createPictureWorkerHost({
      post: receipt => receipts.push(receipt),
      prepare: () => ({
        supportsSubmittedLine: true,
        submit(frame, sequence) {
          assert.equal(frame.actors.active, true);
          assert.ok(frame.projectiles && frame.beams && frame.line);
          submissions.push({ observation: frame.observation, sequence, actors: frame.actors });
          return complete;
        },
        readSubmittedCameraFrame(sequence) {
          cameraReadSequences.push(sequence);
          return frame;
        },
        dispose() { disposed = true; },
      }),
    });
    const admissionGeneration = 7;
    const lifecycleGeneration = 4;
    const descriptor = transport === 'shared' ? createSharedCombatDrawPacket() : null;
    const writer = createCombatDrawPacketWriter(descriptor);
    const epoch = 9;
    async function send(data, transfer) {
      const delivered = once(port2, 'message');
      port1.postMessage(data, transfer);
      await delivered;
    }
    async function publish(coverageTick, generation = lifecycleGeneration) {
      const sequence = writer.write({
        admissionGeneration, lifecycleGeneration: generation, epoch, schema: COMBAT_DRAW_PACKET_SCHEMA,
        contentVersion: 1, scope: REPRESENTATIVE_COMBAT_SCOPE, coverageTick,
        gameplayCommit: coverageTick + 3, physicsCommit: coverageTick + 1, playerId: 1,
        timeOrigin: performance.timeOrigin, monotonicMs: performance.now(), simTime: coverageTick / 60,
        resolvedInputSequence: 5, outcomeSequence: 6,
      }, ({ rows, attachments, acquisition: acquisitionBytes }) => {
        rows.fill(0, 0, ROW.STRIDE * 2);
        rows[ROW.ID] = 1;
        rows[ROW.BIRTH_GENERATION] = 6;
        rows[ROW.BIRTH_TICK] = 3;
        rows[ROW.VISUAL_KEY] = 1_000_000_000;
        rows[ROW.RADIUS] = representativeCombatActorRecipe(rows[ROW.VISUAL_KEY]).radius;
        const target = ROW.STRIDE;
        rows[target + ROW.ID] = 2;
        rows[target + ROW.BIRTH_GENERATION] = coverageTick < 12 ? 7 : 8;
        rows[target + ROW.VISUAL_KEY] = 1_099_999_001;
        rows[target + ROW.OWNER_ID] = 2;
        rows[target + ROW.RADIUS] = representativeCombatActorRecipe(rows[target + ROW.VISUAL_KEY]).radius;
        if (coverageTick < 11) return { rowCount: 2 };
        attachments.fill(0, 0, ATTACHMENT.STRIDE);
        attachments[ATTACHMENT.ID] = 23;
        attachments[ATTACHMENT.KIND] = 1;
        attachments[ATTACHMENT.SOURCE_ID] = 1;
        attachments[ATTACHMENT.SOURCE_GENERATION] = 6;
        attachments[ATTACHMENT.TARGET_ID] = 2;
        attachments[ATTACHMENT.TARGET_GENERATION] = 7;
        const { written } = new TextEncoder().encodeInto(JSON.stringify(acquisition), acquisitionBytes);
        return { rowCount: 2, attachmentCount: 1, acquisitionRevision: 1,
          acquisitionLength: written, acquisitionSourceGeneration: 6 };
      });
      assert.ok(sequence > 0);
      if (transport === 'transfer') {
        const packet = writer.takeTransfer();
        const credited = once(port1, 'message');
        port1.postMessage({ ...packet, kind: 'combatDrawPacket', admissionGeneration }, [packet.buffer]);
        const [credit] = await credited;
        assert.equal(credit.kind, 'combatDrawCredit');
        assert.equal(writer.returnCredit(credit), true);
      }
      return sequence;
    }

    await receive(message('prepare-picture', { packetPort: port2, admissionGeneration, lifecycleGeneration }));
    if (descriptor) await send({ kind: 'combatDrawShared', descriptor, epoch, admissionGeneration });
    await publish(10, lifecycleGeneration + 1);
    receive(message('draw-picture', { sequence: 1, snapshot: { forged: true } }));
    assert.equal(receipts.at(-1).status, 'waiting-for-packet');
    assert.equal(submissions.length, 0);

    const sequence = await publish(11);
    complete = PICTURE_ASSETS_PENDING;
    receive(message('draw-picture', { sequence: 2 }));
    assert.equal(receipts.at(-1).status, 'waiting-for-assets');
    assert.equal(receipts.at(-1).packetReceipt, undefined);
    assert.equal(disposed, false);

    complete = true;
    receive(message('draw-picture', { sequence: 3 }));
    const { packetReceipt } = receipts.at(-1);
    assert.equal(receipts.at(-1).status, 'submitted');
    assert.deepEqual(packetReceipt, {
      ...submissions[0].observation, presentationSequence: 3, submittedAtMs: packetReceipt.submittedAtMs,
      cameraFrame: { ...frame, playerGeneration: 6, playerBirthTick: 3 },
      lineFrame: {
        acquisition: {
          id: acquisition.id, publishedTick: 11, publishedAt: 11 / 60, validUntil: 1,
          sourceId: 1, sourceGeneration: 6, worldEpoch: epoch, admissionGeneration,
          selected: { ...selected, defId: null },
        },
        attachment: {
          attachmentId: 'att_000023', sourceId: 1, sourceGeneration: 6, targetId: 2, targetGeneration: 7,
          worldEpoch: epoch, remote: false,
        },
      },
    });
    assert.ok(packetReceipt.submittedAtMs >= packetReceipt.timeOrigin + packetReceipt.monotonicMs);
    assert.equal(packetReceipt.sequence, sequence);
    assert.equal(packetReceipt.coverageTick, 11);
    assert.equal(packetReceipt.epoch, epoch);
    assert.equal(packetReceipt.admissionGeneration, admissionGeneration);
    assert.equal(packetReceipt.lifecycleGeneration, lifecycleGeneration);

    await publish(12);
    receive(message('draw-picture', { sequence: 4 }));
    assert.deepEqual(receipts.at(-1).packetReceipt.lineFrame, { acquisition: null, attachment: null });
    assert.equal(packetReceipt.lineFrame.attachment.targetGeneration, 7);
    complete = PICTURE_ASSETS_PENDING;
    const closed = once(port1, 'close');
    receive(message('draw-picture', { sequence: 5 }));
    assert.equal(receipts.at(-1).reason, 'incomplete-picture');
    assert.equal(receipts.at(-1).packetReceipt, undefined);
    assert.deepEqual(cameraReadSequences, [3, 4]);
    assert.equal(disposed, true);
    assert.equal(submissions[0].actors.active, false);
    await closed;
  });
}

test('native packet renewal keeps the renderer and revisions while fencing old source and draw receipts', async () => {
  const receipts = [];
  const frames = new Map();
  const draws = [];
  const admissionGeneration = 7;
  const lifecycleGeneration = 4;
  const epoch = 9;
  const scope = { protocol: PICTURE_PROTOCOL, generation: 1, sceneRevision: 1 };
  const sourceScope = { admissionGeneration, lifecycleGeneration };
  let nextFrame = 0;
  let disposals = 0;
  let usable = true;
  const receive = createPictureWorkerHost({
    allowSourceRenewal: true,
    post: receipt => receipts.push(receipt),
    requestFrame(draw) { frames.set(++nextFrame, draw); return nextFrame; },
    cancelFrame: id => frames.delete(id),
    prepare: () => ({
      isUsable: () => usable,
      resize(viewport) { draws.push({ viewport }); return true; },
      submit(snapshot, sequence, camera) { draws.push({ tick: snapshot.observation.coverageTick, sequence, camera }); return true; },
      dispose() { disposals++; },
    }),
  });
  function port() {
    return { closed: false, postMessage() {}, close() { this.closed = true; } };
  }
  function send(type, payload = {}) { return receive({ ...scope, type, ...payload }); }
  function packet(src, packetSourceToken, coverageTick) {
    const descriptor = createSharedCombatDrawPacket();
    const writer = createCombatDrawPacketWriter(descriptor);
    assert.ok(writer.write({
      ...sourceScope, epoch, schema: COMBAT_DRAW_PACKET_SCHEMA,
      contentVersion: 1, scope: REPRESENTATIVE_COMBAT_SCOPE, coverageTick,
      gameplayCommit: coverageTick + 3, physicsCommit: coverageTick + 1, playerId: 1,
      timeOrigin: performance.timeOrigin, monotonicMs: performance.now(), simTime: coverageTick / 60,
      resolvedInputSequence: 5, outcomeSequence: 6,
    }, () => ({ rowCount: 0 })));
    src.onmessage({ data: { kind: 'combatPictureSource', opening: true, status: 'attached',
      token: packetSourceToken, transport: 'shared', epoch, ...sourceScope } });
    src.onmessage({ data: { kind: 'combatDrawShared', descriptor, epoch, admissionGeneration } });
  }
  function renew(packetPort, packetSourceToken, extra) {
    return send('renew-picture-source', { packetPort, packetSourceToken, ...sourceScope, ...extra });
  }
  const original = port();
  const replacement = port();
  const third = port();
  await send('prepare-picture', { packetPort: original, packetSourceToken: 11, ...sourceScope });
  packet(original, 11, 10);
  send('draw-picture', { sequence: 1, packetSourceToken: 11 });
  assert.equal(receipts.at(-1).status, 'submitted');
  const cameraControls = { zoom: 70, fov: 52, fieldBuild: { active: false, panX: 0, panZ: 0, zoomMult: 1 } };
  const viewport = { width: 640, height: 480, pixelRatio: 1.5 };
  send('set-picture-camera', { ...sourceScope, cameraRevision: 4, cameraControls });
  send('resize-picture', { viewportRevision: 2, viewport });
  send('start-picture-flight', { sequence: 2, packetSourceToken: 11, timeScale: 1, coverageTimeoutMs: 50 });
  const [staleFrame] = frames.values();
  const staleError = original.onmessageerror;
  staleError();
  assert.deepEqual(receipts.at(-1), { ...scope, type: 'picture-receipt', status: 'source-lost',
    reason: 'packet-port-failed', sequence: null, packetSourceToken: 11 });
  assert.equal(frames.size, 0);
  assert.equal(disposals, 0);
  assert.equal(original.closed, true);
  send('draw-picture', { sequence: 3, snapshot: { forged: true } });
  assert.equal(receipts.at(-1).status, 'waiting-for-packet');
  assert.equal(draws.length, 1);
  const invalid = port();
  renew(invalid, 12, { lifecycleGeneration: lifecycleGeneration + 1 });
  assert.equal(invalid.closed, true);
  assert.equal(receipts.at(-1).status, 'declined');
  assert.equal(receipts.at(-1).packetSourceToken, 12);
  renew(replacement, 12);
  assert.deepEqual(receipts.at(-1), { ...scope, type: 'picture-receipt', status: 'source-ready',
    sequence: null, packetSourceToken: 12, sourceSequence: 2 });
  staleError();
  staleFrame();
  assert.equal(receipts.at(-1).status, 'source-ready');
  send('start-picture-flight', { sequence: 3, packetSourceToken: 12, timeScale: 1, coverageTimeoutMs: 50 });
  assert.equal(receipts.at(-1).status, 'declined');
  send('draw-picture', { sequence: 3, packetSourceToken: 11 });
  assert.equal(receipts.at(-1).reason, 'stale-packet-source');
  assert.equal(receipts.at(-1).packetSourceToken, 11);
  packet(replacement, 12, 11);
  send('draw-picture', { sequence: 3, packetSourceToken: 12 });
  assert.equal(receipts.at(-1).status, 'submitted');
  assert.equal(receipts.at(-1).packetSourceToken, 12);
  assert.deepEqual(draws.slice(1), [{ viewport }, { tick: 11, sequence: 3, camera: cameraControls }]);
  assert.equal(receipts.at(-1).packetReceipt.viewportRevision, 2);
  assert.equal(receipts.at(-1).packetReceipt.cameraRevision, 4);
  renew(third, 13);
  assert.equal(replacement.closed, true);
  assert.equal(receipts.at(-1).sourceSequence, 3);
  usable = false;
  third.onmessageerror();
  assert.equal(receipts.at(-1).status, 'invalidated');
  assert.equal(receipts.at(-1).packetSourceToken, 13);
  assert.equal(third.closed, true);
  assert.equal(disposals, 1);
});

for (const outcome of ['stalled', 'rejected', 'retired', 'suspended-retired']) {
  test(`autonomous picture draws committed coverage and stops on ${outcome}`, async t => {
    const { port1, port2 } = new MessageChannel();
    t.after(() => { port1.close(); port2.close(); });
    const receipts = [];
    const submitted = [];
    const frames = new Map();
    let nextFrame = 0;
    let now = 0;
    let disposed = false;
    const cameraOwner = outcome === 'stalled' || outcome === 'suspended-retired';
    let submittedCamera;
    let assetPending = false;
    const stagedViewports = [];
    const receive = createPictureWorkerHost({
      post: receipt => receipts.push(receipt),
      now: () => now,
      requestFrame(draw) {
        frames.set(++nextFrame, draw);
        return nextFrame;
      },
      cancelFrame: id => frames.delete(id),
      prepare: () => ({
        resize(viewport) { stagedViewports.push(viewport); return true; },
        submit(frame, sequence, controls) {
          if (assetPending) return PICTURE_ASSETS_PENDING;
          submitted.push(frame.observation.coverageTick);
          submittedCamera = controls;
          return true;
        },
        readSubmittedCameraFrame: cameraOwner ? sequence => ({ eyeX: sequence }) : undefined,
        dispose() { disposed = true; },
      }),
    });
    function drawAt(clock) {
      assert.equal(frames.size, 1);
      const [[id, draw]] = frames;
      frames.delete(id);
      now = clock;
      draw();
    }
    const admissionGeneration = 7;
    const lifecycleGeneration = 4;
    const descriptor = createSharedCombatDrawPacket();
    const writer = createCombatDrawPacketWriter(descriptor);
    const epoch = 9;
    async function send(data) {
      const delivered = once(port2, 'message');
      port1.postMessage(data);
      await delivered;
    }
    function publish(coverageTick) {
      assert.ok(writer.write({
        admissionGeneration, lifecycleGeneration, epoch, schema: COMBAT_DRAW_PACKET_SCHEMA,
        contentVersion: 1, scope: REPRESENTATIVE_COMBAT_SCOPE, coverageTick,
        gameplayCommit: coverageTick + 3, physicsCommit: coverageTick + 1, playerId: 1,
        timeOrigin: performance.timeOrigin, monotonicMs: performance.now(), simTime: coverageTick / 60,
        resolvedInputSequence: 5, outcomeSequence: 6,
      }, ({ rows }) => {
        if (!cameraOwner) return { rowCount: 0 };
        rows[ROW.ID] = 1;
        rows[ROW.BIRTH_GENERATION] = 6;
        rows[ROW.BIRTH_TICK] = 3;
        rows[ROW.VISUAL_KEY] = 1_000_000_000;
        rows[ROW.RADIUS] = 12;
        return { rowCount: 1 };
      }) > 0);
    }
    await receive(message('prepare-picture', {
      packetPort: port2, admissionGeneration, lifecycleGeneration, packetSourceToken: 12,
    }));
    await send({ kind: 'combatPictureSource', token: 12, status: 'attached' });
    await send({ kind: 'combatDrawShared', descriptor, epoch, admissionGeneration });
    const controlMessage = { admissionGeneration, lifecycleGeneration, cameraControls, cameraRevision: 2 };
    receive(message('set-picture-camera', controlMessage));
    receive(message('set-picture-camera', { ...controlMessage, cameraRevision: 3, lifecycleGeneration: 6 }));
    receive(message('set-picture-camera', { ...controlMessage, cameraRevision: 4, sceneRevision: 3 }));
    receive(message('set-picture-camera', { ...controlMessage, cameraRevision: 1 }));
    receive(message('set-picture-camera', { ...controlMessage, cameraRevision: 5, cameraControls: { zoom: 10 } }));
    publish(11);
    receive(message('draw-picture', { sequence: 1 }));
    assert.deepEqual(submittedCamera, cameraControls);
    assert.equal(receipts.at(-1).packetReceipt.cameraRevision, 2);
    receive(message('start-picture-flight', { sequence: 2, timeScale: 1, coverageTimeoutMs: 50 }));
    assert.deepEqual(submitted, [11]);
    publish(12);
    publish(13);
    drawAt(16);
    assert.equal(receipts.at(-1).packetReceipt.coverageTick, 13);
    publish(14);
    if (cameraOwner) {
      assetPending = true;
      const firstViewport = { width: 840, height: 490, pixelRatio: 1 };
      receive(message('resize-picture', { viewportRevision: 2, viewport: firstViewport }));
      const prior = receipts.at(-1);
      drawAt(24);
      assert.equal(receipts.at(-1), prior, 'a pending required asset does not advance the picture');
      assert.deepEqual(stagedViewports, [firstViewport]);
      receive(message('resize-picture', { viewportRevision: 1,
        viewport: { width: 600, height: 400, pixelRatio: 1 } }));
      receive(message('resize-picture', { viewportRevision: 3,
        viewport: { width: 1280, height: 720, pixelRatio: 1 } }));
      assert.equal(disposed, false);
      assetPending = false;
    }
    drawAt(32);
    assert.deepEqual(submitted, [11, 13, 14]);
    assert.equal(receipts.length, cameraOwner ? 4 : 3);
    if (cameraOwner) {
      assert.equal(receipts.at(-1).status, 'flight-camera');
      assert.equal(receipts.at(-1).packetReceipt.viewportRevision, 3);
      assert.deepEqual(stagedViewports.map(({ width }) => width), [840, 1280]);
      assert.deepEqual(receipts.at(-1).packetReceipt.cameraFrame, { eyeX: 3, playerGeneration: 6, playerBirthTick: 3 });
    }
    publish(15);
    drawAt(266);
    assert.equal(receipts.at(-1).status, 'flight-progress');
    assert.equal(receipts.at(-1).packetReceipt.coverageTick, 15);
    assert.equal(receipts.at(-1).sequence, receipts.at(-1).packetReceipt.presentationSequence);
    await send({ kind: 'combatPictureSource', token: 13, status: 'retired' });
    assert.equal(disposed, false);

    const closed = once(port1, 'close');
    if (outcome === 'suspended-retired') {
      const frozen = message('set-picture-flight-time-scale', { timeScale: 0, suspendPresentation: true });
      const resumed = message('set-picture-flight-time-scale', { timeScale: 1 });
      const lastSubmissions = submitted.length;
      const receiptBefore = receipts.at(-1);
      const cancelledCallback = [...frames.values()][0];
      receive(frozen);
      receive(frozen);
      assert.equal(frames.size, 0);
      cancelledCallback();
      assert.equal(submitted.length, lastSubmissions);
      assert.equal(receipts.at(-1), receiptBefore);

      now = 1500;
      receive(resumed);
      receive(resumed);
      assert.equal(frames.size, 1);
      drawAt(1501);
      assert.equal(submitted.length, lastSubmissions + 1, 'resume resets the deadline for unchanged held coverage');
      assert.equal(submitted.at(-1), 15);

      receive(frozen);
      publish(16);
      publish(17);
      const viewport = { width: 1024, height: 576, pixelRatio: 1 };
      const controls = { ...cameraControls, zoom: 230 };
      const beforeUpdateCount = submitted.length;
      const beforeViewportsCount = stagedViewports.length;
      receive(message('resize-picture', { viewportRevision: 4, viewport }));
      receive(message('set-picture-camera', { ...controlMessage, cameraRevision: 3, cameraControls: controls }));
      assert.equal(frames.size, 0);
      assert.equal(submitted.length, beforeUpdateCount);
      assert.equal(stagedViewports.length, beforeViewportsCount);
      now = 2000;
      receive(resumed);
      assert.equal(frames.size, 1);
      drawAt(2001);
      assert.equal(submitted.at(-1), 17);
      assert.deepEqual(submittedCamera, controls);
      assert.deepEqual(stagedViewports.at(-1), viewport);
      assert.equal(receipts.at(-1).packetReceipt.cameraRevision, 3);
      assert.equal(receipts.at(-1).packetReceipt.viewportRevision, 4);
      receive(frozen);
      receive(message('retire-picture'));
      receive(resumed);
      assert.equal(receipts.at(-1).status, 'retired');
      assert.equal(frames.size, 0);
      assert.equal(disposed, true);
      await closed;
      return;
    }
    if (outcome === 'stalled') {
      receive(message('set-picture-flight-time-scale', { timeScale: 0 }));
      const revised = { ...cameraControls, zoom: 233, fieldBuild: { ...cameraControls.fieldBuild, active: false } };
      receive(message('set-picture-camera', { ...controlMessage, cameraRevision: 3, cameraControls: revised }));
      drawAt(1000);
      assert.equal(receipts.at(-1).status, 'flight-camera');
      assert.equal(receipts.at(-1).packetReceipt.cameraRevision, 3);
      assert.deepEqual(submittedCamera, revised);
      assert.equal(disposed, false);
      const pausedSubmissions = submitted.length;
      drawAt(1016);
      assert.equal(submitted.length, pausedSubmissions, 'the same paused packet and camera keep their last picture');
      receive(message('resize-picture', { viewportRevision: 4, viewport: { width: 1024, height: 576, pixelRatio: 1 } }));
      drawAt(1032);
      assert.equal(submitted.length, pausedSubmissions + 1);
      assert.equal(receipts.at(-1).packetReceipt.viewportRevision, 4);
      receive(message('set-picture-flight-time-scale', { timeScale: 1 }));
      drawAt(1081);
      assert.equal(receipts.at(-1).status, 'flight-progress');
      drawAt(1082);
    } else {
      await send({ kind: 'combatPictureSource', token: 12, status: outcome,
        ...(outcome === 'retired' ? { reason: 'post-failed' } : null) });
    }
    assert.equal(receipts.length, cameraOwner ? 9 : 5);
    assert.equal(receipts.at(-1).status, 'invalidated');
    const expectedReason = { stalled: 'packet-coverage-stalled', rejected: 'packet-source-rejected',
      retired: 'packet-source-post-failed' }[outcome];
    assert.equal(receipts.at(-1).reason, expectedReason);
    assert.equal(disposed, true);
    assert.equal(frames.size, 0);
    await closed;
  });
}

test('live transfer ingress holds its credit during preparation and draws only a fresh retry', () => {
  const admissionGeneration = 7;
  const lifecycleGeneration = 4;
  const epoch = 9;
  const writer = createCombatDrawPacketWriter();
  const credits = [];
  let closed = false;
  let replay = false;
  let previousPacket;
  const port = {
    postMessage(credit) { credits.push(credit); assert.equal(writer.returnCredit(credit), !replay); },
    close() { closed = true; },
  };
  function publish(coverageTick) {
    assert.ok(writer.write({
      admissionGeneration, lifecycleGeneration, epoch, schema: COMBAT_DRAW_PACKET_SCHEMA,
      contentVersion: 1, scope: REPRESENTATIVE_COMBAT_SCOPE, coverageTick,
      gameplayCommit: coverageTick + 3, physicsCommit: coverageTick + 1, playerId: 1,
      timeOrigin: performance.timeOrigin, monotonicMs: performance.now(), simTime: coverageTick / 60,
      resolvedInputSequence: 5, outcomeSequence: 6,
    }, () => ({ rowCount: 0, attachmentCount: 0, cueCount: 0, beamCount: 0 })) > 0);
    if (coverageTick === 11) previousPacket = writer.copyPendingTransfer();
    const packet = writer.takeTransfer();
    if (packet) port.onmessage({ data: { ...packet, kind: 'combatDrawPacket', admissionGeneration } });
    return packet;
  }
  const ingress = createPicturePacketIngress(port, admissionGeneration, lifecycleGeneration, assert.fail, 12);
  const staged = publish(11);
  assert.ok(staged);
  assert.equal(credits.length, 0);
  assert.equal(publish(12), null);
  assert.equal(ingress.select(1, 1), null);
  assert.equal(credits[0].sequence, staged.sequence);
  replay = true;
  port.onmessage({ data: { ...previousPacket, kind: 'combatDrawPacket', admissionGeneration } });
  replay = false;
  assert.equal(ingress.select(2, 1), null);
  const fresh = publish(13);
  assert.equal(ingress.select(3, 1).observation.coverageTick, 13);
  assert.equal(ingress.confirm().sequence, fresh.sequence);
  assert.equal(credits.length, 3);
  ingress.dispose();
  assert.equal(closed, true);
  assert.equal(port.onmessage, null);

  const cancelled = createPicturePacketIngress(port, admissionGeneration, lifecycleGeneration, assert.fail, 13);
  assert.ok(publish(14));
  cancelled.dispose();
  assert.equal(credits.length, 3);
  assert.equal(port.onmessage, null);
});

test('a held opening can present the fixed pre-ready transfer and returns its credit once', () => {
  const admissionGeneration = 7;
  const lifecycleGeneration = 4;
  const epoch = 9;
  const writer = createCombatDrawPacketWriter();
  const credits = [];
  const port = {
    postMessage(credit) { credits.push(credit.sequence); assert.ok(writer.returnCredit(credit)); },
    close() {},
  };
  const ingress = createPicturePacketIngress(port, admissionGeneration, lifecycleGeneration, assert.fail, 12);
  try {
    port.onmessage({ data: { kind: 'combatPictureSource', token: 12, status: 'attached', opening: true,
      epoch, admissionGeneration, lifecycleGeneration } });
    assert.ok(writer.write({
      admissionGeneration, lifecycleGeneration, epoch, schema: COMBAT_DRAW_PACKET_SCHEMA,
      contentVersion: 1, scope: REPRESENTATIVE_COMBAT_SCOPE, coverageTick: 11,
      gameplayCommit: 14, physicsCommit: 12, playerId: 1, timeOrigin: performance.timeOrigin,
      monotonicMs: performance.now(), simTime: 11 / 60, resolvedInputSequence: 5, outcomeSequence: 6,
    }, () => ({ rowCount: 0, attachmentCount: 0, cueCount: 0, beamCount: 0 })) > 0);
    const packet = writer.takeTransfer();
    port.onmessage({ data: { ...packet, kind: 'combatDrawPacket', admissionGeneration } });
    assert.deepEqual(credits, []);
    assert.equal(ingress.select(1, 0).observation.coverageTick, 11);
    assert.equal(ingress.confirm().sequence, packet.sequence);
    assert.equal(ingress.select(2, 0).observation.coverageTick, 11);
    assert.equal(ingress.confirm().presentationSequence, 2);
    assert.deepEqual(credits, [packet.sequence]);
  } finally {
    ingress.dispose();
  }
});

test('picture ingress binds a staged wave plan only to the covered player life and room wave', async () => {
  const identity = { token: 12, admissionGeneration: 7, lifecycleGeneration: 4, epoch: 9 };
  const { token, admissionGeneration, lifecycleGeneration, epoch } = identity;
  const port = { postMessage: assert.fail, close() {} };
  const ingress = createPicturePacketIngress(port, admissionGeneration, lifecycleGeneration, assert.fail, token);
  const send = data => port.onmessage({ data: structuredClone(data) });
  const descriptor = createSharedCombatDrawPacket();
  const writer = createCombatDrawPacketWriter(descriptor);
  const playerKey = 1_000_000_000;
  const plateKey = 1_099_999_001;
  const waveMessage = (wave, coverageTick, overrides = {}) => ({
    kind: 'combatPictureWavePlan', ...identity, coverageTick, playerId: 1, playerGeneration: 6,
    arenaId: 'helios_core', sectorId: 'sector_helios_prime', seed: 19, runToken: 27, wave,
    plan: { mode: 'swarm', swarm: { concurrent: 3, spawnCap: 8, roster: [{ enemyId: 'escort' }] },
      schedule: [{ enemyId: 'escort', count: 1 }] },
    ...overrides,
  });
  function publish(wave, coverageTick, playerGeneration = 6) {
    assert.ok(writer.write({
      admissionGeneration, lifecycleGeneration, epoch, schema: COMBAT_DRAW_PACKET_SCHEMA,
      contentVersion: 1, scope: REPRESENTATIVE_COMBAT_SCOPE, coverageTick,
      gameplayCommit: coverageTick + 3, physicsCommit: coverageTick + 1, playerId: 1,
      timeOrigin: performance.timeOrigin, monotonicMs: performance.now(), simTime: coverageTick / 60,
      resolvedInputSequence: 5, outcomeSequence: 6,
    }, ({ rows }) => {
      rows.fill(0, 0, 2 * ROW.STRIDE);
      rows[ROW.ID] = 1;
      rows[ROW.BIRTH_GENERATION] = playerGeneration;
      rows[ROW.VISUAL_KEY] = playerKey;
      rows[ROW.RADIUS] = representativeCombatActorRecipe(playerKey).radius;
      const plate = ROW.STRIDE;
      rows[plate + ROW.ID] = 2;
      rows[plate + ROW.BIRTH_GENERATION] = wave + 10;
      rows[plate + ROW.VISUAL_KEY] = plateKey;
      rows[plate + ROW.RADIUS] = representativeCombatActorRecipe(plateKey).radius;
      rows[plate + ROW.OWNER_ID] = wave + 1;
      return { rowCount: 2, attachmentCount: 0, cueCount: 0, beamCount: 0 };
    }) > 0);
  }
  let drawSequence = 0;
  const select = () => ingress.select(++drawSequence, 1).wavePlan;
  send(waveMessage(8, 18));
  send({ kind: 'combatPictureSource', status: 'attached', ...identity });
  send(waveMessage(8, 18, { epoch: epoch + 1 }));
  send(waveMessage(8, 18, { lifecycleGeneration: lifecycleGeneration + 1 }));
  send(waveMessage(8, 18, { token: token + 1 }));
  send({ kind: 'combatDrawShared', descriptor, epoch, admissionGeneration });
  publish(8, 19);
  assert.equal(select(), null);
  send(waveMessage(8, 18, { terrainStock: [{ placeId: 'place_rock_ice_monolith', refillLimit: 0 }] }));
  assert.equal(select(), null);
  const terrainStock = [{ placeId: 'place_rock_ice_monolith', refillLimit: 5 }];
  const firstPlan = ingress.waitForWavePlan();
  assert.equal(ingress.waitForWavePlan(), firstPlan);
  send(waveMessage(8, 18, { terrainStock }));
  const wave8 = select();
  assert.equal(await firstPlan, wave8);
  assert.equal(wave8.wave, 8);
  assert.equal(wave8.coverageTick, 18);
  assert.equal(wave8.runToken, 27);
  assert.deepEqual(wave8.terrainStock, terrainStock);
  assert.throws(() => { wave8.wave = 99; }, TypeError);
  assert.throws(() => { wave8.plan.schedule[0].count = 99; }, TypeError);
  assert.throws(() => { wave8.terrainStock[0].refillLimit = 99; }, TypeError);

  const hint = { runToken: 27, wave: 8, coverageTick: 20, revision: 1, nextStreamIndex: 3,
    enemyId: 'escort', batchLimit: 3 };
  const sendHint = (overrides = {}) => send({ kind: 'combatPictureFoundryStream', ...identity, ...hint, ...overrides });
  sendHint({ lifecycleGeneration: lifecycleGeneration + 1 });
  sendHint({ batchLimit: 8 });
  assert.equal(ingress.select(++drawSequence, 1).foundryStreamHint, null);
  sendHint();
  assert.equal(ingress.select(++drawSequence, 1).foundryStreamHint, null, 'shared pose has not covered the forecast');
  publish(8, 20);
  assert.deepEqual(ingress.select(++drawSequence, 1).foundryStreamHint, hint);
  sendHint({ revision: 2, nextStreamIndex: 2, batchLimit: 7 });
  assert.deepEqual(ingress.select(++drawSequence, 1).foundryStreamHint, hint, 'an older pick cannot supersede the latest hint');
  sendHint({ revision: 2, enemyId: null, batchLimit: 0 });
  sendHint();
  assert.deepEqual(ingress.select(++drawSequence, 1).foundryStreamHint,
    { ...hint, revision: 2, enemyId: null, batchLimit: 0 }, 'withdrawal survives a stale repeat');

  publish(9, 20);
  assert.equal(select(), null);
  send(waveMessage(9, 20, { runToken: 28 }));
  assert.equal(select(), null);
  send(waveMessage(9, 21));
  assert.equal(select(), null);
  publish(9, 21);
  const next = ingress.select(++drawSequence, 1);
  const wave9 = next.wavePlan;
  assert.equal(wave9.wave, 9);
  assert.equal(next.foundryStreamHint, null, 'a prior room cannot retain its forecast');
  send(waveMessage(8, 22));
  assert.equal(select(), wave9);
  send(waveMessage(10, 24));
  assert.equal(select(), wave9);
  publish(10, 24, 7);
  assert.equal(select(), null);
  ingress.dispose();
});

test('Adventure ingress waits for the exact scene revision across a shared origin change', () => {
  const identity = { token: 12, admissionGeneration: 7, lifecycleGeneration: 4, epoch: 9 };
  const { token, admissionGeneration, lifecycleGeneration, epoch } = identity;
  const port = { postMessage: assert.fail, close() {} };
  const ingress = createPicturePacketIngress(port, admissionGeneration, lifecycleGeneration, assert.fail, token);
  const descriptor = createSharedCombatDrawPacket(2);
  const writer = createCombatDrawPacketWriter(descriptor);
  const send = data => port.onmessage({ data: structuredClone(data) });
  const farRow = (id, x) => ({ id, type: 'ship', alive: true, pos: { x, z: 0 }, vel: { x: 1, z: 0 },
    rot: 0, radius: 8, data: {} });
  const scene = (revision, x) => ({
    kind: 'combatPictureAdventureScene', ...identity, revision, coverageTick: revision,
    playerId: 1, playerGeneration: 6, sectorId: 'sector_helios_prime', enterSerial: 2, seed: 19,
    frameOrigin: { x, z: 0 }, frameOriginSeq: revision - 1, requiredPlaces: [{ id: 2, occupantGeneration: 7 }],
    placePicture: { status: 'ready', places: [] },
    fieldPicture: { status: 'ready', rocks: [] }, farPicture: { status: 'ready', actors: [farRow(3, 20), farRow(4, 22)] },
  });
  function publish(revision) {
    assert.ok(writer.write({
      admissionGeneration, lifecycleGeneration, epoch, schema: COMBAT_DRAW_PACKET_SCHEMA,
      contentVersion: 1, scope: REPRESENTATIVE_COMBAT_SCOPE, coverageTick: revision,
      gameplayCommit: revision, physicsCommit: revision, playerId: 1, simTime: revision / 60,
      timeOrigin: performance.timeOrigin, monotonicMs: performance.now(), resolvedInputSequence: 0,
      outcomeSequence: 0, adventureSceneRevision: revision,
    }, ({ rows }) => {
      const keys = [1_000_000_000, 1_130_000_000];
      rows.fill(0);
      for (const [index, key] of keys.entries()) {
        const offset = index * ROW.STRIDE;
        rows[offset + ROW.ID] = index + 1;
        rows[offset + ROW.BIRTH_GENERATION] = index + 6;
        rows[offset + ROW.VISUAL_KEY] = key;
        rows[offset + ROW.RADIUS] = representativeCombatActorRecipe(key).radius;
      }
      return { rowCount: keys.length };
    }));
  }
  let sequence = 0;
  const select = () => ingress.select(++sequence, 1).adventureScene;
  const surveyBuoyRecipe = 1_166_041_527;
  send({ kind: 'combatPictureSource', status: 'attached', ...identity });
  send({ kind: 'combatDrawShared', descriptor, epoch, admissionGeneration });
  send({ ...scene(1, 0), pendingSpectrumRecipeKeys: [surveyBuoyRecipe] });
  publish(1);
  const first = select();
  assert.equal(first.frameOrigin.x, 0);
  assert.deepEqual(first.pendingSpectrumRecipeKeys, [surveyBuoyRecipe]);
  assert.ok(Object.isFrozen(first.pendingSpectrumRecipeKeys));
  publish(2);
  const held = ingress.select(++sequence, 1);
  assert.equal(held.observation.coverageTick, 1, 'no new coverage is claimed with a stale origin');
  assert.equal(held.adventureScene, first);
  send({ ...scene(2, 8_000), pendingSpectrumRecipeKeys: [surveyBuoyRecipe, surveyBuoyRecipe] });
  assert.equal(select(), first, 'duplicate Spectrum grants must not admit the descriptor');
  send(scene(2, 8_000));
  const second = select();
  assert.equal(second.frameOrigin.x, 8_000);
  assert.equal(second.pendingSpectrumRecipeKeys, undefined);
  const delta = { ...scene(3, 16_000), placePicture: undefined, fieldPicture: undefined, farPicture: undefined };
  send({ ...delta, previousRevision: 1 });
  assert.equal(select().revision, 2, 'an early descriptor cannot rebase an older frame');
  publish(3);
  assert.equal(select(), second, 'a delta cannot inherit a payload from the wrong revision');
  send({ ...delta, previousRevision: 2, farPicture: { status: 'delta', updates: [[0, farRow(8, 21)]] } });
  assert.equal(select(), second, 'a pose update cannot replace the cohort identity');
  send({ ...delta, previousRevision: 2, farPicture: { status: 'delta', updates: [[0, farRow(3, 21)]] } });
  const rebased = select();
  assert.equal(rebased.frameOrigin.x, 16_000);
  assert.equal(rebased.fieldPicture, second.fieldPicture);
  assert.equal(rebased.farPicture.actors[0].pos.x, 21);
  assert.equal(rebased.farPicture.actors[1], second.farPicture.actors[1]);
  ingress.dispose();
});

function mockSurface() {
  const listeners = new Map();
  const contextRequests = [];
  const constants = new Map();
  const names = new Map();
  const constant = name => {
    if (!constants.has(name)) {
      const value = 0x1000 + constants.size;
      constants.set(name, value);
      names.set(value, name);
    }
    return constants.get(name);
  };
  const surface = {
    width: 8, height: 8,
    addEventListener(type, callback) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(callback);
    },
    removeEventListener(type, callback) { listeners.get(type)?.delete(callback); },
    getContext(type, options) {
      contextRequests.push({ type, options });
      return context;
    },
  };
  let framebuffer = null;
  const draws = [];
  const context = new Proxy({
    canvas: surface,
    get drawingBufferWidth() { return surface.width; },
    get drawingBufferHeight() { return surface.height; },
    getContextAttributes: () => contextRequests.at(-1)?.options ?? { alpha: true, depth: true },
    getExtension: name => name === 'EXT_color_buffer_float' ? {} : null,
    isContextLost: () => false,
    getParameter(value) {
      if (names.get(value) === 'VERSION') return 'WebGL 2.0 stub';
      if (names.get(value) === 'ALIASED_LINE_WIDTH_RANGE') return [1, 1];
      return 16;
    },
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getProgramParameter(_program, value) {
      if (value === constant('ACTIVE_UNIFORMS') || value === constant('ACTIVE_ATTRIBUTES')) return 0;
      return true;
    },
    getProgramInfoLog: () => '',
    getShaderInfoLog: () => '',
    getShaderParameter: () => true,
    bindFramebuffer(target, binding) {
      if (target === constant('FRAMEBUFFER') || target === constant('DRAW_FRAMEBUFFER')) framebuffer = binding;
    },
    drawElements(_mode, count) { draws.push({ display: framebuffer === null, count }); },
    drawArrays(_mode, _first, count) { draws.push({ display: framebuffer === null, count }); },
  }, {
    get(target, key) {
      if (key in target) return target[key];
      if (/^[A-Z0-9_]+$/.test(key)) return constant(key);
      if (key.startsWith('create')) return () => ({});
      return () => {};
    },
  });
  return { surface, draws, contextRequests };
}

test('worker submits the actual Three graph to its surface and refuses failed coverage', async () => {
  const { surface, draws, contextRequests } = mockSurface();
  const contextAttributes = { alpha: true, depth: true, antialias: false, preserveDrawingBuffer: true };
  const observations = [];
  let pipeline;
  let disposed = false;
  let preparedReserve = false;
  const planAvailable = Promise.withResolvers();
  const startedActionPreparation = Promise.withResolvers();
  const finishActionPreparation = Promise.withResolvers();
  const loadRecipe = async () => ({
    preparePictureScene({ graph }) {
      assert.equal(graph.sceneTarget.depthBuffer, true);
      assert.equal(graph.sceneTarget.samples, 4);
      assert.ok(graph.sceneTarget.depthTexture);
      assert.equal(graph.normalTarget.depthBuffer, true);
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
      camera.position.z = 5;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
      scene.add(mesh);
      let snapshot;
      return {
        scene, camera,
        prepareWaveLighting(plan) {
          assert.equal(plan.wave, 12);
          const planetLight = new THREE.DirectionalLight(0xffffff, 0);
          planetLight.name = 'SF_PlanetLight';
          scene.add(planetLight);
        },
        async prepareActionPrograms(isActive) {
          assert.equal(isActive(), true);
          assert.equal(graph.sceneTarget.isWebGLRenderTarget, true);
          assert.equal(scene.getObjectByName('SF_PlanetLight')?.isDirectionalLight, true);
          assert.equal(preparedReserve, false);
          startedActionPreparation.resolve();
          await finishActionPreparation.promise;
        },
        prepareWavePlan(plan) {
          assert.equal(plan.wave, 12);
          preparedReserve = true;
        },
        applySnapshot(value) {
          snapshot = value;
          mesh.position.x = value.x;
          return { time: value.time };
        },
        confirmSubmission: () => snapshot.complete,
        readCameraFrame: () => ({ eyeZ: camera.position.z, aspect: camera.aspect }),
        dispose() {
          mesh.geometry.dispose();
          mesh.material.dispose();
          disposed = true;
        },
      };
    },
  });
  const receive = createPictureWorkerHost({
    post: receipt => observations.push({ receipt, draws: draws.splice(0) }),
    prepare: async input => (pipeline = await prepareThreePicture({ ...input, waitForWavePlan: () => planAvailable.promise }, loadRecipe)),
  });
  const preparation = receive(message('prepare-picture', {
    surface,
    recipe: { module: './mock-recipe.js', data: {} },
    quality: { contextAttributes, graph: { ao: true, bloom: true } },
    viewport: { width: 8, height: 8, pixelRatio: 1 },
  }));
  planAvailable.resolve({ wave: 12 });
  await startedActionPreparation.promise;
  assert.deepEqual(observations, []);
  finishActionPreparation.resolve();
  await preparation;
  assert.deepEqual(contextRequests, [{ type: 'webgl2', options: { ...contextAttributes, depth: false } }]);
  assert.equal(contextAttributes.depth, true);
  assert.equal(preparedReserve, true);
  assert.equal(observations[0].receipt.status, 'prepared');
  assert.equal(pipeline.readSubmittedCameraFrame(1), null);
  receive(message('draw-picture', { sequence: 1, snapshot: { x: 1, time: 5, complete: true } }));
  const accepted = observations[1];
  assert.equal(accepted.receipt.status, 'submitted');
  assert.deepEqual(pipeline.readSubmittedCameraFrame(1), { eyeZ: 5, aspect: 1 });
  assert.equal(pipeline.readSubmittedCameraFrame(2), null);
  assert.ok(accepted.draws.filter(({ count, display }) => !display && count === 36).length >= 2);
  assert.deepEqual(accepted.draws.filter(draw => draw.display), [{ display: true, count: 6 }]);
  assert.equal(accepted.draws.at(-1).display, true);
  receive(message('draw-picture', { sequence: 2, snapshot: { x: 2, time: 6, complete: false } }));
  assert.equal(observations[2].receipt.status, 'declined');
  assert.equal(observations[2].receipt.reason, 'incomplete-picture');
  assert.equal(pipeline.readSubmittedCameraFrame(1), null);
  assert.equal(pipeline.readSubmittedCameraFrame(2), null);
  assert.equal(disposed, true);
});

test('a staged viewport keeps the previous surface until the resized picture can submit', async () => {
  const { surface, draws } = mockSurface();
  const controller = new AbortController();
  const viewportCommits = [];
  let logicalViewport;
  let targetSize;
  const pipeline = await prepareThreePicture({ identity: { generation: 1 }, surface,
    recipe: { module: 'staged-resize-recipe', data: {} }, quality: { contextAttributes: {}, graph: {} },
    viewport: { width: 8, height: 8, pixelRatio: 1 }, signal: controller.signal,
  }, async () => ({
    preparePictureScene({ graph }) {
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
      camera.position.z = 5;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
      scene.add(mesh);
      return {
        scene, camera, supportsStagedResize: true,
        resize(next) {
          logicalViewport = next;
          camera.aspect = next.width / next.height;
          camera.updateProjectionMatrix();
          return true;
        },
        applySnapshot(snapshot, _sequence, _cameraControls, prepareViewport) {
          if (!snapshot.ready) {
            assert.deepEqual([surface.width, surface.height], [8, 8]);
            assert.deepEqual([graph.sceneTarget.width, graph.sceneTarget.height], [8, 8]);
            return PICTURE_ASSETS_PENDING;
          }
          if (prepareViewport) {
            assert.equal(prepareViewport(), true);
            assert.deepEqual([surface.width, surface.height], [8, 8], 'the old canvas survives HDR preparation');
            targetSize = [graph.sceneTarget.width, graph.sceneTarget.height];
          }
          return { time: 1 };
        },
        confirmSubmission: () => true,
        readCameraFrame: () => ({ aspect: camera.aspect }),
        viewportCommitted: () => viewportCommits.push([surface.width, surface.height]),
        dispose() { mesh.geometry.dispose(); mesh.material.dispose(); },
      };
    },
  }));
  try {
    assert.equal(pipeline.submit({ ready: true }, 1), true);
    assert.ok(draws.splice(0).some(({ display }) => display));
    assert.equal(pipeline.resize({ width: 16, height: 10, pixelRatio: 1 }), true);
    assert.equal(pipeline.submit({ ready: false }, 2), PICTURE_ASSETS_PENDING);
    assert.deepEqual(draws, []);
    assert.deepEqual([surface.width, surface.height], [8, 8]);
    assert.equal(pipeline.readSubmittedCameraFrame(2), null);
    assert.equal(pipeline.resize({ width: 20, height: 10, pixelRatio: 1.5 }), true);
    assert.equal(pipeline.submit({ ready: false }, 3), PICTURE_ASSETS_PENDING);
    assert.equal(pipeline.submit({ ready: true }, 3), true);
    assert.deepEqual(logicalViewport, { width: 20, height: 10, pixelRatio: 1.5 });
    assert.deepEqual(targetSize, [30, 15]);
    assert.deepEqual(viewportCommits, [[30, 15]]);
    assert.deepEqual(pipeline.readSubmittedCameraFrame(3), { aspect: 2 });
    assert.ok(draws.some(({ display }) => display));
  } finally {
    controller.abort();
  }
});

test('surface retirement disposes the Three renderer before a pending scene resolves', async () => {
  const controller = new AbortController();
  const { surface } = mockSurface();
  let start;
  let finish;
  let rendererDisposals = 0;
  let lateSceneDisposals = 0;
  const entering = new Promise(resolve => { start = resolve; });
  const pending = prepareThreePicture({ identity: { generation: 1 }, surface,
    recipe: { module: 'pending-recipe' }, quality: { contextAttributes: {}, graph: {} },
    viewport: { width: 8, height: 8, pixelRatio: 1 }, signal: controller.signal,
    invalidate: () => controller.abort(),
  }, async () => ({
    preparePictureScene({ renderer }) {
      const dispose = renderer.dispose.bind(renderer);
      renderer.dispose = () => { rendererDisposals++; dispose(); };
      start();
      return new Promise(resolve => { finish = resolve; });
    },
  }));
  await entering;
  controller.abort();
  assert.equal(rendererDisposals, 1);
  finish({ dispose() { lateSceneDisposals++; } });
  assert.equal(await pending, null);
  assert.equal(rendererDisposals, 1);
  assert.equal(lateSceneDisposals, 1);
});
