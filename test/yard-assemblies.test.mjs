import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { Box3, Matrix4, Vector3 } from 'three';
import { ExtendedTriangle } from 'three-mesh-bvh';

// A snapped rib can stay bent, but a loose piece cannot follow it through a
// tumble with no visible connection. Test the surfaces the player actually
// sees, across materials and local transforms. Exclude independent cargo.
function islands(scene, level) {
  const faces = [], bounds = new Box3();
  scene.traverse(node => {
    const mesh = node.getMesh();
    if (!mesh || /^(?:COLLISION|UCX_|SOCKET_)/.test(node.getName())) return;
    const tier = Number(/^LOD(\d+)_/.exec(node.getName())?.[1] ?? 0);
    if (tier !== level) return;
    const transform = new Matrix4().fromArray(node.getWorldMatrix());
    for (const primitive of mesh.listPrimitives()) {
      const positions = primitive.getAttribute('POSITION');
      const points = Array.from({ length: positions.getCount() }, (_, i) =>
        new Vector3().fromArray(positions.getElement(i, [])).applyMatrix4(transform));
      const indices = primitive.getIndices()?.getArray() ?? points.map((_, i) => i);
      for (let i = 0; i < indices.length; i += 3) {
        const triangle = new ExtendedTriangle();
        triangle.set(points[indices[i]], points[indices[i + 1]], points[indices[i + 2]]);
        assert.ok(triangle.getArea() > 0, 'collapsed face on ' + node.getName());
        const box = new Box3().setFromPoints([triangle.a, triangle.b, triangle.c]);
        bounds.union(box);
        faces.push({ triangle, box, name: node.getName() });
      }
    }
  });

  // Allow a few steps of position quantization. Sweep along X so only
  // neighbouring triangles ever need a full intersection or distance test.
  const gap = bounds.getSize(new Vector3()).length() * .00022;
  for (const face of faces) face.box.expandByScalar(gap);
  faces.sort((a, b) => a.box.min.x - b.box.min.x);
  const parent = faces.map((_, i) => i);
  const root = i => {
    while (i !== parent[i]) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  for (let i = 0; i < faces.length; i++) {
    const a = faces[i];
    for (let j = i + 1; j < faces.length; j++) {
      const b = faces[j];
      if (b.box.min.x > a.box.max.x) break;
      if (!a.box.intersectsBox(b.box)) continue;
      const left = root(i), right = root(j);
      if (left !== right && a.triangle.distanceToTriangle(b.triangle) <= gap) parent[left] = right;
    }
  }
  return [...new Set(parent.map((_, i) => root(i)))].map(i => faces[i].name);
}

test('salvage and yard hardware stay in one piece at each released distance', async () => {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const ids = [
    'solar_array', 'drill_platform_cold', 'repair_scaffold_bent', 'repair_scaffold',
    'pirate_sensor_mast', 'hull_rack', 'habitat_pod_derelict',
    'aftermath_frag_cable_bundle', 'aftermath_frag_rib_cluster', 'aftermath_frag_pipe_tangle',
    'aftermath_frag_strut_shard', 'aftermath_frag_plate_curl', 'aftermath_aft_dock_collar',
    'aftermath_deb_ore_freighter_ring_span', 'aftermath_deb_corvette_armor_belt',
    'aftermath_deb_liner_drive_pod', 'aftermath_aft_armor_slab_authored_down',
    'aftermath_frag_grating_sheet_authored_down', 'aftermath_deb_ore_freighter_hopper_lid_authored_down',
  ];
  for (const id of ids) {
    const path = new URL('../assets/ships/release/parts/places/place_' + id + '.glb', import.meta.url);
    const doc = await io.read(fileURLToPath(path));
    for (const level of id.endsWith('_authored_down') ? [0, 1, 2] : [0]) {
      const pieces = islands(doc.getRoot().listScenes()[0], level);
      assert.equal(pieces.length, 1, id + ' LOD' + level + ' disconnected near ' + pieces.join(', '));
    }
  }
});
