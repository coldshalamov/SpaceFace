import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { loadModelTruthCensus, modelTruthRow } from '../src/data/modelTruth.js';
import { primitiveCount, readRenderPackage } from './fixtures/render-package-surface.mjs';

// Maximum material runs from the original undressed packages. A different
// quantization layout on a single stamped part must not split a shared draw.
const runs = {
  cargo_pod_hazmat: 8, cargo_pod_standard_breached: 8, utility_module: 11, observation_blister: 6,
  inspection_platform: 8, passenger_platform: 8, shuttle_dock: 12, tanker_coupling: 9,
  customs_pylon: 5, traffic_signal: 8, salvage_clamp: 5, ore_sorter: 6, parts_rack: 9,
  welding_drone: 7, crusher_module: 9, drill_platform_cold: 6, power_skid: 10,
  power_skid_patched: 9, illicit_transfer_frame: 9, comms_array: 7,
};

test('kit pressings retain a vertex finish within the existing material budget', () => {
  for (const [id, limit] of Object.entries(runs)) {
    const { gltf } = readRenderPackage(id.replaceAll('_', '-'));
    assert.ok(primitiveCount(gltf) <= limit, id + ' split an existing material run');
    assert.ok(gltf.meshes.some(mesh => mesh.primitives.some(p =>
      p.attributes.COLOR_0 != null && p.attributes.TEXCOORD_0 != null
      && gltf.accessors[p.attributes.POSITION].count > 24)), id + ' has no shaped, pigmented surface');
  }
});

test('cosmetic kit changes keep the original flight bodies, aim outlines and sockets', async () => {
  await loadModelTruthCensus();
  const bodies = Object.keys(runs).map(id => {
    const row = modelTruthRow('place_' + id);
    assert.equal(row.collider.physicalSource.path, 'assets/incubator/everyday_space_kit/source/' + id + '.glb');
    return [row.id, row.gameplay, row.proposedSkin, row.collider.outline, row.drawScale, row.drawOffset, row.sockets];
  }).sort((a, b) => a[0].localeCompare(b[0]));
  // Recorded from the pre-dressing census. Only a gameplay revision may change it.
  const digest = createHash('sha256').update(JSON.stringify(bodies)).digest('hex');
  assert.equal(digest, '405189aa6ed1ee5fad75640da64e008d192f94cd17d04d74fc266adee7d15ddb');
});
