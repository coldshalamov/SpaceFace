import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { combatCargoRecipe, combatCargoRecipeForEntity } from '../src/runtime/combatCargoRecipes.js';
import { buildWorksTrain } from '../src/render/worksTrain.js';

test('the worker cargo key keeps the five cars distinct and the plow ahead of the cab', () => {
  let draws = 0, triangles = 0;
  const keys = new Set();
  const materials = new Set();
  for (let freightIndex = 0; freightIndex < 5; freightIndex++) {
    const data = { roomOwner: 'survival-freight', scriptedTrain: true, freightIndex, trainFacing: 1 };
    const { key } = combatCargoRecipeForEntity({ type: 'container', data });
    const car = combatCargoRecipe(key);
    keys.add(key);
    assert.equal(car.data.freightIndex, freightIndex);
    assert.equal(car.data.trainLead, freightIndex === 0);
    const body = buildWorksTrain(car, () => new THREE.MeshStandardMaterial(), () => new THREE.MeshBasicMaterial());
    const box = new THREE.Box3().setFromObject(body);
    const steel = body.children[0];
    assert.equal(steel.geometry.attributes.uv.count, steel.geometry.attributes.position.count);
    assert.ok(steel.material.normalMap && steel.material.map && steel.material.roughnessMap);
    assert.equal(steel.material.roughnessMap, steel.material.aoMap);
    if (!freightIndex) {
      assert.ok(box.max.x > 55 && box.max.x - box.min.x > 108);
      assert.ok(box.max.z - box.min.z >= 75);
    }
    for (const mesh of body.children) {
      materials.add(mesh.material);
      draws += mesh.geometry.groups.length || 1;
      triangles += mesh.geometry.index.count / 3;
    }
  }
  assert.equal(keys.size, 5);
  assert.equal(materials.size, 2);
  assert.ok(draws <= 10 && triangles < 8000, JSON.stringify({ draws, triangles }));
});
