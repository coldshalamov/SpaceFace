// Slack rope is ordinary flight. A turn held on a tight rope starts a swing, thrust keeps it,
// and the brake, letting go of thrust or a rope gone slack ends it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { SWING_COMMAND, clearSwing, stepSwingCommand, swingOf } from '../src/core/flight/swingCommand.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

const DEG = 180 / Math.PI;
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

// ---- the rule on its own: a ship 100 out on a 100 rope, going round at 50 ----
function hand({ phase = 'loaded', distance = 100, opening = 0, rot = Math.PI / 2 } = {}) {
  const ship = { pos: { x: distance, z: 0 }, vel: { x: opening, z: 50 }, rot };
  const load = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  const tether = { active: true, targetId: 2, attachmentId: 'a', restLength: 100, phase };
  const stick = { throttle: 1, turn: 0, brake: false };
  const step = (n = 1, flown = true) => {
    let on = false;
    for (let i = 0; i < n; i++) on = stepSwingCommand(ship, load, tether, stick, flown, SIM_DT);
    return on;
  };
  const swing = () => { stick.turn = 1; assert.equal(step(14), true); stick.turn = 0; };
  return { ship, load, tether, stick, step, swing };
}

test('a turn held 14 steps on a tight rope starts a swing, and thrust alone keeps it', () => {
  for (const phase of ['capture', 'loaded', 'overload']) {
    const h = hand({ phase });
    assert.equal(h.step(600), false, 'thrust alone is a tow');
    h.stick.turn = 1;
    assert.equal(h.step(13), false);
    assert.equal(h.step(), true);
    h.stick.turn = 0;
    assert.equal(h.step(600), true);
    h.stick.turn = -1;
    assert.equal(h.step(), true, 'countersteering a swing does not end it');
  }
});

test('taps, nudges and a changed mind do not add up to a held turn', () => {
  const taps = hand();
  for (let i = 0; i < 20; i++) {
    taps.stick.turn = 1;
    assert.equal(taps.step(13), false);
    taps.stick.turn = 0;
    assert.equal(taps.step(), false);
  }
  const nudge = hand();
  nudge.stick.turn = 0.19;
  assert.equal(nudge.step(300), false);
  const weave = hand();
  for (let i = 0; i < 20; i++) {
    weave.stick.turn = i % 2 ? 1 : -1;
    assert.equal(weave.step(10), false);
  }
  weave.stick.turn = -1;
  assert.equal(weave.step(13), false);
  assert.equal(weave.step(), true, 'the other way takes the same 14 steps');
});

test('the brake, thrust let go, or 13 slack steps end a swing; a shorter gap does not', () => {
  const braked = hand();
  braked.swing();
  braked.stick.brake = true;
  assert.equal(braked.step(), false);
  braked.stick.brake = false;
  assert.equal(braked.step(60), false, 'and it does not come back by itself');

  const coasting = hand();
  coasting.swing();
  coasting.stick.throttle = 0;
  assert.equal(coasting.step(), false);
  coasting.stick.throttle = 1;
  assert.equal(coasting.step(60), false);

  const slack = hand();
  slack.swing();
  slack.tether.phase = 'slack';
  slack.ship.pos.x = 70;
  assert.equal(slack.step(12), true);
  assert.equal(slack.step(), false);

  const breathing = hand();
  breathing.swing();
  for (let i = 0; i < 20; i++) {
    breathing.ship.pos.x = 70;
    breathing.tether.phase = 'slack';
    assert.equal(breathing.step(12), true);
    breathing.tether.phase = 'loaded';
    assert.equal(breathing.step(), true);
  }
});

test('a held turn on loose rope never starts a swing, except one about to come tight the way the nose already points', () => {
  const start = options => {
    const h = hand({ phase: 'slack', ...options });
    h.stick.turn = 1;
    return h.step(60);
  };
  assert.equal(start({ distance: 70 }), false, 'well inside the rope');
  assert.equal(start({ distance: 90, opening: -30 }), false, 'closing on the load');
  assert.equal(start({ distance: 90, rot: Math.PI }), false, 'the swing would turn the nose against the key');
  assert.equal(start({ distance: 90 }), true);
});

test('another hand on the helm ends the swing, and its steering never starts one', () => {
  const h = hand();
  h.swing();
  h.stick.turn = 1;
  assert.equal(h.step(60, false), false);
  h.stick.turn = 0;
  assert.equal(h.step(), false);
});

test('a new rope starts from nothing, even when it replaces the old one between two steps', () => {
  const h = hand();
  h.swing();
  assert.ok(swingOf(h.ship).swept > 0);
  h.tether.attachmentId = 'b';
  assert.equal(h.step(), false);
  assert.ok(swingOf(h.ship).swept < 0.01);
});

test('a load that breaks mid-swing hands the swing and its sweep to the wreck left on the rope', () => {
  const h = hand();
  h.swing();
  const { swept } = swingOf(h.ship);
  h.tether.targetId = 3;
  h.tether.phase = 'capture';
  assert.equal(h.step(), true);
  assert.ok(swingOf(h.ship).swept > swept);
});

test('the sweep counts radians round the load under tension, and outlives the cut until the next catch', () => {
  const h = hand();
  h.step(120); // 50 / 100 rad/s for 2 s
  assert.ok(Math.abs(swingOf(h.ship).swept - 1) < 1e-9);
  h.tether.phase = 'slack';
  h.step(60);
  assert.ok(Math.abs(swingOf(h.ship).swept - 1) < 1e-9, 'slack rope adds nothing');
  h.tether.active = false;
  assert.equal(h.step(60), false);
  assert.ok(Math.abs(swingOf(h.ship).swept - 1) < 1e-9, 'letting go can still read it');
  Object.assign(h.tether, { active: true, phase: 'loaded' });
  h.step();
  assert.ok(swingOf(h.ship).swept < 0.01);
  assert.deepEqual(Object.keys(h.ship), ['pos', 'vel', 'rot'], 'nothing lands on the ship, which is saved');
  clearSwing(h.ship);
  assert.equal(swingOf(h.ship).swept, 0);
});

test('a broken body reading leaves the pilot flying and the sweep finite', () => {
  const h = hand();
  h.swing();
  h.load.vel.z = NaN;
  assert.equal(h.step(), false);
  assert.ok(Number.isFinite(swingOf(h.ship).swept));
});

// ---- the same rule with real keys, the real drive, Rapier and the real Rope ----
async function flight(t, { mass = 35, rock = false, away = 90, velocity = { x: 0, z: 0 }, rot = 0 } = {}) {
  const sim = createSimulation({ seed: 4, systems: [input, actions, flightV3, physics, combat, tetherGameplay] });
  const { state, registry } = sim;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.bounds = null;
  const ship = sim.spawn(makeShipEntitySpec('ship_kestrel', {
    team: 0, isPlayer: true, player: state.player, pos: { x: 0, z: 0 }, rot,
  }));
  Object.assign(ship.vel, velocity);
  state.playerId = ship.id;
  const radius = rock ? 14 : 7;
  const load = sim.spawn({ type: rock ? 'asteroid' : 'payload', pos: { x: away, z: 0 }, radius, mass, hull: 1e5, hullMax: 1e5,
    physicsBody: { schemaVersion: 1, mass, radius, inertiaY: radius * radius * 0.5 * mass, material: 'payload',
      dynamic: !rock, ccd: !rock, revision: 0 },
    data: rock ? { typeId: 'ast_common_rock' } : { payloadType: 'freight' } });
  const world = registry.get('physics');
  t.after(() => { world._disableSg02DynamicAuthority(); sim.dispose(); });
  assert.equal(await world.prepareBackend(state, {}), true);
  const helm = registry.get('input');
  const key = (code, pressed) => helm.ingestLaneDomEvent({ type: pressed ? 'keydown' : 'keyup', code, pressed });
  const step = (n = 1) => { for (let i = 0; i < n; i++) sim.step(SIM_DT); };
  const pressF = () => { key('KeyF', true); step(2); key('KeyF', false); };
  const latch = () => { pressF(); assert.equal(state.player.tether.targetId, load.id); };
  const across = () => {
    const x = load.pos.x - ship.pos.x, z = load.pos.z - ship.pos.z;
    return Math.abs(x * (load.vel.z - ship.vel.z) - z * (load.vel.x - ship.vel.x)) / Math.hypot(x, z);
  };
  const steered = () => ship._flightFrame.orbitAssist.active;
  return { sim, state, ship, load, key, step, pressF, latch, across, steered };
}

for (const [name, options] of [['10 t', { mass: 10 }], ['35 t', { mass: 35 }], ['105 t', { mass: 105 }], ['a rock', { mass: 400, rock: true }]]) {
  test(`flying past ${name}, F then W alone never turns the nose`, async t => {
    const f = await flight(t, { ...options, velocity: { x: 0, z: 195 }, rot: Math.PI / 2 });
    f.key('KeyW', true);
    f.latch();
    let turned = 0;
    for (let i = 0; i < 180; i++) {
      f.step();
      turned = Math.max(turned, Math.abs(wrap(f.ship.rot - Math.PI / 2)) * DEG);
      assert.equal(f.steered(), false);
    }
    t.diagnostic(`most the nose turned in 3 s: ${turned.toFixed(2)} degrees`);
    assert.ok(turned < 1);
  });
}

test('a turn on slack rope is the same turn, on the same path, as with no rope', async t => {
  const fly = async roped => {
    const bow = -30 / DEG;
    const f = await flight(t, { away: 160, velocity: { x: 150 * Math.cos(bow), z: 150 * Math.sin(bow) }, rot: bow });
    if (roped) f.latch(); else f.step(2);
    const nose = f.ship.rot, course = Math.atan2(f.ship.vel.z, f.ship.vel.x);
    f.key('KeyW', true);
    f.key('KeyD', true);
    for (let i = 0; i < 40; i++) {
      f.step();
      if (roped) assert.equal(f.state.player.tether.phase, 'slack');
    }
    return [wrap(f.ship.rot - nose) * DEG, wrap(Math.atan2(f.ship.vel.z, f.ship.vel.x) - course) * DEG];
  };
  const free = await fly(false), slack = await fly(true);
  t.diagnostic(`nose ${slack[0].toFixed(1)} against ${free[0].toFixed(1)}, path ${slack[1].toFixed(1)} against ${free[1].toFixed(1)}`);
  assert.ok(free[0] > 60 && free[1] > 50);
  assert.ok(Math.abs(slack[0] - free[0]) <= 8 && Math.abs(slack[1] - free[1]) <= 8);
});

async function tow(t) {
  const f = await flight(t, { rot: Math.PI });
  f.latch();
  f.key('KeyW', true);
  f.step(300);
  assert.notEqual(f.state.player.tether.phase, 'slack');
  return f;
}

test('a 12-step tap on a tow stays a tow; 15 steps starts a swing', async t => {
  for (const [steps, low, high] of [[12, 20, 100], [15, 300, 450]]) {
    const f = await tow(t);
    f.key('KeyD', true);
    f.step(steps);
    f.key('KeyD', false);
    f.step(240);
    t.diagnostic(`${steps} steps of D: ${f.across().toFixed(0)} across 4 s later`);
    assert.equal(f.steered(), steps > 14);
    assert.ok(f.across() > low && f.across() < high);
  }
});

test('X or W up hands a live swing back at once', async t => {
  for (const [code, pressed] of [['KeyX', true], ['KeyW', false]]) {
    const f = await tow(t);
    f.key('KeyD', true);
    f.step(20);
    f.key('KeyD', false);
    f.step(60);
    assert.equal(f.steered(), true);
    assert.ok(swingOf(f.ship).swept > 0.5);
    f.key(code, pressed);
    f.step();
    assert.equal(f.steered(), false);
    f.key(code, !pressed);
    f.step(30);
    assert.equal(f.steered(), false, 'the pilot has to ask for the next one');
  }
});

test('letting go and catching again never inherits the swing', async t => {
  const f = await tow(t);
  f.key('KeyD', true);
  f.step(20);
  f.key('KeyD', false);
  f.step(30);
  assert.equal(f.steered(), true);
  f.pressF();
  assert.equal(f.state.player.tether.active, false);
  assert.ok(swingOf(f.ship).swept > 0.1);
  f.pressF();
  assert.equal(f.state.player.tether.active, true);
  f.step(30);
  assert.equal(f.steered(), false);
});
