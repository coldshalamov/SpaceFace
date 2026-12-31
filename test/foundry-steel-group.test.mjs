// The hall's machinery, doors, presses and crane keep their own meshes and go out in three draws.
// Whatever each part's own draw would have shown has to be in the shared one, in the same order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { createFoundrySteelGroup } from '../src/render/arenaSets/foundrySteelGroup.js';
import { withSteelIslands } from '../src/render/arenaSets/foundrySteelSheet.js';
import { FOUNDRY_WALLS, foundryWallStates } from '../src/data/foundryStages.js';

const GROUPS = {
  'Foundry hall steel': ['machinery and trusses', 'gatehouse roof', 'blast door leaves', 'press rams', 'press frames', 'inner walls'],
  'Foundry crane steel': ['bridge crane', 'crane trolley', 'staged bridge crane', 'crane roof', 'crane cab'],
  'Foundry loose steel': ['opening steel', 'shutter'],
};

function rowsOf(parts) {
  const out = { matrix: [], tint: [], finish: [] };
  const m = new THREE.Matrix4();
  for (const part of parts) {
    if (!part?.visible) continue;
    for (let i = 0; i < part.count; i++) {
      part.getMatrixAt(i, m);
      out.matrix.push(...new Float32Array(m.premultiply(part.matrix).elements));
      out.tint.push(...(part.instanceColor ? part.instanceColor.array.slice(i * 3, i * 3 + 3) : [1, 1, 1]));
      out.finish.push(...part.geometry.attributes.foundryIsland.array.slice(i * 4, i * 4 + 4));
    }
  }
  return out;
}

function assertDrawn(set, at) {
  for (const [name, parts] of Object.entries(GROUPS)) {
    const group = set.root.getObjectByName(name);
    if (!group) continue;
    const meshes = parts.map(part => set.root.getObjectByName('Foundry ' + part)).filter(Boolean);
    for (const part of meshes) assert.equal(part.layers.mask, 0, `${part.name} is drawn twice ${at}`);
    const want = rowsOf(meshes), got = rowsOf([group]);
    assert.equal(group.visible, want.tint.length > 0, `${name} ${at}`);
    if (group.visible) assert.deepEqual(got, want, `${name} ${at}`);
  }
}

test('every steel part is in the shared draw as its own draw would have had it, wherever the camera goes', async t => {
  const set = createFoundrySet(new THREE.Scene(), { stagedWalls: true });
  t.after(() => set.dispose());
  await set.ready;
  set.anchorHall({ x: 0, z: 0 });
  set.setInnerWalls(foundryWallStates({ through: 14 }, 4, 1, true));
  set.installArenaToys([], 0);
  const eye = new THREE.PerspectiveCamera(55, 16 / 9, 1, 3000), pilot = new THREE.Vector3();
  set.applyStaticSectorVisibility(null);
  assertDrawn(set, 'behind the veil');
  let elapsed = 0, walls = 0;
  for (const [x, z] of [[0, 0], [-480, 380], [150, 100], [600, -500], [-1300, 700], [0, 0]]) {
    const wall = FOUNDRY_WALLS[walls++];
    if (wall) set.changeInnerWall({ t: elapsed, wallId: wall.id, to: 'open' });
    for (let i = 0; i < 40; i++) {
      elapsed += 1 / 4;
      set.frame(1 / 4, null, { simTime: elapsed, camera: eye });
      pilot.set(x + i, 0, z);
      eye.position.set(pilot.x, 330, pilot.z + 160);
      eye.lookAt(pilot);
      eye.updateMatrixWorld(true);
      set.root.updateMatrixWorld(true);
      set.applyStaticSectorVisibility(eye, pilot, new Map(), {});
      assertDrawn(set, `at ${x}, ${z}, ${elapsed} s`);
    }
  }
  const crane = set.root.getObjectByName('Foundry crane steel');
  const { center, radius } = crane.boundingSphere, corner = new THREE.Vector3(), m = new THREE.Matrix4();
  for (let i = 0; i < crane.count; i++) {
    crane.getMatrixAt(i, m);
    for (let k = 0; k < 8; k++) {
      corner.set(k & 1 ? .5 : -.5, k & 2 ? .5 : -.5, k & 4 ? .5 : -.5).applyMatrix4(m);
      assert.ok(corner.distanceTo(center) <= radius, 'the crane never leaves the sphere it is culled by');
    }
  }
});

test('a part takes its rows again only when it changed, and gets its place back when it returns', () => {
  const root = new THREE.Group(), box = new THREE.BoxGeometry(1, 1, 1);
  const part = (name, n, at) => {
    const rows = Array.from({ length: n }, (_, i) => [at + i, 0, 0, 1, 1, 1, 0xffffff, 0, i, 1]);
    const mesh = new THREE.InstancedMesh(withSteelIslands(box, rows), new THREE.MeshBasicMaterial(), n);
    mesh.name = name;
    rows.forEach(([x], i) => { mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, 0)); mesh.setColorAt(i, new THREE.Color(x)); });
    root.add(mesh);
    return mesh;
  };
  const a = part('a', 3, 1), b = part('b', 2, 10), c = part('c', 2, 20);
  const group = createFoundrySteelGroup(root, 'steel', box, 7, { receiveShadow: true });
  for (const mesh of [a, b, c]) group.add(mesh);
  assert.throws(() => group.add(part('d', 1, 30)), /no room/);
  const xs = () => Array.from({ length: group.mesh.count }, (_, i) => group.mesh.instanceMatrix.array[i * 16 + 12]);
  const uploads = () => [group.mesh.instanceMatrix.version, group.mesh.instanceColor.version, group.mesh.geometry.attributes.foundryIsland.version];
  group.publish();
  assert.deepEqual(xs(), [1, 2, 3, 10, 11, 20, 21]);
  const settled = uploads();
  group.publish();
  a.instanceMatrix.needsUpdate = true; // told, but nothing moved
  group.publish();
  assert.deepEqual(uploads(), settled);
  b.visible = false;
  group.publish();
  assert.deepEqual(xs(), [1, 2, 3, 20, 21]);
  b.visible = true;
  group.publish();
  assert.deepEqual(xs(), [1, 2, 3, 10, 11, 20, 21]);
  a.count = 1;
  c.setMatrixAt(1, new THREE.Matrix4().makeTranslation(99, 0, 0));
  c.instanceMatrix.needsUpdate = true;
  group.publish();
  assert.deepEqual(xs(), [1, 10, 11, 20, 99]);
  a.visible = b.visible = c.visible = false;
  group.publish();
  assert.equal(group.mesh.visible, false);
});
