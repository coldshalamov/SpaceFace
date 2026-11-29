// PowerVisuals — the five powers' three-beat physical force choreography (POWERS-LOOK-1).
//
// Each power speaks in three readable beats — Anticipation, Release, Afterglow — using:
//   - ForceSheetField (pooled 3D curved pressure walls, silky tapered intake streams, continuous
//     high-tension cables & crackling arcs, sharp machined clamp vanes, dark carbon scorch with
//     fine cooling magma cracks, subtle thermal vapor, deep dark gravitational throat)
//   - SparkField (fast kinetic streaks, angular metal/rock chips, surface dust, cooling embers)
//   - Existing DistortionField & fixed EventLight pool (zero added THREE lights, zero per-frame allocs)
//
// Hard law (owner 2026-11-28): ZERO rings ("Sonic rings" forbidden). Every shockwave is an open,
// broken directional crest or sculpted 3D bow wall; every glow has a visible physical source and
// throws real light onto nearby hulls and asteroid faces.
import { SPARK_SHAPE, SPARK_ADD, SPARK_MATTER } from './sparkField.js';
import { SHEET_KIND } from './forceSheets.js';
import { worldNowFor } from '../../worldFrame.js';

const TAU = Math.PI * 2;
const BODY_TYPES = new Set(['ship', 'asteroid', 'debris', 'pickup', 'payload', 'cargo', 'drone', 'wreck', 'mine']);
const PLOW_BODY_TYPES = new Set(['asteroid', 'debris', 'wreck', 'cargo', 'payload', 'mine']);

function unit(seed, i) {
  let n = (seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function fillSheet(fx, x0, y0, z0, birth, p1, p2, p3, life, w0, w1, height, bow,
  r0, g0, b0, kind, r1, g1, b1, matter, alpha, seed, speed, ease) {
  const s = fx.sheet;
  s.x0 = x0; s.y0 = y0; s.z0 = z0; s.birth = birth;
  s.p1 = p1; s.p2 = p2; s.p3 = p3; s.life = life;
  s.w0 = w0; s.w1 = w1; s.height = height; s.bow = bow;
  s.r0 = r0; s.g0 = g0; s.b0 = b0; s.kind = kind;
  s.r1 = r1; s.g1 = g1; s.b1 = b1; s.matter = matter;
  s.alpha = alpha; s.seed = seed; s.speed = speed; s.ease = ease;
  return s;
}

function emitSheet(fx, x0, y0, z0, birth, p1, p2, p3, life, w0, w1, height, bow,
  r0, g0, b0, kind, r1, g1, b1, matter, alpha, seed, speed, ease) {
  const s = fillSheet(fx, x0, y0, z0, birth, p1, p2, p3, life, w0, w1, height, bow,
    r0, g0, b0, kind, r1, g1, b1, matter, alpha, seed, speed, ease);
  fx.sheets.emit(s);
  fx.stats.sheets = (fx.stats.sheets || 0) + 1;
}

function emitSustainedSheet(fx, x0, y0, z0, p1, p2, p3, w0, w1, height, bow,
  r0, g0, b0, kind, r1, g1, b1, matter, alpha, seed, speed, ease) {
  const s = fillSheet(fx, x0, y0, z0, fx.time, p1, p2, p3, -1, w0, w1, height, bow,
    r0, g0, b0, kind, r1, g1, b1, matter, alpha, seed, speed, ease);
  fx.sheets.emitSustained(s);
  fx.stats.sheets = (fx.stats.sheets || 0) + 1;
}

// -----------------------------------------------------------------------------------------------
// 1. SHOVE — forward-biased pressure front shown through WHAT IT MOVES: distortion, deck/rock
//    dust & grit sheets ripped across the floor, hull scrape sparks, pooled light on struck hulls.
//    ZERO closed or segmented rings, ZERO circular outlines.
// -----------------------------------------------------------------------------------------------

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

export function emitPullPower(fx, gx, gz, R, fieldId, state, { seed }) {
  const { x, z } = fx._toLocal(gx, gz);
  const t0 = fx.time;
  const reduced = fx.reduced.motion;
  const low = fx.budgetActive;
  fx.stats.casts++;

  // BEAT 1 — ANTICIPATION (0..220 ms): sharp fractured pinch flash + 5 uneven lensing shears
  // accelerating inward (ease = -2.2) from true reach R toward the forming gravity sink.
  emitSheet(fx, x, 1.6, z, t0, unit(seed, 1) * TAU, 10, 22, 0.14,
    1.1, 2.6, 0, 0, 3.6, 2.8, 7.2, SHEET_KIND.LENS_THROAT, 1.4, 0.9, 3.6, 0.0, 0.88, unit(seed, 2), 1.0, 2.4);

  const nShears = 5; // odd asymmetric count — never a 4-arm pinwheel!
  for (let i = 0; i < nShears; i++) {
    const a = (i / nShears) * TAU + (unit(seed, 20 + i) - 0.5) * 0.42;
    const startR = R * (0.76 + 0.22 * unit(seed, 30 + i));
    emitSheet(fx, x, 1.5, z, t0 + (i % 3) * 0.016,
      a, startR, 14, 0.24,
      R * 0.22, 12, 2.8, 1.8,
      2.0, 1.6, 5.8, SHEET_KIND.CLAMP_VANE, 4.4, 3.4, 8.2, 0.14, 0.88, unit(seed, 40 + i), 1.0, -2.2);
  }

  // BEAT 2 — RELEASE: deep dark gravitational cavity + uneven wispy inward accretion streams (ZERO rings!).
  emitPullStreams(fx, x, z, R, seed, 0, t0 + 0.03, 0.76, low, reduced);

  // Spiral rim motes falling inward along streamlines (satisfies kit contract inward >= 60).
  const nMotes = reduced ? 64 : (low ? 82 : 136);
  fx._pullMotes(x, z, R, seed, 0, nMotes, t0);

  // Real pooled deep indigo-violet light landing on nearby hulls and rocks.
  if (fx.host.flashLight && fx.host.flashLight({ x: gx, z: gz }, '#9a7cff', 13.5, 3.6, R * 1.55, 0.92)) fx.stats.lights++;
  if (fx.host.distortion && !reduced) fx.host.distortion({ x, y: 1, z, radius: R * 0.42, strength: 1.05, life: 0.44 });

  if (fieldId != null) {
    fx.wells.set(String(fieldId), {
      x, z, gx, gz, R, seed, n: 0,
      nextRing: t0 + 0.34, nextCore: t0 + 0.14, nextBody: t0 + 0.14, nextStream: t0 + 0.42,
      born: t0, alive: false,
    });
  }
}

export function emitPullStreams(fx, x, z, R, seed, waveIdx, t0, life, low, reduced) {
  // Deep dark light-swallowing cavity throat carved by subtle spiral lensing wisps (never a bright white sticker).
  emitSheet(fx, x, 1.15, z, t0, unit(seed, 500 + waveIdx) * TAU, Math.min(36, R * 0.22), Math.min(30, R * 0.18), life * 0.90,
    1.0, 2.0, 0, 0,
    2.4, 1.7, 5.8, SHEET_KIND.LENS_THROAT, 1.0, 0.6, 2.8, 0.98, 0.96, unit(seed, 510 + waveIdx), 0.15, 2.0);

  // 5..7 uneven, staggered organic accretion filaments with varied reach & curvature (NEVER a symmetric 4-arm pinwheel!).
  const nStreams = reduced ? 5 : (low ? 5 : 7);
  const swirlSign = (seed & 1) ? 1 : -1;
  for (let i = 0; i < nStreams; i++) {
    const a = (i / nStreams) * TAU + waveIdx * 0.73 + (unit(seed, 600 + waveIdx * 19 + i) - 0.5) * 0.52;
    const outerR = R * (0.62 + 0.36 * unit(seed, 700 + waveIdx * 19 + i));
    const sx = x + Math.cos(a) * outerR;
    const sz = z + Math.sin(a) * outerR;
    const ex = x + Math.cos(a + swirlSign * (0.72 + 0.35 * unit(seed, 740 + i))) * 9;
    const ez = z + Math.sin(a + swirlSign * (0.72 + 0.35 * unit(seed, 740 + i))) * 9;
    const bow = swirlSign * outerR * (0.20 + 0.18 * unit(seed, 800 + waveIdx * 19 + i));
    const wStart = Math.min(13, Math.max(6.5, R * 0.058));
    const wEnd = 2.4;
    emitSheet(fx, sx, 0.5, sz, t0 + (i % 4) * 0.045,
      ex, 1.35, ez, life * (0.82 + 0.30 * unit(seed, 900 + i)),
      wStart, wEnd, 4.2, bow,
      1.0, 0.95, 3.8, SHEET_KIND.FLANK_CURTAIN, 2.8, 2.1, 6.2, 0.42, 0.76, unit(seed, 950 + waveIdx * 13 + i), 2.8, 1.6);
  }
}

export function emitPullReleaseAfterglow(fx, w, t) {
  // BEAT 3 — AFTERGLOW / IMPLOSION SNAP: crisp violet-white pinch + 3..5 uneven relief crests + wisps + sparks.
  emitSheet(fx, w.x, 1.8, w.z, t, unit(w.seed, 991) * TAU, 26, 8, 0.16,
    1.0, 3.6, 0, 0, 5.2, 4.2, 8.8, SHEET_KIND.LENS_THROAT, 1.6, 1.0, 4.2, 0, 0.94, unit(w.seed, 992), 1.0, 2.4);
  fx._spark(w.x, 2.2, w.z, 0, 0, 0, t, 0.13, 22, 8, 0, 0, 6.0, 5.0, 9.5, 2.0, 1.4, 4.4, SPARK_SHAPE.GLOW, SPARK_ADD);
  const nCrests = fx.budgetActive ? 3 : 5;
  for (let i = 0; i < nCrests; i++) {
    const a = (i / nCrests) * TAU + unit(w.seed, 1010 + i) * 0.55;
    emitSheet(fx, w.x, 0.6, w.z, t, a, 12, w.R * 0.44, 0.34,
      12, 18, 4.2, 0.34, 3.2, 2.4, 7.2, SHEET_KIND.BOW_WALL, 0.9, 0.5, 2.6, 0.32, 0.80, unit(w.seed, 1020 + i), 1.7, 2.2);
  }
  const nStreaks = fx.budgetActive ? 12 : 18;
  for (let i = 0; i < nStreaks; i++) {
    const a = (i / nStreaks) * TAU + unit(w.seed, 70 + i) * 0.35;
    const v = 95 + 150 * unit(w.seed, 90 + i);
    fx._spark(w.x, 1.7, w.z, Math.cos(a) * v, 0, Math.sin(a) * v, t, 0.32 + 0.2 * unit(w.seed, 110 + i), 1.6, 0.4, 3.8, 0.045,
      3.4, 2.6, 6.8, 0.8, 0.6, 2.2, SPARK_SHAPE.STREAK, SPARK_ADD);
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + unit(w.seed, 1050 + i);
    emitSheet(fx, w.x, -0.8, w.z, t + 0.05, a, 24, 14, 0.95,
      26, 44, 22, 1.4, 1.4, 1.0, 3.6, SHEET_KIND.HEAT_SHIMMER, 0.35, 0.25, 1.0, 0.48, 0.50, unit(w.seed, 1060 + i), 0.5, 1.0);
  }
  if (fx.host.distortion && !fx.reduced.motion) fx.host.distortion({ x: w.x, y: 1, z: w.z, radius: w.R * 0.32, strength: 0.9, life: 0.16 });
}

// -----------------------------------------------------------------------------------------------
// 3. PIN — high-contrast armored harpoon lance, bold 3-jaw mooring clamp + hull vise calipers,
//    and thick dark-jacketed braided tension cables readable at 1920x1080 play size (NO bloom blobs).
// -----------------------------------------------------------------------------------------------

export function emitPinStakeCast(fx, p, state) {
  if (!p || !p.from || !p.to) return;
  const a = fx._toLocal(p.from.x, p.from.z); const ax = a.x; const az = a.z;
  const b = fx._toLocal(p.to.x, p.to.z); const bx = b.x; const bz = b.z;
  const t0 = fx.time;
  const now = state && Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0;
  // Real sim publishes startAt = now + flightS and endAt = startAt + holdS;
  // unit tests may pass startAt = now and endAt = now + flightS. Handle both honestly!
  const startAt = Number(p.startAt);
  const endAt = Number(p.endAt);
  const rawFlight = (Number.isFinite(startAt) && startAt > now + 1e-4)
    ? (startAt - now)
    : (Number.isFinite(endAt) && Number.isFinite(startAt) ? (endAt - startAt) : 0.14);
  const dur = Math.max(0.05, Math.min(0.45, rawFlight));
  const dist = Math.hypot(bx - ax, bz - az);
  const heading = Math.atan2(bz - az, bx - ax);

  // BEAT 1 — ANTICIPATION: crisp dark-backed bow launch rail + sleek armored harpoon lance racing
  // along a thick dark-jacketed guide-wire from ship prow to target over exact `dur` seconds!
  emitSheet(fx, ax, 2.2, az, t0, heading, 4, 22, 0.16,
    26, 14, 6.2, 2.4, 0.85, 2.1, 2.6, SHEET_KIND.CLAMP_VANE, 0.4, 1.2, 1.6, 0.90, 0.98, 0.17, 1.0, 2.4);

  // High-contrast dark-jacketed launch slipstream wire connecting prow straight to target!
  if (dist > 6) {
    emitSheet(fx, ax, 2.1, az, t0, bx, 2.1, bz, dur + 0.20,
      8.0, 5.6, fx.reduced.motion ? 0 : 0.85, 0,
      0.95, 2.65, 3.25, SHEET_KIND.TENSION_CABLE, 0.45, 1.4, 1.9, 0.94, 0.99, 0.23, 3.0, 0.6);
  }

  // Sleek machined armored harpoon lance (dark gunmetal chisel blade + razor electric-cyan spine — NO bloom blob!).
  const lanceLen0 = Math.min(76, Math.max(46, dist * 0.36));
  const lanceLen1 = Math.min(58, Math.max(38, dist * 0.28));
  emitSheet(fx, ax, 2.4, az, t0, heading, 12, Math.max(14, dist), dur,
    lanceLen0, lanceLen1, 9.6, 3.2,
    1.15, 2.85, 3.45, SHEET_KIND.CLAMP_VANE, 0.95, 2.65, 3.25, 0.95, 0.99, 0.43, 1.0, 1.0);
  // Twin tight swept harpoon barbs flanking the spearhead for an unmistakable mechanical silhouette.
  for (let side = -1; side <= 1; side += 2) {
    const barbAng = heading + side * 0.34;
    const offX = -Math.sin(heading) * side * 4.2;
    const offZ = Math.cos(heading) * side * 4.2;
    emitSheet(fx, ax + offX, 2.3, az + offZ, t0, barbAng, 6, Math.max(10, dist * 0.92), dur,
      22, 18, 5.0, 2.4,
      0.95, 2.55, 3.15, SHEET_KIND.CLAMP_VANE, 0.75, 2.25, 2.85, 0.94, 0.98, side > 0 ? 0.57 : 0.71, 1.0, 1.0);
  }

  fx._spark(ax, 2.3, az, 0, 0, 0, t0, 0.10, 9, 13, 0, 0, 2.2, 5.2, 6.4, 0.8, 2.0, 2.8, SPARK_SHAPE.GLOW, SPARK_ADD);
  const steps = 16;
  const dx = (bx - ax) / steps; const dz = (bz - az) / steps;
  const vx = (bx - ax) / dur; const vz = (bz - az) / dur;
  for (let i = 0; i <= steps; i++) {
    fx._spark(ax + dx * i, 2.1, az + dz * i, vx * 0.02, 0, vz * 0.02, t0 + (dur * i) / steps, 0.18, 2.8, 0.8, 0, 0.55,
      2.6, 5.8, 7.0, 0.8, 2.0, 2.8, SPARK_SHAPE.STREAK, SPARK_ADD);
  }
  if (fx.host.flashLight && fx.host.flashLight(p.from, '#7fe8ff', 10.0, 7.5, 175, 0.86)) fx.stats.lights++;
  fx.stats.casts++;
}

export function emitPinStaked(fx, p, state, seed) {
  if (!p || !p.pos) return;
  const s = fx._toLocal(p.pos.x, p.pos.z); const sx = s.x; const sz = s.z;
  const t0 = fx.time;

  // Record worker-safe active stake ledger so sustainPinStakes renders the clamp & taut cables
  // even when state.massSeedStakes is not mirrored from the simulation worker!
  if (p.targetId != null) {
    if (!fx.activeStakes) fx.activeStakes = new Map();
    if (fx.activeStakes.size > 8) fx.activeStakes.clear();
    fx.activeStakes.set(p.targetId, { targetId: p.targetId, pos: { x: p.pos.x, z: p.pos.z }, born: t0 });
  }

  // BEAT 2 — RELEASE: sharp impact flash + 3 compact armored lock-claws slamming violently inward
  // onto the mooring point (ZERO rings/BOW_WALL arcs, ZERO bloom blobs!), welding sparks, cyan light!
  emitSheet(fx, sx, 2.3, sz, t0, unit(seed, 1) * TAU, 8, 20, 0.14,
    1.15, 1.8, 0, 0, 3.6, 6.8, 8.2, SHEET_KIND.LENS_THROAT, 1.2, 3.2, 4.4, 0, 0.94, unit(seed, 2), 1.0, 2.4);
  const clampBase = 0.35;
  for (let i = 0; i < 3; i++) {
    const a = (i * TAU) / 3 + clampBase;
    emitSheet(fx, sx, 2.4, sz, t0, a, 38, 13, 0.24,
      20, 14, 5.4, 2.6,
      0.95, 2.2, 2.7, SHEET_KIND.CLAMP_VANE, 0.65, 1.85, 2.35, 0.94, 0.99, unit(seed, 10 + i), 1.0, 2.6);
  }

  fx._spark(sx, 2.4, sz, 0, 0, 0, t0, 0.10, 10, 15, 0, 0, 3.8, 6.8, 8.2, 1.2, 2.8, 3.8, SPARK_SHAPE.GLOW, SPARK_ADD);
  const nStakeSparks = fx.budgetActive ? 12 : 16;
  for (let i = 0; i < nStakeSparks; i++) {
    const a = unit(seed, i) * TAU;
    const v = 115 + 230 * unit(seed, 20 + i);
    fx._spark(sx, 2.1, sz, Math.cos(a) * v, 0, Math.sin(a) * v, t0, 0.30, 1.9, 0.5, 4.2, 0.042,
      4.2, 7.6, 9.0, 0.9, 2.4, 3.4, SPARK_SHAPE.STREAK, SPARK_ADD);
  }
  const ent = state && state.entities && state.entities.get ? state.entities.get(p.targetId) : null;
  if (ent && ent.pos) {
    const e = fx._toLocal(ent.pos.x, ent.pos.z);
    const nBodySparks = fx.budgetActive ? 12 : 18;
    for (let i = 0; i < nBodySparks; i++) {
      const a = unit(seed, 40 + i) * TAU;
      const v = 135 + 250 * unit(seed, 60 + i);
      fx._spark(e.x, 2.1, e.z, Math.cos(a) * v, 0, Math.sin(a) * v, t0, 0.32, 1.9, 0.5, 4.2, 0.044,
        4.6, 8.0, 9.4, 0.9, 2.4, 3.4, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
  }
  if (fx.host.flashLight && fx.host.flashLight(p.pos, '#7fe8ff', 15.5, 4.8, 225, 0.92)) fx.stats.lights++;
  if (fx.host.distortion && !fx.reduced.motion) fx.host.distortion({ x: sx, y: 1, z: sz, radius: 44, strength: 1.0, life: 0.18 });
}

function drawOnePinStake(fx, state, st, idx, t, frame) {
  if (!st || !st.pos || st.started === false) return false;
  const ent = state && state.entities && state.entities.get ? state.entities.get(st.targetId) : null;
  if (!ent || !ent.pos || ent.alive === false) return false;
  const a = fx._toLocal(ent.pos.x, ent.pos.z); const ax = a.x; const az = a.z;
  const b = fx._toLocal(st.pos.x, st.pos.z); const bx = b.x; const bz = b.z;
  const len = Math.hypot(bx - ax, bz - az);
  const rad = Number.isFinite(ent.radius) ? ent.radius : 8;
  const strain = Math.min(1.25, len / 38);

  // Crisp, controlled non-blooming cyan -> vivid hazard amber-orange under strain (contrast, NOT bloom blobs!).
  const cr = 0.95 + 2.15 * Math.min(1, strain * 1.15);
  const cg = 2.75 - 0.95 * Math.max(0, strain - 0.45);
  const cb = 3.35 - 2.85 * Math.min(1, strain * 1.1);

  // 1) COMPACT MACHINED 3-PRONG STEEL MOORING ANCHOR BOLLARD at (bx, bz) — dark gunmetal steel
  //    spikes with crisp cyan status rails (never oversized blooming flower petals!).
  const tripodR = 13.0;
  const jawLen = 17.0;
  const jawW = 5.6;
  const baseAng = 0.35;
  for (let k = 0; k < 3; k++) {
    const ang = (k * TAU) / 3 + baseAng;
    emitSustainedSheet(fx, bx, 2.3, bz, ang, tripodR, tripodR,
      jawLen, jawLen, jawW, 2.6,
      0.95, 2.70, 3.30, SHEET_KIND.CLAMP_VANE, 0.95, 2.70, 3.30, 0.95, 0.99, idx * 0.19 + k * 0.31, 1.0, 1.0);
  }
  // Compact steel bollard center hub.
  emitSustainedSheet(fx, bx, 2.4, bz, baseAng + 0.52, 0, 0,
    12.0, 12.0, 5.4, 2.4,
    1.15, 2.85, 3.45, SHEET_KIND.CLAMP_VANE, 1.15, 2.85, 3.45, 0.95, 0.99, idx * 0.37, 1.0, 1.0);

  // 2) TAUT ARMORED GUY-STRAPS when the pinned body sits close to the anchor (len < 34),
  //    giving a clean mechanical 2-side tie-down without cluttering the main tension hawser!
  const showGuys = (!fx.budgetActive || idx === 0) && len < 34;
  if (showGuys) {
    const guyFade = len < 18 ? 1.0 : Math.max(0.28, 1.0 - (len - 18) / 18);
    const axis = len > 1 ? Math.atan2(az - bz, ax - bx) : 0.35;
    const anchorSpan = Math.max(28, rad + 22);
    for (let side = -1; side <= 1; side += 2) {
      const ang = axis + side * 1.18;
      const gx = bx + Math.cos(ang) * anchorSpan;
      const gz = bz + Math.sin(ang) * anchorSpan;
      // Compact outer floor stake spike at each guy-strap anchor.
      emitSustainedSheet(fx, gx, 2.25, gz, ang + Math.PI, 0, 0,
        14.0, 14.0, 5.2, 2.2,
        0.95, 2.65, 3.25, SHEET_KIND.CLAMP_VANE, 0.95, 2.65, 3.25, 0.95, 0.98 * guyFade, idx * 0.21 + side * 0.3, 1.0, 1.0);
      const gdx = ax - gx; const gdz = az - gz;
      const glen = Math.hypot(gdx, gdz);
      if (glen > 4) {
        const gux = gdx / glen; const guz = gdz / glen;
        const tx = ax - gux * Math.min(rad * 0.78, glen * 0.35);
        const tz = az - guz * Math.min(rad * 0.78, glen * 0.35);
        emitSustainedSheet(fx, gx, 2.2, gz, tx, 2.2, tz,
          7.4, 6.4, fx.reduced.motion ? 0 : 0.50, 0,
          cr, cg, cb, SHEET_KIND.TENSION_CABLE, cr, cg, cb, 0.95, 0.98 * guyFade, idx * 0.29 + side * 0.23, 2.2, strain);
      }
    }
  }

  // 3) THE HERO: THICK DARK-JACKETED BRAIDED TENSION CABLE + COMPACT HULL VISE CALIPERS!
  if (len > 0.5) {
    const ux = (bx - ax) / len; const uz = (bz - az) / len;
    const pullAng = Math.atan2(uz, ux);
    const offset = Math.min(rad * 0.68, len * 0.26);
    const hx = ax + ux * offset;
    const hz = az + uz * offset;

    if (len > 3.5) {
      // Unmistakable thick dark-jacketed braided tension hawser (~18..24 px wide, ZERO bloom smear!).
      emitSustainedSheet(fx, hx, 2.38, hz, bx, 2.38, bz,
        8.8 + strain * 2.8, 7.8 + strain * 2.4, fx.reduced.motion ? 0 : (0.95 + strain * 2.4), 0,
        cr, cg, cb, SHEET_KIND.TENSION_CABLE, cr, cg, cb, 0.95, 0.99, idx * 0.27, 2.4 + strain * 2.6, strain);
    }

    // Two sleek mechanical vise-clamp brackets biting the pinned hull's shoulders (NO petals, NO ring!).
    const jawDist = rad + 6.0;
    const caliperLen = Math.max(16, rad * 1.55);
    const caliperW = 5.4;
    for (let side = -1; side <= 1; side += 2) {
      const ca = pullAng + side * 0.82;
      const cx = ax + Math.cos(ca) * jawDist;
      const cz = az + Math.sin(ca) * jawDist;
      emitSustainedSheet(fx, cx, 2.35, cz, pullAng + side * (Math.PI * 0.5 - 0.35), 0, 0,
        caliperLen, caliperLen, caliperW, 2.4,
        cr, cg, cb, SHEET_KIND.CLAMP_VANE, cr, cg, cb, 0.94, 0.98, idx * 0.41 + side * 0.17, 1.0, 1.0);
    }

    // Keep spark-count contract (>= 6 per frame) + crisp subtle cable sparks.
    const nNodes = Math.max(6, Math.min(12, Math.round(len / 12)));
    for (let k = 0; k < nNodes; k++) {
      const f = k / nNodes;
      fx._spark(hx + (bx - hx) * f, 2.1, hz + (bz - hz) * f, ux * 20, 0, uz * 20, t, 0.06, 1.2 + strain * 0.4, 0.5, 2.0, 0.036,
        cr * 1.3, cg * 1.3, cb * 1.3, 0.6, 1.6, 2.2, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
    // Victim's thrusters fighting the stake: hot orange-amber counter-sparks tearing off!
    if (!fx.reduced.motion && (frame % 2 === 0) && strain > 0.06) {
      const fightA = Math.atan2(-uz, -ux) + (unit(frame * 73 + st.targetId, 1) - 0.5) * 1.0;
      const spd = 95 + 145 * strain;
      fx._spark(ax - ux * rad * 0.92, 1.9, az - uz * rad * 0.92, Math.cos(fightA) * spd, 0, Math.sin(fightA) * spd,
        t, 0.28, 2.2, 0.6, 3.4, 0.044, 6.2, 3.6, 1.2, 1.8, 0.55, 0.1, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
  }
  fx._spark(bx, 2.45, bz, 0, 0, 0, t, 0.055, 4.2, 4.2, 0, 0, 1.2, 3.6, 4.6, 1.2, 3.6, 4.6, SPARK_SHAPE.GLOW, SPARK_ADD);
  return true;
}

export function sustainPinStakes(fx, state) {
  const t = fx.time;
  const frame = (fx._frame = (fx._frame || 0) + 1);
  const seen = fx._seen || (fx._seen = new Set());
  seen.clear();
  let drawn = 0;
  const list = state && state.massSeedStakes && state.massSeedStakes.list;
  if (Array.isArray(list) && list.length) {
    for (let i = 0; i < list.length && drawn < 6; i++) {
      const st = list[i];
      if (!st || st.targetId == null) continue;
      if (drawOnePinStake(fx, state, st, drawn, t, frame)) {
        seen.add(st.targetId);
        drawn++;
      }
    }
  }
  if (fx.activeStakes && fx.activeStakes.size) {
    for (const [id, st] of fx.activeStakes) {
      if (seen.has(id)) continue;
      if (t - st.born > 14 || !drawOnePinStake(fx, state, st, drawn, t, frame)) {
        fx.activeStakes.delete(id);
        continue;
      }
      drawn++;
      if (drawn >= 6) break;
    }
  }
}

export function emitPinStakeReleased(fx, p, state, seed) {
  if (!p) return;
  if (p.targetId != null && fx.activeStakes) fx.activeStakes.delete(p.targetId);
  const t0 = fx.time;
  const ends = [];
  if (p.pos) ends.push({ ...fx._toLocal(p.pos.x, p.pos.z) });
  const ent = state && state.entities && state.entities.get ? state.entities.get(p.targetId) : null;
  if (ent && ent.pos) ends.push({ ...fx._toLocal(ent.pos.x, ent.pos.z) });
  if (ends.length === 2) {
    const a = ends[0]; const b = ends[1];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const ux = (b.x - a.x) / len; const uz = (b.z - a.z) / len;
    const heading = Math.atan2(uz, ux);
    emitSheet(fx, a.x, 2.2, a.z, t0, b.x, 2.2, b.z, 0.18,
      9.0, 2.2, 5.2, 0, 5.2, 8.8, 10.4, SHEET_KIND.TENSION_CABLE, 1.0, 3.0, 4.5, 0.85, 0.96, unit(seed, 1), 4.0, 1.0);
    emitSheet(fx, (a.x + b.x) * 0.5, -0.6, (a.z + b.z) * 0.5, t0 + 0.04,
      heading, 8, 10, 0.80, Math.min(72, len * 0.65), Math.min(88, len * 0.8), 14, 1.0,
      1.2, 3.6, 4.8, SHEET_KIND.HEAT_SHIMMER, 0.25, 0.7, 1.0, 0.42, 0.42, unit(seed, 2), 0.6, 1.0);
    for (let i = 0; i < 12; i++) {
      const f = i / 12;
      fx._spark(a.x + (b.x - a.x) * f, 2.1, a.z + (b.z - a.z) * f, ux * 220, 0, uz * 220, t0 + f * 0.045, 0.18, 1.8, 0.5, 5.5, 0.06, 7.5, 9.4, 10.6, 2, 3.2, 4.5, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
  }
  for (let k = 0; k < ends.length; k++) {
    const { x, z } = ends[k];
    for (let i = 0; i < 12; i++) {
      const a = unit(seed, k * 50 + i) * TAU;
      const v = 100 + 210 * unit(seed, k * 50 + 20 + i);
      fx._spark(x, 2.0, z, Math.cos(a) * v, 0, Math.sin(a) * v, t0, 0.25, 1.8, 0.45, 4.0, 0.04, 4.5, 8.5, 10.5, 0.8, 2.2, 3.4, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
  }
}

export function emitPinAnchorFired(fx, p, seed) {
  if (!p || !p.spawnPos) return;
  const { x, z } = fx._toLocal(p.spawnPos.x, p.spawnPos.z);
  const t0 = fx.time;
  let dx = 1; let dz = 0;
  let dist = 90;
  let lx = x + 90; let lz = z;
  if (p.lockPos) {
    const l = fx._toLocal(p.lockPos.x, p.lockPos.z);
    lx = l.x; lz = l.z;
    dx = lx - x; dz = lz - z;
    dist = Math.hypot(dx, dz) || 1; dx /= dist; dz /= dist;
  }
  const heading = Math.atan2(dz, dx);
  const dur = Math.max(0.08, Math.min(0.45, (Number(p.lockAt) - Number(p.deployedAt || 0)) || (dist / 950)));
  // High-contrast dark-jacketed launch wire + sleek armored harpoon lance for space-post Pin too!
  emitSheet(fx, x, 2.1, z, t0, lx, 2.1, lz, dur + 0.16,
    7.0, 4.8, fx.reduced.motion ? 0 : 0.85, 0,
    0.75, 2.0, 2.5, SHEET_KIND.TENSION_CABLE, 0.35, 1.1, 1.5, 0.92, 0.96, unit(seed, 3), 3.0, 0.5);
  emitSheet(fx, x, 2.4, z, t0, heading, 8, Math.max(16, dist), dur,
    Math.min(68, Math.max(42, dist * 0.32)), Math.min(52, Math.max(32, dist * 0.24)), 8.4, 2.8,
    0.95, 2.25, 2.75, SHEET_KIND.CLAMP_VANE, 0.80, 2.05, 2.55, 0.94, 0.99, unit(seed, 1), 1.0, 1.0);
  fx._spark(x, 2.2, z, 0, 0, 0, t0, 0.1, 11, 16, 0, 0, 2.8, 6.2, 7.6, 1.0, 2.4, 3.2, SPARK_SHAPE.GLOW, SPARK_ADD);
  for (let i = 0; i < 12; i++) {
    const a = heading + (unit(seed, i) - 0.5) * 0.65;
    const v = 170 + 260 * unit(seed, 20 + i);
    fx._spark(x, 2.0, z, Math.cos(a) * v, 0, Math.sin(a) * v, t0, 0.22 + 0.14 * unit(seed, 40 + i), 1.5, 0.45, 4.8, 0.034, 3.2, 7.0, 8.8, 0.8, 2.2, 3.2, SPARK_SHAPE.STREAK, SPARK_ADD);
  }
  if (fx.host.flashLight && fx.host.flashLight(p.spawnPos, '#7fe8ff', 9.0, 8.0, 165, 0.82)) fx.stats.lights++;
  fx.pin = { seedId: p.seedId, phase: 'travel', x, z, prevX: x, prevZ: z, seed, n: 0, next: t0 + 0.9, born: t0 };
  fx.stats.casts++;
}

export function emitPinAnchorLanding(fx, p, locked, seed) {
  if (!p || !p.pos) return;
  const { x, z } = fx._toLocal(p.pos.x, p.pos.z);
  const t0 = fx.time;
  if (!locked) {
    emitSheet(fx, x, 2.2, z, t0, unit(seed, 1) * TAU, 8, 20, 0.14,
      1.1, 1.8, 0, 0, 4.2, 7.2, 8.8, SHEET_KIND.LENS_THROAT, 1.4, 3.6, 4.8, 0, 0.94, unit(seed, 2), 1.0, 2.4);
    fx._spark(x, 2.5, z, 0, 0, 0, t0, 0.1, 14, 11, 0, 0, 6.5, 9.2, 10.5, 2, 4.5, 6, SPARK_SHAPE.GLOW, SPARK_ADD);
    for (let i = 0; i < 24; i++) {
      const a = unit(seed, i) * TAU;
      const v = 120 + 290 * unit(seed, 30 + i);
      fx._spark(x, 2.0, z, Math.cos(a) * v, 0, Math.sin(a) * v, t0, 0.26 + 0.26 * unit(seed, 60 + i), 1.6, 0.45, 4.4, 0.036, 4.5, 7.8, 9.2, 1, 2.5, 3.6, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
    if (fx.host.flashLight && fx.host.flashLight(p.pos, '#7fe8ff', 13.5, 5.0, 205, 0.90)) fx.stats.lights++;
    if (fx.host.distortion && !fx.reduced.motion) fx.host.distortion({ x, y: 1, z, radius: 38, strength: 0.9, life: 0.16 });
  } else {
    for (let i = 0; i < 3; i++) {
      const a = (i * TAU) / 3 + 0.35;
      emitSheet(fx, x, 2.3, z, t0, a, 34, 12, 0.22,
        18, 14, 5.2, 2.6, 0.95, 2.2, 2.7, SHEET_KIND.CLAMP_VANE, 0.70, 1.9, 2.4, 0.94, 0.98, unit(seed, 110 + i), 1.0, 2.6);
      const r0 = 22;
      const q = fx.p;
      Object.assign(q, {
        x: x + Math.cos(a) * r0, y: 2, z: z + Math.sin(a) * r0, vx: 0, vy: 0, vz: 0, birth: t0, life: 0.16,
        size0: 2.2, size1: 1.2, drag: 0, stretch: 0.06,
        r0: 4, g0: 7.4, b0: 8.8, r1: 1.6, g1: 3.6, b1: 4.6, shape: SPARK_SHAPE.STREAK, blend: SPARK_ADD,
        cx: x, cz: z, accel: (2 * (r0 - 3)) / (0.16 * 0.16), swirl: 0,
      });
      fx.sparks.emit(q);
      fx.stats.particles++;
    }
  }
  if (fx.pin) { fx.pin.phase = locked ? 'held' : 'locking'; fx.pin.x = x; fx.pin.z = z; }
}

export function sustainPinAnchor(fx, pin) {
  if (!pin || pin.phase !== 'held') return;
  for (let k = 0; k < 3; k++) {
    const ang = (k * TAU) / 3 + 0.35;
    emitSustainedSheet(fx, pin.x, 2.3, pin.z, ang, 11.5, 11.5,
      14.5, 14.5, 4.8, 2.4,
      0.75, 2.05, 2.55, SHEET_KIND.CLAMP_VANE, 0.75, 2.05, 2.55, 0.94, 0.98, k * 0.33, 1.0, 1.0);
  }
  emitSustainedSheet(fx, pin.x, 2.4, pin.z, 0.87, 0, 0,
    10.5, 10.5, 4.6, 2.2,
    0.95, 2.2, 2.7, SHEET_KIND.CLAMP_VANE, 0.95, 2.2, 2.7, 0.94, 0.98, 0.51, 1.0, 1.0);
}

// -----------------------------------------------------------------------------------------------
// 4. BOMB — armed blinking warning beacon + REAL detonation: white-hot core, short volumetric
//    boiling fireball lighting nearby hulls & deck, shrapnel streaks & tumbling debris, dark
//    rolling smoke, charred magma-veined deck scorch, distortion. ZERO rings or circles.
// -----------------------------------------------------------------------------------------------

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
