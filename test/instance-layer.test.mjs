// Instance layer: membership, minimal uploads, zero steady-state allocation, and matrices that equal
// what the per-entity Object3D path (applySnapshotPoseToMesh) produces for the same poses.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createInstanceLayer, composePartMatrix } from '../src/render/instanceLayer/instanceLayer.js';
import { createPoseFeed, FREE_ATTITUDE_FLAG } from '../src/render/instanceLayer/feedFromPoseTable.js';
import { createAppearance, installInstanceAppearance } from '../src/render/instanceLayer/instanceAppearance.js';
import { applySnapshotPoseToMesh } from '../src/render/snapshotFence.js';
import { createLeanBodies } from '../src/render/instanceLayer/leanBodies.js';
import { shouldSubmitEntityMesh } from '../src/render/entityMeshVisibility.js';
import { archetypeIndexOf } from '../src/data/archetypeKeys.js';

function lcg(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

function hullParts(shared) {
  const mats = shared || [new THREE.MeshStandardMaterial({ color: 0x778899 }), new THREE.MeshStandardMaterial({ color: 0xff3300 })];
  return {
    mats,
    parts: [
      { geometry: new THREE.BoxGeometry(2, 1, 1), material: mats[0], banks: true },
      { geometry: new THREE.ConeGeometry(0.5, 2, 6), material: mats[1], banks: true,
        localMatrix: new THREE.Matrix4().makeTranslation(1.5, 0.1, -0.2) },
      { geometry: new THREE.PlaneGeometry(1, 1), material: mats[0], banks: false, castShadow: false,
        localMatrix: new THREE.Matrix4().makeScale(3, 3, 3) },
    ],
  };
}

function makeLayer(budget = 64) {
  const layer = createInstanceLayer();
  layer.registerArchetype('hull', hullParts().parts, { budget });
  layer.registerArchetype('rock', [{ geometry: new THREE.IcosahedronGeometry(1, 1), material: new THREE.MeshStandardMaterial() }], { budget });
  layer.freeze();
  return layer;
}
const trans = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
const keyOf = (layer, name) => layer.keyList.find(k => k.label === name || k.name === name);

test('draw keys are one per (geometry, material, shadow) pair, shared across members', () => {
  const layer = makeLayer();
  assert.equal(layer.drawKeyCount(), 4); // 3 hull parts + 1 rock
  for (let i = 0; i < 50; i++) layer.setMember(i, 'hull', trans(i, 0, 0));
  assert.equal(layer.meshes().filter(m => m.count > 0).length, 3);
  assert.equal(layer.meshes().length, 4);
  const shadows = layer.meshes().map(m => m.castShadow);
  assert.deepEqual(shadows.filter(Boolean).length, 3); // plane opted out: one decision per key
});

test('membership: add, swap-remove and the id->slot map stay consistent', () => {
  const layer = makeLayer();
  const rng = lcg(7);
  const live = new Map();
  for (let step = 0; step < 600; step++) {
    const id = Math.floor(rng() * 40);
    if (rng() < 0.55) {
      const m = trans(id, step, -id);
      layer.setMember(id, id % 3 ? 'hull' : 'rock', m); live.set(id, [id % 3 ? 'hull' : 'rock', step]);
      if (live.get(id)[1] !== step) assert.fail('unreachable');
    } else if (live.has(id)) { layer.removeMember(id); live.delete(id); }
    // setMember with a different archetype re-seats; track by last write
  }
  // Rebuild expectation: every live id's translation must sit in its keys at its current slot.
  for (const key of layer.keyList) {
    for (let s = 0; s < key.count; s++) {
      const h = key.slotMember[s];
      assert.ok(h >= 0);
      assert.equal(layer._memberSlots[h * layer._maxParts + key.slotPart[s]], s);
    }
  }
  let slots = 0;
  for (const key of layer.keyList) slots += key.count;
  assert.equal(layer.stats.slots, slots);
  assert.equal(layer.memberCount(), live.size);
  for (const [id, [arch, step]] of live) {
    const h = layer._byId.get(id);
    const a = layer.archetypes.get(arch);
    const key = a.parts[0].key;
    const slot = layer._memberSlots[h * layer._maxParts];
    assert.equal(key.matrices[slot * 16 + 12], Math.fround(id));
    assert.equal(key.matrices[slot * 16 + 13], Math.fround(step));
    assert.equal(key.slotMember[slot], h);
  }
});

test('removal moves the last instance into the hole and the moved member keeps its matrix', () => {
  const layer = makeLayer();
  for (let i = 0; i < 5; i++) layer.setMember(100 + i, 'rock', trans(i, 0, 0));
  const key = layer.archetypes.get('rock').parts[0].key;
  layer.removeMember(101);
  assert.equal(key.count, 4);
  assert.equal(key.mesh.count, 4);
  const h = layer._byId.get(104);
  const slot = layer._memberSlots[h * layer._maxParts];
  assert.equal(slot, 1);
  assert.equal(key.matrices[slot * 16 + 12], 4);
  assert.equal(layer.hasMember(101), false);
  assert.equal(layer.removeMember(101), false);
});

test('dirty ranges are minimal and a still frame uploads nothing', () => {
  const layer = makeLayer();
  for (let i = 0; i < 20; i++) layer.setMember(i, 'rock', trans(i, 0, 0));
  const key = layer.archetypes.get('rock').parts[0].key;
  layer.commit();
  const attr = key.mesh.instanceMatrix;
  assert.equal(attr.updateRanges.length, 1);
  assert.equal(attr.updateRanges[0].count, 20 * 16);
  attr.clearUpdateRanges(); // the renderer consumed the upload
  const v = attr.version;
  for (let i = 0; i < 20; i++) layer.setMember(i, 'rock', trans(i, 0, 0));
  layer.commit();
  assert.equal(attr.updateRanges.length, 0);
  assert.equal(attr.version, v);
  assert.equal(layer.stats.instancesUploaded, 0);
  layer.setMember(7, 'rock', trans(7, 5, 0));
  layer.setMember(9, 'rock', trans(9, 5, 0));
  layer.commit();
  assert.equal(attr.updateRanges.length, 1);
  assert.equal(attr.updateRanges[0].start, 7 * 16);
  assert.equal(attr.updateRanges[0].count, 3 * 16);
  assert.equal(attr.version, v + 1);
  // An unconsumed range widens rather than being lost.
  layer.setMember(2, 'rock', trans(2, 5, 0));
  layer.commit();
  assert.equal(attr.updateRanges.length, 1);
  assert.equal(attr.updateRanges[0].start, 2 * 16);
  assert.equal(attr.updateRanges[0].count, 8 * 16);
});

test('appearance writes only dirty appearance ranges and defaults mean "plain material"', () => {
  const layer = makeLayer();
  layer.setMember(1, 'rock', trans(0, 0, 0));
  layer.setMember(2, 'rock', trans(1, 0, 0));
  const key = layer.archetypes.get('rock').parts[0].key;
  assert.deepEqual([...key.colors.subarray(0, 3)], [1, 1, 1]);
  assert.deepEqual([...key.params.subarray(0, 4)], [0, 0, 0, 0]);
  layer.commit();
  key.mesh.instanceColor.clearUpdateRanges(); key.paramAttr.clearUpdateRanges();
  const a = createAppearance(); a.r = 0.2; a.glow = 0.5; a.dissolve = 0.25;
  layer.setMember(2, 'rock', trans(1, 0, 0), a);
  layer.commit();
  assert.equal(key.paramAttr.updateRanges[0].start, 4);
  assert.equal(key.paramAttr.updateRanges[0].count, 4);
  assert.equal(key.params[4], 0.5);
  assert.equal(key.params[6], 0.25);
  assert.equal(key.colors[3], Math.fround(0.2));
});

test('a full key drops the member and never reallocates', () => {
  const layer = createInstanceLayer();
  layer.registerArchetype('r', [{ geometry: new THREE.BoxGeometry(), material: new THREE.MeshStandardMaterial() }], { budget: 2 });
  layer.freeze();
  const key = layer.keyList[0];
  const buffer = key.matrices;
  let ok = 0;
  for (let i = 0; i < 10; i++) if (layer.setMember(i, 'r', trans(i, 0, 0))) ok++;
  assert.equal(ok, 4); // budget 2 x 2
  assert.equal(layer.stats.overflow, 6);
  assert.equal(key.matrices, buffer);
  assert.equal(layer.stats.reallocations, 0);
  assert.equal(layer.setMember(99, 'nope', trans(0, 0, 0)), false);
  assert.equal(layer.stats.unknownArchetype, 1);
  // Registration after freeze is the sector-load path now (append-only); it no longer throws.
  assert.doesNotThrow(() => layer.registerArchetype('late', [{ geometry: new THREE.BoxGeometry(), material: new THREE.MeshStandardMaterial() }]));
});

test('appendArchetype after freeze: existing keys, slots and buffers are untouched; members of old and new draw', () => {
  const rockSource = new THREE.MeshStandardMaterial();
  const rockGeo = new THREE.IcosahedronGeometry(1, 1);
  const layer = createInstanceLayer();
  layer.registerArchetype('hull', hullParts().parts, { budget: 8 });
  layer.registerArchetype('rock', [{ geometry: rockGeo, material: rockSource }], { budget: 8 });
  layer.freeze();
  for (let i = 0; i < 6; i++) layer.setMember(i, 'hull', trans(i, 1, 2));
  layer.setMember(70, 'rock', trans(5, 6, 7));
  layer.commit();
  const before = layer.keyList.map(k => [k.name, k.mesh, k.matrices, k.capacity, k.count]);
  const sourceMaterial = new THREE.MeshStandardMaterial();
  const octa = new THREE.OctahedronGeometry(1);
  // A body whose only part shares an existing draw key's geometry + (cloned) material identity is minted a new key.
  const arch = layer.appendArchetype('rock2', [
    { geometry: rockGeo, material: rockSource },
    { geometry: octa, material: sourceMaterial },
    { geometry: octa, material: sourceMaterial },
  ], { budget: 4 });
  assert.equal(layer.frozen, true);
  assert.equal(layer.stats.appended, 1);
  assert.equal(layer.stats.reallocations, 0);
  assert.equal(arch.parts.length, 3);
  // Nothing that existed moved.
  for (const [name, mesh, matrices, capacity, count] of before) {
    const key = layer.keys.get(name);
    assert.equal(key.mesh, mesh); assert.equal(key.matrices, matrices); assert.equal(key.capacity, capacity); assert.equal(key.count, count);
  }
  const minted = arch.parts[0].key;
  assert.ok(minted.name.includes('+'), 'a part over an existing draw key gets its own key');
  assert.notEqual(minted, layer.archetypes.get('rock').parts[0].key);
  assert.ok(minted.mesh && layer.root.children.includes(minted.mesh), 'the appended mesh is in the layer root');
  // The two octahedron parts share one new key.
  assert.equal(arch.parts[1].key, arch.parts[2].key);
  // Both old and appended archetypes draw, and a part count above the old stride re-seats nothing.
  assert.equal(layer.setMember(900, 'rock2', trans(9, 9, 9)), true);
  assert.equal(layer.setMember(901, 'rock2', trans(8, 8, 8)), true);
  layer.commit();
  assert.equal(arch.parts[1].key.count, 4);
  const hullKey = layer.archetypes.get('hull').parts[0].key;
  assert.equal(hullKey.matrices[12 + 0 * 16 + 0], 0, 'old slot 0 translation x');
  assert.equal(layer.keyList[0].matrices[12 + 16 * 5], 5, 'old member 5 still at its slot');
  // Appended capacity overflows (counted) rather than growing.
  const stats = layer.stats.overflow;
  for (let i = 0; i < 10; i++) layer.setMember(1000 + i, 'rock2', trans(i, 0, 0));
  assert.ok(layer.stats.overflow > stats);
  assert.equal(layer.stats.reallocations, 0);
});

test('appendArchetype with more parts than any registered archetype widens the slot table without losing live slots', () => {
  const layer = makeLayer(4);
  for (let i = 0; i < 4; i++) layer.setMember(i, 'hull', trans(i, i, i));
  const many = Array.from({ length: 6 }, (_, i) => ({ geometry: new THREE.BoxGeometry(1 + i, 1, 1), material: new THREE.MeshStandardMaterial() }));
  layer.appendArchetype('wide', many, { budget: 2 });
  for (let i = 0; i < 4; i++) {
    layer.setMember(i, 'hull', trans(i + 10, i, i)); // re-write through the widened table
  }
  layer.setMember(50, 'wide', trans(1, 1, 1));
  layer.removeMember(1); // swap-remove still repoints the moved member
  assert.equal(layer.hasMember(50), true);
  assert.equal(layer.memberCount(), 4);
  layer.commit();
  const hullKey = layer.archetypes.get('hull').parts[0].key;
  assert.equal(hullKey.count, 3);
});

test('bounding sphere covers every member and the key hides when empty', () => {
  const layer = makeLayer();
  layer.setMember(1, 'rock', trans(-100, 0, 0));
  layer.setMember(2, 'rock', trans(300, 20, -40));
  layer.commit();
  const key = layer.archetypes.get('rock').parts[0].key;
  assert.equal(key.mesh.visible, true);
  for (const p of [[-100, 0, 0], [300, 20, -40]]) {
    assert.ok(key.sphere.center.distanceTo(new THREE.Vector3(...p)) + key.geomRadius <= key.sphere.radius + 1e-6);
  }
  layer.removeMember(1); layer.removeMember(2);
  layer.commit();
  assert.equal(key.mesh.visible, false);
});

test('the appearance hook patches stock chunks, chains an existing hook and keys the program', () => {
  const m = new THREE.MeshStandardMaterial();
  let chained = 0;
  m.onBeforeCompile = (shader) => { chained++; shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n/*hull*/'); };
  const plainKey = m.customProgramCacheKey();
  installInstanceAppearance(m);
  assert.notEqual(m.customProgramCacheKey(), plainKey);
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  m.onBeforeCompile(shader, null);
  assert.equal(chained, 1);
  assert.match(shader.vertexShader, /attribute vec4 aInstParams/);
  assert.match(shader.vertexShader, /vInstParams = aInstParams/);
  assert.match(shader.fragmentShader, /discard/);
  assert.match(shader.fragmentShader, /uInstGlow \* vInstParams\.x/);
  assert.match(shader.fragmentShader, /\/\*hull\*\//);
  assert.ok(shader.uniforms.uInstGlow);
  const again = m.onBeforeCompile; installInstanceAppearance(m); assert.equal(m.onBeforeCompile, again);
});

test('layer clones materials: the source is untouched, shared sources share one clone', () => {
  const src = new THREE.MeshStandardMaterial({ color: 0x123456 });
  const layer = createInstanceLayer();
  layer.registerArchetype('a', [{ geometry: new THREE.BoxGeometry(), material: src }]);
  layer.registerArchetype('b', [{ geometry: new THREE.BoxGeometry(), material: src }]);
  assert.equal(src.userData.sfInstanceAppearance, undefined);
  assert.equal(layer.keyList[0].material, layer.keyList[1].material);
  assert.notEqual(layer.keyList[0].material, src);
  assert.equal(layer.keyList[0].material.color.getHex(), 0x123456);
});

// ---- pose parity ------------------------------------------------------------------------------

function makeSnapshot(n, rng, ids, base = null, hop = 0) {
  const columns = {
    entityId: new Uint32Array(n), generation: new Uint32Array(n).fill(3), archetype: new Uint32Array(n),
    position: new Float32Array(n * 3), quaternion: new Float32Array(n * 4), scale: new Float32Array(n * 3),
    bank: new Float32Array(n), pitch: new Float32Array(n), flags: new Uint32Array(n),
  };
  for (let i = 0; i < n; i++) {
    const id = ids[i];
    const b = base ? base.get(id) : null;
    columns.entityId[i] = id;
    columns.archetype[i] = id % 2;
    const x = b ? b.x + (rng() - 0.5) * hop : (rng() - 0.5) * 8000;
    const y = b ? b.y : (rng() - 0.5) * 20;
    const z = b ? b.z + (rng() - 0.5) * hop : (rng() - 0.5) * 8000;
    columns.position.set([x, y, z], i * 3);
    const free = i % 9 === 4;
    if (free) {
      const q = new THREE.Quaternion().random();
      columns.quaternion.set([q.x, q.y, q.z, q.w], i * 4);
      columns.flags[i] = FREE_ATTITUDE_FLAG;
    } else {
      const yaw = (b ? b.yaw + (rng() - 0.5) * 0.3 : (rng() - 0.5) * Math.PI * 2);
      columns.quaternion.set([0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], i * 4);
    }
    const s = 0.5 + rng() * 3;
    columns.scale.set([s, s, s], i * 3);
    columns.bank[i] = i % 5 === 0 ? 0 : (rng() - 0.5) * 0.8;
    columns.pitch[i] = i % 7 === 0 ? 0 : (rng() - 0.5) * 0.5;
  }
  return { count: n, columns, simTime: 10, sequence: 1 };
}

function snapshotBase(snap) {
  const map = new Map();
  for (let i = 0; i < snap.count; i++) {
    const q = snap.columns.quaternion;
    map.set(snap.columns.entityId[i], {
      x: snap.columns.position[i * 3], y: snap.columns.position[i * 3 + 1], z: snap.columns.position[i * 3 + 2],
      yaw: -2 * Math.atan2(q[i * 4 + 1], q[i * 4 + 3]) * -1,
    });
  }
  return map;
}

function referenceWorld(snap, prev, alpha, origin, id, parts, scaleCol) {
  const root = new THREE.Group();
  const hull = new THREE.Group();
  root.add(hull);
  root.userData.hull = hull;
  const i = [...snap.columns.entityId].indexOf(id);
  assert.ok(applySnapshotPoseToMesh(root, snap, id, origin, prev, alpha));
  root.scale.set(snap.columns.scale[i * 3], snap.columns.scale[i * 3 + 1], snap.columns.scale[i * 3 + 2]);
  const leaves = parts.map(p => {
    const leaf = new THREE.Mesh();
    if (p.localMatrix) p.localMatrix.decompose(leaf.position, leaf.quaternion, leaf.scale);
    (p.banks ? hull : root).add(leaf);
    return leaf;
  });
  root.updateMatrixWorld(true);
  return leaves.map(l => l.matrixWorld.clone());
}

test('feedColumns matrices equal the Object3D path: bit-exact in float64, <=1e-6 relative in float32', () => {
  const rng = lcg(99);
  const N = 1000;
  const ids = Array.from({ length: N }, (_, i) => 5000 + i * 3);
  const prev = makeSnapshot(N, rng, ids);
  const snap = makeSnapshot(N, rng, ids, snapshotBase(prev), 14);
  // Shuffle `previous` order and drop 40 rows so the id lookup is what pairs them.
  const keep = ids.filter((_, i) => i % 25 !== 3).reverse();
  const prevShuffled = makeSnapshot(keep.length, lcg(99), keep);
  // Rebuild prev rows with the original positions for the kept ids.
  const origIndex = new Map(ids.map((id, i) => [id, i]));
  keep.forEach((id, row) => {
    const o = origIndex.get(id);
    for (const [name, stride] of [['position', 3], ['quaternion', 4], ['scale', 3]]) {
      prevShuffled.columns[name].set(prev.columns[name].subarray(o * stride, o * stride + stride), row * stride);
    }
    prevShuffled.columns.bank[row] = prev.columns.bank[o]; prevShuffled.columns.pitch[row] = prev.columns.pitch[o];
    prevShuffled.columns.flags[row] = prev.columns.flags[o];
  });
  prevShuffled.simTime = 10 - 1 / 60;
  const origin = { x: 1234.5, y: 0.25, z: -987.75 };
  const { parts } = hullParts();
  const archNames = ['hull', 'hull'];

  for (const alpha of [1, 0.37, 1.4]) {
    // Recording stub: capture the exact float64 inputs the real layer would receive.
    const recorded = new Map();
    const stub = {
      beginFrame() {}, sweep() {},
      setMember(id, arch, world, app, hull) {
        const out = parts.map(p => composePartMatrix(new THREE.Matrix4(), world, hull, p.localMatrix || null, p.banks));
        recorded.set(id, out); return true;
      },
    };
    createPoseFeed(stub, { archetypeOf: (id, code) => archNames[code] }).feedColumns(snap, alpha === 1 ? null : prevShuffled, alpha, origin);
    assert.equal(recorded.size, N);

    const layer = createInstanceLayer();
    layer.registerArchetype('hull', parts, { budget: N });
    layer.freeze();
    createPoseFeed(layer, { archetypeOf: (id, code) => archNames[code] }).feedColumns(snap, alpha === 1 ? null : prevShuffled, alpha, origin);
    layer.commit();
    let worst = 0;
    for (let r = 0; r < N; r += 1) {
      const id = ids[r];
      const ref = referenceWorld(snap, alpha === 1 ? null : prevShuffled, alpha, origin, id, parts);
      const got = recorded.get(id);
      const h = layer._byId.get(id);
      for (let p = 0; p < parts.length; p++) {
        for (let k = 0; k < 16; k++) {
          const a = got[p].elements[k]; const b = ref[p].elements[k];
          assert.ok(Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(b)), `f64 id ${id} part ${p} el ${k}: ${a} vs ${b}`);
        }
        const key = layer.archetypes.get('hull').parts[p].key;
        const slot = layer._memberSlots[h * layer._maxParts + p];
        for (let k = 0; k < 16; k++) {
          const f = key.matrices[slot * 16 + k]; const b = ref[p].elements[k];
          const e = Math.abs(f - b) / Math.max(1, Math.abs(b));
          if (e > worst) worst = e;
        }
      }
    }
    assert.ok(worst <= 1e-6, `float32 worst relative error ${worst}`);
  }
});

test('feedPoseRows draws what feedColumns draws for the same bodies (planar and free)', () => {
  const rng = lcg(5);
  const n = 200;
  const rows = new Float64Array(n * 16);
  const cols = { entityId: new Uint32Array(n), position: new Float32Array(n * 3), quaternion: new Float32Array(n * 4),
    bank: new Float32Array(n), pitch: new Float32Array(n), flags: new Uint32Array(n) };
  for (let i = 0; i < n; i++) {
    const o = i * 16; const rot = (rng() - 0.5) * 6; const free = i % 8 === 0;
    rows[o] = 40 + i; rows[o + 3] = Math.fround((rng() - 0.5) * 900); rows[o + 4] = Math.fround(rng() * 5);
    rows[o + 5] = Math.fround((rng() - 0.5) * 900); rows[o + 6] = rot;
    rows[o + 7] = Math.fround((rng() - 0.5) * 0.5); rows[o + 8] = Math.fround((rng() - 0.5) * 0.3);
    let q = [0, Math.sin(rot / 2), 0, Math.cos(rot / 2)];
    if (free) { const r = new THREE.Quaternion().random(); rows.set([r.x, r.y, r.z, r.w], o + 12); q = [-r.x, -r.y, -r.z, r.w]; }
    cols.entityId[i] = rows[o]; cols.position.set([rows[o + 3], rows[o + 4], rows[o + 5]], i * 3);
    cols.quaternion.set(q.map(Math.fround), i * 4); cols.bank[i] = rows[o + 7]; cols.pitch[i] = rows[o + 8];
    cols.flags[i] = free ? FREE_ATTITUDE_FLAG : 0;
  }
  const grab = (run) => {
    const got = new Map();
    const stub = { beginFrame() {}, sweep() {}, setMember(id, a, w, ap, h) { got.set(id, [w.clone(), h && h.clone()]); return true; } };
    run(createPoseFeed(stub, { archetypeOf: () => 'x' }));
    return got;
  };
  const a = grab(f => f.feedColumns({ count: n, columns: cols, simTime: 1 }, null, 1, null));
  const b = grab(f => f.feedPoseRows({ count: n, rows, simTime: 1 }, null, 1, null));
  for (const [id, [w, h]] of a) {
    const [w2, h2] = b.get(id);
    for (let k = 0; k < 16; k++) {
      assert.ok(Math.abs(w.elements[k] - w2.elements[k]) < 1e-6 * Math.max(1, Math.abs(w.elements[k])), `root ${id} ${k}`);
      if (h && h2) assert.ok(Math.abs(h.elements[k] - h2.elements[k]) < 1e-6, `hull ${id} ${k}`);
    }
    assert.equal(!!h, !!h2);
  }
});

test('the feed removes bodies that leave the snapshot', () => {
  const layer = makeLayer();
  const rng = lcg(3);
  const feed = createPoseFeed(layer, { archetypeOf: () => 'rock' });
  const ids = [1, 2, 3, 4, 5];
  feed.feedColumns(makeSnapshot(5, rng, ids), null, 1, null);
  assert.equal(layer.memberCount(), 5);
  feed.feedColumns(makeSnapshot(3, rng, [2, 4, 5]), null, 1, null);
  assert.equal(layer.memberCount(), 3);
  assert.equal(layer.hasMember(1), false);
});

test('steady-state feed + commit allocates nothing that grows the heap', () => {
  const rng = lcg(11);
  const N = 2000;
  const ids = Array.from({ length: N }, (_, i) => 1 + i);
  const layer = createInstanceLayer();
  layer.registerArchetype('hull', hullParts().parts, { budget: N });
  layer.freeze();
  const snaps = [makeSnapshot(N, rng, ids), makeSnapshot(N, rng, ids)];
  const feed = createPoseFeed(layer, { archetypeOf: () => 'hull' });
  const buffers = layer.keyList.map(k => k.matrices);
  const run = (frames) => {
    for (let f = 0; f < frames; f++) {
      feed.feedColumns(snaps[f & 1], snaps[(f + 1) & 1], 0.5, null);
      layer.commit();
      for (const k of layer.keyList) {
        k.mesh.instanceMatrix.clearUpdateRanges(); k.mesh.instanceColor.clearUpdateRanges(); k.paramAttr.clearUpdateRanges();
      }
    }
  };
  run(30);
  if (globalThis.gc) globalThis.gc();
  const before = process.memoryUsage().heapUsed;
  run(150);
  const grown = process.memoryUsage().heapUsed - before;
  // 150 frames x 2000 members: even 16 bytes of garbage per member would be ~4.8 MB of churn.
  assert.ok(grown < 3 * 1024 * 1024, `heap grew ${grown} bytes`);
  assert.deepEqual(layer.keyList.map(k => k.matrices), buffers);
  assert.equal(layer.stats.reallocations, 0);
  assert.equal(layer.memberCount(), N);
});


test('registered visual keys map to published IDs and the drawn member hands off its mesh', () => {
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  const lean = createLeanBodies({ twinCheck: false, build: () => {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(geometry, material));
    return root;
  } });
  const ship = { id: 42, type: 'ship', data: { defId: 'ship_wasp' } };
  assert.equal(lean.registerSpec(ship), true);
  const key = lean.keyOf(ship);
  const family = lean.archetypes.get(key);
  assert.equal(lean.archetypeIdForVisualKey(key), archetypeIndexOf(ship));
  assert.notEqual(lean.archetypeIdForVisualKey(key), 0);
  assert.equal(lean.archetypeIdForVisualKey('missing'), 0);
  const options = { leanBodies: lean, entity: ship, onLiveGlass: true };
  assert.equal(shouldSubmitEntityMesh(options), true);
  lean.freeze();
  const feed = createPoseFeed(lean.layer, { archetypeOf: () => lean.archetypeFor(key) });
  feed.feedColumns(makeSnapshot(1, lcg(3), [ship.id]), null, 1, null);
  assert.equal(shouldSubmitEntityMesh(options), true, 'registration and membership alone do not claim the family');
  family.instanceLayerOwnsFamily = true;
  assert.equal(shouldSubmitEntityMesh(options), false);
  lean.layer.removeMember(ship.id);
  assert.equal(shouldSubmitEntityMesh(options), true, 'a missing member keeps its ordinary mesh');
  lean.dispose();
});
