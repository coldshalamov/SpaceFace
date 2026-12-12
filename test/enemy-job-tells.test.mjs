import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { ENEMY_JOBS, ENEMY_JOB_TELL, enemyTellJobFor } from '../src/data/enemyJobs.js';
import { SWARM_ROSTER, swarmCastDebutWaveFor, swarmEligibleEnemyIds, swarmRosterFor } from '../src/data/swarmMode.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { presentationOrchestrator } from '../src/systems/presentationOrchestrator.js';
import { presentationAdapters } from '../src/systems/presentationAdapters.js';
import { resolveAudioCueRecipeId } from '../src/audio/audioSystem.js';

test('the planner, unlocks and warm reserve agree on every first sighting, including the Corsair Wing', () => {
  const first = new Map();
  for (let wave = 1; wave <= 30; wave++) {
    const plan = planWave({ seed: 4242, wave, ruleset: 'swarm', arenaId: 'helios_core' });
    for (const row of [...plan.schedule, ...plan.swarm.roster]) {
      if (!first.has(row.enemyId)) first.set(row.enemyId, wave);
    }
    const legal = new Set(swarmRosterFor(wave).map(row => row.enemyId));
    const warm = swarmEligibleEnemyIds(wave);
    for (const { enemyId } of SWARM_ROSTER) {
      assert.equal(legal.has(enemyId), first.has(enemyId), `${enemyId} at round ${wave}`);
      assert.equal(warm.has(enemyId), first.has(enemyId), `warm ${enemyId} at round ${wave}`);
    }
  }
  assert.equal(first.get('corsair_raider'), 10);
  for (const row of SWARM_ROSTER) {
    assert.equal(row.fromWave, first.get(row.enemyId));
    assert.equal(swarmCastDebutWaveFor(row.enemyId, row.fromWave - 1 || 1), row.fromWave === 1 ? 1 : null);
  }
});

const cast = [
  ['wasp_swarmer', 'pack_pursuit'], ['detonator_dart', 'detonator_run'],
  ['lancer_sniper', 'ranged_disengager'], ['bruiser_brawler', 'brawler_commit'],
  ['corsair_raider', 'interceptor_flyby'], ['mine_layer_jackal', 'mine_layer_wake'],
  ['tether_control_raider', 'tether_control_raider'], ['nest_carrier', 'capital_broadside'],
];

test('eight jobs make distinct hull patterns and setup sounds through the live telegraph adapters', () => {
  for (const row of Object.values(ENEMY_JOBS)) if (row.job) assert.ok(ENEMY_JOB_TELL[row.job]);
  const bus = createBus();
  const player = { id: 1, alive: true, pos: { x: 260, z: 0 } };
  const state = { tick: 1, simTime: 0, playerId: player.id, mode: 'flight',
    entities: new Map([[1, player]]), run: { kind: 'survival', phase: 'active' } };
  const ctx = { state, bus };
  Object.create(presentationOrchestrator).init(ctx);
  Object.create(presentationAdapters).init(ctx);
  const voices = [], lights = [], shapes = new Set();
  bus.on('audio:cue', cue => {
    if (cue.cueId === 'combat.doctrine.setup') voices.push(cue);
  });
  const fx = Object.assign(Object.create(PowerFx.prototype), {
    time: 0, host: {}, local: {}, reduced: {}, _spark(...args) { lights.push(args); }, _lane() {},
  });
  bus.on('ai:telegraph', p => fx.telegraph(p, state));
  for (const [i, [enemyId, doctrineId]] of cast.entries()) {
    const hull = { id: i + 2, rot: 0, radius: 12, alive: true, pos: { x: 0, z: 0 },
      data: { runCohort: 'survival', lootTableId: enemyId } };
    const job = enemyTellJobFor(hull.data);
    state.entities.set(hull.id, hull);
    state.tick += 120;
    fx.time = state.simTime = state.tick / 60;
    bus.emit('ai:telegraph', { entityId: hull.id, targetId: player.id, tick: state.tick,
      doctrineId, phase: 'windup', kind: ENEMY_JOBS[enemyId].tell || 'engine_flare', durationTicks: 60 });
    bus.flush();
    assert.equal(voices.length, i + 1, enemyId);
    assert.equal(resolveAudioCueRecipeId(voices[i].id), ENEMY_JOB_TELL[job].voice);
    lights.length = 0;
    fx.time += 0.18;
    fx._sustainTells(state);
    assert.ok(lights.length >= 1 && lights.length <= 2, job);
    for (const row of lights) assert.ok(row[12] > row[13] && row[13] > row[14], 'warm lights');
    shapes.add(JSON.stringify(lights.map(row => [row[0], row[2], row[3], row[5]])));
  }
  assert.equal(shapes.size, 8);
  assert.equal(new Set(voices.map(voice => [voice.id, voice.rate].join('/'))).size, 8);
});
