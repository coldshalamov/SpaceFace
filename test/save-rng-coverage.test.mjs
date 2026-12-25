import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { evaluateRatchets, measureSaveEntropy } from '../scripts/engine/check-arch.mjs';
import { save } from '../src/save/saveSystem.js';
import { prepareSaveSections, saveSectionTable } from '../src/save/registry.js';
import { registerSessionStream } from '../src/save/sectionRegistry.js';
import { migrateV32ToV33 } from '../src/save/migrations/v32ToV33.js';
import { hash32, mulberry32, mulberry32FromContinuation } from '../src/core/rng.js';

test('the production slot registry pairs capture, detached validation and restore', () => {
  const rows = saveSectionTable('slot', save);
  assert.ok(rows.some(row => row.key === 'entropy'));
  for (const row of rows) {
    for (const hook of ['capture', 'validate', 'restore']) assert.equal(typeof row[hook], 'function', row.key + '.' + hook);
  }
});

test('an Adventure envelope and the autosave plan resume the actual next draws of every live stream', async t => {
  const h = await bootSimHost({ seed: 73311 });
  t.after(() => h.dispose());
  await h.enterFlight({ steps: 10 });
  const owner = h.registry.get('save');
  const draws = () => ({
    core: h.state.rng(),
    weapons: h.registry.get('weapons')._rng(),
    traffic: h.registry.get('traffic')._rng(),
    claims: h.registry.get('claims')._rng(),
    automation: h.registry.get('automation')._rng(),
    sectorSim: h.registry.get('sectorSim')._rng(),
    intervention: h.registry.get('intervention')._rng(),
    terrainAnchors: h.registry.get('terrainAnchors')._rng(),
    world: h.state.world.rng(),
    economy: h.registry.get('economy').rng(),
    story: h.registry.get('story')._rng(),
  });
  draws();
  const envelope = JSON.parse(JSON.stringify(owner.serialize('quick')));
  const entropy = envelope.data.entropy;
  assert.deepEqual(entropy.uncovered, []);
  assert.ok(entropy['sectorSim.rng'].draws > 0);
  for (const key of ['weapons', 'terrainAnchors._rng', 'sectorSim.rng']) {
    const bad = { ...entropy, [key]: { ...entropy[key], draws: -1 } };
    assert.equal(prepareSaveSections(owner, { runIds: envelope.data.runIds, barkDirector: null, entropy: bad }).reason, 'invalid_entropy');
  }
  assert.deepEqual(owner._saveCapturePlan().find(([key]) => key === 'entropy')[1](), entropy);
  const next = Array.from({ length: 16 }, draws);
  assert.equal((await h.reload(envelope, 'quick')).ok, true);
  assert.deepEqual(owner._serializeEntropy(), entropy);
  assert.deepEqual(Array.from({ length: 16 }, draws), next);
});

const validRunIdsFixture = { claim: 1, lineage: 1, module: '1', rock: 1 };
const syntheticSections = (entropy) => ({ runIds: validRunIdsFixture, barkDirector: null, entropy });

test('detached prepare validates the incoming manifest even with a different outgoing run', () => {
  const entropy = save._serializeEntropy.call({ state: { rng: mulberry32(7) } });
  assert.equal(prepareSaveSections(save, syntheticSections(entropy)).ok, true);
  const owner = { state: {}, registry: new Map([['weapons', {}], ['sectorSim', {}], ['terrainAnchors', {}]]) };
  registerSessionStream(owner.state, { name: 'outgoing', capture: () => null, validate: () => true, restore() {} });
  assert.equal(prepareSaveSections(owner, syntheticSections(entropy)).ok, true);
  assert.deepEqual(save._serializeEntropy.call(owner).uncovered, ['weapons', 'sectorSim.rng', 'terrainAnchors._rng']);
  for (const bad of [
    { ...entropy, covered: [...entropy.covered, 'core'] },
    { ...entropy, covered: [...entropy.covered, 'unknown'], unknown: 1 },
    { ...entropy, weapons: { stream: 'other', seed0: 1, draws: 0 } },
    { ...entropy, core: { ...entropy.core, draws: 2 ** 32 } },
  ]) assert.equal(prepareSaveSections(save, syntheticSections(bad)).reason, 'invalid_entropy');
});

test('v1 migration recovers stored seeds and derives missing streams from the incoming campaign', () => {
  const { data } = JSON.parse(readFileSync(new URL('./fixtures/saves/continue-v32-free.json', import.meta.url)));
  const owner = { state: { meta: { seed: 1234 }, interventionMeta: {} } };
  const legacy = structuredClone(data.entropy);
  assert.ok(legacy.uncovered.length > 0);
  // A v32 file predates the runIds and barkDirector sections (d895f56d6a). Load climbs the
  // envelope ladder before preparing sections, so run that same production step on the fixture.
  assert.equal(data.runIds, undefined);
  migrateV32ToV33(data);
  assert.equal(prepareSaveSections(owner, data).ok, true);
  const migrated = structuredClone(data.entropy);
  assert.equal(prepareSaveSections(owner, data).ok, true);
  assert.deepEqual(data.entropy, migrated);
  save._restoreEntropy.call(owner, migrated);
  assert.deepEqual(owner.state.rng.getState(), legacy.core);
  assert.equal(owner.state.interventionMeta.rngSeed, hash32(data.meta.seed, 'intervention'));
  assert.equal(migrated['automation.meta.rngSeed'], data.automation?.meta?.rngSeed ?? null);
  assert.deepEqual(migrated.uncovered, []);
});

test('session registration is isolated and incomplete or malformed entropy is refused before restore', () => {
  const owner = { state: { rng: mulberry32(7) } };
  const privateRng = mulberry32(44);
  let restored;
  const binding = { name: 'private', capture: privateRng.getState, validate: v => Number.isInteger(v?.draws),
    restore: (_, value) => { restored = value; } };
  const release = registerSessionStream(owner.state, binding);
  assert.throws(() => registerSessionStream(owner.state, binding), /Duplicate/);
  privateRng();
  const entropy = save._serializeEntropy.call(owner);
  assert.deepEqual(entropy.private, privateRng.getState());
  assert.equal(save._serializeEntropy.call({ state: {} }).private, undefined);
  const broken = structuredClone(entropy);
  broken.core.draws = -1;
  assert.equal(prepareSaveSections(owner, syntheticSections(broken)).reason, 'invalid_entropy');
  delete broken.private;
  broken.core = entropy.core;
  assert.equal(prepareSaveSections(owner, syntheticSections(broken)).reason, 'invalid_entropy');
  assert.equal(restored, undefined);
  save._restoreEntropy.call(owner, entropy);
  assert.deepEqual(restored, privateRng.getState());
  release();
  assert.equal(save._serializeEntropy.call(owner).private, undefined);
  assert.equal(prepareSaveSections(save, syntheticSections(entropy)).ok, true, 'a private continuation prepares after teardown');
});

test('the architecture row fails when a live stream cannot supply continuation or the list disappears', () => {
  const row = { kind: 'count', counts: {} };
  const check = entropy => evaluateRatchets({ rows: { saveEntropyUncovered: measureSaveEntropy(entropy) } },
    { rows: { saveEntropyUncovered: row } });
  assert.equal(check(save._serializeEntropy.call({ state: { rng: mulberry32(1) } })).ok, true);
  const broken = save._serializeEntropy.call({ state: { rng: () => 0 } });
  assert.deepEqual(broken.uncovered, ['core']);
  assert.equal(check(broken).ok, false);
  assert.equal(check({}).ok, false);
});

test('long-running streams retain unsigned draw counts through capture and restore', () => {
  const rng = mulberry32FromContinuation({ seed0: 37, draws: 0x7fffffff });
  rng();
  const owner = { state: { rng, meta: {} } };
  const entropy = save._serializeEntropy.call(owner);
  assert.equal(entropy.core.draws, 0x80000000);
  assert.equal(prepareSaveSections(owner, syntheticSections(entropy)).ok, true);
  save._restoreEntropy.call(owner, entropy);
  assert.equal(owner.state.rng(), rng());
});
