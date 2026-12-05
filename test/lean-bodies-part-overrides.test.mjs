// Instance layer, step B2: per-member part overrides and the full appearance contract.
//   * a driven part's slot equals the Object3D chain root -> hull -> parent chain -> leaf;
//   * a hidden part is a zero-scale matrix in place (draw count and slot map unchanged);
//   * the per-instance hit flash is hullHitFlash's colour exactly; alpha / emissiveScale ride in
//     aInstParams2 and write only the slot they belong to.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createInstanceLayer, composePartMatrix } from '../src/render/instanceLayer/instanceLayer.js';
import {
  createAppearance, installInstanceAppearance, instanceFlashEmissive, isInstanceFlashable,
  INSTANCE_FLASH_COLOR, INSTANCE_PARAMS2_ATTRIBUTE,
} from '../src/render/instanceLayer/instanceAppearance.js';
import { syncHullHitFlash, HULL_FLASH_INTENSITY } from '../src/render/hullHitFlash.js';

function lcg(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

function randomTrs(rand, object, spread = 4, scaleLo = 0.5) {
  object.position.set((rand() - 0.5) * spread, (rand() - 0.5) * spread, (rand() - 0.5) * spread);
  object.quaternion.setFromEuler(new THREE.Euler(rand() * 6.28, rand() * 6.28, rand() * 6.28));
  object.scale.set(scaleLo + rand(), scaleLo + rand(), scaleLo + rand());
  object.updateMatrix();
  return object;
}

function slotMatrix(layer, entityId, archName, partIndex) {
  const arch = layer.archetypes.get(archName);
  const h = layer._byId.get(entityId);
  const slot = layer._memberSlots[h * layer._maxParts + partIndex];
  const key = arch.parts[partIndex].key;
  return { key, slot, m: Array.from(key.matrices.subarray(slot * 16, slot * 16 + 16)) };
}

function assertMatrixClose(actual, expected, label) {
  let scale = 1;
  for (const v of expected) scale = Math.max(scale, Math.abs(v));
  const tol = 1e-6 * scale;
  for (let i = 0; i < 16; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) <= tol, `${label}: element ${i} ${actual[i]} vs ${expected[i]} (tol ${tol})`);
  }
}

// root -> hull -> pa -> leafA (driven, banks); root -> pb -> leafB (driven, no bank);
// hull -> leafC (static, banks, rest local); root -> leafD (static, no bank).
function makeRig(rand) {
  const root = randomTrs(rand, new THREE.Object3D(), 60);
  const hull = randomTrs(rand, new THREE.Object3D(), 1);
  const pa = randomTrs(rand, new THREE.Object3D());
  const leafA = randomTrs(rand, new THREE.Object3D());
  const pb = randomTrs(rand, new THREE.Object3D());
  const leafB = randomTrs(rand, new THREE.Object3D());
  const leafC = randomTrs(rand, new THREE.Object3D());
  const leafD = randomTrs(rand, new THREE.Object3D());
  root.add(hull); hull.add(pa); pa.add(leafA); root.add(pb); pb.add(leafB); hull.add(leafC); root.add(leafD);
  root.updateMatrixWorld(true);
  return { root, hull, pa, leafA, pb, leafB, leafC, leafD };
}

function rigParts(rig, mats) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  return [
    { geometry: geo, material: mats[0], banks: true, localMatrix: rig.leafC.matrix.clone() },
    { geometry: new THREE.ConeGeometry(0.4, 1, 5), material: mats[1], banks: true, driven: true },
    { geometry: geo, material: mats[1], banks: false, driven: true },
    { geometry: new THREE.SphereGeometry(0.5, 6, 4), material: mats[0], banks: false, localMatrix: rig.leafD.matrix.clone() },
  ];
}

function chainLocal(out, ...nodes) {
  out.identity();
  for (const n of nodes) out.multiply(n.matrix);
  return out;
}

test('driven part slots equal the Object3D chain root -> hull -> parent chain -> leaf (random rigs)', () => {
  const rand = lcg(20261205);
  const mats = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial({ color: 0x884422 })];
  const layer = createInstanceLayer();
  const rig0 = makeRig(rand);
  const arch = layer.registerArchetype('rig', rigParts(rig0, mats), { budget: 16 });
  layer.freeze();
  assert.deepEqual(arch.driven, [1, 2]);
  assert.equal(arch.drivenCount, 2);

  const local = new THREE.Matrix4();
  const out = new THREE.Matrix4();
  const members = new Map();
  for (let id = 1; id <= 12; id++) {
    const rig = makeRig(rand);
    // The rest locals of the static parts belong to the archetype: give every rig the same ones.
    rig.leafC.matrix.copy(rig0.leafC.matrix); rig.leafC.matrix.decompose(rig.leafC.position, rig.leafC.quaternion, rig.leafC.scale);
    rig.leafD.matrix.copy(rig0.leafD.matrix); rig.leafD.matrix.decompose(rig.leafD.position, rig.leafD.quaternion, rig.leafD.scale);
    rig.root.updateMatrixWorld(true);
    const ov = layer.createPartOverrides('rig');
    chainLocal(local, rig.pa, rig.leafA).toArray(ov.locals, 0);
    chainLocal(local, rig.pb, rig.leafB).toArray(ov.locals, 16);
    assert.equal(layer.setMember(id, 'rig', rig.root.matrix, null, rig.hull.matrix), true);
    assert.equal(layer.setMemberParts(id, ov), true);
    members.set(id, { rig, ov });
  }
  // A swap-remove repoints slots: the moved members must still compose their own overrides.
  layer.removeMember(3); layer.removeMember(7); members.delete(3); members.delete(7);
  for (const [id, { rig, ov }] of members) {
    // Move every driven node again and re-feed through setMember (the bound record is read).
    randomTrs(rand, rig.pa); randomTrs(rand, rig.leafB); randomTrs(rand, rig.root, 60); randomTrs(rand, rig.hull, 1);
    rig.root.updateMatrixWorld(true);
    chainLocal(local, rig.pa, rig.leafA).toArray(ov.locals, 0);
    chainLocal(local, rig.pb, rig.leafB).toArray(ov.locals, 16);
    layer.setMember(id, 'rig', rig.root.matrix, null, rig.hull.matrix);
    const leaves = [rig.leafC, rig.leafA, rig.leafB, rig.leafD];
    for (let p = 0; p < 4; p++) {
      const expected = leaves[p].matrixWorld.elements;
      assertMatrixClose(slotMatrix(layer, id, 'rig', p).m, expected, `member ${id} part ${p}`);
    }
    // In doubles the composition is the chain to 1e-6 absolute; the slot is exactly that
    // composition (with the Float32 local the record carries) rounded once to float32.
    composePartMatrix(out, rig.root.matrix, rig.hull.matrix, chainLocal(local, rig.pa, rig.leafA), true);
    for (let i = 0; i < 16; i++) {
      assert.ok(Math.abs(out.elements[i] - rig.leafA.matrixWorld.elements[i]) <= 1e-6, `composePartMatrix ${id} element ${i}`);
    }
    const driven = [[1, 0, true], [2, 16, false]];
    for (const [p, offset, banks] of driven) {
      composePartMatrix(out, rig.root.matrix, rig.hull.matrix, local.fromArray(ov.locals, offset), banks);
      assert.deepEqual(slotMatrix(layer, id, 'rig', p).m, out.elements.map(Math.fround), `member ${id} part ${p} slot is the override composition`);
    }
  }
});

test('setMemberParts after setMember recomposes at once from the kept root and hull', () => {
  const rand = lcg(7);
  const layer = createInstanceLayer();
  const rig = makeRig(rand);
  layer.registerArchetype('rig', rigParts(rig, [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()]), { budget: 4 });
  layer.freeze();
  layer.setMember(1, 'rig', rig.root.matrix, null, rig.hull.matrix);
  // Unbound: driven parts sit at their rest local (identity here).
  const rest = new THREE.Matrix4().multiplyMatrices(rig.root.matrix, rig.hull.matrix);
  assertMatrixClose(slotMatrix(layer, 1, 'rig', 1).m, rest.elements, 'driven part at rest');
  const ov = layer.createPartOverrides('rig');
  chainLocal(new THREE.Matrix4(), rig.pa, rig.leafA).toArray(ov.locals, 0);
  chainLocal(new THREE.Matrix4(), rig.pb, rig.leafB).toArray(ov.locals, 16);
  layer.setMemberParts(1, ov);
  assertMatrixClose(slotMatrix(layer, 1, 'rig', 1).m, rig.leafA.matrixWorld.elements, 'bound after set');
  assertMatrixClose(slotMatrix(layer, 1, 'rig', 2).m, rig.leafB.matrixWorld.elements, 'bound after set, no bank');
  // Unbinding puts the driven parts back at rest.
  layer.setMemberParts(1, null);
  assertMatrixClose(slotMatrix(layer, 1, 'rig', 1).m, rest.elements, 'unbound');
  assert.equal(layer.setMemberParts(99, ov), false, 'not a live member');
});

test('a hidden part is a zero-scale matrix at its own translation; nothing reshuffles', () => {
  const rand = lcg(42);
  const layer = createInstanceLayer();
  const rig = makeRig(rand);
  layer.registerArchetype('rig', rigParts(rig, [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()]), { budget: 4 });
  layer.freeze();
  for (let id = 1; id <= 3; id++) layer.setMember(id, 'rig', rig.root.matrix, null, rig.hull.matrix);
  const before = slotMatrix(layer, 2, 'rig', 0);
  const countBefore = layer.keyList.map((k) => k.mesh.count);
  const slotsBefore = Array.from(layer._memberSlots);
  layer.commit();
  for (const k of layer.keyList) k.mesh.instanceMatrix.clearUpdateRanges();

  const ov = layer.createPartOverrides('rig');
  ov.visibleMask[0] &= ~(1 << 0); // hide part 0 (static, banking)
  layer.setMemberParts(2, ov);
  layer.setMember(2, 'rig', rig.root.matrix, null, rig.hull.matrix);
  const hidden = slotMatrix(layer, 2, 'rig', 0);
  assert.deepEqual(hidden.m.slice(0, 12), new Array(12).fill(0));
  assert.deepEqual(hidden.m.slice(12, 15), before.m.slice(12, 15), 'keeps the part translation (bounds stay put)');
  assert.equal(hidden.m[15], 1);
  assert.equal(hidden.slot, before.slot);
  assert.deepEqual(layer.keyList.map((k) => k.mesh.count), countBefore, 'draw counts unchanged');
  assert.deepEqual(Array.from(layer._memberSlots), slotsBefore, 'slot map unchanged');
  layer.commit();
  const r = hidden.key.mesh.instanceMatrix.updateRanges;
  assert.equal(r.length, 1);
  assert.equal(r[0].start, hidden.slot * 16);
  assert.equal(r[0].count, 16, 'only the hidden slot uploads');
  // Show it again: exact rest matrix back.
  ov.visibleMask[0] |= 1;
  layer.setMember(2, 'rig', rig.root.matrix, null, rig.hull.matrix);
  assert.deepEqual(slotMatrix(layer, 2, 'rig', 0).m, before.m);
});

test('hiding on a body with no driven parts works without a kept base, and unbinding restores it', () => {
  const layer = createInstanceLayer();
  const box = new THREE.BoxGeometry();
  layer.registerArchetype('rock', [
    { geometry: box, material: new THREE.MeshStandardMaterial(), banks: false },
    { geometry: box, material: new THREE.MeshStandardMaterial(), banks: false, localMatrix: new THREE.Matrix4().makeTranslation(2, 0, 0) },
  ], { budget: 2 });
  layer.freeze();
  const world = new THREE.Matrix4().compose(new THREE.Vector3(5, 1, -3), new THREE.Quaternion(0, 0.6, 0, 0.8), new THREE.Vector3(2, 2, 2));
  layer.setMember(1, 'rock', world);
  assert.equal(layer._memberBaseState[layer._byId.get(1)], 0, 'no driven parts, unbound: no base kept');
  const rest = slotMatrix(layer, 1, 'rock', 1).m;
  const ov = layer.createPartOverrides('rock');
  ov.visibleMask[0] = 0b01; // hide part 1
  layer.setMemberParts(1, ov);
  const hidden = slotMatrix(layer, 1, 'rock', 1).m;
  assert.deepEqual(hidden.slice(0, 12), new Array(12).fill(0));
  assert.deepEqual(hidden.slice(12), rest.slice(12));
  layer.setMember(1, 'rock', world); // bound now: the base is kept
  layer.setMemberParts(1, null);
  assert.deepEqual(slotMatrix(layer, 1, 'rock', 1).m, rest, 'unbinding shows the part at rest');
  assert.equal(layer._memberBaseState[layer._byId.get(1)], 0, 'an unbound static body stops keeping a base');
});

test('overrides that are too short for the archetype are refused at bind', () => {
  const rand = lcg(3);
  const layer = createInstanceLayer();
  const rig = makeRig(rand);
  layer.registerArchetype('rig', rigParts(rig, [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()]), { budget: 2 });
  layer.freeze();
  layer.setMember(1, 'rig', rig.root.matrix, null, rig.hull.matrix);
  assert.throws(() => layer.setMemberParts(1, { locals: new Float32Array(16), visibleMask: null, appearance: null }), /locals/);
  assert.throws(() => layer.setMemberParts(1, { locals: null, visibleMask: new Uint32Array(0), appearance: null }), /visibleMask/);
  assert.throws(() => layer.setMemberParts(1, { locals: null, visibleMask: null, appearance: [null] }), /appearance/);
});

test('unchanged overrides upload nothing (dirty-only rule)', () => {
  const rand = lcg(11);
  const layer = createInstanceLayer();
  const rig = makeRig(rand);
  layer.registerArchetype('rig', rigParts(rig, [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()]), { budget: 2 });
  layer.freeze();
  const ov = layer.createPartOverrides('rig');
  chainLocal(new THREE.Matrix4(), rig.pa, rig.leafA).toArray(ov.locals, 0);
  ov.appearance = [null, createAppearance(), null, null];
  ov.appearance[1].emissiveScale = 0.3;
  layer.setMember(1, 'rig', rig.root.matrix, createAppearance(), rig.hull.matrix);
  layer.setMemberParts(1, ov);
  layer.commit();
  for (const k of layer.keyList) { k.mesh.instanceMatrix.clearUpdateRanges(); k.mesh.instanceColor.clearUpdateRanges(); k.paramAttr.clearUpdateRanges(); k.param2Attr.clearUpdateRanges(); }
  layer.setMember(1, 'rig', rig.root.matrix, createAppearance(), rig.hull.matrix);
  const stats = layer.commit();
  assert.equal(stats.keysUploaded, 0);
  assert.equal(stats.instancesUploaded, 0);
});

test('aInstParams2 carries alpha and emissiveScale; defaults (1, 1); per-part looks write their slot only', () => {
  const layer = createInstanceLayer();
  const geo = new THREE.BoxGeometry();
  const mat = new THREE.MeshStandardMaterial({ emissive: 0x334455 });
  layer.registerArchetype('ship', [
    { geometry: geo, material: mat, banks: false },
    { geometry: new THREE.PlaneGeometry(), material: mat, banks: false, flash: false }, // a blink leaf
  ], { budget: 4 });
  layer.freeze();
  const key0 = layer.archetypes.get('ship').parts[0].key;
  const key1 = layer.archetypes.get('ship').parts[1].key;
  assert.equal(key0.mesh.geometry.getAttribute(INSTANCE_PARAMS2_ATTRIBUTE), key0.param2Attr);
  assert.deepEqual(Array.from(key0.params2.subarray(0, 8)), [1, 1, 0, 0, 1, 1, 0, 0], 'filled with defaults at freeze');
  layer.setMember(1, 'ship', new THREE.Matrix4());
  layer.setMember(2, 'ship', new THREE.Matrix4());
  const a = createAppearance();
  a.flash = 0.8; a.alpha = 0.5; a.emissiveScale = 0.25;
  layer.setMember(2, 'ship', new THREE.Matrix4(), a);
  assert.deepEqual(Array.from(key0.params2.subarray(4, 6)), [0.5, 0.25]);
  assert.equal(key0.params[5], Math.fround(0.8), 'flash level lands on the hull part');
  assert.equal(key1.params[5], 0, 'a flash:false part never takes the flash');
  assert.deepEqual(Array.from(key1.params2.subarray(4, 6)), [0.5, 0.25], 'alpha / emissiveScale still apply');

  // A per-part record overrides one slot and leaves the other part on the member appearance.
  layer.commit();
  for (const k of layer.keyList) { k.mesh.instanceColor.clearUpdateRanges(); k.paramAttr.clearUpdateRanges(); k.param2Attr.clearUpdateRanges(); }
  const ov = layer.createPartOverrides('ship');
  const nav = createAppearance(); nav.emissiveScale = 0.1;
  ov.appearance = [null, nav];
  layer.setMemberParts(2, ov);
  layer.setMember(2, 'ship', new THREE.Matrix4(), a);
  assert.deepEqual(Array.from(key1.params2.subarray(4, 6)), [1, Math.fround(0.1)]);
  assert.deepEqual(Array.from(key0.params2.subarray(4, 6)), [0.5, 0.25], 'other part keeps the member look');
  layer.commit();
  assert.equal(key0.param2Attr.updateRanges.length, 0, 'the untouched key uploads nothing');
  assert.equal(key1.param2Attr.updateRanges[0].start, 4);
  assert.equal(key1.param2Attr.updateRanges[0].count, 4);

  // Swap-remove carries params2 with the moved slot.
  layer.removeMember(1);
  assert.deepEqual(Array.from(key1.params2.subarray(0, 2)), [1, Math.fround(0.1)]);
});

test('the per-instance flash colour equals hullHitFlash for the same inputs', () => {
  const cases = [
    { emissive: [0, 0, 0], intensity: 1 },
    { emissive: [0.2, 0.1, 0.05], intensity: 1.7 },
    { emissive: [0.9, 0.4, 0.8], intensity: 0.35 },
  ];
  for (const c of cases) {
    for (const level of [0.1, 0.5, 1]) {
      for (const reduced of [false, true]) {
        const book = { level: (_id, _now, r) => (r ? level * 0.5 : level) };
        const authored = new THREE.MeshStandardMaterial({ emissive: new THREE.Color(...c.emissive), emissiveIntensity: c.intensity });
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(), authored);
        const group = new THREE.Group(); group.add(mesh);
        const applied = syncHullHitFlash('e', group, 0, reduced, book);
        assert.notEqual(mesh.material, authored, 'hullHitFlash swapped in its clone');
        const flashed = mesh.material.emissive.clone().multiplyScalar(mesh.material.emissiveIntensity);
        const mine = instanceFlashEmissive(new THREE.Color(), authored, applied);
        for (const ch of ['r', 'g', 'b']) assert.ok(Math.abs(mine[ch] - flashed[ch]) < 1e-12, `${ch} ${mine[ch]} vs ${flashed[ch]}`);
      }
    }
  }
  // Materials hullHitFlash leaves alone draw no flash per instance either.
  const skipped = [
    new THREE.MeshStandardMaterial({ emissive: 0x112233, transparent: true }),
    new THREE.MeshStandardMaterial({ emissive: 0x112233, blending: THREE.AdditiveBlending }),
    Object.assign(new THREE.MeshStandardMaterial({ emissive: 0x112233 }), { userData: { sfNoHitFlash: true } }),
  ];
  for (const m of skipped) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), m);
    const group = new THREE.Group(); group.add(mesh);
    syncHullHitFlash('s', group, 0, false, { level: () => 1 });
    assert.equal(mesh.material, m, 'hullHitFlash skipped it');
    assert.equal(isInstanceFlashable(m), false);
    const base = m.emissive.clone().multiplyScalar(m.emissiveIntensity);
    assert.ok(instanceFlashEmissive(new THREE.Color(), m, 1).equals(base));
  }
});

function compile(material) {
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  material.onBeforeCompile(shader, null);
  return shader;
}

test('the shader flash term is hullHitFlash\'s numbers, added before the emissive map; transparent skips it', () => {
  const opaque = installInstanceAppearance(new THREE.MeshStandardMaterial({ emissive: 0x101010 }));
  const s = compile(opaque);
  assert.match(s.vertexShader, /attribute vec4 aInstParams2/);
  assert.match(s.vertexShader, /#ifdef USE_INSTANCING[\s\S]*vInstParams2 = aInstParams2/);
  const term = s.fragmentShader.match(/totalEmissiveRadiance = totalEmissiveRadiance \* vInstParams2\.y \+ vec3\(([^)]*)\) \* \(([\d.]+) \* vInstParams\.y\);/);
  assert.ok(term, 'flash term present');
  const rgb = term[1].split(',').map(Number);
  assert.deepEqual(rgb, [...INSTANCE_FLASH_COLOR]);
  assert.equal(Number(term[2]), HULL_FLASH_INTENSITY);
  // Tie the constants to hullHitFlash's own output: black emissive, level 1 -> the flash colour.
  const authored = new THREE.MeshStandardMaterial({ emissive: 0x000000 });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), authored);
  const group = new THREE.Group(); group.add(mesh);
  syncHullHitFlash('k', group, 0, false, { level: () => 1 });
  const c = mesh.material.emissive;
  assert.ok(Math.abs(c.r - rgb[0] * Number(term[2])) < 1e-12);
  assert.ok(Math.abs(c.g - rgb[1] * Number(term[2])) < 1e-12);
  assert.ok(Math.abs(c.b - rgb[2] * Number(term[2])) < 1e-12);
  assert.ok(s.fragmentShader.indexOf(term[0]) < s.fragmentShader.indexOf('#include <emissivemap_fragment>'), 'before the map');
  assert.match(s.fragmentShader, /diffuseColor\.a \*= vInstParams2\.x;/);

  const glass = installInstanceAppearance(new THREE.MeshStandardMaterial({ emissive: 0x101010, transparent: true }));
  const t = compile(glass);
  assert.doesNotMatch(t.fragmentShader, /vInstParams\.y\)/, 'no flash on transparent');
  assert.match(t.fragmentShader, /totalEmissiveRadiance \*= vInstParams2\.y;/);
  assert.match(t.fragmentShader, /diffuseColor\.a \*= vInstParams2\.x \* \(1\.0 - vInstParams\.z\);/);
  assert.notEqual(opaque.customProgramCacheKey(), glass.customProgramCacheKey());
});
