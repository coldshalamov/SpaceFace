// R020 (nocturne runtime trace sites) — trial shape for the four attacked call sites in
// src/render/nocturne/runtime.js, derived at packet time (20261219T000100Z):
//
//   site A  flush(): slot.light.updateMatrixWorld() per director slot
//   site B  _updatePlayerHeadlight(): light.target.updateMatrixWorld() after copying pose
//   site C  _updatePlayerHeadlight(): light.shadow.needsUpdate = true (STOP-COLD, pinned)
//   site D  flush(): preserve a due projector request after the key scheduler clears the scope flag.
//
// Sites A+B are elided in runtime.js because an existing owner already freshens the same
// matrixWorld on the same objects before any draw/shadow consumer in the live route:
// _renderPostRoute (src/render/renderer.js) calls flush(camera) and then
// updatePresentedSceneMatrices(scene) before every post route draws; the flight scene runs
// the roster branch (scene.matrixAutoUpdate/matrixWorldAutoUpdate false), whose moving set
// holds scene-direct lights and the scene-direct spot target (mounted as roots), and the
// vendored updateMatrixWorld gate (vendor/three.module.js sfTransformSignatureClean) recomposes
// exactly when position changed since the last store. prepareNocturneShadowCamera
// (src/render/nocturne/shadows.js) additionally force-walks light+target when the spot shadow
// is armed. Sites C+D stay: STOP-COLD derivations in the packet report (shared scope trigger
// written by the key-light schedule in the same frame, vendor clears after the depth pass,
// casters move independently of the lamp pose). This file pins site C cadence and site D only at requested===false (shadowCount:0).
//
// Honest seams + limits: bare NocturneRuntime on a real THREE.Scene with a stub renderer
// (the shape test/nocturne-bridge.test.mjs uses). No renderer, roster, post graph or
// WebGLShadowMap.render runs here. The existing-owner walk exercised here is
// scene.updateMatrixWorld() over the identical parent chain (scene-direct roots, scene
// identity) — the early-branch owner in updatePresentedSceneMatrices
// (src/render/presentedSceneMatrices.js, scene not in roster mode), applying the same
// per-object vendored walk to each node. Roster-branch membership (scene-direct lights and
// the spot target mounting into the moving set) is derived statically from mount() there,
// NOT exercised by this harness. Vendor needsUpdate clears are simulated by direct writes
// at the cited vendor lines. No GPU depth, frustum or pixel behaviour is asserted.
//
// Round-2 seam hardening (reviewer R020-1): every freshness assert that claims same-frame
// copying now moves/rotates the player root BETWEEN prepares and asserts after ONE prepare +
// one owner walk against the CURRENT source pose (distinctness-guarded against the previous
// pose), so a one-frame-deferred snapshot mutant lags observably instead of converging under
// prepareLit's repeated static prepares. Slot reuse already posed a moved effect through
// exactly one flush per move. Membership/visibility is pinned directly only in the windows
// each leg reaches: headlight+target (and pool slots in the lit legs) stay direct scene
// children and visible after prepare/flush, headlight+target likewise in the shadows-off
// window, every pool slot likewise after a dark flush and after reseat (round 3), and
// headlight+target in the fully-dark window and after relight-after-dark (round 4). So a
// detach/hide mutant fails in those pinned windows even where its frozen matrix would
// coincide with a static pose. Limit: a legitimately detached node SHOULD stay stale under
// the owner walk (baseline walk semantics; no consumer reads a detached node), so no
// bare-harness leg can distinguish a freeze there; the detach leg instead pins same-frame
// pose copy while detached and reattach freshening to the moved current pose.
//
// Round-3 pins (reviewer R020-1 round 2): (a) slot-reuse dark leg — after the effect goes
// dark the seated slot must STAY scene-direct+visible through the dark flush, and reseat
// must land a moved pose visible on a live slot after one flush + one owner walk, so a
// hide-when-dark mutant (`intensity==0 -> visible=false`; visible=true is set only at
// pool/director construction and the director never re-shows) dies even though its matrix
// would still freshen. (b) headlight fade leg — saturated lit lamp, then nocturne off at
// the settings seam (video.nocturne=false: headlights.update still poses the source from
// the live root, but _updatePlayerHeadlight's lit gate is false) with the root moved: ONE
// prepare must still copy the CURRENT pose while _headlightLevel>0 and intensity eases, so
// a lit-only copy-gate mutant (dropping `|| _headlightLevel > 0` at the runtime.js copy
// gate) freezes the cone direction observably; a second unlit prepare at level==0 pins the
// baseline copy-stop through the same seam (honestly reachable, no hand-set source).
//
// Round-6 pin (reviewer R020-1 round 5): playerLamp leg — a saturated lamp, then prepare's
// 5th arg playerLamp=false (the live tailNocturne seam while the marrow spot is lit) forces
// the producer source disabled and pose-frozen while _headlightLevel decays to 0; registry
// gain zeroes under the same tick, so intensity is 0 through the decay (unlike the fade
// leg's easing). After the decay loop, one extra prepare(...,false) entered at level already
// 0 with the source disabled fires an entry/pre-level-update latch-hide (every decay-loop
// prepare entered at level>0, and the relamp prepare re-enables the source before
// _updatePlayerHeadlight). Light+target stay scene-direct+visible through a flush in that
// dark window (a latch-hide gated `!source.enabled && level===0` dies at the post-update
// bottoming step or that entry-level-0 prepare; the fade leg's
// video.nocturne=false seam keeps source.enabled=true and cannot see it), then ONE relamp
// prepare(...,true) after a root move restores intensity>0, copies the CURRENT pose, and
// one owner walk lands it.
//
// Round-8 pin (reviewer R020-1 round 7): fade leg all-off entry prepare — after the
// level bottoms to 0 on the video.nocturne=false seam, ONE dt=0 prepare with
// playerLamp=false + keyOwnsShadows=true (nocturne still false) entered at level 0
// with the source disabled fires entry-gated (prepare-top args / _update entry) and
// post-update conjunctive latch-hides that the fade bottoming (entered level>0, source
// enabled), the relight (enabled restored) and the playerLamp entry prepare
// (enabled=true) all miss; level stays 0 through the step-0 update so post-update
// twins fire too. Dark-window + relight visibility asserts kill the latch (the sole
// visible=true is at construction, runtime.js:46).
//
// Round-9 pins (reviewer R020-1 round 8): (1) slot latch in the same all-off dark
// window — the fade leg asserted headlight+target only, so a director-branch latch
// gated !enabled/!shadowsEnabled (director.js:241 slot loop under
// runtime.js:148-149 enabled/shadowsEnabled=false, re-run by flush's director
// update) survived; assertSlotsSceneDirect after that flush kills it (slot
// visible=true is construction-only: dynamicLightPool.js:46, director.js:93).
// (2) keyOwns+dt>0 latch — the round-8 all-off prepare above was the file's sole
// keyOwnsShadows=true call (every other prepare omits the 6th arg, default false
// at runtime.js:137) and it ran dt=0, so a latch gated
// keyOwnsShadows && dt>0 && level===0 never fired; ONE prepare(0.25,...,true,true)
// entered at level 0 with video.nocturne still false, before the relight seam is
// deleted, fires it (playerLamp=true per tailNocturne, renderer.js:2560-2562:
// !(marrowSpot lit) — this harness has no marrow spot, so true). Level stays 0
// through the step, and the existing flush + relight asserts kill the latch.
//
// Round-10 pins (reviewer R020-1 round 9): (1) slot latch en1&&!sh — the transition
// shadows-off prepare was the file's only en1/sh0 prepare (enabled at runtime.js:148,
// shadowsEnabled=false at :149 via nocturneShadows=false) and asserted headlight+target
// only and never flushed, so a slot hide gated enabled&&!shadowEnabled survived at
// prepare-top/mid, in the director slot loop (director.js:241, run by the prepare's
// director.update at runtime.js:177) and in flush (stored _directorOptions from
// runtime.js:175, re-run at :242). That leg now assertSlotsSceneDirect after the
// prepare and again after a flush in the same window, before the owner walk; slot
// visible=true is construction-only (dynamicLightPool.js:46, director.js:93) and
// nothing re-shows. (2) headlight latch !playerLamp&&!shadowsEnabled&&dt>0&&level===0
// — prior legs split the tuple (all-off PL0/sh0 ran dt=0; keyOwns dt>0 ran PL1;
// playerLamp PL0/dt>0 ran sh1). The playerLamp test now runs ONE
// prepare(0.25,...,false,true) entered at level 0 with nocturneShadows=false also
// set, so every sh0 reading holds at once (6th arg keyOwnsShadows=true per
// tailNocturne renderer.js:2560-2562 !!foundrySet, the settings flag, and
// shadowsEnabled=false at runtime.js:149), PL0 per the same tailNocturne lines
// !(marrowSpot lit) forcing source.enabled=false (headlightSources.js:100-102),
// dt/step>0 with level 0 at both entry and post-update (runtime.js:200-202).
// assertSceneDirect brackets the following flush (stored en1/sh0 opts from
// runtime.js:175, used at :242), killing prepare-top/mid, _update entry/post
// and flush-stored placements; headlight visible=true is construction-only
// (runtime.js:46). Census update: pool slots are now also pinned scene-direct+
// visible in the en1/sh0 shadows-off window (prepare and flush seams), and
// headlight+target also in the PL0/sh0/dt>0/level0 window (prepare and flush seams).
//
// Round-11 pin (reviewer R020-1 round 10): headlight latch
// !enabled && !source.enabled && dt>0 && level===0 — prior legs split the tuple
// (fade all-off en0/PL0 ran dt=0; fade keyOwns en0/dt>0/level0 ran PL1 with the
// source re-enabled; playerLamp decay/entry and the round-10 PL0/sh0 prepare ran
// en1 with video.nocturne unset), so a latch requiring all four never fired. The
// fade leg now runs ONE prepare(0.25,...,false,true) entered at level 0 before
// the relight seam deletes video.nocturne, with video.nocturne=false still set
// and video.nocturneShadows=false also set, so every en0/sh0 reading holds at
// once (derived enabled=false at runtime.js:148, shadowsEnabled=false at :149
// via keyOwnsShadows=true + enabled=false + the settings flag, stored opts at
// :175; PL0 per tailNocturne renderer.js:2560-2562 !(marrowSpot lit) forcing
// source.enabled=false at headlightSources.js:100-102; dt/step>0 at :139 with
// level 0 at entry and post-update :202). assertSceneDirect +
// assertSlotsSceneDirect bracket the following flush (stored en0/sh0 at :175
// used at :242), killing prepare-top/mid, _update entry/post and flush-stored
// placements; headlight visible=true is construction-only (runtime.js:46).
// Census update: headlight+target and pool slots are now also pinned
// scene-direct+visible in the en0/PL0/sh0/dt>0/level0 window (prepare and
// flush seams).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { NocturneRuntime } from '../src/render/nocturne/runtime.js';
import { nocturneForScene } from '../src/render/nocturne/bridge.js';

function harness() {
  const scene = new THREE.Scene();
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 10, z: -5 }, radius: 8,
    hull: 100, hullMax: 100, vel: { x: 0, z: 0 }, data: {}, flags: {} };
  const state = { mode: 'flight', simTime: 0, playerId: 1,
    entities: new Map([[1, player]]), entityList: [player],
    settings: { video: {}, accessibility: {} }, render: { scene } };
  const renderer = { shadowMap: { enabled: false, needsUpdate: false }, toneMappingExposure: 1 };
  const runtime = new NocturneRuntime({ scene, renderer, state });
  const camera = new THREE.PerspectiveCamera(60, 1.6, 1, 2000);
  camera.position.set(0, 120, 180); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
  const root = new THREE.Object3D();
  root.position.set(10, 0, -5);
  scene.add(root);
  const meshes = new Map([[1, root]]);
  const membrane = { toLocal(source, out) { out.x = source.x; out.z = source.z; return out; } };
  return { scene, state, renderer, runtime, camera, root, meshes, membrane, player };
}

// Count updateMatrixWorld calls on one object via an own-property wrapper (the vendored
// scene/roster walks resolve this same property per node).
function countWalks(object) {
  const counter = { count: 0 };
  const original = object.updateMatrixWorld.bind(object);
  object.updateMatrixWorld = (force) => { counter.count++; return original(force); };
  return counter;
}

function wrapRuntimeWalks(runtime) {
  return {
    target: countWalks(runtime.playerHeadlight.target),
    headlight: countWalks(runtime.playerHeadlight),
    slots: runtime.pointLights.map((light) => countWalks(light)),
  };
}

function resetWalks(walks) {
  walks.target.count = 0;
  walks.headlight.count = 0;
  for (const slot of walks.slots) slot.count = 0;
}

function slotWalkTotal(walks) {
  return walks.slots.reduce((sum, counter) => sum + counter.count, 0);
}

// Count needsUpdate writes on a light shadow via an accessor seam on the instance.
function countShadowWrites(light) {
  const shadow = light.shadow;
  const counter = { writes: 0, trueWrites: 0 };
  let stored = shadow.needsUpdate;
  Object.defineProperty(shadow, 'needsUpdate', {
    configurable: true, enumerable: true,
    get: () => stored,
    set: (value) => { stored = value; counter.writes++; if (value === true) counter.trueWrites++; },
  });
  return counter;
}

// Vendor clear after a depth render of this light (vendor/three.module.js WebGLShadowMap
// sets shadow.needsUpdate = false per rendered light; the scope flag is cleared likewise).
function simulateVendorLightClear(light) { light.shadow.needsUpdate = false; }

function worldTranslation(object) {
  const e = object.matrixWorld.elements;
  return [e[12], e[13], e[14]];
}

function playerSource(runtime, state) {
  const row = runtime.headlights.rows.find((entry) => entry.entity && entry.entity.id === state.playerId);
  return row?.source || null;
}

// Plain-array copies of the live producer pose: headlightSources.update mutates the source
// vectors in place each prepare, so a retained reference would track the NEXT pose too.
function sourcePose(runtime, state) {
  const source = playerSource(runtime, state);
  assert.ok(source, 'live headlight producer seated the player source');
  return { position: source.position.toArray(), target: source.target.toArray() };
}

// Distinct per-prepare source poses: the harness root has a parent, so the producer derives
// the source from root.position + root quaternion forward on every prepare
// (headlightSources.js pose loop). Moving/rotating it between two prepares therefore changes
// the very next source, which is what makes a deferred snapshot lag observably.
function movePlayerRoot(h, x, z, yaw) {
  h.root.position.set(x, h.root.position.y, z);
  h.root.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
}

function assertSceneDirect(scene, object, label) {
  assert.equal(object.parent, scene, `${label} stays a direct scene child (existing-owner membership)`);
  assert.equal(object.visible, true, `${label} stays visible (no hide-freeze)`);
}

function assertSlotsSceneDirect(scene, lights) {
  for (let i = 0; i < lights.length; i++) assertSceneDirect(scene, lights[i], `pool slot ${i}`);
}

function worldDirection(light) {
  const target = worldTranslation(light.target);
  const origin = worldTranslation(light);
  return target.map((value, i) => value - origin[i]);
}

function poseDirection(pose) {
  return pose.target.map((value, i) => value - pose.position[i]);
}

function prepareLit(h) {
  for (let i = 0; i < 8; i++) {
    h.runtime.prepare(0.25, h.camera, h.membrane, h.meshes);
    if (h.runtime.playerHeadlight.intensity > 0) return;
  }
  assert.fail('player headlight never lit under live prepare producers');
}

test('first draw: prepare copies the target pose with zero target walks; the existing scene walk freshens it', () => {
  const h = harness();
  const walks = wrapRuntimeWalks(h.runtime);
  const target = h.runtime.playerHeadlight.target;
  assert.equal(target.parent, h.scene, 'target is a direct scene child (existing-owner proof parent)');
  assert.equal(target.matrixAutoUpdate, true, 'target matrixAutoUpdate stays default-on');

  prepareLit(h);

  assert.equal(walks.target.count, 0, 'site B walk elided: prepare performs no target walk');
  const source = playerSource(h.runtime, h.state);
  assert.ok(source, 'live headlight producer seated the player source');
  assert.deepEqual(target.position.toArray(), source.target.toArray(), 'pose copy still happens in prepare');
  assert.deepEqual(worldTranslation(target), [0, 0, 0],
    'matrixWorld deferred: still identity until the existing owner walks');
  assert.ok(h.runtime.playerHeadlight.intensity > 0, 'lamp lit through the live producer');
  assert.equal(h.runtime.playerHeadlight.shadow.needsUpdate, true, 'site C trigger retained (STOP-COLD pin)');

  h.scene.updateMatrixWorld();
  assert.ok(walks.target.count >= 1, 'existing owner walk reached the target');
  assert.deepEqual(worldTranslation(target), target.position.toArray(),
    'owner walk recomposes the copied pose (signature-dirty gate)');

  // Moved-source leg (kills the one-frame-deferred snapshot mutant): prepareLit above ran
  // repeated static prepares, under which a deferred pose converges by the second prepare.
  // Move the source, then ONE prepare must copy the CURRENT pose and ONE owner walk must
  // land it; a mutant applying last frame's snapshot keeps the previous pose observably.
  const light = h.runtime.playerHeadlight;
  const previous = sourcePose(h.runtime, h.state);
  movePlayerRoot(h, 44, 19, 0.8);
  resetWalks(walks);
  h.runtime.prepare(0.25, h.camera, h.membrane, h.meshes);
  assert.equal(walks.target.count, 0, 'moved prepare: still no target walk from runtime sites');
  assert.equal(walks.headlight.count, 0, 'moved prepare: still no headlight walk from runtime sites');
  assert.equal(slotWalkTotal(walks), 0, 'moved prepare: still no slot walks');
  const current = sourcePose(h.runtime, h.state);
  assert.notDeepEqual(current.target, previous.target, 'moved leg actually changed the source target');
  assert.notDeepEqual(current.position, previous.position, 'moved leg actually changed the source position');
  assert.deepEqual(target.position.toArray(), current.target, 'one prepare copies the CURRENT source target');
  assert.deepEqual(light.position.toArray(), current.position, 'one prepare copies the CURRENT source position');
  assert.deepEqual(worldTranslation(target), previous.target,
    'matrixWorld still holds the previous pose until the existing owner walks');
  assertSceneDirect(h.scene, target, 'headlight target');
  assertSceneDirect(h.scene, light, 'player headlight');
  assertSlotsSceneDirect(h.scene, h.runtime.pointLights);
  h.scene.updateMatrixWorld();
  assert.deepEqual(worldTranslation(target), current.target,
    'one owner walk lands the CURRENT pose, not the previous frame snapshot');
  assert.deepEqual(worldTranslation(light), current.position,
    'one owner walk lands the current lamp position');
  assert.deepEqual(worldDirection(light), poseDirection(current),
    'live cone direction follows the current source, not the deferred snapshot');
  h.runtime.dispose({ disposeGpu: false });
});

test('unchanged frame: zero walks in prepare/flush, identical matrices after owner walk, shadow triggers pinned', () => {
  const h = harness();
  prepareLit(h);
  h.scene.updateMatrixWorld();
  const walks = wrapRuntimeWalks(h.runtime);
  const shadowWrites = countShadowWrites(h.runtime.playerHeadlight);
  const light = h.runtime.playerHeadlight;
  const target = light.target;
  const source = playerSource(h.runtime, h.state);
  const poseBefore = [source.position.toArray(), source.target.toArray()];
  const targetMatrixBefore = target.matrixWorld.elements.slice();

  simulateVendorLightClear(light);
  shadowWrites.trueWrites = 0;
  resetWalks(walks);

  h.runtime.prepare(0.25, h.camera, h.membrane, h.meshes);
  assert.equal(walks.target.count, 0, 'unchanged prepare: no target walk');
  assert.equal(walks.headlight.count, 0, 'unchanged prepare: no headlight walk from runtime sites');
  assert.equal(slotWalkTotal(walks), 0, 'unchanged prepare: no slot walks');
  assert.deepEqual([source.position.toArray(), source.target.toArray()], poseBefore,
    'producer pose is identical this frame');
  assert.equal(shadowWrites.trueWrites, 1,
    'site C pinned: trigger reissued even at identical lamp pose (casters move independently)');

  resetWalks(walks);
  h.renderer.shadowMap.needsUpdate = false; // the solar map did not refresh this frame
  h.runtime.flush(h.camera);
  assert.equal(slotWalkTotal(walks), 0, 'site A walk elided: flush performs no slot walks');
  assert.equal(h.renderer.shadowMap.enabled, true, 'flush still publishes shadowMap.enabled');
  assert.equal(h.renderer.shadowMap.needsUpdate, true,
    'site D keeps a due projector map live even when the point pool has no depth requests');
  assert.equal(h.runtime.director.shadowBudget.records.length, 0,
    'live pool director carries zero spot shadow records (shadowCount 0)');
  assert.equal(h.runtime.director.shadowBudget.requested, false, 'budget requested stays false with no records');
  const slotPosAfterFlush = h.runtime.pointLights.map((slot) => slot.position.toArray());

  h.scene.updateMatrixWorld();
  assert.deepEqual(target.matrixWorld.elements.slice(), targetMatrixBefore,
    'owner walk reproduces the identical target matrixWorld');
  for (let i = 0; i < h.runtime.pointLights.length; i++) {
    assert.deepEqual(worldTranslation(h.runtime.pointLights[i]), slotPosAfterFlush[i],
      'owner walk lands exactly the positions flush posed');
  }
  assertSceneDirect(h.scene, target, 'headlight target');
  assertSceneDirect(h.scene, light, 'player headlight');
  assertSlotsSceneDirect(h.scene, h.runtime.pointLights);

  // Moved-source leg: the identical-pose asserts above cannot see a deferred snapshot
  // (previous == current by construction). One prepare after a root move must copy the
  // CURRENT pose and one owner walk must land it.
  const previousPose = sourcePose(h.runtime, h.state);
  movePlayerRoot(h, -31, 27, -1.1);
  resetWalks(walks);
  h.runtime.prepare(0.25, h.camera, h.membrane, h.meshes);
  assert.equal(walks.target.count, 0, 'moved prepare after unchanged frame: no target walk');
  assert.equal(slotWalkTotal(walks), 0, 'moved prepare after unchanged frame: no slot walks');
  const movedPose = sourcePose(h.runtime, h.state);
  assert.notDeepEqual(movedPose.target, previousPose.target, 'moved leg actually changed the source target');
  assert.deepEqual(target.position.toArray(), movedPose.target, 'one prepare copies the CURRENT source target');
  assert.deepEqual(light.position.toArray(), movedPose.position, 'one prepare copies the CURRENT source position');
  h.scene.updateMatrixWorld();
  assert.deepEqual(worldTranslation(target), movedPose.target, 'one owner walk lands the CURRENT target pose');
  assert.deepEqual(worldTranslation(light), movedPose.position, 'one owner walk lands the CURRENT lamp position');
  h.runtime.dispose({ disposeGpu: false });
});

test('transition: shadows off keeps the lamp lit with no shadow trigger; shadows back on re-arms it', () => {
  const h = harness();
  prepareLit(h);
  const walks = wrapRuntimeWalks(h.runtime);
  const shadowWrites = countShadowWrites(h.runtime.playerHeadlight);
  const light = h.runtime.playerHeadlight;

  // Moved source in the shadows-off window: a mutant that detaches/hides the target (or
  // defers its pose) while shadows are off now fails three ways — parentage/visibility
  // pin, same-frame copy of the CURRENT pose, and owner-walk freshening to that pose —
  // instead of passing against an already-current static matrix.
  const previousOffPose = sourcePose(h.runtime, h.state);
  movePlayerRoot(h, 58, -34, 2.0);
  h.state.settings.video.nocturneShadows = false;
  simulateVendorLightClear(light);
  shadowWrites.trueWrites = 0;
  resetWalks(walks);
  h.runtime.prepare(0.25, h.camera, h.membrane, h.meshes);
  assert.equal(h.runtime.shadowsEnabled, false, 'prepare recomputed shadowsEnabled from settings');
  assert.equal(light.shadow.intensity, 0, 'shadow contribution muted while lamp stays on');
  assert.ok(light.intensity > 0, 'spot lamp itself remains lit without shadows');
  assert.equal(shadowWrites.trueWrites, 0, 'site C trigger not issued while shadows are off');
  assert.equal(walks.target.count, 0, 'no target walk during the transition prepare');
  const offPose = sourcePose(h.runtime, h.state);
  assert.notDeepEqual(offPose.target, previousOffPose.target, 'shadows-off leg actually moved the source target');
  assert.notDeepEqual(offPose.position, previousOffPose.position, 'shadows-off leg actually moved the source position');
  assert.deepEqual(light.target.position.toArray(), offPose.target,
    'shadows-off prepare copies the CURRENT moved target pose same-frame');
  assert.deepEqual(light.position.toArray(), offPose.position,
    'shadows-off prepare copies the CURRENT moved lamp position same-frame');
  assertSceneDirect(h.scene, light.target, 'headlight target while shadows off');
  assertSceneDirect(h.scene, light, 'player headlight while shadows off');
  // Round-10 slot pin en1&&!sh (reviewer R020-1 round 9): this shadows-off prepare is
  // the file's only en1/sh0 prepare — enabled=true (runtime.js:148: this.enabled &&
  // video.nocturne !== false, nocturne unset here) with shadowsEnabled=false (:149:
  // !keyOwnsShadows && enabled && video.nocturneShadows !== false, the flag set just
  // above; the 6th arg omits to false at :137). It already ran director.update at :177
  // with direct.enabled=true/shadowEnabled=false (:175-177) into the slot loop at
  // director.js:241, but this leg asserted headlight+target only, so a slot hide gated
  // enabled&&!shadowEnabled at prepare-top (args/settings in scope), prepare-mid
  // (derived enabled/shadowsEnabled fresh at :148-149) or in that director run survived.
  // Assert the slots now, at the prepare seam, then flush (below) and assert again.
  assert.equal(h.runtime.enabled, true, 'shadows-off seam reached: enabled stays true (en1)');
  assertSlotsSceneDirect(h.scene, h.runtime.pointLights);
  // Flush in the same en1/sh0 window, before the owner walk exactly as the live route
  // runs it: flush(camera) re-runs director.update(0, camera, _directorOptions) at
  // runtime.js:242 with the stored opts from the prepare above (:175:
  // enabled=true, shadowEnabled=false), so a flush-placed or flush-director slot hide
  // gated on those stored opts fires here where no prior flush ever ran en1/sh0 (the
  // fade dark flush stored en0/sh0, every other flush stored en1/sh1). Slot
  // visible=true is construction-only (dynamicLightPool.js:46, director.js:93) and
  // nothing re-shows, so this second assert kills the flush placement and the prepare
  // placements persist into it as well. Headlight pose asserts above/below are
  // untouched: flush does not pose the headlight or its target.
  h.runtime.flush(h.camera);
  assertSlotsSceneDirect(h.scene, h.runtime.pointLights);
  assert.equal(h.runtime.shadowsEnabled, false, 'shadows-off window still sh0 after the en1/sh0 flush');
  h.scene.updateMatrixWorld();
  assert.deepEqual(worldTranslation(light.target), offPose.target,
    'owner walk freshens the target to the CURRENT pose in the shadows-off transition too');
  assert.deepEqual(worldTranslation(light), offPose.position,
    'owner walk freshens the lamp to the CURRENT pose while shadows are off');
  assert.deepEqual(worldDirection(light), poseDirection(offPose),
    'live cone direction follows the current source while shadows are off');

  const previousOnPose = sourcePose(h.runtime, h.state);
  movePlayerRoot(h, -12, 63, -0.6);
  h.state.settings.video.nocturneShadows = true;
  shadowWrites.trueWrites = 0;
  h.runtime.prepare(0.25, h.camera, h.membrane, h.meshes);
  assert.equal(light.shadow.intensity, 1, 'shadow contribution restored');
  assert.equal(shadowWrites.trueWrites, 1, 'site C trigger re-armed on transition back');
  const onPose = sourcePose(h.runtime, h.state);
  assert.notDeepEqual(onPose.target, previousOnPose.target, 'shadows-back-on leg actually moved the source target');
  assert.deepEqual(light.target.position.toArray(), onPose.target,
    'shadows-back-on prepare copies the CURRENT moved target pose same-frame');
  assert.deepEqual(light.position.toArray(), onPose.position,
    'shadows-back-on prepare copies the CURRENT moved lamp position same-frame');
  assertSceneDirect(h.scene, light.target, 'headlight target when shadows return');
  assertSceneDirect(h.scene, light, 'player headlight when shadows return');
  h.scene.updateMatrixWorld();
  assert.deepEqual(worldTranslation(light.target), onPose.target,
    'owner walk freshens the target to the CURRENT pose when shadows return');
  assert.deepEqual(worldTranslation(light), onPose.position,
    'owner walk freshens the lamp to the CURRENT pose when shadows return');
  h.runtime.dispose({ disposeGpu: false });
});

test('detach: a removed target is not freshened and has no consumer; reattach restores owner freshening', () => {
  const h = harness();
  prepareLit(h);
  h.scene.updateMatrixWorld();
  const walks = wrapRuntimeWalks(h.runtime);
  const light = h.runtime.playerHeadlight;
  const target = light.target;
  const stale = worldTranslation(target);

  const previousPose = sourcePose(h.runtime, h.state);
  target.removeFromParent();
  assert.equal(target.parent, null, 'target detached from the scene graph');
  movePlayerRoot(h, 40, -5, 0.7);
  resetWalks(walks);
  h.runtime.prepare(0.25, h.camera, h.membrane, h.meshes);
  assert.equal(walks.target.count, 0, 'prepare on a detached target performs no walk and does not throw');
  const detachedPose = sourcePose(h.runtime, h.state);
  assert.notDeepEqual(detachedPose.target, previousPose.target, 'detach leg actually moved the source target');
  assert.notDeepEqual(target.position.toArray(), stale, 'pose copy still tracks the moved source');
  assert.deepEqual(target.position.toArray(), detachedPose.target,
    'pose copy tracks the CURRENT moved source same-frame even while detached (no pose-freeze, no deferred snapshot)');
  assert.deepEqual(light.position.toArray(), detachedPose.position,
    'lamp position copy tracks the CURRENT moved source same-frame while detached');
  h.scene.updateMatrixWorld();
  // Baseline semantics, stated limit: the owner walk cannot reach a detached node, so its
  // matrixWorld SHOULD stay stale here — a freeze mutant is indistinguishable in this
  // window by construction (no consumer reads a detached node). What kills freeze/defer
  // mutants is the same-frame copy pin above plus reattach freshening below.
  assert.deepEqual(worldTranslation(target), stale,
    'detached target keeps its stale matrix (limit: no draw consumer reads a detached node)');

  h.scene.add(target);
  assertSceneDirect(h.scene, target, 'reattached target');
  assertSceneDirect(h.scene, light, 'player headlight');
  h.scene.updateMatrixWorld();
  assert.deepEqual(worldTranslation(target), target.position.toArray(),
    'reattached target is freshened by the existing owner walk');
  assert.deepEqual(worldTranslation(target), detachedPose.target,
    'reattached target lands the CURRENT moved pose, not the detached-era stale matrix');
  assert.deepEqual(worldTranslation(light), detachedPose.position,
    'reattached walk lands the CURRENT moved lamp position');
  assert.deepEqual(worldDirection(light), poseDirection(detachedPose),
    'live cone direction follows the current source after reattach');
  h.runtime.dispose({ disposeGpu: false });
});

test('slot reuse: flush poses the seated slot with zero slot walks; owner walk lands the new position on the same light', () => {
  const h = harness();
  const walks = wrapRuntimeWalks(h.runtime);
  const effect = h.runtime.createLight('fixture:r020-reuse', 'point', { priority: 3 });
  effect.position.set(10, 8, 0);
  effect.intensity = 8000;

  resetWalks(walks);
  h.runtime.flush(h.camera);
  assert.equal(slotWalkTotal(walks), 0, 'site A walk elided inside flush');
  const seated = h.runtime.pointLights.find((light) => light.intensity > 0);
  assert.ok(seated, 'flush seated the logical effect on a pool point through director.update');
  assert.deepEqual(seated.position.toArray(), [10, 8, 0], 'director posed the slot position in flush');
  assertSlotsSceneDirect(h.scene, h.runtime.pointLights);
  h.scene.updateMatrixWorld();
  assert.deepEqual(worldTranslation(seated), [10, 8, 0], 'owner walk lands the seated pose in matrixWorld');

  effect.position.set(-20, 8, 5);
  resetWalks(walks);
  h.runtime.flush(h.camera);
  assert.equal(slotWalkTotal(walks), 0, 'reuse flush also performs no slot walk');
  assert.ok(seated.intensity > 0, 'same slot light retained the seat across the move');
  assert.deepEqual(seated.position.toArray(), [-20, 8, 5], 'reused slot reposed to the moved source');
  assertSlotsSceneDirect(h.scene, h.runtime.pointLights);
  h.scene.updateMatrixWorld();
  assert.deepEqual(worldTranslation(seated), [-20, 8, 5], 'owner walk lands the reused pose');

  effect.intensity = 0;
  resetWalks(walks);
  h.runtime.flush(h.camera);
  assert.equal(slotWalkTotal(walks), 0, 'dark flush performs no slot walks');
  assert.equal(walks.headlight.count, 0, 'dark flush performs no headlight walk');
  assert.equal(walks.target.count, 0, 'dark flush performs no target walk');
  assert.equal(seated.intensity, 0, 'slot dims when its source goes dark (pose irrelevant at zero intensity)');
  // Hide-when-dark pin (mutant: intensity==0 -> visible=false): the dimmed slot must stay
  // scene-direct AND visible in the dark window itself, not only while seated lit.
  assertSlotsSceneDirect(h.scene, h.runtime.pointLights);
  assert.equal(seated.visible, true, 'dimmed seated slot stays visible in the dark window (hide-when-dark mutant pin)');
  // Headlight too: this flush runs at headlight intensity 0 (never lit here), so a
  // flush-relocated hide-at-zero on the headlight dies here, not only on pool slots.
  assertSceneDirect(h.scene, h.runtime.playerHeadlight, 'player headlight after slot-test dark flush');

  // Reseat leg: the same logical effect lights again at a NEW position after the dark gap.
  // One flush must seat+pose it on a live slot and that slot must be visible — pool/director
  // construction is the sole visible=true site and the director never re-shows, so a
  // hide-when-dark slot stays dead here even though the owner walk still freshens its
  // matrixWorld. An intensity-only or matrix-only assert cannot see that corpse.
  effect.position.set(33, 8, -14);
  effect.intensity = 8000;
  resetWalks(walks);
  h.runtime.flush(h.camera);
  assert.equal(slotWalkTotal(walks), 0, 'reseat flush performs no slot walks');
  assert.equal(walks.headlight.count, 0, 'reseat flush performs no headlight walk');
  assert.equal(walks.target.count, 0, 'reseat flush performs no target walk');
  const reseated = h.runtime.pointLights.find((light) => light.intensity > 0);
  assert.ok(reseated, 'one flush reseats the relit effect on a pool point after the dark gap');
  assert.equal(reseated.visible, true, 'reseated slot is visible after the dark gap (no hide-when-dark residue)');
  assert.equal(seated.visible, true, 'originally seated slot is visible after reseat');
  assertSlotsSceneDirect(h.scene, h.runtime.pointLights);
  assert.deepEqual(reseated.position.toArray(), [33, 8, -14], 'reseat flush poses the moved source in one flush');
  h.scene.updateMatrixWorld();
  assert.deepEqual(worldTranslation(reseated), [33, 8, -14], 'owner walk lands the reseated pose after one flush');
  assert.equal(reseated.visible, true, 'reseated slot stays visible after the owner walk');
  h.runtime.dispose({ disposeGpu: false });
});

test('device replacement: a new runtime generation on the same scene poses and freshens with zero runtime walks', () => {
  const h = harness();
  prepareLit(h);
  const oldLight = h.runtime.playerHeadlight;
  const oldTarget = oldLight.target;
  h.runtime.dispose({ disposeGpu: false });
  assert.equal(nocturneForScene(h.scene), null, 'old generation unbound from the scene');
  assert.equal(oldLight.parent, null, 'old headlight detached at dispose');
  assert.equal(oldTarget.parent, null, 'old target detached at dispose');

  const renderer2 = { shadowMap: { enabled: false, needsUpdate: false }, toneMappingExposure: 1 };
  const runtime2 = new NocturneRuntime({ scene: h.scene, renderer: renderer2, state: h.state });
  const walks = wrapRuntimeWalks(runtime2);
  assert.notEqual(runtime2.playerHeadlight, oldLight, 'replacement generation owns fresh light objects');
  assert.equal(runtime2.pointLights.length, 2, 'replacement pool recreated its two point slots');

  resetWalks(walks);
  prepareLit({ runtime: runtime2, camera: h.camera, membrane: h.membrane, meshes: h.meshes });
  runtime2.flush(h.camera);
  assert.equal(walks.target.count, 0, 'replacement prepare/flush performed no target walk');
  assert.equal(slotWalkTotal(walks), 0, 'replacement flush performed no slot walks');

  const source = playerSource(runtime2, h.state);
  assert.deepEqual(runtime2.playerHeadlight.target.position.toArray(), source.target.toArray(),
    'replacement generation copies the live pose');
  h.scene.updateMatrixWorld();
  assert.deepEqual(worldTranslation(runtime2.playerHeadlight.target),
    runtime2.playerHeadlight.target.position.toArray(),
    'first owner walk of the new generation freshens its target');
  assertSceneDirect(h.scene, runtime2.playerHeadlight, 'replacement headlight');
  assertSceneDirect(h.scene, runtime2.playerHeadlight.target, 'replacement target');
  assertSlotsSceneDirect(h.scene, runtime2.pointLights);

  // Moved-source leg: prepareLit above looped static prepares for the new generation, under
  // which a deferred snapshot converges. One prepare after a root move must copy the CURRENT
  // pose and one owner walk must land it, still with zero runtime walks.
  const previous = sourcePose(runtime2, h.state);
  movePlayerRoot(h, 73, 41, 1.9);
  resetWalks(walks);
  runtime2.prepare(0.25, h.camera, h.membrane, h.meshes);
  assert.equal(walks.target.count, 0, 'replacement moved prepare: no target walk');
  assert.equal(slotWalkTotal(walks), 0, 'replacement moved prepare: no slot walks');
  const current = sourcePose(runtime2, h.state);
  assert.notDeepEqual(current.target, previous.target, 'replacement moved leg actually changed the source target');
  assert.deepEqual(runtime2.playerHeadlight.target.position.toArray(), current.target,
    'replacement generation copies the CURRENT moved target pose in one prepare');
  assert.deepEqual(runtime2.playerHeadlight.position.toArray(), current.position,
    'replacement generation copies the CURRENT moved lamp position in one prepare');
  h.scene.updateMatrixWorld();
  assert.deepEqual(worldTranslation(runtime2.playerHeadlight.target), current.target,
    'one owner walk lands the CURRENT moved pose for the new generation');
  assert.deepEqual(worldTranslation(runtime2.playerHeadlight), current.position,
    'one owner walk lands the CURRENT moved lamp position for the new generation');
  runtime2.dispose({ disposeGpu: false });
});

test('fade-out: unlit-after-lit lamp keeps copying the current pose while level>0, then stops copying at level 0', () => {
  const h = harness();
  prepareLit(h);
  // Saturate the fade level first: at the harness 0.25s step each lit prepare advances
  // level by step/fadeSeconds (0.25/0.35), so prepareLit alone (exit at first intensity>0)
  // leaves level<1 and a single unlit step would bottom out at 0 — no fade window to pin.
  // _headlightLevel is read directly as the seam guard so a saturation slip fails loudly
  // here instead of silently vacating the leg below.
  for (let i = 0; i < 8 && h.runtime._headlightLevel < 1; i++) {
    h.runtime.prepare(0.25, h.camera, h.membrane, h.meshes);
  }
  assert.equal(h.runtime._headlightLevel, 1, 'lamp saturated to level 1 before the fade leg');
  const walks = wrapRuntimeWalks(h.runtime);
  const light = h.runtime.playerHeadlight;
  const target = light.target;
  const fullIntensity = light.intensity;
  assert.ok(fullIntensity > 0, 'saturated lamp is at full intensity before fade-out');

  // Unlit-after-lit seam (honest live route, no hand-set source): video.nocturne=false makes
  // prepare's enabled=false, so _updatePlayerHeadlight's lit gate is false while
  // headlights.update still poses the source from the live root (its source.enabled is
  // powered/playerLamp-gated, not nocturne-gated). Dropping source.gain instead (e.g.
  // powerLevel=0) would zero the intensity formula's gain factor and could not show the
  // cone still easing; dropping source.enabled/playerLamp would freeze the source pose in
  // headlights.update itself and make the copy gate indistinguishable. This seam keeps the
  // source moving honestly while level decays by one 0.25/0.35 step to ~0.286 (>0).
  const previous = sourcePose(h.runtime, h.state);
  movePlayerRoot(h, -47, -18, -2.2);
  h.state.settings.video.nocturne = false;
  resetWalks(walks);
  h.runtime.prepare(0.25, h.camera, h.membrane, h.meshes);
  assert.equal(walks.target.count, 0, 'fade-out prepare performs no target walk');
  assert.equal(walks.headlight.count, 0, 'fade-out prepare performs no headlight walk');
  assert.equal(slotWalkTotal(walks), 0, 'fade-out prepare performs no slot walks');
  assert.ok(h.runtime._headlightLevel > 0 && h.runtime._headlightLevel < 1,
    'one unlit step leaves level in the fade window (0,1)');
  const faded = sourcePose(h.runtime, h.state);
  assert.notDeepEqual(faded.target, previous.target, 'fade leg actually moved the source target between prepares');
  assert.notDeepEqual(faded.position, previous.position, 'fade leg actually moved the source position between prepares');
  // Lit-only copy-gate mutant pin: dropping `|| _headlightLevel > 0` at the runtime copy
  // gate skips both copies while lit==false, freezing cone position+direction at the
  // previous pose even though intensity (separate gate) still eases.
  assert.deepEqual(target.position.toArray(), faded.target,
    'fade-out prepare copies the CURRENT source target while level>0 although unlit');
  assert.deepEqual(light.position.toArray(), faded.position,
    'fade-out prepare copies the CURRENT source position while level>0 although unlit');
  assert.ok(light.intensity > 0, 'intensity still easing (nonzero) during fade-out');
  assert.ok(light.intensity < fullIntensity, 'intensity eased below the saturated level during fade-out');
  assertSceneDirect(h.scene, target, 'headlight target during fade-out');
  assertSceneDirect(h.scene, light, 'player headlight during fade-out');
  h.scene.updateMatrixWorld();
  assert.deepEqual(worldTranslation(target), faded.target,
    'one owner walk lands the CURRENT fade-out target pose');
  assert.deepEqual(worldTranslation(light), faded.position,
    'one owner walk lands the CURRENT fade-out lamp position');
  assert.deepEqual(worldDirection(light), poseDirection(faded),
    'cone direction follows the CURRENT pose during fade-out, not the frozen lit pose');

  // Level==0 baseline through the same seam: a second unlit step bottoms the level out.
  // The source still poses honestly from the moved root, but the copy gate (lit ||
  // level>0) is now closed, so lamp pose/intensity keep the last fade pose/dark — the
  // documented stop this leg's window exists between.
  movePlayerRoot(h, 25, 44, 1.4);
  resetWalks(walks);
  h.runtime.prepare(0.25, h.camera, h.membrane, h.meshes);
  assert.equal(walks.target.count, 0, 'dark prepare performs no target walk');
  assert.equal(h.runtime._headlightLevel, 0, 'second unlit step completes the fade to level 0');
  assert.equal(light.intensity, 0, 'lamp is dark at level 0');
  // All-off entry-level-0 pin (reviewer R020-1 round 7): ONE prepare entered at level
  // already 0 with every disabling input on at once — video.nocturne=false still set
  // above (enabled=false, runtime.js:148), playerLamp=false (headlights.update at :156
  // forces the player source disabled before _updatePlayerHeadlight at :178),
  // keyOwnsShadows=true (shadowsEnabled=false) and dt=0 (step 0) — so an entry-gated
  // latch-hide at prepare-top (dt/playerLamp/keyOwnsShadows args in scope from :137)
  // or at _update entry (entry level read at :194-202 before the level update) fires
  // here, and a post-update conjunctive twin fires too because level stays 0 through
  // the step-0 update. The fade bottoming above entered at level>0 with
  // source.enabled=true, the relight below restores enabled+source before _update,
  // and the playerLamp leg's entry-0 prepare has enabled=true, so no earlier prepare
  // was entered all-off at level 0. visible=true is set only at construction (:46)
  // and nothing re-shows, so the direct asserts here, the flush+dark asserts below
  // and the relight asserts all kill the latch.
  resetWalks(walks);
  h.runtime.prepare(0, h.camera, h.membrane, h.meshes, false, true);
  assert.equal(walks.target.count, 0, 'all-off entry prepare performs no target walk');
  assert.equal(walks.headlight.count, 0, 'all-off entry prepare performs no headlight walk');
  assert.equal(slotWalkTotal(walks), 0, 'all-off entry prepare performs no slot walks');
  assert.equal(h.runtime._headlightLevel, 0, 'all-off entry prepare entered and stayed at level 0');
  assert.equal(light.intensity, 0, 'lamp stays dark on the all-off entry prepare');
  assert.equal(playerSource(h.runtime, h.state).enabled, false,
    'all-off seam reached: playerLamp=false disabled the player source');
  assert.equal(h.runtime.shadowsEnabled, false,
    'all-off seam reached: keyOwnsShadows=true with nocturne off');
  assertSceneDirect(h.scene, target, 'headlight target after all-off entry-level-0 prepare');
  assertSceneDirect(h.scene, light, 'player headlight after all-off entry-level-0 prepare');
  // Round-9 keyOwns+dt>0 pin (reviewer R020-1 round 8): the all-off prepare above
  // was this file's sole keyOwnsShadows=true call (all other prepares omit the 6th
  // arg -> default false, runtime.js:137) and it ran dt=0, so a latch gated
  // keyOwnsShadows && dt>0 && _headlightLevel===0 survived it. ONE dt=0.25 prepare
  // entered at level 0 with video.nocturne still false (enabled=false,
  // runtime.js:148; shadowsEnabled=false via !keyOwnsShadows, :149) fires that
  // latch at prepare-top, in the director update (:177) and at _update entry and
  // post-update (:178, level stays 0 through the 0.25/fadeSeconds decay). The 5th
  // arg playerLamp=true is the live tailNocturne derivation (renderer.js:2560-2562:
  // !(this._marrowSpot && this._marrowSpot.intensity > 0)) evaluated for this
  // harness, which has no marrow spot at all, so the negation is true — the same
  // value every ordinary fade-leg prepare above used. playerLamp=true re-enables
  // the source in headlights.update (headlightSources.js:100-102) and reposes it
  // from the unchanged root, so the dark-window source/pose asserts below are
  // undisturbed (copy gate stays closed at level 0, lit stays false). The flush
  // asserts below and the relight asserts then kill the latch: visible=true is
  // construction-only (runtime.js:46) and nothing re-shows the lamp.
  resetWalks(walks);
  h.runtime.prepare(0.25, h.camera, h.membrane, h.meshes, true, true);
  assert.equal(walks.target.count, 0, 'keyOwns dt>0 prepare performs no target walk');
  assert.equal(walks.headlight.count, 0, 'keyOwns dt>0 prepare performs no headlight walk');
  assert.equal(slotWalkTotal(walks), 0, 'keyOwns dt>0 prepare performs no slot walks');
  assert.equal(h.runtime._headlightLevel, 0, 'keyOwns dt>0 prepare entered and stayed at level 0');
  assert.equal(light.intensity, 0, 'lamp stays dark on the keyOwns dt>0 prepare at level 0 (nocturne still false)');
  assert.equal(h.runtime.shadowsEnabled, false,
    'keyOwns dt>0 seam reached: keyOwnsShadows=true with dt>0 at level 0');
  assert.equal(playerSource(h.runtime, h.state).enabled, true,
    'keyOwns dt>0 seam reached: playerLamp=true (no marrow spot in harness) re-enabled the player source');
  // Hide-at-dark pin (mutant: _headlightLevel==0 -> visible=false; visible=true is set
  // only at construction, runtime.js:46, and _updatePlayerHeadlight never re-shows):
  // in the fully-dark window itself the lamp+target must stay scene-direct and visible.
  // The flush() is load-bearing: live flush runs every frame, so a hide relocated
  // into flush() at intensity==0 must be exercised in this dark window, then asserted.
  h.runtime.flush(h.camera);
  assertSceneDirect(h.scene, target, 'headlight target in fully-dark window at level 0');
  assertSceneDirect(h.scene, light, 'player headlight in fully-dark window at level 0');
  // Round-9 slot pin (reviewer R020-1 round 8): this fade leg previously asserted
  // headlight+target only, never the pool slots, so a slot latch in the director
  // branch gated !enabled/!shadowsEnabled (director.js:241: `if (!enabled ||
  // !usable(source)) { light.intensity = 0; continue; }` under options from
  // runtime.js:148-149, run by both prepares above with enabled=false and
  // shadowsEnabled=false and again by this flush) survived. Slot visible=true is
  // construction-only (dynamicLightPool.js:46 pool creation, director.js:93
  // _append) and the director never re-shows, so this assert in the all-off dark
  // window — after the all-off prepare, the keyOwns dt>0 prepare and the flush —
  // kills the latch.
  assertSlotsSceneDirect(h.scene, h.runtime.pointLights);
  const dark = sourcePose(h.runtime, h.state);
  assert.notDeepEqual(dark.target, faded.target, 'dark leg source still moved honestly (pose producer alive while unlit)');
  assert.notDeepEqual(dark.position, faded.position, 'dark leg source position still moved honestly');
  assert.deepEqual(target.position.toArray(), faded.target,
    'baseline at level==0: target copy stops, keeping the last fade pose');
  assert.deepEqual(light.position.toArray(), faded.position,
    'baseline at level==0: lamp position copy stops, keeping the last fade pose');
  h.scene.updateMatrixWorld();
  assert.deepEqual(worldDirection(light), poseDirection(faded),
    'baseline at level==0: cone direction stays at the last fade pose once dark');

  // Round-11 en0/PL0/dt>0/level0 pin (reviewer R020-1 round 10): ONE prepare
  // entered at level 0 holding !enabled && !source.enabled && dt>0 &&
  // level===0 at once. video.nocturne=false is still set here (the relight
  // seam below has not deleted it yet) and video.nocturneShadows=false is set
  // just below, so every en0/sh0 reading holds together: derived
  // enabled=false (runtime.js:148: this.enabled && video.nocturne !== false),
  // shadowsEnabled=false (:149: !keyOwnsShadows && enabled &&
  // video.nocturneShadows !== false, with the 6th arg true), and the stored
  // _directorOptions en0/sh0 written at :175. playerLamp=false (5th arg, the
  // live tailNocturne value !(marrowSpot lit) at renderer.js:2560-2562 when
  // the Bolus marrow spot is lit) reaches headlights.update at :156 and
  // forces source.enabled=false at headlightSources.js:100-102; dt=0.25 gives
  // step>0 at :139. Live route: nocturne-off setting + marrow-PL0 + a frame
  // dt>0 with the level already 0. Placements this single prepare fires, all
  // asserted scene-direct+visible immediately below (headlight+target and
  // slots) before the flush and again after it: prepare-top arg-gate
  // (dt/playerLamp/keyOwnsShadows args at :137, step at :139, video.nocturne
  // readable at :138, entry level 0 left by the keyOwns leg above);
  // prepare-mid after :148-149 and the headlights.update at :156 (fresh
  // derived en0/sh0 + source.enabled=false, entry level still 0 — the level
  // update is not until :202); _update entry (:194-202, before the level
  // update: source/step/enabled/entry level all as above, lit=false at :200);
  // _update post-update (after :202: lit=false keeps
  // level=max(0,0-fade)=0 through the 0.25 step, source/shadowsEnabled
  // unchanged). The flush-stored twin is killed by the flush+re-asserts
  // immediately below: flush re-runs director.update at :242 with the stored
  // en0/sh0 opts from :175 while source.enabled/level persist false/0. Prior
  // legs split this tuple — all-off en0/PL0 ran dt=0, keyOwns en0/dt>0/level0
  // ran PL1 (source re-enabled), decay/round-10 PL0/dt>0/level0 ran en1
  // (video.nocturne unset) — so no earlier prepare held all four terms.
  // visible=true is construction-only (runtime.js:46); nothing re-shows.
  h.state.settings.video.nocturneShadows = false;
  resetWalks(walks);
  h.runtime.prepare(0.25, h.camera, h.membrane, h.meshes, false, true);
  assert.equal(walks.target.count, 0, 'en0/PL0/dt>0 prepare performs no target walk');
  assert.equal(walks.headlight.count, 0, 'en0/PL0/dt>0 prepare performs no headlight walk');
  assert.equal(slotWalkTotal(walks), 0, 'en0/PL0/dt>0 prepare performs no slot walks');
  assert.equal(h.runtime._headlightLevel, 0, 'en0/PL0/dt>0 prepare entered and stayed at level 0');
  assert.equal(light.intensity, 0, 'lamp stays dark on the en0/PL0/dt>0 prepare at level 0');
  assert.equal(h.state.settings.video.nocturne, false,
    'en0/PL0/dt>0 seam reached: video.nocturne=false still set before the relight delete');
  assert.equal(h.state.settings.video.nocturneShadows, false,
    'en0/PL0/dt>0 seam reached: video.nocturneShadows=false set for every sh0 reading');
  assert.equal(h.runtime.shadowsEnabled, false,
    'en0/PL0/dt>0 seam reached: shadowsEnabled=false (keyOwnsShadows=true + nocturneShadows=false + enabled=false)');
  assert.equal(h.runtime._directorOptions.enabled, false,
    'en0/PL0/dt>0 seam reached: derived enabled=false stored for the flush twin');
  assert.equal(h.runtime._directorOptions.shadowEnabled, false,
    'en0/PL0/dt>0 seam reached: derived shadowsEnabled=false stored for the flush twin');
  assert.equal(playerSource(h.runtime, h.state).enabled, false,
    'en0/PL0/dt>0 seam reached: playerLamp=false disabled the player source');
  assertSceneDirect(h.scene, target, 'headlight target after en0/PL0/dt>0/level0 prepare');
  assertSceneDirect(h.scene, light, 'player headlight after en0/PL0/dt>0/level0 prepare');
  assertSlotsSceneDirect(h.scene, h.runtime.pointLights);
  h.runtime.flush(h.camera);
  assertSceneDirect(h.scene, target, 'headlight target after en0/PL0/dt>0/level0 flush');
  assertSceneDirect(h.scene, light, 'player headlight after en0/PL0/dt>0/level0 flush');
  assertSlotsSceneDirect(h.scene, h.runtime.pointLights);
  // Restore unset so the relight below runs its original en1/sh1 seam; the
  // en0/PL0/sh0 tuple above needed nocturneShadows=false set. video.nocturne
  // stays false until the existing delete in the relight leg.
  delete h.state.settings.video.nocturneShadows;

  // Relight-after-dark leg (same runtime, mirrors the slot reseat leg): clearing the
  // video.nocturne=false seam relights through the live prepare route. ONE prepare
  // after a root move must raise intensity and copy the CURRENT pose, and one owner
  // walk must land it — a hide-at-level==0 mutant stays invisible here because no
  // runtime site re-shows the lamp after construction.
  const beforeRelight = sourcePose(h.runtime, h.state);
  delete h.state.settings.video.nocturne;
  movePlayerRoot(h, -18, 9, 2.6);
  resetWalks(walks);
  h.runtime.prepare(0.25, h.camera, h.membrane, h.meshes);
  assert.equal(walks.target.count, 0, 'relight prepare performs no target walk');
  assert.equal(walks.headlight.count, 0, 'relight prepare performs no headlight walk');
  assert.equal(slotWalkTotal(walks), 0, 'relight prepare performs no slot walks');
  // Flush after the relight prepare (live flush runs every frame): the
  // intensity/visibility asserts below then run post-flush, so a flush-relocated
  // latch-hide left from the dark window cannot survive relight either.
  h.runtime.flush(h.camera);
  assert.ok(light.intensity > 0, 'one relight prepare raises intensity above 0 after the dark gap (no prepareLit loop)');
  const relit = sourcePose(h.runtime, h.state);
  assert.notDeepEqual(relit.target, beforeRelight.target, 'relight leg actually moved the source target');
  assert.notDeepEqual(relit.position, beforeRelight.position, 'relight leg actually moved the source position');
  assert.deepEqual(target.position.toArray(), relit.target,
    'relight prepare copies the CURRENT source target in one prepare');
  assert.deepEqual(light.position.toArray(), relit.position,
    'relight prepare copies the CURRENT source position in one prepare');
  assertSceneDirect(h.scene, target, 'headlight target after relight-after-dark');
  assertSceneDirect(h.scene, light, 'player headlight after relight-after-dark');
  h.scene.updateMatrixWorld();
  assert.deepEqual(worldTranslation(target), relit.target,
    'one owner walk lands the CURRENT relight target pose');
  assert.deepEqual(worldTranslation(light), relit.position,
    'one owner walk lands the CURRENT relight lamp position');
  assert.deepEqual(worldDirection(light), poseDirection(relit),
    'cone direction follows the CURRENT relight pose, not the frozen dark pose');
  h.runtime.dispose({ disposeGpu: false });
});

test('playerLamp=false: saturated lamp decays with source disabled+frozen, stays visible dark, relamps in one prepare', () => {
  const h = harness();
  prepareLit(h);
  // Saturate first, same guard as the fade leg: prepareLit exits at first intensity>0
  // with level<1, leaving no decay window to pin.
  for (let i = 0; i < 8 && h.runtime._headlightLevel < 1; i++) {
    h.runtime.prepare(0.25, h.camera, h.membrane, h.meshes);
  }
  assert.equal(h.runtime._headlightLevel, 1, 'lamp saturated to level 1 before the playerLamp leg');
  const walks = wrapRuntimeWalks(h.runtime);
  const light = h.runtime.playerHeadlight;
  const target = light.target;
  const litPose = sourcePose(h.runtime, h.state);
  assert.equal(playerSource(h.runtime, h.state).enabled, true,
    'player source enabled while lit before playerLamp=false');
  assert.ok(light.intensity > 0, 'saturated lamp lit before playerLamp=false');

  // playerLamp=false seam (live route: tailNocturne passes !(marrowSpot lit) as prepare's
  // 5th arg): headlightSources forces the player source enabled=false and skips its pose
  // update (the source genuinely freezes despite the moved root below), director tick
  // zeroes its gain, and _headlightLevel decays one 0.25/0.35 step to ~0.286. This is the
  // only ordinary seam reaching !source.enabled — the fade leg's video.nocturne=false
  // keeps source.enabled=true while level decays, so a latch-hide gated
  // `!source.enabled && level===0` survived it.
  movePlayerRoot(h, 31, -38, 0.5);
  resetWalks(walks);
  h.runtime.prepare(0.25, h.camera, h.membrane, h.meshes, false);
  assert.equal(walks.target.count, 0, 'playerLamp=false prepare performs no target walk');
  assert.equal(walks.headlight.count, 0, 'playerLamp=false prepare performs no headlight walk');
  assert.equal(slotWalkTotal(walks), 0, 'playerLamp=false prepare performs no slot walks');
  assert.equal(playerSource(h.runtime, h.state).enabled, false,
    'playerLamp=false seam reached: live producer disabled the player source');
  assert.ok(h.runtime._headlightLevel > 0 && h.runtime._headlightLevel < 1,
    'one playerLamp=false step leaves level in the decay window (0,1)');
  // Gain, not level, gates intensity here: registry tick zeroes gain for a disabled
  // source before _updatePlayerHeadlight reads it, so intensity is already 0 while
  // level>0 still copies (the frozen pose) — unlike the fade leg's gain-1 easing.
  assert.equal(light.intensity, 0, 'intensity 0 on the first playerLamp=false step (disabled-source gain zeroed)');
  const frozen = sourcePose(h.runtime, h.state);
  assert.deepEqual(frozen, litPose,
    'disabled source pose freezes at the last lit pose despite the moved root');
  assert.deepEqual(target.position.toArray(), frozen.target,
    'copy gate (level>0) still copies the frozen source target during decay');
  assert.deepEqual(light.position.toArray(), frozen.position,
    'copy gate (level>0) still copies the frozen source position during decay');

  // Decay to level 0 on the same seam, asserting the disabled state every step: the
  // step that bottoms the level out is where a post-update `!source.enabled &&
  // level===0` latch-hide fires (an entry-gated twin needs the extra prepare below).
  for (let i = 0; i < 8 && h.runtime._headlightLevel > 0; i++) {
    h.runtime.prepare(0.25, h.camera, h.membrane, h.meshes, false);
    assert.equal(playerSource(h.runtime, h.state).enabled, false,
      'player source stays disabled on every playerLamp=false prepare until level 0');
  }
  assert.equal(h.runtime._headlightLevel, 0, 'playerLamp=false decays the level to 0');
  assert.equal(light.intensity, 0, 'lamp dark at level 0 on the playerLamp seam');
  assert.equal(walks.target.count, 0, 'playerLamp decay prepares perform no target walk');
  assert.equal(slotWalkTotal(walks), 0, 'playerLamp decay prepares perform no slot walks');
  assert.deepEqual(sourcePose(h.runtime, h.state), litPose,
    'source pose stayed frozen at the last lit pose through the whole decay');
  // Entry-level-0 disabled prepare: the decay loop above exits only once level hits 0, so
  // every loop prepare entered with level>0 and a latch-hide gated at prepare entry (or
  // before the level update in _updatePlayerHeadlight) on `!source.enabled &&
  // _headlightLevel===0` never fired; the relamp prepare below re-enables the source in
  // headlights.update before _updatePlayerHeadlight, so it cannot see that gate either.
  // This extra prepare(false) enters at level==0 with the source disabled, firing both
  // entry- and post-update gates before the dark-window flush+asserts below.
  h.runtime.prepare(0.25, h.camera, h.membrane, h.meshes, false);
  // Round-10 tuple pin !playerLamp&&!shadowsEnabled&&dt>0&&level===0 (reviewer R020-1
  // round 9): the three prior legs split this tuple — the fade all-off prepare ran
  // PL0/sh0 at dt=0, the fade keyOwns prepare ran sh0/dt>0 at PL1 (playerLamp=true),
  // and the playerLamp entry prepare just above ran PL0/dt>0 at sh1 (6th arg omitted,
  // nocturneShadows unset) — so a latch requiring all four never fired anywhere. ONE
  // prepare now holds the whole tuple at once, entered at level 0 (decay loop + entry
  // prepare above left it 0): dt=0.25 (step=0.25 at runtime.js:139), 5th arg
  // playerLamp=false, 6th arg keyOwnsShadows=true, and video.nocturneShadows=false set
  // just before, so every sh0 reading is false together — the keyOwns arg, the
  // settings flag, and shadowsEnabled=false computed at runtime.js:149
  // (!keyOwnsShadows && enabled && video.nocturneShadows !== false; enabled stays
  // true, video.nocturne unset). Live derivation of both args (tailNocturne,
  // renderer.js:2560-2562): playerLamp=!(marrowSpot lit), so PL0 is the marrow-lit
  // output (this harness seats no marrow spot, so false is passed at the prepare seam
  // exactly as the live route computes it), and keyOwnsShadows=!!foundrySet, so true
  // is the foundry-set output; both co-occur live with nocturneShadows=false. PL0
  // reaches the producer in headlights.update (runtime.js:156 ->
  // headlightSources.js:100-102: source.enabled = powered && (!isPlayer ||
  // playerLamp)), so the source is disabled+frozen entering _updatePlayerHeadlight
  // (:178). Placements this single prepare fires, all asserted scene-direct+visible
  // immediately below (before the flush) and again after it: prepare-top arg-gate
  // (playerLamp/keyOwnsShadows/dt args at :137-139 + entry level 0); prepare-mid,
  // after :149 and the headlights.update at :156 (fresh shadowsEnabled=false and
  // source.enabled=false — the latter already false from the entry prepare above —
  // with entry level still 0); _update entry (:194-201, before the level update,
  // same fresh source/step/shadowsEnabled/entry level); and _update post-update
  // (after :202: lit=false keeps level=max(0,0-fade)=0 through the 0.25 step, so the
  // post-update level is still 0 and every other term is unchanged). The flush-stored
  // twin is killed by the flush+asserts immediately below, whose stored opts are
  // this prepare's en1/sh0 (:175, used at :242) with source/level persisted.
  h.state.settings.video.nocturneShadows = false;
  resetWalks(walks);
  h.runtime.prepare(0.25, h.camera, h.membrane, h.meshes, false, true);
  assert.equal(walks.target.count, 0, 'PL0/sh0/dt>0 prepare performs no target walk');
  assert.equal(walks.headlight.count, 0, 'PL0/sh0/dt>0 prepare performs no headlight walk');
  assert.equal(slotWalkTotal(walks), 0, 'PL0/sh0/dt>0 prepare performs no slot walks');
  assert.equal(h.runtime._headlightLevel, 0, 'PL0/sh0/dt>0 prepare entered and stayed at level 0');
  assert.equal(light.intensity, 0, 'lamp stays dark on the PL0/sh0/dt>0 prepare at level 0');
  assert.equal(playerSource(h.runtime, h.state).enabled, false,
    'PL0/sh0/dt>0 seam reached: playerLamp=false disabled the player source');
  assert.equal(h.runtime.shadowsEnabled, false,
    'PL0/sh0/dt>0 seam reached: shadowsEnabled=false (keyOwnsShadows=true + nocturneShadows=false)');
  assert.deepEqual(sourcePose(h.runtime, h.state), litPose,
    'PL0 source stays frozen at the last lit pose on the PL0/sh0/dt>0 prepare');
  assertSceneDirect(h.scene, target, 'headlight target after PL0/sh0/dt>0/level0 prepare');
  assertSceneDirect(h.scene, light, 'player headlight after PL0/sh0/dt>0/level0 prepare');
  // Dark-window pin, flush first (live flush runs every frame) so a hide relocated into
  // flush() at level==0 with the source disabled dies here too. (Copy-stop at level==0
  // is unobservable on this seam — the frozen source equals the last copied pose, which
  // is why the asserts above pin frozen-source + disabled + level, not a pose delta.)
  h.runtime.flush(h.camera);
  assertSceneDirect(h.scene, target, 'headlight target in playerLamp-dark window at level 0 with source disabled');
  assertSceneDirect(h.scene, light, 'player headlight in playerLamp-dark window at level 0 with source disabled');
  // Restore the harness default (nocturneShadows unset, as constructed) so the relamp
  // below runs its original en1/sh1 seam; the PL0/sh0 tuple above needed it set.
  delete h.state.settings.video.nocturneShadows;

  // Relamp (mirrors the fade leg's relight-after-dark): ONE prepare with playerLamp=true
  // after a root move must re-enable the source, raise intensity, and copy the CURRENT
  // pose; one owner walk lands it. A latch-hide fired in the dark window — including one
  // gated on the pre-decay level at prepare entry — stays invisible here because no
  // runtime site re-shows the lamp after construction.
  const beforeRelamp = sourcePose(h.runtime, h.state);
  movePlayerRoot(h, -24, 16, 2.4);
  resetWalks(walks);
  h.runtime.prepare(0.25, h.camera, h.membrane, h.meshes, true);
  assert.equal(walks.target.count, 0, 'relamp prepare performs no target walk');
  assert.equal(walks.headlight.count, 0, 'relamp prepare performs no headlight walk');
  assert.equal(slotWalkTotal(walks), 0, 'relamp prepare performs no slot walks');
  h.runtime.flush(h.camera);
  assert.equal(playerSource(h.runtime, h.state).enabled, true,
    'playerLamp=true seam reached: live producer re-enabled the player source');
  assert.ok(light.intensity > 0, 'one relamp prepare raises intensity above 0 after the playerLamp-dark gap (no prepareLit loop)');
  const relamped = sourcePose(h.runtime, h.state);
  assert.notDeepEqual(relamped.target, beforeRelamp.target, 'relamp leg actually moved the source target');
  assert.notDeepEqual(relamped.position, beforeRelamp.position, 'relamp leg actually moved the source position');
  assert.deepEqual(target.position.toArray(), relamped.target,
    'relamp prepare copies the CURRENT source target in one prepare');
  assert.deepEqual(light.position.toArray(), relamped.position,
    'relamp prepare copies the CURRENT source position in one prepare');
  assertSceneDirect(h.scene, target, 'headlight target after playerLamp relamp');
  assertSceneDirect(h.scene, light, 'player headlight after playerLamp relamp');
  h.scene.updateMatrixWorld();
  assert.deepEqual(worldTranslation(target), relamped.target,
    'one owner walk lands the CURRENT relamp target pose');
  assert.deepEqual(worldTranslation(light), relamped.position,
    'one owner walk lands the CURRENT relamp lamp position');
  assert.deepEqual(worldDirection(light), poseDirection(relamped),
    'cone direction follows the CURRENT relamp pose, not the frozen dark pose');
  h.runtime.dispose({ disposeGpu: false });
});
