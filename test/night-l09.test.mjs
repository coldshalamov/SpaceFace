// L09 (LOAD-21): shadow-depth drive settles casters by their existing mark
// membership and batches pending program work by current binding identity.
//
// Live route under test: driveCompileShadowDepthPipelines (renderer.js) ->
// compileShadowDepthPipelinesSteps (residencyManager.js), whose caster census
// and already-staged filter re-minted depth signatures for every settled
// caster on every leg, while slice() drew pending casters in arrival order
// (alternating depth programs per draw). Arm collects
// (collectUnstagedShadowCasters / ...BulkSteps) paid the same signature mint
// per settled caster.
//
// Derived BEFORE counts this file pins against (identical fixture):
//  - visits: a settled caster costs 2 customDepthMaterial reads per signature
//    mint (`caster.customDepthMaterial && caster.customDepthMaterial.uuid`)
//    in collectUnstagedShadowCasters and again in the compile filter — 12
//    reads for a 6-caster settled fleet per drive. The settled-membership
//    path (generation-current depth mark) reads it once per caster: 6.
//  - binds: 8 pending casters alternating two depth materials drew in
//    arrival order — 7 program switches. Grouped by binding identity the
//    same slice draws 4+4 consecutively — 1 switch.
// Everything else (proof states, cancel, retry, device loss) is parity: it
// passed on the before code and must pass unchanged after.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { driveCompileShadowDepthPipelines } from '../src/render/renderer.js';
import {
  casterDepthMarkCurrent,
  collectUnstagedShadowCasters,
  compileShadowDepthPipelines,
  compileShadowDepthPipelinesSteps,
  invalidateResidencyContextGeneration,
  isUnstagedCollectOverCover,
  lightCensusSignature,
  UNSTAGED_COLLECT_OVER_COVER,
} from '../src/render/residencyManager.js';

const captureRealHome = (object) => ({
  object,
  parent: object.parent || null,
  index: object.parent ? object.parent.children.indexOf(object) : -1,
});
const restoreRealHome = (home) => {
  const object = home && home.object;
  if (!object) return;
  if (!home.parent) {
    if (object.parent) object.parent.remove(object);
    return;
  }
  if (object.parent !== home.parent) home.parent.add(object);
  const current = home.parent.children.indexOf(object);
  if (current >= 0 && home.index >= 0 && current !== home.index) {
    home.parent.children.splice(current, 1);
    home.parent.children.splice(Math.min(home.index, home.parent.children.length), 0, object);
  }
};

// One stagedShadowRig-shaped fixture (from shadow-depth-admission.test.mjs):
// a real scene + key light, a mock renderer whose shadow pass records a draw
// per staged caster, and home capture/restore over the real scene graph.
function makeRig(names, materialFor = () => new THREE.MeshBasicMaterial()) {
  const scene = new THREE.Scene();
  const light = new THREE.DirectionalLight(0xffffff, 1);
  light.castShadow = true;
  light.name = 'key';
  scene.add(light);
  scene.add(light.target);
  const camera = new THREE.PerspectiveCamera();
  const casters = names.map((name, index) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), materialFor(name, index));
    mesh.castShadow = true;
    mesh.name = name;
    scene.add(mesh);
    return mesh;
  });
  const depthMaterial = { properties: { currentProgram: { cacheKey: 'depth' } } };
  const rig = {
    scene, light, camera, casters,
    draws: [],
    skipDrawFor: null,
    onDraw: null,
  };
  const renderer = {
    shadowMap: { enabled: true, needsUpdate: false, autoUpdate: false },
    properties: { get: () => ({ currentProgram: { cacheKey: 'depth' } }) },
    getContext: () => ({ isContextLost: () => false }),
    getRenderTarget: () => null,
    setRenderTarget() {},
    renderBufferDirect() {},
    render(staging) {
      // Census renders run with the shadow map disabled and draw nothing.
      if (renderer.shadowMap.enabled === false) return;
      for (const child of [...staging.children]) {
        if (!child.isMesh || child.castShadow !== true) continue;
        if (rig.skipDrawFor === child.name) continue;
        rig.draws.push(child.name);
        if (rig.onDraw) rig.onDraw(child);
        renderer.renderBufferDirect({}, null, {}, depthMaterial, child, null);
      }
    },
  };
  rig.renderer = renderer;
  rig.compile = (subjects = [scene]) => compileShadowDepthPipelines({
    renderer, light, camera, subjects, THREE,
    captureObjectHome: captureRealHome,
    restoreObjectHome: restoreRealHome,
    lightingScene: scene,
    forceEnable: true,
  });
  rig.collect = () => collectUnstagedShadowCasters(renderer, [scene], scene, undefined, null, camera);
  rig.sig = () => lightCensusSignature(scene);
  rig.dispose = () => {
    for (const caster of casters) {
      caster.geometry.dispose();
      const materials = Array.isArray(caster.material) ? caster.material : [caster.material];
      for (const material of materials) material?.dispose?.();
    }
  };
  return rig;
}

function drainSteps(iterator) {
  let step = iterator.next();
  while (!step.done) step = iterator.next();
  return step.value;
}

test('settled fleet: collect and compile filter read membership once, not a signature mint per caster', () => {
  const counter = { gets: 0 };
  const rig = makeRig(['v0', 'v1', 'v2', 'v3', 'v4', 'v5']);
  try {
    // Count only the customDepthMaterial reads a signature mint pays twice
    // per caster (discriminant head) where the mark-membership path pays one.
    for (const caster of rig.casters) {
      const custom = {};
      Object.defineProperty(caster, 'customDepthMaterial', {
        configurable: true,
        get() { counter.gets += 1; return custom; },
      });
    }
    const staged = rig.compile();
    assert.equal(staged.subjects, 6, 'first drive stages the whole fleet');
    assert.equal(rig.draws.length, 6);

    counter.gets = 0;
    assert.deepEqual(rig.collect(), [], 'the settled fleet collects unstaged-empty');
    assert.equal(counter.gets, 6,
      'collect visits settled casters through their mark (1 read each); before-code minted signatures (2 reads each = 12)');

    counter.gets = 0;
    rig.draws.length = 0;
    const repeat = rig.compile();
    assert.equal(repeat.subjects, 0, 'a fully staged repeat drive stages nothing');
    assert.deepEqual(rig.draws, [], 'no caster is re-drawn into the private map');
    assert.equal(counter.gets, 6,
      'compile filter settles by mark membership; before-code re-minted every signature (12 reads)');
  } finally {
    rig.dispose();
  }
});

test('pending program work batches by binding identity in sync and stepped slices', () => {
  const materialA = new THREE.MeshBasicMaterial();
  const materialB = new THREE.MeshBasicMaterial();
  const names = ['b0', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7'];
  const byName = new Map();
  const switchesFor = (rig) => {
    let switches = 0;
    let previous = null;
    for (const name of rig.draws) {
      const identity = byName.get(name);
      if (previous !== null && identity !== previous) switches += 1;
      previous = identity;
    }
    return switches;
  };
  const makeInterleaved = () => {
    const rig = makeRig(names, (name, index) => (index % 2 === 0 ? materialA : materialB));
    rig.casters.forEach((caster, index) => byName.set(caster.name, index % 2 === 0 ? 'A' : 'B'));
    return rig;
  };
  try {
    const syncRig = makeInterleaved();
    try {
      const result = syncRig.compile();
      assert.equal(result.subjects, 8);
      assert.equal(syncRig.draws.length, 8, 'every pending caster still draws once');
      assert.equal(switchesFor(syncRig), 1,
        'same-binding casters draw consecutively (before-code arrival order alternated: 7 switches)');
    } finally { syncRig.dispose(); }

    const steppedRig = makeInterleaved();
    try {
      const result = drainSteps(compileShadowDepthPipelinesSteps({
        renderer: steppedRig.renderer, light: steppedRig.light, camera: steppedRig.camera,
        subjects: [steppedRig.scene], THREE,
        captureObjectHome: captureRealHome, restoreObjectHome: restoreRealHome,
        lightingScene: steppedRig.scene, forceEnable: true,
      }));
      assert.equal(result.subjects, 8);
      assert.equal(steppedRig.draws.length, 8, 'the stepped drive draws every pending caster once');
      assert.equal(switchesFor(steppedRig), 1,
        'the stepped slices batch by binding identity before chunking');
    } finally { steppedRig.dispose(); }
  } finally {
    materialA.dispose();
    materialB.dispose();
  }
});

test('one changed material re-stages exactly its caster; sibling proofs untouched', () => {
  const rig = makeRig(['m0', 'm1', 'm2', 'm3']);
  try {
    rig.compile();
    const changed = rig.casters[2];
    changed.material.side = THREE.BackSide;
    const sig = rig.sig();
    assert.equal(casterDepthMarkCurrent(changed, sig, rig.camera), false,
      'the variant flip re-keys the changed caster unstaged');
    for (const sibling of [rig.casters[0], rig.casters[1], rig.casters[3]]) {
      assert.equal(casterDepthMarkCurrent(sibling, sig, rig.camera), true,
        'settled siblings keep their proof through the change');
    }
    assert.deepEqual(rig.collect(), [changed], 'only the changed material collects unstaged');

    rig.draws.length = 0;
    const result = rig.compile();
    assert.equal(result.subjects, 1);
    assert.deepEqual(rig.draws, ['m2'], 'only the changed caster re-draws');
    assert.deepEqual(rig.collect(), []);
    assert.equal(casterDepthMarkCurrent(changed, sig, rig.camera), true,
      'the restaged caster proves under the new variant');
  } finally {
    rig.dispose();
  }
});

test('a generation-canceled drive stages nothing and the retry completes', async () => {
  const rig = makeRig(['root-hull']);
  try {
    const root = new THREE.Group();
    // Padding nodes guarantee the drive's paced collects yield (and re-check
    // the generation) before any staging render can run.
    for (let i = 0; i < 600; i++) root.add(new THREE.Group());
    root.add(rig.casters[0]);
    rig.scene.add(root);
    const state = { render: { contextRecovery: { generation: 2 } } };
    const driveOpts = () => ({
      renderer: rig.renderer, light: rig.light, camera: rig.camera,
      subjects: [root], state, THREE,
      captureObjectHome: captureRealHome, restoreObjectHome: restoreRealHome,
      lightingScene: rig.scene, forceEnable: false,
    });

    const cancelled = await driveCompileShadowDepthPipelines(driveOpts(), async () => {
      state.render.contextRecovery.generation += 1;
    });
    assert.equal(cancelled.aborted, true, 'a generation change mid-drive cancels it');
    assert.deepEqual(rig.draws, [], 'the canceled drive never reaches the staging draw');
    assert.deepEqual(
      collectUnstagedShadowCasters(rig.renderer, [rig.scene], rig.scene, undefined, null, rig.camera)
        .map((caster) => caster.name),
      ['root-hull'],
      'no proof landed for the canceled root: it stays collectable for retry',
    );

    const retried = await driveCompileShadowDepthPipelines(driveOpts(), async () => {});
    assert.equal(retried.skipped, false, 'the retry drive stages after the cancel');
    assert.deepEqual(rig.draws, ['root-hull']);
    assert.deepEqual(
      collectUnstagedShadowCasters(rig.renderer, [rig.scene], rig.scene, undefined, null, rig.camera),
      [],
      'the retried caster is proven; nothing is stranded by the cancel',
    );
  } finally {
    rig.dispose();
  }
});

test('a late shadow caster is driven next drive, never mid-drive', () => {
  const rig = makeRig(['l0', 'l1']);
  try {
    rig.compile();
    const late = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    late.castShadow = true;
    late.name = 'late';
    rig.scene.add(late);
    let midDrive = null;
    try {
      assert.deepEqual(rig.collect(), [late], 'the late caster collects unstaged');
      rig.draws.length = 0;
      rig.compile();
      assert.deepEqual(rig.draws, ['late'], 'only the late caster stages on the next drive');
      assert.deepEqual(rig.collect(), []);

      // Arrival during a drive: the drive works from its entry snapshot, so
      // the newcomer waits for the next drive (the before-code semantics).
      rig.casters[0].material.side = THREE.BackSide;
      midDrive = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
      midDrive.castShadow = true;
      midDrive.name = 'mid-drive';
      let added = false;
      rig.onDraw = () => {
        if (added) return;
        added = true;
        rig.scene.add(midDrive);
      };
      rig.draws.length = 0;
      rig.compile();
      rig.onDraw = null;
      assert.deepEqual(rig.draws, ['l0'], 'a caster arriving mid-drive is outside the drive snapshot');
      assert.deepEqual(rig.collect(), [midDrive], 'it collects for the next drive');
      rig.draws.length = 0;
      rig.compile();
      assert.deepEqual(rig.draws, ['mid-drive']);
      assert.deepEqual(rig.collect(), []);
      midDrive.geometry.dispose();
      midDrive.material.dispose();
    } finally {
      rig.scene.remove(late);
      if (midDrive) rig.scene.remove(midDrive);
      late.geometry.dispose();
      late.material.dispose();
    }
  } finally {
    rig.dispose();
  }
});

test('device loss demotes every proof; a partial restage never trusts a pre-loss mark', () => {
  const rig = makeRig(['d0', 'd1', 'd2']);
  try {
    rig.compile();
    assert.deepEqual(rig.collect(), []);

    invalidateResidencyContextGeneration();
    assert.deepEqual(rig.collect().map((caster) => caster.name), ['d0', 'd1', 'd2'],
      'after device loss every caster is pending again');

    // Restage only d0 under the new context: d1/d2 still carry field-current
    // pre-loss marks, but the generation gate must keep them unstaged.
    rig.draws.length = 0;
    rig.compile([rig.casters[0]]);
    assert.deepEqual(rig.draws, ['d0']);
    assert.deepEqual(rig.collect().map((caster) => caster.name), ['d1', 'd2'],
      'a pre-loss mark never satisfies the new context drive');

    rig.draws.length = 0;
    rig.compile();
    assert.deepEqual([...rig.draws].sort(), ['d1', 'd2']);
    assert.deepEqual(rig.collect(), [], 'after restore every caster completes to the no-loss proof state');
  } finally {
    rig.dispose();
  }
});

test('retry classes stay reachable: undrawn caster, over-cover budget, held siblings', () => {
  const rig = makeRig(['r0', 'r1', 'r2']);
  try {
    // Undrawn (rejected by the pass): r1 never draws, so no mark lands and
    // the next collect must offer it again — the membership fast path only
    // ever skips casters with a current mark.
    rig.skipDrawFor = 'r1';
    rig.compile();
    assert.deepEqual([...rig.draws].sort(), ['r0', 'r2']);
    assert.deepEqual(rig.collect().map((caster) => caster.name), ['r1'],
      'the undrawn caster is re-collectable, not stranded');
    rig.skipDrawFor = null;
    rig.draws.length = 0;
    rig.compile();
    assert.deepEqual(rig.draws, ['r1'], 'the retry stages the undrawn caster');
    assert.deepEqual(rig.collect(), []);

    // Unqueued by budget: an exhausted node wallet over-covers instead of
    // returning a partial set, and a funded collect retries to the real set.
    const overCover = collectUnstagedShadowCasters(
      rig.renderer, [rig.scene], rig.scene, undefined, { remaining: 0 }, rig.camera);
    assert.equal(overCover, UNSTAGED_COLLECT_OVER_COVER);
    assert.equal(isUnstagedCollectOverCover(overCover), true);
    assert.deepEqual(rig.collect(), [], 'the funded retry reaches the settled verdict');

    // Held/settled siblings stay out of the slice while a changed caster works.
    rig.casters[0].material.side = THREE.BackSide;
    rig.draws.length = 0;
    rig.compile([rig.casters[0]]);
    assert.deepEqual(rig.draws, ['r0'], 'held siblings are never re-driven');
  } finally {
    rig.dispose();
  }
});
