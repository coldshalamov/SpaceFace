// The bounded warm roots (Crucible roster warm, opening species warm) exist only so their
// programs link and buffers upload behind the loading shell. Left mounted for the run they were
// 13,845 of 16,506 scene nodes in a seed-4242 Crucible fight, and three walks hidden subtrees in
// every scene.updateMatrixWorld(): ~11 ms a frame on the owner's iGPU, 22 fps -> 40+ fps once parked.
import { stageLoadSession } from '../src/core/loadSession.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as THREE from 'three';

import { applyFirstPlayablePaintRelease, render } from '../src/render/renderer.js';
import { getLoadSession } from '../src/core/loadSession.js';

const RENDERER_SOURCE = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');

function warmRoot(tag, children = 3) {
  const root = new THREE.Group();
  root.visible = false;
  root.userData.rosterPrewarm = tag;
  for (let i = 0; i < children; i++) root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  return root;
}

test('bounded warm roots leave the scene graph but stay owned for run-end release', () => {
  const scene = new THREE.Scene();
  const crucible = warmRoot('bounded-cook');
  const opening = warmRoot('opening-species-warm', 1);
  const other = warmRoot('some-other-prewarm');
  scene.add(crucible, opening, other);
  const owner = { scene, _rosterPrewarmRoots: [crucible, opening, other] };

  const parked = render._parkBoundedWarmRoots.call(owner);

  assert.equal(parked.roots, 2);
  assert.equal(parked.nodes, 4 + 2, 'node count covers each parked subtree');
  assert.equal(crucible.parent, null, 'the crucible warm root is off the graph');
  assert.equal(opening.parent, null, 'the opening species warm root is off the graph');
  assert.equal(other.parent, scene, 'roots this pass does not own stay where they are');
  assert.deepEqual(owner._rosterPrewarmRoots, [crucible, opening, other],
    'parked roots stay listed so the rock re-skin sweep and run-end release still reach them');
  assert.equal(crucible.children.length, 3, 'parking disposes nothing');

  assert.equal(render._parkBoundedWarmRoots.call(owner).roots, 0, 'a second park is a no-op');
});

// PERF-HOT-03 item 3: the launch cohort mounts one exemplar boundary per hull/hulk spec straight
// onto the scene, and INV-06 measured nine invisible kestrel admission kits — 351 meshes, ~353k
// triangles, every one off camera — still resident from t≈60 s through the Armory. They exist only
// to link programs, so the park sweep must recognise them; a root still holding its own attach
// (warmBuilding) stays mounted so a queued upgrade job cannot drop.
test('per-exemplar warm boundaries park once their own attach settles', () => {
  const scene = new THREE.Scene();
  const exemplar = new THREE.Group();
  exemplar.visible = false;
  exemplar.userData.rosterPrewarm = 'crucible-warm:ship:patrol_lawman';
  exemplar.userData.rosterPrewarmExemplar = true;
  exemplar.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  scene.add(exemplar);
  const owner = {
    scene,
    state: { mode: 'flight', render: {} },
    _rosterPrewarmRoots: [exemplar],
  };

  // Mid-attach: the park sweep must leave it alone — parking fails boundaryBelongsToScene and the
  // queued compose would drop silently.
  exemplar.userData.warmBuilding = true;
  assert.equal(render._parkBoundedWarmRoots.call(owner).roots, 0);
  assert.equal(exemplar.parent, scene, 'a still-attaching exemplar keeps its mount');

  exemplar.userData.warmBuilding = false;
  const parked = render._parkBoundedWarmRoots.call(owner);
  assert.equal(parked.roots, 1);
  assert.equal(parked.nodes, 2, 'the kit leaves the drawn graph, node count reported');
  assert.equal(exemplar.parent, null, 'the parked exemplar stops walking every frame');
  assert.deepEqual(owner._rosterPrewarmRoots, [exemplar],
    'run-end release still reaches it through the shared ownership list');
});

test('the flight boundary parks bounded warm roots the skipped live-sector cook never reached', () => {
  // The defect this guards: a route that reaches flight without the sector cook skips its
  // whole post-opening block (warm claim, finish, both parks), and the mounted
  // SF_OpeningSpeciesWarm walks its hidden subtree through every frame's updateMatrixWorld
  // for the whole session.
  const scene = new THREE.Scene();
  const opening = warmRoot('opening-species-warm', 2);
  const deferred = warmRoot('deferred-warm', 1);
  const other = warmRoot('some-other-prewarm');
  scene.add(opening, deferred, other);
  const owner = {
    scene,
    state: { mode: 'flight', render: {}, simTime: 1 },
    _rosterPrewarmRoots: [opening, deferred, other],
    _parkBoundedWarmRoots() { return render._parkBoundedWarmRoots.call(this); },
    _releaseOrdinaryOpeningWarm(reason) {
      return render._releaseOrdinaryOpeningWarm.call(this, reason);
    },
  };

  applyFirstPlayablePaintRelease(owner);

  assert.equal(opening.parent, null, 'the opening species warm root is off the graph in flight');
  assert.equal(deferred.parent, null, 'a mounted deferred warm cannot outlive the flight boundary');
  assert.equal(other.parent, scene, 'roots the park does not own stay mounted');
  assert.deepEqual(owner.state.render.parkedWarmRoots, [deferred],
    'the ordinary opening root is released after first paint; deferred roots stay reachable');
  assert.deepEqual(owner._rosterPrewarmRoots, [deferred, other],
    'ordinary opening teardown removes only its own root from shared ownership');
  assert.equal(owner._warmDisposeQueue.length, 1,
    'the released opening root uses the existing paced disposal lane');
  assert.ok(Number.isFinite(getLoadSession(owner.state.render).paint.firstPlayableFrameAt), 'the flight latch still stamps');

  applyFirstPlayablePaintRelease(owner);
  assert.equal(opening.parent, null, 're-running the release keeps the warm roots parked');
  assert.equal(other.parent, scene, 're-running the release leaves foreign roots alone');
});

test('ordinary opening warm waits for late attachments, then releases without touching Crucible roots', () => {
  const scene = new THREE.Scene();
  const opening = warmRoot('opening-species-warm', 1);
  const crucible = warmRoot('bounded-cook', 1);
  scene.add(opening, crucible);
  opening.userData.warmBuilding = true;
  const owner = {
    scene,
    state: { mode: 'flight', render: stageLoadSession({ 'paint.firstPlayableFrameAt': 1, parkedWarmRoots: [opening] }) },
    _rosterPrewarmRoots: [opening, crucible],
    _releaseOrdinaryOpeningWarm(reason) {
      return render._releaseOrdinaryOpeningWarm.call(this, reason);
    },
  };

  assert.deepEqual(owner._releaseOrdinaryOpeningWarm('first-paint'), { released: 0, pending: 1 });
  assert.equal(opening.parent, scene, 'a still-building opening root remains mounted for late attaches');
  assert.deepEqual(owner._rosterPrewarmRoots, [opening, crucible]);

  opening.userData.warmBuilding = false;
  const released = owner._releaseOrdinaryOpeningWarm('settled');
  assert.deepEqual(released, { released: 1, pending: 0 });
  assert.equal(opening.parent, null, 'the settled opening root is detached');
  assert.equal(crucible.parent, scene, 'Crucible warm ownership remains mounted');
  assert.deepEqual(owner._rosterPrewarmRoots, [crucible]);
  assert.deepEqual(owner.state.render.parkedWarmRoots, [], 'released roots leave parked diagnostics');
  assert.equal(owner._warmDisposeQueue.length, 1, 'disposal uses the existing warm queue');
});

test('ordinary opening release also drops opening spawn and ship cohort exemplars', () => {
  const scene = new THREE.Scene();
  const species = warmRoot('opening-species-warm', 1);
  const spawn = warmRoot('opening-spawn-warm:mine', 1);
  const ship = warmRoot('opening-warm:ship:kestrel', 1);
  const crucible = warmRoot('crucible-warm:ship:patrol_lawman', 1);
  scene.add(species, spawn, ship, crucible);
  const ids = new Set(['opening-spawn-warm:mine', 'opening-warm:ship:kestrel', 'crucible-warm:ship:patrol_lawman']);
  const leaseReleases = [];
  for (const root of [species, spawn, ship, crucible]) {
    root.userData.releaseAuthoredAssetResidency = () => leaseReleases.push(root.userData.rosterPrewarm);
  }
  const childBoundaries = [];
  for (const [root, tag] of [[species, 'opening-species-child'], [crucible, 'crucible-child']]) {
    const child = new THREE.Group();
    child.userData.releaseAuthoredAssetResidency = () => leaseReleases.push(tag);
    root.add(child);
    childBoundaries.push(child);
  }
  const owner = {
    scene,
    state: { mode: 'flight', render: stageLoadSession({ 'paint.firstPlayableFrameAt': 1, parkedWarmRoots: [spawn] }) },
    _rosterPrewarmRoots: [species, spawn, ship, crucible],
    _rosterPrewarmIds: ids,
    _releaseOrdinaryOpeningWarm(reason) {
      return render._releaseOrdinaryOpeningWarm.call(this, reason);
    },
  };
  spawn.userData.warmBuilding = true;
  assert.deepEqual(owner._releaseOrdinaryOpeningWarm('first-paint'), { released: 2, pending: 1 });
  assert.equal(species.parent, null);
  assert.equal(ship.parent, null);
  assert.equal(spawn.parent, scene, 'a still-attaching opening exemplar waits for its settle');
  assert.equal(crucible.parent, scene, 'Crucible exemplars keep their run-end ownership');
  assert.equal(ids.has('opening-warm:ship:kestrel'), false, 'released exemplar ids no longer claim coverage');
  assert.equal(ids.has('opening-spawn-warm:mine'), true, 'pending exemplar id stays claimed until release');
  assert.deepEqual([...leaseReleases].sort(),
    ['opening-species-child', 'opening-species-warm', 'opening-warm:ship:kestrel'],
    'detached roots release their own and nested boundaries residency leases before paced subtree disposal');

  spawn.userData.warmBuilding = false;
  assert.deepEqual(owner._releaseOrdinaryOpeningWarm('settled'), { released: 1, pending: 0 });
  assert.equal(spawn.parent, null);
  assert.deepEqual(owner._rosterPrewarmRoots, [crucible]);
  assert.deepEqual(owner.state.render.parkedWarmRoots, []);
  assert.equal(ids.has('opening-spawn-warm:mine'), false);
  assert.equal(ids.has('crucible-warm:ship:patrol_lawman'), true, 'Crucible coverage remains untouched');
  assert.deepEqual([...leaseReleases].sort(),
    ['opening-spawn-warm:mine', 'opening-species-child', 'opening-species-warm', 'opening-warm:ship:kestrel']);
  assert.equal(leaseReleases.includes('crucible-child'), false, 'Crucible child owners stay owned until run end');
  assert.equal(childBoundaries.length, 2);
});

test('opening warm release fence survives a settle during census and drains residency once finish resumes', async () => {
  const scene = new THREE.Scene();
  const opening = warmRoot('opening-species-warm', 1);
  scene.add(opening);
  let resolveAttachment;
  const attachment = new Promise((resolve) => { resolveAttachment = resolve; });
  const liveResource = { disposed: false };
  let residencyReleases = 0;
  opening.userData.warmCensusManaged = true;
  opening.userData.warmCensusActive = true;
  opening.userData.warmCensusSettled = false;
  opening.userData.warmCensusFinished = false;
  opening.userData.warmResidencyHookInstalled = true;
  opening.userData.warmBuilding = true;
  opening.userData.releaseAuthoredAssetResidency = () => {
    if (liveResource.disposed) return;
    assert.equal(liveResource.disposed, false, 'the live authored resource is valid at lease release');
    residencyReleases += 1;
    liveResource.disposed = true;
  };
  // The production authored disposer invokes the residency hook while tearing down the
  // prepared boundary. Keep the test at that same boundary without constructing a GLTF package.
  opening.userData.__disposePreparedAuthoredBoundary = () => {
    opening.userData.releaseAuthoredAssetResidency();
    return Promise.resolve(true);
  };
  const warm = {
    root: opening,
    profile: 'opening',
    building: true,
    pendingAttachments: [attachment],
    censusActive: true,
    censusSettled: false,
    censusFinished: false,
    residencyHookInstalled: true,
    settleDeadlineAt: Date.now() + 20,
  };
  const owner = {
    scene,
    state: { mode: 'flight', render: {}, simTime: 1 },
    _rosterPrewarmRoots: [opening],
    _parkBoundedWarmRoots() {
      return render._parkBoundedWarmRoots.call(this);
    },
    _releaseOrdinaryOpeningWarm(reason) {
      return render._releaseOrdinaryOpeningWarm.call(this, reason);
    },
  };

  render._armCrucibleWarmBuildingSettle.call(owner, warm);
  applyFirstPlayablePaintRelease(owner);
  assert.equal(opening.parent, scene, 'first paint cannot detach while census and attachment settle are active');
  assert.deepEqual(owner._releaseOrdinaryOpeningWarm('first-paint'), { released: 0, pending: 1 });

  resolveAttachment();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(warm.censusSettled, true, 'the attachment settle is recorded');
  applyFirstPlayablePaintRelease(owner);
  assert.equal(opening.parent, scene, 'settle alone cannot detach before census finish');
  assert.deepEqual(owner._releaseOrdinaryOpeningWarm('settled-before-finish'),
    { released: 0, pending: 1 },
    'the finished-census latch remains the second required release condition');

  warm.censusActive = false;
  warm.censusFinished = true;
  opening.userData.warmCensusActive = false;
  opening.userData.warmCensusFinished = true;
  assert.deepEqual(owner._releaseOrdinaryOpeningWarm('census-finished'),
    { released: 1, pending: 0 });
  assert.equal(opening.parent, null, 'finish resumes and releases the warm root');
  assert.equal(residencyReleases, 1, 'warm residency is released exactly once');
  assert.equal(liveResource.disposed, true, 'the warm lease drain completed');

  assert.deepEqual(owner._releaseOrdinaryOpeningWarm('repeat'),
    { released: 0, pending: 0 }, 'a repeated release is a no-op');
  assert.equal(residencyReleases, 1, 'repeated release cannot double-drain leases');
});

test('the warm roots are parked after the last pass that draws them and before the census', () => {
  const postOpening = RENDERER_SOURCE.indexOf('await state.render.preparePostOpeningPipelines();');
  const park = RENDERER_SOURCE.indexOf('this._parkBoundedWarmRoots()', postOpening);
  const census = RENDERER_SOURCE.indexOf("'live.firstFramePoolCensus'", postOpening);
  assert.ok(postOpening > 0 && park > postOpening, 'park follows the post-opening touches');
  assert.ok(census > park, 'park precedes the first-frame census');
});

test('a zero-budget census leaves a queued upload alive until its own settlement', async t => {
  const root = warmRoot('opening-species-warm', 0);
  root.userData.warmBuilding = true;
  const pending = Promise.withResolvers();
  t.after(() => pending.resolve());
  const owner = Object.create(render);
  owner.renderer = {};
  owner.scene = new THREE.Scene();
  owner.scene.add(root);
  owner.state = { mode: 'loading', render: { renderer: owner.renderer }, world: {} };
  const warm = {
    root, profile: 'opening', building: true, pendingAttachments: [pending.promise],
    decodes: [], shipSpecs: [], settleDeadlineAt: Date.now() + 5000,
  };
  await owner._finishCrucibleBoundedRosterWarmCore(warm, { budgetRemainingMs: () => 0 });
  assert.equal(warm.building, true, 'the census cannot cancel a pending asset admission');
  assert.equal(root.userData.warmBuilding, true);
  pending.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(warm.building, false);
  assert.equal(root.userData.warmBuilding, false);
});

test('finished warm work leaves no build or decode deadline running', async t => {
  const owner = Object.create(render);
  owner.renderer = {};
  owner.scene = new THREE.Scene();
  owner.state = { mode: 'loading', render: { renderer: owner.renderer }, world: {} };
  const root = warmRoot('opening-species-warm', 0);
  owner.scene.add(root);
  const warm = { root, profile: 'opening', building: true, buildsReady: Promise.resolve(),
    pendingAttachments: [], decodes: [], shipSpecs: [] };
  const timers = new Set();
  t.mock.method(globalThis, 'setTimeout', (_fn, ms) => {
    const token = { ms };
    timers.add(token);
    return token;
  });
  t.mock.method(globalThis, 'clearTimeout', token => timers.delete(token));
  await owner._finishCrucibleBoundedRosterWarmCore(warm);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(warm.building, false);
  assert.deepEqual([...timers], []);
});
