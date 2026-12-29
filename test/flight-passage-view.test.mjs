import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FLIGHT_PASSAGES, PASSAGE_ENTRY, passagePoint } from '../src/data/flightPassages.js';
import { VAULT_BY_SECTOR, WRECK_VAULTS } from '../src/data/wreckVaults.js';
import { sectorGlobalOrigin, sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { buildAuthoredPlaceProp, resolvePlaceFileForEntity } from '../src/render/partsLibrary.js';
import { createPassageView, lowPassageEye, passageApproach } from '../src/render/flightPassageView.js';
import { passageBarSpec } from '../src/world/flightPassageLayout.js';
import { createGameState } from '../src/core/gameState.js';

test('every solid resolves to a packaged placement or a measured procedural mesh, including both types of keel', () => {
  const built = new Set();
  for (const site of [...FLIGHT_PASSAGES, ...WRECK_VAULTS]) {
    for (const [i, [key, x,, span,, low = x === 0]] of site.bars.entries()) {
      const prop = { type:'fx', id:100 + i, alive:true, ...passageBarSpec(site, i) };
      assert.equal(!!prop.data.passageKeel, low, site.name);
      if (low) assert.ok(prop.radius >= span / 2, key + ' needs projectile coverage to both tips');
      const file = resolvePlaceFileForEntity(prop);
      if (file && built.has(key + low)) continue;
      const root = buildAuthoredPlaceProp(prop);
      assert.ok(root, prop.data.placeId + ' missing visual factory admission');
      built.add(key + low);
      if (low) {
        assert.equal(root.userData.cameraPassage(0, -43), true, key);
        assert.equal(root.userData.cameraPassage(0, -3), false, key);
      } else assert.equal(root.userData.cameraPassage, undefined);
      if (file) {
        assert.ok(file.endsWith(prop.data.placeId + '.glb'), file);
      } else {
        // The baffle's corner handles project beyond the solid slab.
        const body = key === 'baffle' ? root.getObjectByName('nb_slab') : root;
        const width = new THREE.Box3().setFromObject(body).getSize(new THREE.Vector3()).x;
        assert.ok(Math.abs(width - span) < span * 0.035, key + ' drew ' + width + ' instead of ' + span);
      }
    }
  }
});

test('the light batch follows rebasing, leaves ordinary flight alone and never leaks into Swarm', () => {
  const state = createGameState(73311);
  const scene = new THREE.Scene();
  state.mode = 'flight';
  const pilot = { id:993, alive:true };
  state.playerId = pilot.id;
  state.entities.set(pilot.id, pilot);
  const view = createPassageView(scene, state);
  let batch;
  for (const site of FLIGHT_PASSAGES) {
    const id = state.world.currentSectorId = site.sectorId;
    const at = (x, z) => sectorLocalToGlobalForSector(passagePoint(site, x, z), id);
    pilot.pos = at(0, PASSAGE_ENTRY);
    const sector = sectorGlobalOrigin(id);
    state.world.frameOrigin = { x:sector.x-222, z:sector.z+42 };
    assert.equal(passageApproach(state, pilot), 1);
    view.frame();
    batch ??= scene.children[0];
    assert.deepEqual(scene.children.map(n => n.uuid), [batch.uuid]);
    assert.ok(batch.visible && batch.isInstancedMesh && batch.count >= 32 && batch.count <= batch.instanceMatrix.count);
    assert.deepEqual(batch.position.toArray(), [site.center[0]+222, 0, site.center[1]-42]);
    assert.ok(batch.material.vertexColors && batch.geometry.getAttribute('color'));
    assert.ok(batch.geometry.index.count / 3 * batch.count < 16000);
    const colours = [];
    const color = new THREE.Color();
    for (let i = 0; i < batch.count; i++) {
      batch.getColorAt(i, color);
      colours.push(color.getHex());
    }
    assert.equal(colours.filter(c => c === 0xff6276).length, site.bank ? 4 : 0);
    const vault = VAULT_BY_SECTOR[id];
    assert.equal(colours.filter(c => c === 0xce94ff).length, vault ? 2 : 0);
    if (vault) {
      pilot.pos = at(vault.offset, PASSAGE_ENTRY);
      assert.equal(passageApproach(state, pilot), 1);
      pilot.pos = at(vault.offset * 2, 0);
      view.frame();
      assert.ok(batch.visible, vault.name + ' is approached from its outer side');
    }
    pilot.pos = at(0, 1380);
    view.frame();
    assert.equal(passageApproach(state, pilot), 0);
    assert.equal(batch.visible, false);
  }
  state.run = { kind:'survival', phase:'active' };
  pilot.pos = sectorLocalToGlobalForSector(FLIGHT_PASSAGES.at(-1).entry, state.world.currentSectorId);
  view.frame();
  assert.equal(batch.visible, false);
  assert.equal(passageApproach(state, pilot), 0);
  view.dispose();
  view.dispose();
  assert.equal(scene.children.length, 0);
});

test('the stern eye stays below the beam on a dive without displacing the pilot or raising a lower custom camera', () => {
  const pose = { eyeY:-15, focusY:-50 };
  lowPassageEye(pose, -50, 0, 1);
  lowPassageEye(pose, -50, 1, 0);
  assert.equal(pose.eyeY, -15);
  lowPassageEye(pose, -50, 1, 1);
  assert.deepEqual(pose, { eyeY:-39, focusY:-50 });
  pose.eyeY = -46;
  lowPassageEye(pose, -50, 1, 1);
  assert.equal(pose.eyeY, -46);
});
