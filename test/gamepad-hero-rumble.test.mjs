// fh2-feel-verbs-pad-hero-rumble — "The pad feels the big hits and the throw."
//
// hero:beat (heroBeat.js payload), massline:throw (masslineThrow.js release record) and
// telekinesis:cast ({ thrown, tick, dir }) join the existing HAPTIC_VERB_PULSES table:
// one pulse each through the same one-live-pulse gate, the cast grading strong by how
// many bodies left the hand. `off` suppresses every row at emit time; `low` halves the
// motors per the existing law in computeHapticFrame.
//
// Run: node --test test/gamepad-hero-rumble.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

let installedPad = null;
function makePad() {
  return {
    id: 'SpaceFace Synthetic Pad',
    index: 0,
    connected: true,
    mapping: 'standard',
    timestamp: 1,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false })),
    vibrationActuator: {
      calls: [],
      playEffect(type, params) { this.calls.push({ type, params }); return Promise.resolve('complete'); },
      reset() { this.resetCalls = (this.resetCalls || 0) + 1; },
      resetCalls: 0,
    },
  };
}
Object.defineProperty(globalThis, 'navigator', {
  value: { getGamepads: () => (installedPad ? [installedPad] : []) },
  configurable: true,
});

const {
  createGamepad,
  HAPTIC_VERB_PULSES,
} = await import('../src/systems/gamepad.js');
const { createBus } = await import('../src/core/eventBus.js');
const { tetherGameplay } = await import('../src/systems/tetherGameplay.js');
const { masslineThrow } = await import('../src/systems/masslineThrow.js');
const { stepSwingCommand } = await import('../src/core/flight/swingCommand.js');

function padState(overrides = {}) {
  return {
    tick: 1,
    mode: 'flight',
    playerId: 1,
    player: { tether: { active: false, load: 0 } },
    input: {},
    settings: {
      controls: { gamepad: { enabled: true } },
      accessibility: { haptics: 'full', reduceMotion: false, ...overrides },
    },
    entities: new Map([[1, { id: 1, type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } }]]),
  };
}

function step(gp, state, n = 1) {
  for (let i = 0; i < n; i++) { state.tick += 1; gp.tick(1 / 60, state); }
}

// Long enough for the longest row (telekinesis 140 ms ≈ 8 ticks) plus the min-gap
// to fully expire between emits.
const SETTLE = 12;

// The live emitters' payload shapes (heroBeat.js, masslineThrow.js, telekinesis.js).
const HERO_BEAT = { cause: 'throwKillHeavy', pos: { x: 10, z: -4 }, impactNormal: { x: 1, z: 0 }, massClass: 'heavy' };
const MASSLINE_THROW = {
  releaseId: 'massline:throw:test', source: 'massline', physicsEarned: true,
  payloadId: 42, payloadSpeed: 120, exitSpeed: 120, mode: 'snap-manual', tick: 7,
};
const TK_CAST = (thrown) => ({ thrown, tick: 7, dir: { x: 1, z: 0 } });

// The throw is emitted inside the cut. Run the actual pair of listeners in both orders.
function letGo({ phase, pilotSpeed, loadSpeed, throwFirst = false, roundCut = false, haptics = 'full' }) {
  installedPad = makePad();
  const state = padState({ haptics }), bus = createBus(), ctx = { state, bus };
  const ship = state.entities.get(1);
  ship.alive = true;
  ship.vel.z = pilotSpeed;
  const load = { id: 9, type: 'payload', alive: true, pos: { x: 100, z: 0 }, vel: { x: 0, z: loadSpeed } };
  state.entities.set(9, load);
  const throwing = Object.create(masslineThrow);
  if (throwFirst) throwing.init(ctx);
  const gp = createGamepad(ctx);
  if (!throwFirst) throwing.init(ctx);
  step(gp, state);
  const link = { attachmentId: 'tow', targetId: load.id };
  const rope = Object.assign(Object.create(tetherGameplay), ctx, { _active: link, registry: { get: () => null } });
  const tether = state.player.tether = { ...link, active: true, phase, restLength: 100 };
  for (let i = 0; i < 60; i++) stepSwingCommand(ship, load, tether, {}, false, 1 / 60);
  let cut;
  bus.on('tether:cut', p => { cut = p; });
  const attachments = {
    get: id => ({ id, state: 'active', ownerId: 1, targetId: load.id }),
    cut: () => ({ ok: true }),
  };
  assert.ok(rope._cutActive(attachments, state, ship, 0, null, roundCut));
  step(gp, state);
  const frame = gp.haptics;
  const frames = [];
  while (gp.haptics.pulse && frames.length < 20) { frames.push(gp.haptics); step(gp, state); }
  step(gp, state, SETTLE);
  assert.equal(gp.haptics.pulse, null);
  assert.equal(installedPad.vibrationActuator.calls.length, frames.length, 'no second kick');
  gp.destroy();
  throwing.destroy();
  return { cut, ticks: frames.length, frame, frames };
}

test('a drop, a fast free body and a pilot launch give one distinct pulse each', t => {
  const drop = letGo({ phase: 'slack', pilotSpeed: 300, loadSpeed: 0 });
  assert.equal(drop.cut.slackDrop, true);
  assert.ok(drop.ticks > 0 && drop.ticks <= 3 && drop.frame.weak < 0.2 && drop.frame.strong < 0.1);
  const body = { phase: 'slack', pilotSpeed: 300, loadSpeed: -120 };
  const thrown = letGo(body);
  assert.equal(thrown.cut.launchDv, 0);
  assert.equal(thrown.frame.strong, HAPTIC_VERB_PULSES['massline:throw'].strong);
  assert.deepEqual(letGo({ ...body, throwFirst: true }).frame.pulse, thrown.frame.pulse);
  const launch = { ...body, phase: 'loaded' };
  const short = letGo({ ...launch, pilotSpeed: 24 });
  const full = letGo(launch);
  assert.ok(short.cut.launchDv > 0 && full.cut.launchDv > 90);
  assert.ok(full.frame.strong > thrown.frame.strong && full.frame.strong > short.frame.strong);
  assert.ok(full.cut.razor && full.frame.weak === 1, 'the high motor carries the timing');
  assert.deepEqual(letGo({ ...launch, throwFirst: true }).frame.pulse, full.frame.pulse);
  assert.ok(drop.ticks < thrown.ticks && thrown.ticks < full.ticks);
  assert.equal(full.ticks, 8);
  assert.ok(full.frames.every((f, i, frames) => i === 0 || f.strong < frames[i - 1].strong));
  assert.ok(full.frames[3].strong > full.frames[3].weak, 'the snap gives way to the push');
  assert.equal(letGo({ ...launch, roundCut: true }).ticks, 0, 'round cleanup never throws the pilot');
  const low = letGo({ ...launch, haptics: 'low' }).frame;
  assert.equal(low.strong, full.frame.strong / 2);
  assert.equal(low.weak, full.frame.weak / 2);
  t.diagnostic(JSON.stringify([drop, thrown, short, full].map(({ cut, ticks, frame }) =>
    ({ launch: cut.launchDv, ticks, strong: frame.strong, weak: frame.weak }))));
});

test('a release cannot play through a muted pad or after the world changes', () => {
  installedPad = makePad();
  const state = padState({ haptics: 'off' }), bus = createBus();
  const gp = createGamepad({ state, bus });
  step(gp, state);
  const cut = () => bus.emit('tether:cut', { launchDv: 90 });
  cut();
  state.settings.accessibility.haptics = 'full';
  step(gp, state);
  assert.equal(gp.haptics.pulse, null, 'off at the time of the cut');
  cut();
  bus.emit('save:restoring');
  step(gp, state);
  assert.equal(gp.haptics.pulse, null, 'no replay after restore');
  cut();
  step(gp, state);
  assert.ok(gp.haptics.pulse);
  state.settings.accessibility.haptics = 'off';
  step(gp, state);
  state.settings.accessibility.haptics = 'full';
  step(gp, state);
  assert.equal(gp.haptics.pulse, null, 'muting cancels the live tail');
  gp.destroy();
});

test('hero beat, Line throw and TK cast each start one pulse; the cast grades by thrown count', () => {
  assert.deepEqual(HAPTIC_VERB_PULSES['hero:beat'], { strong: 1.0, weak: 0.5, ms: 80 });
  assert.deepEqual(HAPTIC_VERB_PULSES['massline:throw'], { strong: 0.6, weak: 0.4, ms: 100 });
  assert.deepEqual(HAPTIC_VERB_PULSES['telekinesis:cast'], { strong: 0.5, weak: 0.5, ms: 140 });

  installedPad = makePad();
  const bus = createBus();
  const state = padState();
  const gp = createGamepad({ bus, state });
  gp.tick(1 / 60, state);
  assert.equal(gp.connected, true);

  const cases = [
    ['hero:beat', HERO_BEAT, { strong: 1.0, weak: 0.5 }],
    ['massline:throw', MASSLINE_THROW, { strong: 0.6, weak: 0.4 }],
    // One body is the table floor; the big box (3+) lands the full 0.9.
    ['telekinesis:cast', TK_CAST(1), { strong: 0.5, weak: 0.5 }],
    ['telekinesis:cast', TK_CAST(2), { strong: 0.7, weak: 0.5 }],
    ['telekinesis:cast', TK_CAST(5), { strong: 0.9, weak: 0.5 }],
  ];
  for (const [event, payload, pulse] of cases) {
    step(gp, state, SETTLE);
    bus.emit(event, payload);
    step(gp, state);
    assert.deepEqual(gp.haptics.pulse, pulse, `${event} lays its pulse`);
    assert.equal(gp._lastVerbPulse, event, `${event} owns the pulse`);
    const lastCall = installedPad.vibrationActuator.calls.at(-1);
    assert.ok(lastCall && lastCall.type === 'dual-rumble', `${event} drives the actuator`);
  }

  // A whiff cast throws nothing and stays silent, like the cast's audio voice.
  step(gp, state, SETTLE);
  bus.emit('telekinesis:cast', TK_CAST(0));
  step(gp, state);
  assert.equal(gp.haptics.pulse, null, 'a zero-body cast never pulses');
  assert.equal(gp._lastVerbPulse, 'telekinesis:cast', 'the whiff never owned a pulse');
});

test('haptics off suppresses all three rows at emit time; back on full they pulse again', () => {
  installedPad = makePad();
  const bus = createBus();
  const state = padState({ haptics: 'off' });
  const gp = createGamepad({ bus, state });
  gp.tick(1 / 60, state);

  for (const [event, payload] of [
    ['hero:beat', HERO_BEAT],
    ['massline:throw', MASSLINE_THROW],
    ['telekinesis:cast', TK_CAST(3)],
  ]) {
    step(gp, state, SETTLE);
    bus.emit(event, payload);
    step(gp, state);
    assert.equal(gp.haptics.pulse, null, `${event} is silent while off`);
    assert.equal(gp._lastVerbPulse, null, `${event} never queued a beat to replay later`);
  }
  assert.equal(installedPad.vibrationActuator.calls.length, 0, 'off never drives the motors');

  state.settings.accessibility.haptics = 'full';
  step(gp, state, SETTLE);
  bus.emit('hero:beat', HERO_BEAT);
  step(gp, state);
  assert.deepEqual(gp.haptics.pulse, { strong: 1.0, weak: 0.5 }, 're-enabling pulses live events again');
});

test('haptics low halves the motors for every row per the existing law', () => {
  installedPad = makePad();
  const bus = createBus();
  const state = padState({ haptics: 'low' });
  const gp = createGamepad({ bus, state });
  gp.tick(1 / 60, state);

  // The player is still, unboosted and unlatched, so the pulse is the only channel:
  // motor output must be exactly half the full-level spec.
  const cases = [
    ['hero:beat', HERO_BEAT],
    ['massline:throw', MASSLINE_THROW],
    ['telekinesis:cast', TK_CAST(1)],
  ];
  for (const [event, payload] of cases) {
    step(gp, state, SETTLE);
    bus.emit(event, payload);
    step(gp, state);
    const spec = HAPTIC_VERB_PULSES[event];
    assert.deepEqual(gp.haptics.pulse, { strong: spec.strong, weak: spec.weak }, `${event} spec rides unscaled`);
    assert.equal(gp.haptics.strong, spec.strong * 0.5, `${event} strong halves at low`);
    assert.equal(gp.haptics.weak, spec.weak * 0.5, `${event} weak halves at low`);
  }
});

test('the haul is felt: a heavier slam for each ship, the burst biggest, and never a second pulse', () => {
  installedPad = makePad();
  const bus = createBus();
  const state = padState();
  const gp = createGamepad({ bus, state });
  gp.tick(1 / 60, state);
  const felt = (emits) => {
    step(gp, state, 24);
    for (const [event, payload] of emits) bus.emit(event, payload);
    step(gp, state);
    const pulse = gp.haptics.pulse && { ...gp.haptics.pulse };
    let ticks = pulse ? 1 : 0;
    while (gp.haptics.pulse && ticks < 60) { step(gp, state); if (gp.haptics.pulse) ticks++; }
    return { pulse, ms: Math.round(ticks * 1000 / 60) };
  };
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is ${b}`);

  // The kill that made the wreck pulses first on the same tick; the haul lifts it instead of being refused.
  const kill = { id: 9, killerId: 1, type: 'ship' };
  near(felt([['entity:killed', kill], ['haul:grew', { count: 8 }]]).pulse.strong, 0.9);
  assert.ok(felt([['haul:grew', { count: 1 }]]).pulse.strong < felt([['haul:grew', { count: 8 }]]).pulse.strong);
  assert.equal(felt([['haul:burst', { count: 2, struck: 1, reason: 'ship' }]]).pulse, null, 'two is not a burst');
  const big = felt([['haul:burst', { count: 8, struck: 1, reason: 'ship' }]]);
  near(big.pulse.strong, 1);
  assert.ok(Math.abs(big.ms - 280) <= 17, `the big burst lasts 280 ms (${big.ms})`);
  assert.equal(felt([['haul:burst', { count: 8, struck: 0, reason: 'glass' }]]).pulse, null, 'a burst that met nothing');
  assert.ok(felt([['haul:burst', { count: 4, struck: 0, reason: 'wall' }]]).pulse, 'a wall is felt');
  assert.equal(felt([['hero:beat', { ...HERO_BEAT, cause: 'haulBurst' }]]).pulse, null, 'the burst already gave its pulse');

  state.settings.accessibility.haptics = 'off';
  for (const event of ['haul:grew', 'haul:shed', 'haul:burst']) {
    assert.equal(felt([[event, { count: 8, struck: 2, reason: 'ship' }]]).pulse, null, `${event} is silent while off`);
  }
});
