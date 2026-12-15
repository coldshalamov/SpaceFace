// Supported save window: one fixture per version (v26..CURRENT_VERSION) walks the contiguous
// migration chain (v26→…→CURRENT_VERSION), every step is re-runnable on its own output, the
// migrated result validates as a CURRENT_VERSION save, and readSaveVersion pins the window:
// above current is newer_version, below the floor (v25) is older_version, malformed is bad_format.
// Run: node --test test/fb-migration-ladder.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { fnv1a } from '../src/save/checksum.js';
import { CURRENT_VERSION, MIGRATIONS, OLDEST_SUPPORTED_SAVE_VERSION } from '../src/save/migrations.js';
import { readSaveVersion, runMigrations, save } from '../src/save/saveSystem.js';
import { COORDINATE_SCHEMA } from '../src/core/coordinates.js';
import { createGameState } from '../src/core/gameState.js';

// Section validation reads the save owner's live state (registered random streams).
if (!save.state) save.state = createGameState(47);

const FIXTURE_VERSIONS = Array.from(
  { length: CURRENT_VERSION - OLDEST_SUPPORTED_SAVE_VERSION + 1 },
  (_, i) => OLDEST_SUPPORTED_SAVE_VERSION + i,
);

function fixture(version) {
  const name = `v${version}.json`;
  return JSON.parse(readFileSync(new URL(`./fixtures/save-migrations/${name}`, import.meta.url), 'utf8'));
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

test('every supported fixture version migrates to current, validates, and re-runs as a no-op', () => {
  assert.ok(CURRENT_VERSION >= OLDEST_SUPPORTED_SAVE_VERSION, 'the window never inverts');
  for (const version of FIXTURE_VERSIONS) {
    const envelope = fixture(version);
    assert.equal(envelope.fmt, 'spaceface-save');
    assert.equal(envelope.version, version);

    // The real prepare lane: format → version → preflight → checksum → migrate → normalize.
    const prepared = save._prepareEnvelopeString(JSON.stringify(envelope));
    assert.equal(prepared.ok, true, `v${version} fixture must prepare: ${prepared.reason || ''}`);
    assert.equal(prepared.version, version, 'prepare reports the version it migrated from');

    const data = prepared.data;
    // Fields every supported schema carries and every migration preserves.
    assert.equal(typeof data.player.credits, 'number', `v${version}: credits`);
    assert.deepEqual(data.cargo.items, envelope.data.cargo?.items || {}, `v${version}: hold cargo`);
    assert.equal(typeof data.crafting.queues, 'object', `v${version}: crafting.queues`);
    assert.equal(data.combat.combatSchemaVersion, 1, `v${version}: combat bag`);
    assert.ok('route' in data.nav && 'waypoint' in data.nav, `v${version}: nav bag`);
    assert.equal(data.world.coordinateSchema, COORDINATE_SCHEMA, `v${version}: global coords`);
    assert.deepEqual(data.world.frameOrigin, { x: 0, z: 0 });
    assert.equal(data.world.frameOriginSeq, 0);
    assert.equal(data.uiScreenMemory.v, 1, `v${version}: uiScreenMemory`);
    assert.equal(typeof data.player.practiceYard?.best, 'object', `v${version}: practiceYard`);
    assert.ok(data.entities.player && typeof data.entities.player === 'object', 'restorable player');

    // Re-running the chain on the migrated data is a no-op — the header contract.
    const rerun = clone(data);
    assert.equal(runMigrations(rerun, CURRENT_VERSION), true);
    assert.deepEqual(rerun, data, `v${version}: re-running migrations must not mutate`);

    // The migrated result validates as a current-version save through the same reader.
    // v29/v30 carry the pre-v31 draft ledger (accepted only below v31 by adventureSaveIssue);
    // current saves never serialize `run`, so a current-shaped envelope drops that retired ledger.
    const currentData = clone(data);
    if (version < 31 && currentData.run) delete currentData.run;
    const asCurrent = {
      fmt: 'spaceface-save',
      version: CURRENT_VERSION,
      savedAt: envelope.savedAt,
      checksum: fnv1a(JSON.stringify(currentData)),
      data: currentData,
    };
    const reprepared = save._prepareEnvelopeString(JSON.stringify(asCurrent));
    assert.equal(reprepared.ok, true, `v${version}: migrated data must validate as current`);
    assert.equal(reprepared.version, CURRENT_VERSION);
  }
});

test('the supported chain walks v26 to current and each step is re-runnable on its own output', () => {
  assert.equal(OLDEST_SUPPORTED_SAVE_VERSION, 26);
  assert.equal(MIGRATIONS.length, CURRENT_VERSION - OLDEST_SUPPORTED_SAVE_VERSION);
  const data = clone(fixture(OLDEST_SUPPORTED_SAVE_VERSION).data);
  let v = OLDEST_SUPPORTED_SAVE_VERSION;
  const seen = [];
  while (v < CURRENT_VERSION) {
    const step = MIGRATIONS.find((m) => m.from === v);
    assert.ok(step, `migration chain is missing a step from v${v}`);
    assert.equal(step.to, v + 1, `the step from v${v} lands on v${v + 1}`);
    step.fn(data);
    const once = clone(data);
    step.fn(data);
    assert.deepEqual(data, once, `migration v${step.from}→v${step.to} must be idempotent`);
    seen.push(`v${step.from}→v${step.to}`);
    v = step.to;
  }
  assert.equal(v, CURRENT_VERSION);
  assert.equal(seen.length, CURRENT_VERSION - OLDEST_SUPPORTED_SAVE_VERSION,
    'one contiguous step per version, oldest supported up to current');
  assert.deepEqual(seen, Array.from(
    { length: CURRENT_VERSION - OLDEST_SUPPORTED_SAVE_VERSION },
    (_, i) => `v${OLDEST_SUPPORTED_SAVE_VERSION + i}→v${OLDEST_SUPPORTED_SAVE_VERSION + i + 1}`,
  ), 'the chain is contiguous, one step per version, no gaps or skips');

  // Each step is also idempotent when run on its own version's fixture data.
  for (const version of FIXTURE_VERSIONS.filter((value) => value < CURRENT_VERSION)) {
    const step = MIGRATIONS.find((m) => m.from === version);
    assert.ok(step, `migration chain is missing a step from v${version}`);
    const once = clone(fixture(version).data);
    step.fn(once);
    const again = clone(once);
    step.fn(again);
    assert.deepEqual(again, once, `v${version}→v${version + 1} must be idempotent on its own fixture`);
  }
});

test('readSaveVersion pins the supported window and keeps malformed versions bad_format', () => {
  assert.deepEqual(readSaveVersion(CURRENT_VERSION + 1), { ok: false, reason: 'newer_version' });
  assert.deepEqual(readSaveVersion(CURRENT_VERSION + 1000), { ok: false, reason: 'newer_version' });
  assert.deepEqual(readSaveVersion(CURRENT_VERSION), { ok: true, version: CURRENT_VERSION });
  assert.deepEqual(readSaveVersion(26), { ok: true, version: 26 });
  assert.deepEqual(readSaveVersion(25), { ok: false, reason: 'older_version' });
  for (const bad of [0, -3, 1.5, NaN, Infinity, '14', undefined, null]) {
    assert.deepEqual(readSaveVersion(bad), { ok: false, reason: 'bad_format' }, `version ${String(bad)}`);
  }
  // Integration: the same named reasons surface through the prepare lane, before migration.
  const newer = { ...fixture(CURRENT_VERSION), version: CURRENT_VERSION + 1 };
  const preparedNewer = save._prepareEnvelopeString(JSON.stringify(newer));
  assert.equal(preparedNewer.ok, false);
  assert.equal(preparedNewer.reason, 'newer_version');
  const older = save._prepareEnvelopeString(JSON.stringify(fixture(OLDEST_SUPPORTED_SAVE_VERSION - 1)));
  assert.deepEqual(older, { ok: false, reason: 'older_version' });
});
