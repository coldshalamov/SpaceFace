import * as THREE from 'three';
import { SPARK_SHAPE, SPARK_ADD, SPARK_MATTER } from './sparkPoolAdapter.js';
import { SHEET_KIND } from './forceSheets.js';
import { POWER_LENS_MAX_PIXELS } from '../../weapons/distortionField.js';
import { TAU, BODY_TYPES, unit, emitSustainedSheet, powerLight } from './powerVisualShared.js';

export const PULL_LOOK = Object.freeze({ color: '#d9c8ff', rampS: 0.15, releaseS: 0.2, moteLimit: 64, maxOffsetPx: POWER_LENS_MAX_PIXELS });
const pullColor = new THREE.Color(PULL_LOOK.color);
export function pullLensOffsetPx(radiusFraction) {
  const r = Math.max(0, Math.min(1, Number(radiusFraction) || 0));
  if (r <= 0 || r >= 1) return 0;
  return PULL_LOOK.maxOffsetPx * Math.min(1, Math.pow(r, 0.72) * Math.pow(1 - r, 1.45) * 3.973);
}

export function emitPullPower(fx, gx, gz, R, fieldId, state, { seed }) {
  const local = fx._toLocal(gx, gz), t = fx.time;
  const id = String(fieldId);
  fx.stats.casts++;
  const bodies = new Map();
  for (const body of state?.entityList || []) if (body?.pos && BODY_TYPES.has(body.type)) {
    bodies.set(body.id, { vx: body.vel?.x || 0, vz: body.vel?.z || 0, tick: state.tick, next: t });
  }
  fx.wells.set(id, { id, x: local.x, z: local.z, gx, gz, R, seed, n: 0, born: t,
    nextMotes: t, alive: true, releaseAt: null, bodies,
    light: { x: gx, y: 26, z: gz, color: PULL_LOOK.color, intensity: 0, radius: R, until: t + 1 / 30 } });
}

// Kept as a compatibility export; the lens is the actual scene-colour refraction surface.
export function emitPullStreams() { return 0; }

function pullMotes(fx, w, t) {
  const p = fx.p;
  // Sixteen admissions per 0.2 s, each alive for 0.78 s: at most 64 debris motes per well.
  for (let i = 0; i < 16; i++) {
    const ordinal = w.n * 16 + i;
    const angle = unit(w.seed, ordinal) * TAU;
    const rho = w.R * (0.66 + 0.32 * unit(w.seed, ordinal + 10000));
    const life = 0.78;
    p.x = w.x + Math.cos(angle) * rho; p.y = 1 + unit(w.seed, ordinal + 20000) * 5;
    p.z = w.z + Math.sin(angle) * rho;
    p.vx = p.vy = p.vz = 0; p.birth = t; p.life = life;
    p.size0 = 1.8 + unit(w.seed, ordinal + 30000) * 1.3; p.size1 = 0.55;
    p.drag = 0; p.stretch = 0.032;
    p.r0 = pullColor.r * 0.95; p.g0 = pullColor.g * 0.95; p.b0 = pullColor.b * 0.95;
    p.r1 = pullColor.r * 2.4; p.g1 = pullColor.g * 2.4; p.b1 = pullColor.b * 2.4;
    p.shape = SPARK_SHAPE.CHIP; p.blend = SPARK_MATTER * 0.65;
    p.cx = w.x; p.cz = w.z; p.accel = 2 * rho / (0.84 * 0.84);
    p.swirl = (w.seed & 1 ? 1 : -1) * (0.7 + unit(w.seed, ordinal + 40000) * 0.6);
    fx.sparks.emit(p); fx.stats.particles++;
  }
  w.n++;
}

function pulledBodies(fx, state, w, t) {
  const list = state?.entityList || [];
  for (const body of list) {
    if (!body || body.alive === false || body.id === state.playerId || !body.pos || !BODY_TYPES.has(body.type)) continue;
    const dx = w.gx - body.pos.x, dz = w.gz - body.pos.z;
    const distance = Math.hypot(dx, dz);
    if (!(distance > 2) || distance > w.R + (body.radius || 0)) continue;
    const vx = body.vel?.x || 0, vz = body.vel?.z || 0;
    let previous = w.bodies.get(body.id);
    if (!previous) { previous = { vx, vz, tick: state.tick, next: t }; w.bodies.set(body.id, previous); }
    if (previous.tick === state.tick) continue;
    const inward = ((vx - previous.vx) * dx + (vz - previous.vz) * dz) / distance;
    previous.vx = vx; previous.vz = vz; previous.tick = state.tick;
    if (!(inward > 0.001) || t + 1e-8 < previous.next || fx.reduced.motion) continue;
    previous.next = t + 0.08;
    const local = fx._toLocal(body.pos.x, body.pos.z), x = local.x, z = local.z;
    const radius = Math.max(2, Number(body.radius) || 6), ux = dx / distance, uz = dz / distance;
    const speed = Math.max(40, Math.hypot(vx, vz));
    for (let side = -1; side <= 1; side += 2) {
      fx._spark(x - uz * radius * 0.7 * side, 2, z + ux * radius * 0.7 * side,
        ux * speed, 0, uz * speed, t, 0.18, 1.55, 0.4, 0, 0.16,
        pullColor.r * 3.1, pullColor.g * 3.1, pullColor.b * 3.1,
        pullColor.r * 0.85, pullColor.g * 0.85, pullColor.b * 0.85, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
  }
}

export function emitPullReleaseAfterglow(fx, w, t) {
  if (w.releaseAt == null) w.releaseAt = t;
  const age = t - w.releaseAt, u = Math.max(0, 1 - age / PULL_LOOK.releaseS);
  // The source collapses its light only; no new shape, particles, or distortion after release.
  const light = w.light || (w.light = { color: PULL_LOOK.color, y: 26 });
  light.x = w.gx ?? w.x; light.z = w.gz ?? w.z; light.intensity = 36 * u * u; light.radius = w.R;
  light.until = w.releaseAt + PULL_LOOK.releaseS;
  powerLight(fx, `pull:${w.id}`, light);
}

export function sustainPullPower(fx, state) {
  const t = fx.time, fields = state?.fields?.active || [];
  for (const w of fx.wells.values()) w.alive = false;
  for (const field of fields) {
    if (field?.kind !== 'well' || !field.center || !(field.radius > 0)) continue;
    const w = fx.wells.get(String(field.id));
    if (!w) continue;
    w.gx = field.center.x; w.gz = field.center.z;
    const local = fx._toLocal(w.gx, w.gz); w.x = local.x; w.z = local.z; w.R = field.radius; w.alive = true;
  }
  for (const [id, w] of fx.wells) {
    if (!w.alive) {
      if (w.releaseAt == null && t - w.born < 1 / 30) continue;
      if (w.releaseAt != null && t - w.releaseAt >= PULL_LOOK.releaseS) { fx.releasePowerLight?.(`pull:${id}`); fx.wells.delete(id); continue; }
      emitPullReleaseAfterglow(fx, w, t);
      continue;
    }
    const ramp = Math.max(0, Math.min(1, (t - w.born) / PULL_LOOK.rampS));
    const light = w.light;
    light.x = w.gx; light.y = 22; light.z = w.gz; light.intensity = 36 * ramp; light.radius = w.R; light.until = t + 1 / 30;
    powerLight(fx, `pull:${id}`, light);
    // Compact gravitational throat at the well centre (dark void cavity + violet accretion wisps,
    // never a ring) using the existing ForceSheetField draw call.
    const throatR = Math.min(34, Math.max(16, w.R * 0.17)) * (0.35 + 0.65 * ramp);
    emitSustainedSheet(fx, w.x, 1.8, w.z, (w.seed % 628) * 0.01, throatR, throatR,
      1.0, (w.seed & 1 ? 1 : -1) * 1.4, 0, 0,
      pullColor.r * 2.2, pullColor.g * 2.2, pullColor.b * 2.2, SHEET_KIND.LENS_THROAT,
      pullColor.r * 1.1, pullColor.g * 1.1, pullColor.b * 1.1,
      0.82, 0.88 * ramp, (w.seed % 97) / 97, 0.25, 1);
    if (!fx.reduced.motion && t + 1e-8 >= w.nextMotes) {
      w.nextMotes = t + 0.2; pullMotes(fx, w, t);
    }
    pulledBodies(fx, state, w, t);
  }
}
