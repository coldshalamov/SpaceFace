import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSimulation } from '../src/core/sim.js';
import { world } from '../src/systems/world.js';
import { levelStackFor, enemyHullFiles } from '../src/render/contentManifest.js';
import { collectSectorCastSpecs, resolveSectorCastItemLoadSpec } from '../src/render/sectorArchetypeBank.js';
import { authoredPrewarmRequestsForEntities } from '../src/render/partsLibrary.js';
import { packagedDecodeFileForEntity } from '../src/render/load/warmShared.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { render } from '../src/render/renderer.js';
import { getLoadSession } from '../src/core/loadSession.js';
import { adventureRequestKey, adventureSectorRequests, prepareAdventureSector, stageGateArrival } from '../src/render/instanceLayer/sectorResidency.js';
import { makeCanopyMaterial } from '../src/render/assetLoader.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';

test('live gate arrival adopts the destination once on the matching world frame, regardless of wire order', () => {
  const sectorId = 'sector_ceres_belt';
  const { flat } = projectBridgeEvent('sector:enter', {
    sectorId, gateArrival: true, continuous: false, enterEpoch: 7,
  });
  assert.equal(flat.gateArrival, true);
  assert.equal(flat.continuous, false, 'routing the picture cannot change physical travel');
  const world = { currentSectorId: 'sector_helios_prime', enterSerial: 6 };
  const owner = { state: { world, run: { kind: 'adventure' }, mode: 'flight', render: {} } };
  const entries = [];
  const enter = (...args) => entries.push(args);
  stageGateArrival(owner, flat, enter);
  owner._pendingGateArrival();
  world.currentSectorId = sectorId;
  owner._pendingGateArrival();
  assert.equal(entries.length, 0);
  world.enterSerial = 7;
  owner._pendingGateArrival();
  assert.equal(owner._pendingGateArrival, null);
  assert.deepEqual(entries, [[flat, 'sector:enter', true]]);
  stageGateArrival(owner, flat, enter);
  world.enterSerial++;
  owner._pendingGateArrival();
  assert.equal(entries.length, 1, 'superseded event dropped');
  assert.equal(owner._pendingGateArrival, null);
});

test('Ceres leases the spawn, traffic, patrol, encounter, salvage and station cast until Helios is ready', async () => {
  const sim = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
  const { state } = sim;
  const owner = { state, scene: new THREE.Scene() };
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  const staged = new Set(), released = [], encounters = [];
  let finish;
  const last = new Promise(resolve => { finish = resolve; });
  const start = (sectorId, approach = false) => {
    if (!approach) sim.registry.get('world').enterSector(sectorId);
    const lease = {
      isActive: () => !released.includes(sectorId),
      load: async url => ({ bounds: { size: [1, 1, 1] }, primitives: [{ geometry, material, name: url }] }),
      release: () => released.push(sectorId),
    };
    return prepareAdventureSector(owner, sectorId, {
      lease, approach, yieldToMain: async () => {},
      prepare: async (_, [root, picture]) => {
        if (root.userData.openingWarmExemplar) return;
        if (root.userData.solstice) {
          encounters.push(root);
          return;
        }
        assert.equal(picture.userData.admissionStandInHull, true);
        assert.equal(root.children[0].geometry, geometry);
        staged.add(root.children[0].name);
        if (sectorId === 'sector_helios_prime') await last;
      },
    });
  };
  const sectorId = 'sector_ceres_belt';
  const ready = start(sectorId);
  owner._adventureSector.ready = ready;
  const first = await ready;
  assert.equal(first.prepared, first.requested);
  assert.equal(first.superseded, false);
  owner.renderer = {};
  owner._renderGraph = {};
  state.run = { kind: 'adventure' };
  state.mode = 'loading';
  state.render.admissionRunGeneration = 2;
  assert.equal(render._prepareAdventureSector.call(owner, () => true), ready,
    'a new Continue with the whole Ceres cast resident reuses its completed lease');
  assert.equal(state.render.sectorAdmissions.length, 1);
  assert.equal(await render._settleLeanManifestProof.call(owner, () => false), null,
    'the completed Adventure lease does not start a Swarm roster wait on reload');
  for (const level of levelStackFor({ mode: 'adventure', sectorId })) {
    for (const row of level.rows) for (const file of row.files) {
      const spec = resolveSectorCastItemLoadSpec(file);
      if (spec) assert.ok(staged.has(spec.url), row.id + ' ' + spec.url);
    }
  }
  assert.equal(encounters.length, 3);
  for (const effect of ['bloom_shockwave', 'volumetric_beam_cone', 'beam_filament_core', 'resonance_aura_1']) {
    assert.ok(encounters.some(root => root.getObjectByName(effect)), effect);
  }
  const files = [...staged].join('\n');
  for (const file of enemyHullFiles('patrol_lawman')) assert.ok(files.includes(file));
  assert.match(files, /cargo_pod_standard/);
  assert.match(files, /pod_cargo_container/);
  assert.match(files, /wreck|hulk/);
  assert.match(files, /station/);
  const helios = 'sector_helios_prime';
  const lead = start(helios, true);
  owner._nextAdventureSector.ready = lead;
  const candidate = owner._nextAdventureSector.lease;
  assert.equal(owner._adventureSector.report.sectorId, sectorId);
  const arriving = start(helios);
  assert.equal(owner._adventureSector.lease, candidate);
  assert.equal(owner._adventureSector.report.pending, true);
  assert.deepEqual(released, []);
  finish();
  const report = await arriving;
  assert.equal(report.pending, false);
  assert.ok(report.carried > 0, 'the crossing reuses the destination buffers prepared on approach');
  assert.equal(report.prepared, report.requested);
  assert.deepEqual(released, [sectorId]);
  assert.equal(encounters.length, 6);
  assert.ok(encounters.slice(0, 3).every(root => root.userData.solsticeDisposed));
  assert.ok(encounters.slice(3).every(root => !root.userData.solsticeDisposed));
});

function recordingLease({ geometry, material, pendingLoad = false } = {}) {
  const calls = [];
  const released = [];
  let active = true;
  let finishLoad = null;
  const hold = pendingLoad ? new Promise(resolve => { finishLoad = resolve; }) : null;
  return {
    calls,
    released,
    finish: (value = null) => finishLoad?.(value),
    lease: {
      isActive: () => active,
      load: async (url, options = {}) => {
        calls.push({ url, slot: options.slot || null });
        if (hold) { await hold; return null; }
        return {
          bounds: { size: [1, 1, 1] },
          primitives: [{ geometry, material, name: url }],
        };
      },
      release: (reason = 'released') => { active = false; released.push(reason); },
    },
  };
}

function expectUniqueRequests(calls, label) {
  const keys = calls.map(({ url, slot }) => `${url}::${slot}`);
  assert.equal(new Set(keys).size, keys.length, `${label}: each actual file and slot loads once`);
}

test('Adventure retains one fitted flight canopy per source through approach, handoff and departure', async () => {
  const sim = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
  const { state } = sim;
  sim.registry.get('world').enterSector('sector_helios_prime');
  state.run = { kind: 'adventure' };
  const owner = { state, scene: new THREE.Scene() };
  const geometry = new THREE.BoxGeometry();
  const base = new THREE.MeshStandardMaterial({ name: 'Material_Mechanical' });
  const raw = makeCanopyMaterial(base);
  const { lease, calls } = recordingLease({ geometry, material: raw });
  const fitted = new Set();
  const prepare = async (_, [root]) => {
    const leaf = root.children.find(o => o.geometry === geometry);
    if (!leaf) return;
    const slot = calls.find(c => c.url === leaf.name)?.slot;
    if (slot !== 'hull' && slot !== 'cockpit') {
      assert.equal(leaf.material, raw);
      return;
    }
    fitted.add(leaf.material);
    assert.equal(leaf.material.transmission, 0);
    assert.equal(leaf.material.depthWrite, false);
    assert.ok(leaf.material.transparent);
  };
  const opts = { lease, prepare, yieldToMain: async () => {} };
  const destination = 'sector_ceres_belt';
  await prepareAdventureSector(owner, destination, { ...opts, approach: true });
  assert.equal(fitted.size, 1);
  const [glass] = fitted;
  let disposed = 0;
  glass.addEventListener('dispose', () => ++disposed);
  sim.registry.get('world').enterSector(destination);
  await prepareAdventureSector(owner, destination, opts);
  assert.equal(fitted.size, 1);
  assert.equal(disposed, 0);
  assert.equal(owner._adventureSector.canopyCopies.get(raw), glass);
  owner._adventureSector.lease.release('test');
  owner._adventureSector.lease.release('test');
  assert.equal(disposed, 1);
  assert.equal(raw.transmission, .6);
  for (const item of [base, raw, geometry]) item.dispose();
});

test('the passenger platform warms its installed canopy and keeps unrelated glass intact', async () => {
  const sim = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
  sim.registry.get('world').enterSector('sector_helios_prime');
  sim.state.run = { kind: 'adventure' };
  const owner = { state: sim.state, scene: new THREE.Scene() };
  const geometry = new THREE.BoxGeometry();
  const window = new THREE.MeshPhysicalMaterial({ name: 'esk_glass', transmission: .29 });
  const raw = makeCanopyMaterial(new THREE.MeshStandardMaterial({ name: 'esk_glass' }));
  const { lease } = recordingLease({ geometry, material: window });
  const load = lease.load;
  lease.load = async (url, options) => {
    const record = await load(url, options);
    if (url.endsWith('/place_passenger_platform.glb')) {
      record.primitives.push({ geometry, material: raw, name: 'canopy', tags: { canopy: true } });
    }
    return record;
  };
  let roofs = 0;
  try {
    await prepareAdventureSector(owner, 'sector_helios_prime', {
      lease, yieldToMain: async () => {},
      prepare: async (_, [holder]) => {
        const roof = holder.getObjectByName('canopy');
        if (!roof) return;
        roofs++;
        assert.equal(roof.material.transmission, 0);
        assert.equal(roof.material.depthWrite, false);
        assert.equal(holder.children[0].material, window);
        assert.equal(window.transmission, .29);
      },
    });
    assert.equal(roofs, 1);
    assert.equal(raw.transmission, .6);
  } finally {
    lease.release();
    for (const resource of [geometry, raw, window]) resource.dispose();
  }
});

test('a failed replacement keeps the last completed cast across overlapping arrivals and a retry', async () => {
  const sim = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
  const { state } = sim;
  const origin = 'sector_ceres_belt', destination = 'sector_helios_prime';
  sim.registry.get('world').enterSector(origin);
  state.run = { kind: 'adventure' };
  const owner = { state, scene: new THREE.Scene(), renderer: { properties: {} }, _renderGraph: {} };
  const asset = { geometry: new THREE.BoxGeometry(), material: new THREE.MeshStandardMaterial() };
  const start = (id, source, prepare = async () => {}, approach = false) => prepareAdventureSector(owner, id, {
    lease: source.lease, prepare, approach, yieldToMain: async () => {},
  });
  const original = recordingLease(asset);
  await start(origin, original);
  const departure = owner._adventureSector;
  const originalReady = departure.ready;
  sim.registry.get('world').enterSector(destination);

  let finish, started;
  const gate = new Promise(resolve => { finish = resolve; });
  const inFlight = new Promise(resolve => { started = resolve; });
  const stale = recordingLease(asset);
  const earlier = start(destination, stale, () => { started(); return gate; });
  await inFlight;
  const failure = new Error('destination upload failed');
  const failed = recordingLease(asset);
  await assert.rejects(start(destination, failed, async () => { throw failure; }), e => e === failure);
  finish();
  assert.equal((await earlier).superseded, true);
  assert.equal(stale.released.length, 1);
  assert.deepEqual(failed.released, ['sector-preparation-failed']);
  assert.equal(owner._adventureSector, departure);
  assert.equal(departure.ready, originalReady);
  assert.deepEqual(original.released, [], 'neither the failure nor a late finalizer retires the last good cast');

  const retry = recordingLease(asset);
  await start(destination, retry, async () => {}, true);
  const restored = await render._prepareAdventureSector.call(owner, () => true);
  assert.equal(restored.carried, restored.requested);
  assert.ok(restored.carried > 0);
  assert.equal(owner._adventureSector.report, restored);
  assert.deepEqual(original.released, ['sector-departed']);
  assert.deepEqual(retry.released, []);

  const invalid = recordingLease(asset);
  const lost = await start(origin, invalid, async () => { owner.renderer.properties = {}; });
  assert.equal(lost.superseded, true);
  assert.deepEqual(invalid.released, ['sector-superseded']);
  assert.deepEqual(retry.released, ['sector-departed'], 'a dead device cannot supply a rollback lease');
  assert.equal(owner._adventureSector.lease.isActive(), false);
});

test('Continue loads the exact saved fitted loadout once and reuses the completed lease', async () => {
  const sim = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
  const { state } = sim;
  sim.registry.get('world').enterSector('sector_helios_prime');
  const pilot = sim.spawn({
    type: 'ship', pos: { x: 0, z: 0 },
    data: { defId: 'ship_kestrel', fittings: ['wpn_pulse_laser_s', 'mod_mining_laser_s'] },
  });
  pilot.isPlayer = true;
  state.playerId = pilot.id;
  state.run = { kind: 'adventure' };
  state.mode = 'loading';
  const owner = { state, scene: new THREE.Scene() };
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  const { lease, calls } = recordingLease({ geometry, material });
  const report = await prepareAdventureSector(owner, 'sector_helios_prime', {
    lease, yieldToMain: async () => {}, prepare: async () => {},
  });
  assert.equal(report.superseded, false);
  assert.equal(report.prepared, report.requested);
  expectUniqueRequests(calls, 'Continue');
  const fitted = authoredPrewarmRequestsForEntities([pilot], {
    includeSpawnableArchetypes: false, includePlayer: true,
  });
  assert.ok(fitted.length >= 2, 'the saved loadout names its hull and fitted variant');
  for (const request of fitted) {
    const hits = calls.filter(({ url, slot }) => url === request.url && slot === request.slot);
    assert.equal(hits.length, 1, `fitted variant ${request.url}::${request.slot} loads exactly once`);
  }
  // The accepted Continue lease covers every request of the same union.
  assert.ok(adventureSectorRequests(state, 'sector_helios_prime')
    .every((spec) => owner._adventureSector.prepared.has(adventureRequestKey(spec))));
  owner._adventureSector.ready = Promise.resolve(report);
  owner.renderer = {};
  owner._renderGraph = {};
  state.render.admissionRunGeneration = 2;
  const before = calls.length;
  const reused = render._prepareAdventureSector.call(owner, () => true);
  assert.equal(reused, owner._adventureSector.ready,
    'Continue with the whole cast resident reuses its completed lease');
  await reused;
  assert.equal(calls.length, before, 'the Continue reuse asks for no prepared file again');
});

test('a towed load carries both ends and their fitted variants once', async () => {
  const sim = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
  const { state } = sim;
  sim.registry.get('world').enterSector('sector_helios_prime');
  const pilot = sim.spawn({
    type: 'ship', pos: { x: 0, z: 0 },
    data: { defId: 'ship_kestrel', fittings: ['wpn_pulse_laser_s', 'mod_mining_laser_s'] },
  });
  pilot.isPlayer = true;
  state.playerId = pilot.id;
  state.run = { kind: 'adventure' };
  const cargo = sim.spawn({
    type: 'payload', pos: { x: 24, z: 0 },
    data: { payloadType: 'jettisoned_cargo' },
  });
  cargo.homeSectorId = 'sector_ceres_belt';
  ensureCombatState(state);
  const service = createAttachmentService({ state, catalog: createCombatCatalog(), bus: sim.bus,
    helpers: { combatPhysics: { createAttachment: input => ({ id: input.attachmentId }) } } });
  const line = service.create({ defId: 'tether_standard', ownerId: pilot.id, targetId: cargo.id,
    sourceWorld: { ...pilot.pos }, targetWorld: { ...cargo.pos }, restLength: 24 });
  assert.ok(line.ok, line.reason);
  const travel = collectSectorCastSpecs(state, 'sector_tethys_junction');
  assert.ok(travel.overlay.some(item => item.sources.includes('tow')), 'charge reads the active line before the HUD mirror');
  assert.ok(travel.overlay.every(item => item.sources.includes('tow') || item.sources.includes('player')
    || item.sources.includes('hull-fracture')), 'only travelling bodies prefetch');
  const cast = collectSectorCastSpecs(state, 'sector_helios_prime', { includeMode: false });
  assert.ok(cast.overlay.some((item) => item.sources.includes('player')));
  assert.ok(cast.overlay.some((item) => item.sources.includes('tow')), 'the far tow end is in the overlay');
  const owner = { state, scene: new THREE.Scene() };
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  const { lease, calls } = recordingLease({ geometry, material });
  const report = await prepareAdventureSector(owner, 'sector_helios_prime', {
    lease, yieldToMain: async () => {}, prepare: async () => {},
  });
  assert.equal(report.prepared, report.requested);
  expectUniqueRequests(calls, 'towed load');
  for (const entity of [pilot, cargo]) {
    const expected = authoredPrewarmRequestsForEntities([entity], {
      includeSpawnableArchetypes: false, includePlayer: true,
    });
    assert.ok(expected.length > 0, `${entity.type} names its own files`);
    for (const request of expected) {
      const hits = calls.filter(({ url, slot }) => url === request.url && slot === request.slot);
      assert.equal(hits.length, 1, `${entity.type} variant ${request.url}::${request.slot} loads once`);
    }
  }
});

test('a mission wreck loads its own hulk once and keeps the wreck surface layout', async () => {
  const sim = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
  const { state } = sim;
  sim.registry.get('world').enterSector('sector_helios_prime');
  state.run = { kind: 'adventure' };
  const wreck = sim.spawn({
    type: 'wreck', pos: { x: 40, z: 0 },
    data: { markerId: 'mission-helios-wreck', hulkOfDefId: 'ship_mule', hulkVisual: { defId: 'ship_mule' } },
  });
  const owner = { state, scene: new THREE.Scene() };
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  const { lease, calls } = recordingLease({ geometry, material });
  let wreckLayoutsPrepared = 0;
  const report = await prepareAdventureSector(owner, 'sector_helios_prime', {
    lease, yieldToMain: async () => {},
    prepare: async (_, subjects) => {
      if (subjects.some((root) => root.userData?.hulkDeadBody)) wreckLayoutsPrepared += 1;
    },
  });
  assert.equal(report.prepared, report.requested);
  expectUniqueRequests(calls, 'mission wreck');
  const wreckRequests = adventureSectorRequests(state, 'sector_helios_prime')
    .filter((spec) => spec.wreck === true);
  assert.ok(wreckRequests.length > 0, 'the wreck union requires the dead hull surface variant');
  const { file, slot } = packagedDecodeFileForEntity(wreck);
  const wreckSpec = resolveSectorCastItemLoadSpec({ ref: file, slot });
  assert.equal(wreckSpec.slot, 'place');
  assert.ok(wreckSpec, 'the wreck resolves its own packaged file');
  const wreckHits = calls.filter(({ url, slot }) => url === wreckSpec.url && slot === wreckSpec.slot);
  assert.equal(wreckHits.length, 1, 'the wreck hull file is staged on the selected lease exactly once');
  assert.ok(wreckLayoutsPrepared > 0, 'the wreck layout surface variant is built, not only the live hull');
  assert.ok(wreck && state.entities.get(wreck.id) === wreck);
});

test('a diverted approach releases its staged lease and prepares the real destination once', async () => {
  const sim = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
  const { state } = sim;
  sim.registry.get('world').enterSector('sector_ceres_belt');
  state.run = { kind: 'adventure' };
  const owner = { state, scene: new THREE.Scene() };
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  const approach = recordingLease({ geometry, material, pendingLoad: true });
  const approachReady = prepareAdventureSector(owner, 'sector_helios_prime', {
    approach: true, lease: approach.lease, yieldToMain: async () => {}, prepare: async () => {},
  });
  assert.equal(owner._nextAdventureSector.report.sectorId, 'sector_helios_prime');
  const destination = recordingLease({ geometry, material });
  const report = await prepareAdventureSector(owner, 'sector_ceres_belt', {
    lease: destination.lease, yieldToMain: async () => {}, prepare: async () => {},
  });
  assert.equal(report.prepared, report.requested);
  assert.ok(approach.released.includes('sector-diverted'),
    'the abandoned approach lease is released as diverted');
  expectUniqueRequests(destination.calls, 'diverted destination');
  assert.ok(destination.calls.length > 0);
  approach.finish(null);
  const abandoned = await approachReady;
  assert.equal(abandoned.superseded, true, 'the diverted approach cannot publish over the live destination');
  assert.equal(owner._adventureSector.report.sectorId, 'sector_ceres_belt');
});

test('a failed Adventure approach preparation retires its lease once and the same destination can be retried', async () => {
  const sim = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
  const { state } = sim;
  sim.registry.get('world').enterSector('sector_ceres_belt');
  state.run = { kind: 'adventure' };
  const owner = { state, scene: new THREE.Scene(), renderer: {} };
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  const destination = 'sector_ceres_belt';
  const boom = new Error('Adventure sector upload incomplete');
  const encounters = [];
  const failing = recordingLease({ geometry, material });
  const failedReady = prepareAdventureSector(owner, destination, {
    approach: true, lease: failing.lease, yieldToMain: async () => {},
    prepare: async (_, [root]) => {
      if (root.userData.openingWarmExemplar) return;
      if (root.userData.solstice) {
        encounters.push(root);
        return;
      }
      throw boom;
    },
  });
  // The live approach consumer publishes the attempt before awaiting it.
  owner._nextAdventureSector.ready = failedReady;
  await assert.rejects(failedReady, error => error === boom);
  const failedSector = owner._nextAdventureSector;
  assert.equal(failedSector.report.sectorId, destination);
  assert.equal(failedSector.report.failed, true, 'the exact failed report is marked');
  assert.equal(failedSector.report.error, boom, 'the original error is kept on the failed report');
  assert.equal(failedSector.report.pending, false);
  assert.equal(failedSector.report.superseded, false, 'a failed current attempt is failed, not superseded');
  assert.equal(failedSector.lease.isActive(), false, 'a failed preparation leaves no live lease to suppress a retry');
  assert.deepEqual(failing.released, ['sector-preparation-failed']);
  assert.equal(encounters.length, 3);
  assert.ok(encounters.every(root => root.userData.solsticeDisposed),
    'retiring the failed lease disposes its encounter roots once');
  // A later diversion or teardown cannot release the retired lease again.
  failedSector.lease.release('sector-diverted');
  assert.equal(failing.released.length, 1);

  // A superseding approach to a different sector prepares normally and its
  // prior-sector retirement does not release the failed lease a second time.
  const other = recordingLease({ geometry, material });
  const otherReport = await prepareAdventureSector(owner, 'sector_helios_prime', {
    approach: true, lease: other.lease, yieldToMain: async () => {}, prepare: async () => {},
  });
  assert.equal(otherReport.failed, false);
  assert.equal(otherReport.superseded, false);
  assert.equal(otherReport.prepared, otherReport.requested);
  assert.equal(other.lease.isActive(), true);
  assert.deepEqual(other.released, []);
  assert.equal(failing.released.length, 1);

  // The identical destination retries with a fresh lease. One optional
  // record failing to load stays a missing record, not a preparation failure.
  const missing = adventureSectorRequests(state, destination)[0];
  assert.ok(missing, 'the retry destination names at least one request');
  const retryCalls = [];
  const retryReleased = [];
  let retryActive = true;
  const retryLease = {
    isActive: () => retryActive,
    load: async (url, options = {}) => {
      retryCalls.push({ url, slot: options.slot || null });
      if (url === missing.url && options.slot === missing.slot) throw new Error('optional asset unavailable');
      return {
        bounds: { size: [1, 1, 1] },
        primitives: [{ geometry, material, name: url }],
      };
    },
    release: (reason = 'released') => { retryActive = false; retryReleased.push(reason); },
  };
  const retryReport = await prepareAdventureSector(owner, destination, {
    approach: true, lease: retryLease, yieldToMain: async () => {}, prepare: async () => {},
  });
  assert.equal(retryReport.failed, false);
  assert.equal(retryReport.superseded, false);
  assert.deepEqual(retryReport.missing, [missing.url], 'an optional missing record stays missing, not failed');
  assert.equal(retryReport.prepared, retryReport.requested - 1);
  assert.equal(retryLease.isActive(), true, 'a successful retry lease is not retired early');
  assert.deepEqual(retryReleased, []);
  expectUniqueRequests(retryCalls, 'retried destination');
  assert.equal(owner._nextAdventureSector.report.sectorId, destination);
  assert.deepEqual(other.released, ['sector-departed'],
    'the superseded successful approach is retired once at the retry handoff boundary');
});

test('an adopted Adventure approach that rejects is retired once by the arrival and can be retried', async () => {
  const sim = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
  const { state } = sim;
  sim.registry.get('world').enterSector('sector_ceres_belt');
  state.run = { kind: 'adventure' };
  const owner = { state, scene: new THREE.Scene(), renderer: {} };
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  const destination = 'sector_helios_prime';
  let rejectGate;
  const gate = new Promise((_, reject) => { rejectGate = reject; });
  const approach = recordingLease({ geometry, material });
  const approachReady = prepareAdventureSector(owner, destination, {
    approach: true, lease: approach.lease, yieldToMain: async () => {},
    prepare: async (_, [root]) => {
      if (root.userData.openingWarmExemplar || root.userData.solstice) return;
      await gate;
    },
  });
  owner._nextAdventureSector.ready = approachReady;
  const adoptedLease = owner._nextAdventureSector.lease;
  const adoptedReport = owner._nextAdventureSector.report;
  sim.registry.get('world').enterSector(destination);
  const arriving = prepareAdventureSector(owner, destination, {
    yieldToMain: async () => {}, prepare: async () => {},
  });
  assert.equal(owner._nextAdventureSector, null, 'the arrival takes the approach slot');
  assert.equal(owner._adventureSector.lease, adoptedLease, 'the arrival adopts the pending approach lease');
  assert.deepEqual(approach.released, [], 'adoption alone does not retire the lease');

  const boom = new Error('Adventure sector upload incomplete');
  rejectGate(boom);
  await assert.rejects(approachReady, error => error === boom);
  await assert.rejects(arriving, error => error === boom);
  assert.equal(adoptedReport.failed, true);
  assert.equal(adoptedReport.error, boom);
  assert.equal(adoptedReport.pending, false);
  const arrivalReport = owner._adventureSector.report;
  assert.equal(arrivalReport.sectorId, destination);
  assert.equal(arrivalReport.failed, true, 'the adopting arrival marks its own failed report');
  assert.equal(arrivalReport.error, boom);
  assert.equal(arrivalReport.pending, false);
  assert.equal(adoptedLease.isActive(), false, 'the adopting arrival retires the shared lease');
  assert.deepEqual(approach.released, ['sector-preparation-failed'],
    'the underlying lease fires exactly once across approach and arrival');
  adoptedLease.release('renderer-destroyed');
  assert.equal(approach.released.length, 1, 'teardown after retirement cannot release again');

  const retry = recordingLease({ geometry, material });
  const report = await prepareAdventureSector(owner, destination, {
    lease: retry.lease, yieldToMain: async () => {}, prepare: async () => {},
  });
  assert.equal(report.failed, false);
  assert.equal(report.superseded, false);
  assert.equal(report.prepared, report.requested);
  assert.equal(retry.lease.isActive(), true, 'the retry lease stays live for the current sector');
  assert.deepEqual(retry.released, []);
  assert.deepEqual(approach.released, ['sector-preparation-failed'],
    'the retry handoff does not release the adopted lease a second time');
});

// LOAD-ADVENTURE-HOLE: the title prepares the first sector in the approach slot and stops at a
// door press keeping its lease, so the launch adopts the part that is ready and asks only for
// the rest. A lost context is the opposite: its lease belongs to a dead device and goes.
test('a title sector warm stopped by an Adventure press is adopted for the remainder only', async () => {
  const sim = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
  const { state } = sim;
  sim.registry.get('world').enterSector('sector_helios_prime');
  state.run = { kind: 'adventure' };
  const owner = { state, scene: new THREE.Scene(), renderer: { properties: {} }, _renderGraph: {} };
  const asset = { geometry: new THREE.BoxGeometry(), material: new THREE.MeshStandardMaterial() };
  const title = recordingLease(asset);
  let titleUp = true;
  const titlePrepared = [];
  const titleReport = await prepareAdventureSector(owner, 'sector_helios_prime', {
    approach: true, lease: title.lease, sliceMs: 4, keepLeaseWhenSuperseded: true,
    isActive: () => titleUp, yieldToMain: async () => {},
    prepare: async (_, [root]) => {
      if (root.userData.openingWarmExemplar || root.userData.solstice) return;
      titlePrepared.push(root.children[0].name);
      if (titlePrepared.length === 2) titleUp = false; // the Adventure door press
    },
  });
  assert.equal(titleReport.superseded, true, 'the title warm stops at the door press');
  assert.equal(titleReport.pending, false);
  assert.ok(titleReport.prepared > 0 && titleReport.prepared < titleReport.requested,
    `title warm carried a part (${titleReport.prepared}/${titleReport.requested})`);
  assert.deepEqual(title.released, [], 'an Adventure press keeps the title lease');
  assert.equal(owner._nextAdventureSector.report, titleReport);

  state.mode = 'loading';
  const arrivalPrepared = [];
  const arrivalReport = await prepareAdventureSector(owner, 'sector_helios_prime', {
    yieldToMain: async () => {},
    prepare: async (_, [root]) => { arrivalPrepared.push(root.children[0].name); },
  });
  assert.equal(arrivalReport.carried, titleReport.prepared,
    'the launch carries exactly what the title finished');
  assert.equal(arrivalReport.prepared, arrivalReport.requested);
  assert.equal(arrivalPrepared.length, arrivalReport.requested - arrivalReport.carried,
    'the launch asks only for the other half');
  // The title's last prepare call is the one the press interrupted, so it never entered the
  // prepared set; the counted carried urls are the title reports' prepared prefix.
  const titleCarried = titlePrepared.slice(0, titleReport.prepared);
  assert.ok(arrivalPrepared.every(url => !titleCarried.includes(url)),
    'nothing the title prepared is prepared again');
  assert.deepEqual(title.released, [], 'adoption does not retire the kept lease');
});

test('a lost graphics context drops the lease a title sector warm kept', async () => {
  const sim = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
  const { state } = sim;
  sim.registry.get('world').enterSector('sector_helios_prime');
  state.run = { kind: 'adventure' };
  const owner = { state, scene: new THREE.Scene(), renderer: { properties: {} }, _renderGraph: {} };
  const asset = { geometry: new THREE.BoxGeometry(), material: new THREE.MeshStandardMaterial() };
  const title = recordingLease(asset);
  let staged = 0;
  const report = await prepareAdventureSector(owner, 'sector_helios_prime', {
    approach: true, lease: title.lease, keepLeaseWhenSuperseded: true,
    yieldToMain: async () => {},
    prepare: async (_, [root]) => {
      if (root.userData.openingWarmExemplar || root.userData.solstice) return;
      if (++staged === 1) owner._contextLost = true;
    },
  });
  assert.equal(report.superseded, true);
  assert.deepEqual(title.released, ['sector-superseded'],
    'a context-bound lease retires even when a stopped warm would keep it');
});

test('choosing Swarm releases the title sector lease and leaves an approach lease alone', () => {
  const title = recordingLease({});
  const titled = {
    titleWarm: true, report: { sectorId: 'sector_helios_prime' }, lease: title.lease,
  };
  const owner = { _nextAdventureSector: titled };
  assert.equal(render._releaseTitleAdventureSector.call(owner), true);
  assert.equal(owner._nextAdventureSector, null);
  assert.deepEqual(title.released, ['title-swarm-chosen']);

  const approach = recordingLease({});
  const approachSector = { report: { sectorId: 'sector_ceres_belt' }, lease: approach.lease };
  const jumping = { _nextAdventureSector: approachSector };
  assert.equal(render._releaseTitleAdventureSector.call(jumping), false,
    'a jump approach is not the title warm and stays put');
  assert.equal(jumping._nextAdventureSector, approachSector);
  assert.deepEqual(approach.released, []);
});

test('the title sector warm starts nothing with a save, off the menu, or under Swarm warm', () => {
  const base = (overrides = {}) => Object.assign(Object.create(render), {
    state: { mode: 'menu', render: {} }, renderer: { properties: {} }, _renderGraph: {},
    _nextAdventureSector: null,
  }, overrides);
  const withSave = base({ state: { mode: 'menu', menuContinueSavePresent: true, render: {} } });
  assert.equal(withSave._beginTitleAdventureSector(), null, 'a saved game starts nothing');
  assert.equal(withSave._nextAdventureSector, null);

  const loading = base({ state: { mode: 'loading', render: {} } });
  assert.equal(loading._beginTitleAdventureSector(), null, 'only the menu title warms sectors');

  const swarmBusy = base({ state: { mode: 'menu', render: { titleSwarmWarm: { outcome: 'running' } } } });
  assert.equal(swarmBusy._beginTitleAdventureSector(), null, 'never before Swarm title work is done');
  assert.equal(swarmBusy._nextAdventureSector, null);

  const ready = Promise.resolve({ sectorId: 'sector_helios_prime' });
  const heldSector = {
    report: { sectorId: 'sector_helios_prime', pending: true },
    lease: { isActive: () => true }, ready,
  };
  const held = base({ _nextAdventureSector: heldSector });
  assert.equal(held._beginTitleAdventureSector(), ready, 'a running title warm is joined, not duplicated');
  assert.equal(held._nextAdventureSector, heldSector);
});

test('the launch logs its adventureSector step with counts and the 12 ms slice', async () => {
  const sim = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
  const { state } = sim;
  sim.registry.get('world').enterSector('sector_helios_prime');
  state.run = { kind: 'adventure' };
  state.mode = 'loading';
  const report = {
    sectorId: 'sector_helios_prime', requested: 5, prepared: 5, carried: 2, ms: 42,
    superseded: false, failed: false,
  };
  const seen = [];
  const owner = Object.assign(Object.create(render), {
    state,
    _adventureSector: { report, hulls: { stock: new Map() } },
    _prepareAdventureSector: async (_isActive, _yield, options) => { seen.push(options); return report; },
    _prepareFlightStockReserve: async () => ({ target: 3, staged: 3, missing: null }),
  });
  await owner._admitAdventureFlightStock(() => true, async () => {}, 'exact', { sliceMs: 12 });
  assert.equal(seen[0].sliceMs, 12, 'the launch raises the slice behind the loading picture');
  const ledger = getLoadSession(state.render).census.cookLedger;
  const row = ledger.find(entry => entry.step === 'exact.adventureSector');
  assert.ok(row, `the .adventureSector step is logged (${ledger.map(e => e.step).join(', ')})`);
  assert.equal(row.outcome, 'resolved');
  assert.equal(row.sectorId, 'sector_helios_prime');
  assert.equal(row.requested, 5);
  assert.equal(row.prepared, 5);
  assert.equal(row.carried, 2);
  // `ms` from the report is offered as a detail, but the ledger keeps its own measured
  // elapsed in that column; the report's own 42 is not overwritten onto it.
  assert.ok(Number.isFinite(row.ms) && row.ms >= 0);
});
