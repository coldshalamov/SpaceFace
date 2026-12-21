// R016 (packageCpuDetach async/events sites) — census + parity pins, night run 20261219T000100Z.
//
// CENSUS (derived from live producers in src/render/packageCpuDetach.js, pre-hunk lines):
//   async-1 preparePackageGeometryForBinding await rehydrateDetachedGeometries (:789):
//     producers are per-admission, never per-frame — residencyManager admission touch
//     (:8452), visualFactory build (:5758), partsLibrary place (:3036, raced with the
//     authored admission). A lease is retained before the await and released at the
//     terminal — returned to the successful caller, released in the catch (:799-802)
//     on failure. Concurrent equivalent prepares already share downstream:
//     rehydrateManifestOnce keeps one flight per manifest (:1896-1899) over
//     decodeManifestOnce's one decode per (manifest, device generation) (:1615-1645,
//     identity-guarded clear :1638-1641). State is applied once inside that flight;
//     each awaiter only aggregates the same receipt. No duplicate decode to remove.
//     Round 4 (abort-at-transfer): prepare now captures each pending geometry's exact
//     manifest generation before the await and passes the capture to
//     assertPackageGeometryRefillReady. Eviction mid-decode deletes that generation
//     (manifestForMark misses or falls back to a same-hash sibling), which flips
//     isPackageGeometryDetached to false with the arrays still empty — previously read as
//     resolved, returning {refilled:true} over zero-length arrays in breach of the
//     documented throw-on-unrestored contract. Captured+lost now throws
//     PackageGeometryRefillError (code SF_PACKAGE_GEOMETRY_REFILL_INCOMPLETE, receipt
//     attached, unresolved row flagged evicted) and the catch releases the lease.
//     Two-arg assert callers are unchanged (no capture, identical verdicts): derived
//     callers either pass a pending list captured before their await (bodyArchetypes,
//     residencyManager, renderer reattach/exact-target/recook) or a whole geometry list
//     whose never-detached members must stay ready (instanceLayer surfaces,
//     rigidOpaqueBatch sourceGeometries, shipPreviewMount geometries, renderer
//     context-restore restoreGeometries) — a capture-less unresolvable==unresolved flip
//     in the assert would wrongly fail those resolved members, so the capture lives in
//     prepare, the one caller whose contract was breached.
//   async-2 queuePresentedDetachRehydrate await rehydrateManifestList (:1278):
//     producers are blocked draws (pipelineReadiness :3261/:3425/:3818) and the
//     orientation hold (renderer :27754, noteOrientationDetachedHold :1329). The owner
//     is already single-flight: joiners enqueue into the live requested sets and
//     receive the identical promise (:1248-1254); the finally clears the globals only
//     when `presentedDetachRehydrate === flight` (:1301-1306), so a settling flight
//     cannot steal its successor's registration, and holds release synchronously
//     with the final drain. Per-manifest failures land in receipt.errors
//     (rehydrateManifestList catch :1993-1996) — visible, never thrown into joiners.
//   async-3 queuePresentedDetachRehydrate await refillBankTextures (:1289): same
//     flight; downstream textureBank.runSourceProviders already joins same-generation
//     refills (source.refilling :1141-1146), supersedes cross-generation by token
//     (stale reject :1175-1179), and clears only on promise identity (:1201). The
//     loop re-filters by isBankTextureDetached after the manifest batch, so a texture
//     the batch restored never pays a second refill in the same drain.
//   async-4 refillPresentedCompressedUploads await refillBankTextures (:1419):
//     producers are exact-target admission touches (residencyManager :11628, renderer
//     :11710/:11978/:11999) and context restore (renderer :9791). Clones are mapped to
//     their canonical entry texture and deduped (:1410-1418); the bank identity above
//     is the one-in-flight owner for concurrent equivalent calls. The receipt is
//     deliberately not inspected here: provider failures stay visible as still-missing
//     mips, which keeps the presented-draw gate armed (presentedCompressedUploadUnsafe)
//     and retries on the next touch. Forwarding them as throws would change the
//     exact-target lanes' catch behaviour — not a duplicate/stale fix.
//   async-5 await Promise.resolve() (:1268): one extra microtask before the first
//     batch snapshot. Synchronous joiners register before any microtask runs, and the
//     drain loop re-reads the requested sets every iteration (:1275/:1282/:1294), so
//     late joiners land in a later batch of the same flight either way. Removing it
//     changes only decode-start timing relative to caller continuations (the renderer
//     orientation ride at :27754 keys on flight identity) with no duplicate or stale
//     work saved — timing churn, STOP-COLD.
//   events-1 createPackageDetachManifest geometry dispose listener (:437): installed
//     once per geometry per manifest; repeat creates for the same generation return
//     the existing manifest before any listener is added (:399-400), and distinct
//     generations own distinct geometry objects, so THREE's identical-reference
//     dedupe (vendor/three.core.js EventDispatcher.addEventListener indexOf check)
//     is never the operative guard. Producers: renderPackageLoader once per decoded
//     generation (:487, failure contained by its catch :492-494) and
//     createSourceDetachManifest's delegation (:692, textures only).
//   events-2 registerPackageGeometryView mesh dispose listener (:755): sole live
//     caller is instanceLayer.createSurfaceCarrier (:102), once per InstancedMesh
//     carrier whose geometry is fixed at construction — no replacement path, no
//     repeat registration. The mesh's own dispose is the disconnect owner; the
//     captured-view delete is idempotent under THREE's per-dispatch snapshot.
//
// LANDED (events-1, teardown disconnect at the existing owner): dropPackageDetachManifest
//   never removed the records-died listener, so every post-eviction geometry dispose
//   (renderer teardown, double-dispose) fired into the orphaned entry — recordsDied /
//   uploadedOn writes no live lookup can reach (manifest unmapped at :1060-1066,
//   manifestForMark refuses evicted owners) plus a spurious global serial bump. The
//   eviction bump in the same synchronous drop already re-arms the settle latch, so
//   disconnecting at drop is exact parity for every live consumer and only retires
//   the stale fire. Handler identity is stored on the entry at creation (:437 site);
//   removal happens in dropPackageDetachManifest for the dropped manifest only — a
//   same-hash sibling generation keeps its own listener and geometry objects.
//
// STOP-COLD per remaining site (pins below encode the exact current semantics):
//   async-1/2/3/4: equivalent-request sharing already holds at the downstream once
//     identities (rehydrateManifestOnce, decodeManifestOnce, bank source.refilling);
//     a new pending-map in this module would be a second system for one fact, and
//     every terminal already releases its lease/handlers at settlement with identity
//     guards against old-flight clears. Cross-generation overlap is intentional
//     supersede (decodeManifestOnce :1617-1619), rejected stale by the bank token.
//   async-5: no duplicate decode or stale settle exists to remove; see above.
//   events-1 failed setup (round 4 re-derived, STOP — director nit, do not force):
//     the loader catch (renderPackageLoader :492-494) proves a throwing create is a
//     handled path, but no complete parity-safe rollback exists in this write set.
//     (a) The manifest literal evaluates geometryEntries (listener per geometry) then
//     entries (bank registration per texture) before `manifest` is assignable or
//     inserted in the maps, so a throw inside the literal strands partial entries no
//     catch in the current shape can reach; staging the construction to track them
//     still cannot clean bank-internal half-registration inside registerBankTexture
//     (createEntry/ensureSource/registerEntryInMaps atomicity is textureBank-owned).
//     (b) Post-insertion throws (fingerprint/deinterleave/bounds/provider attach) have
//     already mutated geometry layout irreversibly: kept attributes are split out of
//     shared interleaved records and orphan records emptied, while entry fingerprints
//     were captured pre-split to pair with re-decode donors. Disconnect+drop rollback
//     would leave a same-object retry fingerprinting the post-split shape and
//     mismatching every interleaved donor forever — today the partially registered
//     manifest at least keeps the pre-split fingerprints. (c) Mark fallback alone is
//     not the blocker: dead marks resolve exact-miss to a sole same-hash sibling via
//     manifestForMark, but geometry consumers are ownsGeometry-guarded and bank ordinal
//     texture lookup is exact-key (bankTextureEntryForOrdinalMark), so dead marks are
//     inert except a benign extra sibling in presented-flight wanted sets. (a)+(b)
//     together leave no safe form to land blind under a node --check-only limit.
//     resetPackageDetachManifestsForTests likewise keeps its current test-seam
//     behaviour (no disconnect loop added there).
//   events-2: no live producer repeats registration or replaces carrier geometry;
//     a guard map would bookkeep a path nobody takes. STOP-COLD; lifecycle pinned.
//
// Seam limits: pins drive the LIVE public entries (createPackageDetachManifest,
//   preparePackageGeometryForBinding, rehydrateDetachedGeometries,
//   queuePresentedDetachRehydrate / presentedDetachRehydrateInFlight /
//   noteOrientationDetachedHold, refillPresentedCompressedUploads,
//   registerPackageGeometryView, dropPackageDetachManifest) with hand-built
//   redecode gates/failures — the same fixture shape as
//   test/package-orientation-hold.test.mjs. Device-generation supersede inside
//   textureBank (cross-context-loss refills) is bank-owned and covered by the bank
//   tests; here generation change is represented by its observable analogue,
//   mid-flight eviction (abort-at-transfer). Serial deltas pin listener fires
//   through the public packageDetachSerialNow counter. No game boot.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  createPackageDetachManifest,
  detachPackageGeometry,
  detachPackageTexture,
  detachedGeometryUploadPending,
  dropPackageDetachManifest,
  isPackageGeometryDetached,
  isPackageTextureDetached,
  noteGeometryGpuResident,
  noteOrientationDetachedHold,
  orientationDetachedHoldActive,
  packageDetachSerialNow,
  preparePackageGeometryForBinding,
  presentedDetachRehydrateInFlight,
  queuePresentedDetachRehydrate,
  refillPresentedCompressedUploads,
  registerPackageGeometryView,
  rehydrateDetachedGeometries,
  resetPackageDetachManifestsForTests,
} from '../src/render/packageCpuDetach.js';

const flush = () => new Promise((resolve) => setImmediate(resolve));

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function freshDataTexture() {
  return new THREE.DataTexture(new Uint8Array([20, 40, 60, 255]), 1, 1);
}

function freshCompressedTexture() {
  const texture = new THREE.CompressedTexture(
    [{ data: new Uint8Array(2048), width: 4, height: 4 }], 4, 4, THREE.RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

// One detached geometry+texture package behind controllable redecode gates.
function gatedPackage(id) {
  const geometry = new THREE.BoxGeometry();
  const texture = freshDataTexture();
  texture.needsUpdate = true;
  let decodes = 0;
  let gate = null;
  let failNext = false;
  const manifest = createPackageDetachManifest(
    { contentHash: id, assetId: id, resources: [geometry, texture] },
    {
      redecode: async () => {
        decodes += 1;
        if (gate) await gate.promise;
        if (failNext) {
          failNext = false;
          throw new Error('redecode down');
        }
        return { resources: [new THREE.BoxGeometry(), freshDataTexture()] };
      },
      collectResources: (value) => value.resources,
    },
  );
  assert.equal(detachPackageGeometry(geometry), true);
  assert.equal(detachPackageTexture(texture), true);
  return {
    geometry,
    texture,
    manifest,
    resources: { geometries: [geometry], textures: [texture] },
    decodes: () => decodes,
    hold: () => { gate = deferred(); return gate; },
    failNext: () => { failNext = true; },
  };
}

// ---------------------------------------------------------------------------
// async-1: concurrent prepares share one decode; leases balance at settlement
// ---------------------------------------------------------------------------

test('prepare A/B: concurrent equivalent prepares share one decode and settle in attach order', async () => {
  resetPackageDetachManifestsForTests();
  const pkg = gatedPackage('r016-prepare-share');
  const gate = pkg.hold();
  try {
    const order = [];
    const a = preparePackageGeometryForBinding([pkg.geometry]);
    a.then(() => order.push('A'), () => order.push('A!'));
    await flush();
    assert.equal(pkg.decodes(), 1, 'first prepare owns the single decode');

    const b = preparePackageGeometryForBinding([pkg.geometry]);
    b.then(() => order.push('B'), () => order.push('B!'));
    await flush();
    assert.equal(pkg.decodes(), 1, 'second prepare joins the in-flight refill, no second decode');

    gate.resolve();
    const [receiptA, receiptB] = await Promise.all([a, b]);
    assert.deepEqual(order, ['A', 'B'], 'settle order follows attach order on the shared flight');
    assert.equal(receiptA.refilled, true);
    assert.equal(receiptB.refilled, true);
    assert.equal(isPackageGeometryDetached(pkg.geometry), false);

    // Both leases must be returned before a residency pass may retire bytes again.
    receiptA.release();
    receiptB.release();
    receiptA.release();
    assert.equal(detachPackageGeometry(pkg.geometry), true,
      'balanced leases let the geometry detach again');
  } finally {
    gate.resolve();
    resetPackageDetachManifestsForTests();
  }
});

// Reject twin of the shared-flight resolve leg above (same manifest, one gated decode).
// The previous version prepared two INDEPENDENT packages sequentially — B fully settled
// before A started — so it pinned no settle order on any shared flight at all.
test('prepare settle order (same manifest): concurrent A/B share one gated decode, both reject with the same error, retry succeeds', async () => {
  resetPackageDetachManifestsForTests();
  const pkg = gatedPackage('r016-settle-reject');
  pkg.failNext();
  const gate = pkg.hold();
  try {
    const order = [];
    let errorA = null;
    let errorB = null;
    const a = preparePackageGeometryForBinding([pkg.geometry]);
    a.then(() => order.push('A'), (error) => { order.push('A!'); errorA = error; });
    await flush();
    assert.equal(pkg.decodes(), 1, 'first prepare owns the single decode');

    const b = preparePackageGeometryForBinding([pkg.geometry]);
    b.then(() => order.push('B'), (error) => { order.push('B!'); errorB = error; });
    await flush();
    assert.equal(pkg.decodes(), 1, 'second prepare joins the same in-flight decode (rehydrateManifestOnce)');

    gate.resolve();
    const settled = await Promise.allSettled([a, b]);
    assert.deepEqual(order, ['A!', 'B!'], 'both reject in attach order on the shared flight');
    assert.equal(settled[0].status, 'rejected');
    assert.equal(settled[1].status, 'rejected');
    // Same error content, distinct objects: each prepare wraps the shared flight's receipt
    // in its own PackageGeometryRefillError (prepare receipt-errors path), so identity is
    // per-caller while name/code/message/receipt are the shared flight's, byte-identical.
    assert.equal(errorA, settled[0].reason);
    assert.equal(errorB, settled[1].reason);
    assert.notEqual(errorA, errorB);
    for (const error of [errorA, errorB]) {
      assert.equal(error.name, 'PackageGeometryRefillError');
      assert.equal(error.code, 'SF_PACKAGE_GEOMETRY_REFILL_INCOMPLETE');
      assert.match(error.message, /Package geometry CPU refill failed before binding/);
      assert.match(error.message, /redecode down/);
      assert.equal(error.receipt.errors.length, 1);
      assert.equal(error.receipt.errors[0].assetId, 'r016-settle-reject');
      assert.match(error.receipt.errors[0].error, /redecode down/);
    }
    assert.equal(errorA.message, errorB.message, 'one shared failure, one identical error text');
    assert.equal(isPackageGeometryDetached(pkg.geometry), true,
      'failed refill leaves the geometry detached, not half-restored');
    assert.equal(pkg.geometry.getAttribute('normal').array.length, 0);
    assert.equal(pkg.manifest.geometryEntries[0].cpuReaders, 0,
      'both leases released in the prepare catch at settlement');

    const retry = await preparePackageGeometryForBinding([pkg.geometry]);
    assert.equal(retry.refilled, true, 'retry starts a fresh decode after the shared failure');
    assert.equal(pkg.decodes(), 2, 'one failed shared decode + one retry decode');
    assert.equal(isPackageGeometryDetached(pkg.geometry), false);
    retry.release();
    assert.equal(detachPackageGeometry(pkg.geometry), true,
      'balanced leases let the geometry detach again after the retry');
  } finally {
    gate.resolve();
    resetPackageDetachManifestsForTests();
  }
});

// ---------------------------------------------------------------------------
// async-2/3: presented flight join identity, receipt-visible failure, retry
// ---------------------------------------------------------------------------

test('presented flight: joiners share the identical promise; failure surfaces in the receipt and clears the hold', async () => {
  resetPackageDetachManifestsForTests();
  const pkg = gatedPackage('r016-presented-flight');
  const renderer = {};
  try {
    pkg.failNext();
    noteOrientationDetachedHold(renderer, pkg.resources);
    const flight = presentedDetachRehydrateInFlight();
    assert.ok(flight, 'hold queues the presented flight');
    const joiner = queuePresentedDetachRehydrate(renderer, pkg.resources);
    assert.equal(joiner, flight, 'a joiner during the flight receives the same promise');

    const order = [];
    flight.then(() => order.push('A'));
    joiner.then(() => order.push('B'));
    const receipt = await flight;
    assert.deepEqual(order, ['A', 'B']);
    assert.equal(receipt.errors.length, 1, 'manifest failure is receipt-visible, not swallowed');
    assert.match(receipt.errors[0].error, /redecode down/);
    assert.equal(orientationDetachedHoldActive(renderer), false,
      'hold releases at the flight terminal even on failure');
    assert.equal(presentedDetachRehydrateInFlight(), null);
    assert.equal(isPackageGeometryDetached(pkg.geometry), true);

    const retry = await queuePresentedDetachRehydrate(renderer, pkg.resources);
    assert.equal(retry.errors.length, 0, 'retry flight re-decodes clean');
    assert.equal(retry.packages, 1);
    assert.equal(pkg.decodes(), 3,
      'failed manifest-batch decode + same-flight bank texture refill + retry decode');
    assert.equal(isPackageGeometryDetached(pkg.geometry), false);
    assert.equal(isPackageTextureDetached(pkg.texture), false);
  } finally {
    resetPackageDetachManifestsForTests();
  }
});

test('presented flight: mid-drain joiner registers a second manifest into the live flight', async () => {
  resetPackageDetachManifestsForTests();
  const pkg1 = gatedPackage('r016-mid-drain-1');
  const pkg2 = gatedPackage('r016-mid-drain-2');
  const renderer = {};
  const gate = pkg1.hold();
  try {
    noteOrientationDetachedHold(renderer, pkg1.resources);
    const flight = presentedDetachRehydrateInFlight();
    assert.ok(flight, 'hold queues the presented flight');
    await flush();
    assert.equal(pkg1.decodes(), 1, 'first batch decode is in flight at the drain');
    assert.equal(pkg2.decodes(), 0, 'second package has not decoded yet');

    const joiner = queuePresentedDetachRehydrate(renderer, pkg2.resources);
    assert.equal(joiner, flight, 'mid-drain joiner receives the identical promise');
    await flush();
    assert.equal(pkg2.decodes(), 0, 'joiner manifest queues behind the serial drain, no parallel decode');

    gate.resolve();
    const receipt = await flight;
    assert.equal(receipt.errors.length, 0);
    // receipt.packages counts delivered phase packages, not distinct manifests (derived):
    // mergeDetachReceipt sums `packages` on every merge (packageCpuDetach.js:1258-1260);
    // rehydrateManifestList increments once per manifest delivered (:2025), merged at the
    // batch site (:1300-1302); the same-iteration texture phase merges refillBankTextures'
    // receipt (:1310-1312), whose keyed provider sets local.packages=1
    // (textureBank.js:1179) surfaced via receipt.packages (:1270). Iteration 1 delivers
    // pkg1 manifest batch (1) + pkg2 texture refill (1); iteration 2 delivers pkg2
    // manifest batch (1) — 3 delivered packages for 2 distinct manifests.
    assert.equal(receipt.packages, 3, 'one flight delivers pkg1 manifest + pkg2 texture refill + pkg2 manifest');
    assert.equal(receipt.geometries, 2);
    assert.equal(pkg1.decodes(), 1);
    // Exact current semantics, derived phase by phase: in drain iteration 1 the joiner
    // texture (registered mid-drain) is still detached after batch 1, so the same-iteration
    // bank refill decodes pkg2 once for its texture; decodeManifestOnce clears on settlement
    // between serial phases, so the iteration-2 manifest batch decodes pkg2 again for its
    // geometry. Sharing holds within each phase, not across them.
    assert.equal(pkg2.decodes(), 2,
      'joiner texture bank-refill decode + joiner manifest-batch decode, serially');
    assert.equal(isPackageGeometryDetached(pkg1.geometry), false);
    assert.equal(isPackageGeometryDetached(pkg2.geometry), false);
    assert.equal(isPackageTextureDetached(pkg1.texture), false);
    assert.equal(isPackageTextureDetached(pkg2.texture), false);
    assert.equal(presentedDetachRehydrateInFlight(), null);
    assert.equal(orientationDetachedHoldActive(renderer), false, 'hold releases at the flight terminal');
  } finally {
    gate.resolve();
    resetPackageDetachManifestsForTests();
  }
});

// ---------------------------------------------------------------------------
// abort-at-transfer: eviction mid-decode discards the late flight
// ---------------------------------------------------------------------------

test('abort at transfer: mid-flight eviction rejects prepare (captured manifest lost), donors discarded, lease returned, fresh generation unaffected', async () => {
  resetPackageDetachManifestsForTests();
  const pkg = gatedPackage('r016-abort-transfer');
  const gate = pkg.hold();
  try {
    const flight = preparePackageGeometryForBinding([pkg.geometry]);
    await flush();
    assert.equal(pkg.decodes(), 1, 'decode is in flight at the transfer');

    assert.equal(dropPackageDetachManifest(pkg.manifest.contentHash, pkg.manifest), true);
    gate.resolve();
    // Round-4 contract: the geometry was pending at capture and its exact manifest
    // generation no longer resolves after the await, so it is unresolved — eviction
    // flipping isPackageGeometryDetached to false must not read as refilled. The
    // re-decode discards its donors on the evicted manifest (arrays stay empty) and
    // its evicted receipt carries no errors field to trip the errors path.
    await assert.rejects(flight, (error) => {
      assert.equal(error.name, 'PackageGeometryRefillError');
      assert.equal(error.code, 'SF_PACKAGE_GEOMETRY_REFILL_INCOMPLETE');
      assert.match(error.message, /Package geometry CPU refill incomplete/);
      assert.equal(error.geometryRefill.unresolved.length, 1);
      assert.equal(error.geometryRefill.unresolved[0].manifestId, pkg.manifest.manifestId,
        'the captured gen1 manifest is the unresolved generation');
      assert.equal(error.geometryRefill.unresolved[0].evicted, true);
      assert.equal(error.geometryRefill.unresolved[0].assetId, 'r016-abort-transfer');
      assert.ok(error.receipt, 'receipt attached, parity with the prepare errors path');
      assert.equal(error.receipt.errors.length, 0, 'evicted receipt surfaces no decode error');
      assert.equal(error.receipt.geometries, 0, 'evicted receipt restored nothing');
      return true;
    });
    assert.equal(pkg.geometry.getAttribute('normal').array.length, 0,
      'late donors are discarded with the evicted generation, never applied');
    assert.equal(pkg.decodes(), 1, 'the discarded flight never re-decodes');
    // Lease-returned proof: the aborted entry is unreachable through manifestForMark
    // after eviction (no public re-detach of gen1 exists — geometryManifestEntry
    // resolves nothing), so pin the reader count on the held manifest object itself,
    // released by prepare's catch. Gen2's full cycle below proves re-detach publicly.
    assert.equal(pkg.manifest.geometryEntries[0].cpuReaders, 0,
      'prepare catch released the geometry lease at settlement');

    const gen2 = gatedPackage('r016-abort-transfer');
    const ready = await preparePackageGeometryForBinding([gen2.geometry]);
    assert.equal(ready.refilled, true);
    assert.equal(isPackageGeometryDetached(gen2.geometry), false,
      'the new generation refills independently of the aborted flight');
    assert.ok(gen2.geometry.getAttribute('normal').array.length > 0,
      'gen2 arrays are live, not the aborted generation\'s empties');
    ready.release();
    assert.equal(detachPackageGeometry(gen2.geometry), true,
      'gen2 lease balanced after release: re-detach succeeds');
  } finally {
    gate.resolve();
    resetPackageDetachManifestsForTests();
  }
});

// ---------------------------------------------------------------------------
// async-4: compressed refill sharing + receipt-failure visibility through the gate
// ---------------------------------------------------------------------------

test('refillPresentedCompressedUploads: concurrent calls share one refill; failure stays missing until retry', async () => {
  resetPackageDetachManifestsForTests();
  const geometry = new THREE.BoxGeometry();
  const texture = freshCompressedTexture();
  let decodes = 0;
  let gate = null;
  let failNext = false;
  createPackageDetachManifest(
    { contentHash: 'r016-compressed', assetId: 'r016-compressed', resources: [geometry, texture] },
    {
      redecode: async () => {
        decodes += 1;
        if (gate) await gate.promise;
        if (failNext) {
          failNext = false;
          throw new Error('redecode down');
        }
        return { resources: [new THREE.BoxGeometry(), freshCompressedTexture()] };
      },
      collectResources: (value) => value.resources,
    },
  );
  assert.equal(detachPackageTexture(texture), true, 'fixture precondition: compressed payload detached');
  const chainLive = () => texture.mipmaps.length > 0
    && texture.mipmaps[0].width > 0 && texture.mipmaps[0].data.byteLength > 0;
  assert.equal(chainLive(), false, 'detached chain reads empty');
  const holdGate = deferred();
  gate = holdGate;
  try {
    const a = refillPresentedCompressedUploads([texture], null);
    const b = refillPresentedCompressedUploads([texture, texture], null);
    await flush();
    assert.equal(decodes, 1, 'concurrent equivalent calls share the bank refill');

    holdGate.resolve();
    await Promise.all([a, b]);
    assert.equal(chainLive(), true, 'refilled chain is live for both awaiters');
    assert.equal(decodes, 1);

    // Failure leg: detach again, fail the redecode — the call resolves (bank receipt
    // owns the error) with the chain still missing, so the draw gate stays armed.
    assert.equal(detachPackageTexture(texture), true);
    failNext = true;
    await refillPresentedCompressedUploads([texture], null);
    assert.equal(chainLive(), false, 'failed refill leaves the chain missing, not fake-ready');
    assert.equal(decodes, 2);

    await refillPresentedCompressedUploads([texture], null);
    assert.equal(chainLive(), true, 'retry refills clean');
    assert.equal(decodes, 3);
  } finally {
    holdGate.resolve();
    resetPackageDetachManifestsForTests();
  }
});

// ---------------------------------------------------------------------------
// events-1: records-died ledger lifecycle + landed teardown disconnect
// ---------------------------------------------------------------------------

test('geometry dispose ledger: idempotent create installs one listener; dispose-twice re-arms each dispatch', async () => {
  resetPackageDetachManifestsForTests();
  const pkg = gatedPackage('r016-dispose-ledger');
  const renderer = {};
  try {
    const again = createPackageDetachManifest(
      { contentHash: 'r016-dispose-ledger', assetId: 'r016-dispose-ledger', resources: [pkg.geometry, pkg.texture] },
      { redecode: async () => ({ resources: [] }), collectResources: (value) => value.resources },
    );
    assert.equal(again, pkg.manifest, 'repeat create for the same generation is idempotent');

    noteGeometryGpuResident(pkg.geometry, renderer);
    const afterNote = packageDetachSerialNow();
    pkg.geometry.dispatchEvent({ type: 'dispose' });
    assert.equal(packageDetachSerialNow(), afterNote + 1,
      'one listener fires once per dispatch despite the repeat create');
    assert.equal(detachedGeometryUploadPending(pkg.geometry, renderer), true,
      'dispose voids the resident stamp: next draw re-uploads');

    noteGeometryGpuResident(pkg.geometry, renderer);
    assert.equal(detachedGeometryUploadPending(pkg.geometry, renderer), true,
      'a note on a detached entry cannot clear the death certificate');

    pkg.geometry.dispatchEvent({ type: 'dispose' });
    assert.equal(packageDetachSerialNow(), afterNote + 2,
      'second dispatch re-fires the ledger (current semantics)');
    assert.equal(detachedGeometryUploadPending(pkg.geometry, renderer), true);
  } finally {
    resetPackageDetachManifestsForTests();
  }
});

test('geometry dispose ledger: owner-exact drop of one live sibling disconnects only its listener; concurrent sibling still stamps recordsDied', async () => {
  resetPackageDetachManifestsForTests();
  const renderer = {};
  // BOTH generations live concurrently under one content hash before any drop.
  // gatedPackage mints distinct geometry/texture objects per call, so
  // findManifestForResources (sameResourceGeneration by object refs) misses
  // gen1 and gen2 gets its own manifestId/marks — the mounted-sibling shape
  // renderPackageLoader warns a hash-only drop must not erase. The old pin
  // created gen2 AFTER the drop, when its listener did not exist yet, so a
  // hash-bucket disconnect (remove listeners for every manifest under the
  // hash) passed the whole file.
  const gen1 = gatedPackage('r016-reentry');
  const gen2 = gatedPackage('r016-reentry');
  try {
    assert.notEqual(gen2.manifest, gen1.manifest,
      'concurrent same-hash generations own distinct manifests');
    assert.equal(isPackageGeometryDetached(gen1.geometry), true,
      'gen1 is live before the sibling drop');
    assert.equal(isPackageGeometryDetached(gen2.geometry), true,
      'gen2 is live before the sibling drop');

    noteGeometryGpuResident(gen1.geometry, renderer);
    noteGeometryGpuResident(gen2.geometry, renderer);
    assert.equal(detachedGeometryUploadPending(gen1.geometry, renderer), false,
      'gen1 starts clear');
    assert.equal(detachedGeometryUploadPending(gen2.geometry, renderer), false,
      'gen2 starts clear');

    assert.equal(dropPackageDetachManifest(gen1.manifest.contentHash, gen1.manifest), true,
      'owner-exact drop retires gen1 only');
    assert.equal(isPackageGeometryDetached(gen2.geometry), true,
      'sibling generation survives the gen1 drop still mapped and detached');
    const afterDrop = packageDetachSerialNow();

    gen1.geometry.dispose();
    gen1.geometry.dispose();
    assert.equal(packageDetachSerialNow(), afterDrop,
      'post-drop sibling dispose cannot fire the ledger (disconnect at drop)');
    assert.equal(detachedGeometryUploadPending(gen2.geometry, renderer), false,
      'dropped sibling dispose cannot pend the live sibling');

    const beforeGen2Dispose = packageDetachSerialNow();
    gen2.geometry.dispose();
    assert.equal(packageDetachSerialNow(), beforeGen2Dispose + 1,
      'live concurrent sibling listener survives owner-exact drop of its same-hash twin');
    assert.equal(detachedGeometryUploadPending(gen2.geometry, renderer), true,
      'sibling dispose stamps recordsDied (uploadedOn voided): next draw re-uploads');

    // Sequential leg kept, compressed: concurrent creation misses the
    // bucket-delete + recreate state (dropping gen2 empties the hash set,
    // then gen3 re-enters under the same hash as a fresh generation). That
    // re-entry path is distinct from sibling disconnect scope, so pin it here
    // rather than as a separate sequential-only test.
    assert.equal(dropPackageDetachManifest(gen2.manifest.contentHash, gen2.manifest), true);
    const gen3 = gatedPackage('r016-reentry');
    assert.notEqual(gen3.manifest, gen2.manifest);
    assert.notEqual(gen3.manifest, gen1.manifest);
    noteGeometryGpuResident(gen3.geometry, renderer);
    assert.equal(detachedGeometryUploadPending(gen3.geometry, renderer), false,
      'sequential re-entry generation starts clear');
    const beforeGen3Dispose = packageDetachSerialNow();
    gen3.geometry.dispose();
    assert.equal(packageDetachSerialNow(), beforeGen3Dispose + 1,
      'sequential re-entry listener fires after both siblings retired');
    assert.equal(detachedGeometryUploadPending(gen3.geometry, renderer), true);
  } finally {
    resetPackageDetachManifestsForTests();
  }
});

// ---------------------------------------------------------------------------
// events-2: view lifecycle — visited while registered, removed at mesh dispose
// ---------------------------------------------------------------------------

test('geometry view: rehydrate visits registered views; replacement + mesh dispose removes the captured view', async () => {
  resetPackageDetachManifestsForTests();
  const pkg = gatedPackage('r016-view-lifecycle');
  const view = new THREE.BoxGeometry();
  const mesh = new THREE.InstancedMesh(view, new THREE.MeshBasicMaterial(), 1);
  try {
    registerPackageGeometryView(pkg.geometry, mesh);

    // Cycle 1 (control): a registered view is visited by the next rehydrate.
    view.userData.spacefaceGpuResident = true;
    await rehydrateDetachedGeometries([pkg.geometry]);
    assert.equal(view.userData.spacefaceGpuResident, false,
      'registered view receives the rehydrate stamp reset');

    // Cycle 2: replace the mesh geometry, then dispose the mesh — the captured
    // view leaves the entry set, so the next rehydrate cannot visit it.
    assert.equal(detachPackageGeometry(pkg.geometry), true);
    const replacement = new THREE.BoxGeometry();
    mesh.geometry = replacement;
    mesh.dispose();
    view.userData.spacefaceGpuResident = true;
    await rehydrateDetachedGeometries([pkg.geometry]);
    assert.equal(isPackageGeometryDetached(pkg.geometry), false);
    assert.equal(view.userData.spacefaceGpuResident, true,
      'disposed mesh view is disconnected before the rehydrate walk');
    assert.equal(replacement.userData.spacefaceGpuResident, undefined,
      'the replacement geometry was never registered');
  } finally {
    resetPackageDetachManifestsForTests();
  }
});

test('geometry view: registration after eviction is a no-op and its mesh dispose is inert', async () => {
  resetPackageDetachManifestsForTests();
  const pkg = gatedPackage('r016-view-after-drop');
  const view = new THREE.BoxGeometry();
  const mesh = new THREE.InstancedMesh(view, new THREE.MeshBasicMaterial(), 1);
  try {
    assert.equal(dropPackageDetachManifest(pkg.manifest.contentHash, pkg.manifest), true);
    registerPackageGeometryView(pkg.geometry, mesh);
    assert.equal(view.userData.spacefaceCpuDetach, undefined,
      'no mark is copied for an evicted source');
    const serial = packageDetachSerialNow();
    mesh.dispose();
    assert.equal(packageDetachSerialNow(), serial, 'inert mesh dispose fires nothing');
  } finally {
    resetPackageDetachManifestsForTests();
  }
});
