// Exact first-playable submission boundary.
//
// Startup used to admit a handful of authored roots and then discover the real draw set with an
// off-screen render.  That made the loading time proportional to whatever happened to be attached
// to the scene rather than to the first picture.  This module turns the already-instantiated
// production graph into an immutable manifest: only flat drawable leaves that can contribute to the
// first picture are compiled and uploaded.  It deliberately keeps Object3D ownership outside the
// manifest; the plan freezes metadata and references, never the live scene graph.

export const OPENING_SUBMISSION_PLAN_SCHEMA = 'spaceface.openingSubmissionPlan.v1';
export const FIRST_PLAYABLE_PIPELINE_SET_SCHEMA = 'spaceface.firstPlayablePipelineSet.v1';

const DRAWABLE_TYPES = Object.freeze([
  'isMesh',
  'isSkinnedMesh',
  'isPoints',
  'isLine',
  'isSprite',
]);

// Procedural producers do not have a GLB byte stream whose digest can be copied from a manifest.
// They do, however, have a deterministic construction manifest (seed, recipe, tier, and the
// material/geometry grammar that was actually instantiated).  Keep the digest implementation here
// synchronous: the opening plan is captured at a frame boundary and cannot wait on an async Web
// Crypto continuation without reopening the broad loading latch.  This is the same SHA-256 shape
// used by render-package manifests, and is only marked verified for manifests supplied by a real
// producer through stampOpeningSubmissionPackage().
const SHA256_K = Object.freeze([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function stableManifestString(value, seen = new Set()) {
  if (value == null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'function') return 'null';
  if (seen.has(value)) return '"[cycle]"';
  seen.add(value);
  let result;
  if (Array.isArray(value)) {
    result = `[${value.map((item) => stableManifestString(item, seen)).join(',')}]`;
  } else {
    result = `{${Object.keys(value).sort().map((key) => (
      `${JSON.stringify(key)}:${stableManifestString(value[key], seen)}`
    )).join(',')}}`;
  }
  seen.delete(value);
  return result;
}

function cloneManifest(value, seen = new Map()) {
  if (value == null || typeof value !== 'object') {
    return typeof value === 'function' ? null : value;
  }
  if (seen.has(value)) return '[cycle]';
  seen.set(value, true);
  const copy = Array.isArray(value) ? [] : {};
  if (Array.isArray(value)) {
    for (const item of value) copy.push(cloneManifest(item, seen));
  } else {
    for (const [key, item] of Object.entries(value)) copy[key] = cloneManifest(item, seen);
  }
  seen.delete(value);
  return copy;
}

function utf8Bytes(value) {
  const text = String(value);
  const bytes = [];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(++i);
      const scalar = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
      bytes.push(
        0xf0 | (scalar >> 18),
        0x80 | ((scalar >> 12) & 0x3f),
        0x80 | ((scalar >> 6) & 0x3f),
        0x80 | (scalar & 0x3f),
      );
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return new Uint8Array(bytes);
}

function rotr(value, bits) {
  return (value >>> bits) | (value << (32 - bits));
}

/** Synchronous SHA-256 for small producer manifests (never called on asset bytes). */
export function contentHashForProducerManifest(manifest) {
  const input = utf8Bytes(stableManifestString(manifest));
  const paddedLength = Math.ceil((input.length + 9) / 64) * 64;
  const bytes = new Uint8Array(paddedLength);
  bytes.set(input);
  bytes[input.length] = 0x80;
  const view = new DataView(bytes.buffer);
  const bitLength = input.length * 8;
  view.setUint32(paddedLength - 4, bitLength >>> 0, false);
  const words = new Uint32Array(64);
  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i++) words[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const w15 = words[i - 15];
      const w2 = words[i - 2];
      const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
      const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
      words[i] = (words[i - 16] + s0 + words[i - 7] + s1) >>> 0;
    }
    let a = h0; let b = h1; let c = h2; let d = h3;
    let e = h4; let f = h5; let g = h6; let h = h7;
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const choose = (e & f) ^ (~e & g);
      const t1 = (h + s1 + choose + SHA256_K[i] + words[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + majority) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, '0')).join('');
}

/**
 * Publish a producer-owned package boundary for generated roots. Authored render-package roots
 * already publish a verified byte hash and are left untouched; generated roots use this exact
 * recipe manifest rather than an object count or renderer.info count.
 */
export function stampOpeningSubmissionPackage(root, manifest, options = {}) {
  if (!root || !root.userData || !manifest || typeof manifest !== 'object') return null;
  const existing = root.userData.openingSubmissionPackage;
  // A producer owns this boundary.  Callers that merely observe a live graph must never be able
  // to replace the recipe (or silently replace one producer with another) after construction.
  // Lifecycle-owned producers may explicitly republish after a real recipe change.
  if (existing && options.replace !== true) return existing;
  if (existing && options.replace === true && options.producer
    && existing.producer && String(existing.producer) !== String(options.producer)) {
    return existing;
  }
  const manifestCopy = cloneManifest(manifest);
  const contentHash = contentHashForProducerManifest(manifestCopy);
  const packageInfo = {
    schema: 'spaceface.openingSubmissionPackage.v1',
    assetId: String(options.assetId || root.userData.assetId || root.name || 'producer-root'),
    contentHash,
    contentHashVerified: true,
    producer: String(options.producer || manifest.producer || 'generated-render-producer'),
    manifest: freeze(manifestCopy),
  };
  root.userData.openingSubmissionPackage = freeze(packageInfo);
  return root.userData.openingSubmissionPackage;
}

function freeze(value, seen = new Set(), skip = null) {
  if (!value || typeof value !== 'object' || seen.has(value) || (skip && skip.has(value))) return value;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) freeze(item, seen, skip);
  } else {
    for (const item of Object.values(value)) freeze(item, seen, skip);
  }
  seen.delete(value);
  try { Object.freeze(value); } catch (_) {}
  return value;
}

function stableId(value, fallback = '') {
  if (value == null) return fallback;
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  const userData = value.userData || {};
  if (userData.openingSubmissionId != null) return String(userData.openingSubmissionId);
  if (userData.entityId != null) return `entity:${userData.entityId}`;
  if (userData.sfEntityId != null) return `entity:${userData.sfEntityId}`;
  if (value.uuid) return `uuid:${value.uuid}`;
  if (value.id != null) return `id:${value.id}`;
  if (value.name) return `name:${value.name}`;
  return fallback;
}

function arrayFrom(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value[Symbol.iterator] === 'function') return [...value];
  return value == null ? [] : [value];
}

function isDrawable(object) {
  return !!(object && DRAWABLE_TYPES.some((key) => object[key] === true));
}

// The package pool switches a mesh between direct drawing and an instance
// proxy without grafting a new child. Index that attachment once, then read
// its active draw role on each selection without invalidating its siblings.
function inventoryLeaf(node) {
  return isDrawable(node) || node.isInstancedMesh === true || node.userData?.spacefaceInstanceProxy === true;
}

function directDraw(node) {
  return node.isMesh !== false || node.isInstancedMesh === true;
}

// Program-subject hashes are reused only while every field the producer
// manifest reads (scalars, defines, shader signature, declared keys, and
// per-texture source/retained identity) still compares equal; any change
// re-derives the manifest and re-hashes.
//
// Leaf enumerations reuse the same exact-validation pattern, per attached
// root: one walk records every encountered node's parent, visibility,
// drawable flag and children identities plus the drawable leaves in
// traversal order. A later call revalidates those recorded fields directly
// against the live graph — no manifest hash, no predicate or frustum work —
// and only a mismatch (an attach, detach, reparent, reorder, visibility or
// drawable change anywhere in the recorded subtree) pays a fresh walk. Each
// view then applies its own camera/layer/instance predicate to the shared
// leaf list, so submission and admission keep their separate pass
// requirements over one enumeration per unchanged root.
let openingSubjectEpoch = 1;
const openingSubjectMemo = new WeakMap();
const openingLeafCache = new WeakMap();
let openingLeafEpoch = 1;
const openingRepeatWork = {
  leafWalks: 0,
  subjectHashes: 0,
  subjectCacheHits: 0,
};

/** Counts for the opening-plan walk and program-subject hash. Test seam, not a sim input. */
export function readOpeningSubmissionRepeatWork() {
  return { ...openingRepeatWork };
}

/** Drop the subject-key memo and every cached leaf enumeration so the next calls re-hash and re-walk. */
export function resetOpeningSubmissionRepeatWork() {
  openingRepeatWork.leafWalks = 0;
  openingRepeatWork.subjectHashes = 0;
  openingRepeatWork.subjectCacheHits = 0;
  openingSubjectEpoch += 1;
  openingLeafEpoch += 1;
}

function hasDrawableInstance(object) {
  if (!object) return false;
  // Pooled VFX often keep an Object3D and a full-capacity buffer alive while their draw range is
  // empty. Such a pool is not instantiated in the first picture and must not become a startup
  // texture/program blocker merely because its owner root is attached to the scene.
  if (object.isInstancedMesh || object.isPoints || object.isLine || object.isSprite) {
    const count = Number(object.count);
    if (Number.isFinite(count) && count <= 0) return false;
  }
  const drawRange = object.geometry && object.geometry.drawRange;
  if (drawRange && Number.isFinite(Number(drawRange.count)) && Number(drawRange.count) <= 0) return false;
  return true;
}

function makeFrustum(camera) {
  if (!camera) return null;
  // Avoid importing Three.js into this data-only boundary. A caller may provide the exact frustum
  // helper used by its renderer; otherwise all visible leaves are retained, which is fail-closed.
  if (camera.frustum && typeof camera.frustum.intersectsObject === 'function') return camera.frustum;
  if (!camera.projectionMatrix || !camera.matrixWorldInverse) return null;
  if (typeof camera.getOpeningSubmissionFrustum === 'function') {
    try { return camera.getOpeningSubmissionFrustum(); } catch (_) { return null; }
  }
  return null;
}

// Whether this drawable contributes to the first picture: not a resolving
// marker, on a camera layer, and not frustum-culled when a frustum decides.
function leafContribution(object, frustum, options = {}) {
  // Direct-authored admission mounts a temporary resolving marker while the real GLB is still
  // pending. That marker is not first-picture production identity — counting it as a blocking
  // opening leaf left soft-GPU plans incomplete (missing content hash) and skipped residency.
  if (object.userData && object.userData.authoredResolvingMarker === true) {
    return false;
  }
  // A real camera's layer mask is part of the first-picture route just like its frustum. Keep the
  // historical fail-closed behavior when either side has no layer contract, but do not admit a
  // drawable that the live camera cannot submit because its layer is masked out.
  const cameraLayers = options.camera && options.camera.layers;
  const objectLayers = object && object.layers;
  if (cameraLayers && typeof cameraLayers.test === 'function'
      && objectLayers && cameraLayers.test(objectLayers) === false) {
    return false;
  }
  if (options.includeOffscreen === true || object.frustumCulled === false || !frustum) {
    return true;
  }
  try {
    // Three's projectObject tests the outermost rigid group once, then
    // submits every visible mesh under it. A lamp can sit beyond the edge
    // of the portrait view while the hull still draws it. Shadow depth
    // continues to cull individual casters.
    if (!options.shadowPass && object.parent?.sfRigidGroup && frustum.intersectsSphere) {
      // Group coverage skips only frustum tests. A hidden material, or an
      // array with no visible group, still submits no colour draw.
      const material = object.material;
      if (Array.isArray(material) ? submittedMaterialEntries(object).next().done : material?.visible === false) return false;
      let group = object.parent;
      while (group.parent?.sfRigidGroup) group = group.parent;
      const { world, sphere } = group.sfRigidGroup;
      return frustum.intersectsSphere(world.copy(sphere).applyMatrix4(group.matrixWorld));
    }
    return frustum.intersectsObject(object);
  } catch (_) { return true; }
}

// Depth-first, self then children — the same order as Object3D.traverse. A hidden node
// contributes nothing and neither do its descendants, so the walk does not enter them.
// The enumeration records that boundary instead of silently dropping it: its
// parent/visibility are revalidated on every reuse, so an unhide or a move
// pays a fresh walk. Yields every 512 visited nodes so a ~21k-node live walk
// can pace under a slice clock. Children are iterated from the recorded copy,
// so the leaf list and its snapshot always describe the same graph state.
function* recordOpeningNodeSteps(node, snapshot, leaves, pace, inventory) {
  if (!node) return;
  if (!inventory && node.visible === false) {
    snapshot.push({
      node, parent: node.parent || null, visible: node.visible,
      drawable: isDrawable(node), children: null,
    });
    return;
  }
  pace.count += 1;
  if (pace.count % 512 === 0) yield;
  const drawable = inventory ? inventoryLeaf(node) : isDrawable(node);
  const children = Array.from(node.children || []);
  const row = {
    node, parent: node.parent || null, visible: node.visible, drawable, children,
  };
  if (inventory) {
    row.start = leaves.length;
    inventory.ranges.set(node, row);
    if (inventory.isEffect?.(node)) inventory.effects.push(node);
    if (node.addEventListener && inventory.watch) {
      node.addEventListener('childadded', inventory.changed);
      node.addEventListener('childremoved', inventory.changed);
    } else inventory.needsCheck = true;
  }
  snapshot.push(row);
  if (drawable) leaves.push(node);
  for (const child of children) {
    yield* recordOpeningNodeSteps(child, snapshot, leaves, pace, inventory);
  }
  if (inventory) row.end = leaves.length;
}

function* enumerateOpeningRootSteps(root) {
  const snapshot = [];
  const leaves = [];
  yield* recordOpeningNodeSteps(root, snapshot, leaves, { count: 0 });
  return { snapshot, leaves };
}

// Exact reuse check: every recorded field must still compare equal against
// the live node. Reads identities only — no traversal into unrecorded nodes,
// no predicates, no hash of any manifest.
function* openingLeafSnapshotValidSteps(snapshot, inventory = false) {
  let visited = 0;
  for (const record of snapshot) {
    if ((++visited % 512) === 0) yield;
    const node = record.node;
    if ((node.parent || null) !== record.parent) return false;
    if (!inventory && node.visible !== record.visible) return false;
    if ((inventory ? inventoryLeaf(node) : isDrawable(node)) !== record.drawable) return false;
    if (record.children !== null) {
      const live = node.children;
      const liveLength = live && typeof live.length === 'number' ? live.length : 0;
      if (liveLength !== record.children.length) return false;
      for (let i = 0; i < record.children.length; i += 1) {
        if (live[i] !== record.children[i]) return false;
      }
    }
  }
  return true;
}

function* openingRawLeavesSteps(root, force = false) {
  const cached = openingLeafCache.get(root);
  if (!force && cached && cached.epoch === openingLeafEpoch
      && (yield* openingLeafSnapshotValidSteps(cached.snapshot))) {
    return cached.leaves;
  }
  openingRepeatWork.leafWalks += 1;
  const fresh = yield* enumerateOpeningRootSteps(root);
  const entry = {
    epoch: openingLeafEpoch,
    snapshot: fresh.snapshot,
    leaves: Object.freeze(fresh.leaves),
  };
  openingLeafCache.set(root, entry);
  return entry.leaves;
}

// One opening owns the attachment index. Index each outer owner, including hidden
// layers, once. A nested effect is a range in its owner's draw list. A detached
// specimen is its own owner. Only a changed attachment rebuilds its index.
export function createOpeningResourceRoster({ scene, isEffect, captureLife, current = () => true }) {
  let entries = new WeakMap();
  let records = new WeakMap();
  let epoch = 0;
  let released = false;
  const watched = new Set();
  function unwatch(entry) {
    if (!entry?.watch) return;
    watched.delete(entry);
    for (const { node } of entry.snapshot) {
      node.removeEventListener?.('childadded', entry.changed);
      node.removeEventListener?.('childremoved', entry.changed);
    }
    entry.watch = false;
    entry.needsCheck = true;
  }
  function clearWatches() {
    for (const entry of watched) unwatch(entry);
  }
  function invalidate(root) {
    if (root) {
      unwatch(entries.get(ownerOf(root)));
      entries.delete(ownerOf(root));
      return;
    }
    ++epoch;
    clearWatches();
    entries = new WeakMap();
    records = new WeakMap();
  }
  function ownerOf(node) {
    while (node.parent && node.parent !== scene) node = node.parent;
    return node;
  }
  function attached(root, entry) {
    if (!entry?.current() || entries.get(ownerOf(root)) !== entry) return false;
    if (entry.checked === entry.revision && !entry.needsCheck) return true;
    // A graft during a yield must not reach the GPU under an older plan.
    // A depth pass can also borrow and restore the same children.
    const check = openingLeafSnapshotValidSteps(entry.snapshot, true);
    let step;
    do { step = check.next(); } while (!step.done);
    if (step.value) entry.checked = entry.revision;
    return step.value;
  }
  function* refreshSteps(extraRoots = [], includeScene = true) {
    const version = epoch;
    const owners = new Map();
    const roots = new Set(includeScene ? scene?.children : []);
    for (const root of extraRoots) if (root && root !== scene) roots.add(ownerOf(root));
    const effects = [];
    const drawables = [];
    // Three publishes grafts on their immediate parent. A temporary depth
    // stage may have restored exactly the old children, so verify a dirty
    // owner before replacing it. Unchanged owners never scan their nodes.
    if (includeScene) {
      for (const entry of watched) if (!roots.has(entry.root)) unwatch(entry);
    }
    let visited = 0;
    for (const root of roots) {
      if ((++visited % 64) === 0) yield;
      let entry = entries.get(root);
      if (entry && (entry.checked !== entry.revision || entry.needsCheck)) {
        // A cancelled iterator must never acknowledge an unfinished check.
        // A second graft while suspended still owes its own validation.
        const revision = entry.revision;
        const valid = yield* openingLeafSnapshotValidSteps(entry.snapshot, true);
        if (valid) entry.checked = revision;
        else if (entries.get(root) === entry) invalidate(root);
        entry = entries.get(root);
      }
      if (!entry || !entry.current()) {
        unwatch(entry);
        const life = captureLife?.(root);
        const parent = root.parent;
        const data = root.userData;
        const generation = data?.presentationOccupantGeneration;
        const fit = data?.loadoutFingerprint;
        const fitted = data?.playerFlightPackage;
        entry = {
          root, watch: !released && parent === scene, checked: 0, revision: 0,
          changed: () => { entry.revision++; },
          snapshot: [], leaves: [], effects: [], ranges: new WeakMap(), isEffect,
          current: () => root.parent === parent && root.userData === data
            && data?.presentationOccupantGeneration === generation && data?.loadoutFingerprint === fit
            && data?.playerFlightPackage === fitted && life?.current() !== false,
        };
        openingRepeatWork.leafWalks++;
        let published = false;
        if (entry.watch) watched.add(entry);
        try {
          yield* recordOpeningNodeSteps(root, entry.snapshot, entry.leaves, { count: 0 }, entry);
          if (!released && version === epoch && current()) {
            unwatch(entries.get(root));
            entries.set(root, entry);
            published = true;
          }
        } finally {
          if (!published) unwatch(entry);
        }
      }
      owners.set(root, entry);
      if (root.parent === scene) {
        for (const leaf of entry.leaves) if (directDraw(leaf)) drawables.push(leaf);
        for (const effect of entry.effects) effects.push(effect);
      }
    }
    function entryFor(root) { return owners.get(ownerOf(root)); }
    function changedRoots() {
      const changed = new Set();
      // Direct scene mounts are outside the individual subtree watches.
      // Removals of required owners are checked by the plan's own stamps.
      if (includeScene) {
        for (const root of scene?.children || []) {
          if (!owners.has(root) && (isDrawable(root) || root.children?.length || isEffect?.(root))) changed.add(root);
        }
      }
      for (const [root, entry] of owners) {
        if ((entry.checked !== entry.revision || entry.needsCheck || entries.get(root) !== entry)
            && !attached(root, entry) && (!entry.watch || root.parent === scene)) changed.add(root);
      }
      return changed;
    }
    function draws(root) {
      if (root === scene) return drawables;
      const entry = entryFor(root);
      const range = entry?.ranges.get(root);
      if (!range) return [];
      return range.start === 0 && range.end === entry.leaves.length
        ? entry.leaves : entry.leaves.slice(range.start, range.end);
    }
    function select(roots) {
      const selected = new Set();
      for (const root of roots) if (root) for (const leaf of draws(root)) if (directDraw(leaf)) selected.add(leaf);
      return [...selected];
    }
    function visible(root, camera, includeOffscreen = false, shadowCamera = null) {
      const frustum = includeOffscreen ? null : makeFrustum(camera);
      const shadow = makeFrustum(shadowCamera);
      return draws(root).filter(leaf => {
        if (!directDraw(leaf) || !hasDrawableInstance(leaf)) return false;
        for (let node = leaf; node; node = node.parent) if (node.visible === false) return false;
        return leafContribution(leaf, frustum, { camera, includeOffscreen })
          || (shadowCamera && leaf.castShadow === true && leafContribution(leaf, shadow, { camera: shadowCamera, shadowPass: true }));
      });
    }
    return {
      drawables, effects, select, visible, entryFor, refreshSteps, changedRoots,
      current: () => !released && version === epoch && current(),
      attached,
      record(leaf) {
        let record = records.get(leaf);
        if (!record || !openingBindingMatches(leaf, record)) {
          record = buildOpeningLeafRecord(leaf);
          records.set(leaf, record);
        }
        return record;
      },
    };
  }
  return {
    current: () => !released && current(), refreshSteps, invalidate,
    release() { released = true; invalidate(); },
  };
}

// Per-view pass predicate over the shared enumeration: instance presence and
// camera contribution are read live, so a pool growing 0->N or a camera
// change filters correctly without re-enumerating the graph.
function* filterOpeningLeavesSteps(leaves, options) {
  const frustum = options.includeOffscreen === true
    ? null : makeFrustum(options.camera || null);
  const out = [];
  let visited = 0;
  for (const leaf of leaves) {
    if ((++visited % 512) === 0) yield;
    if (hasDrawableInstance(leaf) && leafContribution(leaf, frustum, options)) {
      out.push(leaf);
    }
  }
  return out;
}

/** Return the flat production draw leaves in stable traversal order. */
export function collectOpeningSubmissionLeaves(root, options = {}) {
  const iterator = collectOpeningSubmissionLeavesSteps(root, options);
  let step = iterator.next();
  while (!step.done) step = iterator.next();
  return step.value;
}

// Stepped twin: same leaf set and order; sync callers keep the drained result above.
// An unchanged root reuses its one enumeration after exact revalidation;
// `live` forces a fresh walk for receipt callers that must re-read the graph.
export function* collectOpeningSubmissionLeavesSteps(root, options = {}) {
  if (!root) return Object.freeze([]);
  if (typeof root.traverse !== 'function') {
    return Object.freeze(isDrawable(root) ? [root] : []);
  }
  const leaves = yield* openingRawLeavesSteps(root, options.live === true);
  return Object.freeze(yield* filterOpeningLeavesSteps(leaves, options));
}

// Stop at the first contributing leaf, including on cold, uncached scenes.
export function openingSubmissionLeafExists(root, options = {}, predicate = null) {
  if (!root || root.visible === false) return false;
  const frustum = options.includeOffscreen === true ? null : makeFrustum(options.camera || null);
  const stack = [root];
  while (stack.length > 0) {
    const object = stack.pop();
    if (!object || object.visible === false) continue;
    if (isDrawable(object) && hasDrawableInstance(object)
        && leafContribution(object, frustum, options)) {
      if (!predicate || predicate(object)) return true;
    }
    const children = object.children;
    if (children) {
      for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
    }
  }
  return false;
}

function materialList(object) {
  return Array.isArray(object && object.material)
    ? object.material.filter(Boolean)
    : object && object.material ? [object.material] : [];
}

// Three submits array materials only through geometry groups, and skips hidden materials.
// Retain the actual array index in binding labels rather than compacting sparse material lists.
function* submittedMaterialEntries(object) {
  const materials = object && object.material;
  if (Array.isArray(materials)) {
    const groups = object.geometry && object.geometry.groups;
    const indices = Array.isArray(groups)
      ? new Set(groups.map((group) => group.materialIndex))
      : materials.keys();
    for (const index of indices) {
      const material = materials[index];
      if (material && material.visible !== false) yield [index, material];
    }
  } else if (materials && materials.visible !== false) {
    yield [0, materials];
  }
}

// Texture refs of one material in stable-manifest order: own fields, then uniforms.
// Duplicates are preserved, matching the submitted material order.
function materialTextureRefsInOrder(material, out) {
  if (!material || typeof material !== 'object') return;
  for (const value of Object.values(material)) {
    if (value && value.isTexture === true) out.push(value);
  }
  for (const uniform of Object.values(material.uniforms || {})) {
    const value = uniform && uniform.value;
    if (value && value.isTexture === true) out.push(value);
  }
}

function textureDescriptor(texture, index) {
  const image = texture && (texture.image || texture.source && texture.source.data) || null;
  return {
    id: stableId(texture, `texture:${index}`),
    name: String(texture && (texture.name || image && image.name) || ''),
    width: Number(image && image.width) || 0,
    height: Number(image && image.height) || 0,
  };
}

const programObjectIds = new WeakMap();
let nextProgramObjectId = 1;

function rendererProgramKeys(renderer) {
  const programs = renderer && renderer.info && renderer.info.programs;
  if (!Array.isArray(programs)) return [];
  const keys = new Set();
  for (const program of programs) {
    if (program && program.cacheKeys instanceof Set) {
      for (const key of program.cacheKeys) if (key != null && String(key)) keys.add(String(key));
    } else {
      const key = programCacheKey(program);
      if (key) keys.add(key);
    }
  }
  return [...keys];
}

function rendererProgramResourceKeys(renderer) {
  const programs = renderer && renderer.info && renderer.info.programs;
  if (!Array.isArray(programs)) return [];
  return [...new Set(programs.map(programCacheKey).filter(Boolean))];
}

function programCacheKey(program) {
  if (!program || typeof program !== 'object') return '';
  if (program.cacheKey) return String(program.cacheKey);
  if (program.id != null) return `id:${program.id}`;
  let identity = programObjectIds.get(program);
  if (!identity) {
    identity = `object:${nextProgramObjectId++}`;
    programObjectIds.set(program, identity);
  }
  return identity;
}

function materialProgramBinding(renderer, material, label) {
  if (!renderer || !renderer.properties || typeof renderer.properties.get !== 'function') {
    return { keys: [], failure: `${label}:renderer-properties-unavailable` };
  }
  let properties = null;
  try {
    properties = renderer.properties.get(material);
  } catch (_) {
    return { keys: [], failure: `${label}:renderer-properties-unreadable` };
  }
  const keys = new Set();
  const programs = properties && properties.programs;
  if (programs && typeof programs.keys === 'function') {
    for (const key of programs.keys()) if (key != null && String(key)) keys.add(String(key));
  }
  const currentKey = programCacheKey(properties && properties.currentProgram);
  if (currentKey) keys.add(currentKey);
  return keys.size > 0
    ? { keys: [...keys].sort(), failure: null }
    : { keys: [], failure: `${label}:unprepared-material` };
}

function receiptProgramMaterials(plan, options = {}) {
  const entries = [];
  const seen = new Set();
  const add = (material, label) => {
    if (!material || seen.has(material)) return;
    seen.add(material);
    entries.push({ material, label });
  };
  for (const [index, subject] of (plan && plan.compileSubjects || []).entries()) {
    for (const [materialIndex, material] of submittedMaterialEntries(subject)) {
      add(material, `plan:${index}:material:${materialIndex}`);
    }
  }
  for (const [index, material] of (options.programMaterials || []).entries()) {
    add(material, `post:${index}`);
  }
  return entries;
}

function* requiredProgramBindingsSteps(renderer, plan, options = {}) {
  const keys = new Set();
  const failures = [];
  let visited = 0;
  for (const { material, label } of receiptProgramMaterials(plan, options)) {
    if ((++visited % 32) === 0) yield;
    const binding = materialProgramBinding(renderer, material, label);
    for (const key of binding.keys) keys.add(key);
    if (binding.failure) failures.push(binding.failure);
  }
  for (const key of options.shadowProgramKeys || []) if (key != null && String(key)) keys.add(String(key));
  for (const failure of options.shadowProgramBindingFailures || []) {
    if (failure != null && String(failure)) failures.push(String(failure));
  }
  return { keys: [...keys].sort(), failures: failures.sort() };
}

function textureSourceIdentity(texture) {
  if (!texture) return null;
  const source = texture.source && texture.source.data;
  const image = texture.image || source || null;
  return String(
    texture.userData && texture.userData.spacefaceSourceKey
      || texture.source && texture.source.uuid
      || image && (image.currentSrc || image.src || image.name || image.uuid)
      || texture.name
      || texture.uuid
      || '',
  ) || null;
}

// The validated snapshot already owns every manifest field. Project the two
// identities from it without enumerating or executing the material again.
function materialProgramSubjectManifest(snap, retained) {
  const textures = {};
  for (const { field, own, retained: tuple, sourceId } of snap.textureFields) {
    if (own) textures[field] = retained ? tuple : sourceId;
  }
  return {
    type: snap.type,
    customProgramCacheKey: snap.customKey,
    defines: snap.definesRef,
    transparent: snap.transparent,
    depthWrite: snap.depthWrite,
    depthTest: snap.depthTest,
    side: snap.side,
    blending: snap.blending,
    vertexColors: snap.vertexColors,
    fog: snap.fog,
    lights: snap.lights,
    toneMapped: snap.toneMapped,
    declaredProgramKey: snap.declaredKey,
    shader: `${snap.vertexSig}|${snap.fragmentSig}`,
    textures,
  };
}

function shaderSourceSignature(source) {
  if (typeof source !== 'string' || !source) return '';
  const last = source.length - 1;
  return `${source.length}:${source.charCodeAt(0)}:${source.charCodeAt(last >> 1)}:${source.charCodeAt(last)}`;
}

/**
 * Stable producer-side admission key. This is deliberately named a subject key: Three's final
 * driver cache key is only knowable after compile, while this key is the exact material subject
 * identity used to select the leaf for that one compile. Receipts separately record the actual
 * renderer.info cache keys after admission.
 *
 * Do not return `customProgramCacheKey()` alone. Authored families share that string across
 * distinct maps/defines, which collapsed forty first-picture leaves into three admitted
 * programs while bloomScene still linked seventeen driver variants.
 */
function safeCustomProgramCacheKey(material) {
  if (!material || typeof material.customProgramCacheKey !== 'function') return '';
  try { return String(material.customProgramCacheKey() || ''); } catch (_) { return ''; }
}

// The manifest carries the custom and declared keys separately. Adding an
// explicit declaration changes its identity even when it equals the custom key.
function manifestDeclaredProgramKey(material) {
  return String(
    (material && material.programCacheKey)
    || (material && material.userData && (
      material.userData.openingProgramSubjectKey || material.userData.programKey
    ))
    || '',
  );
}

function retainedTextureTuple(field, texture) {
  return [
    texture.channel ?? 0, texture.mapping, texture.format, texture.type, texture.internalFormat,
    texture.colorSpace, !!texture.isVideoTexture, !!texture.isCubeTexture,
    !!texture.isRenderTargetTexture, field === 'envMap' ? texture.image?.height : null,
  ];
}

// Snapshot of exactly the fields materialProgramSubjectManifest consumes, in the
// normalized form the manifest uses. Validation compares these tracked values
// directly — no manifest object, stable string, or hash is rebuilt on a hit.
function subjectSnapshot(material, customKey) {
  const defines = material.defines || null;
  let definesEntries = null;
  let definesUncacheable = false;
  if (defines && typeof defines === 'object') {
    definesEntries = [];
    for (const key of Object.keys(defines)) {
      const value = defines[key];
      if (value !== null && (typeof value === 'object' || typeof value === 'function')) {
        definesUncacheable = true;
      }
      definesEntries.push([key, value]);
    }
  }
  const textureFields = [];
  for (const field in material) {
    const value = material[field];
    if (!value || value.isTexture !== true) continue;
    textureFields.push({
      field, own: Object.hasOwn(material, field),
      texture: value,
      sourceId: textureSourceIdentity(value),
      retained: retainedTextureTuple(field, value),
    });
  }
  return {
    epoch: openingSubjectEpoch,
    type: String(material.type || 'Material'),
    customKey,
    definesRef: defines,
    definesEntries,
    definesUncacheable,
    transparent: material.transparent === true,
    depthWrite: material.depthWrite !== false,
    depthTest: material.depthTest !== false,
    side: material.side,
    blending: material.blending,
    vertexColors: material.vertexColors === true,
    fog: material.fog !== false,
    lights: material.lights === true,
    toneMapped: material.toneMapped !== false,
    declaredKey: manifestDeclaredProgramKey(material),
    vertexSig: shaderSourceSignature(material.vertexShader),
    fragmentSig: shaderSourceSignature(material.fragmentShader),
    textureFields,
    keys: {},
  };
}

function subjectSnapshotValid(material, snap, customKey) {
  if (snap.epoch !== openingSubjectEpoch || snap.definesUncacheable) return false;
  if (String(material.type || 'Material') !== snap.type) return false;
  if (customKey !== snap.customKey) return false;
  if ((material.defines || null) !== snap.definesRef) return false;
  if (snap.definesEntries) {
    const defines = material.defines;
    let index = 0;
    for (const key of Object.keys(defines)) {
      if (index >= snap.definesEntries.length
          || snap.definesEntries[index][0] !== key
          || snap.definesEntries[index][1] !== defines[key]) return false;
      index += 1;
    }
    if (index !== snap.definesEntries.length) return false;
  }
  if ((material.transparent === true) !== snap.transparent) return false;
  if ((material.depthWrite !== false) !== snap.depthWrite) return false;
  if ((material.depthTest !== false) !== snap.depthTest) return false;
  if (material.side !== snap.side || material.blending !== snap.blending) return false;
  if ((material.vertexColors === true) !== snap.vertexColors) return false;
  if ((material.fog !== false) !== snap.fog) return false;
  if ((material.lights === true) !== snap.lights) return false;
  if ((material.toneMapped !== false) !== snap.toneMapped) return false;
  if (manifestDeclaredProgramKey(material) !== snap.declaredKey) return false;
  if (shaderSourceSignature(material.vertexShader) !== snap.vertexSig) return false;
  if (shaderSourceSignature(material.fragmentShader) !== snap.fragmentSig) return false;
  let index = 0;
  for (const field in material) {
    const value = material[field];
    if (!value || value.isTexture !== true) continue;
    const recorded = snap.textureFields[index];
    index += 1;
    if (!recorded || recorded.field !== field || recorded.texture !== value) return false;
    if (recorded.own !== Object.hasOwn(material, field) || textureSourceIdentity(value) !== recorded.sourceId) return false;
    const retained = recorded.retained;
    if ((value.channel ?? 0) !== retained[0] || value.mapping !== retained[1]
        || value.format !== retained[2] || value.type !== retained[3]
        || value.internalFormat !== retained[4] || value.colorSpace !== retained[5]
        || !!value.isVideoTexture !== retained[6] || !!value.isCubeTexture !== retained[7]
        || !!value.isRenderTargetTexture !== retained[8]
        || (field === 'envMap' ? value.image?.height : null) !== retained[9]) return false;
  }
  return index === snap.textureFields.length;
}

export function openingProgramSubjectKey(material, purpose = null, customKey = safeCustomProgramCacheKey(material)) {
  if (!material) return null;
  const retained = purpose === 'retained';
  const slot = retained ? 'retained' : 'std';
  let snap = openingSubjectMemo.get(material);
  if (snap && subjectSnapshotValid(material, snap, customKey)) {
    const hit = snap.keys[slot];
    if (hit) {
      openingRepeatWork.subjectCacheHits += 1;
      return hit;
    }
    // Snapshot is current but this purpose was never hashed: the fields above are
    // shared, so only the purpose-specific manifest leg remains to compute.
  } else {
    snap = subjectSnapshot(material, customKey);
    openingSubjectMemo.set(material, snap);
  }
  openingRepeatWork.subjectHashes += 1;
  const manifest = materialProgramSubjectManifest(snap, retained);
  const key = `producer-program:${contentHashForProducerManifest(manifest)}`;
  snap.keys[slot] = key;
  return key;
}

function geometryByteLength(geometry) {
  const attributes = geometry && geometry.attributes || {};
  let bytes = 0;
  for (const attribute of Object.values(attributes)) {
    const array = attribute && (attribute.array || attribute.data && attribute.data.array);
    if (array && Number.isFinite(array.byteLength)) bytes += array.byteLength;
  }
  const indexArray = geometry && geometry.index
    && (geometry.index.array || geometry.index.data && geometry.index.data.array);
  if (indexArray && Number.isFinite(indexArray.byteLength)) bytes += indexArray.byteLength;
  return bytes;
}

// The plan-loop declared-key read, in plan order.
function planDeclaredProgramKey(material, customKey) {
  return String(
    (material && material.programCacheKey)
    || (material && material.userData && (
      material.userData.programCacheKey
      || material.userData.programKey
      || material.userData.openingProgramSubjectKey
    ))
    || customKey
    || '',
  ) || null;
}

// One leaf's admitted record: geometry identity/descriptor inputs, per-material
// texture refs/ids and program keys, and the shadow-pass extras. Built once per
// leaf and shared across the census, plan and receipt while the binding matches.
function buildOpeningLeafRecord(leaf) {
  const geometry = leaf.geometry || null;
  const materials = [];
  const materialTextureRefs = [];
  const materialTextureIds = [];
  for (const material of materialList(leaf)) {
    const refs = [];
    materialTextureRefsInOrder(material, refs);
    const ids = refs.map((texture) => stableId(texture, 'texture:unknown'));
    let customProgramKey = null;
    if (typeof material.customProgramCacheKey === 'function') {
      try { customProgramKey = String(material.customProgramCacheKey() || '') || null; } catch (_) {}
    }
    materials.push({
      material,
      version: material.version,
      stableIdNoFallback: stableId(material, ''),
      refs,
      ids,
      customProgramKey,
      declaredProgramKey: planDeclaredProgramKey(material, customProgramKey),
    });
    materialTextureRefs.push(...refs);
    materialTextureIds.push(...ids);
  }
  return {
    parent: leaf.parent,
    castShadow: leaf.castShadow === true,
    depth: leaf.customDepthMaterial,
    distance: leaf.customDistanceMaterial,
    geometry,
    geometryName: geometry ? String(geometry.name || '') : '',
    geometryBytes: geometry ? geometryByteLength(geometry) : 0,
    geometryId: geometry ? stableId(geometry, 'geometry:unknown') : null,
    materials,
    materialTextureRefs,
    materialTextureIds,
    shadow: null,
  };
}

// Materials can be replaced without changing a program key, and texture slots
// can be edited without a needsUpdate. Compare the actual bindings, including
// the two shadow passes, before sharing a previously captured resource record.
// A record is only reused at the same material version. Plan staleness ignores
// the version: a needsUpdate that changes the program is caught by the receipt's
// program-binding check and compiles behind the held frame instead.
function openingBindingMatches(leaf, record, sameVersion = true) {
  if (leaf.parent !== record.parent || leaf.geometry !== record.geometry
      || (leaf.castShadow === true) !== record.castShadow
      || leaf.customDepthMaterial !== record.depth || leaf.customDistanceMaterial !== record.distance) return false;
  const materials = materialList(leaf);
  if (materials.length !== record.materials.length) return false;
  for (let i = 0; i < materials.length; i++) {
    const entry = record.materials[i];
    if (materials[i] !== entry.material || (sameVersion && materials[i].version !== entry.version)
        || !texturesMatch(materials[i], entry.refs)) return false;
  }
  return !record.shadow || texturesMatch(record.depth, record.shadow.textureRefs, record.distance);
}

function texturesMatch(material, refs, distance) {
  let index = 0;
  for (const value of [material, distance]) {
    if (!value) continue;
    for (const name in value) {
      const texture = value[name];
      if (texture?.isTexture && texture !== refs[index++]) return false;
    }
    for (const name in value.uniforms) {
      const texture = value.uniforms[name]?.value;
      if (texture?.isTexture && texture !== refs[index++]) return false;
    }
  }
  return index === refs.length;
}

function buildOpeningLeafShadowRecord(record, leaf) {
  const textureRefs = [];
  materialTextureRefsInOrder(leaf.customDepthMaterial, textureRefs);
  materialTextureRefsInOrder(leaf.customDistanceMaterial, textureRefs);
  const materialIds = record.materials.map(
    (entry) => stableId(entry.material, 'material:unknown'),
  );
  for (const material of [leaf.customDepthMaterial, leaf.customDistanceMaterial]) {
    if (material) materialIds.push(stableId(material, 'material:unknown'));
  }
  return {
    castShadow: leaf.castShadow === true,
    depthMaterial: leaf.customDepthMaterial || null,
    distanceMaterial: leaf.customDistanceMaterial || null,
    depthId: leaf.customDepthMaterial ? stableId(leaf.customDepthMaterial, 'material:unknown') : null,
    distanceId: leaf.customDistanceMaterial
      ? stableId(leaf.customDistanceMaterial, 'material:unknown') : null,
    textureRefs,
    textureIds: textureRefs.map((texture) => stableId(texture, 'texture:unknown')),
    materialIds,
  };
}

// Standalone callers without an opening roster always sample live resources.
function openingLeafRecordFor(leaf) {
  if (!leaf || typeof leaf !== 'object') return null;
  return buildOpeningLeafRecord(leaf);
}

// Non-casters never pay for a shadow record.
function openingLeafShadowFor(record, leaf) {
  if (!record.shadow) record.shadow = buildOpeningLeafShadowRecord(record, leaf);
  return record.shadow;
}

function collectResourceIdentitySets(leaves, route, explicitTextures = [], recordFor = openingLeafRecordFor) {
  const geometryBufferIds = new Set();
  const blockingTextureIds = new Set();
  const shadowResourceIds = new Set();
  for (const texture of explicitTextures || []) {
    if (texture && texture.isTexture === true) {
      blockingTextureIds.add(stableId(texture, 'texture:unknown'));
    }
  }
  for (const leaf of leaves || []) {
    if (!leaf) continue;
    const record = recordFor(leaf);
    if (!record) continue;
    if (record.geometryId) geometryBufferIds.add(record.geometryId);
    for (const id of record.materialTextureIds) blockingTextureIds.add(id);
    if (route && route.shadow === true && leaf.castShadow === true) {
      const shadow = openingLeafShadowFor(record, leaf);
      for (const id of shadow.textureIds) blockingTextureIds.add(id);
      for (const id of shadow.materialIds) shadowResourceIds.add(`shadow-material:${id}`);
      if (record.geometryId) shadowResourceIds.add(`shadow-geometry:${record.geometryId}`);
      shadowResourceIds.add(`shadow-target:${String(route.target || 'shadow-map')}`);
    }
  }
  return {
    geometryBufferIds: [...geometryBufferIds].sort(),
    blockingTextureIds: [...blockingTextureIds].sort(),
    shadowResourceIds: [...shadowResourceIds].sort(),
  };
}

// Freeze identifiers while the caller already owns the census/draw. Retaining a geometry or
// material reference and deriving its identities in a later task samples a different frame.
export function captureOpeningResourceIdentitySets(leaves, route = {}, explicitTextures = []) {
  const identities = collectResourceIdentitySets(leaves, route, explicitTextures);
  for (const values of Object.values(identities)) Object.freeze(values);
  return Object.freeze(identities);
}

/**
 * Read the exact first-picture producer census from one live root. Geometry and texture identities
 * come from the actual leaves, never renderer memory totals. Program entries are producer subject
 * keys used to select the leaf; the receipt records the final driver cache keys after compile.
 */
export function createOpeningProducerCensus(root, options = {}) {
  // `options.leaves` lets a caller that already enumerated this root feed the same
  // leaves in instead of paying a second walk.
  const leaves = Array.isArray(options.leaves)
    ? options.leaves
    : collectOpeningSubmissionLeaves(root, {
      camera: options.camera,
      includeOffscreen: options.includeOffscreen === true,
    });
  return producerCensusForLeaves(root, productionBoundary(root), leaves, options);
}

function producerCensusForLeaves(root, boundary, leaves, options, records = null) {
  const leafRecords = records || leaves.map((leaf) => openingLeafRecordFor(leaf));
  const programs = [];
  const seenPrograms = new Set();
  for (const record of leafRecords) {
    if (!record) continue;
    for (const entry of record.materials) {
      const key = entry.subjectKey ??= openingProgramSubjectKey(entry.material);
      if (!key || seenPrograms.has(key)) continue;
      seenPrograms.add(key);
      programs.push({
        key,
        contentHash: boundary.contentHash,
        packageIdentity: boundary.packageIdentity,
        source: 'producer-material-subject',
      });
    }
  }
  const route = options.route || {};
  const geometryBufferIds = new Set();
  const blockingTextureIds = new Set();
  const shadowResourceIds = new Set();
  for (const texture of options.textures || []) {
    if (texture && texture.isTexture === true) {
      blockingTextureIds.add(stableId(texture, 'texture:unknown'));
    }
  }
  leafRecords.forEach((record, leafIndex) => {
    if (!record) return;
    if (record.geometryId) geometryBufferIds.add(record.geometryId);
    for (const id of record.materialTextureIds) blockingTextureIds.add(id);
    const leaf = leaves[leafIndex];
    if (route.shadow === true && leaf && leaf.castShadow === true) {
      const shadow = openingLeafShadowFor(record, leaf);
      for (const id of shadow.textureIds) blockingTextureIds.add(id);
      for (const id of shadow.materialIds) shadowResourceIds.add(`shadow-material:${id}`);
      if (record.geometryId) shadowResourceIds.add(`shadow-geometry:${record.geometryId}`);
      shadowResourceIds.add(`shadow-target:${String(route.target || 'shadow-map')}`);
    }
  });
  const resourceIdentitySets = {
    geometryBufferIds: [...geometryBufferIds].sort(),
    blockingTextureIds: [...blockingTextureIds].sort(),
    shadowResourceIds: [...shadowResourceIds].sort(),
  };
  return Object.freeze({
    rootId: stableId(root, 'root:unknown'),
    packageIdentity: boundary.packageIdentity,
    contentHash: boundary.contentHash,
    contentHashVerified: boundary.contentHashVerified === true,
    drawLeafIds: Object.freeze(leaves.map((leaf, index) => stableId(leaf, `leaf:${index}`))),
    programKeys: Object.freeze(programs.sort((left, right) => left.key.localeCompare(right.key))),
    geometryBufferIds: Object.freeze([...resourceIdentitySets.geometryBufferIds]),
    blockingTextureIds: Object.freeze([...resourceIdentitySets.blockingTextureIds]),
    shadowResourceIds: Object.freeze([...resourceIdentitySets.shadowResourceIds]),
  });
}

export function combineOpeningProducerCensuses(censuses = []) {
  const contentHashes = new Map();
  let missingHash = false;
  const programs = new Map();
  const geometryBufferIds = new Set();
  const blockingTextureIds = new Set();
  const shadowResourceIds = new Set();
  const drawLeafIds = new Set();
  for (const census of censuses || []) {
    if (!census) continue;
    if (!census.contentHash && census.drawLeafIds?.length) missingHash = true;
    if (census.contentHash) {
      contentHashes.set(String(census.contentHash), {
        contentHash: String(census.contentHash),
        verified: census.contentHashVerified === true,
      });
    }
    for (const entry of census.programKeys || []) {
      if (entry && entry.key) programs.set(String(entry.key), { ...entry, key: String(entry.key) });
    }
    for (const id of census.drawLeafIds || []) drawLeafIds.add(String(id));
    for (const id of census.geometryBufferIds || []) geometryBufferIds.add(String(id));
    for (const id of census.blockingTextureIds || []) blockingTextureIds.add(String(id));
    for (const id of census.shadowResourceIds || []) shadowResourceIds.add(String(id));
  }
  const sort = (set) => [...set].sort();
  return Object.freeze({
    requiredContentHashes: Object.freeze([...contentHashes.values()].sort((a, b) => (
      a.contentHash.localeCompare(b.contentHash)
    ))),
    globalProgramKeys: Object.freeze([...programs.values()].sort((a, b) => a.key.localeCompare(b.key))),
    openingProgramKeys: Object.freeze([...programs.values()].sort((a, b) => a.key.localeCompare(b.key))),
    drawLeafIds: Object.freeze(sort(drawLeafIds)),
    resourceIdentitySets: Object.freeze({
      geometryBufferIds: Object.freeze(sort(geometryBufferIds)),
      blockingTextureIds: Object.freeze(sort(blockingTextureIds)),
      shadowResourceIds: Object.freeze(sort(shadowResourceIds)),
    }),
    contentHashesVerified: !missingHash && contentHashes.size > 0
      && [...contentHashes.values()].every((entry) => entry.verified === true),
  });
}

function packageInfoFor(root, attachment) {
  let found = null;
  const chain = [];
  for (let cursor = root; cursor; cursor = cursor.parent) chain.push(cursor);
  for (const node of chain) {
    const data = node && node.userData || {};
    const packageInfos = [
      data.flightRenderPackage,
      data.renderPackage,
      data.spacefaceRenderPackage,
      data.openingSubmissionPackage,
    ];
    // Generic runtime metadata can share a root with the producer-owned opening package. Prefer
    // the hash-bearing boundary; selecting an id-only adapter first would make a valid producer
    // identity appear missing and would let renderer-side bookkeeping become provenance.
    const packageInfo = packageInfos.find((value) => value && typeof value === 'object'
      && (value.contentHash || value.hash));
    if (packageInfo) return { node, packageInfo };
    const fallback = packageInfos.find((value) => value && typeof value === 'object');
    if (fallback && !found) found = { node, packageInfo: fallback };
  }
  // Some package adapters stamp the immutable package on a leaf rather than the owning boundary.
  // Inspect descendants only as a fallback; the returned value is copied into metadata below.
  if (root && typeof root.traverse === 'function') {
    const inspect = (node) => {
      if (found && found.packageInfo
        && (found.packageInfo.contentHash || found.packageInfo.hash)) return;
      const data = node && node.userData || {};
      const packageInfos = [
        data.flightRenderPackage,
        data.renderPackage,
        data.spacefaceRenderPackage,
        data.openingSubmissionPackage,
      ];
      const packageInfo = packageInfos.find((value) => value && typeof value === 'object'
        && (value.contentHash || value.hash));
      if (packageInfo) found = { node, packageInfo };
      else if (!found) {
        const fallback = packageInfos.find((value) => value && typeof value === 'object');
        if (fallback) found = { node, packageInfo: fallback };
      }
    };
    if (attachment) {
      for (const { node } of attachment.snapshot) {
        if (root === node || objectReachesScene(node, root)) inspect(node);
        if (found?.packageInfo.contentHash || found?.packageInfo.hash) break;
      }
    } else root.traverse(inspect);
  }
  return found;
}

function productionBoundary(root, attachment) {
  const data = root && root.userData || {};
  const packageRecord = packageInfoFor(root, attachment);
  const packageInfo = packageRecord && packageRecord.packageInfo || null;
  const contract = data.renderContract || data.authoredRenderContract || null;
  const contentHash = packageInfo && (packageInfo.contentHash || packageInfo.hash) || null;
  const assetId = packageInfo && (packageInfo.assetId || packageInfo.id || packageInfo.key)
    || data.assetId || null;
  // Render-package loaders verify the content hash before exposing an instance.  Procedural
  // loadout fingerprints and asset IDs are identities, not content hashes, so they deliberately do
  // not satisfy this bit.  A canonical SHA-256 is accepted as verified because the package loader's
  // contract requires that form; tests and future producers may also carry the explicit bit.
  const contentHashVerified = !!(contentHash && (
    packageInfo && (packageInfo.contentHashVerified === true || packageInfo.verified === true)
    || data.contentHashVerified === true
    || /^[0-9a-f]{64}$/i.test(String(contentHash))
  ));
  return {
    schema: String(packageInfo && packageInfo.schema || contract && contract.schema || ''),
    identity: String(contentHash || assetId || data.loadoutFingerprint || root && root.name || ''),
    packageIdentity: contentHash || assetId || null,
    contentHash: contentHash ? String(contentHash) : null,
    contentHashVerified,
    assetId: assetId ? String(assetId) : null,
    sourcePlanNodes: Number(packageInfo && packageInfo.sourcePlanNodes) || null,
    boundaryNode: String(packageRecord && packageRecord.node
      && (packageRecord.node.name || packageRecord.node.type) || ''),
  };
}

function normalizeProgramKey(value, contentHash, contentHashes = null) {
  const allowedHashes = contentHashes instanceof Set
    ? contentHashes
    : new Set(contentHash ? [String(contentHash)] : []);
  if (typeof value === 'string') {
    const key = value.trim();
    const ownerHash = allowedHashes.size === 1 ? [...allowedHashes][0] : null;
    return key && ownerHash ? { key, contentHash: ownerHash } : null;
  }
  if (!value || typeof value !== 'object') return null;
  const key = String(value.key || value.programKey || value.cacheKey || '').trim();
  if (!key) return null;
  // A producer explicitly reporting a missing hash cannot borrow the only other root's hash.
  if (value.contentHash === null && !value.packageIdentity) return null;
  const ownerHash = value.contentHash || value.packageIdentity
    || (allowedHashes.size === 1 ? [...allowedHashes][0] : null);
  if (!ownerHash || !allowedHashes.has(String(ownerHash))) return null;
  return { key, contentHash: String(ownerHash) };
}

/**
 * Build the deletion-only startup pipeline set. Global synthetic keys are useful only when the
 * content-hash-bound opening package uses the same exact driver key; A-B is explicitly deferred.
 * This is metadata-only until a caller supplies both key sets, so an absent census cannot silently
 * claim that unrelated global work was admitted.
 */
export function createFirstPlayablePipelineSet(options = {}) {
  const hashEntries = Array.isArray(options.requiredContentHashes)
    ? options.requiredContentHashes
    : Array.isArray(options.contentHashes)
      ? options.contentHashes
    : [options.contentHash || options.packageIdentity];
  let missingContentHash = false;
  const normalizedHashEntries = hashEntries.map((entry) => {
    if (entry && typeof entry === 'object') {
      const hash = String(entry.contentHash || entry.hash || '').trim();
      if (!hash) missingContentHash = true;
      return [hash, {
        contentHash: hash,
        verified: entry.verified === true
          || entry.contentHashVerified === true
          || options.contentHashVerified === true
          || options.contentHashesVerified === true,
      }];
    }
    const hash = String(entry || '').trim();
    if (!hash) missingContentHash = true;
    return [hash, {
      contentHash: hash,
      verified: options.contentHashVerified === true,
    }];
  });
  const requiredContentHashes = [...new Map(normalizedHashEntries
    .filter(([hash]) => !!hash))].map(([, entry]) => entry);
  const contentHash = requiredContentHashes.length === 1
    ? requiredContentHashes[0].contentHash
    : null;
  const contentHashes = new Set(requiredContentHashes.map((entry) => entry.contentHash));
  const hashesVerified = !missingContentHash
    && requiredContentHashes.length > 0
    && requiredContentHashes.every((entry) => entry.verified === true)
    && (options.contentHashesVerified !== false);
  const globalInput = Array.isArray(options.globalProgramKeys) ? options.globalProgramKeys : [];
  const openingInput = Array.isArray(options.openingProgramKeys) ? options.openingProgramKeys : [];
  const global = globalInput
    .map((value) => normalizeProgramKey(value, contentHash, contentHashes))
    .filter(Boolean);
  const opening = openingInput
    .map((value) => normalizeProgramKey(value, contentHash, contentHashes))
    .filter(Boolean);
  const unique = (items) => [...new Map(items.map((item) => [item.key, item])).values()]
    .sort((left, right) => left.key.localeCompare(right.key));
  const globalKeys = unique(global);
  const openingKeys = unique(opening);
  const openingSet = new Set(openingKeys.map((entry) => entry.key));
  const admitted = globalKeys.filter((entry) => openingSet.has(entry.key));
  const deferred = globalKeys.filter((entry) => !openingSet.has(entry.key));
  const reason = missingContentHash || requiredContentHashes.length === 0
    ? 'missing-content-hash'
    : !hashesVerified
      ? 'unverified-content-hash'
      : globalKeys.length === 0
        ? 'missing-global-program-census'
        : openingKeys.length === 0
          ? 'missing-opening-program-census'
          : null;
  return freeze({
    schema: FIRST_PLAYABLE_PIPELINE_SET_SCHEMA,
    packageIdentity: contentHash || requiredContentHashes.map((entry) => entry.contentHash).join('|') || null,
    requiredContentHashes,
    contentHashesVerified: hashesVerified,
    globalProgramKeys: globalKeys,
    openingProgramKeys: openingKeys,
    admittedProgramKeys: admitted,
    deferredGlobalProgramKeys: deferred,
    complete: reason === null,
    reason,
  });
}

function defaultReason(candidate, leaves) {
  if (candidate && candidate.reason) return String(candidate.reason);
  if (leaves.length === 0) return 'no-currently-instantiated-first-picture-draw-leaf';
  if (candidate && candidate.role === 'player') return 'player-control-and-first-picture-identity';
  if (candidate && candidate.role === 'firstFrameBackground') return 'first-picture-background-layer';
  if (candidate && candidate.role === 'vfx') return 'currently-instantiated-first-picture-vfx';
  return 'first-picture-production-draw-contributor';
}

function normalizeCandidate(value, index) {
  if (value && value.root) return { ...value, root: value.root };
  return {
    root: value,
    role: value && value.userData && value.userData.openingSubmissionRole || 'production-root',
    startupRole: value && value.userData && value.userData.startupRole || 'first-picture',
    blocking: true,
    reason: '',
    index,
  };
}

function routeMetadata(options = {}) {
  const route = String(options.route || 'native');
  const hdrRoute = route === 'bloom' || route === 'graph' || route === 'renderGraph';
  return {
    route,
    target: hdrRoute ? 'hdr-scene-target' : 'screen',
    scene: true,
    shadow: options.shadows === true,
    bloom: options.bloomActive !== false && hdrRoute,
    post: hdrRoute,
  };
}

function sameOpeningResources(producer, captured) {
  return !!producer && Object.keys(captured).every(key => {
    const ids = producer[key];
    return ids?.length === captured[key].length && ids.every((id, i) => id === captured[key][i]);
  });
}

// The renderer yields between producers. A retired pool, an atlas swap, or a material change
// can make that earlier inventory stale. On drift, re-read the producers once from the exact
// leaves selected for this admission, without another scene walk or a yield between the reads.
function reconcileOpeningCensus(options, liveRoots, subjects, resources, route, textures) {
  let producerCensus = options.producerCensus || null;
  let producerResources = options.producerResourceIdentitySets || producerCensus?.resourceIdentitySets;
  let pipeline = createFirstPlayablePipelineSet(options);
  const missingSubject = () => {
    const keys = new Set(pipeline.openingProgramKeys.map(row => row.key));
    return subjects.find(subject => !keys.has(subject.programSubjectKey));
  };
  let uncovered = missingSubject();
  let matches = sameOpeningResources(producerResources, resources);
  if (subjects.length && (!matches || uncovered || !pipeline.complete)) {
    producerCensus = combineOpeningProducerCensuses(liveRoots.map(({ root, boundary, leaves, records }) => (
      producerCensusForLeaves(root, boundary, leaves, { route, textures }, records)
    )));
    producerResources = producerCensus.resourceIdentitySets;
    pipeline = createFirstPlayablePipelineSet(producerCensus);
    matches = sameOpeningResources(producerResources, resources);
    uncovered = missingSubject();
  }

  const diagnostics = [];
  const unverified = liveRoots.filter(({ descriptor }) => (
    descriptor.blocking && !descriptor.productionBoundary.contentHashVerified
  ));
  if (unverified.length) diagnostics.push({
    reason: 'missing-or-unverified-blocking-content-hash',
    roots: unverified.map(({ descriptor }) => descriptor.name || descriptor.id),
  });
  if (!matches) diagnostics.push({ reason: 'producer-resource-identity-census-mismatch' });
  if (!pipeline.complete) diagnostics.push({ reason: pipeline.reason });
  if (uncovered) diagnostics.push({
    reason: 'missing-opening-program-key', leafId: uncovered.leafId, materialType: uncovered.materialType,
  });

  // Hash verification is provenance, not a GPU operation. Keep it honest and still pass every
  // exact live key to flightCook.submit for its bounded target touch, upload and binding check.
  // Never invent a package hash or let a missing key skip the material's physical preparation.
  if (subjects.length && (!pipeline.complete || uncovered || unverified.length)) {
    const liveKeys = new Map();
    for (const { programSubjectKey: key, contentHash } of subjects) {
      liveKeys.set(key, { key, contentHash });
    }
    const keys = [...liveKeys.values()].sort((a, b) => a.key.localeCompare(b.key));
    pipeline = freeze({
      ...pipeline,
      contentHashesVerified: unverified.length === 0 && pipeline.contentHashesVerified,
      openingProgramKeys: keys,
      admittedProgramKeys: keys,
      complete: true,
      reason: null,
    });
  }
  return { producerCensus, producerResources, matches, pipeline, diagnostics };
}

// The live owner and its validation stamps stay out of the serializable manifest.
const planAttachments = new WeakMap();

export function openingPlanIsCurrent(plan) {
  return openingPlanChange(plan) === null;
}

export function openingPlanChange(plan) {
  const stamp = planAttachments.get(plan);
  if (!stamp) return null;
  const { frame, mounted, bindings } = stamp;
  if (!frame.current()) return 'session or target';
  // Only what this plan promised can make it stale. A root mounted after
  // planning (a spawn, a streamed rock) is an extra for the receipt to report,
  // never a reason to fail the launch; the cook admits it in its next batch.
  for (const [root, entry] of mounted) {
    if (!frame.attached(root, entry)) return 'owner ' + (root.name || root.userData?.presentationEntityId || root.uuid);
  }
  for (const [leaf, record] of bindings) {
    if (!openingBindingMatches(leaf, record, false)) return 'binding ' + (leaf.name || leaf.uuid);
  }
  return null;
}

export function openingTouchDrawables(plan) {
  return planAttachments.get(plan)?.frame.drawables;
}

// The submit observation owns immutable identities after the first frame.
// Drop the index so the picture doesn't retain dormant or retired owners.
export function releaseOpeningPlan(plan) {
  planAttachments.delete(plan);
}

/**
 * Build and freeze the exact first-picture manifest. `candidates` are real live production roots;
 * `textures` may include scene.background/environment textures that have no Object3D leaf.
 */
export function createOpeningSubmissionPlan(options = {}) {
  const route = routeMetadata(options);
  const frame = options.frame;
  const mounted = new Map();
  const bindings = new Map();
  const candidates = arrayFrom(options.candidates || options.roots).map(normalizeCandidate);
  const liveRoots = [];
  const roots = [];
  const drawLeaves = [];
  const compileSubjects = [];
  const leafRecords = [];
  const capturedLeafResources = [];
  const programCompileSubjects = [];
  const textureRefs = new Set(arrayFrom(options.textures).filter((value) => value && value.isTexture === true));
  const geometries = new Map();
  const materials = new Map();
  const seenLeaves = new Set();

  candidates.forEach((candidate, candidateIndex) => {
    const root = candidate.root;
    if (!root) return;
    // A pool or entity selected before a yield may have left the scene with the previous run.
    const detached = options.scene && !objectReachesScene(root, options.scene);
    if (detached && candidate.role !== 'player') return;
    const offscreen = candidate.includeOffscreen === true || options.includeOffscreen === true;
    const leaves = detached ? [] : frame
      ? frame.visible(root, options.camera, offscreen, options.shadowCamera)
      : collectOpeningSubmissionLeaves(root, {
      camera: options.camera,
      includeOffscreen: offscreen,
    });
    // Pools that went dormant still warm through pooledResourceSubjects. They no longer
    // owe a visible draw. A missing player must still hold the picture for recapture.
    if (!leaves.length && (candidate.role === 'firstFrameDerivedPool' || candidate.role === 'vfx')) return;
    const rootId = stableId(root, `root:${candidateIndex}`);
    const attachment = frame?.entryFor(root);
    if (frame) mounted.set(root, attachment);
    const boundary = productionBoundary(root, attachment);
    const rootDescriptor = {
      id: rootId,
      name: String(root.name || ''),
      role: String(candidate.role || 'production-root'),
      startupRole: String(candidate.startupRole || 'first-picture'),
      productionBoundary: boundary,
      blocking: candidate.blocking !== false,
      contributionReason: defaultReason(candidate, leaves),
      drawLeafCount: leaves.length,
    };
    // One record per leaf feeds the descriptor, subjects, texture set,
    // captured carriers, resource sets, and any census rebuild below — the leaf is
    // enumerated once here, not once per consumer.
    const rootRecords = leaves.map(leaf => {
      if (!bindings.has(leaf)) {
        options.prepareDraw?.(leaf);
        bindings.set(leaf, frame ? frame.record(leaf) : openingLeafRecordFor(leaf));
      }
      return bindings.get(leaf);
    });
    liveRoots.push({ root, boundary, leaves, records: rootRecords, descriptor: rootDescriptor });
    roots.push(rootDescriptor);
    for (let leafIndex = 0; leafIndex < leaves.length; leafIndex += 1) {
      const leaf = leaves[leafIndex];
      if (seenLeaves.has(leaf)) continue;
      seenLeaves.add(leaf);
      const record = rootRecords[leafIndex];
      const geometry = record.geometry;
      const geometryRef = geometry ? {
        id: stableId(geometry, `geometry:${geometries.size}`),
        name: record.geometryName,
        bytes: record.geometryBytes,
      } : null;
      if (geometryRef) geometries.set(geometry, geometryRef);
      const leafId = stableId(leaf, `leaf:${drawLeaves.length}`);
      const materialRefs = [];
      for (const entry of record.materials) {
        const material = entry.material;
        const materialId = entry.stableIdNoFallback || stableId(material, `material:${materials.size}`);
        if (!materials.has(material)) materials.set(material, {
          id: materialId,
          name: String(material.name || material.type || ''),
        });
        materialRefs.push(materialId);
        for (const texture of entry.refs) textureRefs.add(texture);
        const openingProgramSubjectKeyValue = entry.subjectKey = openingProgramSubjectKey(material);
        programCompileSubjects.push({
          id: `${leafId}:${materialId}`,
          leafId,
          materialId,
          materialType: String(material.type || ''),
          packageIdentity: boundary.packageIdentity,
          contentHash: boundary.contentHash,
          contentHashVerified: boundary.contentHashVerified,
          customProgramKey: entry.customProgramKey,
          openingProgramSubjectKey: openingProgramSubjectKeyValue,
          programKey: entry.declaredProgramKey,
          programSubjectKey: openingProgramSubjectKeyValue,
          target: route.target,
          shadow: route.shadow && leaf.castShadow === true,
          bloom: route.bloom,
          post: route.post,
        });
      }
      if (route.shadow && leaf.castShadow === true) {
        const shadow = openingLeafShadowFor(record, leaf);
        for (const texture of shadow.textureRefs) textureRefs.add(texture);
      }
      const pass = {
        scene: true,
        target: route.target,
        shadow: route.shadow && leaf.castShadow === true,
        bloom: route.bloom,
        post: route.post,
      };
      const descriptor = {
        id: leafId,
        rootId,
        name: String(leaf.name || leaf.type || ''),
        kind: String(leaf.type || 'Object3D'),
        geometryBufferId: geometryRef && geometryRef.id || null,
        materialIds: materialRefs,
        pass,
        visible: leaf.visible !== false,
        contributionReason: rootDescriptor.contributionReason,
      };
      drawLeaves.push(descriptor);
      compileSubjects.push(leaf);
      leafRecords.push(record);
      // Dedup by texture ref (the pre-record code built a Set of refs, then mapped
      // ids), so two distinct textures sharing a fallback id stay two entries.
      const carriedTextures = new Set();
      const carriedTextureIds = [];
      record.materials.forEach((entry) => {
        entry.refs.forEach((texture, textureIndex) => {
          if (carriedTextures.has(texture)) return;
          carriedTextures.add(texture);
          carriedTextureIds.push(entry.ids[textureIndex]);
        });
      });
      capturedLeafResources.push({
        leaf,
        geometryId: record.geometryId,
        textureIds: carriedTextureIds.sort(),
      });
    }
  });

  const explicitTextures = arrayFrom(options.textures).filter((value) => value && value.isTexture === true);
  for (const texture of explicitTextures) textureRefs.add(texture);
  const textureList = [...textureRefs];
  const requiredContentHashes = roots
    .filter((root) => root.blocking !== false)
    .map((root) => ({
      contentHash: root.productionBoundary && root.productionBoundary.contentHash,
      verified: root.productionBoundary && root.productionBoundary.contentHashVerified === true,
    }));
  const packageHash = options.contentHash
    || requiredContentHashes.map((entry) => entry.contentHash).find(Boolean)
    || null;
  const openingProgramKeys = options.openingProgramKeys
    || programCompileSubjects
      .filter((subject) => subject.programSubjectKey || subject.programKey || subject.customProgramKey)
      .map((subject) => ({
        key: subject.programSubjectKey || subject.programKey || subject.customProgramKey,
        contentHash: subject.contentHash,
      }));
  // Derived from the records built in the loop above: textureList already carries
  // every leaf texture (plus the explicit scene textures), so the blocking set is
  // its ids; geometry/shadow ids come straight from the per-leaf records.
  const resourceIdentitySets = (() => {
    const geometryBufferIds = new Set();
    const shadowResourceIds = new Set();
    leafRecords.forEach((record, leafIndex) => {
      if (record.geometryId) geometryBufferIds.add(record.geometryId);
      const leaf = compileSubjects[leafIndex];
      if (route.shadow && leaf.castShadow === true) {
        const shadow = openingLeafShadowFor(record, leaf);
        for (const id of shadow.materialIds) shadowResourceIds.add(`shadow-material:${id}`);
        if (record.geometryId) shadowResourceIds.add(`shadow-geometry:${record.geometryId}`);
        shadowResourceIds.add(`shadow-target:${String(route.target || 'shadow-map')}`);
      }
    });
    return {
      geometryBufferIds: [...geometryBufferIds].sort(),
      blockingTextureIds: [...new Set(
        textureList.map((texture) => stableId(texture, 'texture:unknown')),
      )].sort(),
      shadowResourceIds: [...shadowResourceIds].sort(),
    };
  })();
  const inventory = frame && combineOpeningProducerCensuses(liveRoots.map(({ root, boundary, leaves, records }) =>
    producerCensusForLeaves(root, boundary, leaves, { route, textures: explicitTextures }, records)));
  const {
    producerCensus, producerResources, matches: resourceIdentityCensusMatches,
    pipeline: firstPlayablePipelineSet, diagnostics,
  } = reconcileOpeningCensus({
    contentHash: packageHash,
    requiredContentHashes: inventory?.requiredContentHashes || options.requiredContentHashes
      || (requiredContentHashes.length > 0
        ? requiredContentHashes
        : packageHash ? [{ contentHash: packageHash, verified: options.contentHashVerified === true }] : []),
    contentHashVerified: inventory?.contentHashesVerified ?? options.contentHashVerified,
    globalProgramKeys: inventory?.globalProgramKeys || options.globalProgramKeys,
    openingProgramKeys: inventory?.openingProgramKeys || openingProgramKeys,
    producerCensus: inventory || options.producerCensus,
    producerResourceIdentitySets: inventory?.resourceIdentitySets || options.producerResourceIdentitySets,
  }, liveRoots, programCompileSubjects, resourceIdentitySets, route, explicitTextures);
  const uncoveredLeaf = drawLeaves.find(({ materialIds }) => materialIds.length === 0);
  const uncoveredProgramLeaf = uncoveredLeaf ? {
    leafId: uncoveredLeaf.id,
    leafName: uncoveredLeaf.name,
    rootId: uncoveredLeaf.rootId,
    reason: 'missing-material-program',
    producerSawLeaf: producerCensus?.drawLeafIds?.includes(uncoveredLeaf.id) ?? null,
  } : null;
  // Per-leaf carrier records were built in the loop above for the validation's
  // missing direction: a required texture/geometry id only proves a loss when the
  // leaf that carried it is gone or has gone bare — a still-present leaf carrying a
  // different resource is admission churn (decode swap, LOD swap) the pre-draw
  // census already names.
  // Declared pool-owned resources. Pooled VFX/instance batches keep a full-capacity buffer alive
  // while their draw range is empty, so the contributing-leaf census cannot observe them at plan
  // time — yet the first emission submits that same preallocated buffer inside the measured frame.
  // Their identities are declared here (allowed, never required) so a pool's 0->N growth reads as a
  // captured producer while a genuinely new mid-flight object still fails the gate.
  const pooledResourceSubjects = arrayFrom(options.pooledResourceSubjects);
  const pooledResourceIdentitySets = pooledResourceSubjects.length > 0
    ? collectResourceIdentitySets(pooledResourceSubjects, route, [], leaf => {
      if (bindings.has(leaf)) return bindings.get(leaf);
      options.prepareDraw?.(leaf);
      const record = frame ? frame.record(leaf) : openingLeafRecordFor(leaf);
      if (frame && leaf.userData?.spacefaceOpeningImmediateFirstUse === true) {
        bindings.set(leaf, record);
        mounted.set(leaf, frame.entryFor(leaf));
      }
      return record;
    })
    : null;
  const shadowResources = resourceIdentitySets.shadowResourceIds.map((id) => ({
    id,
    required: true,
    reason: 'first-picture-shadow-pass',
  }));
  const plan = {
    schema: OPENING_SUBMISSION_PLAN_SCHEMA,
    version: 1,
    boundary: 'first-playable-frame',
    route,
    roots,
    drawLeaves,
    geometryBuffers: [...geometries.values()],
    materials: [...materials.values()],
    textures: textureList.map(textureDescriptor),
    resourceIdentitySets,
    pooledResourceIdentitySets: pooledResourceIdentitySets
      ? Object.freeze({
        geometryBufferIds: Object.freeze([...pooledResourceIdentitySets.geometryBufferIds]),
        blockingTextureIds: Object.freeze([...pooledResourceIdentitySets.blockingTextureIds]),
        shadowResourceIds: Object.freeze([...pooledResourceIdentitySets.shadowResourceIds]),
      })
      : null,
    producerResourceIdentitySets: producerResources,
    resourceIdentityCensusMatches,
    shadowResources,
    programCompileSubjects,
    uncoveredProgramLeaf,
    firstPlayablePipelineSet,
    producerCensus,
    diagnostics,
    // These references are intentionally not serialized. They are the exact live leaves/textures
    // admitted by the manifest and let callers avoid reconstructing a hidden staging scene.
    compileSubjects,
    residencySubjects: compileSubjects,
    textureRefs: textureList,
    capturedLeafResources,
    // Live refs like compileSubjects/textureRefs: the submission drain admits these drawables so
    // their buffers and shadow-state program variants never first-land inside the measured frame.
    pooledResourceSubjects,
    scene: options.scene || null,
    camera: options.camera || null,
    blockingReasons: roots.filter((root) => root.blocking).map((root) => ({
      rootId: root.id,
      role: root.role,
      reason: root.contributionReason,
    })),
    flightReady: options.flightReady || null,
    complete: drawLeaves.length > 0
      && roots.every((root) => root.blocking === false || root.drawLeafCount > 0)
      && !uncoveredProgramLeaf
      && firstPlayablePipelineSet.complete === true,
  };
  if (plan.complete && diagnostics.length) {
    console.warn('[render] opening inventory differs from live draws', diagnostics);
  }
  if (firstPlayablePipelineSet.complete !== true) {
    plan.blockingReasons.push({
      rootId: null,
      role: 'firstPlayablePipelineSet',
      reason: firstPlayablePipelineSet.reason,
    });
  }
  if (uncoveredProgramLeaf) {
    plan.blockingReasons.push({
      rootId: uncoveredProgramLeaf.rootId,
      role: 'openingDrawLeafCoverage',
      reason: uncoveredProgramLeaf.reason,
    });
  }
  const liveReferences = new Set([
    ...compileSubjects,
    ...textureList,
    ...pooledResourceSubjects,
    options.scene,
    options.camera,
  ].filter(Boolean));
  if (frame) planAttachments.set(plan, { frame, mounted, bindings });
  return freeze(plan, new Set(), liveReferences);
}

export function createOpeningSubmissionReceipt(renderer, plan, options = {}) {
  const iterator = createOpeningSubmissionReceiptSteps(renderer, plan, options);
  let step = iterator.next();
  while (!step.done) step = iterator.next();
  return step.value;
}

// The receipt inherits the plan's admitted identities. Only driver bindings
// need a fresh sample after compilation.
export function* createOpeningSubmissionReceiptSteps(renderer, plan, options = {}) {
  const info = renderer && renderer.info || {};
  const memory = info.memory || {};
  const resourceIdentitySets = plan && plan.resourceIdentitySets
    ? plan.resourceIdentitySets
    : collectResourceIdentitySets(
      plan && plan.compileSubjects || [],
      plan && plan.route || {},
      plan && plan.textureRefs || [],
    );
  const baseline = {
    programs: Array.isArray(info.programs) ? info.programs.length : Number(info.programs) || 0,
    geometries: Number(memory.geometries) || 0,
    textures: Number(memory.textures) || 0,
  };
  const plannedProgramKeys = plan && plan.firstPlayablePipelineSet
    && Array.isArray(plan.firstPlayablePipelineSet.admittedProgramKeys)
    ? plan.firstPlayablePipelineSet.admittedProgramKeys.map((entry) => String(entry.key || '')).filter(Boolean)
    : [];
  const pooled = plan && plan.pooledResourceIdentitySets || {};
  // Loading admission can attach resources after the plan froze (spawns on the
  // opening beats). Name the live ones in `before` through the same roster, so the
  // first-draw gate reads them as resident. A changed promised mount never gets
  // here: openingPlanIsCurrent refuses the receipt first.
  const liveResources = yield* currentPlanResourceIdentitySetsSteps(plan);
  const before = {
    programCacheKeys: rendererProgramKeys(renderer),
    geometryBufferIds: [...unionSet(
      resourceIdentitySets.geometryBufferIds,
      pooled.geometryBufferIds,
      liveResources.geometryBufferIds,
    )].sort(),
    blockingTextureIds: [...unionSet(
      resourceIdentitySets.blockingTextureIds,
      pooled.blockingTextureIds,
      liveResources.blockingTextureIds,
    )].sort(),
    shadowResourceIds: [...unionSet(
      resourceIdentitySets.shadowResourceIds,
      pooled.shadowResourceIds,
      liveResources.shadowResourceIds,
    )].sort(),
  };
  yield;
  const programBindings = yield* requiredProgramBindingsSteps(renderer, plan, options);
  const required = {
    // Keep `before` as the broad cache census for strict no-new-program detection. Required keys
    // must instead be bound to the exact opening leaves (and active post materials): unrelated
    // warmup programs legitimately retire before first paint and cannot block the route.
    programCacheKeys: programBindings.keys,
    programBindingFailures: programBindings.failures,
    geometryBufferIds: [...resourceIdentitySets.geometryBufferIds],
    blockingTextureIds: [...resourceIdentitySets.blockingTextureIds],
    shadowResourceIds: plan && Array.isArray(plan.shadowResources)
      ? plan.shadowResources.map((resource) => String(resource.id || '')).filter(Boolean).sort()
      : [...resourceIdentitySets.shadowResourceIds],
  };
  required.shadowResources = [...required.shadowResourceIds];
  // A recorded binding failure is a capture-time observation, not a verdict: deferred pipeline
  // compiles keep landing after this snapshot. The first-draw gate re-probes these exact
  // materials against the live renderer so a program that exists now clears its stale record
  // instead of refusing the picture it already finished serving.
  const programBindingRevalidation = {
    programMaterials: arrayFrom(options.programMaterials),
    shadowProgramKeys: arrayFrom(options.shadowProgramKeys)
      .map((key) => String(key ?? '')).filter(Boolean),
    shadowProgramBindingFailures: arrayFrom(options.shadowProgramBindingFailures)
      .map((failure) => String(failure)).filter(Boolean),
  };
  const receipt = {
    schema: OPENING_SUBMISSION_PLAN_SCHEMA,
    planSchema: plan && plan.schema || null,
    planComplete: !!(plan && plan.complete === true),
    baseline,
    // Compatibility names remain for diagnostics, but validation consumes the exact identity sets
    // below.  A program/geometry/texture count is not a resource identity.
    baselineProgramKeys: before.programCacheKeys,
    expectedProgramKeys: before.programCacheKeys,
    plannedProgramKeys,
    before,
    required,
    programBindingRevalidation,
    plan,
    admitted: {
      drawLeaves: Number(plan && plan.drawLeaves && plan.drawLeaves.length) || 0,
      geometryBuffers: Number(plan && plan.geometryBuffers && plan.geometryBuffers.length) || 0,
      textures: Number(plan && plan.textures && plan.textures.length) || 0,
    },
  };
  const liveReferences = new Set([
    plan,
    ...(Array.isArray(plan && plan.compileSubjects) ? plan.compileSubjects : []),
    ...(Array.isArray(plan && plan.textureRefs) ? plan.textureRefs : []),
    plan && plan.scene,
    plan && plan.camera,
    ...programBindingRevalidation.programMaterials.filter(Boolean),
  ].filter(Boolean));
  return freeze(receipt, new Set(), liveReferences);
}

function unionSet(...values) {
  const result = new Set();
  for (const value of values) for (const item of value || []) result.add(String(item));
  return result;
}

function difference(actual, allowed) {
  return [...actual].filter((item) => !allowed.has(item)).sort();
}

function* currentPlanResourceIdentitySetsSteps(plan, camera = undefined) {
  const leaves = new Set(Array.isArray(plan && plan.compileSubjects) ? plan.compileSubjects : []);
  const stamp = planAttachments.get(plan);
  const view = camera === undefined ? plan?.camera : camera;
  const frame = stamp && (yield* stamp.frame.refreshSteps());
  if (plan && plan.scene) {
    if (frame) {
      for (const leaf of frame.visible(plan.scene, view)) leaves.add(leaf);
    } else {
      for (const root of plan.scene.children || []) {
        for (const leaf of yield* collectOpeningSubmissionLeavesSteps(root, { camera: view })) leaves.add(leaf);
      }
    }
  }
  const explicitTextures = [
    plan && plan.scene && plan.scene.background,
    plan && plan.scene && plan.scene.environment,
    ...(Array.isArray(plan && plan.textureRefs) ? plan.textureRefs : []),
  ].filter((texture) => texture && texture.isTexture === true);
  return collectResourceIdentitySets(leaves, plan && plan.route || {}, explicitTextures, frame?.record);
}

function currentPlanResourceIdentitySets(plan, camera = undefined) {
  const iterator = currentPlanResourceIdentitySetsSteps(plan, camera);
  let step = iterator.next();
  while (!step.done) step = iterator.next();
  return step.value;
}

function objectReachesScene(object, scene) {
  for (let cursor = object; cursor; cursor = cursor.parent) {
    if (cursor === scene) return true;
  }
  return false;
}

// The receipt's binding failure list is frozen at capture time, but the compiles it measured
// are not: deferred pipeline admissions keep landing between capture and first paint, and a
// rebuilt opening subject detaches the leaf whose material was probed. Re-run the same probe
// against the live renderer — same subjects, same labels — so the gate stays closed only while
// a material the first picture would still submit is genuinely unprepared.
function revalidateProgramBindings(renderer, receipt) {
  const plan = receipt && receipt.plan;
  const revalidation = receipt && receipt.programBindingRevalidation;
  const recorded = receipt && receipt.required && receipt.required.programBindingFailures;
  if (!plan || !revalidation) return { failures: recorded || [], keys: [] };
  const scene = plan.scene || null;
  const failures = [];
  const keys = new Set();
  const seen = new Set();
  const probe = (material, label) => {
    if (!material || seen.has(material)) return;
    seen.add(material);
    const binding = materialProgramBinding(renderer, material, label);
    for (const key of binding.keys) keys.add(key);
    if (binding.failure) failures.push(binding.failure);
  };
  for (const [index, subject] of (plan.compileSubjects || []).entries()) {
    if (scene && !objectReachesScene(subject, scene)) continue;
    for (const [materialIndex, material] of submittedMaterialEntries(subject)) {
      probe(material, `plan:${index}:material:${materialIndex}`);
    }
  }
  for (const [index, material] of (revalidation.programMaterials || []).entries()) {
    probe(material, `post:${index}`);
  }
  for (const failure of revalidation.shadowProgramBindingFailures || []) {
    if (failure != null && String(failure)) failures.push(String(failure));
  }
  // The bound keys are as useful as the failures: a program a plan material actually produced —
  // whenever the driver made it — is captured work, not an unrecorded first-draw admission.
  return { failures: failures.sort(), keys: [...keys].sort() };
}

// Refused first draws can compile the exact live subjects behind a still-unbound material.
// The tracker queue those compiles join stays deferred until the first playable stamp, so the
// gate's caller must drain it explicitly — but the subjects must come from here.
export function openingSubmissionUnboundSubjects(receipt, validation) {
  const plan = receipt && receipt.plan;
  const subjects = [];
  const seen = new Set();
  for (const label of (validation && validation.missingProgramBindings) || []) {
    const match = /^plan:(\d+):material:\d+:/.exec(String(label));
    if (!match) continue;
    const subject = plan && Array.isArray(plan.compileSubjects)
      ? plan.compileSubjects[Number(match[1])]
      : null;
    if (!subject || seen.has(subject)) continue;
    if (plan && plan.scene && !objectReachesScene(subject, plan.scene)) continue;
    seen.add(subject);
    subjects.push(subject);
  }
  return Object.freeze(subjects);
}

export function captureOpeningSubmissionValidationState(receipt, renderer, currentResources) {
  const info = renderer && renderer.info || {};
  const memory = info.memory || {};
  const currentCounts = Object.freeze({
    programs: Array.isArray(info.programs) ? info.programs.length : Number(info.programs) || 0,
    geometries: Number(memory.geometries) || 0,
    textures: Number(memory.textures) || 0,
  });
  const resources = {};
  for (const key of ['geometryBufferIds', 'blockingTextureIds', 'shadowResourceIds']) {
    resources[key] = Object.freeze([...(currentResources && currentResources[key] || [])]);
  }
  const bindings = revalidateProgramBindings(renderer, receipt);
  return Object.freeze({
    currentCounts,
    currentResources: Object.freeze(resources),
    programKeys: Object.freeze(rendererProgramKeys(renderer)),
    programResourceKeys: Object.freeze(rendererProgramResourceKeys(renderer)),
    bindingRevalidation: Object.freeze({
      failures: Object.freeze([...bindings.failures]),
      keys: Object.freeze([...bindings.keys]),
    }),
  });
}

// `options.camera` is the camera snapshot of the frame about to submit. The plan's own camera is
// frozen when the plan is cooked; the opening hold can keep the picture refused for seconds while
// the live camera keeps moving, so a pre-submit census taken through the frozen frustum misses
// resident leaves that rotate into view and the post-submit check then reads them as uncaptured
// first-draw resources. Pre-submit callers pass the live snapshot; the default keeps plan.camera.
export function validateOpeningSubmissionReceipt(receipt, renderer, firstDrawCensus = null, observation = null, options = {}) {
  const info = renderer && renderer.info || {};
  const memory = info.memory || {};
  const currentCounts = observation ? observation.currentCounts : {
    programs: Array.isArray(info.programs) ? info.programs.length : Number(info.programs) || 0,
    geometries: Number(memory.geometries) || 0,
    textures: Number(memory.textures) || 0,
  };
  const baseline = receipt && receipt.baseline || { programs: 0, geometries: 0, textures: 0 };
  const before = receipt && receipt.before || {};
  const required = receipt && receipt.required || {};
  const currentResources = observation
    ? observation.currentResources
    : currentPlanResourceIdentitySets(receipt && receipt.plan, options && options.camera);
  const currentProgramKeys = observation ? observation.programKeys : rendererProgramKeys(renderer);
  const currentProgramResourceKeys = observation && Array.isArray(observation.programResourceKeys)
    ? observation.programResourceKeys
    : rendererProgramResourceKeys(renderer);
  const allowedProgramKeys = unionSet(before.programCacheKeys, required.programCacheKeys);
  const allowedGeometryIds = unionSet(before.geometryBufferIds, required.geometryBufferIds);
  const allowedTextureIds = unionSet(before.blockingTextureIds, required.blockingTextureIds);
  const allowedShadowIds = unionSet(before.shadowResourceIds, required.shadowResourceIds);
  // The receipt census runs before the first draw, so resources reaching the prepared scene
  // between capture and first paint — through the admission handles the pre-submit gate waits
  // on — used to read as uncaptured on every launch (D25). The pre-draw identity census names
  // that settled set, and the live plan-material bindings name the programs the plan's own
  // materials produced inside the draw; both are captured work, and only a resource no
  // recorded path explains stays flagged.
  if (observation) {
    // The pre-submit validation already collected this exact prepared graph. Only submitted
    // identities may enlarge the observed set; later scene mounts and mutable census references
    // cannot rewrite either side of the first-draw comparison.
    for (const id of observation.before.currentResources.geometryBufferIds) allowedGeometryIds.add(id);
    for (const id of observation.before.currentResources.blockingTextureIds) allowedTextureIds.add(id);
    for (const id of observation.before.currentResources.shadowResourceIds) allowedShadowIds.add(id);
    for (const key of observation.before.programKeys) allowedProgramKeys.add(key);
  } else if (firstDrawCensus) {
    const censusObjects = firstDrawCensus.objects instanceof Map
      ? [...firstDrawCensus.objects.keys()]
      : [];
    if (firstDrawCensus.resourceIdentitySets || censusObjects.length) {
      const planRoute = receipt && receipt.plan && receipt.plan.route || {};
      const settled = firstDrawCensus.resourceIdentitySets
        || collectResourceIdentitySets(censusObjects, planRoute);
      for (const id of settled.geometryBufferIds) allowedGeometryIds.add(id);
      for (const id of settled.blockingTextureIds) allowedTextureIds.add(id);
      for (const id of settled.shadowResourceIds) allowedShadowIds.add(id);
    }
    for (const key of firstDrawCensus.programKeys || []) allowedProgramKeys.add(key);
  }
  const bindingRevalidation = observation
    ? observation.bindingRevalidation : revalidateProgramBindings(renderer, receipt);
  if (!observation) for (const key of bindingRevalidation.keys) allowedProgramKeys.add(key);
  // cacheKeys are spellings one already-linked GL program serves; they satisfy required
  // bindings, but they are not extra GL resources. Uncaptured detection compares resource keys.
  const uncapturedProgramKeys = difference(new Set(currentProgramResourceKeys), allowedProgramKeys);
  const uncapturedGeometryBufferIds = difference(
    new Set(currentResources.geometryBufferIds), allowedGeometryIds,
  );
  const uncapturedTextureIds = difference(
    new Set(currentResources.blockingTextureIds), allowedTextureIds,
  );
  const uncapturedShadowResourceIds = difference(
    new Set(currentResources.shadowResourceIds), allowedShadowIds,
  );
  // A material replaced before the first picture frees its old program, and nothing can draw with
  // it again. Only a program a live material still names (or a shadow pass uses) can be missed;
  // a live material left without any program is its own failure in missingProgramBindings.
  const revalidation = receipt && receipt.plan && receipt.programBindingRevalidation;
  const neededProgramKeys = revalidation
    ? new Set([...bindingRevalidation.keys, ...(revalidation.shadowProgramKeys || [])]) : null;
  const missingProgramKeys = difference(
    new Set(neededProgramKeys
      ? required.programCacheKeys.filter((key) => neededProgramKeys.has(key)) : required.programCacheKeys),
    new Set(currentProgramKeys),
  );
  const missingGeometryBufferIds = difference(
    new Set(required.geometryBufferIds), new Set(currentResources.geometryBufferIds),
  );
  const missingTextureIds = difference(
    new Set(required.blockingTextureIds), new Set(currentResources.blockingTextureIds),
  );
  const missingShadowResourceIds = difference(
    new Set(required.shadowResourceIds), new Set(currentResources.shadowResourceIds),
  );
  const uncaptured = [];
  if (uncapturedProgramKeys.length || missingProgramKeys.length) uncaptured.push('programs');
  if (uncapturedGeometryBufferIds.length || missingGeometryBufferIds.length) uncaptured.push('geometries');
  if (uncapturedTextureIds.length || missingTextureIds.length) uncaptured.push('textures');
  if (uncapturedShadowResourceIds.length || missingShadowResourceIds.length) uncaptured.push('shadows');
  const delta = {
    programs: currentCounts.programs - Number(baseline.programs || 0),
    geometries: currentCounts.geometries - Number(baseline.geometries || 0),
    textures: currentCounts.textures - Number(baseline.textures || 0),
  };
  const planComplete = !!(receipt && receipt.planComplete === true
    && receipt.plan && receipt.plan.firstPlayablePipelineSet
    && receipt.plan.firstPlayablePipelineSet.complete === true);
  const exactReceipt = [
    before.programCacheKeys,
    before.geometryBufferIds,
    before.blockingTextureIds,
    before.shadowResourceIds,
    required.programCacheKeys,
    required.geometryBufferIds,
    required.blockingTextureIds,
    required.shadowResourceIds,
    required.programBindingFailures,
  ].every((value) => Array.isArray(value));
  const missingProgramBindings = bindingRevalidation.failures;
  const staleAttachment = !observation && !openingPlanIsCurrent(receipt?.plan);
  return freeze({
    ok: !!(!staleAttachment && planComplete && exactReceipt && (!observation || observation.complete === true)
      && receipt.planSchema === OPENING_SUBMISSION_PLAN_SCHEMA
      && missingProgramBindings.length === 0 && uncaptured.length === 0),
    baseline,
    current: currentCounts,
    currentResources,
    delta,
    uncaptured,
    uncapturedProgramKeys,
    uncapturedGeometryBufferIds,
    uncapturedTextureIds,
    uncapturedShadowResourceIds,
    missingProgramKeys,
    missingGeometryBufferIds,
    missingTextureIds,
    missingShadowResourceIds,
    missingProgramBindings,
    reason: staleAttachment ? 'stale-opening-attachment'
      : observation && observation.complete !== true
      ? 'incomplete-first-draw-observation'
      : !planComplete
      ? 'incomplete-opening-submission-plan'
      : !exactReceipt
        ? 'incomplete-opening-submission-receipt'
        : missingProgramBindings.length
          ? 'unprepared-opening-program-binding'
        : uncaptured.length ? 'uncaptured-first-draw-resource' : null,
  });
}
