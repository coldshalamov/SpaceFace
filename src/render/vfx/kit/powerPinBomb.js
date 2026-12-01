import { Color } from 'three';
import { SPARK_SHAPE, SPARK_ADD, SPARK_MATTER } from './sparkField.js';
import { SHEET_KIND } from './forceSheets.js';
import { worldNowFor } from '../../worldFrame.js';
import { TAU, unit, emitSheet, emitSustainedSheet, powerLight, powerDeckY, hasPowerDeck } from './powerVisualShared.js';

export const PIN_COLOR = '#9ff7ff';
export const PIN_LANDING_LIGHT_SECONDS = 0.1;
export const PIN_WHIP_SECONDS = 0.2;
const pinColor = new Color(PIN_COLOR);
const pr = pinColor.r * 2.1, pg = pinColor.g * 2.1, pb = pinColor.b * 2.1;

function pinKey(p) { return `pin:${p.targetId ?? p.seedId}`; }
function flare(fx, key, pos, intensity, life = 1 / 30, y = 12) {
  powerLight(fx, key, { x: pos.x, y, z: pos.z, color: PIN_COLOR, intensity, radius: 85, until: fx.time + life });
}

/** Presentation demand for the existing ship nozzle; never a flight input or sim write. */
export function pinEngineDrive(state, entity, baseDrive = 0, activeStakes = null) {
  if (!entity || entity.type !== 'ship' || entity.alive === false) return baseDrive;
  const now = Number(worldNowFor(state)) || 0;
  const list = state?.massSeedStakes?.list;
  let pinned = false;
  if (Array.isArray(list)) for (const stake of list) {
    if (stake.targetId === entity.id && stake.started !== false &&
      (!Number.isFinite(stake.endAt) || stake.endAt > now)) { pinned = true; break; }
  }
  const retained = activeStakes?.get(entity.id);
  if (!pinned && retained && now < retained.endAt) pinned = true;
  if (!pinned) return baseDrive;
  const reduced = state?.settings?.accessibility?.reducedMotion || state?.settings?.video?.motionReduce;
  const tick = Math.floor(now * 60 + 1e-7);
  return Math.max(baseDrive, reduced ? 0.92 : 0.82 + 0.36 * unit(entity.id, Math.floor(tick / 2)));
}

function bolt(fx, from, to, duration, key, seed) {
  const local = fx._toLocal(from.x, from.z), ax = local.x, az = local.z;
  const dest = fx._toLocal(to.x, to.z), bx = dest.x, bz = dest.z;
  const heading = Math.atan2(bz - az, bx - ax), distance = Math.hypot(bx - ax, bz - az);
  // One narrow machined lance travels on the actual flight clock. No pre-drawn cable to the target.
  emitSheet(fx, ax, 5.5, az, fx.time, heading, 0, distance, duration,
    16, 12, 1.3, 1.2, pr, pg, pb, SHEET_KIND.CLAMP_VANE,
    pr, pg, pb, 0.35, 0.95, unit(seed, 1), 1, 1);
  for (let i = 0; i <= 12; i++) {
    const f = i / 12;
    fx._spark(ax + (bx - ax) * f, 5.5, az + (bz - az) * f,
      (bx - ax) * 0.01 / duration, 0, (bz - az) * 0.01 / duration,
      fx.time + duration * f, 0.08, 0.7, 0.22, 0, 0.06,
      pr, pg, pb, pr * 0.4, pg * 0.4, pb * 0.4, SPARK_SHAPE.STREAK, SPARK_ADD);
  }
  flare(fx, key, from, 0.65, duration);
  fx.stats.casts++;
}

export function emitPinStakeCast(fx, p, state) {
  if (!p?.from || !p.to) return;
  const now = Number(worldNowFor(state)) || 0;
  const flight = p.startAt > now + 1e-4 ? p.startAt - now : p.endAt - p.startAt;
  bolt(fx, p.from, p.to, Math.max(1 / 60, Math.min(0.5, Number.isFinite(flight) ? flight : 0.14)), pinKey(p), p.targetId || 1);
}

function landingSparks(fx, pos, seed) {
  const local = fx._toLocal(pos.x, pos.z), x = local.x, z = local.z;
  for (let i = 0; i < 16; i++) {
    const a = unit(seed, i) * TAU, speed = 35 + 85 * unit(seed, 20 + i);
    fx._spark(x, 4.5, z, Math.cos(a) * speed, 0, Math.sin(a) * speed,
      fx.time, 0.18, 0.8, 0.2, 3, 0.035, pr, pg, pb,
      pr * 0.25, pg * 0.25, pb * 0.25, SPARK_SHAPE.STREAK, SPARK_ADD);
  }
}

export function emitPinStaked(fx, p, state, seed) {
  if (!p?.pos || p.targetId == null) return;
  fx.activeStakes ||= new Map();
  const ent = state?.entities?.get(p.targetId);
  const now = Number(worldNowFor(state)) || 0;
  const endAt = Number.isFinite(p.endAt) ? p.endAt : now + 4;
  // Copy the event's anchor. Worker snapshots may omit the stake store; expiry is still exact.
  fx.activeStakes.set(p.targetId, { targetId: p.targetId, pos: { x: p.pos.x, z: p.pos.z },
    born: fx.time, endAt, generation: ent?.generation, pulseUntil: fx.time + PIN_LANDING_LIGHT_SECONDS });
  landingSparks(fx, p.pos, seed);
  flare(fx, pinKey(p), p.pos, 5, PIN_LANDING_LIGHT_SECONDS);
}

function stakeShape(fx, x, z, top, seed) {
  // A single short spike, with a raised bevel, leaves the host's silhouette readable.
  emitSustainedSheet(fx, x, top, z, 0.35, 0, 0, 9, 9, 2.6, 5.5,
    pr, pg, pb, SHEET_KIND.CLAMP_VANE, pr, pg, pb, 0.72, 0.95, seed, 1, 1);
}

function drawStake(fx, state, st, index) {
  if (!st?.pos || st.started === false) return false;
  const entity = state?.entities?.get(st.targetId);
  const now = Number(worldNowFor(state)) || 0;
  if (!entity?.pos || entity.alive === false || (Number.isFinite(st.endAt) && now >= st.endAt)) return false;
  if (st.generation != null && entity.generation !== st.generation) return false;
  const local = fx._toLocal(entity.pos.x, entity.pos.z), ex = local.x, ez = local.z;
  const anchor = fx._toLocal(st.pos.x, st.pos.z), ax = anchor.x, az = anchor.z;
  const radius = Math.max(2, Number(entity.radius) || 8), rotation = Number(entity.rot) || 0;
  // A real hull socket to the fixed world anchor stays visible even when its centre is locked.
  const sx = ex - Math.cos(rotation) * radius * 0.72;
  const sz = ez - Math.sin(rotation) * radius * 0.72;
  const top = Math.max(3, radius * 0.55);
  stakeShape(fx, ax, az, top + 0.5, index * 0.13);
  emitSustainedSheet(fx, sx, top, sz, ax, top + 2.5, az,
    1.8, 1.5, 0, 0, pr, pg, pb, SHEET_KIND.TENSION_CABLE,
    pr, pg, pb, 0.65, 0.96, index * 0.17, 2, 0);
  // Spark grains slide along the cable; the engine response uses its own production nozzle.
  const dx = ax - sx, dz = az - sz, length = Math.hypot(dx, dz) || 1;
  for (let i = 0; i < 6; i++) {
    const f = ((Math.floor(fx.time * 60) % 12) / 12 + i / 6) % 1;
    fx._spark(sx + dx * f, top + 1, sz + dz * f, dx / length * 8, 0, dz / length * 8,
      fx.time, 1 / 60, 0.32, 0.2, 0, 0.025,
      pr, pg, pb, pr, pg, pb, SPARK_SHAPE.STREAK, SPARK_ADD);
  }
  const cache = fx.activeStakes?.get(st.targetId);
  flare(fx, pinKey(st), st.pos, fx.time < (cache?.pulseUntil || 0) ? 5 : 0.55);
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
      emitPinStakeReleased(fx, { targetId: id, pos: st.pos }, state, id);
    }
  }
}

export function emitPinStakeReleased(fx, p, state, seed) {
  if (!p) return;
  const st = fx.activeStakes?.get(p.targetId);
  fx.activeStakes?.delete(p.targetId);
  fx.releasePowerLight?.(pinKey(p));
  const pos = p.pos || st?.pos, entity = state?.entities?.get(p.targetId);
  if (!pos || !entity?.pos) return;
  const local = fx._toLocal(pos.x, pos.z), ax = local.x, az = local.z;
  const body = fx._toLocal(entity.pos.x, entity.pos.z), bx = body.x, bz = body.z;
  const radius = Number(entity.radius) || 8, rot = Number(entity.rot) || 0;
  emitSheet(fx, bx - Math.cos(rot) * radius * 0.72, radius * 0.55, bz - Math.sin(rot) * radius * 0.72,
    fx.time, ax, radius * 0.55 + 2, az, PIN_WHIP_SECONDS,
    1.8, 0.25, fx.reduced.motion ? 0 : 6, 0,
    pr, pg, pb, SHEET_KIND.TENSION_CABLE, 0, 0, 0, 0.4, 0.9, unit(seed, 1), 4, 1);
}

export function emitPinAnchorFired(fx, p, seed) {
  if (!p?.spawnPos || !p.lockPos) return;
  const flight = (Number(p.lockAt) - Number(p.deployedAt || 0)) || Math.hypot(p.lockPos.x - p.spawnPos.x, p.lockPos.z - p.spawnPos.z) / 950;
  bolt(fx, p.spawnPos, p.lockPos, Math.max(1 / 60, Math.min(0.5, flight)), pinKey(p), seed);
  const local = fx._toLocal(p.spawnPos.x, p.spawnPos.z);
  fx.pin = { seedId: p.seedId, phase: 'travel', x: local.x, z: local.z,
    seed, n: 0, next: Infinity, born: fx.time, worldX: p.spawnPos.x, worldZ: p.spawnPos.z };
}

export function emitPinAnchorLanding(fx, p, locked, seed) {
  if (!p?.pos) return;
  if (!locked) landingSparks(fx, p.pos, seed);
  if (fx.pin) {
    const local = fx._toLocal(p.pos.x, p.pos.z);
    fx.pin.phase = locked ? 'held' : 'locking';
    fx.pin.x = local.x; fx.pin.z = local.z;
    fx.pin.worldX = p.pos.x; fx.pin.worldZ = p.pos.z;
    if (!locked) fx.pin.pulseUntil = fx.time + PIN_LANDING_LIGHT_SECONDS;
  }
  flare(fx, pinKey(p), p.pos, locked ? 0.55 : 5, locked ? 1 / 30 : PIN_LANDING_LIGHT_SECONDS);
}

export function sustainPinAnchor(fx, pin) {
  if (!pin || pin.phase !== 'held') return;
  stakeShape(fx, pin.x, pin.z, 1, 0.35);
  flare(fx, pinKey(pin), { x: pin.worldX ?? pin.x, z: pin.worldZ ?? pin.z },
    fx.time < (pin.pulseUntil || 0) ? 5 : 0.55);
}

export function sustainLiveCharges(fx, state) {
  const list = state && state.entityList;
  if (!Array.isArray(list) || !list.length) return;
  const t = fx.time;
  const reduced = fx.reduced.motion;
  if (!fx._chargeSeenAt) fx._chargeSeenAt = new Map();
  let seen = 0;
  for (let i = 0; i < list.length && seen < 6; i++) {
    const e = list[i];
    if (!e || e.alive === false || e.type !== 'charge' || !e.pos) continue;
    seen++;
    const l = fx._toLocal(e.pos.x, e.pos.z);
    const lx = l.x; const lz = l.z;
    const d = e.data || {};
    let firstSeen = fx._chargeSeenAt.get(e.id);
    if (firstSeen == null) {
      if (fx._chargeSeenAt.size > 24) fx._chargeSeenAt.clear();
      firstSeen = t;
      fx._chargeSeenAt.set(e.id, firstSeen);
    }
    const vx = Number.isFinite(e.vel && e.vel.x) ? e.vel.x : 0;
    const vz = Number.isFinite(e.vel && e.vel.z) ? e.vel.z : 0;
    const spd = Math.hypot(vx, vz);
    // Worker-safe armed read: charge arms instantly on stick (velocity drops to host velocity) or after 0.18 s.
    const armed = d.armed === true || (t - firstSeen >= 0.18) || spd < 140;
    if (armed) {
      // BEAT 1 — ANTICIPATION: unmistakable blinking industrial amber-red warning beacon lighting the host!
      const period = 0.38;
      const phase = ((t + (e.id % 7) * 0.09) % period) / period;
      const blink = phase < 0.42 ? Math.sin((phase / 0.42) * Math.PI) : 0;
      const hotAmp = 0.46 + 0.54 * blink;
      fx._spark(lx, 2.5, lz, 0, 0, 0, t, 0.055, 7.0 + blink * 6.5, 7.0 + blink * 3.5, 0, 0,
        5.8 + blink * 5.4, 2.2 + blink * 2.6, 0.42 + blink * 0.55, 3.6, 1.3, 0.22, SPARK_SHAPE.GLOW, SPARK_ADD);
      const rot = (e.rot || 0) + 0.4;
      // Sharp dark-backed industrial warning beacon glint (ZERO rings!).
      emitSustainedSheet(fx, lx, 2.6, lz, rot, 0, 0,
        22 + blink * 18, 22 + blink * 18, 4.4, 2.2,
        7.8, 3.2, 0.72, SHEET_KIND.CLAMP_VANE, 5.2, 1.8, 0.35, 0.35, 0.96 * hotAmp, (e.id % 13) * 0.07, 1.0, 1.0);
      emitSustainedSheet(fx, lx, 2.6, lz, rot + Math.PI * 0.5, 0, 0,
        16 + blink * 14, 16 + blink * 14, 3.8, 2.0,
        7.8, 3.2, 0.72, SHEET_KIND.CLAMP_VANE, 5.2, 1.8, 0.35, 0.35, 0.92 * hotAmp, (e.id % 13) * 0.07 + 0.5, 1.0, 1.0);
      // Real pooled orange light pulse lighting up the host asteroid / ship plating!
      if (blink > 0.18) {
        const nextBlinkAt = fx._chargeBlinkNext?.get(e.id) || 0;
        if (t >= nextBlinkAt) {
          if (!fx._chargeBlinkNext) fx._chargeBlinkNext = new Map();
          if (fx._chargeBlinkNext.size > 16) fx._chargeBlinkNext.clear();
          fx._chargeBlinkNext.set(e.id, t + period * 0.85);
          if (fx.host.flashLight) fx.host.flashLight(e.pos, '#ff8630', 11.5, 7.5, 145, 0.68);
        }
      }
    } else if (!reduced && spd > 10) {
      fx._spark(lx, 1.9, lz, -vx * 0.18, 0, -vz * 0.18, t, 0.16, 2.4, 0.6, 3.5, 0.048,
        5.8, 3.6, 1.2, 1.8, 0.55, 0.1, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
  }
}

export function emitBombPower(fx, gx, gz, radius, id, opts, seed) {
  const { x, z } = fx._toLocal(gx, gz);
  const t0 = fx.time;
  const kill = !!(opts && opts.cast === false);
  const R = kill
    ? Math.max(22, Math.min(64, (Number(radius) || 12) * 1.45))
    : Math.max(52, Math.min(128, (Number(radius) || 30) * 1.85));
  const reduced = fx.reduced.motion;
  const low = fx.budgetActive;
  const scale = (reduced ? 0.5 : 1) * (kill ? 0.45 : 1) * (low ? 0.72 : 1);
  if (!kill) fx.stats.casts++;

  // LAYER 0 (buffer-ordered FIRST so scorch & smoke sit BELOW fire and ship hulls — kit contract!):
  // Dark charred carbon deck scorch + fine cooling magma fracture veins.
  if (!kill) {
    fx._spark(x, -1.8, z, 0, 0, 0, t0 + 0.04, 3.4, Math.min(34, R * 0.36), Math.min(43, R * 0.42), 0, 0,
      0.02, 0.015, 0.012, 0.0, 0.0, 0.0, SPARK_SHAPE.PUFF, 1.0);
    const scorchA = unit(seed, 5) * TAU;
    emitSheet(fx, x, -1.65, z, t0 + 0.03, scorchA, 0, R * 0.72, 3.6,
      R * 0.86, R * 1.00, R * 0.84, 0,
      3.8, 1.25, 0.24, SHEET_KIND.HEAT_SHIMMER, 0.32, 0.07, 0.02, 0.98, 0.96, unit(seed, 6), 1.2, 0.1);
  }
  // Billowing dark detonation smoke puffs (emitted BEFORE fire puffs, strictly y < 0 and size1 < 45).
  const nSmoke = Math.max(kill ? 5 : 10, Math.round(13 * scale));
  for (let i = 0; i < nSmoke; i++) {
    const a = unit(seed, 200 + i) * TAU;
    const v = R * (0.34 + 0.68 * unit(seed, 230 + i));
    const size = Math.min(26, R * (0.16 + 0.10 * unit(seed, 260 + i)));
    const endSize = Math.min(42, size * 1.56);
    fx._spark(x, -1.2, z, Math.cos(a) * v, 0, Math.sin(a) * v, t0 + 0.06, 0.95 + 0.65 * unit(seed, 290 + i),
      size, endSize, 1.6, 0, 0.13, 0.105, 0.09, 0.055, 0.052, 0.05, SPARK_SHAPE.PUFF, 0.86);
  }
  // Volumetric dark rolling smoke clouds erupting asymmetrically and lingering into afterglow.
  const nSmokePlumes = kill ? 2 : (reduced ? 3 : (low ? 4 : 6));
  const smokeBaseA = unit(seed, 16) * TAU;
  for (let i = 0; i < nSmokePlumes; i++) {
    const a = smokeBaseA + (i / nSmokePlumes) * TAU + (unit(seed, 250 + i) - 0.5) * 0.62;
    const reach = R * (0.42 + 0.52 * unit(seed, 270 + i));
    emitSheet(fx, x, -0.75 + (i % 2) * 0.25, z, t0 + 0.07 + (i % 3) * 0.028,
      a, R * 0.08, reach, (kill ? 0.85 : 1.35) + 0.45 * unit(seed, 280 + i),
      R * 0.34, R * (0.64 + 0.26 * unit(seed, 285 + i)), R * 0.36, R * (0.72 + 0.28 * unit(seed, 295 + i)),
      0.20, 0.16, 0.13, SHEET_KIND.PLUME_SHEET,
      0.065, 0.060, 0.058, 0.90, 0.86, unit(seed, 305 + i), 0.95 + 0.35 * unit(seed, 315 + i), 2.1);
  }

  // LAYER 1 (0..260 ms): BLINDING WHITE-HOT DETONATION CORE + JAGGED IGNITION FLASH (ZERO rings!).
  fx._spark(x, -0.3, z, 0, 0, 0, t0, 0.115, R * 0.32, R * 0.44, 0, 0,
    16.0, 13.6, 9.8, 4.6, 2.0, 0.48, SPARK_SHAPE.GLOW, SPARK_ADD);
  emitSheet(fx, x, 0.65, z, t0, unit(seed, 12) * TAU, R * 0.22, R * 0.66, 0.18,
    1.28, 1.9, 0, 0, 11.5, 9.2, 5.6, SHEET_KIND.LENS_THROAT, 2.8, 1.0, 0.22, 0, 0.98, unit(seed, 13), 1.0, 2.6);
  // Incandescent white-gold boiling fireball core heart (solid blazing center — zero hollow middle!).
  emitSheet(fx, x, 0.45, z, t0, unit(seed, 14) * TAU, 0, R * 0.10, kill ? 0.22 : 0.36,
    R * 0.68, R * 0.96, R * 0.70, R * 0.98,
    12.5, 9.8, 5.8, SHEET_KIND.PLUME_SHEET,
    3.8, 1.2, 0.20, 0.44, 0.99, unit(seed, 15), -2.4, 2.5);

  // LAYER 2 (0..660 ms): VOLUMETRIC MULTI-LOBED BOILING FIREBALL (asymmetric irregular rolling
  // flames overlapping cleanly through the center — NEVER a circle or segmented ring!).
  const nLobes = kill ? 4 : (reduced ? 4 : (low ? 6 : 8));
  const baseA = unit(seed, 18) * TAU;
  for (let i = 0; i < nLobes; i++) {
    const a = baseA + (i / nLobes) * TAU + (unit(seed, 22 + i) - 0.5) * 0.68;
    const reach = R * (0.14 + 0.36 * unit(seed, 34 + i));
    const w0 = R * (0.44 + 0.18 * unit(seed, 42 + i));
    const w1 = R * (0.64 + 0.32 * unit(seed, 52 + i));
    const len0 = R * (0.48 + 0.18 * unit(seed, 62 + i));
    const len1 = R * (0.68 + 0.36 * unit(seed, 72 + i));
    const life = (kill ? 0.28 : 0.46) + (kill ? 0.16 : 0.26) * unit(seed, 82 + i);
    emitSheet(fx, x, -0.25 + (i % 3) * 0.26, z, t0 + (i % 3) * 0.014,
      a, R * 0.03, reach, life,
      w0, w1, len0, len1,
      8.8, 4.8, 1.45, SHEET_KIND.PLUME_SHEET,
      2.6, 0.55, 0.09, 0.86, 0.98, unit(seed, 92 + i), -(1.7 + 0.60 * unit(seed, 98 + i)), 2.5);
  }

  // Compact hot core fire puffs below ship hulls (capped size < 42 so zero white-out).
  const nFire = Math.round(10 * scale);
  for (let i = 0; i < nFire; i++) {
    const a = unit(seed, 10 + i) * TAU;
    const v = R * (0.38 + 0.84 * unit(seed, 40 + i));
    const size = Math.min(24, R * (0.16 + 0.08 * unit(seed, 70 + i)));
    const endSize = Math.min(41, size * 1.54);
    fx._spark(x, -0.5, z, Math.cos(a) * v, 0, Math.sin(a) * v, t0, 0.32 + 0.22 * unit(seed, 100 + i),
      size, endSize, 3.4, 0, 6.2, 3.4, 1.1, 1.1, 0.24, 0.05, SPARK_SHAPE.PUFF, 0.18);
  }

  // LAYER 3 (SHOCK FELT THROUGH DEBRIS & SHRAPNEL): high-velocity shrapnel needles, heavy flung
  // debris chunks, and drifting glowing embers.
  const nSparks = Math.max(kill ? 22 : 44, Math.round(64 * scale));
  for (let i = 0; i < nSparks; i++) {
    const cluster = Math.floor(i / 5);
    const a = unit(seed, 380 + cluster) * TAU + (unit(seed, 400 + i) - 0.5) * 0.85;
    const v = R * (2.8 + 5.2 * unit(seed, 500 + i));
    fx._spark(x, 1.5, z, Math.cos(a) * v, 0, Math.sin(a) * v, t0, 0.36 + 0.44 * unit(seed, 600 + i),
      2.4, 0.6, 2.5, 0.052, 8.8, 6.6, 3.4, 2.4, 0.60, 0.10, SPARK_SHAPE.STREAK, SPARK_ADD);
  }
  const nChips = Math.max(kill ? 8 : 16, Math.round(26 * scale));
  for (let i = 0; i < nChips; i++) {
    const a = unit(seed, 700 + i) * TAU;
    const v = R * (2.2 + 3.4 * unit(seed, 720 + i));
    fx._spark(x, 1.4, z, Math.cos(a) * v, 0, Math.sin(a) * v, t0, 0.85 + 0.65 * unit(seed, 740 + i),
      4.4, 2.4, 1.15, 0.008, 5.2, 2.6, 0.82, 0.38, 0.33, 0.30, SPARK_SHAPE.CHIP, 0.70);
  }
  const nEmbers = Math.max(kill ? 10 : 20, Math.round(30 * scale));
  for (let i = 0; i < nEmbers; i++) {
    const a = unit(seed, 800 + i) * TAU;
    const v = R * (0.45 + 1.15 * unit(seed, 830 + i));
    fx._spark(x, 1.5, z, Math.cos(a) * v, 0, Math.sin(a) * v, t0 + 0.07, 0.95 + 0.85 * unit(seed, 860 + i),
      1.15, 0.45, 1.05, 0.014, 4.4, 1.9, 0.48, 1.2, 0.28, 0.05, SPARK_SHAPE.GRAIN, SPARK_ADD);
  }

  // Causal shove axes: focused shrapnel & soot jets aimed along every real pushed body (ZERO arcs/rings!).
  const shoves = opts && Array.isArray(opts.shoves) ? opts.shoves : null;
  if (shoves) {
    for (let k = 0; k < Math.min(8, shoves.length); k++) {
      const sh = shoves[k];
      const len = Math.hypot(sh && sh.dx, sh && sh.dz);
      if (!(len > 1e-6)) continue;
      const base = Math.atan2(sh.dz / len, sh.dx / len);
      emitSheet(fx, x, -0.3, z, t0 + 0.02, base, R * 0.14, R * 0.96, 0.44,
        R * 0.22, R * 0.44, R * 0.30, R * 0.68,
        5.8, 2.6, 0.65, SHEET_KIND.PLUME_SHEET,
        0.16, 0.12, 0.10, 0.82, 0.88, unit(seed, 880 + k), -1.8, 2.6);
      for (let i = 0; i < 10; i++) {
        const a = base + (unit(seed, 900 + k * 16 + i) - 0.5) * 0.34;
        const v = R * (4.2 + 3.6 * unit(seed, 1000 + k * 16 + i));
        fx._spark(x, 1.5, z, Math.cos(a) * v, 0, Math.sin(a) * v, t0, 0.30 + 0.22 * unit(seed, 1100 + k * 16 + i),
          2.0, 0.5, 3.0, 0.044, 8.0, 5.8, 3.2, 2.2, 0.65, 0.12, SPARK_SHAPE.STREAK, SPARK_ADD);
      }
      for (let i = 0; i < 3; i++) {
        const a = base + (unit(seed, 1140 + k * 8 + i) - 0.5) * 0.42;
        const v = R * (2.6 + 2.2 * unit(seed, 1160 + k * 8 + i));
        fx._spark(x, 1.4, z, Math.cos(a) * v, 0, Math.sin(a) * v, t0, 0.85 + 0.45 * unit(seed, 1180 + k * 8 + i),
          4.2, 2.4, 1.15, 0.008, 4.8, 2.2, 0.68, 0.36, 0.32, 0.29, SPARK_SHAPE.CHIP, 0.72);
      }
    }
  }

  // Room-lighting detonation flash from the existing fixed event-light pool bathing nearby hulls & deck!
  if ((!opts || opts.light !== false) && fx.host.flashLight
    && fx.host.flashLight({ x: gx, z: gz }, '#ffd08a', kill ? 14 : 26, kill ? 5.8 : 4.2, Math.max(155, R * 3.4), 0.98)) {
    fx.stats.lights++;
  }
  // Overpressure shockwave felt purely through air distortion (ZERO drawn circle!).
  if (fx.host.distortion && !reduced) {
    fx.host.distortion({ x, y: 1, z, radius: R * 0.95, strength: 1.35, life: 0.26 });
    if (!kill) {
      const nRip = low ? 2 : 3;
      for (let i = 0; i < nRip; i++) {
        const a = baseA + (i / nRip) * TAU + unit(seed, 1250 + i) * 0.55;
        fx.sched.push({
          at: t0 + 0.055 + i * 0.018,
          x: x + Math.cos(a) * R * 0.52, y: 1, z: z + Math.sin(a) * R * 0.52,
          radius: R * 0.45, strength: 0.92, life: 0.15,
        });
      }
    }
  }
}

// -----------------------------------------------------------------------------------------------
// 5. PLOW — moving 3D bulldozer wall of pressure in front of the ship that rocks ride on!
//    NO coloured triangle, NO wireframe laser cone — a layered curved wall of pressurized force!
// -----------------------------------------------------------------------------------------------

