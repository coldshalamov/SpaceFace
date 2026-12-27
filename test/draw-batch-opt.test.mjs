import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createOpaqueStateSort, createTransparentStateSort } from '../src/render/opaqueStateSort.js';
import {
  createOpeningStandInWarmSubject,
  installVisualOverrides,
  lodStandInFor,
} from '../src/render/visualOverrides.js';
import {
  poolStaticPropLeaves,
  unpoolStaticPropLeaves,
  syncHostileRetroIdleHotPool,
  syncAuthoredInstancePools,
} from '../src/render/partsLibrary.js';
import { joinStandInBatch, leaveStandInBatch, standInRowDrawn, syncStandInBatches } from '../src/render/standInBatch.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';

function rendererWith(programs) {
  return { properties: { get: (m) => (programs.has(m) ? { currentProgram: { id: programs.get(m) } } : undefined) } };
}

test('opaque and additive-transparent state sorting is the only path (switches removed)', () => {
  let id = 10;
  const opMat = () => ({ id: id++, colorWrite: true, depthTest: true, depthWrite: true, stencilWrite: false, depthFunc: THREE.LessEqualDepth });
  const a = opMat(); const b = opMat();
  const opSort = createOpaqueStateSort(rendererWith(new Map([[a, 9], [b, 2]])));

  {
    const list = [{ name: 'a', material: a, z: 5, renderOrder: 0 }, { name: 'b', material: b, z: 1, renderOrder: 0 }];
    opSort(list);
    assert.deepEqual(list.map((i) => i.name), ['b', 'a'], 'opaque draws group by program');
  }

  const alphaFar = { id: id++, blending: THREE.NormalBlending, depthWrite: false };
  const alphaNear = { id: id++, blending: THREE.NormalBlending, depthWrite: false };
  const addP1a = { id: id++, blending: THREE.AdditiveBlending, depthWrite: false };
  const addP2 = { id: id++, blending: THREE.AdditiveBlending, depthWrite: false };
  const addP1b = { id: id++, blending: THREE.AdditiveBlending, depthWrite: false };
  const trSort = createTransparentStateSort(rendererWith(new Map([
    [alphaFar, 10], [alphaNear, 11], [addP1a, 5], [addP2, 8], [addP1b, 5],
  ])));
  const mk = (name, material, z) => ({ id: id++, name, material, z, groupOrder: 0, renderOrder: 0 });

  {
    const list = [
      mk('addP2-far', addP2, 90),
      mk('alpha-near', alphaNear, 10),
      mk('addP1b', addP1b, 50),
      mk('alpha-far', alphaFar, 80),
      mk('addP1a', addP1a, 20),
    ];
    list.sort(trSort);
    assert.deepEqual(list.map((i) => i.name), ['alpha-far', 'alpha-near', 'addP1a', 'addP1b', 'addP2-far'],
      'alpha stays strictly back-to-front while commutative additive draws coalesce by program');
  }
});

test('stand-in merge recomputes normals when CPU normals were detached (merged set is the only path)', () => {
  const geo1 = new THREE.BoxGeometry(2, 1, 1);
  const geo2 = new THREE.BoxGeometry(1, 1, 1);
  // Simulate packageCpuDetach: position and index stay resident; normal.array is emptied.
  geo1.getAttribute('normal').array = new Float32Array(0);
  geo2.getAttribute('normal').array = new Float32Array(0);
  const mat = new THREE.MeshStandardMaterial({ color: 0x556677, roughness: 0.9 });
  const record = {
    url: 'assets/ships/release/parts/wholeships/detached_wasp.glb',
    assetId: 'SF_DETACHED_WASP',
    bounds: { min: [-1, -0.5, -0.5], max: [1, 0.5, 0.5], size: [2, 1, 1], center: [0, 0, 0] },
    residency: { state: 'resident' },
    primitives: [
      { key: 'a', name: 'LOD0_Hull', geometry: geo1, material: mat, matrix: new THREE.Matrix4(), tags: Object.freeze({ lod: 'lod0' }) },
      { key: 'b', name: 'LOD0_Wing', geometry: geo2, material: mat, matrix: new THREE.Matrix4().makeScale(-1, 1, 1).setPosition(0, 0, 1.5), tags: Object.freeze({ lod: 'lod0' }) },
    ],
  };

  const factory = { build() { return new THREE.Group(); } };
  installVisualOverrides(factory, {
    releaseMode: true,
    directAuthoredMount: true,
    admissionStandInRecord: () => record,
  });

  const boundary = factory.build({ id: 901, type: 'ship', alive: true, radius: 10, data: { defId: 'ship_wasp' } });
  const substrate = boundary.children.find((c) => c.userData?.authoredAdmissionSubstrate);
  const standIn = substrate.userData.resolvingMarker;
  assert.ok(standIn.userData.standInMergedGroup, 'merged even when source normals were CPU-detached');
  const mergedMeshes = standIn.userData.standInMergedGroup.children.filter((c) => c.isMesh);
  assert.equal(mergedMeshes.length, 1, 'same-material primitives merged into one draw');
  const normalAttr = mergedMeshes[0].geometry.getAttribute('normal');
  assert.ok(normalAttr && normalAttr.count === mergedMeshes[0].geometry.getAttribute('position').count,
    'recomputed vertex normals match merged vertex count');
  // Every recomputed normal is finite and unit-length.
  const v = new THREE.Vector3();
  for (let i = 0; i < normalAttr.count; i++) {
    v.fromBufferAttribute(normalAttr, i);
    assert.ok(Math.abs(v.length() - 1) < 1e-3, `normal ${i} is unit-length`);
  }

  // The standInMerge/drawBatchOpt switches were removed: there is no leaf-by-leaf alternate set.
  assert.equal(standIn.userData.standInSets, undefined, 'no direct-leaf alternate is ever built');
});

test('opening stand-in warm subject warms both direct and instanced stand-in shader variants', () => {
  const warm = createOpeningStandInWarmSubject();
  const hasDirect = warm.children.some((c) => c.isMesh && !c.isInstancedMesh && c.name === 'StandIn_OpeningWarm');
  const hasInstanced = warm.children.some((c) => c.isInstancedMesh && c.name === 'StandIn_OpeningWarmInstanced');
  assert.equal(hasDirect, true);
  assert.equal(hasInstanced, true);
  warm.userData.disposeOpeningWarm();
});

test('every waiting ship of a kind is drawn in one shared batch from its first frame', () => {
  const scene = new THREE.Scene();
  const picture = new THREE.Texture();
  const part = (name, color, map = null, size = 1) => ({ name, geometry: new THREE.BoxGeometry(size, 1, 1),
    material: new THREE.MeshStandardMaterial({ color, map }), matrix: new THREE.Matrix4(), tags: { lod: 'lod2' } });
  // Eight painted parts and one pictured hull used to be nine draws a ship.
  const record = { assetId: 'SF_TEST_HORNET', bounds: { size: [2, 1, 1] },
    primitives: [part('Hull', 0xffffff, picture, 3), ...Array.from({ length: 8 }, (_, i) => part('P' + i, 0x101010 * (i + 1)))] };
  const arrive = (id, x) => {
    const owner = new THREE.Group();
    owner.position.x = x;
    const substrate = new THREE.Group();
    const marker = lodStandInFor({ id, type: 'ship', radius: 5 }, record);
    substrate.add(marker);
    owner.add(substrate);
    scene.add(owner);
    assert.equal(joinStandInBatch(scene, owner, marker), true);
    return { owner, substrate, marker, leaf: marker.userData.standInMergedGroup.children[0] };
  };
  const drawn = () => { const out = []; scene.traverseVisible((o) => { if (o.isMesh && !(o.isInstancedMesh && !o.count)) out.push(o); }); return out; };
  const ships = Array.from({ length: 11 }, (_, i) => arrive(i + 1, i * 20));
  syncStandInBatches(scene);
  assert.equal(drawn().length, 2, 'eleven ships: one draw for the picture, one for the paint');
  assert.ok(drawn().every((mesh) => mesh.isInstancedMesh && mesh.count === 11));
  const seat = new THREE.Matrix4();
  drawn()[0].getMatrixAt(3, seat);
  assert.equal(seat.elements[12], 60, 'a row follows its ship');

  // Culled, committed and removed ships leave the batch alone.
  ships[0].owner.visible = false;
  leaveStandInBatch(ships[1].marker);
  ships[1].marker.visible = false;
  scene.remove(ships[2].owner);
  syncStandInBatches(scene);
  assert.ok(drawn().every((mesh) => mesh.count === 8));
  assert.equal(ships[1].leaf.isMesh, true, 'a released silhouette has its own meshes back');
  assert.equal(ships[2].leaf.isMesh, true);
  ships[0].owner.visible = true;
  ships[3].substrate.userData.admissionStandInRelease();
  ships[3].marker.visible = false;
  syncStandInBatches(scene);
  assert.ok(drawn().every((mesh) => mesh.count === 8));

  // A bigger swarm grows the batch instead of falling back to one draw a part.
  for (let i = 20; i < 70; i++) arrive(i, i);
  syncStandInBatches(scene);
  assert.equal(drawn().length, 2);
  assert.ok(drawn().every((mesh) => mesh.count === 58));
});

test('a waiting hull submits both surfaces at the edge and only its own row earns a colour stamp', () => {
  const scene = new THREE.Scene();
  // The painted wing protrudes well beyond the picture and the owner's pivot.
  const part = (x, map) => ({ geometry: new THREE.BoxGeometry(2, 1, 1),
    matrix: new THREE.Matrix4().makeTranslation(x, 0, 0),
    material: new THREE.MeshStandardMaterial({ map }), tags: { lod: 'lod2' } });
  const record = { assetId: 'SF_TEST_WING', bounds: { size: [10, 1, 1] },
    primitives: [part(0, new THREE.Texture()), part(8, null)] };
  const ship = (x) => {
    const owner = new THREE.Group();
    owner.position.x = x;
    const marker = lodStandInFor({ type: 'ship' }, record, { x: 10 });
    owner.add(marker);
    scene.add(owner);
    assert.ok(joinStandInBatch(scene, owner, marker));
    return owner;
  };
  const far = ship(100), wing = ship(-26), near = ship(0);
  wing.scale.set(2, 1, 1);
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 1, 100);
  camera.position.set(0, 20, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  const batches = scene.children.filter(o => o.isInstancedMesh);
  assert.equal(batches.length, 2);
  assert.equal(syncStandInBatches(scene, camera), 2);
  const pose = new THREE.Matrix4();
  for (const mesh of batches) {
    assert.equal(mesh.count, 2);
    mesh.getMatrixAt(0, pose);
    assert.equal(pose.elements[12], -26, 'the partly visible wing survives compaction');
    mesh.__sfColourFrame = 11;
  }
  assert.ok(standInRowDrawn(wing, 11) && standInRowDrawn(near, 11));
  assert.equal(standInRowDrawn(far, 11), false);
  assert.equal(standInRowDrawn(near, 12), false);

  // Change the camera and its pose without a separate matrix pass.
  const chase = new THREE.PerspectiveCamera(60, 1.6, 0.1, 100);
  chase.position.set(100, 0, 10);
  assert.equal(syncStandInBatches(scene, chase), 1);
  batches[0].__sfColourFrame = 12;
  assert.ok(standInRowDrawn(far, 12));
  assert.equal(standInRowDrawn(near, 12), false);
  far.visible = false;
  assert.equal(syncStandInBatches(scene, chase), 0);
  assert.ok(batches.every(m => !m.visible && m.count === 0));
  assert.equal(syncStandInBatches(scene), 2, 'opening keeps all eligible rows without a live camera');
});

test('poolStaticPropLeaves instances repeated owners and unpools cleanly', () => {
  const scene = new THREE.Scene();

  // Two static PlaceProp boundaries sharing the same geometry + material.
  const propGeo = new THREE.BoxGeometry(3, 3, 3);
  const propMat = new THREE.MeshStandardMaterial({ color: 0x334455 });
  const makeProp = (x) => {
    const boundary = new THREE.Group();
    boundary.position.set(x, 0, 0);
    boundary.userData.authoredAssetState = 'authored';
    const propRoot = new THREE.Group();
    propRoot.userData.staticPropPoolEligible = true;
    propRoot.userData.placeId = 'place_rock_reef_metal_monolith';
    const mesh = new THREE.Mesh(propGeo, propMat);
    propRoot.add(mesh);
    boundary.add(propRoot);
    scene.add(boundary);
    return { boundary, mesh };
  };
  const p1 = makeProp(50);
  const p2 = makeProp(90);
  assert.equal(poolStaticPropLeaves(scene, p1.boundary), 1);
  assert.equal(poolStaticPropLeaves(scene, p2.boundary), 1);
  assert.equal(p1.boundary.userData.staticPropPooled, true);
  assert.equal(p2.boundary.userData.staticPropPooled, true);
  assert.equal(unpoolStaticPropLeaves(scene, p1.boundary), true);
  assert.equal(unpoolStaticPropLeaves(scene, p2.boundary), true);
  assert.equal(p1.mesh.isMesh, true, 'unpool restores direct static prop mesh');
  assert.equal(p2.mesh.isMesh, true, 'unpool restores direct static prop mesh');

  // BroodRemain debris roots share geometry + material across repeated arena debris.
  const debrisGeo = new THREE.BoxGeometry(1, 1, 1);
  const debrisMat = new THREE.MeshStandardMaterial({ color: 0x444444 });
  const makeDebris = (x) => {
    const g = new THREE.Group();
    g.position.set(x, 0, 0);
    g.userData.broodRemainKind = 'husk_shards';
    const m = new THREE.Mesh(debrisGeo, debrisMat);
    g.add(m);
    scene.add(g);
    return { g, m };
  };
  const d1 = makeDebris(10);
  const d2 = makeDebris(20);
  assert.equal(poolStaticPropLeaves(scene, d1.g), 1);
  assert.equal(poolStaticPropLeaves(scene, d2.g), 1);
  assert.equal(d1.g.userData.staticPropPooled, true);
  assert.equal(unpoolStaticPropLeaves(scene, d1.g), true);
  assert.equal(unpoolStaticPropLeaves(scene, d2.g), true);
  assert.equal(d1.m.isMesh, true, 'unpool restores direct brood-remain debris mesh');

  // Hostile retro idle throat/iris toggle swaps between shared idle pooled material and private material.
  const retroGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  const idleMat = new THREE.MeshStandardMaterial({ color: 0x222222 });
  const makeHostile = (x) => {
    const ship = new THREE.Group();
    ship.position.set(x, 0, 0);
    const privMat = new THREE.MeshStandardMaterial({ color: 0x222222 });
    const throat = new THREE.Mesh(retroGeo, privMat);
    throat.name = 'Retro_Throat_Port';
    ship.add(throat);
    ship.userData.retroIdleHotItems = [{ object: throat, idleMat, privateMat: privMat }];
    ship.userData.retroIdleHotPooled = false;
    scene.add(ship);
    return { ship, throat, privMat };
  };
  const h1 = makeHostile(30);
  const h2 = makeHostile(40);
  assert.equal(syncHostileRetroIdleHotPool(scene, h1.ship, true), true);
  assert.equal(syncHostileRetroIdleHotPool(scene, h2.ship, true), true);
  assert.equal(h1.throat.material, idleMat);
  assert.equal(h2.throat.material, idleMat);
  assert.equal(syncHostileRetroIdleHotPool(scene, h1.ship, false), true);
  assert.equal(syncHostileRetroIdleHotPool(scene, h2.ship, false), true);
  assert.equal(h1.throat.material, h1.privMat);
  assert.equal(h1.throat.isMesh, true);
});

test('syncAuthoredInstancePools keeps a pooled prop chunk resident and drawn across syncs (pooling is the only path)', () => {
  const prevWin = globalThis.window;
  globalThis.window = { SF: { state: { render: { liveSectorGpuAdmission: true } } } };
  try {
    const scene = new THREE.Scene();
    const propGeo = new THREE.BoxGeometry(2, 2, 2);
    const propMat = new THREE.MeshStandardMaterial({ color: 0x334455 });
    const makeDebris = (x) => {
      const g = new THREE.Group();
      g.position.set(x, 0, 0);
      g.userData.broodRemainKind = 'husk_shards';
      const m = new THREE.Mesh(propGeo, propMat);
      g.add(m);
      scene.add(g);
      return { g, m };
    };
    const a = makeDebris(0);
    const b = makeDebris(15);
    poolStaticPropLeaves(scene, a.g);
    poolStaticPropLeaves(scene, b.g);
    syncAuthoredInstancePools(scene, {});
    const chunkMesh = scene.children.find((c) => c.isInstancedMesh && c.name.includes('PlaceProp_BroodRemain_husk_shards'));
    assert.ok(chunkMesh, 'instanced chunk created for repeated debris');
    assert.equal(chunkMesh.visible, true);
    assert.equal(a.m.isMesh, false, 'pooled proxy has no direct draw');

    syncAuthoredInstancePools(scene, {});
    assert.equal(chunkMesh.parent, scene, 'same chunk stayed resident with zero re-admission');
    assert.equal(chunkMesh.visible, true, 'the pooled chunk keeps drawing on the next sync');
    assert.equal(a.m.isMesh, false);
    assert.equal(b.m.isMesh, false);
  } finally {
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
});

test('Foundry deck shares one Lambert program when shadows are off on integrated GPUs', () => {
  const scene = new THREE.Scene();
  const set = createFoundrySet(scene, { gpu: { tier: 'integrated' }, shadows: false });
  // The hall art pass instanced the plating and dropped the separate roller trim; the deck still
  // owes the integrated tier ONE plain Lambert program across its steel and its grout.
  const plating = set.root.getObjectByName('Foundry steel plating');
  const foundation = set.root.getObjectByName('Foundry deck foundation');
  assert.ok(plating && foundation);
  const { index, attributes } = foundation.geometry;
  const work = attributes.foundryWork;
  assert.ok(work.getX(index.getX(0)) > 0, 'shade the raised channels before the sheet');
  assert.equal(work.getX(index.getX(index.count - 1)), 0, 'the full foundation fills only the gaps');
  assert.equal(plating.material.isMeshLambertMaterial, true);
  assert.equal(typeof foundation.material.customProgramCacheKey, 'function');
  assert.equal(
    foundation.material.customProgramCacheKey(),
    plating.material.customProgramCacheKey(),
    'grout shares the plain Lambert program key with steel when shadows are off',
  );
  set.dispose();
});
