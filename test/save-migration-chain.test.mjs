// Save migration chain: contiguous from the oldest supported version (26) to CURRENT_VERSION
// (asserted here and at module load in src/save/migrations.js), and a gap refuses the load
// with the plain save:error card instead of loading half-migrated data — the slot is kept.
// Saves below the supported window are refused as older_version before the chain runs.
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

const v26Raw = readFileSync(new URL('./fixtures/save-migrations/v26.json', import.meta.url), 'utf8');
const clone = (value) => JSON.parse(JSON.stringify(value));
// Section validation reads the save owner's live state (registered random streams).
if (!save.state) save.state = createGameState(47);

test('the chain is contiguous from the oldest supported version to CURRENT_VERSION', () => {
  assert.equal(OLDEST_SUPPORTED_SAVE_VERSION, 26);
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
  const missing = MIGRATIONS.filter((m) => m.from !== 27);
  assert.equal(migrationChainGap(missing), 27);
  assert.throws(() => assertMigrationChainContiguous(missing), /save migration chain gap at v27->v28/);
  const duplicated = [...MIGRATIONS, MIGRATIONS.find((m) => m.from === 28)];
  assert.equal(migrationChainGap(duplicated), 28);
  const mistargeted = MIGRATIONS.map((m) => (m.from === 29 ? { ...m, to: 31 } : m));
  assert.equal(migrationChainGap(mistargeted), 29);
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
  const { owner, bus, values } = harness(t, { 'sf.save.gapslot': v26Raw });
  const errors = [];
  bus.on('save:error', (e) => errors.push(e));

  // Pull one step out of the live chain, exactly the accident the refusal exists for.
  const index = MIGRATIONS.findIndex((m) => m.from === 27);
  assert.ok(index >= 0, 'fixture assumption: a v27->v28 step exists to remove');
  const [removed] = MIGRATIONS.splice(index, 1);
  try {
    const envelope = JSON.parse(v26Raw);
    assert.equal(envelope.version, 26);
    assert.equal(runMigrations(clone(envelope.data), envelope.version), false,
      'runMigrations refuses instead of loading unmigrated data');
    const prepared = save._prepareEnvelopeString(v26Raw);
    assert.equal(prepared.ok, false);
    assert.equal(prepared.reason, 'migration_failed');

    assert.equal(owner.loadEnvelope(envelope, 'gapslot'), false);
    assert.equal(errors.length, 1);
    assert.equal(errors[0].slot, 'gapslot');
    assert.equal(errors[0].reason, 'migration_failed');
    assert.equal(values.get('sf.save.gapslot'), v26Raw, 'the stored slot is kept byte-identical');
  } finally {
    MIGRATIONS.splice(index, 0, removed);
  }
  // With the step back, the same bytes migrate cleanly again.
  assert.equal(runMigrations(clone(JSON.parse(v26Raw).data), 26), true);
});

test('the cinderglass migrate owns its validation: a bad job refuses, never throws out of the runner', () => {
  const bad = { cinderglassJob: { version: 1, phase: 'nope', custody: 'carried' } };
  assert.throws(() => migrateCinderglassJob({ world: bad }), /cinderglass_invalid_save/);
  assert.doesNotThrow(() => migrateCinderglassJob({ world: {} }));
  assert.equal(runMigrations({ world: clone(bad) }, CURRENT_VERSION), false);
  assert.equal(runMigrations({ world: {} }, CURRENT_VERSION), true);

  // Through the real prepare lane: a sealed v26 envelope carrying the bad job is refused.
  const envelope = JSON.parse(v26Raw);
  envelope.data.world = { ...envelope.data.world, ...clone(bad) };
  envelope.checksum = fnv1a(JSON.stringify(envelope.data));
  const prepared = save._prepareEnvelopeString(JSON.stringify(envelope));
  assert.equal(prepared.ok, false);
  assert.equal(prepared.reason, 'migration_failed');
});

test('a prior supported version prepares into the straight-run lanes, byte-idempotent at current version', () => {
  // LIFE-W10 SAVE-S6 fixture duty, aligned to the REAL prepare contract
  // (src/save/registry.js prepareSaveSections + src/save/sectionTable.js): only sections
  // with a migrate hook materialize; spectrum/wreckCourt have none, so the v26 nulls stay
  // null through migration+prepare and each owner's deserialize seeds its neutral default
  // at restore. signalInvestigation is carried by the fixture as an object and stays one.
  // A save-load-save cycle must start from bytes migration leaves unchanged.
  const envelope = JSON.parse(v26Raw);
  assert.equal(envelope.version, OLDEST_SUPPORTED_SAVE_VERSION);
  const prepared = save._prepareEnvelopeString(v26Raw);
  assert.equal(prepared.ok, true, `v26 prepares through the real lane (reason=${prepared.reason})`);
  assert.equal(prepared.version, OLDEST_SUPPORTED_SAVE_VERSION);
  assert.equal(prepared.data.spectrum, null,
    'migrated v26 spectrum stays null (no migrate hook synthesizes it; spectrum deserialize seeds neutral state at restore)');
  assert.equal(prepared.data.wreckCourt, null,
    'migrated v26 wreckCourt stays null (no migrate hook synthesizes it; court deserialize owns the idle default at restore)');
  assert.ok(prepared.data.signalInvestigation && typeof prepared.data.signalInvestigation === 'object',
    'migrated v26 carries the signalInvestigation section object the straight-run ticks read');
  const before = JSON.stringify(prepared.data);
  assert.equal(runMigrations(prepared.data, CURRENT_VERSION), true);
  assert.equal(
    JSON.stringify(prepared.data), before,
    'migrating already-current data changes no bytes (migration is a pure, idempotent function of the stored shape)',
  );
});
