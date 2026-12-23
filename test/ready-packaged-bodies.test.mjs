import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createReadyPackagedBodyCache, READY_BODY_LIMITS } from '../src/render/readyPackagedBodies.js';
import { createVisualFactory, wreckPackagedFile, deadenPackagedHulkSteps, updateHulkEmber } from '../src/render/visualFactory.js';
import { commitAuthoredPlaceBoundary, disposeDetachedObject, disposeDetachedObjectSteps, releaseOwnerInstances } from '../src/render/partsLibrary.js';
import { protectSharedGpuResource } from '../src/render/residencyManager.js';
import { authoredMotionControllersFor } from '../src/render/authoredMotion.js';
import { MOTION_BANK_SCHEMA } from '../src/contracts/motionBank.js';
import { hasAttestedIllustratedPlowRimHook, installIllustratedSurface } from '../src/render/illustratedSurface.js';
import { markPlowRim } from '../src/render/forceLanguage/plowRim.js';

// The game deadens a hulk through the stepped generator so the clone work paces inside a
// commit leg. This test runs it to completion and reads its return value.
function deadenPackagedHulk(group) {
  const steps = deadenPackagedHulkSteps(group);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

function fixture(limits) {
  const owners = new Map(); let released = 0;
  const residency = { retain(key, owner) { owners.set(owner, key); return true; },
    releaseOwner(owner) { if (owners.delete(owner)) released++; } };
  const cache = createReadyPackagedBodyCache({ residency, ...(limits ? { limits } : {}) });
  const root = new THREE.Group(); root.position.set(-1, 0, 0); root.scale.setScalar(2); root.updateMatrix();
  const material = new THREE.MeshStandardMaterial({ color: 0x7090b0, metalness: 0.65, roughness: 0.3 });
  material.onBeforeCompile = () => {}; material.customProgramCacheKey = () => 'authored-variant';
  const geometry = new THREE.BoxGeometry(5, 2, 3);
  for (let i = 0; i < 3; i++) { const mesh = new THREE.Mesh(geometry, material); mesh.position.x = i * 2; root.add(mesh); }
  const listeners = new Set();
  const record = { assetId: 'ready-body-fixture', residency: { key: 'fixture-package' },
    renderPackage: { released: false, evicted: false, onStale(fn) { listeners.add(fn); return () => listeners.delete(fn); } } };
  const capture = (key = 'body', overrides = {}) => cache.capture(key, root, {
    record, fitRadius: 12, gpuAdmitted: true, admissionGeneration: cache.generation, ...overrides });
  return { cache, root, material, geometry, record, owners, listeners, capture, released: () => released };
}

test('only admitted graphs enter the bounded cache; warm bodies retain all topology, fit and shader variants', () => {
  const f = fixture();
  assert.equal(f.capture('cold', { gpuAdmitted: false }), false);
  assert.equal(f.capture(), true);
  const a = f.cache.acquire('body', { fitRadius: 24 }), b = f.cache.acquire('body', { fitRadius: 12 });
  assert.equal(a.root.children.length, 3); assert.equal(b.root.children.length, 3);
  assert.deepEqual(a.root.scale.toArray(), [4, 4, 4]); assert.equal(a.root.position.x, -2);
  for (const mesh of a.root.children) {
    assert.equal(mesh.geometry, f.geometry); assert.equal(mesh.geometry.index.count, 36);
    assert.equal(mesh.material.onBeforeCompile, f.material.onBeforeCompile);
    assert.equal(mesh.material.customProgramCacheKey(), 'authored-variant');
  }
  a.materials[0].color.setHex(0xff0000);
  assert.notEqual(a.materials[0].color.getHex(), b.materials[0].color.getHex());
  f.cache.clear(); assert.equal(f.owners.size, 2, 'live instances own their leases beyond template eviction');
  assert.equal(a.release(), true); assert.equal(a.release(), false); b.release(); assert.equal(f.owners.size, 0);
});

test('a wreck made from a ready body wears the lit edge of the haul when it is drawn on its own', () => {
  const f = fixture();
  f.material.onBeforeCompile = THREE.Material.prototype.onBeforeCompile;
  assert.equal(installIllustratedSurface(f.material), true);
  f.capture();
  const wreck = f.cache.acquire('body', { fitRadius: 12 });
  deadenPackagedHulk(wreck.root);
  markPlowRim(wreck.root, 0.5);
  for (const mesh of wreck.root.children) {
    assert.ok(hasAttestedIllustratedPlowRimHook(mesh.material), 'the copy keeps the hook that reads the mark');
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader,
      fragmentShader: THREE.ShaderLib.physical.fragmentShader };
    mesh.material.onBeforeCompile(shader);
    mesh.material.onBeforeRender(null, null, null, mesh.geometry, mesh, null);
    assert.equal(shader.uniforms.sfPlowRim.value, 0.5, 'and the hull is drawn with it');
    f.material.onBeforeRender(null, null, null, mesh.geometry, new THREE.Mesh(), null);
  }
  wreck.release();
  f.cache.clear();
});

test('clears fence old asynchronous admissions, stale callbacks and a destroyed factory', () => {
  const f = fixture(); const oldGeneration = f.cache.generation; f.capture();
  const oldStale = [...f.listeners][0]; f.cache.clear('game-new');
  assert.equal(f.capture('late', { admissionGeneration: oldGeneration }), false);
  assert.equal(f.capture(), true); oldStale();
  assert.equal(f.cache.diagnostics().templates, 1, 'an old queued stale callback cannot retire a fresh entry');
  f.cache.clear('renderer-destroyed'); assert.equal(f.capture(), false); assert.equal(f.cache.acquire('body', { fitRadius: 12 }), null);
  assert.equal(f.owners.size, 0);
});

test('real protected source materials stay shared while private copies dispose through both live cleanup paths', () => {
  const f = fixture(); let sourceDisposals = 0;
  protectSharedGpuResource(f.material); protectSharedGpuResource(f.geometry);
  f.material.userData.spacefaceSharedMaterialRole = 'hull';
  f.material.addEventListener('dispose', () => sourceDisposals++);
  for (const mesh of f.root.children) mesh.userData.borrowedGeometryMaterial = true;
  f.capture();
  const a = f.cache.acquire('body', { fitRadius: 12 }), b = f.cache.acquire('body', { fitRadius: 12 });
  let disposedA = 0, disposedB = 0;
  a.materials[0].addEventListener('dispose', () => disposedA++);
  b.materials[0].addEventListener('dispose', () => disposedB++);
  assert.equal(a.materials[0].userData.spacefaceSharedAsset, undefined);
  assert.equal(a.materials[0].userData.spacefaceSharedMaterialRole, 'hull');
  assert.equal(a.root.children[0].userData.borrowedGeometryMaterial, undefined);
  disposeDetachedObject(a.root); for (const _ of disposeDetachedObjectSteps(b.root)) { /* drain actual stepped cleanup */ }
  assert.ok(disposedA > 0); assert.ok(disposedB > 0); assert.equal(sourceDisposals, 0);
  a.release(); b.release(); f.cache.clear(); assert.equal(f.owners.size, 0);
});

test('morph buffers participate in the same byte ceiling and alias dedup as ordinary attributes', () => {
  const oversize = fixture({ ...READY_BODY_LIMITS, geometryBytes: 4096 });
  oversize.geometry.morphAttributes.position = [new THREE.Float32BufferAttribute(new Float32Array(3000), 3)];
  assert.equal(oversize.capture(), false); assert.equal(oversize.owners.size, 0);
  const alias = fixture(); alias.geometry.morphAttributes.position = [alias.geometry.attributes.position];
  assert.equal(alias.capture(), true);
  const base = fixture(); base.capture();
  assert.equal(alias.cache.diagnostics().geometryBytes, base.cache.diagnostics().geometryBytes);
  alias.cache.clear(); base.cache.clear();
});

test('bounded eviction releases template leases without freeing held body geometry', () => {
  const f = fixture({ ...READY_BODY_LIMITS, templates: 1 }); f.capture('a');
  const held = f.cache.acquire('a', { fitRadius: 12 }); f.capture('b');
  assert.equal(f.cache.acquire('a', { fitRadius: 12 }), null);
  assert.equal(f.cache.diagnostics().templates, 1); assert.equal(f.owners.size, 2);
  assert.equal(held.root.children[0].geometry, f.geometry);
  assert.equal(f.geometry.userData.spacefaceSharedAsset, true);
  const positions = f.geometry.attributes.position;
  structuredClone(positions.array.buffer, { transfer: [positions.array.buffer] });
  const next = f.cache.acquire('b', { fitRadius: 12 });
  assert.equal(next.root.children[0].geometry.attributes.position, positions,
    'an uploaded shared geometry is borrowed, never cloned from retired CPU arrays');
  next.release(); held.release(); f.cache.clear(); assert.equal(f.owners.size, 0);
  const small = fixture({ ...READY_BODY_LIMITS, nodes: 2 }); assert.equal(small.capture(), false);
  assert.equal(small.owners.size, 0, 'oversize graphs retain the paced route without a partial lease');
});

test('a kind that is breaking keeps spare wrecks ready, made one a picture, and none for a hull that has left', async () => {
  const f = fixture(), pictures = [];
  const residency = { retain: () => true, releaseOwner() {} };
  const cache = createReadyPackagedBodyCache({ residency,
    afterPicture: work => new Promise(done => pictures.push(() => { work(); done(); })) });
  const prepareBreak = root => ({ wrapper: new THREE.Group().add(root) });
  const picture = async () => { pictures.shift()?.(); await new Promise(setImmediate); };
  const spares = () => cache.diagnostics().reservedBreaks;
  assert.ok(cache.capture('hull', f.root, { record: f.record, fitRadius: 12, gpuAdmitted: true, admissionGeneration: cache.generation, prepareBreak }));
  assert.equal(spares(), 2, 'two before the fight');
  const wrecks = Array.from({ length: 3 }, () => cache.acquire('hull', { fitRadius: 12, prepareBreak }));
  assert.equal(new Set(wrecks.map(w => w.root)).size, 3);
  assert.equal(spares(), 0, 'nothing is built in the instant of the break beyond the wreck it needs');
  for (let made = 1; made <= 4; made++) { await picture(); assert.equal(spares(), made, 'one a picture'); }
  await picture();
  assert.deepEqual([spares(), pictures.length], [4, 0], 'then it rests');
  cache.acquire('hull', { fitRadius: 12, prepareBreak });
  cache.clear();
  await picture();
  assert.deepEqual([spares(), pictures.length], [0, 0]);
});

const bank = { schema: MOTION_BANK_SCHEMA, rigId: 'ready_wreck', sourceAssetId: 'ready-body-fixture', sourceGlbSha256: '0'.repeat(64), fps: 60,
  bindings: [{ id: 'ready_wreck', node: 'MOTION_READY_WRECK', parent: null,
    restPose: { translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] }, requiredAtLod: [0] }],
  clips: [{ name: 'kick', durationS: 1, loop: false, endMode: 'rest', channels: [
    { group: 'ready_wreck', path: 'translation', times: [0, 1], values: [0, 0, 0, 0, 1, 0] }] }],
  events: { 'wreck:rupture': 'kick' } };

test('the production factory draws an admitted wreck immediately with independent embers and fresh authored motion', async () => {
  const f = fixture(); const pivot = new THREE.Group(); pivot.name = 'MOTION_READY_WRECK';
  pivot.add(...f.root.children.slice()); f.root.add(pivot); pivot.position.y = 0.5; pivot.updateMatrix();
  deadenPackagedHulk(f.root);
  const entity = id => ({ id, type: 'wreck', alive: true, radius: 12, pos: { x: 0, z: 0 },
    data: { hulkOfDefId: 'ship_wasp', fracturePiece: 'fixture', killedAt: 5 } });
  const file = wreckPackagedFile(entity(101));
  // A split piece and an intact hulk of one file are the same dead body: one key, no lamp variant.
  assert.equal(f.capture(`${file}|dead`, { motionBank: { bank } }), true);
  const factory = createVisualFactory({ readyPackagedBodies: f.cache });
  const a = factory.build(entity(101)), b = factory.build(entity(102));
  assert.equal(a.userData.authoredAssetState, 'authored'); assert.equal(a.userData.requestAuthoredUpgrade, undefined);
  assert.equal(a.userData.hull.getObjectByName('MOTION_READY_WRECK').position.y, 0,
    'a prior exemplar motion pose cannot become the new body rest pose');
  assert.equal(a.userData.hull.getObjectByName('MOTION_READY_WRECK').children.length, 3);
  assert.equal(authoredMotionControllersFor(101).length, 1); assert.equal(authoredMotionControllersFor(102).length, 1);
  authoredMotionControllersFor(101)[0].update(0.5);
  assert.ok(a.userData.hull.getObjectByName('MOTION_READY_WRECK').position.y > 0);
  assert.equal(b.userData.hull.getObjectByName('MOTION_READY_WRECK').position.y, 0);
  updateHulkEmber(a.userData.hulkEmber, 5.1); updateHulkEmber(b.userData.hulkEmber, 20);
  assert.ok(a.userData.hulkEmber.mats[0].emissiveIntensity > b.userData.hulkEmber.mats[0].emissiveIntensity);
  factory.clearReadyPackagedBodies('game-new'); assert.equal(f.owners.size, 2);
  for (const root of [a, b]) { root.userData.detachAuthoredMotion(); await releaseOwnerInstances(root); }
  assert.equal(f.owners.size, 0); assert.equal(authoredMotionControllersFor(101).length, 0);
  const cold = factory.build(entity(103)); assert.equal(cold.userData.authoredAssetState, 'awaiting-authored-admission');
});

function placeFixture() {
  const scene = new THREE.Scene(), boundary = new THREE.Group(), fallback = new THREE.Group();
  const marker = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  fallback.add(marker); boundary.add(fallback); scene.add(boundary);
  boundary.userData.resolvingMarker = marker; boundary.userData.admissionEpoch = 1;
  const authored = { root: new THREE.Group(), authoredParts: [], authoredSlots: {} };
  authored.root.userData.assetId = 'place-fixture'; authored.root.userData.renderContract = {};
  for (let i = 0; i < 1050; i++) authored.root.add(new THREE.Group());
  authored.root.add(new THREE.Mesh(new THREE.BoxGeometry(4, 2, 3), new THREE.MeshBasicMaterial()));
  let resume, first = true;
  const options = { admissionEpoch: 1, yieldBetweenGpuStages: true,
    yieldToNextPresent: () => first ? (first = false, new Promise(resolve => { resume = resolve; })) : Promise.resolve() };
  return { boundary, fallback, marker, authored, options, resume: () => resume() };
}

test('a place resolving body stays attached through paced freeze until the atomic authored graft', async () => {
  const f = placeFixture();
  const pending = commitAuthoredPlaceBoundary(f.boundary, f.fallback, f.authored, () => {}, { id: 79, alive: true }, f.options);
  assert.equal(f.marker.parent, f.fallback, 'the pending picture has a real drawable during freeze');
  assert.equal(f.fallback.parent, f.boundary); assert.equal(f.authored.root.parent, null);
  f.resume(); assert.equal(await pending, true);
  assert.equal(f.authored.root.parent, f.boundary); assert.equal(f.marker.parent, null);
  assert.equal(f.boundary.userData.authoredAssetState, 'authored');
});

test('stale place publication retains the previous drawable and disposes only its private prepared graph', async () => {
  const f = placeFixture(); let disposed = 0;
  const pending = commitAuthoredPlaceBoundary(f.boundary, f.fallback, f.authored, () => {}, { id: 79, alive: true }, f.options, () => { disposed++; });
  f.boundary.userData.admissionEpoch = 2; f.resume(); assert.equal(await pending, false);
  assert.equal(f.marker.parent, f.fallback); assert.equal(f.fallback.parent, f.boundary);
  assert.equal(f.authored.root.parent, null); assert.equal(disposed, 1);
});

// ---- resident actors: the closed-list props are made once at load and cloned, never built in flight ----
const actorEntity = (id, type, extra = {}) => ({ id, type, alive: true, radius: 1.5, pos: { x: 0, z: 0 }, data: {}, ...extra });
const sharedParts = (root) => { const geos = new Set(), mats = new Set(); root.traverse(o => { if (o.isMesh) { geos.add(o.geometry); mats.add(o.material); } }); return { geos, mats }; };

test('the closed-list props are resident at load and a spawn clones them without any late build', () => {
  const cache = createReadyPackagedBodyCache({ residency: { retain: () => true, releaseOwner() {} } });
  const factory = createVisualFactory({ readyPackagedBodies: cache });
  const loaded = cache.diagnostics();
  assert.equal(loaded.residentActors, 1 + 1 + 2 + 8, 'charge, mass seed, two snare ends and eight bomb payloads');
  const a = factory.build(actorEntity(1, 'charge')), b = factory.build(actorEntity(2, 'charge', { radius: 2 }));
  const seedA = factory.build(actorEntity(3, 'massSeed')), snare = factory.build(actorEntity(4, 'masslineSnareAnchor', { data: { endpoint: 'B' } }));
  const bomb = factory.build(actorEntity(5, 'bomb', { data: { bombId: 'bomb_singularity', visualRadius: 1.2 } }));
  assert.notEqual(a, b);
  assert.equal(a.scale.x, 1.5); assert.equal(b.scale.x, 2); assert.equal(snare.scale.x, 1.5);
  assert.equal(seedA.userData.kind, 'massSeed'); assert.equal(bomb.userData.payloadId, 'bomb_singularity');
  const pa = sharedParts(a), pb = sharedParts(b);
  for (const g of pa.geos) assert.ok(pb.geos.has(g), 'clones share geometry');
  for (const m of pa.mats) assert.ok(pb.mats.has(m), 'clones share materials: no per-body material clone');
  const after = cache.diagnostics();
  assert.equal(after.actorLateBuilds, 0); assert.equal(after.actorClones, 5);
});

test('resident prop clones keep their own runtime state and animation', () => {
  const cache = createReadyPackagedBodyCache({ residency: { retain: () => true, releaseOwner() {} } });
  const factory = createVisualFactory({ readyPackagedBodies: cache });
  const one = factory.build(actorEntity(1, 'charge')), two = factory.build(actorEntity(2, 'charge'));
  one.userData.updateRuntimeState({ data: { armed: true } }, 1);
  two.userData.updateRuntimeState({ data: { armed: false } }, 1);
  assert.equal(one.userData.visualArmed, true); assert.equal(two.userData.visualArmed, false);
  assert.notEqual(one.getObjectByName('ImpulseChargeArmingStrip').material, two.getObjectByName('ImpulseChargeArmingStrip').material);
  const seed = factory.build(actorEntity(3, 'massSeed')), cold = factory.build(actorEntity(4, 'massSeed'));
  seed.userData.updateRuntimeState({ data: { massSeedState: { phase: 'active' } } }, 10);
  seed.userData.updateRuntimeState({ data: { massSeedState: { phase: 'active' } } }, 11);
  assert.equal(seed.userData.visualPhase, 'active'); assert.equal(cold.userData.visualPhase, 'travel');
  assert.ok(seed.getObjectByName('MassSeedFrameStrut_1').scale.x > cold.getObjectByName('MassSeedFrameStrut_1').scale.x);
  const bomb = factory.build(actorEntity(5, 'bomb', { data: { bombId: 'bomb_goo' } }));
  bomb.userData.updateRuntimeState({ data: { armed: true } }, 500);
  assert.equal(bomb.userData.visualArmed, true);
  const slug = factory.build(actorEntity(6, 'bomb', { data: { bombId: 'bomb_singularity' } }));
  slug.userData.updateRuntimeState({ data: {} }, 1000);
  assert.ok(Math.abs(slug.getObjectByName('NeutronSlugCore').rotation.y - 1.4) < 1e-9);
});

test('a prop shape the load did not make is counted as a late build, then resident', () => {
  const cache = createReadyPackagedBodyCache({ residency: { retain: () => true, releaseOwner() {} } });
  const factory = createVisualFactory({ readyPackagedBodies: cache });
  factory.build(actorEntity(1, 'bomb', { data: { bombId: 'bomb_unlisted_probe' } }));
  assert.equal(cache.diagnostics().actorLateBuilds, 1);
  factory.build(actorEntity(2, 'bomb', { data: { bombId: 'bomb_unlisted_probe' } }));
  assert.equal(cache.diagnostics().actorLateBuilds, 1);
  factory.clearReadyPackagedBodies('game-new');
  assert.equal(cache.diagnostics().residentActors, 12, 'a cache clear re-makes the load set');
});
