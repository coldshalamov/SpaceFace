import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildMachineMesh, buildMachineProp, mountYardLoader } from '../src/render/machineVisuals.js';

function checkBatch(root, maximumRatio) {
  const seen = new Set();
  let bytes = 0, expanded = 0;
  root.traverse(({ geometry: g, isMesh }) => {
    if (!isMesh || seen.has(g)) return;
    seen.add(g);
    const { position, normal, uv } = g.attributes;
    assert.equal(normal.count, position.count);
    assert.equal(uv.count, position.count);
    const corners = g.index?.count ?? position.count;
    assert.equal(corners % 3, 0);
    if (g.index) {
      for (const index of g.index.array) assert.ok(index < position.count);
      bytes += g.index.array.byteLength;
    }
    bytes += position.array.byteLength + normal.array.byteLength + uv.array.byteLength;
    expanded += corners * 8 * Float32Array.BYTES_PER_ELEMENT;
  });
  assert.ok(expanded > 0 && bytes < expanded * maximumRatio, `${bytes} bytes vs ${expanded} expanded`);
}

test('Verge assemblies retain shared vertices alongside faceted plates', () => {
  checkBatch(buildMachineMesh('witness'), 0.8);
  checkBatch(buildMachineProp('machine_gantry'), 0.6);
});

test('the yard loader saves space even after indexing its flat trim', () => {
  const root = new THREE.Group(), mast = new THREE.Group();
  root.add(mast);
  mountYardLoader(root, mast, {
    brass: new THREE.MeshBasicMaterial(), steel: new THREE.MeshBasicMaterial(),
  }, { x: 11, z: 4 });
  checkBatch(root, 1);
});
