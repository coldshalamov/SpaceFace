// The light swarm's game side: kinds, the front door, the event drain, kill bookkeeping and the switch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { battle } from '../src/systems/battle.js';
import { preloadBattleCore } from '../src/core/battle/battleCore.js';
import * as L from '../src/core/battle/battleLayout.js';
import { LIGHT_KIND_IDS, waveLightCount } from '../src/data/lightKinds.js';
import { ENEMY_BY_ID } from '../src/data/enemies.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { swarmDrops } from '../src/systems/swarmDrops.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { createRunState } from '../src/core/runState.js';
import { lootShards } from '../src/systems/lootShards.js';

await preloadBattleCore();

const DT = 1 / 60;
const liveRun = (wave) => Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'active', wave });

function rig({ run = null, brood = null, arena = null } = {}) {
  const bus = createBus();
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 100, z: 50 }, vel: { x: 0, z: 0 }, radius: 10, mass: 24 };
  const state = { mode: 'flight', simTime: 1, tick: 60, playerId: 1, player: {}, meta: { seed: 7 }, run,
    entities: new Map([[1, player]]), entityList: [player], settings: { gameplay: {} } };
  const hurts = [];
  const helpers = { routeCombatDamage: (r) => hurts.push(r) };
  if (brood) helpers.brood = brood;
  const registry = { get: (name) => (name === 'swarmArena' ? arena : null) };
  battle.init({ state, bus, helpers, registry });
  const seen = [];
  bus.on('light:killed', (p) => seen.push(p));
  const step = (n = 1) => { for (let i = 0; i < n; i++) { state.tick++; state.simTime += DT; battle.update(DT, state); } };
  return { bus, state, helpers, pack: helpers.pack, player, hurts, seen, step };
}
const wasp = (x, z) => ({ enemyId: 'wasp_swarmer', swarm: true, x, z });

test('every listed enemy becomes a kind built from its own tables', () => {
  rig();
  const kinds = battle.kinds();
  for (const id of LIGHT_KIND_IDS) {
    for (const swarm of [true, false]) {
      const row = kinds.rows[kinds.indexOf(id, swarm)];
      assert.ok(row, `${id} ${swarm}`);
      for (const [name, value] of Object.entries(row)) {
        if (name === 'PATTERN') assert.notEqual(L[`P_${value}`], undefined);
        else assert.ok(Number.isFinite(value), `${id} ${swarm} ${name}=${value}`);
        assert.notEqual(L[`K_${name}`], undefined, `layout has no K_${name}`);
      }
    }
    assert.equal(kinds.rows[kinds.indexOf(id, false)].MASS > 0, true);
  }
  // Swarm fodder keeps the Swarm feel's hull; Adventure keeps the adventure ship.
  const def = ENEMY_BY_ID.get('wasp_swarmer');
  assert.equal(kinds.rows[kinds.indexOf('wasp_swarmer', true)].HULL, 16);
  assert.equal(kinds.rows[kinds.indexOf('wasp_swarmer', false)].HULL, def.hull + def.armor);
  assert.equal(kinds.rows[kinds.indexOf('detonator_dart', true)].BLAST, ENEMY_BY_ID.get('detonator_dart').detonator.blastRadius);
  assert.equal(waveLightCount(1), 60);
  assert.equal(waveLightCount(20), 500);
  assert.equal(waveLightCount(40), 500);
});

test('nothing is made or published while there is nothing to do', () => {
  const r = rig();
  r.step(5);
  assert.equal(r.state.battle, undefined);
  assert.equal(r.helpers.lightTable(), null);
});

test('with an empty table every door answers exactly as the Brood does', () => {
  const calls = [];
  const answer = { hits: 3, killed: 1 };
  const contact = { id: 'brood:cell:4' };
  const brood = { strike: (q) => (calls.push(q), answer), strikeTarget: () => true, line: () => answer,
    targetsNear: (p, range, out) => (out.push(contact), out), targetOnLine: () => contact, turnLobs: () => 'turned' };
  const bolt = { t: 0.5 };
  const arena = { queryBroodProjectileHit: () => bolt, commitBroodProjectileHit: () => ({ ok: true, from: 'brood' }),
    queryBroodTarget: () => null };
  const { pack } = rig({ brood, arena });
  const request = { pos: { x: 0, z: 0 }, radius: 10, ownerId: 1 };
  assert.equal(pack.strike(request), answer);
  assert.equal(calls[0], request);
  assert.equal(pack.line({}), answer);
  assert.deepEqual(pack.targetsNear({ x: 0, z: 0 }, 5), [contact]);
  assert.equal(pack.targetOnLine({}), contact);
  assert.equal(pack.strikeTarget('brood:cell:4', {}), true);
  assert.equal(pack.turnLobs(), 'turned');
  assert.equal(pack.sweep({ from: { x: 0, z: 0 }, to: { x: 1, z: 0 } }, {}), bolt);
  assert.equal(pack.commit({ kind: 'cell' }, {}).from, 'brood');
  assert.equal(pack.nearest({ from: { x: 0, z: 0 }, range: 5 }), null);
  assert.equal(pack.count(), 0);
});

test('the front door strikes rows, merges the Brood, refuses a stale handle and hostile fire', () => {
  const brood = { strike: () => ({ hits: 2, killed: 0 }), strikeTarget: () => false, targetsNear: (p, r, out) => out };
  const r = rig({ brood });
  assert.equal(r.pack.spawn(wasp(400, 50)), true);
  assert.equal(r.pack.spawn(wasp(440, 50)), true);
  assert.equal(r.pack.spawn({ enemyId: 'no_such', x: 0, z: 0 }), false);
  assert.equal(r.pack.count(), 2);
  r.step();
  const near = r.pack.targetsNear({ x: 420, z: 50 }, 60);
  assert.equal(near.length, 2);
  assert.equal(near[0].type, 'brood');
  assert.ok(Math.abs(near[0].pos.z - 50) < 5, 'positions come back in world space');
  assert.deepEqual(r.pack.strike({ pos: { x: 420, z: 50 }, radius: 60, damage: 1, ownerId: 99 }), { hits: 2, killed: 0 }, 'uncredited: Brood only');
  const [first] = near;
  assert.equal(r.pack.strikeTarget(first.id, { damage: 999, ownerId: 1 }), true);
  assert.equal(r.pack.strikeTarget(first.id, { damage: 1, ownerId: 1 }), false, 'dead row');
  r.step();
  assert.equal(r.pack.strikeTarget(first.id, { damage: 1, ownerId: 1 }), false, 'stale generation');
  r.pack.spawn(wasp(400, 50));
  r.step();
  assert.equal(r.pack.strikeTarget(first.id, { damage: 1, ownerId: 1 }), false, 'reborn slot keeps the old handle out');
  const all = r.pack.strike({ pos: { x: 420, z: 50 }, radius: 80, damage: 999, ownerId: 1 });
  assert.deepEqual(all, { hits: 4, killed: 2 });
});

test('a bolt meets the first row, pierces past it once, and a turret finds the nearest', () => {
  const r = rig();
  r.pack.spawn(wasp(300, 50));
  r.pack.spawn(wasp(360, 50));
  r.step();
  const bolt = { id: 9, type: 'projectile' };
  r.state.entities.set(9, bolt);
  const at = r.pack.targetsNear({ x: 330, z: 50 }, 100).sort((a, b) => a.pos.x - b.pos.x);
  const sweep = () => r.pack.sweep({ from: { x: 200, z: at[0].pos.z }, to: { x: 500, z: at[1].pos.z }, radius: 2, projectile: bolt }, {});
  const one = sweep();
  const hit = r.pack.commit(one, { projectileId: 9, ownerId: 1, damage: 5 });
  assert.equal(hit.ok, true);
  assert.equal(hit.targetId, at[0].id);
  assert.equal(hit.damage, 5);
  assert.equal(r.pack.commit(one, { projectileId: 9, ownerId: 1, damage: 5 }).ok, false);
  assert.equal(r.pack.commit(sweep(), { projectileId: 9, ownerId: 1, damage: 5 }).targetId, at[1].id);
  assert.equal(r.pack.nearest({ from: { x: 290, z: 50 }, range: 200 }).id, at[0].id);
});

test('kills are told once per step, in order, with what the owners need', () => {
  const r = rig({ run: { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 3, seed: 5 } });
  const order = [];
  r.bus.on('light:killed', (p) => order.push(['killed', p.rows.length]));
  r.bus.on('swarm:broodDeathPositions', (p) => order.push(['places', p.deaths.length]));
  for (let i = 0; i < 3; i++) r.pack.spawn(wasp(400 + i * 40, 50));
  r.step();
  r.pack.strike({ pos: { x: 440, z: 50 }, radius: 90, damage: 999, ownerId: 1 });
  assert.equal(r.seen.length, 0, 'told at the step, not inside the strike');
  r.step();
  assert.deepEqual(order, [['killed', 3], ['places', 3]]);
  const [p] = r.seen;
  assert.equal(p.count, 3);
  assert.equal(p.batches.length, 1);
  assert.equal(p.batches[0].count, 3);
  assert.equal(p.batches[0].wave, 3);
  assert.equal(p.rows[0].kind, 'wasp_swarmer');
  assert.equal(p.rows[0].credited, true);
  assert.equal(p.rows[0].cause, 'direct');
  assert.equal(r.state.battle.enemies, 0);
  r.step(3);
  assert.equal(r.seen.length, 1);
});

test('rows added to the list while it is being read are read in the same pass', () => {
  const r = rig();
  r.pack.spawn(wasp(300, 50));
  r.step();
  const world = r.helpers.lightTable().world;
  const got = [];
  world.e.fill(0, 0, L.E_W);
  world.e[0] = 99;
  world.h[L.H_EN] = 1;
  world.drain((type) => {
    got.push(type);
    if (type === 99) r.pack.strikeTarget(r.pack.targetsNear({ x: 300, z: 50 }, 50)[0].id, { damage: 1, ownerId: 1 });
  });
  assert.deepEqual(got, [99, L.E_HURT]);
  assert.equal(world.h[L.H_EN], 0);
});

test('events for outside bodies reach the damage and impulse owners', () => {
  const r = rig();
  r.pack.spawn(wasp(300, 50));
  r.step();
  const t = r.helpers.lightTable();
  const i = 0;
  // Who did it rides in the last four numbers: kind row, direction, team.
  const gunner = battle.kinds().indexOf('wasp_swarmer', true);
  const push = (row) => { t.world.e.set([...row, gunner, 1, 0, 1], t.world.h[L.H_EN] * L.E_W); t.world.h[L.H_EN]++; };
  push([L.E_STRIKE, i, 0, 0, 0, 0, 6, 10]);
  push([L.E_BLAST, i, 0, 100 - t.origin.x, 50 - t.origin.z, 90, 30, 10]);
  r.step();
  assert.deepEqual(r.hurts.map((h) => [h.targetId, h.origin.id]), [[1, 'light_gun'], [1, 'light_blast']]);
  assert.equal(r.hurts[0].origin.kind, 'swarm_brood');
});

test('a mine left behind the last enemy can still be shot and blasted', () => {
  const r = rig();
  r.pack.spawn(wasp(300, 50));
  r.step();
  const t = r.helpers.lightTable();
  const mineKind = battle.kinds().rows.findIndex((row) => row && row.RADIUS === 5);
  t.spawn(mineKind, L.MINE, 340, 50);
  r.step();
  r.pack.strike({ pos: { x: 300, z: 50 }, radius: 10, damage: 999, ownerId: 1 });
  r.step();
  assert.equal(t.enemies(), 0);
  assert.equal(r.pack.count(), 0);
  assert.equal(r.pack.any(), true, 'physics still asks about bolts');
  assert.equal(r.pack.targetsNear({ x: 340, z: 50 }, 20).length, 1);
  r.bus.emit('charge:detonated', { pos: { x: 340, z: 50 }, radius: 30, ownerId: 1 });
  assert.equal(r.pack.targetsNear({ x: 340, z: 50 }, 20).length, 0);
});

test('run, sector, load and new game empty the table and the queue', () => {
  for (const name of ['run:started', 'run:ended', 'sector:enter', 'save:restoring', 'save:loaded', 'game:new']) {
    const r = rig();
    r.pack.spawn(wasp(300, 50));
    r.step();
    r.pack.spawn(wasp(300, 80));
    r.bus.emit(name, {});
    assert.equal(r.pack.count(), 0, name);
  }
  const r = rig();
  r.pack.spawn(wasp(300, 50));
  r.step();
  battle.newGame();
  assert.equal(r.pack.count(), 0);
});

test('kill bookkeeping: pay follows the ship law and drops count past the Brood cap', () => {
  const bus = createBus();
  const state = { playerId: 1, entities: new Map(), mode: 'flight', simTime: 1, tick: 1, stunts: {},
    run: liveRun(3) };
  const awards = [];
  bus.on('run:awardRequested', (p) => awards.push(p));
  survivalRewards.init({ state, bus, helpers: {}, registry: { get: () => null } });
  const row = (cause, credited) => ({ kind: 'wasp_swarmer', cause, credited, x: 0, z: 0, level: 1,
    threat: { credits: 10, baseScore: 100 } });
  bus.emit('light:killed', { rows: [row('direct', true), row('terrain', true), row('direct', false), row('self', false)], batches: [] });
  const kill = awards.find((a) => a.reason === 'kill');
  assert.equal(kill.xp, 3 + Math.round(3 * 2.5));
  assert.equal(kill.score, 200);
  assert.equal(kill.credits, Math.round(10 * 1 + 10 * 2.5));
  assert.equal(state.stunts.rewards.waveTotalKills, 3);
  assert.equal(state.stunts.rewards.waveCreditedKills, 2);
  assert.equal(state.stunts.rewards.waveSelfKills, 1);
  survivalRewards.destroy();

  let earned = 0;
  swarmDrops.init({ state, bus, helpers: {}, registry: { get: () => null } });
  swarmDrops._advanceDrops = (run, count) => { earned += count; };
  bus.emit('light:killed', { rows: [], batches: [{ count: 120, wave: 3, cause: 'explosive' }] });
  assert.equal(earned, 120);
  // In a planned wave 120 bodies that stand in for 12 ships earn what 12 ships would.
  bus.emit('light:planned', { wave: 3, total: 120, replaced: 12 });
  bus.emit('light:killed', { rows: [], batches: [{ count: 120, wave: 3, cause: 'explosive' }] });
  assert.equal(earned, 132);
  swarmDrops.destroy();
});

function planned({ lightSwarm, pack }) {
  const bus = createBus();
  const state = { mode: 'flight', playerId: 1, simTime: 0, tick: 0, settings: { gameplay: { lightSwarm } },
    entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 }, alive: true }]]),
    run: liveRun(2) };
  survivalWave.init({ state, bus, helpers: { pack } });
  const plan = { ok: true, completionRules: {}, schedule: [
    { atTick: 0, enemyId: 'wasp_swarmer', count: 10, gateGroup: 0, role: 'mass' },
    { atTick: 0, enemyId: 'bruiser_brawler', count: 2, gateGroup: 1, role: 'anchor' },
  ], swarm: { killTarget: 20, concurrent: 10, spawnDistance: 700, roster: [
    { enemyId: 'wasp_swarmer', role: 'mass', weight: 3, fromWave: 1 },
    { enemyId: 'bruiser_brawler', role: 'anchor', weight: 1, fromWave: 1 },
  ] } };
  bus.emit('run:wavePlanned', { plan, wave: 2 });
  return { bus, state, plan };
}

test('the switch off leaves the round exactly as planned', () => {
  planned({ lightSwarm: false, pack: { spawn: () => assert.fail('spawned'), count: () => 0 } });
  assert.equal(survivalWave._light, null);
  assert.equal(survivalWave._plannedBodies, 20);
  assert.equal(survivalWave._pending.length, 2);
  assert.equal(survivalWave._swarm.roster.length, 2);
  assert.equal(survivalWave._lightOwed(), false);
  survivalWave.destroy();
});

test('a round whose opening ship became light opens with the crowd, not an empty room', () => {
  const beat = (champion) => {
    const bus = createBus();
    survivalWave.init({ bus, helpers: { pack: { spawn: () => true, count: () => 0 } }, state: { mode: 'flight', playerId: 1,
      simTime: 0, tick: 0, settings: { gameplay: { lightSwarm: true } }, run: liveRun(1),
      entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 }, alive: true }]]) } });
    const roster = [{ enemyId: 'wasp_swarmer', role: 'mass', weight: 1, fromWave: 1 }];
    bus.emit('run:wavePlanned', { wave: 1, plan: { ok: true, completionRules: {}, schedule: [
      { atTick: 0, enemyId: 'wasp_swarmer', count: 1, gateGroup: 0, role: 'mass', champion },
      { atTick: 0, enemyId: 'wasp_swarmer', count: 9, gateGroup: 1, role: 'mass', afterOpeningBeat: true },
    ], swarm: { killTarget: 10, concurrent: 10, spawnDistance: 700, roster } } });
    const open = survivalWave.openingBeatOpen(1);
    survivalWave.destroy();
    return open;
  };
  assert.equal(beat(false), false);
  assert.equal(beat(true), true, 'a ship that stays still gets its beat');
});

test('the switch on moves light kinds to the table, in arcs, and the wave waits for them', () => {
  const spawned = [];
  let alive = 0;
  const pack = { spawn: (s) => (spawned.push(s), alive++, true), count: () => alive };
  const { bus } = planned({ lightSwarm: true, pack });
  assert.deepEqual(survivalWave._pending.map((p) => p.entry.enemyId), ['bruiser_brawler']);
  assert.deepEqual(survivalWave._swarm.roster.map((e) => e.enemyId), ['bruiser_brawler']);
  assert.equal(survivalWave._plannedBodies, 5);
  const light = survivalWave._light;
  assert.equal(light.total, waveLightCount(2));
  const run = { seed: 5, wave: 2 };
  for (let tick = 0; tick < 600; tick++) { survivalWave._cursor = tick; survivalWave._dispatchLight(run); }
  assert.equal(spawned.length, light.total);
  assert.ok(spawned.every((s) => s.enemyId === 'wasp_swarmer' && Math.hypot(s.x, s.z) >= 699.9));
  assert.equal(survivalWave._lightOwed(), true);
  alive = 0;
  assert.equal(survivalWave._lightOwed(), false);
  bus.emit('light:killed', { removedCount: 7, rows: [], batches: [] });
  assert.equal(light.dead, 7);
  survivalWave.destroy();
});

test('a credited Adventure kill pays the recovery fee; a run and an unowned death pay nothing', () => {
  const paid = [];
  const self = { state: { run: null, meta: { seed: 7 } }, bus: { emit: (name, p) => paid.push([name, p]) } };
  const rows = [true, false].map((credited) => ({ credited, key: 'light:0:0', shipClass: 'fighter', x: 1, z: 2 }));
  lootShards._onLightKilled.call(self, { rows });
  assert.equal(paid.length, 1);
  assert.equal(paid[0][0], 'economy:grantCredits');
  assert.ok(paid[0][1].amount > 0);
  self.state.run = { kind: 'survival' };
  lootShards._onLightKilled.call(self, { rows });
  assert.equal(paid.length, 1);
});
