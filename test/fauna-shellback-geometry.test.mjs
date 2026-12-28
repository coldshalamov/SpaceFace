import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFaunaMesh } from '../src/render/faunaVisuals.js';
import { releaseOwnedSurface } from '../src/render/disposeSubtree.js';

// Hinges and shell use separate materials. Every cut edge still needs its
// opposite winding on the other side, including the UV wrap and end caps.
function checkClosedArmor(group) {
  const edges = new Map();
  for (const mesh of group.children.slice(0, 2)) {
    const { index, attributes } = mesh.geometry;
    const xyz = attributes.position.array;
    const point = i => xyz.subarray(i * 3, i * 3 + 3).join(',');
    for (let i = 0; i < index.count; ++i) {
      const a = point(index.getX(i)), b = point(index.getX(i % 3 === 2 ? i - 2 : i + 1));
      assert.notEqual(a, b);
      const key = a < b ? a + '/' + b : b + '/' + a;
      edges.set(key, (edges.get(key) || 0) + (a < b ? 1 : -1));
    }
  }
  assert.ok(edges.size > 0);
  for (const [key, value] of edges) assert.equal(value, 0, key);
}

test('the grazer seals its luminous hinges in both poses and retires each shared finish once', () => {
  const entity = { data: { ecology: { speciesId: 'shellback' } } };
  const root = buildFaunaMesh(entity), sibling = buildFaunaMesh(entity);
  const { grazing, curled } = root.userData.shellbackParts;
  for (const group of [grazing, curled]) {
    entity.data.ecology.driveState = group === curled ? 'shellback_curl' : 'drift';
    root.userData.updateAuthoredMotion(entity, 1.5);
    assert.equal(group.visible, true);
    assert.notEqual(grazing.visible, curled.visible);
    checkClosedArmor(group);
    assert.ok(group.children.length <= (group === curled ? 2 : 4));
    for (const mesh of group.children) {
      const other = sibling.getObjectByName(mesh.name);
      assert.equal(mesh.geometry.id, other.geometry.id);
      assert.notEqual(mesh.material.id, other.material.id);
    }
  }
  const releases = [];
  root.traverse(node => releaseOwnedSurface(node, resource => releases.push(resource)));
  assert.equal(releases.length, 3);
  assert.equal(new Set(releases).size, 3);
  assert.ok(releases.every(resource => resource.isMaterial));
});
