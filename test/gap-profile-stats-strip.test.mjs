import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCrucibleMeta, settleCrucibleRun, loadCrucibleMeta, mergeCrucibleProfiles } from '../src/systems/survivalRecords.js';

test('old records migrate and run settlement keeps the best chain and highest-score build', () => {
  const old = { schemaVersion: 1, records: { lifetime: { runs: 2, deepestWave: 4, bestScore: 20 } }, history: [{ bestChain: 3 }] };
  const migrated = parseCrucibleMeta(old);
  assert.equal(migrated.schemaVersion, 2);
  assert.equal(migrated.records.lifetime.bestCombo, 3);
  assert.equal(migrated.records.lifetime.bestBuild, null);
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const run = { ruleset: 'swarm', seed: 1, telemetry: {} };
  const first = settleCrucibleRun({ profile: migrated, storage, run, result: { outcome: 'defeat', ruleset: 'swarm', seed: 1, deepestWave: 6, score: 30, bestChain: 5, buildName: 'Rope and cannon' } });
  assert.ok(first);
  let life = loadCrucibleMeta(storage).records.lifetime;
  assert.deepEqual([life.runs, life.deepestWave, life.bestCombo, life.bestBuild], [3, 6, 5, 'Rope and cannon']);
  settleCrucibleRun({ storage, run, result: { outcome: 'defeat', ruleset: 'swarm', seed: 2, deepestWave: 2, score: 10, bestChain: 7, buildName: 'Other build' } });
  life = loadCrucibleMeta(storage).records.lifetime;
  assert.deepEqual([life.runs, life.deepestWave, life.bestCombo, life.bestBuild], [4, 6, 7, 'Rope and cannon']);
});

test('merging profiles keeps the build belonging to the highest score', () => {
  const a = { schemaVersion: 2, records: { lifetime: { runs: 3, bestScore: 50, bestCombo: 9, bestBuild: 'Rope and cannon', bestWinTimeS: 123.5 } } };
  const b = { schemaVersion: 2, records: { lifetime: { runs: 1, bestScore: 10, bestCombo: 12, bestBuild: 'Other build', bestWinTimeS: 99.5 } } };
  const life = mergeCrucibleProfiles(a, b).records.lifetime;
  assert.deepEqual([life.bestScore, life.bestCombo, life.bestBuild, life.bestWinTimeS], [50, 12, 'Rope and cannon', 99.5]);
});
