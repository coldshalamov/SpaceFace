import assert from 'node:assert/strict';
import test from 'node:test';
import { createPictureChaseCamera } from '../src/render/worker/pictureChaseCamera.js';
import { createPictureWorkerHost, PICTURE_PROTOCOL } from '../src/render/worker/pictureWorkerHost.js';
import {
  COMBAT_DRAW_PACKET_SCHEMA, COMBAT_DRAW_ROW as ROW,
  createCombatDrawPacketWriter, createSharedCombatDrawPacket,
} from '../src/runtime/combatDrawPacket.js';
import { REPRESENTATIVE_COMBAT_SCOPE } from '../src/runtime/representativeCombatActors.js';

test('worker flight acknowledges the newest viewport with the submitted projection and retires on failure', async () => {
  const original = { width: 800, height: 600, pixelRatio: 1 };
  const resized = { width: 1200, height: 600, pixelRatio: 1.5 };
  const rig = createPictureChaseCamera({ viewport: original, frameOrigin: { x: 0, z: 0 } });
  const receipts = [];
  const resizedTo = [];
  let scheduled = null;
  let draws = 0;
  let disposed = false;
  const receive = createPictureWorkerHost({
    post: receipt => receipts.push(receipt),
    requestFrame(draw) { scheduled = draw; return 1; },
    cancelFrame() { scheduled = null; },
    prepare: () => ({
      resize(viewport) {
        resizedTo.push(viewport);
        return viewport.width < 2000 && rig.resize(viewport);
      },
      submit() { draws++; return true; },
      readSubmittedCameraFrame: () => ({ aspect: rig.camera.aspect }),
      dispose() { disposed = true; },
    }),
  });
  function drawFrame() {
    const draw = scheduled;
    scheduled = null;
    draw();
  }
  const send = (type, fields) => receive({ protocol: PICTURE_PROTOCOL, type, generation: 1, sceneRevision: 1, ...fields });
  const resize = (viewportRevision, viewport, scope) => send('resize-picture', { viewportRevision, viewport, ...scope });
  const port = { postMessage() {}, close() {} };
  const descriptor = createSharedCombatDrawPacket();
  const writer = createCombatDrawPacketWriter(descriptor);
  await send('prepare-picture', { packetPort: port, admissionGeneration: 1, lifecycleGeneration: 1 });
  port.onmessage({ data: { kind: 'combatDrawShared', descriptor, epoch: 1, admissionGeneration: 1 } });
  assert.ok(writer.write({
    admissionGeneration: 1, lifecycleGeneration: 1, epoch: 1, schema: COMBAT_DRAW_PACKET_SCHEMA,
    contentVersion: 1, scope: REPRESENTATIVE_COMBAT_SCOPE, coverageTick: 1,
    gameplayCommit: 2, physicsCommit: 2, playerId: 1,
    timeOrigin: performance.timeOrigin, monotonicMs: performance.now(), simTime: 1 / 60,
    resolvedInputSequence: 1, outcomeSequence: 1,
  }, ({ rows }) => {
    rows[ROW.ID] = 1;
    rows[ROW.BIRTH_GENERATION] = 1;
    rows[ROW.BIRTH_TICK] = 1;
    rows[ROW.VISUAL_KEY] = 1_000_000_000;
    rows[ROW.RADIUS] = 12;
    return { rowCount: 1 };
  }) > 0);
  send('draw-picture', { sequence: 1 });
  send('start-picture-flight', { sequence: 2, timeScale: 0, coverageTimeoutMs: 500 });
  drawFrame();
  const previous = receipts.at(-1).packetReceipt;
  assert.equal(previous.viewportRevision, undefined);
  assert.equal(previous.cameraFrame.aspect, 4 / 3);

  resize(1, original);
  resize(2, resized);
  resize(1, original);
  resize(3, original, { sceneRevision: 2 });
  resize(3, { ...original, pixelRatio: 0 });
  assert.deepEqual(resizedTo, []);
  assert.equal(previous.cameraFrame.aspect, 4 / 3);
  drawFrame();
  assert.deepEqual(resizedTo, [resized]);
  assert.equal(receipts.at(-1).status, 'flight-camera');
  assert.equal(receipts.at(-1).packetReceipt.viewportRevision, 2);
  assert.equal(receipts.at(-1).packetReceipt.cameraFrame.aspect, 2);
  assert.equal(previous.cameraFrame.aspect, 4 / 3);

  resize(2, original);
  const receiptCount = receipts.length;
  drawFrame();
  assert.equal(receipts.length, receiptCount);
  assert.deepEqual(resizedTo, [resized]);
  assert.equal(draws, 3, 'an unchanged paused picture does not submit after a stale resize');

  resize(3, { ...resized, width: 3000 });
  drawFrame();
  assert.equal(receipts.at(-1).status, 'invalidated');
  assert.equal(receipts.at(-1).reason, 'viewport-resize-failed');
  assert.equal(draws, 3, 'a rejected resize does not submit the previous viewport');
  assert.equal(disposed, true);
  assert.equal(scheduled, null);
});
