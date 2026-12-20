// fh2-launch-birth: a launch confirm held through the transition must not fire at
// birth, while a steering press made at reveal answers on the first admitted tick.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { runNewGameStartTransition } from '../src/core/newGameStartTransition.js';
import { applyFlightKeyEvent, domMouseDownEvent, domMouseUpEvent, input } from '../src/systems/input.js';

class FakeEventTarget {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(listener);
  }
  removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); }
}

function installFakeDom() {
  const previous = {};
  for (const name of ['window', 'document', 'innerWidth', 'innerHeight', 'addEventListener', 'removeEventListener']) {
    previous[name] = {
      present: Object.prototype.hasOwnProperty.call(globalThis, name),
      value: globalThis[name],
    };
  }
  const windowTarget = new FakeEventTarget();
  windowTarget.innerWidth = 1280; windowTarget.innerHeight = 800;
  const canvasTarget = new FakeEventTarget();
  globalThis.window = windowTarget;
  globalThis.document = { getElementById: (id) => (id === 'gl-canvas' ? canvasTarget : null) };
  globalThis.innerWidth = 1280; globalThis.innerHeight = 800;
  globalThis.addEventListener = windowTarget.addEventListener.bind(windowTarget);
  globalThis.removeEventListener = windowTarget.removeEventListener.bind(windowTarget);
  return {
    canvasTarget,
    restore() {
      for (const [name, entry] of Object.entries(previous)) {
        if (entry.present) globalThis[name] = entry.value; else delete globalThis[name];
      }
    },
  };
}

function makeState(bindings) {
  return {
    mode: 'menu',
    playerId: 1,
    entities: new Map(),
    simTime: 0,
    tick: 0,
    ui: {},
    world: { currentSectorId: 'birth' },
    input: {
      blocked: false,
      pointerScreen: { x: 0, y: 0, active: false },
      mouseNdc: { x: 0, y: 0 },
      aimWorld: { x: 0, z: 0, active: false },
      actions: {},
    },
    settings: {
      gameplay: { controlScheme: 'pilot' },
      controls: { bindings, gamepad: { enabled: false }, touch: { enabled: false } },
    },
  };
}

function makeHost(bindings) {
  const host = Object.create(input);
  const state = makeState(bindings);
  host.init({ state, bus: createBus(), helpers: {} });
  return { host, state };
}

function tick(host, state) {
  state.tick += 1;
  host.update(1 / 60, state);
  return state.input;
}

// Drive the real transition promise with one delayed stage (authored library);
// prepareRun is where the live route resets fresh-run systems, input included.
async function launchWithDelayedStage(host, state) {
  const guard = createRunTransitionGuard();
  const token = guard.begin('new-game');
  let releaseStage;
  const stage = new Promise((resolve) => { releaseStage = resolve; });
  const transition = runNewGameStartTransition({
    guard,
    token,
    prepareRun: async () => { host.newGame(); },
    waitForLibrary: () => stage,
    waitForVisuals: async () => true,
    enterFlight: () => { state.mode = 'flight'; },
  });
  // Let the transition run to its delayed stage, then prove flight is not admitted yet.
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(state.mode, 'menu', 'flight is not admitted while the stage is pending');
  releaseStage(true);
  const result = await transition;
  assert.equal(result.enteredFlight, true);
  assert.equal(state.mode, 'flight');
}

test('a held Space confirm (rebound to fire) stays cold at birth until released and re-pressed', async () => {
  const dom = installFakeDom();
  try {
    const { host, state } = makeHost({ fire: ['Space'] });
    // Outgoing context: Space lands on the focused Launch button (blocked), finger stays down.
    applyFlightKeyEvent(host, { code: 'Space', pressed: true, blocked: true });
    await launchWithDelayedStage(host, state);
    // OS repeats for the still-held confirm arrive unblocked in the new flight.
    applyFlightKeyEvent(host, { code: 'Space', pressed: true, repeat: true });
    let inp = tick(host, state);
    assert.equal(inp.fire, false, 'the gun stays cold while the launch confirm is still held');
    // Release, then a genuine press fires.
    applyFlightKeyEvent(host, { code: 'Space', pressed: false });
    inp = tick(host, state);
    assert.equal(inp.fire, false);
    applyFlightKeyEvent(host, { code: 'Space', pressed: true });
    inp = tick(host, state);
    assert.equal(inp.fire, true, 'a fresh press after release fires');
    host.destroy();
  } finally { dom.restore(); }
});

test('a held confirm rebound to a continuous verb (boost) does not re-arm on repeats at birth', async () => {
  const dom = installFakeDom();
  try {
    const { host, state } = makeHost({ boost: ['Space'] });
    applyFlightKeyEvent(host, { code: 'Space', pressed: true, blocked: true });
    await launchWithDelayedStage(host, state);
    applyFlightKeyEvent(host, { code: 'Space', pressed: true, repeat: true });
    const inp = tick(host, state);
    assert.equal(inp.boost, false, 'repeats of the held launch confirm must not become boost at birth');
    applyFlightKeyEvent(host, { code: 'Space', pressed: false });
    applyFlightKeyEvent(host, { code: 'Space', pressed: true });
    assert.equal(tick(host, state).boost, true, 'a fresh press after release boosts');
    host.destroy();
  } finally { dom.restore(); }
});

test('a steering press at reveal answers on the first admitted tick while confirm is still held', async () => {
  const dom = installFakeDom();
  try {
    const { host, state } = makeHost({ fire: ['Space'] });
    applyFlightKeyEvent(host, { code: 'Space', pressed: true, blocked: true });
    await launchWithDelayedStage(host, state);
    applyFlightKeyEvent(host, { code: 'Space', pressed: true, repeat: true });
    applyFlightKeyEvent(host, { code: 'KeyW', pressed: true });
    const inp = tick(host, state);
    assert.equal(inp.fire, false, 'gun cold');
    assert.equal(inp.moveZ, 1, 'thrust responds immediately on the first admitted tick');
    host.destroy();
  } finally { dom.restore(); }
});

test('continue admission fences a fire key armed in the outgoing context', async () => {
  const dom = installFakeDom();
  try {
    const { host, state } = makeHost({ fire: ['Space'] });
    // Unblocked outgoing press (no button under the key): the key is armed in the map.
    applyFlightKeyEvent(host, { code: 'Space', pressed: true });
    applyFlightKeyEvent(host, { code: 'KeyW', pressed: true });
    // Exercise the live restore hook, including a steering press during the handoff.
    host.bus.emit('save:restoring', {});
    applyFlightKeyEvent(host, { code: 'KeyW', pressed: false });
    applyFlightKeyEvent(host, { code: 'KeyW', pressed: true });
    host.bus.emit('save:loaded', {});
    state.mode = 'flight';
    applyFlightKeyEvent(host, { code: 'Space', pressed: true, repeat: true });
    let inp = tick(host, state);
    assert.equal(inp.fire, false, 'the outgoing fire hold does not shoot at birth');
    assert.equal(inp.moveZ, 1, 'a fresh press during Continue survives the seat commit');
    applyFlightKeyEvent(host, { code: 'Space', pressed: false });
    applyFlightKeyEvent(host, { code: 'Space', pressed: true });
    inp = tick(host, state);
    assert.equal(inp.fire, true, 'a fresh press after release fires');
    host.destroy();
  } finally { dom.restore(); }
});

test('a held LMB launch click does not fire at birth; a fresh canvas press does', async () => {
  const dom = installFakeDom();
  try {
    const { host, state } = makeHost({});
    // The launch click lands on the UI button, not the flight canvas — and stays held
    // through the veil (no mouseup until the flight is revealed).
    domMouseDownEvent(host, { button: 0, offCanvas: true, clientX: 640, clientY: 400 });
    await launchWithDelayedStage(host, state);
    assert.equal(tick(host, state).fire, false, 'no birth shot from the held launch click');
    domMouseUpEvent(host, { button: 0 });
    domMouseDownEvent(host, { button: 0, clientX: 640, clientY: 400 });
    assert.equal(tick(host, state).fire, true, 'a fresh canvas press fires');
    domMouseUpEvent(host, { button: 0 });
    assert.equal(tick(host, state).fire, false);
    host.destroy();
  } finally { dom.restore(); }
});
