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
// Installed bodies carry their own handoff. Only a first mount can have
// a pending package without an outgoing fit.
const firstHandoffs = new WeakMap();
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

// Three's position, scale and quaternion are stable objects. Read them from
// uniformly shaped rows rather than looking them up on many kinds of mesh,
// wrapper and socket at every visibility and pointer consult. No pose setters.
const POSE_NUMBERS = 12;

function poseSource(node, first = 0, end = 0, sealed = false) {
  return { node, s: node.scale, p: node.position, q: node.quaternion, first, end, sealed };
}

function sameComponents({ s, p, q }, a, k) {
  return a[k] === s.x && a[k + 1] === s.y && a[k + 2] === s.z
    && a[k + 3] === p.x && a[k + 4] === p.y && a[k + 5] === p.z
    && a[k + 6] === q._x && a[k + 7] === q._y && a[k + 8] === q._z && a[k + 9] === q._w;
}

function sameMatrix(a, k, m) {
  return a[k] === m[0] && a[k + 1] === m[1] && a[k + 2] === m[2]
    && a[k + 3] === m[4] && a[k + 4] === m[5] && a[k + 5] === m[6]
    && a[k + 6] === m[8] && a[k + 7] === m[9] && a[k + 8] === m[10]
    && a[k + 9] === m[12] && a[k + 10] === m[13] && a[k + 11] === m[14];
}

function writePose(row, a, k) {
  if (!row.node.matrixAutoUpdate) {
    const m = row.node.matrix.elements;
    a[k] = m[0]; a[k + 1] = m[1]; a[k + 2] = m[2];
    a[k + 3] = m[4]; a[k + 4] = m[5]; a[k + 5] = m[6];
    a[k + 6] = m[8]; a[k + 7] = m[9]; a[k + 8] = m[10];
    a[k + 9] = m[12]; a[k + 10] = m[13]; a[k + 11] = m[14];
  } else {
    const { s, p, q } = row;
    a[k] = s.x; a[k + 1] = s.y; a[k + 2] = s.z;
    a[k + 3] = p.x; a[k + 4] = p.y; a[k + 5] = p.z;
    a[k + 6] = q._x; a[k + 7] = q._y; a[k + 8] = q._z; a[k + 9] = q._w;
  }
}

// Matrix-driven parts form a dense prefix. Crossing its boundary only
// swaps two pose snapshots. Part indices and fitting order stay put.
function movePose({ rows, poses }, from, to) {
  const row = rows[from];
  if (from !== to) {
    rows[from] = rows[to];
    rows[to] = row;
    writePose(rows[from], poses, 3 + from * POSE_NUMBERS);
  }
  writePose(row, poses, 3 + to * POSE_NUMBERS);
}

function changedPose(state, index, wasManual) {
  const { matrixNodes, rows, poses } = state;
  const row = rows[index], at = 3 + index * POSE_NUMBERS;
  if (wasManual !== !row.node.matrixAutoUpdate) {
    // Hiding and restoring a subtree can change the source of a pose.
    // Switching sources alone must not unseal a stationary package.
    const local = _step.compose(row.p, row.q, row.s);
    const same = wasManual ? sameMatrix(poses, at, local.elements)
      : sameComponents(row, poses, at) && local.equals(row.node.matrix);
    if (wasManual) {
      const last = matrixNodes.length - 1;
      movePose(state, index, last);
      matrixNodes[index] = matrixNodes[last];
      matrixNodes.pop();
    } else {
      movePose(state, index, matrixNodes.length);
      matrixNodes.push(row.node);
    }
    if (same) return false;
  } else writePose(row, poses, at);
  // Unseal every moved package before collecting. A sibling can change
  // on the same update and would otherwise be stamped at the new pose
  // while retaining its old package box.
  if (row.sealed) invalidateVisualBounds(row.node.parent);
  else {
    // A parent moving leaves every child's parent-space box intact.
    for (let j = row.first; j < row.end; j++) fitPart(state, j);
  }
  return true;
}

function partsMoved(state) {
  const { rows, poses, root, matrixNodes } = state;
  // Bounds are kept about the root. Its rigid world pose never touches them.
  const s = root.scale;
  let moved = poses[0] !== s.x || poses[1] !== s.y || poses[2] !== s.z;
  if (moved) { poses[0] = s.x; poses[1] = s.y; poses[2] = s.z; }
  if (!partsDue(state)) return moved;
  partScans++;
  // Scan outward from the original boundary. A source switch exchanges
  // the current row with one already checked, never an unseen sibling.
  // Frozen parts read their live matrix without loading a component row.
  const firstLive = matrixNodes.length;
  for (let i = firstLive - 1, at = 3 + i * POSE_NUMBERS; i >= 0; i--, at -= POSE_NUMBERS) {
    const node = matrixNodes[i];
    if (!node.matrixAutoUpdate && sameMatrix(poses, at, node.matrix.elements)) continue;
    if (changedPose(state, i, true)) moved = true;
  }
  for (let i = firstLive, at = 3 + i * POSE_NUMBERS; i < rows.length; i++, at += POSE_NUMBERS) {
    const row = rows[i];
    if (row.node.matrixAutoUpdate && sameComponents(row, poses, at)) continue;
    if (changedPose(state, i, false)) moved = true;
  }
  state.checked = picture;
  state.still = moved ? 0 : state.still + 1;
  return moved;
}

// A new model, a detail level or an added part arrives as an event. Only a
// part's own motion has to be looked for, and one look serves everybody who
// asks during the same picture. A body whose parts have rested for eight
// looks is looked at every fourth picture, a different quarter of them each time.
// Zero until the first drawing pass, so a caller outside the game always looks.
let picture = 0, partScans = 0;
export function visualPartScanCount() { return partScans; }

function partsDue({ checked, still, root }) {
  const since = picture - checked;
  if (!picture || still < 8) return !picture || since !== 0;
  return since >= 4 || (since > 0 && ((picture + root.id) & 3) === 0);
}

const _step = new THREE.Matrix4(), _fitted = new THREE.Matrix4();
const _box = new THREE.Box3(), _sphere = new THREE.Sphere();
const _point = new THREE.Vector3();

const localStep = node => node.matrixAutoUpdate
  ? _step.compose(node.position, node.quaternion, node.scale) : node.matrix;

// Every ship that sways asks for this each frame, so it writes a shared matrix. Read it before the next call.
function fittedMatrix(root, node, stop = root) {
  _fitted.identity();
  for (; node && node !== stop; node = node.parent) _fitted.premultiply(localStep(node));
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
      const { min, max } = box;
      reach = Math.max(reach, Math.hypot(
        Math.max(Math.abs(min.x - p.x), Math.abs(max.x - p.x)),
        Math.max(Math.abs(min.y - p.y), Math.abs(max.y - p.y)),
        Math.max(Math.abs(min.z - p.z), Math.abs(max.z - p.z)),
      ));
      scale = Math.max(scale, matrix.getMaxScaleOnAxis());
    }
    pad += reach * (entry.chordFactor || 0) + scale * (entry.tMax || 0);
  }
  return pad;
}

function collectEnvelope(root, tier, procedural, incoming = null) {
  collectCount++;
  const parts = [], rows = [];
  const specs = new Set();
  const live = [], nodes = [], empty = [];
  let found = false, missing = false;
  function visit(node, covered, level) {
    const first = parts.length, sealed = covered;
    nodes.push(node);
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
        const [x, y, z] = bounds.center, [w, h, d] = bounds.size;
        parts.push({ node, x, y, z, hx: w / 2, hy: h / 2, hz: d / 2 });
        covered = !modifiedPackages.has(node) && !data.mirroredPackage;
      }
    }
    if (!covered && !dynamic && node.geometry) {
      const source = node.isInstancedMesh ? node : node.geometry;
      if (!source.boundingBox) source.computeBoundingBox?.();
      if (source.boundingBox && !source.boundingBox.isEmpty()) {
        parts.push(makePart(node, source.boundingBox));
      }
    }
    const end = parts.length;
    // Empty sockets and lights still need their graft listeners. Only
    // geometry and the paths to it normally affect the fitted envelope.
    let needed = !!node.geometry || first !== end;
    for (const child of node.children) if (visit(child, covered, level)) needed = true;
    if (node !== root && !incoming) {
      if (needed) rows.push(poseSource(node, first, end, sealed));
      else empty.push(node);
    }
    return needed;
  }
  visit(incoming || root, false, tier);
  if (missing || (!procedural && !found)) return null;
  // A procedural body may temporarily have no leaves between removal and
  // replacement. Keep its root subscribed even if a consult lands in the gap.
  if (!parts.length && !live.length && !procedural) return null;
  for (const node of nodes) watch(node);
  // A motion spec may refer to a bare pivot in a different branch. Include
  // its path even when the spec occurs later in traversal order.
  if (specs.size && empty.length) {
    const pending = new Set(empty);
    for (const spec of specs) for (const entry of spec) for (let node of entry.nodes || []) {
      while (pending.delete(node)) {
        rows.push(poseSource(node));
        node = node.parent;
      }
    }
  }
  const poses = new Float64Array(3 + rows.length * POSE_NUMBERS);
  root.scale.toArray(poses);
  const axes = new Float64Array(parts.length * 12);
  const state = { root, parts, axes, specs, rows, poses, matrixNodes: [], live, procedural, tier, dirty: false, handoff: null,
    checked: picture, still: 0 };
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.node.matrixAutoUpdate) writePose(row, poses, 3 + i * POSE_NUMBERS);
    else {
      movePose(state, i, state.matrixNodes.length);
      state.matrixNodes.push(row.node);
    }
  }
  // The incoming model may still belong to a preview scene. Stop at its
  // current parent so preview transforms never enter the destination fit.
  refitEnvelope(state, true, incoming ? incoming.parent : root);
  return state;
}

// Rotating a tall part can carry its upper corner outside the XZ footprint.
// Measure once when the fitted box changes, alongside the table radius.
function cameraReach(center, size) {
  const x = Math.abs(center?.[0] || 0) + (size[0] || 0) * 0.5;
  const y = Math.abs(center?.[1] || 0) + (size[1] || 0) * 0.5;
  const z = Math.abs(center?.[2] || 0) + (size[2] || 0) * 0.5;
  return Math.sqrt(x * x + y * y + z * z);
}

function updateEnvelope(state, box) {
  const { center, size } = state.bounds ||= { center: [], size: [] };
  box.getCenter(_point).toArray(center);
  box.getSize(_point).toArray(size);
  state.radius = Math.hypot(center[0], center[2]) + Math.hypot(size[0], size[2]) / 2;
  state.pad = state.specs.size && !box.isEmpty() ? envelopePad(state.root, box, state.specs) : 0;
  state.cameraRadius = state.fixedReach = cameraReach(center, size) + state.pad;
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

function refitEnvelope(state, first = false, stop = state.root) {
  const { root, parts, axes: a } = state;
  const { min, max } = _box.makeEmpty();
  let parent = null, m = null, aligned = false;
  for (let i = 0, k = 0; i < parts.length; i++, k += 12) {
    const part = parts[i];
    const owner = part.node === root ? root : part.node.parent;
    if (owner !== parent || !m) {
      m = fittedMatrix(root, parent = owner, stop).elements;
      aligned = m[1] === 0 && m[2] === 0 && m[4] === 0 && m[6] === 0 && m[8] === 0 && m[9] === 0;
    }
    if (first) fitPart(state, i);
    const x = a[k + 9], y = a[k + 10], z = a[k + 11];
    let cx, cy, cz, hx, hy, hz;
    if (aligned) {
      // A translated or scaled parent leaves the child's three half-axes
      // independent. Scale each term before summing, even for mirrored fits.
      cx = m[0] * x + m[12]; cy = m[5] * y + m[13]; cz = m[10] * z + m[14];
      hx = Math.abs(a[k] * m[0]) + Math.abs(a[k + 3] * m[0]) + Math.abs(a[k + 6] * m[0]);
      hy = Math.abs(a[k + 1] * m[5]) + Math.abs(a[k + 4] * m[5]) + Math.abs(a[k + 7] * m[5]);
      hz = Math.abs(a[k + 2] * m[10]) + Math.abs(a[k + 5] * m[10]) + Math.abs(a[k + 8] * m[10]);
    } else {
      cx = m[0] * x + m[4] * y + m[8] * z + m[12]; hx = halfExtent(a, k, m[0], m[4], m[8]);
      cy = m[1] * x + m[5] * y + m[9] * z + m[13]; hy = halfExtent(a, k, m[1], m[5], m[9]);
      cz = m[2] * x + m[6] * y + m[10] * z + m[14]; hz = halfExtent(a, k, m[2], m[6], m[10]);
    }
    if (cx - hx < min.x) min.x = cx - hx;
    if (cx + hx > max.x) max.x = cx + hx;
    if (cy - hy < min.y) min.y = cy - hy;
    if (cy + hy > max.y) max.y = cy + hy;
    if (cz - hz < min.z) min.z = cz - hz;
    if (cz + hz > max.z) max.z = cz + hz;
  }
  updateEnvelope(state, _box);
  if (!first) {
    root.userData.visualBounds = state.bounds;
    state.mark.motionPad = state.pad;
  }
}

function liveRadius(root, state) {
  let radius = state.radius + state.pad;
  if (!state.live.length) return radius;
  let reach = state.fixedReach;
  for (const node of state.live) {
    const geometry = node.geometry;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const sphere = _sphere.copy(geometry.boundingSphere).applyMatrix4(fittedMatrix(root, node));
    radius = Math.max(radius, Math.hypot(sphere.center.x, sphere.center.z) + sphere.radius + state.pad);
    reach = Math.max(reach, sphere.center.length() + sphere.radius + state.pad);
  }
  state.cameraRadius = reach;
  return radius;
}

export function beginVisualHandoff(root, next, tier) {
  const old = currentEnvelope(root);
  const incoming = collectEnvelope(root, tier, false, next);
  if (!old && !incoming) return;
  const last = old ? old.handoff : firstHandoffs.get(root);
  const handoff = {
    radius: Math.max(last?.radius || 0, old ? liveRadius(root, old) : 0, incoming ? liveRadius(root, incoming) : 0),
    cameraRadius: Math.max(last?.cameraRadius || 0, old?.cameraRadius || 0, incoming?.cameraRadius || 0),
  };
  if (old) old.handoff = handoff;
  else firstHandoffs.set(root, handoff);
}

export function installVisualBounds(root, procedural = false, tier = root.userData.wholeShipLodActiveLevel || 'lod0') {
  const data = root.userData;
  const previous = installed.get(root);
  const state = collectEnvelope(root, tier, procedural);
  firstHandoffs.delete(root);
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
  if (!state || state.handoff) return state;
  const moved = !state.dirty && partsMoved(state);
  const data = root.userData;
  if (state.dirty || data.wholeShipLodActiveLevel !== state.familyLevel
      || data.convertedBounds !== state.mark) {
    installVisualBounds(root, state.procedural, data.wholeShipLodActiveLevel || state.tier);
    return installed.get(root);
  } else if (moved) refitEnvelope(state);
  return state;
}

const _drawnCullBox = new THREE.Box3();
const _motionPadBox = new THREE.Box3();
const _motionPadOrigin = new THREE.Vector3();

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
      // A box's farthest corner takes the farther endpoint on each
      // independent axis. Match Vector3.distanceTo's squared sum.
      const { min, max } = _motionPadBox;
      const x = farEdge(min.x, max.x, _motionPadOrigin.x);
      const y = farEdge(min.y, max.y, _motionPadOrigin.y);
      const z = farEdge(min.z, max.z, _motionPadOrigin.z);
      const r = Math.sqrt(x * x + y * y + z * z);
      if (r > reach) reach = r;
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
  picture++;
  _passRemeasureCount = 0;
  if (!_drawnCullForceRemeasure.length) return;
  let spent = 0;
  let rows = 0;
  // The unconditional one-row floor shares the storm-frame pathology the
  // forced ledger exists for: skip the whole drain while BOTH wallets are
  // spent — queued rows keep serving the stale-biased envelope (the legal
  // over-draw direction) and the drain resumes next pass, so the starvation
  // bound stretches by a pass rather than stacking a walk on a spent frame.
  const forcedRun = pacedFrameSpend() >= PACED_FRAME_BUDGET_MS;
  if (forcedRun && forcedFrameSpend() >= FORCED_FRAME_BUDGET_MS) return;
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
    data.motionPadForceQueued = false;
    if (wantsPad) {
      // Each request has its own FIFO entry. A pending radius still
      // owns its entry when this mesh also needs its motion measured.
      const spec = data.authoredMotionPadSpec;
      _measureMotionPad(data, Array.isArray(spec) ? spec : []);
    } else {
      const cached = data.drawnCullRadius;
      if (cached?.radius != null && !sameShape(cached, data, mesh)) rememberRadius(data, cached);
      measureDrawnRadius(mesh, data);
    }
    spent += 1;
  }
  _passRemeasureCount = spent;
  const drainedMs = _drainNow() - drainStart;
  if (drainedMs > 0 && typeof debitSpend === 'function') debitSpend(drainedMs);
  if (drainedMs > 0 && forcedRun && typeof debitSpend !== 'function') noteForcedFrameSpend(drainedMs);
}

function farEdge(min, max, center) {
  return Math.max(Math.abs(min - center), Math.abs(max - center));
}

function sameShape(rec, data, mesh) {
  return rec.assetState === (data.authoredAssetState || '')
    && rec.compositionId === (data.authoredCompositionId || '')
    && rec.lodLevel === (data.wholeShipLodActiveLevel || '')
    && rec.childCount === (mesh.children?.length || 0);
}

function rememberRadius(data, rec) {
  const lru = data.drawnCullRadiusLru ||= new Map();
  const key = rec.assetState + '|' + rec.compositionId + '|' + rec.lodLevel + '|' + rec.childCount;
  lru.delete(key);
  lru.set(key, { radius: rec.radius, cameraRadius: rec.cameraRadius });
  while (lru.size > DRAWN_CULL_LRU_SIZE) lru.delete(lru.keys().next().value);
}

function stampDrawnRadius(mesh, data, radius, calls, cameraRadius) {
  const rec = data.drawnCullRadius ||= {};
  rec.assetState = data.authoredAssetState || '';
  rec.compositionId = data.authoredCompositionId || '';
  rec.lodLevel = data.wholeShipLodActiveLevel || '';
  rec.childCount = mesh.children?.length || 0;
  rec.calls = calls;
  rec.radius = radius;
  rec.cameraRadius = cameraRadius;
  data.drawnCullDefers = 0;
  data.drawnCullForceQueued = false;
  return radius;
}

// Both the paced mount and live misses measure the farthest XZ corner
// relative to the entity root, including an off-centre authored hull.
function measureDrawnRadius(mesh, data) {
  const box = _drawnCullBox.setFromObject(mesh);
  const p = mesh.position;
  const radius = box.isEmpty() ? 0 : Math.hypot(
    farEdge(box.min.x, box.max.x, p ? p.x : 0),
    farEdge(box.min.z, box.max.z, p ? p.z : 0),
  );
  const y = box.isEmpty() ? 0 : farEdge(box.min.y, box.max.y, p ? p.y : 0);
  return stampDrawnRadius(mesh, data, radius, 0, Math.sqrt(radius * radius + y * y));
}

function drawnCullRadiusForMesh(mesh) {
  const data = mesh?.userData;
  if (!data || mesh.isObject3D !== true) return 0;
  const cached = data.drawnCullRadius;
  const retained = cached && sameShape(cached, data, mesh);
  if (retained) {
    if (++cached.calls < DRAWN_CULL_REMEASURE_CALLS + ((mesh.id | 0) & 63)) return cached.radius;
  } else {
    // Save the outgoing key before looking for the incoming one. In an
    // A/B/A oscillation both measured shapes then survive the handoff.
    if (cached?.radius != null) rememberRadius(data, cached);
    const lru = data.drawnCullRadiusLru;
    if (lru?.size) {
      const key = (data.authoredAssetState || '') + '|' + (data.authoredCompositionId || '')
        + '|' + (data.wholeShipLodActiveLevel || '') + '|' + (mesh.children?.length || 0);
      const hit = lru.get(key);
      if (hit != null) {
        lru.delete(key);
        lru.set(key, hit);
        return stampDrawnRadius(mesh, data, hit.radius, DRAWN_CULL_REMEASURE_CALLS >> 1, hit.cameraRadius);
      }
    }
  }

  if (_passRemeasureCount >= DRAWN_CULL_REMEASURE_PER_PASS) {
    // A cadence expiry can use the current shape. During a refit defer
    // against the largest known envelope until the queued measure lands.
    let known = cached?.radius || 0;
    if (!retained && data.drawnCullRadiusLru) {
      for (const value of data.drawnCullRadiusLru.values()) {
        if (value.radius > known) known = value.radius;
      }
    }
    const defers = data.drawnCullDefers = (data.drawnCullDefers || 0) + 1;
    if (defers <= 2 + (mesh.id & 3)) {
      if (retained) cached.calls -= 8;
      if (retained || known > 0) return known * DRAWN_CULL_STALE_SERVE_BIAS;
    }
    if (known > 0) {
      if (data.drawnCullForceQueued !== true) {
        data.drawnCullForceQueued = true;
        _drawnCullForceRemeasure.push(mesh);
      }
      return known * DRAWN_CULL_STALE_SERVE_BIAS;
    }
  }

  // A new body with no measured envelope must always get its first fit.
  _passRemeasureCount++;
  return measureDrawnRadius(mesh, data);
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
  measureDrawnRadius(mesh, data);
}

// Before the first mesh, use the outer dimensions of the Verge props in
// machineVisuals. Rounded up in eighths of the construction radius. The
// star marker's needle stops growing at r=26 even on a larger arena plane.
const MACHINE_REACH = Object.freeze({
  __proto__: null,
  machine_pylon: 3.375, machine_monolith: 3.125, machine_spine: 1.125,
  machine_plate: 1.875, machine_vault: 1.625, machine_gate_ring: 1.625,
  machine_dock_arm: 1.25,
});

// launchTotemVfx: the base skirt reaches r=24.5 at y=-24. The raised
// column reaches r=5 at y=16+120, above the wider motes and floor plate.
// Winding narrows the beam and lowers the axle by at most 35.
const LAUNCH_TOTEM_REACH = 137;
const OLD_POST_REACH = 35;
function launchPostReach(kind, footprint) {
  return Math.max(footprint, kind === 'totem' ? LAUNCH_TOTEM_REACH : OLD_POST_REACH);
}

function unmountedReach(entity, footprint) {
  if (entity?.data?.launchPost) return launchPostReach(entity.data.launchPost, footprint);
  const id = entity?.data?.placeId;
  if (!id) return footprint;
  const factor = MACHINE_REACH[id];
  if (!factor && id !== 'machine_marker') return footprint;
  const r = Math.max(8, entity.data.scale ? entity.data.scale * 10 : entity.radius || 20);
  return Math.max(footprint, factor ? r * factor : Math.hypot(r * 1.43, Math.min(r, 26) * 2.06));
}

// Read the same fit that supplied footprint. The frustum alone needs full
// height. Neither the table bands nor the contact horizon grow with a mast.
export function visualCameraRadius(mesh, footprint, entity = null) {
  const data = mesh?.userData;
  if (!data) return unmountedReach(entity, footprint);
  const state = installed.get(mesh);
  const handoff = state ? state.handoff : firstHandoffs.get(mesh);
  if (handoff) return Math.max(footprint, handoff.cameraRadius);
  if (state) return Math.max(footprint, state.cameraRadius);
  const box = data.hull?.userData?.visualBounds || data.visualBounds;
  const size = box?.size;
  if (Array.isArray(size)) return Math.max(footprint, cameraReach(box.center, size) + motionTravelPadFor(mesh));
  const cached = data.drawnCullRadius;
  if (!cached) return data.launchPost ? launchPostReach(data.launchPost, footprint) : unmountedReach(entity, footprint);
  let reach = cached.cameraRadius || 0;
  if (data.drawnCullDefers) {
    if (data.drawnCullRadiusLru) {
      for (const row of data.drawnCullRadiusLru.values()) reach = Math.max(reach, row.cameraRadius);
    }
    reach *= DRAWN_CULL_STALE_SERVE_BIAS;
  }
  return Math.max(footprint, reach + motionTravelPadFor(mesh));
}

// A synchronous sweep can reuse both dimensions of a fit. The contact band
// takes the planar radius, while a pitched camera also needs vertical reach.
export function entityVisualCullRadius(entity, mesh = null, camera = null, slot = 0) {
  let presence = entityPresenceRadius(entity);
  const state = currentEnvelope(mesh);
  if (state) {
    const radius = Math.max(presence, liveRadius(mesh, state));
    if (camera) camera[slot] = state.handoff?.cameraRadius ?? state.cameraRadius;
    return state.handoff ? Math.max(radius, state.handoff.radius) : radius;
  }
  const data = mesh && mesh.userData;
  const handoff = firstHandoffs.get(mesh);
  if (handoff) presence = Math.max(presence, handoff.radius);
  if (camera) camera[slot] = handoff?.cameraRadius || 0;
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
    if (camera && !handoff) camera[slot] = cameraReach(center, size) + pad;
    const cx = Array.isArray(center) ? Number(center[0]) || 0 : 0;
    const cz = Array.isArray(center) ? Number(center[2]) || 0 : 0;
    return Math.max(presence, Math.hypot(cx, cz) + Math.hypot(x, z) * 0.5 + pad);
  }
  if (data && String(data.authoredAssetState || '').startsWith('authored')) {
    return Math.max(presence, drawnCullRadiusForMesh(mesh) + pad);
  }
  return Math.max(presence, pad);
}
