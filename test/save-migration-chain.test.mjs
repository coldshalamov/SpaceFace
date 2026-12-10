// Save migration chain: contiguous from the oldest supported version to CURRENT_VERSION
// (asserted here and at module load in src/save/migrations.js), and a gap refuses the load
// with the plain save:error card instead of loading half-migrated data — the slot is kept.
// Run: node --test test/save-migration-chain.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { fnv1a } from '../src/save/checksum.js';
import {
  CURRENT_VERSION, MIGRATIONS, OLDEST_SUPPORTED_SAVE_VERSION,
  assertMigrationChainContiguous, migrateCinderglassJob, migrationChainGap,
} from '../src/save/migrations.js';
import { runMigrations, save } from '../src/save/saveSystem.js';

const frozenV1Raw = readFileSync(new URL('./fixtures/saves/frozen-v01.json', import.meta.url), 'utf8');
const clone = (value) => JSON.parse(JSON.stringify(value));

test('the chain is contiguous from the oldest supported version to CURRENT_VERSION', () => {
  assert.equal(OLDEST_SUPPORTED_SAVE_VERSION, 1);
  assert.equal(migrationChainGap(), null);
  assert.equal(assertMigrationChainContiguous(), true);
  assert.equal(MIGRATIONS.length, CURRENT_VERSION - OLDEST_SUPPORTED_SAVE_VERSION);
  for (let v = OLDEST_SUPPORTED_SAVE_VERSION; v < CURRENT_VERSION; v++) {
    const steps = MIGRATIONS.filter((m) => m.from === v);
    assert.equal(steps.length, 1, `exactly one step leaves v${v}`);
    assert.equal(steps[0].to, v + 1, `the step from v${v} lands on v${v + 1}`);
    assert.equal(typeof steps[0].fn, 'function', `v${v}->v${v + 1} is runnable`);
  }
  // The same assertion names the first gap on a broken copy of the chain.
  const missing = MIGRATIONS.filter((m) => m.from !== 5);
  assert.equal(migrationChainGap(missing), 5);
  assert.throws(() => assertMigrationChainContiguous(missing), /save migration chain gap at v5->v6/);
  const duplicated = [...MIGRATIONS, MIGRATIONS.find((m) => m.from === 7)];
  assert.equal(migrationChainGap(duplicated), 7);
  const mistargeted = MIGRATIONS.map((m) => (m.from === 9 ? { ...m, to: 11 } : m));
  assert.equal(migrationChainGap(mistargeted), 9);
});

function harness(t, entries = {}) {
  const previousStorage = globalThis.localStorage;
  const values = new Map(Object.entries(entries));
  globalThis.localStorage = {
    get length() { return values.size; },
    key: (i) => [...values.keys()][i] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
  t.after(() => {
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
  });
  const state = createGameState(47);
  state.mode = 'flight';
  const owner = Object.create(save);
  const bus = createBus();
  const ctx = { state, bus, helpers: {}, registry: { get: (name) => (name === 'save' ? owner : null) } };
  owner._scheduleAutosaveWork = () => {};
  owner._restoreFrameYield = async () => {};
  owner.init(ctx);
  t.after(() => owner.destroy());
  return { owner, bus, values };
}

test('a gap in the chain refuses the load with a plain card event and keeps the slot', (t) => {
  const { owner, bus, values } = harness(t, { 'sf.save.gapslot': frozenV1Raw });
  const errors = [];
  bus.on('save:error', (e) => errors.push(e));

  // Pull one step out of the live chain, exactly the accident the refusal exists for.
  const index = MIGRATIONS.findIndex((m) => m.from === 3);
  assert.ok(index >= 0, 'fixture assumption: a v3->v4 step exists to remove');
  const [removed] = MIGRATIONS.splice(index, 1);
  try {
    const envelope = JSON.parse(frozenV1Raw);
    assert.equal(runMigrations(clone(envelope.data), envelope.version), false,
      'runMigrations refuses instead of loading unmigrated data');
    const prepared = save._prepareEnvelopeString(frozenV1Raw);
    assert.equal(prepared.ok, false);
    assert.equal(prepared.reason, 'migration_failed');

    assert.equal(owner.loadEnvelope(envelope, 'gapslot'), false);
    assert.equal(errors.length, 1);
    assert.equal(errors[0].slot, 'gapslot');
    assert.equal(errors[0].reason, 'migration_failed');
    assert.equal(values.get('sf.save.gapslot'), frozenV1Raw, 'the stored slot is kept byte-identical');
  } finally {
    MIGRATIONS.splice(index, 0, removed);
  }
  // With the step back, the same bytes migrate cleanly again.
  assert.equal(runMigrations(clone(JSON.parse(frozenV1Raw).data), 1), true);
});

test('the cinderglass migrate owns its validation: a bad job refuses, never throws out of the runner', () => {
  const bad = { cinderglassJob: { version: 1, phase: 'nope', custody: 'carried' } };
  assert.throws(() => migrateCinderglassJob({ world: bad }), /cinderglass_invalid_save/);
  assert.doesNotThrow(() => migrateCinderglassJob({ world: {} }));
  assert.equal(runMigrations({ world: clone(bad) }, CURRENT_VERSION), false);
  assert.equal(runMigrations({ world: {} }, CURRENT_VERSION), true);

  // Through the real prepare lane: a sealed v1 envelope carrying the bad job is refused.
  const envelope = JSON.parse(frozenV1Raw);
  envelope.data.world = { ...envelope.data.world, ...clone(bad) };
  envelope.checksum = fnv1a(JSON.stringify(envelope.data));
  const prepared = save._prepareEnvelopeString(JSON.stringify(envelope));
  assert.equal(prepared.ok, false);
  assert.equal(prepared.reason, 'migration_failed');
});
