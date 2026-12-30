// The joined core as the game drives it: required passes, settings, kind rows, the plough law, wreck pieces, the tug,
// the pay purse, Adventure standing, stunt credit and the launch flag.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { battle, zoneOf } from '../src/systems/battle.js';
import { SWARM_RANK_FLAME_ID, swarmRunRank } from '../src/data/swarmRanks.js';
import { preloadBattleCore } from '../src/core/battle/battleCore.js';
import * as L from '../src/core/battle/battleLayout.js';
import { survivalRewards, killXpFor, LIGHT_PAY_SHARE } from '../src/systems/survivalRewards.js';
import { lootShards } from '../src/systems/lootShards.js';
import { factions } from '../src/systems/factions.js';
import { stuntGrammar } from '../src/systems/stuntGrammar.js';
import { swarmChainPayMultiplier } from '../src/systems/swarmChain.js';
import { waveLightCount } from '../src/data/lightKinds.js';
import { threatReward } from '../src/combat/stuntScoring.js';
import { applyBigSwarmFlag, bigSwarmOn } from '../src/core/bigSwarmFlag.js';
import { profileSettingsSnapshot } from '../src/save/profileSettings.js';

await preloadBattleCore();

const DT = 1 / 60;
const swarmRun = () => Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'active', wave: 2 });

function rig({ run = null, player = {} } = {}) {
  const bus = createBus();
  const pilot = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 24,
    flags: {}, data: {}, ...player };
  const state = { mode: 'flight', simTime: 1, tick: 60, playerId: 1, player: {}, meta: { seed: 7 }, run,
    entities: new Map([[1, pilot]]), entityList: [pilot], settings: { gameplay: {} } };
  const hurts = [], killed = [];
  battle.init({ state, bus, helpers: { routeCombatDamage: (r) => hurts.push(r) }, registry: { get: () => null } });
  bus.on('light:killed', (p) => killed.push(...p.rows));
  const step = (n = 1) => { for (let i = 0; i < n; i++) { state.tick++; state.simTime += DT; battle.update(DT, state); } };
  const pack = state && battle.helpers.pack;
  const add = (enemyId, x, z) => pack.spawn({ enemyId, swarm: true, x, z });
  return { bus, state, pilot, hurts, killed, step, pack, add, table: () => battle.helpers.lightTable() };
}

/** One row resting against a pilot flying at `speed`; true when the first step's contact killed it. */
function ram(speed, { enemyId = 'wasp_swarmer', hull = null, boosting = false } = {}) {
  const r = rig({ run: swarmRun(), player: { flags: { boosting } } });
  r.add(enemyId, 200, 0);
  r.step();
  const t = r.table();
  if (hull != null) t.world.body.HULL[0] = hull;
  r.pilot.pos.x = t.x(0) - 12;
  r.pilot.pos.z = t.z(0);
  r.pilot.vel.x = speed;
  t.world.body.VX[0] = t.world.body.VZ[0] = 0;
  // The row has not moved since: hold it and fire so only the contact can act.
  t.world.body.COOL[0] = 100;
  const x = t.x(0);
  r.step(2);
  return { died: r.killed.length === 1, row: r.killed[0], x, table: t, r };
}

test('the plough law: a boosting pilot kills a light body outright at 28, not below; a cruising one shoves it', () => {
  const boosting = true;
  assert.equal(ram(27.5, { boosting }).died, false);
  const shoved = ram(120);
  assert.equal(shoved.died, false);
  assert.ok(shoved.table.world.body.VX[0] > 20, `pushed at ${shoved.table.world.body.VX[0]}`);
  const hit = ram(29, { boosting });
  assert.equal(hit.died, true);
  assert.equal(hit.row.cause, 'terrain');
});

test('the plough law: only under 20 hull', () => {
  assert.equal(ram(40, { enemyId: 'reaver_pirate', boosting: true }).died, false, '150 hull');
  assert.equal(ram(40, { enemyId: 'reaver_pirate', hull: 19, boosting: true }).died, true);
  assert.equal(ram(40, { hull: 20.5, boosting: true }).died, false);
});

test('the pilot is paid for his own ram', () => {
  const own = ram(40, { boosting: true }).row;
  assert.equal(own.credited, true);
  assert.equal(own.how, 'ram');
});

test('a heavy loose thing ploughs at 26 and a light one does not; an enemy ship never does', () => {
  const run = (speed, over) => {
    const r = rig({ run: swarmRun() });
    r.add('wasp_swarmer', 600, 0);
    r.step();
    const t = r.table();
    const rock = { id: 5, type: 'asteroid', alive: true, team: 2, pos: { x: t.x(0) - 15, z: t.z(0) }, vel: { x: speed, z: 0 },
      radius: 12, mass: 60, data: {}, ...over };
    r.state.entities.set(5, rock);
    r.state.entityList.push(rock);
    t.world.body.VX[0] = t.world.body.VZ[0] = 0;
    t.world.body.COOL[0] = 100;
    r.step(2);
    return r.killed.length === 1;
  };
  assert.equal(run(27), true);
  assert.equal(run(25), false);
  assert.equal(run(27, { mass: 29 }), false);
  assert.equal(run(27, { type: 'ship', team: 1, mass: 60 }), false);
});

test('every setting is written, by ruleset', () => {
  for (const [run, uncaused] of [[swarmRun(), 0], [null, 1]]) {
    const r = rig({ run });
    r.add('wasp_swarmer', 400, 0);
    r.step();
    const f = r.table().F;
    const want = { F_BOWL: 26, F_TUMBLE: 1.2, F_SHOVE: 46, F_SPREAD: 140, F_BLEED: 420, F_UNCAUSED: uncaused,
      F_UNCAUSEDMAX: 0.15 };
    for (const [name, value] of Object.entries(want)) assert.equal(f[L[name]], Math.fround(value), name);
  }
});

test('kind rows carry rounds, mines and wreck pieces from the game tables', () => {
  rig();
  const kinds = battle.kinds();
  const of = (id) => kinds.rows[kinds.indexOf(id, true)];
  for (const id of ['wasp_swarmer', 'reaver_pirate', 'lancer_sniper']) assert.ok(of(id).SHOTR > 0 && of(id).SHOTR < 3, id);
  assert.equal(of('wasp_swarmer').SHOTFIRE, 0, 'no light gun burns');
  assert.equal(kinds.meta[of('mine_layer_jackal').MINEKIND].id, 'mine');
  for (const id of ['wasp_swarmer', 'load_tug']) assert.equal(kinds.meta[of(id).PIECEKIND].id, 'piece');
  const tug = of('load_tug');
  assert.equal(tug.PATTERN, 'RAM');
  assert.ok(tug.DAMAGE > 0 && tug.PUSH > 0 && tug.DASHSPEED === 190);
});

test('a kill leaves wreck pieces that are not enemies, are not targets and pay nothing', () => {
  const r = rig({ run: swarmRun() });
  r.add('wasp_swarmer', 400, 0);
  r.step();
  r.pack.strike({ pos: { x: 400, z: 0 }, radius: 40, damage: 999, ownerId: 1 });
  r.step();
  const world = r.table().world;
  assert.equal(world.h[L.H_BLIVE], 3);
  assert.equal(r.table().enemies(), 0);
  assert.equal(r.pack.count(), 0, 'a wave does not wait on pieces');
  assert.equal(r.pack.targetsNear({ x: 400, z: 0 }, 300).length, 0);
  r.pack.strike({ pos: { x: 400, z: 0 }, radius: 300, damage: 999, ownerId: 1 });
  r.table().hit(0, 0, L.C_SHOT, true);
  r.step(400);
  assert.equal(world.h[L.H_BLIVE], 0, 'pieces run out');
  assert.equal(r.killed.length, 1, 'only the enemy was ever told as a kill');
});

test('a light tug warns, shoves into the pilot and hurts like a charger', () => {
  const r = rig({ run: swarmRun() });
  r.add('load_tug', 170, 0);
  for (let i = 0; i < 600 && !r.hurts.length; i++) r.step();
  assert.equal(r.hurts[0]?.origin.id, 'brood_charger');
});

function rewards(chain = null) {
  const bus = createBus();
  const state = { playerId: 1, entities: new Map(), mode: 'flight', simTime: 1, tick: 1, stunts: {}, run: swarmRun() };
  const awards = [];
  bus.on('run:awardRequested', (p) => awards.push(p));
  survivalRewards.init({ state, bus, helpers: {}, registry: { get: () => chain && Object.assign(chain, { state }) } });
  const source = Object.assign(Object.create(battle), { state, bus });
  const kill = rows => source._tellKills(rows, null, 'run');
  return { bus, state, awards, kill };
}
const dead = (credited, cause = 'direct') => ({ kind: 'wasp_swarmer', cause, credited, x: 0, z: 0, level: 1,
  threat: threatReward('fodder') });
const sum = (awards, key) => awards.filter((a) => a.reason === 'kill').reduce((n, a) => n + a[key], 0);

test('a planned wave pays its share of the replaced ships, in slices that add up exactly', () => {
  const r = rewards();
  r.bus.emit('light:planned', { wave: 2, total: 7, replaced: 3, level: 2, mix: [{ role: 'mass', weight: 1 }] });
  // Whole coins of the purse, at round 2's depth.
  const credits = Math.floor(Math.round(3 * LIGHT_PAY_SHARE * threatReward('fodder').credits) * 1.05);
  const xp = Math.round(3 * LIGHT_PAY_SHARE * killXpFor(2));
  for (let i = 0; i < 7; i++) r.kill([dead(true)]);
  assert.equal(sum(r.awards, 'credits'), credits);
  assert.equal(sum(r.awards, 'xp'), xp);
  assert.equal(sum(r.awards, 'score'), 7 * 100, 'score counts every body');
  r.kill([dead(true)]);
  assert.equal(sum(r.awards, 'credits'), credits, 'a body past the plan adds no pay');
  survivalRewards.destroy();
});

test('a slice is paid at the tier the chain meter shows and at room pay, never past the top tier', () => {
  const plan = { wave: 2, total: 10, replaced: 10, level: 1, mix: [{ role: 'mass', weight: 1 }] };
  const base = Math.round(10 * LIGHT_PAY_SHARE * threatReward('fodder').credits);
  for (const [tier, cause, mult] of [[1, 'terrain', 2.5], [2, 'direct', 2], [2, 'terrain', 5], [6, 'terrain', 6]]) {
    const r = rewards({ livePayMultiplier: () => tier });
    r.bus.emit('light:planned', plan);
    for (let i = 0; i < 10; i++) r.kill([dead(true, cause)]);
    assert.equal(sum(r.awards, 'credits'), Math.floor(base * 1.05 * mult + 1e-6), `${tier} ${cause}`);
    survivalRewards.destroy();
  }
});

test('over a round of unbroken chain a crowd pays between one and two times the ships it stands for', () => {
  const run = (n) => { let s = 0; for (let i = 0; i < n; i++) s += swarmChainPayMultiplier(i); return s; };
  for (const [wave, ships] of [[1, 8], [5, 20], [10, 30], [20, 40], [20, 60]]) {
    const bodies = waveLightCount(wave);
    const ratio = LIGHT_PAY_SHARE * ships / bodies * run(bodies) / run(ships);
    assert.ok(ratio > 1.2 && ratio < 1.8, `round ${wave}: ${ratio.toFixed(2)}`);
  }
});

test('a body the pilot did not kill forfeits its slice, and a new run has no purse', () => {
  const r = rewards();
  r.bus.emit('light:planned', { wave: 2, total: 4, replaced: 4, level: 1, mix: [{ role: 'mass', weight: 1 }] });
  r.kill([dead(false), dead(false), dead(true), dead(true)]);
  assert.equal(sum(r.awards, 'credits'), Math.round(4 * LIGHT_PAY_SHARE * threatReward('fodder').credits) / 2);
  r.bus.emit('run:started', {});
  assert.equal(survivalRewards._purse, null);
  survivalRewards.destroy();
});

test('Adventure: a witnessed light kill moves standing, and a hostile row pays the recovery fee and no bounty', () => {
  const bus = createBus();
  const state = createGameState(3);
  state.run = null;
  state.playerId = 1;
  const applied = [], granted = [];
  const helpers = { queryRadius: () => [{ alive: true, factionId: 'faction_reach', type: 'ship' }] };
  factions.init({ state, bus, helpers, registry: { get: () => null } });
  const applyRep = factions.applyRep;
  factions.applyRep = (id, delta, reason) => { applied.push({ id, delta, reason }); return delta; };
  bus.on('economy:grantCredits', (p) => granted.push(p));
  const loot = { state, bus };
  bus.on('light:killed', (p) => lootShards._onLightKilled.call(loot, p));
  const row = { credited: true, key: 'light:0:0', factionId: 'faction_reach', shipClass: 'gunship', bountyCr: 240,
    cause: 'direct', threat: threatReward('fodder'), x: 1, z: 2 };
  const source = Object.assign(Object.create(battle), { state, bus });
  source._tellKills([row, { ...row, key: 'light:1:0', credited: false }],
    state.world.currentSectorId, 'campaign');
  factions.applyRep = applyRep;
  factions.destroy?.();
  assert.ok(applied.some((a) => a.id === 'faction_reach' && a.delta < 0 && a.reason === 'kill_faction_ship'), JSON.stringify(applied));
  assert.equal(applied.filter((a) => a.reason === 'kill_faction_ship').length, 1, 'only the credited row');
  assert.deepEqual(granted.map((g) => g.reason), ['kill:recovery']);
});

test('a ram, a throw and a chain earn style acts; a lone shot does not', () => {
  const bus = createBus();
  const state = createGameState(3);
  state.run = swarmRun();
  stuntGrammar.init({ state, bus });
  const row = (i, how) => ({ key: `light:${i}:0`, credited: true, how, threat: threatReward('fodder') });
  bus.emit('light:killed', { rows: [row(0, null)] });
  assert.equal(state.stunts.combo.acts.length, 0);
  state.tick++;
  bus.emit('light:killed', { rows: [row(1, 'ram'), row(2, 'thrown'), row(3, null), row(4, null), row(5, null)] });
  assert.deepEqual(state.stunts.combo.acts.map((a) => a.name), ['Ram', 'Thrown Into', 'Chain of 5']);
  assert.equal(state.stunts.combo.trickKills + state.stunts.combo.gunKills, 6);
  // Banked, the acts pay style and nothing else.
  bus.emit('run:waveCleared', {});
  assert.ok(state.stunts.combo.bankedStyle > 0);
  assert.equal(state.stunts.combo.reputation, 0);
  assert.equal(state.stunts.combo.salvageRights, 0);
  stuntGrammar.destroy();
});

test('?bigSwarm=1 turns the swarm on for the launch and never reaches the profile', () => {
  const state = createGameState(3);
  const writes = [];
  assert.ok(!state.settings.gameplay.lightSwarm);
  assert.equal(applyBigSwarmFlag(state, '?bigSwarm=0', () => writes.push(1)), false);
  assert.equal(bigSwarmOn(state.settings), false);
  assert.equal(applyBigSwarmFlag(state, '?bigSwarm=1', (s, key, value) => writes.push([key, value])), true);
  assert.equal(bigSwarmOn(state.settings), true);
  assert.deepEqual(writes, [['settings.gameplay.bigSwarmLaunch', true]]);
  const saved = profileSettingsSnapshot(state.settings).gameplay;
  assert.ok(!saved.lightSwarm);
  assert.equal('bigSwarmLaunch' in saved, false);
});

test('a ramming pilot kills light enemies, not the wreck pieces they leave', () => {
  const r = rig({ run: swarmRun(), player: { flags: { boosting: true } } });
  r.add('wasp_swarmer', 400, 0);
  r.step();
  r.pack.strike({ pos: { x: 400, z: 0 }, radius: 40, damage: 999, ownerId: 1 });
  r.step();
  const t = r.table();
  const world = t.world;
  const i = world.mark.CLASS.findIndex((c) => c === L.PIECE);
  world.body.VX[i] = world.body.VZ[i] = 0;
  r.pilot.pos.x = t.x(i) - 10;
  r.pilot.pos.z = t.z(i);
  r.pilot.vel.x = 40;
  r.step();
  // It takes the ordinary knock of a hull at speed, not the outright kill.
  assert.ok(world.body.HULL[i] > 0);
  assert.equal(world.h[L.H_BLIVE], 3);
});

test('damage numbers total only what the pilot did', () => {
  const r = rig({ run: swarmRun() });
  const told = [];
  r.bus.on('light:hurt', (p) => told.push(...p.groups));
  r.add('wasp_swarmer', 400, 0); // no shield to soak the hits
  r.step();
  r.table().hit(0, 7, L.C_CRASH, false);
  r.step(20);
  assert.equal(told.length, 0);
  r.table().hit(0, 9, L.C_SHOT, true);
  r.step(20);
  assert.deepEqual(told.map((g) => g.amount), [9]);
});

test('fields reach the rows exactly, and the pilot\'s fire follows his Flame rank', () => {
  const well = { kind: 'well', center: { x: 0, z: 0 }, radius: 200, strength: 240, falloff: 1.6, damping: 0.5 };
  assert.deepEqual({ ...zoneOf(well, 0) }, { pull: 240, swirl: 0, fall: 0, pow: 1.6, damp: 0.5, soft: 0, cone: false });
  const spread = (rank) => {
    const run = swarmRun();
    run.pilot = { ...run.pilot, nodes: Array(rank).fill(SWARM_RANK_FLAME_ID) };
    assert.equal(swarmRunRank(run, SWARM_RANK_FLAME_ID), rank);
    const r = rig({ run });
    r.add('wasp_swarmer', 300, 0);
    r.step();
    return r.table().world.f[L.F_FIREMINE];
  };
  assert.deepEqual([0, 1, 2, 3].map(spread), [0.1, 0, 0.35, 0.35].map(Math.fround));
});

test('a burning round lights the row it hits', () => {
  const r = rig({ run: swarmRun() });
  r.add('reaver_pirate', 300, 0);
  r.step();
  const t = r.table(), { body } = t.world;
  const before = body.HULL[0] + body.SHIELD[0];
  assert.equal(t.burn(0, 2, 8), true);
  r.step(31);
  assert.ok(body.HULL[0] + body.SHIELD[0] < before, `the fire burns it: ${body.HULL[0]} + ${body.SHIELD[0]} of ${before}, burn ${body.BURN[0]}`);
});
