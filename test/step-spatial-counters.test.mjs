// FND-SIM-13b producer — the shared flight grid reports its work into state.perfRuntime, which the
// Combat Lab and perf reports read (readSpatialCounters / readFrameSample / getReport).
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { ensurePerfRuntime } from '../src/core/perfRuntime.js';
import { flushStepSpatialCounters, queryNearbyEntities } from '../src/core/spatialQuery.js';
import { readCrucibleLabTelemetry } from '../src/ui/screens/crucibleLabTelemetry.js';

test('a simulation step publishes grid builds and queries to the perf runtime', async (t) => {
  const sim = createSimulation({ seed: 131, systems: [physics] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const perf = ensurePerfRuntime(state);
  const pilot = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, team: 0, radius: 3, mass: 20,
    hull: 100, hullMax: 100, collides: true });
  sim.spawn({ type: 'asteroid', pos: { x: 20, z: 0 }, radius: 6, mass: 50, collides: true });
  state.playerId = pilot.id;
  await sim.registry.get('physics').prepareBackend(state);
  sim.step();
  const afterStep = perf.readSpatialCounters({});
  assert.ok(afterStep.builds >= 1, 'core prelude built the step grid and the sweep flushed it');

  // A query against the published grid counts once, with its candidates, at the next flush.
  const before = perf.readSpatialCounters({});
  sim.step();
  const mid = perf.readSpatialCounters({});
  const out = queryNearbyEntities(state, pilot.pos, 40, []);
  flushStepSpatialCounters(state, perf);
  const after = perf.readSpatialCounters({});
  assert.ok(after.stepQueries >= mid.stepQueries + 1, 'the query is counted');
  assert.ok(after.stepCandidates >= mid.stepCandidates + out.length, 'its candidates are counted');
  assert.ok(after.builds > before.builds, 'every step rebuilds or refreshes the grid');
  assert.equal(perf.getReport().counters.spatialQuery.queries, after.stepQueries);

  // The lab's spatial-query row reads the same published total.
  const lab = readCrucibleLabTelemetry({ state, registry: sim.registry });
  assert.ok(lab.spatialQueries >= after.stepQueries && after.stepQueries > 0);
});
