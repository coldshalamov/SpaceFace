// An authored fan keeps its own shape and bolt count under +1 Shot, and each of its bolts pierces
// for itself. A gun with one bolt still gains the side-by-side row at the same cadence.
import test from 'node:test';
import assert from 'node:assert/strict';

import { physics } from '../src/core/physics.js';
import { createPilotProgress, createRunState } from '../src/core/runState.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { SWARM_RANK_SHOT_ID } from '../src/data/swarmRanks.js';
import { WEAPONS } from '../src/data/weapons.js';
import { combat } from '../src/systems/combat.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { weapons } from '../src/systems/weapons.js';

const FAN = WEAPONS.find((w) => w.id === 'wpn_plasma_cone_s');
const BARRAGE = WEAPONS.find((w) => w.id === 'wpn_micro_barrage_m');
const PULSE = WEAPONS.find((w) => w.id === 'wpn_pulse_laser_s');
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-3, `${why}: ${a} vs ${b}`);

/** Fit the armory weapons on a Hornet. Fire the Pulse from the actual starter fit. */
function pull(t, gun, rigs = [], { shotRanks = 0, drumfire = false, targets = gun.volley?.count } = {}) {
  const sim = createSimulation({ seed: 91, systems: [weapons, physics, combat] });
  t.after(() => {
    sim.registry.get('physics')._disableSg02DynamicAuthority();
    sim.dispose();
  });
  const { state, registry } = sim;
  state.mode = 'flight';
  if (shotRanks || drumfire) {
    state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'active', wave: 1 });
    state.run.pilot = { ...createPilotProgress(), nodes: Array(shotRanks).fill(SWARM_RANK_SHOT_ID) };
    if (drumfire) state.run.modifiers = [{ kind: 'swarm_legendary', legendaryId: 'echo', atWave: 4 }];
  }
  const shipId = gun === PULSE ? NEW_GAME.shipId : 'ship_hornet';
  const fit = gun === PULSE
    ? NEW_GAME.fittedModules.map(id => id === 'mod_drill_amp' && rigs.length ? rigs[0] : id)
    : [gun.id, ...rigs];
  const player = sim.spawn(makeShipEntitySpec(shipId, {
    isPlayer: true, fittings: fittingsFromDefaultModules(shipId, fit),
  }));
  state.playerId = player.id;
  for (const id of [gun.id, ...rigs]) assert.ok(player.data.fittings.includes(id), `${id} is fitted`);
  const mount = player.data.weapons.find((w) => w.defId === gun.id);
  if (gun !== PULSE) player.data.weapons = [mount];
  const service = registry.get('weapons');
  const hostiles = [];
  if (gun.tracking === 'homing') {
    for (let i = 0; i < targets; i++) hostiles.push(sim.spawn({
      type: 'ship', team: 1, pos: { x: 120, z: 14 * i }, radius: targets === 1 ? 20 : 5, mass: 16, collides: true,
      hull: 500, hullMax: 500, data: { ai: { hostileTeams: [player.team] } },
    }));
    player.data.combat.targetId = hostiles[0].id;
    for (let i = 0; i < 60; i++) service._tickLock(player, SIM_DT, state);
    assert.equal(player.data.combat.lockProgress, 1);
  }
  const cap = player.cap;
  const layers = [];
  sim.bus.on('combat:fire', e => layers.push(e.volleyLayers));
  service._serviceShip(player, true, true, SIM_DT, state, 0, null);
  const bolts = state.entityIndex.projectiles.filter((b) => b.ownerId === player.id);
  return { sim, bolts, hostiles, player, mount, service, layers, spent: cap - player.cap, cooldown: mount._cooldown,
    rays: bolts.map(({ vel, data: { spawnPos } }) => ({ x: spawnPos.x, z: spawnPos.z, dir: Math.atan2(vel.z, vel.x) })) };
}

test('+1 Shot leaves the Plasma Cone its five bolts, its 44 degree fan and its single muzzle', (t) => {
  const plain = pull(t, FAN);
  assert.equal(plain.bolts.length, FAN.volley.count);
  plain.rays.forEach((ray, i) => {
    near(ray.dir * 180 / Math.PI, [-22, -11, 0, 11, 22][i], `bolt ${i} heading`);
    near(ray.x, plain.rays[0].x, `bolt ${i} muzzle x`);
    near(ray.z, plain.rays[0].z, `bolt ${i} muzzle z`);
  });

  const upgraded = {
    'Twin Mount I': pull(t, FAN, ['mod_twin_mount_mk1']),
    'Twin Mount': pull(t, FAN, ['mod_twin_mount']),
    'Swarm Shot III': pull(t, FAN, [], { shotRanks: 3 }),
  };
  for (const [name, shot] of Object.entries(upgraded)) {
    assert.deepEqual(shot.layers, [0], name);
    assert.equal(shot.spent, plain.spent, name);
    assert.equal(shot.cooldown, plain.cooldown, name);
    assert.equal(shot.bolts[0].data.attackRuntime.procRemaining, plain.bolts[0].data.attackRuntime.procRemaining, name);
    assert.equal(shot.bolts.length, plain.bolts.length, `${name}: same count`);
    shot.rays.forEach((ray, i) => {
      for (const key of ['x', 'z', 'dir']) near(ray[key], plain.rays[i][key], `${name}: bolt ${i} ${key}`);
      assert.equal(shot.bolts[i].data.damage, plain.bolts[i].data.damage, `${name}: same damage`);
    });
  }
});

test('a locked Barrage still launches six seekers across 60 degrees with a Twin Mount or Shot III', (t) => {
  const plain = pull(t, BARRAGE);
  for (const shot of [plain, pull(t, BARRAGE, ['mod_twin_mount']), pull(t, BARRAGE, [], { shotRanks: 3 })]) {
    assert.equal(shot.bolts.length, 6);
    assert.equal(shot.spent, BARRAGE.energyCost);
    assert.equal(shot.cooldown, plain.cooldown);
    assert.deepEqual(shot.layers, [0]);
    assert.equal(shot.bolts[0].data.attackRuntime.procRemaining, plain.bolts[0].data.attackRuntime.procRemaining);
    shot.rays.forEach((ray, i) => {
      near(ray.dir * 180 / Math.PI, -30 + 12 * i, 'seeker heading');
      near(ray.x, plain.rays[0].x, 'seeker muzzle x');
      near(ray.z, plain.rays[0].z, 'seeker muzzle z');
    });
    assert.deepEqual(shot.bolts.map(b => b.data.targetId), shot.hostiles.map(h => h.id));
  }
});

test('seekers converging on one broad hull each deliver their own direct hit', async t => {
  const { sim, bolts, hostiles } = pull(t, BARRAGE, [], { targets: 1 });
  const hits = await fly(sim, bolts);
  // A wide seeker can miss and carry on. Each one consumed by the target lands once.
  const connected = bolts.filter(b => !b.alive);
  assert.ok(connected.length >= 5);
  assert.equal(hits.length, connected.length);
  assert.deepEqual(new Set(hits.map(hit => hit.projectileId)), new Set(connected.map(b => b.id)));
  assert.ok(hits.every(hit => hit.targetId === hostiles[0].id && hit.damage === BARRAGE.dmg));
});

/** Two hulls in line on each outer bolt's own path. Returns the damaging hits on near, far, near, far. */
async function outerLines(t, rigs) {
  const { sim, bolts, rays } = pull(t, FAN, rigs);
  const hulls = [rays[0], rays[rays.length - 1]].flatMap(({ x, z, dir }) => [80, 130].map((d) => sim.spawn({
    type: 'ship', team: 1, pos: { x: x + Math.cos(dir) * d, z: z + Math.sin(dir) * d },
    radius: 5, mass: 16, collides: true, hull: 500, hullMax: 500,
  })));
  const hits = await fly(sim, bolts);
  return hulls.map((hull) => hits.filter((hit) => hit.targetId === hull.id && hit.damage > 0).length);
}

async function fly(sim, bolts) {
  const { state, bus, registry } = sim;
  const hits = [];
  bus.on('projectile:hit', ({ projectileId, targetId, damage, hullDamage }) => {
    hits.push({ projectileId, targetId, damage, hullDamage });
  });
  const lane = registry.get('physics');
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  assert.ok(await lane.prepareBackend(state, { reset: true }));
  for (let i = 0; i < 120 && bolts.some((b) => b.alive); i++) sim.step();
  return hits;
}

test('the same hull takes five close plasma hits and one distant hit', async (t) => {
  for (const [distance, count] of [[30, 5], [52, 3], [115, 1]]) {
    const { sim, bolts, rays } = pull(t, FAN);
    const { x, z } = rays[2];
    const target = sim.spawn({ type: 'ship', team: 1, pos: { x: x + distance, z },
      radius: 12, mass: 30, collides: true, hull: 500, hullMax: 500 });
    const hits = await fly(sim, bolts);
    assert.equal(hits.length, count);
    assert.equal(new Set(hits.map(hit => hit.projectileId)).size, count);
    assert.ok(hits.every(hit => hit.targetId === target.id && hit.damage === FAN.dmg && hit.hullDamage > 0));
    assert.equal(hits.reduce((sum, hit) => sum + hit.damage, 0), count * 12);
    near(target.hullMax - target.hull, hits.reduce((sum, hit) => sum + hit.hullDamage, 0), 'settled hull loss');
  }
});

test('five Bank Shot roots each reflect once from their own plate and spend one shared budget', async (t) => {
  const { sim, bolts, rays, service } = pull(t, FAN, ['mod_bank_shot']);
  const paths = bolts.map(b => service._attackLive.get(b).runtime);
  const { budget } = paths[0];
  assert.equal(budget.familySize, 5);
  assert.equal(budget.consumed, 4);
  assert.ok(paths.every(path => path.budget === budget));
  for (const { x, z, dir } of rays) sim.spawn({
    type: 'station', team: 2, pos: { x: x + 80 * Math.cos(dir), z: z + 80 * Math.sin(dir) },
    radius: 5, mass: 1000, collides: true, hull: 1000, hullMax: 1000, data: { surfaceMaterial: 'reflective' },
  });
  const bounced = [];
  sim.bus.on('projectile:bounced', e => bounced.push(e.projectileId));
  await fly(sim, bolts);
  assert.deepEqual(new Set(bounced), new Set(bolts.map(b => b.id)));
  assert.equal(bounced.length, 5);
  assert.equal(budget.consumed, 9);
});

test('a Twin Mount cannot secretly fund extra Forked Core children on a fixed-count fan', async t => {
  for (const rigs of [['mod_forked_core'], ['mod_forked_core', 'mod_twin_mount']]) {
    const { sim, bolts, rays, service } = pull(t, FAN, rigs);
    const { budget } = service._attackLive.get(bolts[0]).runtime;
    const { x, z } = rays[2];
    sim.spawn({ type: 'ship', team: 1, pos: { x: x + 30, z },
      radius: 12, mass: 30, collides: true, hull: 500, hullMax: 500 });
    await fly(sim, bolts);
    // Four siblings spend four. Four children use the remaining eight.
    assert.equal(budget.childCount, 4);
    assert.equal(budget.remaining, 0);
    assert.equal(budget.familySize, 9);
  }
});

test('only Drumfire grants one ring on the fifth accepted fan, independent of root count', (t) => {
  for (const drumfire of [false, true]) {
    const { sim, player, mount, service, layers } = pull(t, FAN, [], { shotRanks: 3, drumfire });
    const { state } = sim;
    const sizes = [state.entityIndex.projectiles.length];
    for (let i = 1; i < 5; i++) {
      const before = state.entityIndex.projectiles.length;
      mount._cooldown = 0;
      service._serviceShip(player, true, true, SIM_DT, state, 0, null);
      sizes.push(state.entityIndex.projectiles.length - before);
    }
    const count = drumfire ? 17 : 5;
    assert.deepEqual(sizes, [5, 5, 5, 5, count]);
    const last = state.entityIndex.projectiles.slice(-count).map(b => service._attackLive.get(b).runtime);
    assert.equal(last[0].budget.familySize, count);
    assert.ok(last.every(r => r.budget === last[0].budget));
    assert.deepEqual(layers, [0, 0, 0, 0, 0]);
  }
});

test('Pierce carries both edges of the fan through their first hull, with or without Twin Mount', async (t) => {
  assert.deepEqual(await outerLines(t, []), [1, 0, 1, 0]);
  assert.deepEqual(await outerLines(t, ['mod_twin_mount']), [1, 0, 1, 0]);
  assert.deepEqual(await outerLines(t, ['mod_piercing_core']), [1, 1, 1, 1]);
  assert.deepEqual(await outerLines(t, ['mod_piercing_core', 'mod_twin_mount']), [1, 1, 1, 1]);
});

test('the Pulse still gains its parallel row at the same cadence, energy and damage', async (t) => {
  const plain = pull(t, PULSE);
  assert.equal(plain.bolts.length, 1);
  assert.ok(plain.cooldown > 0);

  const twin = pull(t, PULSE, ['mod_twin_mount']);
  assert.equal(twin.bolts.length, 3);
  assert.equal(twin.cooldown, plain.cooldown);
  assert.equal(twin.spent, plain.spent);
  const [{ x, z, dir }] = plain.rays;
  twin.rays.forEach((ray, i) => {
    near(ray.dir, dir, `bolt ${i} heading`);
    near((ray.z - z) * Math.cos(dir) - (ray.x - x) * Math.sin(dir), (i - 1) * 16, `bolt ${i} lane`);
    assert.equal(twin.bolts[i].data.damage, plain.bolts[0].data.damage);
  });
  for (const { sim, bolts } of [plain, twin]) {
    const hull = sim.spawn({ type: 'ship', team: 1, pos: { x: x + 70 * Math.cos(dir), z: z + 70 * Math.sin(dir) },
      radius: 5, mass: 16, collides: true, hull: 500, hullMax: 500 });
    const hits = await fly(sim, bolts);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].targetId, hull.id);
    assert.equal(hits[0].damage, PULSE.dmg);
  }
  assert.deepEqual(pull(t, PULSE, [], { shotRanks: 3 }).layers, [3]);
});
