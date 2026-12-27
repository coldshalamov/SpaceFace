import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Box3, Group, Mesh, MeshStandardMaterial, Raycaster, Vector3 } from 'three';
import { openNinthMouthStone, mountNinthMouthStone } from '../src/render/ninthMouthStone.js';
import { mountServiceHoist } from '../src/render/serviceHoist.js';

const compressed = readFileSync(new URL('../assets/background/ninth-mouth-stone.bin', import.meta.url));
const bytes = Uint8Array.from(gunzipSync(compressed)).buffer;
const banks = openNinthMouthStone(bytes);

function packagedRock() {
  const group = new Group();
  for (const suffix of ['', '_quarry', '_deep', '_strata']) {
    const mesh = new Mesh();
    mesh.material.name = 'Material_Stone' + suffix;
    mesh.position.set(.6,-.7,.18);
    mesh.scale.setScalar(5);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  return group;
}

test('both banks keep the fitted passage, level hoist seats and geological face', () => {
  const rock = new MeshStandardMaterial({ vertexColors:true });
  rock.userData.spacefacePbrAttribute = 'sfGeologyPbr';
  let triangles = 0;
  for (const role of ['shoulder_north','shoulder_south']) {
    const group = packagedRock();
    assert.ok(mountNinthMouthStone(group, role, banks, rock));
    assert.equal(group.children.length, 1);
    const mesh = group.children[0];
    assert.equal(mesh.material, rock);
    const g = mesh.geometry;
    assert.equal(g.attributes.color.itemSize, 3);
    assert.equal(g.attributes.sfGeologyPbr.itemSize, 4);
    assert.ok(g.attributes.sfGeologyPbr.normalized);
    triangles += g.attributes.position.count / 3;
    const actual = new Box3().setFromObject(group, true);
    const limit = new Vector3(120, 87.0202, 87.7899);
    assert.ok(actual.max.distanceTo(limit) < .002);
    assert.ok(actual.min.distanceTo(limit.negate()) < .002);
    assert.ok(new Box3().setFromObject(group).equals(actual), 'cached fit agrees with the vertices');

    mountServiceHoist(group, role, rock);
    const hoist = group.children[1];
    const sign = Math.sign(hoist.position.z);
    const ray = new Raycaster();
    for (let dx=-20; dx<=20; dx+=5) {
      ray.set(hoist.position.clone().add(new Vector3(dx,0,10*sign)), new Vector3(0,0,-sign));
      const hit = ray.intersectObject(mesh)[0];
      assert.ok(hit && Math.abs(hit.distance - 11) < .002, role + ' has solid backing at ' + dx);
    }
    const revisit = packagedRock();
    mountNinthMouthStone(revisit, role, banks, rock);
    assert.equal(revisit.children[0].geometry, g);
  }
  assert.ok(triangles < 5000);
  assert.ok(compressed.length < 200000);
});

test('truncated banks and mismatched shoulders leave the package fallback available', () => {
  assert.throws(() => openNinthMouthStone(bytes.slice(0,-8)), /Invalid quarry/);
  const group = packagedRock();
  const original = [...group.children];
  const rock = new MeshStandardMaterial();
  assert.equal(mountNinthMouthStone(group, 'shoulder_north', banks, rock), false);
  rock.userData.spacefacePbrAttribute = 'other';
  assert.equal(mountNinthMouthStone(group, 'shoulder_north', banks, rock), false);
  rock.userData.spacefacePbrAttribute = 'sfGeologyPbr';
  assert.equal(mountNinthMouthStone(group, 'fallen_rock', banks, rock), false);
  group.children[0].material.name = 'Material_Hull';
  assert.equal(mountNinthMouthStone(group, 'shoulder_south', banks, rock), false);
  assert.deepEqual(group.children, original);
});
