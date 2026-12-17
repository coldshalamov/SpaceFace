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
import { adventureRequestKey, adventureSectorRequests, prepareAdventureSector } from '../src/render/instanceLayer/sectorResidency.js';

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
