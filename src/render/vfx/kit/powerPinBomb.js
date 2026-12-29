import { Color } from 'three';
import { powerIdentity } from '../../../data/vfxProfiles.js';
import { SPARK_SHAPE, SPARK_ADD, SPARK_MATTER } from './sparkLook.js';
import { SHEET_KIND } from './forceSheets.js';
import { worldNowFor } from '../../worldFrame.js';
import { entityIndexLane } from '../../../core/entityIndexRead.js';
import { MASS_SEED_DEF } from '../../../data/massSeed.js';
import { TAU, unit, emitSheet, emitSustainedSheet, powerLight, powerDeckY, hasPowerDeck, powerBody } from './powerVisualShared.js';

import { IMPULSE_CHARGES } from '../../../data/impulseCharges.js';

const pinLook = powerIdentity('pin').picture;
const chargeLook = powerIdentity('bomb').picture.charge;
export const PIN_COLOR = pinLook.color;
export const PIN_LANDING_LIGHT_SECONDS = 0.1;
export const PIN_WHIP_SECONDS = pinLook.unloadS;
const pinColor = new Color(PIN_COLOR);
const pr = pinColor.r * 2.1, pg = pinColor.g * 2.1, pb = pinColor.b * 2.1;
const lightPacket = { x: 0, y: 12, z: 0, color: PIN_COLOR, intensity: 0, radius: 0, until: 0 };
const drawn = { pos: {} };

function sourceLight(fx, key, x, y, z, color, intensity, radius, until) {
  lightPacket.x = x; lightPacket.y = y; lightPacket.z = z;
  lightPacket.color = color; lightPacket.intensity = intensity;
  lightPacket.radius = radius; lightPacket.until = until;
  return powerLight(fx, key, lightPacket);
}

function pinKey(p) { return `pin:${p.targetId ?? p.seedId}`; }
function flare(fx, key, pos, intensity, life = 1 / 30, y = (pos.y || 0) + 12) {
  sourceLight(fx, key, pos.x, y, pos.z, PIN_COLOR, intensity, 85, fx.time + life);
}

/** Presentation demand for the existing ship nozzle; never a flight input or sim write. */
export function pinEngineDrive(state, entity, baseDrive = 0, activeStakes = null) {
  if (!entity || entity.type !== 'ship' || entity.alive === false) return baseDrive;
  const now = Number(worldNowFor(state)) || 0;
  const list = state?.massSeedStakes?.list;
  let pinned = false;
  if (Array.isArray(list)) for (const stake of list) {
    if (stake.targetId === entity.id &&
      (stake.targetGeneration == null || stake.targetGeneration === (entity.occupantGeneration ?? entity.generation)) && stake.started !== false &&
      (!Number.isFinite(stake.endAt) || stake.endAt > now)) { pinned = true; break; }
  }
  const retained = activeStakes?.get(entity.id);
  if (!pinned && retained && now < retained.endAt &&
      (retained.generation == null || retained.generation === (entity.occupantGeneration ?? entity.generation))) pinned = true;
  if (!pinned) return baseDrive;
  const accessibility = state?.settings?.accessibility;
  if (accessibility?.reducedMotion || accessibility?.flashReduce || state?.settings?.video?.motionReduce) return 0.92;
  // Let even a ship at full throttle briefly lose its exhaust, then strain against the cable.
  // The ordinary drive resumes as soon as the stake releases.
  const phase = now * 2.2 + unit(entity.id, 0);
  const surge = 0.5 - 0.5 * Math.cos(phase * TAU);
  return 0.28 + 1.07 * surge;
}

function bolt(fx, from, to, duration, key, seed) {
  const local = fx._toLocal(from.x, from.z), ax = local.x, az = local.z;
  const dest = fx._toLocal(to.x, to.z), bx = dest.x, bz = dest.z;
  const heading = Math.atan2(bz - az, bx - ax), distance = Math.hypot(bx - ax, bz - az);
  const ay = from.y || 0, dy = (to.y || 0) - ay;
  // For a climbing/diving lance, pack the rise and reciprocal range into unused vane fields.
  const style = dy ? -1 / Math.hypot(distance, dy) : 1;
  // One narrow machined lance travels on the actual flight clock. No pre-drawn cable to the target.
  emitSheet(fx, ax, ay + 5.5, az, fx.time, heading, dy, distance, duration,
    16, 12, 1.3, 1.2, pr, pg, pb, SHEET_KIND.CLAMP_VANE,
    pr, pg, pb, 0.35, 0.95, unit(seed, 1), style, 1);
  for (let i = 0; !fx.reduced.motion && i <= 12; i++) {
    const f = i / 12;
    fx._spark(ax + (bx - ax) * f, ay + dy * f + 5.5, az + (bz - az) * f,
      (bx - ax) * 0.01 / duration, dy * 0.01 / duration, (bz - az) * 0.01 / duration,
      fx.time + duration * f, 0.08, 0.7, 0.22, 0, 0.06,
      pr, pg, pb, pr * 0.4, pg * 0.4, pb * 0.4, SPARK_SHAPE.STREAK, SPARK_ADD);
  }
  flare(fx, key, from, 0.65, duration);
  fx.stats.casts++;
}

export function emitPinStakeCast(fx, p, state) {
  if (!p?.from || !p.to) return;
  const now = Number(worldNowFor(state)) || 0;
  fx.pinAttempt = { id: p.targetId, generation: p.targetGeneration, x: p.from.x, z: p.from.z };
  // startAt is the landing deadline. endAt - startAt is the hold, even if the worker
  // has already delivered the landing in the same presentation frame as the cast.
  const flight = p.startAt - now;
  bolt(fx, p.from, p.to, Math.max(1 / 60, Math.min(0.5, Number.isFinite(flight) ? flight : 0.14)), pinKey(p), p.targetId || 1);
}

function landingSparks(fx, pos, seed, heading) {
  const local = fx._toLocal(pos.x, pos.z), x = local.x, z = local.z;
  for (let i = 0; i < 16; i++) {
    // Two unequal bites along the entry plane, then the quiet held jaws.
    const a = heading == null ? unit(seed, i) * TAU
      : heading + (i % 3 ? 1.03 : -1.11) + (unit(seed, i) - .5) * .82;
    const speed = 24 + 59 * unit(seed, 20 + i);
    fx._spark(x, (pos.y || 0) + 4.5, z, Math.cos(a) * speed, 0, Math.sin(a) * speed,
      fx.time, .085 + .065 * unit(seed, i + 43), .94, .2, 3, .035, pr, pg, pb,
      pr * 0.25, pg * 0.25, pb * 0.25, SPARK_SHAPE.STREAK, SPARK_ADD);
  }
}

export function emitPinStaked(fx, p, state, seed) {
  if (!p?.pos || p.targetId == null) return;
  fx.activeStakes ||= new Map();
  const ent = powerBody(state, p.targetId, drawn);
  const now = Number(worldNowFor(state)) || 0;
  const endAt = Number.isFinite(p.endAt) ? p.endAt : now + 4;
  const attempt = fx.pinAttempt;
  const struck = attempt && attempt.id === p.targetId && attempt.generation === p.targetGeneration;
  const heading = struck ? Math.atan2(attempt.z - p.pos.z, attempt.x - p.pos.x) : null;
  if (struck) fx.pinAttempt = null;
  // Copy the event's anchor. Worker snapshots may omit the stake store; expiry is still exact.
  const pos = { x: p.pos.x, y: p.pos.y ?? ent?.pos.y ?? 0, z: p.pos.z };
  fx.activeStakes.set(p.targetId, { targetId: p.targetId, pos,
    born: fx.time, endAt, heading, generation: ent?.generation, pulseUntil: fx.time + PIN_LANDING_LIGHT_SECONDS });
  if (!fx.reduced.motion && !fx.reduced.flash) landingSparks(fx, pos, seed, heading);
  flare(fx, pinKey(p), pos, fx.reduced.flash ? 2.5 : 10, PIN_LANDING_LIGHT_SECONDS);
}

function stakeShape(fx, x, z, top, seed) {
  // A single short spike, with a raised bevel, leaves the host's silhouette readable.
  emitSustainedSheet(fx, x, top, z, 0.35, 0, 0, 9, 9, 2.6, 5.5,
    pr, pg, pb, SHEET_KIND.CLAMP_VANE, pr, pg, pb, 0.72, 0.95, seed, 1, 1);
}

function drawStake(fx, state, st, index) {
  if (!st?.pos || st.started === false) return false;
  const entity = powerBody(state, st.targetId, drawn);
  const now = Number(worldNowFor(state)) || 0;
  if (!entity || (Number.isFinite(st.endAt) && now >= st.endAt)) return false;
  const generation = st.targetGeneration ?? st.generation;
  if (generation != null && entity.generation !== generation) return false;
  const local = fx._toLocal(entity.pos.x, entity.pos.z), ex = local.x, ez = local.z;
  const anchor = fx._toLocal(st.pos.x, st.pos.z), ax = anchor.x, az = anchor.z;
  const radius = Math.max(2, Number(entity.radius) || 8), rotation = Number(entity.rot) || 0;
  // A real hull socket to the fixed world anchor stays visible even when its centre is locked.
  const sx = ex - Math.cos(rotation) * radius * 0.72;
  const sz = ez - Math.sin(rotation) * radius * 0.72;
  const cache = fx.activeStakes?.get(st.targetId);
  const bodyY = entity.pos.y || 0, anchorY = st.pos.y ?? cache?.pos?.y ?? 0;
  const top = bodyY + Math.max(2.5, radius * 0.18), lift = Math.max(9, radius * 1.35);
  const anchorTop = anchorY + lift;
  const age = fx.reduced.motion || !cache ? Infinity : fx.time - cache.born;
  const extension = Math.hypot(ax - ex, anchorY - bodyY, az - ez);
  const along = cache?.load ? (ex - ax) * Math.cos(cache.loadAngle) + (ez - az) * Math.sin(cache.loadAngle) : 0;
  const load = cache?.load ? cache.load * Math.max(Math.min(1, along / 1.5),
    1 - (fx.time - cache.loadAt) / pinLook.unloadS, 0) : 0;
  const strain = Math.max(load, Math.min(1, extension / Math.min(2, radius)));
  // On restore the cast is absent. A neutral clamp uses the hull's own axis.
  const heading = cache?.heading ?? rotation;
  // The stake stays at the accepted world point. Only its lit blade grows.
  const brace = load > 0 ? cache.loadAngle : heading;
  const reach = load * Math.min(16, radius);
  emitSustainedSheet(fx, ax, anchorTop, az, brace, reach / 2, reach / 2,
    9 + reach, 9 + reach, fx.reduced.flash ? 1.6 : 2.6, 5.5,
    pr, pg, pb, SHEET_KIND.CLAMP_VANE, pr, pg, pb, 0.72, 0.95, index * 0.13, 1, 1);
  // First jaw touches the entry surface immediately. The counterjaw and
  // ratchet follow. Their seats stay on the presented hull, even under Pull.
  for (let i = 0; i < 3; i++) {
    const seat = i === 0 ? 1 : Math.min(1, age / pinLook.lockStepS - i + 0.5);
    if (seat <= 0) break;
    const a = heading + (i === 1 ? Math.PI : i === 2 ? Math.PI / 2 : 0);
    const pressure = load * Math.cos(a - brace);
    const length = 4 + 2 * Math.max(0, pressure);
    const offset = radius + 5 * (1 - seat * seat);
    emitSustainedSheet(fx, ex, bodyY + lift, ez, a, offset, offset,
      length, length, fx.reduced.flash ? 1.5 : 2.4, 1.6, pr, pg, pb, SHEET_KIND.CLAMP_VANE, pr, pg, pb,
      0.8, seat * (fx.reduced.flash ? 0.45 : 0.75 + pressure * 0.2), i * 0.21, 1, 1);
  }
  // The armored braid carries the three traveling glints on the current hull pose.
  emitSustainedSheet(fx, sx, top, sz, ax, anchorTop + 2.5, az,
    1.8, 1.5, 0, 0, pr, pg, pb, SHEET_KIND.TENSION_CABLE,
    pr, pg, pb, 0.65, 0.96, index * 0.17, fx.reduced.motion ? 0 : 2 * strain, strain * 2);
  const pulse = !fx.reduced.flash && fx.time < (cache?.pulseUntil || 0);
  flare(fx, pinKey(st), st.pos, pulse ? 10 : 2.5 + strain * 2, 1 / 30, anchorTop + 4);
  return true;
}

export function sustainPinStakes(fx, state) {
  const seen = fx._pinSeen || (fx._pinSeen = new Set());
  seen.clear();
  const list = state?.massSeedStakes?.list;
  let n = 0;
  if (Array.isArray(list)) for (const st of list) {
    if (drawStake(fx, state, st, n++)) seen.add(st.targetId);
  }
  if (fx.activeStakes) for (const [id, st] of fx.activeStakes) {
    if (seen.has(id)) continue;
    if (!drawStake(fx, state, st, n++)) {
      fx.activeStakes.delete(id);
      fx.releasePowerLight?.(pinKey(st));
    }
  }
}

export function emitPinStakeReleased(fx, p, state, seed) {
  if (!p) return;
  const st = fx.activeStakes?.get(p.targetId);
  fx.activeStakes?.delete(p.targetId);
  fx.releasePowerLight?.(pinKey(p));
  const pos = p.pos || st?.pos, entity = powerBody(state, p.targetId, drawn);
  if (!pos || !entity || (st?.generation != null && st.generation !== entity.generation)) return;
  const local = fx._toLocal(pos.x, pos.z), ax = local.x, az = local.z;
  const body = fx._toLocal(entity.pos.x, entity.pos.z), bx = body.x, bz = body.z;
  const radius = Number(entity.radius) || 8, rot = Number(entity.rot) || 0;
  emitSheet(fx, bx - Math.cos(rot) * radius * 0.72, (entity.pos.y || 0) + Math.max(2.5, radius * 0.18), bz - Math.sin(rot) * radius * 0.72,
    fx.time, ax, (pos.y ?? st?.pos?.y ?? 0) + Math.max(9, radius * 1.35) + 2.5, az, PIN_WHIP_SECONDS,
    1.8, 0.25, fx.reduced.motion ? 0 : 6, 0,
    pr, pg, pb, SHEET_KIND.TENSION_CABLE, 0, 0, 0, 0.4, 0.9, unit(seed, 1), 4, 1);
}

export function emitPinAnchorFired(fx, p, seed, state) {
  if (!p?.spawnPos || !p.lockPos) return;
  const distance = Math.hypot(p.lockPos.x - p.spawnPos.x, (p.lockPos.y || 0) - (p.spawnPos.y || 0), p.lockPos.z - p.spawnPos.z);
  const flight = Math.min(distance / MASS_SEED_DEF.boltSpeed,
    Number.isFinite(p.lockAt) ? p.lockAt - worldNowFor(state) : Infinity);
  if (fx.pin) fx.releasePowerLight?.(pinKey(fx.pin));
  bolt(fx, p.spawnPos, p.lockPos, Math.max(1 / 60, Math.min(0.5, flight)), pinKey(p), seed);
  const local = fx._toLocal(p.spawnPos.x, p.spawnPos.z);
  fx.pin = { seedId: p.seedId, expireAt: p.expireAt, phase: 'travel', x: local.x, y: p.spawnPos.y || 0, z: local.z,
    generation: powerBody(state, p.seedId, drawn)?.generation,
    seed, n: 0, next: Infinity, born: fx.time, worldX: p.spawnPos.x, worldZ: p.spawnPos.z };
}

export function emitPinAnchorLanding(fx, p, locked, seed) {
  if (!p?.pos || (fx.pin && p.seedId != null && fx.pin.seedId !== p.seedId)) return;
  if (!locked) landingSparks(fx, p.pos, seed);
  if (fx.pin) {
    const local = fx._toLocal(p.pos.x, p.pos.z);
    fx.pin.phase = locked ? 'held' : 'locking';
    fx.pin.x = local.x; fx.pin.y = p.pos.y || 0; fx.pin.z = local.z;
    fx.pin.worldX = p.pos.x; fx.pin.worldZ = p.pos.z;
    if (!locked) fx.pin.pulseUntil = fx.time + PIN_LANDING_LIGHT_SECONDS;
  }
  flare(fx, pinKey(p), p.pos, locked ? 0.55 : 5, locked ? 1 / 30 : PIN_LANDING_LIGHT_SECONDS);
}

export function sustainPinAnchor(fx, pin) {
  if (!pin || pin.phase !== 'held') return;
  stakeShape(fx, pin.x, pin.z, (pin.y || 0) + 1, 0.35);
  sourceLight(fx, pinKey(pin), pin.worldX ?? pin.x, (pin.y || 0) + 12, pin.worldZ ?? pin.z,
    PIN_COLOR, fx.time < (pin.pulseUntil || 0) ? 5 : 0.55, 85, fx.time + 1 / 30);
}


export const BOMB_LAMP_COLOR = chargeLook.color;
export const BOMB_LAMP_PERIOD = chargeLook.periodS;
export const BOMB_LAMP_RADIUS = chargeLook.radius;
export const BOMB_LIGHT_SECONDS = 0.25;
export const BOMB_SCORCH_SECONDS = 6;
const lampColor = new Color(BOMB_LAMP_COLOR);
export const bombFireballRadius = (hostRadius) => Math.max(0.1, Number(hostRadius) || 12) * 3;
export function bombLampBrightness(time) {
  const phase = ((time % BOMB_LAMP_PERIOD) + BOMB_LAMP_PERIOD) % BOMB_LAMP_PERIOD;
  return 0.12 + 0.88 * Math.pow(Math.max(0, Math.sin(phase * TAU / BOMB_LAMP_PERIOD)), 2);
}

export function sustainLiveCharges(fx, state) {
  // Charges have their own index lane: read it, not the sector's whole entity list, every frame.
  const list = entityIndexLane(state, 'charges') || state?.entityList;
  const time = fx.time;
  fx._chargeHosts ||= new Map();
  for (const retained of fx._chargeHosts.values()) retained.present = false;
  if (Array.isArray(list)) for (const body of list) {
    if (!body || body.alive === false || body.type !== 'charge' || !body.pos) continue;
    const d = body.data || {};
    const generation = body.occupantGeneration ?? body.generation;
    let retained = fx._chargeHosts.get(body.id);
    if (!retained || (generation == null ? retained.body !== body : retained.generation !== generation)) {
      retained = { body, generation, radius: 12, y: 0, vx: 0, vy: 0, vz: 0 };
      fx._chargeHosts.set(body.id, retained);
    }
    retained.seen = time;
    retained.present = true;
    retained.released = false;
    const host = powerBody(state, d.hostId, drawn);
    if (d.hostId == null) retained.hostId = null;
    if (host && retained.hostId !== d.hostId) {
      retained.hostId = d.hostId;
      retained.host = host.source;
      retained.life = host.generation;
    }
    const bound = host && (retained.life == null ? retained.host === host.source : retained.life === host.generation);
    let gx, gz, rot;
    if (bound) {
      retained.radius = Number(host.radius) || retained.radius;
      if (Number.isFinite(host.vel?.x) && Number.isFinite(host.vel?.z)) {
        retained.vx = host.vel.x;
        retained.vy = host.vel.y || 0;
        retained.vz = host.vel.z;
        retained.carried = true;
      }
    }
    if (bound && d.localOffset) {
      const angle = host.rot || 0, c = Math.cos(angle), s = Math.sin(angle);
      retained.y = (host.pos.y || 0) + (d.localOffset.y || 0);
      gx = host.pos.x + c * d.localOffset.x - s * d.localOffset.z;
      gz = host.pos.z + s * d.localOffset.x + c * d.localOffset.z;
      rot = Number.isFinite(d.localRot) ? angle + d.localRot : body.rot;
    } else {
      const charge = powerBody(state, body.id, drawn);
      if (!charge) continue;
      retained.y = charge.pos.y || 0;
      gx = charge.pos.x;
      gz = charge.pos.z;
      rot = charge.rot;
    }
    const { x, z } = fx._toLocal(gx, gz);
    const top = retained.y + Math.max(2.4, retained.radius * .32);
    const trap = d.chargeId === 'charge_repulsion_trap';
    const arm = d.armed ? 1 : trap && Number.isFinite(d.spawnedAt)
      ? Math.max(0, Math.min(.95, (worldNowFor(state) - d.spawnedAt) / IMPULSE_CHARGES.charge_repulsion_trap.armingDelayS)) : 0;
    const brightness = !d.armed ? .12 + .28 * arm : fx.reduced.flash ? chargeLook.quietLevel : bombLampBrightness(time);
    // The charge's lamp is a tiny raised, beveled housing on the actual moving host.
    const angle = rot || 0, seed = typeof body.id === 'number' ? (body.id % 17) / 17 : .5;
    const size = Math.max(4.5, Math.min(10, (fx.host.wuPerPx?.(x, z) || 0) * 5));
    emitSustainedSheet(fx, x, top, z, angle, 0, 0, size, size, 2.2, 1.4,
      lampColor.r * 2.8, lampColor.g * 2.8, lampColor.b * 2.8, SHEET_KIND.CLAMP_VANE,
      lampColor.r, lampColor.g, lampColor.b, 0.55, 0.4 + brightness * 0.6, seed, 1, 1);
    // Spend spare sustained slots only after the central housing, leaving one per remaining charge.
    if ((trap || d.localOffset) && fx.sheets.sustainedRemaining >= list.length + 1) {
      for (let side = -1; side <= 1; side += 2) {
        const gap = side * size * (1.05 - arm * .48);
        emitSustainedSheet(fx, x - Math.sin(angle) * gap, top, z + Math.cos(angle) * gap,
          angle + side * .32, 0, 0, size * .4, size * .4, 3, .6, 2.8, 1.65, .62,
          SHEET_KIND.CLAMP_VANE, .5, .12, .04, .7, .92, seed, 1, 1);
      }
    }
    sourceLight(fx, `bomb:${body.id}`, gx, top + 1.5, gz,
      BOMB_LAMP_COLOR, 1 + brightness * 14, BOMB_LAMP_RADIUS, time + 1 / 30);
  }
  for (const [id, retained] of fx._chargeHosts) {
    if (retained.present) continue;
    if (!retained.released && !fx._bombBursts?.has(id)) fx.releasePowerLight?.(`bomb:${id}`);
    retained.released = true;
    if (time - retained.seen > .5) fx._chargeHosts.delete(id);
  }
  if (fx._bombBursts) for (const [id, burst] of fx._bombBursts) {
    const age = time - burst.born;
    if (age >= BOMB_LIGHT_SECONDS) { fx._bombBursts.delete(id); continue; }
    sourceLight(fx, `bomb:${id}`, burst.x, (burst.y || 0) + 16, burst.z, '#ffb35c',
      0.3 + (fx.reduced.flash ? 12 : 65) * burst.share * Math.pow(1 - age / BOMB_LIGHT_SECONDS, 2),
      burst.radius, burst.born + BOMB_LIGHT_SECONDS);
  }
}

export function emitBombPower(fx, gx, gz, radius, id, opts, seed) {
  const local = fx._toLocal(gx, gz), x = local.x, z = local.z;
  const t = fx.time, kill = opts?.cast === false;
  const deck = hasPowerDeck(fx) ? powerDeckY(fx) : null;
  const host = !kill && fx._chargeHosts?.get(id);
  const y = Number.isFinite(opts?.y) ? opts.y : host?.y || 0;
  // _onChargeDetonated forwards the fresh hostVelocity object from this one receipt.
  // Weak keys keep replayed delivery idempotent even after the light lease expires.
  if (!kill && opts?.velocity && typeof opts.velocity === 'object') {
    const delivered = fx._deliveredChargeVelocities ||= new WeakSet();
    if (delivered.has(opts.velocity)) return;
    delivered.add(opts.velocity);
  }
  const detached = host?.carried && opts?.hostRadius === 0;
  // On a kill the radius describes the destroyed body. For charges, darts and
  // cook-offs it is the reach of the impulse. A bare charge carries the same
  // fuel whether or not the renderer saw it before the detonation.
  const hostRadius = Number(opts?.hostRadius ?? host?.radius) || 0;
  const R = kill ? Math.max(22, Math.min(64, (hostRadius || Number(radius) || 12) * 1.45))
    : bombFireballRadius(hostRadius);
  const frontReach = !kill && !hostRadius && Number.isFinite(radius) && radius > 0 ? radius : R * 2.1;
  const vx = !detached && Number.isFinite(opts?.velocity?.x) ? opts.velocity.x : Number(host?.vx) || 0;
  const vy = !detached && Number.isFinite(opts?.velocity?.y) ? opts.velocity.y : Number(host?.vy) || 0;
  const vz = !detached && Number.isFinite(opts?.velocity?.z) ? opts.velocity.z : Number(host?.vz) || 0;
  const scale = (kill ? 0.5 : 1) * (fx.reduced.motion ? 0.65 : 1);
  if (!kill) fx.stats.casts++;
  // One surface-seated decal. It fades for six seconds without a growing radial outline.
  // frontReach is the footprint at flight level. Lose reach only to extra
  // separation from the deck, so crossing flight level is continuous.
  const riseSq = deck == null ? 0 : Math.max(0, y * (y - 2 * deck));
  if (!kill && deck != null && riseSq < R * R * 1.21) emitSheet(fx, x, deck + 0.04, z, t, unit(seed, 1) * TAU, 0, R * 1.1, BOMB_SCORCH_SECONDS,
    R * 1.4, R * 1.4, R * 1.1, 0, 0.5, 0.12, 0.025, SHEET_KIND.HEAT_SHIMMER,
    0.015, 0.012, 0.01, 1, 0.8, unit(seed, 2), 0.18, 0.1);

  // The compact ignition is a narrow spark, bounded to 75 ms. The fire keeps orange detail.
  fx._spark(x, y + 3.5, z, 0, 0, 0, t, 0.075, Math.min(3, R * 0.04), 0.3, 0, 0,
    14, 8, 3, 2.2, 0.6, 0.1, SPARK_SHAPE.STREAK, SPARK_ADD);
  // Reserve the core, two shoulders and one smoke fold. Charge optional
  // layers against a quarter of the 720p raster, including nearby smoke
  // still in the transient ring long after its light has expired.
  const pixelSize = fx.host.wuPerPx?.(x, z);
  const covered = fx.sheets.plumeAreaNear(x, z, R, t);
  const nearby = fx.sheets.recentBlastCount;
  const share = 1 / (1 + nearby);
  const room = pixelSize > 0
    ? (230400 * pixelSize * pixelSize - covered) / Math.max(1, Math.PI * R * R) : 11;
  const allowance = Math.min(Math.floor(room), nearby > 1 ? 4 : nearby ? 6 : 11);
  // Even the last hot lobe can fill the chase view. Spend the remaining
  // projected area on its opacity while the sparks keep their full contrast.
  const fill = Math.max(0.16, Math.min(1, room, Math.sqrt(share)));
  const lobes = Math.max(3, Math.min(7, allowance - 1));
  const smoke = Math.max(1, Math.min(4, allowance - lobes));
  for (let i = 0; i < lobes; i++) {
    const angle = unit(seed, 10 + i) * TAU;
    const reach = i === 0 ? 0 : R * (0.14 + 0.15 * unit(seed, 30 + i));
    // An overlapping shoulder is local turbulence. Only the core needs
    // to shade the full diameter of the fireball.
    const width = nearby && i !== 0 ? R * 0.67 : R;
    emitSheet(fx, x, y + 1 + (i % 3) * 0.8, z, t + (i % 3) / 120,
      angle, 0, reach, 0.32 + 0.14 * unit(seed, 40 + i),
      width * 0.42, width * 1.04, width * 0.44, width * 1.12,
      3.6, 1.15, 0.19, SHEET_KIND.PLUME_SHEET,
      0.65, 0.12, 0.025, 0.8, 0.94 * fill, unit(seed, 50 + i), -2.1, 2.4);
  }
  for (let i = 0; i < smoke; i++) {
    const angle = unit(seed, 60 + i) * TAU;
    emitSheet(fx, x + vx * 0.05, y + 0.3 + vy * 0.05, z + vz * 0.05, t + 0.12 + (i % 2) * 0.04,
      angle, R * 0.15, R * 0.9, 1.2 + unit(seed, 70 + i) * 0.4,
      R * 0.32, R * 0.7, R * 0.42, R * 1.15,
      0.16, 0.12, 0.09, SHEET_KIND.PLUME_SHEET,
      0.035, 0.032, 0.03, 0.92, 0.68 * fill, unit(seed, 80 + i), 0.8, 2.1);
  }
  // The shock reaches separate pieces of plating: outward dust and seam sparks, never a loop.
  const fronts = fx.reduced.motion || nearby ? 4 : 8;
  const sweep = riseSq ? Math.sqrt(Math.max(0, frontReach * frontReach - riseSq)) : frontReach;
  for (let i = 0; deck != null && sweep > R * .1 && i < fronts; i++) {
    const angle = (i + 0.21 * unit(seed, 90 + i)) / fronts * TAU;
    const ca = Math.cos(angle), sa = Math.sin(angle);
    emitSheet(fx, x, deck + 0.25, z, t + 0.025, angle, R * 0.1, sweep, 0.48,
      3, 6, R * 0.18, R * 0.36,
      0.5, 0.39, 0.25, SHEET_KIND.PLUME_SHEET,
      0.13, 0.105, 0.08, 0.82, 0.65, unit(seed, 110 + i), 1.5, 1);
    for (let j = 0; j < 4; j++) {
      const travel = (0.35 + j * 0.45) / 2.1, d = sweep * travel;
      fx._spark(x + ca * d, deck + 0.5, z + sa * d, ca * 110 + vx, 0, sa * 110 + vz,
        t + travel * 0.5, 0.32, 0.8, 0.2, 0, 0.025,
        3.2, 1.6, 0.35, 0.5, 0.15, 0.03, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
  }
  // All thrown fragments retain the host velocity plus their kick; no cosmetic drag erases it.
  const sparks = Math.ceil(40 * scale), chips = Math.ceil(24 * scale), dust = Math.ceil(12 * scale);
  // Preserve the original seed offsets for retained chips and dust.
  const fraction = nearby ? Math.max(.12, share * .74) : 1;
  const splitAxis = Math.hypot(vx, vz) > 1 ? Math.atan2(vz, vx) : unit(seed, 142) * TAU;
  const keepSparks = Math.ceil(sparks * fraction), keepChips = Math.ceil(chips * fraction);
  const keep = keepSparks + keepChips + Math.ceil(dust * fraction);
  for (let j = 0; j < keep; j++) {
    const grain = j >= keepSparks + keepChips, chip = !grain && j >= keepSparks;
    const i = j + (grain || chip ? sparks - keepSparks : 0) + (grain ? chips - keepChips : 0);
    // Fast streaks leave in small packs where the casing split.
    // Slow dust fills the gaps. A cluster of bombs must leave flight lanes.
    const scatter = unit(seed, 150 + i);
    const angle = grain ? scatter * TAU
      : splitAxis + (i % 3 === 0 ? 0 : i % 3 === 1 ? 2.42 : -1.37) + (scatter - .5) * (chip ? 1.65 : .67);
    const speed = (chip ? 90 : grain ? 31 : 96) + unit(seed, 250 + i) ** 2 * (chip ? 92 : grain ? 48 : 214);
    // Narrow cooling splinters catch the light at different angles.
    const glint = chip ? .22 + unit(seed, 340 + i) ** 3 : 0;
    fx._spark(x, y + (chip ? 2.5 : 1.5), z, vx + Math.cos(angle) * speed, vy, vz + Math.sin(angle) * speed,
      t, chip ? 2.2 : grain ? 1.4 : .23 + .24 * scatter, chip ? .65 + glint * .62 : grain ? .78 : .68,
      chip ? .32 : 0.22, 0, chip ? 0.012 : 0.023,
      chip ? glint : grain ? 0.3 : 4, chip ? glint * .45 : grain ? 0.23 : 1.8, chip ? glint * .14 : grain ? 0.17 : 0.35,
      0.15, 0.1, 0.075, chip ? SPARK_SHAPE.CHIP : grain ? SPARK_SHAPE.GRAIN : SPARK_SHAPE.STREAK,
      chip || grain ? SPARK_MATTER : SPARK_ADD);
  }
  if (opts?.shoves) for (const shove of opts.shoves) {
    if (shove?.id != null) fx.trails.set(shove.id, { from: t, until: t + 0.65, r: 2.2, g: 0.9, b: 0.2 });
  }
  if (opts?.light !== false) {
    fx._bombBursts ||= new Map();
    fx._bombBursts.set(id, { born: t, x: gx, y, z: gz, share, radius: Math.max(300, R * 6) });
    sourceLight(fx, `bomb:${id}`, gx, y + 16, gz, '#ffb35c', 0.3 + (fx.reduced.flash ? 12 : 65) * share,
      Math.max(300, R * 6), t + BOMB_LIGHT_SECONDS);
  }
  if (!kill) fx._chargeHosts?.delete(id);
  // Existing opaque-scene refraction follows the pressure, without a luminous radial sprite.
  if (!fx.reduced.motion && !nearby) fx.host.distortion?.({ x, y: y + 1, z, radius: R * 1.1, strength: 0.7, life: 0.2 });
}

// ---- the bought strikes (systems/swarmCallins.js) ----

/** Smart Bomb: the Bomb's fire at the hull, and one broken front that runs the whole blast. */
export function emitSmartBomb(fx, gx, gz, radius, seed) {
  emitBombPower(fx, gx, gz, radius, 'smart_bomb', { hostRadius: 26 }, seed);
  const { x, z } = fx._toLocal(gx, gz);
  const pieces = 5;
  for (let i = 0; i < pieces; i++) {
    const angle = unit(seed, 400) * TAU + (i + 0.3 * unit(seed, 401 + i)) * TAU / pieces;
    emitSheet(fx, x, 1.2, z, fx.time, angle, fx.reduced.motion ? radius * 0.92 : 20, radius, 0.5,
      14, 30, 12, 0.46, 3.3, 2.2, 1, SHEET_KIND.BOW_WALL,
      1.6, 0.6, 0.2, 0.4, 0.95, unit(seed, 410 + i), 1, 2);
  }
}

const LANCE_HOT = [2.4, 3.3, 3.6];
const LANCE_EDGE = [0.35, 1.7, 2.6];

// The column stands on the point. Two crossed ribbons, so one always faces the camera.
function lanceColumn(fx, x, z, width, life, alpha, seed) {
  for (let side = 0; side < 2; side++) {
    emitSheet(fx, x, 0.5, z, fx.time, x + (side ? 0 : 6), 420, z + (side ? 6 : 0), life,
      width, width, 0, 0, ...LANCE_HOT, SHEET_KIND.TENSION_CABLE, ...LANCE_EDGE, 0, alpha, unit(seed, side), 2, 1);
  }
}

/** Orbital Lance, painted: four blades close on the rim of the strike for as long as it takes to land. */
export function emitLancePaint(fx, gx, gz, radius, leadS, seed) {
  const { x, z } = fx._toLocal(gx, gz);
  for (let i = 0; i < 4; i++) {
    emitSheet(fx, x, 1.6, z, fx.time, (i + 0.5) * TAU / 4, fx.reduced.motion ? radius : radius * 3.2, radius, leadS,
      30, 22, 7, 1.5, ...LANCE_HOT, SHEET_KIND.CLAMP_VANE, ...LANCE_HOT, 0.2, 0.95, unit(seed, i), 1, 1);
  }
  lanceColumn(fx, x, z, 3, leadS, 0.8, seed);
  sourceLight(fx, 'lance', gx, 14, gz, '#8fe9ff', 9, radius * 4, fx.time + leadS);
}

/** Orbital Lance, landed. */
export function emitLanceStrike(fx, gx, gz, radius, seed) {
  const { x, z } = fx._toLocal(gx, gz);
  lanceColumn(fx, x, z, radius * 1.5, 0.42, 1, seed);
  lanceColumn(fx, x, z, radius * 0.55, 0.55, 1, seed + 1);
  emitBombPower(fx, gx, gz, radius, 'lance', { hostRadius: radius / 3 }, seed);
  sourceLight(fx, 'lance', gx, 20, gz, '#b8f2ff', fx.reduced.flash ? 12 : 60, 320, fx.time + 0.3);
}
