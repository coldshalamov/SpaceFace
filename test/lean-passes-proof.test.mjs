// LEAN PASSES C1: a drawable proven once at load draws through the guard's plain branch; an
// unproven or invalidated one keeps the full guard.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createUnreadyDrawableGuard } from '../src/render/pipelineReadiness.js';
import { stampGeometryGpuResident } from '../src/render/residencyManager.js';
import {
  LEAN_PROOFS_PER_PASS,
  proveDrawable,
  readLeanPassStats,
  requestLeanProof,
} from '../src/render/leanDrawProof.js';

function harness() {
  const records = new Map();
  const draws = [];
  const residency = { admits: 0, notes: 0,
    admitGeometry() { this.admits += 1; return true; },
    noteDrawn() { this.notes += 1; return true; },
    noteRefusedDraw() {}, noteTextureFault() {} };
  const renderer = {
    info: { programs: [] },
    userData: { spacefaceQueuePipelineAdmission: () => Promise.resolve() },
    toneMapping: THREE.NoToneMapping,
    outputColorSpace: THREE.SRGBColorSpace,
    target: null,
    getRenderTarget() { return this.target; },
    properties: { get(key) { let rec = records.get(key); if (!rec) { rec = {}; records.set(key, rec); } return rec; } },
    renderBufferDirect(camera, scene, geometry, material, object) { draws.push({ material, object }); return 'drawn'; },
    __sfResidencyManager: residency,
  };
  const link = (material, ready = true) => {
    const program = { name: 'p', program: {}, cacheKey: 'key:' + material.uuid, isReady: () => program.ready };
    program.ready = ready;
    Object.assign(renderer.properties.get(material), {
      currentProgram: program, programs: new Map(), __version: material.version,
      instancing: false, instancingColor: false, instancingMorph: false,
      toneMapping: renderer.toneMapping, outputColorSpace: renderer.outputColorSpace,
      needsLights: false,
    });
    return program;
  };
  return { renderer, draws, residency, link };
}

function body(material) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  stampGeometryGpuResident(geometry);
  return new THREE.Mesh(geometry, material);
}

const scene = { traverse() {} };

test('shared material groups keep independent bindings and validate every packed texture slot', () => {
  const { renderer, link } = harness();
  const guard = createUnreadyDrawableGuard(renderer);
  const texture = () => {
    const t = new THREE.Texture({ width: 2, height: 2, complete: true });
    t.needsUpdate = true;
    Object.assign(renderer.properties.get(t), { __version: t.version, __webglTexture: {} });
    return t;
  };
  const orm = texture();
  const material = new THREE.MeshStandardMaterial({ aoMap: orm, metalnessMap: orm, roughnessMap: orm });
  const mesh = body(material);
  mesh.geometry.addGroup(0, 1, 0);
  mesh.geometry.addGroup(1, 2, 0);
  link(material);
  assert.ok(proveDrawable(mesh, { renderer }).proven);
  const frame = () => {
    for (const group of mesh.geometry.groups) {
      assert.equal(renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, group), 'drawn');
    }
    return renderer.__sfBindingScans;
  };
  guard.hide(scene);
  try {
    assert.equal(frame(), 2);
    assert.equal(frame(), 2);
    material.roughnessMap = texture();
    assert.equal(frame(), 4);
    assert.equal(frame(), 4);
    orm.dispose();
    assert.equal(frame(), 6);
  } finally { guard.restore(); }
});

test('a retiring mesh only sends its own users back through the full guard', () => {
  for (const key of ['geometry', 'material']) {
    const { renderer, residency, link } = harness();
    const guard = createUnreadyDrawableGuard(renderer);
    const hull = body(new THREE.MeshBasicMaterial());
    const debris = body(new THREE.MeshBasicMaterial());
    for (const mesh of [hull, debris]) {
      link(mesh.material);
      assert.ok(proveDrawable(mesh, { renderer }).proven);
    }
    debris[key].dispose();
    guard.hide(scene);
    try {
      for (const [mesh, admits] of [[hull, 0], [debris, 1], [hull, 1]]) {
        renderer.renderBufferDirect(null, scene, mesh.geometry, mesh.material, mesh, null);
        assert.equal(residency.admits, admits, key);
      }
    } finally { guard.restore(); }
  }
});

test('a proven body draws plainly even with a legacy render or pass override', (t) => {
  const prior = globalThis.__sfRfx;
  globalThis.__sfRfx = { ...prior, renderPath: 'legacy', leanPasses: 'legacy' };
  t.after(() => {
    if (prior === undefined) delete globalThis.__sfRfx;
    else globalThis.__sfRfx = prior;
  });
  const { renderer, draws, residency, link } = harness();
  const guard = createUnreadyDrawableGuard(renderer);
  const material = new THREE.MeshBasicMaterial();
  link(material);
  const mesh = body(material);
  const result = proveDrawable(mesh, { renderer });
  assert.equal(result.proven, true, result.reason);
  assert.equal(mesh.__sfLeanProven.materialVersion, material.version);
  assert.equal(mesh.__sfLeanProven.programKey, 'key:' + material.uuid);
  const before = readLeanPassStats().leanDraws;
  guard.hide(scene);
  try {
    for (let i = 0; i < 5; i++) {
      assert.equal(renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null), 'drawn');
    }
  } finally { guard.restore(); }
  assert.equal(draws.length, 5);
  assert.equal(residency.admits, 0, 'proven draws never ask residency');
  assert.equal(residency.notes, 1, 'the first lean draw records residency/presentation once');
  assert.equal(mesh.__sfPresentedMaterial, material, 'fallback record exists so the body can never blink out');
  assert.equal(readLeanPassStats().leanDraws - before, 5);
});

test('a failed proof stamps nothing and the body keeps the full guard', () => {
  const { renderer, draws, residency, link } = harness();
  const guard = createUnreadyDrawableGuard(renderer);

  const coldGeometry = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  link(coldGeometry.material);
  assert.deepEqual(proveDrawable(coldGeometry, { renderer }), { proven: false, reason: 'geometry-not-resident' });
  assert.equal(coldGeometry.__sfLeanProven, undefined);

  const pending = new THREE.MeshBasicMaterial();
  link(pending, false);
  const linking = body(pending);
  assert.equal(proveDrawable(linking, { renderer }).reason, 'program-not-ready');

  const textured = new THREE.MeshBasicMaterial();
  textured.map = new THREE.CompressedTexture([], 4, 4);
  textured.map.needsUpdate = true;
  link(textured);
  const gold = body(textured);
  assert.equal(proveDrawable(gold, { renderer }).reason, 'texture-not-resident', 'nothing is proven before its textures');
  assert.equal(gold.__sfLeanProofFailure, 'texture-not-resident');

  guard.hide(scene);
  try {
    renderer.renderBufferDirect(null, scene, linking.geometry, pending, linking, null);
    renderer.renderBufferDirect(null, scene, gold.geometry, textured, gold, null);
  } finally { guard.restore(); }
  assert.equal(residency.admits, 2, 'both unproven draws went through residency admission');
  // Today's guard: an unlinked program is counted as a manifest miss and queued (it still draws
  // rather than hide the body); an unsampleable map never draws. Lean changes neither.
  assert.deepEqual(draws.map(d => d.material), [pending], 'the gold-before-textures draw was refused');
  assert.equal(renderer.__sfCompileRefusalCount, 1);
  assert.equal(linking.__sfLeanProven, undefined, 'a refused draw never proves its body');
  textured.map.dispose();
});

test('a material.version bump invalidates the proof and returns the body to the guard', () => {
  const { renderer, residency, link } = harness();
  const guard = createUnreadyDrawableGuard(renderer);
  const material = new THREE.MeshBasicMaterial();
  link(material);
  const mesh = body(material);
  assert.equal(proveDrawable(mesh, { renderer }).proven, true);
  guard.hide(scene);
  try {
    renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null);
    assert.equal(residency.admits, 0);
    material.needsUpdate = true;
    renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null);
    assert.equal(residency.admits, 1, 'the re-versioned material is checked by the full guard');
    assert.equal(mesh.__sfLeanProven, null, 'the stale proof is dropped');
  } finally { guard.restore(); }
});

test('texture re-version, disposal and a geometry swap each invalidate the proof', () => {
  const { renderer, residency, link } = harness();
  const guard = createUnreadyDrawableGuard(renderer);
  const material = new THREE.MeshBasicMaterial();
  material.map = new THREE.Texture({ width: 1, height: 1, complete: true });
  material.map.needsUpdate = true;
  renderer.properties.get(material.map).__webglTexture = {};
  renderer.properties.get(material.map).__version = material.map.version;
  link(material);
  const mesh = body(material);
  assert.equal(proveDrawable(mesh, { renderer }).proven, true);
  guard.hide(scene);
  try {
    material.map.needsUpdate = true;
    renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null);
    assert.equal(residency.admits, 1, 'a re-versioned map goes back through texture admission');

    renderer.properties.get(material.map).__version = material.map.version;
    assert.equal(proveDrawable(mesh, { renderer }).proven, true);
    const other = new THREE.MeshBasicMaterial();
    other.dispose();
    renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null);
    assert.equal(residency.admits, 1, 'an unrelated disposal does not touch the proof');
    material.map.dispose();
    renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null);
    assert.equal(residency.admits, 2, 'a disposed proven texture invalidates the proof');

    assert.equal(proveDrawable(mesh, { renderer }).proven, true);
    const swapped = new THREE.BufferGeometry();
    stampGeometryGpuResident(swapped);
    renderer.renderBufferDirect(null, scene, swapped, material, mesh, null);
    assert.equal(residency.admits, 3, 'a different geometry is never drawn on the old proof');
  } finally { guard.restore(); }
});

test('off-screen admission passes and exact touches keep the full guard', () => {
  const { renderer, residency, link } = harness();
  const guard = createUnreadyDrawableGuard(renderer);
  const material = new THREE.MeshBasicMaterial();
  link(material);
  const mesh = body(material);
  assert.equal(proveDrawable(mesh, { renderer }).proven, true);
  const before = readLeanPassStats().leanDraws;
  // Outside a presented pass (admission, residency proxy, compile slices) the guard is untouched.
  renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null);
  guard.hide(scene);
  try {
    renderer.__sfExactTargetTouch = true;
    renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null);
    renderer.__sfExactTargetTouch = false;
  } finally { guard.restore(); }
  assert.equal(readLeanPassStats().leanDraws - before, 0, 'neither an off-screen pass nor an exact touch is a lean draw');
  assert.equal(residency.notes, 0, 'an exact-target touch is not a presented lean draw');
});

test('the flight scene a presented pass opened is proven by clean draws; other scenes and opt-outs are not', () => {
  const { renderer, residency, link } = harness();
  const guard = createUnreadyDrawableGuard(renderer);
  const flight = { traverse() {} };
  const stage = { traverse() {} };
  const mats = Array.from({ length: 5 }, () => new THREE.MeshBasicMaterial());
  for (const m of mats) link(m);
  const [hull, berth, optedOut, vfx, depthOnly] = mats.map(body);
  optedOut.userData.sfLeanProof = false;
  vfx.userData.spacefaceVfxSpriteBatch = true;
  const depthScene = { traverse() {}, overrideMaterial: new THREE.MeshDepthMaterial() };
  // Outside any presented pass (the station stage, menus and previews draw this way) nothing is proven.
  renderer.renderBufferDirect(null, stage, berth.geometry, berth.material, berth, null);
  assert.equal(berth.__sfLeanProven, undefined, 'a draw outside a presented pass is never proven');
  guard.hide(flight);
  try {
    renderer.renderBufferDirect(null, flight, hull.geometry, hull.material, hull, null);
    renderer.renderBufferDirect(null, stage, berth.geometry, berth.material, berth, null);
    renderer.renderBufferDirect(null, flight, optedOut.geometry, optedOut.material, optedOut, null);
    renderer.renderBufferDirect(null, stage, vfx.geometry, vfx.material, vfx, null);
    renderer.renderBufferDirect(null, depthScene, depthOnly.geometry, depthOnly.material, depthOnly, null);
    assert.equal(residency.admits, 5);
    assert.ok(hull.__sfLeanProven, 'a flight-world body is proven by its clean colour draw');
    assert.equal(berth.__sfLeanProven, undefined, 'another scene drawn inside the bracket stays guarded');
    assert.equal(optedOut.__sfLeanProven, undefined, 'an owner opt-out stays guarded');
    assert.ok(vfx.__sfLeanProven, 'a pooled VFX batch is proven wherever it draws');
    assert.equal(depthOnly.__sfLeanProven, undefined, 'an override (depth/normal) pass never proves');
    renderer.renderBufferDirect(null, flight, hull.geometry, hull.material, hull, null);
    renderer.renderBufferDirect(null, stage, vfx.geometry, vfx.material, vfx, null);
    renderer.renderBufferDirect(null, stage, berth.geometry, berth.material, berth, null);
    assert.equal(residency.admits, 6, 'only the unproven stage body pays the guard again');
    // A nested pass on another scene restores the outer flight scene when it closes.
    guard.hide(stage);
    guard.restore();
    assert.equal(renderer.__sfLeanPresentedScene, flight);
  } finally { guard.restore(); }
  assert.equal(renderer.__sfLeanPresentedScene, null, 'closing the pass forgets the scene');
});

test('proofs per presented pass are capped so a spawn burst spreads over frames', () => {
  const { renderer, link } = harness();
  const guard = createUnreadyDrawableGuard(renderer);
  const flight = { traverse() {} };
  const bodies = Array.from({ length: LEAN_PROOFS_PER_PASS + 10 }, () => {
    const m = new THREE.MeshBasicMaterial();
    link(m);
    return body(m);
  });
  const drawAll = () => {
    guard.hide(flight);
    try {
      for (const b of bodies) renderer.renderBufferDirect(null, flight, b.geometry, b.material, b, null);
    } finally { guard.restore(); }
  };
  drawAll();
  assert.equal(bodies.filter(b => b.__sfLeanProven).length, LEAN_PROOFS_PER_PASS);
  drawAll();
  assert.equal(bodies.filter(b => b.__sfLeanProven).length, bodies.length, 'the rest are proven next pass');
});

test('A -> B -> A on a proven body keeps the record on A, so an unready C falls back to A', () => {
  const { renderer, draws, link } = harness();
  const guard = createUnreadyDrawableGuard(renderer);
  const flight = { traverse() {} };
  const a = new THREE.MeshBasicMaterial();
  const b = new THREE.MeshBasicMaterial();
  const c = new THREE.MeshBasicMaterial();
  link(a); link(b); link(c, false);
  const mesh = body(a);
  guard.hide(flight);
  try {
    const draw = (m) => { mesh.material = m; renderer.renderBufferDirect(null, flight, mesh.geometry, m, mesh, null); };
    draw(a); // guarded, proves A
    draw(b); // guarded, extends to B
    draw(a); // lean
    draw(b); // lean
    draw(a); // lean: the record must follow the look on screen
    assert.equal(mesh.__sfPresentedMaterial, a);
    draws.length = 0;
    draw(c);
    assert.deepEqual(draws.map(d => d.material), [a], 'the unready swap keeps the look actually on screen');
  } finally { guard.restore(); }
});

test('a geometry released or refilled after its proof goes back to the guard', () => {
  const { renderer, residency, link } = harness();
  const guard = createUnreadyDrawableGuard(renderer);
  const flight = { traverse() {} };
  const material = new THREE.MeshBasicMaterial();
  link(material);
  const mesh = body(material);
  assert.equal(proveDrawable(mesh, { renderer }).proven, true);
  guard.hide(flight);
  try {
    renderer.renderBufferDirect(null, flight, mesh.geometry, material, mesh, null);
    assert.equal(residency.admits, 0);
    mesh.geometry.userData.spacefaceCpuDetach = { kind: 'geometry' };
    renderer.renderBufferDirect(null, flight, mesh.geometry, material, mesh, null);
    assert.equal(residency.admits, 1, 'a CPU release after the proof is checked by the guard');
    delete mesh.geometry.userData.spacefaceCpuDetach;
    assert.equal(proveDrawable(mesh, { renderer }).proven, true);
    mesh.geometry.userData.spacefaceGpuResident = false;
    renderer.renderBufferDirect(null, flight, mesh.geometry, material, mesh, null);
    assert.equal(residency.admits, 2, 'a refill that cleared the residency stamp is checked by the guard');
  } finally { guard.restore(); }
});

test('a swapped-in material falls back to the guard and keeps the last proven look', () => {
  const { renderer, draws, link } = harness();
  const guard = createUnreadyDrawableGuard(renderer);
  const proven = new THREE.MeshBasicMaterial();
  link(proven);
  const cold = new THREE.MeshBasicMaterial();
  link(cold, false);
  const mesh = body(proven);
  assert.equal(proveDrawable(mesh, { renderer }).proven, true);
  guard.hide(scene);
  try {
    renderer.renderBufferDirect(null, scene, mesh.geometry, proven, mesh, null);
    mesh.material = cold;
    assert.equal(renderer.renderBufferDirect(null, scene, mesh.geometry, cold, mesh, null), 'drawn');
  } finally { guard.restore(); }
  assert.deepEqual(draws.map(d => d.material), [proven, proven], 'the unlinked swap draws the last proven material');
});

test('a new light state sends the body through the guard once, then its proof covers both states', () => {
  const { renderer, residency, link } = harness();
  const guard = createUnreadyDrawableGuard(renderer);
  const material = new THREE.MeshBasicMaterial();
  link(material);
  const rec = renderer.properties.get(material);
  rec.needsLights = true;
  rec.lightsStateVersion = 1;
  const mesh = body(material);
  requestLeanProof(mesh);
  assert.equal(proveDrawable(mesh, { renderer }).proven, true);
  assert.equal(mesh.__sfLeanProven.lightsVersion, 1);
  guard.hide(scene);
  try {
    renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null);
    assert.equal(residency.admits, 0);
    rec.lightsStateVersion = 2;
    renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null);
    assert.equal(residency.admits, 1, 'an unseen light state is checked by the full guard');
    renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null);
    assert.equal(residency.admits, 1, 'the clean guarded draw extended the proof to the new state');
    rec.lightsStateVersion = 1;
    renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null);
    assert.equal(residency.admits, 1, 'passes that alternate light states both stay lean');
  } finally { guard.restore(); }
});

test('tone-mapping, colour-space and sprite-sheet changes invalidate the proof', () => {
  const { renderer, residency, link } = harness();
  const guard = createUnreadyDrawableGuard(renderer);
  const material = new THREE.MeshBasicMaterial();
  link(material);
  const mesh = body(material);
  assert.equal(proveDrawable(mesh, { renderer }).proven, true);
  guard.hide(scene);
  try {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh, null);
    assert.equal(residency.admits, 1);
    assert.equal(mesh.__sfLeanProven, null);
  } finally { guard.restore(); renderer.toneMapping = THREE.NoToneMapping; }

  const sheetA = new THREE.Texture();
  const sheetB = new THREE.Texture();
  const sprite = new THREE.ShaderMaterial({ uniforms: { uSheet: { value: sheetA } } });
  for (const sheet of [sheetA, sheetB]) {
    sheet.image = { width: 1, height: 1, complete: true };
    sheet.needsUpdate = true;
    const rec = renderer.properties.get(sheet);
    rec.__webglTexture = {}; rec.__version = sheet.version;
  }
  link(sprite);
  const pool = body(sprite);
  assert.equal(proveDrawable(pool, { renderer }).proven, true);
  guard.hide(scene);
  try {
    renderer.renderBufferDirect(null, scene, pool.geometry, sprite, pool, null);
    assert.equal(residency.admits, 1, 'the proven pool draws plainly');
    sprite.uniforms.uSheet.value = sheetB;
    renderer.renderBufferDirect(null, scene, pool.geometry, sprite, pool, null);
    assert.equal(residency.admits, 2, 'a swapped sheet goes back through the guard');
  } finally { guard.restore(); }
});

test('a material re-versioned every frame is not re-proven every pass', () => {
  const { renderer, link } = harness();
  const guard = createUnreadyDrawableGuard(renderer);
  const flight = { traverse() {} };
  const material = new THREE.MeshBasicMaterial();
  const mesh = body(material);
  const before = readLeanPassStats().proofs;
  for (let frame = 0; frame < 10; frame++) {
    link(material); // the program record follows the new version, as three's bind would
    guard.hide(flight);
    try { renderer.renderBufferDirect(null, flight, mesh.geometry, material, mesh, null); } finally { guard.restore(); }
    material.needsUpdate = true;
  }
  assert.equal(readLeanPassStats().proofs - before, 1, 'one proof, then the churning body waits on the guard');
});
