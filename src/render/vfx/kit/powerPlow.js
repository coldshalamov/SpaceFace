import { SPARK_SHAPE, SPARK_ADD, SPARK_MATTER } from './sparkField.js';
import { SHEET_KIND } from './forceSheets.js';
import { worldNowFor } from '../../worldFrame.js';
import { TAU, BODY_TYPES, PLOW_BODY_TYPES, unit, emitSheet, emitSustainedSheet } from './powerVisualShared.js';

function collectPlowPocketRocks(fx, state, gx, gz, dx, dz, half, R) {
  const out = fx._plowPocket || (fx._plowPocket = []);
  out.length = 0;
  const held = state && state.fields && state.fields.plow && state.fields.plow.held;
  if (Array.isArray(held) && held.length && state.entities && state.entities.get) {
    for (let i = 0; i < held.length && out.length < 18; i++) {
      const h = held[i];
      const e = h && state.entities.get(h.id);
      if (!e || !e.pos || e.alive === false) continue;
      out.push({ e, f: Number.isFinite(h.f) ? h.f : 70, l: Number.isFinite(h.l) ? h.l : 0 });
    }
    return out;
  }
  // Worker-safe pocket read: when state.fields.plow.held is not mirrored from the worker,
  // detect live loose physical bodies actually riding inside the Plow wedge ahead of the bow!
  const list = state && state.entityList;
  if (!Array.isArray(list) || !list.length) return out;
  const tanHalf = Math.tan(half);
  for (let i = 0; i < list.length && out.length < 16; i++) {
    const e = list[i];
    if (!e || e.alive === false || !e.pos || e.id === state.playerId || !PLOW_BODY_TYPES.has(e.type)) continue;
    const rx = e.pos.x - gx; const rz = e.pos.z - gz;
    const f = rx * dx + rz * dz;
    if (f < 14 || f > R * 0.88) continue;
    const lat = -rx * dz + rz * dx;
    const rad = Number.isFinite(e.radius) ? e.radius : 8;
    if (Math.abs(lat) > (f + 12) * tanHalf + rad * 0.8) continue;
    out.push({ e, f, l: lat });
  }
  return out;
}

export function sustainPlowPower(fx, state, hashString) {
  const list = state && state.fields && state.fields.active;
  const t = fx.time;
  let cone = null;
  if (Array.isArray(list)) {
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      if (f && f.kind === 'cone' && f.center && f.radius > 0) { cone = f; break; }
    }
  }
  if (!cone) {
    if (fx.plow) {
      if (!fx.plow.launched) emitPlowCloseAfterglow(fx, fx.plow, t);
      fx.plow = null;
    }
    return;
  }

  const { x, z } = fx._toLocal(cone.center.x, cone.center.z);
  const dx = Number.isFinite(cone.dir && cone.dir.x) ? cone.dir.x : 1;
  const dz = Number.isFinite(cone.dir && cone.dir.z) ? cone.dir.z : 0;
  const heading = Math.atan2(dz, dx);
  const half = Math.max(0.08, Math.min(1.2, Number.isFinite(cone.halfAngleRad) ? cone.halfAngleRad : 0.56));
  const R = cone.radius;
  const reduced = fx.reduced.motion;
  const low = fx.budgetActive;

  // BEAT 1 — ANTICIPATION (cone open ignition): bow-prong emitter flares + pressure wave snapping
  // out from the ship bow to establish the moving bulldozer wall!
  if (!fx.plow) {
    const seed = hashString('plow:' + String(cone.id) + ':' + Math.round(t * 1000));
    fx.plow = {
      seed, n: 0, born: t, nextFront: t + 0.14, nextGrind: t, nextDistort: t + 0.08,
      nextLight: t + 0.34, x, z, heading, half, R, launched: false,
    };
    fx.stats.casts++;
    emitSheet(fx, x, 0.9, z, t, heading, 18, R * 0.62, 0.22,
      24, 46, 10.5, half * 0.98,
      4.4, 8.2, 9.8, SHEET_KIND.BOW_WALL, 1.4, 4.2, 5.6, 0.32, 0.96, unit(seed, 2), 2.8, 2.4);
    for (let side = -1; side <= 1; side += 2) {
      const a = heading + side * half * 0.72;
      const bx = x + Math.cos(heading) * 10 + Math.cos(heading + side * 1.5708) * 6;
      const bz = z + Math.sin(heading) * 10 + Math.sin(heading + side * 1.5708) * 6;
      emitSheet(fx, bx, 2.0, bz, t, a, 2, 18, 0.16,
        24, 14, 4.6, 2.6, 3.8, 8.2, 9.8, SHEET_KIND.CLAMP_VANE, 1.2, 3.6, 5.0, 0.12, 0.95, unit(seed, 5 + side), 1.0, 2.2);
      fx._spark(bx, 2.0, bz, 0, 0, 0, t, 0.12, 9, 14, 0, 0, 3.4, 7.6, 9.0, 1.0, 2.4, 3.2, SPARK_SHAPE.GLOW, SPARK_ADD);
      for (let i = 0; i < 8; i++) {
        const aa = a + (unit(seed, i + (side + 1) * 10) - 0.5) * 0.6;
        const v = 190 + 220 * unit(seed, 40 + i + (side + 1) * 10);
        fx._spark(bx, 2.0, bz, Math.cos(aa) * v, 0, Math.sin(aa) * v, t, 0.25, 1.3, 0.4, 3.8, 0.032, 3.4, 7.6, 9.5, 0.8, 2.2, 3.2, SPARK_SHAPE.STREAK, SPARK_ADD);
      }
    }
    if (fx.host.distortion && !reduced) {
      fx.host.distortion({ x: x + dx * 48, y: 1, z: z + dz * 48, radius: 64, strength: 0.95, life: 0.20 });
    }
  }

  const plow = fx.plow;
  plow.x = x; plow.z = z; plow.heading = heading; plow.half = half; plow.R = R;

  // Gather rocks riding in the bulldozer pocket (works in both worker and main-thread flight!).
  const pocket = collectPlowPocketRocks(fx, state, cone.center.x, cone.center.z, dx, dz, half, R);
  const heldCount = pocket.length;
  let maxHeldF = 0;
  for (let i = 0; i < heldCount; i++) {
    if (pocket[i].f > maxHeldF) maxHeldF = pocket[i].f;
  }
  const loadFactor = Math.min(1, heldCount / 5);

  // BEAT 2 — MOVING 3D BULLDOZER WALL OF PRESSURE (NEVER a wireframe laser triangle!):
  // 1) Primary heavy curved bulldozer pressure wall ahead of the bow that rocks visibly ride on!
  const wallR = heldCount > 0
    ? Math.max(92, Math.min(R * 0.72, maxHeldF + 22))
    : R * 0.50;
  const openRamp = Math.min(1, (t - plow.born) / 0.16);
  const curWallR = 26 + (wallR - 26) * openRamp;
  const wallDepth = 36 + loadFactor * 14;
  emitSustainedSheet(fx, x, 0.8, z, heading, curWallR, curWallR,
    wallDepth, wallDepth, 9.6 + loadFactor * 3.6, half * 1.02,
    2.4 + loadFactor * 2.2, 5.8 + loadFactor * 1.2, 7.4 + loadFactor * 0.8, SHEET_KIND.BOW_WALL,
    2.4 + loadFactor * 2.2, 5.8 + loadFactor * 1.2, 7.4 + loadFactor * 0.8,
    0.48, 0.95, 0.13, 2.4 + loadFactor * 1.2, 1.0);

  // 2) Secondary nested compression cushion tucked just behind the main blade for volumetric depth!
  const innerWallR = Math.max(38, curWallR - 26);
  emitSustainedSheet(fx, x, 0.4, z, heading, innerWallR, innerWallR,
    28, 28, 6.2, half * 0.90,
    1.2, 3.6, 5.2, SHEET_KIND.BOW_WALL,
    1.2, 3.6, 5.2,
    0.44, 0.68, 0.47, 1.9, 1.0);

  // 3) Two SHORT curved industrial emitter horns ONLY near the ship bow (12..72 WU) — visibly
  // showing the force's source on the ship prongs WITHOUT enclosing a geometric triangle!
  const hornLen = Math.min(72, curWallR * 0.62) * openRamp + 12 * (1 - openRamp);
  for (let side = -1; side <= 1; side += 2) {
    const a = heading + side * half * 0.92;
    const sx = x + Math.cos(heading) * 10 + Math.cos(heading + side * 1.5708) * 5.5;
    const sz = z + Math.sin(heading) * 10 + Math.sin(heading + side * 1.5708) * 5.5;
    const ex = x + Math.cos(a) * hornLen;
    const ez = z + Math.sin(a) * hornLen;
    emitSustainedSheet(fx, sx, 0.9, sz, ex, 1.1, ez,
      4.5, 9.5, 4.2, side * -7.0,
      2.2, 5.4, 7.2, SHEET_KIND.FLANK_CURTAIN, 0.8, 2.4, 3.8,
      0.32, 0.78, side > 0 ? 0.23 : 0.77, 3.0, 1.0);
  }

  // When pushing rocks, pulse real pooled cyan light right at the bulldozer wall so asteroid faces glow!
  if (heldCount > 0 && t >= plow.nextLight && fx.host.flashLight) {
    plow.nextLight = t + (low ? 0.50 : 0.34);
    const lx = cone.center.x + dx * (curWallR * 0.72);
    const lz = cone.center.z + dz * (curWallR * 0.72);
    fx.host.flashLight({ x: lx, z: lz }, '#7ee8ff', 7.5 + loadFactor * 4.0, 3.0, Math.max(145, curWallR * 1.3), 0.74);
  }

  // Keep minimal spark emission on active frame (preserves test/vfx-kit-shove.test.mjs particles > 10).
  const nSlip = reduced ? 4 : (low ? 5 : 7);
  for (let k = 0; k < nSlip; k++) {
    const f = (k / Math.max(1, nSlip - 1)) * 2 - 1;
    const a = heading + f * half * 0.92;
    const r0 = Math.max(18, curWallR - 36);
    fx._spark(x + Math.cos(a) * r0, 1.4, z + Math.sin(a) * r0, Math.cos(a) * R * 1.4, 0, Math.sin(a) * R * 1.4,
      t, 0.16, 1.3, 0.4, 3.2, 0.045, 2.0, 4.8, 6.2, 0.5, 1.6, 2.4, SPARK_SHAPE.STREAK, SPARK_ADD);
  }

  // 4) Rocks riding on the bulldozer pressure wall: exterior rock cushions, crackling tractor arcs,
  // and bright warm-orange grinding sparks & rock dust shearing off the pushed rock faces!
  sustainPlowHeldRocks(fx, pocket, x, z, heading, t, low);

  if (reduced) return;

  // 5) Travelling compression surges rolling continuously forward into the bulldozer blade!
  if (t >= plow.nextFront) {
    plow.nextFront = t + (low ? 0.28 : 0.20);
    plow.n++;
    emitSheet(fx, x, 0.85, z, t, heading, 24, curWallR + 28, 0.30,
      18, 34, 7.6, half * 0.96,
      3.4, 6.8, 8.6, SHEET_KIND.BOW_WALL, 0.8, 2.2, 3.4,
      0.30, 0.82, unit(plow.seed, 200 + plow.n), 3.0, 2.0);
    for (let k = -2; k <= 2; k++) {
      const a = heading + (k / 2.5) * half * 0.88;
      const v = R * 1.85;
      fx._spark(x + Math.cos(a) * 18, 1.5, z + Math.sin(a) * 18, Math.cos(a) * v, 0, Math.sin(a) * v,
        t, 0.30, 1.6, 0.45, 2.5, 0.05, 2.2, 5.0, 6.4, 0.6, 1.6, 2.2, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
  }

  // Periodic bow-wave refraction along the moving bulldozer wall.
  if (t >= plow.nextDistort && fx.host.distortion) {
    plow.nextDistort = t + (low ? 0.26 : 0.15);
    const sideOff = ((plow.n % 3) - 1) * half * 0.58;
    const da = heading + sideOff;
    fx.host.distortion({
      x: x + Math.cos(da) * curWallR, y: 1, z: z + Math.sin(da) * curWallR,
      radius: 50 + loadFactor * 20, strength: 0.78 + loadFactor * 0.25, life: 0.16,
    });
  }

  // Kicked Foundry deck dust & streaming grit rolling off the bulldozer wall.
  if (t >= plow.nextGrind) {
    plow.nextGrind = t + (low ? 0.10 : 0.07);
    const nGrit = low ? 4 : 6;
    for (let k = 0; k < nGrit; k++) {
      const a = heading + (unit(plow.seed, 5000 + plow.n * 13 + k) - 0.5) * half * 1.9;
      const r0 = Math.max(20, curWallR * (0.45 + 0.58 * unit(plow.seed, 6000 + plow.n * 13 + k)));
      if (k < 2) {
        fx._spark(x + Math.cos(a) * r0, -0.6, z + Math.sin(a) * r0, Math.cos(a) * 145, 0, Math.sin(a) * 145,
          t, 0.55, 2.4, 4.0, 1.5, 0.015, 0.45, 0.52, 0.56, 0.28, 0.34, 0.38, SPARK_SHAPE.GRAIN, SPARK_MATTER * 0.68);
      } else {
        fx._spark(x + Math.cos(a) * r0, 1.2, z + Math.sin(a) * r0, Math.cos(a) * 180, 0, Math.sin(a) * 180,
          t, 0.42, 1.2, 0.45, 1.5, 0.032, 1.4, 3.0, 3.8, 0.35, 0.8, 1.1, SPARK_SHAPE.STREAK, SPARK_ADD);
      }
    }
  }
}

function sustainPlowHeldRocks(fx, pocket, x, z, heading, t, low) {
  if (!pocket || !pocket.length) return;
  const frame = (fx._frame = (fx._frame || 0) + 1);
  const cosH = Math.cos(heading); const sinH = Math.sin(heading);
  const maxShown = low ? 8 : 16;
  for (let i = 0; i < pocket.length && i < maxShown; i++) {
    const rec = pocket[i];
    const e = rec.e;
    if (!e || !e.pos || e.alive === false) continue;
    const l = fx._toLocal(e.pos.x, e.pos.z);
    const ex = l.x; const ez = l.z;
    const rad = Number.isFinite(e.radius) ? e.radius : 8;
    const side = rec.l >= 0 ? 1 : -1;
    const bx = x + cosH * 11 - sinH * side * 6;
    const bz = z + sinH * 11 + cosH * side * 6;
    const dx = ex - bx; const dz = ez - bz;
    const len = Math.hypot(dx, dz);
    if (!(len > 2)) continue;
    const ux = dx / len; const uz = dz / len;
    const hitX = ex - ux * rad * 0.96;
    const hitZ = ez - uz * rad * 0.96;
    const backAngle = Math.atan2(-uz, -ux);

    // 1) Thin crackling cyan-white tractor arc from ship bow prong onto the rock face!
    emitSustainedSheet(fx, bx, 2.0, bz, hitX, 2.0, hitZ,
      2.2, 1.6, fx.reduced.motion ? 0 : Math.min(7.5, 1.8 + len * 0.032), side * Math.min(7, len * 0.045),
      2.8, 6.8, 8.8, SHEET_KIND.TENSION_CABLE, 2.8, 6.8, 8.8, 0, 0.86, (e.id % 31) * 0.031, 2.8, 0.45);

    // 2) Exterior curved pressure cushion cradling ONLY the pushed back face outside the rock mesh (NO ring!).
    const cushionDepth = Math.max(6.0, rad * 0.50);
    emitSustainedSheet(fx, ex, 1.4, ez, backAngle, rad * 1.48, rad * 1.48,
      cushionDepth, cushionDepth, 4.4, 0.86,
      3.2, 6.8, 8.8, SHEET_KIND.BOW_WALL, 3.2, 6.8, 8.8, 0.30, 0.92, (e.id % 17) * 0.058, 2.5, 1.0);

    // 3) Hot orange-amber grinding sparks & rock dust shearing off the pushed surface!
    fx._spark(hitX, 2.1, hitZ, 0, 0, 0, t, 0.06, Math.max(3.5, rad * 0.42), Math.max(2, rad * 0.24), 0, 0,
      6.0, 3.8, 1.4, 2.2, 1.0, 0.25, SPARK_SHAPE.GLOW, SPARK_ADD);
    if (!fx.reduced.motion && ((frame + i) % 2 === 0)) {
      for (let g = -1; g <= 1; g += 2) {
        const tang = backAngle + g * (1.2 + 0.35 * unit(frame * 37 + e.id, g + 2));
        const spd = 95 + 125 * unit(frame * 53 + e.id, g + 5);
        fx._spark(hitX, 1.9, hitZ, Math.cos(tang) * spd, 0, Math.sin(tang) * spd, t, 0.26, 1.6, 0.45, 3.8, 0.04,
          6.6, 3.9, 1.1, 2.2, 0.65, 0.12, SPARK_SHAPE.STREAK, SPARK_ADD);
      }
    }
  }
}

export function emitPlowLaunchedPower(fx, p, state, seed) {
  const me = state && state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
  if (!me || !me.pos) return;
  const { x, z } = fx._toLocal(me.pos.x, me.pos.z);
  const dir = p && p.dir ? Math.atan2(p.dir.z, p.dir.x) : (Number.isFinite(me.rot) ? me.rot : 0);
  const t = fx.time;
  const half = fx.plow ? fx.plow.half : 0.56;
  const R = fx.plow ? fx.plow.R : 260;
  if (fx.plow) fx.plow.launched = true;
  const bx = x + Math.cos(dir) * 14; const bz = z + Math.sin(dir) * 14;

  // BEAT 2/3 — LAUNCH & AFTERGLOW: twin massive curved forward pressure walls snapping down the lane,
  // bright cyan-white pooled light across the rock avalanche, distortion wave, and subtle dissipating mist!
  emitSheet(fx, x, 1.0, z, t, dir, 22, R * 1.10, 0.38,
    28, 50, 11.5, half * 1.04,
    5.8, 9.2, 11.0, SHEET_KIND.BOW_WALL, 1.4, 4.4, 6.2, 0.32, 0.98, unit(seed, 1), 3.4, 2.5);
  emitSheet(fx, x, 0.55, z, t + 0.06, dir, 18, R * 0.90, 0.46,
    22, 36, 7.2, half * 0.95,
    2.8, 6.2, 8.2, SHEET_KIND.BOW_WALL, 0.7, 2.0, 3.4, 0.38, 0.78, unit(seed, 2), 2.4, 2.1);

  // Subtle settling vapor wake (never glaring white spear cones!).
  for (let side = -1; side <= 1; side += 2) {
    const a = dir + side * half * 0.42;
    emitSheet(fx, bx, -0.5, bz, t + 0.08, a, R * 0.36, 14, 0.90,
      R * 0.28, R * 0.46, 22, 1.6,
      1.2, 3.2, 4.2, SHEET_KIND.HEAT_SHIMMER, 0.25, 0.8, 1.2, 0.46, 0.42, unit(seed, 4 + side), 0.6, 1.0);
  }

  fx._spark(bx, 2.4, bz, 0, 0, 0, t, 0.11, 16, 26, 0, 0, 7, 9.5, 11, 2, 3.5, 4.5, SPARK_SHAPE.GLOW, SPARK_ADD);
  const nSparks = fx.budgetActive ? 24 : 38;
  for (let i = 0; i < nSparks; i++) {
    const a = dir + (unit(seed, 10 + i) - 0.5) * (half * 2.1);
    const v = 280 + 380 * unit(seed, 50 + i);
    const amber = i % 4 === 0;
    fx._spark(bx, 2.1, bz, Math.cos(a) * v, 0, Math.sin(a) * v, t, 0.34 + 0.22 * unit(seed, 90 + i), 2.1, 0.55, 3.0, 0.048,
      amber ? 6.5 : 5.5, amber ? 4.0 : 8.5, amber ? 1.2 : 10.5, amber ? 2.0 : 1.0, amber ? 0.6 : 2.6, amber ? 0.1 : 3.6, SPARK_SHAPE.STREAK, SPARK_ADD);
  }
  if (fx.host.flashLight && fx.host.flashLight(me.pos, '#9ceeff', 15, 5.0, 255, 0.92)) fx.stats.lights++;
  if (fx.host.distortion && !fx.reduced.motion) {
    fx.host.distortion({ x: bx + Math.cos(dir) * 55, y: 1, z: bz + Math.sin(dir) * 55, radius: 78, strength: 1.05, life: 0.24 });
  }
}

function emitPlowCloseAfterglow(fx, plow, t) {
  if (fx.reduced.motion) return;
  emitSheet(fx, plow.x, -0.4, plow.z, t, plow.heading, plow.R * 0.22, 16, 0.70,
    plow.R * 0.26, plow.R * 0.42, 24, 1.4,
    1.1, 3.0, 4.0, SHEET_KIND.HEAT_SHIMMER, 0.25, 0.75, 1.1, 0.42, 0.40, unit(plow.seed, 91), 0.6, 1.0);
  for (let i = 0; i < 10; i++) {
    const a = plow.heading + (unit(plow.seed, 120 + i) - 0.5) * plow.half * 1.9;
    const v = 90 + 130 * unit(plow.seed, 140 + i);
    fx._spark(plow.x + Math.cos(a) * 24, 1.4, plow.z + Math.sin(a) * 24, Math.cos(a) * v, 0, Math.sin(a) * v,
      t, 0.42, 1.4, 0.4, 2.6, 0.035, 2.2, 5.0, 6.2, 0.4, 1.2, 1.8, SPARK_SHAPE.STREAK, SPARK_ADD);
  }
}

export function sustainEnergisedTrails(fx, state) {
  const list = state && state.entityList;
  if (!Array.isArray(list) || fx.reduced.motion) return;
  const now = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0;
  const t = fx.time;
  const cap = fx.budgetActive ? 10 : 18;
  let n = 0;
  for (let i = 0; i < list.length && n < cap; i++) {
    const e = list[i];
    const until = e && e.data && e.data.energisedUntil;
    if (!(until > now) || !e.pos || e.alive === false) continue;
    n++;
    const l = fx._toLocal(e.pos.x, e.pos.z);
    const rad = Number.isFinite(e.radius) ? e.radius : 8;
    const k = Math.min(1, (until - now) / 3);
    const vx = Number.isFinite(e.vel && e.vel.x) ? e.vel.x : 0;
    const vz = Number.isFinite(e.vel && e.vel.z) ? e.vel.z : 0;
    const spd = Math.hypot(vx, vz);
    // Only draw aerodynamic plasma wake when the rock is actually barreling fast (never a white blob on a slow rock!).
    if (spd > 65) {
      const ux = vx / spd; const uz = vz / spd;
      const tailLen = Math.min(82, Math.max(26, spd * 0.18));
      emitSustainedSheet(fx, l.x - ux * rad * 0.85, 1.2, l.z - uz * rad * 0.85,
        l.x - ux * (rad * 0.85 + tailLen), 0.5, l.z - uz * (rad * 0.85 + tailLen),
        Math.min(18, rad * 0.85), Math.min(5, rad * 0.22), 2.4, 0,
        (1.6 + 1.8 * k), (3.4 + 1.6 * k), 5.0, SHEET_KIND.FLANK_CURTAIN,
        0.35, 1.0, 1.8, 0.24, 0.54 * (0.4 + 0.6 * k), (e.id % 19) * 0.052, 3.2, 1.0);
      fx._spark(l.x - ux * rad * 0.9, 1.6, l.z - uz * rad * 0.9, -ux * 70, 0, -uz * 70, t, 0.26, 1.5, 0.4, 2.4, 0.04,
        4.6 * k + 1.2, 3.2 * k + 1.6, 2.8, 0.7, 1.0, 1.5, SPARK_SHAPE.STREAK, SPARK_ADD);
    } else {
      fx._spark(l.x, 1.6, l.z, 0, 0, 0, t, 0.20, Math.min(8, rad * 0.35), 2.0, 0, 0, 1.6 + 2.0 * k, 2.6 + 2.0 * k, 3.6, 0.4, 0.7, 1.0, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
  }
}
