import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun, SURVIVAL_ARENA_INTRO_TICKS, SURVIVAL_WAVE_INTRO_TICKS } from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { SWARM_RULESET, resetSwarmPressureState, bindSwarmPressureContext } from '../src/data/swarmMode.js';

const plan = wave => planWave({ seed: 4242, arenaId: 'helios_core', wave, ruleset: SWARM_RULESET });
test('the live planner schedules the four gate streams deterministically', () => {
  for (let wave = 1; wave <= 25; wave++) {
    const a = plan(wave), b = plan(wave);
    const entries = a.schedule.filter(e => e.chaffSurge);
    assert.deepEqual(entries, b.schedule.filter(e => e.chaffSurge));
    if (![8, 14, 18, 24].includes(wave)) { assert.equal(entries.length, 0); continue; }
    assert.equal(entries.length, 18);
    // The last twenty seconds of the round: round 24's sale runs the ninety its banner promises.
    assert.equal(a.swarm.durationTicks, wave === 24 ? 5400 : 3600);
    assert.deepEqual(entries.map(e => e.atTick), Array.from({length: 18}, (_, i) => a.swarm.durationTicks - 1200 + i * 30));
    assert.ok(entries.every(e => e.enemyId === 'wasp_swarmer' && e.role === 'mass' && e.gateGroup === a.packages[0].gateGroup));
    assert.equal(a.completionRules.kind, 'duration');
  }
});

function run(capFull) {
  resetSwarmPressureState(); bindSwarmPressureContext(null);
  const state = createGameState(4242), bus = createBus(), budget = makeBudgetApi(state);
  const receipts = [];
  const helpers = { spawnBudget: budget, spawnEntity(spec) {
    const entity = { ...spec, id: state.nextEntityId++, alive: true, pos: { ...spec.pos } };
    state.entities.set(entity.id, entity); state.entityList.push(entity); return entity;
  } };
  const player = { id: state.nextEntityId++, alive: true, pos: { x: 0, z: 0 }, type: 'ship' };
  state.entities.set(player.id, player); state.entityList.push(player); state.playerId = player.id;
  bus.on('run:waveMaterialized', p => { if (p.chaffSurge) receipts.push([p.tick, p.admitted, p.gateGroup]); });
  const ctx = { state, bus, helpers };
  runSession.init(ctx); survivalWave.init(ctx); survivalRun.init(ctx);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: 4242, arenaId: 'helios_core', startWave: 8 });
  bus.emit('run:loadoutReady', {});
  const tick = () => { state.simTime += 1 / 60; survivalWave.update(1 / 60); survivalRun.update(1 / 60); };
  for (let i = 0; i < 1 + SURVIVAL_ARENA_INTRO_TICKS + SURVIVAL_WAVE_INTRO_TICKS; i++) tick();
  for (let i = 0; i < 2399; i++) tick();
  if (capFull) {
    budget.setMax(38);
    budget.request(Math.max(0, 30 - budget.current()), 'survival-wave:test-fill');
    assert.equal(budget.current(), 30);
  }
  for (let i = 0; i < 560; i++) {
    tick();
    if (!capFull) for (const entity of state.entities.values()) {
      if (entity.id === player.id || entity.alive === false) continue;
      entity.alive = false; state.entities.delete(entity.id);
      bus.emit('entity:destroyed', { id: entity.id, entity }); budget.releaseEntity(entity.id);
    }
  }
  survivalWave.destroy(); survivalRun.destroy(); runSession.destroy();
  return receipts;
}

test('the wave owner sends the stream through the gate and refuses it at the live hull ceiling', () => {
  const first = run(false);
  assert.deepEqual(first, run(false));
  assert.equal(first.length, 18);
  assert.ok(first.every(([tick, admitted], i) => tick === 2400 + 30 * i && admitted === 1), JSON.stringify(first));
  assert.deepEqual(run(true), []);
});

