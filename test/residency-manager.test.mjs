// E6 residency manager: one ready-verdict for every drawable.
//
// Contract under test:
//  - a stamped geometry draws immediately (proof hit);
//  - a small unstamped geometry uploads inline, is stamped by its own draw, and never
//    waits a frame;
//  - an over-budget unstamped geometry is refused, held invisible, queued once, and only
//    released when the off-screen residency pass reports it resident;
//  - the pop-in counter (`visibleUnready`) counts drawables that were visible before their
//    data existed, and never counts one that was held while already hidden;
//  - liveness: upload errors, a full queue and TTL expiry retry or fail open, so a held
//    drawable never stays invisible with nothing queued; dispose releases every hold.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';

import {
  createResidencyManager,
  geometryGpuResident,
  instanceDrawHoldReason,
  instanceResidencyReason,
  invalidateResidencyContextGeneration,
  isResidencyProtected,
  residencyGeometryBytes,
  stampGeometryGpuResident,
  stampInstanceResidency,
  RESIDENCY_FRAME_UPLOAD_BYTES,
  RESIDENCY_HELD,
  RESIDENCY_INLINE_UPLOAD_BYTES,
} from '../src/render/residencyManager.js';
import { hasUnresidentGeometry } from '../src/render/startupGpuResidency.js';
import { render } from '../src/render/renderer.js';
import { shouldSubmitEntityMesh } from '../src/render/entityMeshVisibility.js';

function geometryWith(bytes, extra = {}) {
  return {
    userData: {},
    attributes: { position: { array: new Float32Array(bytes / 4) } },
    ...extra,
  };
}

function drawable(extra = {}) {
  return { visible: true, userData: {}, isMesh: true, parent: null, ...extra };
}

test('geometry bytes are summed once and cached on the geometry', () => {
  const geometry = {
    userData: {},
    attributes: {
      position: { array: new Float32Array(64) },
      normal: { array: new Float32Array(32) },
    },
    index: { array: new Uint16Array(16) },
  };
  const expected = 64 * 4 + 32 * 4 + 16 * 2;
  assert.equal(residencyGeometryBytes(geometry), expected);
  assert.equal(geometry.userData.sfResidencyBytes, expected);
  // A second census does not re-walk the attributes: poison them and read the cache.
  geometry.attributes = null;
  assert.equal(residencyGeometryBytes(geometry), expected);
});

test('a resident geometry is admitted and never queued', () => {
  const requests = [];
  const manager = createResidencyManager({ requestRoots: (roots) => requests.push(roots) });
  const geometry = geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 4);
  geometry.userData.spacefaceGpuResident = true;
  const mesh = drawable();
  assert.equal(manager.admitGeometry(mesh, geometry), true);
  assert.equal(manager.pendingCount(), 0);
  assert.equal(manager.snapshot().admittedResident, 1);
  assert.equal(mesh.visible, true);
  assert.equal(requests.length, 0);
});

test('a small unstamped geometry uploads inline and is stamped by its own draw', () => {
  const manager = createResidencyManager({ requestRoots: () => {} });
  manager.beginFrame();
  const geometry = geometryWith(1024);
  const mesh = drawable();
  assert.equal(manager.admitGeometry(mesh, geometry), true, 'inline budget admits it');
  assert.equal(manager.noteDrawn(mesh, geometry), true, 'the draw records the proof');
  assert.equal(geometry.userData.spacefaceGpuResident, true);
  manager.beginFrame();
  assert.equal(manager.admitGeometry(mesh, geometry), true);
  assert.equal(manager.snapshot().admittedInline, 1);
  assert.equal(manager.snapshot().heldDraws, 0);
});

test('the inline wallet is per frame: once spent, the next upload waits', () => {
  const requests = [];
  const manager = createResidencyManager({ requestRoots: (roots) => requests.push(roots) });
  manager.beginFrame();
  const chunk = RESIDENCY_INLINE_UPLOAD_BYTES;
  const perFrame = Math.floor(RESIDENCY_FRAME_UPLOAD_BYTES / chunk);
  for (let i = 0; i < perFrame; i++) {
    const mesh = drawable();
    const geometry = geometryWith(chunk);
    assert.equal(manager.admitGeometry(mesh, geometry), true, `inline ${i + 1}`);
    assert.equal(manager.noteDrawn(mesh, geometry), true, 'the drawn upload charges the wallet');
  }
  const overflow = geometryWith(chunk);
  const overflowMesh = drawable();
  assert.equal(manager.admitGeometry(overflowMesh, overflow), false, 'frame wallet is spent');
  assert.equal(manager.pendingCount(), 1, 'the overflow is queued once');
  manager.beginFrame();
  assert.equal(manager.admitGeometry(drawable(), overflow), true, 'next frame the wallet resets');
});

test('an over-budget geometry is held invisible, queued once, and counted as pre-admission', async () => {
  const batches = [];
  let release = null;
  const manager = createResidencyManager({
    requestRoots: (roots) => {
      batches.push(roots.slice());
      return new Promise((resolve) => { release = resolve; });
    },
  });
  manager.beginFrame();
  const geometry = geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8);
  const mesh = drawable();
  for (let i = 0; i < 3; i++) {
    assert.equal(manager.admitGeometry(mesh, geometry), false, 'never submits an unready drawable');
  }
  assert.equal(mesh.visible, false, 'held fail-closed');
  assert.equal(mesh.userData[RESIDENCY_HELD], true);
  assert.equal(manager.snapshot().uploadRequests, 1, 'requests dedupe across refused draws');
  assert.equal(manager.snapshot().preAdmittedHolds, 1, 'held before its first presentation');
  assert.equal(manager.snapshot().visibleUnready, 0, 'it was never on screen, so it is not a blink');
  // Drain hands the drawable to the off-screen driver exactly once.
  assert.equal(manager.drainUploads(), 1);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 1);
  assert.equal(manager.drainUploads(), 0, 'in-flight work is not re-queued');
  // The driver's residency pass stamps the geometry; the settle releases the hold.
  geometry.userData.spacefaceGpuResident = true;
  release();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(mesh.visible, true, 'released once resident');
  assert.equal(mesh.userData[RESIDENCY_HELD], false);
  const snap = manager.snapshot();
  assert.equal(snap.releasedRoots, 1);
  assert.equal(snap.firstResidentDelaySamples, 1);
  assert.equal(snap.pending, 0);
});

test('a root that still holds unresident geometry stays held after a batch', async () => {
  let release = null;
  const manager = createResidencyManager({
    requestRoots: () => new Promise((resolve) => { release = resolve; }),
    hasUnresidentGeometry: () => true,
  });
  manager.beginFrame();
  const geometry = geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8);
  const mesh = drawable();
  manager.admitGeometry(mesh, geometry);
  manager.drainUploads();
  release();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(mesh.visible, false, 'a partial upload never reveals the drawable');
  assert.equal(manager.isHeld(mesh), true);
  assert.equal(manager.pendingCount(), 1, 'a partial upload is re-queued, not stranded');
});

test('a failed upload keeps the drawable held and records the failure', async () => {
  const failures = [];
  const manager = createResidencyManager({
    requestRoots: () => Promise.reject(new Error('decode failed')),
    onError: (message) => failures.push(message),
  });
  manager.beginFrame();
  const geometry = geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8);
  const mesh = drawable();
  manager.admitGeometry(mesh, geometry);
  manager.drainUploads();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(mesh.visible, false, 'a failed body never appears unready');
  assert.equal(manager.snapshot().uploadFailures, 1);
  assert.equal(failures.length, 1);
});

test('a presented drawable that becomes unready again keeps drawing and is named', () => {
  const manager = createResidencyManager({ requestRoots: () => {} });
  // First life: a small resident draw, so the drawable has been presented.
  manager.beginFrame();
  const first = geometryWith(1024);
  const mesh = drawable({ userData: { presentationEntityId: 41, presentationEntityType: 'ship' } });
  mesh.name = 'SF_Hull_3';
  mesh.material = { name: 'hull_plate', type: 'MeshStandardMaterial' };
  assert.equal(manager.admitGeometry(mesh, first), true);
  manager.noteDrawn(mesh, first);
  // Second life: a new, over-budget geometry replaces it. VANISH-1: the body keeps drawing;
  // hiding a presented hull while its variant uploads was the attacked-ship vanish.
  manager.beginFrame();
  const replacement = geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8);
  replacement.uuid = 'geom-hull-new';
  assert.equal(manager.admitGeometry(mesh, replacement), true, 'a presented body is never refused');
  assert.equal(mesh.visible, true, 'the body is on screen through the swap');
  const snap = manager.snapshot();
  assert.equal(snap.visibleUnready, 0, 'it never left the picture');
  assert.equal(snap.presentedUnreadyAdmits, 1, 'the one-shot presented admission is counted');
  assert.equal(snap.preAdmittedHolds, 0);
  assert.equal(snap.presentedRefusalEpisodes.length, 1, 'the episode is named');
  const episode = snap.presentedRefusalEpisodes[0];
  assert.deepEqual({
    entityId: episode.entityId, kind: episode.kind, drawable: episode.drawable,
    reason: episode.reason, material: episode.material, geometryId: episode.geometryId,
    added: episode.addedAfterPresentation, held: episode.held,
  }, {
    entityId: 41, kind: 'ship', drawable: 'SF_Hull', reason: 'geometry',
    material: 'hull_plate', geometryId: 'geom-hull-new', added: false, held: false,
  });
  // The draw that follows uploads the new geometry and ends the episode with a frame count.
  manager.beginFrame();
  assert.equal(manager.noteDrawn(mesh, replacement), true);
  const after = manager.snapshot();
  assert.equal(after.presentedRefusalEpisodes[0].ended, 'drawn');
  assert.equal(after.presentedRefusalEpisodes[0].frames, 1);
  assert.ok(after.presentedRefusalByCulprit.length >= 1, 'the culprit table aggregates the episode');
});

test('report mode reproduces the pre-fix hide and still names the episode', () => {
  const manager = createResidencyManager({ requestRoots: () => {}, presentedHoldReport: true });
  manager.beginFrame();
  const first = geometryWith(1024);
  const mesh = drawable();
  assert.equal(manager.admitGeometry(mesh, first), true);
  manager.noteDrawn(mesh, first);
  manager.beginFrame();
  const replacement = geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8);
  assert.equal(manager.admitGeometry(mesh, replacement), false, 'the before capture can measure the old rule');
  assert.equal(mesh.visible, false);
  const snap = manager.snapshot();
  assert.equal(snap.visibleUnready, 1, 'the old rule blanked a presented body');
  assert.equal(snap.presentedHoldReport, true);
  assert.equal(snap.presentedRefusalEpisodes[0].held, true);
  assert.equal(manager.setPresentedHoldReport(false), false, 'the switch restores the shipped rule');
});

test('a drawable hidden before its first presentation stays hidden and is not a blink', () => {
  const manager = createResidencyManager({ requestRoots: () => {} });
  manager.beginFrame();
  const geometry = geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8);
  const mesh = drawable({ visible: false });
  manager.admitGeometry(mesh, geometry);
  assert.equal(mesh.visible, false);
  assert.equal(manager.snapshot().visibleUnready, 0, 'never appeared, so it is not a pop-in');
  geometry.userData.spacefaceGpuResident = true;
  manager.releaseRoot(mesh);
  assert.equal(mesh.visible, false, 'authored hidden state is preserved');
});

test('BatchedMesh owns its own residency and is never gated here', () => {
  const manager = createResidencyManager({ requestRoots: () => { throw new Error('must not queue'); } });
  manager.beginFrame();
  const batched = { isBatchedMesh: true, visible: true, userData: {} };
  assert.equal(manager.admitGeometry(batched, geometryWith(1)), true);
  assert.equal(manager.snapshot().heldDraws, 0);
});

test('an on-glass hold jumps ahead of a bind-time hold in the drain queue', () => {
  const batches = [];
  const manager = createResidencyManager({ requestRoots: (roots) => { batches.push(roots.slice()); } });
  manager.beginFrame();
  const bindRoot = drawable();
  manager.holdRoot(bindRoot, 'bind');
  const glassRoot = drawable();
  manager.holdRoot(glassRoot, 'over-budget');
  assert.equal(manager.nextDrainDelayMs(), 32, 'the ordinary queue drains at fast 32 ms cadence');
  assert.equal(manager.drainUploads(1), 1);
  assert.equal(batches.length, 1);
  assert.equal(batches[0][0], glassRoot, 'the drawable the camera is trying to draw goes first');
});

test('a manager with no driver fails open instead of refusing a draw it cannot resolve', () => {
  const manager = createResidencyManager();
  const mesh = drawable();
  const geometry = geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8);
  manager.beginFrame(0);
  assert.equal(manager.admitGeometry(mesh, geometry), true);
  assert.equal(manager.snapshot().admittedFailOpen, 1);
  assert.equal(manager.snapshot().residencyFailOpen, 0, 'no hold was released');
  assert.equal(manager.noteDrawn(mesh, geometry), true);
});

test('a failed upload retries with backoff, then fails open instead of hiding forever', () => {
  let now = 0;
  let attempts = 0;
  const manager = createResidencyManager({
    now: () => now,
    requestRoots: () => { attempts += 1; throw new Error('decode failed'); },
    onError: () => {},
  });
  const geometry = geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8);
  const mesh = drawable({ parent: {} });
  manager.beginFrame(0);
  assert.equal(manager.admitGeometry(mesh, geometry), false);
  assert.equal(mesh.visible, false, 'held fail-closed');

  now = 50;
  assert.equal(manager.drainUploads(), 1, 'first attempt');
  assert.equal(attempts, 1);
  assert.equal(mesh.visible, false, 'a failed upload never appears unready');
  assert.equal(manager.pendingCount(), 1, 'the error re-queues instead of dropping the request');
  let snap = manager.snapshot();
  assert.equal(snap.uploadFailures, 1);
  assert.equal(snap.uploadRetries, 1);

  now = 100;
  assert.equal(manager.drainUploads(), 0, 'retry backoff bounds the retry window');
  now = 180;
  assert.equal(manager.drainUploads(), 1, 'second attempt after the backoff');
  assert.equal(attempts, 2);
  assert.equal(mesh.visible, false);

  now = 450;
  assert.equal(manager.drainUploads(), 1, 'third attempt');
  assert.equal(attempts, 3);
  snap = manager.snapshot();
  assert.equal(snap.failOpenReleases, 1, 'the bounded window released the hold');
  assert.equal(snap.pending, 0);
  assert.equal(mesh.visible, true, 'a body whose upload keeps failing is not invisible forever');
  assert.equal(manager.isHeld(mesh), false);

  // The one-shot bypass lets the next presented draw upload inline and prove itself.
  assert.equal(manager.admitGeometry(mesh, geometry), true);
  assert.equal(manager.snapshot().admittedFailOpen, 1);
  assert.equal(manager.noteDrawn(mesh, geometry), true);
  assert.equal(geometry.userData.spacefaceGpuResident, true);
});

test('a root over the pending cap waits in heldUnqueued and is re-admitted when space frees', () => {
  let now = 0;
  const batches = [];
  const manager = createResidencyManager({
    now: () => now,
    requestRoots: (roots) => {
      batches.push(roots.slice());
      for (const root of roots) root.userData.sfResidencyGeometry.userData.spacefaceGpuResident = true;
    },
  });
  const roots = [];
  for (let i = 0; i < 64; i++) {
    const root = drawable({ parent: {} });
    manager.holdRoot(root, 'geometry', geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8));
    roots.push(root);
  }
  const overflow = drawable({ parent: {} });
  manager.holdRoot(overflow, 'geometry', geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8));
  let snap = manager.snapshot();
  assert.equal(snap.heldUnqueued, 1, 'the cap spill is visible, not dropped');
  assert.equal(snap.pending, 65, 'heldUnqueued counts as pending work');
  assert.equal(overflow.visible, false, 'still held fail-closed while it waits');

  now = 300;
  assert.equal(manager.drainUploads(2), 2);
  snap = manager.snapshot();
  assert.equal(snap.heldUnqueued, 0, 'space freed, the overflow is re-admitted');
  assert.equal(overflow.visible, false, 're-admission is not a release');

  let guard = 0;
  while (manager.isHeld(overflow) && guard++ < 40) {
    now += 205;
    manager.drainUploads();
  }
  assert.ok(guard < 40, 'the overflow drains');
  assert.equal(overflow.visible, true, 'the re-admitted root releases when its stamp lands');
  assert.equal(manager.pendingCount(), 0);
});

test('a TTL expiry retries an attached request and releases a detached one', () => {
  let now = 0;
  const detached = createResidencyManager({
    now: () => now,
    requestRoots: () => new Promise(() => {}),
  });
  const orphan = drawable({ parent: null });
  detached.holdRoot(orphan, 'geometry', geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8));
  now = 1300;
  assert.equal(detached.drainUploads(), 0, 'nothing is uploaded for a detached root');
  assert.equal(orphan.visible, true, 'a detached request is not left held');
  assert.equal(detached.isHeld(orphan), false);
  assert.equal(detached.pendingCount(), 0);

  now = 0;
  let attempts = 0;
  const attached = createResidencyManager({
    now: () => now,
    requestRoots: () => { attempts += 1; throw new Error('still not ready'); },
  });
  const root = drawable({ parent: {} });
  attached.holdRoot(root, 'geometry', geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8));
  now = 520;
  assert.equal(attached.drainUploads(), 1, 'the first expiry retries instead of hiding forever');
  assert.equal(attempts, 1);
  assert.equal(attached.snapshot().expiredRetries, 1);
  assert.equal(root.visible, false, 'the retry keeps the fail-closed hold');
  assert.equal(attached.pendingCount(), 1, 'the request is re-queued');

  now = 700;
  assert.equal(attached.drainUploads(), 0, 'the bounded hold deadline releases rather than stranding');
  const snap = attached.snapshot();
  assert.equal(snap.failOpenReleases, 1);
  assert.equal(snap.pending, 0);
  assert.equal(root.visible, true);
});

test('dispose releases every hold, clears the queues, and freezes the counters', () => {
  let now = 0;
  const manager = createResidencyManager({
    now: () => now,
    requestRoots: () => new Promise(() => {}),
  });
  const a = drawable({ parent: {} });
  const b = drawable({ parent: {} });
  manager.holdRoot(a, 'geometry', geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8));
  manager.holdRoot(b, 'geometry', geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8));
  now = 300;
  assert.equal(manager.drainUploads(1), 1);
  const before = manager.snapshot();
  assert.equal(before.pending, 2, 'one in flight, one queued');

  assert.equal(manager.dispose(), true);
  assert.equal(manager.dispose(), false, 'dispose is idempotent');
  assert.equal(a.visible, true, 'in-flight hold released');
  assert.equal(b.visible, true, 'queued hold released');
  assert.equal(manager.pendingCount(), 0);
  assert.equal(manager.drainUploads(), 0);
  const frozen = manager.snapshot();
  assert.equal(frozen.disposed, true);
  assert.equal(frozen.pending, 0);
  assert.equal(frozen.uploadRequests, before.uploadRequests);
  assert.equal(frozen.draws, before.draws);

  // A disposed manager is inert: the draw path fails open and no counter moves.
  assert.equal(manager.admitGeometry(a, geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8)), true);
  assert.equal(manager.noteRefusedDraw(a, 'geometry-not-resident'), false);
  assert.equal(manager.holdRoot(drawable({ parent: {} }), 'geometry'), false);
  const after = manager.snapshot();
  assert.equal(after.draws, frozen.draws, 'counters are frozen after dispose');
  assert.equal(after.refusedDraws, frozen.refusedDraws);
});

test('an empty InstancedMesh root releases through the same census the manager uses', () => {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 0, 1], 3));
  const material = new THREE.MeshBasicMaterial();
  const mesh = new THREE.InstancedMesh(geometry, material, 1);
  mesh.count = 0;
  const manager = createResidencyManager({
    hasUnresidentGeometry,
    requestRoots: (roots) => {
      // includeEmpty: the drain uploads a dormant pool's buffers as real work.
      for (const root of roots) root.geometry.userData.spacefaceGpuResident = true;
    },
  });
  try {
    assert.equal(hasUnresidentGeometry(mesh), true, 'count-0 pools are unready until their buffers land');
    assert.equal(manager.holdRoot(mesh, 'bind'), true);
    assert.equal(mesh.visible, false);
    assert.equal(manager.drainUploads(), 1);
    assert.equal(mesh.visible, true, 'the empty pool must not stay held forever');
    assert.equal(manager.isHeld(mesh), false);
    assert.equal(manager.pendingCount(), 0);
    assert.equal(geometry.userData.spacefaceGpuResident, true);
  } finally {
    geometry.dispose();
    material.dispose();
  }
});

test('the renderer drain admits empty geometry with the same census stillPending uses', async () => {
  const source = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const start = source.indexOf('_installResidencyManager() {');
  assert.ok(start >= 0, 'the renderer owns residency manager installation');
  const wiring = source.slice(start, start + 3600);
  assert.match(wiring, /prepareStartupGeometryResidency\(this\.renderer, roots, \{[\s\S]*?includeEmpty: true/,
    'the upload driver must admit the empty geometry the release predicate counts');
  assert.match(wiring, /hasUnresidentGeometry,/,
    'the manager and the driver share one census');
});

test('renderer teardown disposes the residency manager and drops its references', () => {
  const manager = createResidencyManager({ requestRoots: () => {} });
  const root = drawable({ parent: {} });
  manager.holdRoot(root, 'geometry', geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8));
  const owner = {
    _residencyManager: manager,
    _residencyDrainTimer: null,
    renderer: { userData: { sfResidencyManager: manager }, __sfResidencyManager: manager },
  };
  assert.equal(render._releaseResidencyManager.call(owner), true);
  assert.equal(owner._residencyManager, null);
  assert.equal(owner.renderer.__sfResidencyManager, null);
  assert.equal(owner.renderer.userData.sfResidencyManager, null);
  assert.equal(root.visible, true, 'teardown releases the hold');
  assert.equal(manager.snapshot().disposed, true);
});

test('draw-point refusals count every refused drawable, including previously presented ones', () => {
  const manager = createResidencyManager({ requestRoots: () => {} });
  manager.beginFrame(0);
  const first = geometryWith(1024);
  const mesh = drawable();
  assert.equal(manager.admitGeometry(mesh, first), true);
  manager.noteDrawn(mesh, first);

  // A presented draw refused later in the guard (an unlinked program variant) is counted per
  // draw and deduped as one presentation-refusal episode.
  manager.noteRefusedDraw(mesh, 'program-not-linked');
  manager.noteRefusedDraw(mesh, 'program-not-linked');

  const fresh = drawable();
  assert.equal(manager.admitGeometry(fresh, geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8)), false);
  manager.noteRefusedDraw(fresh, 'geometry-not-resident');

  const snap = manager.snapshot();
  assert.equal(snap.refusedDraws, 3, 'every refused draw is visible at the draw point');
  assert.equal(snap.presentedRefusedDraws, 2, 'raw refusals on the presented drawable');
  assert.equal(snap.visibleUnreadyDraws, 1, 'the already-presented drawable is one deduped refusal');
  assert.equal(snap.presentedRefusedEntities, 1, 'deduped presentation refusals');
  assert.equal(snap.refusedByReason.compile, 2, 'every refusal is named by its path');
  assert.equal(snap.refusedByReason.geometry, 1);
  assert.equal(snap.visibleUnready, 0, 'no body was hidden again: refusal is named, not blanked');
  assert.equal(snap.presentedRefusalEpisodes.length, 1, 'the presented refusal is one named episode');
  assert.equal(snap.presentedRefusalEpisodes[0].reason, 'compile');
  assert.equal(snap.presentedRefusalEpisodes[0].refusals, 2);
});

test('a hold past the 2 s deadline fails open even while its upload is still pending', () => {
  let now = 0;
  const manager = createResidencyManager({
    now: () => now,
    requestRoots: () => new Promise(() => {}),
  });
  const geometry = geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8);
  const mesh = drawable({ parent: {} });
  manager.beginFrame(0);
  assert.equal(manager.admitGeometry(mesh, geometry), false);
  now = 300;
  assert.equal(manager.drainUploads(), 1);
  assert.equal(manager.isHeld(mesh), true, 'still held while the upload is in flight');
  now = 2100;
  manager.beginFrame(2100);
  assert.equal(mesh.visible, true, 'the bounded hold deadline releases the body');
  assert.equal(manager.isHeld(mesh), false);
  assert.equal(manager.snapshot().failOpenReleases, 1);
  assert.equal(manager.admitGeometry(mesh, geometry), true, 'the next draw takes the pre-E6 inline path');
  assert.equal(manager.snapshot().admittedFailOpen, 1);
});

test('cancelRoot releases a pooled mesh hold and queue entry before reuse', () => {
  const manager = createResidencyManager({
    now: () => 0,
    requestRoots: () => new Promise(() => {}),
  });
  const mesh = drawable({ parent: {} });
  mesh.__sfInstanceResidentCount = 4;
  manager.holdRoot(mesh, 'bind', geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8));
  assert.equal(manager.drainUploads(), 1);
  assert.equal(manager.isHeld(mesh), true);
  // The pooled mesh has drawn before the owner lets it go (the record cancelRoot must clear).
  mesh.__sfPresentedOnce = true;
  assert.equal(manager.cancelRoot(mesh), true);
  assert.equal(mesh.visible, true);
  assert.equal(manager.isHeld(mesh), false);
  assert.equal(manager.pendingCount(), 0, 'the queue entry is gone with the hold');
  assert.equal(mesh.__sfPresentedOnce, false, 'the next binding is not pre-classified presented');
  assert.equal(mesh.__sfInstanceResidentCount, 4,
    'the instance-buffer proof outlives the binding: the GL buffer is still there, so a recycled pool is not hidden again');
  assert.equal(mesh.userData[RESIDENCY_HELD], false);
});

test('unbinding a pooled group revokes its held children and their old draw proof', async () => {
  let now = 0;
  const uploads = [];
  const manager = createResidencyManager({
    now: () => now,
    requestRoots: (roots, urgent) => new Promise(resolve => uploads.push({ roots, urgent, resolve })),
  });
  const scene = new THREE.Scene();
  const binding = new THREE.Group();
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshBasicMaterial();
  const hull = new THREE.Mesh(geometry, material);
  const child = new THREE.InstancedMesh(geometry, material, 4);
  const hidden = new THREE.Group();
  hidden.visible = false;
  scene.add(binding);
  binding.add(hull, child, hidden);
  try {
    assert.equal(manager.holdRoot(child, 'bind', geometry), true);
    assert.equal(manager.drainUploads(), 1);
    assert.equal(uploads[0].urgent, false);
    assert.equal(child.visible, false);
    manager.noteDrawn(hull, geometry, material);
    hull.__sfPresentedMaterial = material;
    hull.__sfPresentedMaterialGeometry = geometry;
    hull.__sfPresentedGroupMaterials = new WeakMap();

    manager.cancelRoot(binding);
    assert.equal(manager.isHeld(child), false, 'a detached child cannot carry its old visibility hold');
    assert.equal(child.visible, true);
    assert.equal(hidden.visible, false, 'authored hidden children stay hidden');
    assert.equal(hull.__sfPresentedOnce, false);
    assert.equal(hull.__sfPresentedMaterial, null);
    assert.equal(hull.__sfPresentedMaterialGeometry, null);
    assert.equal(hull.__sfPresentedGroupMaterials, null);
    assert.equal(geometryGpuResident(geometry), true, 'shared GPU residency outlives an entity binding');

    child.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(8 * 16), 16);
    assert.equal(manager.holdRoot(child, 'instanced-capacity', geometry, true), true);
    now = 201;
    assert.equal(manager.drainUploads(), 1);
    uploads[0].resolve();
    await Promise.resolve();
    assert.equal(manager.isHeld(child), true, 'an old subtree upload cannot reveal its replacement');
    assert.equal(instanceResidencyReason(child), 'instanced-capacity');
    uploads[1].resolve();
    await Promise.resolve();
    assert.equal(child.visible, true);
    assert.equal(child.__sfInstanceResidentCapacity, 8);
  } finally {
    manager.dispose();
    scene.remove(binding);
    geometry.dispose();
    material.dispose();
    child.dispose();
  }
});

test('a canceled upload cannot settle or stamp a reused pool in another in-flight batch', async () => {
  let now = 0;
  const uploads = [];
  const manager = createResidencyManager({
    now: () => now,
    requestRoots: (roots, urgent) => new Promise((resolve) => uploads.push({ roots, urgent, resolve })),
  });
  const geometry = new THREE.BoxGeometry();
  stampGeometryGpuResident(geometry);
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), 4);
  const scene = new THREE.Scene();
  scene.add(mesh);
  try {
    manager.holdRoot(mesh, 'bind', geometry, false);
    assert.equal(manager.drainUploads(), 1);
    assert.equal(uploads[0].urgent, false);
    manager.cancelRoot(mesh);
    mesh.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(8 * 16), 16);
    manager.holdRoot(mesh, 'instanced-capacity', geometry, true);
    now = 201;
    assert.equal(manager.drainUploads(), 1);
    assert.equal(uploads[1].urgent, true);

    uploads[0].resolve();
    await Promise.resolve();
    assert.equal(manager.isHeld(mesh), true, 'the old batch cannot reveal the new binding');
    assert.equal(instanceResidencyReason(mesh), 'instanced-capacity', 'the new instance buffer has not been uploaded yet');
    assert.equal(manager.snapshot().inFlight, 1, 'the new batch keeps its own in-flight membership');
    assert.equal(manager.snapshot().queued, 0, 'the old completion did not enqueue a duplicate upload');

    uploads[1].resolve();
    await Promise.resolve();
    assert.equal(manager.isHeld(mesh), false);
    assert.equal(mesh.__sfInstanceResidentCapacity, 8, 'only the new batch stamps the replacement buffer');
  } finally {
    manager.dispose();
    scene.remove(mesh);
    geometry.dispose();
    mesh.material.dispose();
    mesh.dispose();
  }
});

test('a hung ambient upload cannot abandon a newer urgent upload', async () => {
  let now = 0;
  const uploads = [];
  const manager = createResidencyManager({
    now: () => now,
    requestRoots: (roots, urgent) => new Promise((resolve) => uploads.push({ roots, urgent, resolve })),
  });
  const ambient = drawable({ parent: {} });
  const urgent = drawable({ parent: {} });
  try {
    manager.holdRoot(ambient, 'bind', geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8));
    assert.equal(manager.drainUploads(), 1);
    now = 29500;
    manager.holdRoot(urgent, 'bind', geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8), true);
    assert.equal(manager.drainUploads(), 1);
    assert.equal(uploads[1].urgent, true);
    now = 30001;
    manager.drainUploads();
    assert.equal(manager.isHeld(urgent), true, 'only the expired ambient batch is abandoned');
    assert.equal(manager.snapshot().inFlight, 1, 'the recent urgent batch stays in flight');
    assert.equal(urgent.__sfResidencyFailOpen, false);
    uploads[1].resolve();
    await Promise.resolve();
  } finally {
    manager.dispose();
  }
});

test('a late timed-out batch cannot free the lane owned by its successor', async () => {
  let now = 0;
  const uploads = [];
  const manager = createResidencyManager({
    now: () => now,
    requestRoots: (roots) => new Promise((resolve) => uploads.push({ roots, resolve })),
  });
  const first = drawable({ parent: {} });
  const second = drawable({ parent: {} });
  const third = drawable({ parent: {} });
  const secondGeometry = geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8);
  try {
    manager.holdRoot(first, 'bind', geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8));
    assert.equal(manager.drainUploads(), 1);
    now = 30001;
    manager.holdRoot(second, 'bind', secondGeometry);
    assert.equal(manager.drainUploads(), 1, 'the watchdog permits a successor batch');
    uploads[0].resolve();
    await Promise.resolve();
    manager.holdRoot(third, 'bind', geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8));
    now = 30202;
    assert.equal(manager.drainUploads(), 0, 'the late completion cannot open the successor lane');
    assert.equal(uploads.length, 2);

    stampGeometryGpuResident(secondGeometry);
    uploads[1].resolve();
    await Promise.resolve();
    now = 30403;
    assert.equal(manager.drainUploads(), 1, 'the queued root starts after its real predecessor settles');
    assert.equal(uploads.length, 3);
  } finally {
    manager.dispose();
  }
});

test('a protected root is admitted inline, never hidden, and its stale hold is cleared', () => {
  const batches = [];
  const manager = createResidencyManager({ requestRoots: (roots) => { batches.push(roots.slice()); } });
  manager.beginFrame(0);
  const geometry = geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8);
  const mesh = drawable();
  // A hold placed before the protection latch was known: the draw must clear it, not hide.
  mesh.userData[RESIDENCY_HELD] = true;
  mesh.visible = false;
  mesh.__sfPresentedOnce = true;
  mesh.__sfResidencyProtected = true;
  assert.equal(isResidencyProtected(mesh), true);
  assert.equal(manager.admitGeometry(mesh, geometry), true, 'a protected draw is never refused');
  assert.equal(mesh.visible, true, 'the stale hold is released');
  assert.equal(manager.isHeld(mesh), false);
  assert.equal(manager.snapshot().admittedProtectedInline, 1);
  assert.equal(batches.length, 0, 'protected roots never enter the hide/upload queue');
  // Even an explicit bind hold cannot hide the protected subtree.
  assert.equal(manager.holdRoot(mesh, 'bind', geometry), false);
  assert.equal(manager.snapshot().protectedHoldRefusals, 1);
  assert.equal(mesh.userData[RESIDENCY_HELD], false);
  // The submit pass is protected-first, so it keeps the root on screen.
  assert.equal(shouldSubmitEntityMesh({ isPlayer: true, residencyHeld: true }), true);
});

test('resident instance growth respects protection added to an ancestor and releases its old hold', () => {
  const geometry = new THREE.BoxGeometry();
  stampGeometryGpuResident(geometry);
  const material = new THREE.MeshBasicMaterial();
  const mesh = new THREE.InstancedMesh(geometry, material, 4);
  const parent = new THREE.Group();
  parent.add(mesh);
  const manager = createResidencyManager({ requestRoots: () => {} });
  try {
    assert.equal(manager.admitGeometry(mesh, geometry), true, 'instance capacity growth never holds a draw');
    assert.equal(manager.isHeld(mesh), false);
    parent.userData.sfResidencyProtected = true;
    assert.equal(manager.admitGeometry(mesh, geometry), true, 'ancestor protection admits the same buffer');
    assert.equal(manager.isHeld(mesh), false, 'the old hold is cleared');
    assert.equal(mesh.visible, true);
    assert.equal(manager.pendingCount(), 0);
    parent.userData.sfResidencyProtected = false;
    assert.equal(manager.admitGeometry(mesh, geometry), true, 'unprotected growth is counted, not hidden');
  } finally {
    manager.dispose();
    geometry.dispose();
    material.dispose();
  }
});

test('a redrawn-while-held root cannot renew its hold deadline', () => {
  let now = 0;
  const manager = createResidencyManager({
    now: () => now,
    requestRoots: () => new Promise(() => {}),
  });
  const geometry = geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8);
  const mesh = drawable({ parent: {} });
  manager.beginFrame(0);
  assert.equal(manager.admitGeometry(mesh, geometry), false);
  const firstDeadline = mesh.userData.sfResidencyHoldDeadline;
  assert.equal(firstDeadline, 600);
  now = 400;
  manager.beginFrame(400);
  assert.equal(manager.admitGeometry(mesh, geometry), false, 'still held while the driver runs');
  assert.equal(mesh.userData.sfResidencyHoldDeadline, firstDeadline,
    'a refused redraw must not push the deadline out');
  now = 650;
  manager.beginFrame(650);
  assert.equal(mesh.visible, true, 'the fixed deadline releases the body on schedule');
  assert.equal(manager.snapshot().failOpenReleases, 1);
  assert.equal(manager.snapshot().admittedFailOpen, 0, 'the release itself is not a draw');
});

test('unrelated scene siblings do not inherit an earlier body’s presentation history', () => {
  const manager = createResidencyManager({ requestRoots: () => {}, presentedHoldReport: true });
  const scene = new THREE.Scene();
  const hull = new THREE.Group();
  const incomingHull = new THREE.Group();
  hull.userData.presentationEntityId = 9;
  hull.userData.presentationEntityType = 'ship';
  incomingHull.userData.presentationEntityId = 10;
  incomingHull.userData.presentationEntityType = 'ship';
  scene.add(hull, incomingHull);

  const drawnLeaf = drawable({ parent: hull });
  const drawnGeometry = geometryWith(1024);
  manager.beginFrame(0);
  assert.equal(manager.admitGeometry(drawnLeaf, drawnGeometry), true);
  manager.noteDrawn(drawnLeaf, drawnGeometry);
  assert.equal(hull.__sfPresentedOnce, true);

  const incomingLeaf = drawable({ parent: incomingHull });
  assert.equal(manager.holdRoot(incomingLeaf, 'bind', geometryWith(2048)), true);
  assert.equal(incomingLeaf.userData.sfResidencyUrgent, false,
    'the first hold for an unrelated body keeps its normal upload priority');
  assert.equal(scene.__sfPresentedOnce, undefined, 'a body draw does not stamp the shared scene');
  manager.noteRefusedDraw(incomingLeaf, 'geometry-not-resident');
  let snapshot = manager.snapshot();
  assert.equal(snapshot.preAdmittedHolds, 1);
  assert.equal(snapshot.visibleUnready, 0);
  assert.equal(snapshot.refusedDraws, 1);
  assert.equal(snapshot.presentedRefusedDraws, 0);
  assert.equal(snapshot.visibleUnreadyDraws, 0);

  const lateLeaf = drawable({ parent: hull });
  assert.equal(manager.holdRoot(lateLeaf, 'bind', geometryWith(2048)), true);
  assert.equal(lateLeaf.userData.sfResidencyUrgent, true, 'a late part of the drawn hull is urgent');
  manager.noteRefusedDraw(lateLeaf, 'geometry-not-resident');
  snapshot = manager.snapshot();
  assert.equal(snapshot.presentedRefusedDraws, 1);
  assert.deepEqual(snapshot.presentedRefusalEpisodes.map((episode) => episode.entityId), [9]);
  assert.equal(drawnLeaf.visible, true);
});

test('a first-time child under a presented hull is a deduped presentation refusal', () => {
  const manager = createResidencyManager({ requestRoots: () => {} });
  const hullRoot = new THREE.Group();
  hullRoot.userData.presentationEntityId = 9;
  hullRoot.userData.presentationEntityType = 'ship';
  const hullLeaf = { isMesh: true, parent: hullRoot, visible: true, userData: {} };
  const turret = { isMesh: true, parent: hullRoot, visible: true, userData: {} };
  manager.beginFrame(0);
  const hullGeometry = geometryWith(1024);
  assert.equal(manager.admitGeometry(hullLeaf, hullGeometry), true);
  manager.noteDrawn(hullLeaf, hullGeometry);
  assert.equal(hullRoot.__sfPresentedOnce, true, 'the hull ancestor is marked by its leaf draw');
  const turretGeometry = geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8);
  assert.equal(manager.admitGeometry(turret, turretGeometry), false, 'the late turret waits');
  manager.noteRefusedDraw(turret, 'geometry-not-resident');
  manager.noteRefusedDraw(turret, 'geometry-not-resident');
  let snap = manager.snapshot();
  assert.equal(snap.presentedRefusedDraws, 2, 'raw refusals still count per draw');
  assert.equal(snap.presentedRefusedEntities, 1, 'the missing leaf is one deduped entity');
  assert.equal(snap.visibleUnreadyDraws, 1);
  assert.equal(snap.refusedByReason.geometry, 2);
  assert.equal(snap.visibleUnready, 0, 'the hull behind the held child never blinked');
  assert.deepEqual({
    kind: snap.presentedRefusalEpisodes[0].kind,
    entityId: snap.presentedRefusalEpisodes[0].entityId,
    added: snap.presentedRefusalEpisodes[0].addedAfterPresentation,
    held: snap.presentedRefusalEpisodes[0].held,
  }, { kind: 'ship', entityId: 9, added: true, held: true }, 'the episode names the late child');
  // Re-presenting the leaf ends the episode; the next refusal is a new transition.
  turretGeometry.userData.spacefaceGpuResident = true;
  manager.releaseRoot(turret);
  assert.equal(manager.admitGeometry(turret, turretGeometry), true);
  manager.noteDrawn(turret, turretGeometry);
  assert.equal(manager.snapshot().presentedRefusalEpisodes[0].ended, 'drawn');
  manager.noteRefusedDraw(turret, 'program-not-linked');
  snap = manager.snapshot();
  assert.equal(snap.presentedRefusedEntities, 2, 'a later transition counts again');
  assert.equal(snap.presentedRefusalEpisodes.length, 2, 'a later transition is a new named episode');
});

test('a presented root keeps drawing when it gains an unready effect child', () => {
  const requests = [];
  const manager = createResidencyManager({ requestRoots: (roots) => requests.push(roots.slice()) });
  const shipRoot = new THREE.Group();
  shipRoot.userData.presentationEntityId = 12;
  shipRoot.userData.presentationEntityType = 'ship';
  const hull = { isMesh: true, parent: shipRoot, visible: true, userData: {}, name: 'SF_Hull' };
  manager.beginFrame(0);
  const hullGeometry = geometryWith(1024);
  assert.equal(manager.admitGeometry(hull, hullGeometry), true);
  manager.noteDrawn(hull, hullGeometry);
  // A muzzle flash / status matter child mounts on the live ship with a cold, over-budget mesh.
  const flash = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  flash.name = 'SF_MuzzleFlash_7';
  flash.userData.presentationEntityId = 12;
  flash.userData.presentationEntityType = 'ship';
  shipRoot.add(flash);
  const flashGeometry = geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8);
  assert.equal(manager.admitGeometry(flash, flashGeometry), false, 'the new child waits');
  assert.equal(flash.visible, false, 'only the unready child is held');
  assert.equal(shipRoot.visible, true, 'the presented body keeps drawing');
  assert.equal(hull.visible, true);
  assert.equal(manager.snapshot().visibleUnready, 0, 'the body never blinked');
  assert.equal(manager.snapshot().presentedRefusalEpisodes[0].drawable, 'SF_MuzzleFlash');
  assert.equal(manager.snapshot().presentedRefusalEpisodes[0].addedAfterPresentation, true);
  assert.equal(manager.pendingCount(), 1, 'the child upload is queued once');
  assert.equal(manager.drainUploads(), 1);
  assert.equal(requests.length, 1);
  // Once its buffers are resident the child is released and shows.
  flashGeometry.userData.spacefaceGpuResident = true;
  manager.releaseRoot(flash);
  manager.beginFrame(1);
  assert.equal(manager.admitGeometry(flash, flashGeometry), true);
  manager.noteDrawn(flash, flashGeometry);
  assert.equal(flash.visible, true);
  assert.equal(shipRoot.visible, true);
});

test('a real capacity-0 pool is not pending and a forced hold releases without fail-open', () => {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 0, 1], 3));
  const material = new THREE.MeshBasicMaterial();
  const mesh = new THREE.InstancedMesh(geometry, material, 0);
  assert.equal(mesh.instanceMatrix.count, 0, 'the pool really has zero instance capacity');
  try {
    assert.equal(hasUnresidentGeometry(mesh), false,
      'nothing the driver can upload is not a pending drawable');
    const manager = createResidencyManager({
      now: () => 0,
      hasUnresidentGeometry,
      // The real driver skips a non-uploadable proxy; it stamps no geometry for this pool.
      requestRoots: () => {},
    });
    assert.equal(manager.holdRoot(mesh, 'bind'), true, 'an explicit hold still queues');
    assert.equal(mesh.visible, false);
    assert.equal(manager.drainUploads(), 0, 'the census releases it before a batch is formed');
    assert.equal(mesh.visible, true);
    assert.equal(manager.snapshot().failOpenReleases, 0, 'the only exit must not be fail-open');
    assert.equal(manager.pendingCount(), 0);
  } finally {
    geometry.dispose();
    material.dispose();
  }
});

test('the instance proof keys on capacity, not live count churn', () => {
  const geometry = new THREE.BoxGeometry();
  stampGeometryGpuResident(geometry);
  const material = new THREE.MeshBasicMaterial();
  const mesh = new THREE.InstancedMesh(geometry, material, 8);
  mesh.count = 1;
  mesh.__sfPresentedOnce = true;
  stampInstanceResidency(mesh);
  const batches = [];
  const manager = createResidencyManager({
    now: () => 0,
    requestRoots: (roots) => {
      batches.push(roots.slice());
      for (const root of roots) stampInstanceResidency(root);
    },
  });
  try {
    manager.beginFrame(0);
    mesh.count = 6;
    assert.equal(manager.admitGeometry(mesh, geometry), true,
      'live count growth within the proven capacity needs no upload');
    assert.equal(manager.snapshot().instancedGrowthHolds, 0);
    // A dormant pool activates by replacing its instance buffer (the real pool-growth path).
    mesh.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(16 * 16), 16);
    mesh.count = 3;
    assert.equal(instanceResidencyReason(mesh), 'instanced-capacity');
    assert.equal(manager.admitGeometry(mesh, geometry), true,
      'a new instance buffer is a defect counter, never a visible hold');
    assert.equal(mesh.visible, true);
    assert.equal(manager.snapshot().instancedCapacityDefects, 1);
    assert.equal(manager.drainUploads(), 0, 'no residency hold is queued for capacity growth');
    assert.equal(batches.length, 0);
    assert.equal(manager.isHeld(mesh), false);
    // A content rewrite on an already-presented pool is not an admission hold.
    mesh.instanceMatrix.version += 1;
    assert.equal(manager.admitGeometry(mesh, geometry), true);
    manager.noteDrawn(mesh, geometry);
    assert.equal(manager.snapshot().instanceVersionUploads, 1);
  } finally {
    geometry.dispose();
    material.dispose();
  }
});

test('an ambient queued root upgrades to the urgent chain when it reaches the glass', () => {
  const batches = [];
  const manager = createResidencyManager({
    now: () => 0,
    requestRoots: (roots, urgent) => { batches.push({ roots: roots.slice(), urgent }); },
  });
  const ambient = drawable({ parent: {} });
  const later = drawable({ parent: {} });
  manager.holdRoot(ambient, 'bind', geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8));
  manager.holdRoot(later, 'bind', geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8));
  assert.equal(manager.snapshot().urgentUpgrades, 0);
  manager.requestUpload(ambient, 'over-budget', true);
  assert.equal(manager.snapshot().urgentUpgrades, 1, 'queued ambient work is promoted in place');
  assert.equal(manager.drainUploads(1), 1);
  assert.equal(batches[0].urgent, true);
  assert.equal(batches[0].roots[0], ambient);
});

test('a ghosted in-flight upload stays visible to the drain watchdog', () => {
  let now = 0;
  const manager = createResidencyManager({
    now: () => now,
    requestRoots: () => new Promise(() => {}),
  });
  const mesh = drawable({ parent: {} });
  manager.holdRoot(mesh, 'geometry', geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8));
  now = 300;
  assert.equal(manager.drainUploads(), 1);
  now = 2100;
  manager.beginFrame(2100);
  let snap = manager.snapshot();
  assert.equal(snap.pending, 0, 'the deadline released the held drawable');
  assert.equal(snap.inFlight, 1, 'the driver promise is still outstanding');
  assert.equal(snap.ghostedInFlight, 1, 'the ghost is reported, not hidden behind pending=0');
  assert.equal(manager.hasOutstandingWork(), true);
  now = 32000;
  assert.equal(manager.drainUploads(), 0);
  snap = manager.snapshot();
  assert.equal(snap.inFlight, 0, 'the next reachable drain abandons the hung driver');
  assert.equal(snap.ghostedInFlight, 0);
  assert.equal(manager.hasOutstandingWork(), false);
});

test('a 150-root burst drains inside the hold deadline with no fail-open', () => {
  let now = 0;
  const manager = createResidencyManager({
    now: () => now,
    requestRoots: (roots) => {
      for (const root of roots) stampGeometryGpuResident(root.userData.sfResidencyGeometry);
    },
  });
  for (let i = 0; i < 150; i++) {
    manager.holdRoot(drawable({ parent: {} }), 'geometry',
      geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8));
  }
  let snap = manager.snapshot();
  assert.equal(snap.pending, 150, 'the whole burst is held and queued');
  assert.ok(snap.queued <= 64, 'the capped queue spills the rest to heldUnqueued');
  assert.equal(manager.nextDrainDelayMs(), 16, 'the renderer timer also runs at the fast 16 ms burst cadence');
  let drains = 0;
  let maxPending = snap.pending;
  while (manager.pendingCount() > 0 && drains < 40) {
    now += 16;
    if (manager.drainUploads() > 0) drains += 1;
    maxPending = Math.max(maxPending, manager.pendingCount());
  }
  snap = manager.snapshot();
  assert.ok(drains <= 20, `the burst fits the 600 ms hold deadline (${drains} drains)`);
  assert.equal(snap.pending, 0, 'every body is released by its deadline');
  assert.equal(maxPending, 150, 'pending never grows past the burst it was given');
  assert.equal(snap.admittedFailOpen, 0, 'normal driver resolution needs no bypass');
  assert.equal(snap.residencyFailOpen, 0, 'normal driver resolution releases no hold early');
});

test('context loss invalidates a pooled stamp the restore pass never visits', () => {
  const geometry = geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8);
  stampGeometryGpuResident(geometry);
  assert.equal(geometryGpuResident(geometry), true);
  const manager = createResidencyManager({
    hasUnresidentGeometry,
    requestRoots: (roots) => {
      for (const root of roots) stampGeometryGpuResident(root.userData.sfResidencyGeometry);
    },
  });
  const pooled = drawable({ parent: {}, geometry });
  manager.beginFrame(0);
  assert.equal(manager.admitGeometry(pooled, geometry), true,
    'the live generation stamp admits the pooled drawable');
  // Context loss: the pooled mesh is off-scene, so restore never re-uploads it.
  invalidateResidencyContextGeneration();
  assert.equal(geometryGpuResident(geometry), false, 'the old stamp is dead with its context');
  assert.equal(hasUnresidentGeometry(pooled), true, 'the census stops trusting the stale stamp');
  manager.beginFrame(0);
  assert.equal(manager.admitGeometry(pooled, geometry), false,
    'a rebound pooled drawable waits for the new context upload');
  assert.equal(manager.drainUploads(), 1);
  assert.equal(pooled.visible, true, 'the driver re-proofs the geometry on the live context');
  assert.equal(geometryGpuResident(geometry), true);
  assert.equal(manager.pendingCount(), 0);
});

test('a matrix rewrite inside proven capacity never hides an instanced pool, presented or not', () => {
  const geometry = new THREE.BoxGeometry();
  stampGeometryGpuResident(geometry);
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), 8);
  mesh.count = 2;
  stampInstanceResidency(mesh);
  const batches = [];
  const manager = createResidencyManager({ now: () => 0, requestRoots: (roots) => { batches.push(roots.slice()); } });
  try {
    manager.beginFrame(0);
    // The owner rewrites poses every frame; the pool has not drawn on screen yet.
    mesh.instanceMatrix.needsUpdate = true;
    assert.equal(instanceResidencyReason(mesh), 'instanced-version', 'the off-screen census still sees the pending rewrite');
    assert.equal(instanceDrawHoldReason(mesh), null);
    assert.equal(manager.admitGeometry(mesh, geometry), true, 'the presented draw is not refused for a version bump');
    assert.equal(mesh.visible, true);
    manager.noteDrawn(mesh, geometry);
    // A recycled pool keeps its buffer proof across cancelRoot.
    manager.cancelRoot(mesh);
    mesh.instanceMatrix.needsUpdate = true;
    assert.equal(manager.admitGeometry(mesh, geometry), true, 'a recycled pool is not hidden for a re-proof');
    const snap = manager.snapshot();
    assert.equal(snap.heldRoots, 0);
    assert.equal(snap.instancedGrowthHolds, 0);
    assert.equal(batches.length, 0);
    // Disposing the mesh deletes its GL buffer: the proof goes with it.
    mesh.dispose();
    assert.equal(instanceDrawHoldReason(mesh), 'instanced-capacity');
  } finally {
    geometry.dispose();
  }
});

test('the hold ledger names who waited, why, and how the hold ended', () => {
  let now = 0;
  const manager = createResidencyManager({ now: () => now, requestRoots: () => new Promise(() => {}) });
  const mesh = drawable({ parent: {} });
  mesh.name = 'SF_Pool_12';
  manager.holdRoot(mesh, 'bind', geometryWith(RESIDENCY_INLINE_UPLOAD_BYTES * 8));
  now = 5000;
  manager.beginFrame(now);
  const row = manager.snapshot().holdsByHolder[0];
  assert.deepEqual({ holder: row.holder, reason: row.reason, holds: row.holds, failOpen: row.failOpen, released: row.released },
    { holder: 'SF_Pool', reason: 'bind', holds: 1, failOpen: 1, released: 0 });
  manager.noteRefusedDraw(mesh, 'instanced-version');
  assert.equal(manager.snapshot().refusedByReason.instancedVersion, 1, 'a version refusal is named, never folded into other');
});
