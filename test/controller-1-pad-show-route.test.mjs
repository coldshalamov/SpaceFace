// CONTROLLER-1 — the shipped pad map, row by row.
//
// The packet's table is the contract (design/program/fleet/packets/CONTROLLER-1.md). This file
// drives the REAL poller (`createGamepad`) with a synthetic standard-mapping pad through
// navigator.getGamepads, then the REAL input host, so a row is proven by the verb it fires in
// state.input — not by a source string. Menus are covered by scripts/check-gamepad-screens.mjs.
//
// Run: node --test test/controller-1-pad-show-route.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { SWING_COMMAND } from '../src/core/flight/swingCommand.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { makeShipEntitySpec } from '../src/systems/shipSpec.js';
import {
  GAMEPAD_DEFAULT_BINDINGS,
  HAPTIC_VERB_PULSES,
  computeHapticFrame,
  createGamepad,
  gamepadGlyphForName,
  isThrownKillPayload,
} from '../src/systems/gamepad.js';
import { input } from '../src/systems/input.js';
import { createMasslineInputGrammar } from '../src/systems/masslineInputGrammar.js';
import {
  promptLabel,
  setGamepadGlyphSet,
  setGamepadPromptBindings,
  setPromptDevice,
  gamepadGlyphForAction,
} from '../src/ui/bindings.js';

const BTN = {
  accept: 0, cancel: 1, action: 2, alt: 3, l1: 4, r1: 5, l2: 6, r2: 7,
  view: 8, menu: 9, l3: 10, r3: 11, dUp: 12, dDown: 13, dLeft: 14, dRight: 15, home: 16,
};

function makePad() {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false }));
  return {
    id: 'CONTROLLER-1 synthetic pad', index: 0, connected: true, mapping: 'standard', timestamp: 1,
    axes: [0, 0, 0, 0], buttons,
    vibrationActuator: { playEffect() { return Promise.resolve('complete'); }, reset() {} },
  };
}

function installPad(pad) {
  Object.defineProperty(globalThis, 'navigator', {
    value: { getGamepads: () => [pad] }, configurable: true, writable: true,
  });
}

function press(pad, index, down = true) {
  pad.buttons[index] = { pressed: !!down, value: down ? 1 : 0, touched: !!down };
  pad.timestamp += 1;
}

function makeState() {
  const state = createGameState(7101);
  state.mode = 'flight';
  state.playerId = 1;
  state.ui = { screenStack: [], dockInRange: false };
  state.player = {
    id: 1, targetId: null,
    tether: { active: false, targetId: null, strain: 0, load: 0, restLength: 0, phase: 'slack' },
  };
  state.entities = new Map([[1, {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
  }]]);
  return state;
}

function makeHost(gp) {
  const host = Object.create(input);
  host._keys = Object.create(null);
  host._ndc = { x: 0, y: 0 };
  host._screen = { x: 0, y: 0, active: false };
  host._m0 = host._m1 = host._m2 = false;
  host.helpers = { raycastToPlane: () => ({ x: 0, z: 0 }) };
  host.bus = { emit() {} };
  host.gamepad = gp;
  host.touch = null;
  return host;
}

/** One pad gesture, sampled into the real poller and merged by the real input host. */
function withPad(setup, run) {
  const pad = makePad();
  installPad(pad);
  const state = makeState();
  const gp = createGamepad({ bus: createBus(), state });
  const host = makeHost(gp);
  try {
    gp.tick(1 / 60, state);
    setup(pad, gp, state);
    state.tick += 1;
    // The input host ticks the poller itself; ticking here first would consume the press edge.
    host.update(1 / 60, state);
    return run(state, gp, host, pad);
  } finally {
    press(pad, BTN.accept, false); press(pad, BTN.cancel, false);
    press(pad, BTN.action, false); press(pad, BTN.alt, false);
    press(pad, BTN.l1, false); press(pad, BTN.r1, false);
    press(pad, BTN.l2, false); press(pad, BTN.r2, false);
    press(pad, BTN.view, false); press(pad, BTN.menu, false);
    press(pad, BTN.l3, false); press(pad, BTN.r3, false);
    press(pad, BTN.dUp, false); press(pad, BTN.dDown, false);
    press(pad, BTN.dLeft, false); press(pad, BTN.dRight, false);
    press(pad, BTN.home, false);
  }
}

const BINDING_OF = (action) => GAMEPAD_DEFAULT_BINDINGS[action][0];

test('mapping table: every row is the binding the packet decided', () => {
  // Flight rows.
  assert.equal(BINDING_OF('massline'), 'l2', 'LT is the Line');
  assert.equal(BINDING_OF('fire'), 'r2', 'RT fires');
  assert.equal(BINDING_OF('breakRoll'), 'r1', 'RB rolls');
  assert.equal(BINDING_OF('boost'), 'l3', 'the left stick click boosts');
  assert.equal(BINDING_OF('brake'), 'dRight', 'D-pad right is full stop');
  assert.equal(BINDING_OF('rig'), 'l1+action', 'LB+X is the Plow');
  assert.equal(BINDING_OF('telekinesis'), 'l1', 'LB alone is telekinesis');
  assert.equal(BINDING_OF('pull'), 'accept', 'A is Pull');
  assert.equal(BINDING_OF('shove'), 'cancel', 'B is Shove');
  assert.equal(BINDING_OF('pin'), 'action', 'X is Pin');
  assert.equal(BINDING_OF('bomb'), 'alt', 'Y is Bomb');
  assert.equal(BINDING_OF('dock'), 'dUp', 'D-pad up is interact');
  assert.equal(BINDING_OF('contextWheel'), 'dDown', 'D-pad down is More');
  assert.equal(BINDING_OF('steeringView'), 'r3', 'R3 is the chase camera');
  assert.equal(BINDING_OF('pause'), 'menu', 'Start pauses');
  assert.equal(BINDING_OF('map'), 'view', 'View opens the map');
  // Menu rows.
  assert.equal(BINDING_OF('accept'), 'accept', 'A confirms');
  assert.equal(BINDING_OF('cancel'), 'cancel', 'B backs out');
  assert.equal(BINDING_OF('tabPrev'), 'l1', 'LB is the previous tab');
  assert.equal(BINDING_OF('tabNext'), 'r1', 'RB is the next tab');
});

test('left stick moves and right stick aims', () => {
  withPad((pad) => { pad.axes = [0.8, 0, 0, -0.7]; }, (state, gp) => {
    assert.ok(gp.axes.leftX > 0.5, 'left stick publishes a drive axis');
    assert.ok(Math.hypot(state.input.moveX || 0, state.input.moveZ || 0) > 0.5, 'the ship gets a drive vector');
    assert.ok(gp.axes.rightY < -0.5, 'right stick publishes the aim axis');
    assert.equal(state.input.aimFromStick, true, 'the reticle rides the right stick');
  });
});

test('Independent steers a loaded tow on screen while brake and keyboard orbit retain their controls', t => {
  withPad((pad, gp, state) => {
    state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    const ship = state.entities.get(1);
    Object.assign(ship, makeShipEntitySpec('ship_kestrel', { isPlayer: true, player: state.player, pos: ship.pos }));
    const load = { id: 2, type: 'payload', alive: true, mass: 960, radius: 10,
      pos: { x: -30, z: 0 }, vel: { x: 0, z: 0 } };
    state.entities.set(load.id, load);
    state.entityList.push(ship, load);
    Object.assign(state.player.tether, { active: true, targetId: load.id, phase: 'loaded', restLength: 30 });
    pad.axes = [0.16, -0.16, 0, 0];
  }, (state, gp, host, pad) => {
    const ship = state.entities.get(1);
    const flight = Object.create(flightV3);
    flight.init({ state, bus: createBus() });
    const drive = () => {
      flight.update(1 / 60, state);
      return consumePhysicsCommand(ship).control.force;
    };
    const diagonal = drive();
    t.diagnostic(`loaded diagonal force (${diagonal.x.toFixed(2)}, ${diagonal.z.toFixed(2)})`);
    assert(diagonal.x > 0 && diagonal.z > 0, `diagonal thrust reversed: ${diagonal.x}, ${diagonal.z}`);
    assert.equal(ship._flightFrame.orbitAssist.active, false);

    ship.vel.x = 24;
    press(pad, BTN.dRight);
    state.tick++;
    host.update(1 / 60, state);
    assert(drive().x < 0 && state.input.brake, 'D-pad right counterthrust must win over the held stick');

    ship.vel.x = 0;
    press(pad, BTN.dRight, false);
    host.state = state;
    for (const code of ['KeyW', 'KeyA']) host.ingestLaneDomEvent({ type: 'keydown', code, pressed: true });
    for (let i = 0; i < SWING_COMMAND.holdSteps; i++) {
      state.tick++;
      host.update(1 / 60, state);
      drive();
    }
    assert.equal(ship._flightFrame.orbitAssist.active, true, 'W+A must still wind the line');
  });
});

test('Independent flies away while firing back, even across a camera turn and trigger swap', () => {
  withPad((pad, gp, state) => {
    state.settings.controls.gamepad.bindings = { fire: ['l2'], massline: ['r2'] };
    state.player.targetId = 3;
    state.camera = null;
    pad.axes = [0, 1, 0, -0.55];
    press(pad, BTN.l2);
    press(pad, BTN.r2);
  }, (state, gp, host, pad) => {
    const inp = state.input;
    assert.ok(inp.turnIntent < 0 && inp.moveX < 0 && inp.aimWorld.z > 0);
    assert.equal(inp.turnIntentFromAim, false);
    assert.equal(inp.fire, true);
    assert.equal(inp.actions.tetherFire, true);
    assert.equal(inp.tetherPointer.z, inp.aimWorld.z);
    const close = inp.aimWorld.z;
    state.camera = { quatX: 0, quatY: -Math.SQRT1_2, quatZ: 0, quatW: Math.SQRT1_2 };
    pad.axes[3] = -1;
    press(pad, BTN.r2, false);
    state.tick++;
    host.update(1 / 60, state);
    assert.ok(inp.moveZ < -0.9 && inp.aimWorld.x > close);
    assert.equal(inp.tetherPointer.x, inp.aimWorld.x);
    assert.equal(state.player.targetId, 3);
    Object.assign(state.player.tether, { active: true, targetId: 2 });
    press(pad, BTN.r2);
    pad.axes = [0, 0, 1, 0];
    state.tick++;
    host.update(1 / 60, state);
    assert.equal(inp.actions.tetherCut, true, 'the same rebound trigger releases the line');
    assert.ok(inp.aimWorld.z > 0);
    assert.equal(inp.turnIntent, 0, 'right stick alone never turns the hull');
  });
});

test('RT fires', () => {
  withPad((pad) => press(pad, BTN.r2), (state) => {
    assert.equal(state.input.fire, true, 'RT is the trigger');
  });
});

test('LT is the Line — tap latches, tap again lets go, a hold does nothing more (owner ruling 2026-12-13)', () => {
  // The pad's own seat.
  withPad((pad) => press(pad, BTN.l2), (state, gp) => {
    assert.equal(gp.actions.massline.held, true, 'LT drives the Line action');
    assert.equal(state.input.fire, false, 'the Line trigger never fires the guns');
    assert.equal(state.input.actions.tetherFire, true, 'LT latches in flight');
  });

  // The grammar itself: a fresh press with nothing attached latches; the next press on an attached
  // line lets go on the press, and holding it opens no line control and no reel.
  const grammar = createMasslineInputGrammar();
  let cmd = grammar.step(1 / 60, { held: true, attached: false, source: 'gamepad' });
  assert.equal(cmd.latch, true, 'tap with nothing attached latches');
  cmd = grammar.step(1 / 60, { held: false, attached: false, source: 'gamepad' });
  assert.equal(cmd.cut, false, 'the latch tap does not cut');
  cmd = grammar.step(1 / 60, { held: true, attached: true, source: 'gamepad' });
  assert.equal(cmd.cut, true, 'the next press lets go at once');
  for (let i = 0; i < 30; i++) {
    cmd = grammar.step(1 / 60, { held: true, attached: true, source: 'gamepad' });
    assert.equal(cmd.cut, false, 'holding LT cuts once, not every tick');
    assert.equal(cmd.lineControl, false, 'holding LT never reels');
  }
  cmd = grammar.step(1 / 60, { held: false, attached: true, source: 'gamepad' });
  assert.equal(cmd.cut, false, 'letting LT up does nothing more');
});

test('RB rolls the way the move stick is pushed, once a press', () => {
  for (const [axis, side, other] of [[0.7, 'breakLeft', 'breakRight'], [-0.7, 'breakRight', 'breakLeft']]) {
    withPad((pad) => { pad.axes = [0, axis, 0, 0]; press(pad, BTN.r1); }, (state, gp, host) => {
      assert.equal(state.input[side], true, `stick ${axis} rolls ${side}`);
      assert.equal(state.input[other], undefined);
      assert.equal(Math.sign(state.input.moveX), side === 'breakRight' ? 1 : -1, 'the side the stick already pushes the ship');
      assert.equal(state.input.boost, false, 'a roll is not a boost');
      for (let i = 0; i < 5; i++) {
        state.tick += 1;
        host.update(1 / 60, state);
        assert.equal(state.input[side], undefined, 'a held button asks once');
      }
    });
  }
});

test('every left stick click is a boost press, and it stays lit until the stick centres, the brake or an empty tank', () => {
  const drive = (then) => withPad((pad) => { pad.axes = [0, -0.9, 0, 0]; press(pad, BTN.l3); }, (state, gp, host, pad) => {
    const step = (n = 1) => { for (let i = 0; i < n; i++) { state.tick += 1; host.update(1 / 60, state); } return state.input.boost; };
    assert.equal(state.input.boost, true, 'the click lights it at once');
    press(pad, BTN.l3, false);
    assert.equal(step(30), true, 'and it stays lit with the thumb only steering');
    then({ state, pad, step });
    assert.equal(step(30), false, 'and it stays out');
  });
  drive(({ pad, step }) => {
    pad.axes = [0, 0, 0, 0];
    assert.equal(step(4), true, 'crossing the centre is not letting go');
    assert.equal(step(12), false, 'a stick at rest puts it out');
  });
  drive(({ pad, step }) => {
    press(pad, BTN.l3);
    assert.deepEqual([step(), step()], [false, true], 'a second click lifts for one step, so the ship kicks again');
    press(pad, BTN.l3, false);
    assert.equal(step(20), true, 'and it is still lit');
    pad.axes = [0, 0, 0, 0];
    step(16);
  });
  drive(({ pad, step }) => {
    press(pad, BTN.dRight);
    assert.equal(step(), false, 'full stop puts it out');
    press(pad, BTN.dRight, false);
  });
  drive(({ state, pad, step }) => {
    state.entities.get(state.playerId).boost = { max: 100, energy: 0.5, _boostArmed: false };
    assert.equal(step(), false, 'an empty tank puts it out');
    press(pad, BTN.l3);
    assert.equal(step(), true, 'but a click still reaches the ship');
    press(pad, BTN.l3, false);
    step();
  });
});

test('LB plus the left stick click picks an object and never boosts', () => {
  withPad((pad) => press(pad, BTN.l1), (state, gp, host, pad) => {
    press(pad, BTN.l3);
    state.tick += 1;
    host.update(1 / 60, state);
    assert.equal(gp.actions.cycleObject.pressed, true);
    assert.equal(state.input.boost, false);
  });
});

test('LB alone is telekinesis — a tap fires on release so an LB chord never opens a box; LB+X is the Plow', () => {
  withPad((pad) => press(pad, BTN.l1), (state, gp, host, pad) => {
    assert.equal(gp.actions.telekinesis.held, true, 'LB holds telekinesis');
    assert.equal(gp.actions.telekinesis.pressed, false,
      'the box edge waits: this press may become an LB chord');
    assert.notEqual(state.input.actions.toggleClearingCone, true,
      'no clearing wedge on the LB press');
    press(pad, BTN.action);
    state.tick += 1;
    host.update(1 / 60, state);
    assert.equal(gp.actions.rig.pressed, true, 'LB+X is the Plow edge');
    assert.equal(state.input.actions.toggleClearingCone, true,
      'LB+X toggles the clearing wedge');
    assert.equal(gp.actions.telekinesis.pressed, false, 'the chord spends LB: no box opens');
    press(pad, BTN.action, false); press(pad, BTN.l1, false);
    state.tick += 1;
    host.update(1 / 60, state);
    assert.equal(gp.actions.telekinesis.pressed, false,
      'releasing LB after the chord stays quiet');
  });
  withPad((pad) => press(pad, BTN.l1), (state, gp, host, pad) => {
    press(pad, BTN.l1, false);
    state.tick += 1;
    host.update(1 / 60, state);
    assert.equal(gp.actions.telekinesis.pressed, true,
      'releasing a plain LB tap is the telekinesis edge');
  });
});

test('A pulls, B shoves, X pins, Y bombs and presses again to detonate', () => {
  withPad((pad) => press(pad, BTN.accept), (state) => {
    assert.equal(state.input.actions.deployWell, true, 'A is Pull');
  });
  withPad((pad) => press(pad, BTN.cancel), (state) => {
    assert.equal(state.input.actions.deployRepulsor, true, 'B is Shove');
  });
  withPad((pad) => press(pad, BTN.action), (state) => {
    assert.equal(state.input.actions.deployMassSeed, true, 'X is Pin');
  });
  // First press: with an impulse charge aboard, Bomb throws it. Second press: the armed charge
  // detonates instead of throwing another.
  withPad((pad, gp, state) => {
    state.player.cargo = { items: { cmdty_impulse_charge: 2 } };
    press(pad, BTN.alt);
  }, (state, gp, host, pad) => {
    assert.equal(state.input.actions.chargeThrow, true, 'Y throws the sticky charge');
    // Let the pad see a release, then press again with an armed charge out in the world.
    press(pad, BTN.alt, false);
    state.tick += 1; host.update(1 / 60, state);
    state.entityList = [{
      id: 91, type: 'charge', alive: true,
      data: { ownerId: state.playerId, armed: true },
    }];
    press(pad, BTN.alt);
    state.tick += 1; host.update(1 / 60, state);
    assert.equal(state.input.actions.chargeDetonate, true,
      'the second Y press detonates the armed charge');
  });
});

test('D-pad up interacts, D-pad down holds More, D-pad left mines, D-pad right brakes', () => {
  withPad((pad) => press(pad, BTN.dUp), (state, gp) => {
    assert.equal(gp.actions.dock.pressed, true, 'D-pad up publishes the interact verb');
  });
  withPad((pad) => press(pad, BTN.dDown), (state, gp) => {
    assert.equal(gp.actions.contextWheel.held, true, 'D-pad down is the wheel');
  });
  withPad((pad) => press(pad, BTN.dLeft), (state, gp) => {
    assert.equal(gp.actions.mine.held, true, 'D-pad left runs the beam');
  });
  withPad((pad) => press(pad, BTN.dRight), (state, gp) => {
    assert.equal(state.input.brake, true, 'D-pad right is full stop');
  });
});

test('R3 toggles the camera; LB+R3 cycles the target', () => {
  withPad((pad) => press(pad, BTN.r3), (state, gp) => {
    assert.equal(gp.actions.steeringView.pressed, true, 'R3 is the camera');
  });
  withPad((pad) => { press(pad, BTN.l1); press(pad, BTN.r3); }, (state, gp) => {
    assert.equal(gp.actions.cycleTarget.pressed, true, 'LB+R3 cycles targets');
  });
});

test('Start pauses and View opens the map', () => {
  withPad((pad) => press(pad, BTN.menu), (state, gp) => {
    assert.equal(gp.actions.pause.pressed, true, 'Start is pause');
  });
  withPad((pad) => press(pad, BTN.view), (state, gp) => {
    assert.equal(gp.actions.map.pressed, true, 'View is the map');
  });
});

test('glyphs flip with the last-used device and never print a blank', () => {
  setGamepadPromptBindings(null);
  setGamepadGlyphSet('xb');
  setPromptDevice('gamepad');
  assert.equal(promptLabel('dock'), '[ ↑ ]', 'the dock prompt prints the D-pad arrow on a pad');
  assert.equal(gamepadGlyphForAction('pull'), 'A');
  assert.equal(gamepadGlyphForAction('bomb'), 'Y');
  assert.equal(gamepadGlyphForAction('rig'), 'LB + X');
  assert.equal(gamepadGlyphForAction('telekinesis'), 'LB');
  setPromptDevice('kbm');
  assert.equal(promptLabel('dock'), '[ E ]', 'a key flips the prompt back');
  setPromptDevice('gamepad');
  setGamepadGlyphSet('ds');
  assert.equal(gamepadGlyphForAction('pull'), '✕', 'the PlayStation register follows the setting');
  setGamepadGlyphSet('xb');
  setPromptDevice('kbm');
  for (const action of Object.keys(GAMEPAD_DEFAULT_BINDINGS)) {
    const glyph = gamepadGlyphForName(GAMEPAD_DEFAULT_BINDINGS[action][0] || '');
    if (!GAMEPAD_DEFAULT_BINDINGS[action].length) continue;
    assert.ok(glyph, `${action} has no blank glyph`);
    assert.notEqual(glyph.toLowerCase(), 'unbound');
  }
});

test('HUD power tiles print the pad glyph and flip back with the keyboard', async () => {
  const { readOrdnanceModel } = await import('../src/ui/orrery/hudAdapter.js');
  const state = makeState();
  state.player = { id: 1, cargo: { items: {} }, tether: { active: false, load: 0 } };
  const bindings = {
    pull: ['Digit1'], shove: ['Digit2'], pin: ['Digit3'], bomb: ['Digit4'],
    rig: ['Digit5'], tether: ['Space', 'KeyF'],
  };
  state.input = { promptDevice: 'gamepad' };
  const pad = readOrdnanceModel(state, null, bindings);
  assert.equal(pad[1].key, 'A', 'Pull prints A');
  assert.equal(pad[2].key, 'B', 'Shove prints B');
  assert.equal(pad[3].key, 'X', 'Pin prints X');
  assert.equal(pad[4].key, 'Y', 'Bomb prints Y');
  assert.equal(pad[5].key, 'LB + X', 'Plow prints LB + X');
  assert.equal(pad[6].key, 'LT', 'the Line prints LT');
  state.input = { promptDevice: 'kbm' };
  const kbm = readOrdnanceModel(state, null, bindings);
  assert.equal(kbm[1].key, '1', 'a key flips Pull back to its key');
  assert.equal(kbm[5].key, '5', 'a key flips the Plow back');
});

test('rumble: the four CONTROLLER-1 beats, the shake setting, and a silent off', () => {
  assert.equal(HAPTIC_VERB_PULSES['projectile:hit'].ms, 120, 'a heavy hit taken is 120 ms');
  assert.ok(HAPTIC_VERB_PULSES['projectile:hit'].strong > HAPTIC_VERB_PULSES['projectile:hit'].weak,
    'a hit taken leads on the strong motor');
  assert.equal(HAPTIC_VERB_PULSES['boost:kick'].ms, 60, 'the boost kick is 60 ms');
  assert.equal(HAPTIC_VERB_PULSES['kill:thrown'].ms, 80, 'a throw kill is 80 ms');

  // A boost press pulses the kick through the real poller.
  withPad((pad) => press(pad, BTN.l3), (state, gp) => {
    assert.equal(gp.haptics.pulse?.strong, HAPTIC_VERB_PULSES['boost:kick'].strong, 'the boost click kicks');
  });

  // A throw kill is the short crack, not the generic thud.
  assert.equal(isThrownKillPayload({ presentation: { impactLink: { tag: 'massline_throw' } } }), true);
  assert.equal(isThrownKillPayload({ cause: 'massline_whip' }), true);
  assert.equal(isThrownKillPayload({ presentation: { impactLink: { tag: 'direct_contact' } } }), false);

  // Overload is a low CONTINUOUS pulse, distinct from the taut line's full hum.
  const overload = computeHapticFrame({
    lineActive: true, lineLoad: 0.9, lineOverload: true, tick: 8, haptics: 'full',
  });
  assert.ok(overload.enabled && overload.strong > 0.1, 'overload still buzzes');
  assert.ok(overload.strong < 0.45, `overload stays a LOW pulse (${overload.strong})`);
  const taut = computeHapticFrame({ lineActive: true, lineLoad: 0.9, haptics: 'full' });
  assert.ok(taut.strong > overload.strong, 'a taut line is stronger than the overload pulse');

  // Screen Shake at 0 is silence; absent means full.
  assert.equal(computeHapticFrame({ haptics: 'off', pulse: { strong: 1, weak: 1 } }).enabled, false);
});
