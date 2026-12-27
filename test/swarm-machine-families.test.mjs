// The Machine faction (SWARM_EXPANSION §B2): the swarm's second roster — seven light metal
// bodies folded out of the same mite share, each one flag and one mechanism, all of it
// under the same population, kill-law and telegraph contracts the Brood keeps.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { mulberry32 } from '../src/core/rng.js';
import {
  SWARM_BROOD_MAX,
  SWARM_BROOD_MIN,
  swarmBroodIssues,
  swarmBroodNewcomerFor,
  swarmBroodPlan,
  swarmBroodPopulation,
} from '../src/data/swarmBrood.js';
import { foldBroodLatePlan, swarmBroodLateIssues } from '../src/data/swarmBroodLate.js';
import {
  SWARM_MACHINE_FAMILIES,
  foldMachinePlan,
  swarmMachineFamily,
  swarmMachineIssues,
  swarmMachineReserveCount,
} from '../src/data/swarmMachine.js';

const DT = 1 / 60;
const SEED = 4242;

function boot({ wave = 64, seed = SEED, phase = 'active' } = {}) {
  const state = createGameState(seed);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const player = {
    id: state.nextEntityId++, alive: true, type: 'ship', pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, radius: 6, mass: 400, hull: 200, hullMax: 200,
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.entityIndex = {
    __spacefaceEntityIndexV1: true, ready: true,
    shipLike: [player], asteroids: [], payloads: [],
  };
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed });
  state.run.phase = phase;
  state.run.wave = wave;
  state.mode = 'flight';
  state.player = state.player || { tether: null };
  return { state, bus, emitted, player };
}

function stepSeconds(engine, state, seconds) {
  const ticks = Math.max(1, Math.round(seconds / DT));
  for (let i = 0; i < ticks; i++) {
    state.simTime += DT;
    state.tick += 1;
    engine.step(state);
  }
}

function spawn(h, engine, wave) {
  engine.prepareWave(h.state.run, wave);
  h.state.run.wave = wave;
  engine.spawnWave(h.state);
}

function familyIndex(engine, id) {
  return engine.census().body.liveFamilyId.indexOf(id);
}

function slotsOf(engine, id) {
  const idx = familyIndex(engine, id);
  const out = [];
  for (let i = 0; i < SWARM_BROOD_MAX; i++) {
    if (engine.census().body.alive[i] && engine.census().body.family[i] === idx) out.push(i);
  }
  return out;
}

function addRemain(h, x, z, vx = 0, vz = 0) {
  const remain = {
    id: h.state.nextEntityId++, alive: true, type: 'payload',
    pos: { x, z }, vel: { x: vx, z: vz }, radius: 3, mass: 12,
    data: { broodRemain: { kind: 'husk_shards', mass: 12, radius: 3 } },
  };
  h.state.entities.set(remain.id, remain);
  h.state.entityList.push(remain);
  h.state.entityIndex.payloads.push(remain);
  return remain;
}

function addRock(h, x, z, r = 14) {
  const rock = {
    id: h.state.nextEntityId++, alive: true, type: 'asteroid',
    pos: { x, z }, vel: { x: 0, z: 0 }, radius: r, mass: 500, collides: true,
  };
  h.state.entities.set(rock.id, rock);
  h.state.entityList.push(rock);
  h.state.entityIndex.asteroids.push(rock);
  return rock;
}

test('the machine table is honest and its clock is lawful', () => {
  // C01-03: every machine debut sits on a real deep-course non-champion row — the table's
  // own validator has nothing to flag.
  assert.deepEqual(swarmMachineIssues(), []);
  // The brood catalogs are untouched — the Machine folds beside them, never into them.
  assert.deepEqual(swarmBroodIssues(), []);
  // The late brood table's own check is clean the same way.
  assert.deepEqual(swarmBroodLateIssues(), []);
  // Seven units, one mechanism flag each.
  assert.equal(SWARM_MACHINE_FAMILIES.length, 7);
  const flags = SWARM_MACHINE_FAMILIES.map((f) => f.id);
  assert.deepEqual(flags, [
    'formation_drone', 'sawblade', 'repair_drone', 'magnet_sentry',
    'shield_linker', 'assembler', 'beam_turret',
  ]);
});

test('the fold spends mites only, keeps the plan total, and gates debuts', () => {
  for (let wave = 1; wave <= 90; wave++) {
    const rng = () => 0.5;
    const base = swarmBroodPlan(wave, rng);
    const folded = foldMachinePlan(foldBroodLatePlan(base, wave), wave);
    const total = folded.reduce((s, p) => s + p.count, 0);
    assert.equal(total, swarmBroodPopulation(wave), `wave ${wave} population moved`);
    for (const part of folded) {
      const fam = swarmMachineFamily(part.id);
      if (fam) assert.ok(wave >= fam.fromWave, `wave ${wave} fields ${part.id} early`);
    }
    // Below the Machine's first debut the fold is a no-op.
    if (wave < 26) {
      assert.ok(!folded.some((p) => swarmMachineFamily(p.id)), `wave ${wave} fields no machine`);
    }
  }
  // A debut wave fields its new silhouette.
  const w26 = foldMachinePlan(foldBroodLatePlan(swarmBroodPlan(26, () => 0.5), 26), 26);
  assert.ok(w26.some((p) => p.id === 'formation_drone' && p.count > 0));
  const w64 = foldMachinePlan(foldBroodLatePlan(swarmBroodPlan(64, () => 0.5), 64), 64);
  for (const id of ['formation_drone', 'sawblade', 'repair_drone', 'magnet_sentry', 'shield_linker', 'assembler', 'beam_turret']) {
    assert.ok(w64.some((p) => p.id === id && p.count > 0), `wave 64 fields ${id}`);
  }
  // The rebuild reserve is funded per builder's authored budget.
  const plan45 = foldMachinePlan(foldBroodLatePlan(swarmBroodPlan(45, () => 0.5), 45), 45);
  const repairs = plan45.find((p) => p.id === 'repair_drone');
  assert.equal(swarmMachineReserveCount(plan45), repairs.count * 5);
});

test('machine debuts earn the same slam card as brood silhouettes', () => {
  assert.equal(swarmBroodNewcomerFor(26)?.id, 'formation_drone');
  assert.equal(swarmBroodNewcomerFor(32)?.id, 'sawblade');
  assert.equal(swarmBroodNewcomerFor(64)?.id, 'beam_turret');
  assert.equal(swarmBroodNewcomerFor(27), null);
});

function emitted(h) {
  return h.emitted.map((e) => e.event);
}
