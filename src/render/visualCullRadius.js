// Drawn-envelope cull radius — hoisted out of renderer.js so the partsLibrary readable-glass
// mirror shares the same measurement as the renderer's own glass/cull decisions (the
// renderer→partsLibrary import direction forbids reaching back for it). Presence, not
// collision: a station's drawn envelope reaches data.dockRadius while entity.radius is only
// the small collision proxy, so a hull centred just off-screen still culls as the size it
// actually draws at.
import * as THREE from 'three';
import { entityPresenceRadius } from '../world/activityClassification.js';
import {
  forcedFrameSpend,
  FORCED_FRAME_BUDGET_MS,
  noteForcedFrameSpend,
  pacedFrameSpend,
  PACED_FRAME_BUDGET_MS,
} from './decodeTasks.js';

// Bounds are expressed about the entity origin, after fitting but before its
// rigid world pose. Keep live node references out of serializable userData.
const installed = new WeakMap();
const handoffs = new WeakMap();
const modifiedPackages = new WeakSet();
const watched = new WeakSet();

let collectCount = 0;
export function visualBoundsCollectCount() { return collectCount; }

export function invalidateVisualBounds(node) {
  for (; node; node = node.parent) {
    const state = installed.get(node);
    if (state) state.dirty = true;
    if (node.userData?.packageBounds) modifiedPackages.add(node);
  }
}

function changed({ target }) {
  invalidateVisualBounds(target);
}

function watch(node) {
  if (watched.has(node)) return;
  watched.add(node);
  node.addEventListener('childadded', changed);
  node.addEventListener('childremoved', changed);
}

// Where every part stood when the hull was last measured. A consult compares the parts with this list, so moving
// a part stays an ordinary write: setters on each node made posing a ship cost two to three times as much.
const POSE_NUMBERS = 10;

function partsMoved(state) {
  const { nodes, sealed, poses, partStart } = state;
  let moved = false;
  for (let i = 0, at = 0; i < nodes.length; i++, at += POSE_NUMBERS) {
    const node = nodes[i], s = node.scale;
    let same = poses[at] === s.x && poses[at + 1] === s.y && poses[at + 2] === s.z;
    // Bounds are kept about the root, so its own rigid pose does not touch them.
    if (i > 0) {
      const p = node.position, q = node.quaternion;
      same = same && poses[at + 3] === p.x && poses[at + 4] === p.y && poses[at + 5] === p.z
        && poses[at + 6] === q._x && poses[at + 7] === q._y && poses[at + 8] === q._z && poses[at + 9] === q._w;
    }
    if (same) continue;
    moved = true;
    // Motion inside a sealed box requires the individual leaves.
    if (sealed[i]) {
      invalidateVisualBounds(node.parent);
      return true;
    }
    writePose(node, poses, at);
    // A parent moving leaves every child's parent-space box intact.
    for (let j = partStart[i]; j < partStart[i + 1]; j++) fitPart(state, j);
  }
  return moved;
}

function writePose({ scale: s, position: p, quaternion: q }, poses, at) {
  poses[at] = s.x; poses[at + 1] = s.y; poses[at + 2] = s.z;
  poses[at + 3] = p.x; poses[at + 4] = p.y; poses[at + 5] = p.z;
  poses[at + 6] = q._x; poses[at + 7] = q._y; poses[at + 8] = q._z; poses[at + 9] = q._w;
}

function localMatrix(node) {
  return node.matrixAutoUpdate
    ? new THREE.Matrix4().compose(node.position, node.quaternion, node.scale)
    : node.matrix.clone();
}

const _step = new THREE.Matrix4(), _fitted = new THREE.Matrix4();
const _box = new THREE.Box3(), _sphere = new THREE.Sphere();
const _point = new THREE.Vector3();

const localStep = node => node.matrixAutoUpdate
  ? _step.compose(node.position, node.quaternion, node.scale) : node.matrix;

// Every ship that sways asks for this each frame, so it writes a shared matrix. Read it before the next call.
function fittedMatrix(root, node) {
  _fitted.identity();
  for (; node && node !== root; node = node.parent) _fitted.premultiply(localStep(node));
  return _fitted.premultiply(_step.makeScale(root.scale.x, root.scale.y, root.scale.z));
}

function envelopePad(root, box, specs) {
  let pad = 0;
  for (const spec of specs) for (const entry of spec) {
    let reach = 0, scale = 1;
    for (const node of entry.nodes || []) {
      if (!node?.isObject3D) continue;
      const matrix = fittedMatrix(root, node);
      const p = _point.setFromMatrixPosition(matrix);
      const far = axis => Math.max(Math.abs(box.min[axis] - p[axis]), Math.abs(box.max[axis] - p[axis]));
      reach = Math.max(reach, Math.hypot(far('x'), far('y'), far('z')));
      scale = Math.max(scale, matrix.getMaxScaleOnAxis());
    }
    pad += reach * (entry.chordFactor || 0) + scale * (entry.tMax || 0);
  }
  return pad;
}

function collectEnvelope(root, tier, procedural, incoming = null) {
  const box = new THREE.Box3();
  const scratch = new THREE.Box3();
  collectCount++;
  const parts = [], partStart = [0];
  const specs = new Set();
  const live = [], nodes = [], sealed = [];
  let found = false, missing = false;
  function visit(node, matrix, covered, level) {
    nodes.push(node);
    sealed.push(covered);
    const data = node.userData;
    if (data.authoredMotionPadSpec) specs.add(data.authoredMotionPadSpec);
    if (data.authoredLod) {
      level = data.authoredLod;
      if (node === root || node.parent === root || node === incoming) tier = level;
    }
    // vfx.js submits Massline ribbons directly to the scene without frustum
    // culling. npcCableFx.js reuses one scratch sphere across links. Neither
    // publishes a per-hull sphere. Attached lines expose geometry.boundingSphere.
    const dynamic = node.geometry && (node.isLine || /cable|tether|massline|rope/i.test(node.name));
    if (dynamic) live.push(node);
    if (Object.hasOwn(data, 'packageBounds')) {
      const tiers = data.tierBounds;
      const bounds = tiers && Object.keys(tiers).length ? tiers[level] : data.packageBounds;
      if (!bounds) missing = true;
      else if (!covered) {
        found = true;
        scratch.setFromCenterAndSize(new THREE.Vector3().fromArray(bounds.center),
          new THREE.Vector3().fromArray(bounds.size));
        parts.push(makePart(node, scratch));
        box.union(scratch.applyMatrix4(matrix));
        covered = !modifiedPackages.has(node) && !data.mirroredPackage;
      }
    }
    if (!covered && !dynamic && node.geometry) {
      const source = node.isInstancedMesh ? node : node.geometry;
      if (!source.boundingBox) source.computeBoundingBox?.();
      if (source.boundingBox && !source.boundingBox.isEmpty()) {
        parts.push(makePart(node, source.boundingBox));
        box.union(scratch.copy(source.boundingBox).applyMatrix4(matrix));
      }
    }
    partStart.push(parts.length);
    for (const child of node.children) {
      // A sealed package already encloses its leaves. Only discover
      // subscriptions and motion owners below it, without multiplying a
      // second copy of the entire hierarchy's matrices.
      visit(child, covered ? matrix : localMatrix(child).premultiply(matrix), covered, level);
    }
  }
  const base = new THREE.Matrix4().makeScale(root.scale.x, root.scale.y, root.scale.z);
  if (incoming) visit(incoming, base.multiply(localMatrix(incoming)), false, tier);
  else visit(root, base, false, tier);
  if (missing || (!procedural && !found)) return null;
  // A procedural body may temporarily have no leaves between removal and
  // replacement. Keep its root subscribed even if a consult lands in the gap.
  if (box.isEmpty() && !live.length && !procedural) return null;
  for (const node of nodes) watch(node);
  const poses = new Float64Array(nodes.length * POSE_NUMBERS);
  for (let i = 0; i < nodes.length; i++) writePose(nodes[i], poses, i * POSE_NUMBERS);
  const axes = new Float64Array(parts.length * 12);
  const state = { root, parts, partStart, axes, specs, nodes, sealed, poses, live, procedural, tier, dirty: false };
  for (let i = 0; i < parts.length; i++) fitPart(state, i);
  updateEnvelope(state, box);
  return state;
}

function updateEnvelope(state, box) {
  const center = box.getCenter(_point).toArray();
  const size = box.getSize(_point).toArray();
  state.radius = Math.hypot(center[0], center[2]) + Math.hypot(size[0], size[2]) / 2;
  state.bounds = { center, size };
  state.pad = state.specs.size && !box.isEmpty() ? envelopePad(state.root, box, state.specs) : 0;
}

// The box in the part's parent space, kept as a centre and three half-axes.
// Folding the part's own pose into these once lets a swaying hull refit all
// its siblings without recomposing or multiplying a matrix for each one.
function makePart(node, box) {
  const { min, max } = box;
  return {
    node,
    x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2,
    hx: (max.x - min.x) / 2, hy: (max.y - min.y) / 2, hz: (max.z - min.z) / 2,
  };
}

function fitPart({ root, parts, axes }, index) {
  const { node, x, y, z, hx, hy, hz } = parts[index];
  const m = node === root ? _step.identity().elements : localStep(node).elements;
  const k = index * 12;
  axes[k] = m[0] * hx; axes[k + 1] = m[1] * hx; axes[k + 2] = m[2] * hx;
  axes[k + 3] = m[4] * hy; axes[k + 4] = m[5] * hy; axes[k + 5] = m[6] * hy;
  axes[k + 6] = m[8] * hz; axes[k + 7] = m[9] * hz; axes[k + 8] = m[10] * hz;
  axes[k + 9] = m[0] * x + m[4] * y + m[8] * z + m[12];
  axes[k + 10] = m[1] * x + m[5] * y + m[9] * z + m[13];
  axes[k + 11] = m[2] * x + m[6] * y + m[10] * z + m[14];
}

function halfExtent(a, k, x, y, z) {
  return Math.abs(a[k] * x + a[k + 1] * y + a[k + 2] * z)
       + Math.abs(a[k + 3] * x + a[k + 4] * y + a[k + 5] * z)
       + Math.abs(a[k + 6] * x + a[k + 7] * y + a[k + 8] * z);
}

function recomputeCheap(state) {
  const { root, parts, axes: a } = state;
  const { min, max } = _box.makeEmpty();
  let parent, m;
  for (let i = 0, k = 0; i < parts.length; i++, k += 12) {
    const part = parts[i];
    const owner = part.node === root ? root : part.node.parent;
    if (owner !== parent) m = fittedMatrix(root, parent = owner).elements;
    // A matrix-authored leaf can move independently of its TRS fields.
    if (!part.node.matrixAutoUpdate && part.node !== root) fitPart(state, i);
    const x = a[k + 9], y = a[k + 10], z = a[k + 11];
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12], hx = halfExtent(a, k, m[0], m[4], m[8]);
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13], hy = halfExtent(a, k, m[1], m[5], m[9]);
    const cz = m[2] * x + m[6] * y + m[10] * z + m[14], hz = halfExtent(a, k, m[2], m[6], m[10]);
    if (cx - hx < min.x) min.x = cx - hx;
    if (cx + hx > max.x) max.x = cx + hx;
    if (cy - hy < min.y) min.y = cy - hy;
    if (cy + hy > max.y) max.y = cy + hy;
    if (cz - hz < min.z) min.z = cz - hz;
    if (cz + hz > max.z) max.z = cz + hz;
  }
  updateEnvelope(state, _box);
  root.userData.visualBounds = state.bounds;
  state.mark.motionPad = state.pad;
}

function liveRadius(root, state) {
  let radius = state.radius + state.pad;
  for (const node of state.live) {
    const geometry = node.geometry;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const sphere = _sphere.copy(geometry.boundingSphere).applyMatrix4(fittedMatrix(root, node));
    radius = Math.max(radius, Math.hypot(sphere.center.x, sphere.center.z) + sphere.radius + state.pad);
  }
  return radius;
}

export function beginVisualHandoff(root, next, tier) {
  const old = currentEnvelope(root);
  const incoming = collectEnvelope(root, tier, false, next);
  if (old || incoming) handoffs.set(root, Math.max(handoffs.get(root) || 0,
    old ? liveRadius(root, old) : 0, incoming ? liveRadius(root, incoming) : 0));
}

export function installVisualBounds(root, procedural = false, tier = root.userData.wholeShipLodActiveLevel || 'lod0') {
  const data = root.userData;
  const previous = installed.get(root);
  const state = collectEnvelope(root, tier, procedural);
  handoffs.delete(root);
  if (!state) {
    if (previous) {
      installed.delete(root);
      delete data.convertedBounds;
      if (data.visualBounds === previous.bounds) {
        if (previous.original) data.visualBounds = previous.original;
        else delete data.visualBounds;
      }
    }
    return false;
  }
  state.original = previous && data.visualBounds === previous.bounds ? previous.original : data.visualBounds;
  installed.set(root, state);
  data.visualBounds = state.bounds;
  state.familyLevel = data.wholeShipLodActiveLevel;
  state.mark = data.convertedBounds = {
    tier: state.tier, motionPad: state.pad,
  };
  delete data.drawnCullRadius;
  delete data.drawnCullRadiusLru;
  delete data.drawnCullForceQueued;
  delete data.motionPadForceQueued;
  return true;
}

function currentEnvelope(root) {
  const state = installed.get(root);
  if (!state || handoffs.has(root)) return state;
  const tier = root.userData.wholeShipLodActiveLevel || state.tier;
  const moved = !state.dirty && partsMoved(state);
  if (state.dirty || root.userData.wholeShipLodActiveLevel !== state.familyLevel
      || root.userData.convertedBounds !== state.mark) {
    installVisualBounds(root, state.procedural, tier);
  } else if (moved) recomputeCheap(state);
  return installed.get(root);
}

const _drawnCullBox = new THREE.Box3();
const _motionPadBox = new THREE.Box3();
const _motionPadOrigin = new THREE.Vector3();
const _motionPadCorner = new THREE.Vector3();

/**
 * Farthest authored-motion excursion beyond the rest-pose envelope. The pad spec rides on
 * the entity root (attachAuthoredMotionDriver); each entry's subtree radius is measured in
 * world space at first query — after fit/scale mounts — so a pivot swinging an arm can't
 * draw past the committed envelope. Same-named LOD twin pivots max within a binding
 * (only one level draws); distinct bindings sum (nested pivots compose).
 */
function _measureMotionPad(data, spec) {
  let pad = 0;
  for (const entry of spec) {
    let reach = 0;
    for (const node of entry.nodes || []) {
      if (!node || node.isObject3D !== true) continue;
      _motionPadBox.setFromObject(node);
      if (_motionPadBox.isEmpty()) continue;
      node.getWorldPosition(_motionPadOrigin);
      for (let cx = 0; cx < 2; cx++) for (let cy = 0; cy < 2; cy++) for (let cz = 0; cz < 2; cz++) {
        _motionPadCorner.set(
          cx ? _motionPadBox.max.x : _motionPadBox.min.x,
          cy ? _motionPadBox.max.y : _motionPadBox.min.y,
          cz ? _motionPadBox.max.z : _motionPadBox.min.z,
        );
        const r = _motionPadCorner.distanceTo(_motionPadOrigin);
        if (r > reach) reach = r;
      }
    }
    pad += reach * (Number(entry.chordFactor) || 0) + (Number(entry.tMax) || 0);
  }
  data.__authoredMotionPad = pad;
  return pad;
}

function motionTravelPadFor(mesh) {
  const data = mesh && mesh.userData;
  const spec = data && data.authoredMotionPadSpec;
  if (!spec || !spec.length) return 0;
  const cached = data.__authoredMotionPad;
  if (typeof cached === 'number') return cached;
  // The first-consult subtree walk is unmetered — identical to the drawn-cull
  // miss it sits above. Once the pass remeasure budget is spent, queue the
  // pad measure on the same FIFO and serve the conservative estimate
  // (ΣtMax + chordFactor over the drawn-radius memo when one exists — the
  // over-serve direction) until the drain commits the real pad.
  if (_passRemeasureCount >= DRAWN_CULL_REMEASURE_PER_PASS) {
    if (data.motionPadForceQueued !== true) {
      data.motionPadForceQueued = true;
      _drawnCullForceRemeasure.push(mesh);
    }
    const knownRadius = (data.drawnCullRadius && data.drawnCullRadius.radius) || 0;
    let pad = 0;
    for (const entry of spec) {
      pad += (Number(entry.tMax) || 0) + (Number(entry.chordFactor) || 0) * knownRadius;
    }
    return pad;
  }
  _passRemeasureCount += 1;
  return _measureMotionPad(data, spec);
}

/**
 * Runtime motion graft onto an already-live row: measure the pad now, inside the
 * graft, instead of letting the row's next cull consult pay the first-mint walk
 * mid-pass. Only safe once the row's drawn-cull memo exists — the lazy measure
 * is load-bearing on rows still mid-mount (pre-fit world boxes are wrong), so a
 * mount-time attach stays lazy exactly as before.
 */
export function primeMotionTravelPad(mesh) {
  invalidateVisualBounds(mesh);
  if (installed.has(mesh)) return;
  const data = mesh && mesh.userData;
  if (!data || data.drawnCullRadius == null) return;
  motionTravelPadFor(mesh);
}

/**
 * True drawn reach for an authored root that carries no authored visualBounds: measure the
 * real envelope once and cache it on userData. station_helios draws 549x420 WU half-extents
 * against a 90 WU dock radius, so collision-proxied radii hide limbs that are still on the
 * glass. The stamp mirrors cameraClearanceBoxForMesh — field equality, never a per-call
 * string. A pending substrate (authoredAssetState not yet 'authored*') must not define the
 * size, so callers only reach this once the authored body has landed.
 */
// Interior subtree grafts (a grandchild splice under unchanged assetState /
// composition / lodLevel / direct-child-count) move none of the cache keys, so
// a continuously-visible row could keep a stale-large envelope forever. A
// cheap cadence bound re-measures periodically, jittered by mesh id so a scene
// of same-age roots doesn't expire on one frame.
const DRAWN_CULL_REMEASURE_CALLS = 600;
// Composition/lod oscillation (level A→B→A across camera churn) invalidates
// the single memo record every flip, and each miss pays Box3.setFromObject
// O(subtree) inside the per-slot cull test — landing exactly on transition
// frames. A tiny per-mesh LRU of recent key→radius pairs absorbs the flip
// pattern so only genuinely-new compositions measure. The composite-key domain
// (assetState x compositionId x lodLevel x childCount) runs ~3-6 keys on a
// demoting hull, so 8 covers a full LOD descent plus authored-state flips.
const DRAWN_CULL_LRU_SIZE = 8;
// Same-age fleets re-measure in near-lockstep once the jitter window compresses
// under per-frame call fan-out — cap the Box3 walks a single syncEntityViews
// pass may pay; a denied row serves its stale radius and retries inside a few
// calls (the cadence exists to bound drift, not to promise a deadline).
const DRAWN_CULL_REMEASURE_PER_PASS = 4;
// An over-budget stale serve multiplies by this bias: a stale-small envelope
// short-culls a hull that grew, while stale-large only over-draws — the bias
// keeps the deferred serve strictly on the legal (over-draw) side.
const DRAWN_CULL_STALE_SERVE_BIAS = 1.15;
let _passRemeasureCount = 0;
// Post-cap forced walks ride a FIFO instead of falling straight to
// setFromObject: the jittered streak cap staggers which pass each cohort falls
// through, but every fall-through still paid an unbudgeted O(subtree) walk.
// Queued rows keep serving their stale-biased envelope (the legal over-draw
// direction) and drain ≤DRAWN_CULL_REMEASURE_PER_PASS per pass — the staleness
// bound becomes cap + ceil(queue/K) passes, still a hard bound.
const _drawnCullForceRemeasure = [];
const _drainNow = () => (typeof performance !== 'undefined' && typeof performance.now === 'function'
  ? performance.now() : Date.now());
// Each drained row pays one Box3.setFromObject subtree walk — a populated FIFO
// used to stack up to PER_PASS unbudgeted walks atomically at every pass head.
// Bound the burst inside ~1 ms (always ≥1 row so the queue can't starve) and
// hand the caller's paced ledger the measured spend.
export function resetDrawnCullPassBudget(debitSpend) {
  let spent = 0;
  let rows = 0;
  // The unconditional one-row floor shares the storm-frame pathology the
  // forced ledger exists for: skip the whole drain while BOTH wallets are
  // spent — queued rows keep serving the stale-biased envelope (the legal
  // over-draw direction) and the drain resumes next pass, so the starvation
  // bound stretches by a pass rather than stacking a walk on a spent frame.
  const forcedRun = pacedFrameSpend() >= PACED_FRAME_BUDGET_MS;
  if (forcedRun && forcedFrameSpend() >= FORCED_FRAME_BUDGET_MS) {
    _passRemeasureCount = 0;
    return;
  }
  const drainStart = _drainNow();
  const deadline = drainStart + 1;
  while (_drawnCullForceRemeasure.length && spent < DRAWN_CULL_REMEASURE_PER_PASS
      && (rows === 0 || _drainNow() < deadline)) {
    rows += 1;
    const mesh = _drawnCullForceRemeasure.shift();
    const data = mesh && mesh.userData;
    // Rows whose mesh parked (unparented) or had the queue stamp cleared drop —
    // they are not being culled this pass and re-queue on their next consult.
    const wantsRadius = !!(data && data.drawnCullForceQueued === true);
    const wantsPad = !!(data && data.motionPadForceQueued === true
      && data.__authoredMotionPad == null);
    if (!mesh || mesh.isObject3D !== true || !mesh.parent || !data
        || (!wantsRadius && !wantsPad)) {
      if (data) { data.drawnCullForceQueued = false; data.motionPadForceQueued = false; }
      continue;
    }
    data.drawnCullForceQueued = false;
    data.motionPadForceQueued = false;
    if (wantsPad) {
      // Queued motion-pad first-consult: same unmetered subtree walk, drained
      // under the same budget — commits the real pad, no radius memo update.
      const padSpec = data.authoredMotionPadSpec;
      _measureMotionPad(data, Array.isArray(padSpec) ? padSpec : []);
      spent += 1;
      continue;
    }
    _drawnCullBox.setFromObject(mesh);
    let radius = 0;
    if (!_drawnCullBox.isEmpty()) {
      const b = _drawnCullBox;
      const px = mesh.position ? mesh.position.x : 0;
      const pz = mesh.position ? mesh.position.z : 0;
      radius = Math.max(
        Math.hypot(b.min.x - px, b.min.z - pz),
        Math.hypot(b.min.x - px, b.max.z - pz),
        Math.hypot(b.max.x - px, b.min.z - pz),
        Math.hypot(b.max.x - px, b.max.z - pz),
      );
    }
    const rec = data.drawnCullRadius || (data.drawnCullRadius = {});
    // A key move while the row sat queued (composition flip mid-storm): the
    // consult path stashes the outgoing key to the LRU before rewriting, but
    // only on a consult — a drain firing first would overwrite the stored key
    // and lose the remembered envelope. Same stash grammar as the consult.
    const nextAssetState = data.authoredAssetState || '';
    const nextCompositionId = data.authoredCompositionId || '';
    const nextLodLevel = data.wholeShipLodActiveLevel || '';
    const nextChildCount = mesh.children ? mesh.children.length : 0;
    if (rec.radius != null
        && (rec.assetState !== nextAssetState || rec.compositionId !== nextCompositionId
          || rec.lodLevel !== nextLodLevel || rec.childCount !== nextChildCount)) {
      const lru = data.drawnCullRadiusLru || (data.drawnCullRadiusLru = new Map());
      const outKey = rec.assetState + '|' + rec.compositionId + '|'
        + rec.lodLevel + '|' + rec.childCount;
      lru.delete(outKey);
      lru.set(outKey, rec.radius);
      while (lru.size > DRAWN_CULL_LRU_SIZE) lru.delete(lru.keys().next().value);
    }
    rec.assetState = nextAssetState;
    rec.compositionId = data.authoredCompositionId || '';
    rec.lodLevel = data.wholeShipLodActiveLevel || '';
    rec.childCount = mesh.children ? mesh.children.length : 0;
    rec.calls = 0;
    rec.radius = radius;
    data.drawnCullDefers = 0;
    spent += 1;
  }
  _passRemeasureCount = spent;
  const drainedMs = _drainNow() - drainStart;
  if (drainedMs > 0 && typeof debitSpend === 'function') debitSpend(drainedMs);
  if (drainedMs > 0 && forcedRun && typeof debitSpend !== 'function') noteForcedFrameSpend(drainedMs);
}

function drawnCullRadiusForMesh(mesh) {
  const data = mesh && mesh.userData;
  if (!data || mesh.isObject3D !== true || !_drawnCullBox) return 0;
  const assetState = data.authoredAssetState || '';
  const compositionId = data.authoredCompositionId || '';
  const lodLevel = data.wholeShipLodActiveLevel || '';
  const childCount = mesh.children ? mesh.children.length : 0;
  const cached = data.drawnCullRadius;
  if (cached && cached.assetState === assetState && cached.compositionId === compositionId
    && cached.lodLevel === lodLevel && cached.childCount === childCount
    && ++cached.calls < DRAWN_CULL_REMEASURE_CALLS + ((mesh.id | 0) & 63)) {
    return cached.radius;
  }
  // Key moved (or cadence expired): before paying the Box3 walk, serve a
  // radius this exact key already measured. Only meaningful when the memo
  // holds a different key — a cadence expiry must re-measure regardless.
  const keyMoved = !(cached && cached.assetState === assetState
    && cached.compositionId === compositionId && cached.lodLevel === lodLevel
    && cached.childCount === childCount);
  if (keyMoved) {
    const lru = data.drawnCullRadiusLru || (data.drawnCullRadiusLru = new Map());
    const lruKey = assetState + '|' + compositionId + '|' + lodLevel + '|' + childCount;
    // Stash the outgoing key BEFORE consulting: the hit path returns early, so
    // a stash placed after the consult leaves the flipped-away key uncached —
    // the dominant A->B->A oscillation then re-measures every B-leg. keyMoved
    // guarantees the outgoing key differs from the incoming one.
    if (cached && cached.radius != null) {
      const outKey = cached.assetState + '|' + cached.compositionId + '|' + cached.lodLevel + '|' + cached.childCount;
      lru.delete(outKey);
      lru.set(outKey, cached.radius);
      while (lru.size > DRAWN_CULL_LRU_SIZE) lru.delete(lru.keys().next().value);
    }
    const hit = lru.get(lruKey);
    if (hit != null) {
      const rec = cached || (data.drawnCullRadius = {});
      rec.assetState = assetState;
      rec.compositionId = compositionId;
      rec.lodLevel = lodLevel;
      rec.childCount = childCount;
      // A restored radius is already stale — halve the cadence window so the
      // next re-measure bounds its drift instead of granting a fresh cycle.
      rec.calls = DRAWN_CULL_REMEASURE_CALLS >> 1;
      rec.radius = hit;
      data.drawnCullDefers = 0;
      data.drawnCullForceQueued = false;
      // Refresh recency — the Map iterates in insertion order.
      lru.delete(lruKey);
      lru.set(lruKey, hit);
      return hit;
    }
  }
  // A key-moved miss past the pass budget used to pay the Box3 walk anyway —
  // a one-way fleet LOD descent mints a fresh key per hull and stacks N fat
  // walks inside the busiest pass. Serve the largest radius this mesh has
  // ever measured instead (max-ever is the only legal direction: a demoted
  // hull over-draws transiently, a promoted hull can never under-cull) and
  // retry the real measure next pass — the memo keeps the outgoing key so the
  // miss re-enters the same path. A never-measured row has nothing honest to
  // serve: it still pays the walk.
  if (keyMoved && _passRemeasureCount >= DRAWN_CULL_REMEASURE_PER_PASS) {
    // Largest radius the LRU window still knows — max-over-LRU decays a
    // lod0-era envelope once a descent's keys age out, where the max-ever
    // field would hold it through a whole sustained key-move storm.
    let known = (cached && cached.radius) || 0;
    const lru = data.drawnCullRadiusLru;
    if (lru) for (const value of lru.values()) { if (value > known) known = value; }
    // Same over-serve bias as the cadence branch — a never-measured-larger
    // composition must not under-cull for the deferred pass.
    // Stale-serve is conservative only against measured history: a fresh key
    // whose true envelope is LARGER than every remembered one under-culls on
    // the stale envelope — a pop-out, the illegal direction. Bound the streak
    // so a sustained over-budget window can't serve a wrong envelope forever.
    // The cap jitters by mesh id so streaks minted in one burst exhaust across
    // different passes — a synchronized cliff would re-stack every forced walk
    // into a single presented pass.
    const defers = (data.drawnCullDefers = (data.drawnCullDefers || 0) + 1);
    if (known > 0 && defers <= (2 + (mesh.id & 3))) return known * DRAWN_CULL_STALE_SERVE_BIAS;
    // Past the cap: queue the forced walk on the per-pass FIFO and keep serving
    // the stale envelope while it waits — the jittered cap used to hand every
    // exhausted cohort straight to setFromObject, re-stacking ~N/4 unbudgeted
    // walks inside each jitter group's pass. A never-measured row has nothing
    // honest to serve: it still pays the walk inline.
    if (known > 0) {
      if (data.drawnCullForceQueued !== true) {
        data.drawnCullForceQueued = true;
        _drawnCullForceRemeasure.push(mesh);
      }
      return known * DRAWN_CULL_STALE_SERVE_BIAS;
    }
  }
  // Cadence-expiry re-measures defer past the pass budget (a key-moved row
  // still pays — its incoming key owns no stale radius to serve).
  if (!keyMoved && cached && _passRemeasureCount >= DRAWN_CULL_REMEASURE_PER_PASS) {
    const defers = (data.drawnCullDefers = (data.drawnCullDefers || 0) + 1);
    if (defers <= (2 + (mesh.id & 3))) {
      cached.calls -= 8;
      return cached.radius * DRAWN_CULL_STALE_SERVE_BIAS;
    }
    // Same jittered streak cap — past it the row still owns an honest stale
    // envelope, so queue the re-measure and keep serving (a zero/never-measured
    // radius can't over-serve: it walks).
    if (cached.radius > 0) {
      if (data.drawnCullForceQueued !== true) {
        data.drawnCullForceQueued = true;
        _drawnCullForceRemeasure.push(mesh);
      }
      return cached.radius * DRAWN_CULL_STALE_SERVE_BIAS;
    }
  }
  _passRemeasureCount += 1;
  _drawnCullBox.setFromObject(mesh);
  let radius = 0;
  if (!_drawnCullBox.isEmpty()) {
    const b = _drawnCullBox;
    const px = mesh.position ? mesh.position.x : 0;
    const pz = mesh.position ? mesh.position.z : 0;
    // Farthest XZ corner from the root's own position — the body may sit off-centre.
    radius = Math.max(
      Math.hypot(b.min.x - px, b.min.z - pz),
      Math.hypot(b.min.x - px, b.max.z - pz),
      Math.hypot(b.max.x - px, b.min.z - pz),
      Math.hypot(b.max.x - px, b.max.z - pz),
    );
  }
  const rec = cached || (data.drawnCullRadius = {});
  rec.assetState = assetState;
  rec.compositionId = compositionId;
  rec.lodLevel = lodLevel;
  rec.childCount = childCount;
  rec.calls = 0;
  rec.radius = radius;
  data.drawnCullDefers = 0;
  data.drawnCullForceQueued = false;
  return radius;
}

/**
 * Commit-window stamp: measure the drawn envelope + authored-motion pad inside
 * the paced authored-commit tail (which already walks the subtree off the
 * presented pass) so the first in-frame cull consult hits the memo instead of
 * paying Box3.setFromObject inside syncEntityViews. Stamps under the
 * caller-visible key — a later wholeShipLodActiveLevel mint re-keys, and the
 * family install stamps again under the real level. The pad consult feeds both
 * radius paths, so it stamps unconditionally; bounds-carrying rows never reach
 * the drawn-radius memo, so their envelope walk is skipped.
 */
export function primeDrawnCullStamps(mesh) {
  const data = mesh && mesh.userData;
  if (!data || mesh.isObject3D !== true || !_drawnCullBox) return;
  if (currentEnvelope(mesh)) return;
  motionTravelPadFor(mesh);
  const hull = data.hull;
  if ((hull && hull.userData && hull.userData.visualBounds) || data.visualBounds) return;
  _drawnCullBox.setFromObject(mesh);
  let radius = 0;
  if (!_drawnCullBox.isEmpty()) {
    const b = _drawnCullBox;
    const px = mesh.position ? mesh.position.x : 0;
    const pz = mesh.position ? mesh.position.z : 0;
    radius = Math.max(
      Math.hypot(b.min.x - px, b.min.z - pz),
      Math.hypot(b.min.x - px, b.max.z - pz),
      Math.hypot(b.max.x - px, b.min.z - pz),
      Math.hypot(b.max.x - px, b.max.z - pz),
    );
  }
  const rec = data.drawnCullRadius || (data.drawnCullRadius = {});
  rec.assetState = data.authoredAssetState || '';
  rec.compositionId = data.authoredCompositionId || '';
  rec.lodLevel = data.wholeShipLodActiveLevel || '';
  rec.childCount = mesh.children ? mesh.children.length : 0;
  rec.calls = 0;
  rec.radius = radius;
  data.drawnCullDefers = 0;
  data.drawnCullForceQueued = false;
}

/** Use authored XZ bounds for view culling without changing gameplay/collision radius. */
export function entityVisualCullRadius(entity, mesh = null) {
  const presence = Math.max(entityPresenceRadius(entity), handoffs.get(mesh) || 0);
  const data = mesh && mesh.userData;
  const state = currentEnvelope(mesh);
  if (state) return Math.max(presence, liveRadius(mesh, state));
  const pad = motionTravelPadFor(mesh);
  const hull = data && data.hull;
  const bounds = hull && hull.userData && hull.userData.visualBounds
    || data && data.visualBounds;
  const size = bounds && bounds.size;
  if (Array.isArray(size)) {
    const x = Math.max(0, Number(size[0]) || 0);
    const z = Math.max(0, Number(size[2]) || 0);
    // Envelope stamps can sit off-origin (a composed body's far parts extend past the
    // authored center); the cull radius must reach the far edge, not just half the size.
    const center = bounds.center;
    const cx = Array.isArray(center) ? Number(center[0]) || 0 : 0;
    const cz = Array.isArray(center) ? Number(center[2]) || 0 : 0;
    return Math.max(presence, Math.hypot(cx, cz) + Math.hypot(x, z) * 0.5 + pad);
  }
  if (data && String(data.authoredAssetState || '').startsWith('authored')) {
    return Math.max(presence, drawnCullRadiusForMesh(mesh) + pad);
  }
  return Math.max(presence, pad);
}
