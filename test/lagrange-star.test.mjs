// The star you feed (src/systems/lagrangeStar.js), in real rounds of the real room, run without a screen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { createBus } from '../src/core/eventBus.js';
import { runStar } from '../src/core/runState.js';
import { SIM_DT } from '../src/core/sim.js';
import { COMBAT_LAB_ARENAS } from '../src/data/combatLabSetups.js';
import { SWARM_HULL_UNLOCKS } from '../src/data/survivalUnlocks.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { stampPlayerThrow } from '../src/systems/collisionConsequences.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import {
  LAGRANGE_RIDE_SPEED, LAGRANGE_STAR, lagrangeSheltered, lagrangeStarFill, lagrangeStarFlee, lagrangeStarSwell,
  startLagrangeRide, stepLagrangeRide,
} from '../src/systems/lagrangeCrucible.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { broodRows } from './helpers/broodRows.mjs';
import { activeSwarmSpaceLevel } from '../src/systems/swarmSpaceLevelRuntime.js';

/** Round one of Lagrange with the pilot in it, as the game runs it. */
async function round(t, hull = 'ship_kestrel') {
  const bus = createBus(), aim = { x: 0, z: 0 };
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 4, bus,
    helpers: { raycastToPlane: () => ({ ...aim }) } });
  t.after(() => { runtime.getSystem('physics')._disableSg02DynamicAuthority?.(); runtime.dispose?.(); });
  const { state } = runtime;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.settings.gameplay.aiBackend = 'sg06-tactical';
  const { spawnPos } = COMBAT_LAB_ARENAS.find(arena => arena.id === 'lagrange_crucible');
  const pilot = runtime.spawn(makeShipEntitySpec(hull, { isPlayer: true, player: state.player, fittings: [],
    pos: spawnPos, rot: 0, team: 0 }));
  state.playerId = pilot.id;
  await runtime.getSystem('physics').prepareBackend(state, { reset: true });
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 4, arenaId: 'lagrange_crucible' });
  bus.emit('run:loadoutReady', {});
  const step = (n = 1) => { while (n-- > 0) runtime.step(SIM_DT); };
  const input = runtime.getSystem('input');
  const thrust = on => { (input._keys ||= Object.create(null)).KeyW = on; };
  for (let i = 0; i < 1200 && state.run.phase !== 'active'; i++) step();
  assert.equal(state.run.phase, 'active');
  const level = activeSwarmSpaceLevel(state), core = level.vortex;
  const out = body => Math.hypot(body.pos.x - core.x, body.pos.z - core.z);
  const seen = {};
  for (const event of ['lagrange:fed', 'lagrange:starSwell', 'lagrange:starBurst', 'entity:killed']) {
    seen[event] = [];
    bus.on(event, p => seen[event].push(p));
  }
  /** A rock the pilot has just let go of, on its way into the star. */
  const throwIn = () => {
    const rock = runtime.spawn({ type: 'asteroid', pos: { x: core.x - 230, z: core.z + 90 }, vel: { x: 430, z: -165 },
      radius: 14, mass: 83, hull: 200, hullMax: 200, data: {},
      physicsBody: { schemaVersion: 1, mass: 83, radius: 14, inertiaY: 245, material: 'rock', dynamic: true, ccd: true, revision: 0 } });
    stampPlayerThrow(state, rock);
    step(45);
  };
  const foe = (id, r, angle) => {
    const spec = makeEnemySpawnSpec(id, 1, { x: core.x + Math.cos(angle) * r, z: core.z + Math.sin(angle) * r });
    Object.assign(spec.data, { runCohort: 'survival', runWave: 1 });
    return runtime.spawn(spec);
  };
  const place = (x, z) => { Object.assign(pilot.pos, { x: core.x + x, z: core.z + z }); pilot.vel.x = pilot.vel.z = 0; };
  const pull = () => runtime.getSystem('fields').kernelList().find(field => field.id === 'survival_arena_field_a').strength;
  return { runtime, state, bus, pilot, aim, step, thrust, level, core, out, seen, throwIn, foe, place, pull };
}

test('thrown rocks feed it, it pays more and pulls harder, and the last one throws the room apart', async t => {
  const h = await round(t);
  const { state, seen } = h;
  h.thrust(true); h.step(20); h.thrust(false); // the round waits for his first act
  h.place(720, 300);
  const calm = h.pull();
  let throws = 1;
  h.throwIn();
  assert.equal(seen['lagrange:fed'].length, 1);
  assert.ok(seen['lagrange:fed'][0].credits > 10, 'worth more than a gunned-down wasp');
  assert.ok(h.pull() > calm);
  while (runStar(state.run).mass + 13 < LAGRANGE_STAR.full && throws < 12) { h.throwIn(); throws++; }
  assert.ok(throws >= 4 && throws <= 10, `${throws} throws`);
  const fed = seen['lagrange:fed'];
  assert.ok(fed.at(-1).credits > fed[0].credits * 1.4, 'a fuller star pays more');
  assert.ok(h.pull() > calm + 96, 'a small ship cannot hold against it any more');
  h.bus.emit('run:starRequested', { mass: LAGRANGE_STAR.brim });
  h.step(2);
  assert.equal(seen['lagrange:starSwell'].length, 0, 'full to the brim, and it waits for him');

  const foes = Array.from({ length: 12 }, (_, i) => h.foe(i % 3 ? 'wasp_swarmer' : 'reaver_pirate', 300 + (i % 4) * 130, i * 0.52));
  h.step(60);
  h.throwIn();
  assert.equal(seen['lagrange:starSwell'].length, 1, 'the last piece is his');
  assert.ok(lagrangeStarSwell(state) >= 0);
  const before = foes.map(h.out);
  h.step(45);
  const awake = foes.filter(body => body.alive !== false);
  assert.ok(awake.filter(body => h.out(body) > before[foes.indexOf(body)]).length > awake.length * 0.6, 'they run from it');
  assert.equal(seen['lagrange:starBurst'].length, 0);
  h.step(60);
  assert.equal(seen['lagrange:starBurst'].length, 1);
  assert.equal(lagrangeStarFill(state), 0, 'small and quiet again');
  assert.equal(h.pull(), calm, 'the pull is back to its calm strength while the round is still active');
  let fastest = 0;
  for (let i = 0; i < 60; i++) { h.step(); for (const body of foes) fastest = Math.max(fastest, Math.hypot(body.vel.x, body.vel.z)); }
  assert.ok(fastest > 380, `thrown at ${fastest}`);
  h.step(180);
  const his = seen['entity:killed'].filter(p => p.killerId === state.playerId && foes.some(body => body.id === p.id));
  assert.ok(his.length >= 4, `${his.length} of 12 died of it, and they are his`);
  assert.ok(his.some(p => p.presentation.cause !== 'generic'), 'on the wrecks, the walls and each other');
  assert.equal(h.pilot.alive !== false, true);
});

test('a full star never holds the pilot: he flies out from its very middle', async t => {
  const h = await round(t);
  h.bus.emit('run:starRequested', { mass: LAGRANGE_STAR.brim });
  h.step(2);
  h.place(20, 10);
  h.pilot.rot = 0;
  h.thrust(true);
  const hull = h.pilot.hull;
  for (let i = 0; i < 120; i++) { Object.assign(h.aim, { x: h.pilot.pos.x + 400, z: h.pilot.pos.z }); h.step(); }
  assert.ok(h.out(h.pilot) > 220, `${h.out(h.pilot)} out in two seconds`);
  assert.ok(h.pilot.hull > hull * 0.6);
});

test('it hurts and throws the pilot who stands beside it, and reaches the mites', async t => {
  const h = await round(t);
  const { state, pilot } = h, { pack } = h.runtime.getSystem('survivalArena').ctx.helpers;
  const strikes = [], strike = pack.strike;
  pack.strike = request => { strikes.push(request); return strike(request); };
  h.thrust(true); h.step(20); h.thrust(false);
  h.bus.emit('run:starRequested', { mass: LAGRANGE_STAR.brim });
  h.place(300, 240);
  h.step(20);
  assert.ok(strikes.some(row => row.radius > 140 && row.damage > 0), 'mites in its throat are eaten');
  h.throwIn();
  for (let i = 0; i < 90 && !h.seen['lagrange:starBurst'].length; i++) { h.place(300, 240); h.step(); }
  const life = () => pilot.hull + (pilot.shield || 0) + (pilot.armorHp || 0), hull = life();
  strikes.length = 0;
  let thrown = 0;
  for (let i = 0; i < 90; i++) { h.step(); thrown = Math.max(thrown, Math.hypot(pilot.vel.x, pilot.vel.z)); }
  t.diagnostic(`thrown at ${thrown.toFixed(0)}, ${hull.toFixed(0)} to ${life().toFixed(0)}`);
  assert.ok(thrown > 200);
  assert.ok(life() < hull - pilot.hullMax * 0.08 && life() > hull - pilot.hullMax * 0.46);
  assert.deepEqual(strikes.map(row => Math.round(row.radius)), [383, 767, 1150]);
  assert.ok(strikes.every(row => row.dv > 0 && row.ownerId === state.playerId));
});

test('no hull a pilot can pick is held by a full star, gust or no gust', async t => {
  for (const hull of ['ship_kestrel', ...SWARM_HULL_UNLOCKS.flatMap(row => row.grants.hulls)]) {
    const h = await round(t, hull);
    h.bus.emit('run:starRequested', { mass: LAGRANGE_STAR.brim });
    h.runtime.getSystem('survivalArena')._surgeScale = () => 1.8; // a Sling Gust, the room's own surge
    h.step(2);
    h.place(20, 10);
    h.pilot.rot = 0;
    h.thrust(true);
    let gone = Infinity;
    for (let i = 0; i < 240 && gone === Infinity; i++) {
      Object.assign(h.aim, { x: h.pilot.pos.x + 400, z: h.pilot.pos.z });
      h.step();
      if (h.out(h.pilot) > 220) gone = i / 60;
    }
    t.diagnostic(`${hull}: ${gone.toFixed(1)} s, ${Math.round(h.pilot.hull / h.pilot.hullMax * 100)}% hull, pull ${h.pull()}`);
    assert.ok(gone < 3 && h.pilot.alive !== false, `${hull} is held`);
  }
});

test('the round waits for the star when its last hull is the last piece', async t => {
  const h = await round(t);
  const { state, seen } = h, cleared = [];
  h.bus.on('run:waveCleared', () => cleared.push(state.simTime));
  h.thrust(true); h.step(20); h.thrust(false);
  h.place(1000, 500);
  const wave = h.runtime.getSystem('survivalWave');
  const living = () => state.entityList.filter(body => body.alive !== false && body.data?.runCohort === 'survival' && body.type === 'ship');
  let last = null;
  for (let i = 0; i < 6000 && !last; i++) {
    h.step();
    const rows = living();
    if (wave._admittedTotal >= wave._plannedBodies && wave._pendingBodies() === 0 && rows.length === 1) last = rows[0];
    else if (rows.length > 1) getCombatKernel(h.runtime.getSystem('survivalArena').ctx).routeDamage({ attackerId: state.playerId, targetId: rows[0].id,
      packet: scalarHitToDamagePacket({ damage: 5000, damageType: 'kinetic', pos: { ...rows[0].pos }, approach: { x: 1, z: 0 },
        source: { kind: 'test', hullId: 'x' } }), origin: { kind: 'test', id: 'x' } });
  }
  assert.ok(last, 'one hull left');
  h.bus.emit('run:starRequested', { mass: LAGRANGE_STAR.brim });
  Object.assign(last.pos, { x: h.core.x + 40, z: h.core.z });
  stampPlayerThrow(state, last);
  h.step(5);
  assert.equal(last.alive, false);
  assert.equal(seen['lagrange:starSwell'].length, 1);
  h.step(115);
  assert.equal(cleared.length, 0, 'not over yet');
  h.step(20);
  assert.equal(seen['lagrange:starBurst'].length, 1, 'it lets go');
  h.step(90);
  assert.equal(cleared.length, 1, 'and then the round is his');
});

test('live mites go down its throat, and its shove throws the rest further than their own legs could', async t => {
  const h = await round(t);
  const { state } = h, brood = broodRows(h.runtime);
  h.thrust(true); h.step(20); h.thrust(false);
  h.place(1000, 500);
  for (let i = 0; i < 3600 && brood.census().alive < 8; i++) { h.place(720, 300); h.step(); }
  h.step(); // the last of them are still waiting to be born
  const { body } = brood.census(), slots = [];
  for (let i = 0; i < body.alive.length; i++) if (body.alive[i]) slots.push(i);
  t.diagnostic(`${slots.length} mites in round ${state.run.wave}`);
  assert.ok(slots.length >= 8);
  h.bus.emit('run:starRequested', { mass: LAGRANGE_STAR.brim });
  const put = (slot, r, a) => { body.px[slot] = h.core.x + Math.cos(a) * r; body.pz[slot] = h.core.z + Math.sin(a) * r; };
  const near = slots.slice(0, 3), far = slots.slice(3);
  near.forEach((slot, i) => put(slot, 60, i * 2));
  h.step(16);
  assert.ok(near.every(slot => !body.alive[slot]), 'eaten');
  h.throwIn();
  h.step(70);
  far.forEach((slot, i) => { if (body.alive[slot]) put(slot, 600, 2 + i * 0.4); });
  let fastest = 0;
  for (let i = 0; i < 120; i++) { h.step(); for (const slot of far) if (body.alive[slot]) fastest = Math.max(fastest, Math.hypot(body.vx[slot], body.vz[slot])); }
  t.diagnostic(`thrown at ${fastest.toFixed(0)}, ${far.filter(slot => body.alive[slot]).length} of ${far.length} left`);
  assert.ok(fastest > 250);
});

test('a swell the round ended on, or a save was made in, gives the pilot his last piece back', async t => {
  const h = await round(t);
  h.bus.emit('run:starRequested', { mass: LAGRANGE_STAR.full, swellAt: h.state.simTime - 0.5 });
  h.step(3);
  assert.deepEqual({ ...runStar(h.state.run) }, { mass: LAGRANGE_STAR.brim, swellAt: null });
  h.step(150);
  assert.equal(h.seen['lagrange:starBurst'].length, 0);
});

test('round one opens with two of them riding round the star until the pilot comes', async t => {
  const h = await round(t);
  const pair = h.state.entityList.filter(body => body.data?.starOrbit === true);
  assert.equal(pair.length, 2);
  for (let i = 0; i < 600; i++) {
    h.step();
    for (const body of pair) assert.ok(h.out(body) > 350 && h.out(body) < 750, `${h.out(body)}: where a throw goes round`);
  }
  // The orbit breaks when the pilot comes within OPENING_ORBIT_NEAR (380) of a rider:
  // place him beside one wherever its arc has taken it, not at a fixed point it may have left.
  Object.assign(h.pilot.pos, { x: pair[0].pos.x + 60, z: pair[0].pos.z });
  h.pilot.vel.x = h.pilot.vel.z = 0;
  h.step(10);
  assert.ok(pair.some(body => body.data.starOrbit === false), 'and then they fight');
});

test('a load coming round goes in where he points', () => {
  const at = { x: 500, z: 0 }, vel = { x: 0, z: 460 }, out = { x: 0, z: 0 };
  const ride = startLagrangeRide(at.x, at.z, vel.x, vel.z);
  assert.ok(ride);
  let nearest = Infinity, lap = 0;
  for (let i = 0; i < 600 && nearest > 60; i++) {
    if (stepLagrangeRide(ride, at.x, at.z, vel.x, vel.z, SIM_DT, out, true) !== 'round') break;
    Object.assign(vel, out);
    at.x += vel.x * SIM_DT; at.z += vel.z * SIM_DT;
    lap = Math.max(lap, ride.lap);
    nearest = Math.min(nearest, Math.hypot(at.x, at.z));
  }
  assert.ok(lap >= Math.PI, 'half way round first');
  assert.ok(nearest <= 60);
  assert.ok(Math.hypot(vel.x, vel.z) >= LAGRANGE_RIDE_SPEED - 1);
});

test('a hull behind a wreck is sheltered, and that is where the ones nearby go', () => {
  const wall = { pos: { x: 400, z: 0 }, levelBox: { hx: 20, hz: 100 } }, core = { x: 0, z: 0 };
  assert.equal(lagrangeSheltered(core, { x: 520, z: 10 }, [wall]), true);
  assert.equal(lagrangeSheltered(core, { x: 300, z: 0 }, [wall]), false);
  assert.equal(lagrangeSheltered(core, { x: 0, z: 520 }, [wall]), false);
  const state = { simTime: 10, run: { arenaId: 'lagrange_crucible', telemetry: { star: { mass: 60, swellAt: 9.5 } } } };
  const level = { vortex: core, solids: [wall] }, to = {};
  assert.equal(lagrangeStarFlee(state, level, 390, 160, to), true);
  assert.equal(lagrangeSheltered(core, to, [wall]), true);
  assert.equal(lagrangeStarFlee(state, level, 0, -700, to), true);
  assert.ok(to.z < -1000, 'or straight out');
  state.run.telemetry.star.swellAt = null;
  assert.equal(lagrangeStarFlee(state, level, 0, -700, to), false);
});
