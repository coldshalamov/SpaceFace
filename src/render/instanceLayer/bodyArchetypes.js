// Body archetypes, step B1 of the lean frame: turn ONE exemplar of a crowd visual (the exact root
// the visual factory builds for an entity view today, never added to the scene) into the parts the
// instance layer registers.
//
//   buildBodyArchetype(build, spec, options) -> { ok, reason?, lods: [{ lod, parts, signature,
//        rootSignature, aliasOf }], hullRest, hullMotion, rootRest, contactShadowRadius, stats,
//        root }
//   buildBodyArchetypeSteps / inspectExemplarSteps / probeExemplarSteps are the same work as
//   generators that yield between probe rows, LODs and merges (always with every shared material
//   back at rest), so a load-time walk can hand the main thread back inside one body.
//
// What a part is
//   { geometry, material, localMatrix, banks, castShadow, receiveShadow, nodePath, roles, driven,
//     visibleAtRest, label, merged?, mergedFrom?, ownsGeometry? }
//   localMatrix is relative to the root, or to the hull node (root.userData.hull) when the leaf
//   sits under it, in which case banks:true and the per-member hull matrix goes between.
//   Every other leaf passes banks:false explicitly (the layer defaults banks to true).
//   The hull matrix is a full transform, not bank/pitch only: craft micro-motion writes the hull's
//   position (breath heave, recoil, flinch), rotation (bank, pitch, roll) and scale (shield
//   inhale) every frame. `hullMotion` records which of those channels a probe saw move. It is a
//   LOWER BOUND: the probe runs the per-frame drivers, not their event hooks (onDamage, onFire,
//   onImpact), so event-driven motion (shield-inhale scale, recoil, flinch) is not seen. Never use
//   these flags to drop a channel; the per-member hull matrix carries full TRS. The same blind
//   spot means a leaf moved ONLY by an event-driven driver reads static here.
//
// Driven parts are found by PROBING, not by name lists
//   Snapshot every node's local transform and visible flag and every leaf material's
//   emissive/emissiveIntensity/opacity/color/visible, then run every driver the per-entity frame
//   runs (updateRuntimeState, updateWorldSitePresentation, updateDamageState, updateDriveState,
//   updateAuthoredMotion with the renderer's state, or the Ceres/Orchard physical state, and the
//   injected per-type motion trackers) across the probe table: hull fraction x speed x time. A leaf
//   whose chain (itself or any ancestor below the root) changed, or whose material changed, is
//   DRIVEN, with one exception: a transform change on the hull frame is the hull channel, so the
//   walk from a banking leaf stops at the hull. Everything else is STATIC: root (x hull) x a
//   constant local, nothing per frame.
//   A driver that throws fails the whole body (reason "probe-fault:<driver>"): the leaves it would
//   have moved cannot be classified, and a misclassified leaf would freeze on screen.
//   LOD is held fixed per archetype (lod0/lod1/lod2 each probed on their own): LOD defines which
//   leaves an archetype has, it does not make a leaf driven. A leaf whose visibility differs
//   between LODs gets the role "lodDecal".
//   The hull hit flash is probed with the flash on/off and reduced flash on/off, but it is an
//   APPEARANCE channel (instanceAppearance.flash), not a driven part: the leaves it touches get the
//   role "hitFlash" and stay static. Marking them driven would make every flashable hull leaf
//   un-mergeable and buy nothing, because the instanced material draws the flash per instance.
//   Every probed value is restored afterwards: drivers write to SHARED cached materials, and the
//   exemplar's materials are the live game's materials.
//   A subtree a driver ADDS while probed (the asteroid tracker's fracture-vein rig) is a per-entity
//   overlay, not a part: it is recorded on the result (`overlays`), detached and freed, and the
//   body's own leaves are still classified. A leaf that a driver moves under such an overlay is
//   put back by the restore like any other moved node.
//
// Static parts merge before registration
//   STATIC parts that share material, shadow flags, frame (root or hull) and vertex layout are
//   pre-transformed by their local matrices and combined with mergeGeometries (the same
//   BufferGeometryUtils the visual factory uses). A part that cannot merge (morph targets, a
//   mirrored local matrix, a partial draw range, a mismatched layout, mergeGeometries refusing)
//   stays separate. A hull then costs one draw per static material plus one per driven part.
//   Merged geometries are owned by the archetype (ownsGeometry:true); exemplar geometry and
//   materials come from shared caches and are never disposed here.
//
// A body this module cannot represent exactly returns ok:false with a reason, and the caller keeps
// it on today's per-entity path. Never undrawn, never a stand-in.
//
// No scene access, no renderer, no randomness: the probe table is fixed.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const PROBE_HULL_FRACTIONS = Object.freeze([1, 0.6, 0.3, 0.1]);
export const PROBE_SPEEDS = Object.freeze([0, 60, 135]);
export const PROBE_TIMES = Object.freeze([0, 0.37, 1.3]);
export const PROBE_LODS = Object.freeze(['lod0', 'lod1', 'lod2']);
export const PROBE_FLASH = Object.freeze([false, true]);
export const PROBE_REDUCED_FLASH = Object.freeze([false, true]);
const PROBE_DT = 1 / 60;

const _inv = new THREE.Matrix4();

const objectIds = new WeakMap();
let nextObjectId = 1;
function oid(object) {
  if (!object || (typeof object !== 'object' && typeof object !== 'function')) return 0;
  let id = objectIds.get(object);
  if (id === undefined) { id = nextObjectId++; objectIds.set(object, id); }
  return id;
}

/** Why a leaf cannot be an instance part (null when it can). */
export function unsupportedLeafReason(node) {
  if (!node) return null;
  if (node.isInstancedMesh) {
    // A static batch the factory made (optimizeStaticBatches) expands into one part per instance.
    if (node.instanceColor) return 'instanced-leaf-colors';
    if (Array.isArray(node.material)) return 'multi-material-leaf';
    if (node.geometry && node.geometry.morphAttributes
        && Object.keys(node.geometry.morphAttributes).some((k) => (node.geometry.morphAttributes[k] || []).length > 0)) return 'instanced-leaf-morph';
    return null;
  }
  if (node.isBatchedMesh) return 'batched-leaf';
  if (node.isSkinnedMesh) return 'skinned-leaf';
  if (node.isPoints) return 'points-leaf';
  if (node.isLine) return 'line-leaf';
  if (node.isSprite) return 'sprite-leaf';
  if (node.isLOD) return 'three-lod-node';
  if (node.isMesh) {
    if (Array.isArray(node.material)) return 'multi-material-leaf';
    if (!node.material) return 'leaf-without-material';
    if (!node.geometry || !node.geometry.isBufferGeometry) return 'leaf-without-geometry';
  }
  return null;
}

function isDrawLeaf(node) {
  return !!node && (node.isMesh || node.isPoints || node.isLine || node.isSprite || node.isBatchedMesh);
}

function hasRenderHook(node) {
  return typeof node.onBeforeRender === 'function'
    && node.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender;
}

/** Local matrix of `node` (refreshed from position/quaternion/scale when it auto-updates). */
function localOf(node) {
  if (node.matrixAutoUpdate) node.updateMatrix();
  return node.matrix;
}

/** Chain matrix from `frame` (exclusive) down to `node` (inclusive). Null when frame is not an ancestor. */
export function chainMatrix(frame, node, out = new THREE.Matrix4()) {
  const path = [];
  let cursor = node;
  while (cursor && cursor !== frame) { path.push(cursor); cursor = cursor.parent; }
  if (cursor !== frame) return null;
  out.identity();
  for (let i = path.length - 1; i >= 0; i--) out.multiply(localOf(path[i]));
  return out;
}

function nodePathOf(root, node) {
  const path = [];
  let cursor = node;
  while (cursor && cursor !== root) {
    const parent = cursor.parent;
    if (!parent) return null;
    path.push(parent.children.indexOf(cursor));
    cursor = parent;
  }
  return cursor === root ? path.reverse() : null;
}

function isAncestor(ancestor, node) {
  let cursor = node && node.parent;
  while (cursor) { if (cursor === ancestor) return true; cursor = cursor.parent; }
  return false;
}

/** Visible from the root down (the root's own flag is the renderer's business, not the part's). */
function visibleBelowRoot(root, node) {
  let cursor = node;
  while (cursor && cursor !== root) { if (!cursor.visible) return false; cursor = cursor.parent; }
  return true;
}

function allNodes(root) {
  const out = [];
  root.traverse((node) => { out.push(node); });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Snapshot / restore

function colorTriplet(color) { return color && color.isColor ? [color.r, color.g, color.b] : null; }

function snapshotMaterial(material) {
  return {
    material,
    color: colorTriplet(material.color),
    emissive: colorTriplet(material.emissive),
    emissiveIntensity: material.emissiveIntensity,
    opacity: material.opacity,
    visible: material.visible,
  };
}

function materialSame(snap, material) {
  if (snap.material !== material) return false;
  const c = material.color; const e = material.emissive;
  if (snap.color && !(c && c.r === snap.color[0] && c.g === snap.color[1] && c.b === snap.color[2])) return false;
  if (snap.emissive && !(e && e.r === snap.emissive[0] && e.g === snap.emissive[1] && e.b === snap.emissive[2])) return false;
  return Object.is(snap.emissiveIntensity, material.emissiveIntensity)
    && Object.is(snap.opacity, material.opacity)
    && snap.visible === material.visible;
}

function restoreMaterial(snap) {
  const m = snap.material;
  if (snap.color && m.color) m.color.setRGB(snap.color[0], snap.color[1], snap.color[2]);
  if (snap.emissive && m.emissive) m.emissive.setRGB(snap.emissive[0], snap.emissive[1], snap.emissive[2]);
  if (snap.emissiveIntensity !== undefined) m.emissiveIntensity = snap.emissiveIntensity;
  if (snap.opacity !== undefined) m.opacity = snap.opacity;
  m.visible = snap.visible;
}

/** Everything a driver can move: node transforms, visibility, leaf material refs and their values. */
export function snapshotExemplar(root) {
  const nodes = allNodes(root);
  const nodeState = new Map();
  const materials = new Map();
  for (const node of nodes) {
    nodeState.set(node, {
      parent: node.parent,
      position: node.position.clone(),
      quaternion: node.quaternion.clone(),
      scale: node.scale.clone(),
      matrix: node.matrix.clone(),
      visible: node.visible,
      material: node.material,
      geometry: node.geometry,
      children: node.children.slice(),
      instanceVersion: node.isInstancedMesh ? node.instanceMatrix.version : 0,
      instanceCount: node.isInstancedMesh ? node.count : 0,
    });
    const list = Array.isArray(node.material) ? node.material : (node.material ? [node.material] : []);
    for (const material of list) if (material && !materials.has(material)) materials.set(material, snapshotMaterial(material));
  }
  return { root, nodes, nodeState, materials };
}

function leafMaterialChanged(snapshot, state, node) {
  if (state.material !== node.material) return true;
  const list = Array.isArray(node.material) ? node.material : (node.material ? [node.material] : []);
  for (const material of list) {
    const snap = snapshot.materials.get(material);
    if (!snap || !materialSame(snap, material)) return true;
  }
  return false;
}

/**
 * Put every node and material back exactly as snapshotted; detach anything a driver added.
 * Returns the subtrees a driver added, as { node, parent } (detached now), so the caller can
 * record and free them.
 *
 * Two passes, so the order nodes are visited in never matters: first every node drops the
 * children it did not have at the snapshot (a node a driver moved here, or added), then every
 * node takes back its snapshotted children, pulling each from wherever it sits now.
 */
export function restoreExemplar(snapshot) {
  for (const [material, snap] of snapshot.materials) { if (material) restoreMaterial(snap); }
  const added = [];
  const changed = [];
  for (const node of snapshot.nodes) {
    const state = snapshot.nodeState.get(node);
    if (node.children.length === state.children.length
        && node.children.every((child, i) => child === state.children[i])) continue;
    changed.push(node);
    for (const child of node.children.slice()) {
      if (state.children.includes(child)) continue;
      node.remove(child);
      if (!snapshot.nodeState.has(child)) added.push({ node: child, parent: node });
    }
  }
  for (const node of changed) {
    const state = snapshot.nodeState.get(node);
    for (const child of state.children) {
      if (child.parent === node) continue;
      if (child.parent) child.parent.remove(child);
      child.parent = node;
    }
    node.children.length = 0;
    node.children.push(...state.children);
  }
  for (const node of snapshot.nodes) {
    const state = snapshot.nodeState.get(node);
    node.position.copy(state.position);
    node.quaternion.copy(state.quaternion);
    node.scale.copy(state.scale);
    node.matrix.copy(state.matrix);
    node.visible = state.visible;
    if (node.material !== state.material) node.material = state.material;
    if (node.geometry !== state.geometry) node.geometry = state.geometry;
  }
  return added;
}

// ---------------------------------------------------------------------------------------------
// Probing

/** The fixed probe rows (hull fraction x speed x time). */
export function probeRows() {
  const rows = [];
  for (const hull of PROBE_HULL_FRACTIONS) for (const speed of PROBE_SPEEDS) for (const t of PROBE_TIMES) {
    rows.push({ hull, speed, t });
  }
  return rows;
}

function probeEntity(spec, probeId, row) {
  const hullMax = Number(spec && spec.hullMax) > 0 ? Number(spec.hullMax) : 100;
  const shieldMax = Number(spec && spec.shieldMax) > 0 ? Number(spec.shieldMax) : 0;
  return {
    ...(spec || {}),
    id: probeId,
    alive: true,
    hull: hullMax * row.hull,
    hullMax,
    shield: shieldMax * row.hull,
    shieldMax,
    vel: { x: row.speed, y: 0, z: 0 },
    speed: row.speed,
    prevPos: { x: 0, y: 0, z: 0 },
    pos: { x: 0, y: 0, z: 0 },
    rot: 0,
    data: { ...((spec && spec.data) || {}) },
    flags: { ...((spec && spec.flags) || {}) },
  };
}

/**
 * Call one driver. A driver that throws is recorded as a fault: the caller sends the whole body to
 * the per-entity path, because the leaves that driver would have moved cannot be classified.
 */
function callDriver(fn, self, args, faults, label) {
  if (typeof fn !== 'function') return;
  try { fn.apply(self, args); } catch (error) {
    faults.push({ driver: label, message: String((error && error.message) || error) });
  }
}

function probeState(options) {
  const state = options && options.state;
  if (typeof state === 'function') {
    try { return state(); } catch (_) { return null; }
  }
  return state === undefined ? null : state;
}

/**
 * Run every driver the per-entity frame runs on a body, in the renderer's order, for one probe
 * row: runtime state, world-site presentation, damage, drive, authored motion (or the Ceres /
 * Orchard physical state when a body has no authored motion), then the injected per-type motion
 * trackers (craft micro-motion, crown, boss dressing, rock / pickup / ordnance / wreck motion).
 */
function runDrivers(root, entity, row, options, faults) {
  const data = root.userData || {};
  const a11y = { reducedMotion: false, reducedFlash: false };
  const state = probeState(options);
  callDriver(data.updateRuntimeState, data, [entity, row.t], faults, 'updateRuntimeState');
  callDriver(data.updateWorldSitePresentation, data, [entity, row.t, a11y], faults, 'updateWorldSitePresentation');
  callDriver(data.updateDamageState, data, [entity, row.t], faults, 'updateDamageState');
  callDriver(data.updateDriveState, data, [entity, row.t], faults, 'updateDriveState');
  if (typeof data.updateAuthoredMotion === 'function') {
    callDriver(data.updateAuthoredMotion, data, [entity, row.t, a11y, state], faults, 'updateAuthoredMotion');
  } else if (typeof data.updateCeresPhysicalState === 'function') {
    callDriver(data.updateCeresPhysicalState, data, [entity, a11y], faults, 'updateCeresPhysicalState');
  } else if (typeof data.updateOrchardPhysicalState === 'function') {
    callDriver(data.updateOrchardPhysicalState, data, [entity, state], faults, 'updateOrchardPhysicalState');
  }
  const motion = typeof options.motion === 'function' ? options.motion : options.microMotion;
  if (typeof motion === 'function') {
    callDriver(motion, null, [entity, root, row.t, PROBE_DT], faults, 'motion');
  }
}

/** Which TRS channels differ between a snapshotted node state and the node now. */
function trsChannels(state, node) {
  if (node.matrixAutoUpdate) {
    return {
      translates: !state.position.equals(node.position),
      rotates: !state.quaternion.equals(node.quaternion),
      scales: !state.scale.equals(node.scale),
    };
  }
  if (state.matrix.equals(node.matrix)) return { translates: false, rotates: false, scales: false };
  const p0 = new THREE.Vector3(); const q0 = new THREE.Quaternion(); const s0 = new THREE.Vector3();
  const p1 = new THREE.Vector3(); const q1 = new THREE.Quaternion(); const s1 = new THREE.Vector3();
  state.matrix.decompose(p0, q0, s0);
  node.matrix.decompose(p1, q1, s1);
  return { translates: !p0.equals(p1), rotates: !q0.equals(q1), scales: !s0.equals(s1) };
}

/** A change other than the local transform: visibility, material or geometry swap, instance rewrite. */
function nonTrsChanged(state, node) {
  if (state.visible !== node.visible) return true;
  if (state.material !== node.material || state.geometry !== node.geometry) return true;
  return !!(node.isInstancedMesh && (state.instanceVersion !== node.instanceMatrix.version
    || state.instanceCount !== node.count));
}

/** Nodes from the hull up to (not including) the root: together they make the hull frame. */
function hullChainOf(root, hull) {
  const chain = [];
  let cursor = hull;
  while (cursor && cursor !== root) { chain.push(cursor); cursor = cursor.parent; }
  return cursor === root ? chain : [];
}

/** Every material value of the exemplar back at the snapshot (shared cached materials at rest). */
export function materialsAtRest(snapshot) {
  for (const [material, snap] of snapshot.materials) if (material && !materialSame(snap, material)) return false;
  return true;
}

/**
 * Probe one exemplar (LOD already applied by the caller), as a generator that yields after every
 * probe row with the exemplar restored, so a caller can hand the main thread back between rows.
 * Nothing is ever yielded while a driver's write is live: drivers write SHARED cached materials.
 *
 * The hull frame (root.userData.hull and the nodes between it and the root) is its own channel:
 * craft micro-motion rewrites the hull's position, rotation and scale on every call (breath heave,
 * bank, pitch, shield inhale), and the instance layer applies one per-member hull matrix to every
 * banking part. A TRS change on that chain is recorded in `hullMotion` and does NOT make the leaves
 * under the hull driven; a visibility or material change on the chain still does, because the
 * layer's hull matrix carries only a transform.
 *
 * A subtree a driver ADDS (the asteroid tracker's fracture-vein rig, mounted once a rock is worked)
 * is a per-entity overlay: its own id-seeded geometry and materials, never an instance part. It is
 * recorded in `overlays` ({ parentPath, parentName, name, nodes, drawLeaves }), detached at once,
 * handed to `options.disposeOverlay` when given, and the body's own leaves are classified as usual.
 *
 * Returns { driven, everVisible, flashLeaves, overlays, faults, hullMotion, snapshot }.
 */
export function* probeExemplarSteps(root, spec, options = {}) {
  const snapshot = snapshotExemplar(root);
  // The exemplar's own id: drivers guard on the id they were built for (liveEntity.id !== ownerId),
  // and exemplar ids are load-only ids no live body carries.
  const probeId = options.probeId != null ? options.probeId : (spec && spec.id);
  const hull = hullNodeOf(root);
  const hullChain = new Set(hull ? hullChainOf(root, hull) : []);
  const trsNodes = new Set();
  const otherNodes = new Set();
  const materialLeaves = new Set();
  const everVisible = new Set();
  const flashLeaves = new Set();
  const faults = [];
  const hullMotion = { translates: false, rotates: false, scales: false };
  const overlays = new Map();
  const leaves = snapshot.nodes.filter(isDrawLeaf);
  const takeOverlays = (added) => {
    for (const { node, parent } of added) {
      const parentPath = nodePathOf(root, parent) || [];
      const name = String(node.name || node.type);
      const key = `${parentPath.join('.')}/${name}`;
      if (!overlays.has(key)) {
        let nodes = 0;
        let drawLeaves = 0;
        node.traverse((n) => { nodes++; if (isDrawLeaf(n)) drawLeaves++; });
        overlays.set(key, { parentPath, parentName: String(parent.name || ''), name, nodes, drawLeaves });
      }
      if (typeof options.disposeOverlay === 'function') {
        try { options.disposeOverlay(node); } catch (_) { /* a probe overlay; best effort */ }
      }
    }
  };
  const observe = () => {
    for (const node of snapshot.nodes) {
      const state = snapshot.nodeState.get(node);
      if (nonTrsChanged(state, node)) otherNodes.add(node);
      const trs = trsChannels(state, node);
      if (!(trs.translates || trs.rotates || trs.scales)) continue;
      trsNodes.add(node);
      if (hullChain.has(node)) {
        if (trs.translates) hullMotion.translates = true;
        if (trs.rotates) hullMotion.rotates = true;
        if (trs.scales) hullMotion.scales = true;
      }
    }
    for (const leaf of leaves) {
      if (leafMaterialChanged(snapshot, snapshot.nodeState.get(leaf), leaf)) materialLeaves.add(leaf);
      if (visibleBelowRoot(root, leaf)) everVisible.add(leaf);
    }
  };
  for (const row of probeRows()) {
    try {
      runDrivers(root, probeEntity(spec, probeId, row), row, options, faults);
      observe();
    } finally {
      takeOverlays(restoreExemplar(snapshot));
    }
    yield 'probe-row';
  }
  // The hull hit flash: an appearance channel, recorded as a role, never a driven part.
  if (typeof options.hitFlash === 'function') {
    try {
      for (const reduced of PROBE_REDUCED_FLASH) {
        for (const flash of PROBE_FLASH) {
          callDriver(options.hitFlash, null, [probeId, root, 0, reduced, flash ? 1 : 0], faults, 'hitFlash');
          for (const leaf of leaves) {
            if (leaf.material !== snapshot.nodeState.get(leaf).material) flashLeaves.add(leaf);
          }
        }
      }
      callDriver(options.hitFlash, null, [probeId, root, 0, false, 0], faults, 'hitFlash');
    } finally {
      takeOverlays(restoreExemplar(snapshot));
    }
    yield 'probe-flash';
  }
  const driven = new Set();
  for (const leaf of leaves) {
    if (materialLeaves.has(leaf)) { driven.add(leaf); continue; }
    // A leaf under the hull stops at the hull: the hull frame's transform is the hull channel.
    const banks = !!hull && isAncestor(hull, leaf);
    let cursor = leaf;
    while (cursor && cursor !== root) {
      const onHullChain = banks && hullChain.has(cursor);
      if (otherNodes.has(cursor) || (!onHullChain && trsNodes.has(cursor))) { driven.add(leaf); break; }
      cursor = cursor.parent;
    }
  }
  return { driven, everVisible, flashLeaves, overlays: [...overlays.values()], faults, hullMotion, snapshot };
}

/** Synchronous probe (tests, tools). */
export function probeExemplar(root, spec, options = {}) {
  return drain(probeExemplarSteps(root, spec, options));
}

/** Run a step generator to completion and return its value. */
export function drain(steps) {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

// ---------------------------------------------------------------------------------------------
// Roles

function collectObjects(value, out, depth = 0) {
  if (!value || depth > 3) return;
  if (value.isObject3D) { out.push(value); return; }
  if (Array.isArray(value)) { for (const item of value) collectObjects(item, out, depth + 1); return; }
  if (typeof value === 'object') {
    for (const key of Object.keys(value)) {
      const item = value[key];
      if (item && typeof item === 'object') collectObjects(item, out, depth + 1);
    }
  }
}

function roleTable(root) {
  const table = new Map();
  const add = (node, role) => {
    let roles = table.get(node);
    if (!roles) table.set(node, roles = new Set());
    roles.add(role);
  };
  const data = root.userData || {};
  for (const [field, prefix] of [['damageParts', 'damage'], ['driveParts', 'drive']]) {
    const parts = data[field];
    if (!parts || typeof parts !== 'object') continue;
    if (parts.isObject3D) { add(parts, prefix); continue; }
    for (const name of Object.keys(parts)) {
      const objects = [];
      collectObjects(parts[name], objects);
      for (const object of objects) add(object, `${prefix}:${name}`);
    }
  }
  return table;
}

function rolesFor(root, leaf, table) {
  const roles = new Set();
  let cursor = leaf;
  while (cursor && cursor !== root) {
    const name = String(cursor.name || '');
    if (/^MOTION_/.test(name)) roles.add('motion');
    if (/socket/i.test(name) || (cursor.userData && cursor.userData.socket)) roles.add(`socket:${name}`);
    const fromTable = table.get(cursor);
    if (fromTable) for (const role of fromTable) roles.add(role);
    cursor = cursor.parent;
  }
  if (hasRenderHook(leaf)) roles.add('renderHook');
  return roles;
}

// ---------------------------------------------------------------------------------------------
// Parts

function hullNodeOf(root) {
  const hull = root.userData && root.userData.hull;
  return hull && hull.isObject3D && hull !== root && isAncestor(root, hull) ? hull : null;
}

/** The nearest Group from the leaf up to the root (inclusive), when its renderOrder is not 0. */
function orderedGroupAbove(root, leaf) {
  let cursor = leaf.parent;
  while (cursor) {
    if (cursor.isGroup) return (cursor.renderOrder || 0) !== 0 ? cursor : null;
    if (cursor === root) return null;
    cursor = cursor.parent;
  }
  return null;
}

/** Collect the parts of one LOD from a probed exemplar. Returns { parts } or { reason }. */
export function collectArchetypeParts(root, probe, options = {}) {
  const hull = hullNodeOf(root);
  const table = roleTable(root);
  const parts = [];
  for (const leaf of probe.snapshot.nodes) {
    if (!isDrawLeaf(leaf)) continue;
    const visibleAtRest = visibleBelowRoot(root, leaf);
    const shown = visibleAtRest || probe.everVisible.has(leaf);
    if (!shown) continue;
    const unsupported = unsupportedLeafReason(leaf);
    if (unsupported) return { reason: `${unsupported}:${leaf.name || leaf.type}` };
    // The instance layer draws every key on the default layer; a leaf on another layer mask
    // (selective bloom, a camera-only pass) keeps the per-entity path until the layer carries masks.
    if (leaf.layers && leaf.layers.mask !== 1) return { reason: `layers:${leaf.name || leaf.type}` };
    // The contact-shadow selection finds receiver surfaces by walking live roots; an instanced
    // body has no root for it to find, so a receiver keeps its body on the per-entity path.
    if (leaf.userData && leaf.userData.contactShadowReceiver === true) return { reason: `contact-shadow-receiver:${leaf.name || leaf.type}` };
    // three sorts a leaf by its nearest Group ancestor's renderOrder before its own; a key mesh
    // sits under the lean group (order 0), so an ordered Group above a leaf cannot be reproduced.
    const ordered = orderedGroupAbove(root, leaf);
    if (ordered) return { reason: `group-render-order:${ordered.name || ordered.type}` };
    const banks = !!hull && isAncestor(hull, leaf);
    const localMatrix = chainMatrix(banks ? hull : root, leaf);
    if (!localMatrix) return { reason: `detached-leaf:${leaf.name || leaf.type}` };
    const roles = rolesFor(root, leaf, table);
    if (probe.flashLeaves.has(leaf)) roles.add('hitFlash');
    const driven = probe.driven.has(leaf) || roles.has('renderHook');
    const base = {
      geometry: leaf.geometry,
      material: leaf.material,
      localMatrix,
      banks,
      castShadow: leaf.castShadow === true,
      receiveShadow: leaf.receiveShadow === true,
      nodePath: nodePathOf(root, leaf),
      roles: [...roles].sort(),
      driven,
      visibleAtRest,
      renderOrder: leaf.renderOrder | 0,
      layersMask: leaf.layers ? leaf.layers.mask : 1,
      contactShadowReceiver: !!(leaf.userData && leaf.userData.contactShadowReceiver === true),
      label: `${options.label || 'body'}:${leaf.name || leaf.type}`,
      leaf,
    };
    if (!leaf.isInstancedMesh) { parts.push(base); continue; }
    // A batch a driver rewrites (an articulated rig) is not a fixed part list.
    if (driven) return { reason: `driven-instanced-leaf:${leaf.name || leaf.type}` };
    const instance = new THREE.Matrix4();
    for (let i = 0; i < leaf.count; i++) {
      leaf.getMatrixAt(i, instance);
      parts.push({
        ...base,
        localMatrix: localMatrix.clone().multiply(instance),
        instanceIndex: i,
        roles: [...base.roles, 'staticBatch'].sort(),
        label: `${base.label}#${i}`,
      });
    }
  }
  if (parts.length === 0) return { reason: 'no-drawn-leaves' };
  return { parts };
}

// ---------------------------------------------------------------------------------------------
// Static merge

function layoutKey(geometry) {
  const names = Object.keys(geometry.attributes).sort();
  const shape = names.map((name) => {
    const a = geometry.attributes[name];
    return `${name}:${a.itemSize}:${a.normalized ? 1 : 0}:${a.array && a.array.constructor && a.array.constructor.name}`;
  });
  return `${geometry.index ? 'i' : 'n'}|${shape.join(',')}`;
}

function fullDrawRange(geometry) {
  const r = geometry.drawRange;
  if (!r || r.start !== 0) return false;
  if (r.count === Infinity) return true;
  const total = geometry.index ? geometry.index.count : (geometry.attributes.position ? geometry.attributes.position.count : 0);
  return r.count >= total;
}

const baseOnBeforeCompile = THREE.Material.prototype.onBeforeCompile;

/**
 * Why a material cannot be baked into a merged geometry (null when it can). The visual factory's
 * own merge (isBatchCandidate) admits opaque, non-cutout stock lit/basic materials; this adds one
 * more rule: a material with a shader hook may read object-space position (triplanar, panel
 * lines), and baking moves object space, so hooked materials keep their leaves separate.
 */
export function unmergeableMaterialReason(material) {
  if (!material || Array.isArray(material)) return 'material-shape';
  if (material.transparent) return 'transparent';
  if (material.alphaTest > 0) return 'alpha-test';
  if (!(material.isMeshStandardMaterial || material.isMeshPhysicalMaterial || material.isMeshBasicMaterial
    || material.isMeshPhongMaterial || material.isMeshLambertMaterial)) return 'material-type';
  if (typeof material.onBeforeCompile === 'function' && material.onBeforeCompile !== baseOnBeforeCompile) return 'shader-hook';
  return null;
}

/** Why a static part cannot merge (null when it can). */
export function unmergeableReason(part) {
  if (part.driven) return 'driven';
  if (!part.visibleAtRest) return 'hidden-at-rest';
  if (part.roles && part.roles.includes('renderHook')) return 'render-hook';
  if (part.contactShadowReceiver) return 'contact-shadow-receiver';
  const materialWhy = unmergeableMaterialReason(part.material);
  if (materialWhy) return materialWhy;
  const g = part.geometry;
  if (!g || !g.isBufferGeometry || !g.attributes.position) return 'no-position';
  if (g.morphAttributes && Object.keys(g.morphAttributes).some((k) => (g.morphAttributes[k] || []).length > 0)) return 'morph';
  if (!fullDrawRange(g)) return 'partial-draw-range';
  if (g.attributes.position.isInterleavedBufferAttribute) return 'interleaved';
  for (const name of Object.keys(g.attributes)) if (g.attributes[name].isInterleavedBufferAttribute) return 'interleaved';
  if (part.localMatrix && part.localMatrix.determinant() < 0) return 'mirrored';
  return null;
}

function bakeGeometry(part) {
  const g = part.geometry.clone();
  g.clearGroups();
  if (part.localMatrix) g.applyMatrix4(part.localMatrix);
  return g;
}

/**
 * Merge STATIC parts that share material, shadow flags, frame and vertex layout into one part per
 * group. Order: merged groups appear where their first member was; unmergeable parts keep theirs.
 */
export function mergeStaticParts(parts, options = {}) {
  const groups = new Map();
  const order = [];
  for (const part of parts) {
    const why = unmergeableReason(part);
    if (why) { order.push({ part }); continue; }
    const key = `${oid(part.material)}|${part.castShadow ? 1 : 0}${part.receiveShadow ? 1 : 0}|${part.banks ? 'h' : 'r'}|${part.renderOrder}|${part.layersMask === undefined ? 1 : part.layersMask}|${layoutKey(part.geometry)}`;
    let group = groups.get(key);
    if (!group) { group = { members: [] }; groups.set(key, group); order.push({ group }); }
    group.members.push(part);
  }
  const out = [];
  let mergedGroups = 0;
  let mergeRejected = 0;
  for (const entry of order) {
    if (entry.part) { out.push(entry.part); continue; }
    const members = entry.group.members;
    if (members.length < 2) { out.push(members[0]); continue; }
    const baked = members.map(bakeGeometry);
    let merged = null;
    try { merged = mergeGeometries(baked, false); } catch (_) { merged = null; }
    // Load-time proof that the merged body is the separate leaves: every vertex of every
    // attribute where its leaf put it, and every leaf's triangles. A merge that does not hold
    // keeps the leaves separate (correct, one draw per leaf) and is counted.
    if (merged && !mergedMatchesLeaves(merged, baked)) {
      merged.dispose();
      merged = null;
      mergeRejected++;
    }
    for (const g of baked) g.dispose();
    if (!merged) { out.push(...members); continue; }
    merged.computeBoundingSphere();
    merged.computeBoundingBox();
    merged.name = `${options.label || 'body'}:merged`;
    mergedGroups++;
    const roles = new Set();
    for (const m of members) for (const r of m.roles || []) roles.add(r);
    out.push({
      geometry: merged,
      material: members[0].material,
      localMatrix: null,
      banks: members[0].banks,
      castShadow: members[0].castShadow,
      receiveShadow: members[0].receiveShadow,
      nodePath: null,
      nodePaths: members.map((m) => m.nodePath),
      roles: [...roles].sort(),
      driven: false,
      visibleAtRest: true,
      renderOrder: members[0].renderOrder,
      layersMask: members[0].layersMask,
      label: `${options.label || 'body'}:merged`,
      merged: true,
      mergedFrom: members.length,
      ownsGeometry: true,
    });
  }
  return { parts: out, mergedGroups, mergeRejected };
}

function vertexIndexOf(geometry, i) {
  return geometry.index ? geometry.index.getX(i) : i;
}

/**
 * True when `merged` draws exactly the baked leaves, in order: every attribute's components equal
 * the leaf's at the same vertex, and the merged triangle list is the leaves' triangle lists with
 * each leaf's vertices offset (the layout mergeGeometries writes). One pass at load per merge.
 */
export function mergedMatchesLeaves(merged, baked) {
  if (!merged || !merged.attributes || !merged.attributes.position) return false;
  const names = Object.keys(baked[0].attributes);
  if (Object.keys(merged.attributes).length !== names.length) return false;
  const indexed = !!merged.index;
  let vertexBase = 0;
  let indexBase = 0;
  for (const leaf of baked) {
    if (!!leaf.index !== indexed) return false;
    const vertexCount = leaf.attributes.position.count;
    for (const name of names) {
      const a = leaf.attributes[name];
      const b = merged.attributes[name];
      if (!a || !b || a.itemSize !== b.itemSize || !!a.normalized !== !!b.normalized) return false;
      if (b.count < vertexBase + vertexCount) return false;
      const size = a.itemSize;
      const src = a.array;
      const dst = b.array;
      const offset = vertexBase * size;
      for (let k = 0, n = vertexCount * size; k < n; k++) {
        const x = src[k];
        const y = dst[offset + k];
        if (x !== y && !(Number.isNaN(x) && Number.isNaN(y))) return false;
      }
    }
    if (indexed) {
      const count = leaf.index.count;
      if (merged.index.count < indexBase + count) return false;
      for (let k = 0; k < count; k++) {
        if (vertexIndexOf(merged, indexBase + k) !== vertexIndexOf(leaf, k) + vertexBase) return false;
      }
      indexBase += count;
    }
    vertexBase += vertexCount;
  }
  if (merged.attributes.position.count !== vertexBase) return false;
  if (indexed && merged.index.count !== indexBase) return false;
  return true;
}

// ---------------------------------------------------------------------------------------------
// Signatures (LOD de-duplication and the twin-build determinism check)

function hashFloats(h, array, count) {
  for (let i = 0; i < count; i++) {
    const v = Math.round(array[i] * 1e4);
    h ^= v & 0xffff; h = Math.imul(h, 16777619);
    h ^= (v >>> 16) & 0xffff; h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Content hash of a geometry: identity-free, so two builds of the same body compare equal. */
export function geometrySignature(geometry) {
  if (!geometry || !geometry.attributes) return 'none';
  const pos = geometry.attributes.position;
  let h = 2166136261;
  if (pos && pos.array) h = hashFloats(h, pos.array, pos.array.length);
  if (geometry.index && geometry.index.array) h = hashFloats(h, geometry.index.array, geometry.index.array.length);
  return `${layoutKey(geometry)}|${pos ? pos.count : 0}|${h.toString(16)}`;
}

function textureIds(material) {
  const ids = [];
  for (const key of Object.keys(material)) {
    const value = material[key];
    if (value && value.isTexture) ids.push(`${key}=${oid(value.source || value)}`);
  }
  return ids.sort().join(',');
}

function hex(color) { return color && color.isColor ? color.getHexString() : '-'; }

/** Value signature of a material: what it draws, not which object it is. */
export function materialSignature(material) {
  if (!material) return 'none';
  return [
    material.type, hex(material.color), hex(material.emissive), material.emissiveIntensity,
    material.roughness, material.metalness, material.opacity, material.transparent ? 1 : 0,
    material.side, material.blending, material.depthWrite ? 1 : 0, material.vertexColors ? 1 : 0,
    textureIds(material),
    typeof material.customProgramCacheKey === 'function' ? material.customProgramCacheKey() : '',
  ].join('/');
}

function matrixSignature(matrix, precision = 1e4) {
  if (!matrix) return 'I';
  return matrix.elements.map((v) => Math.round(v * precision)).join(',');
}

/** Order-stable signature of a part list (before merge). */
export function partsSignature(parts) {
  return parts.map((p) => [
    geometrySignature(p.geometry), materialSignature(p.material), matrixSignature(p.localMatrix),
    p.banks ? 'h' : 'r', p.castShadow ? 1 : 0, p.receiveShadow ? 1 : 0, p.driven ? 'd' : 's',
    p.visibleAtRest ? 'v' : 'x',
  ].join('#')).join('||');
}

/**
 * Root-relative signature of a part list: every part's matrix as the root sees it at rest
 * (hull rest x local for banking parts), optionally pre-scaled by `scale`. Two builds of one body
 * at radii r and k*r compare equal here (primary at scale k, twin at 1) exactly when the body is
 * the same shape scaled uniformly, which is what lets a rock archetype serve every radius.
 */
export function rootSignature(parts, hullRest = null, scale = 1) {
  const prefix = new THREE.Matrix4().makeScale(scale, scale, scale);
  const m = new THREE.Matrix4();
  return parts.map((p) => {
    m.copy(prefix);
    if (p.banks && hullRest) m.multiply(hullRest);
    if (p.localMatrix) m.multiply(p.localMatrix);
    return [
      geometrySignature(p.geometry), materialSignature(p.material), matrixSignature(m, 1e3),
      p.castShadow ? 1 : 0, p.receiveShadow ? 1 : 0, p.driven ? 'd' : 's', p.visibleAtRest ? 'v' : 'x',
    ].join('#');
  }).join('||');
}

// ---------------------------------------------------------------------------------------------
// The whole exemplar

function lodLevelsOf(root) {
  return typeof (root.userData && root.userData.updateLod) === 'function' ? PROBE_LODS : ['lod0'];
}

function applyLod(root, level, faults) {
  callDriver(root.userData && root.userData.updateLod, root.userData, [level], faults, 'updateLod');
}

function faultResult(faults, extra = {}) {
  const first = faults[0];
  return { ok: false, reason: `probe-fault:${first.driver}`, faults, ...extra };
}

/**
 * Inspect one built exemplar root, as a generator: it yields between probe rows, between LODs and
 * after the merge, and only ever while every shared material is back at its snapshotted value, so
 * a caller can give the main thread back without a frame drawing a probe's write. Pure with
 * respect to the root: everything probed is restored.
 * options: { label, motion (or microMotion), hitFlash, state, probeId, merge (default true),
 *            signatureScale (default 1), disposeOverlay (frees a driver-added subtree) }
 * A driver that throws anywhere (LOD, a probe row, the hit flash) fails the body: ok:false with
 * reason "probe-fault:<driver>", so the body keeps the per-entity path.
 */
export function* inspectExemplarSteps(root, spec, options = {}) {
  if (!root || !root.isObject3D) return { ok: false, reason: 'no-root' };
  if (root.userData && root.userData.visualBuildFailed === true) return { ok: false, reason: 'build-failed' };
  if (typeof (root.userData && root.userData.requestAuthoredUpgrade) === 'function') {
    // The synchronous build is the stand-in drawn while the authored body composes; registering
    // it would draw the stand-in for the whole run. A later step composes the body detached.
    return { ok: false, reason: 'authored-pending' };
  }
  if (root.parent) return { ok: false, reason: 'exemplar-in-scene' };
  const unsupportedRoot = unsupportedLeafReason(root);
  if (unsupportedRoot && isDrawLeaf(root)) return { ok: false, reason: `drawable-root:${unsupportedRoot}` };
  if (isDrawLeaf(root)) return { ok: false, reason: 'drawable-root' };
  // A light rides its body; the instance layer has no per-member light, so the body keeps its path.
  let light = null;
  root.traverse((node) => { if (!light && node.isLight) light = node; });
  if (light) return { ok: false, reason: `light-in-body:${light.name || light.type}` };
  // A body that declares contact-shadow receivers is found by name on its live root (stations'
  // decks, the trade hub apron): no instanced body can answer that lookup.
  const receivers = root.userData && root.userData.contactShadowReceivers;
  if (Array.isArray(receivers) && receivers.length > 0) return { ok: false, reason: 'contact-shadow-receivers' };
  const label = options.label || (spec && spec.id) || 'body';
  const faults = [];
  const hull = hullNodeOf(root);
  const hullRestMatrix = hull ? chainMatrix(root, hull) : null;
  const hullRest = hullRestMatrix && !hullRestMatrix.equals(_inv.identity()) ? hullRestMatrix : null;
  root.updateMatrix();
  const rootRest = { position: root.position.clone(), quaternion: root.quaternion.clone(), scale: root.scale.clone() };
  // The materials as built: LOD switches and probes may write shared cached materials, and the
  // walk yields only while every one of them is back at this value.
  const atBuild = snapshotExemplar(root);
  const levels = lodLevelsOf(root);
  const lods = [];
  const visibleByLod = [];
  const hullMotion = { translates: false, rotates: false, scales: false };
  const overlays = new Map();
  try {
    for (const level of levels) {
      if (levels.length > 1) applyLod(root, level, faults);
      if (faults.length) return faultResult(faults);
      const steps = probeExemplarSteps(root, spec, { ...options, label });
      let step = steps.next();
      while (!step.done) {
        if (materialsAtRest(atBuild)) yield step.value;
        step = steps.next();
      }
      const probe = step.value;
      if (probe.faults.length) return faultResult(probe.faults);
      if (probe.hullMotion.translates) hullMotion.translates = true;
      if (probe.hullMotion.rotates) hullMotion.rotates = true;
      if (probe.hullMotion.scales) hullMotion.scales = true;
      for (const overlay of probe.overlays) {
        const key = `${overlay.parentPath.join('.')}/${overlay.name}`;
        const known = overlays.get(key);
        if (known) { if (!known.lods.includes(level)) known.lods.push(level); } else overlays.set(key, { ...overlay, lods: [level] });
      }
      const collected = collectArchetypeParts(root, probe, { label: `${label}@${level}` });
      if (collected.reason) return { ok: false, reason: `${level}:${collected.reason}`, faults };
      visibleByLod.push(new Set(collected.parts.map((p) => p.leaf)));
      lods.push({
        lod: level,
        rawParts: collected.parts,
        signature: partsSignature(collected.parts),
        rootSignature: rootSignature(collected.parts, hullRest, Number(options.signatureScale) || 1),
      });
    }
  } finally {
    if (levels.length > 1) applyLod(root, 'lod0', faults);
    for (const [material, snap] of atBuild.materials) { if (material) restoreMaterial(snap); }
  }
  if (faults.length) return faultResult(faults);
  // A leaf drawn at one LOD and not at another is an LOD decal/greeble.
  if (lods.length > 1) {
    const union = new Set();
    for (const set of visibleByLod) for (const leaf of set) union.add(leaf);
    for (const leaf of union) {
      if (visibleByLod.every((set) => set.has(leaf))) continue;
      for (const entry of lods) for (const p of entry.rawParts) if (p.leaf === leaf && !p.roles.includes('lodDecal')) p.roles = [...p.roles, 'lodDecal'].sort();
    }
  }
  let merged = 0;
  let mergeRejected = 0;
  for (let i = 0; i < lods.length; i++) {
    const entry = lods[i];
    const alias = lods.slice(0, i).find((prior) => !prior.aliasOf && prior.signature === entry.signature);
    if (alias) { entry.aliasOf = alias.lod; entry.parts = alias.parts; continue; }
    entry.aliasOf = null;
    if (options.merge === false) { entry.parts = entry.rawParts; continue; }
    const result = mergeStaticParts(entry.rawParts, { label: `${label}@${entry.lod}` });
    entry.parts = result.parts;
    merged += result.mergedGroups;
    mergeRejected += result.mergeRejected | 0;
    yield 'merge';
  }
  for (const entry of lods) {
    for (const p of entry.rawParts) delete p.leaf;
    delete entry.rawParts;
  }
  const data = root.userData || {};
  return {
    ok: true,
    lods,
    hullRest,
    // The hull frame's own motion (TRS on root.userData.hull and the nodes above it) as far as
    // the per-frame probe saw it: a lower bound (event-driven motion is not probed). Every banking
    // part rides one per-member hull matrix, which carries full TRS whatever this says.
    hullMotion: hull ? hullMotion : null,
    // Per-entity overlays a driver mounts on a live body (the fracture-vein rig): never instance
    // parts. The body's own leaves are the archetype; whoever feeds members mounts these per body.
    overlays: [...overlays.values()],
    rootRest,
    contactShadowRadius: data.hasContactShadow ? (Number(data.contactShadowRadius) || 0) : 0,
    faults,
    stats: {
      lods: lods.filter((l) => !l.aliasOf).length,
      parts: lods.reduce((n, l) => n + (l.aliasOf ? 0 : l.parts.length), 0),
      drivenParts: lods.reduce((n, l) => n + (l.aliasOf ? 0 : l.parts.filter((p) => p.driven).length), 0),
      mergedGroups: merged,
      mergeRejected,
    },
  };
}

/** Synchronous inspect (tests, tools). */
export function inspectExemplar(root, spec, options = {}) {
  return drain(inspectExemplarSteps(root, spec, options));
}

/**
 * Build an exemplar with `build(spec)` (the renderer's own factory call), inspect it, and hand it
 * back unmounted, as a generator (yields after the build and wherever the inspect yields).
 * `options.decorate(root, spec)` applies whatever the renderer adds after the build;
 * `options.onBuilt(root)` runs after build + decorate and before any driver is probed.
 * The result always carries `root` when a build returned one: the caller owns its disposal.
 */
export function* buildBodyArchetypeSteps(build, spec, options = {}) {
  let root = null;
  try { root = build(spec); } catch (error) {
    if (typeof options.onBuilt === 'function') options.onBuilt(null);
    return { ok: false, reason: `build-threw:${String((error && error.message) || error)}` };
  }
  if (!root) {
    if (typeof options.onBuilt === 'function') options.onBuilt(null);
    return { ok: false, reason: 'build-returned-nothing' };
  }
  let decorateFault = null;
  try { if (typeof options.decorate === 'function') options.decorate(root, spec); } catch (error) {
    decorateFault = String((error && error.message) || error);
  }
  if (typeof options.onBuilt === 'function') options.onBuilt(root);
  // The live mount runs the same decoration: a body it throws on cannot be reproduced here.
  if (decorateFault) return { ok: false, reason: `decorate-threw:${decorateFault}`, root };
  yield 'build';
  const result = yield* inspectExemplarSteps(root, spec, options);
  result.root = root;
  return result;
}

/** Synchronous build + inspect (tests, tools). */
export function buildBodyArchetype(build, spec, options = {}) {
  return drain(buildBodyArchetypeSteps(build, spec, options));
}

/** Dispose the geometries an archetype owns (merged parts only; shared caches are left alone). */
export function disposeArchetypeParts(lods) {
  for (const entry of lods || []) {
    if (entry.aliasOf) continue;
    for (const part of entry.parts || []) if (part.ownsGeometry && part.geometry) part.geometry.dispose();
  }
}
