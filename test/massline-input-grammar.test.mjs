import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { sampleLaneCameraFrame } from '../src/core/simLaneMain.js';
import { applyLaneCameraFrame } from '../src/core/simLaneCommands.js';
import { createFlightActionLedger } from '../src/runtime/flightActionLedger.js';
import {
  PROFILE_SETTINGS_KEY,
  bootstrapProfileSettingsBeforeRegistry,
} from '../src/core/graphicsProfileBootstrap.js';
import { save } from '../src/save/saveSystem.js';
import { input, applyFlightKeyEvent } from '../src/systems/input.js';
import { DEFAULTS } from '../src/data/inputBindingLabels.js';
import { captureDisplayedLineIdentity, flightKeyDownDescriptor, flightMouseDownDescriptor, padIsMoving, uiOwnsFlightPad } from '../src/core/inputCapture.js';
import { shouldNeutralizeFlightInput } from '../src/data/inputCapturePredicates.js';
import { createGamepad } from '../src/systems/gamepad.js';
import { createLaneTouchReducer } from '../src/systems/mobile/laneTouchReducer.js';

const DT = 1 / 60;

function makeState(settings = createGameState(47).settings) {
  const player = { id: 'p', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 };
  const rock = { id: 'rock', alive: true, type: 'asteroid', mass: 12, pos: { x: 0, z: 100 }, vel: { x: 0, z: 0 } };
  return {
    mode: 'flight',
    playerId: 'p',
    simTime: 0,
    tick: 0,
    ui: { screenStack: [] },
    settings,
    nav: {},
    player: {
      tether: { active: false, targetId: null, strain: 0, load: 0, restLength: 0, phase: 'slack' },
    },
    entities: new Map([['p', player], ['rock', rock]]),
    input: {
      actions: {},
      aimWorld: { x: 0, z: 0 },
      mouseNdc: { x: 0, y: 0 },
      pointerScreen: { x: 0, y: 0, active: false },
      autoFire: false,
    },
  };
}

function makeInput(gamepad = null) {
  const host = Object.create(input);
  host._keys = Object.create(null);
  host._ndc = { x: 0, y: 0 };
  host._screen = { x: 0, y: 0, active: false };
  host._m0 = host._m1 = host._keys.KeyF = false;
  host._lastKbmMs = 0;
  host.helpers = { raycastToPlane: () => ({ x: 0, z: 0 }) };
  host.bus = { emit() {} };
  host.gamepad = gamepad;
  host.touch = null;
  return host;
}

function makeAnalogDevice(rightX = 0, rightY = 0) {
  return {
    axes: { leftX: 0, leftY: 0, rightX, rightY },
    actions: {
      massline: { held: false, pressed: false, released: false, value: 0 },
      boost: { held: false }, fire: { held: false }, mine: { held: false },
      brake: { held: false }, countermeasure: { held: false },
    },
    lastActiveTick: 0,
    lastActiveSeq: 1,
    tick() {},
    isConnected() { return true; },
  };
}

function step(host, state, ticks = 1) {
  for (let i = 0; i < ticks; i++) {
    state.tick += 1;
    state.simTime += DT;
    host.update(DT, state);
  }
}

function lineKey(host, pressed, timeStamp) {
  const event = { code: 'KeyF', timeStamp };
  host.ingestLaneDomEvent(pressed ? flightKeyDownDescriptor(host.state, event)
    : { ...event, type: 'keyup', pressed: false });
}

test('new profiles: F operates the Line, Shift boosts, and these defaults stay collision-free', () => {
  const fresh = createGameState(47);
  assert.equal(fresh.settings.controls.masslineBindingProfile, 'space-v1');
  for (const [schemeName, scheme] of Object.entries(DEFAULTS.SCHEMES)) {
    assert.deepEqual(scheme.tether, ['KeyF'], `${schemeName} tether`);
    assert.deepEqual(scheme.boost, ['ShiftLeft', 'ShiftRight'], `${schemeName} boost`);
    for (const [action, codes] of Object.entries(scheme)) {
      if (action !== 'boost') assert.ok(!codes.some(code => scheme.boost.includes(code)), `${schemeName}.${action} shares boost`);
      if (action !== 'tether') assert.ok(!codes.includes('KeyF'), `${schemeName}.${action} shares tether`);
    }
  }
});

test('existing profiles without overrides adopt the unified table', () => {
  const state = createGameState(47);
  const storage = {
    getItem(key) {
      if (key !== PROFILE_SETTINGS_KEY) return null;
      return JSON.stringify({
        version: 1,
        settings: {
          gameplay: { controlScheme: 'pilot', controlSchemeV2: true },
          controls: { bindings: null },
        },
      });
    },
  };

  assert.equal(bootstrapProfileSettingsBeforeRegistry(state, storage), true);
  assert.equal(state.settings.controls.masslineBindingProfile, 'space-v1');
  assert.equal(state.settings.controls.bindings, null);
  assert.equal(state.settings.controls.oneSetOfKeysVersion, 1);
});

function restoredInput(controls, route, ruleset) {
  const settings = { gameplay: { controlScheme: 'pilot', controlSchemeV2: true }, controls };
  const state = makeState();
  if (ruleset) state.run = { kind: 'survival', phase: 'active', ruleset };
  if (route === 'boot') {
    bootstrapProfileSettingsBeforeRegistry(state, {
      getItem: key => key === PROFILE_SETTINGS_KEY ? JSON.stringify({ version: 1, settings }) : null,
    });
  } else {
    const owner = Object.create(save);
    owner.state = state;
    owner._readProfileSettings = () => route === 'profile' ? structuredClone(settings) : null;
    const slot = route === 'profile'
      ? { controls: { bindings: { boost: ['KeyZ'], tether: ['KeyX'] } } }
      : settings;
    owner._restoreSettings(slot);
  }
  const host = makeInput();
  host.state = state;
  return code => {
    host.ingestLaneDomEvent({ type: 'keydown', code, pressed: true });
    step(host, state);
    const result = { boost: state.input.boost, latch: state.input.actions.massline.latch };
    host.ingestLaneDomEvent({ type: 'keyup', code, pressed: false });
    step(host, state);
    return result;
  };
}

test('old untouched keyboard profiles deliver Shift and F after boot or Continue', () => {
  const oldDefaults = [
    { bindings: null },
    { masslineBindingProfile: 'space-v1', bindings: { tether: ['Space', 'KeyF'] } },
    { masslineBindingProfile: 'space-v1', oneSetOfKeysVersion: 1, bindings: null },
  ];
  for (const ruleset of [null, 'swarm']) for (const route of ['boot', 'slot', 'profile']) {
    for (const controls of oldDefaults) {
      const press = restoredInput(controls, route, ruleset);
      assert.deepEqual(press('ShiftLeft'), { boost: true, latch: false }, route);
      assert.deepEqual(press('ShiftRight'), { boost: true, latch: false }, route);
      assert.deepEqual(press('KeyF'), { boost: false, latch: true }, route);
      assert.deepEqual(press('Space'), { boost: false, latch: false }, route);
    }
  }
});

test('R17: a saved P tether seat is a player remap and survives migration', () => {
  for (const route of ['boot', 'slot', 'profile']) {
    const custom = restoredInput({ bindings: { tether: ['KeyP'] } }, route);
    assert.deepEqual(custom('KeyP'), { boost: false, latch: true }, `${route}: P is a real remap, not a stock seat to erase`);
    assert.deepEqual(custom('KeyF'), { boost: false, latch: false }, `${route}: a P remap moves the keyboard seat off F`);
  }
});

test('saved custom keyboard actions and explicit unbinds survive both restore paths and modes', () => {
  for (const ruleset of [null, 'swarm']) for (const route of ['boot', 'slot', 'profile']) {
    const custom = restoredInput({ bindings: { boost: ['Space'], tether: ['KeyG'] } }, route, ruleset);
    assert.deepEqual(custom('Space'), { boost: true, latch: false }, route);
    assert.deepEqual(custom('KeyG'), { boost: false, latch: true }, route);
    assert.deepEqual(custom('ShiftLeft'), { boost: false, latch: false }, route);
    assert.deepEqual(custom('KeyF'), { boost: false, latch: false }, route);
    assert.deepEqual(custom('KeyX'), { boost: false, latch: false }, route);

    const partial = restoredInput({ bindings: { boost: ['KeyB'], tether: ['Space', 'KeyF'] } }, route, ruleset);
    assert.deepEqual(partial('KeyB'), { boost: true, latch: false }, route);
    assert.deepEqual(partial('Space'), { boost: false, latch: true }, route);

    const unbound = restoredInput({
      masslineBindingProfile: 'space-v1', oneSetOfKeysVersion: 1, bindings: { boost: [], tether: [] },
    }, route, ruleset);
    assert.deepEqual(unbound('ShiftLeft'), { boost: false, latch: false }, route);
    assert.deepEqual(unbound('KeyF'), { boost: false, latch: false }, route);
  }
});

test('a tap on F latches the Line (right mouse is telekinesis now)', () => {
  const host = makeInput();
  const state = makeState();
  host.state = state;
  lineKey(host, true, 1000);
  step(host, state);

  assert.ok(state.input.actions.massline, 'input must publish the normalized Massline packet');
  assert.equal(state.input.actions.massline.latch, true, 'tap F to latch');
  assert.equal(state.input.actions.massline.phase, 'preview');
  assert.equal(state.input.actions.massline.source, 'keyboard');
  assert.equal(state.input.actions.tetherFire, true, 'legacy latch consumer stays bridged');
  assert.equal(state.input.brake, false, 'the Line does not also brake');
  lineKey(host, false, 1080);
  step(host, state);
  assert.equal(state.input.actions.tetherCut, false, 'an unattached tap release is not a cut');
});

test('the stock F press latches while steering in Adventure and Swarm', () => {
  for (const ruleset of [null, 'swarm']) {
    const host = makeInput();
    const state = makeState();
    if (ruleset) state.run = { kind: 'survival', phase: 'active', ruleset };
    host.state = state;
    host.ingestLaneDomEvent({ type: 'keydown', code: 'KeyW', pressed: true });
    host.ingestLaneDomEvent({ type: 'keydown', code: 'KeyF', pressed: true });
    step(host, state);
    assert.equal(state.input.moveZ, 1);
    assert.equal(state.input.actions.massline.latch, true);
  }
});

test('Cargo-owned pad input stays out of flight through close until the held buttons release', () => {
  const state = makeState();
  const gamepad = createGamepad({ state });
  const host = makeInput(gamepad);
  host.state = state;
  state.player.tether.active = true;
  state.player.tether.targetId = 'rock';
  const hardware = (held, captureMode = false) => {
    const pad = { id: 'cargo-test', index: 0, mapping: 'standard', connected: true,
      axes: [0, held.includes(0) ? -0.6 : 0, 0, 0],
      buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i), value: held.includes(i) ? 1 : 0 })) };
    host.ingestLaneDomEvent({ type: 'gamepadFrame', frame: { pads: [pad], captureMode } });
    step(host, state);
  };
  hardware([]);
  hardware([6]);
  assert.equal(state.input.actions.massline.source, 'gamepad');

  // CONTROLLER-1 seats: A = Accept/Pull, B = Back/Shove, left stick click = Boost, LT = the Line.
  hardware([0, 1, 10, 6], true);
  assert.equal(state.input.boost, false);
  assert.equal(state.input.moveZ, 0);
  assert.equal(state.input.actions.massline.cut, false, 'taking the UI pad does not cut a short Line hold');
  assert.notEqual(state.input.actions.pull?.pressed, true);
  assert.notEqual(state.input.actions.shove?.pressed, true);
  hardware([0, 1, 10, 6]);
  assert.equal(state.input.boost, false, 'A Cargo-held stick click cannot become a held Boost after close');
  assert.equal(state.input.moveZ, 0);
  assert.equal(state.input.moveX, 0, 'the captured stick stays fenced too');
  assert.notEqual(state.input.actions.pull?.pressed, true, 'Cargo Accept cannot become a fresh Pull after close');
  assert.notEqual(state.input.actions.shove?.pressed, true, 'Cargo Back cannot become a fresh Shove after close');
  hardware([]);
  hardware([0, 1, 10]);
  assert.equal(state.input.boost, true, 'a fresh click is Boost again');
  assert.equal(state.input.actions.pull.pressed, true, 'a fresh A press reaches the Pull power');
  assert.equal(state.input.actions.shove.pressed, true, 'a fresh B press reaches the Shove power');
  assert.equal(state.input.actions.bomb.pressed, false, 'those buttons do not reach Bomb');

  // Use Y alone so the LB+Y Gyre Snare chord cannot mask Bomb quarantine.
  hardware([3], true);
  assert.notEqual(state.input.actions.bomb?.pressed, true, 'Cargo captures Y');
  hardware([3]);
  assert.equal(state.input.actions.bomb.held, false, 'Y held through close cannot arm Bomb');
  assert.equal(state.input.actions.bomb.pressed, false, 'Y held through close cannot press Bomb');
  hardware([]);
  hardware([3]);
  assert.equal(state.input.actions.bomb.pressed, true, 'a fresh Y press reaches the Bomb power');

  state.ui.cargoPanelOpen = true;
  host.ingestLaneDomEvent({ type: 'keydown', code: 'KeyW', pressed: true });
  hardware([0, 1, 10]);
  assert.equal(state.input.boost, false, 'same-realm Cargo ownership also fences the pad');
  assert.equal(state.input.moveZ, 1, 'keyboard steering remains live');
});

test('a dialog over live flight owns the pad: the press that closes it never reaches the ship', () => {
  const state = makeState();
  const host = makeInput(createGamepad({ state }));
  host.state = state;
  const report = { isConnected: true };
  host._inputContext = { padDialog: report };
  const hardware = (held) => {
    host.ingestLaneDomEvent({ type: 'gamepadFrame', frame: { pads: [{ id: 'report-test', index: 0,
      mapping: 'standard', connected: true, axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i), value: Number(held.includes(i)) })) }] } });
    step(host, state);
    return ['pull', 'shove'].filter((name) => state.input.actions[name]?.pressed === true);
  };
  assert.deepEqual(hardware([]), []);
  assert.deepEqual(hardware([0, 1]), [], 'A and B belong to the report');
  report.isConnected = false; // it fades and leaves the page while the thumb is still down
  assert.deepEqual(hardware([0, 1]), []);
  assert.deepEqual(hardware([]), []);
  assert.deepEqual(hardware([0, 1]), ['pull', 'shove'], 'a fresh press is the ship\'s again');
  assert.equal(uiOwnsFlightPad(state, { padDialog: { isConnected: true, open: false } }), false, 'a closed plan');
  assert.equal(uiOwnsFlightPad(state, {}), false);

  // The same press, for each dialog that can open over live flight.
  const surface = {};
  for (const [name, ctx] of [
    ['dossier', { entityLinks: surface }],
    ['find', { globalFind: surface }],
    ['comms wheel', { registry: { get: (id) => (id === 'ui' ? { comms: surface } : null) } }],
  ]) {
    surface.padDialog = { isConnected: true };
    host._inputContext = ctx;
    hardware([]);
    assert.deepEqual(hardware([0, 1]), [], `A and B belong to the ${name}`);
    surface.padDialog = null;
    assert.deepEqual(hardware([0, 1]), [], `the press that closed the ${name} is spent`);
    hardware([]);
    assert.deepEqual(hardware([0, 1]), ['pull', 'shove'], `the ship answers again after the ${name}`);
  }
  assert.equal(uiOwnsFlightPad(state, { entityLinks: { padDialog: { isConnected: false } } }), false,
    'a dossier whose screen left the page does not keep the pad');
  state.ui.commsBacklogOpen = true;
  assert.equal(uiOwnsFlightPad(state, {}), true, 'the radio log scrolls with the stick and closes with B');
  state.ui.commsBacklogOpen = false;

  const raw = (axis, value) => ({ axes: [0, axis, 0, 0], buttons: [{ pressed: false, value }] });
  assert.equal(padIsMoving(null), false, 'no controller');
  assert.equal(padIsMoving(raw(0.2, 0)), false, 'a resting stick leaves the card up');
  assert.equal(padIsMoving(raw(-0.8, 0)), true);
  assert.equal(padIsMoving(raw(0, 1)), true, 'a trigger puts the card away too');
});

test('worker touch tap survives when press and neutral arrive before the same sim step', () => {
  const host = makeInput();
  const state = makeState();
  host.state = state;
  host.touch = createLaneTouchReducer();
  const frame = (actions, cancelledRoles = []) => host.ingestLaneDomEvent({
    type: 'touchFrame', frame: { active: true, actions, cancelledRoles },
  });

  frame({ tether: true });
  frame({});
  step(host, state);
  assert.equal(state.input.actions.tetherFire, true, 'the real press reaches the latch owner');
  assert.equal(state.input.actions.massline.source, 'touch');
  Object.assign(state.player.tether, { active: true, targetId: 'rock' });
  step(host, state);
  assert.equal(state.input.actions.tetherCut, false, 'the same tap cannot cut a fresh latch');

  frame({ tether: true });
  frame({});
  step(host, state);
  assert.equal(state.input.actions.tetherCut, true, 'a separate tap on the live Line detaches it that tick');
  frame({ tether: true });
  frame({}, ['tether']);
  step(host, state, 2);
  assert.equal(state.input.actions.tetherCut, false, 'a cancelled contact cannot cut the Line');
});

test('a localTouchPress mints the lineActionReceipt an out-of-range refusal needs', () => {
  const host = makeInput();
  const state = makeState();
  host.state = state;
  host._flightActions = createFlightActionLedger();
  host.touch = createLaneTouchReducer();
  // The touch reducer patches _held so a held Rope reads live. Applying the frame directly
  // leaves no tether edge in the queue: this is the input.js localTouchPress fallback.
  host.touch.applyLaneFrame({ active: true, actions: { tether: true } }, host);
  step(host, state);
  assert.equal(state.input.actions.tetherFire, true, 'the held touch reaches the latch owner');
  const receipt = host.currentLineActionReceipt();
  assert.ok(receipt, 'a localTouchPress carries a receipt like the keyboard and pad presses');
  assert.equal(receipt.phase, 'latch');
  assert.equal(receipt.tick, state.tick);
  assert.ok(Number.isInteger(receipt.sequence) && receipt.sequence > 0, 'the sequence is a real ledger action');
});



function workerPadLine(host, state) {
  const pad = { id: 'line-throw', index: 0, mapping: 'standard', connected: true, axes: [0, 0, 0, 0] };
  return (held, time, { captureMode = false, connected = true } = {}) => {
    const buttons = Array.from({ length: 17 }, (_, index) => {
      const pressed = held && index === 6;
      return { pressed, value: Number(pressed) };
    });
    host.ingestLaneDomEvent({ type: 'gamepadFrame', tetherAttachment: captureDisplayedLineIdentity(state),
      frame: { pads: connected ? [{ ...pad, buttons }] : [], sampledAtMs: performance.timeOrigin + time, captureMode } });
  };
}



test('a keyboard tap between physics ticks detaches the line on that tick', () => {
  const host = makeInput();
  const state = makeState();
  host.state = state;
  Object.assign(state.player.tether, { active: true, targetId: 'rock', attachmentId: 8 });
  lineKey(host, true, 1000);
  lineKey(host, false, 1008);
  step(host, state);
  assert.equal(state.input.actions.massline.lineControl, false);
  assert.equal(state.input.actions.tetherCut, true, 'owner ruling 2026-12-13: the press itself detaches');
  step(host, state);
  assert.equal(state.input.actions.tetherCut, false);
});

test('a complete mouse click between ticks fires once with releases canceled on blur', () => {
  const host = makeInput();
  const state = makeState();
  host.state = state;
  const press = () => input.ingestLaneDomEvent.call(host, { type: 'mousedown', button: 0 });
  const release = () => input.ingestLaneDomEvent.call(host, { type: 'mouseup', button: 0 });
  press();
  release();
  step(host, state);
  assert.equal(state.input.fire, true);
  step(host, state);
  assert.equal(state.input.fire, false);
  press();
  input.releaseHeldControls.call(host, 'window-blur');
  step(host, state);
  assert.equal(state.input.fire, false);
});


test('the native window route owns Line identity and displayed camera sampling', () => {
  const state = makeState();
  const windowLine = {
    attachmentId: 'att_000001', sourceId: 'p', sourceGeneration: 1, targetId: 'rock', targetGeneration: 2,
    worldEpoch: 3, remote: false,
  };
  state.camera = { eyeX: 10 };
  state.render = { combatLine: { managed: true, tether: windowLine } };
  assert.deepEqual(captureDisplayedLineIdentity(state), windowLine);
  const frame = sampleLaneCameraFrame(state, 3);
  assert.equal(frame.eyeX, 10);
  assert.equal(frame.aspect, 3);
});

test('Adventure camera residency receives one origin-scoped frame for the same player and sector entry', () => {
  const state = createGameState(8008);
  state.run = { kind: 'adventure' };
  state.playerId = 9;
  state.entities.set(9, { occupantGeneration: 2 });
  state.world.currentSectorId = 'sector_helios_prime';
  state.world.enterSerial = 3;
  state.camera = {
    focus: { x: 19, z: -7 }, frameOriginX: 1000, frameOriginZ: 2000,
    zoom: 144, liveZoom: 165, composedZoom: 172, tilt: 60, fov: 50,
    fieldRunwayPlayerId: 9, fieldRunwayPlayerGeneration: 2,
    fieldRunwaySectorId: 'sector_helios_prime', fieldRunwayEnterSerial: 3,
  };
  const stamp = sampleLaneCameraFrame(state, 1.5);
  const authority = { ...state, camera: {}, world: { ...state.world, frameOrigin: { x: 4000, z: 5000 } } };
  assert.equal(applyLaneCameraFrame(authority, stamp), true);
  const accepted = authority.camera.fieldRunwayFrame;
  assert.deepEqual(accepted, {
    focusX: 19, focusZ: -7, frameOriginX: 1000, frameOriginZ: 2000, zoom: 144, liveZoom: 165,
    composedZoom: 172, tilt: 60, aspect: 1.5, fov: 50, playerId: 9, playerGeneration: 2,
    sectorId: 'sector_helios_prime', enterSerial: 3,
  });
  for (const changes of [{ focusX: 0, frameOriginX: null }, { focusX: 5, playerGeneration: 1 },
    { focusX: 6, enterSerial: 2 }, { focusX: 7, sectorId: 'sector_ashline' }]) {
    applyLaneCameraFrame(authority, { ...stamp, ...changes });
    assert.equal(authority.camera.fieldRunwayFrame, accepted);
  }
});



test('an F tap still cuts a live remote Line', () => {
  const host = makeInput();
  const state = makeState();
  host.state = state;
  state.player.remoteMassline = { active: true, targetId: 'rock', attachmentId: 8 };
  lineKey(host, true, 1000);
  step(host, state);
  assert.equal(state.input.actions.tetherCut, true, 'the press detaches a remote line too');
  lineKey(host, false, 1080);
  step(host, state);
  assert.equal(state.input.actions.throwTap, undefined);
});

// Owner ruling 2026-12-13: a flick on the held body is no throw — it publishes nothing and the
// Rope tap stays the only way to let go.
test('a touch flick on the held body publishes no throw and cuts nothing', () => {
  const host = makeInput();
  const state = makeState();
  host.state = state;
  state.entities.get('rock').data = { isChunk: true };
  const line = state.player.tether;
  Object.assign(line, { active: true, targetId: 'rock', attachmentId: 8 });
  host.ingestLaneDomEvent({ type: 'touchThrow',
    x: 0.5, z: 0, targetId: line.targetId, attachmentId: line.attachmentId });
  step(host, state);
  assert.equal(state.input.actions.touchThrow, undefined);
  assert.notEqual(state.input.actions.tetherCut, true);
});





test('a loaded tether does not make Helm Assist face the anchor', () => {
  const settings = createGameState(47).settings;
  settings.gameplay.controlScheme = 'helm-assist';
  const host = makeInput();
  const state = makeState(settings);
  state.player.tether = { active: true, targetId: 'rock', phase: 'loaded', load: 0.8 };
  host._screen.active = true;
  host._lastKbmTick = 0;
  host._lastKbmSeq = 0;
  host.helpers.raycastToPlane = () => ({ x: 100, z: 0 });

  step(host, state);

  assert.equal(state.input.turnIntent, 0,
    'Helm Assist follows the cursor exactly as it does in open flight; the anchor owns no yaw');
});


test('PQ-003 modal reset blocks held-through input but accepts the first fresh post-modal press', () => {
  const host = makeInput();
  const state = makeState();
  state.ui.screenStack.push('pause');
  step(host, state);

  state.ui.screenStack.pop();
  host._keys.KeyF = true;
  step(host, state);
  assert.equal(state.input.actions.massline.latch, true, 'a fresh press after closing UI is not swallowed');

  state.ui.screenStack.push('pause');
  step(host, state);
  state.ui.screenStack.pop();
  step(host, state);
  assert.equal(state.input.actions.massline.latch, false, 'a held-through press cannot leak out of the modal');
});

test('the rope stays on the pad Line button while a dock prompt is up, because dock is a different button', () => {
  const gp = {
    // CONTROLLER-1 twin-stick: the left stick is a screen-space drive vector — pushing the
    // world-forward direction feeds the reel channel, the strafe channel carries orbit intent.
    axes: { leftX: 0.75, leftY: -0.8, rightX: 0, rightY: 0 },
    actions: {
      massline: { held: true, pressed: true, released: false, value: 1 },
      boost: { held: true }, fire: { held: false }, mine: { held: false },
      brake: { held: false }, countermeasure: { held: false },
    },
    lastActiveMs: 1,
    tick() {},
    isConnected() { return true; },
  };
  const host = makeInput(gp);
  const state = makeState();
  state.player.tether.active = true;
  state.player.tether.targetId = 'rock';
  step(host, state, 14);

  assert.ok(state.input.actions.massline, 'input must publish the normalized Massline packet');
  assert.equal(state.input.actions.massline.lineControl, false, 'no hold behaviour on the Line button (owner 2026-12-13)');

  const dockHost = makeInput(gp);
  const dockState = makeState();
  dockState.ui.dockInRange = true;
  step(dockHost, dockState);
  assert.ok(dockState.input.actions.massline);
  assert.equal(dockState.input.actions.massline.latch, true, 'the Line button still latches while the dock prompt is up');
});

test('active cold gamepad right-stick aim is explicit intent and neutral/modal input clears it', () => {
  const gp = makeAnalogDevice(0.8, -0.25);
  const host = makeInput(gp);
  const state = makeState();

  step(host, state);
  assert.equal(state.input.pointerScreen.active, false,
    'cold controller aim does not manufacture mouse-pointer activity');
  assert.equal(state.input.aimIntentActive, true,
    'an active winning right stick publishes precise aim intent');

  gp.axes.rightX = 0;
  gp.axes.rightY = 0;
  step(host, state);
  assert.equal(state.input.aimIntentActive, false,
    'neutral right stick clears the transient intent bit on the next tick');

  gp.axes.rightX = -0.6;
  step(host, state);
  assert.equal(state.input.aimIntentActive, true);
  state.ui.screenStack.push('pause');
  step(host, state);
  assert.equal(state.input.aimIntentActive, false,
    'modal/non-flight early return clears analog aim authority');
});

test('active cold touch right-stick aim publishes the same precise intent contract', () => {
  const touch = makeAnalogDevice(-0.7, 0.2);
  const host = makeInput();
  host.touch = touch;
  const state = makeState();

  step(host, state);
  assert.equal(state.input.pointerScreen.active, false,
    'touch-stick aim remains independent of the mouse-pointer channel');
  assert.equal(state.input.aimIntentActive, true,
    'active touch right-stick aim publishes precise intent');

  touch.axes.rightX = 0;
  touch.axes.rightY = 0;
  step(host, state);
  assert.equal(state.input.aimIntentActive, false,
    'neutral touch aim clears the transient intent bit');
});

test('genuine pointer activity owns the same precise intent bit without stale carry-over', () => {
  const host = makeInput();
  const state = makeState();

  host._screen.active = true;
  step(host, state);
  assert.equal(state.input.aimIntentActive, true);

  host._screen.active = false;
  step(host, state);
  assert.equal(state.input.aimIntentActive, false);
});

test('modal focus loss cannot revive stale pointer precision on the first resumed tick', () => {
  const host = makeInput();
  const state = makeState();
  host._screen.x = 321;
  host._screen.y = 147;
  host._screen.active = true;

  step(host, state);
  assert.equal(state.input.aimIntentActive, true);

  state.ui.screenStack.push('pause');
  step(host, state);
  const duringModal = {
    rawActive: host._screen.active,
    committedActive: state.input.pointerScreen.active,
    aimIntentActive: state.input.aimIntentActive,
  };

  state.ui.screenStack.pop();
  step(host, state);
  assert.deepEqual({
    duringModal,
    resumed: {
      rawActive: host._screen.active,
      committedActive: state.input.pointerScreen.active,
      aimIntentActive: state.input.aimIntentActive,
    },
    coordinates: {
      rawX: host._screen.x,
      rawY: host._screen.y,
      committedX: state.input.pointerScreen.x,
      committedY: state.input.pointerScreen.y,
    },
  }, {
    duringModal: { rawActive: false, committedActive: false, aimIntentActive: false },
    resumed: { rawActive: false, committedActive: false, aimIntentActive: false },
    coordinates: { rawX: 321, rawY: 147, committedX: 321, committedY: 147 },
  });
});

test('releaseHeldControls cannot revive stale pointer precision without a new pointer event', () => {
  const host = makeInput();
  const state = makeState();
  host.state = state;
  host._screen.x = 444;
  host._screen.y = 222;
  host._screen.active = true;

  step(host, state);
  assert.equal(state.input.aimIntentActive, true);

  host.releaseHeldControls('game:new');
  const afterRelease = {
    rawActive: host._screen.active,
    committedActive: state.input.pointerScreen.active,
    aimIntentActive: state.input.aimIntentActive,
  };
  step(host, state);

  assert.deepEqual({
    afterRelease,
    resumed: {
      rawActive: host._screen.active,
      committedActive: state.input.pointerScreen.active,
      aimIntentActive: state.input.aimIntentActive,
    },
    coordinates: {
      rawX: host._screen.x,
      rawY: host._screen.y,
      committedX: state.input.pointerScreen.x,
      committedY: state.input.pointerScreen.y,
    },
  }, {
    afterRelease: { rawActive: false, committedActive: false, aimIntentActive: false },
    resumed: { rawActive: false, committedActive: false, aimIntentActive: false },
    coordinates: { rawX: 444, rawY: 222, committedX: 444, committedY: 222 },
  });
});
