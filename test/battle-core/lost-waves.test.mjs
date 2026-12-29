// Lost wave-plan rules (audit rows 227, 135, 136, 192, 193, 200, 218, 234, 74, 76, 82-86, 88-90, 93):
// the plan stand-in for the rows, plus the Blood room where the rule is a collision. One shared
// plan harness and one shared rig per file, as in swarm-brood-plan.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../../src/core/gameState.js';
import { createRunState } from '../../src/core/runState.js';
import { createBroodWaves } from '../../src/systems/swarmBroodWaves.js';
import { BROOD_FAMILIES } from '../../src/data/broodKinds.js';
import { SWARM_BROOD_DEBUTS, SWARM_BROOD_MAX, swarmBroodPopulation } from '../../src/data/swarmBrood.js';
import { SWARM_BROOD_RESERVE_DELAY_S } from '../../src/data/swarmBroodLate.js';
import { swarmBankEligible, planSwarmBank } from '../../src/systems/swarmBank.js';
import { mulberry32 } from '../../src/core/rng.js';
import { foldBroodLatePlan } from '../../src/data/swarmBroodLate.js';
import { swarmBroodPlan } from '../../src/data/swarmBrood.js';
import * as L from '../../src/core/battle/battleLayout.js';
import { newRoom } from './broodNew.mjs';
import { createBus } from '../../src/core/eventBus.js';
import { battle } from '../../src/systems/battle.js';
import { preloadBattleCore } from '../../src/core/battle/battleCore.js';

await preloadBattleCore();
const family = (id) => BROOD_FAMILIES.find((f) => f.id === id);
function room(wave, { arenaId = 'crucible_probe', seed = 7, mutators = [] } = {}) {
  const state = createGameState(seed);
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }),
    { wave, phase: 'active', arenaId, arenaMutators: mutators });
  const pilot = { id: state.nextEntityId++, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 8, mass: 400, rot: 0, data: {} };
  state.playerId = pilot.id;
  state.entities.set(pilot.id, pilot);
  state.entityList.push(pilot);
  const born = [], events = [];
  const waves = createBroodWaves({ state: () => state, emit: (name, p) => events.push({ name, p }), clear: () => {},
    spawn: (kind, x, z, member) => { const b = { kind, x, z, member, phase: L.IDLE, dead: false }; born.push(b); return b; },
    phase: (b) => (b.dead ? -1 : b.phase), pos: (b) => (b.dead ? null : { x: b.x, z: b.z }),
    holdFire: () => {}, aim: () => {}, steady: () => {}, anger: () => {},
    live: () => born.filter((b) => !b.dead).map((b) => ({ alive: true, pos: { x: b.x, z: b.z }, radius: 3, vel: { x: 0, z: 0 } })) });
  waves.prepareWave(state.run, wave);
  const step = (seconds = 1) => { state.simTime += seconds; waves.step(state); };
  return { state, pilot, born, events, waves, step };
}
const stone = (r, x, z, radius, mass, id) => {
  const rock = { id: id ?? r.state.nextEntityId++, type: 'asteroid', alive: true, collides: true, pos: { x, z }, vel: { x: 0, z: 0 }, radius, mass,
    physicsBody: { schemaVersion: 1, dynamic: true, radius, mass, material: 'rock' }, data: { swarmArenaDebris: true } };
  r.state.entities.set(rock.id, rock);
  r.state.entityList.push(rock);
  return rock;
};
const total = (o) => (o.pending?.reduce((n, p) => n + p.count, 0) || 0) + o.reserveBudget + o.splitterReserve + o.motherReserve + o.machineReserve + o.sacBudget;
const drain = (r, seconds = 30) => { for (let i = 0; i < seconds; i++) { r.waves.spawnWave(r.state); r.step(); } };
function bankable() {
  for (let wave = 7; wave < 30; wave++) {
    const r = room(wave, { arenaId: 'helios_core' });
    stone(r, 88, 0, 6, 40, 9001);
    if (r.waves.canPrepareBank(r.state) && r.waves.planBank(r.state)) return { r, wave };
  }
  assert.fail('a round that can stage the Bank');
}

test('135: same seed, same room, same wave seats the debut identically', () => {
  const run = () => {
    const r = room(3);
    stone(r, 70, 0, 6, 40);
    r.waves.spawnWave(r.state);
    return r.born.filter((b) => b.kind === 'spitter').map((b) => [b.x, b.z]);
  };
  assert.equal(run().length, 1);
  assert.deepEqual(run(), run());
});

test('136: the held debut share never leaves the population law', () => {
  const r = room(11);
  stone(r, 90, 0, 12, 600);
  const planned = r.waves.owed().pending.find((p) => p.id === 'leecher').count;
  r.waves.spawnWave(r.state);
  assert.equal(r.born.filter((b) => b.kind === 'leecher').length, planned - 1, 'one ahead, the rest held');
  assert.equal(r.born.length + total(r.waves.owed()), swarmBroodPopulation(11), 'alive plus owed equals the plan');
});

test('192: the dropped reserve lands on the gate ring in one beat, inside the cap', () => {
  const r = room(29);
  const held = r.waves.owed().reserveBudget, fam = r.waves.owed().reserveFamily;
  assert.ok(held > 0 && fam);
  drain(r, 1);
  const before = r.born.length;
  r.step(SWARM_BROOD_RESERVE_DELAY_S + 5);
  const landed = r.born.slice(before).filter((b) => b.kind === fam);
  assert.equal(landed.length, held, 'the whole held group in one beat');
  for (const b of landed) {
    const d = Math.hypot(b.x - r.pilot.pos.x, b.z - r.pilot.pos.z);
    assert.ok(d > 60 && d < 240, `${fam} lands ${d} wu out`);
  }
  assert.ok(r.born.length <= SWARM_BROOD_MAX);
  assert.equal(r.waves.owed().reserveBudget, 0);
});

test('193: a deep wave fields every band family at least once', () => {
  const r = room(55);
  const wanted = (r.waves.owed().pending || []).map((p) => p.id);
  drain(r, 60);
  for (const id of wanted) assert.ok(r.born.some((b) => b.kind === id), `${id} never fielded`);
});

test('200: the runtime fields the whole late roster on a deep wave', () => {
  const r = room(75);
  drain(r, 60);
  for (const id of ['burrower', 'splitter', 'remora', 'gloomcap', 'ashwisp', 'keelback', 'undertow', 'mirebulb', 'clutchstone', 'poxsac', 'assembler', 'beam_turret'])
    assert.ok(r.born.some((b) => b.kind === id), `${id} never fielded`);
});

test('218: the fold is deterministic for the same seed and round', () => {
  for (const wave of [26, 55, 75]) for (const seed of [4242, 7]) {
    const fold = () => foldBroodLatePlan(swarmBroodPlan(wave, mulberry32(seed + wave)), wave);
    assert.deepEqual(fold(), fold(), `wave ${wave} seed ${seed}`);
  }
});

test('234: a reused slot never inherits a dead mother tide', () => {
  const r = newRoom('brood_mother', { at: [[300, 0]] });
  r.step(3);
  const i = r.slots[0];
  assert.ok(r.w.body.BUDGET[i] > 0, 'the mother is spending her tide');
  r.kill(L.C_BLAST);
  r.step();
  const again = r.spawn('mite', 300, 0);
  assert.equal(again, i);
  assert.equal(r.w.body.TOLD[again], 0);
  assert.equal(r.w.body.BUDGET[again], 0);
  assert.equal(r.w.body.BTIMER[again], 0);
});

test('74: the burrower joins at wave 19 without breaking the catalog', () => {
  const w18 = room(18).waves.owed();
  assert.equal(w18.pending.find((p) => p.id === 'burrower')?.count || 0, 0);
  assert.equal(total(w18), swarmBroodPopulation(18));
  const w19 = room(19).waves.owed();
  assert.ok((w19.pending.find((p) => p.id === 'burrower')?.count || 0) > 0);
  assert.equal(total(w19), swarmBroodPopulation(19));
  assert.ok((w19.pending.find((p) => p.id === 'mite')?.count || 0) >= 1, 'mites still fly');
  const def = family('burrower');
  assert.equal(def.fromWave, 19);
  assert.equal(def.credits, 3); assert.equal(def.score, 28);
  assert.ok(def.telegraph.bark && def.telegraph.line && def.telegraph.cue);
});

test('76: splitters hold two reserve mites each inside the wave budget', () => {
  const o = room(21).waves.owed();
  const splitters = o.pending.find((p) => p.id === 'splitter')?.count || 0;
  assert.ok(splitters >= 1);
  assert.equal(o.splitterReserve, splitters * 2);
  assert.equal(total(o), swarmBroodPopulation(21), 'the children are paid from the same budget');
});

test('82: both corridors blocked falls back without moving terrain or spending the wave', () => {
  const { r, wave } = bankable();
  const rock = r.state.entities.get(9001);
  const before = JSON.stringify([rock.pos, rock.vel]);
  stone(r, 0, 65, 30, 4000); stone(r, 0, -65, 30, 4000);
  assert.equal(r.waves.planBank(r.state), null);
  assert.equal(JSON.stringify([rock.pos, rock.vel]), before, 'terrain unmoved');
  assert.equal(total(r.waves.owed()), swarmBroodPopulation(wave));
  r.waves.spawnWave(r.state);
  assert.notEqual(r.born[0]?.kind, 'charger', 'the ordinary wave, no staged pass');
});

test('93: the Bank refuses hive, reef, boss wave and absent roster; ordinary arrivals stand', () => {
  const { wave } = bankable();
  assert.equal(room(wave, { arenaId: 'the_hive' }).waves.canPrepareBank(room(wave, { arenaId: 'the_hive' }).state), false);
  assert.equal(room(wave, { arenaId: 'helios_core', mutators: ['reef'] }).waves.canPrepareBank(room(wave, { arenaId: 'helios_core', mutators: ['reef'] }).state), false);
  assert.equal(room(5, { arenaId: 'helios_core' }).waves.canPrepareBank(room(5, { arenaId: 'helios_core' }).state), false);
  const r = room(wave, { arenaId: 'helios_core' });
  assert.equal(swarmBankEligible({ arenaId: 'helios_core', arenaMutators: [] }, wave, [{ id: 'mite', count: 9 }]), false, 'absent roster');
  assert.equal(planSwarmBank(r.state, r.state.run, wave, [{ id: 'mite', count: 9 }]), null);
  assert.equal(r.waves.planBank(r.state), null, 'no stone, no Bank');
  assert.equal(total(r.waves.owed()), swarmBroodPopulation(wave));
  r.waves.spawnWave(r.state);
  assert.equal(r.born[0]?.kind, 'spitter', 'the ordinary opening stands');
});

test('85: a same-seed retry picks the fresh stone and inherits no reserve', () => {
  const { wave } = bankable();
  const r = room(wave, { arenaId: 'helios_core' });
  const freshReserve = r.waves.owed().reserveBudget;
  const a = stone(r, 88, 0, 6, 40, 9101);
  stone(r, 92, 0, 6, 40, 9102);
  assert.equal(r.waves.planBank(r.state).rockId, 9101);
  a.alive = false;
  assert.equal(r.waves.planBank(r.state).rockId, 9102, 'the fresh stone, not the retired seat');
  assert.equal(room(wave, { arenaId: 'helios_core' }).waves.owed().reserveBudget, freshReserve, 'no inherited reserve');
  // Main has no selected/ordinary credit split: the selected stone is seated with playerOwnsBody(cover)
  // exactly like ordinary rocks (master-b swarmBrood.js:1407 vs 1355), and an untouched stone's kill is
  // environmental (master-b swarmBrood.js:2067). So ordinary cover is unpaid here too — the earlier
  // b==1 expectation contradicted both main and test 83's same geometry (b==0).
  const prior = newRoom('charger', { at: [[200, 0]], rocks: [[120, 0, 14]] });
  prior.until(() => !prior.alive(), 15);
  assert.equal(prior.said(L.E_DIED)[0].b, 0, 'contact with an untouched ordinary stone is environmental');
  // The Bank-selected stone itself: a charger spent on it in the real rig pays nothing for the dodge.
  battle.destroy();
  const bus = createBus();
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 400, flags: {}, data: {} };
  const run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'active', wave });
  const state = { mode: 'flight', simTime: 1, tick: 60, playerId: 1, player: {}, meta: { seed: 7 }, run,
    entities: new Map([[1, player]]), entityList: [player], settings: { gameplay: {} },
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, shipLike: [player], asteroids: [], wrecks: [], payloads: [], stations: [] } };
  const helpers = { routeCombatDamage: () => {} };
  battle.init({ state, bus, helpers, registry: { get: (n) => (n === 'swarmChain' ? { livePayMultiplier: () => 1 } : null) } });
  const heard = [];
  bus.on('swarm:broodKills', (p) => heard.push(p));
  const step = (n = 1) => { for (let i = 0; i < n; i++) { state.tick++; state.simTime += 1 / 60; battle.update(1 / 60, state); } };
  const selected = { id: 9201, type: 'asteroid', alive: true, team: 1, pos: { x: 120, z: 0 }, vel: { x: 0, z: 0 }, radius: 14, mass: 50,
    data: { bankOpportunity: true },
    physicsBody: { schemaVersion: 1, dynamic: true, radius: 14, mass: 50, material: 'rock' } };
  state.entities.set(selected.id, selected); state.entityList.push(selected); state.entityIndex.asteroids.push(selected);
  const t = helpers.broodRows.spawn('charger', 200, 0); step();
  for (let n = 0; n < 900 && helpers.broodRows.pos(t); n++) step();
  assert.equal(helpers.broodRows.pos(t), null, 'the selected stone spends the charger');
  assert.ok(heard.length >= 1 && heard.every((k) => k.count === 0), `the selected-stone kill is environmental, receipts ${JSON.stringify(heard)}`);
  assert.equal(heard.reduce((n, k) => n + (k.environmentalCount || 0), 0), 1, 'one environmental removal, paid to nobody');
});

test('84: selected cover stays physical after the Bank sequencing expires', () => {
  const { r } = bankable();
  r.waves.spawnWave(r.state);
  r.step(9);
  const now = newRoom('charger', { at: [[200, 0]], rocks: [[120, 0, 14]] });
  assert.ok(now.until(() => !now.alive(), 15) < 15, 'the stone still ends the pass');
  assert.equal(now.hurts().length, 0);
});

test('83: overflow cover spends the charger with no player credit, once', () => {
  const r = newRoom('charger', { at: [[200, 0]], rocks: [[120, 0, 14]] });
  r.until(() => !r.alive(), 15);
  const died = r.said(L.E_DIED);
  assert.equal(died.length, 1);
  assert.equal(died[0].a, L.C_CRASH);
  assert.equal(died[0].b, 0, 'environmental: battle.js pays credited deaths only');
  assert.equal(r.w.out.O_X[1], 120); assert.equal(r.w.out.O_Z[1], 0);
  r.step(2);
  assert.equal(r.said(L.E_DIED).length, 1, 'no duplicate receipt');
});

test('86: ordinary cover is one physical kill, never credited twice', () => {
  const r = newRoom('charger', { at: [[200, 0]], rocks: [[120, 0, 14]] });
  r.w.body.VX[r.slots[0]] = -120;
  r.until(() => !r.alive(), 10);
  r.step(2);
  assert.equal(r.said(L.E_DIED).length, 1);
  assert.equal(r.hurts().length, 0);
});

test('88: with no dodge the committed pass still lands on a standing pilot', () => {
  // Blood has no native dodge AI to credit; the outcome a standing pilot gets is the pass in the hull.
  const r = newRoom('charger', { at: [[180, 0]] });
  assert.ok(r.until(() => r.hurts().length > 0, 15) < 15, 'the unchanged attack hurts');
});

test('89: the sidestep spends the first charger on cover past sixty-four stones too', () => {
  const far = Array.from({ length: 70 }, (_, i) => [3000 + i * 100, 3000, 6]);
  const r = newRoom('charger', { at: [[200, 0]], rocks: [[120, 0, 14], ...far] });
  assert.ok(r.until(() => !r.alive(), 15) < 15);
  assert.equal(r.said(L.E_DIED)[0].b, 0);
  assert.equal(r.hurts().length, 0, 'the pilot keeps the clear flank');
});

test('90: the Hive pool burns player-side ships and spares its own and enemy ships', () => {
  const r = newRoom('spitter', { at: [[150, 0]] });
  const brood = r.spawn('mite', 8, 0);
  const ship = (team) => {
    const n = r.w.h[L.H_ON];
    r.w.out.O_X[n] = 8; r.w.out.O_Z[n] = 0; r.w.out.O_R[n] = 6; r.w.out.O_KIND[n] = 2; r.w.out.O_TEAM[n] = team; r.w.out.O_INVM[n] = 0.01;
    r.w.h[L.H_ON] = n + 1;
    return n;
  };
  const ally = ship(0), foe = ship(1);
  r.step(10);
  const struck = r.said(L.E_STRIKE).filter((e) => e.b > 0).map((e) => e.a);
  assert.ok(struck.includes(ally), 'the ally burns');
  assert.ok(!struck.includes(foe), 'the enemy ship is spared');
  assert.ok(r.alive(brood), 'the brood row is spared');
  assert.equal(r.said(L.E_DIED).filter((e) => e.slot === brood).length, 0, 'no rewards minted from the pool');
});

test('227: late blast receipts cannot remove or reward a paused wave', () => {
  battle.destroy();
  const bus = createBus();
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 400, flags: {}, data: {} };
  const run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'draft', wave: 1 });
  const state = { mode: 'flight', simTime: 1, tick: 60, playerId: 1, player: {}, meta: { seed: 7 }, run,
    entities: new Map([[1, player]]), entityList: [player], settings: { gameplay: {} },
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, shipLike: [player], asteroids: [], wrecks: [], payloads: [], stations: [] } };
  const helpers = { routeCombatDamage: () => {} };
  battle.init({ state, bus, helpers, registry: { get: () => null } });
  const heard = [];
  bus.on('swarm:broodKills', (p) => heard.push(p));
  const step = (n = 1) => { for (let i = 0; i < n; i++) { state.tick++; state.simTime += 1 / 60; battle.update(1 / 60, state); } };
  const t = helpers.broodRows.spawn('mite', 100, 0); step();
  const aliveBefore = helpers.broodRows.pos(t) !== null;
  helpers.pack.strike({ pos: { x: 100, z: 0 }, radius: 50, damage: 1e6, cause: 'explosive', ownerId: 1 });
  step(2);
  assert.equal(helpers.broodRows.pos(t) !== null, aliveBefore, 'the paused wave keeps its bodies');
  assert.deepEqual(heard, [], 'zero events while paused');
});
