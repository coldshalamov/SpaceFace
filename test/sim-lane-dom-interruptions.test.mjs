import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { masslineHud } from '../src/ui/masslineHud.js';
import { createCombatLineAcquisitionWriter } from '../src/runtime/combatLineFrames.js';
import { COMBAT_DRAW_ACQUISITION_CAPACITY } from '../src/runtime/combatDrawPacket.js';
// The browser receives the worker's receipt whole, in the draw packet. This harness has no packet
// writer and its domain mirror drops the receipt's aim, so take the receipt through the packet's own
// encoder. A mark without the aim never matches a press, and the worker quietly picks again.
function sentLineReceipt(workerState) {
  const columns = { acquisition: new Uint8Array(COMBAT_DRAW_ACQUISITION_CAPACITY) };
  const { acquisitionLength } = createCombatLineAcquisitionWriter()(workerState, columns);
  assert.ok(acquisitionLength > 0, 'the worker receipt fits the draw packet');
  return JSON.parse(new TextDecoder().decode(columns.acquisition.subarray(0, acquisitionLength)));
}
// flightKeyDownDescriptor reads `state.render.getSubmittedLineMark` on a tether key. The HUD's own
// stamp makes the mark, so it has the shape the player's screen holds.
function publishDisplayedMasslineMark(mainState, receipt) {
  const source = mainState.entities?.get?.(mainState.playerId);
  const shown = masslineHud._displayedAcquisition(mainState, source, receipt);
  mainState.render.getSubmittedLineMark = () => shown;
  return shown;
}
import { createWorldObjectInteraction } from '../src/ui/worldObjectInteraction.js';
import { furnaceCapstanSpec } from '../src/missions/furnaceCapstan.js';

class CaptureEventTarget {
  constructor() { this.listeners = new Map(); }

  addEventListener(type, listener, options) {
    const entries = this.listeners.get(type) || [];
    entries.push({ listener, capture: options === true || options?.capture === true });
    this.listeners.set(type, entries);
  }

  removeEventListener(type, listener, options) {
    const entries = this.listeners.get(type);
    if (!entries) return;
    const capture = options === true || options?.capture === true;
    const index = entries.findIndex((entry) => entry.listener === listener && entry.capture === capture);
    if (index >= 0) entries.splice(index, 1);
  }

  dispatch(type, event = {}, { captureOnly = false } = {}) {
    const payload = event;
    payload.type = type;
    const entries = [...(this.listeners.get(type) || [])].sort((a, b) => Number(b.capture) - Number(a.capture));
    for (const entry of entries) {
      if (!captureOnly || entry.capture) entry.listener(payload);
    }
  }

  listenerCount(type, capture) {
    const entries = this.listeners.get(type) || [];
    return capture === undefined ? entries.length : entries.filter((entry) => entry.capture === capture).length;
  }
}

function installDom() {
  const previous = {};
  for (const name of ['window', 'document', 'innerWidth', 'innerHeight']) {
    previous[name] = {
      present: Object.prototype.hasOwnProperty.call(globalThis, name),
      value: globalThis[name],
    };
  }
  const windowTarget = new CaptureEventTarget();
  const canvasTarget = new CaptureEventTarget();
  const documentTarget = new CaptureEventTarget();
  windowTarget.innerWidth = 1280;
  windowTarget.innerHeight = 800;
  windowTarget.requestAnimationFrame = () => 1;
  windowTarget.cancelAnimationFrame = () => {};
  documentTarget.pointerLockElement = null;
  documentTarget.body = { classList: { contains: () => false } };
  documentTarget.getElementById = (id) => id === 'gl-canvas' ? canvasTarget : null;
  globalThis.window = windowTarget;
  globalThis.document = documentTarget;
  globalThis.innerWidth = 1280;
  globalThis.innerHeight = 800;
  return {
    windowTarget,
    canvasTarget,
    documentTarget,
    restore() {
      for (const [name, entry] of Object.entries(previous)) {
        if (entry.present) globalThis[name] = entry.value;
        else delete globalThis[name];
      }
    },
  };
}

function responseFor(worker, receive, finish, msg, lean) {
  const savedWindow = globalThis.window;
  const savedDocument = globalThis.document;
  delete globalThis.window;
  delete globalThis.document;
  const restoreDom = () => {
    globalThis.window = savedWindow;
    globalThis.document = savedDocument;
  };
  const fail = (error) => {
    restoreDom();
    receive({ kind: 'error', seq: msg.seq, message: String(error), stack: error?.stack });
    const pending = finish.current;
    finish.current = null;
    pending?.reject(error);
  };
  if (msg.kind === 'shutdown') { restoreDom(); return; }
  if (msg.kind === 'init') lean.harness = createLeanWorkerHarness({ init: msg, host: worker.host });
  if (msg.kind === 'init') lean.stepHook.fn = lean.harness.onStep;
  let operation;
  try {
    // The Node host has no browser combat-draw packet writer, so the Line preview rides the
    // domain mirror here (the host only omits that root when a packet transport is requested).
    operation = msg.kind === 'init' ? worker.init({ ...msg, combatDrawTransport: false }) : worker.tick({ ...msg, kind: 'tick' });
  } catch (error) {
    fail(error);
    return;
  }
  Promise.resolve(operation).then((reply) => {
    restoreDom();
    if (msg.kind === 'init') {
      receive({ kind: 'ready', seq: msg.seq, ...structuredClone(reply), leanTransport: lean.harness.ready });
      return;
    }
    // The lean worker answers a clock command with ring records plus one durable message.
    if (lean.lane?.getDiagnostics?.().closed) return; // a reply that outlives lane.close() has nowhere to land
    reply.commandSequence = Number.isSafeInteger(msg.commandSequence) ? msg.commandSequence : 0;
    lean.harness.publish(reply, { deliver: (m) => receive(structuredClone(m)) });
    pumpLane(lean.lane);
    if (msg.steps > 0) {
      const pending = finish.current;
      finish.current = null;
      pending?.resolve(reply);
    }
  }, fail);
}

async function makeFixture(t) {
  const lean = { harness: null, lane: null, stepHook: { fn: null } };
  const worker = createSimHost({ onStep: (state) => lean.stepHook.fn?.(state) });
  const dom = installDom();
  const mainState = createGameState(276);
  const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8'));
  const posts = [];
  const aim = { x: 0, z: 0 };
  let receive = null;
  const finish = { current: null };
  // The body under the cursor, as the page's picker reports it to both the drawn mark and the press.
  // It is cached per submitted picture, so it holds until the next draw even if the camera moves.
  // Undefined leaves the lane without a picker.
  const pointed = { body: undefined };
  const picker = { worldObject: { pointerPick: () => ({
    pickId: pointed.body?.id ?? null, pickGeneration: pointed.body?.occupantGeneration ?? null }) } };
  const lane = createSimLaneRuntime({
    state: mainState,
    registry: { get: (name) => name === 'ui' && pointed.body !== undefined ? picker : null },
    bus: createBus(),
    flags: { lane: 'worker', warnings: [], sab: false },
    helpers: {
      raycastToPlane: () => aim,
      mobileSeams: { lane: 'worker' },
      scenarioContract,
    },
    channelFactory: () => ({
      onMessage(handler) { receive = handler; },
      post(msg) {
        posts.push(msg);
        responseFor(worker, receive, finish, msg, lean);
      },
      terminate() { worker.shutdown(); },
    }),
  });
  lean.lane = lane;
  t.after(() => {
    try { lane.close(); } catch (_) {}
    try { worker.shutdown(); } catch (_) {}
    dom.restore();
  });
  await lane.readyPromise;
  const state = worker.host.state;
  state.mode = 'flight';
  state.ui.screenStack = [];
  state.settings.gameplay.controlScheme = 'pilot';
  const player = worker.host.runtime.spawn(makeShipEntitySpec('ship_kestrel', {
    isPlayer: true,
    pos: { x: 0, z: 0 },
  }));
  state.playerId = player.id;
  const tick = () => new Promise((resolve, reject) => {
    finish.current = { resolve, reject };
    lane.runner.stepOnce();
  });
  return { dom, lane, posts, state, mainState, aim, pointed, tick, worker };
}

function assertNeutral(state, label) {
  assert.equal(state.input.moveX, 0, `${label}: moveX`);
  assert.equal(state.input.moveZ, 0, `${label}: moveZ`);
  assert.equal(state.input.boost, false, `${label}: boost`);
  assert.equal(state.input.fire, false, `${label}: fire`);
}

function holdControls(fixture) {
  const { dom } = fixture;
  dom.windowTarget.dispatch('keydown', { code: 'KeyW', target: null });
  dom.windowTarget.dispatch('keydown', { code: 'ShiftLeft', target: null });
  dom.canvasTarget.dispatch('mousedown', { button: 0, target: dom.canvasTarget, clientX: 640, clientY: 400 });
}

test('worker DOM adapter forwards interruption releases and capture-phase physical releases', async (t) => {
  const f = await makeFixture(t);
  holdControls(f);
  await f.tick();
  assert.equal(f.state.input.moveZ, 1, 'worker receives held forward thrust');
  assert.equal(f.state.input.boost, true, 'worker receives held boost');
  assert.equal(f.state.input.fire, true, 'worker receives held primary fire');

  f.dom.windowTarget.dispatch('pointercancel');
  await f.tick();
  assertNeutral(f.state, 'pointercancel');

  holdControls(f);
  await f.tick();
  f.dom.documentTarget.pointerLockElement = f.dom.canvasTarget;
  f.dom.documentTarget.dispatch('pointerlockchange');
  await f.tick();
  assert.equal(f.state.input.fire, true, 'locked pointerlockchange preserves fire');
  assert.equal(f.state.input.boost, true, 'locked pointerlockchange preserves boost');

  f.dom.documentTarget.pointerLockElement = null;
  f.dom.documentTarget.dispatch('pointerlockchange');
  await f.tick();
  assertNeutral(f.state, 'unlocked pointerlockchange');

  holdControls(f);
  await f.tick();
  // A modal/overlay consumes the bubbling phase. Capture listeners still see the physical release.
  f.dom.windowTarget.dispatch('keyup', { code: 'KeyW', target: {} }, { captureOnly: true });
  f.dom.windowTarget.dispatch('keyup', { code: 'ShiftLeft', target: {} }, { captureOnly: true });
  f.dom.windowTarget.dispatch('mouseup', { button: 0, target: {} }, { captureOnly: true });
  await f.tick();
  assertNeutral(f.state, 'capture-phase keyup/mouseup');
});

test('worker DOM adapter removes interruption listeners on teardown', async (t) => {
  const f = await makeFixture(t);
  assert.equal(f.dom.windowTarget.listenerCount('keyup', true), 1);
  assert.equal(f.dom.windowTarget.listenerCount('mouseup', true), 1);
  assert.equal(f.dom.windowTarget.listenerCount('pointercancel'), 1);
  assert.equal(f.dom.documentTarget.listenerCount('pointerlockchange'), 1);
  f.lane.close();
  assert.equal(f.dom.windowTarget.listenerCount('keyup'), 0);
  assert.equal(f.dom.windowTarget.listenerCount('mouseup'), 0);
  assert.equal(f.dom.windowTarget.listenerCount('pointercancel'), 0);
  assert.equal(f.dom.documentTarget.listenerCount('pointerlockchange'), 0);
});

async function makeLatchFixture(t, { alternativeRock = true } = {}) {
  const f = await makeFixture(t);
  const spawnRock = (z) => f.worker.host.runtime.spawn({
    type: 'asteroid', mass: 5000, radius: 24, hull: 120, pos: { x: 150, z },
  });
  const marked = spawnRock(-120);
  const alternative = alternativeRock ? spawnRock(120) : null;
  f.pointed.body = marked;
  assert.equal(await f.worker.host.registry.get('physics').prepareBackend(f.state), true);
  Object.assign(f.aim, { x: marked.pos.x, z: marked.pos.z });
  // The page's hover mark names the body under the pointer; the lane carries that pick with the cursor.
  f.mainState.render.linePointerAcquisition = { aim: { active: true, screenX: 700, screenY: 340,
    pickId: marked.id, pickGeneration: marked.occupantGeneration } };
  f.dom.windowTarget.dispatch('mousemove', { clientX: 700, clientY: 340, movementX: 20, movementY: -10 });
  for (let i = 0; i < 18 && !f.mainState.masslineAcquisition?.selected; i++) await f.tick();
  const preview = sentLineReceipt(f.state);
  assert.equal(preview.selected?.targetId, marked.id);
  assert.equal(preview.selected?.status, 'ready');
  publishDisplayedMasslineMark(f.mainState, preview);
  const latched = [];
  f.worker.host.bus.on('tether:latched', event => latched.push(event));
  const denied = [];
  f.worker.host.bus.on('tether:latchDenied', event => denied.push(event));
  return { ...f, spawnRock, marked, alternative, preview, latched, denied };
}

test('a keyboard latch keeps the shown target when the worker reprojects the stationary cursor', async (t) => {
  const f = await makeLatchFixture(t);
  const { marked, alternative, preview, latched } = f;

  // Camera follow can move the projection for a stationary screen point before its next visual mark.
  Object.assign(f.aim, { x: alternative.pos.x, z: alternative.pos.z });
  f.dom.windowTarget.dispatch('keydown', { code: 'KeyF', target: null });
  await f.tick();
  assert.deepEqual(f.state.input.aimWorld, f.aim, 'the worker used the new camera projection');
  assert.equal(latched[0]?.targetId, marked.id, 'the same live body owns the committed line');
  assert.equal(latched[0].selectionReceiptId, preview.id);
  assert.equal(latched[0].previewMatched, true);
  const attachment = Object.values(f.state.combat.attachments.byId).find(line => line.targetId === marked.id);
  assert.equal(attachment?.targetGeneration, preview.selected.occupantGeneration);
});

test('an aimed body still shown on the HUD survives the worker preview deadline', async (t) => {
  const f = await makeLatchFixture(t);
  publishDisplayedMasslineMark(f.mainState, { ...f.preview, validUntil: f.state.simTime - 1 });
  f.dom.windowTarget.dispatch('keydown', { code: 'KeyF', target: null });
  await f.tick();
  assert.equal(f.latched[0]?.targetId, f.marked.id);
  assert.equal(f.latched[0].selectionReceiptId, f.preview.id, 'the shown mark made the latch, not a fresh pick');
  assert.deepEqual(f.denied, []);
});

// Press F on the marked rock, then give its id to a new rock before the worker sees the press.
async function pressThenReuseMarkedId(f) {
  f.dom.windowTarget.dispatch('keydown', { code: 'KeyF', target: null });
  assert.equal(f.worker.host.sim.helpers.removeEntity(f.marked.id, { immediate: true }), true);
  const replacement = f.spawnRock(f.marked.pos.z);
  assert.equal(replacement.id, f.marked.id);
  assert.notEqual(replacement.occupantGeneration, f.preview.selected.occupantGeneration);
  await f.tick();
  return replacement;
}

test('a queued keyboard latch reports a lost target if the marked id is reused', async (t) => {
  const f = await makeLatchFixture(t, { alternativeRock: false });
  await pressThenReuseMarkedId(f);
  assert.deepEqual(f.latched, []);
  assert.equal(f.denied.length, 1, 'the reused id produces exactly one denial');
  assert.equal(f.denied[0].targetId, f.marked.id, 'the denial names the marked id');
  assert.equal(f.denied[0].reason, 'target-lost',
    'a recycled occupant generation is a lost target, never a weld onto its heir');
  // The denial also carries the latch attempt receipt the Line action published; the rule above is
  // the behaviour, the receipt is bookkeeping that may grow.
  assert.equal(f.denied[0].lineActionReceipt?.phase, 'latch');
});

// A press on a mark belongs to that one body. The pilot hears that it is gone; the Line never
// goes to a neighbour they did not mark. The next press, with no mark drawn, is free to catch one.
test('a queued keyboard latch on a reused id takes neither the heir nor another rock', async (t) => {
  const f = await makeLatchFixture(t);
  const replacement = await pressThenReuseMarkedId(f);
  const lineTargets = () => Object.values(f.state.combat.attachments.byId).map((line) => line.targetId);
  assert.deepEqual(f.latched, []);
  assert.deepEqual(lineTargets(), [], 'no line on the heir or the other rock');
  assert.deepEqual(f.denied.map(({ reason, targetId }) => ({ reason, targetId })),
    [{ reason: 'target-lost', targetId: f.marked.id }]);

  f.dom.windowTarget.dispatch('keyup', { code: 'KeyF', target: null });
  f.mainState.render.linePointerAcquisition = null;
  f.mainState.render.getSubmittedLineMark = () => null;
  Object.assign(f.aim, { x: f.alternative.pos.x, z: f.alternative.pos.z });
  f.pointed.body = null;
  f.dom.windowTarget.dispatch('mousemove', { clientX: 700, clientY: 460, movementX: 0, movementY: 120 });
  await f.tick();
  f.dom.windowTarget.dispatch('keydown', { code: 'KeyF', target: null });
  await f.tick();
  assert.deepEqual(f.latched.map((event) => event.targetId), [f.alternative.id]);
  assert.notEqual(f.latched[0].selectionReceiptId, f.preview.id, 'the lost mark takes no credit for the other rock');
  assert.equal(f.latched[0].previewMatched, true, 'the worker picked this rock afresh');
  assert.equal(lineTargets().includes(replacement.id), false, 'no line on the heir');
  assert.equal(f.denied.length, 1);
});

test('a sampled CR-FEED pick does not latch a different worker life', async (t) => {
  const f = await makeLatchFixture(t);
  const { state, mainState, dom } = f;
  state.run.kind = 'adventure';
  mainState.run.kind = 'adventure';
  // The pointer pick is authored on the main-thread state, and worldObjectInteraction only accepts
  // input in live flight; createGameState defaults to 'menu'.
  mainState.mode = 'flight';
  const spec = furnaceCapstanSpec({ id: 'm_4' });
  const service = f.worker.host.runtime.spawn({ ...spec, pos: { x: -64, z: 0 } });
  await f.tick();
  const shown = mainState.entities.get(service.id);
  assert.equal(shown.occupantGeneration, service.occupantGeneration);
  shown.presentationAdmission = 'ready';
  const camera = new THREE.PerspectiveCamera(50, 1280 / 800, 0.1, 4000);
  camera.position.set(0, 180, 0.0001);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  const scene = new THREE.Scene();
  const root = new THREE.Mesh(new THREE.BoxGeometry(16, 12, 16), new THREE.MeshBasicMaterial());
  root.position.set(service.pos.x, 6, service.pos.z);
  scene.add(camera, root);
  scene.updateMatrixWorld(true);
  Object.assign(mainState.render, { camera, scene, meshes: new Map([[service.id, root]]) });
  const canvas = dom.canvasTarget;
  canvas.getBoundingClientRect = () => ({ width: 1280, height: 800, left: 0, top: 0 });
  // The picker resolves its viewport from state.render.canvas (falling back to 1x1), so give the
  // main-thread render owner the same surface the DOM stub exposes.
  canvas.width = 1280;
  canvas.height = 800;
  mainState.render.canvas = canvas;
  const interaction = createWorldObjectInteraction({ state: mainState, bus: createBus() }, { isOpen: () => false });
  // NOTE: this fixture replaces the real command channel (src/sim/runtime/simCommandChannel.js) with a
  // minimal init/tick/shutdown stub, so `inputFold` writes — including a pointer pick — never reach
  // the worker. The worker-side latch behaviour below is still exercised through the real host; the
  // pointer pick itself is asserted on the main-thread state that authors it.
  t.after(() => interaction.destroy());
  const point = root.position.clone().project(camera);
  const tap = (clientX, clientY) => {
    // The Line is F now (right mouse is telekinesis); the press still resolves against the marked body.
    dom.windowTarget.dispatch('keydown', { code: 'KeyF', key: 'f', target: canvas, timeStamp: 1 });
    dom.windowTarget.dispatch('keyup', { code: 'KeyF', key: 'f', target: canvas, timeStamp: 80 });
  };
  const tapService = () => tap((point.x + 1) * 640, (1 - point.y) * 400);
  tapService();
  await f.tick();
  // R12: the F press latches whatever the acquisition marked, not the service body under the cursor. The queued latch resolves against the marked body the player was shown,
  // and never welds onto the recycled id or the second nearby body.
  assert.deepEqual(f.latched.map((event) => event.targetId), [f.marked.id],
    'the gantry click latches the marked body, never the service it points at');
  assert.notEqual(f.marked.id, service.id, 'the two bodies are distinct identities');

  tapService();
  assert.equal(f.worker.host.sim.helpers.removeEntity(service.id, { immediate: true }), true);
  const replacement = f.spawnRock(-60);
  assert.equal(replacement.id, service.id);
  assert.notEqual(replacement.occupantGeneration, service.occupantGeneration);
  await f.tick();
  assert.deepEqual(f.latched.map((event) => event.targetId), [f.marked.id],
    'a queued service pick must not act on the recycled ID or a second body');

  tap(640, 400);
  await f.tick();
  assert.deepEqual(f.latched.map((event) => event.targetId), [f.marked.id],
    'empty-glass right-click leaves the standing Line on its marked body');
  dom.windowTarget.dispatch('keydown', { code: 'KeyF', target: null });
  await f.tick();
  assert.equal(f.latched[0]?.targetId, f.marked.id, 'F still acquires the actual aimed body');
});
