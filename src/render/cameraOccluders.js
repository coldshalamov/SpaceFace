import { asteroidClearanceSpanHint, stationSightlineDip } from './cameraClearanceGuard.js';

// Camera-sightline occluder relief (presentation only — never writes sim state).
//
// The world is 2.5D: every gameplay body is authored on the play plane (y = 0) and the chase
// camera looks down at it. A solid body that lands between the camera and the player still
// buries the ship — at mining/boost camera distances a near-camera rock draws 5–10× the hull,
// and a latched container once filled half the frame. The sightline fix is not alpha (pooled
// asteroid and authored-package instances share materials and carry no per-instance opacity);
// it is a duck: the occluder's root slides below the plane until its top clears the ray to the
// player. Root position feeds every submission path — asteroid InstancedMesh chunks recompose
// the owner root each sync, authored pool proxies derive their submitted matrixWorld from the
// owner, and direct meshes follow the render traversal — so one write covers all three without
// tearing the body apart.
//
// Per frame the renderer hands this the classified entity frame plus the settled camera and the
// presented player position; entries ease toward their required depth and ease back when the
// corridor clears. Decorative parallax debris is deliberately far below the plane already and is
// never an entity record, so the duck touches gameplay bodies only.
//
// A ducked body is drawn right under the pilot, so it shows by itself what stops the ship. Nothing is
// drawn round it (owner, 2026-11-23: no rings around things).

// A body smaller than this cannot bury the player; a body larger than this is landmark scale —
// camera clearance already lifts the camera over its roof, and a proportional duck would have
// to move hundreds of WU to clear the ray.
export const OCCLUDER_MIN_RADIUS = 12;
export const OCCLUDER_MAX_RADIUS = 160;

// Clearance kept between the sightline and the body's top once it has ducked.
const CLEARANCE_WU = 8;
// A deep duck is capped so the body never vanishes entirely below the frame — it eases out of
// the sightline, not out of the world.
const MAX_DIP_RADIUS_FACTOR = 1.8;
const MAX_DIP_PAD_WU = 12;

// Dip rates (WU/s). Dropping out of the player's sightline is urgent; rising back is leisurely
// so a skimming body does not yo-yo.
const DIP_DOWN_WU_PER_S = 220;
const DIP_UP_WU_PER_S = 90;

// A body still counts as "in the corridor" while the ray would re-clip it within this lateral
// pad — prevents flicker on bodies hovering at the corridor edge.
const EXIT_PAD_RADIUS_FACTOR = 0.12;

// Entity kinds that may stand between the camera and the player. Player/self, effects, pickups
// and projectiles are excluded by construction.
const OCCLUDER_TYPES = new Set([
  'asteroid', 'wreck', 'payload', 'station', 'place', 'ship',
  'beacon', 'drone', 'structure', 'mine', 'bomb', 'charge', 'cache',
]);

// FOUNDRY-HALL-1: while a stage with a real floor just under the play plane is mounted (the
// Foundry level), the duck is off: a ducked rock or hull would sink into the floor. The level is
// composed so its fixed solids are squat (or narrow) and never bury the ship from this camera.
const floorStages = new Map();

/** Register (`y` finite) or release a stage whose floor top sits at world `y`. */
export function setCameraOccluderFloor(owner, y) {
  if (owner == null) return;
  if (Number.isFinite(y)) floorStages.set(owner, y);
  else floorStages.delete(owner);
}

export function createCameraOccluderState() {
  return {
    // entityId -> { dip, applied, mesh } — `applied` is the depth currently written onto the
    // root, `dip` the eased value; mesh is retained so an entity leaving the set can be restored.
    entries: new Map(),
    // owner root -> depth, for the authored-instance pool submission path (keyed by the owner
    // object the slots hang their proxies under, not the entity id).
    sinkByOwner: new Map(),
    deckMounts: [],
    changedIds: [],
    sinksDirty: false,
    occludingCount: 0,
  };
}

export function occluderDuckCandidate(entity) {
  if (!entity || entity.alive === false) return false;
  if (!OCCLUDER_TYPES.has(entity.type)) return false;
  const radius = occluderRadius(entity);
  return radius >= OCCLUDER_MIN_RADIUS && radius <= OCCLUDER_MAX_RADIUS;
}

function occluderRadius(entity) {
  const radius = Number(entity && entity.radius);
  return Number.isFinite(radius) ? Math.abs(radius) : 0;
}

/**
 * Advance every occluder candidate one frame.
 *
 * @param {object} state created by createCameraOccluderState()
 * @param {Array} records renderEntityFrame classified records (record.entity/.mesh/.x/.y/.z)
 * @param {object} cameraPos chase camera position, same local frame as record positions
 * @param {object} focusPos presented player position (the end of the protected sightline)
 * @param {number} dt frame delta seconds (already timescale-scaled by the caller)
 * @param {object} [opts] { playerId, recordById, recordFrameId } — the protected entity is never
 *   ducked; when recordById + recordFrameId are provided, a tracked entity that fell out of the
 *   candidate bucket while still presented eases back instead of snapping, matching the old
 *   full-scan target=0 path.
 * @returns {boolean} true when any sink value moved (instanced pools must re-submit matrices)
 */
export function updateCameraOccluders(state, records, cameraPos, focusPos, dt, opts = {}) {
  if (!state) return false;
  const entries = state.entries;
  const frameSeen = (state.frameSeq = (state.frameSeq || 0) + 1);
  state.sinkByOwner.clear();
  const deckMounts = state.deckMounts;
  deckMounts.length = 0;
  state.occludingCount = 0;
  const playerId = opts.playerId;
  const recordById = opts.recordById;
  const recordFrameId = opts.recordFrameId;
  const camX = cameraPos.x, camY = cameraPos.y, camZ = cameraPos.z;
  const dx = focusPos.x - camX, dz = focusPos.z - camZ;
  const dy = (Number.isFinite(focusPos.y) ? focusPos.y : 0) - camY;
  const groundSq = dx * dx + dz * dz;
  const lengthSq = groundSq + dy * dy;

  if (Array.isArray(records) && floorStages.size === 0) {
    for (let i = 0; i < records.length; i++) {
      const record = records[i];
      const entity = record && record.entity;
      if (!entity || entity.id === playerId) continue;
      const mesh = record.mesh;
      if (!mesh) continue;
      if (entity.type === 'payload' && mesh.userData?.fitToDeck) deckMounts.push(record);
      // Evaluate at the presented pose: a moving body (a descending gate leaf, a raised
      // platform body) sits where its mesh was presented this frame, not on y = 0. Plane
      // bodies present at y = 0, so their corridor test is unchanged. Entries carry the
      // current duck (`baseY - dip` is written back), so the record's Y is the undipped
      // presented height the pose pass stamped before this pass ran.
      const centreY = Number.isFinite(record.y) ? record.y : 0;
      const radius = occluderRadius(entity);
      const x = record.x - camX, z = record.z - camZ;
      const t = lengthSq > 1e-9 ? (x * dx + (centreY - camY) * dy + z * dz) / lengthSq : 0;
      // A station's dock and towers can enclose the pilot even when its collision
      // core is behind them. A measured opening (zero) must stay open. Only fall
      // back to the core when there is no committed roof to query.
      const stationDip = entity.type === 'station'
        ? stationSightlineDip(mesh, cameraPos, focusPos, CLEARANCE_WU) : null;
      let required = stationDip ?? 0;
      if (stationDip === null && t > 0.02 && t < 0.98) {
        const entry = entries.get(entity.id);
        const rayY = camY + dy * t;
        const lateralX = x - dx * t, lateralZ = z - dz * t;
        // Corridor: the ray must pass through the body's cylinder laterally AND below its top.
        // Once engaged the corridor widens slightly so borderline bodies do not oscillate.
        const pad = entry && entry.dip > 0 ? radius * EXIT_PAD_RADIUS_FACTOR : 0;
        const bodyTop = centreY + radius; // collision radius ≈ visual extent above the presented centre
        const bodyBottom = centreY - radius;
        const blocksSightline = lateralX * lateralX + lateralZ * lateralZ < (radius + pad) * (radius + pad)
          && bodyTop > rayY - CLEARANCE_WU
          && bodyBottom < rayY + CLEARANCE_WU;
        if (blocksSightline) {
          const maxDip = radius * MAX_DIP_RADIUS_FACTOR + MAX_DIP_PAD_WU;
          required = Math.min(Math.max(0, bodyTop - (rayY - CLEARANCE_WU)), maxDip);
        }
      }
      // In a fast bank the lens can cross an entire shoulder in one
      // frame. Clear the part already in front of the pilot immediately.
      // Reuse the same rock envelope as the chase camera, including its
      // raised ridges. The chord shrinks to zero at a glancing pass.
      let cover = 0;
      if (entity.type === 'asteroid' && groundSq > dy * dy && t > 0 && t < 1) {
        const extent = Math.min(asteroidClearanceSpanHint(mesh.userData) * 0.5, radius * 1.5);
        const along = (x * dx + z * dz) / groundSq;
        const side = x * dz - z * dx;
        const chordSq = extent * extent - side * side / groundSq;
        if (chordSq > 0 && along > 0 && along < 1) {
          const height = Math.sqrt(chordSq * lengthSq / groundSq);
          const gap = camY + dy * along - centreY;
          if (gap > -height) {
            cover = Math.min(radius * MAX_DIP_RADIUS_FACTOR + MAX_DIP_PAD_WU,
              height + CLEARANCE_WU - gap);
            required = Math.max(required, cover);
          }
        }
      }
      if (required > 0 || entries.has(entity.id)) {
        let entry = entries.get(entity.id);
        if (!entry) {
          entry = { dip: 0, applied: 0, target: 0, mesh, seen: 0, baseY: centreY };
          entries.set(entity.id, entry);
        } else if (entry.mesh !== mesh) {
          // Root rebuilt while ducked (LOD/hot-reload): restore the old root so it cannot
          // linger below the plane, then carry the depth onto the new one.
          restoreOccluderDip(entry);
          entry.applied = 0;
          entry.dip = 0;
        }
        // A dock transition can present the flight scene with stopped time. Clear
        // the initial obstruction before handing back control. Moving approaches
        // and the return to the play plane keep the normal easing.
        if (stationDip > 0 && (frameSeen === 1 || dt === 0)) entry.dip = Math.max(entry.dip, stationDip);
        if (cover > entry.dip) entry.dip = cover;
        entry.mesh = mesh;
        if (entity.type === 'station') entry.stationId = entity.data?.stationId;
        entry.baseY = centreY;
        entry.target = required;
        entry.seen = frameSeen;
      }
    }
  }

  // Ease every live entry toward its target; restore and purge entities no longer in the set.
  const changedIds = state.changedIds;
  changedIds.length = 0;
  const rateDown = DIP_DOWN_WU_PER_S * dt;
  const rateUp = DIP_UP_WU_PER_S * dt;
  for (const [id, entry] of entries) {
    if (entry.seen !== frameSeen) {
      const record = recordById && recordById.get ? recordById.get(id) : null;
      const stillPresented = record
        && record.seenFrame === recordFrameId
        && record.visible !== false
        && record.viewCulled !== true
        && !!record.mesh;
      if (stillPresented) {
        // Dropped out of the candidate bucket while its record still presents — the old
        // full-scan path reached this entity every frame, so keep the eased target=0 rather
        // than snapping its root back to the plane.
        entry.target = 0;
        entry.seen = frameSeen;
      } else {
        // Entity left the classified set this frame — restore the root once, then forget it.
        restoreOccluderDip(entry);
        entries.delete(id);
        changedIds.push(id);
        continue;
      }
    }
    const target = entry.target || 0;
    if (entry.dip < target) entry.dip = Math.min(target, entry.dip + rateDown);
    else if (entry.dip > target) entry.dip = Math.max(target, entry.dip - rateUp);
    const dip = entry.dip < 0.01 ? 0 : entry.dip;
    // The pose pass rewrites position.y = 0 every synced frame, so an active duck must be
    // re-written every frame — `applied` records depth changes for the instanced pools' dirty
    // gates, not whether the write is still needed.
    if (dip !== entry.applied) changedIds.push(id);
    if (dip > 0) {
      applyOccluderDip(entry, dip);
      state.occludingCount++;
      state.sinkByOwner.set(entry.mesh, dip);
    } else if (entry.applied !== 0) {
      restoreOccluderDip(entry);
    } else {
      entry.applied = 0;
    }
    if (dip === 0 && target === 0) entries.delete(id);
  }
  // A destructible attachment has a separate collision body. Only the
  // joining hardware may follow the difference between the two final poses.
  for (let i = 0; i < deckMounts.length; i++) {
    const { mesh, entity } = deckMounts[i];
    let deckY = 0;
    if (entries.size) {
      for (const entry of entries.values()) {
        if (entry.stationId && entry.stationId === entity.data.stationId) {
          deckY = entry.mesh.position.y;
          break;
        }
      }
    }
    mesh.userData.fitToDeck(deckY);
  }
  state.sinksDirty = changedIds.length > 0;
  return state.sinksDirty;
}

function applyOccluderDip(entry, dip) {
  const mesh = entry.mesh;
  if (!mesh || !mesh.position) return;
  mesh.position.y = (Number.isFinite(entry.baseY) ? entry.baseY : 0) - dip;
  // Roots frozen by the submit lanes compose on demand — the local recompose here is what lets
  // the duck reach matrixWorld (asteroid pool, authored proxies, render traversal all read it).
  mesh.updateMatrix();
  entry.applied = dip;
}

function restoreOccluderDip(entry) {
  const mesh = entry && entry.mesh;
  if (mesh && mesh.position && entry.applied !== 0) {
    mesh.position.y = Number.isFinite(entry.baseY) ? entry.baseY : 0;
    if (typeof mesh.updateMatrix === 'function') mesh.updateMatrix();
  }
  entry.applied = 0;
}

/** Diagnostics for probes/tests: entities currently ducked out of the sightline. */
export function cameraOccluderDiagnostics(state) {
  const out = { active: 0, deepest: 0, entries: [] };
  if (!state) return out;
  for (const [id, entry] of state.entries) {
    if (entry.dip <= 0) continue;
    out.active++;
    out.deepest = Math.max(out.deepest, entry.dip);
    out.entries.push({ id, dip: entry.dip, target: entry.target });
  }
  return out;
}
