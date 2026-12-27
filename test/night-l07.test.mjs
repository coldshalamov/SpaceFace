// L07 (NIGHT-2): matching next-sector leases transfer into destination residency
// atomically; tow / changed fit / drops / wrecks reconcile as deltas with one
// release per departing owner; divert releases exactly once at the divert point;
// a cancelled decode is never adopted half-decoded.
//
// Derivation from the live producers (before this packet):
//   Bank (sectorArchetypeBank): one entry per sector manifest, `entry.leases` is a
//     per-sector owner Set, `leaseSector` maps each single-lease owner
//     (charge/crossing/recovery/mission/continue/arrival) to its sector.
//     takeLease acquires the new sector BEFORE dropping the owner's previous one;
//     beginArrival takes 'arrival' before folding charge/crossing/recovery/mission/
//     continue -- all synchronous, so a matching entry never transits zero owners
//     and loadSector's startRun filters resident keys (zero reacquire). Those
//     matching paths were already atomic and are pinned here as parity.
//   Defects fixed: (1) a decode run's queued items were never pruned when the
//     roster changed mid-run (fit change / drop / wreck), so departed keys were
//     still decoded; (2) an approach diverted to another approach released the
//     abandoned approach lease only when the NEW approach finished, retaining it
//     into the new decode and arrival; (3) adoption joined an in-flight approach
//     via `incoming.ready`, which only the renderer caller published -- the sector
//     now publishes its own promise.
//   Residency (sectorResidency.prepareAdventureSector): adoption reuses the
//     approach lease/prepared/hulls objects by identity and loads only
//     cast-minus-prepared keys; arrival divert releases the approach lease sync.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSimulation } from '../src/core/sim.js';
import { world } from '../src/systems/world.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { collectSectorCastSpecs, createSectorArchetypeBank } from '../src/render/sectorArchetypeBank.js';
import { adventureSectorRequests, prepareAdventureSector } from '../src/render/instanceLayer/sectorResidency.js';

const CERES = 'sector_ceres_belt';
const HELIOS = 'sector_helios_prime';
const TETHYS = 'sector_tethys_junction';

async function flushUntil(cond, label) {
  for (let i = 0; i < 200 && !cond(); i += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.ok(cond(), `flushUntil timed out: ${label}`);
}

function pinCounter() {
  const pins = [];
  const unpins = [];
  return {
    pins,
    unpins,
    residency: {
      pinSectorResidency: (sid) => pins.push(sid),
      unpinSectorResidency: (sid) => unpins.push(sid),
      pinnedSectorIds: () => [],
    },
  };
}

function countingBankLoader(gate = null) {
  const calls = [];
  return {
    calls,
    loadItem: async (item) => {
      calls.push(item.key);
      if (gate) await gate.promise;
      return {};
    },
  };
}

function recordingLease({ geometry, material, hold = false } = {}) {
  const calls = [];
  const released = [];
  let active = true;
  let finish = null;
  const gate = hold ? new Promise((resolve) => { finish = resolve; }) : null;
  return {
    calls,
    released,
    finish: (value = null) => finish?.(value),
    lease: {
      isActive: () => active,
      load: async (url, options = {}) => {
        calls.push({ url, slot: options.slot || null });
        if (gate) { await gate; return null; }
        return {
          bounds: { size: [1, 1, 1] },
          primitives: [{ geometry, material, name: url }],
        };
      },
      release: (reason = 'released') => { active = false; released.push(reason); },
    },
  };
}

function makeSim(enterSectorId) {
  const sim = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
  sim.registry.get('world').enterSector(enterSectorId);
  const { state } = sim;
  state.run = { kind: 'adventure' };
  return { sim, state };
}

function spawnPilot(sim, state, fittings = ['wpn_pulse_laser_s', 'mod_mining_laser_s']) {
  const pilot = sim.spawn({
    type: 'ship', pos: { x: 0, z: 0 },
    data: { defId: 'ship_kestrel', fittings },
  });
  pilot.isPlayer = true;
  state.playerId = pilot.id;
  return pilot;
}

const callKeys = (calls) => calls.map(({ url, slot }) => `${url}::${slot}`);
const specKeys = (specs) => specs.map((spec) => `${spec.url}::${spec.slot}`);

// ---------------------------------------------------------------------------------------------
// Bank: (A) matching adoption -- zero reacquire, no zero-owner dip (no unpin), same plan object.
// ---------------------------------------------------------------------------------------------
test('L07 A: bank matching arrival adopts the prefetched lease with zero reacquire and no unpin dip', async () => {
  const { residency, unpins } = pinCounter();
  const bank = createSectorArchetypeBank({ residency, warn: () => {} });
  const loader = countingBankLoader();
  const expected = collectSectorCastSpecs(null, CERES, { includeMode: false }).items.map((item) => item.key);
  assert.ok(expected.length > 10, 'fixture: Ceres cast is non-trivial');

  // 'continue' is the speculative-exempt prefetch owner (warmPaths live path), so the
  // full cast queues deterministically; beginArrival folds it like 'charge'.
  const receipt = await bank.prefetchSector(CERES, {
    owner: 'continue', loadItem: loader.loadItem, concurrency: 4,
  }).ready;
  assert.equal(receipt.requested, expected.length);
  assert.equal(loader.calls.length, expected.length);
  const planBefore = bank.planOf(CERES);
  const unpinsBefore = unpins.length;

  // The live arrival stack (renderer): beginArrival folds 'continue' into 'arrival'
  // after taking 'arrival', then loadSector('arrival') joins the finished run.
  bank.beginArrival(CERES, 1);
  const handle = bank.loadSector(CERES, { owner: 'arrival', loadItem: loader.loadItem, concurrency: 4 });
  await handle.ready;

  assert.equal(loader.calls.length, expected.length, 'matching adoption reacquires nothing');
  assert.equal(bank.planOf(CERES), planBefore, 'the same entry plan is adopted, not rebuilt');
  assert.deepEqual(bank.leaseTable(), { arrival: CERES }, 'continue folded into arrival exactly once');
  assert.equal(unpins.length, unpinsBefore, 'adopted entry never fell to zero owners (no unpin)');
  assert.equal(bank.isSectorLoaded(CERES), true);
});

// ---------------------------------------------------------------------------------------------
// Bank: (B) divert B->C under the same owner releases B once (acquire C first, then drop B,
// one dropLease per departing owner); the abandoned gated run publishes nothing further.
// ---------------------------------------------------------------------------------------------
test('L07 B: bank divert releases the abandoned lease exactly once and folds the survivor', async () => {
  const { residency, unpins } = pinCounter();
  const bank = createSectorArchetypeBank({ residency, warn: () => {} });
  const gate = Promise.withResolvers();
  const loaderB = countingBankLoader(gate);
  const prefetchB = bank.prefetchSector(CERES, {
    owner: 'charge', loadItem: loaderB.loadItem, concurrency: 1,
  });
  await flushUntil(() => loaderB.calls.length === 1, 'B first item in flight');

  const loaderC = countingBankLoader();
  const prefetchC = bank.prefetchSector(HELIOS, {
    owner: 'charge', loadItem: loaderC.loadItem, concurrency: 4,
  });
  assert.deepEqual(bank.leaseTable(), { charge: HELIOS });
  assert.equal(unpins.filter((sid) => sid === CERES).length, 1, 'B lease dropped exactly once at divert');
  await prefetchC.ready;
  assert.ok(loaderC.calls.length > 0);

  bank.beginArrival(HELIOS, 1);
  await bank.loadSector(HELIOS, { owner: 'arrival', loadItem: loaderC.loadItem, concurrency: 4 }).ready;
  assert.deepEqual(bank.leaseTable(), { arrival: HELIOS });
  assert.equal(unpins.filter((sid) => sid === HELIOS).length, 0, 'surviving sector never unpinned');
  assert.equal(unpins.filter((sid) => sid === CERES).length, 1);

  gate.resolve();
  const abandoned = await prefetchB.ready;
  assert.equal(abandoned.aborted, true, 'detached B run settles as aborted');
  assert.equal(loaderB.calls.length, 1, 'abandoned run issues no further decodes after divert');
});

// ---------------------------------------------------------------------------------------------
// Bank: (F) cancel during decode -- handle.cancel() releases the owner once, the gated
// completion is discarded by isActive (nothing publishes), and the arrival re-decodes cleanly.
// ---------------------------------------------------------------------------------------------
test('L07 F: bank cancel during decode publishes nothing and the arrival re-decodes cleanly', async () => {
  const { residency, unpins } = pinCounter();
  const bank = createSectorArchetypeBank({ residency, warn: () => {} });
  const gate = Promise.withResolvers();
  const loader = countingBankLoader(gate);
  const handle = bank.prefetchSector(CERES, {
    owner: 'charge', loadItem: loader.loadItem, concurrency: 1,
  });
  await flushUntil(() => loader.calls.length === 1, 'first decode in flight');

  handle.cancel();
  assert.deepEqual(bank.leaseTable(), {}, 'cancel releases the departing owner');
  assert.equal(unpins.filter((sid) => sid === CERES).length, 1, 'lease dropped exactly once');

  gate.resolve();
  const cancelled = await handle.ready;
  assert.equal(cancelled.aborted, true);
  assert.equal(loader.calls.length, 1, 'cancelled run settles no queued items');

  const expected = collectSectorCastSpecs(null, CERES, { includeMode: false }).items.map((item) => item.key);
  const fresh = countingBankLoader();
  bank.beginArrival(CERES, 2);
  await bank.loadSector(CERES, { owner: 'arrival', loadItem: fresh.loadItem, concurrency: 4 }).ready;
  assert.deepEqual([...fresh.calls].sort(), [...expected].sort(),
    'arrival after cancel decodes the full roster (no half-decoded adoption)');
  assert.deepEqual(bank.leaseTable(), { arrival: CERES });
  assert.equal(bank.isSectorLoaded(CERES), true);
});

// ---------------------------------------------------------------------------------------------
// Bank: (D)+(E) changed fit reconciles as deltas. The mining verb module is removed while
// its cast item is still QUEUED behind a gated lane; at arrival it must never be decoded,
// matching rows decode exactly once, and a later refit acquires only the new key.
// ---------------------------------------------------------------------------------------------
test('L07 D/E: bank changed fit — queued departed key is never decoded, refit acquires only the delta', async () => {
  const { residency } = pinCounter();
  const { sim, state } = makeSim(HELIOS);
  const pilot = spawnPilot(sim, state);
  const bank = createSectorArchetypeBank({ residency, warn: () => {} });

  // Fixture branch (why the delta is the mining verb module, not the pulse gun):
  // ship_kestrel's package is wholeships/kestrel.glb (src/data/ships.js package.file), so
  // authoredPreloadPlanForEntityUncached takes the wholeships/ branch
  // (src/render/partsLibrary.js:1384-1392): weapon fittings never enter the plan there, and
  // only verb-granting modules do. mod_mining_laser_s is such a module (slotType 'mining'
  // in src/data/modules.js); moduleGrantsVerb returns true for every mining module
  // (partsLibrary.js:16292-16297), visibleFittingsForEntity maps it to
  // greebles/greeble_pipes.glb on SOCKET_Mining_Front (MODULE_FIT_PART_BY_SLOT:16303,
  // file pick :16340), and the wholeships branch adds that greeble mount to the plan.
  // Removing mod_mining_laser_s therefore departs exactly that one cast key
  // (greebles/greeble_pipes.glb, slot 'greeble'); removing wpn_pulse_laser_s (the old
  // fixture) departed nothing, because weapons are discarded on this branch.
  // Key-set difference computed through the same derivation the bank uses:
  // collectSectorCastSpecs -> buildOverlayEntries travelling pilot -> addFittedParts ->
  // authoredPrewarmRequestsForEntities -> authoredPreloadPlanForEntity.
  const castBefore = collectSectorCastSpecs(state, CERES, { includeMode: false }).items;
  pilot.data.fittings = ['wpn_pulse_laser_s'];
  const castAfterFit = collectSectorCastSpecs(state, CERES, { includeMode: false }).items;
  pilot.data.fittings = ['wpn_pulse_laser_s', 'mod_mining_laser_s'];
  const afterKeys = new Set(castAfterFit.map((item) => item.key));
  const departed = castBefore.filter((item) => !afterKeys.has(item.key));
  assert.equal(departed.length, 1, 'fixture: removing the mining verb module departs exactly one cast key');
  assert.ok(departed[0].url.endsWith('/greebles/greeble_pipes.glb') && departed[0].slot === 'greeble',
    'fixture: departed key is the mining greeble from the wholeships verb branch');
  const departedKey = departed[0].key;
  // Priority order (sectorArchetypeBank SECTOR_CAST_PRIORITY: player 0, station/gate 1,
  // part 2) puts the travelling pilot hull and the static station/gate rows ahead of the
  // fitted greeble, so at concurrency 1 it is still queued behind the gated first item.
  assert.ok(castBefore.findIndex((item) => item.key === departedKey) > 0,
    'departed key sits behind the first lane item, still queued');

  const gate = Promise.withResolvers();
  const loader = countingBankLoader(gate);
  const prefetch = bank.prefetchSector(CERES, {
    owner: 'continue', state, loadItem: loader.loadItem, concurrency: 1,
  });
  await flushUntil(() => loader.calls.length === 1, 'prefetch lane gated on first item');
  assert.equal(loader.calls[0], castBefore[0].key);

  // Fit changes before arrival; the arrival syncs the roster (departed key leaves the
  // live set) while the lane is still gated.
  pilot.data.fittings = ['wpn_pulse_laser_s'];
  bank.beginArrival(CERES, 1, { state });
  const arrival = bank.loadSector(CERES, { owner: 'arrival', state, loadItem: loader.loadItem, concurrency: 1 });
  gate.resolve();
  await arrival.ready;
  await prefetch.ready;

  assert.equal(loader.calls.filter((key) => key === departedKey).length, 0,
    'departed fit key queued at the fit change is never decoded');
  assert.deepEqual([...loader.calls].sort(), castAfterFit.map((item) => item.key).sort(),
    'every surviving roster row decoded exactly once, nothing else');
  assert.deepEqual(bank.leaseTable(), { arrival: CERES });

  // A later refit acquires only the genuinely new key. Re-fitting the mining verb module
  // returns exactly the departed pipes greeble (castRail === castBefore by construction:
  // same fittings as the prefetch), so the new-key set is {departedKey}, count 1. The old
  // railgun refit named no new key: weapons never enter a wholeships/ plan (above).
  pilot.data.fittings = ['wpn_pulse_laser_s', 'mod_mining_laser_s'];
  const castRail = collectSectorCastSpecs(state, CERES, { includeMode: false }).items;
  const newKeys = castRail.filter((item) => !new Set(castAfterFit.map((i) => i.key)).has(item.key)).map((i) => i.key);
  assert.deepEqual(newKeys, [departedKey], 'fixture: re-fitting the mining module returns exactly the departed key');
  const beforeRefit = loader.calls.length;
  await bank.loadSector(CERES, { owner: 'arrival', state, loadItem: loader.loadItem, concurrency: 4 }).ready;
  assert.deepEqual(loader.calls.slice(beforeRefit).sort(), [...newKeys].sort(),
    'refit decodes only the new fitting key, matching rows untouched');
});

// ---------------------------------------------------------------------------------------------
// Residency: (A) matching adoption reuses lease + prepared by identity; arrival loads
// exactly cast-minus-carried, each adventure key once across both phases (see the
// cross-phase enumeration at the asserts for the 125-adventure/122-url::slot union).
// ---------------------------------------------------------------------------------------------
test('L07 A: residency matching adoption reuses the approach lease object and loads only the delta', async () => {
  const { sim, state } = makeSim(CERES);
  spawnPilot(sim, state);
  const owner = { state, scene: new THREE.Scene(), renderer: {} };
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  const approach = recordingLease({ geometry, material });

  const ready = prepareAdventureSector(owner, HELIOS, {
    approach: true, lease: approach.lease, yieldToMain: async () => {}, prepare: async () => {},
  });
  const approachSector = owner._nextAdventureSector;
  assert.ok(approachSector.ready instanceof Promise,
    'the approach publishes its own ready promise for the adoption join');
  await ready;
  const carriedKeys = new Set(approachSector.prepared);
  const callsAfterApproach = approach.calls.length;
  assert.ok(callsAfterApproach > 0);
  assert.ok(carriedKeys.size > 0);
  // Approach-phase key set, derived by the same call the approach run made internally
  // (adventureSectorRequests -> collectSectorCastSpecs at sectorResidency.js:204) while the
  // world still stands in CERES: static HELIOS cast plus the travelling pilot overlay only
  // (buildOverlayEntries early-returns when sid !== current, sectorArchetypeBank.js:297).
  const approachSpecs = adventureSectorRequests(state, HELIOS);
  assert.deepEqual([...carriedKeys].sort(), approachSpecs.map((spec) => spec.key).sort(),
    'approach prepared set is complete for its cast (the awaited ready published every key)');

  sim.registry.get('world').enterSector(HELIOS);
  const report = await prepareAdventureSector(owner, HELIOS, {
    yieldToMain: async () => {}, prepare: async () => {},
  });
  assert.equal(owner._adventureSector.lease, approachSector.lease, 'adopted lease object is identical');
  assert.deepEqual(approach.released, [], 'adoption alone releases nothing');

  const arrivalSpecs = adventureSectorRequests(state, HELIOS);
  const castKeys = arrivalSpecs.map((spec) => spec.key);
  const expectedDelta = castKeys.filter((key) => !carriedKeys.has(key));
  const arrivalCalls = approach.calls.slice(callsAfterApproach);
  assert.deepEqual(callKeys(arrivalCalls).sort(),
    specKeys(arrivalSpecs.filter((spec) => expectedDelta.includes(spec.key))).sort(),
    'arrival loads exactly the delta keys');
  // Cross-phase enumeration (replaces the old bare uniqueness pin, which conflated two
  // different key universes):
  //  (a) approach/prefetch loads: every approachSpecs adventure key once, via the approach
  //      run's request loop (sectorResidency.js:205 filter on an empty prepared set, then
  //      one lease.load per request at :232-233).
  //  (b) arrival delta loads: arrivalSpecs adventure keys not in the adopted prepared set
  //      (sectorResidency.js:200 awaits incoming.ready, :205 filters cast-minus-prepared;
  //      the test awaited the approach ready above, so prepared is complete at the join).
  //  (c) union: adventure keys (url::slot::live|wreck, adventureRequestKey :19-23) union to
  //      125 including the split hull cast, across 122 distinct url::slot pairs. The gap is
  //      exactly 3 url::slot pairs whose adventure key flips live->wreck between the
  //      approach cast and the arrival cast (arrival adds HELIOS-local wreck/ship sources
  //      for files the approach cast carried as live-only; mergeCastEntry ORs the wreck
  //      flag, sectorArchetypeBank.js:117-127, and freezeCastEntry carries it :128-139).
  //      lease.load takes only url+slot, so each flipped pair legitimately loads its file
  //      once per adventure variant: 125 load calls, 122 distinct url::slot. No union key
  //      is missing — the set-equality pin below catches a missing load, which a bare
  //      distinct-count pin cannot.
  const allKeys = callKeys(approach.calls);
  const loadedSet = new Set(allKeys);
  const urlSlotOf = (spec) => `${spec.url}::${spec.slot}`;
  const adventureUnion = new Set([...approachSpecs, ...arrivalSpecs].map((spec) => spec.key));
  const urlSlotUnion = new Set([...approachSpecs, ...arrivalSpecs].map(urlSlotOf));
  assert.equal(adventureUnion.size, 125, 'adventure-key union literal across approach+arrival');
  assert.equal(urlSlotUnion.size, 122, 'url::slot union literal across approach+arrival');
  assert.deepEqual([...loadedSet].sort(), [...urlSlotUnion].sort(),
    'loaded url::slot set equals the approach+arrival union set (no missing load)');
  assert.equal(allKeys.length, adventureUnion.size,
    'each adventure key loads exactly once across prefetch+arrival (125 calls)');
  const dupUrlSlots = new Set(allKeys.filter((key, i) => allKeys.indexOf(key) !== i));
  assert.equal(dupUrlSlots.size, 3, 'exactly the 3 live->wreck flipped url::slot pairs load twice');
  const advSetsByUrlSlot = (specs) => {
    const byUrlSlot = new Map();
    for (const spec of specs) {
      const urlSlot = urlSlotOf(spec);
      if (!byUrlSlot.has(urlSlot)) byUrlSlot.set(urlSlot, new Set());
      byUrlSlot.get(urlSlot).add(spec.key);
    }
    return byUrlSlot;
  };
  const approachByUrlSlot = advSetsByUrlSlot(approachSpecs);
  const arrivalByUrlSlot = advSetsByUrlSlot(arrivalSpecs);
  const flipped = [...approachByUrlSlot.keys()].filter((urlSlot) => {
    const arrivalSet = arrivalByUrlSlot.get(urlSlot);
    if (!arrivalSet) return false;
    const approachSet = approachByUrlSlot.get(urlSlot);
    return approachSet.size !== arrivalSet.size || [...approachSet].some((key) => !arrivalSet.has(key));
  });
  assert.deepEqual([...dupUrlSlots].sort(), flipped.sort(),
    'repeated url::slot loads are exactly the adventure keys that flipped live->wreck at arrival');
  assert.equal(report.requested, castKeys.length);
  assert.equal(report.carried, castKeys.length - expectedDelta.length);
  assert.equal(report.prepared, report.requested);
});

// ---------------------------------------------------------------------------------------------
test('L07 B: approach divert keeps the prior lease until handoff, then releases once', async () => {
  const { sim, state } = makeSim(CERES);
  const owner = { state, scene: new THREE.Scene(), renderer: {} };
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  const leaseB = recordingLease({ geometry, material, hold: true });
  const leaseC = recordingLease({ geometry, material });

  const readyB = prepareAdventureSector(owner, HELIOS, {
    approach: true, lease: leaseB.lease, yieldToMain: async () => {}, prepare: async () => {},
  });
  assert.equal(owner._nextAdventureSector.report.sectorId, HELIOS);
  assert.deepEqual(leaseB.released, []);

  const readyC = prepareAdventureSector(owner, TETHYS, {
    approach: true, lease: leaseC.lease, yieldToMain: async () => {}, prepare: async () => {},
  });
  assert.deepEqual(leaseB.released, [], 'shared resources survive until the replacement loads');

  const reportC = await readyC;
  assert.equal(reportC.prepared, reportC.requested);
  assert.equal(leaseB.released.length, 1, 'B not released again at C completion');

  leaseB.finish(null);
  const abandonedB = await readyB;
  assert.equal(abandonedB.superseded, true, 'gated B loop settles superseded after the divert');
  assert.equal(leaseB.released.length, 1, 'B underlying lease fired exactly once across divert+settle');

  // C arrival adopts C; B stays released exactly once.
  const sectorC = owner._nextAdventureSector;
  sim.registry.get('world').enterSector(TETHYS);
  const reportArrival = await prepareAdventureSector(owner, TETHYS, {
    yieldToMain: async () => {}, prepare: async () => {},
  });
  assert.equal(owner._adventureSector.lease, sectorC.lease, 'C arrival adopts the C approach lease');
  assert.equal(reportArrival.prepared, reportArrival.requested);
  assert.equal(leaseB.released.length, 1);
  assert.deepEqual(leaseC.released, []);
});

// ---------------------------------------------------------------------------------------------
// Residency: (C) return to B with a tow. B approach (no tow) -> divert C (B released) ->
// tow a fitted ship -> fresh B approach carries the tow delta -> B arrival adopts B2 with
// the full roster prepared, each file/slot once on the B2 lease.
// ---------------------------------------------------------------------------------------------
test('L07 C: residency return to B with a towed fitted ship carries the tow delta on a fresh lease', async () => {
  const { sim, state } = makeSim(HELIOS);
  // Pilot carries no verb module, so the untowed travelling overlay names no fitted
  // greeble; the towed ship's ram plate (below) is then the sole tow delta.
  const pilot = spawnPilot(sim, state, ['wpn_pulse_laser_s']);
  const owner = { state, scene: new THREE.Scene(), renderer: {} };
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();

  const leaseB1 = recordingLease({ geometry, material });
  await prepareAdventureSector(owner, CERES, {
    approach: true, lease: leaseB1.lease, yieldToMain: async () => {}, prepare: async () => {},
  });
  const sectorB1 = owner._nextAdventureSector;
  const castBeforeTow = adventureSectorRequests(state, CERES).map((spec) => spec.key);

  const leaseC = recordingLease({ geometry, material });
  await prepareAdventureSector(owner, TETHYS, {
    approach: true, lease: leaseC.lease, yieldToMain: async () => {}, prepare: async () => {},
  });
  assert.equal(leaseB1.released.length, 1, 'diverted B1 lease released exactly once');

  // Tow a fitted ship now (live tow producer: an active tether line whose far end is a
  // ship body). Fixture branch: buildOverlayEntries travelling bodies
  // (sectorArchetypeBank.js:287-292) inspect each tow end and add its fitted parts via
  // addFittedParts -> authoredPrewarmRequestsForEntities -> authoredPreloadPlanForEntity.
  // The towed kestrel hull/fracture keys duplicate the pilot's, but mod_ram_plate grants
  // a verb (mods.ramDamageDealtMult is in VERB_MODULE_MOD_KEYS, partsLibrary.js:16287;
  // moduleGrantsVerb :16292-16297) with visuals.part greebles/greeble_armor_plates.glb
  // (src/data/modules.js mod_ram_plate), so visibleFittingsForEntity (:16340) names that
  // greeble and the wholeships/ verb branch (:1384-1392) puts it in the plan. Fitted
  // greebles stay out of the static place cast (pinned in
  // test/sector-cast-manifest.test.mjs 'the actual fitted module variant'), so the armor
  // key is absent before the tow and present after: towDelta is exactly that one key.
  // The old fixture towed a jettisoned-cargo payload: its only packaged file,
  // pods/pod_cargo_container.glb (GENERIC_TOW_PACKAGED_PROP, src/data/scenarios/
  // 47aLiveScene.js:44-47, via packagedPropSpec in authoredPrewarmRequestsForEntities),
  // is already in every sector's static cast as the spawnable pod
  // (spawnablePackagedBodyPrewarmFiles, partsLibrary.js:2149), so the tow delta was empty.
  const towShip = sim.spawn({
    type: 'ship', pos: { x: 24, z: 0 },
    data: { defId: 'ship_kestrel', fittings: ['mod_ram_plate'] },
  });
  towShip.homeSectorId = CERES;
  ensureCombatState(state);
  const service = createAttachmentService({
    state, catalog: createCombatCatalog(), bus: sim.bus,
    helpers: { combatPhysics: { createAttachment: (input) => ({ id: input.attachmentId }) } },
  });
  const line = service.create({
    defId: 'tether_standard', ownerId: pilot.id, targetId: towShip.id,
    sourceWorld: { ...pilot.pos }, targetWorld: { ...towShip.pos }, restLength: 24,
  });
  assert.ok(line.ok, line.reason);
  const towSpecs = adventureSectorRequests(state, CERES);
  const castWithTow = towSpecs.map((spec) => spec.key);
  const towDelta = castWithTow.filter((key) => !castBeforeTow.includes(key));
  assert.equal(towDelta.length, 1, 'fixture: the tow names exactly the ram-plate greeble the untowed approach did not');
  const towDeltaSpec = towSpecs.find((spec) => spec.key === towDelta[0]);
  assert.ok(towDeltaSpec.url.endsWith('/greebles/greeble_armor_plates.glb') && towDeltaSpec.slot === 'greeble',
    'fixture: tow delta is the ram plate fitted greeble from the wholeships verb branch');

  const leaseB2 = recordingLease({ geometry, material });
  const approachB2 = await prepareAdventureSector(owner, CERES, {
    approach: true, lease: leaseB2.lease, yieldToMain: async () => {}, prepare: async () => {},
  });
  assert.equal(approachB2.prepared, approachB2.requested);
  const sectorB2 = owner._nextAdventureSector;
  assert.notEqual(sectorB2.lease, sectorB1.lease, 'fresh B2 lease (B1 was released on divert)');
  assert.equal(sectorB2.lease.isActive(), true);
  for (const key of towDelta) assert.ok(sectorB2.prepared.has(key), `tow key prepared on B2: ${key}`);
  assert.equal(leaseB1.released.length, 1, 'B1 still released exactly once after B2 approach');

  const callsAfterApproach = leaseB2.calls.length;
  sim.registry.get('world').enterSector(CERES);
  const reportArrival = await prepareAdventureSector(owner, CERES, {
    yieldToMain: async () => {}, prepare: async () => {},
  });
  assert.equal(owner._adventureSector.lease, sectorB2.lease, 'B arrival adopts B2 by identity');
  const arrivalSpecsB2 = adventureSectorRequests(state, CERES);
  const castAtArrival = arrivalSpecsB2.map((spec) => spec.key);
  assert.equal(reportArrival.requested, castAtArrival.length);
  assert.equal(reportArrival.prepared, reportArrival.requested);
  for (const key of castAtArrival) assert.ok(owner._adventureSector.prepared.has(key), `arrival roster covers ${key}`);
  for (const key of towDelta) assert.ok(owner._adventureSector.prepared.has(key), `tow key survives adoption: ${key}`);
  const arrivalKeys = callKeys(leaseB2.calls.slice(callsAfterApproach));
  assert.equal(new Set(arrivalKeys).size, arrivalKeys.length, 'arrival delta loads each file once');
  // Cross-phase (B2 approach + arrival) pin, same key-universe treatment as residency A:
  // towSpecs is the B2 approach cast (captured above at the same state the B2 run read),
  // arrivalSpecsB2 is the arrival cast. Each adventure key in their union loads exactly
  // once across the two phases; a url::slot whose adventure key flips live->wreck at
  // arrival loads twice by design, so the loaded set is pinned against the url::slot
  // union rather than by bare url::slot uniqueness.
  const allB2Keys = callKeys(leaseB2.calls);
  const b2AdventureUnion = new Set([...towSpecs, ...arrivalSpecsB2].map((spec) => spec.key));
  const b2UrlSlotUnion = new Set([...towSpecs, ...arrivalSpecsB2].map((spec) => `${spec.url}::${spec.slot}`));
  assert.deepEqual([...new Set(allB2Keys)].sort(), [...b2UrlSlotUnion].sort(),
    'B2 loaded url::slot set equals approach+arrival union set (no missing load)');
  assert.equal(allB2Keys.length, b2AdventureUnion.size,
    'B2 lease loads each adventure key exactly once across approach+arrival');
});

// ---------------------------------------------------------------------------------------------
// Residency: (D) changed fit between approach and arrival: new fitting key acquired once
// at arrival, departed fitting key never re-requested at arrival, matching rows carried.
// ---------------------------------------------------------------------------------------------
test('L07 D: residency changed fit between approach and arrival acquires only the new fitting delta', async () => {
  const { sim, state } = makeSim(CERES);
  const pilot = spawnPilot(sim, state);
  const owner = { state, scene: new THREE.Scene(), renderer: {} };
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  const approach = recordingLease({ geometry, material });

  await prepareAdventureSector(owner, HELIOS, {
    approach: true, lease: approach.lease, yieldToMain: async () => {}, prepare: async () => {},
  });
  const carriedKeys = new Set(owner._nextAdventureSector.prepared);
  const callsAfterApproach = approach.calls.length;

  pilot.data.fittings = ['wpn_railgun_m', 'mod_mining_laser_s'];
  sim.registry.get('world').enterSector(HELIOS);
  const castArrival = adventureSectorRequests(state, HELIOS);
  const castKeys = castArrival.map((spec) => spec.key);
  const newKeys = castKeys.filter((key) => !carriedKeys.has(key));
  assert.ok(newKeys.length > 0, 'fixture: the railgun refit names keys the approach did not carry');

  const report = await prepareAdventureSector(owner, HELIOS, {
    yieldToMain: async () => {}, prepare: async () => {},
  });
  const arrivalCalls = approach.calls.slice(callsAfterApproach);
  const arrivalSpecKeys = callKeys(arrivalCalls);
  assert.equal(new Set(arrivalSpecKeys).size, arrivalSpecKeys.length, 'each delta file loads once');
  assert.deepEqual([...arrivalSpecKeys].sort(),
    specKeys(castArrival.filter((spec) => newKeys.includes(spec.key))).sort(),
    'arrival loads exactly the new-fit/reconciled delta');
  assert.equal(report.prepared, report.requested);
  for (const key of castKeys) assert.ok(owner._adventureSector.prepared.has(key));
});

// ---------------------------------------------------------------------------------------------
// Residency: (E) a prefetched entity wrecked/dropped before arrival: its unique cast keys
// depart the arrival roster and are never requested at arrival; surviving rows reconcile.
// ---------------------------------------------------------------------------------------------
test('L07 E: residency wrecked entity departs the arriving roster with no arrival decode for it', async () => {
  const { sim, state } = makeSim(CERES);
  spawnPilot(sim, state);
  const owner = { state, scene: new THREE.Scene(), renderer: {} };
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  const approach = recordingLease({ geometry, material });

  await prepareAdventureSector(owner, HELIOS, {
    approach: true, lease: approach.lease, yieldToMain: async () => {}, prepare: async () => {},
  });
  const carriedKeys = new Set(owner._nextAdventureSector.prepared);
  const callsAfterApproach = approach.calls.length;

  sim.registry.get('world').enterSector(HELIOS);
  // A locally spawned ship whose fitted ram plate is unique to it, then wrecked before
  // the arrival cast is read. Fixture branch: buildOverlayEntries local ships group
  // (sectorArchetypeBank.js:309-319) inspects each local ship and adds its fitted parts;
  // the victim's hull/fracture keys duplicate the pilot kestrel's, but mod_ram_plate
  // grants a verb (mods.ramDamageDealtMult, partsLibrary.js VERB_MODULE_MOD_KEYS:16287)
  // with visuals.part greebles/greeble_armor_plates.glb (src/data/modules.js), so the
  // wholeships/ verb branch (:1384-1392) puts that greeble in its plan, and fitted
  // greebles stay out of the static cast. Wrecking (alive === false) excludes the ship
  // from the local scan (buildOverlayEntries local():300), so exactly that one key
  // departs. The old fixture fitted wpn_railgun_m: weapons never enter a wholeships/
  // plan, so the victim contributed no unique key at all.
  const victim = sim.spawn({
    type: 'ship', pos: { x: 40, z: 0 },
    data: { defId: 'ship_kestrel', fittings: ['mod_ram_plate'] },
  });
  const victimSpecs = adventureSectorRequests(state, HELIOS);
  const castWithVictim = victimSpecs.map((spec) => spec.key);
  victim.alive = false;
  const castAfterWreck = adventureSectorRequests(state, HELIOS).map((spec) => spec.key);
  const departed = castWithVictim.filter((key) => !castAfterWreck.includes(key));
  assert.equal(departed.length, 1, 'fixture: the wrecked ship departs exactly its ram-plate cast key');
  const departedSpec = victimSpecs.find((spec) => spec.key === departed[0]);
  assert.ok(departedSpec.url.endsWith('/greebles/greeble_armor_plates.glb') && departedSpec.slot === 'greeble',
    'fixture: departed key is the ram plate fitted greeble from the wholeships verb branch');

  const report = await prepareAdventureSector(owner, HELIOS, {
    yieldToMain: async () => {}, prepare: async () => {},
  });
  const arrivalKeys = callKeys(approach.calls.slice(callsAfterApproach));
  // Departed adventure keys mapped to the url::slot the lease would have been asked for.
  const departedUrlSlots = departed.map((key) => {
    const spec = victimSpecs.find((row) => row.key === key);
    return `${spec.url}::${spec.slot}`;
  });
  for (const urlSlot of departedUrlSlots) {
    assert.ok(!arrivalKeys.includes(urlSlot), `departed wreck key never requested at arrival: ${urlSlot}`);
  }
  const expectedDelta = castAfterWreck.filter((key) => !carriedKeys.has(key));
  assert.equal(arrivalKeys.length, expectedDelta.length, 'arrival requests reconcile to the surviving roster delta');
  assert.equal(report.requested, castAfterWreck.length);
  assert.equal(report.prepared, report.requested);
});

// ---------------------------------------------------------------------------------------------
// Residency: (F) cancel during decode (divert while the approach load is gated): the
// cancelled approach settles superseded, its lease fires once, and a fresh approach to
// the same sector afterwards decodes cleanly and is adopted (no half-decoded adoption).
// ---------------------------------------------------------------------------------------------
test('L07 F: residency cancel during decode settles superseded once and a fresh approach adopts cleanly', async () => {
  const { sim, state } = makeSim(CERES);
  const owner = { state, scene: new THREE.Scene(), renderer: {} };
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  const held = recordingLease({ geometry, material, hold: true });

  const readyHeld = prepareAdventureSector(owner, HELIOS, {
    approach: true, lease: held.lease, yieldToMain: async () => {}, prepare: async () => {},
  });
  const heldSector = owner._nextAdventureSector;
  assert.ok(heldSector.ready instanceof Promise, 'approach publishes ready for the adoption join');
  assert.equal(heldSector.report.pending, true, 'approach still decoding when cancelled');

  // Arrival at a different sector diverts (cancels) the held approach.
  const destination = recordingLease({ geometry, material });
  const reportCeres = await prepareAdventureSector(owner, CERES, {
    lease: destination.lease, yieldToMain: async () => {}, prepare: async () => {},
  });
  assert.equal(reportCeres.prepared, reportCeres.requested);
  assert.deepEqual(held.released, ['sector-diverted'], 'cancelled approach lease released once at divert');

  held.finish(null);
  const settled = await readyHeld;
  assert.equal(settled.superseded, true);
  assert.equal(held.released.length, 1, 'settling the cancelled approach does not release again');

  // Fresh approach to Helios decodes cleanly and its arrival adopts it whole.
  const fresh = recordingLease({ geometry, material });
  const freshReady = prepareAdventureSector(owner, HELIOS, {
    approach: true, lease: fresh.lease, yieldToMain: async () => {}, prepare: async () => {},
  });
  const freshSector = owner._nextAdventureSector;
  const freshReport = await freshReady;
  assert.equal(freshReport.prepared, freshReport.requested);
  const freshKeys = callKeys(fresh.calls);
  assert.equal(new Set(freshKeys).size, freshKeys.length, 'fresh approach loads each file once');

  sim.registry.get('world').enterSector(HELIOS);
  const arrivalReport = await prepareAdventureSector(owner, HELIOS, {
    yieldToMain: async () => {}, prepare: async () => {},
  });
  assert.equal(owner._adventureSector.lease, freshSector.lease, 'arrival adopts the fresh whole lease');
  assert.equal(arrivalReport.prepared, arrivalReport.requested);
  assert.equal(held.released.length, 1, 'cancelled lease never fires again');
});
