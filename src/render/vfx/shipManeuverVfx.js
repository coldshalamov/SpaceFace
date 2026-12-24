import { tumbleVfxLooksActive } from '../inactiveVfxPlan.js';
import { projectHullSocket } from '../instanceLayer/poseOffsets.js';
import { sampleHullDisplacement } from '../hullDustWake.js';
import { BODY_SOCKET_ROLES as RCS } from '../thruster/bodySockets.js';
import { npcControlJetsAllocated } from '../npcPropulsionOwnership.js';
import { isCeresWorkfleetPropulsion } from '../ceresWorkfleetVisuals.js';
import { BOLT_HUE_WARM, boltHueFamily } from '../weapons/boltHue.js';
import { resolveVfxAccessibilityProfile } from '../vfxAccessibility.js';
// Short-lived propulsion accents. The VFX instance owns the pools, event wiring, and dash latch;
// this module only emits the existing boost, dash, and RCS pictures through explicit callbacks.

export function presentShipBoost(owner, payload, on, helpers) {
  const entity = helpers.resolveEntity(owner, payload && payload.shipId);
  if (!entity || !owner._scene) return;
  if (helpers.usesProductionThruster(owner, entity)) return;
  if (on) {
    // Boost ignition: a tight rear-nozzle kick, not a ship-sized bloom.
    const color = helpers.engineColor(owner, entity);
    const cf = Math.cos(entity.rot), sf = Math.sin(entity.rot);
    const socket = helpers.trailSocketWorldPose(owner, entity);
    const exhaustX = socket ? socket.forwardX : -cf;
    const exhaustZ = socket ? socket.forwardZ : -sf;
    const rawBx = socket ? socket.x : entity.pos.x - cf * (entity.radius + 2);
    const rawBz = socket ? socket.z : entity.pos.z - sf * (entity.radius + 2);
    const bx = rawBx + exhaustX * helpers.boostNozzleClearance;
    const bz = rawBz + exhaustZ * helpers.boostNozzleClearance;
    const svx = (entity.vel && entity.vel.x) || 0;
    const svz = (entity.vel && entity.vel.z) || 0;
    // Aft-directed exhaust flare instead of an expanding boost ring (no rings around things, owner 2026-11-23).
    const exhaustAngle = Math.atan2(exhaustZ, exhaustX);
    helpers.spawnSprite(owner, helpers.sprites.flash, bx, 0, bz, 0.14, 3.5, 7.5, 0.78, 0.0, '#ffffff', 0, 0);
    helpers.spawnSprite(owner, helpers.sprites.flash, bx, 0, bz, 0.22, 4.5, 10, 0.46, 0.0, color, exhaustX * 5, exhaustZ * 5, 2.4, exhaustAngle);
    helpers.eventLight(owner, { x: bx, z: bz }, 'thrust', { severity: 'boost', color });
    owner._c0.set('#ffffff'); owner._c1.set(color);
    const baseA = socket ? socket.angle : Math.atan2(-sf, -cf);
    const count = Math.max(10, Math.round(22 * (owner._burst || 1)));
    for (let k = 0; k < count; k++) {
      const angle = baseA + (Math.random() - 0.5) * 0.42;
      const speed = 90 + Math.random() * 80;
      helpers.spawnParticle(owner, bx, bz, svx + Math.cos(angle) * speed, svz + Math.sin(angle) * speed,
        0.34, 2.5, 0.0, owner._c0, owner._c1, 1.4, 0, 0);
    }
  }
}

// Phase 3 dash: hot violet afterburner at the nozzles, a brief energy flash, and no HUD word-pop.
// It remains distinct from sustained boost (whiter core, longer rear streak, punch).
export function presentShipDash(owner, payload, helpers) {
  const entity = helpers.resolveEntity(owner, payload && payload.shipId);
  if (!entity || !owner._scene) return;
  // The drive envelope consumes and clears this latch on the next read, so frame pacing does not
  // change the one-flare-per-dash contract.
  if (entity.id === owner.state?.playerId) {
    owner._plumeDashPending = true;
    // A burning production drive flares by itself off that latch. The kick below is only for a dash
    // with no jet at the bells to flare.
    if (helpers.usesProductionThruster(owner, entity) && owner._energy?.plasmaStream?.isDrawingJet?.()) return;
  }
  const cf = Math.cos(entity.rot), sf = Math.sin(entity.rot);
  const socket = helpers.trailSocketWorldPose(owner, entity);
  const exhaustX = socket ? socket.forwardX : -cf;
  const exhaustZ = socket ? socket.forwardZ : -sf;
  const bx = socket ? socket.x : entity.pos.x - cf * (entity.radius + 2);
  const bz = socket ? socket.z : entity.pos.z - sf * (entity.radius + 2);
  // Hot energy palette: white-hot core → violet plasma → deep purple falloff
  const HOT = '#f0e8ff', VIOLET = '#c98cff', PLASMA = '#9b4dff', DEEP = '#5a1fb8';
  const svx = (entity.vel && entity.vel.x) || 0;
  const svz = (entity.vel && entity.vel.z) || 0;
  // Nozzle ignition — hot flash + stretched violet exhaust kick (no rings — owner 2026-11-23).
  const exhaustAngle = Math.atan2(exhaustZ, exhaustX);
  helpers.spawnSprite(owner, helpers.sprites.flash, bx, 0, bz, 0.18, 5.5, 11, 0.95, 0.0, HOT, 0, 0);
  helpers.spawnSprite(owner, helpers.sprites.flash, bx, 0, bz, 0.28, 4.0, 12, 0.7, 0.0, VIOLET, exhaustX * 7, exhaustZ * 7, 2.6, exhaustAngle);
  helpers.eventLight(owner, { x: bx, z: bz }, 'thrust', { severity: 'afterburner', color: VIOLET });
  // Afterburner streak: fast rear particles (hot core → purple exhaust)
  owner._c0.set(HOT); owner._c1.set(DEEP);
  const baseA = socket ? socket.angle : Math.atan2(-sf, -cf);
  const count = Math.max(12, Math.round(28 * (owner._burst || 1)));
  for (let k = 0; k < count; k++) {
    const angle = baseA + (Math.random() - 0.5) * 0.38;
    const speed = 110 + Math.random() * 100;
    const life = 0.38 + Math.random() * 0.22;
    const size = 2.6 + Math.random() * 1.4;
    // Alternate hot-white→violet and violet→deep for a layered plasma look
    if (k & 1) { owner._c0.set(HOT); owner._c1.set(PLASMA); }
    else { owner._c0.set(VIOLET); owner._c1.set(DEEP); }
    helpers.spawnParticle(owner, bx, bz, svx + Math.cos(angle) * speed, svz + Math.sin(angle) * speed,
      life, size, 0.0, owner._c0, owner._c1, 1.35, 0, 0);
  }
}

// A side jet is a short hot tongue rooted at its nozzle: a hostile hull's burns the colour of its guns,
// any other hull's burns its drive colour. It keeps the hull's own speed and is gone in under a tenth of
// a second. The tongue is a pooled streak; the flash sprite is only the seat where it leaves the plate,
// because that family draws a soft translucent sheet: at 15 WU long, white, and left standing where the
// nozzle had been, two of them made a turning 21 WU Wasp look as if it was shedding its wings.
const JET_LIFE_S = 0.09;
const JET_ASPECT = 2;
const JET_COLD = '#c6edff';
function hullJetColor(owner, helpers, entity) {
  // Every wreck is on side 0. Its valves burn as those of the ship it was; scrap with no record burns hot.
  const team = entity?.type === 'wreck'
    ? entity.data?.fractureVisual?.team ?? entity.data?.hulkVisual?.team ?? 1 : entity?.team;
  if (boltHueFamily(team) === 'warm') return BOLT_HUE_WARM.core;
  return entity && helpers.engineColor ? helpers.engineColor(owner, entity) : JET_COLD;
}
function spawnHullJet(owner, helpers, color, vel, x, y, z, dirX, dirZ, length, opacity, tongue = true) {
  const vx = vel?.x || 0, vz = vel?.z || 0;
  const seat = length * 0.36;
  helpers.spawnSprite(owner, helpers.sprites.flash, x, y, z, JET_LIFE_S,
    seat * 0.3, seat / JET_ASPECT, opacity, 0, color, vx, vz, JET_ASPECT, Math.atan2(dirZ, dirX));
  if (!tongue) return;
  const dim = Math.min(1, resolveVfxAccessibilityProfile(owner.state?.settings).flashOpacityScale);
  // It starts a little inside its nozzle, so no gap opens between them.
  owner._spawnProjectileTrailStreak?.(x + dirX * length * 0.34, y, z + dirZ * length * 0.34,
    JET_LIFE_S, length * 0.22, length, opacity * dim, color, vx, vz, dirX, dirZ, 0.85);
}

// Aerospace locomotion receipts (shipMicroMotion, render-side only). Deliberately cue-free:
// maneuvering puffs never touch the scored juice-cue contract.
export function presentShipRcsPulse(owner, payload, helpers) {
  if (!owner._scene || !payload) return;
  if (!Number.isFinite(payload.x) || !Number.isFinite(payload.z)) return;
  // One writer per manoeuvring jet. The allocator fires the family jets of the player and of every
  // presented NPC ship whose applied thrust is known. This puff stays for hulls nothing allocates
  // (worker rows, wrecks, drones, work bodies) and for a dying hull's runaway valves.
  const entity = payload.shipId != null ? helpers.resolveEntity(owner, payload.shipId) : null;
  if (payload.shipId != null) {
    if (entity && payload.shipId === owner.state.playerId) {
      if (helpers.usesProductionThruster(owner, entity)) return;
    } else if (entity && !payload.runaway && owner._energy?.fleet
      && npcControlJetsAllocated(owner.state, entity, owner._scene, isCeresWorkfleetPropulsion(entity))) return;
  }
  const intensity = Math.max(0, Math.min(1, Number(payload.intensity) || 0));
  if (intensity <= 0.01) return;
  const reduced = helpers.isReduced(owner);
  const dirX = Number.isFinite(payload.dirX) ? payload.dirX : 1;
  const dirZ = Number.isFinite(payload.dirZ) ? payload.dirZ : 0;
  const radius = Number.isFinite(payload.radius) && payload.radius > 0 ? payload.radius : 6;
  const length = Math.min(12, radius * (0.14 + 0.18 * intensity)) * (reduced ? 0.7 : 1);
  // Stations are fractions of the hull's radius. On a dart like the Wasp they stand clear of the plate,
  // and a jet seated there was a loose stick beside the nose: seat it further in, at the hull's edge.
  const inset = radius * 0.06;
  spawnHullJet(owner, helpers, hullJetColor(owner, helpers, entity), entity?.vel,
    payload.x - dirX * inset, 0.12, payload.z - dirZ * inset, dirX, dirZ, length, reduced ? 0.55 : 0.9);
}

export const TUMBLE_PLUME_STUTTER_HZ = 14;
export function tumblePlumeStutterOn(simTime) {
  const t = Number.isFinite(simTime) ? simTime : 0;
  return (t * TUMBLE_PLUME_STUTTER_HZ) % 1 < 0.5;
}

export function recoveryDriveOnline(state, entity) {
  if (!entity || entity.alive === false || entity.hull <= 0 || entity.flags?.docked
      || entity.type === 'wreck' || entity.data?.disabled) return false;
  const runtime = state?.combat?.entities?.[entity.id];
  return runtime?.capabilities?.drive !== false && !runtime?.subsystems?.subsystem_drive?.effectiveDisabled;
}

const tip = {};
function emitRecoveryPair(owner, entity, body, helpers, tumble, r, scale, local) {
  if (!recoveryDriveOnline(owner.state, entity)) return false;
  const reduced = helpers.isReduced(owner);
  const sign = Math.sign(tumble.flipAxis === 'roll' ? tumble.rollVel : tumble.flipVel)
    || tumble.flipSign || tumble.yawSign || 1;
  const power = (0.5 + 0.5 * Math.min(1, Math.abs(tumble.visualSpinRate || 0) / 5)) * (reduced ? 0.5 : 1);
  const yaw = body.rot || 0;
  const color = hullJetColor(owner, helpers, entity);
  for (let end = 1; end >= -1; end -= 2) {
    const side = end * sign;
    const role = end > 0 ? (side > 0 ? RCS.RCS_BOW_STARBOARD : RCS.RCS_BOW_PORT)
      : (side > 0 ? RCS.RCS_STERN_STARBOARD : RCS.RCS_STERN_PORT);
    if (!owner._writeRecoverySocket?.(entity, role, tip)) {
      // Some old hulls lack locators. Rotate the authored hull-space lever
      // with the hull, even when the bow is completely inverted.
      projectHullSocket(tip, r * 0.64 * end, r * 0.4 * side, yaw, tumble, local);
      tip.x += body.pos.x;
      tip.z += body.pos.z;
      tip.dx = -Math.sin(yaw) * side * Math.cos(tumble.bank || 0);
      tip.dz = Math.cos(yaw) * side * Math.cos(tumble.bank || 0);
    }
    // The catch is the hardest burn a small ship makes: the same tongue, twice as long.
    spawnHullJet(owner, helpers, color, body.vel, tip.x, tip.y, tip.z, tip.dx, tip.dz,
      (4 + power * 4) * scale, power, !reduced && Math.hypot(tip.dx, tip.dz) > 0.15);
  }
  return true;
}

// Shared by the damage and tumble budgets. Ties stay in encounter order.
// Keep indices, not hulls, so a quiet emitter never retains a departed ship.
export class NearestEmitters {
  constructor(limit) {
    this.distances = new Float64Array(limit);
    this.indices = new Uint32Array(limit);
    this.count = 0;
  }

  // Return the displaced index, the rejected candidate itself, or -1 if
  // there was room for the new arrival.
  offer(index, distance) {
    const { distances, indices } = this;
    let at = this.count;
    let dropped = -1;
    if (at === indices.length) {
      at--;
      if (!(distance < distances[at])) return index;
      dropped = indices[at];
    } else this.count++;
    while (at && distances[at - 1] > distance) {
      distances[at] = distances[at - 1];
      indices[at] = indices[at - 1];
      at--;
    }
    distances[at] = distance;
    indices[at] = index;
    return dropped;
  }
}

const TUMBLE_TRAIL_EMITTER_CAP = 12;

// Classify each hull once. Admitting a nearer tumble can evict an earlier
// one, but cannot change the order of sparks and thrown trails in the pools.
export function collectManeuverEmitters(owner, candidates, dt) {
  const pending = owner._maneuverEmitters ??= [];
  const near = owner._maneuverRank ??= new NearestEmitters(TUMBLE_TRAIL_EMITTER_CAP);
  const cd = owner._tumbleVfxCd, turns = owner._tumbleTrailCd;
  const camera = owner.state.render?.camera?.position;
  const hasCamera = Number.isFinite(camera?.x) && Number.isFinite(camera?.z);
  near.count = 0;
  let count = 0;
  for (const e of candidates) {
    if (!e) continue;
    const usable = e.alive && e.pos && !e.flags?.docked;
    const player = e.id === owner.state.playerId;
    const tumble = e.presentation?.tumble;
    const thrown = e.presentation?.thrownTrail;
    if (!usable || player || !tumbleVfxLooksActive(tumble, thrown)) {
      if (cd.size) {
        if (e.id != null || player) cd.delete(e.id);
        cd.delete(e);
      }
      if ((!usable || !player) && turns?.size) turns.delete(e.id);
      continue;
    }
    if (thrown?.active === true) {
      if (turns?.size) turns.delete(e.id);
      const period = 1 / Math.max(4, thrown.cadenceHz || 0);
      const previous = cd.get(e);
      const age = (previous || 0) + dt;
      if (previous !== undefined && age < period) {
        cd.set(e, age);
        continue;
      }
      cd.set(e, previous === undefined ? 0 : age % period);
    } else {
      if (cd.size) cd.delete(e);
      if (!tumble?.recovering && tumble?.mode !== 'tumbling') {
        if (turns?.size) turns.delete(e.id);
        continue;
      }
      const dx = hasCamera ? e.pos.x - camera.x : 0;
      const dz = hasCamera ? e.pos.z - camera.z : 0;
      const slot = count;
      const dropped = near.offer(slot, dx * dx + dz * dz);
      if (dropped === slot) {
        if (turns?.size) turns.delete(e.id);
        continue;
      }
      if (dropped >= 0) {
        if (turns?.size) turns.delete(pending[dropped].id);
        pending[dropped] = null;
      }
    }
    pending[count++] = e;
  }
  pending.length = count;
  return pending;
}

// A lap gives one brief cold vent and one spray of hot filings. Track the
// actual unwrapped turn, so a time stop cannot generate new exhaust.
export function emitTumbleTrail(owner, entity, dt, helpers, body = entity, local = null, now = owner.state?.simTime) {
  const tumble = entity?.presentation?.tumble;
  if (!owner._scene || !body?.pos || !tumble || entity.alive === false || entity.flags?.docked) return false;
  const map = owner._tumbleTrailCd ||= new Map();
  let rec = map.get(entity.id);
  if (!rec || rec.generation !== entity.occupantGeneration) {
    rec = { generation: entity.occupantGeneration, sample: {}, axis: tumble.flipAxis === 'roll' ? 'bank' : 'pitch' };
    map.set(entity.id, rec);
  }
  const r = Math.max(4, entity.radius || 6);
  const scale = Math.max(0.8, Math.min(2.6, r / 9));
  if (tumble.recovering) {
    // One opposed pair at ignition per actual correction, never at the
    // display rate or in the coast between burns. Older poses have no index.
    const indexed = Number.isFinite(tumble.pulseIndex);
    const burn = indexed ? tumble.pulseIndex : 0;
    if (burn >= 0 && burn !== rec.lastBurn && (!indexed || tumble.pulseIntensity > 0.08)
        && (rec.lastBurn == null || !helpers.isReduced(owner))
        && emitRecoveryPair(owner, entity, body, helpers, tumble, r, scale, local)) rec.lastBurn = burn;
    rec.recovering = true;
    return true;
  }
  if (tumble.mode !== 'tumbling') return false;
  const angle = tumble[rec.axis] ?? tumble.flipAngle ?? 0;
  const time = Number.isFinite(now) ? now : (rec.sample.time || 0) + dt;
  const reset = rec.recovering || rec.angle == null;
  if (rec.recovering) rec.lastBurn = null;
  rec.recovering = false;
  const moved = sampleHullDisplacement(rec.sample, entity, body.pos, time);
  if (!reset && !moved && !rec.sample.valid) {
    rec.angle = angle;
    rec.travel = 0;
    return true;
  }
  if (reset) {
    rec.travel = 0;
    rec.hot = false;
  } else {
    rec.travel += Math.abs(angle - rec.angle);
    rec.angle = angle;
    if (rec.travel < Math.PI) return true;
    rec.hot = rec.hot !== !!(Math.floor(rec.travel / Math.PI) & 1);
    rec.travel %= Math.PI;
  }
  rec.angle = angle;
  const reduced = helpers.isReduced(owner);
  if (rec.hot && reduced) return true;
  const side = tumble.hitSide < 0 ? -1 : 1;
  const yaw = body.rot || 0;
  projectHullSocket(tip, -0.46 * r, 0.69 * r * side, yaw, tumble, local);
  const x = body.pos.x + tip.x, z = body.pos.z + tip.z;
  const vx = rec.sample.vx * 0.48 - Math.sin(yaw) * side * 12;
  const vz = rec.sample.vz * 0.48 + Math.cos(yaw) * side * 12;
  if (!rec.hot) {
    helpers.spawnSprite(owner, helpers.sprites.puff, x, tip.y, z, 0.36, 1.25 * scale, 3.2 * scale,
      reduced ? 0.24 : 0.5, 0, '#a1cbd6', vx, vz, 2.0);
  } else {
    owner._c0.set('#ffe6b0'); owner._c1.set('#ff7a1a');
    for (let i = -1; i <= 1; i++) {
      helpers.spawnParticle(owner, x, z, vx + Math.cos(yaw) * 13 * i,
        vz + Math.sin(yaw) * 13 * i, 0.22 + 0.035 * i, 1.55 * scale, 0.12, owner._c0, owner._c1, 1.3, 0.4, 0, yaw, 3.2);
    }
  }
  return true;
}
