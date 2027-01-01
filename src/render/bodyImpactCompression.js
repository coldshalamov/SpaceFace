// CX-018 Gap 1 — restrained metallic impact compression on the struck body.
//
// Drawn-only transform owned by `src/render/feel.js` and applied by `src/render/renderer.js`
// (and readable by instanced body draws). Never mutates simulation state, physics colliders,
// or the camera. Tuned per owner direction (2026-12-02) to read as heavy machined metal taking
// a kinetic wallop — never cartoony rubber-ball squash.
//
// Pure & clock-parameterized (`step(dt)` takes the WorldFrame delta from `feel.frame`).

import { clamp } from '../core/math.js';

export const BODY_IMPACT_COMPRESSION_CAP = 12;

export const BODY_IMPACT_COMPRESSION_TIERS = Object.freeze({
  glance: Object.freeze({ comp: 0, brace: 0, inS: 0, outS: 0, overshoot: 0 }),
  solid: Object.freeze({ comp: 0.08, brace: 0.032, inS: 0.060, outS: 0.140, overshoot: 0.03 }),
  contact: Object.freeze({ comp: 0.12, brace: 0.048, inS: 0.060, outS: 0.160, overshoot: 0.04 }),
  crushing: Object.freeze({ comp: 0.16, brace: 0.064, inS: 0.060, outS: 0.180, overshoot: 0.05 }),
  // A hull the pilot drove a boosting ship through. It folds and does not spring back: it is on its way to pieces.
  rammed: Object.freeze({ comp: 0.42, brace: 0.15, inS: 0.070, outS: 0.500, overshoot: 0 }),
});


// Contact-trigger severity carried over from the retired child-hull yield channel. The
// body-impact owner classifies it into the shared deformation tiers; systems may trigger it,
// but no other system may deform the hull.
export const CONTACT_SQUASH_DV_FLOOR = 10;
export const CONTACT_SQUASH_DV_FULL = 34;
export const CONTACT_SQUASH_REF_MASS = 280;

export function massYieldScale(massT) {
  const mass = Number(massT);
  const m = Number.isFinite(mass) && mass > 0 ? mass : CONTACT_SQUASH_REF_MASS;
  return clamp(Math.sqrt(CONTACT_SQUASH_REF_MASS / m), 0.14, 1.4);
}

// How fast a hull answers a load, as a multiplier on presentation time. Live hulls run from 11 t
// to 600 t. Scaling time keeps the peak of a kick where it was authored and only stretches how
// long the body takes to load and settle. An unknown mass keeps the reference pace.
const SETTLE_REF_MASS = 24;

export function hullSettlePace(massT) {
  const mass = Number(massT);
  if (!Number.isFinite(mass) || mass <= 0) return 1;
  return clamp(Math.pow(SETTLE_REF_MASS / mass, 0.25), 0.5, 1.2);
}

export function contactSquashImpulse(dv, massT) {
  const v = Number(dv);
  if (!Number.isFinite(v) || v < CONTACT_SQUASH_DV_FLOOR) return 0;
  const span = CONTACT_SQUASH_DV_FULL - CONTACT_SQUASH_DV_FLOOR;
  const u = clamp((v - CONTACT_SQUASH_DV_FLOOR) / span, 0, 1.35);
  return u * massYieldScale(massT);
}

export function resolveContactSquashTier(dv, massT) {
  const impulse = contactSquashImpulse(dv, massT);
  if (!(impulse > 0)) return null;
  if (impulse >= 1.0) return 'crushing';
  if (impulse >= 0.42) return 'contact';
  return 'solid';
}

// Thresholds matching masslineImpacts.js (glance < 55, solid 55..94.9, crushing >= 95 WU/s).
export const PLAYER_HEAVY_STRIKE_SOLID_SPEED = 55;
export const PLAYER_HEAVY_STRIKE_CRUSHING_SPEED = 95;
export const PLAYER_HEAVY_STRIKE_MASS_RATIO = 2;

const INITIAL_CONTACT_FRACTION = 0.45;
const RELEASE_ZERO_CROSS = 0.55;

/**
 * Evaluate the signed axial compression amount for an impact record at elapsed time `t`.
 * Positive values compress along the contact normal; small negative values are the single
 * crisp metallic settle rebound (zero under reducedMotion). Returns 0 when finished.
 */
export function evaluateImpactCompression(tier, elapsedS, reducedMotion = false) {
  if (!tier || !(tier.comp > 0)) return { comp: 0, brace: 0, done: true };
  const totalS = tier.inS + tier.outS;
  const t = Number.isFinite(elapsedS) ? Math.max(0, elapsedS) : totalS;
  if (!(totalS > 0) || t >= totalS) return { comp: 0, brace: 0, done: true };

  const scale = reducedMotion ? 0.5 : 1;
  const compPeak = tier.comp * scale;
  const bracePeak = tier.brace * scale;
  const overshoot = reducedMotion ? 0 : tier.overshoot;

  let factor = 0;
  if (t < tier.inS && tier.inS > 0) {
    const u = t / tier.inS;
    // Start already biting on contact frame so frame 0 reads immediately, peaking at inS.
    const rise = 1 - (1 - u) * (1 - u);
    factor = INITIAL_CONTACT_FRACTION + (1 - INITIAL_CONTACT_FRACTION) * rise;
    return { comp: compPeak * factor, brace: bracePeak * factor, done: false };
  }

  const u = tier.outS > 0 ? Math.min(1, (t - tier.inS) / tier.outS) : 1;
  if (!(overshoot > 0)) {
    const decay = (1 - u) * (1 - u);
    return { comp: compPeak * decay, brace: bracePeak * decay, done: false };
  }

  if (u < RELEASE_ZERO_CROSS) {
    const k = u / RELEASE_ZERO_CROSS;
    const ease = 1 - k * k * (3 - 2 * k);
    return { comp: compPeak * ease, brace: bracePeak * ease, done: false };
  }

  const k = (u - RELEASE_ZERO_CROSS) / (1 - RELEASE_ZERO_CROSS);
  const rebound = -Math.sin(k * Math.PI);
  const ratio = compPeak > 0 ? overshoot / compPeak : 0;
  return {
    comp: overshoot * rebound,
    brace: bracePeak * ratio * rebound,
    done: false,
  };
}

/**
 * Resolve tier name ('glance' | 'solid' | 'crushing') for a player strike by a heavier body.
 * Returns null if the striker is under 2x the player's mass or below the solid speed floor.
 */
export function resolvePlayerHeavyStrikeTier(playerMass, otherMass, closingSpeed) {
  const pm = Number(playerMass);
  const om = Number(otherMass);
  const spd = Number(closingSpeed);
  if (!(pm > 0) || !(om > 0) || !(spd >= PLAYER_HEAVY_STRIKE_SOLID_SPEED)) return null;
  if (om < pm * PLAYER_HEAVY_STRIKE_MASS_RATIO) return null;
  return spd >= PLAYER_HEAVY_STRIKE_CRUSHING_SPEED ? 'crushing' : 'solid';
}

function unitXZ(nx, nz) {
  const x = Number(nx);
  const z = Number(nz);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const len = Math.hypot(x, z);
  if (!(len > 1e-6)) return null;
  return { x: x / len, z: z / len };
}

// The occupant that took the hit. Entity ids recycle, so the id alone can hand a dead body's
// dent to its replacement.
function occupantOf(state, entityId) {
  const ents = state && state.entities;
  const body = ents && typeof ents.get === 'function' ? ents.get(entityId) : null;
  return Number.isSafeInteger(body?.occupantGeneration) ? body.occupantGeneration : null;
}

function distSqToPlayer(state, entityId, fallbackPos) {
  const ents = state && state.entities;
  const player = state && state.playerId != null && ents && typeof ents.get === 'function'
    ? ents.get(state.playerId)
    : null;
  if (!player || !player.pos) return 0;
  const body = entityId != null && ents && typeof ents.get === 'function'
    ? ents.get(entityId)
    : null;
  const pos = (body && body.pos) || fallbackPos;
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return Infinity;
  const dx = pos.x - player.pos.x;
  const dz = pos.z - player.pos.z;
  return dx * dx + dz * dz;
}

/**
 * Per-body impact compression book owned by `feel.js`.
 * Tracks at most `cap` (12) active bodies at once; when full, the nearest to the player win.
 */
export function createBodyImpactCompressionBook(cap = BODY_IMPACT_COMPRESSION_CAP) {
  const maxActive = Math.max(1, Math.trunc(Number(cap) || BODY_IMPACT_COMPRESSION_CAP));
  const active = new Map(); // entityId -> { entityId, tierName, tier, nx, nz, elapsedS, comp, brace, reducedMotion, lastPos }
  // CX-113: a drawn-only swell rides the same squash owner. The Iron Maw's hull takes 6% on
  // each swallow and settles; no collider or simulation value changes.
  const swells = new Map(); // entityId -> { elapsedS, durationS, amount }

  return {
    cap: maxActive,

    record(entityId, rating, normal, state = null, reducedMotion = false, pos = null) {
      if (entityId == null) return false;
      // The tier table owns the rating vocabulary: any tier with real compression records,
      // including the mid-tier 'contact' resolveContactSquashTier returns. Unknown and
      // zero-compression ratings ('glance') record nothing.
      const tier = typeof rating === 'string' ? BODY_IMPACT_COMPRESSION_TIERS[rating] : null;
      if (!tier || !(tier.comp > 0)) return false;
      const tierName = rating;

      const dir = normal ? unitXZ(normal.x, normal.z) : null;
      const nx = dir ? dir.x : 1;
      const nz = dir ? dir.z : 0;

      const generation = occupantOf(state, entityId);
      let existing = active.get(entityId);
      if (existing && generation != null && existing.generation != null
          && existing.generation !== generation) {
        active.delete(entityId);
        existing = null;
      }
      if (existing) {
        // Keep the stronger tier if already active, or refresh on equal/stronger hit.
        if (tier.comp >= existing.tier.comp || existing.elapsedS >= existing.tier.inS) {
          existing.tierName = tierName;
          existing.tier = tier;
          existing.nx = nx;
          existing.nz = nz;
          existing.elapsedS = 0;
          existing.reducedMotion = reducedMotion === true;
          if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
            existing.lastPosX = pos.x;
            existing.lastPosZ = pos.z;
          }
          const eval0 = evaluateImpactCompression(tier, 0, existing.reducedMotion);
          existing.comp = eval0.comp;
          existing.brace = eval0.brace;
        }
        return true;
      }

      if (active.size >= maxActive) {
        const candidateDistSq = distSqToPlayer(state, entityId, pos);
        let farthestId = null;
        let farthestDistSq = -1;
        for (const [id, rec] of active) {
          const dSq = distSqToPlayer(state, id, rec.lastPosX != null ? { x: rec.lastPosX, z: rec.lastPosZ } : null);
          if (dSq > farthestDistSq) {
            farthestDistSq = dSq;
            farthestId = id;
          }
        }
        if (farthestId == null || candidateDistSq >= farthestDistSq) return false;
        active.delete(farthestId);
      }

      const rm = reducedMotion === true;
      const eval0 = evaluateImpactCompression(tier, 0, rm);
      active.set(entityId, {
        entityId,
        generation,
        tierName,
        tier,
        nx,
        nz,
        elapsedS: 0,
        comp: eval0.comp,
        brace: eval0.brace,
        reducedMotion: rm,
        lastPosX: pos && Number.isFinite(pos.x) ? pos.x : null,
        lastPosZ: pos && Number.isFinite(pos.z) ? pos.z : null,
      });
      return true;
    },

    step(dt, reducedMotion = null) {
      const stepDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
      if (active.size === 0 && swells.size === 0) return 0;
      for (const [id, rec] of active) {
        if (typeof reducedMotion === 'boolean') rec.reducedMotion = reducedMotion;
        rec.elapsedS += stepDt;
        const next = evaluateImpactCompression(rec.tier, rec.elapsedS, rec.reducedMotion);
        if (next.done) {
          active.delete(id);
        } else {
          rec.comp = next.comp;
          rec.brace = next.brace;
        }
      }
      for (const [id, rec] of swells) {
        rec.elapsedS += stepDt;
        if (rec.elapsedS >= rec.durationS) swells.delete(id);
      }
      return active.size;
    },

    /** Start (or refresh) a drawn-only hull swell on `entityId`. Returns true when accepted. */
    recordSwell(entityId, durationS = 0.35, amount = 0.06) {
      if (entityId == null) return false;
      const duration = Number.isFinite(durationS) && durationS > 0 ? durationS : 0.35;
      const delta = Number.isFinite(amount) && amount > 0 ? amount : 0.06;
      swells.set(entityId, { elapsedS: 0, durationS: duration, amount: delta });
      return true;
    },

    /** Current swell factor (1 = none). Pure read; no allocation. */
    swellFor(entityId) {
      if (entityId == null) return 1;
      const rec = swells.get(entityId);
      if (!rec) return 1;
      const u = Math.min(1, Math.max(0, rec.elapsedS / rec.durationS));
      return 1 + rec.amount * Math.sin(u * Math.PI);
    },

    get(entityId) {
      return entityId != null ? active.get(entityId) || null : null;
    },

    size() {
      return active.size;
    },

    swellCount() {
      return swells.size;
    },

    clear() {
      active.clear();
      swells.clear();
    },

    entries() {
      return active.values();
    },
  };
}

/**
 * Compute local-space scale multipliers `{ sx, sy, sz }` for a mesh with yaw `rotY`
 * experiencing world-normal compression `(nx, nz, comp, brace)`. Writes into `out`.
 */
export function localImpactScaleMultipliers(rotY, nx, nz, comp, brace, out = null) {
  const res = out || { sx: 1, sy: 1, sz: 1 };
  const theta = Number.isFinite(rotY) ? rotY : 0;
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  // Inverse-rotate world normal into mesh local XZ frame.
  const lnx = nx * c - nz * s;
  const lnz = nx * s + nz * c;
  const wx2 = lnx * lnx;
  const wz2 = lnz * lnz;
  res.sx = 1 - comp * wx2 + brace * wz2;
  res.sz = 1 - comp * wz2 + brace * wx2;
  res.sy = 1 + brace * 0.5;
  return res;
}

// Per-mesh scale state so compression composes cleanly with any authored base scale
// (and with wreck death-spiral scaling) and restores cleanly to base scale when done.
const meshScaleRecords = new WeakMap();
const _scaleScratch = { sx: 1, sy: 1, sz: 1 };
const SCALE_EPS = 1e-5;

/**
 * Apply or restore impact compression on an entity's mesh root.
 * Hot-path cost when idle: one Map.get + one WeakMap.get (0 allocations).
 */
export function applyBodyImpactCompression(entityId, mesh, book) {
  if (!mesh || !mesh.scale) return false;
  let rec = book && entityId != null ? book.get(entityId) : null;
  if (rec && rec.generation != null) {
    const occupant = mesh.userData?.presentationOccupantGeneration;
    if (occupant != null && occupant !== rec.generation) rec = null;
  }
  const swell = book && typeof book.swellFor === 'function' && typeof book.swellCount === 'function'
    && book.swellCount() > 0 ? book.swellFor(entityId) : 1;
  let state = meshScaleRecords.get(mesh);

  if (!rec && swell === 1) {
    if (state && state.active) {
      // Only restore if nothing else overwrote mesh.scale since our last frame.
      if (Math.abs(mesh.scale.x - state.lastX) < SCALE_EPS
          && Math.abs(mesh.scale.y - state.lastY) < SCALE_EPS
          && Math.abs(mesh.scale.z - state.lastZ) < SCALE_EPS) {
        mesh.scale.set(state.baseX, state.baseY, state.baseZ);
        if (mesh.matrixAutoUpdate === false && typeof mesh.updateMatrix === 'function') mesh.updateMatrix();
      }
      state.active = false;
    }
    return false;
  }

  if (!state) {
    state = {
      active: false,
      baseX: mesh.scale.x,
      baseY: mesh.scale.y,
      baseZ: mesh.scale.z,
      lastX: mesh.scale.x,
      lastY: mesh.scale.y,
      lastZ: mesh.scale.z,
    };
    meshScaleRecords.set(mesh, state);
  } else if (!state.active
      || Math.abs(mesh.scale.x - state.lastX) >= SCALE_EPS
      || Math.abs(mesh.scale.y - state.lastY) >= SCALE_EPS
      || Math.abs(mesh.scale.z - state.lastZ) >= SCALE_EPS) {
    // Capture live base scale when entering compression or if another owner (e.g. wreck shrink)
    // updated the base scale earlier this frame.
    state.baseX = mesh.scale.x;
    state.baseY = mesh.scale.y;
    state.baseZ = mesh.scale.z;
  }

  const rotY = mesh.rotation ? mesh.rotation.y : 0;
  const mul = rec
    ? localImpactScaleMultipliers(rotY, rec.nx, rec.nz, rec.comp, rec.brace, _scaleScratch)
    : { sx: 1, sy: 1, sz: 1 };
  if (swell !== 1) {
    mul.sx *= swell;
    mul.sy *= swell;
    mul.sz *= swell;
  }
  const nextX = state.baseX * mul.sx;
  const nextY = state.baseY * mul.sy;
  const nextZ = state.baseZ * mul.sz;
  mesh.scale.set(nextX, nextY, nextZ);
  if (mesh.matrixAutoUpdate === false && typeof mesh.updateMatrix === 'function') mesh.updateMatrix();
  state.lastX = nextX;
  state.lastY = nextY;
  state.lastZ = nextZ;
  state.active = true;
  return true;
}
