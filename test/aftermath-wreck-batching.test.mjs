import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { loadModelTruthCensus, modelTruthRow } from '../src/data/modelTruth.js';
import { lookupAsset } from '../src/render/assetIndex.js';
import { assembleRenderPackageRecord, prepareRenderPackageBlueprint } from '../src/render/assetLoader.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { createCrowdDraw } from '../src/render/instanceLayer/bodyArchetypes.js';
import { imageHash, readRenderPackage, textureImageIndex } from './fixtures/render-package-surface.mjs';

test('the broken corvette keeps its salvage frame and shares one bank of plate, dent, alloy and lamp maps', async t => {
  await loadModelTruthCensus();
  function maps(key) {
    const pkg = readRenderPackage('aftermath-wreck-corvette-' + key);
    const [material] = pkg.gltf.materials;
    const pbr = material.pbrMetallicRoughness;
    const hash = slot => imageHash(pkg, textureImageIndex(pkg.gltf, slot.index));
    const set = [pbr.baseColorTexture, material.normalTexture, pbr.metallicRoughnessTexture, material.emissiveTexture].map(hash);
    assert.ok(set.every(Boolean));
    assert.equal(new Set(set).size, 4);
    assert.equal(hash(material.occlusionTexture), set[2]);
    return set;
  }
  const turret = maps('turret');
  let triangles = 0;
  for (const [part, pieces, anchors] of [['forward', 22, 4], ['engine', 24, 2]]) {
    assert.deepEqual(maps(part), turret);
    const id = 'place_aftermath_wreck_corvette_' + part;
    const row = modelTruthRow(id);
    assert.equal(row.proposedSkin.adopted, true);
    assert.equal(row.proposedSkin.primitives.length, pieces);
    assert.equal(row.collider.physicalSource.path, 'assets/incubator/wreck_aftermath_pack/structure/wreck_corvette_' + part + '.glb');
    assert.equal(row.sockets.length, anchors);
    const record = await shippedBody(t, 'places/' + id + '.glb');
    const view = record.renderPackage.createInstance();
    t.after(() => view.dispose());
    const meshes = [];
    view.root.updateMatrixWorld(true);
    view.root.traverseVisible(o => { if (o.isMesh) meshes.push(o); });
    assert.equal(meshes.length, 1, id);
    const [hull] = meshes;
    assert.equal(hull.material.transparent, false);
    triangles += hull.geometry.index.count / 3;
    for (const socket of row.sockets) {
      const attach = view.root.getObjectByName(socket.name);
      assert.ok(attach, socket.name);
      const distance = attach.getWorldPosition(new THREE.Vector3()).distanceTo(new THREE.Vector3(...socket.position));
      assert.ok(distance < .002, socket.name + ' drifted ' + distance);
    }
  }
  assert.ok(triangles <= 17000, 'combined wreck triangles ' + triangles);
});

test('wreck packing keeps seams, open bays and faces bridging two solids', async () => {
  const { yard } = await import('../tools/art/cathedral/yard.mjs');
  const { sealedInteriors } = await import('../tools/art/aftermath/structure.mjs');
  const cover = sealedInteriors();
  const geo = yard(0, { originX: 0, originZ: 0, onClosedBeam: cover.onClosedBeam });
  geo.plate(0, [0, 0, 0], 2, 2, 2);
  geo.plate(0, [4, 0, 0], 2, 2, 2);
  geo.plate(0, [8, 0, 0], 2, 2, 2, { open: true });
  const faces = [
    [0, .1, .2, .1], // buried
    [0, .1, 4, .1], // gap
    [8, 8.1, 8.2, .1], // open
    [4, 4.1, 4.2, .99], // compression margin
    [4, 4.1, 4.2, .1], // buried
  ];
  const p = faces.flatMap(([a, b, c, y]) => [a,y,0, b,y,0, c,y,.1]);
  const seq = n => Array.from({ length: n }, (_, i) => i);
  const batch = { p, n: seq(45), uv: seq(30), t: seq(60), ix: seq(15) };
  cover.trim([batch]);
  assert.deepEqual(batch.ix, seq(9));
  assert.deepEqual(batch.n, seq(45).slice(9, 36));
  assert.deepEqual(batch.uv, seq(30).slice(6, 24));
  assert.deepEqual(batch.t, seq(60).slice(12, 48));
});

test('Cathedral beams hide faces in their offset frame only, with clearance for a 608 m hull', async () => {
  const { yard, V } = await import('../tools/art/cathedral/yard.mjs');
  const { sealedInteriors } = await import('../tools/art/aftermath/structure.mjs');
  const cover = sealedInteriors(.07);
  const geo = yard(0, { onClosedBeam: cover.onClosedBeam });
  geo.plate(0, [0, 0, 0], 2, 2, 2);
  for (const y of [.5, .95]) {
    geo.facet(1, V(0, y, 0), V(.1, y, 0), V(0, y, .1));
  }
  const detail = geo.sections[1];
  const seam = detail.p.slice(9);
  cover.trim(geo.sections);
  assert.deepEqual(detail.p, seam);
  assert.deepEqual(detail.ix, [0, 1, 2]);
  assert.equal(geo.sections[0].ix.length, 36);
});

test('the stranded bridge remains the same physical target across opening id changes', async () => {
  const { wreckPackagedFile } = await import('../src/render/visualFactory.js');
  for (const id of [2, 334, 501, 749]) {
    const data = { parentType: 'ship', rescue: true, rescueRole: 'derelict', kind: 'derelict' };
    assert.equal(wreckPackagedFile({ type: 'wreck', id, data }),
      'places/place_aftermath_aft_cockpit_section.glb');
  }
});

async function shippedBody(t, file) {
  const asset = lookupAsset('assets/ships/release/parts/' + file);
  const metadata = JSON.parse(readFileSync(new URL('../' + asset.metadataUrl, import.meta.url)));
  const loader = createRenderPackageLoader({
    loadGlb: async () => {
      const { bytes } = readRenderPackage(asset.key);
      const parser = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      parser.register(() => ({ name: 'KHR_texture_basisu', loadTexture: async () => new THREE.Texture() }));
      return parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
    },
    prepareDecoded: (gltf, pkg, url, plan) => prepareRenderPackageBlueprint(asset, gltf, pkg, { plan }),
  });
  t.after(() => loader.dispose());
  const pkg = await loader.load(metadata, { expectedContentHash: asset.hash });
  return assembleRenderPackageRecord(pkg, asset.sourceUrl, asset.assetId);
}

test('the Maw drops only its left jaw, at the right scale on cold and ready wrecks', async t => {
  const { createVisualFactory, hulkExemplarSpecsForShips, wreckPackagedFile } = await import('../src/render/visualFactory.js');
  const { createReadyPackagedBodyCache } = await import('../src/render/readyPackagedBodies.js');
  const { releaseOwnerInstances } = await import('../src/render/partsLibrary.js');
  const isJaw = e => e.data.fractureVisual?.partId === 'maw_jaw';
  const maw = { id: 5, type: 'ship', data: { capitalBodyId: 'iron_maw' } };
  const other = { id: 6, type: 'ship', data: { lootTableId: 'dreadnought_boss' } };
  assert.ok(!hulkExemplarSpecsForShips([other]).some(isJaw));
  const jaws = hulkExemplarSpecsForShips([maw, other, maw]).filter(isJaw);
  assert.equal(jaws.length, 1);
  const [jaw] = jaws;
  assert.equal(wreckPackagedFile(jaw), 'wholeships/iron_maw.glb');
  const record = await shippedBody(t, wreckPackagedFile(jaw));
  const cache = createReadyPackagedBodyCache({ residency: { retain: () => true, releaseOwner() {} } });
  t.after(() => cache.clear());
  const factory = createVisualFactory({ readyPackagedBodies: cache });
  const cold = factory.build(jaw);
  const scene = new THREE.Scene();
  scene.add(cold);
  assert.ok(!cold.userData.boundaryResolvingStandInFile, 'no intact boss in the pending frame');
  assert.equal(await cold.userData.requestAuthoredUpgrade({}, scene, {
    loadAuthoredPart: async () => record,
    prepareAuthoredPipelines: async () => ({ ok: true }),
    prepareAuthoredGpuResidency: async () => ({ ok: true }),
  }), true);
  const ready = factory.build({ ...jaw, id: 911 });
  for (const root of [cold, ready]) {
    t.after(() => releaseOwnerInstances(root));
    assert.equal(root.userData.authoredAssetState, 'authored');
    const hull = root.userData.hull, leaves = [];
    hull.traverse(o => { if (o.isMesh) leaves.push(o.name); });
    assert.equal(leaves.length, 5);
    for (const name of leaves) assert.match(name, /^LOD0_MOTION_MANDIBLE_L_/);
    hull.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(hull);
    assert.ok(bounds.getCenter(new THREE.Vector3()).length() < 0.001);
    const span = bounds.getSize(new THREE.Vector3());
    assert.ok(Math.abs(Math.max(span.x, span.y, span.z) - 2 * jaw.radius) < 0.001);
  }
  const intact = record.renderPackage.createInstance();
  t.after(() => intact.dispose());
  let right = false;
  intact.root.traverse(o => { if (/MANDIBLE_R/.test(o.name)) right = true; });
  assert.ok(right, 'detaching the left jaw leaves the shared ship intact');
});

test('a spent fighter, interceptor or tug keeps its missing parts on the next tow', async t => {
  const { deadenPackagedHulkSteps } = await import('../src/render/visualFactory.js');
  const { createReadyPackagedBodyCache } = await import('../src/render/readyPackagedBodies.js');
  const { attachDamageStateDriver } = await import('../src/render/ships/shipDamage.js');
  const cache = createReadyPackagedBodyCache({ residency: { retain: () => true, releaseOwner() {} } });
  t.after(() => cache.clear());
  for (const [id, piece] of [['wasp_scn_patrol', 'FIN'], ['hornet_scn_interdictor', 'TIPPOD'], ['yard_tug', 'TOWGEAR']]) {
    const record = await shippedBody(t, 'wholeships/' + id + '.glb');
    const instance = () => {
      const view = record.renderPackage.createInstance();
      t.after(() => view.dispose());
      const root = new THREE.Group().add(view.root);
      root.traverse(n => {
        const lod = n.userData.spacefaceTags?.lod;
        if (lod) n.visible = lod === 'lod0';
      });
      return root;
    };
    const pilot = instance(), body = instance();
    const tagged = (root, hook) => {
      const list = [];
      root.traverse(n => { if (n.isMesh && n.name.includes(hook)) list.push(n); });
      return list;
    };
    const navLights = tagged(pilot, 'HOOK_NAV_'), armor = tagged(pilot, 'HOOK_ARMOR_');
    const secondary = tagged(pilot, 'HOOK_SECONDARY_');
    const missing = 'HOOK_SECONDARY_' + piece;
    assert.ok(tagged(body, missing).some(n => n.visible), id);
    attachDamageStateDriver(pilot, pilot, { navLights, secondary, armor });
    pilot.userData.updateDamageState({ hull: 20, hullMax: 100 }, 0);
    for (const _ of deadenPackagedHulkSteps(body, record.assetId)) { /* cold admission */ }
    const key = id + '|dead';
    assert.equal(cache.capture(key, body, {
      record: { ...record, residency: { key } }, fitRadius: 10, admissionGeneration: cache.generation, gpuAdmitted: true,
    }), true, id);
    const ready = cache.acquire(key, { fitRadius: 10 });
    t.after(ready.release);
    for (const root of [pilot, body, ready.root]) {
      assert.equal(tagged(root, missing).some(n => n.visible), false, id);
      if (piece === 'TIPPOD') assert.equal(tagged(root, 'HOOK_NAV_PORT_').some(n => n.visible), false);
      for (const plate of armor.filter(n => n.visible)) {
        const pressed = root.getObjectByName(plate.name);
        assert.ok(pressed, plate.name);
        assert.ok(pressed.position.distanceTo(plate.position) < 1e-5, plate.name);
      }
    }
    const replacement = instance();
    assert.ok(tagged(replacement, missing).some(n => n.visible), 'the release template is still airworthy');
  }
});

test('spent Ashline craft keep their own sockets, fitted span, scorch and one shared set of torn plates', async t => {
  const { deadenPackagedHulkSteps, fitPackagedGroup, updateHulkEmber } = await import('../src/render/visualFactory.js');
  const { createReadyPackagedBodyCache } = await import('../src/render/readyPackagedBodies.js');
  const leaves = root => {
    const rows = [];
    root.traverseVisible(n => { if (n.isMesh) rows.push(n); });
    return rows;
  };
  for (const id of ['dart', 'dart_choir', 'lode', 'lode_vael', 'rig', 'rig_quiet', 'rig_hook']) {
    const record = await shippedBody(t, 'wholeships/ashline_' + id + '.glb');
    const make = () => {
      const instance = record.renderPackage.createInstance();
      t.after(() => instance.dispose());
      const g = new THREE.Group();
      g.add(instance.root);
      for (const part of instance.planNodes) {
        const lod = part.userData.spacefaceTags?.lod;
        if (lod) part.visible = lod === 'lod0';
      }
      fitPackagedGroup(g, 9.5);
      return g;
    };
    const live = make(), hero = leaves(live);
    const liveHull = live.getObjectByName('LOD2_MOTION_HULL_CORE_Hull');
    const oldGeo = liveHull.geometry, oldPosition = oldGeo.attributes.position.array.slice();
    const render = () => {
      const body = make();
      const tear = deadenPackagedHulkSteps(body, record.assetId);
      let step;
      do { step = tear.next(); } while (!step.done);
      return { body, mats: step.value };
    };
    const { body, mats } = render();
    const plates = leaves(body), siblings = leaves(render().body);
    const sum = rows => rows.reduce((s,n) => s + n.geometry.index.count/3, 0);
    assert.ok(plates.length > 1 && plates.length < hero.length, id + ' sheds flight fittings');
    assert.ok(sum(plates) < sum(hero)*0.36, id + ' downsizes a wreck without changing its living version');
    assert.equal(live.scale.x, body.scale.x);
    assert.ok(live.position.equals(body.position));
    assert.equal(liveHull.geometry, oldGeo);
    assert.deepEqual(oldGeo.attributes.position.array, oldPosition, 'the ship can still fly with its own positions');
    assert.equal(liveHull.visible, false);
    assert.notEqual(body.getObjectByName(liveHull.name).geometry, oldGeo);
    assert.ok(body.getObjectByName('MOTION_HULL_CORE'));
    live.traverse(n => { if (/^SOCKET_/.test(n.name)) assert.ok(body.getObjectByName(n.name), n.name); });
    for (const [i, plate] of plates.entries()) {
      const g = plate.geometry;
      assert.ok(plate.userData.hulkDeadBody && g.userData.spacefaceSharedAsset);
      assert.equal(g, siblings[i].geometry);
      assert.notEqual(plate.material, siblings[i].material);
      assert.doesNotMatch(plate.material.name, /Emissive|Thruster/);
      for (const column of Object.values(g.attributes)) {
        assert.equal(column.count, g.attributes.position.count, plate.name);
        assert.ok(column.array.every(Number.isFinite));
      }
      assert.ok(g.index.array.every(i => i < g.attributes.position.count));
      assert.ok(g.boundingSphere.radius > 0);
    }
    assert.equal(updateHulkEmber({ mats, killedAt: 5 }, 6), false);
    assert.ok(plates.some(m => m.material.emissiveIntensity > 0));
    assert.equal(updateHulkEmber({ mats, killedAt: 5 }, 12), true);
    assert.ok(plates.every(m => !m.material.emissiveIntensity));
    if (id !== 'dart') continue;
    // The first wave uses the prepared body path, with hidden grades
    // removed. A second death must neither re-cut nor resurrect a lamp.
    const cache = createReadyPackagedBodyCache({ residency: { retain: () => true, releaseOwner() {} } });
    t.after(() => cache.clear());
    const key = 'dart|dead';
    assert.equal(cache.capture(key, body, {
      record: { ...record, residency: { key } }, fitRadius: 9.5, admissionGeneration: cache.generation, gpuAdmitted: true,
    }), true);
    const scene = new THREE.Scene(), crowd = createCrowdDraw(scene), roots = [];
    t.after(() => crowd.dispose());
    for (let i = 0; i < 7; i++) {
      const ready = cache.acquire(key, { fitRadius: 9.5 });
      t.after(ready.release);
      const root = ready.root;
      assert.ok(leaves(root).every((leaf, j) => leaf.geometry === plates[j].geometry));
      assert.equal(leaves(root).length, plates.length);
      scene.add(root);
      roots.push(root);
      crowd.bind(root, null, i, 1, 'wreck', null);
    }
    scene.updateMatrixWorld(true);
    const { drawCalls, instances } = crowd.sync(roots);
    assert.equal(instances, 7*plates.length);
    assert.equal(drawCalls, plates.length);
  }
});

test('ledger wrecks draw each visible cargo surface once without a journal slot', async t => {
  const cargo = await shippedBody(t, 'places/place_aftermath_aft_cargo_module.glb');
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
  camera.position.z = 128;
  camera.updateMatrixWorld();
  let admit;
  const admission = new Promise(resolve => { admit = resolve; });
  const crowd = createCrowdDraw(scene, { onMeshCreated: () => admission });
  t.after(() => crowd.dispose());
  const ledger = new Map();
  const state = { world: { enterSerial: 5, farActors: { byId: ledger } }, run: {}, entities: new Map(),
    render: { camera, meshes: new Map() } };
  const records = [672, 678, 674].map((id, i) => {
    const mesh = new THREE.Group();
    const entity = { id, type: 'wreck', alive: true, collides: true, farResident: true, mesh };
    state.render.meshes.set(id, mesh);
    ledger.set(id, entity);
    mesh.position.x = (i - 1) * 25;
    Object.assign(mesh.userData, { kind: 'wreck', presentationEntityId: id, presentationOccupantGeneration: null });
    scene.add(mesh);
    // The authored group arrives after the first bind. Its graft invalidates
    // the actor even though the next journal sample will not include this id.
    crowd.bind(mesh, state.world, id, null, 'wreck', state.run);
    // Two joined hoppers keep the partial culling case. Each whole
    // hopper now has one continuous surface, even with ore in the well.
    for (const x of [-15, 15]) {
      const hopper = cargo.renderPackage.createFlightInstance().root;
      hopper.position.x = x;
      mesh.add(hopper);
    }
    mesh.userData.authoredAssetState = 'authored';
    mesh.userData.authoredVisualRoot = cargo.assetId;
    const parts = [];
    mesh.traverse(node => { if (node.isMesh) parts.push(node); });
    return { mesh, entity, parts };
  });
  function draw(view = []) {
    scene.updateMatrixWorld(true);
    const stats = crowd.sync(view, [], null, state);
    crowd.finish();
    return stats;
  }
  const [first, second] = records;
  const count = first.parts.length;
  assert.equal(draw().instances, 0);
  assert.ok(records.every(r => r.parts.every(part => part.layers.mask === 1)), 'keep source draws during admission');
  admit();
  await admission;
  const initial = draw();
  assert.equal(count, 2, 'one material per loaded hopper');
  assert.equal(initial.instances, 3 * count);
  assert.equal(initial.drawCalls, 1, 'all six loaded hoppers share the same material and buffers');
  assert.ok(records.every(r => r.parts.every(part => part.layers.mask === 0)));
  assert.equal(draw(records).instances, 3 * count, 'view re-entry must not double-submit');

  first.mesh.position.x = -80;
  const clipped = draw();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const visible = first.parts.filter(part => frustum.intersectsObject(part));
  assert.ok(visible.length && visible.length < count, 'fixture crosses the camera edge');
  assert.equal(clipped.instances, 2 * count + visible.length);
  for (const part of first.parts) assert.equal(part.layers.mask, visible.includes(part) ? 0 : 1);
  assert.equal(draw(records).instances, 2 * count + visible.length, 'active view keeps the same partial hull');
  for (const part of first.parts) assert.equal(part.layers.mask, visible.includes(part) ? 0 : 1);
  const outside = first.parts.find(part => !visible.includes(part));
  outside.frustumCulled = false;
  assert.equal(draw(records).instances, 3 * count, 'an uncullable source stays in the active draw');
  outside.frustumCulled = true;
  assert.equal(draw(records).instances, 2 * count + visible.length);

  first.mesh.position.x = 0;
  assert.equal(draw(records).instances, 3 * count, 're-entering cargo recovers its original seats');
  state.entities.set(second.entity.id, { id: second.entity.id, occupantGeneration: 1 });
  assert.equal(draw().instances, 2 * count, 'promotion releases the old far body');
  assert.ok(second.parts.every(part => part.layers.mask === 1));
  state.entities.clear();
  ledger.set(second.entity.id, { ...second.entity });
  assert.equal(draw().instances, 2 * count, 'an id reused for a new ledger row cannot borrow old parts');
  crowd.bind(second.mesh, state.world, second.entity.id, null, 'wreck', state.run);
  assert.equal(draw().instances, 3 * count, 'explicitly rebound same-id replacement can draw again');
  assert.ok(records.every(r => r.entity.collides && r.entity.mesh === r.mesh));
});
