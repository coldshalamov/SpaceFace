import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../../src/core/sim.js';
import { createRunState } from '../../src/core/runState.js';
import { physics } from '../../src/core/physics.js';
import { combat } from '../../src/systems/combat.js';
import { collisionConsequences } from '../../src/systems/collisionConsequences.js';
import { tumbleStates } from '../../src/systems/tumbleStates.js';
import { battle } from '../../src/systems/battle.js';
import { masslineThrow } from '../../src/systems/masslineThrow.js';
import { telekinesis } from '../../src/systems/telekinesis.js';
import { mining } from '../../src/systems/mining.js';
import { makeShipEntitySpec } from '../../src/systems/ships.js';
import { makeEnemySpawnSpec } from '../../src/systems/enemySpawnSpec.js';
import { applySwarmFeelSpec } from '../../src/systems/waveMaterialization.js';
import { swarmFeel } from '../../src/data/swarmFeelProfile.js';
import { input, applyFlightKeyEvent } from '../../src/systems/input.js';
import { actions } from '../../src/systems/actions.js';
import { flightV3 } from '../../src/systems/flightV3.js';
import { noteSwarmPilotAction } from '../../src/systems/swarmSafety.js';
import { readKickStamp } from '../../src/combat/impulseKernel.js';
import { rememberBladeVelocity } from '../../src/combat/ramBlade.js';
import * as L from '../../src/core/battle/battleLayout.js';
import { telekinesisDeltaV, telekinesisLevelFor, TELEKINESIS_ORBIT_THROW_BOXES } from '../../src/data/telekinesis.js';

async function arena(t, nodes, fly = false, salvage = false, extra = [], hull = 'ship_kestrel') {
  const seed = 892;
  const helm = fly ? [input, actions, flightV3] : [];
  const sim = createSimulation({ seed, systems: [...helm, ...extra, tumbleStates, collisionConsequences, masslineThrow, physics, combat, battle, ...(salvage ? [mining] : [])] });
  const { registry, state, bus } = sim;
  const solver = registry.get('physics');
  const host = registry.get('battle');
  t.after(() => { solver._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }),
    { phase: 'active', wave: 3, pilot: { nodes } });
  Object.assign(state.settings.gameplay, { lightSwarm: true, physicsBackend: 'rapier-dynamic' });
  const pilot = sim.spawn(makeShipEntitySpec(hull, { isPlayer: true, team: 0,
    pos: { x: 0, z: 0 }, rot: 0, player: state.player }));
  state.playerId = pilot.id;
  if (!fly) noteSwarmPilotAction(state);
  registry.get('combat').ensureKernel();
  assert.ok(await solver.prepareBackend(state, { reset: true }));
  const table = host._ensureTable();
  table.follow(0, 0);
  const { body, mark } = table.world;
  const row = (x, z, kind = 'wasp_swarmer', vx = 0, vz = 0) =>
    table.spawn(host.kinds().indexOf(kind, true), L.ENEMY, x, z, vx, vz, -1, 0);
  const key = i => `light:${i}:${mark.GEN[i]}`;
  const killed = [];
  bus.on('light:killed', e => killed.push(...e.rows));
  function contact(beforeDrain, signature = pilot) {
    table.begin();
    host._writeSettings(table, SIM_DT, state, pilot, signature);
    host._writeOutside(table, state, pilot, signature);
    table.world.call.grid();
    table.world.call.collide();
    table.world.call.reap();
    beforeDrain?.();
    host._drain(table);
  }
  const take = slot => host.bodies.take(key(slot));
  const flung = () => [...state.entities.values()].find(e => e.data?.lightRow);
  return { sim, state, pilot, table, body, mark, key, row, killed, contact, take, flung, bodies: host.bodies };
}

test('a stock Mule at speed throws a live light Wasp without boost and earns its next hit', async t => {
  const a = await arena(t, [], false, false, [], 'ship_mule');
  const speed = 220;
  a.pilot.vel.x = speed;
  assert.ok(!a.pilot.flags?.boosting);
  const first = a.row(a.pilot.radius, 0);
  const original = a.key(first);
  rememberBladeVelocity(a.state);
  a.contact();
  assert.deepEqual(a.killed, []);
  assert.equal(a.key(first), original);
  assert.equal(a.mark.CLASS[first], L.ENEMY);
  assert.equal(a.flung(), undefined, 'the Wasp stays in the native crowd');
  assert.ok(a.body.HULL[first] >= 0.1 * a.body.HULLMAX[first] - 1e-5);
  assert.ok(a.body.TUMBLE[first] > 0 && a.body.CREDIT[first] > 0);
  assert.ok(Math.abs(a.body.VX[first] - speed * 1.25) < 0.01);
  assert.ok(Math.abs(a.body.VZ[first]) < 0.01);

  // One unit of clear air. Only the thrown Wasp can reach the second hull in these steps.
  const next = a.row(a.table.x(first) + 2 * a.body.RAD[first] + 1, 0);
  const victim = a.key(next);
  a.table.tumble(next, 1);
  a.sim.runTicks(3);
  assert.deepEqual(a.killed.filter(k => k.key === victim).map(k => [k.credited, k.how]), [[true, 'thrown']]);
});

test('the rolling Mule blade misses sideways contacts and follows the pilot past a hot lure', async t => {
  const a = await arena(t, [], false, false, [], 'ship_mule');
  a.pilot.vel.x = 220;
  const r = a.pilot.radius;
  for (const [heading, x, z, reason] of [[Math.PI / 2, r, 0, 'sideways drift'], [0, 0, r, 'armed flank graze']]) {
    a.pilot.rot = heading;
    const side = a.row(x, z);
    rememberBladeVelocity(a.state);
    a.contact();
    assert.equal(a.body.HULL[side], a.body.HULLMAX[side], reason);
    assert.equal(a.body.CREDIT[side], 0, reason);
    assert.equal(a.body.TUMBLE[side], 0, reason);
    a.table.free(side);
  }

  // A hot payload takes the first outside row. The real pilot is now second.
  const lure = a.sim.spawn({ type: 'payload', pos: { x: 0, z: 160 }, radius: 8, mass: 20, data: { lureSignature: 1 } });
  a.state.player.tether = { active: true, targetId: lure.id };
  a.pilot.rot = 0;
  const front = a.row(a.pilot.radius, 0);
  rememberBladeVelocity(a.state);
  a.contact(undefined, lure);
  assert.equal(a.table.world.out.O_Z[0], lure.pos.z);
  assert.equal(a.table.world.out.O_Z[1], a.pilot.pos.z);
  assert.equal(a.mark.CLASS[front], L.ENEMY);
  assert.ok(Math.abs(a.body.VX[front] - a.pilot.vel.x * 1.25) < 0.01);
  assert.ok(a.body.CREDIT[front] > 0);
  assert.deepEqual(a.killed, []);
});

for (const evolved of [true, false]) test(`a released Wasp meets two heavy hulls, Wrecking Ball ${evolved ? 'on' : 'off'}`, async t => {
  const a = await arena(t, evolved ? ['evolution_wrecking_ball'] : []);
  const stone = a.take(a.row(65, 0, 'wasp_swarmer', 90));
  const guards = [104, 176].map(x => a.row(x, 0, 'reaver_pirate'));
  const keys = guards.map(a.key);
  const flank = a.row(110, 68, 'reaver_pirate');
  a.table.tumble(flank, 3);
  guards.forEach(i => a.table.tumble(i, 3));
  a.sim.bus.emit('tether:cut', { targetId: stone.id });
  assert.equal(readKickStamp(stone, a.state)?.record.tag, evolved ? 'massline_throw' : undefined);
  a.sim.runTicks(95);
  assert.deepEqual(a.killed.map(k => [k.key, k.credited, k.how]), evolved ? keys.map(id => [id, true, 'thrown']) : []);
  assert.equal(a.body.HULL[flank], a.body.HULLMAX[flank]);
});

for (const rank of [0, 2]) test(`Pile Driver, Strong Mind ${rank}, adds a normal kick to the same Wasp and bills its next hit`, async t => {
  const a = await arena(t, ['evolution_pile_driver', ...Array(rank).fill('conjurer_strong_mind')]);
  a.pilot.vel.x = 80;
  const first = a.row(10, 0, 'wasp_swarmer', 0, 17);
  const guard = a.row(113, 5);
  a.table.tumble(guard, 2);
  const key = a.key(guard);
  const offer = a.bodies.record(a.key(first));
  a.contact();
  const stone = a.flung();
  assert.deepEqual(stone?.data.lightRow, { slot: first, gen: offer.occupantGeneration });
  assert.equal(a.mark.CLASS[first], L.HELD);
  assert.equal(offer.pos.x, 10, 'the pick still describes the pose that was offered');
  assert.equal(stone.pos.x, a.table.x(first));
  assert.ok(stone.pos.x > offer.pos.x, 'the ship starts at its separated pose');
  assert.equal(readKickStamp(stone, a.state)?.record.tag, 'pilot_pile_driver');
  const before = stone.vel.x;
  const expected = telekinesisDeltaV(telekinesisLevelFor(a.state), TELEKINESIS_ORBIT_THROW_BOXES, stone);
  assert.equal(telekinesisLevelFor(a.state), rank + 1);
  a.sim.step();
  assert.ok(Math.abs(stone.vel.x - before - expected) < 0.01);
  assert.equal(stone.vel.z, 17, 'tangential drift survives the throw');
  a.sim.runTicks(31);
  assert.deepEqual(a.killed.map(k => [k.key, k.credited, k.how]), [[key, true, 'thrown']]);
});

test('a stale Pile Driver contact never takes the new occupant', async t => {
  const a = await arena(t, ['evolution_pile_driver']);
  a.pilot.vel.x = 80;
  const slot = a.row(22, 0);
  const old = a.key(slot);
  a.contact(() => {
    a.table.free(slot);
    assert.equal(a.row(99, 50), slot);
    assert.notEqual(a.key(slot), old);
  });
  assert.equal(a.flung(), undefined);
  assert.equal(a.body.VX[slot], 0);
  assert.equal(a.body.TUMBLE[slot], 0);
});

test('no Pile Driver on a graze, incoming charge, tie, miss, ally, anchored or shielded hull', async t => {
  const a = await arena(t, ['evolution_pile_driver']);
  a.pilot.vel.x = 80;
  for (const [x, z, vx, reason] of [[0, 24, 0, 'graze'], [23, 0, -90, 'charge'], [23, 0, -80, 'tie'],
    [30, 0, 0, 'miss'], [23, 0, 0, 'ally'], [23, 0, 0, 'anchored'], [23, 0, 0, 'shielded']]) {
    const slot = a.row(x, z, 'wasp_swarmer', vx);
    if (reason === 'shielded') a.mark.FLAGS[slot] |= L.FLAG_SHIELDED;
    if (reason === 'anchored') a.body.INVM[slot] = 0;
    if (reason === 'ally') a.mark.TEAM[slot] = a.pilot.team;
    a.contact();
    assert.equal(a.flung(), undefined, reason);
    assert.equal(a.body.HULL[slot], a.body.HULLMAX[slot], reason);
    a.table.free(slot);
  }
  assert.deepEqual(a.killed, []);
});

test('Wrecking Ball cannot break a shield, score a separating graze or claim an old throw', async t => {
  const a = await arena(t, ['evolution_wrecking_ball']);
  const stone = a.take(a.row(80, 0, 'wasp_swarmer', 90));
  a.sim.bus.emit('tether:cut', { targetId: stone.id });
  for (const [x, z, reason] of [[100, 0, 'shield'], [80, 20, 'graze'], [65, 0, 'leaving'], [100, 0, 'expired']]) {
    const slot = a.row(x, z, 'reaver_pirate');
    if (reason === 'shield') a.mark.FLAGS[slot] |= L.FLAG_SHIELDED;
    if (reason === 'expired') { a.state.simTime += 5; a.state.tick += 300; }
    a.contact();
    assert.equal(a.mark.CLASS[slot], L.ENEMY, reason);
    assert.equal(a.body.HULL[slot], a.body.HULLMAX[slot], reason);
    a.table.free(slot);
  }
  assert.deepEqual(a.killed, []);
});

test('a Kestrel on thrust drives one light ship into the next two', async t => {
  const a = await arena(t, ['evolution_pile_driver', 'evolution_wrecking_ball'], true);
  const slots = [85, 170, 235].map((x, i) => a.row(x, 0, i === 0 ? 'wasp_swarmer' : 'reaver_pirate'));
  const keys = slots.map(a.key);
  slots.forEach(i => a.table.tumble(i, 2.5));
  applyFlightKeyEvent(a.sim.registry.get('input'), { code: 'KeyW', pressed: true });
  a.sim.runTicks(87);
  assert.ok(a.pilot.pos.x > 140);
  assert.ok(a.flung().pos.x > 235, 'the first hull continued through both later contacts');
  assert.deepEqual(a.killed.map(k => [k.key, k.credited, k.how]), keys.slice(1).map(k => [k, true, 'thrown']));
});

test('Rope release carries a single Wrecking Ball record into a full-body collision', async t => {
  const a = await arena(t, ['evolution_wrecking_ball']);
  const stone = a.take(a.row(70, 0, 'wasp_swarmer', 38));
  const spec = makeEnemySpawnSpec('reaver_pirate', 1, { x: 128, z: 0 });
  spec.data.ai.huntPlayer = true;
  const target = a.sim.spawn(spec);
  const hits = [];
  a.sim.bus.on('entity:killed', e => hits.push([e.id, e.killerId, e.provenance?.id]));
  a.sim.bus.emit('massline:throw', { payloadId: stone.id, payloadGeneration: stone.occupantGeneration + 1, payloadSpeed: 38 });
  assert.equal(readKickStamp(stone, a.state), null, 'an old release does not arm the replacement');
  a.sim.bus.emit('tether:cut', { targetId: stone.id });
  const stamp = readKickStamp(stone, a.state);
  assert.deepEqual(stamp.impulse, { x: 38 * stone.mass, z: 0 });
  assert.equal(stamp.record.weaponId, 'massline');
  a.sim.runTicks(87);
  assert.deepEqual(hits, [[target.id, a.pilot.id, 'collision_bruiser_billiards']]);
});

async function mindThrow(t, { crowd = false, evolved = true, reverseIds = false, barrier = null }) {
  const a = await arena(t, evolved ? ['evolution_wrecking_ball'] : [], false, false, [telekinesis]);
  a.state.settings.gameplay.lightSwarm = crowd;
  const spawn = (name, x, z = 0) => {
    if (crowd) {
      const i = a.row(x, z, name);
      a.table.tumble(i, 3);
      return i;
    }
    const spec = makeEnemySpawnSpec(name, 1, { x, z });
    spec.data.ai.huntPlayer = true;
    return a.sim.spawn(spec);
  };
  const wasp = () => spawn('wasp_swarmer', 70);
  const front = () => spawn('reaver_pirate', 140);
  const older = reverseIds && front();
  const stone = wasp();
  const first = older || front();
  const second = spawn('reaver_pirate', 213);
  const flank = spawn('reaver_pirate', 152, 75);
  const keys = [first, second].map(i => crowd ? a.key(i) : i.id);
  const hp = i => crowd ? a.body.HULL[i] : i.hull;
  const beside = hp(flank);
  if (barrier === 'boss') {
    first.hullMax = first.hull = 3000;
    first.data.boss = { phase: 1 };
  }
  if (barrier === 'friendly') {
    first.team = a.pilot.team;
    first.data.ai.huntPlayer = false;
  }
  const hits = [];
  a.sim.bus.on('entity:killed', e => hits.push([e.id, e.killerId, e.provenance?.id]));
  const step = (kind, pressed, x, z) => {
    a.state.input.telekinesisEdges = [{ kind, pressed, x, z }];
    a.sim.runTicks(1);
    a.state.input.telekinesisEdges = [];
  };
  step('right', true, 44, -37);
  step('right', false, 94, 37);
  step('left', true, 70, 0);
  step('left', false, 345, 0);
  const cast = a.state.player.telekinesis.lastCast;
  const body = a.state.entities.get(cast.ids[0]);
  assert.equal(cast.ids.length, 1);
  if (crowd) assert.equal(body.data.lightRow.slot, stone);
  else assert.equal(body.id, stone.id);
  const kick = readKickStamp(body, a.state);
  assert.equal(kick?.record.tag, evolved ? 'telekinesis' : undefined);
  const initial = body.vel.x;
  assert.ok(initial > 300);
  if (evolved) assert.deepEqual(kick.impulse, { x: initial * body.mass, z: 0 });
  a.sim.runTicks(56);
  assert.equal(hp(flank), beside, 'the cast has no splash');
  if (barrier) {
    assert.ok(hp(first) > 0, 'no instant kill');
    assert.equal(body.alive, false, 'no protection against a barrier');
    return;
  }
  if (crowd) {
    assert.deepEqual(a.killed.map(k => [k.key, k.credited, k.how]), evolved ? keys.map(id => [id, true, 'thrown']) : []);
  } else {
    assert.deepEqual(hits.filter(([id]) => keys.includes(id)), evolved ? keys.map(id => [id, a.pilot.id, 'collision_bruiser_billiards']) : []);
    if (evolved) assert.ok(body.alive && body.vel.x < initial, 'the weapon loses speed to real contacts');
  }
}
for (const crowd of [false, true]) for (const evolved of [false, true]) {
  test(`an aimed mind throw, ${crowd ? 'Big swarm' : 'full ships'}, Wrecking Ball ${evolved ? 'on' : 'off'}`,
    t => mindThrow(t, { crowd, evolved }));
}
test('an aimed mind throw carries through a ship with an earlier id', t => mindThrow(t, { reverseIds: true }));
for (const barrier of ['boss', 'friendly']) test(`an aimed mind throw cannot plough through a ${barrier} ship`,
  t => mindThrow(t, { barrier }));

test('a full Wasp also survives the driving contact and flies into the next one', async t => {
  const a = await arena(t, ['evolution_pile_driver'], true);
  const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x: 85, z: 0 });
  Object.assign(spec.data.ai, { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true });
  const stone = a.sim.spawn(applySwarmFeelSpec(spec, 'wasp_swarmer', swarmFeel(a.state)));
  // The Kestrel's leading facet deflects the Wasp. The one on that
  // tangent takes the hit and the one on the pilot's course stays safe.
  const guard = a.row(185, 40);
  const flank = a.row(185, 0);
  const key = a.key(guard);
  a.table.tumble(guard, 2.5);
  a.table.tumble(flank, 2.5);
  applyFlightKeyEvent(a.sim.registry.get('input'), { code: 'KeyW', pressed: true });
  a.sim.runTicks(82);
  assert.ok(stone.alive && stone.pos.x > 180 && stone.pos.z > 20);
  assert.equal(a.body.HULL[flank], a.body.HULLMAX[flank]);
  assert.deepEqual(a.killed.map(k => [k.key, k.credited, k.how]), [[key, true, 'thrown']]);
});

for (const light of [false, true]) for (const variant of ['plain', 'solo', 'follow-through']) {
  test(`boost ram on a ${light ? 'light' : 'full'} Wasp retains the kill, ${variant}`, async t => {
    const evolved = variant !== 'plain';
    const a = await arena(t, evolved ? ['evolution_pile_driver'] : [], true, true);
    const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x: 85, z: 0 });
    Object.assign(spec.data.ai, { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true });
    const stone = light ? null : a.sim.spawn(applySwarmFeelSpec(spec, 'wasp_swarmer', swarmFeel(a.state)));
    const first = light ? a.key(a.row(85, 0)) : stone.id;
    const next = variant === 'solo' ? null : a.row(235, light ? -22 : 0);
    if (next != null) a.table.tumble(next, 2.5);
    const expected = light ? [[first, true, 'ram']] : [];
    if (next != null && evolved) expected.push([a.key(next), true, 'thrown']);
    const direct = [];
    a.sim.bus.on('entity:killed', e => {
      if (e.id === first) direct.push([e.id, e.killerId, e.provenance?.id]);
    });
    const before = [a.pilot.hull, a.pilot.shield];
    for (const code of ['KeyW', 'ShiftLeft']) applyFlightKeyEvent(a.sim.registry.get('input'), { code, pressed: true });
    a.sim.runTicks(30);
    const pieces = [...a.state.entities.values()].filter(e =>
      e.type === 'wreck' && readKickStamp(e, a.state)?.record.tag === 'pilot_pile_driver');
    assert.equal(pieces.length, evolved ? 1 : 0, 'only one piece receives the throw');
    if (evolved) assert.ok(pieces[0].vel.x > a.pilot.vel.x, 'the wreck outruns the pilot before the next contact');
    // Judge the race when the first body reaches the file. A faster pilot
    // can cross an already empty seat a few frames after the fragment.
    for (let left = 16; left && a.pilot.pos.x < 205; left--) {
      if (evolved && pieces[0].pos.x > 235) break;
      a.sim.runTicks(1);
    }
    if (evolved) {
      assert.ok(pieces[0].pos.x > 235, 'the fragment cleared the second position first');
      assert.ok(a.pilot.pos.x < 205, 'the pilot cannot have hit the second ship');
    } else assert.ok(a.body.HULL[next] > 0, 'a plain ram leaves the second Wasp alive');
    assert.deepEqual([a.pilot.hull, a.pilot.shield], before);
    assert.deepEqual(direct, light ? [] : [[first, a.pilot.id, 'craft']]);
    assert.deepEqual(a.killed.map(k => [k.key, k.credited, k.how]), expected);
  });
}
