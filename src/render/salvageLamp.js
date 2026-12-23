// Salvage work-lamp (inf-salvage-lamp) — the pure decision layer.
//
// The player story: a furball leaves a string of hulks, and the ones still paying wear a slow
// amber work-lamp — the salvage crews' "worth a stop" convention. When the pool is stripped
// bare, the lamp goes dark and the hulk joins the scenery. Today nothing in the picture reads
// `data.salvagePool`: a fresh kill worth thousands and a worked-out husk are identical wrecks,
// so the player beams each one to find out.
//
// Truth read: `entity.data.salvagePool` (commodityId -> qty) — the same live truth
// aftermathWrecks and the mining beam consume; no sim state is created or written. Presentation
// is deterministic off simTime and a per-wreck id hash; reduced motion stretches the breath and
// never darkens the lamp below its floor (the beacon-lamp floor law: a dark beacon reads as a
// dead one). Same buffer contract as dockApproachBeacons.js: typed arrays grown by the caller,
// fixed Uint16 indices, draw count moves; the adapter binds one additive mesh.
//
// Lamp language: the hulk is still hot where it tore. A few ragged tears glow along its broken edge (the
// dock-sodium family tint), breathing at a work-light rhythm, and sparks crawl off them. Every glint is a thin
// kite, hot across its waist and black at both points, so none of it can read as a flat card.

/** Readability cull: past this range the lamp is a sub-pixel glint; skip the wreck. */
export const SALVAGE_LAMP_MAX_RANGE_WU = 1200;
/** One mesh, one draw call; six paying wrecks fit a furball's aftermath with margin. */
export const SALVAGE_LAMP_CAP = 6;
/** Glowing tears along the hull's edge, then the sparks that leave them. One quad each. */
export const SALVAGE_LAMP_TEARS = 6;
export const SALVAGE_LAMP_SPARKS = 7;
export const SALVAGE_LAMP_QUADS_PER_WRECK = SALVAGE_LAMP_TEARS + SALVAGE_LAMP_SPARKS;

export const SALVAGE_LAMP_PERIOD_S = 2.4;
export const SALVAGE_LAMP_ARM_WARN_S = 8; // salvageActions COOKER_WARN_S
export const SALVAGE_LAMP_FAST_PERIOD_S = 0.4;
export const SALVAGE_LAMP_REDUCED_PERIOD_MUL = 3;
const TRIGGERED_URGENCY = 0.75;
const PERIOD_SLOPE = (SALVAGE_LAMP_PERIOD_S - SALVAGE_LAMP_FAST_PERIOD_S) / SALVAGE_LAMP_ARM_WARN_S;
/** The floor keeps a paying wreck's lamp alive at the trough — dark means worked out. */
export const SALVAGE_LAMP_FLOOR = 0.26;
export const SALVAGE_LAMP_BREATH = 0.5;
/** Dock-lamp sodium: the same family that lights quays and apron pylons. */
export const SALVAGE_LAMP_COLOR_HEX = 0xffb66b;
export const SALVAGE_LAMP_Y = 0.45;
/** The reach of the glow as a fraction of the wreck radius: the torn edge, not a halo. */
export const SALVAGE_LAMP_RADIUS_FRAC = 0.95;
/** One spark's life. Reduced motion holds each spark where it left the plate. */
export const SALVAGE_LAMP_SPARK_S = 0.9;

/**
 * Does this wreck still pay? Same live predicate aftermathWrecks uses — any pool entry > 0.
 * Non-arrays/missing pools (set dressing, env husks) read false and stay dark.
 */
export function salvageLampLive(pool) {
  if (!pool || typeof pool !== 'object') return false;
  const values = Object.values(pool);
  for (let i = 0; i < values.length; i++) {
    if (Number(values[i]) > 0) return true;
  }
  return false;
}

/** Deterministic per-wreck phase in [0,1) — the beacon-lamp hash habit. */
export function salvageLampPhase(id) {
  let hash = 2166136261;
  const text = String(id);
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return ((hash >>> 0) / 4294967296 + 0.38196601125) % 1;
}

/**
 * Stable wrecks breathe slowly. A reactor brightens and quickens over its last eight seconds,
 * with cooked fuses at least 75% urgent and unknown deadlines fully urgent. A vent or safe tow
 * settles at the floor, while a burst holds full brightness. Reduced motion stretches the period.
 */
export function salvageLampGlow01(id, simTime, reduced = false, reactor = null) {
  const t = Number.isFinite(simTime) ? simTime : 0;
  const mul = reduced ? SALVAGE_LAMP_REDUCED_PERIOD_MUL : 1;
  const period0 = SALVAGE_LAMP_PERIOD_S * mul;
  const fastPeriod = SALVAGE_LAMP_FAST_PERIOD_S * mul;
  let u = 0;
  let cycles = t / period0;
  if (reactor === true || (reactor && typeof reactor === 'object')) {
    if (reactor.burst === true) return 1;
    if (reactor.vented === true || (reactor.towedClear === true && reactor.triggeredBy == null)) {
      return SALVAGE_LAMP_FLOOR;
    }
    const due = reactor.dueAt;
    if (!Number.isFinite(due)) {
      u = 1;
      cycles = t / fastPeriod;
    } else {
      const initial = reactor.triggeredBy != null ? TRIGGERED_URGENCY : 0;
      u = Math.min(1, Math.max(initial, 1 - (due - t) / SALVAGE_LAMP_ARM_WARN_S));
      const start = due - SALVAGE_LAMP_ARM_WARN_S * (1 - initial);
      const period = SALVAGE_LAMP_PERIOD_S + initial * (SALVAGE_LAMP_FAST_PERIOD_S - SALVAGE_LAMP_PERIOD_S);
      // Integrate frequency so shortening the period never retimes past cycles.
      cycles = Math.min(t, start) / (period * mul);
      if (t > start) {
        const current = t >= due ? SALVAGE_LAMP_FAST_PERIOD_S : period - PERIOD_SLOPE * (t - start);
        cycles += Math.log(period / current) / (mul * PERIOD_SLOPE);
        if (t >= due) cycles += (t - due) / fastPeriod;
      }
    }
  }
  const phase = (Number.isFinite(cycles) ? cycles : 0) + salvageLampPhase(id);
  const c = ((phase % 1) + 1) % 1;
  const breathe = 0.5 + 0.5 * Math.sin(c * Math.PI * 2);
  const trough = SALVAGE_LAMP_FLOOR + u * 0.29;
  const peak = SALVAGE_LAMP_FLOOR + SALVAGE_LAMP_BREATH + u * 0.24;
  return trough + (peak - trough) * breathe;
}

/** Reach of a wreck's glow in world units. NaN-safe. */
export function salvageLampHalfWidthWu(radius) {
  const r = Number(radius);
  return Math.max(2.5, (Number.isFinite(r) && r > 0 ? r : 7) * SALVAGE_LAMP_RADIUS_FRAC);
}

/** Scratch buffers for the shared lamp mesh — same contract as dockApproachBeacons. */
export function createSalvageLampGeometry() {
  const quadCapacity = SALVAGE_LAMP_CAP * SALVAGE_LAMP_QUADS_PER_WRECK;
  const positions = new Float32Array(quadCapacity * 12);
  const colors = new Float32Array(quadCapacity * 12);
  const indices = new Uint16Array(quadCapacity * 6);
  for (let q = 0; q < quadCapacity; q++) {
    const o = q * 4;
    indices[q * 6] = o;
    indices[q * 6 + 1] = o + 1;
    indices[q * 6 + 2] = o + 2;
    indices[q * 6 + 3] = o;
    indices[q * 6 + 4] = o + 2;
    indices[q * 6 + 5] = o + 3;
  }
  return { positions, colors, indices, indexCount: 0, quadCapacity };
}

/** A deterministic 0..1 roll for one glint of one wreck. */
function glintRoll(seed, k) {
  const v = Math.sin(seed * 127.1 + k * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

/**
 * Write one wreck's torn edge and sparks, flat on the play plane, into the shared pool. `baseQuads` is the quad count
 * already written this frame: emission appends and `out.indexCount` reports the POOL total, so the adapter can dress
 * several wrecks into one draw call. `id` fixes where the tears lie; `simTime` walks the sparks.
 */
export function writeSalvageLampQuads(out, x, z, halfW, glow01, baseQuads = 0, id = 0, simTime = 0, reduced = false) {
  if (!out || !out.positions || !out.colors) return out;
  const base = Math.max(0, Math.trunc(Number(baseQuads) || 0));
  if (base === 0) out.indexCount = 0;
  if (!out.quadCapacity || !(halfW > 0)) return out;
  const glow = Math.min(1, Math.max(0, Number(glow01) || 0));
  if (!(glow > 0.01)) return out;
  const cr = ((SALVAGE_LAMP_COLOR_HEX >> 16) & 255) / 255;
  const cg = ((SALVAGE_LAMP_COLOR_HEX >> 8) & 255) / 255;
  const cb = (SALVAGE_LAMP_COLOR_HEX & 255) / 255;
  const seed = salvageLampPhase(id);
  const p = out.positions, c = out.colors;
  let emitted = base;

  // Corners 0 and 2 are the hot waist, 1 and 3 the black points; the quad's diagonal runs along the waist.
  const emitGlint = (gx, gz, angle, length, width, bright, heat) => {
    if (emitted >= out.quadCapacity) return;
    const o = emitted * 12;
    const ax = Math.cos(angle) * length, az = Math.sin(angle) * length;
    const wx = -Math.sin(angle) * width, wz = Math.cos(angle) * width;
    p[o] = gx + wx; p[o + 2] = gz + wz;
    p[o + 3] = gx + ax; p[o + 5] = gz + az;
    p[o + 6] = gx - wx; p[o + 8] = gz - wz;
    p[o + 9] = gx - ax; p[o + 11] = gz - az;
    for (let v = 0; v < 4; v++) {
      const b = v % 2 ? 0 : bright;
      p[o + v * 3 + 1] = SALVAGE_LAMP_Y;
      c[o + v * 3] = cr * b;
      c[o + v * 3 + 1] = cg * b * (0.55 + 0.45 * heat);
      c[o + v * 3 + 2] = cb * b * (0.3 + 0.7 * heat);
    }
    emitted += 1;
  };

  const tearAngle = k => (k + 0.8 * glintRoll(seed, k)) / SALVAGE_LAMP_TEARS * Math.PI * 2;
  for (let k = 0; k < SALVAGE_LAMP_TEARS; k++) {
    const at = tearAngle(k);
    const r = halfW * (0.58 + 0.3 * glintRoll(seed, k + 20));
    // Along the torn edge, but never square to it: ripped plate, not a ring.
    const lean = at + Math.PI / 2 + (glintRoll(seed, k + 40) - 0.5) * 1.5;
    emitGlint(x + Math.cos(at) * r, z + Math.sin(at) * r, lean,
      halfW * (0.14 + 0.2 * glintRoll(seed, k + 60)), halfW * (0.022 + 0.028 * glintRoll(seed, k + 80)),
      glow * 2.8, 0.55 * glow);
  }
  const t = Number.isFinite(simTime) ? simTime : 0;
  for (let k = 0; k < SALVAGE_LAMP_SPARKS; k++) {
    const turn = (reduced ? 0 : t / SALVAGE_LAMP_SPARK_S) + glintRoll(seed, k + 100);
    const life = Math.floor(turn);
    const age = turn - life;
    const roll = life * 7 + k;
    const from = tearAngle(Math.floor(glintRoll(seed, roll + 120) * SALVAGE_LAMP_TEARS));
    const angle = from + (glintRoll(seed, roll + 140) - 0.5) * 0.9;
    const r = halfW * (0.62 + 0.75 * age * (1.6 - 0.6 * age));
    emitGlint(x + Math.cos(angle) * r, z + Math.sin(angle) * r, angle,
      halfW * (0.09 - 0.05 * age), halfW * 0.014, glow * 3 * (1 - age) ** 1.5, 1 - 0.8 * age);
  }
  out.indexCount = emitted * 6;
  return out;
}
