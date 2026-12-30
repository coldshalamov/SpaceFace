// fh2-converge-save-survives-the-deletes: a save written before the converge deletes still
// loads into the new build. The fixture (test/fixtures/saves/converge-old-save.json) is the
// committed frozen-v31 save stamped with the keys/sections those deletes removed — retired
// Swarm Hangar ranks (rerolls + the five stat tracks), the old photo-filter settings key,
// the legacy Adventure runtime profile keys, and the removed simCore flag overrides — then
// re-sealed. It loads through the real chain (parse -> checksum -> migrate -> normalize,
// the _prepareEnvelopeString lane the fixture ladder uses); the settings stamps then go
// through the live restore lane (_restoreSettings/sanitizeRestoredSettings), and the hangar
// through its live reader (migrateHangar). Removed keys are ignored or dropped by their
// readers, never thrown on and never resurrected; earned bounty, service-mark ranks and the
// unfinished Tethys heist offer come through unchanged.
// Run: node --test test/save-survives-converge-deletes.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createGameState } from '../src/core/gameState.js';
import { migrateHangar, oldHangarCredit } from '../src/data/swarmHangar.js';
import {
  PQ019C_HEIST_STATION_ID, PQ019C_HEIST_TAG, PQ019C_HEIST_TYPE, buildHeistOffer,
} from '../src/data/heistMission.js';
import { save } from '../src/save/saveSystem.js';
import { normalizeMissionSavePayload } from '../src/save/slotCard.js';

// Section validation reads the save owner's live state (registered random streams).
if (!save.state) save.state = createGameState(47);

const fixtureUrl = new URL('./fixtures/saves/converge-old-save.json', import.meta.url);
const clone = (value) => JSON.parse(JSON.stringify(value));

function loadFixture() {
  const raw = readFileSync(fixtureUrl, 'utf8');
  const envelope = JSON.parse(raw);
  assert.equal(envelope.fmt, 'spaceface-save', 'fixture is a save envelope');
  assert.equal(envelope.version, 31, 'fixture is the pre-delete v31 save it claims to be');
  const prepared = save._prepareEnvelopeString(raw);
  assert.equal(prepared.ok, true, `old save must prepare: ${prepared.reason || ''}`);
  assert.equal(prepared.version, 31, 'prepare reports the version it migrated from');
  return { envelope, prepared };
}

test('the old save loads and nothing earned is lost', () => {
  const { envelope, prepared } = loadFixture();
  assert.equal(prepared.data.player.credits, envelope.data.player.credits,
    'wallet credits survive the converge deletes');
  assert.deepEqual(prepared.data.cargo.items, envelope.data.cargo.items,
    'cargo items survive the converge deletes');
  assert.ok(Number.isFinite(prepared.data.entities.player.pos.x)
    && Number.isFinite(prepared.data.entities.player.pos.z), 'player position lands sane');
});

test('retired hangar ranks stay as service marks and the bounty is unchanged', () => {
  const { envelope, prepared } = loadFixture();
  assert.deepEqual(prepared.data.hangar, envelope.data.hangar,
    'the hangar section survives prepare verbatim');
  const hangar = migrateHangar(prepared.data.hangar);
  assert.equal(hangar.bounty, 4242, 'hangar bounty is unchanged');
  assert.deepEqual(hangar.ranks, {
    plating: 2, shield: 1, war_chest: 4, broker: 2, magnet: 3, rerolls: 3,
  }, 'rerolls and the five retired stat tracks stay as service marks; the unknown rank is dropped');
  assert.equal(oldHangarCredit(prepared.data.hangar), 4242 + 400 + 15 * 500,
    'the balance, the bought ship and the paid ranks all count as Scrap');
  assert.deepEqual(hangar.ownedHulls, ['ship_kestrel'], 'owned hulls survive');
});

test('the unfinished Tethys heist offer survives on its board', () => {
  const { envelope, prepared } = loadFixture();
  const payload = normalizeMissionSavePayload(prepared.data.missions);
  const board = payload.boards && payload.boards[PQ019C_HEIST_STATION_ID];
  assert.ok(Array.isArray(board), 'the Tethys board exists after load');
  const offer = board.find((row) => row && row.id === 'heist_tethys_capsule_run');
  assert.ok(offer, 'the heist offer is still posted');
  assert.equal(offer.type, PQ019C_HEIST_TYPE);
  assert.equal(offer.heistTag, PQ019C_HEIST_TAG);
  const saved = envelope.data.missions.boards[PQ019C_HEIST_STATION_ID].find(row => row?.id === offer.id);
  assert.deepEqual(offer, saved, 'all terms and instructions survive exactly as posted in v31');

  // New postings describe the yard shortcut and the Concord buoys. Match
  // the original copy only in those two places when comparing contract terms.
  const current = buildHeistOffer({ epoch: 0 });
  assert.deepEqual(offer, {
    ...current,
    description: saved.description,
    params: { ...current.params, methods: [saved.params.methods[0], ...current.params.methods.slice(1)] },
  }, 'the original heist still has the same terms as a new posting');
});

test('removed settings keys are ignored or dropped, never thrown on or resurrected', () => {
  const { prepared } = loadFixture();
  // The stamps land in the prepared candidate untouched (prepare does not read settings).
  assert.equal(prepared.data.settings.video.photoFilters, false, 'old photo-filter key is in the fixture');
  assert.equal(prepared.data.settings.gameplay.runtimeProfile, 'legacy-profile');
  assert.ok(prepared.data.settings.gameplay.simCore
    && prepared.data.settings.gameplay.simCore.telemetryDemand === false,
  'old simCore flag overrides are in the fixture');

  const originalState = save.state;
  save.state = createGameState(47);
  let thrown = null;
  try {
    save._restoreSettings(clone(prepared.data.settings));
  } catch (err) {
    thrown = err;
  }
  const restored = save.state.settings;
  save.state = originalState;
  assert.equal(thrown, null, `restore must not throw on removed keys: ${thrown && thrown.message}`);
  // Legacy profile/runtime keys are deleted by the sanitizer, not restored.
  assert.equal(restored.gameplay.runtimeProfile, undefined, 'legacy runtime profile is dropped');
  assert.equal(restored.gameplay.flightBackend, undefined, 'legacy flight backend is dropped');
  assert.equal(restored.video.photoFilters, undefined, 'old photo-filter key is dropped, not resurrected');
  assert.equal(restored.gameplay.simCore, undefined, 'removed simCore flag overrides are dropped, not resurrected');
  // Stale stored backend names never steer the restored run.
  assert.equal(restored.gameplay.physicsBackend, 'rapier-dynamic');
  assert.equal(restored.gameplay.aiBackend, 'sg06-tactical');
  // Current sections land sane alongside the ignored old keys.
  assert.equal(typeof restored.video.bloom, 'boolean', 'video section is sane');
  assert.equal(typeof restored.gameplay.autosaveIntervalS, 'number', 'gameplay section is sane');
});
