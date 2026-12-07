import { stageLoadSession } from '../src/render/loadSession.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { observePlayerLineResponse, readLineAimPoints } from '../scripts/lib/playerLineResponseEvidence.mjs';

test('the public cursor aims at visible world bodies and prefers the committed actor pose', () => {
  const player = { id: 1, type: 'ship', pos: { x: 0, z: 20 } };
  const committed = { id: 2, type: 'asteroid', pos: { x: 20, z: 30 } };
  const farther = { id: 3, type: 'ship', pos: { x: 70, z: 65 } };
  const props = [player, farther, { ...committed, pos: { x: 10, z: 25 } },
    { id: 4, type: 'projectile', pos: { x: 5, z: 10 } },
    { id: 5, type: 'asteroid', pos: { x: 150, z: 10 } }];
  const page = {
    document: { getElementById: () => ({ getBoundingClientRect: () => ({ x: 10, y: 20, width: 100, height: 100 }) }) },
    SF: {
      state: { playerId: 1, entities: new Map(props.map(entity => [entity.id, entity])),
        render: { combatActors: { entities: new Map([[committed.id, committed]]) } } },
      registry: new Map([['render', { worldToScreen: ({ x, z }) => ({ x, y: z, onScreen: true }) }]]),
    },
  };
  assert.deepEqual(readLineAimPoints(null, page).map(({ x, y }) => [x, y]), [[30, 50], [80, 85]]);
});

function makeFlight() {
  let now = 100;
  let keydown;
  let timeout;
  let line = null;
  let readyMark = true;
  let originalCalls = 0;
  const elements = new Map();
  const player = { id: 1, alive: true, occupantGeneration: 7 };
  const world = { currentSectorId: 'arena', enterSerial: 3, frameOrigin: { x: 200, z: -300 } };
  const render = stageLoadSession({ 'paint.firstPlayableFrameAt': 10, admissionRunGeneration: 4, worldSubmittedFrames: 20, camera: {},
    getSubmittedLineMark() {
      return readyMark ? { submittedPicture: true, displayed: true, sourceId: 1, sourceGeneration: 7,
        selected: { status: 'ready', targetId: 22, occupantGeneration: 3 } } : null;
    },
  });
  const state = { mode: 'flight', timeScale: 1, playerId: 1, player: {}, world, render,
    run: { retireToken: 10 }, entities: new Map([[player.id, player]]) };
  const frame = { sequence: 1 };
  const geometry = { drawRange: { count: 18 } };
  const material = {};
  const original = function () { assert.equal(this, mesh); originalCalls++; };
  const mesh = { geometry, material, visible: false, onAfterRender: original };
  const cable = { mesh, centerline: { count: 4, x: [0, 2, 4, 8], z: [0, -5, -10, -20] } };
  const renderOwner = {
    renderer: {}, scene: {},
    worldToScreen(point) {
      assert.equal(point.y, 1.5);
      return { x: point.x, y: point.z + 500, onScreen: true };
    },
  };
  const vfx = { _tetherCable: cable, readWindowRecoveryLine: () => line };
  const page = {
    SF: { state, registry: new Map([['render', renderOwner], ['vfx', vfx]]),
      loop: { getPresentationFrame: () => frame } },
    document: { visibilityState: 'visible', getElementById: id => elements.get(id) ?? null },
    performance: { now: () => now },
    addEventListener(type, fn, capture) {
      assert.equal(type, 'keydown');
      assert.equal(capture, true);
      keydown = fn;
    },
    removeEventListener(type, fn, capture) {
      assert.equal(type, 'keydown');
      assert.equal(fn, keydown);
      assert.equal(capture, true);
      keydown = undefined;
    },
    setTimeout(fn) { timeout = fn; return 1; },
    clearTimeout(id) { assert.equal(id, 1); timeout = undefined; },
  };
  return {
    page, frame, state, elements, mesh, cable, renderOwner,
    capture(options) { return observePlayerLineResponse(options, page); },
    press({ at = 106, ...event } = {}) {
      now = at;
      keydown?.({ isTrusted: true, code: 'Space', ctrlKey: true, timeStamp: at, ...event });
    },
    mark(ready) { readyMark = ready; },
    attach(life = 3) { line = { id: 41, source: player.id, sourceLife: 7, target: 22, targetLife: life }; mesh.visible = true; },
    draw(camera = render.camera) { mesh.onAfterRender(renderOwner.renderer, renderOwner.scene, camera, geometry, material); },
    submit(at) {
      now = at;
      render.worldSubmittedFrames++;
      page.__SF_WORLD_DRAW_WITNESS__?.(render);
    },
    expire() { timeout?.(); },
    assertActive() { assert.ok(keydown && timeout && page.__SF_WORLD_DRAW_WITNESS__); },
    assertCleaned() {
      assert.equal(keydown, undefined);
      assert.equal(timeout, undefined);
      assert.equal(mesh.onAfterRender, original);
      assert.equal(page.__SF_WORLD_DRAW_WITNESS__, undefined);
    },
    originalCalls: () => originalCalls,
  };
}

test('only the on-screen, accepted player Line mesh follows the trusted latch edge', async () => {
  const f = makeFlight();
  assert.deepEqual(f.capture({ code: 'Space', control: true }), { status: 'armed', code: 'Space', control: true });
  const response = f.capture({ mode: 'read' });
  f.press({ isTrusted: false });
  f.press({ ctrlKey: false });
  f.press({ timeStamp: 99 });
  f.draw();
  f.submit(108);
  f.assertActive();

  f.press({ at: 110, timeStamp: 109 });
  f.state.player.tether = { active: true };
  f.frame.sequence++;
  f.submit(111);
  f.assertActive();

  f.attach();
  f.frame.sequence++;
  f.draw({});
  f.submit(112);
  f.assertActive();
  f.draw();
  f.frame.sequence++;
  f.submit(114); // This accepted picture did not draw the core.
  f.assertActive();

  f.cable.lastRemote = true;
  f.frame.sequence++;
  f.draw();
  f.submit(117);
  f.assertActive();
  f.cable.lastRemote = false;

  const project = f.renderOwner.worldToScreen;
  f.renderOwner.worldToScreen = () => ({ x: -200, y: -50, onScreen: false });
  f.frame.sequence++;
  f.draw();
  f.submit(119);
  f.assertActive();

  f.renderOwner.worldToScreen = project;
  f.frame.sequence++;
  f.draw();
  f.submit(121);
  const result = await response;
  assert.equal(result.status, 'submitted');
  assert.equal(result.inputAtMs, 109);
  assert.equal(result.inputToWorldSubmitMs, 12);
  assert.equal(result.worldFrame, 27);
  assert.equal(result.sequence, f.frame.sequence);
  assert.equal(result.attachmentId, 41);
  assert.equal(result.targetId, 22);
  assert.equal(result.targetLife, 3);
  assert.deepEqual(result.screenPoint, { x: 204, y: 190 });
  assert.equal(f.originalCalls(), 6);
  f.assertCleaned();
});

test('public F samples only the ready mark on that keydown and the matching rendered target life', async () => {
  const f = makeFlight();
  f.mark(false);
  assert.equal(f.capture({ mode: 'ready' }), false);
  assert.deepEqual(f.capture(), { status: 'unavailable', reason: 'no-displayed-latch-target' });
  f.mark(true);
  assert.equal(f.capture({ mode: 'ready' }), true);
  f.capture();
  f.press({ code: 'KeyF', ctrlKey: false });
  f.mark(false); // The draw can retire the preview once the cable exists.
  f.attach(4);
  f.draw();
  f.submit(107);
  f.assertActive();
  f.frame.sequence++;
  f.attach(3);
  f.draw();
  f.submit(108);
  assert.equal((await f.capture({ mode: 'read' })).inputToWorldSubmitMs, 2);
  f.assertCleaned();

  const lost = makeFlight();
  lost.capture();
  lost.mark(false);
  lost.press({ code: 'KeyF', ctrlKey: false });
  assert.deepEqual(await lost.capture({ mode: 'read' }),
    { status: 'unavailable', reason: 'no-displayed-latch-target-at-input' });
  lost.assertCleaned();
});

test('does not attribute a Line created before the sampled edge to that edge', async () => {
  const f = makeFlight();
  f.capture({ code: 'Space', control: true });
  f.attach();
  f.press();
  assert.deepEqual(await f.capture({ mode: 'read' }), { status: 'unavailable', reason: 'line-already-present' });
  f.assertCleaned();
});

test('declines an already covered flight and refuses a hold that covers the response', async () => {
  const f = makeFlight();
  f.elements.set('sf-world-hold', {});
  assert.deepEqual(f.capture(), { status: 'unavailable', reason: 'flight-not-visible' });
  f.elements.delete('sf-world-hold');
  f.capture({ code: 'Space', control: true });
  f.press();
  f.attach();
  f.draw();
  f.elements.set('sf-world-hold', {});
  f.submit(110);
  assert.deepEqual(await f.capture({ mode: 'read' }), { status: 'unavailable', reason: 'flight-covered-at-response' });
  f.assertCleaned();
});

test('late submission times out and a pending read can be cancelled', async () => {
  const f = makeFlight();
  const cadence = () => {};
  f.page.__SF_WORLD_DRAW_WITNESS__ = cadence;
  assert.deepEqual(f.capture(), { status: 'unavailable', reason: 'draw-witness-in-use' });
  assert.equal(f.page.__SF_WORLD_DRAW_WITNESS__, cadence);
  delete f.page.__SF_WORLD_DRAW_WITNESS__;

  f.capture({ code: 'Space', control: true, timeoutMs: 10 });
  f.press();
  f.attach();
  f.draw();
  f.submit(111); // The main task reaches submit before a queued timeout can run.
  assert.deepEqual(await f.capture({ mode: 'read' }), { status: 'timeout', reason: 'no-submitted-line' });
  f.assertCleaned();

  const next = makeFlight();
  next.capture();
  const pending = next.capture({ mode: 'read' });
  assert.deepEqual(await next.capture({ mode: 'cancel' }), { status: 'cancelled' });
  assert.deepEqual(await pending, { status: 'cancelled' });
  next.assertCleaned();
});
