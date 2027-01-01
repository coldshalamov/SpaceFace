// The late reserve's 45 s clock must start when a wave body first lands, not when a
// deployment merely attempts: a fully blocked first spawnWave defers the whole plan,
// and the reserve may only count from the deferred success that lands a body.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createBroodWaves } from '../src/systems/swarmBroodWaves.js';
import { SWARM_BROOD_RESERVE_DELAY_S } from '../src/data/swarmBroodLate.js';
import * as L from '../src/core/battle/battleLayout.js';

function room(wave, { arenaId = 'crucible_probe', seed = 7 } = {}) {
  const state = createGameState(seed);
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }),
    { wave, phase: 'active', arenaId, arenaMutators: [] });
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

// A ring of stones over the whole arrival annulus around the pilot: every candidate
// findSwarmArrival walks (gate bearing, nine radii, nine bearings) lands inside one.
function blockRing(r) {
  const rocks = [];
  for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8;
    const rock = { id: r.state.nextEntityId++, type: 'asteroid', alive: true, collides: true,
      pos: { x: Math.cos(a) * 300, z: Math.sin(a) * 300 }, vel: { x: 0, z: 0 }, radius: 150, mass: 4000,
      physicsBody: { schemaVersion: 1, dynamic: true, radius: 150, mass: 4000, material: 'rock' },
      data: { swarmArenaDebris: true } };
    r.state.entities.set(rock.id, rock);
    r.state.entityList.push(rock);
    rocks.push(rock);
  }
  return rocks;
}

function clearRing(r, rocks) {
  for (const rock of rocks) rock.alive = false;
  r.state.entityList = r.state.entityList.filter((e) => !rocks.includes(e));
  for (const rock of rocks) r.state.entities.delete(rock.id);
}

const reserveEvents = (r) => r.events.filter((e) => e.name === 'swarm:broodReserve');

test('a fully blocked first deployment does not start the reserve clock; the deferred landing does', () => {
  const r = room(29);
  const held = r.waves.owed().reserveBudget, fam = r.waves.owed().reserveFamily;
  assert.ok(held > 0 && fam, 'wave 29 holds a late reserve');
  r.state.simTime = 100;
  const rocks = blockRing(r);
  assert.equal(r.waves.spawnWave(r.state), 0, 'every arrival blocked, nothing lands');
  assert.equal(r.born.length, 0);
  assert.ok(r.waves.owed().pending?.length > 0, 'the whole plan defers, still owed');
  // Let more than the reserve delay pass while blocked, stepping so the deferred
  // plan retries on its cadence: still no body, and no reserve can count from the failure.
  for (let i = 0; i < SWARM_BROOD_RESERVE_DELAY_S + 10; i++) r.step(1);
  assert.equal(r.born.length, 0);
  assert.equal(r.waves.owed().reserveBudget, held);
  assert.equal(reserveEvents(r).length, 0);
  // Unblock: the first deferred body lands at t=170, and only there does the clock start.
  clearRing(r, rocks);
  r.state.simTime = 170;
  assert.ok(r.waves.spawnWave(r.state) > 0, 'the deferred deployment lands a body');
  r.step(SWARM_BROOD_RESERVE_DELAY_S - 1); // t=214: one second before landing + 45
  assert.equal(r.waves.owed().reserveBudget, held, 'reserve not yet due at landing + 44');
  assert.equal(reserveEvents(r).length, 0);
  r.step(2); // t=216: past landing + 45
  assert.equal(r.waves.owed().reserveBudget, 0, 'the whole held group drops');
  assert.equal(reserveEvents(r).length, 1);
  assert.equal(reserveEvents(r)[0].p.familyId, fam);
  assert.equal(reserveEvents(r)[0].p.count, held);
});

test('a landed first pack starts the reserve clock at that landing, with the owed shape unchanged', () => {
  const r = room(29);
  const held = r.waves.owed().reserveBudget, fam = r.waves.owed().reserveFamily;
  assert.ok(held > 0 && fam);
  assert.deepEqual(Object.keys(r.waves.owed()).sort(),
    ['hiveMode', 'immediateQuota', 'machineReserve', 'motherReserve', 'pending', 'reserveBudget',
      'reserveFamily', 'sacBudget', 'spawnRequested', 'splitterReserve', 'tendrilMode', 'wave']);
  r.state.simTime = 100;
  assert.ok(r.waves.spawnWave(r.state) > 0, 'the opening pack lands');
  r.step(SWARM_BROOD_RESERVE_DELAY_S - 1); // t=144
  assert.equal(r.waves.owed().reserveBudget, held, 'reserve not due before landing + 45');
  assert.equal(reserveEvents(r).length, 0);
  r.step(2); // t=146
  assert.equal(r.waves.owed().reserveBudget, 0);
  assert.equal(reserveEvents(r).length, 1);
  assert.equal(reserveEvents(r)[0].p.familyId, fam);
  assert.equal(reserveEvents(r)[0].p.count, held);
});
