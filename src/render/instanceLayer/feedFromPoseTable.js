// Pose feed -> instance layer. Reads the rows the renderer already reads today and calls
// layer.setMember / removeMember, interpolating exactly as `applySnapshotPoseToMesh` does:
//   * same bracket (latest + previous snapshot) and the same alpha the renderer resolved
//     (`poseSpanAlpha` / `_resolvePresentationPoseAlpha`; the caller passes it in);
//   * same bounded extrapolation (`resolveExtrapolationAlpha`), same sign-aligned quaternion nlerp,
//     same yaw = -2*atan2(qy, qw), same bank/pitch lerp, same free-attitude conjugate;
//   * same transform chain: root (position - origin, rotation.y = yaw, scale) then a hull node with
//     rotation.x = bank, rotation.z = pitch (Euler XYZ), so matrices equal the Object3D path.
//
// Two row sources:
//   feedColumns(snapshot, previous, alpha, origin, opts)  fence snapshot columns (entityId, position,
//        quaternion, scale, bank, pitch, archetype, flags, generation) - what the renderer samples.
//   feedPoseRows(poseSnapshot, previousPose, alpha, origin, opts)  simPoseTable snapshot rows
//        (POSE_ROW layout: id, x,y,z, rot, bank, pitch, quat) for a table-direct lane.
//
// opts (all callbacks must not allocate):
//   archetypeOf(entityId, archetypeCode, row) -> archetype name | null  (null/undefined = not drawn here)
//   appearanceOf(entityId, out, row) -> boolean   fill the reused `out` appearance; false = leave alone
//   scaleOf(entityId, row) -> number               pose-row source only (columns carry scale)
//   healPose(entityId, x, z, rotY, out)            optional fence correction blend (blendDrawnPose):
//                                                   write out.x, out.z, out.yaw
//   group                                           layer group this feed owns (default 0)
import * as THREE from 'three';
import { resolveExtrapolationAlpha } from '../snapshotFence.js';
import { createAppearance, resetAppearance } from './instanceAppearance.js';

export const FREE_ATTITUDE_FLAG = 1 << 5;

const _euler = new THREE.Euler(0, 0, 0, 'XYZ');
const _quat = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);
const _zero = new THREE.Vector3(0, 0, 0);
const _root = new THREE.Matrix4();
const _hull = new THREE.Matrix4();
const _heal = { x: 0, z: 0, yaw: 0 };

// resolveExtrapolationAlpha returns alpha unchanged for 0 <= alpha <= 1 unless the hop is a
// teleport (> 40 wu per tick of span); only the cheap "obviously not a teleport" case is short-cut.
function poseAlpha(alpha, px, pz, x, z, spanS) {
  if (alpha >= 0 && alpha <= 1) {
    const dx = x - px; const dz = z - pz;
    if (dx < 40 && dx > -40 && dz < 40 && dz > -40) return alpha;
  }
  return resolveExtrapolationAlpha(alpha, px, pz, x, z, spanS);
}

/**
 * Root and hull matrices exactly as the per-entity path builds them (Object3D.updateMatrix).
 * Returns true when a hull matrix was written (a planar body with any bank/pitch).
 */
export function composeBodyMatrices(rootOut, hullOut, x, y, z, yawSin, yawCos, bank, pitch, sx, sy, sz,
  freeQuat = null) {
  _pos.set(x, y, z);
  _scale.set(sx, sy, sz);
  if (freeQuat) {
    rootOut.compose(_pos, freeQuat, _scale);
    return false;
  }
  // Euler(0, y, 0, 'XYZ') collapses to the quaternion (0, sin(y/2), 0, cos(y/2)). The caller hands
  // that pair straight from the pose quaternion (yaw = -2 atan2(qy, qw) => sin(y/2) = -qy/n,
  // cos(y/2) = qw/n), which skips an atan2 + sin + cos per body and agrees with the Object3D path
  // to ~1e-16 (the parity test pins 1e-12).
  _quat.set(0, yawSin, 0, yawCos);
  rootOut.compose(_pos, _quat, _scale);
  if (bank === 0 && pitch === 0) return false;
  _euler.set(bank, 0, pitch, 'XYZ');
  _quat.setFromEuler(_euler);
  hullOut.compose(_zero, _quat, _one);
  return true;
}

export function createPoseFeed(layer, options = {}) {
  const group = options.group | 0;
  const appearance = createAppearance();
  const freeQ = new THREE.Quaternion();
  let prevHash = new Int32Array(0);
  let prevHashMask = 0;
  let hashBuilt = false;
  const feed = { fed: 0, lastRows: 0 };

  function ensureHash(rowCount) {
    let size = 16;
    while (size < rowCount * 2) size <<= 1;
    if (size > prevHash.length) { prevHash = new Int32Array(size); prevHashMask = size - 1; } // load-time growth only
    return size;
  }

  // Open-addressing id -> row table over the previous snapshot. Rebuilt every frame: the fence and
  // the pose reader recycle their snapshot objects, so identity is no proof the rows are unchanged.
  function hashPrevious(ids, count, stride, offset) {
    const size = ensureHash(count);
    const mask = size - 1;
    prevHashMask = mask;
    prevHash.fill(-1, 0, size);
    for (let i = 0; i < count; i++) {
      let slot = (Math.imul(ids[i * stride + offset] | 0, 0x9e3779b1) >>> 7) & mask;
      while (prevHash[slot] >= 0) slot = (slot + 1) & mask;
      prevHash[slot] = i;
    }
  }

  // Rows keep their order from one pack to the next, so the same row index almost always names the
  // same body; the hash is built lazily, only on the first frame row that misses.
  function findPrev(ids, id, stride, offset, generations, generation, row, count) {
    if (row < count && ids[row * stride + offset] === id
      && (!generations || generations[row] === generation)) return row;
    if (!hashBuilt) { hashPrevious(ids, count, stride, offset); hashBuilt = true; }
    const mask = prevHashMask;
    let slot = (Math.imul(id | 0, 0x9e3779b1) >>> 7) & mask;
    for (;;) {
      const row = prevHash[slot];
      if (row < 0) return -1;
      if (ids[row * stride + offset] === id
        && (!generations || generations[row] === generation)) return row;
      slot = (slot + 1) & mask;
    }
  }

  // Pose scratch: doubles travel through one reused object, never through call arguments (a double
  // argument to a call V8 does not inline is boxed, which is per-body garbage).
  const P = { x: 0, y: 0, z: 0, ys: 0, yc: 1, bank: 0, pitch: 0, sx: 1, sy: 1, sz: 1 };

  function submit(id, code, row, free) {
    const archetype = options.archetypeOf(id, code, row);
    if (archetype == null) return;
    let x = P.x; let z = P.z;
    if (options.healPose) {
      const yaw = -2 * Math.atan2(-P.ys, P.yc);
      _heal.x = x; _heal.z = z; _heal.yaw = yaw;
      options.healPose(id, x, z, yaw, _heal);
      x = _heal.x; z = _heal.z;
      if (!free && _heal.yaw !== yaw) { P.ys = Math.sin(_heal.yaw / 2); P.yc = Math.cos(_heal.yaw / 2); }
    }
    const hasHull = composeBodyMatrices(_root, _hull, x, P.y, z, P.ys, P.yc, free ? 0 : P.bank, free ? 0 : P.pitch,
      P.sx, P.sy, P.sz, free ? freeQ : null);
    let app = null;
    if (options.appearanceOf) {
      resetAppearance(appearance);
      if (options.appearanceOf(id, appearance, row)) app = appearance;
    }
    if (layer.setMember(id, archetype, _root, app, hasHull ? _hull : null)) feed.fed++;
  }

  ensureHash(options.maxRows || 4096); // sized at load; a bigger frame grows it once, never in a steady fight

  return {
    stats: feed,

    feedColumns(snapshot, previous, alpha, origin) {
      layer.beginFrame(group);
      feed.fed = 0;
      if (snapshot) {
        const c = snapshot.columns;
        const n = snapshot.count | 0;
        const ox = origin && Number.isFinite(origin.x) ? origin.x : 0;
        const oy = origin && Number.isFinite(origin.y) ? origin.y : 0;
        const oz = origin && Number.isFinite(origin.z) ? origin.z : 0;
        const pc = previous && alpha !== 1 ? previous.columns : null;
        hashBuilt = false;
        const pn = pc ? previous.count | 0 : 0;
        const spanS = pc ? Number(snapshot.simTime) - Number(previous.simTime) : 0;
        for (let i = 0; i < n; i++) {
          const id = c.entityId[i];
          const p = i * 3; const q = i * 4;
          let x = c.position[p]; let y = c.position[p + 1] || 0; let z = c.position[p + 2];
          let qx = c.quaternion[q]; let qy = c.quaternion[q + 1];
          let qz = c.quaternion[q + 2]; let qw = c.quaternion[q + 3];
          let bank = c.bank ? c.bank[i] || 0 : 0;
          let pitch = c.pitch ? c.pitch[i] || 0 : 0;
          if (pc) {
            const pr = findPrev(pc.entityId, id, 1, 0, pc.generation && c.generation ? pc.generation : null,
              c.generation ? c.generation[i] : 0, i, pn);
            if (pr >= 0) {
              const pp = pr * 3; const pq = pr * 4;
              const px = pc.position[pp]; const pz = pc.position[pp + 2];
              const t = poseAlpha(alpha, px, pz, x, z, spanS);
              x = px + (x - px) * t; z = pz + (z - pz) * t;
              const py = pc.position[pp + 1] || 0;
              if (py !== y) y = py + (y - py) * t;
              const pqx = pc.quaternion[pq]; const pqy = pc.quaternion[pq + 1];
              const pqz = pc.quaternion[pq + 2]; const pqw = pc.quaternion[pq + 3];
              if (pqx * qx + pqy * qy + pqz * qz + pqw * qw < 0) { qx = -qx; qy = -qy; qz = -qz; qw = -qw; }
              qx = pqx + (qx - pqx) * t; qy = pqy + (qy - pqy) * t;
              qz = pqz + (qz - pqz) * t; qw = pqw + (qw - pqw) * t;
              if (pc.bank && pc.pitch) {
                bank = pc.bank[pr] + (bank - pc.bank[pr]) * t;
                pitch = pc.pitch[pr] + (pitch - pc.pitch[pr]) * t;
              }
            }
          }
          const free = c.flags ? (c.flags[i] & FREE_ATTITUDE_FLAG) !== 0 : false;
          if (free) {
            const norm = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw) || 1;
            freeQ.set(-qx / norm, -qy / norm, -qz / norm, qw / norm);
          } else {
            const n2 = qy * qy + qw * qw;
            const inv = n2 > 1e-30 ? 1 / Math.sqrt(n2) : 0;
            P.ys = -qy * inv; P.yc = n2 > 1e-30 ? qw * inv : 1;
          }
          const sc = c.scale ? i * 3 : -1;
          P.x = x - ox; P.y = y - oy; P.z = z - oz; P.bank = bank; P.pitch = pitch;
          P.sx = sc >= 0 ? c.scale[sc] : 1; P.sy = sc >= 0 ? c.scale[sc + 1] : 1; P.sz = sc >= 0 ? c.scale[sc + 2] : 1;
          submit(id, c.archetype ? c.archetype[i] : 0, i, free);
        }
        feed.lastRows = n;
      }
      layer.sweep(group);
      return feed;
    },

    feedPoseRows(pose, previous, alpha, origin) {
      layer.beginFrame(group);
      feed.fed = 0;
      if (pose) {
        const rows = pose.rows;
        const n = pose.count | 0;
        const S = 16;
        const ox = origin && Number.isFinite(origin.x) ? origin.x : 0;
        const oy = origin && Number.isFinite(origin.y) ? origin.y : 0;
        const oz = origin && Number.isFinite(origin.z) ? origin.z : 0;
        const prow = previous && alpha !== 1 ? previous.rows : null;
        hashBuilt = false;
        const pn = prow ? previous.count | 0 : 0;
        const spanS = prow ? Number(pose.simTime) - Number(previous.simTime) : 0;
        for (let i = 0, o = 0; i < n; i++, o += S) {
          const id = rows[o];
          let x = rows[o + 3]; let y = rows[o + 4]; let z = rows[o + 5];
          const rot = rows[o + 6];
          let bank = rows[o + 7]; let pitch = rows[o + 8];
          const fx = rows[o + 12]; const fy = rows[o + 13]; const fz = rows[o + 14]; const fw = rows[o + 15];
          const free = fx !== 0 || fy !== 0 || fz !== 0 || fw !== 0;
          let qx = free ? fx : 0; let qy = free ? fy : Math.sin(rot * 0.5);
          let qz = free ? fz : 0; let qw = free ? fw : Math.cos(rot * 0.5);
          if (prow) {
            const pr = findPrev(prow, id, S, 0, null, 0, i, pn);
            if (pr >= 0) {
              const po = pr * S;
              const px = prow[po + 3]; const pz = prow[po + 5];
              const t = poseAlpha(alpha, px, pz, x, z, spanS);
              x = px + (x - px) * t; z = pz + (z - pz) * t;
              const py = prow[po + 4];
              if (py !== y) y = py + (y - py) * t;
              const pfree = prow[po + 12] !== 0 || prow[po + 13] !== 0 || prow[po + 14] !== 0 || prow[po + 15] !== 0;
              const prot = prow[po + 6];
              const pqx = pfree ? prow[po + 12] : 0; const pqy = pfree ? prow[po + 13] : Math.sin(prot * 0.5);
              const pqz = pfree ? prow[po + 14] : 0; const pqw = pfree ? prow[po + 15] : Math.cos(prot * 0.5);
              if (pqx * qx + pqy * qy + pqz * qz + pqw * qw < 0) { qx = -qx; qy = -qy; qz = -qz; qw = -qw; }
              qx = pqx + (qx - pqx) * t; qy = pqy + (qy - pqy) * t;
              qz = pqz + (qz - pqz) * t; qw = pqw + (qw - pqw) * t;
              bank = prow[po + 7] + (bank - prow[po + 7]) * t;
              pitch = prow[po + 8] + (pitch - prow[po + 8]) * t;
            }
          }
          if (free) {
            // Mesh quaternion for a free body is the row attitude itself (pack conjugates, mesh un-conjugates).
            const norm = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw) || 1;
            freeQ.set(qx / norm, qy / norm, qz / norm, qw / norm);
          } else {
            const n2 = qy * qy + qw * qw;
            const inv = n2 > 1e-30 ? 1 / Math.sqrt(n2) : 0;
            P.ys = -qy * inv; P.yc = n2 > 1e-30 ? qw * inv : 1;
          }
          const s = options.scaleOf ? options.scaleOf(id, i) : 1;
          P.x = x - ox; P.y = y - oy; P.z = z - oz; P.bank = bank; P.pitch = pitch;
          P.sx = s; P.sy = s; P.sz = s;
          submit(id, 0, i, free);
        }
        feed.lastRows = n;
      }
      layer.sweep(group);
      return feed;
    },
  };
}
