import * as THREE from 'three';
import { effectiveTetherMaxLength, withinLatchReach } from '../combat/attachments.js';
import { ATTACHMENT_DEFS } from '../data/combatDefs.js';

// The gate can sit between the eye and the body already marked for F.
// Reuse that submitted choice. A new ray here could uncover a different
// ship from the one the press will take. Read the new pose of the same life.
const standardLine = ATTACHMENT_DEFS.find(def => def.id === 'tether_standard');
export function foundryMarkedRopePoint(state, meshes, pilot, frustum, out) {
  const mark = state?.render?.getSubmittedLineMark?.();
  if (!mark?.displayed || !mark.submittedPicture || mark.sourceId !== state.playerId
    || mark.selected?.status !== 'ready') return null;
  const { targetId, occupantGeneration } = mark.selected;
  const source = state.entities.get(mark.sourceId);
  const body = state.entities.get(targetId);
  const mesh = meshes?.get(targetId);
  if (!source || source.alive === false || (source.occupantGeneration ?? null) !== mark.sourceGeneration
    || !body || body.alive === false || (body.occupantGeneration ?? null) !== (occupantGeneration ?? null)
    || !mesh?.parent || !mesh.visible) return null;
  out.setFromMatrixPosition(mesh.matrixWorld);
  return frustum.containsPoint(out)
    && withinLatchReach(pilot, out, body, effectiveTetherMaxLength(standardLine, source, state)) ? out : null;
}

// Presentation-only sightline test for the Foundry's procedural box rows.
// Rows are hall-local [x, y, z, width, height, depth, hex, yaw].

// The corridor must clear the visible hull, not just the centre point: a wall touching the
// camera-to-centre ray leaves half the ship and its attached Line hidden behind steel.
const ENTER_PAD_WU = 16;
const ENTER_CLEARANCE_WU = 3;
const EXIT_PAD_WU = 18;
const EXIT_CLEARANCE_WU = 6;
const START_T = 0.035;
const END_T = 0.965;

export const FOUNDRY_SIGHTLINE_ROW_TEST = Object.freeze({
  enter: { padWu: ENTER_PAD_WU, clearanceWu: ENTER_CLEARANCE_WU },
  exit: { padWu: EXIT_PAD_WU, clearanceWu: EXIT_CLEARANCE_WU },
});

/**
 * True when the box row intersects the camera→player sightline. The XZ intersection
 * is exact for the row's yaw; height is then tested over that same segment interval.
 * Hot path: no allocation; the caller runs this for every procedural row each frame.
 */
export function foundryRowBlocksSightline(row, camera, focus, opts = {}) {
  if (!row || !camera || !focus) return false;
  const pad = Number.isFinite(opts.padWu) ? Math.max(0, opts.padWu) : ENTER_PAD_WU;
  const clearance = Number.isFinite(opts.clearanceWu) ? Math.max(0, opts.clearanceWu) : ENTER_CLEARANCE_WU;
  const [x, y, z, width, height, depth, , yaw = 0] = row;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)
    || !Number.isFinite(width) || !Number.isFinite(height) || !Number.isFinite(depth) || width <= 0 || height <= 0 || depth <= 0) return false;

  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const cdx = camera.x - x;
  const cdz = camera.z - z;
  const fdx = focus.x - x;
  const fdz = focus.z - z;
  const cx = cos * cdx - sin * cdz;
  const cz = sin * cdx + cos * cdz;
  const fx = cos * fdx - sin * fdz;
  const fz = sin * fdx + cos * fdz;
  const dx = fx - cx;
  const dz = fz - cz;

  let t0 = START_T;
  let t1 = END_T;
  for (let axis = 0; axis < 2; axis++) {
    const p = axis === 0 ? cx : cz;
    const d = axis === 0 ? dx : dz;
    const half = (axis === 0 ? width : depth) * 0.5 + pad;
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(p) > half) return false;
      continue;
    }
    let a = (-half - p) / d;
    let b = (half - p) / d;
    if (a > b) {
      const swap = a;
      a = b;
      b = swap;
    }
    if (a > t0) t0 = a;
    if (b < t1) t1 = b;
    if (t0 > t1) return false;
  }

  const cy = Number.isFinite(camera.y) ? camera.y : 0;
  const fy = Number.isFinite(focus.y) ? focus.y : 0;
  const ya = cy + (fy - cy) * t0;
  const yb = cy + (fy - cy) * t1;
  const rayLow = Math.min(ya, yb) - clearance;
  const rayHigh = Math.max(ya, yb) + clearance;
  const bottom = y - height * 0.5;
  const top = y + height * 0.5;
  return rayLow <= top && rayHigh >= bottom;
}

/**
 * Sightline cutaway for instanced rows whose poses MOVE between frames (press rams,
 * blast-door leaves): unlike the static machinery publisher, the presented row is
 * re-derived from the instance matrix the producer just posed, every call. An instance
 * crossing the camera→player corridor collapses to a thin strip at its bottom edge —
 * the gameplay (collision) edge stays readable while the face above it stops hiding
 * the pilot — and the presented pose is restored once the corridor clears. Only drawn
 * instances (`mesh.count`) are tested, and only intersecting ones are cut.
 *
 * Call this after the producer posed the instances this frame (in the Foundry frame
 * that is `applyStaticSectorVisibility`, which already runs after the set's frame
 * advance). If the producer rewrites a cut instance with a newer pose, the strip check
 * below notices, re-snapshots, and re-evaluates at the new presented pose.
 */
export function createMovingRowSightlineCutaway(mesh, count, opts = {}) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const edgeWu = Number.isFinite(opts.edgeWu) && opts.edgeWu >= 0 ? opts.edgeWu : 1;
  const presented = new Float32Array(n * 16);
  const hidden = new Uint8Array(n);
  const snapshotted = new Uint8Array(n);
  const inverse = new THREE.Matrix4();
  const camWorld = new THREE.Vector3();
  const camLocal = new THREE.Vector3();
  const focusWorld = new THREE.Vector3();
  const focusLocal = new THREE.Vector3();
  const loadLocal = new THREE.Vector3(), lockLocal = new THREE.Vector3();
  const currentM = new THREE.Matrix4();
  const stripM = new THREE.Matrix4();
  const row = [0, 0, 0, 1, 1, 1, 0, 0];


  function snapshot(i, elements) {
    presented.set(elements, i * 16);
    snapshotted[i] = 1;
  }

  // The bottom-edge strip for instance i's presented snapshot, in stripM.
  function stripFor(i) {
    // Overhead hardware has no collision edge to show. Flattening just its
    // height would still leave the entire top face between camera and ship.
    if (edgeWu === 0) return stripM.makeScale(0.0001, 0.0001, 0.0001)
      .setPosition(presented[i * 16 + 12], presented[i * 16 + 13], presented[i * 16 + 14]).elements;
    const el = stripM.elements;
    const base = i * 16;
    for (let k = 0; k < 16; k++) el[k] = presented[base + k];
    const yLen = Math.hypot(el[4], el[5], el[6]);
    if (yLen > edgeWu) {
      const f = edgeWu / yLen;
      const ux = el[4] / yLen, uy = el[5] / yLen, uz = el[6] / yLen;
      const back = -((yLen - edgeWu) * 0.5);
      el[12] += ux * back; el[13] += uy * back; el[14] += uz * back;
      el[4] *= f; el[5] *= f; el[6] *= f;
    }
    return el;
  }

  function isStripWritten(i, elements) {
    const el = stripFor(i);
    for (let k = 0; k < 16; k++) {
      if (Math.abs(elements[k] - el[k]) > 1e-5) return false;
    }
    return true;
  }

  function rowFromSnapshot(i) {
    const base = i * 16;
    row[0] = presented[base + 12];
    row[1] = presented[base + 13];
    row[2] = presented[base + 14];
    row[3] = Math.hypot(presented[base], presented[base + 1], presented[base + 2]);
    row[4] = Math.hypot(presented[base + 4], presented[base + 5], presented[base + 6]);
    row[5] = Math.hypot(presented[base + 8], presented[base + 9], presented[base + 10]);
    row[7] = Math.atan2(-presented[base + 2], presented[base]);
  }

  return (camera, focus, load = null, lock = null) => {
    const useCamera = !!(camera && focus);
    if (useCamera) {
      if (typeof camera.getWorldPosition === 'function') camera.getWorldPosition(camWorld);
      else camWorld.set(Number(camera.x) || 0, Number(camera.y) || 0, Number(camera.z) || 0);
      if (focus.isVector3) focusWorld.copy(focus);
      else if (typeof focus.getWorldPosition === 'function') focus.getWorldPosition(focusWorld);
      else focusWorld.set(Number(focus.x) || 0, Number(focus.y) || 0, Number(focus.z) || 0);
      inverse.copy(mesh.matrixWorld).invert();
      camLocal.copy(camWorld).applyMatrix4(inverse);
      focusLocal.copy(focusWorld).applyMatrix4(inverse);
      if (load) loadLocal.copy(load).applyMatrix4(inverse);
      if (lock) lockLocal.copy(lock).applyMatrix4(inverse);
    }

    const limit = Math.min(n, Number.isFinite(mesh.count) ? mesh.count : n);
    let changed = false;
    let hiddenCount = 0;
    for (let i = 0; i < limit; i++) {
      mesh.getMatrixAt(i, currentM);
      const cur = currentM.elements;
      const wasHidden = hidden[i] === 1;
      let clobbered = false;
      if (wasHidden && snapshotted[i]) {
        // The producer posed this instance again while it was cut: take the new
        // presented pose as the snapshot before re-evaluating.
        if (!isStripWritten(i, cur)) {
          snapshot(i, cur);
          clobbered = true;
        }
      } else {
        snapshot(i, cur);
      }
      rowFromSnapshot(i);
      const test = wasHidden ? FOUNDRY_SIGHTLINE_ROW_TEST.exit : FOUNDRY_SIGHTLINE_ROW_TEST.enter;
      const blocks = useCamera && (foundryRowBlocksSightline(row, camLocal, focusLocal, test)
        || (load && foundryRowBlocksSightline(row, camLocal, loadLocal, test))
        || (lock && foundryRowBlocksSightline(row, camLocal, lockLocal, test)));
      if (blocks) hiddenCount++;
      if (blocks && (!wasHidden || clobbered)) {
        stripFor(i);
        mesh.setMatrixAt(i, stripM);
        hidden[i] = 1;
        changed = true;
      } else if (!blocks && wasHidden) {
        const el = currentM.elements;
        for (let k = 0; k < 16; k++) el[k] = presented[i * 16 + k];
        mesh.setMatrixAt(i, currentM);
        hidden[i] = 0;

        changed = true;
      }
    }
    if (changed) mesh.instanceMatrix.needsUpdate = true;
    if (mesh.userData) mesh.userData.movingSightlineCutawayCount = hiddenCount;
    return changed;
  };
}
