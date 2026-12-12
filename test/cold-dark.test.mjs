import assert from 'node:assert/strict';
import test from 'node:test';
import { readCryoWake } from '../src/systems/cryoWeatherRead.js';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { PRODUCTION_FEATURES } from '../src/runtime/runtimeProfiles.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { CRYO_ARENA_ID, cryoZoneAt } from '../src/systems/cryoDriftArena.js';
import { cloakHidesEntityFrom } from '../src/systems/cloak.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';

test('insulated to cold crossing west of a translated observer reads west', () => {
  const result = readCryoWake('insulated', 'cold', { x: 100, z: 50 }, { x: 80, z: 50 });
  assert.match(result, /west/i);
});

test('cold to insulated crossing north-east reads north-east, other cases read null', () => {
  const observerPos = { x: -40, z: 20 };
  const crossingPos = { x: -25, z: 5 };
  assert.match(readCryoWake('cold', 'insulated', observerPos, crossingPos), /north[- ]?east/i);
  assert.equal(readCryoWake('insulated', 'ambient', observerPos, crossingPos), null);
  assert.equal(readCryoWake('ambient', 'cold', observerPos, crossingPos), null);
  assert.equal(readCryoWake(null, 'cold', observerPos, crossingPos), null);
  assert.equal(readCryoWake('insulated', 'cold', observerPos, { ...observerPos }), null);
});

test('Lights Out routes real wave ghosts across the wreck, calls a bearing once and never burns cloak', t => {
  const sim = createSimulation({ seed: 4242, runtimeConfig: { features: PRODUCTION_FEATURES },
    systems: [spawnBudget, survivalArena, survivalWave, swarmCourseTwists] });
  const { state, bus, registry } = sim;
  const arena = registry.get('survivalArena');
  const wave = registry.get('survivalWave');
  const twists = registry.get('swarmCourseTwists');
  const kernel = getCombatKernel(registry.ctx);
  t.after(() => { twists.destroy(); wave.destroy(); arena.destroy(); kernel.dispose(); sim.dispose(); });
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 1, pos: { x: -820, z: 520 }, isPlayer: true,
    radius: 10, mass: 60, hull: 200, hullMax: 200, data: {} });
  state.playerId = pilot.id;
  const options = { seed: 4242, wave: 13, arenaId: CRYO_ARENA_ID, ruleset: SWARM_RULESET };
  state.run = Object.assign(createRunState({ ...options, kind: 'survival' }), options, { phase: 'active' });
  const calls = [];
  const ghosts = [];
  bus.on('swarm:announce', p => { if (p.text.includes('wake')) calls.push(p); });
  bus.on('entity:spawned', ({ entity }) => {
    if (entity.data?.lootTableId === 'quiet_ghost') ghosts.push(entity);
  });
  bus.emit('run:wavePlanned', { wave: 13, plan: planWave(options) });
  bus.emit('run:waveStarted', { wave: 13, tick: 0 });
  const room = arena.cryoRoomForWave(13);
  assert.ok(room);
  for (let i = 0; i < 480 && ghosts.length < 2; i++) {
    state.tick++;
    state.simTime = state.tick / 60;
    wave.update(1 / 60, state);
    twists.update(1 / 60);
  }
  assert.ok(ghosts.length >= 2);
  const [scout, unexposed] = ghosts;
  const anchor = scout.data.ai.activity.anchor;
  assert.equal(scout.data.ai.activity.reason, 'cryo_wreck_pass');
  assert.equal(scout.data.ai.roe, 'hold_fire');
  assert.notEqual(cryoZoneAt(room, scout.pos), cryoZoneAt(room, anchor));
  pilot.pos.x = room.at.x + 1600;
  pilot.pos.z = room.at.z - 1200;
  unexposed.pos.z += 0.1;
  twists.update(1 / 60);
  assert.equal(calls.length, 0);
  assert.equal(cloakHidesEntityFrom(state, pilot, scout), true);
  assert.ok(readCryoWake(cryoZoneAt(room, scout.pos), cryoZoneAt(room, anchor), pilot.pos, anchor));
  scout.pos.x = anchor.x;
  scout.pos.z = anchor.z;
  arena.update(1 / 60, state);
  twists.update(1 / 60);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].entityId, undefined);
  assert.equal(calls[0].position, undefined);
  assert.equal(scout.data.ai.activity.kind, 'attack_run');
  assert.equal(cloakHidesEntityFrom(state, pilot, scout), true);
  assert.equal(cloakHidesEntityFrom(state, pilot, unexposed), true);
  state.tick += 60;
  twists.update(1 / 60);
  assert.equal(calls.length, 1);
  bus.emit('run:waveCleared', { wave: 13 });
  assert.notEqual(unexposed.data.ai.activity.reason, 'cryo_wreck_pass');
  assert.equal(cloakHidesEntityFrom(state, pilot, unexposed), false);
  assert.equal(cloakHidesEntityFrom(state, pilot, scout), false);
});
