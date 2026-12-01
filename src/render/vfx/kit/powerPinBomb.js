import { SPARK_SHAPE, SPARK_ADD, SPARK_MATTER } from './sparkField.js';
import { SHEET_KIND } from './forceSheets.js';
import { worldNowFor } from '../../worldFrame.js';
import { TAU, BODY_TYPES, PLOW_BODY_TYPES, unit, emitSheet, emitSustainedSheet } from './powerVisualShared.js';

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

