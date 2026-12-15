// FND-SAVE-S6 — supported save window: every supported version (26..CURRENT_VERSION) has a
// fixture that walks its migration step and loads; anything below the window or naming retired
// content is refused cleanly as older_version ("Older version, can't be continued") with Delete,
// including a restore backup.
// Run: node --test test/save-migration-window.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import {
  CURRENT_VERSION,
  MIGRATIONS,
  OLDEST_SUPPORTED_SAVE_VERSION,
  assertMigrationChainContiguous,
  migrationChainGap,
} from '../src/save/migrations.js';
import {
  NEWEST_SUPPORTED_SAVE_VERSION,
  SUPPORTED_SAVE_WINDOW,
  isSaveVersionSupported,
  OLDEST_SUPPORTED_SAVE_VERSION as WINDOW_OLDEST,
} from '../src/save/saveVersionWindow.js';
import { readSaveVersion, runMigrations, save } from '../src/save/saveSystem.js';
import { createGameState } from '../src/core/gameState.js';
import {
  readSaveVersion as workerReadSaveVersion,
  restorePrepareSaveJson,
} from '../src/save/saveWorker.js';
import { slotRowSubLine, stageActions } from '../src/ui/screens/saveLoad.js';
import { saveErrorText } from '../src/ui/saveFeedback.js';
import { campaignIo } from '../src/save/store/saveIoWorker.js';
import { campaignStore } from './helpers/campaignStore.mjs';

const clone = (value) => JSON.parse(JSON.stringify(value));
// The section validator reads the save owner's live state (for registered stream systems).
if (!save.state) save.state = createGameState(47);

function fixtureUrl(name) {
  return new URL(`./fixtures/save-migrations/${name}.json`, import.meta.url);
}

function fixtureRaw(name) {
  return readFileSync(fixtureUrl(name), 'utf8');
}

function fixture(name) {
  return JSON.parse(fixtureRaw(name));
}

function assertOlderVersionUi(meta) {
  assert.equal(slotRowSubLine(meta), "Older version, can't be continued");
  const actions = stageActions(meta, true, false, '3').map((item) => item.action);
  assert.ok(actions.includes('delete'), 'the slot offers Delete');
  assert.ok(!actions.includes('load'), 'the slot never offers Load');
  const error = saveErrorText({ slot: '3', reason: meta.reason });
  assert.match(error, /older version of SpaceFace/i);
  assert.match(error, /can.t be continued/i);
}

test('the supported window is 26..CURRENT_VERSION with a contiguous migration step and fixture per version', () => {
  assert.equal(OLDEST_SUPPORTED_SAVE_VERSION, 26);
  assert.equal(WINDOW_OLDEST, OLDEST_SUPPORTED_SAVE_VERSION);
  assert.equal(NEWEST_SUPPORTED_SAVE_VERSION, CURRENT_VERSION);
  assert.equal(SUPPORTED_SAVE_WINDOW.oldest, OLDEST_SUPPORTED_SAVE_VERSION);
  assert.equal(SUPPORTED_SAVE_WINDOW.newest, CURRENT_VERSION);
  assert.equal(isSaveVersionSupported(OLDEST_SUPPORTED_SAVE_VERSION - 1), false);
  assert.equal(isSaveVersionSupported(OLDEST_SUPPORTED_SAVE_VERSION), true);
  assert.equal(isSaveVersionSupported(CURRENT_VERSION), true);
  assert.equal(isSaveVersionSupported(CURRENT_VERSION + 1), false);
  assert.equal(isSaveVersionSupported(OLDEST_SUPPORTED_SAVE_VERSION + 0.5), false);

  assert.equal(migrationChainGap(), null);
  assert.equal(assertMigrationChainContiguous(), true);
  assert.equal(MIGRATIONS.length, CURRENT_VERSION - OLDEST_SUPPORTED_SAVE_VERSION);
  for (let v = OLDEST_SUPPORTED_SAVE_VERSION; v < CURRENT_VERSION; v++) {
    const steps = MIGRATIONS.filter((step) => step.from === v);
    assert.equal(steps.length, 1, `exactly one migration leaves v${v}`);
    assert.equal(steps[0].to, v + 1, `v${v} lands on v${v + 1}`);
    assert.equal(typeof steps[0].fn, 'function', `v${v}->v${v + 1} is runnable`);
  }
  for (let v = OLDEST_SUPPORTED_SAVE_VERSION; v <= CURRENT_VERSION; v++) {
    const name = `v${v}`;
    assert.equal(existsSync(fixtureUrl(name)), true, `${name}.json exists`);
    const envelope = fixture(name);
    assert.equal(envelope.fmt, 'spaceface-save');
    assert.equal(envelope.version, v, `${name}.json declares version ${v}`);
  }
});

test('every supported version fixture prepares, restore-prepares, and migrates idempotently', () => {
  for (let v = OLDEST_SUPPORTED_SAVE_VERSION; v <= CURRENT_VERSION; v++) {
    const raw = fixtureRaw(`v${v}`);
    const envelope = JSON.parse(raw);

    const prepared = save._prepareEnvelopeString(raw);
    assert.equal(prepared.ok, true, `v${v} fixture prepares: ${prepared.reason || ''}`);
    assert.equal(prepared.version, v, `v${v} prepare reports the source version`);

    const restored = restorePrepareSaveJson(raw, CURRENT_VERSION);
    assert.equal(restored.ok, true, `v${v} fixture restore-prepares: ${restored.reason || ''}`);
    assert.equal(restored.version, v, `v${v} restore-prepare reports the source version`);

    const first = clone(prepared.data);
    assert.equal(runMigrations(first, CURRENT_VERSION), true, `v${v} current data migrates`);
    const rerun = clone(first);
    assert.equal(runMigrations(rerun, CURRENT_VERSION), true, `v${v} migration re-run succeeds`);
    assert.deepEqual(rerun, first, `v${v} re-running migrations changes nothing`);

    if (v < CURRENT_VERSION) {
      const step = MIGRATIONS.find((item) => item.from === v);
      assert.ok(step, `migration from v${v} exists`);
      assert.equal(step.to, v + 1);
      assert.equal(typeof step.fn, 'function');
      assert.doesNotThrow(() => step.fn(clone(envelope.data)), `v${v}->v${v + 1} runs on the fixture`);
    }
  }
});

test('the pre-window v25 fixture is refused as older_version with the plain UI and Delete', () => {
  const raw = fixtureRaw('v25');
  assert.equal(JSON.parse(raw).version, 25);

  assert.deepEqual(readSaveVersion(25), { ok: false, reason: 'older_version' });
  assert.deepEqual(workerReadSaveVersion(25), { ok: false, reason: 'older_version' });

  const prepared = save._prepareEnvelopeString(raw);
  assert.equal(prepared.ok, false);
  assert.equal(prepared.reason, 'older_version');

  const restored = restorePrepareSaveJson(raw, CURRENT_VERSION);
  assert.equal(restored.ok, false);
  assert.equal(restored.reason, 'older_version');

  assertOlderVersionUi({ reason: 'older_version', savedAt: '2026-12-14T00:00:00.000Z' });
});

test('a v32 save naming a retired ship is refused as older_version with the plain UI and Delete', () => {
  const raw = fixtureRaw('retired-ship');
  const envelope = JSON.parse(raw);
  assert.equal(envelope.version, CURRENT_VERSION);

  const prepared = save._prepareEnvelopeString(raw);
  assert.equal(prepared.ok, false, 'retired ship save is refused');
  assert.equal(prepared.reason, 'older_version');

  const restored = restorePrepareSaveJson(raw, CURRENT_VERSION);
  assert.equal(restored.ok, false, 'retired ship save is refused at restore prepare');
  assert.equal(restored.reason, 'older_version');

  assertOlderVersionUi({
    reason: prepared.reason,
    savedAt: envelope.savedAt || '2026-12-14T00:00:00.000Z',
  });
});

test('v32 saves naming a retired sector or retired pilot node are refused as older_version', () => {
  for (const name of ['retired-sector', 'retired-node']) {
    const raw = fixtureRaw(name);
    assert.equal(JSON.parse(raw).version, CURRENT_VERSION, `${name} is a current-version save`);
    const prepared = save._prepareEnvelopeString(raw);
    assert.equal(prepared.ok, false, `${name} is refused`);
    assert.equal(prepared.reason, 'older_version', `${name} reports older_version`);
  }
});

test('restore backup obeys the supported window: v25 backup refused as older_version while v32 primary reads', async (t) => {
  const { seed, store } = await campaignStore(t);
  const campaignId = 'fnd-save-s6';
  const slot = '3';
  await seed(campaignId, slot, fixture('v25'), 1);
  await seed(campaignId, slot, fixture('v32'), 2);

  const primary = await campaignIo(store, { op: 'read', campaignId, slot });
  assert.equal(primary.ok, true, `v32 primary reads: ${primary.reason || ''}`);
  assert.equal(primary.version, CURRENT_VERSION);

  const backup = await campaignIo(store, { op: 'read', campaignId, slot, backup: true });
  assert.equal(backup.ok, false, 'the v25 backup is refused');
  assert.equal(backup.reason, 'older_version');
  assert.notEqual(backup.reason, 'newer_version');
});
