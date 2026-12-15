import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as THREE from 'three';
import { createOpaqueStateSort, markWideReceiver, opaqueSortStats, resetOpaqueSortStats, __test } from '../src/render/opaqueStateSort.js';
import { installDeepFieldPresentation } from '../src/render/deepFieldPresentation.js';
import { SpaceBackground } from '../src/render/spaceBackground.js';

// Fake renderer.properties: material -> { currentProgram: { id } }.
function rendererWith(programs) {
  return { properties: { get: (m) => (programs.has(m) ? { currentProgram: { id: programs.get(m) } } : undefined) } };
}
let nextId = 1;
const mat = (extra = {}) => ({ id: nextId++, colorWrite: true, depthTest: true, depthWrite: true,
  stencilWrite: false, depthFunc: 3 /* LessEqualDepth */, ...extra });
const item = (name, material, z = 0, renderOrder = 0) => ({ name, material, z, renderOrder });

test('ordinary opaque draws group by program, then material, then front-to-back', () => {
  const a = mat(); const b = mat(); const c = mat();
  const sort = createOpaqueStateSort(rendererWith(new Map([[a, 7], [b, 3], [c, 7]])));
  const list = [item('a-far', a, 9), item('b', b, 5), item('c', c, 1), item('a-near', a, 2)];
  sort(list);
  assert.deepEqual(list.map((i) => i.name), ['b', 'a-near', 'a-far', 'c']);
});

test('order-sensitive draws are barriers: nothing crosses them', () => {
  const lit = mat(); const other = mat();
  const prepass = mat({ colorWrite: false });
  const overlay = mat({ depthTest: false });
  const sort = createOpaqueStateSort(rendererWith(new Map([[lit, 9], [other, 1], [prepass, 2], [overlay, 0]])));
  const list = [item('lit1', lit), item('prepass', prepass), item('lit2', lit), item('other', other),
    item('overlay', overlay), item('lit3', lit), item('other2', other)];
  sort(list);
  assert.deepEqual(list.map((i) => i.name),
    ['lit1', 'prepass', 'other', 'lit2', 'overlay', 'other2', 'lit3']);
  assert.equal(__test.isBarrier(mat({ depthWrite: false })), true);
  assert.equal(__test.isBarrier(mat({ stencilWrite: true })), true);
  assert.equal(__test.isBarrier(mat({ depthFunc: 6 })), true);
  assert.equal(__test.isBarrier(mat()), false);
});

test('renderOrder still orders inside a segment (big occluders first, under-layers last)', () => {
  const grout = mat(); const plate = mat();
  const sort = createOpaqueStateSort(rendererWith(new Map([[grout, 1], [plate, 50]])));
  const list = [item('grout', grout, 0, 1), item('plate', plate, 0, 0)];
  sort(list);
  assert.deepEqual(list.map((i) => i.name), ['plate', 'grout']);
});

test('wide receivers draw after the occluders in their segment, whatever their program', () => {
  const receiver = markWideReceiver(mat());
  const hullA = mat(); const hullB = mat(); const hullC = mat();
  const prepass = mat({ colorWrite: false });
  const sort = createOpaqueStateSort(rendererWith(new Map(
    [[receiver, 1], [hullA, 9], [hullB, 3], [hullC, 7], [prepass, 2]])));
  const list = [item('receiver', receiver), item('hull-a', hullA), item('hull-b', hullB),
    item('hull-c', hullC), item('prepass', prepass), item('hull-b2', hullB)];
  sort(list);
  // Occluders first (by program), then the receiver even though its program sorts first;
  // the barrier and everything after it stay put.
  assert.deepEqual(list.map((i) => i.name),
    ['hull-b', 'hull-c', 'hull-a', 'receiver', 'prepass', 'hull-b2']);
  assert.equal(receiver.userData.sfWideReceiver, true);
});

test('a flagged material never crosses a barrier', () => {
  const receiver = markWideReceiver(mat());
  const hull = mat();
  const barrier = mat({ depthTest: false });
  const sort = createOpaqueStateSort(rendererWith(new Map([[receiver, 1], [hull, 9], [barrier, 5]])));
  const before = [item('receiver', receiver), item('barrier', barrier), item('hull', hull)];
  sort(before);
  assert.deepEqual(before.map((i) => i.name), ['receiver', 'barrier', 'hull']);
  const after = [item('hull', hull), item('barrier', barrier), item('receiver', receiver)];
  sort(after);
  assert.deepEqual(after.map((i) => i.name), ['hull', 'barrier', 'receiver']);
});

test('the live clip-space sky follows only the adjacent depth writers, independent of group order', () => {
  class Background extends SpaceBackground {}
  installDeepFieldPresentation(Background);
  const bg = Object.assign(Object.create(Background.prototype), {
    camera: new THREE.PerspectiveCamera(), group: new THREE.Group(), H: 100, quadSize: 800,
    l0Target: { texture: new THREE.Texture() }, l1Target: { texture: new THREE.Texture() },
    l2Target: { texture: new THREE.Texture() },
  });
  bg._buildLayers();
  const sky = { ...item('sky', bg.layerMaterial, 1, bg.layerMesh.renderOrder),
    geometry: bg.layerGeometry, groupOrder: -100 };
  const ship = mat(), grout = markWideReceiver(mat(), { underlay: true }), plate = markWideReceiver(mat());
  const sort = createOpaqueStateSort(rendererWith(new Map([[ship, 7], [grout, 1], [plate, 9]])));
  const first = { ...item('ship1', ship), groupOrder: 20 };
  const second = { ...item('ship2', ship), groupOrder: 0 };
  for (const barrier of [
    mat({ colorWrite: false }), mat({ stencilWrite: true }), mat({ depthWrite: false }),
    mat({ depthTest: false }), mat({ blending: THREE.AdditiveBlending }), mat({ transparent: true }),
  ]) {
    const list = [item('earlier', plate), sky, item('grout', grout), first, item('plate', plate),
      second, item('barrier', barrier), item('late', ship)];
    sort(list);
    assert.deepEqual(list.map(i => i.name),
      ['earlier', 'ship1', 'ship2', 'plate', 'grout', 'sky', 'barrier', 'late']);
    const blocked = [sky, item('barrier', barrier), first];
    sort(blocked);
    assert.strictEqual(blocked[0], sky);
  }
  const single = [sky, first];
  sort(single);
  assert.deepEqual(single.map(i => i.name), ['ship1', 'sky']);
  const clear = [sky];
  sort(clear);
  assert.strictEqual(clear[0], sky, 'transparent-only pixels still have a background');
  bg.layerMaterial.stencilWrite = true;
  const masked = [sky, first];
  sort(masked);
  assert.strictEqual(masked[0], sky);
  bg.layerGeometry.dispose();
  bg.layerMaterial.dispose();
});

test('renderOrder still outranks the wide-receiver key', () => {
  const receiver = markWideReceiver(mat()); const hull = mat();
  const sort = createOpaqueStateSort(rendererWith(new Map([[receiver, 1], [hull, 1]])));
  const list = [item('receiver-first', receiver, 0, -1), item('hull', hull, 0, 0)];
  sort(list);
  assert.deepEqual(list.map((i) => i.name), ['receiver-first', 'hull']);
});

test('bench counters count sorts, draws and adjacent program switches (fh2-perf-frame-bench)', () => {
  const a = mat(); const b = mat();
  const sort = createOpaqueStateSort(rendererWith(new Map([[a, 7], [b, 3]])));
  resetOpaqueSortStats();
  // Sorted order is b (program 3) then the two a draws (program 7): exactly one switch.
  sort([item('a1', a, 9), item('b', b, 5), item('a2', a, 2)]);
  assert.equal(opaqueSortStats.sorts, 1);
  assert.equal(opaqueSortStats.draws, 3);
  assert.equal(opaqueSortStats.switches, 1);
  assert.equal(opaqueSortStats.lastSwitches, 1);
  assert.equal(opaqueSortStats.lastDraws, 3);
  assert.equal(sort.stats, opaqueSortStats);
  resetOpaqueSortStats();
  assert.equal(opaqueSortStats.switches, 0);
});

test('called as a plain comparator by an unpatched three it keeps traversal order', () => {
  const sort = createOpaqueStateSort(rendererWith(new Map()));
  const list = [item('x', mat()), item('y', mat()), item('z', mat())];
  list.sort(sort);
  assert.deepEqual(list.map((i) => i.name), ['x', 'y', 'z']);
  assert.equal(sort.sortsWholeList, true);
});

test('an opaque list reports exact program switches, material switches and distinct lit/effect counts', () => {
  // 8 draws over 2 programs, 3 materials (2 built-in lit, 1 ShaderMaterial effect) and one barrier.
  const litA = mat({ isMeshStandardMaterial: true });
  const litB = mat({ isMeshPhysicalMaterial: true, colorWrite: false });
  const fx = mat({ isShaderMaterial: true });
  const sort = createOpaqueStateSort(rendererWith(new Map([[litA, 7], [litB, 3], [fx, 7]])));
  const build = () => [
    item('a-far', litA, 9), item('f1', fx, 5), item('a-mid', litA, 7),
    item('barrier', litB, 0),
    item('f2', fx, 2), item('a-near', litA, 1), item('f3', fx, 8), item('a-near2', litA, 3),
  ];
  resetOpaqueSortStats();
  const first = build();
  sort(first);
  assert.deepEqual(first.map((i) => i.name),
    ['a-mid', 'a-far', 'f1', 'barrier', 'a-near', 'a-near2', 'f2', 'f3']);
  assert.equal(opaqueSortStats.sorts, 1);
  assert.equal(opaqueSortStats.draws, 8);
  assert.equal(opaqueSortStats.switches, 2, 'program sequence is 7,7,7,3,7,7,7,7');
  assert.equal(opaqueSortStats.materialSwitches, 4, 'material sequence is A,A,X,B,A,A,X,X');
  assert.equal(opaqueSortStats.litMaterials, 2, 'built-in lit materials: standard and physical');
  assert.equal(opaqueSortStats.effectMaterials, 1, 'ShaderMaterial is an effect material');
  assert.equal(opaqueSortStats.lastDraws, 8);
  assert.equal(opaqueSortStats.lastSwitches, 2);
  assert.equal(opaqueSortStats.lastMaterialSwitches, 4);
  assert.equal(opaqueSortStats.lastLitMaterials, 2);
  assert.equal(opaqueSortStats.lastEffectMaterials, 1);
  assert.equal(opaqueSortStats.lastTarget, 'canvas');
  const firstTotals = {
    sorts: opaqueSortStats.sorts, draws: opaqueSortStats.draws, switches: opaqueSortStats.switches,
    materialSwitches: opaqueSortStats.materialSwitches, litMaterials: opaqueSortStats.litMaterials,
    effectMaterials: opaqueSortStats.effectMaterials, lastDraws: opaqueSortStats.lastDraws,
    lastSwitches: opaqueSortStats.lastSwitches, lastMaterialSwitches: opaqueSortStats.lastMaterialSwitches,
    lastLitMaterials: opaqueSortStats.lastLitMaterials, lastEffectMaterials: opaqueSortStats.lastEffectMaterials,
    lastTarget: opaqueSortStats.lastTarget,
    passes: opaqueSortStats.passes.map((pass) => ({ ...pass })),
  };

  resetOpaqueSortStats();
  sort(build());
  assert.deepEqual({
    sorts: opaqueSortStats.sorts, draws: opaqueSortStats.draws, switches: opaqueSortStats.switches,
    materialSwitches: opaqueSortStats.materialSwitches, litMaterials: opaqueSortStats.litMaterials,
    effectMaterials: opaqueSortStats.effectMaterials, lastDraws: opaqueSortStats.lastDraws,
    lastSwitches: opaqueSortStats.lastSwitches, lastMaterialSwitches: opaqueSortStats.lastMaterialSwitches,
    lastLitMaterials: opaqueSortStats.lastLitMaterials, lastEffectMaterials: opaqueSortStats.lastEffectMaterials,
    lastTarget: opaqueSortStats.lastTarget,
    passes: opaqueSortStats.passes.map((pass) => ({ ...pass })),
  }, firstTotals, 'an identical second list reports identical numbers');
});

test('passes tag the same counts by the active render target', () => {
  const lit = mat({ isMeshStandardMaterial: true });
  const fx = mat({ isShaderMaterial: true });
  const renderer = rendererWith(new Map([[lit, 4], [fx, 2]]));
  let target = null;
  renderer.getRenderTarget = () => target;
  const sort = createOpaqueStateSort(renderer);
  const depth = { name: 'depth', width: 640, height: 360 };
  resetOpaqueSortStats();
  sort([item('lit', lit, 2), item('fx', fx, 1)]);
  target = depth;
  sort([item('lit-a', lit, 1), item('lit-b', lit, 3)]);
  assert.equal(opaqueSortStats.sorts, 2);
  assert.equal(opaqueSortStats.lastTarget, 'depth:640x360');
  const byTarget = Object.fromEntries(opaqueSortStats.passes.map((pass) => [pass.target, pass]));
  assert.deepEqual(Object.keys(byTarget).sort(), ['canvas', 'depth:640x360']);
  assert.equal(byTarget.canvas.draws, 2);
  assert.equal(byTarget.canvas.switches, 1);
  assert.equal(byTarget.canvas.materialSwitches, 1);
  assert.equal(byTarget.canvas.litMaterials, 1);
  assert.equal(byTarget.canvas.effectMaterials, 1);
  assert.equal(byTarget['depth:640x360'].draws, 2);
  assert.equal(byTarget['depth:640x360'].switches, 0);
  assert.equal(byTarget['depth:640x360'].materialSwitches, 0);
  assert.equal(byTarget['depth:640x360'].litMaterials, 1);
  assert.equal(byTarget['depth:640x360'].effectMaterials, 0);
  assert.equal(__test.isLitWorldMaterial(lit), true);
  assert.equal(__test.isLitWorldMaterial(fx), false);
  assert.equal(__test.isLitWorldMaterial(mat()), false, 'an unlit material is an effect material');
  resetOpaqueSortStats();
  assert.equal(opaqueSortStats.passes.length, 0);
  assert.equal(opaqueSortStats.lastTarget, 'canvas');
});
