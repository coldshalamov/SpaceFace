import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { HABITATION_KIT_MODEL_BY_ID } from '../src/data/everydaySpaceKitDressing.js';
import { buildFallbackPlaceProp } from '../src/render/proceduralPlaces.js';

function build({ id, radius, colliderId }, scale = 1) {
  const group = buildFallbackPlaceProp({ radius: radius * scale, data: { placeId: id } });
  const root = group.getObjectByName('SF_Habitation_' + id.slice('place_hab_'.length));
  assert.equal(root.userData.colliderId, colliderId);
  assert.equal(root.userData.placeId, id);
  group.updateMatrixWorld(true);
  return root;
}

test('habitation batches keep one shared indexed surface per finish at independent placement scales', () => {
  let draws = 0, triangles = 0;
  for (const model of Object.values(HABITATION_KIT_MODEL_BY_ID)) {
    const root = build(model), smaller = build(model, .5);
    assert.equal(root.children.length, smaller.children.length);
    const materials = new Set();
    for (const [index, mesh] of root.children.entries()) {
      const { geometry, material } = mesh;
      assert.ok(mesh.castShadow && mesh.receiveShadow);
      assert.equal(geometry, smaller.children[index].geometry);
      assert.equal(geometry.userData.spacefaceSharedAsset, true);
      assert.equal(mesh.scale.x, 2 * smaller.children[index].scale.x);
      assert.ok(Math.abs(mesh.scale.x * geometry.userData.units - model.radius) < 1e-6);
      assert.equal(material.vertexColors, Boolean(geometry.attributes.color));
      assert.equal(geometry.groups.length, 0);
      assert.ok(!materials.has(material));
      materials.add(material);
      draws++;
      triangles += geometry.index.count / 3;
    }
    const bounds = new THREE.Box3().setFromObject(root, true);
    assert.ok(Math.abs(bounds.min.y) < 1e-5, model.id + ' sits on deck');
    assert.ok(bounds.max.y > .7 * model.radius && bounds.max.y < 1.32 * model.radius, model.id);
  }
  // The old assembly required 219 draws. Keep room for four finishes per model.
  assert.ok(draws <= 48, String(draws));
  assert.ok(triangles <= 6000, String(triangles));
});

function partBounds(mesh, part) {
  const { index, attributes } = mesh.geometry;
  const point = new THREE.Vector3(), bounds = new THREE.Box3();
  for (let i = part.start; i < part.start + part.count; i++) {
    point.fromBufferAttribute(attributes.position, index.getX(i));
    bounds.expandByPoint(point.applyMatrix4(mesh.matrixWorld));
  }
  return bounds.expandByScalar(.0001);
}

test('habitation lights meet their fittings and remain exposed after batching', () => {
  const lamps = { bunk_row: 10, window_strip: 14, gantry: 7, guard_post: 8,
    drying_line: 5, cargo_cage: 6, lamp_mast: 2, hatch_door: 5, hammock_net: 9,
    stair_gantry: 4, notice_board: 5, heater_grille: 11 };
  for (const [stem, count] of Object.entries(lamps)) {
    const model = HABITATION_KIT_MODEL_BY_ID['place_hab_' + stem];
    const root = build(model), lights = [], fittings = [];
    for (const mesh of root.children) {
      for (const part of mesh.geometry.userData.parts) {
        const bounds = partBounds(mesh, part);
        if (mesh.material.emissiveIntensity >= 2) lights.push({ mesh, part, bounds });
        else fittings.push(bounds);
      }
    }
    assert.equal(lights.length, count, stem);
    for (const { mesh, part, bounds } of lights) {
      assert.ok(fittings.some(box => box.intersectsBox(bounds)), part.name + ' needs a seat');
      const center = bounds.getCenter(new THREE.Vector3());
      // Check the first triangle hit belongs to this lamp, not a neighbour
      // sharing the same mesh. The mast collar and booth also have side lights.
      assert.ok([[0,.1,1], [0,1,.1], [1,0,.2], [-1,0,.2]].some(axis => {
        const view = new THREE.Vector3(...axis).normalize();
        const origin = center.clone().addScaledVector(view, 2 * model.radius);
        const hit = new THREE.Raycaster(origin, view.negate()).intersectObject(root, true)[0];
        return hit?.object === mesh && hit.faceIndex * 3 >= part.start
          && hit.faceIndex * 3 < part.start + part.count;
      }), part.name + ' is hidden');
    }
  }
});
