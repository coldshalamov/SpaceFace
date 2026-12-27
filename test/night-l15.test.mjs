// L15 (LOAD-35): balance resource ownership for duplicate image sources and context
// restoration — interleave restore, final disposal and reacquisition of the same URL so
// old callbacks cannot release a new resource.
//
// Derived inventory / before-behavior traces on the pre-edit code:
//  - Dedupe key + refcount: content key (SHA-256/FNV + length + mime) ->
//    Map<key,{owner,users:Set}> (imageSourceDedupe.js entries). Borrower registration in
//    adoptUser; release in releaseUser, which identity-checks the map slot before evicting,
//    so an old entry's dispose already could not EVICT a same-key replacement entry.
//  - Holes the identity check did not cover (all reproduced below):
//    (a) Queries resolved by the userData key STRING only: a retired generation's texture
//        still reported the replacement entry (entry/userCount/users), so the texture bank's
//        shared-payload release folds (which read sharedImageSourceEntry) consulted the new
//        generation's entry for a dead texture.
//    (b) adoptUser early-returned for an already-tracked texture: its single dispose wrapper
//        kept releasing the FIRST entry it was minted under. Reacquiring the same texture
//        object under a replacement entry stacked a claim on the new entry that no dispose
//        could ever release — the entry, its owner and its user set leaked forever (H3),
//        and sharedImageTextureFor kept cloning the disposed texture.
//    (c) adoptSharedImageSourceClone adopted a stale clone into a replacement entry by key
//        alone; the clone shares the OLD Source object, so the new entry counted payloads
//        it did not own and its last-borrower math included a foreign user (H1/H2 composed).
//  - Context stash: stashStaleWebGlDisposeProvenance merged listener identities into strong
//    Sets that were never pruned or cleared (H3) — every loss pinned that generation's
//    dispose closures for the process lifetime. Merge/strip semantics were already correct
//    and are locked; retention is now weak (WeakRef boxes prune when the last resource
//    carrying a callback dies — GC-timed, so not asserted here).
//  - Sound already (locked below): non-last borrower disposal never drops the shared entry
//    or its payload; last-borrower disposal drops it exactly once.
//
// Retirement seam used here: resetImageSourceDedupeForTests() clears the registry (the
// production zero-users eviction is the same identity transition); reuse of the same content
// key afterwards models restore -> reacquire of the same URL.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { imageSourceDedupeStats, resetImageSourceDedupeForTests } from '../src/render/imageSourceDedupe.js';
import { adoptSharedImageSourceClone, adoptTextureImageSource, claimSharedImageTexture, sharedImageSourceEntry, sharedImageSourceUserCount, sharedImageTextureFor } from '../src/render/textureBank.js';
import {
  detachStashedStaleWebGlDisposeListeners,
  stashStaleWebGlDisposeProvenance,
} from '../src/render/contextResourceLifecycle.js';

function decodedTexture(seed) {
  const texture = new THREE.Texture();
  texture.name = `l15-decoded-${seed}`;
  texture.image = { width: 4, height: 4, seed };
  return texture;
}

function disposeCounter(texture) {
  let count = 0;
  texture.addEventListener('dispose', () => { count++; });
  return () => count;
}

function fakeResource(fields, listeners) {
  return {
    ...fields,
    _listeners: { dispose: [...listeners] },
    hasEventListener(type, listener) {
      return this._listeners[type]?.includes(listener) === true;
    },
    removeEventListener(type, listener) {
      this._listeners[type] = this._listeners[type].filter((c) => c !== listener);
    },
  };
}

// NOTE: the stash is module-global; this test runs first in the file (fresh process under
// node --test) so the pre-stash null contract is observable.
test('(iv-context) retired-generation listeners strip on teardown; foreign listeners survive', () => {
  assert.equal(detachStashedStaleWebGlDisposeListeners([]), null,
    'no stash armed before the first loss');
  const stale = () => {};
  const foreign = () => {};
  const geometry = fakeResource({ isBufferGeometry: true }, [stale, foreign]);

  assert.equal(stashStaleWebGlDisposeProvenance({ geometries: new Set([stale]) }), true);
  const receipt = detachStashedStaleWebGlDisposeListeners([geometry]);
  assert.equal(receipt.listenersDetached, 1);
  assert.deepEqual(geometry._listeners.dispose, [foreign],
    'only the retired generation identity is removed');
  const again = detachStashedStaleWebGlDisposeListeners([geometry]);
  assert.equal(again.listenersDetached, 0, 'second teardown finds nothing left to strip');
});

test('(i) restore -> reacquire same key: old-generation dispose/queries cannot touch the new entry', () => {
  resetImageSourceDedupeForTests();
  const key = 'l15-restore-reacquire';
  const old = claimSharedImageTexture(key, decodedTexture(1));
  const oldClone = sharedImageTextureFor(key);
  const oldDispose = disposeCounter(old);

  // Context-restore-shaped retirement, then reacquisition of the same URL/content key.
  resetImageSourceDedupeForTests();
  const fresh = claimSharedImageTexture(key, decodedTexture(2));
  const probe = sharedImageTextureFor(key);
  assert.equal(sharedImageSourceUserCount(fresh), 2, 'new entry counts its own two borrowers');

  // Before: both of these resolved to the NEW entry by key string alone.
  assert.equal(sharedImageSourceEntry(old), null, 'retired texture does not resolve to the replacement entry');
  assert.equal(sharedImageSourceEntry(oldClone), null, 'retired clone does not resolve to the replacement entry');
  assert.equal(sharedImageSourceUserCount(old), 0, 'retired texture reports no borrowers on the new entry');

  old.dispose();
  oldClone.dispose();
  assert.equal(oldDispose(), 1, 'the old texture still runs its own real dispose exactly once');
  assert.equal(imageSourceDedupeStats().entries, 1, 'new entry survives old-generation disposal');
  assert.equal(sharedImageSourceUserCount(fresh), 2, 'old disposal released no new-entry claim');

  const afterOld = sharedImageTextureFor(key);
  assert.equal(afterOld.source, fresh.source, 'reacquired source still serves borrowers');
  afterOld.dispose();
  fresh.dispose();
  probe.dispose();
  assert.equal(imageSourceDedupeStats().entries, 0, 'new generation drops at its own last borrower');
  assert.equal(sharedImageTextureFor(key), null);
});

test('(i) reacquiring the SAME texture object after retirement rebinds its dispose claim', () => {
  resetImageSourceDedupeForTests();
  const key = 'l15-reacquire-same-object';
  const tex = claimSharedImageTexture(key, decodedTexture(1));

  resetImageSourceDedupeForTests();
  // Before: tracked-flag early return kept the first wrapper, so dispose released only the
  // orphaned first entry and this replacement entry leaked (entries stuck at 1 forever).
  const again = claimSharedImageTexture(key, tex);
  assert.equal(again, tex);
  assert.equal(sharedImageSourceUserCount(tex), 1, 'replacement entry counts the reacquired texture once');
  assert.ok(sharedImageSourceEntry(tex), 'reacquired texture resolves to the replacement entry');

  tex.dispose();
  assert.equal(imageSourceDedupeStats().entries, 0, 'dispose releases the CURRENT claim — no leaked entry');
  assert.equal(sharedImageTextureFor(key), null, 'no clones of the disposed texture are served');

  tex.dispose();
  assert.equal(imageSourceDedupeStats().entries, 0, 'repeat dispose after retirement is a no-op for the registry');

  const third = claimSharedImageTexture(key, tex);
  assert.equal(third, tex, 'a disposed texture object can be re-adopted cleanly');
  tex.dispose();
  assert.equal(imageSourceDedupeStats().entries, 0);
});

test('(ii) double adoption counts once', () => {
  resetImageSourceDedupeForTests();
  const key = 'l15-duplicate-borrowers';
  const owner = claimSharedImageTexture(key, decodedTexture(1));
  const cloneA = sharedImageTextureFor(key);
  const cloneB = sharedImageTextureFor(key);
  assert.equal(sharedImageSourceUserCount(owner), 3);

  // A second dedupe pass over the same texture (re-parse) must not double-count it.
  adoptTextureImageSource(key, owner);
  assert.equal(sharedImageSourceUserCount(owner), 3, 're-adoption into the same entry is idempotent');

  owner.dispose();
  cloneA.dispose();
  cloneB.dispose();
  assert.equal(imageSourceDedupeStats().entries, 0, 'last borrower disposal drops the entry');
});

test('(iv) retired claim removed: stale clone cannot join a replacement entry or pin it', () => {
  resetImageSourceDedupeForTests();
  const key = 'l15-retired-claim';
  const owner = claimSharedImageTexture(key, decodedTexture(1));
  const staleClone = adoptSharedImageSourceClone(owner.clone());
  assert.equal(sharedImageSourceUserCount(owner), 2, 'clone legitimately adopted under its own generation');

  owner.dispose();
  staleClone.dispose();
  assert.equal(imageSourceDedupeStats().entries, 0, 'fully disposed generation leaves no entry');

  const fresh = claimSharedImageTexture(key, decodedTexture(2));
  // Before: key-only adoption counted the stale clone (sharing the OLD source) as a user of
  // the replacement entry, pinning it after the real last borrower disposed.
  const result = adoptSharedImageSourceClone(staleClone);
  assert.equal(result, staleClone, 'stale clone is handed back unadopted');
  assert.equal(sharedImageSourceUserCount(fresh), 1, 'replacement entry counts only its own borrower');
  assert.equal(sharedImageSourceEntry(staleClone), null, 'stale clone resolves to no live entry');

  fresh.dispose();
  assert.equal(imageSourceDedupeStats().entries, 0, 'replacement drops at its real last borrower');
});
