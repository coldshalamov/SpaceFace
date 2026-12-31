import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

import {
  applyBoundMeshVisibility,
  applyEntityMeshVisibility,
  bodyDrawn,
  noteBodyDrawn,
  shouldSubmitEntityMesh,
} from '../src/render/entityMeshVisibility.js';

test('player and forced roots stay submitted; only true off-screen roots drop', () => {
  assert.equal(shouldSubmitEntityMesh({ isPlayer: true, hidden: true }), true);
  assert.equal(shouldSubmitEntityMesh({ forceRender: true, hidden: true }), true);
  assert.equal(shouldSubmitEntityMesh({ neverCull: true, hidden: true }), true);
  assert.equal(shouldSubmitEntityMesh({ hidden: true }), false);
  assert.equal(shouldSubmitEntityMesh({ hidden: false }), true);
  // Middle band is still in the query picture. LOD1 traffic and stations that no
  // longer cast realtime shadows must stay visible.
  assert.equal(shouldSubmitEntityMesh({ middleBand: true }), true);
  assert.equal(shouldSubmitEntityMesh({ middleBand: true, allowShadowCast: false, type: 'ship' }), true);
  assert.equal(shouldSubmitEntityMesh({ middleBand: true, allowShadowCast: false, type: 'station' }), true);
  assert.equal(shouldSubmitEntityMesh({ projectedPx: 4, type: 'ship' }), true);
  assert.equal(shouldSubmitEntityMesh({ projectedPx: 4, type: 'station' }), true);
  assert.equal(shouldSubmitEntityMesh({ presentationTier: 'R1_RUNWAY' }), false,
    'runway packages stay resident but are not submitted');
  assert.equal(shouldSubmitEntityMesh({ isPlayer: true, presentationTier: 'R1_RUNWAY' }), true);
  assert.equal(shouldSubmitEntityMesh({ presentationTier: 'R0_GLASS' }), true);
});

test('a solid inside the contact horizon submits off the camera; concealment still wins', () => {
  // The contact horizon is the player's collision reach, not the screen. A loose cargo pod
  // 500 wu behind the camera can still be rammed, so its root must submit; a rider still
  // inside its container is hidden before the horizon clause is reached.
  assert.equal(shouldSubmitEntityMesh({ presentationTier: 'R1_RUNWAY', contactHorizon: true }), true);
  assert.equal(shouldSubmitEntityMesh({ contactHorizon: true, onLiveGlass: false }), true);
  assert.equal(shouldSubmitEntityMesh({ contactHorizon: true, hidden: true }), false,
    'a concealed rider never draws just because it is inside the hit band');
  assert.equal(shouldSubmitEntityMesh({ contactHorizon: true, geometryPending: true }), true,
    'pending geometry cannot hide a contact');
});

test('the completed activity frame owns glass submission while runway stays resident-only', () => {
  const activityFrame = {
    complete: true,
    renderGlassIds: new Set([7]),
    renderRunwayIds: new Set([8]),
  };
  assert.equal(shouldSubmitEntityMesh({ activityFrame, entityId: 7 }), true);
  assert.equal(shouldSubmitEntityMesh({ activityFrame, entityId: 8 }), false);
  assert.equal(shouldSubmitEntityMesh({ activityFrame, entityId: 9 }), false,
    'metadata/unloaded entities outside the frame do not keep an Object3D submitted');
  assert.equal(shouldSubmitEntityMesh({ activityFrame, entityId: 9, ledgerRow: true }), true,
    'a far/field/dressing ledger row the frame never names still draws under distance policy');
  assert.equal(shouldSubmitEntityMesh({ activityFrame, entityId: 9, ledgerRow: true, presentationTier: 'R2_METADATA' }), false,
    'a ledger row demoted to metadata stays unsubmitted');
  assert.equal(shouldSubmitEntityMesh({ activityFrame, entityId: 8, ledgerRow: true }), false,
    'a ledger row on the runway keeps runway semantics');
  assert.equal(shouldSubmitEntityMesh({ activityFrame, entityId: 7, snapshotMissing: true, alreadyDrawn: true }), true,
    'a shown root keeps its last pose through a fence gap');
  assert.equal(shouldSubmitEntityMesh({ activityFrame, entityId: 7, isPlayer: true, snapshotMissing: true }), true,
    'the player keeps its last safe visibility through a fenced-pose gap');
});

test('a root inside the live glass submits even when the sim frame still classes it runway', () => {
  // The activity frame derives its glass at the requested zoom and a fixed aspect; a dynamically
  // zoomed-out live camera can place a runway-classed hull on the real screen. Submission there is
  // the live frustum's call — otherwise the hull is hidden while its HUD markers still draw.
  const activityFrame = {
    complete: true,
    renderGlassIds: new Set([7]),
    renderRunwayIds: new Set([8]),
  };
  assert.equal(shouldSubmitEntityMesh({ activityFrame, entityId: 8, onLiveGlass: true }), true,
    'runway-classed but inside the live glass submits');
  assert.equal(shouldSubmitEntityMesh({ activityFrame, entityId: 9, onLiveGlass: true }), true,
    'unlisted on a complete frame but inside the live glass submits');
  assert.equal(shouldSubmitEntityMesh({ activityFrame, entityId: 8, onLiveGlass: false }), false,
    'off the live glass keeps runway residency semantics');
  assert.equal(shouldSubmitEntityMesh({ activityFrame, entityId: 8, onLiveGlass: true, authoredPending: true }), true,
    'pending work does not hide an on-glass root');
  assert.equal(shouldSubmitEntityMesh({ activityFrame, entityId: 8, onLiveGlass: true, pipelinesPending: true }), true,
    'pending work does not hide an on-glass root');
  assert.equal(shouldSubmitEntityMesh({ activityFrame, entityId: 8, onLiveGlass: true, geometryPending: true }), true,
    'pending work does not hide an on-glass root');
  assert.equal(shouldSubmitEntityMesh({ activityFrame, entityId: 8, onLiveGlass: true, snapshotMissing: true, alreadyDrawn: true }), true,
    'a shown body keeps its last pose on the live glass');
  assert.equal(shouldSubmitEntityMesh({ activityFrame, entityId: 8, onLiveGlass: true, hidden: true }), false,
    'a root outside the query bounds entirely stays hidden');
});

test('visibility helper only writes when the flag changes', () => {
  const mesh = { visible: true };
  assert.equal(applyEntityMeshVisibility(mesh, false), true);
  assert.equal(mesh.visible, false);
  assert.equal(applyEntityMeshVisibility(mesh, false), false);
  assert.equal(applyEntityMeshVisibility(mesh, true), true);
  assert.equal(mesh.visible, true);
});

test('a bind commit preserves the prior visible state', () => {
  const held = { visible: false, userData: { sfResidencyHeld: true } };
  assert.equal(applyBoundMeshVisibility(held, true, true), true);
  assert.equal(held.visible, true, 'the replacement inherits the shown body');
  const free = { visible: false, userData: {} };
  assert.equal(applyBoundMeshVisibility(free, true, false), true);
  assert.equal(free.visible, true, 'an unheld rebound root restores its prior visibility');
  assert.equal(applyBoundMeshVisibility({ visible: true }, false, false), true);
});

test('a protected root is never hidden by a residency hold in the submit pass', () => {
  // The manager refuses to hold protected roots, but a stale hold from before the latch must
  // not turn into a one-frame hide either: the submit verdict is protected-first.
  for (const protection of [{ isPlayer: true }, { forceRender: true }, { neverCull: true }]) {
    assert.equal(shouldSubmitEntityMesh({ ...protection, residencyHeld: true, hidden: true }), true);
    const mesh = { visible: false, userData: { sfResidencyHeld: true } };
    assert.equal(applyEntityMeshVisibility(mesh,
      shouldSubmitEntityMesh({ ...protection, residencyHeld: true })), true);
    assert.equal(mesh.visible, true, 'the protected root is re-shown (manager clears the hold)');
  }
});

test('the live camera owns submission in both directions, independent of sim glass membership', () => {
  const activityFrame = {
    complete: true,
    renderGlassIds: new Set([7]),
    renderRunwayIds: new Set([8]),
  };
  assert.equal(shouldSubmitEntityMesh({ activityFrame, entityId: 7, onLiveGlass: false }), false,
    'the wider deterministic sim glass must not submit an off-camera body');
  assert.equal(shouldSubmitEntityMesh({ activityFrame, entityId: 9, ledgerRow: true, onLiveGlass: false }), false,
    'an off-camera ledger root stays resident without being submitted');
  assert.equal(shouldSubmitEntityMesh({ entityId: 8, presentationTier: 'R1_RUNWAY', onLiveGlass: true }), true,
    'a live camera arrival draws before the next activity-frame publication');
  assert.equal(shouldSubmitEntityMesh({ entityId: 9, presentationTier: 'R2_METADATA', onLiveGlass: true }), true,
    'a retained ready root on the real screen does not disappear on a stale sim tier');
  assert.equal(shouldSubmitEntityMesh({ isPlayer: true, onLiveGlass: false }), true);
  assert.equal(shouldSubmitEntityMesh({ forceRender: true, onLiveGlass: false }), true);
  assert.equal(shouldSubmitEntityMesh({ onLiveGlass: true, authoredPending: true }), true);
  assert.equal(shouldSubmitEntityMesh({ onLiveGlass: true, pipelinesPending: true }), true);
  assert.equal(shouldSubmitEntityMesh({ onLiveGlass: true, geometryPending: true }), true);
  assert.equal(shouldSubmitEntityMesh({ onLiveGlass: true, snapshotMissing: true, alreadyDrawn: true }), true);
});

test('authored station and place commits merge static plates before freeze', async () => {
  const source = await readFile(new URL('../src/render/partsLibrary.js', import.meta.url), 'utf8');
  // Place-prop HLOD substrate is unique per place: safe to merge before freeze.
  assert.match(source, /optimizeStaticBatchesForRoot\(placed\)/);
  assert.match(source, /freezeStaticChildMatrices\(placed\)/);
  // Station HLOD substrate shares fallback primitives across stations: merging it would fabricate
  // non-shared geometry whose later disposal corrupts the shared set (PQ-193.12), so it freezes only.
  assert.match(source, /freezeStaticChildMatrices\(stationed\)/);
  assert.doesNotMatch(source, /optimizeStaticBatchesForRoot\(stationed\)/);
  // The authored place root merges inside buildPlacePropRootSteps via the static batch collector before
  // LOD/material binding; the commit freezes it. Re-batching at commit would orphan LOD bindings.
  const builder = source.match(/function\* buildPlacePropRootSteps[\s\S]*?yield\* staticBatches\.flushSteps\(\);/);
  assert.ok(builder, 'buildPlacePropRoot flushes the static batch collector on the authored root');
  assert.match(source, /freezeStaticChildMatrices\(authored\.root\)/);
  assert.doesNotMatch(source, /optimizeStaticBatchesForRoot\(authored\.root\)/);
});

test('default video settings still request full picture quality', async () => {
  const source = await readFile(new URL('../src/core/defaultSettings.js', import.meta.url), 'utf8');
  assert.match(source, /renderScale:\s*1(?:\.0)?/);
  assert.match(source, /bloom:\s*true/);
  // Sun shadow-maps default OFF (the realtime sun pass produced the crawling miscolored clumps);
  // grounding still comes from the always-on contact shadows. Opt-in remains under settings.
  assert.match(source, /shadows:\s*false/);
  assert.match(source, /pixelRatioCap:\s*2/);
  assert.match(source, /particleQuality:\s*'medium'/);
});

test('bodyDrawn follows the submit verdict the renderer applies, not mesh binding', () => {
  // The producer sequence both renderer submit sweeps run per row: verdict ->
  // applyEntityMeshVisibility -> noteBodyDrawn(id, mesh.visible !== false).
  const mesh = { visible: true };
  const submitRow = (id, options) => {
    const wantsVisible = shouldSubmitEntityMesh(options);
    applyEntityMeshVisibility(mesh, wantsVisible);
    noteBodyDrawn(id, mesh.visible !== false);
  };
  submitRow(9101, { authoredPending: true });
  assert.equal(bodyDrawn(9101), true, 'pending work does not hide a submitted root');
  submitRow(9101, { authoredPending: false });
  assert.equal(bodyDrawn(9101), true, 'the submitted row is drawn');
  submitRow(9101, { hidden: true });
  assert.equal(bodyDrawn(9101), false, 'a later refused submit clears the verdict');
  // Unbind clears under the mark owner's id, so a recycled id starts undrawn.
  submitRow(9101, {});
  assert.equal(bodyDrawn(9101), true);
  noteBodyDrawn(9101, false);
  assert.equal(bodyDrawn(9101), false);
  assert.equal(bodyDrawn(null), false);
  assert.equal(bodyDrawn(undefined), false);
  noteBodyDrawn(null, true);
  assert.equal(bodyDrawn(null), false, 'a null id never records a verdict');
});

test('a recycled entity ID cannot inherit the previous occupant drawn verdict', () => {
  assert.equal(noteBodyDrawn(9201, true, 7), true);
  assert.equal(bodyDrawn(9201, 7), true);
  assert.equal(bodyDrawn(9201, 8), false, 'the next occupant generation starts undrawn');
  assert.equal(bodyDrawn(9201), true, 'unscoped readers still see the bound id');
  assert.equal(noteBodyDrawn(9201, true, 8), true);
  assert.equal(bodyDrawn(9201, 8), true);
  assert.equal(bodyDrawn(9201, 7), false);
  assert.equal(noteBodyDrawn(9201, false, 8), false);
  assert.equal(bodyDrawn(9201, 8), false);
});

import * as THREE from 'three';
import { createLoadedPackage } from '../src/render/renderPackageLoader.js';
import { entityVisualCullRadius } from '../src/render/visualCullRadius.js';

function hullPackage(template) {
  return createLoadedPackage({
    assetId: 'test.hull', kind: 'ship', nodes: [], anchors: [], dynamicGroups: [],
  }, template, 'fixture.glb', {
    entry: { key: 'fixture', packageOwner: {} }, createOwner: () => ({}),
    residency: { retain: () => true },
  });
}

import { attachAuthoredMotionDriver } from '../src/render/authoredMotion.js';
import { installVisualBounds, primeDrawnCullStamps, resetDrawnCullPassBudget } from '../src/render/visualCullRadius.js';

test('fitted package and bound motion stay off the stale service', t => {
  const template = new THREE.Group();
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(8, 2, 6));
  leaf.position.x = 3;
  template.add(leaf);
  const pkg = hullPackage(template);
  assert.ok(Object.isFrozen(pkg.packageBounds.size));
  const hull = pkg.createInstance().root;
  hull.scale.setScalar(2);
  hull.position.x = -2;
  const boundary = new THREE.Group();
  boundary.add(hull);
  const entity = { type: 'ship', radius: 1, data: {} };
  attachAuthoredMotionDriver(boundary, entity, [{
    motionPadSpec: [{ nodes: [hull.children[0]], chordFactor: 1, tMax: 0 }],
  }]);
  const measure = t.mock.method(THREE.Box3.prototype, 'setFromObject');
  installVisualBounds(boundary);
  const expected = 4 + 10 + Math.hypot(8, 2, 6);
  for (let i = 0; i < 700; i++) {
    primeDrawnCullStamps(boundary);
    assert.equal(entityVisualCullRadius(entity, boundary), expected);
  }
  resetDrawnCullPassBudget();
  assert.equal(measure.mock.callCount(), 0);
  const fallback = new THREE.Group();
  fallback.userData.authoredAssetState = 'authored';
  fallback.add(new THREE.Mesh(new THREE.BoxGeometry(8, 2, 6)));
  assert.equal(entityVisualCullRadius(entity, fallback), 5);
  assert.equal(measure.mock.callCount(), 1);
});

import { entityPresenceRadius } from '../src/world/activityClassification.js';
import { visualBoundsCollectCount } from '../src/render/visualCullRadius.js';
import { freezeHiddenSubtreeMatrices, unfreezeHiddenSubtreeMatrices } from '../src/render/staticChildMatrices.js';

test('converted hull crossing the glass submits until its drawn sphere clears the edge', () => {
  const template = new THREE.Group();
  template.add(new THREE.Mesh(new THREE.BoxGeometry(24, 2, 6)));
  const hull = hullPackage(template).createInstance().root;
  const mesh = new THREE.Group();
  mesh.add(hull);
  assert.ok(installVisualBounds(mesh));
  const entity = { type: 'ship', radius: 1, data: {} };
  const presence = entityPresenceRadius(entity);
  const radius = entityVisualCullRadius(entity, mesh);
  const camera = new THREE.OrthographicCamera(-50, 50, 50, -50, 1, 100);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix);
  mesh.visible = false;
  for (const [distance, expected] of [[(presence + radius) / 2, true], [radius + 1, false]]) {
    mesh.position.set(camera.right + distance, 0, -20);
    assert.equal(frustum.intersectsSphere(new THREE.Sphere(mesh.position, presence)), false);
    const onLiveGlass = frustum.intersectsSphere(new THREE.Sphere(mesh.position, radius));
    assert.equal(onLiveGlass, expected);
    const verdict = shouldSubmitEntityMesh({ onLiveGlass });
    assert.equal(verdict, expected);
    applyEntityMeshVisibility(mesh, verdict);
    assert.equal(mesh.visible, expected);
  }
});

test('package mount moves refit cheaply while interior moves unseal the package once', () => {
  const template = new THREE.Group();
  template.add(new THREE.Mesh(new THREE.BoxGeometry(8, 2, 6)));
  const hull = hullPackage(template).createInstance().root;
  const mesh = new THREE.Group();
  mesh.add(hull);
  assert.ok(installVisualBounds(mesh));
  const count = visualBoundsCollectCount();
  const radius = () => (resetDrawnCullPassBudget(), entityVisualCullRadius({ type: 'ship', radius: 1, data: {} }, mesh));
  hull.position.x = 20;
  assert.ok(radius() >= 24);
  assert.equal(visualBoundsCollectCount(), count);
  hull.children[0].position.x = 50;
  assert.ok(radius() >= 74);
  assert.equal(visualBoundsCollectCount(), count + 1);
  hull.children[0].position.x = 70;
  assert.ok(radius() >= 94);
  assert.equal(visualBoundsCollectCount(), count + 1);
});

test('manual parent and leaf matrices refit on the next picture, including a switch back to live transforms', () => {
  const root = new THREE.Group(), parent = new THREE.Group();
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(5, 3, 11).translate(1, 0, 2));
  root.add(parent);
  parent.add(leaf);
  parent.matrixAutoUpdate = leaf.matrixAutoUpdate = false;
  assert.ok(installVisualBounds(root, true));
  const count = visualBoundsCollectCount();
  const read = () => (resetDrawnCullPassBudget(), entityVisualCullRadius({ type: 'ship', radius: 1 }, root));
  const rest = read();
  parent.matrix.makeRotationY(0.63).setPosition(33, 0, 12);
  assert.ok(read() > rest + 20);
  leaf.matrix.makeScale(-2, 1, 3).setPosition(17, 0, -4);
  read();
  const fitted = leaf.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(parent.matrix, leaf.matrix));
  const { center, size } = root.userData.visualBounds;
  assert.ok(fitted.getCenter(new THREE.Vector3()).distanceTo(new THREE.Vector3(...center)) < 1e-10);
  assert.ok(fitted.getSize(new THREE.Vector3()).distanceTo(new THREE.Vector3(...size)) < 1e-10);
  leaf.matrix = new THREE.Matrix4().makeTranslation(125, 0, 0);
  assert.ok(read() > 120);
  parent.matrixAutoUpdate = leaf.matrixAutoUpdate = true;
  assert.equal(read(), rest);
  assert.equal(visualBoundsCollectCount(), count);
});

test('a mixed fit tracks opposite pose switches and later edits on both sides in the same picture', () => {
  const root = new THREE.Group();
  const [left, top, right, back] = [-11, 0, 9, 1].map(x => {
    const part = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 6));
    part.position.x = x;
    part.updateMatrix();
    root.add(part);
    return part;
  });
  top.matrixAutoUpdate = back.matrixAutoUpdate = false;
  assert.ok(installVisualBounds(root, true));
  const count = visualBoundsCollectCount();
  function checkFit() {
    resetDrawnCullPassBudget();
    entityVisualCullRadius({ type: 'ship', radius: 1 }, root);
    const box = new THREE.Box3().setFromObject(root);
    const { center, size } = root.userData.visualBounds;
    assert.deepEqual(center, box.getCenter(new THREE.Vector3()).toArray());
    assert.deepEqual(size, box.getSize(new THREE.Vector3()).toArray());
  }
  left.matrixAutoUpdate = false;
  left.matrix.makeTranslation(-52, 0, 0);
  top.matrixAutoUpdate = true;
  top.position.y = 20;
  right.position.x = 50;
  back.matrix.elements[14] = 36;
  checkFit();
  left.matrix = new THREE.Matrix4().makeScale(-2, 1, 1).setPosition(-67, 0, 0);
  top.scale.y = 4;
  right.position.x = 75;
  back.matrix.elements[14] = 48;
  checkFit();
  left.matrixAutoUpdate = true;
  top.matrixAutoUpdate = false;
  checkFit();
  assert.equal(visualBoundsCollectCount(), count);
});

test('cull freezing leaves packages sealed and the first live read sees simultaneous interior changes', () => {
  const root = new THREE.Group();
  const offsets = [-12, 90];
  const leaves = offsets.map(() => {
    const part = new THREE.Group(), leaf = new THREE.Mesh(new THREE.BoxGeometry(8, 2, 6));
    part.add(leaf);
    part.userData.packageBounds = { center: [0, 0, 0], size: [8, 2, 6] };
    root.add(part);
    return leaf;
  });
  assert.ok(installVisualBounds(root));
  const count = visualBoundsCollectCount();
  const read = () => (resetDrawnCullPassBudget(), entityVisualCullRadius({ type: 'ship', radius: 1 }, root));
  freezeHiddenSubtreeMatrices(root);
  assert.equal(read(), 5);
  unfreezeHiddenSubtreeMatrices(root);
  assert.equal(read(), 5);
  assert.equal(visualBoundsCollectCount(), count);
  leaves.forEach((leaf, i) => { leaf.position.x = offsets[i]; });
  assert.ok(read() >= 94);
  assert.equal(visualBoundsCollectCount(), count + 1);
});

test('empty socket grafts and motion pivots declared in a later branch both change the current fit', () => {
  const root = new THREE.Group(), socket = new THREE.Group(), pivot = new THREE.Group(), arm = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(4, 2, 6));
  arm.add(pivot);
  body.userData.authoredMotionPadSpec = [{ nodes: [pivot], chordFactor: 1, tMax: 0 }];
  root.add(socket, arm, body);
  assert.ok(installVisualBounds(root, true));
  const read = () => (resetDrawnCullPassBudget(), entityVisualCullRadius({ type: 'ship', radius: 1 }, root));
  const rest = read();
  socket.position.x = 80;
  assert.equal(read(), rest);
  arm.position.x = 25;
  assert.ok(read() > rest + 20);
  arm.position.x = 0;
  socket.add(body);
  assert.ok(read() >= 82);
  root.add(body);
  assert.equal(read(), rest);
});
