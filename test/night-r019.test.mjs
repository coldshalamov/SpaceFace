// R019 trial: derivation-gated instanceMatrix upload flags in ironKrakenVisuals.update().
// Census (per past-guard update call, one kraken): gated meshes = eyes 6 meshes x2 +
// hingePins 8 + shellBlank 8 + shellMeshes 5x8 = 13 meshes; arms 10x176 are ungated.
// Versions are asserted across ALL 13 gated meshes (not sampled representatives); byte
// checks stay sampled (hinge/blank/one shell/one eye) because the impl writes each group
// in one loop over eyeMeshes/shellMeshes, so sampled bytes + all-version pins cover both
// the write and the flag. THREE uploads the WHOLE array when updateRanges is empty
// (vendor/three.module.js:592-602 WebGLAttributes.updateBuffer) and only on a version bump
// (vendor/three.module.js:724-746 data.version < attribute.version -> updateBuffer;
// needsUpdate bumps the version at vendor/three.core.js:16852-55); a cache miss uploads
// the full CPU array unconditionally (vendor/three.module.js:510-522 createBuffer via
// the cache-miss branch :718-720; attributes rebuilt by initGLContext :17774-83, re-run
// on context restore :18452-69). So eliding a bump while the written inputs are provably
// unchanged uploads identical bytes. Camera (ironKrakenVisuals camera block) and arm
// meshes (the unconditional armMeshes flag) are deliberately NOT gated: no owner flag
// proves camera matrices current, and arm matrices move with pose.time on the ordinary route.
// Limits: no GPU context exists in this node harness, so device replacement is pinned at
// its CPU precondition (array byte-identical + version flat + zero update ranges) with the
// GPU half proven by the vendor lines above. Version counters are the upload-count seam:
// one bump = exactly one bufferSubData on next bind (binding-state update is once/frame).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createIronKrakenVisual } from '../src/render/ironKrakenVisuals.js';
import { IRON_KRAKEN_PROFILES } from '../src/data/ironKraken.js';
import { resetWorldFrame } from '../src/render/worldFrame.js';
resetWorldFrame(); // headless contract: worldNowFor reads each stub state's simTime

const entity = () => ({ id: 31, type: 'ship', pos: { x: 17, z: -29 }, rot: .65,
  vel: { x: 0, z: 0 }, angVel: 0, hull: 100,
  data: { lootTableId: IRON_KRAKEN_PROFILES.heavy.enemyId } });
const fightState = ({ simTime = 0, clock = 0, plates = [], camera = null, height = 0,
  cast = null, recovery = null, phase = 'active' } = {}) => {
  const fight = { bossId: 31, fightId: 'night-r019-fight', clock, phase,
    cast, plates, suspended: false, terminal: null, ...(recovery ? { recovery } : {}) };
  const state = { simTime, capitalBossEncounters: { fights: { 'night-r019-fight': fight } } };
  if (camera) state.render = { camera, renderer: { domElement: { clientHeight: height, height } } };
  return state;
};
const find = (root, name) => {
  let hit = null;
  root.traverse(node => { if (!hit && node.name === name) hit = node; });
  assert.ok(hit, `missing part ${name}`);
  return hit;
};
const EYE_NAMES = ['telescoping_optical_barrels', 'camera_iris_mechanisms',
  'optical_pressure_seals', 'convex_camera_glass', 'internal_optical_elements',
  'optical_status_indicators'];
const SHELL_NAMES = ['opening_mantle_petals', 'mantle_ports_and_fasteners',
  'mantle_warning_plates', 'glazed_port_actuators', 'mantle_inspection_windows'];
const parts = root => ({
  hinge: find(root, 'retained_mantle_hinge_pins'),
  shellBlank: find(root, 'solid_mantle_service_panels'),
  shell: find(root, 'opening_mantle_petals'),
  eye: find(root, 'convex_camera_glass'),
  armor: find(root, 'articulated_arm_armor'),
  eyes: EYE_NAMES.map(name => find(root, name)),
  shellMeshes: SHELL_NAMES.map(name => find(root, name)),
});
// All 13 derivation-gated meshes: eyes 6 + hingePins + shellBlank + shellMeshes 5.
const gated = p => [...p.eyes, p.hinge, p.shellBlank, ...p.shellMeshes];
const baseVersions = p => new Map(gated(p).map(m => [m.name, m.instanceMatrix.version]));
const assertDelta = (p, base, meshes, delta, label) => {
  for (const m of meshes) assert.equal(m.instanceMatrix.version, base.get(m.name) + delta,
    `${label}: ${m.name} version ${base.get(m.name)}${delta >= 0 ? '+' : ''}${delta}`);
};
const versions = p => ({
  hinge: p.hinge.instanceMatrix.version,
  shellBlank: p.shellBlank.instanceMatrix.version,
  shell: p.shell.instanceMatrix.version,
  eye: p.eye.instanceMatrix.version,
  armor: p.armor.instanceMatrix.version,
});
const bytes = mesh => Array.from(new Uint32Array(
  mesh.instanceMatrix.array.buffer, mesh.instanceMatrix.array.byteOffset,
  mesh.instanceMatrix.array.length));
const prime = (root, update) => {
  update(entity(), 0, {}, fightState({ simTime: 0, clock: 0 }));
};
const make = () => {
  const root = createIronKrakenVisual(entity());
  return { root, update: root.userData.updateAuthoredMotion, p: parts(root) };
};

test('R019 first draw flags every gated part once; an unchanged frame flags nothing', () => {
  const { root, update, p } = make();
  try {
    assert.deepEqual([p.hinge.count, p.shellBlank.count, p.shell.count, p.eye.count, p.armor.count],
      [8, 8, 8, 2, 176], 'census: per-part instance counts');
    assert.equal(gated(p).length, 13, 'census: gated meshes = eyes 6 + hinge + blank + shell 5');
    assert.deepEqual(p.eyes.map(m => m.count), [2, 2, 2, 2, 2, 2], 'census: every eye mesh x2');
    assert.deepEqual(p.shellMeshes.map(m => m.count), [8, 8, 8, 8, 8], 'census: every shell mesh x8');
    assert.deepEqual(versions(p), { hinge: 1, shellBlank: 1, shell: 1, eye: 1, armor: 1 },
      'construction update writes past the clock guard and flags once (sentinel gates)');
    for (const m of gated(p)) assert.equal(m.instanceMatrix.version, 1,
      `first draw flags every gated mesh once: ${m.name}`);
    prime(root, update);
    const baseline = versions(p);
    const gatedBase = baseVersions(p);
    update(entity(), 0, {}, fightState({ simTime: 0, clock: 0 }));
    assert.deepEqual(versions(p), baseline, 'fully unchanged frame returns at the clock guard');
    assertDelta(p, gatedBase, gated(p), 0, 'fully unchanged frame flags no gated mesh');
  } finally { root.userData.disposeIronKraken(); }
});

test('R019 advanced idle frames elide hinge+shell uploads with byte-identical arrays', () => {
  const { root, update, p } = make();
  try {
    prime(root, update);
    const baseline = versions(p);
    const gatedBase = baseVersions(p);
    const hingeBytes = bytes(p.hinge), blankBytes = bytes(p.shellBlank), shellBytes = bytes(p.shell);
    for (let step = 1; step <= 2; step++) {
      update(entity(), step / 60, {}, fightState({ simTime: step / 60, clock: step }));
      const now = versions(p);
      assert.equal(now.hinge, baseline.hinge, `frame ${step}: hinge mask unchanged, no bump`);
      assert.equal(now.shellBlank, baseline.shellBlank, `frame ${step}: shell blank elided`);
      assert.equal(now.shell, baseline.shell, `frame ${step}: mantleBlend is an exact 0 fixed point`);
      assert.equal(now.eye, baseline.eye + step, `frame ${step}: eye focus moves with pose.time`);
      assert.equal(now.armor, baseline.armor + step, `frame ${step}: arms are not gated`);
      assertDelta(p, gatedBase, [p.hinge, p.shellBlank], 0, `frame ${step}: hinge+blank elided`);
      assertDelta(p, gatedBase, p.shellMeshes, 0, `frame ${step}: every shell mesh elided`);
      assertDelta(p, gatedBase, p.eyes, step, `frame ${step}: every eye mesh flags with pose.time`);
      assert.deepEqual(bytes(p.hinge), hingeBytes, `frame ${step}: hinge bytes unchanged`);
      assert.deepEqual(bytes(p.shellBlank), blankBytes, `frame ${step}: shellBlank bytes unchanged`);
      assert.deepEqual(bytes(p.shell), shellBytes, `frame ${step}: shell bytes unchanged`);
    }
    for (const mesh of gated(p))
      assert.equal(mesh.instanceMatrix.updateRanges.length, 0,
        'no update ranges are ever added, so uploads are whole-array or nothing');
  } finally { root.userData.disposeIronKraken(); }
});

test('R019 shell-mask flip flags hinge+shell at the same clock; flip-back restores bytes', () => {
  const { root, update, p } = make();
  try {
    prime(root, update);
    const baseline = versions(p);
    const gatedBase = baseVersions(p);
    const hingeBytes = bytes(p.hinge), blankBytes = bytes(p.shellBlank);
    const detached = [{ id: 'mantle_port', attached: false }];
    update(entity(), 0, {}, fightState({ simTime: 0, clock: 0, plates: detached }));
    let now = versions(p);
    assert.equal(now.hinge, baseline.hinge + 1, 'mask flip flags hinge pins');
    assert.equal(now.shellBlank, baseline.shellBlank + 1, 'mask flip flags shell blank');
    assert.equal(now.shell, baseline.shell + 1, 'mask flip flags shell parts');
    assert.equal(now.eye, baseline.eye, 'same-clock receipt leaves eye inputs identical');
    assert.equal(now.armor, baseline.armor + 1, 'arms keep their unconditional flag');
    assertDelta(p, gatedBase, p.shellMeshes, 1, 'mask flip flags every shell mesh');
    assertDelta(p, gatedBase, [p.hinge, p.shellBlank], 1, 'mask flip flags hinge+blank');
    assertDelta(p, gatedBase, p.eyes, 0, 'mask flip elides every eye mesh');
    assert.notDeepEqual(bytes(p.hinge), hingeBytes, 'detached mantle arm collapses to zero scale');
    const a = p.hinge.instanceMatrix.array;
    assert.equal(a[6 * 16], 0); assert.equal(a[6 * 16 + 5], 0); assert.equal(a[6 * 16 + 10], 0);
    update(entity(), 0, {}, fightState({ simTime: 0, clock: 0, plates: [] }));
    now = versions(p);
    assert.equal(now.hinge, baseline.hinge + 2, 'flip-back flags again');
    assertDelta(p, gatedBase, p.shellMeshes, 2, 'flip-back flags every shell mesh again');
    assertDelta(p, gatedBase, [p.hinge, p.shellBlank], 2, 'flip-back flags hinge+blank again');
    assertDelta(p, gatedBase, p.eyes, 0, 'flip-back still elides every eye mesh');
    assert.deepEqual(bytes(p.hinge), hingeBytes, 'mask restored: hinge bytes restored exactly');
    assert.deepEqual(bytes(p.shellBlank), blankBytes, 'mask restored: blank bytes restored exactly');
    const restored = baseVersions(p);
    update(entity(), 1 / 60, {}, fightState({ simTime: 1 / 60, clock: 1, plates: [] }));
    assert.equal(versions(p).hinge, baseline.hinge + 2, 'advanced frame with restored mask elides');
    assertDelta(p, restored, [...p.shellMeshes, p.hinge, p.shellBlank], 0,
      'advanced restored frame elides every shell mesh + hinge + blank');
    assertDelta(p, restored, p.eyes, 1, 'advanced restored frame flags every eye mesh with pose.time');
  } finally { root.userData.disposeIronKraken(); }
});

test('R019 detail transition swaps geometry only; camera updateMatrixWorld still runs per call', () => {
  const { root, update, p } = make();
  try {
    prime(root, update);
    const baseline = versions(p);
    const gatedBase = baseVersions(p);
    const closeGeometry = p.armor.geometry.uuid;
    const camera = new THREE.PerspectiveCamera(55, 1, .1, 20000);
    camera.updateProjectionMatrix();
    const proj5 = Math.abs(camera.projectionMatrix.elements[5]);
    const far = IRON_KRAKEN_PROFILES.heavy.coreRadius * 120 * proj5 / 64; // diameter 64px < 128
    camera.position.set(0, 0, far);
    let cameraCalls = 0;
    const original = camera.updateMatrixWorld.bind(camera);
    camera.updateMatrixWorld = (...args) => { cameraCalls++; return original(...args); };
    update(entity(), 0, {}, fightState({ simTime: 0, clock: 0, camera, height: 120 }));
    assert.equal(root.userData.ironKrakenRig.detailLevel, 'distant', 'zoom-out crosses the near threshold');
    assert.notEqual(p.armor.geometry.uuid, closeGeometry, 'arm geometry swapped to distant shapes');
    assert.equal(cameraCalls, 1, 'camera.updateMatrixWorld is intentionally not elided (no owner flag)');
    assert.deepEqual(versions(p), baseline, 'transition frame returns at the guard: no uploads flagged');
    assertDelta(p, gatedBase, gated(p), 0, 'transition frame flags no gated mesh');
    camera.position.set(0, 0, far / 16); // diameter 1024px > 160
    update(entity(), 0, {}, fightState({ simTime: 0, clock: 0, camera, height: 120 }));
    assert.equal(root.userData.ironKrakenRig.detailLevel, 'close', 'zoom-in crosses the far threshold');
    assert.equal(p.armor.geometry.uuid, closeGeometry, 'close shapes restored');
    assert.equal(cameraCalls, 2, 'camera still refreshed on the return transition');
    assert.deepEqual(versions(p), baseline, 'return transition also flags nothing');
    assertDelta(p, gatedBase, gated(p), 0, 'return transition flags no gated mesh');
    update(entity(), 1 / 60, {}, fightState({ simTime: 1 / 60, clock: 1 }));
    const now = versions(p);
    assert.equal(now.hinge, baseline.hinge, 'gates survive transitions unpoisoned');
    assert.equal(now.eye, baseline.eye + 1, 'eyes flag on the next advancing frame');
    assertDelta(p, gatedBase, p.eyes, 1, 'every eye mesh flags on the next advancing frame');
    assertDelta(p, gatedBase, [...p.shellMeshes, p.hinge, p.shellBlank], 0,
      'every shell mesh + hinge + blank stays elided after transitions');
  } finally { root.userData.disposeIronKraken(); }
});

test('R019 reduced-motion steady frames elide eye uploads too', () => {
  const { root, update, p } = make();
  try {
    prime(root, update);
    const baseline = versions(p);
    const gatedBase = baseVersions(p);
    const reduced = { reducedMotion: true };
    update(entity(), 0, reduced, fightState({ simTime: 0, clock: 0 }));
    assert.equal(versions(p).eye, baseline.eye + 1, 'quiet flip flags eyes once');
    assertDelta(p, gatedBase, p.eyes, 1, 'quiet flip flags every eye mesh once');
    const quietBase = baseVersions(p);
    const eyeBytes = bytes(p.eye);
    for (let step = 1; step <= 2; step++) {
      update(entity(), step / 60, reduced, fightState({ simTime: step / 60, clock: step }));
      const now = versions(p);
      assert.equal(now.eye, baseline.eye + 1, `reduced frame ${step}: focus is time-free, elided`);
      assert.equal(now.hinge, baseline.hinge, `reduced frame ${step}: hinge elided`);
      assert.equal(now.shell, baseline.shell, `reduced frame ${step}: shell elided`);
      assert.equal(now.armor, baseline.armor + 1 + step, `reduced frame ${step}: arms still flag`);
      assertDelta(p, quietBase, p.eyes, 0, `reduced frame ${step}: every eye mesh elided`);
      assertDelta(p, quietBase, [...p.shellMeshes, p.hinge, p.shellBlank], 0,
        `reduced frame ${step}: every shell mesh + hinge + blank elided`);
      assert.deepEqual(bytes(p.eye), eyeBytes, `reduced frame ${step}: eye bytes unchanged`);
    }
  } finally { root.userData.disposeIronKraken(); }
});

test('R019 detach freezes versions and bytes; the stale callback stays inert', () => {
  const { root, update, p } = make();
  try {
    prime(root, update);
    const baseline = versions(p);
    const gatedBase = baseVersions(p);
    const hingeBytes = bytes(p.hinge);
    root.userData.detachAuthoredMotion();
    assert.equal(root.userData.updateAuthoredMotion, undefined, 'detach deletes the callback');
    update(entity(), 5, {}, fightState({ simTime: 5, clock: 300 }));
    assert.deepEqual(versions(p), baseline, 'disposed guard: stale calls write and flag nothing');
    assertDelta(p, gatedBase, gated(p), 0, 'disposed guard freezes every gated mesh');
    assert.deepEqual(bytes(p.hinge), hingeBytes, 'detached arrays keep their last flagged bytes');
  } finally { root.userData.disposeIronKraken(); }
});

test('R019 slot reuse: a fresh root re-flags its first write and reproduces prior bytes', () => {
  const first = make();
  let firstBytes;
  try {
    prime(first.root, first.update);
    firstBytes = bytes(first.p.hinge);
  } finally { first.root.userData.disposeIronKraken(); }
  const second = make();
  try {
    assert.equal(second.p.hinge.instanceMatrix.version, 1,
      'fresh closure sentinels force the new root first flag (no stale elision across slots)');
    for (const m of gated(second.p)) assert.equal(m.instanceMatrix.version, 1,
      `fresh root first-flags every gated mesh: ${m.name}`);
    assert.deepEqual(bytes(second.p.hinge), firstBytes,
      'same inputs recompose byte-identical hinge matrices on the reused slot');
    prime(second.root, second.update);
    assert.equal(second.p.hinge.instanceMatrix.version, 1, 'primed second root elides as usual');
    for (const m of gated(second.p)) assert.equal(m.instanceMatrix.version, 1,
      `primed second root elides every gated mesh: ${m.name}`);
    const primedBase = baseVersions(second.p);
    const intruder = { ...entity(), id: 999 };
    second.update(intruder, 9, {}, fightState({ simTime: 9, clock: 540 }));
    assert.equal(second.p.hinge.instanceMatrix.version, 1, 'wrong-owner calls return at the id guard');
    assertDelta(second.p, primedBase, gated(second.p), 0,
      'wrong-owner calls freeze every gated mesh');
    assert.deepEqual(bytes(second.p.hinge), firstBytes, 'wrong-owner call writes nothing');
  } finally { second.root.userData.disposeIronKraken(); }
});

test('R019 device replacement precondition: elided arrays stay upload-ready and range-free', () => {
  // Vendor proof (three 0.186.1, vendored build): WebGLAttributes keeps a per-instance
  // WeakMap (vendor/three.module.js:436) rebuilt by initGLContext (:17774-83) on
  // construction AND on context restore (onContextRestore :18452-69). update() on a
  // cache miss (:718-720) creates the buffer from the current CPU array
  // (createBuffer :510-522 bufferData), so a replaced device uploads exactly the array
  // pinned here. SpaceFace's own recovery comment (renderer.js L9402-9407) relies on the
  // same fresh-cache re-upload. This test pins the CPU half: after elided frames the
  // array a fresh cache would upload is byte-identical to the last flagged upload (bytes
  // sampled; versions + updateRanges asserted across every gated mesh), with no pending
  // ranges.
  const { root, update, p } = make();
  try {
    prime(root, update);
    const baseline = versions(p);
    const gatedBase = baseVersions(p);
    const hingeBytes = bytes(p.hinge), blankBytes = bytes(p.shellBlank), shellBytes = bytes(p.shell);
    for (let step = 1; step <= 3; step++) {
      update(entity(), step / 60, {}, fightState({ simTime: step / 60, clock: step }));
      assert.equal(versions(p).hinge, baseline.hinge, `frame ${step}: no version bump to lose`);
      assertDelta(p, gatedBase, [...p.shellMeshes, p.hinge, p.shellBlank], 0,
        `frame ${step}: every shell mesh + hinge + blank elided`);
      assertDelta(p, gatedBase, p.eyes, step, `frame ${step}: every eye mesh flags with pose.time`);
      assert.deepEqual(bytes(p.hinge), hingeBytes, `frame ${step}: fresh-cache source identical`);
      assert.deepEqual(bytes(p.shellBlank), blankBytes, `frame ${step}: blank source identical`);
      assert.deepEqual(bytes(p.shell), shellBytes, `frame ${step}: shell source identical`);
      for (const mesh of [...gated(p), p.armor])
        assert.equal(mesh.instanceMatrix.updateRanges.length, 0,
          `frame ${step}: whole-array upload path only`);
    }
  } finally { root.userData.disposeIronKraken(); }
});

test('R019 mantleBlend alone flags every shell mesh with the mask unchanged; settled mantle elides', () => {
  // Derivation (ironKrakenAnimationPose): an ink_ring tell cast gives pose.mantle =
  // charge*0.24 > 0 while plates stay attached (missingShellMask 0). At dt=0 the blend
  // snaps (blend=1), so mantleBlend = 0.12 exactly; advancing frames that hold the cast
  // age (startedAt shifted with the clock) keep pose.mantle identical, so mantleBlend
  // is an exact fixed point and the shell gate must elide. A mask-only shell gate
  // (mantle term dropped) passes every other test here but fails the snap below.
  const { root, update, p } = make();
  try {
    prime(root, update);
    const gatedBase = baseVersions(p);
    const inkCast = clock => ({ id: 'r019-ink-tell', beatId: 'ink_ring', startedAt: clock - 60 });
    // ink_ring tellTicks=120 (heavy beats): age 60 => charge=smooth(.5)=.5, mantle=.12.
    // The cast stub is the live producer's shape: pose reads cast.beatId/startedAt and
    // the attack VFX tolerates a null-cast / unfired cast (no shapes read unless fired).
    update(entity(), 0, {}, fightState({ simTime: 0, clock: 0, phase: 'tell', cast: inkCast(0) }));
    assertDelta(p, gatedBase, p.shellMeshes, 1, 'mantle snap flags every shell mesh, mask unchanged');
    assertDelta(p, gatedBase, [p.shellBlank], 1, 'mantle snap flags shell blank, mask unchanged');
    assertDelta(p, gatedBase, [p.hinge], 0, 'mantle snap elides hinge pins (pure mask function)');
    const settledBase = baseVersions(p);
    const armorAtSettle = p.armor.instanceMatrix.version;
    for (let step = 1; step <= 2; step++) {
      update(entity(), step / 60, {}, fightState({ simTime: step / 60, clock: step,
        phase: 'tell', cast: inkCast(step) }));
      assertDelta(p, settledBase, [...p.shellMeshes, p.shellBlank, p.hinge], 0,
        `settled-mantle frame ${step}: shell gate elides with mantleBlend at its fixed point`);
    }
    assert.equal(p.armor.instanceMatrix.version, armorAtSettle + 2,
      'settled frames recomputed past the guard (arms flag), so elision is the gate, not the guard');
    // Cast removed at the same clock: dt=0 snaps mantleBlend .12 -> 0, shell flags again.
    update(entity(), 2 / 60, {}, fightState({ simTime: 2 / 60, clock: 2 }));
    assertDelta(p, settledBase, [...p.shellMeshes, p.shellBlank], 1,
      'mantle removal flags every shell mesh + blank, mask still unchanged');
    assertDelta(p, settledBase, [p.hinge], 0, 'mantle removal still elides hinge pins');
    const zeroBase = baseVersions(p);
    update(entity(), 3 / 60, {}, fightState({ simTime: 3 / 60, clock: 3 }));
    assertDelta(p, zeroBase, [...p.shellMeshes, p.shellBlank, p.hinge], 0,
      'advancing frame after mantle settles to 0 elides');
  } finally { root.userData.disposeIronKraken(); }
});

test('R019 charge and aperture each flag every eye mesh at fixed t under reduced motion; unchanged elides', () => {
  // Derivation (ironKrakenAnimationPose + eye gate): eye focus = IRON_KRAKEN_OPTIC_RECESS
  // + pose.charge*.036 + apertureBlend*.065 + quiet*sin(pose.time...). Under reduced
  // motion quiet=0, and at fixed t (simTime/clock 0) the time term is dead, so only the
  // charge/aperture terms can flag. An arm_rake tell cast (tellTicks 114, age 57) gives
  // charge=smooth(.5)=.5 with aperture 0; a recovery with 25 ticks remaining gives
  // release=smooth(6/9)*smooth(25/18 clamped to 1)=~.74 with charge 0, and its beatId
  // is not ink_ring so mantle stays 0. Dropping charge+aperture from the eye tuple
  // passes the time/quiet tests but fails each isolated step below. Unchanged steps
  // toggle reducedFlash (a11yKey changes, so the clock guard passes and the arms flag
  // as recompute witness) while every eye input stays identical.
  const { root, update, p } = make();
  try {
    prime(root, update);
    const gatedBase = baseVersions(p);
    const reduced = { reducedMotion: true };
    update(entity(), 0, reduced, fightState({ simTime: 0, clock: 0 }));
    assertDelta(p, gatedBase, p.eyes, 1, 'quiet flip flags every eye mesh');
    let eyeBase = baseVersions(p);
    let zeroEyeBytes = bytes(p.eye);
    let armorBase = p.armor.instanceMatrix.version;
    // Charge-only on at fixed t.
    update(entity(), 0, reduced, fightState({ simTime: 0, clock: 0, phase: 'tell',
      cast: { id: 'r019-eye-charge', beatId: 'arm_rake', startedAt: -57 } }));
    assertDelta(p, eyeBase, p.eyes, 1, 'charge>0 at fixed t flags every eye mesh');
    assertDelta(p, eyeBase, [...p.shellMeshes, p.shellBlank, p.hinge], 0,
      'charge-only frame elides shell+hinge (mantle 0, mask 0)');
    assert.equal(p.armor.instanceMatrix.version, armorBase + 1,
      'charge frame recomputed past the guard (arms flag)');
    assert.notDeepEqual(bytes(p.eye), zeroEyeBytes, 'charge moves eye focus bytes');
    // Charge-only off at fixed t, isolating the aperture step that follows.
    eyeBase = baseVersions(p); armorBase = p.armor.instanceMatrix.version;
    update(entity(), 0, reduced, fightState({ simTime: 0, clock: 0 }));
    assertDelta(p, eyeBase, p.eyes, 1, 'charge->0 at fixed t flags every eye mesh again');
    assert.equal(p.armor.instanceMatrix.version, armorBase + 1,
      'charge-off frame recomputed past the guard (arms flag)');
    // Aperture-only on at fixed t.
    eyeBase = baseVersions(p); zeroEyeBytes = bytes(p.eye);
    armorBase = p.armor.instanceMatrix.version;
    const recovery = { beatId: 'arm_rake', startedAt: -5, durationTicks: 30 };
    update(entity(), 0, reduced, fightState({ simTime: 0, clock: 0, phase: 'recovery', recovery }));
    assertDelta(p, eyeBase, p.eyes, 1, 'aperture>0 at fixed t flags every eye mesh');
    assertDelta(p, eyeBase, [...p.shellMeshes, p.shellBlank, p.hinge], 0,
      'aperture-only frame elides shell+hinge (mantle 0, mask 0)');
    assert.equal(p.armor.instanceMatrix.version, armorBase + 1,
      'aperture frame recomputed past the guard (arms flag)');
    assert.notDeepEqual(bytes(p.eye), zeroEyeBytes, 'aperture moves eye focus bytes');
    // Unchanged at fixed t: flash toggle forces the recompute, eye inputs identical.
    eyeBase = baseVersions(p); zeroEyeBytes = bytes(p.eye);
    armorBase = p.armor.instanceMatrix.version;
    update(entity(), 0, { reducedMotion: true, reducedFlash: true },
      fightState({ simTime: 0, clock: 0, phase: 'recovery', recovery }));
    assertDelta(p, eyeBase, p.eyes, 0, 'unchanged eye inputs at fixed t elide every eye mesh');
    assert.equal(p.armor.instanceMatrix.version, armorBase + 1,
      'unchanged frame recomputed past the guard (arms flag)');
    assert.deepEqual(bytes(p.eye), zeroEyeBytes, 'unchanged eye inputs keep eye bytes identical');
    // Aperture-only off at fixed t.
    eyeBase = baseVersions(p); armorBase = p.armor.instanceMatrix.version;
    update(entity(), 0, { reducedMotion: true, reducedFlash: true },
      fightState({ simTime: 0, clock: 0 }));
    assertDelta(p, eyeBase, p.eyes, 1, 'aperture->0 at fixed t flags every eye mesh again');
    assert.equal(p.armor.instanceMatrix.version, armorBase + 1,
      'aperture-off frame recomputed past the guard (arms flag)');
    // Unchanged again at fixed t.
    eyeBase = baseVersions(p); armorBase = p.armor.instanceMatrix.version;
    update(entity(), 0, reduced, fightState({ simTime: 0, clock: 0 }));
    assertDelta(p, eyeBase, p.eyes, 0, 'settled eye inputs at fixed t elide every eye mesh');
    assert.equal(p.armor.instanceMatrix.version, armorBase + 1,
      'settled frame recomputed past the guard (arms flag)');
  } finally { root.userData.disposeIronKraken(); }
});
