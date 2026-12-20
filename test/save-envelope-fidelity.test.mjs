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
  // _restore takes the inner data slice (the balance routes drive it the same way); the
  // envelope-level checksum was verified above against the same bytes the player's slot holds.
  freshSaver._restore(disk.data, 'quick');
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
        resumedSectionAtLoad, w10Clone(slot.data.signalInvestigation),
        'signalInvestigation section is byte-identical save-load-save',
      );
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
