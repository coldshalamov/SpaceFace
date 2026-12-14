import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSimulation } from '../src/core/sim.js';
import { world } from '../src/systems/world.js';
import { levelStackFor, enemyHullFiles } from '../src/render/contentManifest.js';
import { resolveSectorCastItemLoadSpec } from '../src/render/sectorArchetypeBank.js';
import { prepareAdventureSector } from '../src/render/instanceLayer/sectorResidency.js';

test('Ceres leases the spawn, traffic, patrol, encounter, salvage and station cast until Helios is ready', async () => {
  const sim = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
  const { state } = sim;
  const owner = { state, scene: new THREE.Scene() };
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  const staged = new Set(), released = [];
  let finish;
  const last = new Promise(resolve => { finish = resolve; });
  const start = sectorId => {
    sim.registry.get('world').enterSector(sectorId);
    const lease = {
      isActive: () => !released.includes(sectorId),
      load: async url => ({ bounds: { size: [1, 1, 1] }, primitives: [{ geometry, material, name: url }] }),
      release: () => released.push(sectorId),
    };
    return prepareAdventureSector(owner, sectorId, {
      lease, yieldToMain: async () => {},
      prepare: async (_, [root, picture]) => {
        if (root.userData.openingWarmExemplar) return;
        assert.equal(picture.userData.admissionStandInHull, true);
        assert.equal(root.children[0].geometry, geometry);
        staged.add(root.children[0].name);
        if (sectorId === 'sector_helios_prime') await last;
      },
    });
  };
  const sectorId = 'sector_ceres_belt';
  const first = await start(sectorId);
  assert.equal(first.prepared, first.requested);
  assert.equal(first.superseded, false);
  for (const level of levelStackFor({ mode: 'adventure', sectorId })) {
    for (const row of level.rows) for (const file of row.files) {
      const spec = resolveSectorCastItemLoadSpec(file);
      if (spec) assert.ok(staged.has(spec.url), row.id + ' ' + spec.url);
    }
  }
  const files = [...staged].join('\n');
  for (const file of enemyHullFiles('patrol_lawman')) assert.ok(files.includes(file));
  assert.match(files, /cargo_pod_standard/);
  assert.match(files, /pod_cargo_container/);
  assert.match(files, /wreck|hulk/);
  assert.match(files, /station/);
  const arriving = start('sector_helios_prime');
  assert.equal(owner._adventureSector.report.pending, true);
  assert.deepEqual(released, []);
  finish();
  assert.equal((await arriving).pending, false);
  assert.deepEqual(released, [sectorId]);
});
