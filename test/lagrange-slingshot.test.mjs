import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { LAGRANGE_CORE } from '../src/data/lagrangeLevel.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { ensureSwarmSpaceLevel } from '../src/systems/swarmSpaceLevelRuntime.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import { isLagrangeSlingshot } from '../src/systems/lagrangeCrucible.js';

function setup(type = 'asteroid', speed = 500) {
  const state = createGameState(42), bus = createBus();
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, mass: 10 };
  state.entities.set(1, player); state.entityList.push(player); state.playerId = 1;
  const ctx = { state, bus, helpers: {} };
  runSession.init(ctx); survivalRun.init(ctx); swarmArena.init(ctx);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: 42, arenaId: 'lagrange_crucible' });
  state.run.phase = 'active'; state.mode = 'flight';
  const level = ensureSwarmSpaceLevel(state);
  const body = type === 'player' ? player : { id: 2, type, alive: true, pos: {}, vel: {}, mass: 10 };
  if (body !== player) { state.entities.set(2, body); state.entityList.push(body); }
  const events = []; bus.on('lagrange:slingshot', e => events.push(e));
  const sample = (angle, radius = 600, radial = false) => {
    const x = Math.cos(angle), z = Math.sin(angle);
    body.pos = { x: level.at.x + LAGRANGE_CORE.x + radius * x, z: level.at.z + LAGRANGE_CORE.z + radius * z };
    body.vel = radial ? { x: -speed*x, z: -speed*z } : { x: -speed*z, z: speed*x };
    state.tick++; state.simTime += 1/60; swarmArena.update();
  };
  return { state, body, sample, events };
}
function pass(h, radial = false) {
  for (const angle of [0, .25, .5, .75, 1]) h.sample(angle, 600, radial);
  h.sample(1, 760, radial);
}

test('the live room launches a tangential body once per pass and marks it for three seconds', () => {
  const h = setup(); pass(h);
  const impulse = consumePhysicsCommand(h.body).impulses[0];
  assert.ok(Math.abs(Math.hypot(impulse.x, impulse.z) / h.body.physicsBody.mass - 300) < 1e-6);
  assert.equal(h.events.length, 1); assert.equal(h.events[0].entityId, h.body.id);
  assert.ok(isLagrangeSlingshot(h.body, h.state.simTime + 2.9));
  assert.equal(isLagrangeSlingshot(h.body, h.state.simTime + 3.1), false);
  h.sample(1, 800); assert.equal(consumePhysicsCommand(h.body), null);
  pass(h); assert.equal(consumePhysicsCommand(h.body).impulses.length, 1); assert.equal(h.events.length, 2);
  swarmArena.destroy();
});

test('radial falls get no boost and player and loose-body speeds respect their caps', () => {
  let h = setup(); pass(h, true); assert.equal(consumePhysicsCommand(h.body), null); swarmArena.destroy();
  for (const [kind, cap] of [['player', 900], ['asteroid', 1400]]) {
    h = setup(kind, cap * .8); pass(h);
    const impulse = consumePhysicsCommand(h.body).impulses[0];
    assert.ok(Math.abs(Math.hypot(h.body.vel.x + impulse.x / h.body.physicsBody.mass, h.body.vel.z + impulse.z / h.body.physicsBody.mass) - cap) < 1e-6);
    swarmArena.destroy();
  }
});

import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';

test('a launched rock routes its impact through combat as thrown mass', () => {
  const h = setup(); pass(h);
  const victim = { id: 9, type: 'ship', alive: true, team: 2, pos: { ...h.body.pos },
    vel: { x: 0, z: 0 }, radius: 8, mass: 10, hull: 1, hullMax: 100, shield: 0, data: {} };
  h.state.entities.set(victim.id, victim); h.state.entityList.push(victim);
  const bus = swarmArena.bus, kills = [];
  bus.on('entity:killed', payload => kills.push(payload));
  const combatOwner = Object.create(combat);
  combatOwner.init({ state: h.state, bus, helpers: {}, registry: { get() { return null; } } });
  const collisions = Object.create(collisionConsequences);
  try {
    collisions.init({ state: h.state, bus, registry: { get(name) { return name === 'combat' ? combatOwner : null; } } });
    bus.emit('physics:impact', { consequenceKernelVersion: 1, tick: h.state.tick,
      aId: victim.id, bId: h.body.id, impulse: 5000, preSolveClosingSpeed: 500,
      pos: { ...victim.pos }, normal: { x: 1, z: 0 } });
    assert.equal(kills.length, 1);
    assert.equal(kills[0].presentation.cause, 'body_collision');
  } finally { collisions.destroy(); swarmArena.destroy(); }
});

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { createRunState } from '../src/core/runState.js';
import { fields } from '../src/systems/fields.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { activeSwarmSpaceLevel } from '../src/systems/swarmSpaceLevelRuntime.js';
import { stampPlayerThrow } from '../src/systems/collisionConsequences.js';
import { forecastThrow } from '../src/data/throwForecast.js';
import { placeEntity } from '../src/sim/runtime/simScenarioDriver.js';

/** Real room, its plates, its two pulls and the real solver. The pilot sits at the launch. */
async function openRoom(t, wave = 1) {
  const sim = createSimulation({ seed: 4, systems: [survivalArena, fields, collisionConsequences, physics, swarmArena] });
  const { state, bus, registry } = sim, solver = registry.get('physics');
  t.after(() => { solver._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 });
  Object.assign(state.run, { arenaId: 'lagrange_crucible', wave, phase: 'active' });
  state.playerId = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0, pos: { x: 80, z: 220 }, player: state.player })).id;
  bus.emit('run:wavePlanned', { wave, plan: planWave({ seed: 4, arenaId: 'lagrange_crucible', wave }), tick: 0 });
  assert.ok(await solver.prepareBackend(state, { reset: true }));
  for (const e of state.entityList) if (e.type === 'asteroid' || e.type === 'wreck') e.alive = false;
  const step = n => { for (let i = 0; i < n; i++) sim.step(SIM_DT); };
  step(70);
  const { at } = activeSwarmSpaceLevel(state), core = { x: at.x + LAGRANGE_CORE.x, z: at.z + LAGRANGE_CORE.z };
  const rides = [], slings = [];
  bus.on('lagrange:ride', p => rides.push(p.entityId));
  bus.on('lagrange:slingshot', p => slings.push(p.entityId));
  // `tilt` turns the throw outward from the way round.
  const load = (r, angle, speed, { way = 1, tilt = 0, thrown = true } = {}) => {
    const head = angle + way * (Math.PI / 2 - tilt);
    const body = sim.spawn({ type: 'payload', pos: { x: core.x + r * Math.cos(angle), z: core.z + r * Math.sin(angle) },
      vel: { x: Math.cos(head) * speed, z: Math.sin(head) * speed }, radius: 7, mass: 10, hull: 200, hullMax: 200,
      physicsBody: { schemaVersion: 1, mass: 10, radius: 7, inertiaY: 245, material: 'payload', dynamic: true, ccd: true, revision: 0 },
      data: { payloadType: 'freight' } });
    if (thrown) stampPlayerThrow(state, body);
    return body;
  };
  return { state, step, load, rides, slings };
}

test('wherever in the band a load is let go, it goes round clear of the jaws and comes back in seconds, thrown on along the same line', async t => {
  const h = await openRoom(t);
  for (const [r, angle, speed, how] of [[380, 0.2, 130], [520, 0.2, 130], [520, 2.9, 130, { way: -1 }],
    [600, -0.6, 130], [700, 0.2, 250], [520, 0.2, 130, { tilt: 0.6 }], [380, 0.2, 250, { tilt: -0.6 }], [450, 0.2, 700]]) {
    const body = h.load(r, angle, speed, how), from = { ...body.pos }, threw = { ...body.vel };
    h.slings.length = h.rides.length = 0;
    const since = h.state.simTime;
    while (!h.slings.includes(body.id) && h.state.simTime < since + 10) h.step(1);
    h.step(1);
    const what = `let go ${r} out at ${speed}`, took = h.state.simTime - since;
    assert.ok(h.slings.includes(body.id), `${what}: it comes round`);
    assert.ok(took < 8.5, `${what}: in ${took.toFixed(1)} s`);
    assert.ok(Math.hypot(body.pos.x - from.x, body.pos.z - from.z) < 90, `${what}: to where it was let go`);
    const now = Math.hypot(body.vel.x, body.vel.z), want = Math.min(1400, speed * 1.6);
    assert.ok(Math.abs(now - want) < want * 0.05, `${what}: thrown on at ${now.toFixed(0)}, not ${want}`);
    assert.ok((body.vel.x * threw.x + body.vel.z * threw.z) / (now * speed) > 0.99, `${what}: the way it was thrown`);
    assert.ok(body.data.thrownByPlayerUntil > h.state.simTime, 'still his throw when it lands');
    assert.deepEqual(h.rides, [body.id], 'the picture is told once');
    h.step(200);
    assert.deepEqual([h.rides.length, h.slings.length], [1, 1], 'one lap a throw, one kick');
    body.alive = false;
    h.step(1);
  }
});

test('in round seven the two solid launch posts leave the return path clear in both directions', async t => {
  const h = await openRoom(t, 7);
  const poles = h.state.entityList.filter(e => e.alive !== false && e.data?.launchPost === 'totem');
  assert.equal(poles.length, 2);
  const core = activeSwarmSpaceLevel(h.state).vortex;
  const pilot = h.state.entities.get(h.state.playerId);
  for (const way of [-1, 1]) {
    // Fly up beside the throw. A pilot still at the far launch can leave
    // a newly placed north-side payload outside the active physics area.
    placeEntity(pilot, core.x + 180, core.z + way * 500, Math.PI);
    h.step(2);
    h.slings.length = h.rides.length = 0;
    const body = h.load(500, way * Math.PI / 2, 250, { way });
    for (let i = 0; i < 540 && !h.slings.includes(body.id); i++) {
      h.step(1);
      for (const pole of poles) {
        assert.ok(Math.hypot(body.pos.x - pole.pos.x, body.pos.z - pole.pos.z) > body.radius + pole.radius,
          'the load keeps its line past the post');
      }
    }
    assert.deepEqual(h.rides, [body.id]);
    assert.deepEqual(h.slings, [body.id], 'the loaded sling comes back around');
    body.alive = false;
    h.step(1);
  }
});

test('a load nobody threw, and one still on the Rope, are not carried round', async t => {
  const h = await openRoom(t);
  h.load(500, 0.2, 200, { thrown: false });
  h.step(30);
  const held = h.load(500, 0.2, 200);
  h.state.player.tether = { active: true, targetId: held.id };
  h.step(30);
  assert.deepEqual(h.rides, []);
});

test('the dotted line bends round the core the way the load goes', async t => {
  const h = await openRoom(t);
  const body = h.load(520, 0.2, 250);
  const { points, rideFrom, rideTo } = forecastThrow(h.state, body, body.pos, body.vel);
  assert.deepEqual([rideFrom, rideTo], [0, Infinity]);
  for (let i = 0; i < 12; i++) {
    h.step(10);
    let off = Infinity;
    for (let k = 2; k < points.length; k += 2) {
      const x = points[k - 2], z = points[k - 1], dx = points[k] - x, dz = points[k + 1] - z;
      const along = Math.max(0, Math.min(1, ((body.pos.x - x) * dx + (body.pos.z - z) * dz) / (dx * dx + dz * dz)));
      off = Math.min(off, Math.hypot(x + dx * along - body.pos.x, z + dz * along - body.pos.z));
    }
    assert.ok(off < 12, `${(i + 1) / 6} s on it is ${off.toFixed(0)} off the line`);
  }
});
