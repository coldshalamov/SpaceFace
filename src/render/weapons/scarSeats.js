// Scar seats (inf-scar-seats).
//
// Sustained fire kept its last marks on a hull (scarHistory), but every strike still spawned its
// own sibling: a hull chewed on one spot read as a scatter of identical round pocks, never as a
// wound growing where the fire was actually working. Now a strike that lands inside an existing
// kept seat is ABSORBED by that seat instead of spawning another mark: the wound widens a step,
// reheats under the fresh hit, and creeps slightly along the fire path. Spread fire still
// scatters; a worked-over seat visibly deepens across a fight.
//
// Pure decision layer over plain pool slots: no THREE, no clock, no rng. The presenter calls
// findScarSeat before the history book — an absorbed strike never spawns and never consumes
// bookkeeping — and reinforceScarSeat does the bounded growth in place. Identity mirrors the
// scar-history contract (targetId + boundKey), so a pooled identity change or a replacement
// hull starts its own seats instead of inheriting the old hull's wounds.

/** A strike within an existing seat's width × this radius is absorbed by that seat. */
export const SCAR_SEAT_RADIUS_SCALE = 1.15;
/** Width growth per absorbed hit, multiplicative. */
export const SCAR_SEAT_GROWTH = 0.16;
/** Height growth per absorbed hit — a wound widens faster than it lengthens. */
export const SCAR_SEAT_HEIGHT_GROWTH = 0.1;
/** Absolute width/height caps (wu): a wound never swallows the hull panel it sits on. */
export const SCAR_SEAT_WIDTH_CAP_WU = 6.5;
export const SCAR_SEAT_HEIGHT_CAP_WU = 3.6;
/** The seat's centre creeps this fraction toward each absorbed strike's point. */
export const SCAR_SEAT_CREEP = 0.22;
/** An absorbed hit reheats the wound: its age is pulled back to at most this fraction of life. */
export const SCAR_SEAT_REHEAT_FRACTION = 0.2;

function finiteOr(v, fb = 0) {
  return Number.isFinite(v) ? v : fb;
}

/** One slot's distance to a strike point in hull-local space (plain number, no allocation). */
function seatDistance(slot, localX, localY, localZ) {
  const dx = finiteOr(slot.localX) - localX;
  const dy = finiteOr(slot.localY) - localY;
  const dz = finiteOr(slot.localZ) - localZ;
  return Math.hypot(dx, dy, dz);
}

/**
 * The kept scar seat that absorbs a strike at this hull-local point, or -1 when the strike
 * should spawn its own mark. Only persistent, alive, identity-matching slots count; the
 * nearest seat within its own reach wins. `radiusScale` sizes each seat's reach by its width.
 */
export function findScarSeat(slots, targetId, boundKey, localX, localY, localZ, radiusScale = SCAR_SEAT_RADIUS_SCALE) {
  if (!Array.isArray(slots) || targetId == null) return -1;
  let best = -1;
  let bestDist = Infinity;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (!s || s.alive !== 1 || s.persistent !== true) continue;
    if (s.targetId !== targetId) continue;
    if (s.boundKey !== boundKey) continue;
    const reach = Math.max(0.4, finiteOr(s.width, 1.6)) * radiusScale;
    const d = seatDistance(s, localX, localY, localZ);
    if (d <= reach && d < bestDist) {
      best = i;
      bestDist = d;
    }
  }
  return best;
}

/**
 * Absorb one strike into a kept seat, in place: grow (bounded), reheat, creep toward the
 * strike. Pure mutation of the caller's slot struct; deterministic; writes a plan
 * { width, height, grew, reheated } for the caller and the tests. `localX/Y/Z` is the
 * absorbed strike's own point — pass 0s or omit to grow in place without creep.
 */
export function reinforceScarSeat(slot, localX = 0, localY = 0, localZ = 0) {
  const plan = { width: 0, height: 0, grew: false, reheated: false };
  if (!slot || slot.alive !== 1 || slot.persistent !== true) return plan;
  const grewW = finiteOr(slot.width, 1.6) < SCAR_SEAT_WIDTH_CAP_WU;
  const grewH = finiteOr(slot.height, 1.1) < SCAR_SEAT_HEIGHT_CAP_WU;
  if (grewW) {
    slot.width = Math.min(SCAR_SEAT_WIDTH_CAP_WU, finiteOr(slot.width, 1.6) * (1 + SCAR_SEAT_GROWTH));
    plan.grew = true;
  }
  if (grewH) {
    slot.height = Math.min(SCAR_SEAT_HEIGHT_CAP_WU, finiteOr(slot.height, 1.1) * (1 + SCAR_SEAT_HEIGHT_GROWTH));
    plan.grew = true;
  }
  plan.width = slot.width;
  plan.height = slot.height;
  // Reheat: continued fire keeps the wound hot — its age is pulled back toward youth so the
  // blackbody ramp runs hot again, and a persistent mark holds its fade floor anyway.
  const life = Math.max(0.001, finiteOr(slot.heatLife || slot.life, 1));
  if (slot.age > life * SCAR_SEAT_REHEAT_FRACTION) {
    slot.age = life * SCAR_SEAT_REHEAT_FRACTION;
    plan.reheated = true;
  }
  // Creep: the wound drifts along the fire path, one absorbed hit at a time, never teleporting.
  const hitX = finiteOr(localX);
  const hitY = finiteOr(localY);
  const hitZ = finiteOr(localZ);
  if (hitX !== 0 || hitY !== 0 || hitZ !== 0) {
    slot.localX = finiteOr(slot.localX) * (1 - SCAR_SEAT_CREEP) + hitX * SCAR_SEAT_CREEP;
    slot.localY = finiteOr(slot.localY) * (1 - SCAR_SEAT_CREEP) + hitY * SCAR_SEAT_CREEP;
    slot.localZ = finiteOr(slot.localZ) * (1 - SCAR_SEAT_CREEP) + hitZ * SCAR_SEAT_CREEP;
  }
  return plan;
}

// ---------------------------------------------------------------------------------------------
// SHIELD SCAR SEATS — the same seat law, seated on the shield shell instead of the hull.
//
// A defended hull under one-sided fire used to read as four rotating contact slots plus a generic
// flash: sustained pressure never accumulated anywhere. Shield strikes now seat the way hull
// strikes seat — inside an existing seat's reach they reinforce it (widen, reheats, creeps along
// the fire path), outside it they open a new seat — so pressure visibly clusters on the struck
// side. Points live on the shell sphere (direction × authored shell radius); a point outside the
// authored radius clamps to the nearest shell point. The book is a fixed set of preallocated
// slots the presenter fills in place: no allocation on a strike, none on an unchanged frame.
// ---------------------------------------------------------------------------------------------

/** Bounded shield-seat book size: one seat per contact side a hull can plausibly be worked from. */
export const SHIELD_SCAR_SEAT_SLOTS = 4;
/** A seat opens this wide as a fraction of the shell radius (reach ≈ 22° of arc at spawn). */
export const SHIELD_SCAR_SEAT_WIDTH_FRACTION = 0.34;
/** Spawn width floor/cap (wu) so tiny swarm shells still seat and big shells stay local. */
export const SHIELD_SCAR_SEAT_WIDTH_MIN_WU = 2.2;
export const SHIELD_SCAR_SEAT_WIDTH_MAX_WU = 5.0;
/** Wider reach for READING a seat back than for absorbing into it, so the glow pools on the seat. */
export const SHIELD_SCAR_SEAT_READ_SCALE = 1.3;
/** Seat heat below this is cold: the slot retires back to the free pool. */
export const SHIELD_SCAR_SEAT_HEAT_EPSILON = 0.02;

/** A fresh, empty shield-seat book. Allocated once per bubble by the presenter, then reused. */
export function createShieldScarSeats() {
  const slots = [];
  for (let i = 0; i < SHIELD_SCAR_SEAT_SLOTS; i++) {
    slots.push({
      alive: 0, persistent: true, targetId: null, boundKey: null,
      localX: 0, localY: 0, localZ: 0, width: 0, height: 0, life: 1, age: 0, heat: 0,
    });
  }
  return slots;
}

/**
 * Clamp a point to the authored shell radius, writing into the caller's reused `out` triple.
 * Outside points scale down to the nearest shell point; inside points pass through unchanged.
 * Returns the point length after clamping (0 for a degenerate origin point).
 */
export function clampShieldScarPoint(x, y, z, radius, out) {
  const r = Number.isFinite(radius) && radius > 0 ? radius : 1;
  const px = finiteOr(x); const py = finiteOr(y); const pz = finiteOr(z);
  const len = Math.hypot(px, py, pz);
  if (!(len > 1e-9)) { out[0] = 0; out[1] = 0; out[2] = 0; return 0; }
  if (len > r) {
    const s = r / len;
    out[0] = px * s; out[1] = py * s; out[2] = pz * s;
    return r;
  }
  out[0] = px; out[1] = py; out[2] = pz;
  return len;
}

/** The shield seat whose reach covers this shell point, or -1. Thin reuse of the hull seat law. */
export function findShieldScarSeat(slots, targetId, boundKey, x, y, z, radiusScale = SHIELD_SCAR_SEAT_READ_SCALE) {
  return findScarSeat(slots, targetId, boundKey, x, y, z, radiusScale);
}

/**
 * Seat one shield strike at shell point (x,y,z): reinforce the seat it lands in, or open a new
 * seat in a free slot — replacing the coldest seat when the book is full. Mutates the caller's
 * preallocated slots in place (no allocation); returns the seat index, or -1 for a degenerate
 * point. The seat reheats to full on every absorbed strike.
 */
export function noteShieldScarStrike(slots, targetId, boundKey, x, y, z, radius) {
  if (!Array.isArray(slots) || targetId == null) return -1;
  const r = Number.isFinite(radius) && radius > 0 ? radius : 12;
  const px0 = finiteOr(x); const py0 = finiteOr(y); const pz0 = finiteOr(z);
  const len = Math.hypot(px0, py0, pz0);
  if (!(len > 1e-9)) return -1;
  const s = len > r ? r / len : 1;
  const px = px0 * s; const py = py0 * s; const pz = pz0 * s;
  const existing = findScarSeat(slots, targetId, boundKey, px, py, pz);
  if (existing >= 0) {
    const seat = slots[existing];
    reinforceScarSeat(seat, px, py, pz);
    seat.heat = 1;
    seat.age = 0;
    return existing;
  }
  let idx = -1;
  let weakestHeat = Infinity;
  let weakestWidth = Infinity;
  for (let i = 0; i < slots.length; i++) {
    const seat = slots[i];
    if (!seat || seat.alive !== 1) { idx = i; break; }
    const heat = finiteOr(seat.heat);
    const width = finiteOr(seat.width);
    if (heat < weakestHeat || (heat === weakestHeat && width < weakestWidth)) {
      weakestHeat = heat; weakestWidth = width; idx = i;
    }
  }
  if (idx < 0) return -1;
  const seat = slots[idx];
  const width = Math.min(SHIELD_SCAR_SEAT_WIDTH_MAX_WU,
    Math.max(SHIELD_SCAR_SEAT_WIDTH_MIN_WU, r * SHIELD_SCAR_SEAT_WIDTH_FRACTION));
  seat.alive = 1;
  seat.persistent = true;
  seat.targetId = targetId;
  seat.boundKey = boundKey;
  seat.localX = px; seat.localY = py; seat.localZ = pz;
  seat.width = width;
  seat.height = width * 0.64;
  seat.life = 1;
  seat.age = 0;
  seat.heat = 1;
  return idx;
}

/**
 * Cool every seat toward cold at `rate` per second; seats that fall below the heat floor retire
 * to the free pool. Presentation-owned clock: a reduced-motion presenter passes a slower rate so
 * the scar holds steady instead of pulsing away.
 */
export function decayShieldScarSeats(slots, dt, rate) {
  if (!Array.isArray(slots) || !(dt > 0)) return;
  const k = Math.exp(-Math.max(0, finiteOr(rate)) * dt);
  for (let i = 0; i < slots.length; i++) {
    const seat = slots[i];
    if (!seat || seat.alive !== 1) continue;
    seat.age += dt;
    seat.heat = finiteOr(seat.heat) * k;
    if (seat.heat < SHIELD_SCAR_SEAT_HEAT_EPSILON) {
      seat.alive = 0;
      seat.heat = 0;
    }
  }
}

/** Retire every seat in the book (shield down, latch arming): the next fight starts clean. */
export function clearShieldScarSeats(slots) {
  if (!Array.isArray(slots)) return;
  for (let i = 0; i < slots.length; i++) {
    const seat = slots[i];
    if (!seat) continue;
    seat.alive = 0;
    seat.heat = 0;
    seat.age = 0;
  }
}
