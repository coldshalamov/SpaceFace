import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { buildYardSlagPuck } from '../src/render/visualFactory.js';
import { beginWorldFrame, resetWorldFrame } from '../src/render/worldFrame.js';
import { SITE_MACHINE_BY_ID } from '../src/data/sites.js';

const puck = hotUntil => buildYardSlagPuck({ radius: 5, data: { yardSlag: { hotUntil } } });

test('the slag casting fits its mould with one crust and one recessed pour', () => {
  const group = puck(0), twin = puck(0);
  assert.equal(group.userData.roomToy, 'yard_slag');
  assert.equal(group.children.length, 2);
  let triangles = 0, bytes = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const [i, mesh] of group.children.entries()) {
    assert.ok(mesh.frustumCulled && mesh.material.vertexColors && !mesh.material.transparent);
    assert.equal(mesh.geometry, twin.children[i].geometry);
    assert.equal(mesh.material, twin.children[i].material);
    assert.deepEqual(mesh.scale.toArray(), [5, 5, 5]);
    const { index, attributes } = mesh.geometry;
    const { position, normal, color } = attributes;
    assert.equal(position.count, normal.count);
    assert.equal(position.count, color.count);
    assert.ok(Math.max(...color.array) > 3 * Math.min(...color.array));
    for (let j = 0; j < position.count; j++) {
      a.fromBufferAttribute(position, j);
      assert.ok(Math.hypot(a.x, a.z) <= 1.07 && a.y >= -0.276 && a.y <= 0.341);
    }
    for (let j = 0; j < index.count; j += 3) {
      a.fromBufferAttribute(position, index.getX(j));
      b.fromBufferAttribute(position, index.getX(j + 1));
      c.fromBufferAttribute(position, index.getX(j + 2));
      const top = Math.min(a.y, b.y, c.y) > 0.19;
      const face = b.sub(a).cross(c.sub(a));
      assert.ok(face.lengthSq() > 0, 'no collapsed faces at the ends of the runnels');
      if (top) assert.ok(face.y > 0, 'overhead surfaces face the light');
    }
    triangles += index.count / 3;
    bytes += index.array.byteLength;
    for (const attr of Object.values(attributes)) bytes += attr.array.byteLength;
    mesh.geometry.computeBoundingBox();
  }
  assert.ok(triangles <= 432 && bytes <= 14272, 'within the two cylinders and torus replaced');
  const [crust, melt] = group.children;
  assert.ok(melt.geometry.boundingBox.max.y < crust.geometry.boundingBox.max.y);
  assert.ok(melt.geometry.boundingBox.min.y < 0, 'some metal has poured over the rim');
});

test('a hot puck keeps its own deadline across rebuilds, holds and missed draws, then goes fully cold', (t) => {
  resetWorldFrame();
  t.after(resetWorldFrame);
  const hotS = SITE_MACHINE_BY_ID.get('sm_refinery').slag.hotS;
  const start = 100, until = start + hotS;
  beginWorldFrame({ presentedS: start });
  const fresh = puck(until), next = puck(until + 3), cold = puck(0);
  const [body, pool] = fresh.children;
  const other = next.children[1], glass = cold.children[1].material;
  assert.equal(body.material, next.children[0].material);
  assert.equal(pool.geometry, other.geometry);
  assert.notEqual(pool.material, other.material);
  assert.notEqual(pool.material, glass);
  const initial = pool.material.emissiveIntensity;
  assert.ok(initial > 0);
  beginWorldFrame({ presentedS: start + hotS / 2 });
  pool.onBeforeRender();
  const half = pool.material.emissiveIntensity;
  assert.ok(half > 0 && half < initial);
  assert.equal(puck(until).children[1].material.emissiveIntensity, half, 'rebuild uses remaining heat');
  assert.equal(other.material.emissiveIntensity, initial);
  beginWorldFrame({ free: true, wallDt: 0.2 });
  pool.onBeforeRender();
  assert.equal(pool.material.emissiveIntensity, half);
  beginWorldFrame({ presentedS: until + 1 });
  pool.onBeforeRender();
  other.onBeforeRender();
  assert.ok(other.material.emissiveIntensity > 0);
  assert.equal(pool.material.emissiveIntensity, 0);
  assert.ok(pool.material.emissive.equals(glass.emissive));
  assert.ok(pool.material.color.equals(glass.color));
  assert.equal(pool.material.roughness, glass.roughness);
  assert.equal(pool.onBeforeRender, THREE.Object3D.prototype.onBeforeRender);
  assert.doesNotThrow(() => pool.onBeforeRender());
  assert.equal(fresh.userData.animated, false);
  assert.equal(puck(until).children[1].material, glass);
});
