import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkAICost, compareAIEvents, createAIEvents } from '../scripts/engine/ai-event-gate.mjs';
import { collect } from '../scripts/lib/bench-rows/ai.mjs';

const row = (overrides = {}) => ({
  telegraphs: 8,
  phases: 40,
  flees: 0,
  damage: 20,
  clearTick: 300,
  ...overrides,
});
const swarm = (value) => ({ 'swarm-r1': value });
const assertFails = (baseline, actual) => {
  const failures = compareAIEvents(baseline, actual);
  assert.ok(failures.length > 0);
  assert.ok(failures.some((entry) => entry.includes('swarm-r1')));
};

test('accepts identical values, exactly ±25%, and two null clearTicks', () => {
  assert.deepEqual(compareAIEvents(swarm(row()), swarm(row())), []);
  assert.deepEqual(
    compareAIEvents(
      swarm(row()),
      swarm(row({ telegraphs: 10, phases: 50, flees: 0, damage: 25, clearTick: 375 })),
    ),
    [],
  );
  assert.deepEqual(
    compareAIEvents(
      swarm(row()),
      swarm(row({ telegraphs: 6, phases: 30, flees: 0, damage: 15, clearTick: 225 })),
    ),
    [],
  );
  assert.deepEqual(
    compareAIEvents(swarm(row({ clearTick: null })), swarm(row({ clearTick: null }))),
    [],
  );
});

test('fails beyond ±25% and on zero-to-nonzero changes', () => {
  assertFails(swarm(row()), swarm(row({ telegraphs: 11 })));
  assertFails(swarm(row()), swarm(row({ phases: 29 })));
  assertFails(swarm(row()), swarm(row({ damage: 26 })));
  assertFails(swarm(row()), swarm(row({ clearTick: 376 })));
  assertFails(swarm(row({ flees: 0 })), swarm(row({ flees: 1 })));
  assertFails(swarm(row({ flees: 4 })), swarm(row({ flees: 0 })));
});

test('fails missing scenario, missing field, and null clearTick changes', () => {
  assertFails(swarm(row()), {});
  assertFails({}, swarm(row()));

  for (const field of ['telegraphs', 'phases', 'flees', 'damage', 'clearTick']) {
    const incomplete = row();
    delete incomplete[field];
    assertFails(swarm(row()), swarm(incomplete));
    assertFails(swarm(incomplete), swarm(row()));
  }

  assertFails(swarm(row({ clearTick: null })), swarm(row({ clearTick: 300 })));
  assertFails(swarm(row({ clearTick: 300 })), swarm(row({ clearTick: null })));
});

test('the lock stream counts applied player damage and the first wave clear only', () => {
  const ai = createAIEvents();
  assert.equal(ai.finish({}).clearTick, null);
  ai.observe('combat:damage', { isPlayer: true, applied: 10.25 }, 48);
  ai.observe('combat:damage', { isPlayer: false, applied: 39 }, 50);
  ai.observe('combat:damage', { isPlayer: true, applied: 2 }, 60);
  ai.observe('run:waveCleared', {}, 215);
  ai.observe('run:waveCleared', {}, 815);
  assert.deepEqual(ai.finish({ 'ai:telegraph': 1, 'ai:doctrinePhase': 2, 'ai:flee': 1 }),
    { telegraphs: 1, phases: 2, flees: 1, damage: 12.25, clearTick: 215 });
});

test('the existing profiler is divided by measured ship-ticks, excluding warm requests', () => {
  const ship = id => ({ id, type: 'ship', data: { runCohort: 'survival' } });
  const [one, two, boss] = [ship(1), ship(2), ship(3)];
  boss.data.boss = { kind: 'swarm' };
  const state = { tick: 5, entityList: [one, boss] };
  const warm = { entity: one, req: {} };
  const aiCore = { records: new Map([[1, warm]]), units: [warm],
    lastStats: { units: 1, hazardQueries: 1, thinks: 1, sensorRows: 0 } };
  const args = { profile: true, scene: 'swarm12', state,
    host: { runtime: { getHelpers: () => ({ aiCore }) } },
    profiler: { snapshot: () => ({ systems: [{ id: 'tacticalAI.pack', meanMsPerTick: 0.045 }] }) } };
  assert.equal(collect({ ...args, profile: false }), null);
  const probe = collect(args);
  probe.start();
  probe.afterStep();
  state.tick++;
  state.entityList.push(two);
  const joined = { entity: two, req: {} };
  aiCore.records.set(2, joined);
  aiCore.units.push(joined);
  aiCore.lastStats.units++;
  probe.afterStep();
  const out = { scene: args.scene, aiDiag: { sensorFrames: 7 } };
  probe.finish(out);
  assert.equal(out.aiDiag.sensorFrames, 7);
  assert.equal(out.aiDiag.coreUsPerShip, 30);
  assert.equal(out.aiDiag.pack.requestAllocations, 1);
  assert.equal(out.aiCensus.admitted, 2);
  assert.equal(out.aiCensus.excluded.boss, 1);
  assert.deepEqual(checkAICost([out]), []);
  out.aiDiag.coreUsPerShip = 35.01;
  assert.equal(checkAICost([out]).length, 1);
  assert.equal(checkAICost([]).length, 1);
});
