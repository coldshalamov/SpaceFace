// S11 (NIGHT-2 20261219T000100Z): static entropy dispatch metadata is built
// once and shared frozen; per-run session receivers stay isolated per host.
// Byte layout, section order, unknown sections and refusals are pinned here
// against the pre-change literals (binding order in sectionRegistry.js and
// the slot table order in sectionTable.js / registry.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { captureRunIds } from '../src/core/runIdentity.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import {
  captureEntropy, migrateEntropy, registerSessionStream, restoreEntropy, validateEntropy,
} from '../src/save/sectionRegistry.js';
import { registerBaseSaveSections } from '../src/save/sectionTable.js';
import { prepareSaveSections, saveSectionTable } from '../src/save/registry.js';

registerBaseSaveSections({ clonePlain: value => value });

const SCHEMA_NAMES = [
  'core', 'weapons', 'trafficRngSeed', 'automation.meta.rngSeed', 'claims.meta.rngSeed',
  'sectorSim.meta.rngSeed', 'interventionMeta.rngSeed', 'economy.rngSeed', 'story.rngSeed',
  'sites.meta.rngSeed', 'sectorSim.rng', 'terrainAnchors._rng', 'world.rng',
];
const cont = (seed0 = 11) => ({ seed0, state: 123456789, draws: 3 });

function host(sessionNames = []) {
  const calls = [];
  const state = { rng: mulberry32(7), meta: { seed: 7 } };
  const save = { state };
  const releases = [];
  for (const name of sessionNames) {
    releases.push(registerSessionStream(state, {
      name,
      capture: () => cont(),
      validate: () => true,
      restore: (saved, value) => { calls.push(name); saved.state[name + 'Value'] = value; },
    }));
  }
  return { save, state, calls, releases };
}

test('(i) two sequential hosts: section order and bytes identical, per-run receivers isolated', () => {
  const a = host(['alpha', 'beta']);
  const b = host([]);
  try {
    const keysA = saveSectionTable('slot', a.save).map(row => row.key);
    const keysB = saveSectionTable('slot', b.save).map(row => row.key);
    assert.deepEqual(keysA, keysB);
    assert.equal(keysA[0], 'meta');
    assert.equal(keysA.at(-1), 'entropy');
    assert.ok(keysA.indexOf('world') < keysA.indexOf('entities')
      && keysA.indexOf('entities') < keysA.indexOf('physics'));

    const expectedB = {
      schema: 'spaceface.entropyContinuation.v2', covered: [...SCHEMA_NAMES], uncovered: [],
      core: mulberry32(7).getState(), weapons: null, trafficRngSeed: null,
      'automation.meta.rngSeed': null, 'claims.meta.rngSeed': null, 'sectorSim.meta.rngSeed': null,
      'interventionMeta.rngSeed': null, 'economy.rngSeed': null, 'story.rngSeed': null,
      'sites.meta.rngSeed': null, 'sectorSim.rng': null, 'terrainAnchors._rng': null, 'world.rng': null,
    };
    const capB = captureEntropy(b.save);
    assert.equal(JSON.stringify(capB), JSON.stringify(expectedB));
    assert.equal(JSON.stringify(captureEntropy(b.save)), JSON.stringify(capB));
    assert.deepEqual(Object.keys(capB), ['schema', 'covered', 'uncovered', ...SCHEMA_NAMES]);

    const capA = captureEntropy(a.save);
    assert.deepEqual(capA.covered, [...SCHEMA_NAMES, 'alpha', 'beta']);
    assert.deepEqual(Object.keys(capA), ['schema', 'covered', 'uncovered', ...SCHEMA_NAMES, 'alpha', 'beta']);
    assert.equal(JSON.stringify(captureEntropy(a.save)), JSON.stringify(capA));

    restoreEntropy(b.save, capA);
    assert.deepEqual(a.calls, [], 'host B load must not call host A receivers');
    restoreEntropy(a.save, capA);
    assert.deepEqual(a.calls, ['alpha', 'beta']);
    assert.deepEqual(a.state.alphaValue, cont());
    assert.deepEqual(a.state.betaValue, cont());
  } finally {
    for (const release of a.releases) release();
  }
});

test('(ii) legacy entropy migrates in order and unknown sections survive prepare byte-exact', () => {
  const data = { meta: { seed: 1234 } };
  const migrated = migrateEntropy(
    { schema: 'spaceface.entropyContinuation.v1', core: { seed0: 99, draws: 2 } }, data,
  );
  assert.deepEqual(Object.keys(migrated), ['schema', 'covered', 'uncovered', ...SCHEMA_NAMES]);
  assert.deepEqual(migrated.covered, SCHEMA_NAMES);
  assert.equal(migrated.weapons.seed0, hash32(1234, 'weapons'));
  assert.deepEqual(migrated.weapons, { seed0: hash32(1234, 'weapons'), draws: 0, stream: 'weapons' });
  assert.equal(migrated['interventionMeta.rngSeed'], hash32(1234, 'intervention'));
  assert.equal(migrated['story.rngSeed'], hash32(1234, 'story'));
  assert.equal(migrated['world.rng'], null);
  assert.deepEqual(migrated.uncovered, []);
  assert.equal(validateEntropy(migrated), true);

  const future = { keep: [1, 2], note: 'x' };
  const bag = {
    entropy: { schema: 'spaceface.entropyContinuation.v1', core: { seed0: 99, draws: 2 } },
    runIds: captureRunIds({}), barkDirector: null, futureSection: future,
  };
  assert.deepEqual(prepareSaveSections(host([]).save, bag), { ok: true });
  assert.equal(bag.entropy.schema, 'spaceface.entropyContinuation.v2');
  assert.equal(JSON.stringify(bag.futureSection), '{"keep":[1,2],"note":"x"}');
  assert.equal(bag.futureSection, future);

  const v2 = captureEntropy(host([]).save);
  const bag2 = { entropy: v2, runIds: captureRunIds({}), barkDirector: null, futureSection: future };
  assert.deepEqual(prepareSaveSections(host([]).save, bag2), { ok: true });
  assert.equal(bag2.entropy, v2, 'current-schema entropy passes through migration unchanged');
});

test('(iii) refusing owners propagate exactly as before', () => {
  const a = host(['alpha']);
  try {
    assert.throws(() => registerSessionStream(a.state, {
      name: 'alpha', capture: () => cont(), validate: () => true, restore() {},
    }), /Duplicate or reserved session stream alpha/);
  } finally {
    for (const release of a.releases) release();
  }

  const refusing = host([]);
  const release = registerSessionStream(refusing.state, {
    name: 'refusing',
    capture: () => ({ seed0: -1, state: 1, draws: 1 }),
    validate: () => true,
    restore() { throw new Error('must not restore an uncovered stream'); },
  });
  try {
    const entropy = captureEntropy(refusing.save);
    assert.deepEqual(entropy.uncovered, ['refusing']);
    assert.equal(Object.hasOwn(entropy, 'refusing'), false);
    assert.equal(validateEntropy(entropy), false);
    assert.deepEqual(
      prepareSaveSections(refusing.save, {
        entropy, runIds: captureRunIds({}), barkDirector: null,
      }),
      { ok: false, reason: 'invalid_entropy' },
    );
  } finally {
    release();
  }
});

test('(iv) static dispatch metadata builds once: shared, frozen name list across calls and hosts', () => {
  const data = { meta: { seed: 5 } };
  const m1 = migrateEntropy(null, data);
  const m2 = migrateEntropy(
    { schema: 'spaceface.entropyContinuation.v1', core: { seed0: 3, draws: 1 } }, data,
  );
  assert.equal(m1.covered, m2.covered);
  assert.equal(Object.isFrozen(m1.covered), true);
  assert.deepEqual(m1.covered, SCHEMA_NAMES);
  assert.throws(() => m1.covered.push('core'), TypeError);

  const h = host([]);
  captureEntropy(h.save);
  restoreEntropy(h.save, m1);
  assert.equal(migrateEntropy(null, data).covered, m1.covered);
  assert.equal(validateEntropy(m1), true);
});

test('(v) hydration callbacks fire in section order: schema streams, then session streams', () => {
  const calls = [];
  const state = {
    rng: mulberry32(7), meta: { seed: 7 },
    weaponsEntropy: { seed0: 5, draws: 2, stream: 'weapons' },
  };
  const save = {
    state,
    registry: new Map([['weapons', { restoreEntropyFromState: () => calls.push('weapons') }]]),
  };
  const releases = [];
  for (const name of ['alpha', 'beta']) {
    releases.push(registerSessionStream(state, {
      name, capture: () => cont(), validate: () => true, restore: () => calls.push(name),
    }));
  }
  try {
    const entropy = captureEntropy(save);
    assert.deepEqual(entropy.covered, [...SCHEMA_NAMES, 'alpha', 'beta']);
    restoreEntropy(save, entropy);
    assert.deepEqual(calls, ['weapons', 'alpha', 'beta']);
    assert.deepEqual(state.weaponsEntropy, { seed0: 5, draws: 2, stream: 'weapons' });
    assert.deepEqual(state.rng.getState(), entropy.core);
  } finally {
    for (const release of releases) release();
  }
});
