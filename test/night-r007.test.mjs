// R007 — bodyArchetypes async/trace/events census trials (night 20261219T000100Z).
//
// Live entries exercised (src/render/instanceLayer/bodyArchetypes.js):
// createCrowdDraw -> { bind, release, sync, warm, prepareHulls, contextLost,
// dispose } (module also exports hasCrowdDraw/crowdBodyType/crowdProgramLayouts).
//
// Census dispositions (derived from live producers at the attack sites):
// - async yields (~L729/L749) and Promise.all(work) (~L751): pacing waits, checked
//   against current() at every loop head / after every await, so a released ticket
//   never reserves, disposes a successor's carrier, or lets its error overwrite a
//   newer ticket (release/settle are per-ticket closures; cohorts.delete guards
//   double release). Range staging itself is already shared: a second ticket's
//   prepare() returns the same pending admission promise/pending carrier. STOP-COLD,
//   pinned by the supersede tests below — no code change.
// - rehydrateDetachedGeometries (~L740): downstream already dedupes one in-flight
//   decode per package manifest (packageCpuDetach decodeManifestOnce/
//   rehydrateManifestOnce); geometries are procedural in these node fixtures, so
//   the detached branch itself is NOT constructed here (seam limit: it needs a
//   registered package manifest). STOP-COLD.
// - trace drawable leaf.updateMatrixWorld() (~L403): already guarded by
//   matrixWorldNeedsUpdate + adopted/submitted; adopted leaves are childless, so
//   three's recursion visits no children; removing it would stale the pose that
//   crowdPoseChanged/writeCrowdPart read. STOP-COLD, walk counts pinned below.
// - trace warm gem.traverse (~L846): warm-time only (swarm-drop carriers once per
//   run scope, crucible spawnables, roster prewarm boundary); the gem subtree is
//   exactly the candidate set and no pulse-leaf membership list exists to consume
//   (the chip path already iterates creditChipPartLeaves). STOP-COLD, counts pinned.
// - events timers (~L774/L776): one re-armed 250ms watch per ticket, cleared by
//   settle; the poll is load-bearing because isActive() can flip without release()
//   being called, and pins must be handed back promptly. STOP-COLD, expiry pinned.
// - events listeners (~L546, ~L557-558): LANDED. A compile that threw halfway
//   (visit or fittings) left root 'removed' + per-node childadded/childremoved
//   subscribed forever (bind orphans were never forgotten; distinct invalidate
//   closures accumulated per retry — three dedupes only the identical listener).
//   compile now forgets the partial fitting and marks the actor dirty; bind's
//   failed replacement forgets before rethrowing. Success paths unchanged.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createCrowdDraw } from '../src/render/instanceLayer/bodyArchetypes.js';
// Live presented-matrix pass (see the trace test): it defers invisible
// adopted leaves by flagging matrixWorldNeedsUpdate instead of walking them.
import { bodyPass, updatePresentedObjectMatrices } from '../src/render/staticChildMatrices.js';

const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}
const listeners = (node, type) => node._listeners?.[type]?.length ?? 0;
function hullMesh() {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  return mesh;
}

// --- async: A/B supersede settle-order + release counts -----------------------

test('R007 async: released ticket settles false before its gate opens and cannot steal the successor carrier', async t => {
  const scene = new THREE.Scene();
  const carriers = [];
  const crowd = createCrowdDraw(scene, { onMeshCreated: mesh => carriers.push(mesh) });
  t.after(() => crowd.dispose());
  const root = hullMesh();
  scene.add(root);

  const gate = deferred();
  let yieldCalls = 0;
  const first = crowd.prepareHulls([{ root, count: 2 }], {
    yieldToMain: () => (++yieldCalls === 1 ? gate.promise : Promise.resolve()),
  });
  await flush(); // first ticket is pinned on the shared range, blocked at the cast yield
  let firstSettled = null;
  first.ready.then(value => { firstSettled = value; });

  const second = crowd.prepareHulls([{ root, count: 2 }], { yieldToMain: () => Promise.resolve() });
  assert.equal(await second.ready, true, 'successor settles true on the shared staging');
  assert.equal(carriers.length, 1, 'one staged carrier serves both tickets');
  const carrier = carriers[0];
  assert.equal(carrier.parent, scene);

  first.release();
  await flush();
  assert.equal(firstSettled, false, 'old ticket settled false before its await gate opened');
  assert.equal(carrier.parent, scene, 'old release does not dispose the successor carrier (pins 2 -> 1)');

  gate.resolve();
  await flush();
  assert.equal(carrier.parent, scene, 'late resume of the old ticket reserves/disposes nothing');
  first.release();
  assert.equal(carrier.parent, scene, 'double release is a no-op for pin counts');

  second.release();
  assert.equal(carrier.parent, null, 'last pin handed back retires the carrier');
});

test('R007 async: abort at the transfer yield shares the in-flight admission; late settle cannot retire the successor', async t => {
  const scene = new THREE.Scene();
  const carriers = [];
  const admission = deferred();
  const crowd = createCrowdDraw(scene, {
    onMeshCreated: mesh => { carriers.push(mesh); if (carriers.length === 1) return admission.promise; },
  });
  t.after(() => crowd.dispose());
  const root = hullMesh();
  scene.add(root);

  const gate = deferred();
  let yieldCalls = 0;
  const first = crowd.prepareHulls([{ root, count: 1 }], {
    // cast yield resolves; the demand-loop yield (after range.prepare staged) blocks
    yieldToMain: () => (++yieldCalls === 2 ? gate.promise : Promise.resolve()),
  });
  for (let i = 0; i < 32 && carriers.length === 0; i++) await Promise.resolve();
  assert.equal(carriers.length, 1, 'first ticket staged its carrier before blocking');
  let firstSettled = null;
  first.ready.then(value => { firstSettled = value; });

  const second = crowd.prepareHulls([{ root, count: 1 }], { yieldToMain: () => Promise.resolve() });
  await flush();
  assert.equal(carriers.length, 1, 'successor reuses the same pending carrier/admission, no duplicate staging');
  first.release();
  await flush();
  assert.equal(firstSettled, false);

  admission.resolve();
  gate.resolve();
  assert.equal(await second.ready, true, 'successor completes on the shared admission');
  await flush();
  assert.equal(carriers[0].parent, scene, 'old ticket late resume does not retire the shared carrier');
  second.release();
  assert.equal(carriers[0].parent, null);
});

test('R007 async: a failed ticket records its own error, hands pins back, and the retry succeeds', async t => {
  const scene = new THREE.Scene();
  const carriers = [];
  const crowd = createCrowdDraw(scene, { onMeshCreated: mesh => carriers.push(mesh) });
  t.after(() => crowd.dispose());
  const root = hullMesh();
  scene.add(root);

  const failed = crowd.prepareHulls([{ root, count: 1 }], {
    foundry: { tintExemplars: () => { throw new Error('tint refused'); } },
  });
  assert.equal(await failed.ready, false);
  assert.equal(failed.error?.message, 'tint refused', 'failure lands on its own ticket only');

  const retry = crowd.prepareHulls([{ root, count: 1 }]);
  assert.equal(await retry.ready, true, 'retry after failure is not poisoned by the old ticket');
  assert.ok(carriers.length >= 1 && carriers[0].parent === scene);
  retry.release();
});

test('R007 events/timer: budget watch settles and releases pins without an external release call', async t => {
  const scene = new THREE.Scene();
  const carriers = [];
  const crowd = createCrowdDraw(scene, { onMeshCreated: mesh => carriers.push(mesh) });
  t.after(() => crowd.dispose());
  const root = hullMesh();
  scene.add(root);

  const gate = deferred();
  const stuck = crowd.prepareHulls([{ root, count: 1 }], {
    yieldToMain: () => gate.promise, budgetMs: 40,
  });
  assert.equal(await stuck.ready, false, 'the 250ms-sliced watch (here 40ms budget) settles the ticket false');
  gate.resolve();
  await flush();
  assert.equal(carriers.length, 0, 'late resume after watch-release stages nothing');

  const retry = crowd.prepareHulls([{ root, count: 1 }]);
  assert.equal(await retry.ready, true, 'pins were handed back; a fresh ticket stages normally');
  assert.equal(carriers.length, 1);
  retry.release();
});

// --- events: init / replacement / re-entry / dispose-twice ---------------------

test('R007 events: bind subscribes once per node, re-entry adds none, replacement leaves no stale listener', t => {
  const scene = new THREE.Scene();
  const crowd = createCrowdDraw(scene);
  t.after(() => crowd.dispose());
  const root = new THREE.Group();
  root.userData.kind = 'ship';
  const mid = new THREE.Group();
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  mid.add(leaf);
  root.add(mid);
  const nodes = [root, mid, leaf];

  const first = crowd.bind(root, null, 11, 1, 'ship', null);
  for (const node of nodes) {
    assert.equal(listeners(node, 'childadded'), 1);
    assert.equal(listeners(node, 'childremoved'), 1);
  }
  assert.equal(listeners(root, 'removed'), 1);
  assert.equal(root.hasEventListener('removed', first.invalidate), true);

  const again = crowd.bind(root, null, 11, 1, 'ship', null);
  assert.equal(again, first, 'same-identity re-entry returns the live actor');
  for (const node of nodes) assert.equal(listeners(node, 'childadded'), 1, 're-entry subscribes nothing new');

  const second = crowd.bind(root, null, 12, 1, 'ship', null);
  assert.notEqual(second, first);
  assert.equal(root.hasEventListener('removed', first.invalidate), false, 'predecessor root listener removed');
  assert.equal(root.hasEventListener('removed', second.invalidate), true);
  for (const node of nodes) {
    assert.equal(node.hasEventListener('childadded', first.invalidate), false, 'stale invalidate cannot reach the successor');
    assert.equal(listeners(node, 'childadded'), 1);
    assert.equal(listeners(node, 'childremoved'), 1);
  }
  assert.equal(listeners(root, 'removed'), 1);

  first.dirty = false;
  mid.add(new THREE.Group());
  assert.equal(second.dirty, true, 'successor receives the hierarchy event');
  assert.equal(first.dirty, false, 'stale predecessor handler never fires');

  crowd.dispose();
  for (const node of nodes) {
    assert.equal(listeners(node, 'childadded'), 0);
    assert.equal(listeners(node, 'childremoved'), 0);
  }
  assert.equal(listeners(root, 'removed'), 0);
  crowd.dispose(); // dispose-twice must not throw or resurrect subscriptions
  assert.equal(crowd.bind(root, null, 13, 1, 'ship', null), undefined, 'disposed crowd binds nothing');
  assert.equal(listeners(root, 'removed'), 0);
});

// --- events: abort-mid-attach (failed compile) ---------------------------------
// Failure seam: a throwing morphAttributes read at the classify boundary stands in
// for a surface-resolver/carrier throw during the same visit — both occur after
// that node's listeners are installed and before its range refs are taken, which
// is exactly the partial-fitting state compile's cleanup must disconnect.

function throwingMorphGeometry(error = new Error('morph read refused')) {
  const geometry = new THREE.BoxGeometry();
  Object.defineProperty(geometry, 'morphAttributes', {
    configurable: true,
    get() { throw error; },
  });
  return geometry;
}
function fixMorphGeometry(geometry) {
  Object.defineProperty(geometry, 'morphAttributes', {
    configurable: true, writable: true, value: {},
  });
}

test('R007 events: a bind that fails mid-compile disconnects every partial listener; the retry subscribes exactly once', async t => {
  const scene = new THREE.Scene();
  const carriers = [];
  const crowd = createCrowdDraw(scene, { onMeshCreated: mesh => carriers.push(mesh) });
  t.after(() => crowd.dispose());
  const root = new THREE.Group();
  root.userData.kind = 'ship';
  const mid = new THREE.Group();
  // Both leaves share one material so the retry is a two-occupant fitting and
  // actually submits through its carrier (a lone occupant stays direct).
  const paint = new THREE.MeshStandardMaterial();
  const good = new THREE.Mesh(new THREE.BoxGeometry(), paint);
  const morphRefused = new Error('morph read refused');
  const badGeometry = throwingMorphGeometry(morphRefused);
  // Arm the throwing geometry by assignment, not construction: THREE.Mesh's
  // constructor calls updateMorphTargets(), which reads
  // geometry.morphAttributes, so `new THREE.Mesh(badGeometry, paint)` throws
  // here — before bind — and escapes the identity assert.throws below
  // unwrapped. A plain assignment reads nothing (the seam the recompile test
  // below already uses), so the first morph read is classify's inside the
  // asserted bind. fixMorphGeometry below disarms it before the retry binds.
  const bad = new THREE.Mesh(new THREE.BoxGeometry(), paint);
  bad.geometry = badGeometry;
  mid.add(good, bad);
  root.add(mid);
  scene.add(root);
  const nodes = [root, mid, good, bad];

  // bind's contract is rethrow, not swallow: compile forgets the partial
  // fitting and rethrows (bodyArchetypes compile catch), then bind forgets
  // again and rethrows the SAME error object ("surface the failure
  // unchanged"). Neither caller swallows it locally (sync's no-state branch
  // `actor ||= bind(...)`; renderer `_crowdDraw?.bind(...)`), so the fixture
  // must expect the throw — identity-checked here — before pinning that the
  // partial fitting left zero listeners behind.
  assert.throws(() => crowd.bind(root, null, 21, 1, 'ship', null),
    error => error === morphRefused,
    'failed bind propagates the original compile error unchanged after forgetting the partial fitting');
  assert.equal(listeners(root, 'removed'), 0, 'failed bind leaves no root listener');
  for (const node of nodes) {
    assert.equal(listeners(node, 'childadded'), 0, 'failed bind leaves no hierarchy listeners');
    assert.equal(listeners(node, 'childremoved'), 0);
  }

  fixMorphGeometry(badGeometry);
  const actor = crowd.bind(root, null, 21, 1, 'ship', null);
  assert.ok(actor, 'retry binds cleanly after the failure is cleared');
  assert.equal(listeners(root, 'removed'), 1, 'retry does not accumulate the orphan subscription');
  for (const node of nodes) {
    assert.equal(listeners(node, 'childadded'), 1);
    assert.equal(listeners(node, 'childremoved'), 1);
  }
  crowd.sync([root]);
  assert.equal(crowd.stats.instances, 2, 'retried fitting draws both occupants');
  assert.ok(carriers.length >= 1 && carriers.every(m => m.parent === scene));

  crowd.release(root);
  for (let i = 0; i < 140; i++) crowd.sync([]);
  assert.ok(carriers.every(m => m.parent === null),
    'released ranges age out and retire their carriers (no leaked refs pin them)');
});

test('R007 events: a recompile that fails during sync disconnects, stays dirty, and recovers on the next sync', t => {
  const scene = new THREE.Scene();
  const crowd = createCrowdDraw(scene);
  t.after(() => crowd.dispose());
  const root = new THREE.Group();
  root.userData.kind = 'ship';
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  root.add(leaf);
  scene.add(root);
  const actor = crowd.bind(root, null, 22, 1, 'ship', null);
  crowd.sync([root]);
  assert.equal(listeners(root, 'childadded'), 1);
  assert.equal(actor.dirty, false);

  leaf.geometry = throwingMorphGeometry();
  assert.throws(() => crowd.sync([root]), /morph read refused/);
  assert.equal(listeners(root, 'removed'), 0, 'failed recompile disconnects the partial fitting');
  assert.equal(listeners(root, 'childadded'), 0);
  assert.equal(listeners(leaf, 'childadded'), 0);
  assert.equal(actor.dirty, true, 'actor stays dirty so the next sync retries the compile');

  fixMorphGeometry(leaf.geometry);
  crowd.sync([root]);
  assert.equal(actor.dirty, false, 'retry compile completes');
  assert.equal(listeners(root, 'removed'), 1);
  assert.equal(listeners(root, 'childadded'), 1);
  assert.equal(listeners(leaf, 'childadded'), 1);
  assert.equal(crowd.stats.instances, 0,
    'a lone fitting stays on its direct leaf draw (sync single-occupant branch), undamaged by the failed recompile');
  assert.equal(leaf.visible, true);
});

// --- trace: drawable updateMatrixWorld walk counts -----------------------------
// Seam: instance-level updateMatrixWorld counter on a childless adopted leaf.
// Totals pin the guard across first draw / unchanged / transition / detach /
// slot reuse / device replacement (contextLost). The counter also sees any
// three-internal call, but the leaf is childless so recursion adds none beyond
// the one explicit call per stale frame; the parent chain is pre-updated once.
//
// Staleness seam (why a bare `leaf.position.x =` move pays NO walk): moving a
// Vector3 field by hand sets neither matrixWorldNeedsUpdate nor the composed
// local matrix, and drawable() gates on the flag before calling anything —
// `if (adopted && leaf.matrixWorldNeedsUpdate) leaf.updateMatrixWorld()`
// (bodyArchetypes drawable). Live, an adopted leaf goes stale in the
// presented-matrix pass: updatePresentedSceneMatrices drives
// updatePresentedObjectMatrices(movingRoots) (staticChildMatrices), which
// sets Object3D._sfPresentedMatrixPass and walks each root; the vendored
// updateMatrixWorld then DEFERS an invisible child (adopted leaves are
// visible=false via setCarrierOwned) by setting its matrixWorldNeedsUpdate
// and continuing WITHOUT calling the child's updateMatrixWorld. Crowd sync
// is the finisher that pays exactly that one deferred call, against the
// already-current parent matrixWorld. The fixture runs that same live pass
// on a.root between the move and the sync: the pass must flag the leaf and
// pay no leaf walk itself (counter stays), then sync pays exactly one.

test('R007 trace: adopted leaf updates its world matrix only when stale; detach stops it and reuse resumes it', t => {
  const scene = new THREE.Scene();
  const crowd = createCrowdDraw(scene);
  t.after(() => crowd.dispose());
  const world = { enterSerial: 7 };
  const run = {};
  const state = { world, run };
  // Two pickups sharing one geometry/material range: a lone occupant stays on
  // its direct leaf (sync single branch) and is never adopted/submitted, so the
  // guarded walk only exists once the pair submits through the carrier.
  const geometry = new THREE.BoxGeometry();
  const paint = new THREE.MeshBasicMaterial();
  const makePickup = (id, generation, x) => {
    const root = new THREE.Group();
    root.position.set(x, 0, 0);
    const leaf = new THREE.Mesh(geometry, paint);
    root.add(leaf);
    scene.add(root);
    root.updateMatrixWorld(true); // parent pose is current, as the renderer leaves it
    root.userData.presentationEntityId = id;
    root.userData.presentationOccupantGeneration = generation;
    const entity = { id, alive: true, occupantGeneration: generation };
    return { root, leaf, entity, record: { mesh: root, entity, viewCulled: false } };
  };
  const a = makePickup(42, 3, 10);
  const b = makePickup(43, 3, 30);
  const syncBoth = () => crowd.sync([a.record, b.record], [], { x: 0, z: 0 }, state);
  // The live invalidation producer for an adopted leaf (see seam note above):
  // run the presented pass over a.root only. a.root's own matrixWorld is
  // already current and never moves in this fixture, so the pass flags the
  // invisible adopted leaf stale and touches nothing else.
  const deferAdoptedLeaf = () => updatePresentedObjectMatrices([a.root], false);

  let calls = 0;
  const original = a.leaf.updateMatrixWorld.bind(a.leaf);
  a.leaf.updateMatrixWorld = (...args) => { calls++; return original(...args); };

  crowd.bind(a.root, world, 42, 3, 'pickup', run);
  crowd.bind(b.root, world, 43, 3, 'pickup', run);
  bodyPass.scene = scene;
  t.after(() => { bodyPass.scene = null; });
  syncBoth();
  assert.equal(calls, 1, 'a new fitting fills its row table once');
  calls = 0;
  assert.equal(a.leaf.userData.poolLeafVisible, true, 'adopted on submission');
  assert.equal(crowd.stats.instances, 2);

  a.leaf.position.x = 5;
  deferAdoptedLeaf();
  assert.equal(a.leaf.matrixWorldNeedsUpdate, true, 'presented pass deferred the invisible adopted leaf (flag set, matrixWorld not yet refreshed)');
  assert.equal(calls, 0, 'the deferral pass itself pays no leaf walk');
  syncBoth();
  assert.equal(calls, 1, 'one stale adopted leaf pays exactly one updateMatrixWorld');
  assert.equal(a.leaf.matrixWorld.elements[12], 15, 'instance pose reads the refreshed matrix');

  syncBoth();
  assert.equal(calls, 1, 'unchanged pose pays no walk');

  crowd.release(a.root);
  a.leaf.position.x = 9;
  syncBoth();
  assert.equal(calls, 1, 'detached row is no longer presented');
  assert.equal(a.leaf.matrixWorld.elements[12], 15, 'detached leaf matrix is left alone');

  a.entity.occupantGeneration = 4;
  a.root.userData.presentationOccupantGeneration = 4;
  crowd.bind(a.root, world, 42, 4, 'pickup', run);
  syncBoth();
  assert.equal(calls, 2, 'the reused slot fills its new row table once');
  calls = 1;
  a.leaf.position.x = 12;
  deferAdoptedLeaf();
  assert.equal(calls, 1, 'reuse deferral pays no walk itself');
  syncBoth();
  assert.equal(calls, 2, 'reused slot resumes guarded updates');
  assert.equal(a.leaf.matrixWorld.elements[12], 22);

  crowd.contextLost(); // device replacement: carriers retire, actors/ranges survive
  a.leaf.position.x = 20;
  syncBoth(); // first post-loss sync: adopted is still false inside drawable, so no leaf walk yet; restage lands on the presented-defer sync (live frame order: presented pass, then crowd sync)
  deferAdoptedLeaf();
  // After the loss the leaf is a visible direct leaf again, so the presented pass
  // itself pays the one updateMatrixWorld walk here instead of deferring it.
  assert.equal(calls, 3, 'post-restore deferral pays the one leaf walk itself');
  syncBoth();
  assert.equal(crowd.stats.instances, 2, 'carrier restaged after context loss');
  assert.equal(calls, 3, 'restaged sync pays no second walk');
  assert.equal(a.leaf.matrixWorld.elements[12], 30);
});

// --- trace: warm gem traverse walk counts ---------------------------------------

class CountingGroup extends THREE.Group {
  traverse(callback) {
    let visits = 0;
    super.traverse(node => { visits++; callback(node); });
    this.walkVisits = visits;
  }
}

test('R007 trace: warm walks exactly the gem subtree once per call and never duplicates carriers', t => {
  const scene = new THREE.Scene();
  const crowd = createCrowdDraw(scene);
  t.after(() => crowd.dispose());
  const pulse = new THREE.MeshBasicMaterial();
  pulse.pickupPulseSource = pulse;
  const pulsedLeaf = () => {
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(), pulse);
    leaf.samplePickupPulse = () => 1;
    return leaf;
  };
  const gem = new CountingGroup();
  const inner = new THREE.Group();
  inner.add(pulsedLeaf(), pulsedLeaf());
  gem.add(inner, new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  const root = new THREE.Group();
  root.userData.pickupVisual = 'scrap';
  root.userData.gem = gem;

  const carriers = () => scene.children.filter(m => m.isInstancedMesh || m.isBatchedMesh).length;
  assert.equal(crowd.warm(root), true);
  assert.equal(gem.walkVisits, 5, 'one visit per gem-subtree node (gem, inner, 2 pulsed, 1 plain)');
  assert.equal(carriers(), 2, 'one warm carrier per pulsed geometry');

  assert.equal(crowd.warm(root), true);
  assert.equal(gem.walkVisits, 5, 'second warm pays the same single subtree walk');
  assert.equal(carriers(), 2, 'second warm reuses ranges instead of staging duplicates');

  const bare = new THREE.Group();
  assert.equal(crowd.warm(bare), false, 'non-gem root warms nothing');
});
