import { SPARK_SHAPE, SPARK_ADD, SPARK_MATTER } from './sparkField.js';
import { SHEET_KIND } from './forceSheets.js';
import { worldNowFor } from '../../worldFrame.js';
import { TAU, BODY_TYPES, PLOW_BODY_TYPES, unit, emitSheet, emitSustainedSheet } from './powerVisualShared.js';

export function emitShovePower(fx, gx, gz, R, fieldId, state, { shoveFrontDelay, SHOVE_FRONT_S, SHOVE_EASE, seed }) {
  const { x, z } = fx._toLocal(gx, gz);
  const cx = x;
  const cz = z;
  const t0 = fx.time;
  const reduced = fx.reduced.motion;
  const low = fx.budgetActive;
  const scale = (reduced ? 0.45 : 1) * (low ? 0.72 : 1);
  fx.stats.casts++;

  const player = state && state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
  let shipRot = player && Number.isFinite(player.rot) ? player.rot : unit(seed, 3) * TAU;
  const aim = state && state.input && state.input.aimWorld;
  if (!(player && Number.isFinite(player.rot)) && aim && Number.isFinite(aim.x) && Number.isFinite(aim.z)) {
    const adx = aim.x - gx; const adz = aim.z - gz;
    if (Math.hypot(adx, adz) > 1) shipRot = Math.atan2(adz, adx);
  }
  const fwdX = Math.cos(shipRot);
  const fwdZ = Math.sin(shipRot);

  // BEAT 1 — ANTICIPATION (0..120 ms): frame-0 tight prow discharge spark (birth === t0 contract)
  // plus 3 directional forward-raked pneumatic emitter jets off the prow (NEVER a circular loop!).
  fx._spark(cx, 1.2, cz, fwdX * 140, 0, fwdZ * 140, t0, 0.085, 10, 17, 4.0, 0.025,
    6.4, 4.8, 2.6, 1.8, 0.78, 0.18, SPARK_SHAPE.GLOW, SPARK_ADD);

  const nJets = reduced ? 2 : 3;
  for (let i = 0; i < nJets; i++) {
    const spread = nJets === 2 ? (i === 0 ? -0.38 : 0.38) : ((i - 1) * 0.44);
    const a = shipRot + spread + (unit(seed, 6 + i) - 0.5) * 0.14;
    const jetLen = 34 + 16 * unit(seed, 12 + i);
    emitSheet(fx, cx, 1.5, cz, t0, a, 12, 54 + 20 * unit(seed, 16 + i), 0.18,
      jetLen, jetLen * 1.45, 7.6, 2.4,
      6.4, 4.3, 1.6, SHEET_KIND.CLAMP_VANE, 1.8, 0.75, 0.16, 0.22, 0.94, unit(seed, 10 + i), 1.0, 2.5);
  }

  // BEAT 2 — RELEASE (15..980 ms): forward-biased pressure front made visible by translucent,
  // turbulent dust & grit sheets ripped off the deck plates along a ~120 deg forward fan (open rear — ZERO rings!).
  const nPlumes = reduced ? 4 : (low ? 6 : 8);
  for (let i = 0; i < nPlumes; i++) {
    const frac = nPlumes > 1 ? (i / (nPlumes - 1)) * 2 - 1 : 0; // -1..+1 across forward fan
    const fanHalf = 1.02; // ~117 deg total forward sweep; rear stays completely open
    const a = shipRot + frac * fanHalf + (unit(seed, 30 + i) - 0.5) * 0.20;
    const centerBias = 1.0 - Math.abs(frac) * 0.30;
    const stagger = (i % 3) * 0.024 + Math.abs(frac) * 0.028;
    const rStart = 18 + 24 * unit(seed, 40 + i);
    const reach = R * centerBias * (0.68 + 0.34 * unit(seed, 50 + i));
    const w0 = 26 + 14 * unit(seed, 60 + i);
    const w1 = (66 + 34 * unit(seed, 70 + i)) * (0.88 + 0.22 * centerBias);
    const len0 = 36 + 20 * unit(seed, 80 + i);
    const len1 = 88 + 46 * unit(seed, 90 + i);
    const warm = 0.56 + 0.18 * unit(seed, 100 + i);
    emitSheet(fx, cx, -0.65 + (i % 3) * 0.22, cz, t0 + 0.012 + stagger,
      a, rStart, reach, 0.76 + 0.30 * unit(seed, 105 + i),
      w0, w1, len0, len1,
      warm * 1.18, warm * 0.88, warm * 0.54, SHEET_KIND.PLUME_SHEET,
      0.26, 0.22, 0.19, 0.72, 0.72, unit(seed, 108 + i), 1.45 + 0.55 * unit(seed, 109 + i), SHOVE_EASE);
  }

  // Second wave of fine fast translucent slipstream grit riding right along the forward blast corridor.
  if (!reduced) {
    const nSlip = low ? 2 : 3;
    for (let i = 0; i < nSlip; i++) {
      const a = shipRot + ((i - (nSlip - 1) * 0.5) * 0.62) + (unit(seed, 112 + i) - 0.5) * 0.18;
      emitSheet(fx, cx, -0.45, cz, t0 + 0.08 + i * 0.025,
        a, 24, R * (0.86 + 0.12 * unit(seed, 115 + i)), 0.74,
        34, 78, 44, 108,
        0.88, 0.62, 0.34, SHEET_KIND.PLUME_SHEET,
        0.24, 0.20, 0.17, 0.64, 0.62, unit(seed, 118 + i), 1.75, 2.2);
    }
  }

  // Forward-sweeping refraction distortion lenses riding the invisible pressure wave (NEVER a ring).
  if (!reduced) {
    const steps = low ? [0.30, 0.64] : [0.26, 0.54, 0.82];
    const offsets = low ? [-0.52, 0.0, 0.52] : [-0.88, -0.34, 0.18, 0.72];
    for (let si = 0; si < steps.length; si++) {
      const frac = steps[si];
      const at = t0 + shoveFrontDelay(R * frac, R);
      for (let k = 0; k < offsets.length; k++) {
        const a = shipRot + offsets[k] + (unit(seed, 700 + si * 16 + k) - 0.5) * 0.18;
        fx.sched.push({
          at, x: cx + Math.cos(a) * R * frac, y: 1, z: cz + Math.sin(a) * R * frac,
          radius: R * (0.24 + 0.06 * si), strength: 1.2 * (1.12 - frac * 0.55), life: 0.14,
        });
      }
    }
  }

  // Fast forward-biased wind-shear streaks racing along the pressure corridor & braking hard.
  const nSparks = Math.round(46 * scale);
  for (let i = 0; i < nSparks; i++) {
    const inForwardCone = i < Math.round(nSparks * 0.82);
    const a = inForwardCone
      ? shipRot + (unit(seed, 120 + i) - 0.5) * 2.15
      : shipRot + ((i % 2 ? 1 : -1) * (1.15 + 0.55 * unit(seed, 120 + i)));
    const k = 3.3;
    const reach = R * (inForwardCone ? (0.65 + 0.38 * unit(seed, 200 + i)) : (0.38 + 0.30 * unit(seed, 200 + i)));
    const v = k * reach;
    const ca = Math.cos(a); const sa = Math.sin(a);
    const life = 0.36 + 0.24 * unit(seed, 400 + i);
    fx._spark(cx + ca * 10, 1.5, cz + sa * 10, ca * v, 0, sa * v, t0 + 0.01, life, 2.2, 0.65, k, 0.052,
      6.0, 4.4, 2.2, 2.0, 0.70, 0.15, SPARK_SHAPE.STREAK, SPARK_ADD);
  }

  // Deck grit, floor gravel chips, low dust billows & seam sparks ripped off the deck as the front arrives.
  const nDust = Math.round(108 * scale);
  for (let i = 0; i < nDust; i++) {
    const forward = i < Math.round(nDust * 0.78);
    const a = forward
      ? shipRot + (unit(seed, 600 + i) - 0.5) * 2.25
      : shipRot + ((i % 2 ? 1 : -1) * (1.15 + 0.65 * unit(seed, 600 + i)));
    const maxR = forward ? R * 0.96 : R * 0.62;
    const rho = 16 + (maxR - 16) * Math.sqrt(unit(seed, 800 + i));
    const ca = Math.cos(a); const sa = Math.sin(a);
    const v = 135 + 250 * unit(seed, 1000 + i) * (1 - (rho / R) * 0.48);
    const birth = t0 + shoveFrontDelay(rho, R);
    if (i % 7 === 0) {
      // Bright metal-seam sparks scraped off the Foundry deck grating.
      fx._spark(cx + ca * rho, 1.1, cz + sa * rho, ca * v * 1.1, 0, sa * v * 1.1, birth, 0.42 + 0.30 * unit(seed, 1200 + i),
        1.7, 0.5, 2.8, 0.036, 4.8, 2.9, 1.0, 1.1, 0.32, 0.06, SPARK_SHAPE.STREAK, SPARK_ADD);
    } else if (i % 5 === 0) {
      // Tumbling rock/slag chips kicked up off the deck plates.
      fx._spark(cx + ca * rho, 0.9, cz + sa * rho, ca * v * 0.85, 0, sa * v * 0.85, birth, 0.72 + 0.40 * unit(seed, 1300 + i),
        3.2, 2.1, 1.6, 0.005, 1.2, 0.82, 0.46, 0.36, 0.31, 0.27, SPARK_SHAPE.CHIP, 0.78);
    } else if (i % 8 === 0) {
      // Low matte Foundry dust rolls swept across the floor.
      const g = 0.44 + 0.16 * unit(seed, 1350 + i);
      fx._spark(cx + ca * rho, -0.95, cz + sa * rho, ca * v * 0.62, 0, sa * v * 0.62, birth, 0.68 + 0.38 * unit(seed, 1380 + i),
        6.5 + 3.5 * unit(seed, 1390 + i), 15.0 + 6.0 * unit(seed, 1395 + i), 2.0, 0,
        g * 1.15, g * 0.96, g * 0.78, g * 0.68, g * 0.62, g * 0.56, SPARK_SHAPE.PUFF, SPARK_MATTER * 0.72);
    } else {
      // Dense torn deck grit grains streaking across the tiles.
      const g = 0.52 + 0.20 * unit(seed, 1400 + i);
      fx._spark(cx + ca * rho, -0.75, cz + sa * rho, ca * v * 0.84, 0, sa * v * 0.84, birth, 0.68 + 0.42 * unit(seed, 1600 + i),
        2.6 + 1.5 * unit(seed, 1800 + i), 4.2, 2.0, 0.015,
        g * 1.18, g * 0.98, g * 0.78, g * 0.66, g * 0.60, g * 0.54, SPARK_SHAPE.GRAIN, SPARK_MATTER * 0.84);
    }
  }

  // Timed surface impacts on every rock & enemy hull inside R: scrape sparks, torn dust wake, pooled light.
  const struck = emitShoveBodyHits(fx, state, gx, gz, R, t0, seed, scale, shoveFrontDelay);

  // BEAT 3 — AFTERGLOW (220..1150 ms): settling airborne grit drifting down the forward shove lane.
  const nDrift = low ? 2 : 3;
  for (let i = 0; i < nDrift; i++) {
    const a = shipRot + ((i - (nDrift - 1) * 0.5) * 0.52) + (unit(seed, 1900 + i) - 0.5) * 0.20;
    const dist = R * (0.34 + 0.28 * unit(seed, 1920 + i));
    emitSheet(fx, cx, -0.85, cz, t0 + 0.22 + i * 0.03,
      a, dist, dist + R * 0.28, 0.92 + 0.25 * unit(seed, 1940 + i),
      36, 62, 52, 92,
      0.56, 0.46, 0.36, SHEET_KIND.PLUME_SHEET,
      0.28, 0.25, 0.22, 0.76, 0.44, unit(seed, 1960 + i), 0.75, 1.4);
  }

  // Brief warm pooled light bathing the forward deck & struck surfaces (existing light pool only!).
  const lightPos = struck
    ? { x: gx + (struck.ex - gx) * 0.45 + fwdX * 18, z: gz + (struck.ez - gz) * 0.45 + fwdZ * 18 }
    : { x: gx + fwdX * 28, z: gz + fwdZ * 28 };
  if (fx.host.flashLight && fx.host.flashLight(lightPos, '#ffc880', 16.5, 4.6, R * 1.65, 0.92)) fx.stats.lights++;
  if (fx.host.distortion && !reduced) {
    fx.host.distortion({ x: cx + fwdX * 26, y: 1, z: cz + fwdZ * 26, radius: R * 0.58, strength: 1.25, life: 0.26 });
  }

  if (fieldId != null) {
    fx.echoes.set(String(fieldId), { x: cx, z: cz, R, dir: shipRot, next: t0 + 0.68, seed, n: 0, born: t0, alive: false });
  }
}

function emitShoveBodyHits(fx, state, gx, gz, R, t0, seed, scale, shoveFrontDelay) {
  const list = state && state.entityList;
  if (!list || !list.length) return null;
  const playerId = state.playerId;
  const hits = fx.pendingHits;
  hits.length = 0;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e || e.alive === false || !e.pos || e.id === playerId || !BODY_TYPES.has(e.type)) continue;
    const dx = e.pos.x - gx; const dz = e.pos.z - gz;
    const d = Math.hypot(dx, dz);
    const rad = Number.isFinite(e.radius) ? e.radius : 6;
    if (d - rad > R || d < 1) continue;
    hits.push({ d, dx: dx / d, dz: dz / d, rad, ex: e.pos.x, ez: e.pos.z, id: e.id, type: e.type });
  }
  hits.sort((a, b) => a.d - b.d);
  const n = Math.min(hits.length, Math.round(16 * scale));
  for (let h = 0; h < n; h++) {
    const hit = hits[h];
    const contact = Math.max(0, hit.d - hit.rad);
    const birth = t0 + shoveFrontDelay(contact, R);
    const at = fx._toLocal(hit.ex - hit.dx * hit.rad * 0.94, hit.ez - hit.dz * hit.rad * 0.94);
    const ax = at.x; const az = at.z;
    const base = Math.atan2(hit.dz, hit.dx);
    const hs = (seed + h * 7919) >>> 0;
    if (hit.id != null) fx.trails.set(hit.id, { from: birth, until: birth + 0.85, r: 4.8, g: 3.1, b: 1.3 });

    // Dust & grit wake ripped right off the struck rock/hull downstream along the push vector (ZERO rings!).
    const bodyLocal = fx._toLocal(hit.ex, hit.ez);
    const plumeReach = hit.rad * 0.75 + 52 + 30 * unit(hs, 2);
    emitSheet(fx, bodyLocal.x, -0.45, bodyLocal.z, birth,
      base + (unit(hs, 1) - 0.5) * 0.22, hit.rad * 0.55, plumeReach, 0.80 + 0.26 * unit(hs, 3),
      Math.max(20, hit.rad * 1.4), Math.max(42, hit.rad * 3.0), Math.max(28, hit.rad * 1.8), Math.max(70, hit.rad * 3.8),
      0.66, 0.50, 0.34, SHEET_KIND.PLUME_SHEET,
      0.24, 0.21, 0.18, 0.74, 0.72, unit(hs, 4), 1.55, 2.2);

    // Crisp metal-on-hull / stone-scrape flash on the facing contour + tangential spark spray!
    fx._spark(ax, 2.0, az, 0, 0, 0, birth, 0.14, 9 + hit.rad * 0.48, 16 + hit.rad * 0.82, 0, 0,
      7.6, 5.8, 3.6, 2.4, 0.95, 0.22, SPARK_SHAPE.GLOW, SPARK_ADD);
    const nS = fx.budgetActive ? 9 : 13;
    for (let i = 0; i < nS; i++) {
      // Biased toward grazing tangential scrape sparks skidding off both flanks of the struck hull.
      const side = (i % 2 ? 1 : -1);
      const a = i < nS - 3
        ? base + side * (0.52 + 0.75 * unit(hs, i))
        : base + (unit(hs, i) - 0.5) * 1.1;
      const v = 175 + 280 * unit(hs, 50 + i);
      fx._spark(ax, 2.0, az, Math.cos(a) * v, 0, Math.sin(a) * v, birth, 0.34 + 0.26 * unit(hs, 100 + i), 1.75, 0.45, 3.6, 0.040,
        7.8, 6.0, 3.6, 2.4, 0.84, 0.18, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
    // Sheared hull slag / rock chips flung off the impact face.
    const nChips = fx.budgetActive ? 2 : 3;
    for (let i = 0; i < nChips; i++) {
      const a = base + (unit(hs, 160 + i) - 0.5) * 1.4;
      const v = 120 + 180 * unit(hs, 175 + i);
      fx._spark(ax, 1.4, az, Math.cos(a) * v, 0, Math.sin(a) * v, birth, 0.65 + 0.35 * unit(hs, 190 + i),
        2.8, 1.9, 1.5, 0.005, 2.4, 1.3, 0.55, 0.38, 0.33, 0.29, SPARK_SHAPE.CHIP, 0.72);
    }
    // Shaken dust puffs trailing off the rock.
    for (let i = 0; i < 3; i++) {
      const a = base + (unit(hs, 200 + i) - 0.5) * 1.25;
      const v = 42 + 54 * unit(hs, 210 + i);
      fx._spark(ax, -0.80, az, Math.cos(a) * v, 0, Math.sin(a) * v, birth, 0.62 + 0.32 * unit(hs, 220 + i),
        4.2 + hit.rad * 0.22, 9.5 + hit.rad * 0.42, 1.8, 0, 0.48, 0.42, 0.36, 0.28, 0.25, 0.23, SPARK_SHAPE.PUFF, SPARK_MATTER * 0.70);
    }
  }
  // Brief crisp pooled light directly on the nearest struck hull/rock so struck surfaces flash!
  if (n > 0 && fx.host.flashLight) {
    const lead = hits[0];
    if (fx.host.flashLight({ x: lead.ex, z: lead.ez }, '#ffd89a', 13.0, 8.5, Math.max(95, lead.rad * 5.5), 0.84)) {
      fx.stats.lights++;
    }
    return lead;
  }
  return null;
}

export function emitShoveEcho(fx, echo, t, SHOVE_EASE) {
  const low = fx.budgetActive;
  const dir = Number.isFinite(echo.dir) ? echo.dir : unit(echo.seed, 3099) * TAU;
  const nPlumes = low ? 2 : 3;
  for (let i = 0; i < nPlumes; i++) {
    const a = dir + ((i - (nPlumes - 1) * 0.5) * 0.72) + (unit(echo.seed, 3100 + echo.n * 17 + i) - 0.5) * 0.28;
    emitSheet(fx, echo.x, -0.6, echo.z, t,
      a, 22, echo.R * 0.78, 0.58,
      18, 42, 32, 68,
      0.56, 0.46, 0.34, SHEET_KIND.PLUME_SHEET,
      0.26, 0.23, 0.20, 0.76, 0.42, unit(echo.seed, 3150 + echo.n * 7 + i), 1.3, SHOVE_EASE);
  }
  const nSparks = low ? 10 : 16;
  for (let i = 0; i < nSparks; i++) {
    const a = dir + (unit(echo.seed, 3200 + echo.n * 31 + i) - 0.5) * 2.1;
    const rho = 14 + echo.R * 0.72 * unit(echo.seed, 3300 + echo.n * 31 + i);
    const v = 70 + 80 * unit(echo.seed, 3400 + echo.n * 31 + i);
    fx._spark(echo.x + Math.cos(a) * rho, 0.8, echo.z + Math.sin(a) * rho, Math.cos(a) * v, 0, Math.sin(a) * v,
      t + 0.46 * (1 - Math.pow(1 - rho / echo.R, 1 / SHOVE_EASE)), 0.52, 1.4, 0.45, 2.1, 0.028,
      2.4, 1.5, 0.65, 0.55, 0.25, 0.08, SPARK_SHAPE.STREAK, SPARK_ADD);
  }
}

// -----------------------------------------------------------------------------------------------
// 2. PULL — gravitational drain: dark throat, uneven wispy inward accretion streams, implosion
// -----------------------------------------------------------------------------------------------

