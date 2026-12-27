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
  if (!on || !owner._scene) return;
  const entity = helpers.resolveEntity(owner, payload?.shipId);
  if (entity && !helpers.usesProductionThruster(owner, entity)) ignite(owner, entity, helpers, false);
}

export function presentShipDash(owner, payload, helpers) {
  const entity = helpers.resolveEntity(owner, payload?.shipId);
  if (!entity || !owner._scene) return;
  if (entity.id === owner.state?.playerId) {
    // One flare per dash. A burning drive consumes the latch on its next draw.
    owner._plumeDashPending = true;
    if (helpers.usesProductionThruster(owner, entity) && owner._energy?.plasmaStream?.isDrawingJet?.()) return;
  }
  ignite(owner, entity, helpers, true);
}

export function ignitionPose(out, entity, socket, aft, clearance) {
  const pitch = entity.pitch || 0;
  const dx = socket?.forwardX ?? -Math.cos(entity.rot || 0) * Math.cos(pitch);
  const dy = socket?.forwardY ?? -Math.sin(pitch);
  const dz = socket?.forwardZ ?? -Math.sin(entity.rot || 0) * Math.cos(pitch);
  const offset = (socket ? 0 : aft) + clearance;
  out.x = (socket?.x ?? entity.pos.x) + dx * offset;
  out.y = (socket?.y ?? entity.pos.y ?? 0) + dy * offset;
  out.z = (socket?.z ?? entity.pos.z) + dz * offset;
  out.dx = dx; out.dy = dy; out.dz = dz;
  return out;
}

// A cold bell has no live plume to flare. Throw its ignition spray along
// the actual nozzle axis, inheriting the carrier's climb or dive.
function ignite(owner, entity, helpers, dash) {
  const socket = helpers.trailSocketWorldPose(owner, entity);
  const { x, y, z, dx, dy, dz } = ignitionPose(owner._bellPose ||= {}, entity, socket,
    (entity.radius || 6) + 2, dash ? 0 : helpers.boostNozzleClearance);
  const vx = entity.vel?.x || 0, vy = entity.vel?.y || 0, vz = entity.vel?.z || 0;
  const base = Math.atan2(dz, dx);
  const flat = Math.hypot(dx, dz);
  const color = dash ? '#c98cff' : helpers.engineColor(owner, entity);
  const hot = dash ? '#f0e8ff' : '#ffffff';
  const speed = dash ? 7 : 5;
  helpers.spawnSprite(owner, helpers.sprites.flash, x, y, z, dash ? .18 : .14,
    dash ? 5.5 : 3.5, dash ? 11 : 7.5, dash ? .95 : .78, 0, hot, 0, 0);
  helpers.spawnSprite(owner, helpers.sprites.flash, x, y, z, dash ? .28 : .22,
    dash ? 4 : 4.5, dash ? 12 : 10, dash ? .7 : .46, 0, color, dx * speed, dz * speed, dash ? 2.6 : 2.4, base);
  helpers.eventLight(owner, { x, y, z }, 'thrust', { severity: dash ? 'afterburner' : 'boost', color });
  owner._c0.set(hot); owner._c1.set(color);
  const count = Math.max(dash ? 12 : 10, Math.round((dash ? 28 : 22) * (owner._burst || 1)));
  for (let k = 0; k < count; k++) {
    const angle = base + (Math.random() - .5) * (dash ? .38 : .42);
    const impulse = dash ? 110 + Math.random() * 100 : 90 + Math.random() * 80;
    if (dash) {
      owner._c0.set(k & 1 ? hot : color);
      owner._c1.set(k & 1 ? '#9b4dff' : '#5a1fb8');
    }
    helpers.spawnParticle(owner, x, z,
      vx + Math.cos(angle) * impulse * flat, vz + Math.sin(angle) * impulse * flat,
      dash ? .38 + Math.random() * .22 : .34, dash ? 2.6 + Math.random() * 1.4 : 2.5,
      0, owner._c0, owner._c1, dash ? 1.35 : 1.4, y, vy + dy * impulse);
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
function spawnHullJet(owner, helpers, color, vel, x, y, z, dirX, dirZ, length, opacity, tongue = true, dirY = 0) {
  const vx = vel?.x || 0, vz = vel?.z || 0;
  const seat = length * 0.36;
  helpers.spawnSprite(owner, helpers.sprites.flash, x, y, z, JET_LIFE_S,
    seat * 0.3, seat / JET_ASPECT, opacity, 0, color, vx, vz, JET_ASPECT, Math.atan2(dirZ, dirX));
  if (!tongue) return;
  const dim = Math.min(1, resolveVfxAccessibilityProfile(owner.state?.settings).flashOpacityScale);
  // It starts a little inside its nozzle, so no gap opens between them.
  owner._spawnProjectileTrailStreak?.(x + dirX * length * 0.34, y + dirY * length * 0.34, z + dirZ * length * 0.34,
    JET_LIFE_S, length * 0.22, length, opacity * dim, color, vx, vz, dirX, dirZ, 0.85, vel?.y || 0, dirY);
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
    payload.x - dirX * inset, (payload.y ?? entity?.pos?.y ?? 0) + .12, payload.z - dirZ * inset,
    dirX, dirZ, length, reduced ? 0.55 : 0.9, true, payload.dirY || 0);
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

const tip = {}, jetTip = {};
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
      projectHullSocket(jetTip, r * .64 * end, (r * .4 + 1) * side, yaw, tumble, local);
      const dx = jetTip.x - tip.x, dy = jetTip.y - tip.y, dz = jetTip.z - tip.z;
      const len = Math.hypot(dx, dy, dz) || 1;
      tip.dx = dx / len; tip.dy = dy / len; tip.dz = dz / len;
      tip.x += body.pos.x; tip.y += body.pos.y || 0; tip.z += body.pos.z;
    }
    // The catch is the hardest burn a small ship makes: the same tongue, twice as long.
    spawnHullJet(owner, helpers, color, body.vel, tip.x, tip.y, tip.z, tip.dx, tip.dz,
      (4 + power * 4) * scale, power, !reduced, tip.dy);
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
  const x = body.pos.x + tip.x, y = (body.pos.y || 0) + tip.y, z = body.pos.z + tip.z;
  const vx = rec.sample.vx * 0.48 - Math.sin(yaw) * side * 12;
  const vz = rec.sample.vz * 0.48 + Math.cos(yaw) * side * 12;
  if (!rec.hot) {
    helpers.spawnSprite(owner, helpers.sprites.puff, x, y, z, 0.36, 1.25 * scale, 3.2 * scale,
      reduced ? 0.24 : 0.5, 0, '#a1cbd6', vx, vz, 2.0, null, undefined, (body.vel?.y || 0) * .48);
  } else {
    owner._c0.set('#ffe6b0'); owner._c1.set('#ff7a1a');
    for (let i = -1; i <= 1; i++) {
      helpers.spawnParticle(owner, x, z, vx + Math.cos(yaw) * 13 * i,
        vz + Math.sin(yaw) * 13 * i, 0.22 + 0.035 * i, 1.55 * scale, 0.12, owner._c0, owner._c1, 1.3, y + .4, (body.vel?.y || 0) * .48, yaw, 3.2);
    }
  }
  return true;
}
