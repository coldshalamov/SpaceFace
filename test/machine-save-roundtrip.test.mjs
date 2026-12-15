// SAVE-SAFETY-1: real machine captures must enter through HEAD's real envelope validation and
// migration chain, re-save at the current version, and reload without losing the player's owned
// state. Full raw-envelope identity is intentionally not asserted here: restore re-enters the
// sector and can renumber session entity ids, while wall-clock/offline receipts are time-derived.
// The exact player-ownership slices carry neither ids nor wall-clock stamps and must be identical.
// Run: node --test test/machine-save-roundtrip.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { decodeSaveEnvelopeText, restorePrepareSaveJsonAsync } from '../src/save/saveWorker.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';

const FIXTURES = [
  { file: 'v11-primary.json', version: 11, encoding: 'plain' },
  { file: 'v14-primary.json', version: 14, encoding: 'plain' },
  { file: 'v26-gzip-primary.json', version: 26, encoding: 'gzip' },
];
const OWNERSHIP_SLICES = ['player', 'cargo', 'economy', 'factions'];

function normalizeWallClock(value) {
  if (Array.isArray(value)) return value.map(normalizeWallClock);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, child] of Object.entries(value)) {
      if ((key === 'savedAt' || key === 'lastSavedAt') && typeof child === 'string') continue;
      out[key] = normalizeWallClock(child);
    }
    return out;
  }
  return value;
}

function fixturePath(file) {
  return path.resolve('test/fixtures/saves/machine', file);
}

function productionRuntime(seed) {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed });
  const errors = [];
  runtime.bus.on('save:error', (payload) => errors.push(payload));
  return { runtime, errors, saver: runtime.getSystem('save') };
}

async function readEnvelope(file) {
  const raw = fs.readFileSync(fixturePath(file), 'utf8');
  const decoded = await decodeSaveEnvelopeText(raw);
  assert.equal(decoded.ok, true, `${file}: stored envelope must decode through the gzip-aware load lane`);
  const prepared = await restorePrepareSaveJsonAsync(raw, CURRENT_VERSION);
  return { raw, envelope: JSON.parse(decoded.text), prepared };
}

for (const fixture of FIXTURES) {
  if (fixture.version < 26) {
    test(`machine ${fixture.file} is refused before restore outside the supported window`, async () => {
      const { envelope, prepared } = await readEnvelope(fixture.file);
      assert.equal(envelope.version, fixture.version);
      assert.equal(prepared.ok, false);
      assert.equal(prepared.reason, 'older_version');
    });
    continue;
  }
  test(`machine ${fixture.file} loads, re-saves, and reloads with ownership state intact`, async () => {
    const { envelope, prepared } = await readEnvelope(fixture.file);
    assert.equal(envelope.version, fixture.version);
    assert.equal(prepared.ok, true);
    assert.equal(prepared.version, fixture.version);
    if (fixture.encoding === 'gzip') assert.equal(envelope.fmt, 'spaceface-save');
    else assert.equal(envelope.fmt, 'spaceface-save');

    const first = productionRuntime(4242);
    let firstEnvelope;
    try {
      assert.equal(first.saver.loadEnvelope(envelope, 'machine-copy'), true, `${fixture.file}: production restore must succeed`);
      assert.deepEqual(first.errors, [], 'the restore must not publish a save error');
      const player = first.runtime.state.entities.get(first.runtime.state.playerId);
      assert.ok(player && player.alive !== false, 'the restored player entity is live');
      assert.ok(Number.isFinite(player.pos.x) && Number.isFinite(player.pos.z), 'the restored player pose is finite');
      assert.ok(Number.isFinite(player.hull) && player.hull > 0, 'the restored player hull is usable');

      const stableA = normalizeWallClock(first.saver.serializeData());
      const stableB = normalizeWallClock(first.saver.serializeData());
      assert.deepEqual(stableB, stableA, 'serializing twice without a tick must not drift');
      firstEnvelope = first.saver.serialize('machine-roundtrip');
      assert.equal(firstEnvelope.version, CURRENT_VERSION, 'the write is stamped at HEAD');
    } finally {
      first.runtime.dispose();
    }

    const second = productionRuntime(4242);
    try {
      assert.equal(second.saver.loadEnvelope(firstEnvelope, 'machine-roundtrip'), true, 'the re-saved envelope must load again');
      assert.deepEqual(second.errors, [], 'the reload must not publish a save error');
      const before = normalizeWallClock(firstEnvelope.data);
      const after = normalizeWallClock(second.saver.serializeData());
      for (const slice of OWNERSHIP_SLICES) {
        assert.deepEqual(after[slice], before[slice], `${fixture.file}: ${slice} must survive load→save→load exactly`);
      }
      const player = second.runtime.state.entities.get(second.runtime.state.playerId);
      assert.ok(player && player.alive !== false, 'the reloaded player entity is live');
      assert.equal(player.hull, before.entities.player.hull, 'player hull survives the second restore');
      assert.equal(player.cap, before.entities.player.cap, 'player energy survives the second restore');
    } finally {
      second.runtime.dispose();
    }
  });
}
