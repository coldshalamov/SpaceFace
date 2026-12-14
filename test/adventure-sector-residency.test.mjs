import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSimulation } from '../src/core/sim.js';
import { world } from '../src/systems/world.js';
import { levelStackFor, enemyHullFiles } from '../src/render/contentManifest.js';
import { resolveSectorCastItemLoadSpec } from '../src/render/sectorArchetypeBank.js';
import { render } from '../src/render/renderer.js';
import { prepareAdventureSector } from '../src/render/instanceLayer/sectorResidency.js';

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
