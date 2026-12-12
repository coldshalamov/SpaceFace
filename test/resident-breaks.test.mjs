import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { releaseOwnerInstances } from '../src/render/partsLibrary.js';
import { createReadyPackagedBodyCache } from '../src/render/readyPackagedBodies.js';
import { collectSectorCastSpecs, resolveSectorCastItemLoadSpec, stackCastItems }
  from '../src/render/sectorArchetypeBank.js';
import { levelStackFor } from '../src/render/contentManifest.js';
import { captureReadyWreck, createVisualFactory, deadenPackagedHulkSteps, hulkExemplarSpecsForShips,
  wreckPackagedFile, wreckVisualExemplarSpecs } from '../src/render/visualFactory.js';

const ship = (defId, data = {}) => ({ id: defId, type: 'ship', radius: 18, data: { defId, ...data } });

test('sector arrival and the Swarm stack decode only reachable fracture children as place assets', () => {
  const cast = entityList => collectSectorCastSpecs({ entityList }, 'sector_helios_prime',
    { includeAmbientShips: false }).items;
  const fragments = items => items.filter(item => item.ref.includes('wasp_frag_'));
  assert.equal(fragments(cast([ship('ship_mule')])).length, 0);
  const adventure = fragments(cast([ship('ship_wasp'), ship('ship_wasp')]));
  const swarm = fragments(stackCastItems(levelStackFor({ mode: 'swarm' }), { includeMode: true }));
  assert.equal(adventure.length, 2);
  assert.deepEqual(adventure.map(item => item.ref), swarm.map(item => item.ref));
  for (const item of adventure) assert.equal(resolveSectorCastItemLoadSpec(item).slot, 'place');
});

test('the roster closes fracture files independently of shared hull selection', () => {
  const shared = { lootTableId: 'wasp_swarmer', silhouette: 'drone_swarm' };
  const specs = hulkExemplarSpecsForShips([ship('ship_hornet', shared), ship('ship_wasp', shared),
    ship('ship_wasp', shared), ship('ship_bastion', { lootTableId: 'dreadnought_boss' })]);
  const files = specs.map(wreckPackagedFile);
  for (const part of ['wasp_frag_bow', 'wasp_frag_aft', 'aftermath_aft_armor_slab', 'aftermath_aft_radiator_panel']) {
    assert.equal(files.filter(file => file.endsWith(part + '.glb')).length, 1, part);
  }
  assert.ok(wreckVisualExemplarSpecs().map(wreckPackagedFile)
    .includes('places/place_aftermath_aft_weapon_spar.glb'));
  assert.equal(hulkExemplarSpecsForShips([]).length, 0);
});

test('two unlike hulls split together from admitted graphs with their own heat and geometry', async () => {
  const owners = new Set();
  const cache = createReadyPackagedBodyCache({ residency: {
    retain(key, owner) { owners.add(owner); return true; },
    releaseOwner(owner) { owners.delete(owner); },
  } });
  const factory = createVisualFactory({ readyPackagedBodies: cache });
  const specs = hulkExemplarSpecsForShips([ship('ship_mule'), ship('ship_bastion')]);
  assert.equal(specs.length, 2);
  const geometry = new Map();
  for (const spec of specs) {
    const file = wreckPackagedFile(spec);
    const record = { assetId: file, residency: { key: file } };
    const body = new THREE.Group();
    const skin = new THREE.MeshStandardMaterial();
    skin.name = 'Hull_nav';
    const metal = new THREE.BoxGeometry(2, 1, 1);
    geometry.set(file, metal);
    const light = new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending, opacity: 0.8 });
    body.add(new THREE.Mesh(metal, skin), new THREE.Mesh(metal, light));
    for (const _ of deadenPackagedHulkSteps(body)) { /* paced producer */ }
    assert.equal(captureReadyWreck(cache, file, spec, body, record, cache.generation), true);
  }
  assert.equal(cache.diagnostics().reservedBreaks, 4);
  const duplicate = factory.build(specs[0]); // A hidden warm cannot spend a live reserve.
  await releaseOwnerInstances(duplicate);
  assert.equal(cache.diagnostics().reservedBreaks, 4);
  const live = [];
  for (const piece of ['remainder', 'seam']) {
    for (const spec of specs) {
      const file = wreckPackagedFile(spec);
      const root = factory.build({ ...spec, id: 501 + live.length, radius: 9,
        data: { ...spec.data, fracturePiece: piece, fractureVisual: spec.data.hulkVisual } });
      assert.equal(root.userData.authoredAssetState, 'authored');
      assert.equal(root.userData.requestAuthoredUpgrade, undefined);
      assert.equal(root.userData.assetId, file);
      const [metal, light] = root.userData.hull.children;
      assert.equal(metal.geometry, geometry.get(file));
      assert.equal(metal.material.userData.hulkEmberGain, 0.2);
      assert.equal(light.visible, true);
      assert.ok(Math.abs(light.material.opacity - 0.28) < 1e-6);
      assert.equal(root.userData.hull.scale.x, 0.5);
      live.push(root);
    }
  }
  assert.notEqual(live[0].userData.hull.children[0].material, live[2].userData.hull.children[0].material);
  assert.equal(cache.diagnostics().reserveHits, 4);
  assert.equal(cache.diagnostics().reservedBreaks, 0);
  cache.clear();
  assert.equal(owners.size, 4);
  for (const root of live) await releaseOwnerInstances(root);
  assert.equal(owners.size, 0);
});
