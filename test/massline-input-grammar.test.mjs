import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { advanceFixedTimestep, createPresentationRunner } from '../src/core/loop.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { sampleLaneCameraFrame } from '../src/core/simLaneMain.js';
import { applyLaneCameraFrame } from '../src/core/simLaneCommands.js';
import { MASSLINE2_FLAGS } from '../src/data/featureFlags.js';
import { createFlightActionLedger } from '../src/runtime/flightActionLedger.js';
import {
  PROFILE_SETTINGS_KEY,
  bootstrapProfileSettingsBeforeRegistry,
} from '../src/core/graphicsProfileBootstrap.js';
import { save } from '../src/save/saveSystem.js';
import { input, applyFlightKeyEvent } from '../src/systems/input.js';
import { DEFAULTS } from '../src/data/inputBindingLabels.js';
import { captureDisplayedLineIdentity, flightKeyDownDescriptor, flightMouseDownDescriptor } from '../src/core/inputCapture.js';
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

  // CONTROLLER-1 seats: A = Accept/Pull, B = Back/Shove, RB = Boost, LT = the Line.
  hardware([0, 1, 5, 6], true);
  assert.equal(state.input.boost, false);
  assert.equal(state.input.moveZ, 0);
  assert.equal(state.input.actions.massline.cut, false, 'taking the UI pad does not cut a short Line hold');
  assert.notEqual(state.input.actions.pull?.pressed, true);
  assert.notEqual(state.input.actions.shove?.pressed, true);
  hardware([0, 1, 5, 6]);
  assert.equal(state.input.boost, false, 'Cargo-held RB cannot become a held Boost after close');
  assert.equal(state.input.moveZ, 0);
  assert.equal(state.input.moveX, 0, 'the captured stick stays fenced too');
  assert.notEqual(state.input.actions.pull?.pressed, true, 'Cargo Accept cannot become a fresh Pull after close');
  assert.notEqual(state.input.actions.shove?.pressed, true, 'Cargo Back cannot become a fresh Shove after close');
  hardware([]);
  hardware([0, 1, 5]);
  assert.equal(state.input.boost, true, 'a fresh RB press is Boost again');
  assert.equal(state.input.actions.pull.pressed, true, 'a fresh A press reaches the Pull power');
  assert.equal(state.input.actions.shove.pressed, true, 'a fresh B press reaches the Shove power');
  assert.equal(state.input.actions.bomb.pressed, false, 'those buttons do not reach Bomb');

  // Use Y alone so the RB+Y Gyre Snare chord cannot mask Bomb quarantine.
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
  hardware([0, 1, 5]);
  assert.equal(state.input.boost, false, 'same-realm Cargo ownership also fences the pad');
  assert.equal(state.input.moveZ, 1, 'keyboard steering remains live');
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
  step(host, state, 2);
  assert.equal(state.input.actions.tetherCut, true, 'a separate tap on the live Line cuts');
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

test('tap throws and hold reels on F', (t) => {
  const saved = { ...MASSLINE2_FLAGS };
  t.after(() => Object.assign(MASSLINE2_FLAGS, saved));
  Object.assign(MASSLINE2_FLAGS, { enabled: true, throw: true });

  for (const [seat, line] of [['F', lineKey]]) {
    const host = makeInput();
    const state = makeState();
    host.state = state;
    state.entities.get('rock').data = { isChunk: true };
    Object.assign(state.player.tether, { active: true, targetId: 'rock', attachmentId: 8 });

    line(host, true, 1000);
    step(host, state);
    assert.equal(state.input.actions.throwArm, false, `${seat}: a press alone cannot release the throwable`);
    assert.equal(state.input.actions.throwTap, undefined);
    step(host, state, 19);
    assert.equal(state.input.actions.massline.reelIn, 1, `R17: hold ${seat} to reel`);
    line(host, false, 1350);
    step(host, state);
    assert.equal(state.input.actions.throwTap, true, `${seat}: letting go of a reel hold throws (owner 2026-12-07)`);
    assert.equal(state.input.actions.throwLaunch, true, `${seat}: and the hold-release throw carries the launch`);
    assert.equal(state.input.actions.tetherCut, false, `${seat}: a reel hold is not a cut`);

    line(host, true, 1500);
    step(host, state);
    line(host, false, 1580);
    step(host, state);
    assert.equal(state.input.actions.throwTap, true, `R17: tap ${seat} to throw while latched`);
    assert.equal(state.input.actions.tetherCut, false, `${seat}: the throw is not a player cut`);
  }
});

test('F arms the throw in Arm mode', (t) => {
  const saved = { ...MASSLINE2_FLAGS };
  t.after(() => Object.assign(MASSLINE2_FLAGS, saved));
  Object.assign(MASSLINE2_FLAGS, { enabled: true, throw: true });
  const host = makeInput();
  const state = makeState();
  host.state = state;
  state.settings.gameplay.masslineReleaseAssist = 'arm';
  state.entities.get('rock').data = { isChunk: true };
  Object.assign(state.player.tether, { active: true, targetId: 'rock', attachmentId: 8 });
  lineKey(host, true, 1000);
  step(host, state);
  assert.equal(state.input.actions.throwArm, true, 'F arms the throw in Arm mode');
  lineKey(host, false, 1120);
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

for (const mode of ['snap', 'off', 'arm']) {
  test(`sampled LT follows the Line throw grammar in ${mode} mode`, (t) => {
    const saved = { ...MASSLINE2_FLAGS };
    t.after(() => Object.assign(MASSLINE2_FLAGS, saved));
    Object.assign(MASSLINE2_FLAGS, { enabled: true, throw: true });
    const state = makeState();
    const host = makeInput(createGamepad({ state }));
    host.state = state;
    host._flightActions = createFlightActionLedger();
    state.settings.gameplay.masslineReleaseAssist = mode;
    const rock = state.entities.get('rock');
    rock.data = { isChunk: true };
    rock.occupantGeneration = 4;
    const line = state.player.tether;
    Object.assign(line, { active: true, targetId: 'rock', attachmentId: 8 });
    const actions = state.input.actions;
    const sample = workerPadLine(host, state);
    const isArm = mode === 'arm';
    sample(false, 900); step(host, state);

    sample(true, 1000); step(host, state);
    assert.equal(actions.throwArm, isArm, 'Arm requires a physically held LT on the current attachment');
    assert.equal(actions.throwTap, undefined);
    sample(false, 1080); step(host, state);
    assert.equal(actions.throwTap, isArm ? undefined : true, 'Snap and Off throw on the release');
    assert.equal(actions.throwArm, false);
    assert.equal(actions.tetherCut, false);
    step(host, state);
    assert.equal(actions.throwTap, undefined, 'a held neutral sample cannot repeat a release');

    sample(true, 1200);
    sample(false, 1280);
    sample(true, 1290);
    step(host, state);
    assert.equal(actions.throwArm, false, 'a later physical hold does not arm the queued tap');
    step(host, state);
    assert.equal(actions.throwTap, isArm ? undefined : true);
    assert.equal(actions.tetherCut, false);
    const receipt = host.currentLineActionReceipt();
    if (isArm) assert.equal(receipt, null);
    else {
      assert.equal(receipt?.phase, 'throw');
      assert.equal(receipt.tick, state.tick);
      assert.ok(receipt.sequence > 0);
    }
    step(host, state);
    assert.equal(host.currentLineActionReceipt(), null, 'the queued release has one receipt');
    assert.equal(actions.throwArm, isArm, 'the later press has its own physical hold');
    sample(false, 1340); step(host, state);

    sample(true, 1400); step(host, state, 12);
    assert.equal(actions.massline.reelIn, 1, 'holding LT still reels');
    sample(false, 1600); step(host, state);
    assert.equal(actions.throwTap, isArm ? undefined : true, 'letting go of a reel hold throws in Snap and Off (owner 2026-12-07, 70809594436); Arm only throws what it armed');
    assert.equal(actions.tetherCut, false);

    sample(true, 1700); step(host, state);
    rock.occupantGeneration++;
    step(host, state);
    assert.equal(actions.throwArm, false, 'a replacement does not inherit an armed hold');
    sample(false, 1780); step(host, state);
    assert.equal(actions.throwTap, undefined, 'a replacement does not inherit a tap');
    assert.equal(actions.tetherCut, false);

    sample(true, 1900); step(host, state);
    sample(true, 1940, { captureMode: true }); step(host, state);
    assert.equal(actions.throwTap, undefined);
    assert.equal(actions.throwArm, false);
    assert.equal(actions.tetherCut, false);
    sample(false, 2000); step(host, state);
    sample(true, 2100); step(host, state);
    sample(false, 2140, { connected: false }); step(host, state);
    assert.equal(actions.throwTap, undefined);
    assert.equal(actions.throwArm, false);
    assert.equal(actions.tetherCut, false);

    rock.mass = 5000;
    sample(false, 2200); step(host, state);
    sample(true, 2300); step(host, state);
    sample(false, 2380); step(host, state);
    assert.equal(actions.throwTap, undefined);
    assert.equal(actions.tetherCut, true, 'LT still cuts an unthrowable attachment');

    rock.mass = 12;
    state.settings.accessibility.holdToToggle = { massline: true };
    sample(true, 2500); step(host, state);
    sample(false, 2580); step(host, state, 12);
    assert.equal(actions.massline.lineControl, true, 'the toggle still reels after physical release');
    assert.equal(actions.throwArm, false, 'the toggle alone cannot arm');
    assert.equal(actions.throwTap, undefined);
    sample(true, 2800); step(host, state);
    assert.equal(actions.massline.lineControl, true, 'the off press is still physically held');
    assert.equal(actions.throwArm, false, 'switching off the latch does not arm');
    sample(false, 2880); step(host, state);
    assert.equal(actions.massline.lineControl, false);
    assert.equal(actions.throwArm, false);
    assert.equal(actions.throwTap, undefined);
    assert.equal(actions.tetherCut, false);
  });
}

test('R17: holding the Line reels in, and holding it with S pays out instead of reversing', () => {
  const host = makeInput();
  const state = makeState();
  host.state = state;
  Object.assign(state.player.tether, { active: true, targetId: 'rock', attachmentId: 8 });
  lineKey(host, true);
  step(host, state, 20);
  assert.ok(state.input.actions.reelDelta < 0, 'hold = reel in');
  host._keys.KeyS = true;
  step(host, state, 2);
  assert.ok(state.input.actions.reelDelta > 0, 'hold + S = pay out');
  assert.ok(!(state.input.moveZ < 0), 'S is the pay-out while the Line is held, not a reverse burn');
  host._keys.KeyS = false;
  host._keys.KeyW = true;
  step(host, state, 2);
  assert.ok(state.input.moveZ > 0.9, 'W stays full thrust while you hold the Line (no 25 % hijack)');
});

test('a keyboard tap between physics ticks cuts the original attachment', () => {
  const host = makeInput();
  const state = makeState();
  host.state = state;
  Object.assign(state.player.tether, { active: true, targetId: 'rock', attachmentId: 8 });
  lineKey(host, true, 1000);
  lineKey(host, false, 1008);
  step(host, state);
  assert.equal(state.input.actions.massline.lineControl, false);
  step(host, state);
  assert.equal(state.input.actions.tetherCut, true);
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

test('keyboard, pad and touch taps bind the displayed Line and reject a recycled life', () => {
  for (const device of ['keyboard', 'pad', 'touch']) {
    for (const displayedLife of [4, 9, null]) {
      const pad = device === 'pad' ? makeAnalogDevice() : null;
      if (pad) pad.applyLaneFrame = (frame) => { pad.actions.massline.held = frame.held; };
      const host = makeInput(pad);
      const state = makeState();
      host.state = state;
      if (device === 'touch') host.touch = createLaneTouchReducer();
      state.entities.get('p').occupantGeneration = 3;
      state.entities.get('rock').occupantGeneration = 9;
      Object.assign(state.player.tether, { active: true, targetId: 'rock', attachmentId: 'att_000008' });
      state.render = { combatLine: { managed: true, tether: displayedLife == null ? null : {
        attachmentId: 'att_000008', sourceId: 'p', sourceGeneration: 3,
        targetId: 'rock', targetGeneration: displayedLife, worldEpoch: 2,
      } } };
      const sample = (held) => {
        if (device === 'keyboard') return lineKey(host, held, held ? 1000 : 1008);
        const tetherAttachment = captureDisplayedLineIdentity(state);
        return host.ingestLaneDomEvent(device === 'pad'
          ? { type: 'gamepadFrame', tetherAttachment, frame: { held } }
          : { type: 'touchFrame', tetherAttachment, frame: { active: true, actions: { tether: held } } });
      };
      assert.equal(captureDisplayedLineIdentity(state)?.targetGeneration ?? null, displayedLife);
      sample(true);
      step(host, state);
      sample(false);
      step(host, state);
      assert.equal(state.input.actions.tetherCut, displayedLife === 9, `${device} displayed life ${displayedLife}`);
    }
  }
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

test('a keyboard hold reaches the sim-time threshold and cannot reel a replacement Line', () => {
  const host = makeInput();
  const state = makeState();
  host.state = state;
  Object.assign(state.player.tether, { active: true, targetId: 'rock', attachmentId: 8 });
  const press = flightKeyDownDescriptor(state, { code: 'KeyF', isTrusted: true });
  host.ingestLaneDomEvent(press);
  // 12 ticks at 1/60 s is 0.2 s of sim time, past MASSLINE_HOLD_S (0.16).
  step(host, state, 12);
  assert.equal(state.input.actions.massline.reelIn, 1, 'holding past MASSLINE_HOLD_S of sim time reels');
  state.player.tether.attachmentId = 9;
  step(host, state);
  assert.equal(state.input.actions.massline.reelIn, 0);
  lineKey(host, false);
  step(host, state);
  assert.equal(state.input.actions.tetherCut, false);
});

for (const route of ['worker', 'untimed replay']) {
  test(`the ${route} Line uses the right hold clock at 0.70x pacing`, (t) => {
    const state = makeState();
    const gamepad = createGamepad({ state });
    const host = makeInput(gamepad);
    host.state = state;
    Object.assign(state.player.tether, { active: true, targetId: 'rock', attachmentId: 8 });
    const attachment = captureDisplayedLineIdentity(state);
    const pad = { id: 'line-clock', index: 0, mapping: 'standard', connected: true, axes: [0, 0, 0, 0] };
    let now = 1000;
    t.mock.method(performance, 'now', () => now);
    const sample = (held, time = now) => {
      pad.buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: held && i === 6, value: held && i === 6 ? 1 : 0 }));
      const sampledAtMs = route === 'worker' ? performance.timeOrigin + time : null;
      host.ingestLaneDomEvent({ type: 'gamepadFrame', tetherAttachment: attachment,
        frame: { pads: [{ ...pad }], sampledAtMs } });
    };
    const dt = DT * 0.70;
    const tick = () => {
      state.tick++;
      state.simTime += dt;
      host.update(dt, state);
    };
    sample(false); tick();
    sample(true); tick();
    for (let i = 1; i <= 11; i++) {
      now = 1000 + i * 180 / 11;
      tick();
    }
    // 11 slowed ticks are ~0.128 s of sim time, still under MASSLINE_HOLD_S. Wall time may
    // have crossed 0.16 s; the live hold clock is sim time so a replay matches.
    assert.equal(state.input.actions.massline.reelIn, 0);
    sample(false); tick();
    // Release still uses the device press stamp when one exists (a hitch must not
    // turn a tap into a hold). Untimed replay has no stamp and falls back to sim time.
    assert.equal(state.input.actions.tetherCut, route === 'untimed replay');

    now += 100;
    sample(true); tick();
    now += 90;
    tick();
    assert.equal(state.input.actions.massline.reelIn, 0);
    sample(false); tick();
    assert.equal(state.input.actions.tetherCut, true);

    if (route === 'worker') {
      now += 100;
      sample(true);
      sample(false, now + 90);
      now += 240;
      sample(true);
      tick();
      assert.equal(state.input.actions.massline.reelIn, 0, 'a later held sample cannot age the queued tap');
      tick();
      assert.equal(state.input.actions.tetherCut, true, 'the delayed tap uses its original release time');
      tick();
      assert.equal(state.input.actions.massline.reelIn, 0, 'the second press starts its own hold');

      sample(true); tick();
      for (let i = 0; i < 14; i++) tick();
      assert.equal(state.input.actions.massline.reelIn, 1, 'pad hold past MASSLINE_HOLD_S of sim time reels');
      host.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code: 'KeyF', timeStamp: now, isTrusted: true }));
      tick();
      assert.equal(state.input.actions.massline.reelIn, 1, 'a later keyboard press cannot replace the pad clock');
    }
  });
}

// Restored from the parent of 556c85f22a3 through the loop facade (the
// sibling cases' import route): the presentation runner samples the local
// gamepad on every rAF callback (presentationRunner.js sampleLocalGamepadFrame,
// gated on a local input host) before the frame-cap present decision, so a
// tap that starts and ends between due fixed steps is queued by the real
// input reducer and cuts on the following step. On the worker lane the same
// every-frame sample is simLaneMain's appendGamepadFrame feeding
// gamepadFrame descriptors into this same reducer (see the sibling worker
// cases above); this case pins the sampling-then-cap-skip half at the facade.
test('in-process frame-cap skips still sample a Line tap entirely between slowed steps', (t) => {
  const state = makeState();
  Object.assign(state, { timeScale: 0.70, accumulator: 0, render: { displayHz: 60 } });
  state.settings.video = { frameCap: 30 };
  Object.assign(state.player.tether, { active: true, targetId: 'rock', attachmentId: 8, load: 1 });
  const ctx = { state, simLane: 'main' };
  const host = makeInput(createGamepad(ctx));
  host.state = state;

  let now = 1000;
  let held = false;
  let rumble = 0;
  t.mock.method(performance, 'now', () => now);
  const original = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [{
    id: 'local-line', index: 0, mapping: 'standard', connected: true, axes: [0, 0, 0, 0],
    vibrationActuator: { playEffect() { rumble++; } },
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: held && i === 6, value: held && i === 6 ? 1 : 0 })),
  }] });
  t.after(() => {
    if (original) Object.defineProperty(navigator, 'getGamepads', original);
    else delete navigator.getGamepads;
  });

  const commands = [];
  const runTick = (dt) => {
    state.tick++;
    state.simTime += dt;
    host.update(dt, state);
    commands.push({ ...state.input.actions.massline });
  };
  const simulation = {
    advance(frameDt, scale, cap) {
      const result = advanceFixedTimestep(state.accumulator, frameDt, scale, runTick, {}, DT, cap);
      state.accumulator = result.accumulator;
      return result;
    },
    consumeLatestCompletedTick() { return 0; },
    interpolationAlpha() { return 0; },
    close() { return true; },
    getDiagnostics() { return {}; },
    fixedDt: DT,
    maxSteps: 5,
  };
  // The runner now feeds advance() the presentation pacing scale, and the
  // time-effects bridge (sole owner of state.timeScale) resets a bare
  // timeScale to 1 when it initializes — so the 0.70x pacing is registered
  // as a request instead of only written onto the state.
  createTimeEffects(state).set('test:massline-frame-cap', { scale: 0.70 });
  let frame;
  const runner = createPresentationRunner(state, {
    ctx, get(name) { return name === 'input' ? host : null; }, renderUpdate() {},
  }, simulation, {
    requestFrame(callback) { frame = callback; return 1; }, cancelFrame() { frame = null; }, nowMs: () => now,
    visibilityTarget: null, focusTarget: null, lifecyclePort: null, inputResumeTarget: null,
  });
  t.after(() => runner.close());
  const pump = (ms) => { now += ms; frame(now); };

  pump(24);
  assert.equal(state.tick, 1);
  held = true; pump(5);
  held = false; pump(5);
  assert.equal(state.tick, 1, 'both physical edges are between due simulation steps');
  assert.equal(runner.getDiagnostics().frameCapSkips, 2, 'both sampling callbacks skipped drawing');
  pump(15);
  assert.equal(commands[1].source, 'gamepad');
  assert.equal(commands[1].cut, false);
  pump(24);
  assert.equal(commands[2].cut, true, 'the tap releases on the following ordered step');
  assert.equal(rumble, 3, 'the sampled local pad still receives native haptics once per fixed step');

  held = true; pump(3);
  held = false; pump(3);
  state.ui.screenStack.push('pause');
  pump(24);
  state.ui.screenStack.pop();
  pump(24);
  assert.ok(commands.slice(3).every(command => !command.cut && command.source === null),
    'a tap queued before a modal does not leak through on resume');

  const beforeBlur = commands.length;
  held = true; pump(3);
  held = false; pump(3);
  host.releaseHeldControls('window-blur');
  pump(24);
  assert.ok(commands.slice(beforeBlur).every(command => !command.cut && command.source === null),
    'window blur still cancels a queued local tap');
});

test('one F press can grab a throwable body without immediately throwing it or a replacement', (t) => {
  const saved = { ...MASSLINE2_FLAGS };
  t.after(() => Object.assign(MASSLINE2_FLAGS, saved));
  Object.assign(MASSLINE2_FLAGS, { enabled: true, throw: true });
  const host = makeInput();
  const state = makeState();
  host.state = state;
  state.entities.get('rock').data = { isChunk: true };
  lineKey(host, true, 1000);
  step(host, state);
  assert.equal(state.input.actions.tetherFire, true);
  Object.assign(state.player.tether, { active: true, targetId: 'rock', attachmentId: 8 });
  step(host, state, 12);
  assert.equal(state.input.actions.throwArm, false, 'the same press only holds and reels');
  assert.equal(state.input.actions.massline.lineControl, true);
  lineKey(host, false, 1050);
  step(host, state);
  assert.equal(state.input.actions.tetherCut, false, 'letting go of the latch press keeps the Line');

  lineKey(host, true, 1200);
  step(host, state);
  state.player.tether.attachmentId = 9;
  lineKey(host, false, 1250);
  step(host, state);
  assert.equal(state.input.actions.throwTap, undefined, 'a replacement attachment cannot inherit the press');
  assert.equal(state.input.actions.tetherCut, false);
});

test('an F tap still cuts a live remote Line', () => {
  const host = makeInput();
  const state = makeState();
  host.state = state;
  state.player.remoteMassline = { active: true, targetId: 'rock', attachmentId: 8 };
  lineKey(host, true, 1000);
  step(host, state);
  lineKey(host, false, 1080);
  step(host, state);
  assert.equal(state.input.actions.tetherCut, true);
  assert.equal(state.input.actions.throwTap, undefined);
});

test('a touch throw reaches the fixed step once and cannot target a replacement attachment', (t) => {
  const saved = { ...MASSLINE2_FLAGS };
  t.after(() => Object.assign(MASSLINE2_FLAGS, saved));
  Object.assign(MASSLINE2_FLAGS, { enabled: true, throw: true });
  const host = makeInput();
  const state = makeState();
  host.state = state;
  state.entities.get('rock').data = { isChunk: true };
  const line = state.player.tether;
  Object.assign(line, { active: true, targetId: 'rock', attachmentId: 8 });
  const flick = () => host.ingestLaneDomEvent({ type: 'touchThrow',
    x: 0.5, z: 0, targetId: line.targetId, attachmentId: line.attachmentId });
  flick();
  step(host, state);
  assert.equal(state.input.actions.touchThrow.x, 1);
  step(host, state);
  assert.equal(state.input.actions.touchThrow, undefined);
  flick();
  line.attachmentId = 9;
  step(host, state);
  assert.equal(state.input.actions.touchThrow, undefined);
  flick();
  host.releaseHeldControls('blur');
  step(host, state);
  assert.equal(state.input.actions.touchThrow, undefined);
});

test('G18-02 quick attached tap cuts on release while a hold enters line control without cutting', () => {
  const host = makeInput();
  const state = makeState();
  state.player.tether.active = true;
  state.player.tether.targetId = 'rock';

  host._keys.KeyF = true;
  step(host, state);
  assert.ok(state.input.actions.massline, 'input must publish the normalized Massline packet');
  assert.equal(state.input.actions.massline.cut, false);
  host._keys.KeyF = false;
  step(host, state);
  assert.equal(state.input.actions.massline.cut, true, 'quick release is the cut edge');
  assert.equal(state.input.actions.massline.source, 'keyboard', 'the F release keeps one-tick provenance');
  step(host, state);
  assert.equal(state.input.actions.massline.source, null, 'idle packets do not retain stale device provenance');

  host._keys.KeyF = true;
  host._keys.KeyW = true;
  step(host, state, 14);
  assert.equal(state.input.actions.massline.lineControl, true);
  host._keys.KeyF = false;
  host._keys.KeyW = false;
  step(host, state);
  assert.equal(state.input.actions.massline.cut, false, 'release after line control never cuts');
});

test('CADENCE: a motionless hold past the tap window never cuts on release (holds are safe)', () => {
  // Cadence grammar change (Massline Cadence overlay, DESIGN §1): a hold of >= 0.16 s is never
  // reclassified as a tap-cut merely because the pilot moved no axis. The old pin asserted the
  // opposite — that a motionless hold still disconnected on release — which is exactly the
  // accidental-cut failure mode Cadence removes. Disconnect remains available via a quick tap.
  // G18-02: the hold is on RMB now — same held level, same grammar.
  const host = makeInput();
  const state = makeState();
  state.player.tether.active = true;
  state.player.tether.targetId = 'rock';

  host._keys.KeyF = true;
  step(host, state, 30);
  // CADENCE authored change: the old pin required lineControl to stay false for a motionless hold.
  // A hold past the 0.16 s window now IS line control — a positive hold command whose axes sit at
  // neutral — not a silent entry into some other control mode; no reel/orbit axis is commanded.
  assert.equal(state.input.actions.massline.lineControl, true,
    'a motionless hold is line control holding position: mode entered, axes neutral');
  assert.equal(state.input.actions.massline.lineLength, -1,
    'R17: "hold = reel in" — holding the Line winds it in with no axis pressed');
  assert.equal(state.input.actions.massline.orbitDirection, 0, 'no orbit axis was commanded');
  host._keys.KeyF = false;
  step(host, state);
  assert.equal(state.input.actions.massline.cut, false,
    'a 0.5 s hold is a hold, not a tap: releasing it must NOT cut (Cadence authored change)');
  assert.equal(state.input.actions.massline.lineControl, false,
    'release also clears the line-control mirror');
});

test('CADENCE: hold-entry consumes nearby turn intent once; neutral after entry stays neutral', () => {
  // Cadence grammar change: pre-gesture directional memory is consumed ONCE on the tick the hold
  // enters line control (preserving turn-before-press and press-before-turn joining), but it is
  // never replayed afterwards — the old pin asserted the remembered orbit kept substituting for a
  // neutral axis for the whole hold, which is the winding-after-neutral defect Cadence removes.
  for (const order of ['turn-first', 'press-first']) {
    const host = makeInput();
    const state = makeState();
    state.player.tether.active = true;
    state.player.tether.targetId = 'rock';

    const ticks = [];
    const record = () => ticks.push({
      lineControl: state.input.actions.massline.lineControl,
      orbitDirection: state.input.actions.massline.orbitDirection,
      buffered: state.input.actions.massline.buffered,
    });

    if (order === 'turn-first') {
      host._keys.ArrowLeft = true;
      step(host, state, 4);
      host._keys.ArrowLeft = false;
      host._keys.KeyF = true;
    } else {
      host._keys.KeyF = true;
      step(host, state, 4);
      host._keys.ArrowRight = true;
      step(host, state);
      host._keys.ArrowRight = false;
    }
    // Step one tick at a time past the 0.16 s hold threshold and watch the entry tick.
    for (let i = 0; i < 12; i++) { step(host, state); record(); }

    assert.ok(state.input.actions.massline, 'input must publish the normalized Massline packet');
    const entry = ticks.find((t) => t.lineControl);
    assert.ok(entry, `${order} still reaches line control after the hold window`);
    assert.equal(entry.orbitDirection, order === 'turn-first' ? -1 : 1,
      `${order}: the nearby turn intent IS joined into line control on the entry tick`);
    assert.equal(entry.buffered, true, `${order}: the joined intent is marked as buffered at entry`);
    const after = ticks[ticks.length - 1];
    assert.equal(after.lineControl, true, `${order}: the hold keeps line control`);
    assert.equal(after.orbitDirection, 0,
      `${order}: after the one-shot consumption, a neutral axis commands neutral — memory is not replayed`);
    assert.equal(state.input.turnIntent, 0,
      'remembered line intent must not manufacture yaw after the physical key is released');
  }
});

test('PQ-003 line-control publishes orbit intent without letting Helm Assist become the orbit controller', () => {
  const settings = createGameState(47).settings;
  settings.gameplay.controlScheme = 'helm-assist';
  const host = makeInput();
  const state = makeState(settings);
  state.player.tether.active = true;
  state.player.tether.targetId = 'rock';
  state.entities.get('p').rot = 1;
  host._screen.active = true;
  host._keys.KeyF = true;
  host._keys.ArrowRight = true;
  step(host, state, 14);

  assert.equal(state.input.actions.massline.lineControl, true);
  assert.equal(state.input.actions.massline.orbitDirection, 1);
  assert.equal(state.input.turnIntent, 1,
    'the orbit detector observes direct pilot yaw instead of suppressing it at input');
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

test('PQ-003 line-control maps forward/reverse/turn/boost and clears on modal focus loss', () => {
  const host = makeInput();
  const state = makeState();
  state.player.tether.active = true;
  state.player.tether.targetId = 'rock';
  // The right mouse button holds the Line and Shift provides the pump axis.
  host._keys.KeyF = true;
  host._keys.ArrowDown = true;
  host._keys.ArrowRight = true;
  host._keys.ShiftLeft = true;
  step(host, state, 14);

  assert.ok(state.input.actions.massline, 'input must publish the normalized Massline packet');
  assert.equal(state.input.actions.massline.lineLength, 1, 'reverse pays line out');
  assert.equal(state.input.actions.massline.payOut, 1);
  assert.equal(state.input.actions.massline.orbitDirection, 1);
  assert.equal(state.input.actions.massline.pump, true);

  state.ui.screenStack.push('pause');
  step(host, state);
  assert.deepEqual(state.input.actions.massline, {
    phase: 'idle', latch: false, cut: false, lineControl: false,
    lineLength: 0, reelIn: 0, payOut: 0, orbitDirection: 0, pump: false,
    buffered: false, source: null,
  });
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
  assert.equal(state.input.actions.massline.lineControl, true);
  assert.ok(state.input.actions.massline.lineLength < -0.7, 'stick toward the line reels in');
  assert.ok(state.input.actions.massline.orbitDirection > 0.7, 'the strafe channel carries the orbit request');
  assert.equal(state.input.actions.massline.pump, true);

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
