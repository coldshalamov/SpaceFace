// Context steering (A. Fray, "Context Steering", Game AI Pro 2): every unit owns two small maps
// over N fixed compass directions. Goals WRITE INTEREST (slot, pursuit, flight flow, cohesion);
// obstacles WRITE DANGER (rocks, hulls on a collision course, thrown bodies, the player's hull).
// The choice masks every direction more dangerous than the safest one (plus a slack band) and
// takes the most interesting survivor, with sub-slot interpolation. Unlike a weighted force sum,
// two opposing terms can never cancel into a stall, and a rock can never wedge a hull: danger
// removes directions instead of bending a vector into the obstacle.
//
// Pure math on caller-owned Float32Arrays — no allocation, no state, no randomness.

export const CONTEXT_SLOTS = 16;
const TAU = Math.PI * 2;
const SLOT_ANGLE = TAU / CONTEXT_SLOTS;

/** Unit vectors of the slots (slot 0 = +X, counter-clockwise in the x/z plane). */
export const SLOT_X = new Float32Array(CONTEXT_SLOTS);
export const SLOT_Z = new Float32Array(CONTEXT_SLOTS);
for (let i = 0; i < CONTEXT_SLOTS; i++) {
  SLOT_X[i] = Math.cos(i * SLOT_ANGLE);
  SLOT_Z[i] = Math.sin(i * SLOT_ANGLE);
}

export function clearMap(map) {
  for (let i = 0; i < CONTEXT_SLOTS; i++) map[i] = 0;
}

/** Reuse the motor's obstacle field. A barely different score is not
 * enough to reverse a bank, a closed shoulder is. */
export function favorOpenShoulder(rec, danger) {
  const mask = CONTEXT_SLOTS - 1;
  const seat = Math.round(Math.atan2(rec.dodgeZ, rec.dodgeX) / SLOT_ANGLE) & mask;
  const seatDanger = danger[seat];
  if (seatDanger > 0.30 && seatDanger > danger[(seat + CONTEXT_SLOTS / 2) & mask] + 0.20) {
    rec.dodgeX = -rec.dodgeX;
    rec.dodgeZ = -rec.dodgeZ;
  }
}

/**
 * Interest toward a unit direction (dx, dz). `width` shapes the lobe: 0 = only directions within
 * 90° score (Fray's dot clamp); a positive width leaks a little interest to the sides so a masked
 * straight line still leaves a sensible detour. Max-combined, so terms never sum into overshoot.
 */
export function writeInterest(map, dx, dz, weight, width = 0.15) {
  if (!(weight > 0)) return;
  for (let i = 0; i < CONTEXT_SLOTS; i++) {
    const dot = SLOT_X[i] * dx + SLOT_Z[i] * dz;
    const v = (dot > 0 ? dot : 0) * (1 - width) + ((dot + 1) * 0.5) * width;
    const w = v * weight;
    if (w > map[i]) map[i] = w;
  }
}

/** Additive interest (flow/cohesion terms that should reinforce, not replace, the goal). */
export function addInterest(map, dx, dz, weight) {
  if (!(weight > 0)) return;
  for (let i = 0; i < CONTEXT_SLOTS; i++) {
    const dot = SLOT_X[i] * dx + SLOT_Z[i] * dz;
    if (dot > 0) map[i] += dot * weight;
  }
}

/**
 * Danger in a cone around (dx, dz): full strength on the exact bearing, falling to zero at
 * `halfAngle`. Max-combined — the worst threat in a direction is what that direction costs.
 */
export function writeDanger(map, dx, dz, strength, halfAngle = 0.9) {
  if (!(strength > 0)) return;
  const cosLimit = Math.cos(halfAngle);
  for (let i = 0; i < CONTEXT_SLOTS; i++) {
    const dot = SLOT_X[i] * dx + SLOT_Z[i] * dz;
    if (dot <= cosLimit) continue;
    const v = strength * ((dot - cosLimit) / (1 - cosLimit));
    if (v > map[i]) map[i] = v;
  }
}

// The steering fan predicts commanded travel. The brake predicts actual relative
// motion, so a fast approaching rock can still demand braking outside the fan.
export function writeSweptCircleDanger(map, ox, oz, d2, radius, reach, vx, vz, strength = 1) {
  const c = d2 - radius * radius;
  const limit = radius + reach;
  if (c <= 0) {
    const d = Math.sqrt(d2) || 1;
    writeDanger(map, ox / d, oz / d, strength, 1.45);
  } else if (d2 <= limit * limit * 1.000001) { // include Float32 rounding of the compass
    for (let i = 0; i < CONTEXT_SLOTS; i++) {
      const b = ox * SLOT_X[i] + oz * SLOT_Z[i];
      if (b <= 0) continue;
      const disc = b * b - c;
      if (disc < 0) continue;
      const t = b - Math.sqrt(disc);
      if (t > reach) continue;
      const v = strength * (1 - t / reach);
      if (v > map[i]) map[i] = v;
    }
  }
  const v2 = vx * vx + vz * vz;
  if (v2 < 1) return Infinity;
  const b = (ox * vx + oz * vz) / v2;
  if (b <= 0) return Infinity;
  const disc = b * b - c / v2;
  return disc < 0 ? Infinity : Math.max(0, b - Math.sqrt(disc));
}

/**
 * Choose a direction. Masks every slot whose danger exceeds the minimum by more than `slack`,
 * then picks the highest remaining interest and refines it toward the better neighbour
 * (parabolic sub-slot). Writes the unit result into out = { x, z, danger, interest }.
 * When nothing is interesting (all masked or zero) it falls back to the least dangerous slot.
 */
export function chooseDirection(interest, danger, out, slack = 0.08) {
  // One read per slot per pass: the maps are rewritten by the caller only
  // between decisions, never during this call (no writes or callbacks here),
  // so the cached slot values below are the same bits the maps hold.
  let minDanger = Infinity;
  for (let i = 0; i < CONTEXT_SLOTS; i++) {
    const di = danger[i];
    if (di < minDanger) minDanger = di;
  }
  const cut = minDanger + slack;
  let best = -1;
  let bestScore = -Infinity;
  let bestDanger = Infinity;
  for (let i = 0; i < CONTEXT_SLOTS; i++) {
    const di = danger[i];
    if (di > cut) continue;
    // Within the admitted band, residual danger still shades the pick.
    const score = interest[i] - (di - minDanger) * 0.5;
    if (score > bestScore) { bestScore = score; best = i; bestDanger = di; }
  }
  let ic = best >= 0 ? interest[best] : 0;
  if (best < 0 || !(ic > 1e-4)) {
    let safest = 0;
    let safestDanger = danger[0];
    for (let i = 1; i < CONTEXT_SLOTS; i++) {
      const di = danger[i];
      if (di < safestDanger) { safest = i; safestDanger = di; }
    }
    if (best < 0 || safestDanger + slack < bestDanger) {
      best = safest; bestDanger = safestDanger; ic = interest[best];
    }
  }
  const l = (best + CONTEXT_SLOTS - 1) % CONTEXT_SLOTS;
  const r = (best + 1) % CONTEXT_SLOTS;
  const il = danger[l] > cut ? 0 : interest[l];
  const ir = danger[r] > cut ? 0 : interest[r];
  const denom = il - 2 * ic + ir;
  let offset = denom < -1e-6 ? 0.5 * (il - ir) / denom : 0;
  if (offset > 0.5) offset = 0.5; else if (offset < -0.5) offset = -0.5;
  const angle = (best + offset) * SLOT_ANGLE;
  out.x = Math.cos(angle);
  out.z = Math.sin(angle);
  out.danger = bestDanger;
  out.interest = ic;
  return out;
}
