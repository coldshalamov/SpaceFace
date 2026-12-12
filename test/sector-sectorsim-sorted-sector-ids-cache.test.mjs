// fh2-sector-sectorsim-sorted-sector-ids-cache — field advances reuse the frozen
// load-time sorted sector-id list instead of re-mapping/re-sorting SECTORS per step.
// Explicit caller lists keep sorted-copy semantics; full-field detection unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';

import { SECTORS, SECTOR_BY_ID, SORTED_SECTOR_IDS } from '../src/data/sectors.js';
import { createGameState } from '../src/core/gameState.js';
import { sectorSim } from '../src/systems/sectorSim.js';

const EXPECTED_SORTED = SECTORS.map((s) => s.id).sort((a, b) => a.localeCompare(b));

function makeCtx(seed = 42) {
  const state = createGameState(seed);
  state.meta.seed = seed;
  state.world.currentSectorId = 'sector_helios_prime';
  for (const s of SECTORS) state.world.sectors[s.id] = { ...s, owner: s.factionId };
  const emitLog = [];
  const bus = {
    emit(event, payload) { emitLog.push({ event, payload }); },
    on() {}, off() {}, once() {}, queue() {}, flush() {}, clear() {},
  };
  const registry = {
    get(name) {
      if (name === 'factions') return { addOffscreenTension() {}, contestedSectorFor() { return null; } };
      if (name === 'automation') return { offscreenRiskPass() { return 0; } };
      return null;
    },
  };
  return { state, bus, emitLog, registry, helpers: {} };
}

function boot(ctx) {
  sectorSim.state = ctx.state;
  sectorSim.bus = ctx.bus;
  sectorSim.helpers = ctx.helpers;
  sectorSim.registry = ctx.registry;
  sectorSim._graph = null;
  sectorSim.newGame();
  ctx.emitLog.length = 0;
  return sectorSim;
}

test('SORTED_SECTOR_IDS is frozen, complete and localeCompare-sorted', () => {
  assert.deepEqual([...SORTED_SECTOR_IDS], EXPECTED_SORTED);
  assert.equal(SORTED_SECTOR_IDS.length, SECTORS.length);
  assert.equal(new Set(SORTED_SECTOR_IDS).size, SECTORS.length);
  assert.ok(Object.isFrozen(SORTED_SECTOR_IDS));
  assert.throws(() => SORTED_SECTOR_IDS.push('sector_nope'), TypeError);
  assert.throws(() => SORTED_SECTOR_IDS.sort(), TypeError);
  for (const id of SORTED_SECTOR_IDS) assert.ok(SECTOR_BY_ID.has(id), id);
});

test('day advances emit the identical frozen list — zero re-sorted copies at the producer', () => {
  const ctx = makeCtx(42);
  boot(ctx);
  ctx.state.simTime = 600;
  sectorSim._advanceModel(1, 'test');
  ctx.state.simTime = 1200;
  sectorSim._advanceModel(1, 'test');
  ctx.state.simTime = 1800;
  sectorSim._advanceModel(1, 'test');

  const payloads = ctx.emitLog
    .filter((e) => e.event === 'sectorsim:embodiment')
    .map((e) => e.payload);
  assert.ok(payloads.length >= 2, 'each day advance crosses an epoch quantum and emits');
  // Named count: every emitted full-field payload carries the same frozen reference.
  const reused = payloads.filter((p) => p.sectorIds === SORTED_SECTOR_IDS).length;
  assert.equal(reused, payloads.length);
  for (const p of payloads) {
    assert.equal(p.fullField, true);
    assert.deepEqual([...p.sectorIds], EXPECTED_SORTED);
  }
  // Cache survives repeated advances untouched.
  assert.deepEqual([...SORTED_SECTOR_IDS], EXPECTED_SORTED);
});

test('null/empty sectorIds resolve to the full field with the frozen list', () => {
  const ctx = makeCtx(42);
  boot(ctx);
  const full = sectorSim._projectAndEmitEmbodiment({ source: 'manual', sectorIds: null });
  assert.equal(full.fullField, true);
  const empty = sectorSim._projectAndEmitEmbodiment({ source: 'manual', sectorIds: [] });
  assert.equal(empty.fullField, true);
  assert.equal(empty.digest, full.digest);
});

test('explicit lists keep sorted-copy semantics and never mutate the caller array', () => {
  const ctx = makeCtx(42);
  boot(ctx);
  const subset = ['sector_tethys_junction', 'sector_ceres_belt'];
  const subsetBefore = subset.slice();
  const r = sectorSim._projectAndEmitEmbodiment({ source: 'explicit_subset', sectorIds: subset });
  assert.equal(r.fullField, false);
  assert.deepEqual(subset, subsetBefore, 'caller array order untouched');
  const payload = ctx.emitLog.filter((e) => e.event === 'sectorsim:embodiment').at(-1).payload;
  assert.deepEqual(payload.sectorIds, ['sector_ceres_belt', 'sector_tethys_junction']);
  assert.notEqual(payload.sectorIds, subset);
  assert.notEqual(payload.sectorIds, SORTED_SECTOR_IDS);
});

test('explicit reversed full list still detects full field', () => {
  const ctx = makeCtx(42);
  boot(ctx);
  const reversed = [...SORTED_SECTOR_IDS].reverse();
  const before = reversed.slice();
  const r = sectorSim._projectAndEmitEmbodiment({ source: 'explicit_full', sectorIds: reversed });
  assert.equal(r.fullField, true);
  assert.deepEqual(reversed, before, 'caller array order untouched');
  const payload = ctx.emitLog.filter((e) => e.event === 'sectorsim:embodiment').at(-1).payload;
  assert.deepEqual(payload.sectorIds, EXPECTED_SORTED);
});

test('explicit stale ids pass through sorted and project nothing, as before', () => {
  const ctx = makeCtx(42);
  boot(ctx);
  const input = ['sector_gone_missing', 'sector_ceres_belt'];
  const r = sectorSim._projectAndEmitEmbodiment({ source: 'explicit_stale', sectorIds: input });
  assert.equal(r.fullField, false);
  assert.deepEqual(input, ['sector_gone_missing', 'sector_ceres_belt']);
  const payload = ctx.emitLog.filter((e) => e.event === 'sectorsim:embodiment').at(-1).payload;
  assert.deepEqual(payload.sectorIds, ['sector_ceres_belt', 'sector_gone_missing']);
  assert.ok(payload.intents.length > 0);
  assert.ok(payload.intents.every((i) => i.sectorId === 'sector_ceres_belt'));
});
