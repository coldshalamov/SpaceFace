// The swarm as the HUD and camera know it: one walk of the newest light rows a frame, shared by the threat
// halo, the counts, the minimap and the framing. Rows are not entities and 500 of them cannot each have a
// marker, so what is kept is pressure by direction, the mass and its outline, a coarse density and the few
// attacks about to land. Everything lives in fixed arrays: no object is made per row or per frame.
// Vectors are world axes from the pilot, so a shift of the frame or table origin changes nothing here.

import { RENDER_LIGHT_STRIDE } from '../core/renderTable.js';
import { lightSkinFacts } from '../data/lightSkins.js';

export const CROWD_SECTORS = 24;
export const CROWD_DANGER_MOST = 4;
export const CROWD_GRID = 32;
export const CROWD_CELL_WU = 96;
/** Rows farther than this are counted but press on nothing. */
export const CROWD_RANGE_WU = 2400;
/** Screen sides, in the threat halo's order. */
export const CROWD_TOP = 0, CROWD_RIGHT = 1, CROWD_BOTTOM = 2, CROWD_LEFT = 3;

// Chosen, for the owner to judge.
const PRESS_HALF_WU = 320;   // a body this far away presses half as hard as one on the hull
const PRESS_HALF_FULL = 6;   // pressure in one direction at which the band is at half strength
const WARN_NEAR_FULL = 0.6;  // a warning this far along is about to land
const AIM_SLACK_WU = 12;     // an attack this close to the hull counts as aimed at it
const LATCH_REACH_WU = 150;
const BIN_WU = 80, BINS = 16; // distance bins of the robust reach, per screen side
const REACH_SHARE = 0.85;     // the camera frames this share of a side's bodies, not its last straggler

// layout.blood: state = class + 8 * phase + 64 * pattern + flags
const CLASS_ENEMY = 1, CLASS_PIECE = 2, CLASS_MINE = 3;
const PHASE_WINDUP = 1, PHASE_STRIKE = 2, PHASE_BURIED = 5;
const P_RAM = 1, P_GUN = 2, P_LATCH = 4, P_SNIPE = 5;

// Only a validated private copy is immutable. Compare the slot object too:
// the reader reuses its slots and a replacement reader starts over at one.
export function lightCopySeq(slot) {
  return slot?.valid === true && slot.copySeq > 0 ? slot.copySeq : 0;
}

// Keep the private tick out of the HUD's public data and diagnostics.
const samples = new WeakMap();

function sharperMood(mood, state) {
  const m = (state >> 14) & 3;
  return m && (!mood || m < mood) ? m : mood; // panic over anger over grief
}

export function lightSwarmMood(slot, crowd) {
  const sample = crowd && samples.get(crowd);
  if (sample && sample.slot === slot && sample.copySeq === lightCopySeq(slot)) return sample.mood;
  // Standalone drawing or no pilot to frame.
  let mood = 0;
  for (let at = 7, end = slot.lightCount * RENDER_LIGHT_STRIDE; at < end && mood !== 1; at += RENDER_LIGHT_STRIDE) {
    mood = sharperMood(mood, slot.light[at]);
  }
  return mood;
}

export function createLightCrowd() {
  return {
    total: 0,                 // enemies alive, at any distance
    nearest: Infinity,        // to the closest enemy, wu
    mass: 0,                  // closeness-weighted body count
    massX: 0, massZ: 0,       // where that mass is, from the pilot
    count: new Uint16Array(CROWD_SECTORS),
    strength: new Float32Array(CROWD_SECTORS),  // 0..1: how many and how close
    near: new Float32Array(CROWD_SECTORS),      // closest body in the sector
    outline: new Float32Array(CROWD_SECTORS),   // farthest body in range: the crowd's edge
    sideCount: new Uint16Array(4),              // bodies in range by screen side
    reach: new Float32Array(4),                 // robust edge by screen side
    off: new Uint16Array(4),                    // bodies outside `view`, by side
    offX: new Float32Array(4), offZ: new Float32Array(4), // their mean bearing
    dangers: Array.from({ length: CROWD_DANGER_MOST }, () => ({ x: 0, z: 0, dx: 0, dz: 0, warn: 0, distance: 0, slot: -1, gen: 0 })),
    dangerCount: 0,
    grid: new Uint16Array(CROWD_GRID * CROWD_GRID), gridX: 0, gridZ: 0, // world corner of cell 0
    /** The screen's reach from the pilot in wu, written by the HUD; all zero = nothing is off screen. */
    view: { left: 0, right: 0, up: 0, down: 0 },
    _press: new Float32Array(CROWD_SECTORS),
    _bins: new Uint16Array(4 * BINS),
  };
}

function clearCrowd(out) {
  out.total = 0;
  out.nearest = Infinity;
  out.mass = out.massX = out.massZ = 0;
  out.dangerCount = 0;
  out.count.fill(0); out.strength.fill(0); out.near.fill(Infinity); out.outline.fill(0);
  out.sideCount.fill(0); out.reach.fill(0); out.off.fill(0); out.offX.fill(0); out.offZ.fill(0);
  out.grid.fill(0); out._press.fill(0); out._bins.fill(0);
}

/** The sector of a bearing. Math.atan2 was a fifth of the walk at 2,000 rows; this is within 0.3 degrees. */
function sectorOf(dx, dz, ax, az) {
  const steep = az > ax;
  const ratio = steep ? ax / az : az / (ax || 1);
  let angle = ratio * (Math.PI / 4 + 0.273 * (1 - ratio));
  if (steep) angle = Math.PI / 2 - angle;
  if (dx < 0) angle = Math.PI - angle;
  if (dz < 0) angle = Math.PI * 2 - angle;
  return ((angle * (CROWD_SECTORS / (Math.PI * 2)) + 0.5) | 0) % CROWD_SECTORS;
}

/** Squared distance from the pilot (at the origin) to the segment (ax,az)-(bx,bz). */
function segmentDist2(ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const length2 = dx * dx + dz * dz;
  const t = length2 > 1e-6 ? Math.max(0, Math.min(1, -(ax * dx + az * dz) / length2)) : 0;
  const x = ax + dx * t, z = az + dz * t;
  return x * x + z * z;
}

/** Keep the attacks nearest to landing; a tie goes to the closer body. */
function keepDanger(out, x, z, dx, dz, warn, distance, slot, gen) {
  const list = out.dangers;
  let at = out.dangerCount;
  while (at > 0 && (list[at - 1].warn < warn || (list[at - 1].warn === warn && list[at - 1].distance > distance))) at--;
  if (at >= CROWD_DANGER_MOST) return;
  if (out.dangerCount < CROWD_DANGER_MOST) out.dangerCount++;
  const row = list[out.dangerCount - 1];
  for (let i = out.dangerCount - 1; i > at; i--) list[i] = list[i - 1];
  list[at] = row;
  row.x = x; row.z = z; row.dx = dx; row.dz = dz;
  row.warn = warn; row.distance = distance; row.slot = slot; row.gen = gen;
}

/**
 * `slot` is the display fence's newest tick (lightCount, light, lightOriginX/Z); `pilot` is { pos, radius }.
 * No slot, pilot or rows leaves `out` empty.
 */
export function readLightCrowd(out, slot, pilot) {
  const rows = slot?.light;
  const count = rows && pilot?.pos ? slot.lightCount | 0 : 0;
  let sample = samples.get(out);
  if (!count) {
    if (sample) sample.slot = null;
    if (out.total || out.dangerCount) clearCrowd(out);
    return out;
  }
  const px = pilot.pos.x, pz = pilot.pos.z;
  const hull = Number(pilot.radius) || 6;
  const { view } = out;
  const copySeq = lightCopySeq(slot);
  if (copySeq && sample?.slot === slot && sample.copySeq === copySeq &&
      sample.x === px && sample.z === pz && sample.hull === hull &&
      sample.left === view.left && sample.right === view.right && sample.up === view.up && sample.down === view.down) return out;
  if (sample) sample.slot = null;
  clearCrowd(out);
  const ox = slot.lightOriginX - px, oz = slot.lightOriginZ - pz;
  const cell = CROWD_CELL_WU;
  out.gridX = (Math.floor(px / cell) - CROWD_GRID / 2) * cell;
  out.gridZ = (Math.floor(pz / cell) - CROWD_GRID / 2) * cell;
  const gx = px - out.gridX, gz = pz - out.gridZ;
  const viewed = view.left + view.right + view.up + view.down > 0;
  const { count: sectors, near, outline, sideCount, off, offX, offZ, grid, _press: press, _bins: bins } = out;
  let mass = 0, massX = 0, massZ = 0, total = 0, nearest2 = Infinity, mood = 0;
  for (let at = 0, end = count * RENDER_LIGHT_STRIDE; at < end; at += RENDER_LIGHT_STRIDE) {
    const state = rows[at + 7] | 0;
    mood = sharperMood(mood, state);
    const kind = state & 7;
    if (kind !== CLASS_ENEMY && kind !== CLASS_MINE) continue; // wreck pieces and pickups are no enemy
    const dx = ox + rows[at + 2], dz = oz + rows[at + 3];
    const d2 = dx * dx + dz * dz;
    const phase = (state >> 3) & 7;
    const pattern = (state >> 6) & 15;

    // About to land: a warning nearly full, or a ram already dashing, aimed at or through the hull.
    const warn = phase === PHASE_WINDUP ? rows[at + 10]
      : pattern === P_RAM && phase === PHASE_STRIKE && kind === CLASS_ENEMY ? 1 : 0;
    if (warn >= WARN_NEAR_FULL && d2 <= CROWD_RANGE_WU * CROWD_RANGE_WU) {
      const tx = ox + rows[at + 11], tz = oz + rows[at + 12];
      const reach = rows[at + 17];
      const slack = hull + AIM_SLACK_WU;
      let aimed;
      // A mine's row carries no pattern; its reach, like a blast's and a lob's, already includes the hull.
      if (kind === CLASS_ENEMY && pattern === P_RAM) {
        aimed = segmentDist2(dx, dz, tx, tz) <= (reach + AIM_SLACK_WU) ** 2;
      } else if (reach > 0) {
        aimed = tx * tx + tz * tz <= (reach + AIM_SLACK_WU) ** 2;
      } else if (pattern === P_GUN || pattern === P_SNIPE) {
        // No reach: the round flies on past its mark, so it is the line that threatens.
        aimed = segmentDist2(dx, dz, tx + (tx - dx) * 0.5, tz + (tz - dz) * 0.5) <= slack * slack;
      } else {
        aimed = pattern === P_LATCH && d2 <= LATCH_REACH_WU * LATCH_REACH_WU;
      }
      if (aimed) keepDanger(out, px + dx, pz + dz, dx, dz, warn, Math.sqrt(d2), rows[at], rows[at + 1]);
    }
    if (kind !== CLASS_ENEMY) continue;

    total++;
    if (d2 < nearest2) nearest2 = d2;
    const ax = Math.abs(dx), az = Math.abs(dz);
    // Screen right is world -X and screen up is +Z (the chase camera never turns).
    const side = ax >= az ? (dx > 0 ? CROWD_LEFT : CROWD_RIGHT) : (dz > 0 ? CROWD_TOP : CROWD_BOTTOM);
    if (viewed && (dx > view.left || -dx > view.right || dz > view.up || -dz > view.down)) {
      const nx = ax / Math.max(1, dx > 0 ? view.left : view.right);
      const nz = az / Math.max(1, dz > 0 ? view.up : view.down);
      const edge = nx >= nz ? (dx > 0 ? CROWD_LEFT : CROWD_RIGHT) : (dz > 0 ? CROWD_TOP : CROWD_BOTTOM);
      off[edge]++; offX[edge] += dx; offZ[edge] += dz;
    }
    const col = Math.floor((gx + dx) / cell), line = Math.floor((gz + dz) / cell);
    if (col >= 0 && line >= 0 && col < CROWD_GRID && line < CROWD_GRID) grid[line * CROWD_GRID + col]++;
    if (d2 > CROWD_RANGE_WU * CROWD_RANGE_WU) continue;

    const d = Math.sqrt(d2);
    const sector = sectorOf(dx, dz, ax, az);
    const weight = 1 / (1 + d2 / (PRESS_HALF_WU * PRESS_HALF_WU));
    sectors[sector]++;
    press[sector] += weight;
    if (d < near[sector]) near[sector] = d;
    if (d > outline[sector]) outline[sector] = d;
    mass += weight; massX += dx * weight; massZ += dz * weight;
    sideCount[side]++;
    bins[side * BINS + Math.min(BINS - 1, (d / BIN_WU) | 0)]++;
  }

  out.total = total;
  out.nearest = Math.sqrt(nearest2);
  if (mass > 0) { out.mass = mass; out.massX = massX / mass; out.massZ = massZ / mass; }
  for (let i = 0; i < CROWD_SECTORS; i++) out.strength[i] = press[i] / (press[i] + PRESS_HALF_FULL);
  for (let side = 0; side < 4; side++) {
    if (off[side]) { offX[side] /= off[side]; offZ[side] /= off[side]; }
    if (!sideCount[side]) continue;
    let want = sideCount[side] * REACH_SHARE, bin = 0;
    while (bin < BINS - 1 && want > bins[side * BINS + bin]) want -= bins[side * BINS + bin++];
    const here = bins[side * BINS + bin];
    out.reach[side] = (bin + (here ? Math.min(1, want / here) : 0)) * BIN_WU;
  }
  if (copySeq) {
    if (!sample) { sample = {}; samples.set(out, sample); }
    sample.slot = slot; sample.copySeq = copySeq; sample.mood = mood;
    sample.x = px; sample.z = pz; sample.hull = hull;
    sample.left = view.left; sample.right = view.right; sample.up = view.up; sample.down = view.down;
  }
  return out;
}

// ---- one row, for the lock mark, the target card, the Rope's circle and the telekinesis bracket -------------
// The page has no battle table: these read the picture the frame is drawn from, at the pose it is drawn at.

const ID = /^light:(\d+):(\d+)$/;

/** How far one tick may move a row and still read as motion. Longer is a teleport or a reused row: snap. */
export const LIGHT_SNAP_DISTANCE = 40;

function lightSnapLimit(spanS) {
  return LIGHT_SNAP_DISTANCE * Math.min(4, Math.max(1, spanS > 0 ? spanS * 60 : 1));
}

export function previousLightTick(a, b) {
  return b && a && a !== b && a.epoch === b.epoch && a.lifecycleGeneration === b.lifecycleGeneration ? a : null;
}

/**
 * A row's drawn position between its two ticks, written into `out` (no object per call): blended at
 * `alpha` within the snap distance, else the new tick's place. Returns true when it blended. The one
 * rule both readers (the hulls in lightSwarm, the records here) draw a row by.
 */
export function drawnRowXZ(out, ax, az, bx, bz, alpha, spanS = 0) {
  const dx = bx - ax, dz = bz - az;
  const limit = lightSnapLimit(spanS);
  if (dx * dx + dz * dz > limit * limit) { out.x = bx; out.z = bz; return false; }
  out.x = ax + dx * alpha; out.z = az + dz * alpha;
  return true;
}

/** Rows lie in slot order, so a slot is found by halving. */
function rowOffset(rows, count, slot) {
  let low = 0, high = count - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const at = mid * RENDER_LIGHT_STRIDE;
    if (rows[at] === slot) return at;
    if (rows[at] < slot) low = mid + 1; else high = mid - 1;
  }
  return -1;
}

/**
 * Plain records of drawn rows, one per life and refreshed in place. `pair` returns the display pair the ships
 * are posed from ({ slotA, slotB, alpha, spanS }).
 */
export function createLightRowView(pair) {
  const records = new Map(); // slot -> record

  function record(now, at) {
    const { slotA, slotB } = now;
    const rows = slotB.light;
    const slot = rows[at], gen = rows[at + 1];
    const state = rows[at + 7] | 0;
    const cls = state & 7;
    if (cls !== CLASS_ENEMY && cls !== CLASS_PIECE) return null;
    if (((state >> 3) & 7) === PHASE_BURIED) return null; // inside its rock: no other code may pick it
    let row = records.get(slot);
    if (!row || row.occupantGeneration !== gen || row.skin !== rows[at + 6] || row.cls !== cls) {
      const facts = cls === CLASS_ENEMY ? lightSkinFacts(rows[at + 6]) : null;
      row = { id: `light:${slot}:${gen}`, lightRow: true, type: cls === CLASS_ENEMY ? 'ship' : 'wreck', cls,
        skin: rows[at + 6], brood: !!facts?.brood, occupantGeneration: gen, alive: true, collides: true,
        team: cls === CLASS_ENEMY ? 1 : 0, factionId: facts?.factionId || null, mass: facts?.mass || 6,
        data: { name: facts?.name || 'Wreckage', ai: cls === CLASS_ENEMY ? { huntPlayer: true } : undefined },
        flags: {}, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
      records.set(slot, row);
    }
    let x = rows[at + 2] + slotB.lightOriginX, z = rows[at + 3] + slotB.lightOriginZ;
    // The record outlives the pair. A held tick or a snap has no measured
    // velocity and must not feed stale motion to the target card or streaks.
    row.vel.x = row.vel.z = 0;
    const before = previousLightTick(slotA, slotB)?.light ? rowOffset(slotA.light, slotA.lightCount | 0, slot) : -1;
    if (before >= 0 && slotA.light[before + 1] === gen) {
      const ax = slotA.light[before + 2] + slotA.lightOriginX, az = slotA.light[before + 3] + slotA.lightOriginZ;
      const alpha = now.alpha ?? 1;
      const spanS = now.spanS ?? (slotB.simTime - slotA.simTime);
      if (drawnRowXZ(row.pos, ax, az, x, z, alpha, spanS) && now.spanS > 1e-6) {
        row.vel.x = (x - ax) / now.spanS;
        row.vel.z = (z - az) / now.spanS;
      }
    } else {
      row.pos.x = x;
      row.pos.z = z;
    }
    row.rot = Math.atan2(rows[at + 5], rows[at + 4]);
    row.radius = rows[at + 15];
    // The picture carries the share of hull left, not the numbers.
    row.hull = rows[at + 8] * 100;
    row.hullMax = 100;
    return row;
  }

  return {
    body(id) {
      const match = ID.exec(id);
      const now = match ? pair() : null;
      const slot = now?.slotB;
      if (!slot?.light) return null;
      const at = rowOffset(slot.light, slot.lightCount | 0, Number(match[1]));
      return at >= 0 && slot.light[at + 1] === Number(match[2]) ? record(now, at) : null;
    },
    /** What a box of the pilot's telekinesis would take: the sim's own rule, ships and loose pieces, never Brood. */
    near(center, radius, out, { limit = Infinity, accept = null, drawn = false } = {}) {
      const now = pair();
      const slot = now?.slotB;
      if (!slot?.light || !(radius > 0)) return out;
      const rows = slot.light, ox = slot.lightOriginX - center.x, oz = slot.lightOriginZ - center.z;
      // F sees the interpolated position. Only resolve a row if its last
      // tick could still put it under the hand, even at full travel.
      const drift = drawn && previousLightTick(now.slotA, slot)
        ? Math.abs(1 - (now.alpha ?? 1)) * lightSnapLimit(now.spanS ?? (slot.simTime - now.slotA.simTime)) : 0;
      // The pointer ranks all its hits by surface distance itself. Its
      // dedicated scratch buffer needs neither another array nor a sort.
      const found = drawn && limit === Infinity && !out.length ? null : [];
      for (let at = 0, end = (slot.lightCount | 0) * RENDER_LIGHT_STRIDE; at < end; at += RENDER_LIGHT_STRIDE) {
        const dx = rows[at + 2] + ox, dz = rows[at + 3] + oz;
        const d = dx * dx + dz * dz;
        const reach = radius + rows[at + 15];
        if (drawn) {
          if (d > (reach + drift) ** 2) continue;
          const row = record(now, at);
          if (!row || row.brood) continue;
          const distance = (row.pos.x - center.x) ** 2 + (row.pos.z - center.z) ** 2;
          if (distance > reach * reach) continue;
          if (found) found.push({ at, d: distance });
          else if (!accept || accept(row)) out.push(row);
          continue;
        }
        if (d <= reach * reach) found.push({ at, d });
      }
      if (!found) return out;
      found.sort((a, b) => a.d - b.d || a.at - b.at);
      let taken = 0;
      for (const hit of found) {
        if (taken >= limit) break;
        const row = record(now, hit.at);
        if (!row || row.brood || (accept && !accept(row))) continue;
        if (!out.includes(row)) out.push(row);
        taken++;
      }
      return out;
    },
  };
}
