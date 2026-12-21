// R029 trial — staticChildMatrices trace + events sites, single served realm.
//
// Load seam (same proven pattern as test/static-lod-leaf-matrices.test.mjs
// "vendored frozen ancestors"): the browser serves `three` from
// ./vendor/three.module.js (index.html importmap), so this file loads a
// fresh staticChildMatrices copy with `three` redirected to the vendor
// build and builds every fixture from that same vendor realm. A plain
// node_modules `three` import would be a second, unpatched realm whose
// Object3D.prototype.updateMatrixWorld never equals the vendor base, so
// updateMatrixWorldSteps would always take its delegation fallback.
//
// Trace sites are STOP-COLD in the shipped code (no hunks): the tests below
// pin the honest seams that forbid a skip — first pose, unchanged pose,
// transition, hidden-root deferral owned by updatePresentedObjectMatrices
// itself, detach/slot reuse through a new parent, and atomic delegation
// for subclass-owned roots/children. GPU upload/device replacement is NOT
// asserted here (no renderer boot in this packet): the vendor-proof limit
// is that draws read object.matrixWorld every frame
// (vendor/three.module.js projectMesh/projectObject), so any stale CPU
// matrixWorld would reach the GPU unchanged on any device state.
//
// Events sites carry the only hunks: a failed first projection admission
// or a half-attached rigid subscription now disconnects and drops
// ownership instead of retaining a poisoned half-admission. Tests drive
// the live THREE bus (Object3D.add/remove dispatch childadded /
// childremoved / removed — vendor/three.core.js) and count the exact
// _listeners entries, the same census seam presented-scene-matrices uses.
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';

const vendorUrl = new URL('../vendor/three.module.js', import.meta.url).href;
const helperUrl = new URL('../src/render/staticChildMatrices.js?night-r029', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'three' && context.parentURL === helperUrl) {
      return { url: vendorUrl, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
let H;
try {
  H = await import(helperUrl);
} finally {
  hook.deregister();
}
const THREE = await import(vendorUrl);
const projectionKey = Symbol.for('spaceface.staticProjectionGroup');

const listeners = (object, type) => object._listeners?.[type]?.length ?? 0;
const tick = async () => { await Promise.resolve(); await Promise.resolve(); };
const drive = (steps) => { for (const _ of steps) void _; };

function projectionMesh(geometry, material, x) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, 0, -5);
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  // frustumCulled=false keeps these fixtures out of admitRigidGroup (its
  // uncullled-child bail), so the projection listener census stays exact.
  mesh.frustumCulled = false;
  return mesh;
}

function projectionGroup(count) {
  const geometry = new THREE.PlaneGeometry();
  const material = new THREE.MeshBasicMaterial();
  const group = new THREE.Group();
  const meshes = [];
  for (let i = 0; i < count; i++) {
    const mesh = projectionMesh(geometry, material, i);
    group.add(mesh);
    meshes.push(mesh);
  }
  return { group, geometry, material, meshes };
}

function rigidGroup() {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshBasicMaterial();
  const group = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(i * 3, 0, 0);
    group.add(mesh);
  }
  return { group, geometry, material };
}

// ---------------------------------------------------------------- events

test('projection subscription: init, re-admit, live graft, invalidate, re-admit', async () => {
  const { group, geometry, material } = projectionGroup(5);
  H.freezeStaticChildMatrices(group);
  assert.equal(listeners(group, 'childadded'), 1);
  assert.equal(listeners(group, 'childremoved'), 1);
  assert.equal(group[projectionKey].length, 5);

  // Re-admit of the same group (freeze pass + direct call) adds nothing.
  H.freezeStaticChildMatrices(group);
  H.admitStaticProjectionGroup(group);
  assert.equal(listeners(group, 'childadded'), 1, 're-admit must not duplicate childadded');
  assert.equal(listeners(group, 'childremoved'), 1, 're-admit must not duplicate childremoved');

  // Live bus delivery: append and removal refresh rows via the listener.
  const extra = projectionMesh(geometry, material, 9);
  group.add(extra);
  await tick();
  assert.equal(group[projectionKey].length, 6);
  assert.equal(group[projectionKey][5].object, extra);
  group.remove(extra);
  await tick();
  assert.equal(group[projectionKey].length, 5);

  // Teardown disconnects exactly once; a second invalidate is a no-op and
  // a later graft cannot reach the dead owner.
  H.invalidateStaticProjectionGroup(group);
  assert.equal(listeners(group, 'childadded'), 0);
  assert.equal(listeners(group, 'childremoved'), 0);
  assert.equal(group[projectionKey], undefined);
  H.invalidateStaticProjectionGroup(group);
  assert.equal(listeners(group, 'childadded'), 0);
  const graft = projectionMesh(geometry, material, 12);
  group.add(graft);
  await tick();
  assert.equal(group[projectionKey], undefined, 'a stale subscription must not recreate rows');

  // Re-entry admits a fresh owner exactly once, including the graft.
  H.admitStaticProjectionGroup(group);
  assert.equal(listeners(group, 'childadded'), 1);
  assert.equal(listeners(group, 'childremoved'), 1);
  assert.equal(group[projectionKey].length, 6);
  assert.equal(group[projectionKey][5].object, graft);
  geometry.dispose();
  material.dispose();
});

test('projection stale microtask cannot reach its successor', async () => {
  const { group, geometry, material } = projectionGroup(4);
  H.admitStaticProjectionGroup(group);
  assert.equal(listeners(group, 'childadded'), 1);

  // The graft schedules the batched refresh microtask and drops the key
  // synchronously; invalidate lands before that microtask runs.
  const graft = projectionMesh(geometry, material, 7);
  group.add(graft);
  assert.equal(group[projectionKey], undefined, 'pending refresh drops the presented rows');
  H.invalidateStaticProjectionGroup(group);
  await tick();
  assert.equal(group[projectionKey], undefined, 'the scheduled refresh must not resurrect rows');
  assert.equal(listeners(group, 'childadded'), 0);
  assert.equal(listeners(group, 'childremoved'), 0);

  H.admitStaticProjectionGroup(group);
  assert.equal(group[projectionKey].length, 5);
  assert.equal(group[projectionKey][4].object, graft);
  geometry.dispose();
  material.dispose();
});

test('projection abort-mid-attach disconnects, drops ownership, retry attaches once', async () => {
  const { group, geometry, material } = projectionGroup(4);
  const original = group.addEventListener.bind(group);
  group.addEventListener = (type, listener) => {
    if (type === 'childremoved') throw new Error('r029-attach-boom');
    return original(type, listener);
  };
  assert.throws(() => H.admitStaticProjectionGroup(group), /r029-attach-boom/);
  assert.equal(listeners(group, 'childadded'), 0, 'the half-attached listener must be disconnected');
  assert.equal(listeners(group, 'childremoved'), 0);
  assert.equal(group[projectionKey], undefined, 'failed setup must not retain ownership rows');

  delete group.addEventListener;
  H.admitStaticProjectionGroup(group);
  assert.equal(listeners(group, 'childadded'), 1);
  assert.equal(listeners(group, 'childremoved'), 1);
  assert.equal(group[projectionKey].length, 4);

  const extra = projectionMesh(geometry, material, 3);
  group.add(extra);
  await tick();
  assert.equal(group[projectionKey].length, 5, 'retry admission receives live grafts');
  geometry.dispose();
  material.dispose();
});

test('projection abort-mid-attach cannot strip a successor admitted inside the throw', async () => {
  const { group, geometry, material, meshes } = projectionGroup(4);
  const original = group.addEventListener.bind(group);
  let swapped = false;
  let successorRows;
  group.addEventListener = (type, listener) => {
    if (type === 'childremoved' && !swapped) {
      swapped = true;
      // The seam the outer (owner1) catch is about to fail through:
      // invalidate drops owner1, then admit mints the successor owner2
      // resident (rows key installed, first === Infinity, listeners on).
      // The inner childremoved attach re-enters this override with
      // swapped set and delegates, so owner2 attaches fully before the
      // throw below reaches owner1's catch.
      H.invalidateStaticProjectionGroup(group);
      H.admitStaticProjectionGroup(group);
      successorRows = group[projectionKey];
      throw new Error('r029-successor-boom');
    }
    return original(type, listener);
  };
  assert.throws(() => H.admitStaticProjectionGroup(group), /r029-successor-boom/);
  assert.equal(group[projectionKey], successorRows, 'outer catch must not delete the successor rows key');
  assert.equal(group[projectionKey].length, 4);
  assert.equal(group[projectionKey][0].object, meshes[0]);
  assert.equal(listeners(group, 'childadded'), 1, 'successor childadded listener survives the outer catch');
  assert.equal(listeners(group, 'childremoved'), 1, 'successor childremoved listener survives the outer catch');

  // A later (redundant) admit of the resident successor is a no-op that
  // strips nothing, and live grafts still deliver through its listeners.
  delete group.addEventListener;
  H.admitStaticProjectionGroup(group);
  assert.equal(group[projectionKey], successorRows);
  assert.equal(listeners(group, 'childadded'), 1);
  assert.equal(listeners(group, 'childremoved'), 1);
  const extra = projectionMesh(geometry, material, 8);
  group.add(extra);
  await tick();
  assert.equal(group[projectionKey].length, 5, 'successor receives the later graft');
  assert.equal(group[projectionKey][4].object, extra);
  geometry.dispose();
  material.dispose();
});

test('projection abort cleanup cannot strip a successor swapped in during its first removal', async () => {
  const { group, geometry, material, meshes } = projectionGroup(4);
  const addOriginal = group.addEventListener.bind(group);
  const removeOriginal = group.removeEventListener.bind(group);
  let addBoomDone = false;
  let removeSwapped = false;
  let successorRows;
  group.addEventListener = (type, listener) => {
    if (type === 'childremoved' && !addBoomDone) {
      addBoomDone = true;
      throw new Error('r029-remove-swap-boom');
    }
    return addOriginal(type, listener);
  };
  group.removeEventListener = (type, listener) => {
    // The first cleanup removal swaps the successor in, then delegates:
    // the delegated removal must reach only the failed owner's listener.
    if (!removeSwapped) {
      removeSwapped = true;
      H.invalidateStaticProjectionGroup(group);
      H.admitStaticProjectionGroup(group);
      successorRows = group[projectionKey];
    }
    return removeOriginal(type, listener);
  };
  assert.throws(() => H.admitStaticProjectionGroup(group), /r029-remove-swap-boom/);
  assert.ok(successorRows, 'the removal override must admit the successor');
  assert.equal(group[projectionKey], successorRows, 'outer cleanup must not delete the successor rows key');
  assert.equal(group[projectionKey].length, 4);
  assert.equal(group[projectionKey][0].object, meshes[0]);
  assert.equal(listeners(group, 'childadded'), 1, 'successor childadded listener survives the delegated removal');
  assert.equal(listeners(group, 'childremoved'), 1, 'successor childremoved listener survives the second cleanup removal');

  delete group.addEventListener;
  delete group.removeEventListener;
  H.admitStaticProjectionGroup(group);
  assert.equal(group[projectionKey], successorRows, 'redundant admit keeps the resident successor');
  assert.equal(listeners(group, 'childadded'), 1);
  assert.equal(listeners(group, 'childremoved'), 1);
  const extra = projectionMesh(geometry, material, 8);
  group.add(extra);
  await tick();
  assert.equal(group[projectionKey].length, 5, 'successor receives the later graft');
  assert.equal(group[projectionKey][4].object, extra);
  geometry.dispose();
  material.dispose();
});

test('projection invalidate cannot strip a successor swapped in during its first removal', async () => {
  const { group, geometry, material, meshes } = projectionGroup(4);
  H.admitStaticProjectionGroup(group);
  assert.equal(listeners(group, 'childadded'), 1);
  const removeOriginal = group.removeEventListener.bind(group);
  let removeSwapped = false;
  let successorRows;
  group.removeEventListener = (type, listener) => {
    if (!removeSwapped) {
      removeSwapped = true;
      H.invalidateStaticProjectionGroup(group);
      H.admitStaticProjectionGroup(group);
      successorRows = group[projectionKey];
    }
    return removeOriginal(type, listener);
  };
  H.invalidateStaticProjectionGroup(group);
  assert.ok(successorRows, 'the removal override must admit the successor');
  assert.equal(group[projectionKey], successorRows, 'outer invalidate must not strip the successor rows key');
  assert.equal(group[projectionKey].length, 4);
  assert.equal(group[projectionKey][0].object, meshes[0]);
  assert.equal(listeners(group, 'childadded'), 1, 'successor childadded listener survives the delegated removal');
  assert.equal(listeners(group, 'childremoved'), 1, 'successor childremoved listener survives the second invalidate removal');

  delete group.removeEventListener;
  H.admitStaticProjectionGroup(group);
  assert.equal(group[projectionKey], successorRows, 'redundant admit keeps the resident successor');
  assert.equal(listeners(group, 'childadded'), 1);
  assert.equal(listeners(group, 'childremoved'), 1);
  const extra = projectionMesh(geometry, material, 8);
  group.add(extra);
  await tick();
  assert.equal(group[projectionKey].length, 5, 'successor receives the later graft');
  assert.equal(group[projectionKey][4].object, extra);
  geometry.dispose();
  material.dispose();
});

test('projection refresh cannot overwrite a successor swapped in mid-refresh', async () => {
  const { group, geometry, material, meshes } = projectionGroup(4);
  H.admitStaticProjectionGroup(group);
  const graft = projectionMesh(geometry, material, 7);
  const realGeometry = graft.geometry;
  let swapped = false;
  let successorRows;
  // Accessor seam at the projectionRow destructure: the first geometry
  // read inside the batched refresh swaps the successor in mid-loop.
  Object.defineProperty(graft, 'geometry', {
    configurable: true,
    enumerable: true,
    get() {
      if (!swapped) {
        swapped = true;
        H.invalidateStaticProjectionGroup(group);
        H.admitStaticProjectionGroup(group);
        successorRows = group[projectionKey];
      }
      return realGeometry;
    },
  });
  group.add(graft);
  await tick();
  await tick();
  assert.ok(successorRows, 'the accessor seam must swap the successor mid-refresh');
  assert.equal(group[projectionKey], successorRows, 'stale refresh must not overwrite the successor rows key');
  assert.equal(group[projectionKey].length, 5);
  for (let i = 0; i < 4; i++) assert.equal(group[projectionKey][i].object, meshes[i]);
  assert.equal(group[projectionKey][4].object, graft);
  assert.equal(listeners(group, 'childadded'), 1, 'successor childadded listener survives the mid-refresh swap');
  assert.equal(listeners(group, 'childremoved'), 1, 'successor childremoved listener survives the mid-refresh swap');
  geometry.dispose();
  material.dispose();
});

test('rigid subscription: replacement, dispose-twice, stale dispose vs successor', () => {
  const { group, geometry, material } = rigidGroup();
  H.freezeStaticChildMatrices(group);
  const first = group.sfRigidGroup;
  assert.ok(first?.batch, 'a four-copy rigid group mints a batch');
  // Exact bus census: projection owns childadded + one childremoved,
  // the rigid batch owns the second childremoved + removed.
  assert.equal(listeners(group, 'childadded'), 1);
  assert.equal(listeners(group, 'childremoved'), 2);
  assert.equal(listeners(group, 'removed'), 1);

  let firstDisposed = 0;
  first.batch.addEventListener('dispose', () => { firstDisposed++; });
  const firstDispose = first.dispose;
  H.freezeStaticChildMatrices(group);
  assert.equal(firstDisposed, 1, 're-admit retires the replaced batch exactly once');
  const second = group.sfRigidGroup;
  assert.notEqual(second, first);
  assert.notEqual(second.batch, first.batch);
  assert.equal(listeners(group, 'childadded'), 1);
  assert.equal(listeners(group, 'childremoved'), 2);
  assert.equal(listeners(group, 'removed'), 1);

  let secondDisposed = 0;
  second.batch.addEventListener('dispose', () => { secondDisposed++; });
  second.dispose();
  assert.equal(group.sfRigidGroup, null);
  assert.equal(secondDisposed, 1);
  assert.equal(listeners(group, 'childadded'), 1, 'projection subscription survives rigid dispose');
  assert.equal(listeners(group, 'childremoved'), 1, 'only the rigid childremoved listener is gone');
  assert.equal(listeners(group, 'removed'), 0);
  second.dispose();
  assert.equal(secondDisposed, 1, 'dispose-twice must not re-dispose the batch');

  H.freezeStaticChildMatrices(group);
  const third = group.sfRigidGroup;
  assert.ok(third?.batch);
  let thirdDisposed = 0;
  third.batch.addEventListener('dispose', () => { thirdDisposed++; });
  firstDispose();
  second.dispose();
  assert.equal(group.sfRigidGroup, third, 'a stale dispose cannot reach its successor');
  assert.equal(thirdDisposed, 0);
  assert.equal(listeners(group, 'childremoved'), 2);
  assert.equal(listeners(group, 'removed'), 1);
  third.dispose();
  geometry.dispose();
  material.dispose();
});

test('rigid batch retires once on live childremoved and once on removed', () => {
  // childremoved path: removing a child of the rigid group.
  const a = rigidGroup();
  H.freezeStaticChildMatrices(a.group);
  let aDisposed = 0;
  a.group.sfRigidGroup.batch.addEventListener('dispose', () => { aDisposed++; });
  a.group.remove(a.group.children[0]);
  assert.equal(aDisposed, 1);
  assert.equal(a.group.sfRigidGroup, null);
  assert.equal(listeners(a.group, 'removed'), 0);
  assert.equal(listeners(a.group, 'childremoved'), 1, 'only projection remains subscribed');
  a.geometry.dispose();
  a.material.dispose();

  // removed path: detaching the rigid group itself from its parent.
  const b = rigidGroup();
  const scene = new THREE.Scene();
  scene.add(b.group);
  H.freezeStaticChildMatrices(b.group);
  let bDisposed = 0;
  b.group.sfRigidGroup.batch.addEventListener('dispose', () => { bDisposed++; });
  scene.remove(b.group);
  assert.equal(bDisposed, 1);
  assert.equal(b.group.sfRigidGroup, null);
  assert.equal(listeners(b.group, 'removed'), 0);
  assert.equal(listeners(b.group, 'childremoved'), 1, 'only projection remains subscribed');
  b.geometry.dispose();
  b.material.dispose();
});

test('rigid abort-mid-attach disconnects both rigid listeners, retry attaches once', () => {
  const { group, geometry, material } = rigidGroup();
  const original = group.addEventListener.bind(group);
  group.addEventListener = (type, listener) => {
    if (type === 'removed') throw new Error('r029-rigid-boom');
    return original(type, listener);
  };
  assert.throws(() => H.freezeStaticChildMatrices(group), /r029-rigid-boom/);
  assert.equal(group.sfRigidGroup, null, 'failed setup leaves no rigid record');
  assert.equal(listeners(group, 'removed'), 0, 'the rigid removed listener was never half-kept');
  assert.equal(listeners(group, 'childremoved'), 1, 'only the projection listener remains');

  delete group.addEventListener;
  H.freezeStaticChildMatrices(group);
  assert.ok(group.sfRigidGroup?.batch, 'retry mints the batch');
  assert.equal(listeners(group, 'childadded'), 1);
  assert.equal(listeners(group, 'childremoved'), 2);
  assert.equal(listeners(group, 'removed'), 1);
  group.sfRigidGroup.dispose();
  geometry.dispose();
  material.dispose();
});

// ----------------------------------------------------------------- trace

test('presented pass: first pose, unchanged, transition, hidden deferral, slot reuse', () => {
  const root = new THREE.Group();
  root.position.set(10, 0, 0);
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  leaf.position.set(2, 0, 0);
  root.add(leaf);
  assert.equal(leaf.matrixWorld.elements[12], 0, 'first-draw state is the identity matrixWorld');

  H.updatePresentedObjectMatrices([root]);
  assert.equal(leaf.matrixWorld.elements[12], 12, 'first presented pass poses the subtree');
  H.updatePresentedObjectMatrices([root]);
  assert.equal(leaf.matrixWorld.elements[12], 12, 'unchanged pose is stable across passes');

  root.position.set(20, 0, 0);
  H.updatePresentedObjectMatrices([root]);
  assert.equal(leaf.matrixWorld.elements[12], 22, 'a transition reposes the subtree');

  // Hidden roots owe their latest pose on re-entry: the presented pass
  // itself defers the walk and keeps the dirty flag.
  root.visible = false;
  root.position.set(30, 0, 0);
  H.updatePresentedObjectMatrices([root]);
  assert.equal(leaf.matrixWorld.elements[12], 22, 'hidden root work is deferred, not dropped');
  assert.equal(root.matrixWorldNeedsUpdate, true);
  root.visible = true;
  H.updatePresentedObjectMatrices([root]);
  assert.equal(leaf.matrixWorld.elements[12], 32, 're-entry lands the latest pose');

  // Detach / slot reuse: the same root under a new parent follows the new
  // parent's matrixWorld; nothing about the old slot survives.
  const holder = new THREE.Group();
  holder.position.set(100, 0, 0);
  holder.add(root);
  H.updatePresentedObjectMatrices([holder]);
  assert.equal(leaf.matrixWorld.elements[12], 132);
  const holder2 = new THREE.Group();
  holder2.position.set(200, 0, 0);
  holder2.add(root);
  H.updatePresentedObjectMatrices([holder2]);
  assert.equal(leaf.matrixWorld.elements[12], 232, 'reparented slot reuse reposes from the new parent');
  leaf.geometry.dispose();
  leaf.material.dispose();
});

test('stepped walk delegates subclass-owned roots and children atomically', () => {
  const base = THREE.Object3D.prototype.updateMatrixWorld;

  // Root override: the stepped walk cannot prove the subclass subtree
  // clean, so it delegates the whole root exactly once.
  const root = new THREE.Group();
  root.position.set(5, 0, 0);
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  leaf.position.set(2, 0, 0);
  root.add(leaf);
  let rootCalls = 0;
  root.updateMatrixWorld = function (force) { rootCalls++; return base.call(this, force); };
  drive(H.updateMatrixWorldSteps(root, true));
  assert.equal(rootCalls, 1, 'overridden root delegates atomically');
  assert.equal(leaf.matrixWorld.elements[12], 7);

  // Child override: the plain sibling is walked by the stepped loop, the
  // owned child is delegated exactly once per pass.
  const parent = new THREE.Group();
  parent.position.set(10, 0, 0);
  const plain = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  plain.position.set(1, 0, 0);
  const owned = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  owned.position.set(2, 0, 0);
  let ownedCalls = 0;
  owned.updateMatrixWorld = function (force) { ownedCalls++; return base.call(this, force); };
  parent.add(plain, owned);
  drive(H.updateMatrixWorldSteps(parent, true));
  assert.equal(ownedCalls, 1, 'overridden child delegates atomically under a forced walk');
  assert.equal(plain.matrixWorld.elements[12], 11);
  assert.equal(owned.matrixWorld.elements[12], 12);

  // Unforced pass after a pose write still reaches the owned child.
  parent.position.set(20, 0, 0);
  drive(H.updateMatrixWorldSteps(parent));
  assert.equal(ownedCalls, 2);
  assert.equal(plain.matrixWorld.elements[12], 21);
  assert.equal(owned.matrixWorld.elements[12], 22);
  for (const mesh of [leaf, plain, owned]) {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});
