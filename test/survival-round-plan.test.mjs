import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { planOrdinarySwarmRound, planSurvivalRound } from '../src/runtime/survivalRoundPlan.js';
import { createCircuitState } from '../src/systems/survivalCircuit.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { swarmForecastForRun } from '../src/ui/screens/crucibleDraft.js';

function ordinaryRun(wave) {
  return {
    kind: 'survival', ruleset: 'swarm', phase: 'draft', wave,
    arenaId: 'helios_core', seed: 73311, arenaMutators: [], modifiers: [],
    telemetry: { swarmStake: 'ironbound', threats: ['thick_pack'] },
  };
}

function commitRound(run, { teachOpening, playerOrigin } = {}) {
  const bus = createBus();
  let receipt;
  bus.on('run:wavePlanned', (value) => { receipt = value; });
  const host = Object.assign(Object.create(survivalRun), {
    bus, state: { playerId: 1, entities: new Map([[1, { alive: true, pos: playerOrigin }]]) },
    _openingLesson: teachOpening, _runTick: 10, _systemEventIds: new Set(),
  });
  host._planCurrentWaveIntro(run);
  return receipt;
}

test('read-only reserve and Armory forecast use the committed ordinary round inputs', () => {
  const run = ordinaryRun(11);
  const before = planOrdinarySwarmRound(run, 12);
  run.modifiers = [{ verb: 'Seek' }];
  const snapshot = structuredClone(run);
  const warm = planOrdinarySwarmRound(run, 12);
  assert.notDeepEqual(warm.swarm.roster, before.swarm.roster);
  assert.deepEqual(run, snapshot);
  const forecast = swarmForecastForRun(run, 12);
  assert.equal(forecast.killTarget, warm.swarm.killTarget);
  assert.equal(forecast.concurrent, warm.swarm.concurrent);
  const receipt = commitRound(run);
  assert.equal(receipt.wave, 12);
  assert.deepEqual(receipt.plan, warm);
  assert.equal(run.act, 0);
});

test('the authority still owns the opening lesson and live-position Circuit plans', () => {
  const opening = ordinaryRun(0);
  const forecast = planOrdinarySwarmRound(opening, 1);
  assert.equal(forecast.openingLesson, undefined);
  assert.ok(commitRound(opening, { teachOpening: true }).plan.openingLesson);

  const run = ordinaryRun(6);
  run.telemetry.circuit = createCircuitState(run.arenaId);
  assert.equal(planOrdinarySwarmRound(run, 7), null);
  assert.equal(swarmForecastForRun(run, 7), null);
  const playerOrigin = { x: 2430, z: -600 };
  const originPlan = planSurvivalRound(run, 7, { playerOrigin: { x: 0, z: 0 } }).plan;
  const live = commitRound(run, { playerOrigin, teachOpening: true }).plan;
  assert.equal(live.objective.kind, 'hold');
  assert.equal(live.swarm.circuit.zone.x - originPlan.swarm.circuit.zone.x, playerOrigin.x);
  assert.equal(live.swarm.circuit.zone.z - originPlan.swarm.circuit.zone.z, playerOrigin.z);
});
