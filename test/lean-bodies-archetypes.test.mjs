// Lean bodies B1: the archetype registry. A fake visual factory stands in for vf.build so the
// classification, bank frames, LODs, static merge and fallbacks are pinned without a GPU.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  buildBodyArchetype, chainMatrix, inspectExemplar, mergedMatchesLeaves, mergeStaticParts, restoreExemplar,
  snapshotExemplar,
} from '../src/render/instanceLayer/bodyArchetypes.js';
import { syncHullHitFlash } from '../src/render/hullHitFlash.js';
import { hitFlashLevel } from '../src/render/vfx/bodyHitRead.js';
import {
  archetypeName, asteroidVariantSpecs, bodyHashId, copySpec, createLeanBodies, createReadTracker, idVisualTerm,
  ASTEROID_VARIANTS, BODIES_LEAN_DEFAULT, LEAN_BODIES_GROUP_NAME,
} from '../src/render/instanceLayer/leanBodies.js';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';

// Shared caches, like the real factory's: two builds of one key reuse geometry and materials.
const MAT_HULL = new THREE.MeshStandardMaterial({ color: 0x778899 });
const MAT_GLASS = new THREE.MeshStandardMaterial({ color: 0x223344 });
const MAT_PLUME = new THREE.MeshStandardMaterial({ color: 0xff8800, emissive: 0xff4400, emissiveIntensity: 1.5 });
const MAT_SMOKE = new THREE.MeshStandardMaterial({ color: 0x222222, transparent: true, opacity: 0.5 });
const GEO_BODY = new THREE.BoxGeometry(2, 1, 4);
const GEO_WING = new THREE.BoxGeometry(3, 0.2, 1);
const GEO_DOME = new THREE.SphereGeometry(0.5, 8, 6);
const GEO_PLUME = new THREE.ConeGeometry(0.3, 1.5, 6);
const GEO_GREEBLE = new THREE.BoxGeometry(0.2, 0.2, 0.2);
const GEO_PLATE = new THREE.PlaneGeometry(4, 4);
const MAT_FLASH = new THREE.MeshStandardMaterial({ color: 0xffffff });

function mesh(geometry, material, name, position = [0, 0, 0]) {
  const m = new THREE.Mesh(geometry, material);
  m.name = name;
  m.position.set(...position);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function buildShip(spec) {
  const outer = new THREE.Group();
  outer.name = 'Ship';
  const hull = new THREE.Group();
  hull.name = 'Hull';
  outer.add(hull);
  outer.userData.hull = hull;
  const body = mesh(GEO_BODY, MAT_HULL, 'Body');
  const wing = mesh(GEO_WING, MAT_HULL, 'Wing', [2, 0, 0.5]);
  wing.rotation.y = 0.3;
  const mirrored = mesh(GEO_WING, MAT_HULL, 'WingMirror', [-2, 0, 0.5]);
  mirrored.scale.set(-1, 1, 1);
  const dome = mesh(GEO_DOME, MAT_GLASS, 'Dome', [0, 0.6, 1]);
  const engine = new THREE.Group();
  engine.name = 'MOTION_engine';
  engine.position.set(0, 0, -2.2);
  const plume = mesh(GEO_PLUME, MAT_PLUME, 'Plume');
  engine.add(plume);
  const smoke = mesh(GEO_DOME, MAT_SMOKE, 'Smoke', [0, 1, 0]);
  smoke.visible = false;
  const greeble = mesh(GEO_GREEBLE, MAT_HULL, 'Greeble', [0.5, 0.6, -1]);
  hull.add(body, wing, mirrored, dome, engine, smoke, greeble);
  const plate = mesh(GEO_PLATE, MAT_GLASS, 'ContactPlate', [0, -1, 0]);
  plate.castShadow = false;
  outer.add(plate);
  outer.userData.damageParts = { smoke: [smoke] };
  outer.userData.driveParts = { plume };
  outer.userData.updateDriveState = (entity) => {
    engine.scale.setScalar(1 + (entity.speed || 0) / 100);
  };
  outer.userData.updateDamageState = (entity) => {
    const frac = entity.hull / entity.hullMax;
    smoke.visible = frac < 0.5;
    // A driver writing a SHARED cached material: probing must put it back exactly.
    MAT_PLUME.emissiveIntensity = 1.5 + (1 - frac);
  };
  let active = 'lod0';
  outer.userData.updateLod = (level) => {
    if (level === active) return;
    active = level;
    greeble.visible = level !== 'lod2';
  };
  outer.userData.hasContactShadow = true;
  outer.userData.contactShadowRadius = 22;
  if (spec.data && spec.data.renderHook) plume.onBeforeRender = () => {};
  return outer;
}

function buildRock(spec) {
  // Id-seeded: the detail position hashes the whole id, not just the keyed variant.
  const g = new THREE.Group();
  const body = mesh(GEO_BODY, MAT_HULL, 'Rock');
  const vein = mesh(GEO_GREEBLE, MAT_PLUME, 'Vein', [(bodyHashId(spec.id) % 97) / 97, 0, 0]);
  g.add(body, vein);
  return g;
}

function buildStableRock(spec) {
  // Like visualFactory.buildAsteroid: the body is the unit rock scaled by the radius.
  const g = new THREE.Group();
  const body = mesh(GEO_BODY, MAT_HULL, 'Rock');
  body.scale.setScalar(Number(spec && spec.radius) || 12);
  g.add(body);
  return g;
}

function fakeFactory(spec) {
  switch (spec.type) {
    case 'ship': return buildShip(spec);
    case 'asteroid': return spec.data && spec.data.stable ? buildStableRock(spec) : buildRock(spec);
    case 'pickup': throw new Error('bespoke builder needs the scene');
    case 'wreck': {
      const g = new THREE.Group();
      g.userData.requestAuthoredUpgrade = () => Promise.resolve(true);
      return g;
    }
    case 'mine': {
      const g = new THREE.Group();
      g.add(new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial()));
      return g;
    }
    default: return buildStableRock(spec);
  }
}

const shipSpec = (id = 'ship:a') => ({
  id, type: 'ship', radius: 12, team: 1, factionId: 'faction_x', hullMax: 200,
  data: { lootTableId: 'wasp_swarmer', defId: 'ship_wasp', silhouette: 'dart' },
});

function partsByName(parts, name) {
  return parts.filter((p) => String(p.label).endsWith(`:${name}`));
}

test('the lean bodies path is off by default', () => {
  assert.equal(BODIES_LEAN_DEFAULT, false);
});

test('static vs driven: probing marks only leaves a driver moves, shows or re-materials', () => {
  const result = buildBodyArchetype(fakeFactory, shipSpec(), { label: 'ship', merge: false });
  assert.equal(result.ok, true, result.reason);
  const lod0 = result.lods.find((l) => l.lod === 'lod0').parts;
  const driven = (name) => partsByName(lod0, name)[0].driven;
  assert.equal(driven('Plume'), true, 'scaled by the drive driver through its parent');
  assert.equal(driven('Smoke'), true, 'shown by the damage driver');
  assert.equal(driven('Body'), false);
  assert.equal(driven('Wing'), false);
  assert.equal(driven('Dome'), false);
  assert.equal(driven('ContactPlate'), false);
  const smoke = partsByName(lod0, 'Smoke')[0];
  assert.equal(smoke.visibleAtRest, false, 'hidden at rest, kept because a driver shows it');
  assert.ok(smoke.roles.includes('damage:smoke'));
  assert.ok(partsByName(lod0, 'Plume')[0].roles.includes('motion'));
  assert.ok(partsByName(lod0, 'Plume')[0].roles.includes('drive:plume'));
  assert.equal(result.contactShadowRadius, 22);
  assert.equal(result.root.parent, null, 'the exemplar never enters a scene');
});

test('a render hook keeps a leaf separate and driven', () => {
  const spec = shipSpec('ship:hook');
  spec.data.renderHook = true;
  const result = buildBodyArchetype(fakeFactory, spec, { merge: false });
  const plume = partsByName(result.lods[0].parts, 'Plume')[0];
  assert.equal(plume.driven, true);
  assert.ok(plume.roles.includes('renderHook'));
});

test('probing restores shared materials and node state bit for bit', () => {
  const before = MAT_PLUME.emissiveIntensity;
  const root = buildShip(shipSpec());
  const smoke = root.getObjectByName('Smoke');
  const engine = root.getObjectByName('MOTION_engine');
  const result = inspectExemplar(root, shipSpec(), {});
  assert.equal(result.ok, true);
  assert.equal(MAT_PLUME.emissiveIntensity, before);
  assert.equal(smoke.visible, false);
  assert.deepEqual(engine.scale.toArray(), [1, 1, 1]);
});

test('bank frame: leaves under userData.hull bank, the rest pass banks:false', () => {
  const result = buildBodyArchetype(fakeFactory, shipSpec(), { merge: false });
  const lod0 = result.lods[0].parts;
  for (const name of ['Body', 'Wing', 'Dome', 'Plume', 'Smoke']) assert.equal(partsByName(lod0, name)[0].banks, true, name);
  const plate = partsByName(lod0, 'ContactPlate')[0];
  assert.equal(plate.banks, false);
  assert.deepEqual(plate.localMatrix.elements, new THREE.Matrix4().makeTranslation(0, -1, 0).elements);
  // Plume local is relative to the hull: engine translation, then plume identity.
  const plume = partsByName(lod0, 'Plume')[0];
  assert.deepEqual(plume.localMatrix.elements, new THREE.Matrix4().makeTranslation(0, 0, -2.2).elements);
  assert.equal(result.hullRest, null, 'identity hull rest is not stored');

  const lean = createLeanBodies({ build: fakeFactory, twinCheck: false });
  lean.registerSpec(shipSpec());
  const key = lean.keyOf(shipSpec());
  const arch = lean.layer.archetypes.get(archetypeName(key, 'lod0'));
  const plateIndex = lean.archetypes.get(key).parts.get('lod0').findIndex((p) => String(p.label).endsWith(':ContactPlate'));
  assert.equal(arch.parts[plateIndex].banks, false, 'the layer received banks:false, not its default');
  lean.dispose();
});

test('per-LOD archetypes: an identical LOD aliases, a different one registers its own', () => {
  const lean = createLeanBodies({ build: fakeFactory });
  assert.equal(lean.registerSpec(shipSpec()), true);
  const key = lean.keyOf(shipSpec());
  const record = lean.archetypes.get(key);
  assert.equal(record.lods.get('lod0'), archetypeName(key, 'lod0'));
  assert.equal(record.lods.get('lod1'), archetypeName(key, 'lod0'), 'lod1 draws the same parts as lod0');
  assert.equal(record.lods.get('lod2'), archetypeName(key, 'lod2'));
  assert.ok(lean.layer.archetypes.has(archetypeName(key, 'lod2')));
  assert.ok(!lean.layer.archetypes.has(archetypeName(key, 'lod1')));
  const lod2 = record.parts.get('lod2');
  assert.equal(lod2.some((p) => (p.nodePaths || [p.nodePath]).some(Boolean) && String(p.label).endsWith(':Greeble')), false);
  const lod0 = record.parts.get('lod0');
  assert.ok(lod0.some((p) => p.roles.includes('lodDecal')), 'the greeble shown only at lod0/1 is an LOD decal');
  assert.equal(lean.archetypeFor(key, 'lod1'), archetypeName(key, 'lod0'));
  assert.equal(lean.archetypeFor('unknown', 'lod0'), null);
  lean.dispose();
});

test('static parts sharing a material merge with every vertex where the separate leaves put it', () => {
  const root = buildShip(shipSpec());
  const result = inspectExemplar(root, shipSpec(), {});
  const lod0 = result.lods[0].parts;
  const merged = lod0.filter((p) => p.merged && p.material === MAT_HULL);
  assert.equal(merged.length, 1, 'one hull-material draw');
  const part = merged[0];
  assert.equal(part.banks, true);
  assert.equal(part.localMatrix, null);
  assert.equal(part.castShadow, true);
  assert.equal(part.receiveShadow, true);
  assert.equal(part.ownsGeometry, true);
  // Body + Wing + Greeble merge; the mirrored wing cannot (winding would flip).
  assert.equal(part.mergedFrom, 3);
  assert.equal(lod0.filter((p) => String(p.label).endsWith(':WingMirror')).length, 1);
  const hull = root.userData.hull;
  const expected = [];
  for (const name of ['Body', 'Wing', 'Greeble']) {
    const leaf = root.getObjectByName(name);
    const m = chainMatrix(hull, leaf);
    const pos = leaf.geometry.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) expected.push(v.fromBufferAttribute(pos, i).applyMatrix4(m).toArray());
  }
  const got = [];
  const mpos = part.geometry.attributes.position;
  const w = new THREE.Vector3();
  for (let i = 0; i < mpos.count; i++) got.push(w.fromBufferAttribute(mpos, i).toArray());
  assert.equal(got.length, expected.length);
  for (let i = 0; i < got.length; i++) {
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(got[i][k] - expected[i][k]) < 1e-5, `vertex ${i}`);
  }
  // Driven parts never merge.
  assert.equal(lod0.filter((p) => p.driven && p.merged).length, 0);
});

test('mergeStaticParts keeps different shadow flags and frames apart', () => {
  const a = { geometry: GEO_GREEBLE, material: MAT_HULL, localMatrix: null, banks: true, castShadow: true, receiveShadow: true, roles: [], driven: false, visibleAtRest: true, renderOrder: 0 };
  const b = { ...a, castShadow: false };
  const c = { ...a, banks: false };
  const d = { ...a, localMatrix: new THREE.Matrix4().makeTranslation(1, 0, 0) };
  const { parts, mergedGroups } = mergeStaticParts([a, b, c, d]);
  assert.equal(mergedGroups, 1);
  assert.equal(parts.length, 3);
  for (const p of parts) if (p.ownsGeometry) p.geometry.dispose();
});

test('a hit-flash probe records a role and keeps the leaf static', () => {
  const swapped = new Map();
  const hitFlash = (id, root, now, reduced, level) => {
    const body = root.getObjectByName('Body');
    if (level > 0) { if (!swapped.has(body)) swapped.set(body, body.material); body.material = MAT_FLASH; }
    else if (swapped.has(body)) { body.material = swapped.get(body); swapped.delete(body); }
  };
  const result = buildBodyArchetype(fakeFactory, shipSpec(), { merge: false, hitFlash });
  const body = partsByName(result.lods[0].parts, 'Body')[0];
  assert.ok(body.roles.includes('hitFlash'));
  assert.equal(body.driven, false);
  assert.equal(body.material, MAT_HULL);
});

test('failed registrations land in fallbackKeys with a reason; nothing is undrawn', () => {
  const lean = createLeanBodies({ build: fakeFactory });
  const rock = { id: 'rock:1', type: 'asteroid', radius: 12, data: { typeId: 'ast_common_rock' } };
  const pickup = { id: 'pickup:1', type: 'pickup', data: { kind: 'commodity' } };
  const wreck = { id: 'wreck:1', type: 'wreck', data: { wreckClass: 'battlefield' } };
  const mine = { id: 'mine:1', type: 'mine', data: { kind: 'mine' } };
  const station = { id: 'station:1', type: 'station', data: {} };
  for (const spec of [rock, pickup, wreck, mine, station]) assert.equal(lean.registerSpec(spec), false, spec.type);
  const reason = (spec) => lean.fallbackKeys.get(lean.keyOf(spec));
  assert.equal(reason(rock), 'id-or-radius-seeded');
  assert.match(reason(pickup), /^build-threw:/);
  assert.equal(reason(wreck), 'authored-pending');
  assert.match(reason(mine), /points-leaf/);
  assert.match(reason(station), /^not-a-crowd-type/);
  assert.equal(lean.archetypes.size, 0);
  lean.dispose();
});

test('registry: one registration per key, freeze once, meshes in the lean group, exemplars never in scene', () => {
  const built = [];
  const lean = createLeanBodies({ build: (spec) => { const r = fakeFactory(spec); built.push(r); return r; } });
  const stable = { id: 'rock:s', type: 'asteroid', radius: 10, data: { typeId: 'ast_ice', stable: true } };
  assert.equal(lean.registerSpec(shipSpec('ship:a')), true);
  const before = lean.layer.archetypes.size;
  assert.equal(lean.registerSpec(shipSpec('ship:b')), true, 'same key, different id');
  assert.equal(lean.layer.archetypes.size, before, 'second registration is a no-op');
  assert.equal(lean.registerSpec(stable), true);
  lean.freeze();
  lean.freeze();
  // Registration after freeze is the sector-load append path (it used to throw): the new mesh joins the
  // lean group, counted as a late build because no load window was open.
  const groupBefore = lean.group.children.length;
  assert.equal(lean.registerSpec({ id: 'late', type: 'asteroid', radius: 10, data: { typeId: 'ast_ice', stable: true, extra: 1 } }), true);
  assert.ok(lean.group.children.length >= groupBefore);
  assert.equal(lean.stats.lateBuild, 1);
  assert.equal(lean.group.name, LEAN_BODIES_GROUP_NAME);
  assert.equal(lean.group.children.length, lean.layer.drawKeyCount());
  for (const mesh of lean.group.children) {
    assert.equal(mesh.isInstancedMesh, true);
    assert.equal(mesh.count, 0, 'no members until the feed lands');
    assert.equal(mesh.visible, false);
  }
  for (const root of built) assert.equal(root.parent, null);
  const scene = new THREE.Scene();
  lean.attach(scene);
  assert.equal(lean.group.parent, scene);
  lean.dispose();
  assert.equal(lean.group.parent, null);
});

test('an injected proveDrawable runs once per key mesh at freeze', () => {
  const proved = [];
  const lean = createLeanBodies({
    build: fakeFactory,
    proveDrawable: (mesh) => { proved.push(mesh); return { proven: true }; },
  });
  lean.registerSpec(shipSpec());
  lean.freeze();
  assert.equal(proved.length, lean.layer.drawKeyCount());
  assert.equal(lean.stats.proven, proved.length);
  lean.dispose();
});

test('rock variants: one spec per displacement variant, each its own id term', () => {
  const variants = asteroidVariantSpecs([{ id: 'base:ast_ice', type: 'asteroid', data: { typeId: 'ast_ice' } }]);
  assert.equal(variants.length, ASTEROID_VARIANTS);
  assert.equal(new Set(variants.map((v) => idVisualTerm(v))).size, ASTEROID_VARIANTS);
  assert.match(idVisualTerm(variants[0]), /^v=\d$/);
});

test('a factory static batch expands into one part per instance; a driven batch falls back', () => {
  const build = (spec) => {
    const g = new THREE.Group();
    const batch = new THREE.InstancedMesh(GEO_GREEBLE, MAT_HULL, 3);
    batch.name = 'Rivets';
    for (let i = 0; i < 3; i++) batch.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i, 0, 0));
    g.add(batch);
    if (spec.data && spec.data.rig) {
      g.userData.updateRuntimeState = (entity, t) => {
        batch.setMatrixAt(0, new THREE.Matrix4().makeTranslation(t, 0, 0));
        batch.instanceMatrix.needsUpdate = true;
      };
    }
    return g;
  };
  const still = buildBodyArchetype(build, { id: 'b:1', type: 'pickup', data: {} }, { merge: false });
  assert.equal(still.ok, true, still.reason);
  const parts = still.lods[0].parts;
  assert.equal(parts.length, 3);
  assert.deepEqual(parts.map((p) => p.localMatrix.elements[12]), [0, 1, 2]);
  assert.ok(parts.every((p) => p.roles.includes('staticBatch') && p.banks === false));
  const rig = buildBodyArchetype(build, { id: 'b:2', type: 'pickup', data: { rig: true } }, {});
  assert.equal(rig.ok, false);
  assert.match(rig.reason, /driven-instanced-leaf:Rivets/);
});

test('materials with a shader hook, transparency or cutout never merge; lights and odd layers fall back', () => {
  const hooked = new THREE.MeshStandardMaterial();
  hooked.onBeforeCompile = () => {};
  const base = { geometry: GEO_GREEBLE, localMatrix: null, banks: true, castShadow: true, receiveShadow: true, roles: [], driven: false, visibleAtRest: true, renderOrder: 0 };
  for (const material of [hooked, new THREE.MeshStandardMaterial({ transparent: true }), new THREE.MeshStandardMaterial({ alphaTest: 0.5 })]) {
    const { mergedGroups, parts } = mergeStaticParts([{ ...base, material }, { ...base, material, localMatrix: new THREE.Matrix4().makeTranslation(1, 0, 0) }]);
    assert.equal(mergedGroups, 0);
    assert.equal(parts.length, 2);
  }
  const lit = buildBodyArchetype(() => { const g = new THREE.Group(); g.add(mesh(GEO_BODY, MAT_HULL, 'B'), new THREE.PointLight()); return g; }, { id: 'l', type: 'pickup' }, {});
  assert.match(lit.reason, /^light-in-body/);
  const layered = buildBodyArchetype(() => { const g = new THREE.Group(); const m = mesh(GEO_BODY, MAT_HULL, 'Glow'); m.layers.set(2); g.add(m); return g; }, { id: 'y', type: 'pickup' }, {});
  assert.match(layered.reason, /layers:Glow/);
});

test('wreck keys name their packaged body when the resolver is given, else their own id', () => {
  const w1 = { id: 'w:1', type: 'wreck', data: { wreckClass: 'battlefield' } };
  const w2 = { id: 'w:2', type: 'wreck', data: { wreckClass: 'battlefield' } };
  const bare = createLeanBodies({ build: fakeFactory });
  bare.registerSpec(w1);
  bare.registerSpec(w2);
  assert.notEqual(bare.keyOf(w1), bare.keyOf(w2), 'no resolver: never shared by accident');
  assert.equal(bare.fallbackKeys.size, 2);
  bare.dispose();
  const wreckFile = (e) => `places/${bodyHashId(e.id) % 2}.glb`;
  assert.match(idVisualTerm(w1, { wreckFile }), /^file=places\/\d\.glb$/);
  const lean = createLeanBodies({ build: fakeFactory, wreckFile });
  lean.registerSpec(w1);
  assert.match(lean.keyOf(w1), /\|file=places\/\d\.glb\|/);
  lean.dispose();
});

// ---------------------------------------------------------------------------------------------
// Review fixes: the hull channel, driver faults, read-recorded keys, slicing, lifecycle.

const MICRO_OPTIONS = {
  motionReduce: false, playerMiningActive: false, playerId: null, playerTargetId: null,
  entities: new Map(), tetherActive: false, tetherTargetId: null, tetherLoad: 0, tetherPhase: '',
  flashReduce: false, arenaId: null,
};

function buildTwoBoxHull() {
  const root = new THREE.Group();
  const hull = new THREE.Group();
  hull.name = 'Hull';
  root.add(hull);
  root.userData.hull = hull;
  hull.add(mesh(GEO_BODY, MAT_HULL, 'BoxA'), mesh(GEO_GREEBLE, MAT_HULL, 'BoxB', [2, 0, 0]));
  return root;
}

test('hull motion is its own channel: real craft micro-motion keeps hull leaves static and mergeable', () => {
  const tracker = createShipMicroMotionTracker();
  const motion = (entity, root, t, dt) => tracker.updateCraftMicroMotion(entity, root, t, dt, MICRO_OPTIONS);
  const spec = { id: 'hull:probe', type: 'ship', hullMax: 100, shieldMax: 40, data: {} };
  const result = buildBodyArchetype(buildTwoBoxHull, spec, { motion });
  assert.equal(result.ok, true, result.reason);
  const parts = result.lods[0].parts;
  assert.equal(parts.length, 1, 'both boxes merge into one hull-material draw');
  assert.equal(parts[0].merged, true);
  assert.equal(parts[0].mergedFrom, 2);
  assert.equal(parts[0].driven, false);
  assert.equal(parts[0].banks, true);
  // Micro-motion writes the hull's position (breath heave) and rotation (bank, pitch): the per-member
  // hull matrix must carry translation as well as rotation.
  assert.equal(result.hullMotion.translates, true);
  assert.equal(result.hullMotion.rotates, true);
  // And the probe put the hull back where the build left it.
  const hull = result.root.userData.hull;
  assert.deepEqual(hull.position.toArray(), [0, 0, 0]);
  assert.ok(hull.quaternion.equals(new THREE.Quaternion()), 'hull rotation restored');
  assert.ok(hull.scale.equals(new THREE.Vector3(1, 1, 1)), 'hull scale restored');
  tracker.releaseEntityMesh(spec.id);
});

test('a hull hidden by a driver still makes its leaves driven (the hull matrix carries no visibility)', () => {
  const build = () => {
    const root = buildTwoBoxHull();
    root.userData.updateDamageState = (entity) => { root.userData.hull.visible = entity.hull / entity.hullMax > 0.2; };
    return root;
  };
  const result = buildBodyArchetype(build, { id: 'hull:hide', type: 'ship', data: {} }, { merge: false });
  assert.equal(result.ok, true, result.reason);
  assert.ok(result.lods[0].parts.every((p) => p.driven), 'hidden with the hull');
});

test('a driver that throws sends the body to the per-entity path with the driver named', () => {
  const throwing = (field) => () => {
    const root = buildTwoBoxHull();
    root.userData[field] = () => { throw new Error('boom'); };
    return root;
  };
  for (const field of ['updateDamageState', 'updateDriveState', 'updateRuntimeState', 'updateAuthoredMotion', 'updateLod']) {
    const result = buildBodyArchetype(throwing(field), { id: `fault:${field}`, type: 'ship', data: {} }, {});
    assert.equal(result.ok, false, field);
    assert.equal(result.reason, `probe-fault:${field}`);
  }
  const motion = buildBodyArchetype(buildTwoBoxHull, { id: 'fault:motion', type: 'ship', data: {} }, {
    motion: () => { throw new Error('tracker'); },
  });
  assert.equal(motion.reason, 'probe-fault:motion');
  const flash = buildBodyArchetype(buildTwoBoxHull, { id: 'fault:flash', type: 'ship', data: {} }, {
    hitFlash: () => { throw new Error('flash'); },
  });
  assert.equal(flash.reason, 'probe-fault:hitFlash');
  const lean = createLeanBodies({ build: throwing('updateDamageState') });
  const spec = { id: 'fault:reg', type: 'ship', data: {} };
  assert.equal(lean.registerSpec(spec), false);
  assert.equal(lean.fallbackKeys.get(lean.keyOf(spec)), 'probe-fault:updateDamageState');
  lean.dispose();
});

test('authored motion is probed with the renderer state, as the per-entity frame passes it', () => {
  const state = { run: { arenaId: 'arena:x' } };
  let seen = 'unset';
  const build = () => {
    const root = buildTwoBoxHull();
    root.userData.updateAuthoredMotion = (entity, t, a11y, s) => { seen = s; };
    return root;
  };
  const result = buildBodyArchetype(build, { id: 'auth', type: 'ship', data: {} }, { state: () => state });
  assert.equal(result.ok, true, result.reason);
  assert.equal(seen, state);
});

// A factory that reads the inputs the real one reads: the key must split on each of them.
function readingFactory(spec) {
  const g = new THREE.Group();
  const data = spec.data || {};
  let material = MAT_HULL;
  if (spec.isPlayer === true) material = MAT_GLASS;
  if (data.appearance && data.appearance.hull === 'red') material = MAT_PLUME;
  if (spec.type === 'drone' && data.vesper === true) material = MAT_GLASS;
  if (spec.type === 'pickup' && data.volatileClass) material = MAT_PLUME;
  if (spec.type === 'mine' && spec.team === 1) material = MAT_GLASS;
  const body = mesh(GEO_BODY, material, 'Body');
  body.scale.setScalar(Number(spec.radius) || 1);
  g.add(body);
  return g;
}

test('visual keys split on every input the build reads and on nothing it does not', () => {
  const lean = createLeanBodies({ build: readingFactory });
  const pairs = [
    [{ id: 'a1', type: 'ship', radius: 10, data: { defId: 'x' } }, { id: 'a2', type: 'ship', radius: 10, data: { defId: 'x', appearance: { hull: 'red' } } }],
    [{ id: 'p1', type: 'ship', radius: 10, data: { defId: 'x' } }, { id: 'p2', type: 'ship', radius: 10, isPlayer: true, data: { defId: 'x' } }],
    [{ id: 'd1', type: 'drone', radius: 4, data: {} }, { id: 'd2', type: 'drone', radius: 4, data: { vesper: true } }],
    [{ id: 'k1', type: 'pickup', radius: 2, data: {} }, { id: 'k2', type: 'pickup', radius: 2, data: { volatileClass: 'unstable' } }],
    [{ id: 'm1', type: 'mine', radius: 3, team: 0, data: {} }, { id: 'm2', type: 'mine', radius: 3, team: 1, data: {} }],
    [{ id: 'r1', type: 'ship', radius: 10, data: {} }, { id: 'r2', type: 'ship', radius: 12, data: {} }],
  ];
  for (const [a, b] of pairs) {
    assert.equal(lean.registerSpec(a), true, a.id);
    assert.equal(lean.keyOf(b), null, `${b.id} must not match ${a.id}'s archetype before it registers`);
    assert.equal(lean.registerSpec(b), true, b.id);
    assert.notEqual(lean.keyOf(a), lean.keyOf(b), `${a.id} vs ${b.id}`);
  }
  // A field the build never reads (AI state, mission tags) does not split a key: a live body that
  // carries them files under the exemplar's archetype.
  const live = { id: 'live:9', type: 'ship', radius: 10, data: { defId: 'x', ai: { state: 'hunt' }, missionTag: 'm' }, vel: { x: 4, y: 0, z: 0 } };
  assert.equal(lean.keyOf(live), lean.keyOf(pairs[0][0]));
  assert.ok(lean.archetypes.has(lean.keyOf(live)));
  lean.dispose();
});

test('the read recorder names nested reads, in-tests and key listings, and refuses opaque inputs', () => {
  const spec = { id: 's', type: 'ship', data: { appearance: { hull: 'red', wear: 0.3 }, list: [1, 2], cache: new Map() } };
  const tracker = createReadTracker(spec);
  const e = tracker.entity;
  void e.id; // ignored: the twin build proves id independence
  void e.data.appearance.hull;
  void ('vesper' in e.data);
  void Object.keys(e.data.appearance);
  void e.data.list.map((v) => v * 2);
  tracker.stop();
  void e.data.appearance.wear; // after stop: not an input
  const { entries, unkeyable } = tracker.result();
  const names = entries.map((x) => `${x.name}=${x.text}`);
  assert.equal(unkeyable, null);
  assert.ok(names.includes('data.appearance.hull=s"red"'));
  assert.ok(names.includes('?data.vesper=b0'));
  assert.ok(names.includes('#data.appearance=["hull","wear"]'));
  assert.ok(names.includes('data.list.0=d1') && names.includes('data.list.1=d2'));
  assert.ok(!names.some((n) => n.startsWith('id=')));
  assert.ok(!names.some((n) => n.startsWith('data.appearance.wear')));
  const opaque = createReadTracker(spec);
  void opaque.entity.data.cache;
  assert.equal(opaque.result().unkeyable, 'data.cache');
  const lean = createLeanBodies({ build: (s) => { void s.data.cache; return readingFactory(s); } });
  assert.equal(lean.registerSpec(spec), false);
  assert.match([...lean.fallbackKeys.values()][0], /^unkeyed-input:data\.cache$/);
  lean.dispose();
});

test('a rock whose build is not a uniform scale of its radius falls back', () => {
  const nonlinear = (spec) => {
    const g = new THREE.Group();
    const body = mesh(GEO_BODY, MAT_HULL, 'Rock');
    body.scale.setScalar(Number(spec.radius) || 12);
    const crown = mesh(GEO_GREEBLE, MAT_GLASS, 'Crown', [0, 5, 0]); // fixed offset: does not scale
    g.add(body, crown);
    return g;
  };
  const lean = createLeanBodies({ build: nonlinear });
  const rock = { id: 'rock:n', type: 'asteroid', radius: 10, data: { typeId: 'ast_x' } };
  assert.equal(lean.registerSpec(rock), false);
  assert.equal(lean.fallbackKeys.get(lean.keyOf(rock)), 'id-or-radius-seeded');
  lean.dispose();
  const linear = createLeanBodies({ build: fakeFactory });
  const stable = { id: 'rock:l', type: 'asteroid', radius: 10, data: { typeId: 'ast_y', stable: true } };
  assert.equal(linear.registerSpec(stable), true);
  const record = linear.archetypes.get(linear.keyOf(stable));
  assert.equal(record.scalesWithRadius, true);
  assert.equal(record.referenceRadius, 10);
  // Another radius of the same variant files under the same archetype (drawn scaled).
  const bigger = { ...stable, id: stable.id, radius: 31 };
  assert.equal(linear.keyOf(bigger), linear.keyOf(stable));
  linear.dispose();
});

test('the walk yields inside one body, only with shared materials at rest, and measures its slices', async () => {
  const restIntensity = MAT_PLUME.emissiveIntensity;
  let yields = 0;
  const lean = createLeanBodies({ build: fakeFactory });
  const done = await lean.registerSpecs([shipSpec('ship:slice')], {
    sliceMs: 0,
    yieldToMain: async () => {
      yields++;
      assert.equal(MAT_PLUME.emissiveIntensity, restIntensity, 'no yield while a probe write is live');
    },
  });
  assert.equal(done, true);
  assert.ok(yields > 20, `one ship yields between probe rows, LODs and the twin (got ${yields})`);
  assert.equal(lean.archetypes.size, 1);
  assert.ok(lean.stats.maxStepMs > 0 && lean.stats.maxSpecMs >= lean.stats.maxStepMs);
  lean.dispose();
});

test('an abandoned walk restores and tears down the body in flight', async () => {
  const restIntensity = MAT_PLUME.emissiveIntensity;
  const disposed = [];
  const built = [];
  let steps = 0;
  const lean = createLeanBodies({
    build: (spec) => { const r = fakeFactory(spec); built.push(r); return r; },
    disposeExemplar: (root) => disposed.push(root),
  });
  const done = await lean.registerSpecs([shipSpec('ship:abandon')], {
    sliceMs: 0,
    yieldToMain: async () => {},
    shouldContinue: () => ++steps < 5,
  });
  assert.equal(done, false);
  assert.equal(lean.archetypes.size, 0);
  assert.equal(MAT_PLUME.emissiveIntensity, restIntensity);
  assert.deepEqual(disposed, built, 'the in-flight exemplar is torn down');
  lean.dispose();
});

test('lifecycle: twins and fallbacks are torn down at once, registered exemplars and layer resources at dispose', () => {
  const disposed = [];
  const built = [];
  const lean = createLeanBodies({
    build: (spec) => { const r = fakeFactory(spec); built.push(r); return r; },
    disposeExemplar: (root) => disposed.push(root),
  });
  assert.equal(lean.registerSpec(shipSpec('ship:life')), true);
  assert.equal(built.length, 2, 'exemplar + twin');
  assert.deepEqual(disposed, [built[1]], 'the twin goes as soon as the body is decided');
  assert.equal(lean.registerSpec({ id: 'rock:life', type: 'asteroid', radius: 12, data: { typeId: 'ast_z' } }), false);
  assert.ok(disposed.includes(built[2]) && disposed.includes(built[3]), 'a fallback body keeps nothing');
  lean.freeze();
  const meshes = lean.group.children.slice();
  const materialsDisposed = new Set();
  for (const m of meshes) m.material.addEventListener('dispose', () => materialsDisposed.add(m.material));
  const geometriesDisposed = new Set();
  for (const m of meshes) m.geometry.addEventListener('dispose', (event) => geometriesDisposed.add(event.target));
  lean.dispose();
  assert.ok(disposed.includes(built[0]), 'the registered exemplar is held until dispose');
  assert.equal(geometriesDisposed.size, meshes.length, 'every per-key wrapper geometry is freed');
  for (const m of meshes) {
    assert.deepEqual(Object.keys(m.geometry.attributes), ['aInstParams', 'aInstParams2'], 'shared attributes are stripped before dispose; the layer-owned per-instance pair stays to be freed');
  }
  assert.equal(materialsDisposed.size, new Set(meshes.map((m) => m.material)).size, 'every cloned material is freed');
  for (const m of meshes) assert.notEqual(m.material, MAT_HULL, 'only clones are disposed, never the shared source');
  assert.ok(GEO_BODY.attributes.position, 'the shared source geometry keeps its attributes');
});

test('the twin gets the same decoration as the exemplar, so a decorated body still registers', () => {
  const decorate = (root, spec) => {
    if (spec.type !== 'ship') return;
    const plate = mesh(GEO_PLATE, MAT_GLASS, 'ShadowPlate', [0, -2, 0]);
    plate.castShadow = false;
    root.add(plate);
    root.userData.hasContactShadow = true;
    root.userData.contactShadowRadius = Number(spec.radius) || 0;
  };
  const lean = createLeanBodies({ build: fakeFactory, decorate });
  assert.equal(lean.registerSpec(shipSpec('ship:decor')), true, [...lean.fallbackKeys.values()].join());
  const record = lean.archetypes.get(lean.keyOf(shipSpec('ship:decor')));
  assert.ok(record.parts.get('lod0').some((p) => String(p.label).endsWith(':ShadowPlate') || p.merged));
  assert.equal(record.contactShadowRadius, 12);
  lean.dispose();
});

test('an unexpected throw inside one body fails that body and the walk goes on', async () => {
  const lean = createLeanBodies({
    build: (spec) => {
      if (spec.data && spec.data.broken) {
        const g = new THREE.Group();
        g.traverse = () => { throw new Error('bad tree'); };
        return g;
      }
      return fakeFactory(spec);
    },
  });
  const broken = { id: 'b:1', type: 'pickup', data: { broken: true } };
  const done = await lean.registerSpecs([broken, shipSpec('ship:after')], {});
  assert.equal(done, true);
  assert.match(lean.fallbackKeys.get(lean.keyOf(broken)), /^inspect-threw:bad tree/);
  assert.equal(lean.archetypes.size, 1, 'the next body still registers');
  lean.dispose();
});

// ---------------------------------------------------------------------------------------------
// Fixer pass: the build's own writes, driver-added overlays, sort order, restore order, receivers.

test('a field the build writes is its own bookkeeping: never keyed, never written onto the spec', () => {
  // Like visualFactory.wrapShipWithAuthoredParts -> setPresentationAdmission: write, then read back.
  const writingFactory = (spec) => {
    spec.presentationAdmission = 'pending';
    void spec.presentationAdmission;
    spec.data.viewCache = { built: true };
    void spec.data.viewCache.built;
    void Object.keys(spec.data);
    return readingFactory(spec);
  };
  const tracker = createReadTracker(copySpec({ id: 'w', type: 'pickup', radius: 2, data: { kind: 'ore' } }));
  writingFactory(tracker.entity);
  tracker.stop();
  const { entries, unkeyable } = tracker.result();
  const names = entries.map((x) => `${x.name}=${x.text}`);
  assert.equal(unkeyable, null);
  assert.ok(!names.some((n) => /presentationAdmission|viewCache/.test(n.split('=')[0])), names.join(' '));
  assert.ok(names.includes('#data=["kind"]'), 'the listing drops the field the build added');
  assert.deepEqual(tracker.writtenPaths(), ['data.viewCache', 'presentationAdmission']);

  const lean = createLeanBodies({ build: writingFactory });
  const spec = { id: 'pk:1', type: 'pickup', radius: 2, data: { kind: 'ore' } };
  assert.equal(lean.registerSpec(spec), true, [...lean.fallbackKeys.values()].join());
  assert.equal('presentationAdmission' in spec, false, 'the spec is never written');
  assert.equal('viewCache' in spec.data, false);
  const key = lean.keyOf(spec);
  assert.ok(key && !/presentationAdmission|viewCache/.test(key), key);
  // A live body the per-entity mount already wrote to, and one it has not, both file under it.
  const mounted = { id: 'pk:live', type: 'pickup', radius: 2, presentationAdmission: 'ready', data: { kind: 'ore', viewCache: { built: false } } };
  const fresh = { id: 'pk:live2', type: 'pickup', radius: 2, data: { kind: 'ore' } };
  assert.equal(lean.keyOf(mounted), key);
  assert.equal(lean.keyOf(fresh), key);
  // A genuine input still splits.
  assert.notEqual(lean.keyOf({ id: 'pk:x', type: 'pickup', radius: 3, data: { kind: 'ore' } }), key);
  lean.dispose();
});

test('an opaque value the build writes and reads back does not make the body unkeyable', () => {
  const lean = createLeanBodies({
    build: (spec) => { spec.view = new Map(); void spec.view; return readingFactory(spec); },
  });
  const spec = { id: 'op:1', type: 'pickup', radius: 2, data: {} };
  assert.equal(lean.registerSpec(spec), true, [...lean.fallbackKeys.values()].join());
  assert.equal(spec.view, undefined);
  lean.dispose();
});

test('a subtree a driver mounts is a per-entity overlay: recorded, freed, and the body still registers', () => {
  const overlayDisposed = [];
  // Like the asteroid tracker's fracture-vein rig: mounted on the root once the rock is worked,
  // id-seeded geometry and its own materials, a new rig each time the old one is gone.
  const veinMotion = (entity, root) => {
    if (!(entity.hull / entity.hullMax < 0.8)) return;
    if (root.children.some((c) => c.name === 'sf-fracture-veins')) return;
    const rig = new THREE.Group();
    rig.name = 'sf-fracture-veins';
    rig.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, bodyHashId(entity.id) % 7 + 1), new THREE.MeshBasicMaterial({ transparent: true })));
    root.add(rig);
  };
  const lean = createLeanBodies({
    build: fakeFactory,
    motion: veinMotion,
    disposeOverlay: (node) => overlayDisposed.push(node),
  });
  const rock = { id: 'rock:veins', type: 'asteroid', radius: 10, hullMax: 100, data: { typeId: 'ast_v', stable: true } };
  assert.equal(lean.registerSpec(rock), true, [...lean.fallbackKeys.values()].join());
  const record = lean.archetypes.get(lean.keyOf(rock));
  assert.equal(record.overlays.length, 1);
  assert.deepEqual(record.overlays[0].parentPath, []);
  assert.equal(record.overlays[0].name, 'sf-fracture-veins');
  assert.equal(record.overlays[0].drawLeaves, 1);
  assert.ok(record.parts.get('lod0').every((p) => !String(p.label).includes('fracture')), 'the overlay is never a part');
  assert.ok(overlayDisposed.length >= 2, 'every mounted rig is freed (primary and twin)');
  assert.ok(overlayDisposed.every((n) => n.parent === null), 'and detached');
  assert.equal(lean.stats.withOverlays, 1);
  lean.dispose();
});

test('the real asteroid tracker: a worked rock mounts veins as an overlay and the rock still registers', async () => {
  const { createAsteroidMotionTracker } = await import('../src/render/asteroidMotionPresentation.js');
  const tracker = createAsteroidMotionTracker();
  const a11y = { reducedMotion: false, reducedFlash: false };
  const freed = [];
  const lean = createLeanBodies({
    build: fakeFactory,
    motion: (entity, root, t, dt) => tracker.updateAsteroidMotion(entity, root, t, dt, a11y),
    releaseProbe: (id, root) => { tracker.releaseEntityMesh(id); if (root) tracker.releaseMesh(root); },
    disposeOverlay: (node) => freed.push(node),
  });
  const rock = { id: 'rock:real', type: 'asteroid', radius: 14, hullMax: 400, data: { typeId: 'ast_r', stable: true } };
  assert.equal(lean.registerSpec(rock), true, [...lean.fallbackKeys.values()].join());
  const record = lean.archetypes.get(lean.keyOf(rock));
  assert.ok(record.overlays.some((o) => o.name === 'sf-fracture-veins'), JSON.stringify(record.overlays));
  assert.ok(freed.length > 0 && freed.every((n) => n.name === 'sf-fracture-veins' && n.parent === null));
  lean.dispose();
});

test('renderOrder reaches the layer: a sorted leaf keeps its order and never shares a key with an unsorted one', () => {
  const build = () => {
    const g = new THREE.Group();
    const a = mesh(GEO_PLUME, MAT_SMOKE, 'Sheath');
    a.renderOrder = 20;
    const b = mesh(GEO_PLUME, MAT_SMOKE, 'Plain', [0, 0, 1]);
    g.add(a, b);
    return g;
  };
  const lean = createLeanBodies({ build });
  assert.equal(lean.registerSpec({ id: 'ro:1', type: 'pickup', data: {} }), true, [...lean.fallbackKeys.values()].join());
  lean.freeze();
  const orders = lean.group.children.map((m) => m.renderOrder).sort((x, y) => x - y);
  assert.deepEqual(orders, [0, 20]);
  lean.dispose();
});

test('restore puts a child a driver moved between two nodes back, whichever node is visited first', () => {
  for (const order of ['original-first', 'new-first']) {
    const root = new THREE.Group();
    const a = new THREE.Group(); a.name = 'A';
    const b = new THREE.Group(); b.name = 'B';
    if (order === 'original-first') root.add(a, b); else root.add(b, a);
    const child = mesh(GEO_GREEBLE, MAT_HULL, 'Moved');
    a.add(child);
    const snap = snapshotExemplar(root);
    b.add(child); // three's add() detaches it from A first
    const added = restoreExemplar(snap);
    assert.equal(added.length, 0, order);
    assert.equal(child.parent, a, order);
    assert.deepEqual(a.children, [child], order);
    assert.deepEqual(b.children, [], order);
  }
});

test('the hit-flash probe runs with reduced flash off and on', () => {
  const seen = [];
  buildBodyArchetype(fakeFactory, shipSpec('ship:reduced'), {
    merge: false,
    hitFlash: (id, root, now, reduced, level) => { seen.push(`${reduced ? 'r' : 'f'}${level}`); },
  });
  for (const row of ['f0', 'f1', 'r0', 'r1']) assert.ok(seen.includes(row), seen.join());
});

test('a body with a contact-shadow receiver keeps the per-entity path', () => {
  const declared = buildBodyArchetype(() => {
    const g = new THREE.Group();
    g.add(mesh(GEO_BODY, MAT_HULL, 'Deck'));
    g.userData.contactShadowReceivers = [{ nodeName: 'Deck', outerRadius: 1, y: 0 }];
    return g;
  }, { id: 'rx:1', type: 'pickup' }, {});
  assert.equal(declared.reason, 'contact-shadow-receivers');
  const flagged = buildBodyArchetype(() => {
    const g = new THREE.Group();
    const deck = mesh(GEO_BODY, MAT_HULL, 'Deck');
    deck.userData.contactShadowReceiver = true;
    g.add(deck);
    return g;
  }, { id: 'rx:2', type: 'pickup' }, {});
  assert.match(flagged.reason, /contact-shadow-receiver:Deck/);
});

test('a leaf under an ordered Group keeps the per-entity path (three sorts by the group first)', () => {
  const result = buildBodyArchetype(() => {
    const g = new THREE.Group();
    const glow = new THREE.Group();
    glow.name = 'GlowGroup';
    glow.renderOrder = 4;
    glow.add(mesh(GEO_PLUME, MAT_SMOKE, 'Glow'));
    g.add(glow, mesh(GEO_BODY, MAT_HULL, 'Body'));
    return g;
  }, { id: 'go:1', type: 'pickup' }, {});
  assert.match(result.reason, /group-render-order:GlowGroup/);
});

test('the merge proves itself: a merged body that is not the separate leaves is caught', () => {
  const a = GEO_BODY.clone().applyMatrix4(new THREE.Matrix4().makeTranslation(1, 2, 3));
  const b = GEO_WING.clone().applyMatrix4(new THREE.Matrix4().makeRotationY(0.4));
  const parts = [
    { geometry: GEO_BODY, material: MAT_HULL, localMatrix: new THREE.Matrix4().makeTranslation(1, 2, 3), castShadow: true, receiveShadow: true, banks: true, visibleAtRest: true, roles: [], renderOrder: 0, label: 'x:A' },
    { geometry: GEO_WING, material: MAT_HULL, localMatrix: new THREE.Matrix4().makeRotationY(0.4), castShadow: true, receiveShadow: true, banks: true, visibleAtRest: true, roles: [], renderOrder: 0, label: 'x:B' },
  ];
  const result = mergeStaticParts(parts);
  assert.equal(result.mergedGroups, 1);
  assert.equal(result.mergeRejected, 0);
  const merged = result.parts[0].geometry;
  assert.equal(mergedMatchesLeaves(merged, [a, b]), true);
  // One vertex off, one triangle re-wired, one leaf missing: each is refused.
  const moved = merged.clone();
  moved.attributes.position.array[7] += 1e-3;
  assert.equal(mergedMatchesLeaves(moved, [a, b]), false);
  const rewired = merged.clone();
  rewired.index.array[0] = rewired.index.array[1];
  assert.equal(mergedMatchesLeaves(rewired, [a, b]), false);
  assert.equal(mergedMatchesLeaves(merged, [a]), false);
  const uv = merged.clone();
  uv.attributes.uv.array[uv.attributes.uv.array.length - 1] += 0.5;
  assert.equal(mergedMatchesLeaves(uv, [a, b]), false, 'every attribute, not only position');
});

test('the real hull hit flash: probing leaves shared materials untouched and no part holds a flash clone', () => {
  const sharedBefore = {
    emissive: MAT_HULL.emissive.getHex(), emissiveIntensity: MAT_HULL.emissiveIntensity, version: MAT_HULL.version,
  };
  const built = [];
  // The renderer's own wiring: the real syncHullHitFlash over an inline book at the probe level.
  const hitFlash = (id, root, now, reduced, level) => syncHullHitFlash(id, root, now, reduced, {
    level: (_id, _now, reducedFlash) => (level > 0 ? hitFlashLevel(0, level, reducedFlash) : 0),
  });
  const lean = createLeanBodies({
    build: (spec) => { const r = fakeFactory(spec); built.push(r); return r; },
    hitFlash,
  });
  assert.equal(lean.registerSpec(shipSpec('ship:flash')), true);
  lean.freeze();
  for (const root of built) {
    root.traverse((node) => {
      if (!node.isMesh) return;
      assert.notEqual(node.material?.userData?.sfHitFlashClone, true, `${node.name} kept a flash clone`);
    });
  }
  assert.equal(MAT_HULL.emissive.getHex(), sharedBefore.emissive);
  assert.equal(MAT_HULL.emissiveIntensity, sharedBefore.emissiveIntensity);
  const record = [...lean.archetypes.values()][0];
  const body = record.parts.get('lod0').filter((p) => (p.roles || []).includes('hitFlash'));
  assert.ok(body.length > 0, 'flashable leaves carry the hitFlash role');
  const audit = lean.audit();
  assert.equal(audit.flashCloneParts, 0);
  assert.equal(audit.exemplarsWithParent, 0);
  assert.equal(audit.exemplarsHeld, 1);
  assert.equal(lean.stats.mergeRejected, 0);
  lean.dispose();
});

test('a sector load appends archetypes to the frozen registry: new meshes join the group and are proven; load window is not a late build', async () => {
  const proved = [];
  const late = [];
  const lean = createLeanBodies({
    build: fakeFactory,
    proveDrawable: (mesh) => { proved.push(mesh); return { proven: true }; },
    onLateBuild: (key) => late.push(key),
  });
  assert.equal(lean.registerSpec(shipSpec('ship:a')), true);
  lean.freeze();
  const meshesBefore = lean.group.children.slice();
  const provedBefore = proved.length;
  const rock = { id: 'rock:load', type: 'asteroid', radius: 10, data: { typeId: 'ast_ice', stable: true } };
  assert.equal(await lean.registerSpecs([rock], { load: true }), true);
  assert.equal(late.length, 0, 'a registration inside a load window is the load, not a miss');
  assert.ok(lean.group.children.length > meshesBefore.length, 'appended meshes join the lean group');
  for (const mesh of meshesBefore) assert.ok(lean.group.children.includes(mesh), 'existing meshes stay');
  assert.equal(proved.length - provedBefore, lean.group.children.length - meshesBefore.length, 'each new mesh proven once');
  for (const mesh of lean.group.children) assert.equal(mesh.userData.leanBodyMesh, true);
  const stray = { id: 'rock:stray', type: 'asteroid', radius: 10, data: { typeId: 'ast_metal', stable: true } };
  assert.equal(lean.registerSpec(stray), true);
  assert.equal(late.length, 1, 'a key built outside a load window is counted as a late build, and is still built');
  assert.equal(lean.stats.lateBuild, 1);
});
