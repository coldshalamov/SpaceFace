import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { createOpaqueStateSort, createTransparentStateSort, markWideReceiver, opaqueSortStats, resetOpaqueSortStats, __test } from '../src/render/opaqueStateSort.js';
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
const hullItem = (name, material, z = 0, renderOrder = 0, object = { isMesh: true }, materialVariant = 0) =>
  ({ ...item(name, material, z, renderOrder), object, materialVariant });

// Exercise the shipped list's row recycling and dispatch without creating a GL context.
function nativeFrames(renderer, makeOpaqueSort = createOpaqueStateSort) {
  const source = readFileSync(new URL('../vendor/three.module.js', import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('function painterSortStable('), source.indexOf('function WebGLRenderLists()'));
  const list = new Function(body + '\nreturn WebGLRenderList();')();
  const opaque = makeOpaqueSort(renderer), transparent = createTransparentStateSort(renderer);
  return rows => {
    list.init();
    for (const [id, material, z = 0, groupOrder = 0, renderOrder = 0] of rows) {
      list.push({ id, renderOrder }, {}, material, groupOrder, z, null);
    }
    list.finish();
    list.sort(opaque, transparent);
    return list;
  };
}

// Exercise both build values in this test process without replacing the dev
// flag on the shared module graph or launching a second renderer.
async function retailModule(path) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8')
    .replace(/^import \{ SF_DEV \} from .*?;$/m, 'const SF_DEV = false;')
    .replace("from 'three';", `from '${import.meta.resolve('three')}';`);
  return import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
}

test('retail retains native queue and binding order without visiting materials for diagnostics', async () => {
  const retail = await retailModule('../src/render/opaqueStateSort.js');
  const a = mat(), b = mat(), deck = markWideReceiver(mat()), mask = mat({ colorWrite: false });
  const programs = new Map([[a, 6], [b, 2], [deck, 1]]);
  let measurements = 0;
  Object.defineProperty(a, 'isMeshStandardMaterial', { get() { measurements++; return true; } });
  const bindings = [];
  const renderer = { properties: { get(material) {
    bindings.push(material.id);
    return { currentProgram: { id: programs.get(material) } };
  } } };
  const devFrame = nativeFrames(renderer);
  const playerFrame = nativeFrames({ ...renderer, getRenderTarget() { assert.fail('target census in retail'); } },
    retail.createOpaqueStateSort);
  const compare = rows => {
    bindings.length = 0;
    const order = devFrame(rows).opaque.map(row => row.id);
    const measured = measurements;
    assert.ok(measured > 0);
    const devBindings = bindings.splice(0);
    assert.deepEqual(playerFrame(rows).opaque.map(row => row.id), order);
    assert.deepEqual(bindings, devBindings);
    assert.equal(measurements, measured);
  };
  compare([[1, a, 5], [2, b], [3, a, 7], [4, mask], [5, deck], [6, b], [7, a]]);
  programs.set(a, 1);
  compare([[8, deck], [2, b], [3, a, 5], [1, a, 5], [7, a]]);
  retail.resetOpaqueSortStats();
  assert.equal(retail.opaqueSortStats, null);
  const { createPerfCounters } = await retailModule('../src/core/perfCounters.js');
  const counters = createPerfCounters();
  counters.setEnabled(true);
  assert.equal(counters.sampleOpaqueSortFrame(1, 8), false);
  assert.equal(counters.snapshot().nondeterministic.opaqueSort, null);
});

test('native opaque rows keep exact live order through ties, joined barriers, removals and program changes', () => {
  const a = mat(), b = mat(), mask = mat({ colorWrite: false });
  const programs = new Map([[a, 7], [b, 3]]);
  const frame = nativeFrames(rendererWith(programs));
  const order = rows => frame(rows).opaque.map(row => row.id);
  const first = [[1, a, 9], [2, b], [3, a, 1], [4, mask], [5, a], [6, b]];
  assert.deepEqual(order(first), [2, 3, 1, 4, 6, 5]);
  assert.deepEqual(order(first), [2, 3, 1, 4, 6, 5]);
  first[0][2] = 1;
  assert.deepEqual(order(first), [2, 1, 3, 4, 6, 5], 'equal depths recover current traversal order');
  const joined = [[10, a, 3], [11, a, 3], [12, b, 3], [13, a, 3], [14, b, 2], [15, a, 4]];
  assert.deepEqual(order(joined), [14, 12, 10, 11, 13, 15], 'both previous runs occupied rank zero');
  programs.set(a, 1);
  assert.deepEqual(order(joined), [10, 11, 13, 15, 14, 12]);
  assert.deepEqual(order([[16, b], [17, a], [18, mask], [19, a]]), [17, 16, 18, 19]);
});

test('native transparent queues read each additive program once and keep alpha depth and group order live', () => {
  const alpha = mat({ transparent: true, depthWrite: false });
  const a = mat({ ...alpha, id: 101, blending: THREE.AdditiveBlending });
  const b = mat({ ...a, id: 102 });
  const glassA = mat({ ...a, id: 103, transmission: 1 });
  const glassB = mat({ ...b, id: 104, transmission: 1 });
  const programs = new Map([[a, 7], [b, 3], [glassA, 7], [glassB, 3]]);
  let lookups = 0;
  const renderer = { properties: { get(material) {
    assert.notEqual(material, alpha, 'alpha needs only depth');
    lookups++;
    return { currentProgram: { id: programs.get(material) } };
  } } };
  const frame = nativeFrames(renderer);
  const rows = [[11, a], [12, b, 9], [13, alpha, 4], [14, alpha, 9], [15, a, 88],
    [16, b, 0, -1], [17, alpha, 19, 0, 1], [18, glassA, 12], [19, glassB, 3]];
  const first = frame(rows);
  assert.deepEqual(first.transparent.map(row => row.id), [16, 14, 13, 12, 11, 15, 17]);
  assert.deepEqual(first.transmissive.map(row => row.id), [19, 18]);
  assert.equal(lookups, 6);
  renderer.properties = rendererWith(new Map([[a, 1], [b, 3]])).properties;
  rows[2][2] = 10;
  assert.deepEqual(frame(rows).transparent.map(row => row.id), [16, 13, 14, 11, 15, 12, 17]);
  b.depthWrite = true;
  assert.deepEqual(frame(rows).transparent.map(row => row.id), [16, 13, 12, 14, 11, 15, 17]);
});

test('ordinary opaque draws group by program, then material, then front-to-back', () => {
  const a = mat(); const b = mat(); const c = mat();
  const sort = createOpaqueStateSort(rendererWith(new Map([[a, 7], [b, 3], [c, 7]])));
  const list = [item('a-far', a, 9), item('b', b, 5), item('c', c, 1), item('a-near', a, 2)];
  sort(list);
  assert.deepEqual(list.map((i) => i.name), ['b', 'a-near', 'a-far', 'c']);
});

test('native opaque hull material runs order by nearest depth inside one program without adding switches', () => {
  const a = mat(); const b = mat(); const c = mat();
  const programs = new Map([[a, 7], [b, 7], [c, 7]]);
  const sort = createOpaqueStateSort(rendererWith(programs));
  const list = [
    hullItem('a-far-1', a, 9), hullItem('a-far-2', a, 10),
    hullItem('b-near-1', b, 2), hullItem('b-near-2', b, 3),
    hullItem('c-mid', c, 5),
  ];
  resetOpaqueSortStats();
  sort(list);
  assert.deepEqual(list.map((i) => i.name),
    ['b-near-1', 'b-near-2', 'c-mid', 'a-far-1', 'a-far-2'],
    'whole material runs sorted by nearest depth, each run intact');
  assert.equal(opaqueSortStats.lastSwitches, 0);
  assert.equal(opaqueSortStats.lastMaterialSwitches, 2);
  const order = list.map((i) => i.name);
  sort(list);
  assert.deepEqual(list.map((i) => i.name), order, 'stable cached view keeps the same order');
});

test('equal nearest depths keep original material run order', () => {
  const a = mat(); const b = mat();
  const sort = createOpaqueStateSort(rendererWith(new Map([[a, 7], [b, 7]])));
  const list = [hullItem('b', b, 4), hullItem('a', a, 4)];
  sort(list);
  assert.deepEqual(list.map((i) => i.name), ['a', 'b']);
});

test('hull run ordering preserves barriers, wide receivers, non-native variants and boundary switches', () => {
  const a = mat(); const b = mat(); const mask = mat({ colorWrite: false });
  const sort = createOpaqueStateSort(rendererWith(new Map([[a, 7], [b, 7], [mask, 2]])));
  const split = [hullItem('a-far', a, 9), hullItem('b-near', b, 2),
    hullItem('mask', mask, 0), hullItem('a-far2', a, 9), hullItem('b-near2', b, 2)];
  sort(split);
  assert.deepEqual(split.map((i) => i.name),
    ['b-near', 'a-far', 'mask', 'b-near2', 'a-far2'], 'barrier stays put and segments reorder independently');

  const wide = markWideReceiver(mat());
  const wideNear = markWideReceiver(mat());
  const wideSort = createOpaqueStateSort(rendererWith(new Map([[wide, 7], [wideNear, 7]])));
  const wideList = [hullItem('wide-far', wide, 9), hullItem('wide-near', wideNear, 2)];
  wideSort(wideList);
  assert.deepEqual(wideList.map((i) => i.name), ['wide-far', 'wide-near'],
    'wide receiver groups keep their existing state order');

  const mixedSort = createOpaqueStateSort(rendererWith(new Map([[a, 7], [b, 7]])));
  const mixed = [hullItem('a-native', a, 9), hullItem('b-instanced', b, 2, 0, { isMesh: true, isInstancedMesh: true }, 2)];
  mixedSort(mixed);
  assert.deepEqual(mixed.map((i) => i.name), ['a-native', 'b-instanced'],
    'mixed native/instanced group is untouched');

  const c = mat();
  const boundarySort = createOpaqueStateSort(rendererWith(new Map([[a, 7], [b, 7], [c, 7]])));
  const boundary = [
    hullItem('a-far', a, 9, 0), hullItem('b-near', b, 2, 0),
    hullItem('b-next', b, 5, 1), hullItem('c-next', c, 6, 1),
  ];
  resetOpaqueSortStats();
  boundarySort(boundary);
  assert.deepEqual(boundary.map((i) => i.name), ['a-far', 'b-near', 'b-next', 'c-next']);
  assert.equal(opaqueSortStats.lastMaterialSwitches, 2, 'boundary material switches do not increase');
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
