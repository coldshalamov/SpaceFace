import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { setSurfaceFlash } from '../src/render/instanceLayer/instanceAppearance.js';
import { vfx } from '../src/render/vfx.js';
import { createCrowdDraw, crowdProgramLayouts } from '../src/render/instanceLayer/bodyArchetypes.js';
import { canonicalizeAuthoredProgramState, canonicalProgramSpecimenSignature } from '../src/render/programCanon.js';
import { installIllustratedSurface } from '../src/render/illustratedSurface.js';
import { warmHullHitFlash, syncHullHitFlash, hullHitFlashBook, HULL_COOLING_S }
  from '../src/render/hullHitFlash.js';
import { installLampBus, instanceLampPhase } from '../src/render/lampBus.js';
import { sharedMaterialForProbe } from '../src/render/partsLibrary.js';
import { submitResidentPicture } from '../src/render/instanceLayer/residentPicture.js';
import { createSurfaceResolver } from '../src/render/materials/registry.js';

function hull(base) {
  const root = new THREE.Group(), geo = new THREE.BoxGeometry();
  root.userData.presentationOccupantGeneration = 2;
  root.add(new THREE.Mesh(geo, base), new THREE.Mesh(geo, base));
  return root;
}

test('rock geometry keeps direct and pooled visibility without a second crowd fitting', t => {
  const scene = new THREE.Scene(), crowd = createCrowdDraw(scene);
  t.after(() => crowd.dispose());
  const root = hull(new THREE.MeshStandardMaterial());
  scene.add(root);
  const [body, ore] = root.children;
  root.userData.asteroidInstanceBody = body;
  body.userData.asteroidInstanceAdopted = true;
  body.visible = false;
  crowd.bind(root, null, 13, 2, 'asteroid');
  assert.equal(crowd.sync([root]).instances, 0);
  assert.equal(crowd.shares(ore), false);
  assert.equal(ore.visible, true);
  assert.equal(body.visible, false);
  assert.deepEqual(root.sfBody.draws, [1, 2]);
  const crystal = new THREE.Mesh(ore.geometry, ore.material);
  root.add(crystal);
  root.position.x = 20;
  crowd.sync([root]);
  assert.deepEqual(root.sfBody.draws, [1, 2, 3]);
  assert.equal(crystal.matrixWorld.elements[12], 20);
});

test('package warmup matches the live authored shader after admission and leaves the kit alone', t => {
  const scene = new THREE.Scene(), crowd = createCrowdDraw(scene);
  const material = new THREE.MeshStandardMaterial();
  material.defines.SF_HULL = 1;
  installIllustratedSurface(material);
  const root = hull(material);
  const warm = crowdProgramLayouts([root], { packages: true });
  t.after(() => { warm.dispose(); crowd.dispose(); });
  assert.equal(material.map, null);
  assert.equal(material.dithering, false);
  const specimen = warm.draws.find(draw => draw.isInstancedMesh);
  assert.equal(specimen.material.defines.SF_HULL, 1);
  assert.notEqual(specimen.material, material);
  canonicalizeAuthoredProgramState(root);
  scene.add(root);
  crowd.bind(root, null, 30, 2, 'ship');
  assert.equal(crowd.sync([root]).instances, 2);
  const live = scene.children.find(draw => draw.isInstancedMesh);
  assert.equal(canonicalProgramSpecimenSignature(live.material, live),
    canonicalProgramSpecimenSignature(specimen.material, specimen));
  assert.equal(live.material.userData.spacefaceProgramFamily, specimen.material.userData.spacefaceProgramFamily);
});

test('UV transforms, samplers, pipeline state and vertex formats keep their own live carriers', t => {
  const scene = new THREE.Scene(), crowd = createCrowdDraw(scene);
  const root = new THREE.Group(), geometry = new THREE.BoxGeometry();
  const packed = geometry.clone();
  packed.setAttribute('uv', new THREE.Uint16BufferAttribute(new Uint16Array(geometry.attributes.uv.count * 2), 2, true));
  const map = new THREE.Texture(), shifted = map.clone(), filtered = map.clone();
  shifted.offset.x = 0.00001;
  filtered.anisotropy = 4;
  for (const [tex, shape, depthWrite] of [
    [map, geometry, true], [shifted, geometry, true], [filtered, geometry, true],
    [map, geometry, false], [map, packed, true],
  ]) {
    const paint = new THREE.MeshStandardMaterial({ map: tex, depthWrite });
    root.add(new THREE.Mesh(shape, paint), new THREE.Mesh(shape, paint));
  }
  const warm = crowdProgramLayouts([root]);
  t.after(() => { warm.dispose(); crowd.dispose(); });
  assert.equal(warm.draws.filter(draw => draw.isInstancedMesh).length, 2,
    'two vertex formats, with no shader variants for sampler or depth-write changes');
  scene.add(root);
  crowd.bind(root, null, 31, 2, 'ship');
  assert.equal(crowd.sync([root]).instances, 10);
  const live = scene.children.filter(draw => draw.isInstancedMesh);
  assert.equal(new Set(live.map(draw => draw.material)).size, 5);
  for (let i = 0; i < live.length; i++) {
    const original = root.children[i * 2];
    assert.equal(live[i].material.map, original.material.map);
    assert.equal(live[i].material.depthWrite, original.material.depthWrite);
    assert.equal(live[i].geometry.attributes.uv, original.geometry.attributes.uv);
  }
});

test('cutouts, glass and private shader or draw hooks never borrow another fitting’s finish', t => {
  const scene = new THREE.Scene(), crowd = createCrowdDraw(scene);
  const root = new THREE.Group(), geometry = new THREE.BoxGeometry();
  const hook = new THREE.MeshStandardMaterial();
  hook.onBeforeCompile = shader => { shader.uniforms.privateGlow = { value: 1 }; };
  const callback = new THREE.MeshStandardMaterial();
  installIllustratedSurface(callback);
  callback.onBeforeRender = () => {};
  const exact = [
    new THREE.MeshStandardMaterial({ alphaTest: 0.5 }),
    new THREE.MeshStandardMaterial({ alphaMap: new THREE.Texture() }),
    new THREE.MeshPhysicalMaterial({ transmission: 0.8, transparent: true }),
    hook, callback,
  ];
  for (const material of exact) root.add(new THREE.Mesh(geometry, material));
  const warm = crowdProgramLayouts([root]);
  t.after(() => { warm.dispose(); crowd.dispose(); });
  assert.equal(warm.draws.length, 0);
  scene.add(root);
  crowd.bind(root, null, 32, 2, 'ship');
  assert.equal(crowd.sync([root]).instances, 0);
  root.children.forEach((leaf, i) => {
    assert.equal(leaf.material, exact[i]);
    assert.equal(leaf.layers.mask, 1);
  });
});

test('shared opaque trim carries its own phase per row while tinted glass stays a sorted direct draw', t => {
  const scene = new THREE.Scene(), crowd = createCrowdDraw(scene);
  t.after(() => crowd.dispose());
  const geometry = new THREE.BoxGeometry();
  const trim = new THREE.MeshStandardMaterial({
    color: 0x201008, emissive: new THREE.Color(0xffb02e), emissiveIntensity: 2,
  });
  trim.name = 'Material_Emissive_Amber_beacon';
  trim.userData = { spacefaceFinish: 'forge-v1', spacefaceMaterialRole: 'signal', forgeFinish: 'glow_amber' };
  installLampBus(trim, 'beacon');
  const basePalette = { hull: '#C8D8F0', accent: '#A0C4FF', thruster: '#88AAFF', dark: '#1A3A8F' };
  const shared = sharedMaterialForProbe(trim, {},
    { ...basePalette, finish: 'polished', wear: 0.2, wearClass: 'civil_trader', decalId: 'concord' });
  const same = sharedMaterialForProbe(trim, {},
    { ...basePalette, finish: 'worn', wear: 0.8, wearClass: 'civil_trader', decalId: 'none' });
  assert.equal(shared, same, 'compatible opaque trim shares one material across palettes');
  const trimB = new THREE.MeshStandardMaterial({
    color: 0x201008, emissive: new THREE.Color(0xffb02e), emissiveIntensity: 1.5,
  });
  trimB.name = 'Material_Emissive_Amber_beacon';
  trimB.userData = { spacefaceFinish: 'forge-v1', spacefaceMaterialRole: 'signal', forgeFinish: 'glow_amber' };
  installLampBus(trimB, 'beacon');
  const sharedB = sharedMaterialForProbe(trimB, {}, basePalette);
  assert.notEqual(sharedB, shared, 'different trim values stay separate materials');
  const trimMaterials = [shared, sharedB];
  const ships = trimMaterials.map((material) => {
    const root = new THREE.Group();
    root.userData.kind = 'ship';
    root.add(new THREE.Mesh(geometry, material));
    scene.add(root);
    return root;
  });
  crowd.bind(ships[0], null, 41, 1, 'ship');
  crowd.bind(ships[1], null, 42, 1, 'ship');
  assert.equal(crowd.sync(ships).instances, 2);
  const carrier = scene.children.find(mesh => mesh.isInstancedMesh);
  assert.ok(carrier);
  const phases = [0, 1].map(slot => carrier.geometry.attributes.sfBodyFinish.getW(slot));
  const expected = trimMaterials.map((material, i) => instanceLampPhase(material, 41 + i));
  assert.notEqual(phases[0], phases[1], 'two trim phases on one shared carrier stay independent');
  assert.deepEqual(phases, expected.map(Math.fround));

  const glassA = new THREE.MeshPhysicalMaterial({ name: 'Material_Canopy', color: 0x163040, transmission: 0.6, opacity: 1 });
  const glassB = new THREE.MeshPhysicalMaterial({ name: 'Material_Canopy', color: 0x402030, transmission: 0.6, opacity: 1 });
  const warmGlass = sharedMaterialForProbe(glassA, { canopy: true }, basePalette);
  const coolGlass = sharedMaterialForProbe(glassB, { canopy: true }, basePalette);
  assert.notEqual(warmGlass, coolGlass, 'differently tinted canopies keep separate mutable glass');
  const glassShips = [warmGlass, coolGlass].map((material, index) => {
    const root = new THREE.Group();
    root.userData.kind = 'ship';
    const leaf = new THREE.Mesh(geometry, material);
    leaf.renderOrder = 2 - index;
    root.add(leaf);
    scene.add(root);
    return root;
  });
  crowd.bind(glassShips[0], null, 43, 1, 'ship');
  crowd.bind(glassShips[1], null, 44, 1, 'ship');
  assert.equal(crowd.sync([...ships, ...glassShips]).instances, 2, 'glass never enters the instanced carrier');
  assert.equal(scene.children.filter(mesh => mesh.isInstancedMesh).length, 1);
  assert.deepEqual(glassShips.map(root => root.children[0].renderOrder), [2, 1],
    'transparent glass keeps its sorted direct order');
  assert.equal(glassShips[0].children[0].material, warmGlass);
  assert.equal(glassShips[1].children[0].material, coolGlass);
  assert.equal(warmGlass.transparent, true);
  assert.equal(warmGlass.depthWrite, false);
  assert.equal(warmGlass.opacity, 0.772);
  assert.equal(coolGlass.opacity, 0.772);
  assert.equal(warmGlass.color.getHex(), 0x163040);
  assert.equal(coolGlass.color.getHex(), 0x402030);
  geometry.dispose();
});

test('late admission in a lost context cannot retire the new surface material', async t => {
  const scene = new THREE.Scene(), carriers = [];
  let complete;
  const crowd = createCrowdDraw(scene, { onMeshCreated(mesh) {
    carriers.push(mesh);
    if (carriers.length === 1) return new Promise(resolve => { complete = resolve; });
  } });
  t.after(() => crowd.dispose());
  const a = hull(new THREE.MeshStandardMaterial({ color: 0xff3300 }));
  const b = hull(new THREE.MeshStandardMaterial({ color: 0x00aaff }));
  scene.add(a, b);
  crowd.bind(a, null, 10, 1, 'ship');
  assert.equal(crowd.sync([a]).instances, 0);
  crowd.contextLost();
  assert.equal(crowd.sync([a]).instances, 2);
  const [pending, restored] = carriers;
  assert.notEqual(restored.material, pending.material);
  let retired = 0;
  restored.material.addEventListener('dispose', () => retired++);
  complete();
  await Promise.resolve();
  crowd.bind(b, null, 11, 1, 'ship');
  assert.equal(crowd.sync([a, b]).instances, 4);
  assert.equal(carriers[2].material, restored.material);
  crowd.end();
  crowd.release(a, 10);
  crowd.release(b, 11);
  for (let i = 0; i < 128; i++) crowd.sync([]);
  assert.equal(retired, 0, 'retired carriers leave the shared material idle in the scene lease');
  crowd.bind(b, null, 11, 1, 'ship');
  assert.equal(crowd.sync([b]).instances, 2);
  assert.equal(carriers[3].material, restored.material, 'a matching later fitting reuses the idle leased material');
  crowd.contextLost();
  assert.equal(retired, 1, 'device replacement releases the idle shared material once');
  crowd.bind(b, null, 11, 1, 'ship');
  assert.equal(crowd.sync([b]).instances, 2);
  assert.notEqual(carriers[4].material, restored.material, 'no invalid device binding is reused after replacement');
});

test('warm layouts and live carriers share one leased material, retired in either order', () => {
  for (const order of [[0, 1], [1, 0]]) {
    const scene = new THREE.Scene(), crowd = createCrowdDraw(scene);
    const paint = new THREE.MeshStandardMaterial({ color: 0x336699 });
    const ships = [0, 1].map(i => {
      const root = new THREE.Group();
      root.userData.kind = 'ship';
      const geo = new THREE.BoxGeometry(2 + i, 1, 1);
      root.add(new THREE.Mesh(geo, paint), new THREE.Mesh(geo, paint));
      scene.add(root);
      return root;
    });
    const warm = crowdProgramLayouts(ships);
    const specimen = warm.draws.find(draw => draw.isInstancedMesh);
    assert.ok(specimen, 'the fitted hull warms an instanced layout');
    ships.forEach((root, i) => crowd.bind(root, null, 60 + i, 1, 'ship'));
    assert.equal(crowd.sync(ships).instances, 4);
    const live = scene.children.filter(node => node.isInstancedMesh);
    assert.equal(live.length, 2, 'two matching carriers, one per fitting');
    assert.equal(live[0].material, live[1].material);
    assert.equal(specimen.material, live[0].material,
      'the warm specimen and both live carriers submit the same leased material instance');
    let disposed = 0;
    live[0].material.addEventListener('dispose', () => disposed++);
    const retire = i => {
      crowd.release(ships[i], 60 + i);
      scene.remove(ships[i]);
      for (let n = 0; n < 128; n++) crowd.sync([]);
    };
    retire(order[0]);
    const survivor = live[order[0] === 0 ? 1 : 0];
    assert.equal(survivor.parent, scene, 'the surviving carrier keeps drawing');
    assert.equal(disposed, 0, 'one retire never releases the shared material');
    assert.equal(crowd.sync([ships[order[1]]]).instances, 2);
    retire(order[1]);
    warm.dispose();
    assert.equal(disposed, 0, 'both carriers and the warm hold retire before the lease releases');
    crowd.contextLost();
    assert.equal(disposed, 1, 'device replacement releases the shared material exactly once');
    const back = ships[order[1]];
    scene.add(back);
    crowd.bind(back, null, 60 + order[1], 1, 'ship');
    assert.equal(crowd.sync([back]).instances, 2);
    const replacement = scene.children.find(node => node.isInstancedMesh);
    assert.ok(replacement);
    assert.notEqual(replacement.material, live[0].material,
      'the invalid pre-replacement material cannot be reused');
    crowd.dispose();
  }
});

test('DRAW-8 failed rebind preserves both loans and an external zero survives detach', t => {
  const scene = new THREE.Scene(), crowd = createCrowdDraw(scene);
  t.after(() => crowd.dispose());
  const root = hull(new THREE.MeshStandardMaterial());
  const [plate, wing] = root.children;
  const writes = [];
  let mask = plate.layers.mask;
  Object.defineProperty(plate.layers, 'mask', {
    configurable: true, get() { return mask; }, set(value) { writes.push(value); mask = value; },
  });
  scene.add(root);
  crowd.bind(root, null, 20, 2, 'ship');
  assert.equal(crowd.sync([root]).instances, 2);
  const geometry = wing.geometry;
  Object.defineProperty(wing, 'geometry', {
    configurable: true, get() { throw new Error('broken replacement'); },
  });
  assert.throws(() => crowd.bind(root, null, 20, 3, 'ship'), /broken replacement/);
  Object.defineProperty(wing, 'geometry', { configurable: true, writable: true, value: geometry });
  assert.deepEqual(writes, [0]);
  assert.equal(crowd.sync([root]).instances, 2);
  wing.layers.mask = 0;
  root.remove(wing);
  assert.equal(wing.layers.mask, 0, 'a later explicit zero belongs to the detached leaf');
  assert.deepEqual(writes, [0, 1]);
  crowd.dispose();
  assert.deepEqual(writes, [0, 1], 'disposal cannot return the same loan twice');
});

test('borrowed layers follow Three writes, replacement and independently driven masks', t => {
  const scene = new THREE.Scene(), crowd = createCrowdDraw(scene);
  t.after(() => crowd.dispose());
  const root = hull(new THREE.MeshStandardMaterial());
  const [plate] = root.children;
  scene.add(root);
  const instances = () => crowd.sync([root]).instances;
  crowd.bind(root, null, 20, 2, 'ship');
  assert.equal(instances(), 2);
  const old = plate.layers;
  plate.layers = new THREE.Layers();
  plate.layers.disableAll();
  assert.equal(instances(), 1, 'replacement zero is a hide, even over a borrowed zero');
  assert.equal(old.mask, 1, 'the detached Layers receives its own mask back');
  assert.equal(Object.getOwnPropertyDescriptor(old, 'mask').writable, true);
  for (const [method, channel, expected] of [
    ['enable', 2, 4], ['enableAll', null, -1], ['disable', 0, 0],
    ['disableAll', null, 0], ['toggle', 3, 8], ['set', 3, 8],
  ]) {
    plate.layers.set(0);
    assert.equal(instances(), 2, 'a visible plate can borrow again');
    plate.layers[method](channel);
    assert.equal(instances(), 1, method);
    assert.equal(plate.layers.mask, expected, method);
  }
  crowd.release(root, 20);
  let mask = 1;
  Object.defineProperty(plate.layers, 'mask', {
    configurable: true, get() { return mask; }, set(value) { mask = value; },
  });
  crowd.bind(root, null, 21, 2, 'ship');
  assert.equal(instances(), 2);
  mask = 4;
  assert.equal(instances(), 1, 'a custom getter can change without an assignment');
  assert.equal(plate.layers.mask, 4);
  mask = 1;
  assert.equal(instances(), 2);
  const get = () => 8;
  Object.defineProperty(plate.layers, 'mask', { configurable: true, get, set: undefined });
  crowd.release(root, 21);
  assert.equal(Object.getOwnPropertyDescriptor(plate.layers, 'mask').get, get,
    'release leaves a replacement descriptor alone');
});

test('DRAW-8 a resident arrival draw over a seated hull leaves the loan and its later return intact', t => {
  const scene = new THREE.Scene(), crowd = createCrowdDraw(scene);
  t.after(() => crowd.dispose());
  const root = hull(new THREE.MeshStandardMaterial());
  const [plate, wing] = root.children;
  scene.add(root);
  crowd.bind(root, null, 21, 2, 'ship');
  assert.equal(crowd.sync([root]).instances, 2);
  assert.equal(plate.layers.mask, 0, 'the seated leaf is borrowed by its carrier');
  const renderer = { info: { render: { calls: 0 } } };
  const owner = { scene, renderer, cam: { obj: new THREE.PerspectiveCamera() } };
  const masks = [];
  const drawn = submitResidentPicture(owner, root, node => {
    masks.push(node.layers.mask);
    renderer.info.render.calls++;
  });
  assert.ok(drawn);
  assert.deepEqual(masks, [1, 1], 'the cover draw sees layer zero');
  assert.equal(plate.layers.mask, 0);
  assert.equal(crowd.sync([root]).instances, 2, 'a bracketed cover draw is not an external hide');
  crowd.release(root, 21);
  assert.equal(plate.layers.mask, 1, 'release returns the original layer');
  assert.equal(wing.layers.mask, 1);
});

test('rigid copies share resource checks but still follow individual paint, LOD and socket edits', t => {
  const scene = new THREE.Scene(), crowd = createCrowdDraw(scene);
  t.after(() => crowd.dispose());
  const base = new THREE.MeshStandardMaterial({ color: 0x4488bb });
  const root = hull(base);
  const [plate, wing] = root.children;
  plate.matrixAutoUpdate = wing.matrixAutoUpdate = false;
  scene.add(root);
  crowd.bind(root, null, 20, 2, 'ship');
  assert.equal(crowd.sync([root]).instances, 2);
  let reads = 0, version = base.version;
  Object.defineProperty(base, 'version', {
    get() { reads++; return version; }, set(value) { version = value; },
  });
  assert.equal(crowd.sync([root]).instances, 2);
  assert.equal(reads, 1, 'one shared paint version check covers both rigid copies');
  wing.material = base.clone();
  wing.material.color.setHex(0xff0000);
  assert.equal(crowd.sync([root]).instances, 2);
  const repeated = scene.children.find(m => m.isInstancedMesh && m.visible);
  assert.equal(repeated.geometry.attributes.sfBodyPaint.getX(1), 1);
  wing.geometry = new THREE.BoxGeometry(2, 3, 4);
  assert.equal(crowd.sync([root]).instances, 2);
  assert.equal(repeated.count, 0);
  const batch = scene.children.find(m => m.isBatchedMesh && m.visible);
  const versions = [batch._matricesTexture.version, batch._finishTexture.version];
  crowd.sync([root]);
  assert.deepEqual([batch._matricesTexture.version, batch._finishTexture.version], versions);
  const joint = new THREE.Group();
  root.add(joint);
  joint.add(wing);
  assert.equal(wing.layers.mask, 1);
  assert.equal(crowd.sync([root]).instances, 2);
  joint.position.x = 7;
  crowd.sync([root]);
  const pose = new THREE.Matrix4();
  batch.getMatrixAt(1, pose);
  assert.equal(pose.elements[12], 7, 'a frozen child still moves with its socket');
  wing.material.map = new THREE.Texture();
  wing.material.needsUpdate = true;
  crowd.sync([root]);
  assert.equal(wing.layers.mask, 1, 'the new private finish leaves the old batch');
  assert.equal(batch.visible, false);
});

test('a warm shelf is per ship paint, including repeated plates, late fittings and tint changes', () => {
  const base = new THREE.MeshStandardMaterial({ color: 0x834105, emissive: 0x052544, emissiveIntensity: 2 });
  const first = hull(base), other = hull(base);
  let copies = 0;
  const clone = base.clone.bind(base);
  base.clone = () => { copies++; return clone(); };
  assert.equal(warmHullHitFlash(first), 2);
  assert.equal(copies, 1);
  first.add(new THREE.Mesh(first.children[0].geometry, base));
  base.color.setHex(0x157e3e);
  hullHitFlashBook.noteHit(7, 2, 1, 2);
  syncHullHitFlash(7, first, 2);
  assert.equal(copies, 1);
  const lit = first.children[0].material;
  assert.notEqual(lit, base);
  assert.ok(first.children.every(part => part.material === lit));
  assert.ok(lit.color.equals(base.color));
  assert.ok(other.children.every(part => part.material === base));
  syncHullHitFlash(7, first, 3);
  assert.ok(first.children.every(part => part.material === base));
});

test('the dying trail heats its real wreck, then sheds the glow without losing the salvage body', () => {
  const base = new THREE.MeshStandardMaterial();
  const root = hull(base);
  const wreck = { id: 50, type: 'wreck', alive: true, occupantGeneration: 2, pos: { x: 1, z: 0 } };
  const system = Object.create(vfx);
  system._scene = new THREE.Scene();
  const state = system.state = { simTime: 1, entities: new Map([[50, wreck]]),
    render: { meshes: new Map([[50, root]]) } };
  const trail = { wreckId: 50, killedAt: 1, ruptureAt: 2, windowS: 1, tier: 'medium' };
  system._onDyingHullBegin(trail);
  state.simTime = 1.75;
  system._updateDyingHulls(0);
  syncHullHitFlash(50, root, state.simTime);
  const hot = root.children[0].material.emissive.r;
  assert.ok(hot > 0);
  assert.equal(base.emissive.r, 0);
  system._onDyingHullRuptured(trail);
  syncHullHitFlash(50, root, 2 + HULL_COOLING_S / 3);
  assert.ok(root.children[0].material.emissive.r < hot);
  syncHullHitFlash(50, root, 2 + HULL_COOLING_S);
  assert.ok(root.children.every(part => part.visible && part.material === base));
  system._onDyingHullBegin(trail);
  system._updateDyingHulls(0);
  syncHullHitFlash(50, root, state.simTime);
  root.userData.presentationOccupantGeneration = ++wreck.occupantGeneration;
  system._updateDyingHulls(0);
  assert.equal(system._dyingHulls.length, 0);
  warmHullHitFlash(root);
  assert.ok(root.children.every(part => part.material === base), 'reuse reclaims an active paint');
});

function finishPair(t, materials) {
  const scene = new THREE.Scene(), crowd = createCrowdDraw(scene);
  const roots = materials.map(hull);
  scene.add(...roots);
  t.after(() => {
    crowd.dispose();
    scene.clear();
    for (const root of roots) root.children[0].geometry.dispose();
    for (const m of materials) m.dispose();
  });
  return { roots, scene, sync() {
    roots.forEach((root, i) => crowd.bind(root, null, 81 + i, 2, 'ship'));
    crowd.sync(roots);
    return scene.children.filter(m => m.isInstancedMesh && m.count);
  } };
}

for (const preview of [false, true]) test(preview ? 'DRAW13 C preview retains authored paint' :
  'DRAW13 A Forge hulls share a carrier without inheriting canonical paint', t => {
  const palette = { hull: preview ? '#324195' : '#324196' };
  const map = new THREE.Texture();
  const textured = new THREE.MeshStandardMaterial({ map });
  sharedMaterialForProbe(textured, { tint: 'hull' }, palette);
  t.after(() => { map.dispose(); textured.dispose(); });
  const materials = [0xff0000, 0x0000ff].map(color => {
    const base = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.5 });
    base.userData = { spacefaceFinish: 'forge-v1', forgeFinish: 'paint' };
    const m = sharedMaterialForProbe(base, { tint: 'hull' }, palette);
    base.dispose();
    return m;
  });
  const { roots, sync } = finishPair(t, materials);
  roots[1].userData.previewMaterialsPrepared = preview;
  const draws = sync();
  assert.equal(new Set(draws.map(d => d.material)).size, 1);
  if (preview) {
    assert.equal(roots[1].children[0].material, materials[1]);
    assert.equal(materials[1].color.getHex(), 0x0000ff);
    assert.equal(roots[1].children[0].layers.mask, 1);
    return;
  }
  assert.equal(draws.length, 2);
  const rows = () => draws.map(d => {
    const a = d.geometry.attributes;
    return [a.sfBodyPaint.getX(0), a.sfBodyPaint.getZ(0), a.sfBodyLight.getX(0), a.sfBodyLight.getZ(0)];
  });
  assert.deepEqual(rows(), [[1, 0, .5, 0], [0, 1, 0, .5]]);
  materials[0].color.set(0x00ff00);
  materials[0].emissiveIntensity = .25;
  assert.ok(sync().every((d, i) => d === draws[i]));
  assert.deepEqual(rows(), [[0, 0, .25, 0], [0, 1, 0, .5]]);
});

test('a pack splits its draws by what the shader reads, not by what a paint is called', () => {
  const resolve = createSurfaceResolver(), geometry = new THREE.BoxGeometry();
  const draw = (data, { lamp, plate } = {}) => {
    const m = new THREE.MeshStandardMaterial();
    Object.assign(m.userData, data);
    if (lamp) installLampBus(m, lamp);
    if (plate) installIllustratedSurface(m);
    return resolve(m, geometry).key;
  };
  assert.equal(draw({}, { lamp: 'nav_port' }), draw({}, { lamp: 'nav_starboard' }), 'half a cycle apart is on the row');
  assert.notEqual(draw({}, { lamp: 'nav_port' }), draw({}, { lamp: 'beacon' }), 'another rhythm is another lamp');
  assert.equal(draw({ forgeFinish: 'glow_cyan' }), draw({ forgeFinish: 'glow_amber' }));
  const light = { sfHostile: true, sfHostileWeight: 'light' }, heavy = { sfHostile: true, sfHostileWeight: 'heavy' };
  assert.equal(draw(light), draw(heavy), 'a trim light has no hostile rim');
  assert.notEqual(draw(light, { plate: true }), draw(heavy, { plate: true }), 'painted plate does');
  assert.notEqual(draw(light, { plate: true }), draw({}, { plate: true }), 'and a friend has none');
});

test('DRAW13 E lamp phase, flash and wear update only their own row', t => {
  const materials = [0, 1].map(() => {
    const m = new THREE.MeshStandardMaterial();
    installLampBus(m, 'beacon');
    m.userData.spacefaceHullWear = { strength: .25 };
    return m;
  });
  const { roots, sync } = finishPair(t, materials);
  const draws = sync(), carrier = draws[0].material;
  const [a, b] = draws.map(d => d.geometry.attributes);
  const other = b.sfBodyPaint.data.array.slice();
  materials[0].userData.spacefaceSharedAsset = true;
  materials[0].userData.spacefaceHullWear.strength = .75;
  setSurfaceFlash(roots[0].children[0], { r: .5 });
  assert.ok(sync().every(d => d.material === carrier));
  assert.equal(a.sfBodyFinish.getW(0), Math.fround(instanceLampPhase(materials[0], 81)));
  assert.equal(a.sfBodyWear.getX(0), .75);
  assert.equal(a.sfBodyLight.getX(0), .5);
  setSurfaceFlash(roots[0].children[0], null);
  sync();
  assert.equal(a.sfBodyLight.getX(0), 0);
  assert.deepEqual(b.sfBodyPaint.data.array, other);
});

test('an arrival draws the baked prop once without reviving its original beacon geometry', () => {
  const root = new THREE.Group();
  const material = new THREE.MeshStandardMaterial();
  const beacon = new THREE.Mesh(new THREE.BoxGeometry(), material);
  beacon.name = 'LOD0_Beacon_Amber';
  beacon.isMesh = false;
  beacon.userData.spacefaceStaticBatchProxy = true;
  const batch = new THREE.Mesh(beacon.geometry.clone(), material);
  root.add(beacon, batch);
  const owner = { scene: new THREE.Scene(), cam: { obj: null }, renderer: { info: { render: { calls: 0 } } } };
  for (const pooled of [false, true]) {
    batch.isMesh = !pooled;
    batch.userData.spacefaceInstanceProxy = pooled;
    const drawn = [];
    assert.ok(submitResidentPicture(owner, root, node => {
      assert.ok(node.isMesh);
      drawn.push(node.geometry.id);
      owner.renderer.info.render.calls++;
    }));
    assert.deepEqual(drawn, [batch.geometry.id]);
    assert.equal(batch.isMesh, !pooled);
    assert.equal(beacon.isMesh, false);
  }
});

test('a body carried for one more picture leaves out glass, which needs its own pass', () => {
  const root = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const prism = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshPhysicalMaterial({ transmission: 0.8 }));
  root.add(hull, prism);
  const owner = { scene: new THREE.Scene(), cam: { obj: null }, renderer: { info: { render: { calls: 0 } } } };
  const drawn = [];
  assert.equal(submitResidentPicture(owner, root, node => {
    drawn.push(node);
    owner.renderer.info.render.calls++;
  }), true);
  assert.deepEqual(drawn, [hull]);
});
