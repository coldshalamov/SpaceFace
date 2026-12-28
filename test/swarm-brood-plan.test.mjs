// The Brood's wave planner against a stand-in for the rows: how many, held back for whom, the debuts and the Bank.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createBroodWaves } from '../src/systems/swarmBroodWaves.js';
import { BROOD_FAMILIES } from '../src/data/broodKinds.js';
import { SWARM_BROOD_DEBUTS, SWARM_BROOD_MAX, SWARM_BROOD_OPENING, swarmBroodPopulation } from '../src/data/swarmBrood.js';
import { SWARM_BROOD_RESERVE_DELAY_S, SWARM_BROOD_RESERVE_FROM_WAVE, SWARM_BROOD_STRAIN_FROM_WAVE } from '../src/data/swarmBroodLate.js';
import { isSwarmBossWave } from '../src/data/swarmMode.js';
import * as L from '../src/core/battle/battleLayout.js';

const family = (id) => BROOD_FAMILIES.find((f) => f.id === id);

function room(wave, { arenaId = 'crucible_probe', seed = 7 } = {}) {
  const state = createGameState(seed);
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }),
    { wave, phase: 'active', arenaId, arenaMutators: [] });
  const pilot = { id: state.nextEntityId++, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 8, mass: 400, rot: 0, data: {} };
  state.playerId = pilot.id;
  state.entities.set(pilot.id, pilot);
  state.entityList.push(pilot);
  const born = [], held = [], aimed = [], angered = [], steadied = new Set(), events = [];
  const waves = createBroodWaves({ state: () => state, emit: (name, p) => events.push({ name, p }), clear: () => {},
    spawn: (kind, x, z, member) => { const b = { kind, x, z, member, phase: L.IDLE, dead: false }; born.push(b); return b; },
    phase: (b) => (b.dead ? -1 : b.phase), pos: (b) => (b.dead ? null : { x: b.x, z: b.z }),
    holdFire: (b) => held.push(b), aim: (b, dx, dz) => aimed.push({ b, dx, dz }), steady: (b) => steadied.add(b), anger: (x, z) => angered.push({ x, z }),
    live: () => born.filter((b) => !b.dead).map((b) => ({ alive: true, pos: { x: b.x, z: b.z }, radius: 3, vel: { x: 0, z: 0 } })) });
  waves.prepareWave(state.run, wave);
  const step = (seconds = 1) => { state.simTime += seconds; waves.step(state); };
  return { state, pilot, born, held, aimed, angered, steadied, events, waves, step };
}
const sum = (list) => (list || []).reduce((n, p) => n + p.count, 0);
const total = (o) => sum(o.pending) + o.reserveBudget + o.splitterReserve + o.motherReserve + o.machineReserve + o.sacBudget;

test('every round to 140 fields at most the ceiling, and what is held back comes out of it', () => {
  for (let wave = 1; wave <= 140; wave++) {
    const o = room(wave).waves.owed();
    assert.ok(total(o) <= SWARM_BROOD_MAX, `wave ${wave}: ${total(o)}`);
    assert.equal(total(o), swarmBroodPopulation(wave), `wave ${wave} holds its population`);
  }
  assert.deepEqual(room(33).waves.owed().pending, room(33).waves.owed().pending);
});

test('the young and the welded are held back for exactly the bodies that will make them', () => {
  let seen = 0;
  for (let wave = 21; wave <= 140; wave++) {
    const o = room(wave).waves.owed();
    const parts = o.pending || [];
    const miteLeft = parts.find((p) => p.id === 'mite')?.count || 0;
    const want = parts.reduce((n, p) => n + p.count * (family(p.id).births ? family(p.id).birthBudget : 0), 0);
    if (want && miteLeft > 1) { assert.equal(o.motherReserve, want, `wave ${wave} mothers`); seen++; }
  }
  assert.ok(seen > 0);
});

test('a debut family sends one ahead; the rest follow its death or its ceiling; later rounds send it whole', () => {
  const debut = SWARM_BROOD_DEBUTS.find((d) => d.familyId === 'lantern_cyst');
  const run = (end) => {
    const r = room(debut.round);
    const planned = r.waves.owed().pending.find((p) => p.id === 'lantern_cyst').count;
    const cysts = () => r.born.filter((b) => b.kind === 'lantern_cyst');
    r.waves.spawnWave(r.state);
    assert.equal(cysts().length, 1);
    r.step();
    assert.equal(cysts().length, 1);
    end(r, cysts()[0]);
    for (let i = 0; i < 6; i++) r.step();
    assert.equal(cysts().length, planned);
  };
  run((r, first) => { first.dead = true; });
  run((r) => r.step(debut.ceilingS));
  const later = room(debut.round + 30);
  const planned = later.waves.owed().pending.find((p) => p.id === 'lantern_cyst')?.count || 0;
  later.waves.spawnWave(later.state);
  for (let i = 0; i < 8; i++) later.step();
  assert.equal(later.born.filter((b) => b.kind === 'lantern_cyst').length, planned);
});

test('with nothing to throw in reach, the spitters arrive the ordinary way', () => {
  const r = room(3);
  const planned = r.waves.owed().pending.find((p) => p.id === 'spitter').count;
  for (let i = 0; i < 40; i++) { r.waves.spawnWave(r.state); r.step(); }
  assert.equal(r.born.filter((b) => b.kind === 'spitter').length, planned);
});

test('a struck relay angers the flock', () => {
  const r = room(5);
  r.waves.relayHit({ x: 3, z: 4 });
  r.waves.relayHit({ x: NaN, z: 4 });
  assert.deepEqual(r.angered, [{ x: 3, z: 4 }]);
});

/** The Bank's room: a Helios floor with one small debris stone behind the pilot's right. */
function bank() {
  let r = null;
  for (let wave = 7; wave < 30 && !r; wave++) {
    const tried = room(wave, { arenaId: 'helios_core' });
    const rock = { id: 9001, type: 'asteroid', alive: true, collides: true, pos: { x: 88, z: 0 }, vel: { x: 0, z: 0 },
      radius: 6, mass: 40, data: { swarmArenaDebris: true },
      physicsBody: { schemaVersion: 1, dynamic: true, radius: 6, mass: 40, material: 'rock' } };
    tried.state.entities.set(rock.id, rock);
    tried.state.entityList.push(rock);
    if (tried.waves.canPrepareBank(tried.state)) r = tried;
  }
  assert.ok(r, 'a round that can stage it');
  r.waves.spawnWave(r.state);
  const [first, spit, second] = r.born;
  assert.deepEqual([first.kind, spit.kind, second.kind], ['charger', 'spitter', 'charger']);
  r.held.length = 0;
  const quiet = () => { r.held.length = 0; r.step(1 / 60); return r.held; };
  return { ...r, first, spit, second, quiet };
}

test('the Bank plays charger, spitter, charger, and lobs to the flank', () => {
  const r = bank();
  assert.deepEqual(r.quiet(), [r.spit, r.second]);
  assert.deepEqual([...r.steadied], [r.first, r.spit, r.second], 'all three keep their beat');
  r.first.phase = L.STRIKE;
  assert.ok(r.quiet().includes(r.second) && !r.held.includes(r.spit), 'the spitter has the floor');
  r.spit.phase = L.WINDUP;
  r.step(1 / 60);
  assert.equal(r.aimed.length, 1);
  assert.equal(r.aimed[0].b, r.spit);
  assert.ok(Math.abs(Math.hypot(r.aimed[0].dx, r.aimed[0].dz) - 38) < 1e-6);
  r.second.phase = L.WINDUP;
  r.step(1 / 60);
  assert.deepEqual(r.quiet(), [], 'released');
  assert.equal(r.waves.canPrepareBank(r.state), false, 'once a run');
});

test('the Bank never locks a room: a dead or far-off player of it releases the rest, and it times out', () => {
  const dead = bank();
  dead.first.dead = true; dead.spit.dead = true;
  dead.quiet();
  assert.ok(dead.quiet().every((b) => b.dead), 'the last charger is free');
  const far = bank();
  far.pilot.pos.x = 2000;
  assert.deepEqual(far.quiet(), []);
  const paused = bank();
  paused.waves.step(paused.state);
  paused.waves.step(paused.state);
  assert.ok(paused.quiet().length > 0, 'no sim time, no release');
  const late = bank();
  late.step(9);
  assert.deepEqual(late.quiet(), []);
});

test('formation drones are numbered in the order the wave seats them', () => {
  const r = room(44);
  for (let i = 0; i < 60; i++) { r.waves.spawnWave(r.state); r.step(); }
  const members = r.born.filter((b) => b.kind === 'formation_drone').map((b) => b.member);
  assert.ok(members.length >= 6, `${members.length}`);
  assert.deepEqual(members, members.map((_, n) => n));
  assert.ok(r.born.filter((b) => b.kind === 'mite').every((b) => b.member === null));
});

test('arrivals never land inside a stone', () => {
  const r = room(12);
  const stones = [];
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2;
    const rock = { id: 8000 + i, type: 'asteroid', alive: true, collides: true, pos: { x: Math.cos(a) * 200, z: Math.sin(a) * 200 },
      vel: { x: 0, z: 0 }, radius: 24, mass: 4000, data: {} };
    stones.push(rock);
    r.state.entities.set(rock.id, rock);
    r.state.entityList.push(rock);
  }
  for (let i = 0; i < 40; i++) { r.waves.spawnWave(r.state); r.step(); }
  for (const b of r.born) {
    if (family(b.kind).burrows) continue;
    for (const s of stones) assert.ok(Math.hypot(b.x - s.pos.x, b.z - s.pos.z) >= s.radius, `${b.kind} in stone`);
  }
});

const drain = (r, seconds = 12) => { for (let i = 0; i < seconds; i++) { r.waves.spawnWave(r.state); r.step(); } };
const stone = (r, x, z, radius, mass) => {
  const rock = { id: r.state.nextEntityId++, type: 'asteroid', alive: true, collides: true, pos: { x, z }, vel: { x: 0, z: 0 }, radius, mass,
    physicsBody: { schemaVersion: 1, dynamic: true, radius, mass, material: 'rock' }, data: { swarmArenaDebris: true, terrainAnchor: true } };
  r.state.entities.set(rock.id, rock);
  r.state.entityList.push(rock);
  return rock;
};

test('rounds 1 to 6 keep their authored opening body for body, and the ramp never drops', () => {
  [12, 14, 16, 18, 12, 26].forEach((want, i) => assert.equal(total(room(i + 1).waves.owed()), want, `round ${i + 1}`));
  for (let wave = SWARM_BROOD_OPENING.length + 1; wave < 60; wave++) {
    const step = swarmBroodPopulation(wave + 1) - swarmBroodPopulation(wave);
    assert.ok(step === 0 || step === 1, `round ${wave}: ${step}`);
  }
});

test('a deep round is more than mites: at least four other kinds', () => {
  for (const wave of [26, 40, 55, 67, 75, 100]) {
    if (isSwarmBossWave(wave)) continue;
    const kinds = room(wave).waves.owed().pending.filter((p) => p.id !== 'mite');
    assert.ok(kinds.length >= 4, `round ${wave}: ${kinds.length}`);
  }
});

test('a deep round holds one late group back and drops it mid-round with its line; an earlier one holds none', () => {
  assert.equal(room(SWARM_BROOD_RESERVE_FROM_WAVE - 1).waves.owed().reserveBudget, 0);
  const r = room(29);
  const held = r.waves.owed().reserveBudget;
  assert.ok(held > 0);
  const drops = () => r.events.filter((e) => e.name === 'swarm:broodReserve');
  drain(r, 1);
  r.step(SWARM_BROOD_RESERVE_DELAY_S - 5);
  assert.equal(drops().length, 0, 'not early');
  r.step(10);
  assert.equal(drops().reduce((n, e) => n + e.p.count, 0), held);
  assert.equal(r.waves.owed().reserveBudget, 0);
  const told = r.events.find((e) => e.name === 'swarm:broodTelegraph' && e.p.familyId === drops()[0].p.familyId);
  assert.ok(told?.p.line);
});

// Past round 30 a forty-body room keeps at most one mite, so no mark fields today; only the gate is checkable here.
test('no strain mark before its round, none in a champion round', () => {
  const marked = (wave) => { const r = room(wave); drain(r); return r.born.filter((b) => b.kind.startsWith('mite:')).length; };
  for (const wave of [24, 61, SWARM_BROOD_STRAIN_FROM_WAVE - 1, 90]) assert.equal(marked(wave), 0, `round ${wave}`);
});

test('arrivals with nowhere to land stay owed and come when the floor clears', () => {
  const r = room(1);
  const wall = stone(r, 0, 0, 2000, 1e6);
  const planned = total(r.waves.owed());
  for (let i = 0; i < 5; i++) { r.waves.spawnWave(r.state); r.step(); }
  assert.equal(r.born.length, 0);
  assert.equal(total(r.waves.owed()), planned);
  wall.alive = false;
  r.state.entities.delete(wall.id);
  r.state.entityList.splice(r.state.entityList.indexOf(wall), 1);
  drain(r, 20);
  assert.equal(r.born.length, planned);
});

test('nothing arrives until the room opens the round', () => {
  const r = room(1);
  for (let i = 0; i < 10; i++) r.step();
  assert.equal(r.born.length, 0);
});

test('each debut stands alone beside what beats it', () => {
  const first = (family, set) => {
    const debut = SWARM_BROOD_DEBUTS.find((d) => d.familyId === family);
    const r = room(debut.round);
    const rock = set?.(r);
    r.waves.spawnWave(r.state);
    const found = r.born.filter((b) => b.kind === family);
    assert.equal(found.length, 1, `${family} alone`);
    return { at: found[0], rock };
  };
  const near = (a, rock) => Math.hypot(a.x - rock.pos.x, a.z - rock.pos.z);
  const spit = first('spitter', (r) => stone(r, 70, 0, 6, 40));
  assert.ok(near(spit.at, spit.rock) <= 90);
  const leech = first('leecher', (r) => stone(r, 90, 0, 12, 600));
  assert.ok(leech.at.x * leech.rock.pos.x + leech.at.z * leech.rock.pos.z < 0, 'the wall is behind the pilot');
  const glass = first('glassback', (r) => stone(r, 75, 0, 7, 180));
  assert.ok(near(glass.at, glass.rock) <= 95);
  const bag = first('bellows');
  assert.ok(Math.hypot(bag.at.x, bag.at.z) >= 72);
});

test('the catalogue is whole: unique ids, and every warning a family gives has a line', () => {
  assert.equal(new Set(BROOD_FAMILIES.map((f) => f.id)).size, BROOD_FAMILIES.length);
  assert.ok(family('mite'));
  for (const f of BROOD_FAMILIES) if (f.telegraph) assert.ok(f.telegraph.bark && f.telegraph.line, f.id);
});
