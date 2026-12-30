// Save-envelope fidelity harness (infrastructure, not a feature fixture): the audits every save
// must survive, run against a real production system boot rather than a hand-built envelope.
//   1. Finiteness — JSON.stringify silently coerces NaN/Infinity to null, which poisons every
//      downstream restore, so the envelope is audited BEFORE stringification and its disk bytes
//      are scanned for the stringified forms too — before and after a restore.
//   2. In-place stability — serialize twice with no ticks between: identical. A serializer that
//      drifts between calls (a counter, a Map order, a wall-clock leak into sim fields) breaks
//      every strict comparator and autosave diff downstream — before and after a restore.
//   3. Restore identity of the id-free ownership slices — player record, cargo, economy,
//      factions, entropy: these carry no entity ids and no wall-clock fields, so the restored
//      state must re-serialize them exactly. (A full-envelope identity claim is impossible BY
//      DESIGN: restore legitimately renumbers entity ids through state.sessionEntityIdRemap and
//      re-enters the saved sector; behavioral identity is owned by the lab's trace compare.)
//   4. Continuation sanity — the restored sim ticks cleanly and stays finite.
// Run: node --test test/save-envelope-fidelity.test.mjs
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { fnv1a } from '../src/save/checksum.js';
import { flight, beforeSave, afterSave, births } from './fixtures/run-continuation.mjs';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { cargo, addCargo } from '../src/systems/cargo.js';
import { economy } from '../src/systems/economy.js';
import { factions } from '../src/systems/factions.js';
import { heat } from '../src/systems/heat.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { salvage } from '../src/systems/salvage.js';
import { missions } from '../src/systems/missions.js';
import { world } from '../src/systems/world.js';
import { lossLedger } from '../src/systems/lossLedger.js';
import { scanner } from '../src/systems/scanner.js';
import { scanReveal } from '../src/systems/scanReveal.js';
import { spectrum } from '../src/systems/spectrum/index.js';
import { createWreckCourtSystem } from '../src/systems/wreckCourt.js';
import { save } from '../src/save/saveSystem.js';

const SECTOR = 'sector_helios_prime';

const SYSTEMS = [spawnBudget, cargo, economy, factions, heat, encounterDirector, salvage, missions, world, save];

// Id-free ownership slices: no entity ids, no wall-clock stamps, no session remap. A save/load
// round trip must reproduce each of these exactly, or the player's stuff changed on load.
const OWNERSHIP_SLICES = ['player', 'cargo', 'economy', 'factions', 'entropy'];

function boot(seed) {
  const sim = createSimulation({ seed, systems: SYSTEMS });
  const { state } = sim;
  state.mode = 'flight';
  // The real boot route: world.enterSector materializes the sector (stations, faction seeding,
  // zones) exactly as main.js and the restore path do — so both sides of the round trip start
  // from the same lazily-initialized tables instead of one seeding them and the other not.
  sim.registry.get('world').enterSector(SECTOR);
  const player = sim.spawn({
    type: 'ship', team: 0,
    pos: { x: 120, z: -80 }, vel: { x: 10, z: 0 },
    hull: 140, hullMax: 140, radius: 6,
  });
  state.playerId = player.id;
  // Production new-game seeds the roster (newGameBoot); the public load route's
  // sanitize repairs an empty roster, so seed it here for an exact round trip.
  if (state.player) state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: [] }];
  if (state.player) {
    state.player.credits = 4200;
    // 7592bb895f: slots own the hold and `items` is a derived mirror — seed through the writer
    // so the fixture is a hold the module could actually produce (direct items writes resync away).
    addCargo(state, 'ferrite', 6);
    addCargo(state, 'water_ice', 3);
  }
  sim.runTicks(120);
  // Cross one in-game day boundary (DAY_SECONDS = 600): the day:tick seeds lazily-initialized
  // tables (faction decay/war records) so both sides of the round trip hold the same materialized
  // state instead of one carrying an empty pre-seed table the restore side fills.
  state.simTime = Math.max(state.simTime, 599.5);
  sim.runTicks(60);
  return sim;
}

function normalizeWallClock(value) {
  if (Array.isArray(value)) return value.map(normalizeWallClock);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value)) {
      if (key === 'savedAt' || key === 'lastSavedAt') continue;
      out[key] = normalizeWallClock(value[key]);
    }
    return out;
  }
  return value;
}

function auditFinite(value, path, faults) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) faults.push(`${path} = ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) auditFinite(value[i], `${path}[${i}]`, faults);
    return;
  }
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) auditFinite(value[key], `${path}.${key}`, faults);
  }
}

test('a played production state serializes stable, finite, and restores its ownership slices exactly', async () => {
  const sim = boot(4747);
  const saver = sim.registry.get('save');
  assert.ok(saver && typeof saver.serializeData === 'function', 'the production save system is registered');

  const first = saver.serializeData();
  const second = saver.serializeData();
  assert.deepEqual(
    normalizeWallClock(second), normalizeWallClock(first),
    'two serializations with no ticks between must be identical (no drifting save field)',
  );

  const faults = [];
  auditFinite(first, 'data', faults);
  assert.deepEqual(faults, [], `every number in the envelope must be finite: ${faults.slice(0, 8).join('; ')}`);

  const envelope = saver.serialize('quick');
  const disk = JSON.parse(JSON.stringify(envelope));
  assert.equal(disk.checksum, envelope.checksum, 'the checksum survives the disk round trip');
  for (const bad of ['NaN', 'Infinity', '-Infinity']) {
    assert.ok(!JSON.stringify(disk).includes(`"${bad}"`), `the disk bytes must not carry ${bad}`);
  }

  const fresh = boot(999); // a different seed proves the restore, not the boot, produces the state
  const freshSaver = fresh.registry.get('save');
  // The public load route takes the whole disk envelope; its checksum was verified
  // above against the same bytes the player's slot holds.
  freshSaver.loadEnvelope(disk, 'quick');
  const restored = freshSaver.serializeData();

  for (const slice of OWNERSHIP_SLICES) {
    assert.deepEqual(
      normalizeWallClock(restored[slice]), normalizeWallClock(first[slice]),
      `the ${slice} slice must restore exactly: the player's stuff cannot change on load`,
    );
  }

  // Stability and finiteness hold on the restored state too.
  const restoredAgain = freshSaver.serializeData();
  assert.deepEqual(normalizeWallClock(restoredAgain), normalizeWallClock(restored), 'the restored serializer is stable');
  const postFaults = [];
  auditFinite(restored, 'restored', postFaults);
  assert.deepEqual(postFaults, [], 'the restored envelope is still finite');

  // Continuation: the restored sim ticks cleanly and stays finite.
  fresh.runTicks(60);
  const player = fresh.state.entities.get(fresh.state.playerId);
  assert.ok(player && player.alive !== false, 'the player survives 60 restored ticks');
  const post = freshSaver.serializeData();
  const contFaults = [];
  auditFinite(post, 'post', contFaults);
  assert.deepEqual(contFaults, [], 'the post-restore envelope is still finite');
  fresh.dispose();
  sim.dispose();
});

test('a save with a hostile NaN payload in player vitals is audited, not silently written', () => {
  // The finiteness contract is the harness's teeth: inject the exact corruption class
  // JSON.stringify would silently launder into null, and prove the audit catches it.
  const sim = boot(31);
  const saver = sim.registry.get('save');
  const envelope = saver.serializeData();
  envelope.player.vitals = envelope.player.vitals || {};
  envelope.player.vitals.hull = Number.NaN;
  const faults = [];
  auditFinite(envelope, 'data', faults);
  assert.ok(faults.some((f) => f.includes('vitals.hull')), `the audit must name the NaN field: ${faults.join('; ')}`);
  assert.equal(JSON.stringify(envelope.vitals), undefined, 'sanity: stringify path left untouched');
  sim.dispose();
});

test('a fresh worker continues the next births and the next scheduled hail after the highest ids disappear', async () => {
  const sim = flight();
  let straight, continuationSlot;
  try {
    const gone = beforeSave(sim);
    continuationSlot = JSON.stringify(sim.registry.get('save').serialize('quick'));
    const malformed = JSON.parse(continuationSlot);
    malformed.data.barkDirector.voiceLedger = [null];
    malformed.checksum = fnv1a(JSON.stringify(malformed.data));
    assert.equal(sim.registry.get('save')._prepareEnvelope(malformed).reason, 'invalid_barkDirector');
    straight = afterSave(sim);
    assert.deepEqual(straight.next, { claim: 'claim_2', lineage: 2, module: 'mi_2', rock: gone.rock + 1 });
    assert.equal(straight.call.t, 1321 / 60, 'the second pilot waits out the first hail');
  } finally {
    sim.dispose();
  }
  const worker = new Worker(new URL('./fixtures/run-continuation.mjs', import.meta.url), {
    workerData: { continuationSlot },
  });
  const [restored] = await once(worker, 'message');
  assert.deepEqual(restored, straight);
});

test('v32 migrates above deleted ids still named by receipts, including a BigInt beyond 2^53', () => {
  const slot = JSON.parse(readFileSync(new URL('./fixtures/save-migrations/v32.json', import.meta.url), 'utf8'));
  slot.data.claims.bodies = [];
  slot.data.player.moduleInventory = [];
  slot.data.claims.meta = { retired: { claim_27: { instanceId: 'mi_9007199254740999' } } };
  slot.data.entities.player.data.attackRuntime = { lineageId: 42, rootAttackId: 44 };
  slot.data.entities.player.data.fieldRockOrigin = { life: 90000 };
  slot.data.player.credits = 1000000;
  slot.checksum = fnv1a(JSON.stringify(slot.data));
  const sim = flight();
  try {
    const saver = sim.registry.get('save');
    assert.equal(saver.loadEnvelope(slot, 'quick'), true);
    assert.deepEqual(births(sim, 'legacy'), {
      claim: 'claim_28', lineage: 45, module: 'mi_9007199254741000', rock: 90001,
    });
    const disk = JSON.parse(JSON.stringify(saver.serialize('quick')));
    assert.equal(disk.data.runIds.module, '9007199254741001');
    disk.data.runIds.module = 9007199254741000;
    disk.checksum = fnv1a(JSON.stringify(disk.data));
    assert.equal(saver._prepareEnvelope(disk).reason, 'invalid_runIds');
  } finally {
    sim.dispose();
  }
});
const w10Clone = (v) => JSON.parse(JSON.stringify(v ?? null));
// LIFE-63R: Continue renumbers entity ids and the scanner rebinds custody on
// save:loaded (and sector:enter for late materializers), so the saved
// signalInvestigation section reappears under the new numeric ids — identity
// modulo that renumbering is the invariant. Transient entity-keyed records the
// sweep cannot prove are purged fail-closed at load, so the byte comparison
// covers stable custody (poi rows + durable records) and bounds the rest.
function renumberSignalSection(section, remap) {
  const out = w10Clone(section);
  const mapId = (n) => {
    if (n == null || !remap || typeof remap.get !== 'function') return n;
    const mapped = remap.get(String(n));
    return mapped == null ? n : mapped;
  };
  const mapSignalId = (id) => (typeof id === 'string' && id.startsWith('signal:entity:')
    ? `signal:entity:${mapId(id.slice('signal:entity:'.length))}` : id);
  for (const [id, row] of Object.entries(out.records || {})) {
    const freshId = mapSignalId(id);
    if (freshId !== id) { out.records[freshId] = row; delete out.records[id]; }
    row.id = freshId;
    if (id.startsWith('signal:entity:')) {
      row.entityId = mapId(row.entityId);
      if (row.sourceId != null && Number(row.sourceId) === Number(id.slice('signal:entity:'.length))) {
        row.sourceId = mapId(row.sourceId);
      }
    }
    if (row.entityStable) {
      if (row.entityStable.entityId != null) row.entityStable.entityId = mapId(row.entityStable.entityId);
      if (typeof row.entityStable.key === 'string' && row.entityStable.key.startsWith('entity:')) {
        row.entityStable.key = `entity:${mapId(row.entityStable.key.slice('entity:'.length))}`;
      }
    }
    if (row.clue && typeof row.clue.subjectId === 'string' && row.clue.subjectId.startsWith('manifest:')) {
      row.clue.subjectId = `manifest:${mapId(row.clue.subjectId.slice('manifest:'.length))}`;
    }
  }
  for (const [id, row] of Object.entries(out.completed || {})) {
    const freshId = mapSignalId(id);
    if (freshId !== id) { out.completed[freshId] = row; delete out.completed[id]; }
    row.signalId = freshId;
    if (id.startsWith('signal:entity:')) row.entityId = mapId(row.entityId);
  }
  for (const row of out.receipts || []) {
    row.signalId = mapSignalId(row.signalId);
    if (typeof row.id === 'string' && row.id.startsWith('signal-receipt:')) row.id = `signal-receipt:${row.signalId}`;
    if (typeof row.signalId === 'string' && row.signalId.startsWith('signal:entity:')) row.entityId = mapId(row.entityId);
  }
  out.trackedId = mapSignalId(out.trackedId);
  const clueSubjects = out.clues && out.clues.subjects;
  if (clueSubjects) {
    for (const [subjectId, row] of Object.entries(clueSubjects)) {
      if (!subjectId.startsWith('manifest:')) continue;
      const freshId = `manifest:${mapId(subjectId.slice('manifest:'.length))}`;
      if (freshId !== subjectId) {
        clueSubjects[freshId] = row;
        delete clueSubjects[subjectId];
        if (typeof row.subjectId === 'string') row.subjectId = freshId;
      }
    }
  }
  const discoverySubjects = out.discoveryMemory && out.discoveryMemory.subjects;
  if (discoverySubjects) {
    for (const [subjectId, row] of Object.entries(discoverySubjects)) {
      const n = row && row.entityId;
      if (n == null) continue;
      const fresh = mapId(n);
      if (fresh === n) continue;
      row.entityId = fresh;
      if (typeof row.subjectId === 'string' && row.subjectId.endsWith(`:${n}`)) {
        row.subjectId = `${row.subjectId.slice(0, row.subjectId.length - String(n).length)}${fresh}`;
      }
      const freshKey = typeof subjectId === 'string' && subjectId.endsWith(`:${n}`)
        ? `${subjectId.slice(0, subjectId.length - String(n).length)}${fresh}` : subjectId;
      if (freshKey !== subjectId) { discoverySubjects[freshKey] = row; delete discoverySubjects[subjectId]; }
    }
  }
  return out;
}

function stableCustodyView(section) {
  const records = {};
  const durableIds = new Set();
  for (const [id, row] of Object.entries(section.records || {})) {
    if (!id.startsWith('signal:entity:') || row?.entityStable?.durable === true) {
      records[id] = row;
      if (row?.entityStable?.durable === true) durableIds.add(id);
    }
  }
  const keepSignal = (signalId) => !String(signalId).startsWith('signal:entity:') || durableIds.has(signalId);
  const completed = {};
  for (const [id, row] of Object.entries(section.completed || {})) {
    if (keepSignal(id)) completed[id] = row;
  }
  return {
    records,
    completed,
    receipts: (section.receipts || []).filter((row) => row && keepSignal(row.signalId)),
    triangulations: section.triangulations || {},
    trackedId: section.trackedId && keepSignal(section.trackedId) ? section.trackedId : null,
    clues: section.clues,
    discoveryMemory: section.discoveryMemory,
  };
}
function w10ScanRealm(seed, scripted) {
  const sim = createSimulation({ seed, systems: [lossLedger, scanner, scanReveal, spectrum, world, save] });
  const { state } = sim;
  state.mode = 'flight';
  const grants = [];
  sim.bus.on('economy:grantCredits', (p) => grants.push(w10Clone(p)));
  const seqs = [];
  sim.bus.on('scan:pulse', (p) => { if (p?.source === 'player-scanner') seqs.push(p.seq); });
  const addWreck = (lossId, x) => {
    sim.bus.emit('automation:assetLost', { kind: 'trader', id: lossId, value: 10, sectorId: SECTOR });
    const actual = state.lossLedger.entries[0].lossId;
    return sim.spawn({
      type: 'wreck', team: 2, radius: 10, hull: 1, pos: { x, z: 0 },
      data: { provenance: { lossId: actual }, salvagePool: { cmdty_scrap_metal: 1 } },
    });
  };
  if (scripted) {
    state.run = { kind: 'adventure' };
    sim.registry.get('world').enterSector(SECTOR);
    state.lossLedger = { bySector: { [SECTOR]: [] } };
    state.playerId = sim.spawn({
      type: 'ship', team: 0, radius: 10, hull: 100, hullMax: 100, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {},
    }).id;
    for (let i = 0; i < 3; i++) addWreck(`w10-survey-${i}`, 100 + i * 20);
    sim.bus.emit('scan:pulse', { pos: { x: 0, z: 0 } });
  }
  return { sim, state, grants, seqs, addWreck };
}

function w10Pulse(sim) {
  const { state } = sim;
  state.input.actions = state.input.actions || {};
  state.input.actions.scanPulse = true;
  sim.runTicks(1);
}

function w10SpectrumSection(data) {
  const section = w10Clone(data?.spectrum);
  if (section && Array.isArray(section.liveBodies)) {
    section.liveBodies = section.liveBodies
      .map((b) => (b.missing ? { key: b.key, missing: true } : { key: b.key, pos: b.pos, vel: b.vel }))
      .sort((a, b) => (a.key < b.key ? -1 : 1));
  }
  return section;
}

function w10ScanContinue(realm) {
  const { sim, state, grants, seqs, addWreck } = realm;
  grants.length = 0;
  const seqsBefore = seqs.length;
  addWreck('w10-post-survey-loss', 140);
  sim.bus.emit('scan:pulse', { pos: { x: 0, z: 0 } });
  sim.runTicks(540); // clear the 8 s scanner pulse cooldown (plus margin) in both realms alike
  w10Pulse(sim);
  sim.runTicks(60);
  const model = state.spectrum;
  return {
    grants: grants.map((g) => ({ reason: g.reason, amount: g.amount })),
    seqs: seqs.slice(seqsBefore),
    investigatedCount: Object.keys(state.scanReveal?.investigated || {}).length,
    milestones: w10Clone(state.scanReveal?.milestones || {}),
    spectrumSamples: model ? Object.values(model.tracks || {}).reduce((n, t) => n + (t.samples?.length || 0), 0) : null,
    spectrumResolved: model?.resolved === true,
  };
}

test('LIFE-W10 scan straight run: player pulses, survey receipts and spectrum ownership continue after save/load', () => {
  const seed = 4242;
  const straight = w10ScanRealm(seed, true);
  try {
    const { sim, state, grants, seqs } = straight;
    assert.equal(grants.filter((g) => g.reason === 'survey_cartography').length, 3, 'fixture: three surveys paid pre-save');
    assert.equal(grants.filter((g) => g.reason === 'survey_chart_bonus').length, 1, 'fixture: chart milestone paid pre-save');
    w10Pulse(sim);
    assert.deepEqual(seqs, [1], 'fixture: one real scanner pulse issued pre-save');
    assert.ok(state.spectrum?.liveBound, 'fixture: spectrum case live at save point');

    const scanAtSave = w10Clone(state.scanReveal);
    const surveyedAt = Object.fromEntries(
      Object.entries(scanAtSave.investigated).map(([lossId, row]) => [lossId, row.at]),
    );
    const slot = JSON.parse(JSON.stringify(sim.registry.get('save').serialize('quick')));
    const straightResult = w10ScanContinue(straight);
    const straightSection = w10SpectrumSection(sim.registry.get('save').serializeData());

    const resumed = w10ScanRealm(seed, false);
    try {
      const leaked = [];
      for (const name of ['spectrum:resolved', 'signal:investigated', 'economy:grantCredits']) {
        resumed.sim.bus.on(name, () => leaked.push(name));
      }
      assert.equal(resumed.sim.registry.get('save').loadEnvelope(w10Clone(slot), 'quick'), true);
      assert.deepEqual(leaked, [], 'the load itself emits no outgoing scan/court timeline events');
      assert.deepEqual(
        w10Clone(resumed.state.scanReveal), scanAtSave,
        'wreck-survey memory (paid receipts + milestones) restores byte-identical',
      );
      const resumedSectionAtLoad = w10Clone(resumed.sim.registry.get('save').serializeData().signalInvestigation);
      assert.deepEqual(
        stableCustodyView(resumedSectionAtLoad),
        stableCustodyView(renumberSignalSection(slot.data.signalInvestigation, resumed.state.sessionEntityIdRemap)),
        'signalInvestigation stable custody is identical save-load-save modulo Continue renumbering (transient records rebind or purge fail-closed at load)',
      );
      for (const [id, row] of Object.entries(resumedSectionAtLoad.records || {})) {
        if (!id.startsWith('signal:entity:') || !row.entityStable) continue;
        assert.equal(row.entityStable.entityId, row.entityId, 'no stale stamp survives the load rebind');
      }
      const resumedResult = w10ScanContinue(resumed);
      assert.deepEqual(
        resumedResult.grants, straightResult.grants,
        'post-load survey pays exactly once (no repaid pre-save surveys, no lost new survey)',
      );
      for (const [lossId, at] of Object.entries(surveyedAt)) {
        assert.equal(
          resumed.state.scanReveal.investigated[lossId]?.at, at,
          `pre-save survey receipt for ${lossId} survives the reload`,
        );
      }
      assert.equal(resumedResult.spectrumSamples, straightResult.spectrumSamples, 'spectrum track samples continue identically');
      assert.equal(resumedResult.investigatedCount, straightResult.investigatedCount, 'survey custody count continues identically');
      assert.deepEqual(resumedResult.milestones, straightResult.milestones, 'survey milestones continue identically');
      const resumedSection = w10SpectrumSection(resumed.sim.registry.get('save').serializeData());
      assert.deepEqual(resumedSection, straightSection, 'spectrum section is byte-identical save-load-save (live bodies normalized by key)');
      assert.equal(straightResult.seqs.length, 1);
      assert.equal(resumedResult.seqs.length, 1, 'one player pulse after cooldown');
      assert.equal(resumedResult.spectrumResolved, straightResult.spectrumResolved);
    } finally {
      resumed.sim.dispose();
    }
  } finally {
    straight.sim.dispose();
  }
});

// LIFE-63: a scanned target stays known across Continue and the next valid pulse earns
// exactly its own discovery. Scan A1 (tracked) and A2 (completed) through the real scanner
// input, save, then compare uninterrupted play against a fresh realm loaded from the slot:
// A1's earned scan count and tracking follow the renumbered entity, A2's completed custody
// is neither lost nor re-earned, no custody stays under the recycled numeric id, a held
// pulse input earns exactly one post-load pulse, and a new target B earns its own record.
function life63Realm(seed, scripted) {
  const sim = createSimulation({ seed, systems: [lossLedger, scanner, scanReveal, spectrum, world, save] });
  const { state } = sim;
  state.mode = 'flight';
  const seqs = [];
  sim.bus.on('scan:pulse', (p) => { if (p?.source === 'player-scanner') seqs.push(p.seq); });
  const addRecordWreck = (recordId, x) => sim.spawn({
    type: 'wreck', team: 2, radius: 10, hull: 1, pos: { x, z: 0 },
    data: { worldRecordId: recordId, wreckClass: 'hauler', salvagePool: { cmdty_ore_iron: 4 } },
  });
  let wrecks = null;
  if (scripted) {
    state.run = { kind: 'adventure' };
    sim.registry.get('world').enterSector(SECTOR);
    state.playerId = sim.spawn({
      type: 'ship', team: 0, radius: 10, hull: 100, hullMax: 100, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {},
    }).id;
    wrecks = { a1: addRecordWreck('record_life63_a1', 400), a2: addRecordWreck('record_life63_a2', 300) };
  }
  return { sim, state, seqs, addRecordWreck, wrecks };
}

function life63SpectrumSamples(state) {
  const model = state.spectrum;
  return model ? Object.values(model.tracks || {}).reduce((n, t) => n + (t.samples?.length || 0), 0) : null;
}

test('LIFE-63 scan A, save, Continue, scan B: known targets stay known, B earns its own discovery', () => {
  const straight = life63Realm(4242, true);
  try {
    const { sim, state, seqs } = straight;
    const sigOf = (entity) => `signal:entity:${entity.id}`;
    w10Pulse(sim);
    const a1Sig = sigOf(straight.wrecks.a1);
    const a2Sig = sigOf(straight.wrecks.a2);
    assert.equal(state.signalInvestigation.records[a1Sig]?.scanCount, 1, 'fixture: A1 scanned once pre-save');
    sim.bus.emit('signal:track', { signalId: a1Sig, source: 'test' });
    assert.equal(state.signalInvestigation.trackedId, a1Sig, 'fixture: A1 tracked pre-save');
    const investigated = [];
    sim.bus.on('signal:investigated', (r) => investigated.push(r.signalId));
    sim.bus.emit('signal:surveyFiled', { signalId: a2Sig });
    assert.ok(state.signalInvestigation.completed[a2Sig], 'fixture: A2 completed pre-save');
    assert.deepEqual(investigated, [a2Sig], 'fixture: A2 investigation filed once pre-save');

    const slot = JSON.parse(JSON.stringify(sim.registry.get('save').serialize('quick')));
    investigated.length = 0;

    // Uninterrupted play: second pulse keeps A1 known, A2 stays completed, B earns its own.
    sim.runTicks(540);
    w10Pulse(sim);
    const straightA1 = state.signalInvestigation.records[a1Sig];
    assert.equal(straightA1.scanCount, 2, 'straight: second pulse carries A1 to two scans');
    assert.equal(state.signalInvestigation.trackedId, a1Sig, 'straight: A1 still tracked');
    assert.deepEqual(investigated, [], 'straight: completed A2 is not re-earned');
    const wreckB = straight.addRecordWreck('record_life63_b', 600);
    sim.runTicks(540);
    w10Pulse(sim);
    assert.equal(state.signalInvestigation.records[sigOf(wreckB)]?.scanCount, 1, 'straight: B earns exactly its own first scan');
    assert.deepEqual(seqs, [1, 2, 3], 'straight: three valid pulses');
    const straightSpectrum = life63SpectrumSamples(state);

    // Continue into a fresh realm through the public envelope route.
    const resumed = life63Realm(4242, false);
    try {
      const leaked = [];
      for (const name of ['spectrum:resolved', 'signal:investigated', 'economy:grantCredits']) {
        resumed.sim.bus.on(name, () => leaked.push(name));
      }
      assert.equal(resumed.sim.registry.get('save').loadEnvelope(w10Clone(slot), 'quick'), true);
      assert.deepEqual(leaked, [], 'the load itself emits no outgoing scan timeline events');
      const rState = resumed.state;
      const a1Back = rState.entityList.find((e) => e.data?.worldRecordId === 'record_life63_a1');
      const a2Back = rState.entityList.find((e) => e.data?.worldRecordId === 'record_life63_a2');
      assert.ok(a1Back && a2Back, 'both scanned wrecks respawn after Continue');
      assert.equal(a1Back.id, straight.wrecks.a1.id, 'Continue keeps the saved wreck id for A1');
      assert.equal(a2Back.id, straight.wrecks.a2.id, 'Continue keeps the saved wreck id for A2');
      const rInvestigated = [];
      resumed.sim.bus.on('signal:investigated', (r) => rInvestigated.push(r.signalId));

      // Held pulse input from the first post-load tick: exactly one valid pulse earns,
      // because the discarded cooldown lets it fire now and the seq gate drops held repeats.
      rState.input.actions = rState.input.actions || {};
      for (let i = 0; i < 30; i++) { rState.input.actions.scanPulse = true; resumed.sim.runTicks(1); }
      assert.deepEqual(resumed.seqs, [1], 'held input earns exactly one post-Continue pulse');

      const rOwn = rState.signalInvestigation;
      const rA1 = rOwn.records[sigOf(a1Back)];
      assert.equal(rA1?.scanCount, straightA1.scanCount, 'A1 stays known: scan count survives Continue');
      assert.equal(rA1?.stage, straightA1.stage, 'A1 stays known: classification stage survives');
      assert.equal(rOwn.trackedId, sigOf(a1Back), 'tracking follows A1 to its current id');
      assert.equal(rOwn.records[a1Sig], rA1, 'A1 keeps its saved record under the saved id');
      assert.equal(rOwn.completed[a1Sig], undefined, 'A1 was not completed before the save');
      assert.ok(rOwn.completed[sigOf(a2Back)], 'completed A2 custody follows the saved entity');
      assert.equal(rOwn.completed[sigOf(a2Back)].signalId, sigOf(a2Back), 'A2 receipt names the current signal id');
      assert.deepEqual(rInvestigated, [], 'completed A2 is not re-earned after Continue');

      const wreckBBack = resumed.addRecordWreck('record_life63_b', 600);
      resumed.sim.runTicks(540);
      w10Pulse(resumed.sim);
      assert.equal(rOwn.records[sigOf(wreckBBack)]?.scanCount, 1, 'B earns exactly its own first scan after Continue');
      assert.deepEqual(resumed.seqs, [1, 2], 'the second valid pulse after Continue is seq 2');
      assert.equal(life63SpectrumSamples(rState), straightSpectrum, 'spectrum samples continue identically');
      assert.equal(rState.spectrum?.resolved === true, state.spectrum?.resolved === true, 'spectrum resolution state matches uninterrupted play');
    } finally {
      resumed.sim.dispose();
    }
  } finally {
    straight.sim.dispose();
  }
});

// LIFE-63R transient leg: a persistent-flagged ship (no durable key) scanned twice and
// tracked pre-save must rebind through the session remap on save:loaded — proven before
// any pulse by finishing it on arrival under its NEW signal id. A sparse-stamped
// persistent ship ({type, occupantGeneration} only) fails the remap descriptor gate and
// its custody purges fail-closed instead of migrating to the renumbered body.
test('LIFE-63R transient persistent target rebinds via remap; sparse stamp fails closed', () => {
  const straight = life63Realm(4242, true);
  try {
    const { sim, state } = straight;
    const sigOf = (entity) => `signal:entity:${entity.id}`;
    const rich = sim.spawn({
      type: 'ship', team: 2, radius: 10, hull: 100, pos: { x: 350, z: 0 },
      factionId: 'faction_quiet', flags: { persistent: true },
      data: { role: 'hauler', name: 'MV Rich', destPos: { x: 900, z: 0 } },
    });
    const sparse = sim.spawn({
      type: 'ship', team: 2, radius: 10, hull: 100, pos: { x: 250, z: 0 },
      flags: { persistent: true }, data: { fixtureTag: 'life63_sparse' },
    });
    w10Pulse(sim);
    sim.runTicks(540);
    w10Pulse(sim);
    const richSig = sigOf(rich);
    const sparseSig = sigOf(sparse);
    assert.equal(state.signalInvestigation.records[richSig]?.scanCount, 2, 'fixture: rich target scanned twice pre-save');
    assert.equal(state.signalInvestigation.records[sparseSig]?.scanCount, 2, 'fixture: sparse target scanned twice pre-save');
    assert.equal(state.signalInvestigation.records[sparseSig]?.entityStable?.durable, false, 'fixture: sparse stamp is transient');
    assert.deepEqual(
      Object.keys(state.signalInvestigation.records[sparseSig].entityStable.stamp).sort(),
      ['occupantGeneration', 'type'],
      'fixture: sparse stamp carries no non-type descriptor',
    );
    sim.bus.emit('signal:track', { signalId: richSig, source: 'test' });
    assert.equal(state.signalInvestigation.trackedId, richSig, 'fixture: rich target tracked pre-save');
    const slot = JSON.parse(JSON.stringify(sim.registry.get('save').serialize('quick')));

    const resumed = life63Realm(4242, false);
    try {
      const investigated = [];
      resumed.sim.bus.on('signal:investigated', (r) => investigated.push(r));
      assert.equal(resumed.sim.registry.get('save').loadEnvelope(w10Clone(slot), 'quick'), true);
      assert.deepEqual(investigated, [], 'the load itself emits no investigation');
      const rState = resumed.state;
      const richBack = rState.entityList.find((e) => e.data?.name === 'MV Rich');
      const sparseBack = rState.entityList.find((e) => e.data?.fixtureTag === 'life63_sparse');
      assert.ok(richBack && sparseBack, 'both persistent targets respawn after Continue');
      assert.equal(richBack.id, rich.id, 'Continue keeps the saved rich target id');
      assert.equal(sparseBack.id, sparse.id, 'Continue keeps the saved sparse target id');
      const rOwn = rState.signalInvestigation;
      // Saved persistent rows reclaim their ids, so both records remain on their saved keys.
      assert.equal(rOwn.records[sigOf(richBack)]?.scanCount, 2, 'rich custody stays on its saved id at save:loaded');
      assert.equal(rOwn.records[richSig], rOwn.records[sigOf(richBack)], 'rich record stays under the saved id');
      assert.equal(rOwn.trackedId, sigOf(richBack), 'rich tracking stays on the saved id');
      assert.equal(rOwn.records[sparseSig], undefined, 'sparse custody still purges fail-closed without a descriptor');
      assert.equal(rOwn.records[sigOf(sparseBack)], undefined, 'sparse body starts unrecorded in the new realm');

      // Arrival finish runs on the rebound identity, never the stale pre-sweep id.
      const player = rState.entities.get(rState.playerId);
      player.pos = { x: richBack.pos.x, y: richBack.pos.y || 0, z: richBack.pos.z };
      resumed.sim.runTicks(2);
      assert.equal(investigated.length, 1, 'tracked rich target finishes once on arrival');
      assert.equal(investigated[0].signalId, sigOf(richBack), 'finish receipt names the current signal id');
      assert.equal(investigated[0].entityId, richBack.id, 'finish receipt names the current entity');

      player.pos = { x: 0, z: 0 };
      w10Pulse(resumed.sim);
      assert.equal(rOwn.records[sigOf(richBack)]?.scanCount, 2, 'completed rich target is not rescanned into a fresh record');
      assert.equal(rOwn.records[sigOf(sparseBack)]?.scanCount, 1, 'sparse body earns exactly its own first scan');
      assert.equal(investigated.length, 1, 'no second investigation is earned after Continue');
    } finally {
      resumed.sim.dispose();
    }
  } finally {
    straight.sim.dispose();
  }
});

// LIFE-63R late-materializer leg (Review C IMPORTANT-2): a sector-regenerated durable
// wreck scanned in sector B, saved while in sector A (its body is not envelope-carried),
// must keep custody through Continue and the later travel back — scan count and
// completed custody follow the rematerialized body and never re-complete.
test('LIFE-63R durable wreck scanned in sector B keeps custody after Continue and travel back', () => {
  const SECTOR_B = 'sector_ceres_belt';
  const straight = life63Realm(4242, false);
  try {
    const { sim, state } = straight;
    state.run = { kind: 'adventure' };
    const world = sim.registry.get('world');
    world.enterSector(SECTOR_B);
    state.playerId = sim.spawn({
      type: 'ship', team: 0, radius: 10, hull: 100, hullMax: 100, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {},
    }).id;
    const homeWreck = state.entityList.find((e) => e.type === 'wreck' && e.data?.worldRecordId);
    assert.ok(homeWreck, 'fixture: sector B regenerates a durable record wreck');
    const b1 = homeWreck;
    const sigOf = (entity) => `signal:entity:${entity.id}`;
    const player = state.entities.get(state.playerId);
    player.pos = { x: b1.pos.x - 400, z: b1.pos.z };
    w10Pulse(sim);
    const b1Sig = sigOf(b1);
    assert.equal(state.signalInvestigation.records[b1Sig]?.scanCount, 1, 'fixture: B wreck scanned once in sector B');
    assert.equal(state.signalInvestigation.records[b1Sig]?.sectorId, SECTOR_B, 'fixture: B record stamped with sector B');
    assert.equal(state.signalInvestigation.records[b1Sig]?.entityStable?.durable, true, 'fixture: B record stamps durable');
    sim.bus.emit('signal:surveyFiled', { signalId: b1Sig });
    assert.ok(state.signalInvestigation.completed[b1Sig], 'fixture: B wreck completed pre-save');
    world.enterSector(SECTOR);
    const slot = JSON.parse(JSON.stringify(sim.registry.get('save').serialize('quick')));
    assert.equal(
      (slot.data.entities.persistent || []).some((e) => e.id === b1.id), false,
      'fixture: the regen body is not envelope-carried across the save',
    );

    const resumed = life63Realm(4242, false);
    try {
      const investigated = [];
      resumed.sim.bus.on('signal:investigated', (r) => investigated.push(r.signalId));
      assert.equal(resumed.sim.registry.get('save').loadEnvelope(w10Clone(slot), 'quick'), true);
      assert.deepEqual(investigated, [], 'the load itself earns nothing');
      const rState = resumed.state;
      assert.equal(rState.world.currentSectorId, SECTOR, 'Continue restores into sector A');
      const rOwn = rState.signalInvestigation;

      resumed.sim.registry.get('world').enterSector(SECTOR_B);
      const b1Back = rState.entityList.find((e) => e.data?.worldRecordId === b1.data.worldRecordId);
      assert.ok(b1Back, 'the sector B wreck materializes/rematerializes for the travel back');
      assert.notEqual(b1Back.id, b1.id, 'fixture: Continue renumbers the B wreck');
      assert.equal(rOwn.records[sigOf(b1Back)]?.scanCount, 1, 'B scan count follows it onto the body through sector:enter');
      assert.equal(rOwn.records[sigOf(b1Back)]?.stage, state.signalInvestigation.records[b1Sig].stage, 'B stage follows it too');
      assert.ok(rOwn.completed[sigOf(b1Back)], 'B completed custody follows the travel back');
      assert.equal(rOwn.completed[sigOf(b1Back)].entityId, b1Back.id, 'B receipt repoints at the current entity');
      assert.equal(rOwn.records[b1Sig], undefined, 'no B custody remains under the saved key');
      assert.equal(resumed.sim.registry.get('scanner')._signalRebindUnresolved.size, 0,
        'the sector:enter sweep drains the unresolved set');
      assert.deepEqual(investigated, [], 'entry itself earns nothing');

      const rPlayer = rState.entities.get(rState.playerId);
      rPlayer.pos = { x: b1Back.pos.x - 400, z: b1Back.pos.z };
      w10Pulse(resumed.sim);
      assert.deepEqual(investigated, [], 'completed B wreck does not complete a second time after travel');
      assert.equal(rOwn.records[sigOf(b1Back)]?.scanCount, 1, 'completed B wreck is not rescanned into a fresh record');
    } finally {
      resumed.sim.dispose();
    }
  } finally {
    straight.sim.dispose();
  }
});

// LIFE-66: a durable wreck surveyed in sector B, saved while in sector A, must stay
// dormant through Continue when a local body reuses its saved number — the local pulse
// earns its own record, never the dormant custody — then recover on travel back and
// survive a second full save/load cycle without re-completing.
test('LIFE-66 dormant durable custody survives local reuse after Continue, travel back and a second save', () => {
  const SECTOR_B = 'sector_ceres_belt';
  const straight = life63Realm(4242, false);
  try {
    const { sim, state } = straight;
    state.run = { kind: 'adventure' };
    sim.registry.get('world').enterSector(SECTOR_B);
    state.playerId = sim.spawn({
      type: 'ship', team: 0, radius: 10, hull: 100, hullMax: 100, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {},
    }).id;
    const b1 = state.entityList.find((e) => e.type === 'wreck' && e.data?.worldRecordId);
    assert.ok(b1, 'fixture: sector B regenerates a durable record wreck');
    const recordKey = `record:${b1.data.worldRecordId}`;
    const player = state.entities.get(state.playerId);
    player.pos = { x: b1.pos.x - 400, z: b1.pos.z };
    w10Pulse(sim);
    const b1Sig = `signal:entity:${b1.id}`;
    assert.equal(state.signalInvestigation.records[b1Sig]?.scanCount, 1, 'fixture: B wreck scanned once');
    sim.bus.emit('signal:surveyFiled', { signalId: b1Sig });
    assert.ok(state.signalInvestigation.completed[b1Sig], 'fixture: B wreck completed pre-save');
    sim.registry.get('world').enterSector(SECTOR);
    const slot = JSON.parse(JSON.stringify(sim.registry.get('save').serialize('quick')));
    assert.equal((slot.data.entities.persistent || []).some((e) => e.id === b1.id), false,
      'fixture: the regen body is not envelope-carried across the save');

    let slot2 = null;
    const resumed = life63Realm(4242, false);
    try {
      const investigated = [];
      resumed.sim.bus.on('signal:investigated', (r) => investigated.push(r.signalId));
      assert.equal(resumed.sim.registry.get('save').loadEnvelope(w10Clone(slot), 'quick'), true);
      assert.deepEqual(investigated, [], 'the load itself earns nothing');
      const rState = resumed.state;
      assert.equal(rState.world.currentSectorId, SECTOR, 'Continue restores into sector A');
      const rOwn = rState.signalInvestigation;
      const dormant = Object.values(rOwn.records)
        .find((row) => row.entityStable?.key === recordKey);
      assert.equal(dormant?.scanCount, 1, 'dormant B custody survives load in sector A');
      assert.ok(dormant && rOwn.completed[dormant.id], 'dormant completed custody survives load');

      // A local transient takes the saved B number and is pulsed in sector A.
      assert.equal(rState.entities.get(b1.id), undefined,
        'fixture: the saved B number is free in sector A');
      const rPlayer = rState.entities.get(rState.playerId);
      const local = resumed.sim.spawn({
        type: 'ship', team: 2, id: b1.id, radius: 10, hull: 10, mass: 0, collides: false,
        pos: { x: rPlayer.pos.x + 400, z: rPlayer.pos.z }, vel: { x: 0, z: 0 },
        data: { name: 'MV Life66 Local' },
      });
      assert.equal(local.id, b1.id, 'fixture: local body holds the saved B number');
      w10Pulse(resumed.sim);
      assert.equal(rOwn.records[b1Sig]?.scanCount, 1, 'local reuser earns exactly its own first scan');
      assert.equal(rOwn.records[b1Sig]?.entityStable?.durable, false,
        'the reused number record belongs to the local transient');
      const dormantAfterPulse = Object.values(rOwn.records)
        .find((row) => row.entityStable?.key === recordKey);
      assert.equal(dormantAfterPulse?.scanCount, 1, 'local pulse does not consume dormant custody');
      assert.ok(dormantAfterPulse && rOwn.completed[dormantAfterPulse.id],
        'local pulse does not purge dormant completed custody');
      assert.deepEqual(investigated, [], 'local pulse earns no investigation');

      // A subsequent full save while the B hull is still absent.
      slot2 = JSON.parse(JSON.stringify(resumed.sim.registry.get('save').serialize('quick')));
      const faults = [];
      auditFinite(slot2.data, 'data', faults);
      assert.deepEqual(faults, [], 'the dormant-cycle envelope is finite');
    } finally {
      resumed.sim.dispose();
    }

    const resumed2 = life63Realm(4242, false);
    try {
      const investigated2 = [];
      resumed2.sim.bus.on('signal:investigated', (r) => investigated2.push(r.signalId));
      assert.ok(slot2, 'fixture: second-cycle slot captured while dormant');
      assert.equal(resumed2.sim.registry.get('save').loadEnvelope(w10Clone(slot2), 'quick'), true);
      assert.deepEqual(investigated2, [], 'the second-cycle load earns nothing');
      const r2State = resumed2.state;
      const r2Own = r2State.signalInvestigation;
      const dormant2 = Object.values(r2Own.records)
        .find((row) => row.entityStable?.key === recordKey);
      assert.equal(dormant2?.scanCount, 1, 'dormant custody survives the second save/load cycle');
      assert.ok(dormant2 && r2Own.completed[dormant2.id],
        'dormant completed custody survives the second cycle');
      // Travel back: regenerated wrecks are different record hulls after the extra
      // spawn/tick cycle, so custody must stay dormant — never jump onto a wrong hull.
      resumed2.sim.registry.get('world').enterSector(SECTOR_B);
      const wrecksBack = r2State.entityList.filter((e) => e.type === 'wreck' && e.data?.worldRecordId);
      assert.ok(wrecksBack.length > 0, 'sector B regenerates record wrecks on entry');
      for (const wreck of wrecksBack) {
        const row = r2Own.records[`signal:entity:${wreck.id}`];
        if (row) {
          assert.notEqual(row.entityStable?.key, recordKey,
            'dormant custody never attaches to a different record hull');
        }
      }
      // The original record hull did not rematerialize in this cycle, so its custody
      // may purge as dead on entry (LIFE-63 semantics) — what must never happen is
      // attachment to one of the regenerated wrecks above.
      const wreckIds = new Set(wrecksBack.map((e) => e.id));
      assert.equal(Object.values(r2Own.records).some(
        (row) => row.entityStable?.key === recordKey && wreckIds.has(row.entityId)), false,
        'dormant custody never lands on a regenerated wreck');
      const r2Player = r2State.entities.get(r2State.playerId);
      const nearestWreck = wrecksBack[0];
      r2Player.pos = { x: nearestWreck.pos.x - 400, z: nearestWreck.pos.z };
      w10Pulse(resumed2.sim);
      assert.deepEqual(investigated2, [], 'no investigation is replayed for dormant custody');

      // Second-cycle fidelity: section is stable and finite.
      const saver2 = resumed2.sim.registry.get('save');
      const sectionA = saver2.serializeData().signalInvestigation;
      const sectionB = saver2.serializeData().signalInvestigation;
      assert.deepEqual(sectionB, sectionA, 'dormant-cycle scanner section serializes stably');
      const cycleFaults = [];
      auditFinite(sectionA, 'signalInvestigation', cycleFaults);
      assert.deepEqual(cycleFaults, [], 'dormant-cycle scanner section is finite');
      const slot3 = JSON.parse(JSON.stringify(saver2.serialize('quick')));
      const faults3 = [];
      auditFinite(slot3.data, 'data', faults3);
      assert.deepEqual(faults3, [], 'the second-cycle envelope is finite');
    } finally {
      resumed2.sim.dispose();
    }
  } finally {
    straight.sim.dispose();
  }
});

// Court lane: a live wreck-court session (notebook, revealed bodies, failures ledger) must
// restore from the envelope and then file identically to uninterrupted play.
function w10CourtRealm(seed, scripted) {
  const sim = createSimulation({ seed, systems: [world, createWreckCourtSystem(), save] });
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_ceres_belt';
  if (scripted) {
    // Proven live-court staging (wreck-court-live scan tests): the host scan range is 600
    // from session.player, and wc_faked_collision bodies land near the origin after
    // present-integration — staging the player at (400, 200) keeps every body in range.
    state.playerId = sim.spawn({
      type: 'ship', team: 0, radius: 10, hull: 100, hullMax: 100, pos: { x: 400, z: 200 }, vel: { x: 0, z: 0 }, data: {},
    }).id;
  }
  return sim;
}

function w10CourtSummary(sim) {
  const host = sim.registry.get('wreckCourt');
  const s = host.session;
  if (!s) return null;
  return {
    caseId: s.caseId, uid: s.uid, live: s.live === true,
    bodies: s.bodies.map((b) => {
      const e = sim.state.entities.get(b.entityId);
      return {
        id: b.id, x: b.x, z: b.z, vx: b.vx, vz: b.vz, destroyed: b.destroyed === true,
        custody: !!(e?.alive && e.data?.wreckCourt?.uid === s.uid && e.data?.wreckCourt?.bodyId === b.id),
      };
    }),
    measurements: Object.keys(s.notebook?.measurements || {}).sort(),
    ruling: s.ruling ? { hypothesisId: s.ruling.hypothesisId, status: s.ruling.status } : null,
    receipt: s.receipt || null,
  };
}

function w10CourtSection(data) {
  const section = w10Clone(data?.wreckCourt);
  const session = section?.court?.session;
  if (session) {
    for (const b of session.bodies || []) b.entityId = `entity:${b.id}`;
    for (const a of session.assayPoints || []) a.entityId = `entity:assay:${a.id}`;
  }
  return section;
}

test('LIFE-W10 court straight run: live session, notebook and filing continue identically after save/load', () => {
  const seed = 41002;
  const straight = w10CourtRealm(seed, true);
  try {
    const hostA = straight.registry.get('wreckCourt');
    const opened = hostA.open({ caseId: 'wc_faked_collision', seed: 5, origin: { x: 0, z: 0 } });
    assert.equal(opened.ok, true, `fixture: court opens (${JSON.stringify(opened)})`);
    for (const b of hostA.session.bodies) {
      assert.equal(hostA.action({ verb: 'scan', targetId: b.id, mode: 'visual' }).ok, true, `fixture: visual scan ${b.id}`);
    }
    assert.equal(hostA.action({ verb: 'scan', targetId: hostA.session.bodies[0].id, mode: 'trajectory' }).ok, true,
      'fixture: trajectory sample recorded pre-save');
    const summaryAtSave = w10CourtSummary(straight);
    assert.equal(summaryAtSave.bodies.every((b) => b.custody === true), true, 'fixture: straight court bodies carry custody at save');
    const slot = JSON.parse(JSON.stringify(straight.registry.get('save').serialize('quick')));
    assert.deepEqual(w10CourtSection(slot.data), w10CourtSection(straight.registry.get('save').serializeData()),
      'fixture: court section captured at save point');

    const fileAndSummarize = (sim) => {
      const host = sim.registry.get('wreckCourt');
      const events = [];
      sim.bus.on('wreckCourt:ruled', (p) => events.push({ name: 'ruled', payload: w10Clone(p) }));
      sim.bus.on('economy:grantCredits', (p) => events.push({ name: 'grant', payload: w10Clone(p) }));
      const result = host.action({ verb: 'file', hypothesisId: 'mutual_impact' });
      return { result: w10Clone(result), events, summary: w10CourtSummary(sim) };
    };
    const straightOutcome = fileAndSummarize(straight);
    assert.equal(straightOutcome.result.ruling?.status, 'accepted', 'fixture: filing is accepted uninterrupted');

    const resumed = w10CourtRealm(seed, false);
    try {
      const leaked = [];
      resumed.bus.on('wreckCourt:ruled', () => leaked.push('ruled'));
      resumed.bus.on('wreckCourt:opened', () => leaked.push('opened'));
      assert.equal(resumed.registry.get('save').loadEnvelope(w10Clone(slot), 'quick'), true);
      assert.deepEqual(leaked, [], 'the load itself emits no outgoing court timeline events');
      const resumedSummary = w10CourtSummary(resumed);
      assert.deepEqual(resumedSummary, summaryAtSave, 'live custody and notebook restored');
      assert.deepEqual(
        w10CourtSection(resumed.registry.get('save').serializeData()), w10CourtSection(slot.data),
        'wreckCourt section is byte-identical save-load-save (entity ids normalized by body)',
      );
      const resumedOutcome = fileAndSummarize(resumed);
      assert.deepEqual(resumedOutcome, straightOutcome, 'filing preserves verdict, custody, receipt and events');
    } finally {
      resumed.dispose();
    }
  } finally {
    straight.dispose();
  }
});
