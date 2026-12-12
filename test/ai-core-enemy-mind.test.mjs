import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { WOUNDED_FALLBACK_TICKS } from '../src/ai/core/brain.js';

function encounter(count) {
  const sim = createSimulation({ seed: 47, systems: [createTacticalAISystem(), aiPorts] });
  const { state } = sim;
  state.mode = 'flight';
  state.run = { kind: 'survival', ruleset: 'swarm', wave: 4, phase: 'active' };
  state.tick = 120;
  state.simTime = 2;
  const player = sim.spawn({ type: 'ship', team: 0, isPlayer: true, radius: 12, hull: 100, hullMax: 100,
    pos: { x: 0, z: 0 } });
  state.playerId = player.id;
  const wing = Array.from({ length: count }, (_, i) => {
    const spec = makeEnemySpawnSpec('wasp_swarmer', 2, { x: 490, z: i * 60 }, {
      motive: 'arena_contract', engagementTrigger: 'authorized_hostile_spawn', zoneId: 'foundry',
    });
    spec.rot = Math.PI;
    spec.data.runCohort = 'survival';
    Object.assign(spec.data.ai, { wingId: 'left', huntPlayer: true, forcePlayerTarget: true,
      roe: 'weapons_free', activity: { kind: 'attack_run', startedTick: 0 } });
    return sim.spawn(spec);
  });
  return { sim, state, wing, row: actor => sim.helpers.aiCore.records.get(actor.id) };
}

test('twenty pack pilots get distinct reproducible traits without advancing world randomness', () => {
  const run = count => {
    const { sim, state, wing, row } = encounter(count);
    try {
      sim.runTicks(25);
      return { draw: state.rng(), traits: wing.map(e => row(e).mind.traits) };
    } finally { sim.dispose(); }
  };
  const first = run(20);
  assert.equal(first.draw, run(0).draw);
  assert.notDeepEqual(first.traits[0], first.traits[1]);
  assert.deepEqual(run(20), first);
});

test('critical damage breaks a pilot once and its own flight covers the withdrawal after radio delay', () => {
  const { sim, wing, row } = encounter(5);
  const [hurt, ...rest] = wing;
  const phases = [];
  sim.bus.on('ai:doctrinePhase', p => { if (p.entityId === hurt.id) phases.push(p.phase); });
  try {
    rest.at(-1).data.ai.wingId = 'right';
    sim.runTicks(14);
    const before = row(hurt).mind.fear;
    hurt.hull = hurt.hullMax * 0.1;
    sim.runTicks(1);
    assert.equal(phases.at(-1), 'wounded_fallback');
    assert.ok(!hurt.data.intent?.fire);
    assert.ok(!rest.some(e => row(e).mind.order?.chargeId === hurt.id));
    sim.runTicks(40);
    assert.ok(row(hurt).mind.fear > before);
    assert.equal(row(hurt).mind.order.verb, 'withdraw');
    assert.ok(Math.cos(row(hurt).req.targetHeading) > 0, 'peels away from the pilot');
    assert.ok(rest.some(e => row(e).mind.order.verb === 'cover' && row(e).mind.order.chargeId === hurt.id));
    assert.equal(row(rest.at(-1)).mind.obs.friends.length, 0, 'other flights cannot hear the call');
    sim.runTicks(WOUNDED_FALLBACK_TICKS);
    assert.equal(phases.filter(p => p === 'wounded_fallback').length, 1);
    assert.equal(row(hurt).mind.order.reason, 'fallback_complete');
    assert.ok(Math.cos(row(hurt).req.targetHeading) < 0, 'returns to the fight even while hurt');
  } finally { sim.dispose(); }
});

test('the live hunt order brings a retreating last survivor back to the player immediately', () => {
  const { sim, state, wing: [last], row } = encounter(1);
  try {
    last.hull = last.hullMax * 0.1;
    sim.runTicks(6);
    assert.ok(Math.cos(row(last).req.targetHeading) > 0);
    last.pos.x = 1700;
    const owner = Object.assign(Object.create(survivalWave), {
      state, bus: sim.bus, _wave: 4, _swarm: { killTarget: 2 }, _bossIds: new Set(),
      _cohort: new Map([[last.id, { role: 'member', entity: last }]]), _huntQuietTicks: 0,
    });
    for (let i = 0; i <= 360; i++) {
      owner._cursor = state.tick + i;
      owner._commitHunt();
    }
    sim.runTicks(1);
    assert.equal(last.data.ai.swarmHunt, true);
    assert.equal(row(last).req.reason, 'pack_hunt', 'the hunt takes the helm on its first tick');
    sim.runTicks(3); // the existing motor smooths a reversal
    assert.ok(Math.cos(row(last).req.targetHeading) < 0);
  } finally { sim.dispose(); }
});
