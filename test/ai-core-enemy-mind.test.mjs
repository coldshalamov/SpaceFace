import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { WOUNDED_FALLBACK_TICKS } from '../src/ai/core/brain.js';
import { createEnemyMindState, EnemyMindRuntime } from '../src/ai/enemyMind/runtime.js';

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

test('buffered squad reports keep first and newest packet per sender across restore without early delivery', () => {
  const signalInterval = 0.05;
  const radioLatency = 0.3;
  const tuning = { signalInterval, radioLatency, radioTTL: 1.4 };
  const pilots = ['p1', 'p2'];
  const roster = [{ id: 'sq', members: pilots.map(id => ({ id, alive: true, combatDoctrineId: 'raider' })) }];
  const directive = {
    objective: { kind: 'engage', targetId: 't1', targetObserved: true },
    formation: { slot: { x: 0, z: 0 }, velocity: { x: 0, z: 0 }, bound: 140 },
  };
  const perception = (tick, id, i) => ({
    tick,
    self: { id, team: 'reach', pos: { x: i * 60, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12,
      hullFraction: 1, energyFraction: 1, heatFraction: 0, disabled: false, tumbling: false, tethered: false },
    contacts: [{ id: 't1', kind: 'ship', hostile: true, team: 'concord', alive: true, valid: true,
      visible: true, ageTicks: 0, confidence: 1, pos: { x: 300, z: 0 }, vel: { x: 0, z: 0 }, targetId: id }],
    events: [],
  });
  const makeRng = (state) => ({
    state,
    next: () => { state.s = (state.s * 1664525 + 1013904223) >>> 0; return state.s / 4294967296; },
  });
  const step = (runtime, memory, rand, tick) => runtime.step({
    memory, rng: rand.next, simTime: tick / 60, tick, roster,
    perceptionsByEntity: new Map(pilots.map((id, i) => [id, perception(tick, id, i)])),
    directivesByEntity: new Map(pilots.map(id => [id, directive])),
  });
  const runtime = new EnemyMindRuntime({ profile: 'crew', tuning });
  const memory = createEnemyMindState();
  const rng = makeRng({ s: 4242 });
  for (let tick = 1; tick <= 12; tick++) {
    step(runtime, memory, rng, tick);
    assert.equal(memory.signals.length, 0, `no early delivery at tick ${tick}`);
  }
  assert.deepEqual(memory.pending.map(s => s.id), ['p1', 'p2', 'p1', 'p2'],
    'first packets then newest packets preserve stable sender order');
  const firstAt = memory.pending[0].sentAt;
  const newestAt = memory.pending[2].sentAt;
  assert.equal(firstAt, memory.pending[1].sentAt);
  assert.equal(newestAt, memory.pending[3].sentAt);
  assert.ok(newestAt - firstAt >= 2 * signalInterval, 'at least three postings buffered before delivery');
  for (const id of pilots) {
    assert.deepEqual(memory.pending.filter(s => s.id === id).map(s => s.sentAt), [firstAt, newestAt],
      `${id} keeps only the first and newest in-flight packet`);
  }
  const restored = JSON.parse(JSON.stringify(memory));
  const restoredRng = makeRng({ ...rng.state });
  const restoredRuntime = new EnemyMindRuntime({ profile: 'crew', tuning });
  const trace = (rt, mem, rand) => {
    const seen = [];
    for (let tick = 13; tick <= 40; tick++) {
      step(rt, mem, rand, tick);
      const now = tick / 60;
      assert.ok(mem.signals.every(s => s.deliverAt <= now + 1e-9), `no early delivery at tick ${tick}`);
      seen.push({ pending: mem.pending.map(s => [s.id, s.sentAt]), signals: mem.signals.map(s => [s.id, s.sentAt]) });
      if (tick === 18) assert.equal(mem.signals.length, 0, 'first packet still in flight before latency elapses');
      if (tick === 19) {
        assert.deepEqual(mem.signals.map(s => [s.id, s.sentAt]), [['p1', firstAt], ['p2', firstAt]],
          'first packets deliver together in sender order');
      }
    }
    return seen;
  };
  const liveTrace = trace(runtime, memory, rng);
  const restoredTrace = trace(restoredRuntime, restored, restoredRng);
  assert.deepEqual(restoredTrace, liveTrace, 'restored continuation matches uninterrupted run');
  assert.deepEqual(restoredRuntime.inspect(restored), runtime.inspect(memory), 'restored memory matches uninterrupted memory');
});
