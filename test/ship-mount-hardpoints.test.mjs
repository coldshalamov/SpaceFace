import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { authoredWeaponMounts } from '../src/render/shipMounts.js';
import { buildComposedShip } from '../src/render/partsLibrary.js';
import { partIdFromSlotUrls } from '../src/render/vfxProfiles.js';

const rail = 'wpn_railgun_m', cannon = 'wpn_autocannon_m';
const fittings = [null, rail, rail, cannon];
const weapons = [3, 1, 2].map(slotIndex => ({ slotIndex, defId: fittings[slotIndex], facing: 'front' }));
const files = ['weapon_railgun', 'weapon_gatling'].map(id => ({ url: 'weapons/' + id + '.glb' }));

test('compact weapons and fittings-only previews keep the same hardpoints', () => {
  const hull = { slots: { weapon: ['M', 'M', 'M', 'M'] } };
  for (const data of [{ weapons }, { fittings }]) {
    for (const fittedOnly of [false, true]) {
      const mounts = authoredWeaponMounts({ data }, hull, files, 0, { fittedOnly });
      assert.deepEqual(mounts.map(m => m.slotIndex), [1, 2, 3]);
      assert.deepEqual(mounts.map(m => m.record), [files[0], files[0], files[1]]);
      assert.ok(mounts[0].placement.position[2] > 0, 'the first fitted gun stays on the right');
    }
  }
  assert.equal(authoredWeaponMounts({ data: {} }, hull, files, 0).length, 4);
  assert.equal(partIdFromSlotUrls({ weapon: [files[0].url] }, 'weapon', 3), 'weapon_railgun');
});

test('a composed ship keeps holes and repeated gun models through template reuse and JSON', () => {
  const geometry = new THREE.BoxGeometry();
  function record(slot, file, assetId) {
    return {
      slot, assetId, url: 'assets/ships/release/parts/' + file, markers: [],
      bounds: { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5], size: [1, 1, 1], center: [0, 0, 0] },
      primitives: [{ key: assetId, name: assetId, geometry, matrix: new THREE.Matrix4(),
        material: new THREE.MeshStandardMaterial(), tags: { lod: 'lod0' } }],
    };
  }
  const library = new Map([
    ['hull', [record('hull', 'wholeships/kestrel.glb', 'SF_K0_KESTREL_BORROWED_TIME_V4')]],
    ['weapon', files.map((file, i) => record('weapon', file.url, 'gun' + i))],
  ]);
  const scene = new THREE.Scene();
  const entity = { id: 'sparse-guns', type: 'ship', radius: 12, alive: true, team: 1,
    data: { defId: 'ship_kestrel', weapons, fittings } };
  for (let pass = 0; pass < 2; pass++) {
    const owner = new THREE.Group();
    scene.add(owner);
    const built = buildComposedShip(entity, library, scene, owner, { requiredWholeShip: true });
    if (pass) assert.ok(built.fromFlightTemplateCache);
    for (const slots of [built.authoredSlots, JSON.parse(JSON.stringify(built.authoredSlots))]) {
      assert.deepEqual([0, 1, 2, 3, 4].map(i => partIdFromSlotUrls(slots, 'weapon', i)),
        [null, 'weapon_railgun', 'weapon_railgun', 'weapon_gatling', null]);
    }
    built.releaseFlightTemplate?.('sparse-guns-test');
  }
});
