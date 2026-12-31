import test from 'node:test';
import assert from 'node:assert/strict';

// G18-02 "one set of keys" — WASD + mouse in both doors, Shift boost, 1–5 powers,
// F for the Line, Q the one context wheel (hold-Y on a pad), overflow verbs unbound but
// rebindable, untouched profiles migrated once, custom maps preserved.

import { createSimulation } from '../src/core/sim.js';
import { domKeyEvent, input } from '../src/systems/input.js';
import { resolveActionCodes, resolveActionLabel } from '../src/data/inputBindingLabels.js';
import { createSwarmCallinsDirector } from '../src/systems/swarmCallins.js';
import {
  contextActionAllowed,
  contextUiAllowed,
  contextHelpRows,
  inputContextFor,
} from '../src/data/inputContexts.js';
import {
  SWARM_DEFAULT_BINDINGS,
  SWARM_HELP_ROWS,
  isSwarmControls,
} from '../src/data/swarmControls.js';
import {
  GAMEPAD_DEFAULT_BINDINGS,
  resolveGamepadBindings,
} from '../src/systems/gamepad.js';
import {
  migrateOneSetOfKeysProfile,
  ONE_SET_OF_KEYS_VERSION,
} from '../src/core/graphicsProfileBootstrap.js';
import { REBINDABLE, GAMEPAD_REBINDABLE } from '../src/ui/screens/settings.js';
import { contextWheelSlices } from '../src/ui/contextWheel.js';
import { createGameState } from '../src/core/gameState.js';

// The R17 wheel: rarely-used verbs are wheel slices, capped at eight seats with contextual
// slices (site beam, scoop, call-in) always fitting first. Verbs a dogfight needs kept real
// keys instead — full stop X, scanner C, cloak V, mining beam G, strafe < >, reel on the
// Line's own hold.
const WHEEL_ACTIONS = [
  'siteBeam', 'scoop', 'cloak', 'countermeasure', 'cycleBomb',
  'autoFire', 'travelBurn', 'cruise', 'jettisonLot', 'deployBeacon', 'deployShieldPylon',
];

function flightState() {
  const state = createGameState(7);
  // The one-set-of-keys pilot flies with a shroud fitted: the sim's cloak runtime publishes
  // `available` into the hot `massline2` domain mirror, and the wheel reads exactly that field
  // to decide whether the Cloak slice exists. Without it the slice is correctly absent (see
  // "the Cloak slice shows only for a pilot who can cloak" below).
  state.massline2 = { cloak: { available: true } };
  return state;
}

function swarmState() {
  const s = flightState();
  s.run = { kind: 'survival', phase: 'active', ruleset: 'swarm' };
  return s;
}

function inputFor() {
  const sim = createSimulation({ seed: 11, systems: [input] });
  sim.state.mode = 'flight';
  sim.step();
  return { sim, keys: sim.registry.get('input') };
}

// ── the one table ─────────────────────────────────────────────────────────────

test('G18-02: the six-input table is the Adventure default', () => {
  const st = flightState();
  assert.deepEqual(resolveActionCodes(st, 'forward'), ['KeyW', 'ArrowUp']);
  assert.deepEqual(resolveActionCodes(st, 'reverse'), ['KeyS', 'ArrowDown']);
  // Pilot is the only default (owner 2026-12-11): A/D and the side arrows turn the nose, the mouse
  // only aims. Strafe keeps a direct key of its own off the letters, the < > pair, so a keyboard
  // pilot slides without opening the wheel (fh2-x-phone-verbs).
  assert.deepEqual(resolveActionCodes(st, 'yawLeft'), ['KeyA', 'ArrowLeft']);
  assert.deepEqual(resolveActionCodes(st, 'yawRight'), ['KeyD', 'ArrowRight']);
  assert.deepEqual(resolveActionCodes(st, 'strafeLeft'), ['Comma']);
  assert.deepEqual(resolveActionCodes(st, 'strafeRight'), ['Period']);
  assert.deepEqual(resolveActionCodes(st, 'boost'), ['ShiftLeft', 'ShiftRight']);
  assert.deepEqual(resolveActionCodes(st, 'contextWheel'), ['KeyQ']);
  assert.deepEqual(resolveActionCodes(st, 'pull'), ['Digit1', 'Numpad1', 'Mouse4']);
  assert.deepEqual(resolveActionCodes(st, 'shove'), ['Digit2', 'Numpad2', 'Mouse5']);
  assert.deepEqual(resolveActionCodes(st, 'pin'), ['Digit3', 'Numpad3']);
  assert.deepEqual(resolveActionCodes(st, 'bomb'), ['Digit4', 'Numpad4']);
  assert.deepEqual(resolveActionCodes(st, 'rig'), ['Digit5', 'Numpad5']);
});

test('G18-02: LMB fires and F also operates the Line', () => {
  const st = flightState();
  assert.deepEqual(resolveActionCodes(st, 'fire'), []);
  assert.deepEqual(resolveActionCodes(st, 'tether'), ['KeyF']);
  assert.equal(resolveActionLabel(st, 'fire'), 'LMB');
  assert.equal(resolveActionLabel(st, 'tether'), 'F');
  assert.equal(resolveActionLabel(st, 'telekinesis'), 'RMB');
  // Every overflow verb ships unbound — it lives on the wheel, not a key. The cloak keeps a
  // real seat (V) beside its slice; the wheel-only verbs hold none.
  for (const action of WHEEL_ACTIONS) {
    if (action === 'cloak') continue;
    assert.deepEqual(resolveActionCodes(st, action), [], `${action} unbound by default`);
  }
  assert.deepEqual(resolveActionCodes(st, 'brake'), ['KeyX']);
  assert.deepEqual(resolveActionCodes(st, 'scanPulse'), ['KeyC']);
  assert.deepEqual(resolveActionCodes(st, 'cloak'), ['KeyV']);
  assert.deepEqual(resolveActionCodes(st, 'mine'), ['KeyG']);
});

test('G18-02: a rebound key on the Line overrides the stock label', () => {
  const st = flightState();
  st.settings.controls.bindings = { tether: ['KeyZ'] };
  assert.equal(resolveActionLabel(st, 'tether'), 'Z');
});

// ── context gates and the wheel ───────────────────────────────────────────────

test('G18-02: contextWheel is admitted in flight, combat and swarm — refused docked', () => {
  assert.equal(contextActionAllowed(flightState(), 'contextWheel'), true);
  const combat = flightState();
  combat.playerId = 1;
  combat.player = { targetId: 2 };
  combat.entities = { get: (id) => (id === 1 ? { id: 1, team: 0 } : { id: 2, team: 1, alive: true }) };
  assert.equal(contextActionAllowed(combat, 'contextWheel'), true);
  // G18-02b: the wheel is in BOTH doors — a live Swarm run must admit it or Q resolves to
  // nothing and the overlay can never open (the bug the lead found on the real route).
  assert.equal(contextActionAllowed(swarmState(), 'contextWheel'), true);
  assert.equal(contextActionAllowed({ ...flightState(), mode: 'station' }, 'contextWheel'), false);
});

test('G18-02: every wheel slice is a context-legal action — nothing is unreachable', () => {
  const st = flightState();
  const slices = contextWheelSlices(st);
  // R17: eight seats, contextual slices first. Free flight seats the non-contextual verbs
  // in authored order — the beacon keeps its seat because open space is its only context.
  const actions = slices.map((s) => s.action);
  assert.deepEqual(actions,
    ['cargo', 'cloak', 'countermeasure', 'cycleBomb', 'autoFire', 'travelBurn', 'cruise', 'deployBeacon'],
    'free-flight ring: first eight non-contextual slices');
  for (const s of slices) {
    assert.equal(s.uiEvent ? contextUiAllowed(st, s.action) : contextActionAllowed(st, s.action), true, `${s.action} allowed in its context`);
  }
  // The site beam and the scoop are contextual — hidden until their context, not dead.
  assert.ok(!actions.includes('siteBeam'));
  assert.ok(!actions.includes('scoop'));
  // The cap defers the combat-context verbs — they surface in a fight where they are legal.
  const combat = flightState();
  combat.playerId = 1;
  combat.player = { targetId: 2 };
  combat.entities = { get: (id) => (id === 1 ? { id: 1, team: 0 } : { id: 2, team: 1, alive: true }) };
  const combatActions = contextWheelSlices(combat).map((s) => s.action);
  assert.ok(combatActions.includes('deployShieldPylon'), 'pylon surfaces in combat');
  assert.ok(combatActions.includes('jettisonLot'), 'jettison surfaces in combat');
});

test('G18-02: the Cloak slice shows only for a pilot who can cloak', () => {
  // First hour: no shroud module and no ghost_cloak skill, so the sim's cloak runtime never
  // publishes `available` — the ring must not seat a slice whose verb does nothing.
  const bare = createGameState(7);
  assert.ok(!contextWheelSlices(bare).some((s) => s.action === 'cloak'),
    'a pilot without a cloak is not offered the Cloak slice');
  // The freed seat is not wasted: the cap now surfaces the jettison in free flight.
  const withoutCloak = contextWheelSlices(bare).map((s) => s.action);
  assert.equal(withoutCloak.length, 8, 'the ring stays full');
  assert.ok(withoutCloak.includes('jettisonLot'),
    'the seat the dead slice held goes to the next legal verb');
  // A fitted shroud: the sim publishes `available` in the massline2 mirror and the slice returns.
  bare.massline2 = { cloak: { available: true } };
  assert.ok(contextWheelSlices(bare).some((s) => s.action === 'cloak'),
    'a fitted cloak brings the slice back');
});

test('G18-02: the flight help card teaches the wheel', () => {
  const rows = contextHelpRows(flightState(), (a) => resolveActionLabel(flightState(), a));
  const wheelRow = rows.find(([, verb]) => verb.startsWith('Wheel'));
  assert.ok(wheelRow, 'wheel row present');
  assert.equal(wheelRow[0], 'Q');
  const lineRow = rows.find(([, verb]) => verb.startsWith('Rope'));
  assert.equal(lineRow[0], 'F');
  const fireRow = rows.find(([, verb]) => verb === 'Hold to fire');
  assert.equal(fireRow[0], 'LMB');
});

test('G18-02: the Swarm card matches the unified table', () => {
  const verbs = Object.fromEntries(SWARM_HELP_ROWS.map(([k, v]) => [v, k]));
  assert.equal(verbs['Thrust'], 'W S');
  assert.equal(verbs['Turn'], 'A D');
  assert.equal(verbs['Brake / full stop'], 'X');
  assert.equal(verbs['Aim · hold to fire'], 'Mouse · LMB');
  assert.equal(verbs['Reel the Rope in · out'], '[ ]');
  assert.equal(verbs['Rope: tap to latch, tap again to let go'], 'F', 'the Rope is F; right mouse is telekinesis');
  assert.equal(verbs['Telekinesis · Right-drag a box, then click where to throw'], 'RMB');
  assert.equal(verbs['Boost: tap to kick the way your keys point · hold to run'], 'Shift');
  assert.equal(verbs['Interact'], 'E');
  // G18-02b: Q is the wheel in the Swarm door too; the Call-in slice lives inside it.
  assert.equal(verbs['Wheel — hold · aim · release'], 'Q');
  assert.deepEqual(SWARM_DEFAULT_BINDINGS.boost, ['ShiftLeft', 'ShiftRight']);
});

// ── the wheel channel ─────────────────────────────────────────────────────────

test('G18-02: a toggle slice latches and releases; a tap slice queues one press', () => {
  const { sim, keys } = inputFor();
  assert.equal(keys.applyWheelVerb({ action: 'brake', phase: 'toggle' }), true);
  assert.equal(keys.wheelLatchOn('brake'), true);
  sim.step();
  assert.equal(keys.wheelLatchOn('brake'), true);
  assert.equal(keys.applyWheelVerb({ action: 'brake', phase: 'toggle' }), true);
  assert.equal(keys.wheelLatchOn('brake'), false);

  // tap: one sampled edge through the same queue a key uses.
  assert.equal(keys.applyWheelVerb({ action: 'scanPulse', phase: 'tap' }), true);
  sim.step();
  // The press was consumed by the tick — the queue does not replay it.
  assert.equal(keys._keyEdgeQueue.some((e) => e.action === 'scanPulse'), false);
});

test('G18-02: wheel choices are context-gated and latches read context-truthfully', () => {
  const { sim, keys } = inputFor();
  sim.state.mode = 'station';
  assert.equal(keys.applyWheelVerb({ action: 'brake', phase: 'toggle' }), false);
  sim.state.mode = 'flight';
  // A flight latch survives; a live Swarm run then refuses Adventure-only verbs and
  // the same latch reads OFF while its context refuses it (the latch itself persists).
  assert.equal(keys.applyWheelVerb({ action: 'gyreSnare', phase: 'toggle' }), true);
  assert.equal(keys.wheelLatchOn('gyreSnare'), true);
  sim.state.run = { kind: 'survival', phase: 'active', ruleset: 'swarm' };
  assert.equal(keys.applyWheelVerb({ action: 'gyreSnare', phase: 'toggle' }), false);
  assert.equal(keys.applyWheelVerb({ action: 'aimedMine', phase: 'toggle' }), false);
  assert.equal(keys.wheelLatchOn('gyreSnare'), false);
  sim.state.run = { kind: 'adventure', phase: 'inactive', ruleset: null };
  assert.equal(keys.wheelLatchOn('gyreSnare'), true);
});

test('G18-02: wheelVerb domEvent descriptors drive the same channel (worker lane)', () => {
  const { keys } = inputFor();
  keys.ingestLaneDomEvent({ type: 'wheelVerb', action: 'strafeLeft', phase: 'toggle' });
  assert.equal(keys.wheelLatchOn('strafeLeft'), true);
  keys.ingestLaneDomEvent({ type: 'wheelVerb', action: 'strafeLeft', phase: 'toggle' });
  assert.equal(keys.wheelLatchOn('strafeLeft'), false);
});

test('G18-02: releasing held controls drops every wheel latch', () => {
  const { keys } = inputFor();
  keys.applyWheelVerb({ action: 'brake', phase: 'toggle' });
  keys.applyWheelVerb({ action: 'reelIn', phase: 'toggle' });
  assert.equal(keys.wheelLatchOn('brake'), true);
  keys.releaseHeldControls('window-blur');
  assert.equal(keys.wheelLatchOn('brake'), false);
  assert.equal(keys.wheelLatchOn('reelIn'), false);
});

test('G18-02: holding contextWheel publishes a held level on actions', () => {
  const { sim, keys } = inputFor();
  assert.equal(sim.state.input.actions.contextWheel, false);
  keys._keys.KeyQ = true;
  sim.step();
  assert.equal(sim.state.input.actions.contextWheel, true);
  keys._keys.KeyQ = false;
  sim.step();
  assert.equal(sim.state.input.actions.contextWheel, false);
});

// ── G18-02b: the wheel on the real route ─────────────────────────────────────

test('G18-02b: holding Q through the real DOM key path opens the wheel in a live Swarm run', () => {
  const { sim, keys } = inputFor();
  sim.state.run = { kind: 'survival', phase: 'active', ruleset: 'swarm' };
  // The exact descriptor the window keydown listener hands domKeyEvent — code, pressed,
  // repeat, blocked. Before the fix this dropped at the Swarm allowlist and the wheel
  // could never open on the shipped route.
  domKeyEvent(keys, { type: 'keydown', code: 'KeyQ', pressed: true, repeat: false, blocked: false });
  sim.step();
  assert.equal(sim.state.input.actions.contextWheel, true,
    'a held Q in a live Swarm run must publish actions.contextWheel');
  assert.equal(sim.state.input.actions.callIn, false,
    'the wheel hold is a level, never a call-in edge');
  domKeyEvent(keys, { type: 'keyup', code: 'KeyQ', pressed: false });
  sim.step();
  assert.equal(sim.state.input.actions.contextWheel, false);
});

test('G18-02b: the Swarm wheel seats its legal slices and Call-in only while a charge waits', () => {
  const st = swarmState();
  const base = contextWheelSlices(st, 0).map((s) => s.action);
  assert.deepEqual(base, [], 'R17: every Adventure slice is Swarm-illegal — an empty queue shows an empty ring');
  const charged = contextWheelSlices(st, 1).map((s) => s.action);
  assert.deepEqual(charged, ['callIn'], 'a stocked call surfaces the Call-in slice');
  assert.equal(contextWheelSlices(st, 1, 'smart_bomb')[0].label, 'Smart Bomb', 'and wears the name of what goes off');
});

test('G18-02b: a wheel Call-in tap fires the real Swarm edge — and stays Swarm-only', () => {
  const { sim, keys } = inputFor();
  sim.state.run = { kind: 'survival', phase: 'active', ruleset: 'swarm' };
  assert.equal(keys.applyWheelVerb({ action: 'callIn', phase: 'tap' }), true);
  sim.step();
  assert.equal(sim.state.input.actions.callIn, true,
    'the wheel verb must reach actions.callIn — the flag the director edges on');
  // Adventure flight refuses it: Call-in is a Swarm verb, not a second fire button.
  sim.state.run = { kind: 'adventure', phase: 'inactive', ruleset: null };
  assert.equal(keys.applyWheelVerb({ action: 'callIn', phase: 'tap' }), false);
});

// ── the pad ───────────────────────────────────────────────────────────────────

test('G18-02/CONTROLLER-1: the pad speaks the same table — hold D-pad down is the wheel', () => {
  const m = GAMEPAD_DEFAULT_BINDINGS;
  assert.deepEqual([...m.massline], ['l2']);        // LT the Line
  assert.deepEqual([...m.fire], ['r2']);
  assert.deepEqual([...m.breakRoll], ['r1']);       // RB rolls
  assert.deepEqual([...m.boost], ['l3']);           // click the drive stick to boost
  assert.deepEqual([...m.brake], ['dRight']);       // D-pad right is full stop
  assert.deepEqual([...m.dock], ['dUp']);           // D-pad up interact
  assert.deepEqual([...m.contextWheel], ['dDown']); // hold D-pad down: the wheel
  assert.deepEqual([...m.map], ['view']);
  // The five powers in rank order on the right thumb and the left bumper.
  assert.deepEqual([...m.pull], ['accept']);
  assert.deepEqual([...m.shove], ['cancel']);
  assert.deepEqual([...m.pin], ['action']);
  assert.deepEqual([...m.bomb], ['alt']);
  assert.deepEqual([...m.rig], ['l1+action']);
  assert.deepEqual([...m.telekinesis], ['l1']);
  // The LB shift layer's spare combat seats.
  assert.deepEqual([...m.countermeasure], ['l1+accept']);
  assert.deepEqual([...m.scanPulse], ['l1+cancel']);
  // The beam and the lash keep real seats — a held verb needs a button's two edges.
  assert.deepEqual([...m.mine], ['dLeft']);
  assert.deepEqual([...m.gyreSnare], ['l1+alt']);
  assert.deepEqual([...m.cargo], []);               // the bag is a wheel slice on a pad
  // Overflow verbs hold no pad seat — they live on the wheel.
  for (const a of ['travelBurn', 'cycleBomb', 'siteBeam',
    'cloak', 'cruise', 'deployBeacon', 'deployShieldPylon', 'jettisonLot']) {
    assert.deepEqual([...m[a]], [], `pad ${a} unbound — wheel`);
  }
});

test('G18-02: a saved pad remap outranks the reseated defaults', () => {
  const settings = { controls: { gamepad: { bindings: { fire: ['l2'] } } } };
  const resolved = resolveGamepadBindings(settings);
  // The player's saved LT fire survives; the reseated massline default defers rather
  // than silently double-firing both verbs on one trigger.
  assert.deepEqual([...resolved.fire], ['l2']);
  assert.ok(!resolved.massline.includes('l2'));
});

// ── migration ─────────────────────────────────────────────────────────────────

test('G18-02: an untouched profile migrates once to the new defaults', () => {
  const settings = { controls: { bindings: { tether: ['Space', 'KeyF'] } } };
  migrateOneSetOfKeysProfile(settings);
  assert.equal(settings.controls.bindings, null);
  assert.equal(settings.controls.oneSetOfKeysVersion, ONE_SET_OF_KEYS_VERSION);
  // Idempotent — a second pass is a no-op.
  settings.controls.bindings = { brake: ['KeyB'] };
  migrateOneSetOfKeysProfile(settings);
  assert.deepEqual(settings.controls.bindings, { brake: ['KeyB'] });
});

test('G18-02: a real custom binding is never rewritten', () => {
  const settings = { controls: { bindings: { tether: ['KeyF'], brake: ['KeyB'] } } };
  migrateOneSetOfKeysProfile(settings);
  assert.deepEqual(settings.controls.bindings, { tether: ['KeyF'], brake: ['KeyB'] });
  assert.equal(settings.controls.oneSetOfKeysVersion, ONE_SET_OF_KEYS_VERSION);
});

// ── Settings coverage ─────────────────────────────────────────────────────────

test('G18-02: Settings lists the wheel and every wheel slice as rebindable', () => {
  assert.ok(REBINDABLE.includes('contextWheel'));
  assert.ok(GAMEPAD_REBINDABLE.includes('contextWheel'));
  for (const action of ['brake', 'reelIn', 'reelOut', 'strafeLeft', 'strafeRight',
    'gyreSnare', 'cloak', 'countermeasure', 'scanPulse', 'cycleBomb',
    'travelBurn', 'cruise', 'jettisonLot', 'deployBeacon', 'deployShieldPylon',
    'siteBeam', 'mine', 'autoFire']) {
    assert.ok(REBINDABLE.includes(action), `keyboard rebind row: ${action}`);
  }
  for (const action of ['brake', 'mine', 'travelBurn', 'gyreSnare']) {
    assert.ok(GAMEPAD_REBINDABLE.includes(action), `pad rebind row: ${action}`);
  }
});

// ── the call-in queue publication (feeds the wheel's Call-in slice) ───────────

test('G18-02b: the call-in director publishes queue depth the wheel can gate on', () => {
  const events = [];
  const st = swarmState();
  st.mode = 'flight';
  st.input = { actions: {} };
  st.playerId = 1;
  st.entities = new Map([[1, { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 } }]]);
  const bus = { emit: (type, payload) => events.push({ type, payload }), on: () => () => {} };
  const boot = () => {
    const made = createSwarmCallinsDirector({ state: st, bus, registry: { get: () => null },
      helpers: { spawnEntity: (spec) => ({ ...spec, id: 2, alive: true }) } });
    made.init();
    return made;
  };
  const shown = () => events.filter((e) => e.type === 'swarm:callinQueued').at(-1).payload;
  // Two bought charges, on the run's own ledger as the armory writes them.
  const charge = (callinId) => ({ kind: 'swarm_callin', callinId, count: 1 });
  st.run = { ...st.run, phase: 'active', modifiers: [charge('turret_drop'), charge('decoy')] };
  let director = boot();
  director.update(1 / 60, st);
  assert.deepEqual(shown(), { pending: 2, callinId: 'turret_drop' });
  assert.equal(events.find((e) => e.type === 'swarm:teach').payload.verb, 'contextWheel', 'the pilot is told where it is');
  // The same actions.callIn edge the wheel's tap mints spends the oldest and re-publishes.
  st.input.actions.callIn = true;
  director.update(1 / 60, st);
  assert.deepEqual(shown(), { pending: 1, callinId: 'decoy' });
  // A run picked up again later still has what it bought.
  st.input.actions.callIn = false;
  director = boot();
  director.update(1 / 60, st);
  assert.deepEqual(shown(), { pending: 1, callinId: 'decoy' });
  // Between rounds the slice goes and a press spends nothing.
  st.run.phase = 'draft';
  st.input.actions.callIn = true;
  director.update(1 / 60, st);
  assert.deepEqual(shown(), { pending: 0, callinId: null });
  assert.equal(director.callinState().queued, 1);
});
