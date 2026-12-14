// CX-182 — Every body touches the floor, and the floor remembers.
//
// The one owner of what lies on an arena deck:
//   1. Laid outline shadows. Each body kind's own geometry is drawn once, top-down, into a small
//      footprint (an off-frame bake, never on a presented frame). Every frame each body is one
//      instanced quad that sweeps that footprint from directly under the body out along the light:
//      55% dark at the body, 0 at the tip, the outline crisp (2 WU) at the body and dissolved (8 WU)
//      at the tip. One draw per body kind; a pixel is darkened once, never twice.
//   2. Floor marks. One capped instanced batch of quads, one draw, alive for the whole run. When full,
//      the oldest mark fades over 2 s and its slot is reused. Six code-baked shapes per kind. A
//      scorch is soot and never glows; only slag, the glow trail and the press rim carry heat.
//      Instance `i` is ring slot `i`, so a frame rewrites only the marks that changed.
//
// Presentation only: reads the bus, never writes the sim, saved nowhere. Nothing on the frame path
// allocates after init; new kinds are baked between frames.
//
// Light, in order (the CX-181 §4.3 seam):
//   the hall's stored light-direction field, then the hall's own lamps, then the key light.
//   While the field answers, of the hall's lamps only its low fires are visited (for reach).

import * as THREE from 'three';
import { createAttributePublisher } from './dynamicBufferRanges.js';
import { POOL_CAPS, registerPool, unregisterPool } from '../core/poolCaps.js';
import { ANISOTROPY_MAX } from './canvasTextureStore.js';
import {
  FOUNDRY_FLOOR_TOP_Y, FOUNDRY_HALL_HALF_X, FOUNDRY_HALL_HALF_Z, FOUNDRY_HALL_PORTALS, FOUNDRY_HALL_SIDES,
  FOUNDRY_PARTITION_GAPS, FOUNDRY_PORTAL_HALF_WIDTH, FOUNDRY_WALL_HALF_DEPTH,
} from '../data/foundryHall.js';
import { FOUNDRY_ARENA_ID } from '../data/swarmArenaLayout.js';
import { FOUNDRY_LIGHT } from '../data/lookMoods.js';
import { FOUNDRY_LEVEL_PLAN } from './arenaSets/foundryLevelArchitecture.js';
import { buildFoundryLightBakeSpec } from './arenaSets/foundryLightBake.js';
import { openingProgramSubjectKey, stampOpeningSubmissionPackage } from './openingSubmissionPlan.js';

// ---- Decided values (CX-182 tables) ----------------------------------------------------------

export const FLOOR_MARK_CAPACITY = POOL_CAPS.decals.cap;
export const FLOOR_MARK_RETIRE_FADE_S = 2.0;
// Totem scorch and char (an Arc Coil strike, a crucible wake): at most this many live hall-wide, and
// the oldest past the cap fades out slowly instead of vanishing.
export const FLOOR_MARK_TOTEM_CAP = POOL_CAPS.decals.cap;
export const FLOOR_MARK_TOTEM_FADE_S = 1;
/** Longest a crucible char streak stretches over the gap towed since the last char, in WU. */
export const FLOOR_MARK_WAKE_CHAR_MAX_WU = 56;
// The cap counts live and fading marks together. Live marks stop at the cap minus this reserve, so a mark
// pushed out has room to fade; a burst that outruns the reserve waits for a fading slot.
export const FLOOR_MARK_TOTEM_FADE_RESERVE = 8;
export const FLOOR_MARK_GLOW_TRAIL_S = 1.2;
export const FLOOR_MARK_SLAG_COOL_S = 4.0;
export const FLOOR_MARK_PRESS_GLOW_S = 2.0;
const FROST_LIFE_S = 1.0;

export const FLOOR_MARK_DENT_MIN_MOMENTUM = 6000;
export const FLOOR_MARK_DENT_MASSIVE_MOMENTUM = 20000;
export const FLOOR_MARK_DENT_MIN_SIZE_WU = 20;
export const FLOOR_MARK_DENT_MAX_SIZE_WU = 50;

// Kill scorch sizes (visible decal diameter, WU) by what died: a wasp-class hull leaves a small
// soot mark, a heavy a larger one, a capital or boss a big one. A hard hit on a wall leaves a
// half-moon at its base at 0.7 of the mover's table size. Long-term, a settled scorch fades to
// 55% by 40 s and stays there (only a retiring mark ever reaches zero: a totem mark still fades out).
export const FLOOR_MARK_SCORCH_SMALL_WU = 6;
export const FLOOR_MARK_SCORCH_HEAVY_WU = 14;
export const FLOOR_MARK_SCORCH_BOSS_WU = 28;
export const FLOOR_MARK_SCORCH_FADE_S = 40;
export const FLOOR_MARK_SCORCH_AGED_ALPHA = 0.55;
export const FLOOR_MARK_WALL_SCORCH_RANGE_WU = 14;
export const FLOOR_MARK_WALL_SCORCH_SHARE = 0.7;

export const FLOOR_MARK_SCRAPE_MIN_SPEED_WU = 60;
export const FLOOR_MARK_SCRAPE_WIDTH_WU = 8;
export const FLOOR_MARK_SCRAPE_STEP_WU = 40;
export const FLOOR_MARK_SCRAPE_OBSTACLE_DIST_WU = 20;

// The Line reaches its amber at 0.55 (vfx.js load colour: cool to warm over 0..0.55).
export const FLOOR_MARK_GLOW_MIN_LOAD = 0.55;
export const FLOOR_MARK_GLOW_WIDTH_WU = 10;
export const FLOOR_MARK_GLOW_STEP_WU = 18;

export const FLOOR_MARK_SLAG_SIZE_WU = 60;
export const FLOOR_MARK_PRESS_DEFAULT_W = 48;
export const FLOOR_MARK_PRESS_DEFAULT_L = 92;

// A hull a torch or an incendiary burns down dies through its Burning status, and that kill event
// says only `cause: 'wasted'`, the label of every damage-over-time end (a corrosion too). In the
// Foundry that is the only fire there is: CX-181 ruled the hearth kills nothing. The floor learns
// which bodies are on fire from the combat bus, so a burn is told from a corrosion by the fire
// itself. No Burning lasts longer than 240 ticks, and one can come off a body without a word (Cryo
// puts it out): past this an entry is a burn that is over.
const BURNING_STATUS_ID = 'status_burning';
const CRYO_STATUS_ID = 'status_cryo_lock';
export const FLOOR_MARK_BURNING_MAX_LIFE_S = 4.5;

export const FLOOR_MARK_SHADOW_MIN_CHUNK_WU = 3;
export const FLOOR_MARK_SHADOW_MAX_DARKNESS = 0.55;
export const FLOOR_MARK_SHADOW_COLOR_HEX = 0x05070a;
export const FLOOR_MARK_SHADOW_MIN_SHEAR = 1.2;
export const FLOOR_MARK_SHADOW_MAX_SHEAR = 6.0;
export const FLOOR_MARK_SHADOW_MAX_LEN_MULT = 3.0;
export const FLOOR_MARK_SHADOW_EDGE_NEAR_WU = 2.0;
export const FLOOR_MARK_SHADOW_EDGE_TIP_WU = 8.0;
export const FLOOR_MARK_SHADOW_MAX_VEL_STRETCH = 0.40;
export const FLOOR_MARK_SHADOW_VEL_START_WU = 110;
export const FLOOR_MARK_SHADOW_VEL_FULL_WU = 440;

export const FLOOR_MARK_KIND = Object.freeze({
  scorch: 0,
  scrape: 1,
  dent: 2,
  glowTrail: 3,
  slagSplash: 4,
  pressPrint: 5,
  frost: 6,
});
export const FLOOR_MARK_KIND_NAMES = Object.freeze([
  'scorch', 'scrape', 'dent', 'glowTrail', 'slagSplash', 'pressPrint', 'frost',
]);
export const FLOOR_MARK_KIND_COUNT = FLOOR_MARK_KIND_NAMES.length;
export const FLOOR_MARK_SHAPES_PER_KIND = 6;

const MARK_Y_OFFSET = 0.10;
const SHADOW_Y_OFFSET = 0.16;
const PENDING_CAPACITY = 32;
const SCRAPE_TRACKER_CAPACITY = 64;
const THROWN_TRACK_TTL_S = 2.6;

// How far a mark's painted shape reaches inside its quad, as a share of the half-extent (the
// visible edge of the painted art, so a mark on the deck is the size the table gives).
export const FLOOR_MARK_SCORCH_FILL = 0.50;
export const FLOOR_MARK_DENT_FILL = 0.90;
export const FLOOR_MARK_SLAG_FILL = 0.60;
export const FLOOR_MARK_PRESS_FILL = 0.94;

// Footprint atlas: 64 slots, each a 112 px shape in an 8 px guard.
export const SHADOW_FOOTPRINT_PX = 112;
export const SHADOW_FOOTPRINT_SLOT_PX = 128;
export const SHADOW_FOOTPRINT_ATLAS_PX = 1024;
const SHADOW_FOOTPRINT_GUARD_PX = (SHADOW_FOOTPRINT_SLOT_PX - SHADOW_FOOTPRINT_PX) / 2;
const SHADOW_FOOTPRINT_PAD = 0.05;
const SHADOW_MAX_BUCKETS = 60;
const SHADOW_SWEEP_TAPS = 8;
const SHADOW_BUCKET_CAPACITY = 48;
const SHADOW_MAX_LOD = 3.8;
// An axis seen edge-on still lays this share of its footprint, so a flat hull lays a thin line.
const SHADOW_MIN_PLAN_SHARE = 0.08;
// The edge dissolve never exceeds this share of the body's own span: the full 8 WU for a
// 31 WU hull, proportionally less for a fighter or a rock, so none dissolves to nothing.
const SHADOW_BLUR_SPAN_SHARE = 0.25;
// An idle slice may spend this long measuring new kinds (after the first two), so a frame that
// precedes it is never held.
const SHADOW_MEASURE_SLICE_MS = 1.5;
// A bake is only started into a frame that still has this much idle time, and a slice stops
// baking past this length.
const SHADOW_BAKE_MIN_IDLE_MS = 2.5;
const SHADOW_SLICE_MS = 4;
// ...and before it has used up the frame's idle time: a slice that is still busy when the next
// frame is due makes that frame late.
const SHADOW_BAKE_KEEP_IDLE_MS = 1;
// Between frames a big model is drawn one leaf at a time, and the slice stops at its budget: what
// binding a geometry to the bake program for the first time costs is not known before it is done
// (a quarter of a millisecond for most of a ship's parts, a few for one of its big ones), so no
// group of leaves can be promised cheap. A ship's first bake then costs no frame more than the
// budget and its heaviest leaf, whatever its parts weigh.
// ...but never for longer than this. A kind that finds no quiet frame is baked anyway, once.
const SHADOW_BAKE_MAX_WAIT_MS = 300;

// A kind's shadows fade in over this long once its footprint is published. A hull is drawn before
// its kind is measured, so its shadow arrives a few frames later: a fade is a shadow settling, a
// full-strength outline appearing in one frame is a pop. On the run's own clock.
export const SHADOW_APPEAR_S = 0.15;
// A body where less light than this reaches the deck lays no quad: the shader would throw away
// every pixel of it (half a percent of darkening at most), and the chip would still shade them.
export const SHADOW_MIN_STRENGTH = 0.01;

const clockNow = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : 0); // one-clock: bake-budget and cost timers, not motion

const ATLAS_TILE_PX = 64;

const DEFAULT_KEY_LIGHT_X = FOUNDRY_LIGHT.keyOffset.x;
const DEFAULT_KEY_LIGHT_Y = FOUNDRY_LIGHT.keyOffset.y;
const DEFAULT_KEY_LIGHT_Z = FOUNDRY_LIGHT.keyOffset.z;

// ---- Pure helpers ------------------------------------------------------------------------------

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function finite(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0 || 1));
  return t * t * (3 - 2 * t);
}

export function resolveFloorMarkKind(kind) {
  if (typeof kind === 'number') {
    const n = kind | 0;
    return n >= 0 && n < FLOOR_MARK_KIND_COUNT ? n : 0;
  }
  if (typeof kind === 'string' && FLOOR_MARK_KIND[kind] !== undefined) return FLOOR_MARK_KIND[kind];
  return FLOOR_MARK_KIND.scorch;
}

/**
 * The table size for a ship class, or null when the class is not on the table. The class strings
 * are the ones live kill payloads carry (`victimClass` = data.shipClass, src/data): fighter and
 * drone hulls are the wasp-class smalls; gunship, frigate, guardian and freighter are the heavies;
 * capital is the boss tier ('boss'/'large' are victimClass aliases other readers already treat
 * as capital, and 'military' marks a heavy hull).
 */
export function knownScorchClassSize(shipClass) {
  switch (String(shipClass || '').toLowerCase()) {
    case 'fighter':
    case 'drone':
      return FLOOR_MARK_SCORCH_SMALL_WU;
    case 'gunship':
    case 'frigate':
    case 'guardian':
    case 'freighter':
    case 'military':
      return FLOOR_MARK_SCORCH_HEAVY_WU;
    case 'capital':
    case 'boss':
    case 'large':
      return FLOOR_MARK_SCORCH_BOSS_WU;
    default:
      return null;
  }
}

/**
 * Visible kill-scorch diameter (WU) for what died. A known class reads the table above; a body
 * with no class on record defaults by its radius, as wide as the body itself.
 */
export function scorchSizeForMass(shipClass, radius) {
  const known = knownScorchClassSize(shipClass);
  if (known !== null) return known;
  return clamp(finite(radius, 14) * 1.55, 8, 90) * 0.8 * 2;
}

/** True for the boss tier of the table above (capital, or its 'boss'/'large' aliases). */
export function isBossScorchClass(shipClass) {
  return knownScorchClassSize(shipClass) === FLOOR_MARK_SCORCH_BOSS_WU;
}

/**
 * The mark angle (deck atan2(z, x) convention, matching the mark vertex rotation) for a hit
 * direction `{x, z}` off a kill receipt's `presentation.direction`. A missing, zero or non-finite
 * direction falls back to `fallbackAngle` (the caller's deterministic angle), so a receipt
 * without a direction lays exactly the mark it always did.
 */
export function scorchDirectionAngle(direction, fallbackAngle = 0) {
  if (direction && Number.isFinite(direction.x) && Number.isFinite(direction.z)
    && Math.hypot(direction.x, direction.z) > 1e-8) {
    return Math.atan2(direction.z, direction.x);
  }
  // A null fallback stays null: the caller reads "no usable direction" and keeps its own angle.
  return fallbackAngle === null ? null : finite(fallbackAngle, 0);
}

/** Dent diameter (20..50 WU) mapped linearly from Heavy (6,000) to Massive (20,000+) momentum. */
export function dentSizeForMomentum(momentum) {
  const m = finite(momentum, 0);
  if (m < FLOOR_MARK_DENT_MIN_MOMENTUM) return 0;
  const t = clamp01((m - FLOOR_MARK_DENT_MIN_MOMENTUM)
    / (FLOOR_MARK_DENT_MASSIVE_MOMENTUM - FLOOR_MARK_DENT_MIN_MOMENTUM));
  return FLOOR_MARK_DENT_MIN_SIZE_WU + t * (FLOOR_MARK_DENT_MAX_SIZE_WU - FLOOR_MARK_DENT_MIN_SIZE_WU);
}

// Deterministic hash for shape selection and angles (never Math.random; presentation only).
function hashU32(seed) {
  let x = (seed >>> 0) || 0x9e3779b9;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
}

function hash01(seed) {
  return hashU32(seed) / 4294967296;
}

// ---- The hall, for marks that must match real floor furniture (hall-local, axis-aligned) -------

function solidHalfExtents(solid) {
  if (Number.isFinite(solid.halfX) && Number.isFinite(solid.halfZ)) return [solid.halfX, solid.halfZ];
  if (Number.isFinite(solid.halfWidth)) {
    // A wall plate runs along its side's axis.
    const side = solid.side ? FOUNDRY_HALL_SIDES[solid.side] : null;
    const depth = Number.isFinite(solid.halfDepth) ? solid.halfDepth : 24;
    return side && side.axis === 'x' ? [solid.halfWidth, depth] : [depth, solid.halfWidth];
  }
  return null;
}

/** Every solid foot on the deck: machines, press columns, wall plates. */
export const FOUNDRY_FLOOR_OBSTACLES = Object.freeze((() => {
  const out = [];
  const solids = FOUNDRY_LEVEL_PLAN && Array.isArray(FOUNDRY_LEVEL_PLAN.solids) ? FOUNDRY_LEVEL_PLAN.solids : [];
  for (const solid of solids) {
    if (!solid || !solid.local) continue;
    const half = solidHalfExtents(solid);
    if (!half) continue;
    out.push(Object.freeze({ x: solid.local.x, z: solid.local.z, hx: half[0], hz: half[1] }));
  }
  return out;
})());

/** Each press's throat as its own rectangle (hall-local, axis-aligned, already in hall axes). */
export const FOUNDRY_FLOOR_THROATS = Object.freeze(((FOUNDRY_LEVEL_PLAN && Array.isArray(FOUNDRY_LEVEL_PLAN.presses))
  ? FOUNDRY_LEVEL_PLAN.presses : []).map((press) => Object.freeze({
    id: press.id,
    x: press.local.x, z: press.local.z,
    hx: press.halfX, hz: press.halfZ,
  })));

/**
 * The hall's lamps, read from the light bake's own spec so both agree on where the light is:
 * the house floods and the low fires (hearth, smelters, presses). The door slit is directional
 * and stays with the stored field.
 */
export const FOUNDRY_FLOOR_LAMPS = Object.freeze((() => {
  try {
    const spec = buildFoundryLightBakeSpec(FOUNDRY_LEVEL_PLAN);
    const out = [];
    for (const lamp of spec.lamps || []) {
      if (lamp.layer === 2) continue;
      out.push(Object.freeze({
        x: lamp.x, z: lamp.z, radius: lamp.radius, strength: lamp.strength, fire: lamp.layer === 1,
      }));
    }
    return out;
  } catch (_) {
    return [];
  }
})());

// ---- Light at a point on the deck ----------------------------------------------------------------

/** True when the stored field has a shape that can answer for every point of the deck. */
function storedFieldCanAnswer(field) {
  if (!field) return false;
  if (typeof field.sample === 'function') return true;
  return !!(field.data && field.width > 0 && field.height > 0);
}

function readStoredLightField(field, x, z, target) {
  if (!field) return false;
  if (typeof field.sample === 'function') {
    field.sample(x, z, target);
  } else {
    const data = field.data;
    if (!data || !(field.width > 0 && field.height > 0)) return false;
    const col = Math.min(field.width - 1, Math.max(0, Math.floor(clamp01((x - field.minX) / ((field.maxX - field.minX) || 1)) * field.width)));
    const row = Math.min(field.height - 1, Math.max(0, Math.floor(clamp01((z - field.minZ) / ((field.maxZ - field.minZ) || 1)) * field.height)));
    const i = (row * field.width + col) * 4;
    const bytes = data instanceof Uint8Array || data instanceof Uint8ClampedArray;
    target.awayX = bytes ? data[i] / 127.5 - 1 : data[i];
    target.awayZ = bytes ? data[i + 1] / 127.5 - 1 : data[i + 1];
    target.strength = clamp01(bytes ? data[i + 2] / 255 : data[i + 2]);
    target.shear = clamp(bytes
      ? FLOOR_MARK_SHADOW_MIN_SHEAR + (data[i + 3] / 255) * (FLOOR_MARK_SHADOW_MAX_SHEAR - FLOOR_MARK_SHADOW_MIN_SHEAR)
      : data[i + 3], FLOOR_MARK_SHADOW_MIN_SHEAR, FLOOR_MARK_SHADOW_MAX_SHEAR);
  }
  target.strength = clamp01(finite(target.strength, 0));
  if ('lamp' in target) target.lamp = clamp(0.3 + 0.7 * target.strength, 0.3, 1);
  return true;
}

// The strongest flood and the strongest low fire in reach of a deck point, weighted exactly as the
// light bake weights them (strength x the square of the light remaining at this distance). Module
// scratch: the walk is synchronous and never re-entered.
const LAMP_WALK = {
  houseX: 0, houseZ: 0, houseW: 0, fireX: 0, fireZ: 0, fireW: 0, fireShear: FLOOR_MARK_SHADOW_MIN_SHEAR,
};
const NO_LAMPS = [];

/** Walk `lamps` for the deck point (x, z). Floods are visited only when asked for. */
function walkLamps(lamps, x, z, withFloods) {
  const w = LAMP_WALK;
  w.houseX = 0;
  w.houseZ = 0;
  w.houseW = 0;
  w.fireX = 0;
  w.fireZ = 0;
  w.fireW = 0;
  w.fireShear = FLOOR_MARK_SHADOW_MIN_SHEAR;
  for (let i = 0; i < lamps.length; i++) {
    const lamp = lamps[i];
    const fire = !!lamp.fire;
    if (!fire && !withFloods) continue;
    const dx = x - lamp.x;
    const dz = z - lamp.z;
    const remaining = 1 - (dx * dx + dz * dz) / (lamp.radius * lamp.radius);
    if (!(remaining > 0)) continue;
    const weight = lamp.strength * remaining * remaining * (fire ? 1.25 : 1);
    if (fire) {
      if (weight > w.fireW) {
        w.fireW = weight;
        w.fireX = dx;
        w.fireZ = dz;
        w.fireShear = clamp(Math.hypot(dx, dz) / 18, FLOOR_MARK_SHADOW_MIN_SHEAR, FLOOR_MARK_SHADOW_MAX_SHEAR);
      }
    } else if (weight > w.houseW) {
      w.houseW = weight;
      w.houseX = dx;
      w.houseZ = dz;
    }
  }
  const houseLen = Math.hypot(w.houseX, w.houseZ);
  if (houseLen > 1e-4) { w.houseX /= houseLen; w.houseZ /= houseLen; } else { w.houseW = 0; }
  const fireLen = Math.hypot(w.fireX, w.fireZ);
  if (fireLen > 1e-4) { w.fireX /= fireLen; w.fireZ /= fireLen; } else { w.fireW = 0; }
}

/**
 * Where a shadow points at hall-local (x, z), how far it is laid, and how strong the light is there.
 * Writes `{ awayX, awayZ, shear, strength }` into `out` and returns it (`lamp` too, when `out` has it).
 *
 * CX-181 §4.3 seam, in order:
 *   1. `field` — the hall's stored light-direction field: `{ sample(x, z, out) }`, or a grid
 *      `{ width, height, minX, maxX, minZ, maxZ, data }` with 4 channels per texel
 *      (awayX, awayZ, strength, shear). It decides direction and strength; an invalid texel has
 *      strength 0 and lays no shadow. It carries no elevation, so of the hall's lamps only its low
 *      fires are still visited, to lengthen a shadow in their reach (shear up to 6); a flood lays 1.2.
 *   2. `lamps` — the hall's lamps, for a deck the field cannot answer for: the lamp whose light
 *      reaches furthest decides the direction, and the light reaching the deck decides the strength.
 *   3. The key light's direction, for any deck without a field and without lamps.
 */
export function sampleLightDirectionField(field, x, z, keyLightDir, out, lamps = null) {
  const target = out || { awayX: 0, awayZ: 1, shear: FLOOR_MARK_SHADOW_MIN_SHEAR, strength: 1 };
  const kx = finite(keyLightDir && keyLightDir.x, DEFAULT_KEY_LIGHT_X);
  const ky = Math.max(1, finite(keyLightDir && keyLightDir.y, DEFAULT_KEY_LIGHT_Y));
  const kz = finite(keyLightDir && keyLightDir.z, DEFAULT_KEY_LIGHT_Z);
  const keyHoriz = Math.hypot(kx, kz);
  let keyX = 0;
  let keyZ = 1;
  let keyShear = FLOOR_MARK_SHADOW_MIN_SHEAR;
  if (keyHoriz > 1e-4) {
    keyX = -kx / keyHoriz;
    keyZ = -kz / keyHoriz;
    keyShear = clamp(keyHoriz / ky, FLOOR_MARK_SHADOW_MIN_SHEAR, FLOOR_MARK_SHADOW_MAX_SHEAR);
  }
  const lampList = lamps && lamps.length > 0 ? lamps : null;

  if (field != null && readStoredLightField(field, x, z, target)) {
    const len = Math.hypot(finite(target.awayX), finite(target.awayZ));
    if (len > 1e-5) {
      target.awayX /= len;
      target.awayZ /= len;
    } else {
      target.awayX = keyX;
      target.awayZ = keyZ;
    }
    // The field stores no elevation: a low fire in reach still decides how far the shadow is laid.
    // The floods are not visited: the field has already said where the light comes from.
    let lampShear = FLOOR_MARK_SHADOW_MIN_SHEAR;
    if (lampList) {
      walkLamps(lampList, x, z, false);
      lampShear = FLOOR_MARK_SHADOW_MIN_SHEAR
        + (LAMP_WALK.fireShear - FLOOR_MARK_SHADOW_MIN_SHEAR) * smoothstep(0.04, 0.45, LAMP_WALK.fireW);
    }
    target.shear = Math.max(clamp(finite(target.shear, FLOOR_MARK_SHADOW_MIN_SHEAR), FLOOR_MARK_SHADOW_MIN_SHEAR, FLOOR_MARK_SHADOW_MAX_SHEAR), lampShear);
    return target;
  }

  // No field, or one that cannot answer here: the lamps own the deck. Always walked, even when
  // there are none, so the scratch never carries an earlier point's lamps into this one.
  walkLamps(lampList || NO_LAMPS, x, z, true);
  const houseX = LAMP_WALK.houseX;
  const houseZ = LAMP_WALK.houseZ;
  const houseW = LAMP_WALK.houseW;
  const fireX = LAMP_WALK.fireX;
  const fireZ = LAMP_WALK.fireZ;
  const fireW = LAMP_WALK.fireW;
  const lampW = clamp01(houseW + fireW);
  const fireOwn = smoothstep(0.04, 0.45, fireW);
  const lampShear = FLOOR_MARK_SHADOW_MIN_SHEAR + (LAMP_WALK.fireShear - FLOOR_MARK_SHADOW_MIN_SHEAR) * fireOwn;

  let dirX = keyX * (1 - lampW);
  let dirZ = keyZ * (1 - lampW);
  dirX += houseX * houseW + fireX * fireW;
  dirZ += houseZ * houseW + fireZ * fireW;
  const len = Math.hypot(dirX, dirZ);
  if (len > 1e-5) {
    target.awayX = dirX / len;
    target.awayZ = dirZ / len;
  } else {
    target.awayX = keyX;
    target.awayZ = keyZ;
  }
  target.shear = Math.max(lampShear, keyShear * (1 - lampW));
  // With lamps on the deck the shadow is as strong as the light that reaches it; with none, the key
  // light owns the deck and lays its full 55%.
  target.strength = lampList ? 0.42 + 0.58 * Math.sqrt(lampW) : 1;
  if ('lamp' in target) target.lamp = lampList ? clamp(0.3 + 0.7 * Math.sqrt(lampW), 0.3, 1) : 1;
  return target;
}

// ---- Part 2: the 512-mark ring (zero allocation after init) --------------------------------------

export class FloorMarkRing {
  constructor(capacity = FLOOR_MARK_CAPACITY) {
    const cap = Math.max(1, capacity | 0);
    this.capacity = cap;
    this.activeCount = 0;
    this.writeHead = 0;
    this.serial = 0;
    this.reusedCount = 0;
    // Which slots changed since the ring was last written to the GPU. The ring's own writes flag
    // only the slots they touched; `dirty` set from outside means "any slot may have changed".
    this.fullSync = true;
    this._dirty = false;
    this.changedFlag = new Uint8Array(cap);
    this.changedList = new Uint16Array(cap);
    this.changedCount = 0;
    this.syncedVisible = new Uint8Array(cap);

    this.active = new Uint8Array(cap);
    this.kind = new Uint8Array(cap);
    this.shape = new Uint8Array(cap);
    this.retiring = new Uint8Array(cap);
    this.worldX = new Float64Array(cap);
    this.worldZ = new Float64Array(cap);
    this.sizeX = new Float32Array(cap);
    this.sizeZ = new Float32Array(cap);
    this.angle = new Float32Array(cap);
    this.heat0 = new Float32Array(cap);
    this.age = new Float32Array(cap);
    this.retireElapsed = new Float32Array(cap);
    this.retireSpan = new Float32Array(cap).fill(FLOOR_MARK_RETIRE_FADE_S);
    this.birthOrder = new Uint32Array(cap);
    this.hero = new Uint8Array(cap);

    this._pendCap = PENDING_CAPACITY;
    this._pendKind = new Uint8Array(PENDING_CAPACITY);
    this._pendX = new Float64Array(PENDING_CAPACITY);
    this._pendZ = new Float64Array(PENDING_CAPACITY);
    this._pendSizeX = new Float32Array(PENDING_CAPACITY);
    this._pendSizeZ = new Float32Array(PENDING_CAPACITY);
    this._pendAngle = new Float32Array(PENDING_CAPACITY);
    this._pendHeat = new Float32Array(PENDING_CAPACITY);
    this._pendHead = 0;
    this._pendTail = 0;
    this._pendCount = 0;
  }

  /** True when something changed since the ring was last written out. Setting it from outside asks for every slot to be written. */
  get dirty() { return this._dirty; }
  set dirty(value) {
    this._dirty = value === true;
    if (this._dirty) this.fullSync = true;
  }

  /** Flag slot `i` as changed: its instance is rewritten once, on the next sync. */
  _touch(i) {
    if (this.changedFlag[i] === 1) return;
    this.changedFlag[i] = 1;
    this.changedList[this.changedCount] = i;
    this.changedCount += 1;
    this._dirty = true;
  }

  clear() {
    this.active.fill(0);
    this.retiring.fill(0);
    this.age.fill(0);
    this.retireElapsed.fill(0);
    this.birthOrder.fill(0);
    this.changedFlag.fill(0);
    this.changedCount = 0;
    this.syncedVisible.fill(0);
    this.activeCount = 0;
    this.writeHead = 0;
    this._pendHead = 0;
    this._pendTail = 0;
    this._pendCount = 0;
    this._dirty = true;
    this.fullSync = true;
  }

  /**
   * Lay a mark from a real sim event: add(kind, x, z, size, angle, heat[, sizeAcross]).
   * `size` runs along `angle`, `sizeAcross` at right angles (defaults to `size`).
   * Returns the slot laid into, or -1 when the ring is full and the mark waits for a fade.
   */
  add(kindInput, x, z, size, angle = 0, heat = 0, sizeZ = size, hero = false) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return -1;
    const w = finite(size, 16);
    const across = finite(sizeZ, w);
    if (!(w > 0) || !(across > 0)) return -1;

    const k = resolveFloorMarkKind(kindInput);
    const ang = finite(angle, 0);
    const h0 = clamp01(finite(heat, defaultHeatForKind(k)));

    if (this.activeCount < this.capacity) {
      const slot = this._findFreeSlot();
      if (slot >= 0) {
        this._writeSlot(slot, k, x, z, w, across, ang, h0, hero);
        this.activeCount += 1;
        return slot;
      }
    }

    // Frost must start with the burst, so it skips the retirement queue.
    if (k === FLOOR_MARK_KIND.frost) return -1;
    const finished = this._findFinishedRetiringSlot();
    if (finished >= 0) {
      this._writeSlot(finished, k, x, z, w, across, ang, h0, hero);
      this.reusedCount += 1;
      return finished;
    }

    // Lay a kill scar on the blow, even under a full hall of ambient marks.
    // Only a newer kill may replace another kill before its natural retirement.
    if (hero) {
      const slot = this._oldestSlot(true);
      if (slot < 0) return -1;
      this._writeSlot(slot, k, x, z, w, across, ang, h0, true);
      this.reusedCount++;
      return slot;
    }
    if (this._beginRetireOldest() < 0 && !this.fadingCount()) return -1;
    if (this._pendCount >= this._pendCap) {
      this._pendHead = (this._pendHead + 1) % this._pendCap;
      this._pendCount -= 1;
    }
    const pi = this._pendTail;
    this._pendKind[pi] = k;
    this._pendX[pi] = x;
    this._pendZ[pi] = z;
    this._pendSizeX[pi] = w;
    this._pendSizeZ[pi] = across;
    this._pendAngle[pi] = ang;
    this._pendHeat[pi] = h0;
    this._pendTail = (this._pendTail + 1) % this._pendCap;
    this._pendCount += 1;
    this._dirty = true;
    return -1;
  }

  /**
   * Take back a mark laid this same instant, before it has been shown: for when a truer event
   * arrives right after it (a body the jaws closed on was crushed; it did not burn).
   */
  release(i) {
    if (!(i >= 0) || i >= this.capacity || this.active[i] !== 1 || this.age[i] > 0 || this.retiring[i] === 1) return false;
    this.active[i] = 0;
    this.activeCount = Math.max(0, this.activeCount - 1);
    this._touch(i);
    return true;
  }

  /** Advance ages, cooling and 2 s retirement fades. Returns true when any mark's look changed. */
  step(dt) {
    if (this.activeCount === 0 && this._pendCount === 0) return false;
    const stepDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (stepDt <= 0 && this._pendCount === 0) return false;
    let changed = false;
    const cap = this.capacity;

    for (let i = 0; i < cap; i++) {
      if (this.active[i] === 0) continue;
      const prevAge = this.age[i];
      const age = prevAge + stepDt;
      this.age[i] = age;
      if (prevAge === age) continue;
      const k = this.kind[i];
      if ((k === FLOOR_MARK_KIND.slagSplash && prevAge < FLOOR_MARK_SLAG_COOL_S)
        || (k === FLOOR_MARK_KIND.pressPrint && prevAge < FLOOR_MARK_PRESS_GLOW_S)
        || (k === FLOOR_MARK_KIND.glowTrail && prevAge < FLOOR_MARK_GLOW_TRAIL_S)
        || k === FLOOR_MARK_KIND.frost) {
        // Cooling: its instance changes every step until it is cold.
        this._touch(i);
        changed = true;
      }
      // A settling scorch's alpha eases over 40 s: refresh it a few times a second while it
      // settles (the steps are far too small to see), then leave it settled at its floor.
      if (k === FLOOR_MARK_KIND.scorch && this.retiring[i] !== 1 && prevAge < FLOOR_MARK_SCORCH_FADE_S
        && Math.floor(prevAge / 2) !== Math.floor(age / 2)) {
        this._touch(i);
        changed = true;
      }
      let retireStep = stepDt;
      const retireAt = POOL_CAPS.decals.maxAgeSec - FLOOR_MARK_RETIRE_FADE_S;
      if (this.retiring[i] !== 1 && age >= retireAt) {
        this.retireSlot(i, FLOOR_MARK_RETIRE_FADE_S);
        retireStep = Math.max(0, age - retireAt);
      }
      const frostExpired = k === FLOOR_MARK_KIND.frost && age >= FROST_LIFE_S;
      if (this.retiring[i] === 1 || frostExpired) {
        this.retireElapsed[i] += retireStep;
        this._touch(i);
        changed = true;
        if (frostExpired || this.retireElapsed[i] >= this.retireSpan[i]) {
          if (this._pendCount > 0) {
            const pi = this._pendHead;
            this._pendHead = (this._pendHead + 1) % this._pendCap;
            this._pendCount -= 1;
            this._writeSlot(i, this._pendKind[pi], this._pendX[pi], this._pendZ[pi],
              this._pendSizeX[pi], this._pendSizeZ[pi], this._pendAngle[pi], this._pendHeat[pi]);
            this.reusedCount += 1;
          } else {
            this.active[i] = 0;
            this.retiring[i] = 0;
            this.retireElapsed[i] = 0;
            this.activeCount = Math.max(0, this.activeCount - 1);
          }
        }
      }
    }

    if (this._pendCount > 0) {
      let retiringCount = 0;
      for (let i = 0; i < cap; i++) {
        if (this.active[i] === 1 && this.retiring[i] === 1) retiringCount += 1;
      }
      while (retiringCount < this._pendCount) {
        if (this._beginRetireOldest() < 0) break;
        retiringCount += 1;
        changed = true;
      }
    }

    if (changed) this._dirty = true;
    return changed;
  }

  /** The look of slot `i` right now, written into `out` (allocation-free). */
  computeSlotVisual(i, out) {
    const target = out || {
      active: false, kind: 0, shape: 0, alpha: 0, heat: 0, steelMix: 0,
      worldX: 0, worldZ: 0, sizeX: 0, sizeZ: 0, angle: 0, retiring: false,
    };
    if (i < 0 || i >= this.capacity || this.active[i] === 0) {
      target.active = false;
      target.alpha = 0;
      target.heat = 0;
      target.steelMix = 0;
      target.retiring = false;
      return target;
    }

    const k = this.kind[i];
    const age = this.age[i];
    const h0 = this.heat0[i];
    let alpha = this.retiring[i] === 1 ? clamp01(1.0 - this.retireElapsed[i] / this.retireSpan[i]) : 1.0;

    let heat = 0;
    let steelMix = 0;
    // A scorch is soot from its first frame and never glows: only slag, the glow trail and the
    // press rim carry heat.
    if (k === FLOOR_MARK_KIND.scorch) {
      steelMix = 0;
      // The room keeps the story: a settled scorch eases to 55% by 40 s and never below it.
      // The easing multiplies the retirement fade too, so an aged mark begins retiring from its
      // settled 55% instead of flashing back to full black; a retiring mark still ends at zero.
      alpha *= 1 - (1 - FLOOR_MARK_SCORCH_AGED_ALPHA) * clamp01(age / FLOOR_MARK_SCORCH_FADE_S);
    } else if (k === FLOOR_MARK_KIND.scrape) {
      steelMix = 1.0;
    } else if (k === FLOOR_MARK_KIND.dent) {
      steelMix = 1.0;
    } else if (k === FLOOR_MARK_KIND.glowTrail) {
      // Orange-white to dull red for 1.2 s, then a faint scrape for the rest of the run.
      if (age < FLOOR_MARK_GLOW_TRAIL_S) {
        const rem = 1.0 - age / FLOOR_MARK_GLOW_TRAIL_S;
        heat = h0 * rem * Math.sqrt(rem);
        alpha *= 1.0 - 0.45 * smoothstep(0.75, 1.0, 1.0 - rem);
      } else {
        alpha *= 0.55;
      }
      steelMix = 0.55;
    } else if (k === FLOOR_MARK_KIND.slagSplash) {
      if (age < FLOOR_MARK_SLAG_COOL_S) {
        const rem = 1.0 - age / FLOOR_MARK_SLAG_COOL_S;
        heat = h0 * rem * Math.sqrt(rem);
      }
    } else if (k === FLOOR_MARK_KIND.pressPrint) {
      if (age < FLOOR_MARK_PRESS_GLOW_S) {
        const rem = 1.0 - age / FLOOR_MARK_PRESS_GLOW_S;
        heat = h0 * rem * Math.sqrt(rem);
      }
      steelMix = 1.0;
    }

    if (k === FLOOR_MARK_KIND.frost) {
      alpha *= smoothstep(0, 0.10, age) * (1 - smoothstep(0.4, FROST_LIFE_S, age));
    }

    target.active = true;
    target.kind = k;
    target.shape = this.shape[i];
    target.alpha = alpha;
    target.heat = heat;
    target.steelMix = steelMix;
    target.worldX = this.worldX[i];
    target.worldZ = this.worldZ[i];
    target.sizeX = this.sizeX[i];
    target.sizeZ = this.sizeZ[i];
    target.angle = this.angle[i];
    target.retiring = this.retiring[i] === 1;
    return target;
  }

  _findFreeSlot() {
    const cap = this.capacity;
    for (let step = 0; step < cap; step++) {
      const idx = (this.writeHead + step) % cap;
      if (this.active[idx] === 0) {
        this.writeHead = (idx + 1) % cap;
        return idx;
      }
    }
    return -1;
  }

  _findFinishedRetiringSlot() {
    const cap = this.capacity;
    for (let i = 0; i < cap; i++) {
      if (this.active[i] === 1 && this.retiring[i] === 1 && this.retireElapsed[i] >= this.retireSpan[i]) return i;
    }
    return -1;
  }

  /** Start fading one live mark out over `spanS` seconds. False when it is not a live, steady mark. */
  retireSlot(i, spanS = FLOOR_MARK_RETIRE_FADE_S) {
    if (!(i >= 0) || i >= this.capacity || this.active[i] !== 1 || this.retiring[i] === 1) return false;
    this.retiring[i] = 1;
    this.retireElapsed[i] = 0;
    this.retireSpan[i] = spanS > 0 ? spanS : FLOOR_MARK_RETIRE_FADE_S;
    this._touch(i);
    return true;
  }

  /** Take a fading mark off the floor now. Left to finish on the next step when a queued mark waits for its slot. */
  cutShortSlot(i) {
    if (!(i >= 0) || i >= this.capacity || this.active[i] !== 1 || this.retiring[i] !== 1) return false;
    if (this._pendCount > 0) {
      this.retireElapsed[i] = this.retireSpan[i];
      return true;
    }
    this.active[i] = 0;
    this.retiring[i] = 0;
    this.retireElapsed[i] = 0;
    this.activeCount = Math.max(0, this.activeCount - 1);
    this._touch(i);
    return true;
  }

  /** How far a fading mark has faded, 0 to 1; 0 for a mark that is not fading. */
  fadeFraction(i) {
    if (!(i >= 0) || i >= this.capacity || this.active[i] !== 1 || this.retiring[i] !== 1) return 0;
    return Math.min(1, this.retireElapsed[i] / (this.retireSpan[i] || 1));
  }

  /** Fades with less time left than slot `i`: the ones nearer to finishing, which serve the queue first. */
  fadesNearerDone(i) {
    const left = (this.retireSpan[i] || 1) - this.retireElapsed[i];
    let n = 0;
    for (let k = 0; k < this.capacity; k++) {
      if (k === i || this.active[k] !== 1 || this.retiring[k] !== 1) continue;
      if ((this.retireSpan[k] || 1) - this.retireElapsed[k] < left) n++;
    }
    return n;
  }

  /**
   * Take the most-faded fading mark off the floor now, if it has faded at least `minFrac` and is not one of the
   * `spare` fades nearest to finishing (those free slots for the queued marks). The slot, or -1.
   */
  cutShortMostFaded(minFrac = 0, spare = 0) {
    let best = -1;
    let bestFrac = -1;
    for (let i = 0; i < this.capacity; i++) {
      if (this.active[i] !== 1 || this.retiring[i] !== 1) continue;
      const frac = this.retireElapsed[i] / (this.retireSpan[i] || 1);
      if (frac < minFrac || frac <= bestFrac) continue;
      if (spare > 0 && this.fadesNearerDone(i) < spare) continue;
      bestFrac = frac;
      best = i;
    }
    return best >= 0 && this.cutShortSlot(best) ? best : -1;
  }

  /** How many marks are fading right now. */
  fadingCount() {
    let n = 0;
    for (let i = 0; i < this.capacity; i++) if (this.active[i] === 1 && this.retiring[i] === 1) n++;
    return n;
  }

  _oldestSlot(forKill) {
    let best = -1;
    for (let i = 0; i < this.capacity; i++) {
      if (!this.active[i] || (!forKill && (this.hero[i] || this.retiring[i]))) continue;
      if (best < 0 || this.hero[i] < this.hero[best]
        || (this.hero[i] === this.hero[best] && this.birthOrder[i] < this.birthOrder[best])) best = i;
    }
    return best;
  }

  _beginRetireOldest(spanS = FLOOR_MARK_RETIRE_FADE_S) {
    const bestIdx = this._oldestSlot(false);
    if (bestIdx >= 0) {
      this.retiring[bestIdx] = 1;
      this.retireElapsed[bestIdx] = 0;
      this.retireSpan[bestIdx] = spanS;
      this._touch(bestIdx);
    }
    return bestIdx;
  }

  _writeSlot(slot, k, x, z, w, across, ang, h0, hero = false) {
    this.hero[slot] = hero ? 1 : 0;
    this.serial = (this.serial + 1) >>> 0;
    this.active[slot] = 1;
    this.kind[slot] = k;
    this.shape[slot] = hashU32(this.serial * 2654435761 + k * 97 + slot * 13) % FLOOR_MARK_SHAPES_PER_KIND;
    this.retiring[slot] = 0;
    this.retireElapsed[slot] = 0;
    this.retireSpan[slot] = FLOOR_MARK_RETIRE_FADE_S;
    this.worldX[slot] = x;
    this.worldZ[slot] = z;
    this.sizeX[slot] = w;
    this.sizeZ[slot] = across;
    this.angle[slot] = ang;
    this.heat0[slot] = h0;
    this.age[slot] = 0;
    this.birthOrder[slot] = this.serial;
    this._touch(slot);
  }
}

function defaultHeatForKind(kind) {
  return kind === FLOOR_MARK_KIND.scrape || kind === FLOOR_MARK_KIND.dent || kind === FLOOR_MARK_KIND.scorch ? 0 : 1;
}

// ---- The mark atlas: 6 kinds x 6 shapes, baked from code in small slices -------------------------

// Smooth blobby noise on a tiny grid: cheap enough to bake between frames, organic enough that no
// two marks look stamped from one texture.
function makeNoise(seed, cells) {
  const n = cells + 1;
  const grid = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) grid[i] = hash01(seed + Math.imul(i, 7919));
  return (u, v) => {
    const fx = u * cells;
    const fy = v * cells;
    const x0 = Math.min(cells - 1, fx | 0);
    const y0 = Math.min(cells - 1, fy | 0);
    let tx = fx - x0;
    let ty = fy - y0;
    tx = tx * tx * (3 - 2 * tx);
    ty = ty * ty * (3 - 2 * ty);
    const a = grid[y0 * n + x0];
    const b = grid[y0 * n + x0 + 1];
    const c = grid[(y0 + 1) * n + x0];
    const d = grid[(y0 + 1) * n + x0 + 1];
    return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
  };
}

const TAU = Math.PI * 2;

/**
 * Paint the six shapes of one kind into `data` (RGBA, 6 x 6 tiles of `tilePx`, one row per kind).
 * Channels: R dark stain, G bare steel, B hot (molten slag, glowing rim, hot trail), A coverage.
 * Coordinates run -1..1 across a tile; the mark's nominal extent is 1.
 * `onlyVariant` paints just that one of the six shapes (the idle slices paint a shape at a time).
 */
export function paintFloorMarkKind(kind, data, tilePx = ATLAS_TILE_PX, onlyVariant = -1) {
  const size = tilePx * FLOOR_MARK_SHAPES_PER_KIND;
  const N = tilePx;
  const inv = 2 / N;
  for (let variant = 0; variant < FLOOR_MARK_SHAPES_PER_KIND; variant++) {
    if (onlyVariant >= 0 && variant !== onlyVariant) continue;
    const seed = (kind * 7919 + variant * 104729 + 1337) >>> 0;
    const n1 = makeNoise(seed + 11, 3);
    const n2 = makeNoise(seed + 977, 7);
    const phase = hash01(seed + 17) * TAU;
    const ox = variant * tilePx;
    const oy = kind * tilePx;
    const cosP = Math.cos(phase);
    const sinP = Math.sin(phase);

    if (kind === FLOOR_MARK_KIND.scorch) {
      // A burn: a dense brown-black heart inside a softer soot halo, with an asymmetric, ragged
      // fringe, two thin splatter rays and one long scratch along the tile axis. It is cold:
      // nothing here outshines the lamp pool.
      const spokes = 5 + (variant % 4);
      const n3 = makeNoise(seed + 3313, 13);
      const skewPhase = hash01(seed + 23) * TAU;
      const rayA = hash01(seed + 61) * TAU;
      const rayB = rayA + 1.7 + hash01(seed + 62) * 1.6;
      const cosA = Math.cos(-3 * rayA);
      const sinA = Math.sin(-3 * rayA);
      const cosB = Math.cos(-3 * rayB);
      const sinB = Math.sin(-3 * rayB);
      for (let py = 0; py < N; py++) {
        const dy = (py + 0.5) * inv - 1;
        for (let px = 0; px < N; px++) {
          const dx = (px + 0.5) * inv - 1;
          const u = (px + 0.5) / N;
          const v = (py + 0.5) / N;
          const dist = Math.hypot(dx, dy);
          const ang = Math.atan2(dy, dx);
          const n = n1(u, v);
          const wob = n2(u, v) - 0.5;
          const rag = n3(u, v) - 0.5;
          const lobe = 0.5 + 0.5 * Math.cos(spokes * ang + phase + (n - 0.5) * 2.6);
          const skew = Math.cos(2 * ang + skewPhase);
          const reach = 0.54 + 0.12 * lobe + 0.06 * skew + 0.10 * wob + 0.07 * rag;
          const halo = 1 - smoothstep(reach - 0.22, reach + 0.02, dist + wob * 0.12);
          const coreReach = reach * 0.62;
          const dense = 1 - smoothstep(coreReach - 0.10, coreReach + 0.06, dist + wob * 0.14 + rag * 0.1);
          const rayReach = 1 - smoothstep(0.62, 0.98, dist);
          const ray = Math.max(
            Math.pow(Math.max(0, Math.cos(3 * ang) * cosA - Math.sin(3 * ang) * sinA), 70),
            Math.pow(Math.max(0, Math.cos(3 * ang) * cosB - Math.sin(3 * ang) * sinB), 70),
          ) * rayReach * (0.35 + 0.3 * n2(u * 0.7, v * 0.7));
          // The long scratch: a thin dark tear along the tile's long axis (+x), running past the
          // halo to the tile edge so its ends show beyond the disc. A mark's ring angle rotates
          // the whole tile, so a boss kill laid at the hit direction's angle leaves the scratch
          // lying along the blow (SHIFT-25); other scorches keep their deterministic angle.
          const scratchCentre = 0.02 * Math.sin(dx * 5.0 + phase);
          const scratchDist = Math.abs(dy - scratchCentre);
          const scratchAlong = 1 - smoothstep(0.78, 0.98, Math.abs(dx));
          const scratch = (1 - smoothstep(0.012, 0.042, scratchDist)) * scratchAlong
            * (0.72 + 0.28 * n2(u * 0.8, v * 0.8));
          const dark = Math.max(halo * (0.6 + 0.3 * n), dense * (0.92 + 0.08 * n), ray * 0.5, scratch * 0.85);
          const o = ((oy + py) * size + (ox + px)) * 4;
          data[o] = clamp01(dark) * 255;
          data[o + 1] = 0;
          data[o + 2] = 0;
          data[o + 3] = clamp01(Math.max(halo, ray, scratch * 0.9)) * 255;
        }
      }
      continue;
    }

    if (kind === FLOOR_MARK_KIND.scrape || kind === FLOOR_MARK_KIND.glowTrail) {
      // Long, straight interrupted scratches (bare steel) with a faint haze; the glow trail adds a
      // hot core. Each mark is one segment of a body's path, so the lines run true along the tile.
      const glow = kind === FLOOR_MARK_KIND.glowTrail;
      const offsets = glow ? [-0.30, 0.34] : [-0.5, 0.02, 0.46];
      const widths = glow ? [0.11, 0.09] : [0.10, 0.15, 0.09];
      const weights = glow ? [0.7, 0.55] : [0.6, 1, 0.7];
      const taperEnd = glow ? 0.62 : 0.74;
      const lines = offsets.length;
      for (let py = 0; py < N; py++) {
        const dy = (py + 0.5) * inv - 1;
        for (let px = 0; px < N; px++) {
          const dx = (px + 0.5) * inv - 1;
          const u = (px + 0.5) / N;
          const v = (py + 0.5) / N;
          const taper = 1 - smoothstep(taperEnd, 0.98, Math.abs(dx));
          let steel = 0;
          for (let l = 0; l < lines; l++) {
            const wave = 0.012 * Math.sin(dx * 4.0 + l * 2.1 + phase);
            const dLine = Math.abs(dy - offsets[l] - wave);
            const broken = 0.25 + 0.75 * smoothstep(0.25, 0.62, n2(u * 0.9 + l * 0.37, v));
            const w = widths[l];
            const line = (1 - smoothstep(w * 0.25, w, dLine)) * weights[l] * taper * broken;
            if (line > steel) steel = line;
          }
          const haze = (1 - smoothstep(0.40, 0.96, Math.abs(dy))) * taper;
          const o = ((oy + py) * size + (ox + px)) * 4;
          if (glow) {
            const core = Math.exp(-(dy * dy) / 0.0225);
            const sheath = Math.exp(-(dy * dy) / 0.30) * taper;
            const hot = Math.min(1, core * 0.95 + sheath * 0.5) * (0.82 + 0.18 * n1(u, v));
            data[o] = 0;
            data[o + 1] = clamp01(steel * 0.85) * 255;
            data[o + 2] = clamp01(hot) * 255;
            data[o + 3] = clamp01(Math.max(sheath, steel)) * 255;
          } else {
            const grime = (1 - smoothstep(0.05, 0.40, Math.abs(dy))) * taper * 0.16 * n2(u * 0.5, v * 0.5);
            data[o] = clamp01(haze * 0.10 + grime) * 255;
            data[o + 1] = clamp01(steel * (0.7 + 0.3 * n1(u, v))) * 255;
            data[o + 2] = 0;
            data[o + 3] = clamp01(Math.max(steel, haze * 0.5)) * 255;
          }
        }
      }
      continue;
    }

    if (kind === FLOOR_MARK_KIND.dent) {
      // An elliptical dish: shaded on the side toward the light, one bright lip on the far side,
      // two or three hairline cracks. Local +45 degrees points away from the light.
      const aspect = 0.84 + hash01(seed + 31) * 0.14;
      const cracks = 2 + (variant % 3);
      for (let py = 0; py < N; py++) {
        const dy = (py + 0.5) * inv - 1;
        for (let px = 0; px < N; px++) {
          const dx = (px + 0.5) * inv - 1;
          const u = (px + 0.5) / N;
          const v = (py + 0.5) / N;
          const n = n1(u, v);
          const dist = Math.hypot(dx, dy);
          const ang = Math.atan2(dy, dx);
          const d = Math.hypot(dx * aspect, dy / aspect) * (1 + 0.05 * (n - 0.5));
          const dish = 1 - smoothstep(0.30, 0.95, d);
          const t = dist > 1e-4 ? (dx + dy) / (1.41421356 * dist) : 1;
          const toward = smoothstep(0.2, -0.9, t);
          const away = smoothstep(0.35, 0.95, t);
          const rim = smoothstep(0.78, 0.90, d) * (1 - smoothstep(0.905, 0.965, d));
          const crackAng = Math.abs(Math.cos(ang * cracks + phase));
          const crack = Math.pow(crackAng, 160) * smoothstep(0.5, 0.85, d) * (1 - smoothstep(0.9, 0.96, d));
          const dark = Math.min(1, dish * (0.22 + 0.46 * toward) + rim * toward * 0.4 + crack * 0.5);
          const bright = Math.min(1, rim * away * 0.95 + crack * away * 0.45);
          const o = ((oy + py) * size + (ox + px)) * 4;
          data[o] = clamp01(dark) * 255;
          data[o + 1] = clamp01(bright) * 255;
          data[o + 2] = 0;
          data[o + 3] = clamp01(Math.max(dish, rim, crack)) * 255;
        }
      }
      continue;
    }

    if (kind === FLOOR_MARK_KIND.slagSplash) {
      // A lobed splash with thrown droplets; thick at the heart, thin at the fringe.
      const lobes = 3 + (variant % 3);
      const dropCount = 6 + (variant % 4);
      const drops = [];
      for (let d = 0; d < dropCount; d++) {
        const a = (d / dropCount) * TAU + hash01(seed + 200 + d * 7) * 0.9;
        const rad = 0.56 + hash01(seed + 201 + d * 7) * 0.30;
        drops.push(Math.cos(a) * rad, Math.sin(a) * rad, 0.045 + hash01(seed + 202 + d * 7) * 0.09);
      }
      for (let py = 0; py < N; py++) {
        const dy = (py + 0.5) * inv - 1;
        for (let px = 0; px < N; px++) {
          const dx = (px + 0.5) * inv - 1;
          const u = (px + 0.5) / N;
          const v = (py + 0.5) / N;
          const n = n1(u, v);
          const dist = Math.hypot(dx, dy);
          const ang = Math.atan2(dy, dx);
          const reach = 0.46 + 0.21 * (0.5 + 0.5 * Math.cos(lobes * ang + phase)) + 0.08 * (n - 0.5);
          let body = 1 - smoothstep(reach - 0.10, reach, dist);
          for (let d = 0; d < drops.length; d += 3) {
            const dd = Math.hypot(dx - drops[d], dy - drops[d + 1]) - drops[d + 2];
            if (dd < 0.05) body = Math.max(body, 1 - smoothstep(-0.03, 0.05, dd));
          }
          const o = ((oy + py) * size + (ox + px)) * 4;
          if (body <= 0.003) { data[o + 3] = 0; continue; }
          const thick = 1 - smoothstep(0, reach, dist);
          data[o] = clamp01(body) * 255;
          data[o + 1] = 0;
          data[o + 2] = clamp01(body * (0.4 + 0.6 * thick) * (0.72 + 0.28 * n2(u, v))) * 255;
          data[o + 3] = clamp01(body) * 255;
        }
      }
      continue;
    }

    if (kind === FLOOR_MARK_KIND.frost) {
      // Feathery cleavage at the rim, fine rime in the body of the patch.
      const rays = 8 + (variant % 3);
      for (let py = 0; py < N; py++) {
        const z = (py + 0.5) * inv - 1;
        for (let px = 0; px < N; px++) {
          const x = (px + 0.5) * inv - 1;
          const u = (px + 0.5) / N;
          const v = (py + 0.5) / N;
          const angle = Math.atan2(z, x);
          const edge = 0.57 + 0.12 * Math.cos(angle * 3 + phase)
            + 0.2 * Math.pow(0.5 + 0.5 * Math.cos(angle * rays + phase), 5) + 0.13 * (n1(u, v) - 0.5);
          const frost = (1 - smoothstep(edge - 0.28, edge, Math.hypot(x, z))) * (0.48 + 0.52 * n2(u, v));
          const o = ((oy + py) * size + ox + px) * 4;
          data[o] = data[o + 3] = frost * 255;
        }
      }
      continue;
    }

    // Press print: the throat's rectangle, flat and dull, one thin rim, faint ribs across.
    for (let py = 0; py < N; py++) {
      const dy = (py + 0.5) * inv - 1;
      for (let px = 0; px < N; px++) {
        const dx = (px + 0.5) * inv - 1;
        const u = (px + 0.5) / N;
        const v = (py + 0.5) / N;
        const e = Math.max(Math.abs(dx), Math.abs(dy));
        const inside = 1 - smoothstep(0.90, 0.945, e);
        const rim = smoothstep(0.84, 0.905, e) * (1 - smoothstep(0.915, 0.955, e));
        const rib = Math.pow(Math.abs(Math.sin(dx * Math.PI * 4 + 0.3)), 8);
        const dark = inside * (0.6 - 0.2 * rib + 0.1 * (n2(u, v) - 0.5));
        const o = ((oy + py) * size + (ox + px)) * 4;
        data[o] = clamp01(dark) * 255;
        data[o + 1] = clamp01(rim * 0.9) * 255;
        data[o + 2] = clamp01(rim) * 255;
        data[o + 3] = clamp01(Math.max(inside, rim)) * 255;
      }
    }
  }
  return data;
}

/** The whole atlas in one call (tests and tools). The game bakes it a kind at a time between frames. */
export function createFloorMarkAtlasData(tilePx = ATLAS_TILE_PX) {
  const width = tilePx * FLOOR_MARK_SHAPES_PER_KIND;
  const height = tilePx * FLOOR_MARK_KIND_COUNT;
  const data = new Uint8Array(width * height * 4);
  for (let kind = 0; kind < FLOOR_MARK_KIND_COUNT; kind++) paintFloorMarkKind(kind, data, tilePx);
  return { data, width, height, tilePx };
}

export function createFloorMarkAtlasTexture(data = null, anisotropy = ANISOTROPY_MAX) {
  const baked = data || createFloorMarkAtlasData().data;
  const width = FLOOR_MARK_SHAPES_PER_KIND * ATLAS_TILE_PX;
  const height = FLOOR_MARK_KIND_COUNT * ATLAS_TILE_PX;
  const texture = new THREE.DataTexture(baked, width, height, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = Math.max(1, Math.min(8, anisotropy | 0));
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  texture.name = 'sf-floor-marks-atlas';
  return texture;
}

// ---- Mark colours --------------------------------------------------------------------------------

// The deck is lit in linear light: this pass draws into the render graph's HDR scene target and the
// house curve is applied after it (`post/spaceRenderGraph.js`). A colour the shader writes is a
// linear-light value, so each is named by what it should be on screen (an sRGB display colour) and
// converted the way THREE.Color converts a material's. Written raw, a "brown-black" of
// (0.075, 0.036, 0.016) showed as rust at about twice the deck's brightness (the Foundry's deck
// runs from about 17 to 68 of 255 under its stored light), and every scorch brightened the floor.
const displayColor = (hex) => {
  const c = new THREE.Color(hex);
  return Object.freeze([c.r, c.g, c.b]);
};

export const FLOOR_MARK_COLORS = Object.freeze({
  // Soot: darker on screen than the darkest plate of the deck, brown where it is thickest.
  scorchHeart: displayColor(0x0b0704),
  scorchSoot: displayColor(0x0d0906),
  scrapeGrime: displayColor(0x110e0b),
  dentDish: displayColor(0x09090a),
  slagStain: displayColor(0x050505),
  pressPlate: displayColor(0x0b0b0c),
  frost: displayColor(0xa6cde1),
  // Bare steel is a reflectance about three times a painted plate's, never a light: at full
  // lamplight it shows near 120 of 255, about a lamp pool, and the shader scales it by the light.
  steel: Object.freeze([0.18, 0.165, 0.144]),
});

const glslVec3 = (c) => `vec3(${c[0].toFixed(5)}, ${c[1].toFixed(5)}, ${c[2].toFixed(5)})`;

// ---- Mark shaders --------------------------------------------------------------------------------

const FLOOR_MARKS_VERTEX_SHADER = /* glsl */`
  attribute vec4 aMarkRect;   // localX, localZ, size along, size across
  attribute vec4 aMarkParams; // angle, kind, shape, alpha
  attribute vec3 aMarkState;  // heat, steel mix, lamp strength

  uniform float uFloorY;

  varying vec2 vTileUv;
  varying vec2 vCell;
  varying float vKind;
  varying float vAlpha;
  varying float vHeat;
  varying float vSteel;
  varying float vLamp;

  void main() {
    vKind = aMarkParams.y;
    vAlpha = aMarkParams.w;
    vHeat = aMarkState.x;
    vSteel = aMarkState.y;
    vLamp = aMarkState.z;
    vCell = vec2(aMarkParams.z, aMarkParams.y);
    // Kept inside the tile so one mark never reads its neighbour through the mip chain.
    vTileUv = clamp(uv, vec2(0.02), vec2(0.98));
    if (vAlpha <= 0.001) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float c = cos(aMarkParams.x);
    float s = sin(aMarkParams.x);
    float lx = position.x * aMarkRect.z;
    float lz = position.y * aMarkRect.w;
    vec3 worldPos = vec3(
      aMarkRect.x + lx * c - lz * s,
      uFloorY,
      aMarkRect.y + lx * s + lz * c
    );
    vec4 viewPos = viewMatrix * vec4(worldPos, 1.0);
    float farPlane = abs(projectionMatrix[2][3]) > 0.5
      ? projectionMatrix[3][2] / (projectionMatrix[2][2] + 1.0)
      : (projectionMatrix[3][2] - 1.0) / projectionMatrix[2][2];
    vAlpha *= 1.0 - smoothstep(farPlane * 0.9, farPlane, -viewPos.z);
    gl_Position = projectionMatrix * viewPos;
  }
`;

export const FLOOR_MARKS_FRAGMENT_SHADER = /* glsl */`
  uniform sampler2D uAtlas;

  varying vec2 vTileUv;
  varying vec2 vCell;
  varying float vKind;
  varying float vAlpha;
  varying float vHeat;
  varying float vSteel;
  varying float vLamp;

  // Black, dull red, hot orange, white-orange.
  vec3 heatRamp(float h) {
    vec3 c = mix(vec3(0.0), vec3(0.30, 0.035, 0.010), smoothstep(0.0, 0.25, h));
    c = mix(c, vec3(1.0, 0.30, 0.04) * 1.35, smoothstep(0.22, 0.65, h));
    c = mix(c, vec3(1.0, 0.80, 0.45) * 1.9, smoothstep(0.62, 1.0, h));
    return c;
  }

  void main() {
    if (vAlpha <= 0.002) discard;
    vec4 tex = texture2D(uAtlas, (vCell + vTileUv) / vec2(${FLOOR_MARK_SHAPES_PER_KIND}.0, ${FLOOR_MARK_KIND_COUNT}.0));
    float dark = tex.r;
    float steel = tex.g * vSteel;
    vec3 glow = heatRamp(clamp(vHeat * tex.b, 0.0, 1.0));

    // A mark takes the lamp where it lies, like the floor does. vLamp is 0.3 on an unlit plate and
    // 1 under full light: bare steel is only as bright as the light that reaches it, so a scratch
    // in a dark aisle is dim, and nothing a cold mark lays outshines a lamp pool.
    float lit = clamp((vLamp - 0.3) / 0.7, 0.0, 1.0);
    vec3 steelCol = ${glslVec3(FLOOR_MARK_COLORS.steel)} * (0.095 + 0.905 * lit);
    float shade = 0.55 + 0.45 * vLamp;

    vec3 rgb = vec3(0.0);
    float alpha = 0.0;
    if (vKind < 0.5) {
      // Scorch: soot, brown-black where it is thickest. It never glows.
      float heart = smoothstep(0.55, 1.0, dark);
      alpha = dark * 0.78;
      rgb = mix(${glslVec3(FLOOR_MARK_COLORS.scorchSoot)}, ${glslVec3(FLOOR_MARK_COLORS.scorchHeart)}, heart) * shade * alpha;
    } else if (vKind < 1.5) {
      // Scrape: bare steel shows through in thin lines, with a little grime.
      float glint = steel * 0.66;
      float grime = dark * 0.34;
      rgb = steelCol * glint + ${glslVec3(FLOOR_MARK_COLORS.scrapeGrime)} * shade * grime;
      alpha = glint + grime;
    } else if (vKind < 2.5) {
      // Dent: a dark dish, one bright lip.
      float dish = dark * 0.66;
      float lip = steel * 0.80;
      rgb = ${glslVec3(FLOOR_MARK_COLORS.dentDish)} * shade * dish + steelCol * lip;
      alpha = dish + lip * 0.85;
    } else if (vKind < 3.5) {
      // Glow trail: a hot smear that cools into a faint scrape.
      float line = steel * 0.5;
      float hot = tex.b * vHeat;
      rgb = steelCol * line + glow * 1.6;
      alpha = line + hot * 0.26;
    } else if (vKind < 4.5) {
      // Slag splash: molten, then a true black stain.
      alpha = dark * 0.88;
      rgb = ${glslVec3(FLOOR_MARK_COLORS.slagStain)} * alpha + glow * 1.9;
    } else if (vKind < 5.5) {
      // Press print: a flat dark plate, the throat's own rectangle, with one thin rim that is
      // briefly hot. The plate is the mark; the rim only edges it.
      float plate = dark * 0.80;
      float rim = steel * (0.26 + 0.45 * vHeat);
      rgb = ${glslVec3(FLOOR_MARK_COLORS.pressPlate)} * shade * plate + steelCol * rim + glow * 1.2;
      alpha = plate + rim * 0.7;
    } else {
      alpha = dark * 0.34;
      rgb = ${glslVec3(FLOOR_MARK_COLORS.frost)} * (0.22 + 0.45 * lit) * alpha;
    }

    alpha = min(alpha, 0.9) * vAlpha;
    if (alpha <= 0.003) discard;
    gl_FragColor = vec4(rgb * vAlpha, alpha);
  }
`;

// ---- Laid shadows: which bodies, and which of their leaves --------------------------------------

const NO_DATA = Object.freeze({});
const SHADOW_ELIGIBLE_TYPES = new Set([
  'ship', 'drone', 'freighter', 'asteroid', 'wreck', 'debris', 'container', 'payload', 'pod', 'prop', 'pickup', 'scrap', 'ore',
]);

/**
 * True for a body that casts a laid shadow: every ship, rock, husk, chunk > 3 WU, container and
 * pickup. Never particles, projectiles, stations or the hall's own walls and machines.
 */
export function isShadowCasterEntity(entity) {
  if (!entity || entity.alive === false || entity._noShadow === true) return false;
  const type = entity.type;
  if (!SHADOW_ELIGIBLE_TYPES.has(type)) return false;
  const data = entity.data;
  if (data) {
    if (data.foundryHallPiece || data.levelSolidBox || data.isGate || data.isWormhole) return false;
    if (data.staticObstacle === true && type === 'prop') return false;
  }
  if (entity.physicsBody && entity.physicsBody.dynamic === false && type !== 'pickup' && type !== 'scrap' && type !== 'ore') {
    return false;
  }
  if (type === 'debris') {
    const diameter = Number.isFinite(entity.radius) ? entity.radius * 2 : finite(entity.size, 0);
    if (!(diameter > FLOOR_MARK_SHADOW_MIN_CHUNK_WU)) return false;
  }
  return true;
}

/**
 * An opaque leaf: a plain mesh that writes colour. Glass, glow, sprites and lines are not.
 * A leaf that a shared instanced pool draws in its place still counts: the pool only clears the
 * mesh flag and leaves the geometry and the transform here, which is all a footprint needs.
 */
function isSolidLeaf(node) {
  if (node.isInstancedMesh || node.isBatchedMesh || node.isSkinnedMesh
    || node.isLine || node.isPoints || node.isSprite) return false;
  const userData = node.userData;
  if (!node.isMesh && !(userData && (userData.spacefaceInstanceProxy === true
    || userData.spacefaceStaticBatchProxy === true))) return false;
  const geometry = node.geometry;
  if (!geometry || !geometry.isBufferGeometry) return false;
  const materials = Array.isArray(node.material) ? node.material : [node.material];
  for (let i = 0; i < materials.length; i++) {
    const mat = materials[i];
    if (!mat || mat.visible === false || mat.blending === THREE.AdditiveBlending) continue;
    if (!mat.transparent || mat.alphaTest > 0) return true;
  }
  return false;
}

function geometryBox(geometry) {
  if (!geometry.boundingBox) {
    // Only geometry that still holds its positions can be measured; the rest was released after
    // upload, and asking it to measure throws. Its culling sphere stands in below.
    const position = geometry.getAttribute && geometry.getAttribute('position');
    if (position && position.array && position.array.length > 0 && typeof geometry.computeBoundingBox === 'function') {
      try { geometry.computeBoundingBox(); } catch (_) { /* leave it to the sphere */ }
    }
  }
  const box = geometry.boundingBox;
  if (box && Number.isFinite(box.min.x) && Number.isFinite(box.max.x)) return box;
  const sphere = geometry.boundingSphere;
  if (sphere && Number.isFinite(sphere.radius)) {
    const r = sphere.radius;
    const cx = sphere.center.x;
    const cy = sphere.center.y;
    const cz = sphere.center.z;
    return { min: { x: cx - r, y: cy - r, z: cz - r }, max: { x: cx + r, y: cy + r, z: cz + r } };
  }
  return null;
}

/**
 * A kind's box in its pose node's frame: its solid leaves (geometry and pose-local matrix) inside
 * one square plan box. `span` is that box's side in WU, (cx, cz) its centre, `minY` the lowest point.
 * Reads bounding boxes only, so it also works for geometry whose CPU arrays were released.
 */
function boxFromLeaves(leaves) {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  const p = { x: 0, y: 0, z: 0 };
  const e = [1, 1, 1, 1, 1, 1, 1, 1];
  for (let i = 0; i < leaves.length; i++) {
    const matrix = leaves[i].matrix.elements;
    const box = leaves[i].box;
    for (let c = 0; c < 8; c++) {
      p.x = c & 1 ? box.max.x : box.min.x;
      p.y = c & 2 ? box.max.y : box.min.y;
      p.z = c & 4 ? box.max.z : box.min.z;
      for (let k = 0; k < 3; k++) {
        e[k] = matrix[k] * p.x + matrix[4 + k] * p.y + matrix[8 + k] * p.z + matrix[12 + k];
      }
      if (e[0] < min.x) min.x = e[0];
      if (e[1] < min.y) min.y = e[1];
      if (e[2] < min.z) min.z = e[2];
      if (e[0] > max.x) max.x = e[0];
      if (e[1] > max.y) max.y = e[1];
      if (e[2] > max.z) max.z = e[2];
    }
  }
  return {
    span: Math.max(2, max.x - min.x, max.z - min.z) * (1 + 2 * SHADOW_FOOTPRINT_PAD),
    cx: (min.x + max.x) * 0.5,
    cz: (min.z + max.z) * 0.5,
    minY: min.y,
  };
}

/**
 * A geometry as the footprint bake draws it: its positions and index and nothing else, sharing the
 * game's own buffers (nothing is copied or uploaded twice). Every kind's bake then presents one
 * and the same program key (no normals, no morphs, no fog), so the warm-up links the one program
 * and no bake ever links another while the game is running. A first use of a new program blocks
 * the main thread until it is linked, which on a busy frame cost up to 160 ms.
 */
const _shadowViews = new WeakMap();
function shadowViewOf(geometry) {
  if (!geometry || typeof geometry.getAttribute !== 'function') return null;
  let view = _shadowViews.get(geometry);
  if (view) return view;
  const position = geometry.getAttribute('position');
  if (!position) return null;
  view = new THREE.BufferGeometry();
  view.setAttribute('position', position);
  const index = geometry.getIndex();
  if (index) view.setIndex(index);
  view.setDrawRange(geometry.drawRange.start, geometry.drawRange.count);
  view.name = 'sf-footprint-view';
  _shadowViews.set(geometry, view);
  return view;
}

/**
 * The solid leaves of `poseNode`'s model in the pose node's frame, with their box.
 * A stable `fingerprint` identifies the model (its solid leaves' geometries), so every body that
 * shares a model shares one footprint.
 */
export function collectShadowLeaves(poseNode) {
  poseNode.updateWorldMatrix(true, true);
  const inverse = new THREE.Matrix4().copy(poseNode.matrixWorld).invert();
  const leaves = [];
  let hash = 0x811c9dc5;
  const walk = (node) => {
    if (node !== poseNode) {
      if (node.visible === false && !(node.userData && node.userData.poolLeafVisible === true)) return;
      if (isSolidLeaf(node)) {
        const box = geometryBox(node.geometry);
        const view = box ? shadowViewOf(node.geometry) : null;
        if (box && view) {
          leaves.push({ geometry: view, box, matrix: new THREE.Matrix4().multiplyMatrices(inverse, node.matrixWorld) });
          hash = Math.imul(hash ^ node.geometry.id, 16777619);
          hash = Math.imul(hash ^ leaves.length, 16777619);
        }
      }
    }
    for (let i = 0; i < node.children.length; i++) walk(node.children[i]);
  };
  walk(poseNode);
  if (leaves.length === 0) return null;
  const box = boxFromLeaves(leaves);
  box.fingerprint = (hash >>> 0).toString(36);
  return { leaves, ...box };
}

/** The same box for one instanced pool geometry, drawn at the identity. */
export function shadowBoxForGeometry(geometry) {
  const box = geometryBox(geometry);
  const view = box ? shadowViewOf(geometry) : null;
  if (!box || !view) return null;
  const leaves = [{ geometry: view, box, matrix: new THREE.Matrix4() }];
  const out = boxFromLeaves(leaves);
  out.fingerprint = `g${geometry.id}`;
  return { leaves, ...out };
}

// ---- Laid shadows: the footprint bake (between frames, never on a presented one) ----------------

const _bakeColor = new THREE.Color();

/**
 * Draws a kind's own geometry straight down into one slot of a shared atlas. The atlas is made once
 * with the system and never again; a slot is borrowed per kind and returned when the kind retires.
 */
export function createFootprintBaker(renderer) {
  const slotsPerSide = Math.floor(SHADOW_FOOTPRINT_ATLAS_PX / SHADOW_FOOTPRINT_SLOT_PX);
  const target = new THREE.WebGLRenderTarget(SHADOW_FOOTPRINT_ATLAS_PX, SHADOW_FOOTPRINT_ATLAS_PX, {
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
  });
  target.texture.name = 'sf-floor-shadow-footprints';
  // The bake scene never has fog, whether or not the game's scene does. The footprint is ink, not
  // something to fog, and (it matters more) whether a scene has fog is part of three's program
  // key: with the game's fog copied in, the warm-up linked one program in the menu and the first
  // bake of a flight linked another, blocking the main thread until it was ready.
  const bakeScene = new THREE.Scene();
  const root = new THREE.Group();
  bakeScene.add(root);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.5, 4000);
  camera.up.set(0, 0, -1);
  const material = new THREE.MeshBasicMaterial({
    color: 0xffffff, side: THREE.DoubleSide, toneMapped: false, fog: false,
  });
  material.name = 'sf-floor-shadow-footprint-ink';
  const proxies = [];
  const freeSlots = [];
  // The last slot is kept for the warm-up draw, which links the bake program before flight.
  for (let i = slotsPerSide * slotsPerSide - 2; i >= 0; i--) freeSlots.push(i);
  const warmSlot = slotsPerSide * slotsPerSide - 1;
  const triangle = new THREE.BufferGeometry();
  triangle.setAttribute('position', new THREE.Float32BufferAttribute([-0.01, 0, -0.01, 0.01, 0, -0.01, 0, 0, 0.01], 3));
  let disposed = false;
  let warmPromise = null;
  // Non-WebGL renderers have no GPU program to link.
  let ready = renderer.isWebGLRenderer !== true;

  function acquireSlot() {
    return freeSlots.length > 0 ? freeSlots.pop() : -1;
  }

  function releaseSlot(slot) {
    if (slot >= 0 && freeSlots.indexOf(slot) < 0) freeSlots.push(slot);
  }

  function slotUniform(slot) {
    const guard = SHADOW_FOOTPRINT_GUARD_PX / SHADOW_FOOTPRINT_ATLAS_PX;
    const side = SHADOW_FOOTPRINT_SLOT_PX / SHADOW_FOOTPRINT_ATLAS_PX;
    const shape = SHADOW_FOOTPRINT_PX / SHADOW_FOOTPRINT_ATLAS_PX;
    return [(slot % slotsPerSide) * side + guard, Math.floor(slot / slotsPerSide) * side + guard, shape, shape];
  }

  function setFrustum(box) {
    const half = box.span * 0.5;
    camera.left = -half;
    camera.right = half;
    camera.top = half;
    camera.bottom = -half;
    camera.position.set(box.cx, 1500, box.cz);
    camera.lookAt(box.cx, 0, box.cz);
    camera.updateProjectionMatrix();
  }

  // How long each step of a bake took on the main thread, in ms: the last one and the worst.
  const timings = { last: { prepare: 0, bind: 0, render: 0, unbind: 0 }, max: { prepare: 0, bind: 0, render: 0, unbind: 0 } };
  const mark = (step, started) => {
    const ms = clockNow() - started;
    timings.last[step] = ms;
    if (ms > timings.max[step]) timings.max[step] = ms;
  };

  function withSlot(slot, draw) {
    const previousTarget = renderer.getRenderTarget();
    const previousAutoClear = renderer.autoClear;
    renderer.getClearColor(_bakeColor);
    const previousClearAlpha = renderer.getClearAlpha();
    try {
      const ox = (slot % slotsPerSide) * SHADOW_FOOTPRINT_SLOT_PX;
      const oy = Math.floor(slot / slotsPerSide) * SHADOW_FOOTPRINT_SLOT_PX;
      // The atlas slot is in target pixels. Let binding the target apply its own
      // rectangles so this bake never writes the canvas's logical viewport or scissor.
      target.viewport.set(ox, oy, SHADOW_FOOTPRINT_SLOT_PX, SHADOW_FOOTPRINT_SLOT_PX);
      target.scissor.copy(target.viewport);
      target.scissorTest = true;
      const bindStarted = clockNow();
      renderer.setRenderTarget(target);
      renderer.autoClear = false;
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, false, false);
      mark('bind', bindStarted);
      const renderStarted = clockNow();
      draw();
      mark('render', renderStarted);
    } finally {
      const unbindStarted = clockNow();
      renderer.setClearColor(_bakeColor, previousClearAlpha);
      renderer.autoClear = previousAutoClear;
      renderer.setRenderTarget(previousTarget);
      mark('unbind', unbindStarted);
    }
  }

  /**
   * Draw `box.leaves` top-down into `slot`: leaves `first` to `first + count` of them, or all of
   * them. A partial draw exists for the slices that bind a big model's geometries one at a time.
   * Call between frames only.
   */
  function bake(box, slot, first = 0, count = box.leaves.length) {
    if (disposed || slot < 0) return false;
    const prepareStarted = clockNow();
    const end = Math.min(box.leaves.length, first + count);
    for (let i = first; i < end; i++) {
      let proxy = proxies[i];
      if (!proxy) {
        proxy = new THREE.Mesh(box.leaves[i].geometry, material);
        proxy.matrixAutoUpdate = false;
        proxy.frustumCulled = false;
        proxies.push(proxy);
        root.add(proxy);
      }
      proxy.geometry = box.leaves[i].geometry;
      proxy.matrix.copy(box.leaves[i].matrix);
      proxy.matrixWorldNeedsUpdate = true;
    }
    for (let i = 0; i < proxies.length; i++) proxies[i].visible = i >= first && i < end;
    setFrustum(box);
    mark('prepare', prepareStarted);
    withSlot(slot, () => renderer.render(bakeScene, camera));
    return true;
  }

  /**
   * Link the bake program once, before any kind needs it. The triangle has positions only, like
   * every footprint view, so this is the very program every bake uses: none of them links another.
   * The link is started here and waited for without holding the thread: the first draw into the
   * atlas is made once it is done.
   */
  function warm() {
    if (warmPromise || disposed) return warmPromise;
    warmPromise = (async () => {
      let proxy = proxies[0];
      if (!proxy) {
        proxy = new THREE.Mesh(triangle, material);
        proxy.matrixAutoUpdate = false;
        proxy.frustumCulled = false;
        proxies.push(proxy);
        root.add(proxy);
      }
      proxy.geometry = triangle;
      proxy.matrix.identity();
      proxy.matrixWorldNeedsUpdate = true;
      for (let i = 1; i < proxies.length; i++) proxies[i].visible = false;
      setFrustum({ span: 2, cx: 0, cz: 0 });
      if (typeof renderer.compileAsync === 'function') await renderer.compileAsync(bakeScene, camera);
      if (!disposed) {
        withSlot(warmSlot, () => renderer.render(bakeScene, camera));
        ready = true;
      }
    })();
    return warmPromise;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    target.dispose();
    material.dispose();
    triangle.dispose();
  }

  return {
    texture: target.texture,
    get ready() { return ready; },
    target,
    slotCount: slotsPerSide * slotsPerSide - 1,
    acquireSlot,
    releaseSlot,
    slotUniform,
    bake,
    warm,
    timings,
    dispose,
  };
}

// ---- Laid shadows: one quad per body -------------------------------------------------------------------------------

/**
 * The 16 floats of one shadow quad (column-major, written at `base`), from the pose node's world
 * matrix `m` at `sourceOffset` and its kind's box (`span`, centre `cx, cz`, lowest point `minY`).
 *
 * The quad's own basis lays the kind's footprint tile over the deck at its true size: one tile unit
 * is the whole `span` along one of the body's own axes as seen from above. A tilted axis keeps only
 * the share of its length that shows, so a hull seen edge-on lays a thin line. The slots a rigid
 * transform never uses carry everything else, so one draw needs no second buffer:
 *   [4] [5] sweep x, z (tile units), [6] throw stretch, [7] soft margin, [1] [9] throw direction,
 *   [11] lamp strength, [15] the body's span in WU.
 */
export function computeShadowInstance(m, box, vx, vz, light, floorY, out, base = 0, sourceOffset = 0) {
  const { span, cx, cz, minY } = box;
  const ax = m[sourceOffset];
  const ay = m[sourceOffset + 1];
  const az = m[sourceOffset + 2];  // the local x axis, in world
  const bx = m[sourceOffset + 8];
  const by = m[sourceOffset + 9];
  const bz = m[sourceOffset + 10]; // the local z axis, in world
  const fullX = Math.hypot(ax, ay, az) || 1;
  const fullZ = Math.hypot(bx, by, bz) || 1;

  // Each axis as the deck sees it: its ground direction times the share of its length that shows.
  // An axis seen edge-on keeps a sliver, so the quad never closes up.
  const groundX = Math.hypot(ax, az);
  const groundZ = Math.hypot(bx, bz);
  const kx = Math.max(1, (SHADOW_MIN_PLAN_SHARE * fullX) / Math.max(1e-9, groundX));
  const kz = Math.max(1, (SHADOW_MIN_PLAN_SHARE * fullZ) / Math.max(1e-9, groundZ));
  let ux = ax * kx;
  let uz = az * kx;
  let hx = bx * kz;
  let hz = bz * kz;
  if (!(groundX > 1e-9)) {
    // x points straight up or down: on the deck it lies at right angles to z.
    const k = (SHADOW_MIN_PLAN_SHARE * fullX) / Math.max(1e-9, groundZ);
    ux = -bz * k;
    uz = bx * k;
  }
  if (!(groundZ > 1e-9)) {
    const k = (SHADOW_MIN_PLAN_SHARE * fullZ) / Math.max(1e-9, groundX);
    hx = az * k;
    hz = -ax * k;
  }
  const det = ux * hz - hx * uz;
  if (!(Math.abs(det) > 1e-12)) return false;
  const invDet = 1 / det;

  const bodyLen = Math.max(4, span * Math.max(fullX, fullZ));
  const scaleY = Math.hypot(m[sourceOffset + 4], m[sourceOffset + 5], m[sourceOffset + 6]) || 1;
  const hover = Math.max(0, m[sourceOffset + 13] + minY * scaleY - floorY);
  const sweepLen = Math.min(hover * light.shear, bodyLen * FLOOR_MARK_SHADOW_MAX_LEN_MULT);
  const sweepWX = light.awayX * sweepLen;
  const sweepWZ = light.awayZ * sweepLen;
  // Everything the shader places is in tile units: one unit is `span` along an axis.
  const sweepX = (hz * sweepWX - hx * sweepWZ) * invDet / span;
  const sweepZ = (-uz * sweepWX + ux * sweepWZ) * invDet / span;

  let throwX = 0;
  let throwZ = 0;
  let stretch = 0;
  const speed = Math.hypot(vx, vz);
  if (speed > FLOOR_MARK_SHADOW_VEL_START_WU) {
    const wx = vx / speed;
    const wz = vz / speed;
    throwX = (hz * wx - hx * wz) * invDet;
    throwZ = (-uz * wx + ux * wz) * invDet;
    const throwLen = Math.hypot(throwX, throwZ) || 1;
    throwX /= throwLen;
    throwZ /= throwLen;
    stretch = clamp01((speed - FLOOR_MARK_SHADOW_VEL_START_WU)
      / (FLOOR_MARK_SHADOW_VEL_FULL_WU - FLOOR_MARK_SHADOW_VEL_START_WU)) * FLOOR_MARK_SHADOW_MAX_VEL_STRETCH;
  }

  const margin = FLOOR_MARK_SHADOW_EDGE_TIP_WU / bodyLen;
  const extX = 1 + Math.abs(sweepX) + 2 * margin;
  const extZ = 1 + Math.abs(sweepZ) + 2 * margin;

  out[base] = ux * span * extX;
  out[base + 1] = throwZ;
  out[base + 2] = uz * span * extX;
  out[base + 3] = 0;
  out[base + 4] = sweepX;
  out[base + 5] = sweepZ;
  out[base + 6] = stretch;
  out[base + 7] = margin;
  out[base + 8] = hx * span * extZ;
  out[base + 9] = throwX;
  out[base + 10] = hz * span * extZ;
  out[base + 11] = light.strength;
  out[base + 12] = m[sourceOffset + 12] + ax * cx + bx * cz + (ux * sweepX + hx * sweepZ) * span * 0.5;
  out[base + 13] = 0;
  out[base + 14] = m[sourceOffset + 14] + az * cx + bz * cz + (uz * sweepX + hz * sweepZ) * span * 0.5;
  // The body's own span in WU: a small body's edge dissolves over less than a large one's.
  out[base + 15] = bodyLen;
  return true;
}

// One quad per body. Its basis (columns 0 and 2) lays the kind's footprint tile over the deck:
// column 0 is the tile's x axis in world units, column 2 its z axis. Everything else the shader
// needs rides in the slots a rigid transform never uses (see computeShadowInstance).
const LAID_SHADOW_VERTEX_SHADER = /* glsl */`
  uniform float uShadowY;
  uniform float uTileTexels;   // texels across one footprint tile

  varying vec2 vLocal;
  varying vec2 vSweep;
  varying vec2 vThrow;
  varying float vStretch;
  varying float vStrength;
  varying vec2 vLod;
  varying float vBlurCap;

  void main() {
    vec4 c0 = instanceMatrix[0];
    vec4 c1 = instanceMatrix[1];
    vec4 c2 = instanceMatrix[2];
    vec4 c3 = instanceMatrix[3];
    vec2 b0 = c0.xz;
    vec2 b2 = c2.xz;
    vec2 sweep = c1.xy;
    float margin = c1.w;
    vec2 ext = vec2(1.0) + abs(sweep) + 2.0 * margin;

    // Where this vertex sits in the footprint's own units (the shape spans -0.5..0.5).
    vLocal = ext * position.xz + sweep * 0.5;
    vSweep = sweep;
    vThrow = vec2(c2.y, c0.y);
    vStretch = c1.z;
    vStrength = c2.w;
    vBlurCap = c3.w > 0.0 ? float(${SHADOW_BLUR_SPAN_SHARE}) * c3.w : 1.0e3;
    // Blur is chosen in world units: the tile's texels per WU (it spans ext tile units over the
    // basis vectors), and the distance between taps in WU.
    vec2 sweepWorld = b0 * (sweep.x / ext.x) + b2 * (sweep.y / ext.y);
    vLod = vec2(0.5 * uTileTexels * (ext.x / max(1e-5, length(b0)) + ext.y / max(1e-5, length(b2))),
      length(sweepWorld) / ${SHADOW_SWEEP_TAPS}.0);

    vec3 world = vec3(c3.x, uShadowY, c3.z) + vec3(b0.x, 0.0, b0.y) * position.x + vec3(b2.x, 0.0, b2.y) * position.z;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

const LAID_SHADOW_FRAGMENT_SHADER = /* glsl */`
  uniform sampler2D uFootprints;
  uniform vec4 uSlot;         // the kind's footprint inside the atlas
  uniform vec3 uShadowColor;
  uniform float uMaxDarkness;

  varying vec2 vLocal;
  varying vec2 vSweep;
  varying vec2 vThrow;
  varying float vStretch;
  varying float vStrength;
  varying vec2 vLod;
  varying float vBlurCap;

  float footprint(vec2 s, float lod) {
    vec2 q = clamp(vec2(s.x + 0.5, 0.5 - s.y), vec2(0.0), vec2(1.0));
    return textureLod(uFootprints, uSlot.xy + q * uSlot.zw, lod).r;
  }

  void main() {
    if (vStrength <= 0.002) discard;
    vec2 p = vLocal;
    // A thrown body's shadow stretches along its throw.
    p -= vThrow * dot(p, vThrow) * (vStretch / (1.0 + vStretch));

    // The footprint is swept from under the body out to the tip of its shadow. Each tap is the body
    // one step further out, and weighs less the further it is: under the body the full darkness,
    // at the tip nothing. A pixel takes the darkest tap that covers it, so along the sweep the
    // darkness falls in a straight line from the body to the tip. The edge is the coverage of a
    // blurred footprint: crisp (2 WU) at the body, dissolving (8 WU) toward the tip, and never
    // wider than a share of the body itself, so a fighter is not dissolved to nothing.
    // (The quad's basis already carries the body's tilt, so the tile is read as it was baked.)
    float best = 0.0;
    for (int i = 0; i < ${SHADOW_SWEEP_TAPS}; i++) {
      float t = (float(i) + 0.5) / ${SHADOW_SWEEP_TAPS}.0;
      vec2 s = p - t * vSweep;
      float blurWu = min(max(mix(${FLOOR_MARK_SHADOW_EDGE_NEAR_WU}.0, ${FLOOR_MARK_SHADOW_EDGE_TIP_WU}.0, t), vLod.y * 0.5), vBlurCap);
      float lod = min(log2(max(1.0, blurWu * vLod.x)), ${SHADOW_MAX_LOD});
      float cov = footprint(s, lod);
      // Toward the tip the outline also gives up its detail.
      if (t > 0.25) {
        float softLod = min(log2(max(1.0, min(${FLOOR_MARK_SHADOW_EDGE_TIP_WU}.0, vBlurCap) * vLod.x)), ${SHADOW_MAX_LOD});
        cov = mix(cov, footprint(s, softLod), smoothstep(0.25, 1.0, t));
      }
      best = max(best, cov * (1.0 - float(i) / ${SHADOW_SWEEP_TAPS}.0));
    }
    if (best < 0.01) discard;
    float darkness = uMaxDarkness * vStrength * best;
    if (darkness <= 0.004) discard;
    gl_FragColor = vec4(mix(vec3(1.0), uShadowColor, darkness), 1.0);
  }
`;

// ---- The system ----------------------------------------------------------------------------------

let _sharedQuadGeometry = null;
let _atlasBytes = null;

function shadowQuadGeometry() {
  if (_sharedQuadGeometry) return _sharedQuadGeometry;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5,
  ], 3));
  geometry.setIndex([0, 2, 1, 0, 3, 2]);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
  geometry.name = 'sf-laid-shadow-quad';
  _sharedQuadGeometry = geometry;
  return geometry;
}

function shadowMaterialFor(slotUniform, shared) {
  const material = new THREE.ShaderMaterial({
    // Uniform objects are shared by reference: one texture, one colour, one deck height for every kind.
    uniforms: {
      uFootprints: shared.uFootprints,
      uSlot: { value: new THREE.Vector4(slotUniform[0], slotUniform[1], slotUniform[2], slotUniform[3]) },
      uShadowColor: shared.uShadowColor,
      uMaxDarkness: shared.uMaxDarkness,
      uShadowY: shared.uShadowY,
      uTileTexels: shared.uTileTexels,
    },
    vertexShader: LAID_SHADOW_VERTEX_SHADER,
    fragmentShader: LAID_SHADOW_FRAGMENT_SHADER,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.MultiplyBlending,
    premultipliedAlpha: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -3,
    toneMapped: false,
  });
  material.name = 'sf-laid-shadow-material';
  return material;
}

let floorMarksIdleIntake = null;
/** Injected by the title dwell runner's owner: take an idle slice into the runner, or return false. */
export function setFloorMarksIdleIntake(fn) { floorMarksIdleIntake = typeof fn === 'function' ? fn : null; }

export function createFloorMarksSystem(scene, options = {}) {
  const capacity = Math.min(options.capacity || FLOOR_MARK_CAPACITY, FLOOR_MARK_CAPACITY);
  const renderer = options.renderer || null;
  const onMeshCreated = typeof options.onMeshCreated === 'function' ? options.onMeshCreated : null;
  const baker = options.footprintBaker || (renderer ? createFootprintBaker(renderer) : null);
  const ring = new FloorMarkRing(capacity);
  const poolOwner = { count: () => ring.activeCount, evictOldest: () => ring._beginRetireOldest() };
  if (scene) registerPool('decals', poolOwner, scene);

  const root = new THREE.Group();
  root.name = 'SF_FloorMarks_Root';
  root.visible = false;
  if (scene && typeof scene.add === 'function') scene.add(root);

  // Idle time between frames; a callback is told how much of it is left (none, on a busy frame).
  const legacyIdle = typeof requestIdleCallback === 'function'
    ? (fn) => requestIdleCallback((deadline) => fn(deadline), { timeout: 120 })
    : (fn) => setTimeout(() => fn(null), 0);
  // While the title dwell runner runs, the bake slicer is a lane inside its 4 ms tick (the
  // runner's own deadline object stands in for the idle deadline); otherwise the idle path above.
  const idle = (fn) => { if (!(floorMarksIdleIntake && floorMarksIdleIntake(fn, () => legacyIdle(fn)))) legacyIdle(fn); };

  // ---- Marks: one instanced batch, one draw ----
  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
  const plane = new THREE.PlaneGeometry(1, 1);
  const markGeo = new THREE.InstancedBufferGeometry();
  markGeo.index = plane.index;
  markGeo.setAttribute('position', plane.getAttribute('position'));
  markGeo.setAttribute('uv', plane.getAttribute('uv'));
  plane.dispose();

  const rectArray = new Float32Array(capacity * 4);
  const paramsArray = new Float32Array(capacity * 4);
  const stateArray = new Float32Array(capacity * 3);
  const rectAttr = new THREE.InstancedBufferAttribute(rectArray, 4);
  const paramsAttr = new THREE.InstancedBufferAttribute(paramsArray, 4);
  const stateAttr = new THREE.InstancedBufferAttribute(stateArray, 3);
  rectAttr.setUsage(THREE.DynamicDrawUsage);
  paramsAttr.setUsage(THREE.DynamicDrawUsage);
  stateAttr.setUsage(THREE.DynamicDrawUsage);
  const publishRect = createAttributePublisher(rectAttr);
  const publishParams = createAttributePublisher(paramsAttr);
  const publishState = createAttributePublisher(stateAttr);
  markGeo.setAttribute('aMarkRect', rectAttr);
  markGeo.setAttribute('aMarkParams', paramsAttr);
  markGeo.setAttribute('aMarkState', stateAttr);
  markGeo.instanceCount = 0;

  const marksUniforms = {
    uAtlas: { value: blank },
    uFloorY: { value: FOUNDRY_FLOOR_TOP_Y + MARK_Y_OFFSET },
  };
  const marksMaterial = new THREE.ShaderMaterial({
    uniforms: marksUniforms,
    vertexShader: FLOOR_MARKS_VERTEX_SHADER,
    fragmentShader: FLOOR_MARKS_FRAGMENT_SHADER,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    toneMapped: true,
  });
  marksMaterial.name = 'sf-floor-marks-material';

  const marksMesh = new THREE.Mesh(markGeo, marksMaterial);
  marksMesh.name = 'SF_FloorMarks_Batch';
  marksMesh.frustumCulled = false;
  marksMesh.castShadow = false;
  marksMesh.receiveShadow = false;
  // After the deck and its light, before laid shadows and every effect.
  marksMesh.renderOrder = 2.5;
  marksMesh.visible = false;
  marksMesh.userData.floorMarksSystem = true;
  stampFloorPool(marksMesh, 'floor-marks-batch', capacity);
  root.add(marksMesh);

  // ---- Laid shadows: one instanced draw per body kind ----
  const sharedShadowUniforms = {
    uFootprints: { value: blank },
    uShadowColor: { value: new THREE.Color(FLOOR_MARK_SHADOW_COLOR_HEX) },
    uMaxDarkness: { value: FLOOR_MARK_SHADOW_MAX_DARKNESS },
    uShadowY: { value: FOUNDRY_FLOOR_TOP_Y + SHADOW_Y_OFFSET },
    // The same for every kind: one footprint tile is always this many texels across.
    uTileTexels: { value: SHADOW_FOOTPRINT_PX },
  };
  const buckets = new Map();
  const bucketList = [];
  const poseKeys = new WeakMap();
  // The scorch each death laid this instant (entity id -> slot), so a crush that follows can take it back.
  const deathScorch = new Map();
  let deathScorchFrame = -1;
  const poolBoxes = new WeakMap();
  const pendingBakes = [];
  // Kinds seen for the first time and not yet measured (pose-key records).
  const pendingMeasure = [];
  let bakeScheduled = false;
  let atlasData = null;
  let atlasKind = 0;
  let atlasShape = 0;
  let disposed = false;

  let active = false;
  let floorY = FOUNDRY_FLOOR_TOP_Y;
  let hallCenterX = 0;
  let hallCenterZ = 0;
  let originX = 0;
  let originZ = 0;
  let lightDirectionField = null;
  let lamps = FOUNDRY_FLOOR_LAMPS;
  // Only the low fires are visited while the field answers (it has said where the light comes from;
  // a fire only lengthens the shadow in its reach). Rebuilt when the lamps change, never per frame.
  let fireLamps = lamps.filter((lamp) => lamp.fire);
  let fieldAnswers = false;
  let bus = null;
  let boundState = null;
  const unsubs = [];
  let runClockS = 0;

  // Bookkeeping for tumbling, thrown and towed bodies: fixed slots, nothing allocated.
  const scrapeEntityIds = new Array(SCRAPE_TRACKER_CAPACITY).fill(null);
  const scrapeLastX = new Float64Array(SCRAPE_TRACKER_CAPACITY);
  const scrapeLastZ = new Float64Array(SCRAPE_TRACKER_CAPACITY);
  const scrapeTouchedFrame = new Uint32Array(SCRAPE_TRACKER_CAPACITY);
  const scrapeThrownUntil = new Float64Array(SCRAPE_TRACKER_CAPACITY);
  let frameCounter = 0;
  let glowTargetId = null;
  let glowPrevX = 0;
  let glowPrevZ = 0;
  let glowHasPrev = false;

  const _light = { awayX: 0, awayZ: 1, shear: FLOOR_MARK_SHADOW_MIN_SHEAR, strength: 1, lamp: 1 };
  const _key = { x: DEFAULT_KEY_LIGHT_X, y: DEFAULT_KEY_LIGHT_Y, z: DEFAULT_KEY_LIGHT_Z };
  const _visual = {
    active: false, kind: 0, shape: 0, alpha: 0, heat: 0, steelMix: 0,
    worldX: 0, worldZ: 0, sizeX: 0, sizeZ: 0, angle: 0, retiring: false,
  };
  const _instance = new Float32Array(16);
  let frameStamp = 0;
  let lightSamples = 0;
  let marksShown = 0;

  const stats = {
    active: false,
    marksActive: 0,
    marksReused: 0,
    marksDraws: 0,
    shadowBodies: 0,
    shadowDraws: 0,
    shadowKinds: 0,
    shadowPending: 0,
    shadowStrengthMin: 0,
    shadowStrengthAvg: 0,
    lightSource: 'key',
    lastUpdateMs: 0,
    maxUpdateMs: 0,
    // The between-frame slices (a shape painted, kinds measured, footprints baked).
    idleSlices: 0,
    lastIdleSliceMs: 0,
    maxIdleSliceMs: 0,
    lastMeasureMs: 0,
    maxMeasureMs: 0,
    maxMeasureKey: '',
    lastBakeMs: 0,
    maxBakeMs: 0,
    maxBakeKey: '',
    // The longest single leaf draw of a staged bake, and which leaf it was.
    lastDrawMs: 0,
    maxDrawMs: 0,
    maxDrawKey: '',
    lastPublishMs: 0,
    maxPublishMs: 0,
    maxPublishKey: '',
    // ...and of that, the renderer's own admission of the new mesh (the synchronous part).
    lastAdmitMs: 0,
    maxAdmitMs: 0,
    maxAdmitKey: '',
  };

  /** Time one between-frame slice, so its cost is on record next to the frame's own. */
  function timedSlice(fn) {
    const started = clockNow();
    try {
      return fn();
    } finally {
      stats.idleSlices += 1;
      stats.lastIdleSliceMs = clockNow() - started;
      if (stats.lastIdleSliceMs > stats.maxIdleSliceMs) stats.maxIdleSliceMs = stats.lastIdleSliceMs;
    }
  }

  function stampFloorPool(mesh, recipe, meshCapacity) {
    const geometry = mesh.geometry;
    stampOpeningSubmissionPackage(mesh, {
      schema: 'spaceface.floorMarksProducer.v1',
      recipe,
      capacity: meshCapacity,
      vertices: geometry.getAttribute('position')?.count ?? 0,
      indices: geometry.index?.count ?? 0,
      program: openingProgramSubjectKey(mesh.material),
    }, { producer: 'floor-marks', assetId: recipe });
  }

  // ---- The mark atlas, a kind at a time between frames ----

  function atlasSlice() {
    if (disposed) return;
    timedSlice(() => {
      if (!_atlasBytes) _atlasBytes = new Uint8Array(ATLAS_TILE_PX * FLOOR_MARK_SHAPES_PER_KIND * ATLAS_TILE_PX * FLOOR_MARK_KIND_COUNT * 4);
      atlasData = _atlasBytes;
      // One shape at a time: each slice stays far inside a frame, and the atlas is whole long
      // before any deck is.
      const kind = Math.floor(atlasShape / FLOOR_MARK_SHAPES_PER_KIND);
      paintFloorMarkKind(kind, atlasData, ATLAS_TILE_PX, atlasShape % FLOOR_MARK_SHAPES_PER_KIND);
      atlasShape += 1;
      atlasKind = Math.min(FLOOR_MARK_KIND_COUNT, Math.floor(atlasShape / FLOOR_MARK_SHAPES_PER_KIND));
      if (atlasShape < FLOOR_MARK_KIND_COUNT * FLOOR_MARK_SHAPES_PER_KIND) idle(atlasSlice);
      else publishAtlas();
    });
  }

  function publishAtlas() {
    if (marksUniforms.uAtlas.value !== blank || !atlasData || atlasKind < FLOOR_MARK_KIND_COUNT) return;
    marksUniforms.uAtlas.value = createFloorMarkAtlasTexture(atlasData, options.anisotropy || ANISOTROPY_MAX);
    // Marks that waited for it are drawn on the next frame.
    ring.dirty = true;
  }

  function ensureAtlas() {
    if (marksUniforms.uAtlas.value !== blank) return;
    if (!atlasData || atlasKind < FLOOR_MARK_KIND_COUNT) {
      // Only tools and tests come here: the slices have not finished, so finish them now.
      if (!_atlasBytes) _atlasBytes = new Uint8Array(ATLAS_TILE_PX * FLOOR_MARK_SHAPES_PER_KIND * ATLAS_TILE_PX * FLOOR_MARK_KIND_COUNT * 4);
      atlasData = _atlasBytes;
      while (atlasKind < FLOOR_MARK_KIND_COUNT) {
        paintFloorMarkKind(atlasKind, atlasData, ATLAS_TILE_PX);
        atlasKind += 1;
      }
    }
    publishAtlas();
  }

  // ---- Shadow buckets: one footprint and one instanced draw per body kind ----

  function makeBucket(key, box) {
    return {
      key, box, slot: -1, ready: false, failed: false, used: 0, material: null, mesh: null, capacity: 0, count: 0,
      // The run time its shadows first drew, for the fade-in.
      appearedAt: 0,
    };
  }

  function publishBucket(bucket) {
    const mesh = new THREE.InstancedMesh(shadowQuadGeometry(), bucket.material, bucket.capacity);
    mesh.name = `SF_LaidShadow_${bucket.key}`;
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    // After the deck, its light and the floor marks; before every body and effect.
    mesh.renderOrder = 3;
    mesh.visible = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    bucket.publishShadow = createAttributePublisher(mesh.instanceMatrix);
    mesh.userData.floorMarksSystem = true;
    root.add(mesh);
    stampFloorPool(mesh, bucket.key, bucket.capacity);
    if (onMeshCreated) {
      const admitStarted = clockNow();
      onMeshCreated(mesh);
      stats.lastAdmitMs = clockNow() - admitStarted;
      if (stats.lastAdmitMs > stats.maxAdmitMs) {
        stats.maxAdmitMs = stats.lastAdmitMs;
        stats.maxAdmitKey = bucket.key;
      }
    }
    return mesh;
  }

  /**
   * Bake a kind's footprint. Between frames a model with more than one leaf (a ship: about fifty)
   * is drawn one leaf per draw, across as many slices as the budget needs, and the whole footprint
   * in the last; a flush draws it whole at once. Returns true once the kind is ready to draw (or
   * has given up).
   */
  function finishBucket(bucket, whole = false, sliceStarted = 0, deadline = null) {
    if (bucket.failed || bucket.ready || !baker) return true;
    const leaves = bucket.box.leaves.length;
    if (bucket.slot < 0) {
      bucket.slot = leaves > 0 ? baker.acquireSlot() : -1;
      bucket.bound = 0;
      if (bucket.slot < 0) {
        bucket.failed = true;
        return true;
      }
    }
    const giveUp = () => {
      baker.releaseSlot(bucket.slot);
      bucket.slot = -1;
      bucket.failed = true;
      return true;
    };
    if (!whole && leaves > 1) {
      while (bucket.bound < leaves) {
        const drawStarted = clockNow();
        if (!baker.bake(bucket.box, bucket.slot, bucket.bound, 1)) return giveUp();
        bucket.bound += 1;
        stats.lastDrawMs = clockNow() - drawStarted;
        if (stats.lastDrawMs > stats.maxDrawMs) {
          stats.maxDrawMs = stats.lastDrawMs;
          stats.maxDrawKey = `${bucket.key}#${bucket.bound - 1}`;
        }
        // Out of this slice's time: the rest waits for the next one.
        if (bucket.bound < leaves && sliceOutOfTime(sliceStarted, deadline)) return false;
      }
    }
    if (!baker.bake(bucket.box, bucket.slot)) return giveUp();
    // One kind, one uniform object of its own (its slot in the atlas): every body of the kind shares it.
    const publishStarted = clockNow();
    bucket.material = shadowMaterialFor(baker.slotUniform(bucket.slot), sharedShadowUniforms);
    bucket.capacity = bucket.wantedCapacity || SHADOW_BUCKET_CAPACITY;
    bucket.mesh = publishBucket(bucket);
    bucket.ready = true;
    bucket.appearedAt = runClockS;
    bucketList.push(bucket);
    stats.shadowKinds = bucketList.length;
    // Publishing a kind's mesh hands it to the renderer, which admits its pipeline.
    stats.lastPublishMs = clockNow() - publishStarted;
    if (stats.lastPublishMs > stats.maxPublishMs) {
      stats.maxPublishMs = stats.lastPublishMs;
      stats.maxPublishKey = bucket.key;
    }
    return true;
  }

  // A slice's time is up when it has spent its budget, or when the frame's idle time is nearly
  // gone, whichever comes first: the frame that follows is never made late by a bake.
  function sliceOutOfTime(started, deadline) {
    if (clockNow() - started > SHADOW_SLICE_MS) return true;
    return !!(deadline && typeof deadline.timeRemaining === 'function'
      && deadline.timeRemaining() < SHADOW_BAKE_KEEP_IDLE_MS);
  }

  // Between frames the idle slice measures waiting kinds for a small share of a frame and bakes
  // waiting footprints. A bake is only started while the frame still has idle time for it and the
  // slice is still short, so a pack arriving on a frame with none does not get a longer one; a
  // kind that has waited too long for a quiet frame is baked anyway, into the budget. A flush
  // (tools, tests, the opening) measures and bakes everything waiting, whatever the frame.
  function runPendingBakes(budget = 2, measureAll = false, deadline = null) {
    if (disposed) return;
    if (baker?.ready === false) { bakeScheduled = false; return; }
    timedSlice(() => {
      bakeScheduled = false;
      const sliceStarted = clockNow();
      const measureStarted = sliceStarted;
      measurePendingKinds(measureAll ? Infinity : SHADOW_MEASURE_SLICE_MS);
      stats.lastMeasureMs = clockNow() - measureStarted;
      let left = budget;
      while (pendingBakes.length > 0 && left > 0) {
        const bucket = pendingBakes[pendingBakes.length - 1];
        const forced = clockNow() - bucket.queuedAt >= SHADOW_BAKE_MAX_WAIT_MS;
        if (!measureAll && !forced && deadline && typeof deadline.timeRemaining === 'function'
          && deadline.timeRemaining() < SHADOW_BAKE_MIN_IDLE_MS) {
          break;
        }
        pendingBakes.pop();
        left -= 1;
        const bakeStarted = clockNow();
        let finished = true;
        try {
          finished = finishBucket(bucket, measureAll, sliceStarted, forced ? null : deadline);
        } catch (_) {
          bucket.failed = true;
        }
        if (!finished) pendingBakes.push(bucket);
        stats.lastBakeMs = clockNow() - bakeStarted;
        if (stats.lastBakeMs > stats.maxBakeMs) {
          stats.maxBakeMs = stats.lastBakeMs;
          stats.maxBakeKey = bucket.key;
        }
        // Two light bakes fit a slice; a heavy one ends it.
        if (!measureAll && sliceOutOfTime(sliceStarted, deadline)) left = 0;
      }
      if (pendingBakes.length > 0 || pendingMeasure.length > 0) {
        bakeScheduled = true;
        idle((next) => runPendingBakes(budget, measureAll, next));
      }
      stats.shadowPending = pendingBakes.length + pendingMeasure.length;
    });
  }

  function scheduleSlice() {
    if (bakeScheduled) return;
    bakeScheduled = true;
    idle((deadline) => runPendingBakes(2, false, deadline));
  }

  // Measuring a model reads the bounds of every leaf its body is drawn from: the costly first
  // step for a kind. It runs between frames, never on the frame a body first appears. A slice
  // always measures at least two, then goes on only while it stays inside `budgetMs`.
  function measurePendingKinds(budgetMs) {
    const started = clockNow();
    let measured = 0;
    while (pendingMeasure.length > 0) {
      if (measured >= 2 && clockNow() - started > budgetMs) break;
      const cached = pendingMeasure.shift();
      measured += 1;
      // Superseded: the same node now shows another kind of body.
      if (poseKeys.get(cached.node) !== cached) continue;
      let box = null;
      const kindStarted = clockNow();
      try {
        box = collectShadowLeaves(cached.node);
      } catch (_) { /* a model that cannot be measured casts nothing */ }
      const kindMs = clockNow() - kindStarted;
      if (kindMs > stats.maxMeasureMs) {
        stats.maxMeasureMs = kindMs;
        stats.maxMeasureKey = cached.prefix;
      }
      cached.box = box;
      cached.key = box ? `${cached.prefix}#${box.fingerprint}` : null;
      if (!cached.key) continue;
      let bucket = buckets.get(cached.key);
      if (bucket === undefined) {
        evictIfNeeded();
        bucket = makeBucket(cached.key, box);
        buckets.set(cached.key, bucket);
        bucket.queuedAt = clockNow();
        pendingBakes.push(bucket);
      }
      bucket.used = cached.asked;
    }
  }

  function requestBake(bucket) {
    if (bucket.failed || bucket.ready || pendingBakes.indexOf(bucket) >= 0) return;
    if (!baker) { bucket.failed = true; return; }
    evictIfNeeded();
    bucket.queuedAt = clockNow();
    pendingBakes.push(bucket);
    stats.shadowPending = pendingBakes.length + pendingMeasure.length;
    scheduleSlice();
  }

  function evictIfNeeded() {
    // The atlas has a fixed number of slots and one is always kept free for the next kind: retire
    // the kind nobody has drawn from for longest.
    let limit = SHADOW_MAX_BUCKETS;
    if (baker && Number.isFinite(baker.slotCount)) limit = Math.min(limit, baker.slotCount);
    while (buckets.size >= limit - 1) {
      let oldest = null;
      for (let i = 0; i < bucketList.length; i++) {
        const bucket = bucketList[i];
        if (bucket.used < frameStamp && (!oldest || bucket.used < oldest.used)) oldest = bucket;
      }
      if (!oldest) break;
      retireBucket(oldest);
    }
  }

  function retireBucket(bucket) {
    const index = bucketList.indexOf(bucket);
    if (index >= 0) bucketList.splice(index, 1);
    if (buckets.get(bucket.key) === bucket) buckets.delete(bucket.key);
    if (bucket.mesh) {
      root.remove(bucket.mesh);
      bucket.mesh.dispose();
      bucket.material.dispose();
    }
    if (baker && bucket.slot >= 0) baker.releaseSlot(bucket.slot);
    bucket.slot = -1;
    bucket.ready = false;
    bucket.mesh = null;
    bucket.material = null;
    stats.shadowKinds = bucketList.length;
  }

  /**
   * The bucket a body's kind casts from: its type, its ship kind and the model itself. A kind seen
   * for the first time is only queued here; its model is measured and its footprint baked between
   * frames, so it casts from its second or third frame on and no frame pays for a new kind.
   */
  function bucketFor(entity, poseNode) {
    if (!baker) return null;
    const data = entity.data || NO_DATA;
    const shipId = entity.shipId || data.shipId || data.role || data.kind || '';
    let cached = poseKeys.get(poseNode);
    if (!cached || cached.type !== entity.type || cached.shipId !== shipId) {
      const prefix = entity.type === 'ship' || entity.type === 'drone' || entity.type === 'freighter'
        ? `ship:${shipId}` : entity.type;
      cached = { type: entity.type, shipId, prefix, key: null, box: null, node: poseNode, asked: frameStamp };
      poseKeys.set(poseNode, cached);
      pendingMeasure.push(cached);
      stats.shadowPending = pendingBakes.length + pendingMeasure.length;
      scheduleSlice();
    }
    cached.asked = frameStamp;
    if (!cached.key) return null;
    let bucket = buckets.get(cached.key);
    if (bucket === undefined) {
      bucket = makeBucket(cached.key, cached.box);
      buckets.set(cached.key, bucket);
      requestBake(bucket);
    }
    bucket.used = frameStamp;
    return bucket.ready && !bucket.failed ? bucket : null;
  }

  function poolBucketFor(poolBucket) {
    const geometry = poolBucket.geometry;
    if (!geometry) return null;
    let box = poolBoxes.get(geometry);
    if (box === undefined) {
      box = shadowBoxForGeometry(geometry);
      poolBoxes.set(geometry, box);
    }
    if (!box) return null;
    const key = `pool#${box.fingerprint}`;
    let bucket = buckets.get(key);
    if (bucket === undefined) {
      bucket = makeBucket(key, box);
      bucket.wantedCapacity = Math.max(SHADOW_BUCKET_CAPACITY, poolBucket.capacity || 0) | 0;
      buckets.set(key, bucket);
      requestBake(bucket);
    }
    bucket.used = frameStamp;
    return bucket.ready && !bucket.failed ? bucket : null;
  }

  function growBucket(bucket, needed) {
    let next = bucket.capacity;
    while (next < needed) next *= 2;
    const old = bucket.mesh;
    bucket.capacity = next;
    const mesh = publishBucket(bucket);
    mesh.instanceMatrix.array.set(old.instanceMatrix.array);
    root.remove(old);
    old.dispose();
    bucket.mesh = mesh;
  }

  function pushShadow(bucket, matrix, sourceOffset, vx, vz) {
    // A kind's first frames fade its shadows in (`_light` is scratch, filled again for the next body).
    _light.strength *= clamp01((runClockS - bucket.appearedAt) / SHADOW_APPEAR_S);
    if (_light.strength <= SHADOW_MIN_STRENGTH) return false;
    if (!computeShadowInstance(matrix, bucket.box, vx, vz, _light, floorY, _instance, 0, sourceOffset)) return false;
    const index = bucket.count;
    if (index >= bucket.capacity) growBucket(bucket, index + 1);
    bucket.mesh.instanceMatrix.array.set(_instance, index * 16);
    bucket.count = index + 1;
    return true;
  }

  // ---- Marks from real events ----

  function deterministicAngle(x, z) {
    return hash01(Math.imul(Math.round(x * 13), 374761393) ^ Math.imul(Math.round(z * 17), 668265263) ^ ring.serial) * TAU;
  }

  function lightAt(x, z) {
    return sampleLightDirectionField(lightDirectionField, x - hallCenterX, z - hallCenterZ, _key, _light,
      fieldAnswers ? fireLamps : lamps);
  }

  function markLampAt(x, z) {
    const hallX = x - hallCenterX;
    const hallZ = z - hallCenterZ;
    // Marks use the stored intensity. Shadow reach still depends on the individual lamps.
    if (!readStoredLightField(lightDirectionField, hallX, hallZ, _light)) {
      sampleLightDirectionField(null, hallX, hallZ, _key, _light, lamps);
    }
    return _light.lamp;
  }

  function lightAwayAngle(x, z) {
    return Math.atan2(lightAt(x, z).awayZ, _light.awayX);
  }

  function entityAt(state, id) {
    if (id == null || !state || !state.entities || typeof state.entities.get !== 'function') return null;
    return state.entities.get(id) || null;
  }

  function entityPos(state, id) {
    const entity = entityAt(state, id);
    return entity && entity.pos && Number.isFinite(entity.pos.x) && Number.isFinite(entity.pos.z) ? entity.pos : null;
  }

  function isFireRoomKill(payload) {
    if (!payload) return false;
    const dt = String(payload.damageType || payload.kind || payload.cause || '').toLowerCase();
    const kid = String(payload.killerId || payload.hazardId || payload.source || '').toLowerCase();
    return dt === 'fire' || dt === 'thermal' || dt === 'heat' || dt === 'burn'
      || kid.includes('hearth') || kid.includes('smelter') || kid.includes('furnace')
      || kid.includes('kiln') || kid.includes('slag') || kid === 'planet_limb' || kid === 'star_corona';
  }

  function isPressRoomKill(payload) {
    if (!payload) return false;
    const dt = String(payload.damageType || payload.kind || payload.cause || '').toLowerCase();
    const kid = String(payload.killerId || payload.hazardId || payload.source || '').toLowerCase();
    return dt === 'crush' || kid.includes('press') || kid.includes('crusher') || kid.includes('ram');
  }

  // Totem marks (an Arc Coil strike, a crucible's wake): a ring of (slot, birth serial) pairs in birth order.
  // Live and fading marks both stay in it until the fade finishes, so the cap of 120 is the real number on the
  // floor. The first `totemFading` entries are the ones already fading (fades start oldest first, so they are
  // always a prefix). A pair whose slot was reused for something else (the serial no longer matches) is stale.
  // Kill and blast scorches are not in this ring and are never evicted by it.
  const totemSlot = new Int32Array(FLOOR_MARK_TOTEM_CAP).fill(-1);
  const totemSerial = new Uint32Array(FLOOR_MARK_TOTEM_CAP);
  let totemHead = 0;
  let totemCount = 0;
  let totemFading = 0;

  function totemEntryLive(at) {
    const slot = totemSlot[at];
    return slot >= 0 && ring.active[slot] === 1 && ring.birthOrder[slot] === totemSerial[at];
  }

  function popTotemHead() {
    totemHead = (totemHead + 1) % FLOOR_MARK_TOTEM_CAP;
    totemCount -= 1;
    if (totemFading > 0) totemFading -= 1;
  }

  function addTotemMark(x, z, size, angle, sizeAcross) {
    if (!active) return -1;
    while (totemCount > 0 && !totemEntryLive(totemHead)) popTotemHead();
    const liveCap = FLOOR_MARK_TOTEM_CAP - FLOOR_MARK_TOTEM_FADE_RESERVE;
    while (totemCount - totemFading >= liveCap) {
      const at = (totemHead + totemFading) % FLOOR_MARK_TOTEM_CAP;
      if (totemEntryLive(at)) ring.retireSlot(totemSlot[at], FLOOR_MARK_TOTEM_FADE_S);
      totemFading += 1;
    }
    while (totemCount >= FLOOR_MARK_TOTEM_CAP) {
      // Wait until the old mark is visually gone before reusing its slot.
      if (totemEntryLive(totemHead)) {
        const old = totemSlot[totemHead];
        ring.retireSlot(old, FLOOR_MARK_TOTEM_FADE_S);
        if (ring.fadeFraction(old) < 0.99) return -1;
        ring.cutShortSlot(old);
      }
      popTotemHead();
    }
    // A full floor never queues a totem mark and never pops a visible one. A char takes a fade that is almost completely
    // gone and is not one of the fades nearest to finishing, which serve the queued marks (as many as are queued).
    // The oldest marks keep short fades in flight so one is always ripening; a char with none is skipped, and the
    // next one, stretched over the ground towed, covers the gap.
    if (ring.activeCount >= ring.capacity) {
      const queued = ring._pendCount;
      let freed = false;
      if (totemFading > 0 && totemEntryLive(totemHead)) {
        const head = totemSlot[totemHead];
        if (ring.fadeFraction(head) >= 0.99 && ring.fadesNearerDone(head) >= queued) {
          freed = ring.cutShortSlot(head);
          popTotemHead();
        }
      }
      if (!freed) freed = ring.cutShortMostFaded(0.99, queued) >= 0;
      // Keep enough fades in flight for a continuous wake and any queued combat marks.
      let fading = ring.fadingCount();
      while (fading < queued + 16) {
        if (ring._beginRetireOldest(FLOOR_MARK_TOTEM_FADE_S) < 0) break;
        fading += 1;
      }
      if (!freed) return -1;
    }
    const slot = ring.add(FLOOR_MARK_KIND.scorch, x, z, size, angle, 0, sizeAcross);
    if (slot < 0) return -1;
    const at = (totemHead + totemCount) % FLOOR_MARK_TOTEM_CAP;
    totemSlot[at] = slot;
    totemSerial[at] = ring.birthOrder[slot];
    totemCount += 1;
    return slot;
  }

  /** An Arc Coil strike grounded at (x, z): a small round scorch, soot, never a glow. */
  function addStrikeScorch(x, z) {
    const visible = 5 + 4 * hash01(Math.imul(Math.round(x * 8), 73856093) ^ Math.imul(Math.round(z * 8), 19349663));
    const size = visible / FLOOR_MARK_SCORCH_FILL;
    return addTotemMark(x, z, size, deterministicAngle(x, z), size);
  }

  /** One crucible wake sample: a char streak laid along the tow heading. */
  function addWakeChar(x, z, heading, reach) {
    // `reach` is the distance towed since the last char: the streak stretches over it so a fast tow reads as one burn.
    const base = 9 / FLOOR_MARK_SCORCH_FILL;
    const gap = Number.isFinite(reach) && reach > 0 ? Math.min(reach + 4, FLOOR_MARK_WAKE_CHAR_MAX_WU) / FLOOR_MARK_SCORCH_FILL : 0;
    const length = Math.max(base, gap);
    return addTotemMark(x, z, length, heading, base * 0.62);
  }

  /** A scorch of a decided visible size (the table, or a wall half-moon's share of it). */
  function addSizedScorch(x, z, visibleSize, angle, hero = false) {
    const visible = finite(visibleSize, FLOOR_MARK_SCORCH_HEAVY_WU);
    if (!(visible > 0)) return -1;
    const ang = angle === undefined ? deterministicAngle(x, z) : finite(angle, 0);
    const size = visible / FLOOR_MARK_SCORCH_FILL;
    return ring.add(FLOOR_MARK_KIND.scorch, x, z, size, ang, 0, size, hero);
  }

  // Explosions keep their blast-radius sizing: a detonation has no victim class to read.
  function addScorch(x, z, blastRadius) {
    const visible = clamp(finite(blastRadius, 24), 8, 90) * 0.8 * 2;
    return addSizedScorch(x, z, visible);
  }

  function inFoundry() {
    return !!(boundState && boundState.run && boundState.run.arenaId === FOUNDRY_ARENA_ID);
  }

  function insideHall(x, z) {
    return Math.abs(x - hallCenterX) <= FOUNDRY_HALL_HALF_X && Math.abs(z - hallCenterZ) <= FOUNDRY_HALL_HALF_Z;
  }

  /**
   * The nearest wall base to a hall-local point: the point on the wall's inner face (where the
   * floor meets the wall) nearest to (x, z), in world coordinates, with the distance to it.
   * Doors, portals and partition gaps are not wall: the solid intervals skip them.
   */
  function nearestWallBase(x, z) {
    const lx = x - hallCenterX;
    const lz = z - hallCenterZ;
    let best = null;
    for (const name in FOUNDRY_HALL_SIDES) {
      const side = FOUNDRY_HALL_SIDES[name];
      if (!side) continue;
      const openings = [];
      if (name === 'partition_w' || name === 'partition_e') {
        for (let i = 0; i < FOUNDRY_PARTITION_GAPS.length; i++) {
          const gap = FOUNDRY_PARTITION_GAPS[i];
          openings.push([gap.c - gap.h, gap.c + gap.h]);
        }
      } else {
        for (let i = 0; i < FOUNDRY_HALL_PORTALS.length; i++) {
          const portal = FOUNDRY_HALL_PORTALS[i];
          if (portal.side !== name) continue;
          openings.push([portal.along - FOUNDRY_PORTAL_HALF_WIDTH, portal.along + FOUNDRY_PORTAL_HALF_WIDTH]);
        }
      }
      openings.sort((p, q) => p[0] - q[0]);
      let cursor = side.from;
      for (let o = 0; o <= openings.length; o++) {
        const segTo = o < openings.length ? openings[o][0] : side.to;
        if (segTo > cursor) {
          const along = clamp(side.axis === 'x' ? lx : lz, cursor, segTo);
          let bx;
          let bz;
          if (side.axis === 'x') {
            bx = along;
            bz = side.line + side.normal.z * FOUNDRY_WALL_HALF_DEPTH;
          } else {
            bz = along;
            // A partition has two faces: the base on the side the blow came from (each
            // partition's stored normal names only one face, so the blow side decides).
            const isPartition = name === 'partition_w' || name === 'partition_e';
            bx = side.line + (isPartition
              ? (lx < side.line ? -FOUNDRY_WALL_HALF_DEPTH : FOUNDRY_WALL_HALF_DEPTH)
              : side.normal.x * FOUNDRY_WALL_HALF_DEPTH);
          }
          const dx = bx - lx;
          const dz = bz - lz;
          const dist = Math.hypot(dx, dz);
          if (!best || dist < best.dist) best = { x: bx + hallCenterX, z: bz + hallCenterZ, dist };
        }
        if (o < openings.length && openings[o][1] > cursor) cursor = openings[o][1];
      }
    }
    return best;
  }

  /**
   * A hard hit on a wall leaves a half-moon at its base: the scorch centre sits on the wall's
   * inner face, so the wall clips the far half and the room keeps a crescent. Sized at 0.7 of
   * the mover's table size, angled facing the wall.
   */
  function addWallBaseScorch(x, z, mover) {
    if (!inFoundry()) return -1;
    const wall = nearestWallBase(x, z);
    if (!wall || wall.dist > FLOOR_MARK_WALL_SCORCH_RANGE_WU) return -1;
    const moverClass = mover && mover.data ? (mover.data.shipClass || mover.data.class) : null;
    const table = scorchSizeForMass(moverClass || (mover && mover.type), mover && mover.radius);
    const ang = Math.atan2(wall.z - z, wall.x - x);
    return addSizedScorch(wall.x, wall.z, table * FLOOR_MARK_WALL_SCORCH_SHARE, ang);
  }

  /** A room kill by fire: 60 WU of molten slag where the body burned, cooling to a black stain. */
  function addSlag(x, z) {
    return ring.add(FLOOR_MARK_KIND.slagSplash, x, z, FLOOR_MARK_SLAG_SIZE_WU / FLOOR_MARK_SLAG_FILL, deterministicAngle(x, z), 1.0);
  }

  // Which bodies are on fire (entity id -> the run time its Burning was applied). Fed by the
  // combat bus; an entry leaves when the status expires, when Cryo lands, or when it is too old.
  const burningSince = new Map();

  function onStatusApplied(p) {
    if (!p || p.targetId == null) return;
    if (p.statusId === BURNING_STATUS_ID) {
      if (burningSince.size > 512) burningSince.clear();
      burningSince.set(p.targetId, runClockS);
    } else if (p.statusId === CRYO_STATUS_ID) {
      burningSince.delete(p.targetId);
    }
  }

  function onStatusExpired(p) {
    if (p && p.statusId === BURNING_STATUS_ID) burningSince.delete(p.targetId);
  }

  function isBurning(id) {
    const since = burningSince.get(id);
    if (since === undefined) return false;
    if (runClockS - since > FLOOR_MARK_BURNING_MAX_LIFE_S) {
      burningSince.delete(id);
      return false;
    }
    return true;
  }

  function addPressPrintAt(x, z, p) {
    // The print is the throat's own rectangle.
    const lx = x - hallCenterX;
    const lz = z - hallCenterZ;
    let best = null;
    let bestD2 = Infinity;
    for (let i = 0; i < FOUNDRY_FLOOR_THROATS.length; i++) {
      const throat = FOUNDRY_FLOOR_THROATS[i];
      if (p && p.pressId && throat.id !== p.pressId) continue;
      const dx = Math.max(0, Math.abs(lx - throat.x) - throat.hx);
      const dz = Math.max(0, Math.abs(lz - throat.z) - throat.hz);
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; best = throat; }
    }
    if (best && bestD2 < 160 * 160) {
      ring.add(FLOOR_MARK_KIND.pressPrint, hallCenterX + best.x, hallCenterZ + best.z,
        best.hx * 2 / FLOOR_MARK_PRESS_FILL, 0, 1, best.hz * 2 / FLOOR_MARK_PRESS_FILL);
    } else {
      ring.add(FLOOR_MARK_KIND.pressPrint, x, z, FLOOR_MARK_PRESS_DEFAULT_L / FLOOR_MARK_PRESS_FILL, finite(p && p.yaw, 0), 1,
        FLOOR_MARK_PRESS_DEFAULT_W / FLOOR_MARK_PRESS_FILL);
    }
  }

  function recordImpactDent(x, z, momentum) {
    const dentSize = dentSizeForMomentum(momentum);
    if (!(dentSize > 0)) return;
    // The bright lip is the wall of the dish that faces away from the light (the tile's +45 degrees).
    const ang = lightAwayAngle(x, z) - Math.PI / 4;
    ring.add(FLOOR_MARK_KIND.dent, x, z, dentSize / FLOOR_MARK_DENT_FILL, ang, 0);
    // CX-018: a Massive blow (> 20,000) leaves both a dent and a scorch.
    if (momentum >= FLOOR_MARK_DENT_MASSIVE_MOMENTUM) {
      ring.add(FLOOR_MARK_KIND.scorch, x, z, dentSize * 0.85 / FLOOR_MARK_SCORCH_FILL, ang + 0.7, 0);
    }
  }

  function onEntityKilled(p) {
    if (!active || !p || p.reliableGameplayFact === true) return;
    const pos = p.pos || entityPos(boundState, p.id);
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    if (isFireRoomKill(p)) {
      addSlag(pos.x, pos.z);
      return;
    }
    if (isPressRoomKill(p)) {
      addPressPrintAt(pos.x, pos.z, p);
      return;
    }
    // Mineral rock shatters; it does not burn. Ships, drones, husks and containers do.
    if (p.type === 'asteroid') return;
    // It was on fire when it died, so it burned: where it fell the deck is slag, whoever is
    // credited with the kill.
    if (isBurning(p.id)) {
      burningSince.delete(p.id);
      addSlag(pos.x, pos.z);
      return;
    }
    // The room takes credit for a kill only when no pilot's shove put the body there: that is a
    // machine kill, and its own event raises the press print or the slag. Nothing burned.
    const arenaId = boundState && boundState.run && boundState.run.arenaId;
    if (arenaId && (p.killerId === arenaId || p.cause === arenaId)) return;
    // No mark outside the hall: in the Foundry a death past the walls leaves nothing on the deck.
    if (inFoundry() && !insideHall(pos.x, pos.z)) return;
    // Sized by what died: the kill payload carries victimClass (the victim's shipClass), and the
    // body is still in the state at the instant it dies for its class and radius. A class on the
    // table decides the size; an unclassed body defaults by its radius (its blast radius, when
    // the event carries one, as wide as the body itself).
    const victim = entityAt(boundState, p.id);
    const victimClass = p.victimClass || p.shipClass
      || (victim && victim.data && (victim.data.shipClass || victim.data.class)) || p.type;
    const classSize = knownScorchClassSize(victimClass);
    let visibleSize;
    if (classSize !== null) {
      visibleSize = classSize;
    } else if (Number.isFinite(p.blastRadius)) {
      visibleSize = clamp(p.blastRadius, 8, 90) * 0.8 * 2;
    } else {
      visibleSize = scorchSizeForMass(victimClass, finite(p.radius, finite(victim && victim.radius, 14)));
    }
    // SHIFT-25: a boss-tier kill lays its scorch along the blow that killed it, when the receipt
    // carries one (`presentation.direction`, the same vector the dying-hull read uses). The mark
    // keeps its table size and pool slot; only its angle changes, so the tile's long scratch
    // lies along the hit. No usable direction (or a non-boss kill) keeps the deterministic angle.
    const hitAngle = isBossScorchClass(victimClass)
      ? scorchDirectionAngle(p.presentation && p.presentation.direction, null)
      : null;
    const slot = addSizedScorch(pos.x, pos.z, visibleSize, hitAngle ?? undefined, true);
    // Kept for this instant only: a crush event that follows at once takes it back.
    if (deathScorchFrame !== frameStamp) {
      deathScorch.clear();
      deathScorchFrame = frameStamp;
    }
    deathScorch.set(p.id, slot);
  }

  function onExplosion(p) {
    if (!active || !p) return;
    const pos = p.pos || p.position;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    addScorch(pos.x, pos.z, finite(p.blastRadius, finite(p.radius, 34)));
  }

  // The Adventure room killers (a sinkhole, a planet's limb, a star's corona). In the Foundry no
  // body dies this way: there a body dies of fire only through its Burning status, which
  // `onEntityKilled` reads.
  function onStageKillerKill(p) {
    if (!active || !p) return;
    const pos = p.pos || entityPos(boundState, p.entityId);
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    if (isPressRoomKill(p)) {
      addPressPrintAt(pos.x, pos.z, p);
    } else if (isFireRoomKill(p)) {
      addSlag(pos.x, pos.z);
    } else {
      addScorch(pos.x, pos.z, 27);
    }
  }

  function onCrushed(p) {
    if (!active || !p) return;
    const id = p.victimId || p.entityId || p.targetId;
    const pos = p.pos || entityPos(boundState, id);
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    addPressPrintAt(pos.x, pos.z, p);
    // The jaws closed on it: crushed, not burned. Take back the scorch its death just laid.
    const slot = deathScorch.get(id);
    if (slot !== undefined) {
      ring.release(slot);
      deathScorch.delete(id);
    }
  }

  function isSolidSupportEntity(ent) {
    if (!ent) return false;
    if (ent.type === 'station' || ent.type === 'wall' || ent.type === 'obstacle') return true;
    if (ent.data && (ent.data.foundryHallPiece || ent.data.levelSolidBox || ent.data.staticObstacle)) return true;
    return !!(ent.physicsBody && ent.physicsBody.dynamic === false);
  }

  function entityMass(ent) {
    return finite(ent && (ent.physicsBody && ent.physicsBody.mass || ent.mass), 20);
  }

  function onFloorLanding(p) {
    // A body slamming into the deck: momentum is its mass times the speed it arrived with.
    if (!active || !p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return;
    const ent = boundState && boundState.entities && boundState.entities.get ? boundState.entities.get(p.entityId) : null;
    const mass = finite(p.mass, entityMass(ent));
    const momentum = finite(p.momentum, mass * Math.abs(finite(p.speed, 0)));
    if (momentum >= FLOOR_MARK_DENT_MIN_MOMENTUM) recordImpactDent(p.x, p.z, momentum);
  }

  function onPhysicsImpact(p) {
    if (!active || !p || !p.pos) return;
    const ents = boundState && boundState.entities;
    const a = ents && p.aId != null ? ents.get(p.aId) : null;
    const b = ents && p.bId != null ? ents.get(p.bId) : null;
    if (!(p.surface === 'terrain' || p.floorLanding === true || isSolidSupportEntity(a) || isSolidSupportEntity(b))) return;

    let momentum = finite(p.exchangedMomentum, finite(p.dp, 0));
    // Match feel.js pre-solve closing-speed momentum recovery when the solver clamps per-tick dp.
    if (Number.isFinite(p.preSolveClosingSpeed) && p.preSolveClosingSpeed > 0) {
      const ma = a ? entityMass(a) : 0;
      const mb = b ? entityMass(b) : 0;
      const effMass = (ma > 0 && mb > 0) ? (ma * mb) / (ma + mb) : Math.max(ma, mb);
      if (effMass > 0) momentum = Math.max(momentum, effMass * p.preSolveClosingSpeed);
    }
    if (momentum >= FLOOR_MARK_DENT_MIN_MOMENTUM) {
      recordImpactDent(p.pos.x, p.pos.z, momentum);
      // A heavy blow near a wall also crescents its base (the mover is the non-solid body).
      const mover = isSolidSupportEntity(a) ? b : (isSolidSupportEntity(b) ? a : (a || b));
      addWallBaseScorch(p.pos.x, p.pos.z, mover);
    }
  }

  function onCollisionConsequence(p) {
    if (!active || !p) return;
    const pos = p.pos || entityPos(boundState, p.targetId);
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    const ents = boundState && boundState.entities;
    const other = ents && p.otherId != null ? ents.get(p.otherId) : null;
    const momentum = finite(p.exchangedMomentum, 0);
    if (momentum < FLOOR_MARK_DENT_MIN_MOMENTUM) return;
    const solid = p.surface === 'terrain' || p.terrain === true || isSolidSupportEntity(other);
    if (!solid && momentum < FLOOR_MARK_DENT_MASSIVE_MOMENTUM) return;
    recordImpactDent(pos.x, pos.z, momentum);
  }

  function onWhipImpact(p) {
    if (!active || !p) return;
    const pos = p.pos || entityPos(boundState, p.victimId);
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    const mass = finite(p.mass, 20);
    const momentum = finite(p.momentum, mass * finite(p.relSpeed, finite(p.massSpeed, 0)));
    if (momentum < FLOOR_MARK_DENT_MIN_MOMENTUM) return;
    const ents = boundState && boundState.entities;
    const victim = ents ? ents.get(p.victimId) : null;
    const target = ents ? ents.get(p.targetId) : null;
    if (isSolidSupportEntity(victim) || isSolidSupportEntity(target) || momentum >= FLOOR_MARK_DENT_MASSIVE_MOMENTUM) {
      recordImpactDent(pos.x, pos.z, momentum);
    }
  }

  function onEmergentContact(p) {
    if (!active || !p || !p.pos) return;
    const momentum = finite(p.impulse, 0);
    if (momentum < FLOOR_MARK_DENT_MIN_MOMENTUM) return;
    const ents = boundState && boundState.entities;
    const a = ents && p.aId != null ? ents.get(p.aId) : null;
    const b = ents && p.bId != null ? ents.get(p.bId) : null;
    if (isSolidSupportEntity(a) || isSolidSupportEntity(b) || p.surface === 'terrain') {
      recordImpactDent(p.pos.x, p.pos.z, momentum);
    }
  }

  function onBodyLeftLine(bodyId, exitAngle, speed, minSpeed = 25) {
    if (!active || bodyId == null) return;
    const ent = boundState && boundState.entities && boundState.entities.get ? boundState.entities.get(bodyId) : null;
    if (!ent || !ent.pos || !Number.isFinite(ent.pos.x) || !Number.isFinite(ent.pos.z)) return;
    const vx = finite(ent.vel && ent.vel.x, 0);
    const vz = finite(ent.vel && ent.vel.z, 0);
    const spd = Math.max(finite(speed, 0), Math.hypot(vx, vz));
    // A body set down gently is a landing, not a throw: only a throw leaving the Line scrapes.
    if (spd < minSpeed) return;
    const ang = Number.isFinite(exitAngle) ? exitAngle : Math.atan2(vz, vx);
    ring.add(FLOOR_MARK_KIND.scrape, ent.pos.x, ent.pos.z, FLOOR_MARK_SCRAPE_STEP_WU, ang, 0, FLOOR_MARK_SCRAPE_WIDTH_WU);
    claimScrapeSlot(bodyId, ent.pos.x, ent.pos.z, runClockS + THROWN_TRACK_TTL_S);
  }

  function onRunBoundary() {
    ring.clear();
    totemHead = 0;
    totemCount = 0;
    totemFading = 0;
    scrapeEntityIds.fill(null);
    scrapeThrownUntil.fill(0);
    glowTargetId = null;
    glowHasPrev = false;
    // The run clock starts over here: a kind still holding a time from the old run would never
    // come out of its fade. Every kind fades in again with the new run.
    for (let i = 0; i < bucketList.length; i++) bucketList[i].appearedAt = 0;
    runClockS = 0;
    burningSince.clear();
    deathScorch.clear();
  }

  function bindBus(nextBus, state) {
    unbindBus();
    bus = nextBus || null;
    boundState = state || null;
    if (!bus || typeof bus.on !== 'function') return;
    const sub = (event, fn, opts) => {
      const off = bus.on(event, fn, opts);
      if (typeof off === 'function') unsubs.push(off);
    };
    // Deaths & blasts (combat bus).
    sub('entity:killed', onEntityKilled, { committedPresentation: true });
    sub('player:death', (p) => {
      if (active && p && p.pos) addScorch(p.pos.x, p.pos.z, 30, 0.9);
    });
    sub('bombs:detonated', onExplosion);
    sub('charge:detonated', onExplosion);
    sub('chain:detonated', onExplosion);
    sub('environment:detonated', onExplosion);
    sub('swarm:broodBurst', onExplosion);
    sub('combat:shockwavePass', onExplosion);
    // Dents (Heavy/Massive blows >= 6,000 momentum against the floor, a machine's foot or a wall's foot).
    sub('physics:floorLanding', onFloorLanding);
    sub('physics:impact', onPhysicsImpact, { presentation: true });
    sub('combat:collisionConsequence', onCollisionConsequence);
    sub('combat:shattered', (p) => {
      const pos = p?.pos;
      if (active && inFoundry() && p.count > 0 && pos && insideHall(pos.x, pos.z)) {
        ring.add(FLOOR_MARK_KIND.frost, pos.x, pos.z, 46, deterministicAngle(pos.x, pos.z), 0, 38);
      }
    });
    sub('tether:whipImpact', onWhipImpact);
    sub('emergent:contact', onEmergentContact);
    // Line throws & releases: a release only scrapes when the body leaves fast enough to be a throw.
    sub('massline:throw', (p) => onBodyLeftLine(p && (p.payloadId ?? p.targetId), p && p.exitAngle, p && p.payloadSpeed));
    sub('tether:released', (p) => {
      glowTargetId = null;
      glowHasPrev = false;
      onBodyLeftLine(p && (p.targetId ?? p.payloadId), p && p.exitAngle, p && (p.speed ?? p.releaseSpeed), FLOOR_MARK_SCRAPE_MIN_SPEED_WU);
    });
    sub('tether:broken', () => { glowTargetId = null; glowHasPrev = false; });
    // Room kills (the Adventure room killers) and the Foundry's presses.
    sub('stageKiller:kill', onStageKillerKill);
    sub('combat:crushed', onCrushed);
    // Which bodies are on fire: a death while Burning is the Foundry's kill by fire.
    sub('combat:statusApplied', onStatusApplied);
    sub('combat:statusExpired', onStatusExpired);
    // The floor is clean at the start of a run, and only then.
    for (const name of ['run:started', 'game:new', 'game:newGame', 'sector:enter', 'sector:exit', 'save:loaded']) {
      sub(name, onRunBoundary);
    }
  }

  function unbindBus() {
    for (let i = 0; i < unsubs.length; i++) {
      try { unsubs[i](); } catch (_) { /* already gone */ }
    }
    unsubs.length = 0;
    bus = null;
  }

  // ---- Continuous marks: tumbling, thrown and towed bodies ----

  function claimScrapeSlot(entityId, x, z, thrownUntil) {
    let free = -1;
    let oldest = 0;
    let oldestFrame = 0xffffffff;
    for (let i = 0; i < SCRAPE_TRACKER_CAPACITY; i++) {
      if (scrapeEntityIds[i] === entityId) {
        scrapeTouchedFrame[i] = frameCounter;
        if (thrownUntil > scrapeThrownUntil[i]) scrapeThrownUntil[i] = thrownUntil;
        return i;
      }
      if (scrapeEntityIds[i] === null && free < 0) free = i;
      if (scrapeTouchedFrame[i] < oldestFrame) { oldestFrame = scrapeTouchedFrame[i]; oldest = i; }
    }
    const slot = free >= 0 ? free : oldest;
    scrapeEntityIds[slot] = entityId;
    scrapeLastX[slot] = x;
    scrapeLastZ[slot] = z;
    scrapeTouchedFrame[slot] = frameCounter;
    scrapeThrownUntil[slot] = thrownUntil;
    return slot;
  }

  function scrapeSegment(entityId, x, z, thrownUntil) {
    const slot = claimScrapeSlot(entityId, x, z, thrownUntil);
    const dx = x - scrapeLastX[slot];
    const dz = z - scrapeLastZ[slot];
    const dist = Math.hypot(dx, dz);
    if (dist < FLOOR_MARK_SCRAPE_STEP_WU) return;
    ring.add(FLOOR_MARK_KIND.scrape, scrapeLastX[slot] + dx * 0.5, scrapeLastZ[slot] + dz * 0.5,
      Math.min(dist + 4, FLOOR_MARK_SCRAPE_STEP_WU * 1.45), Math.atan2(dz, dx), 0, FLOOR_MARK_SCRAPE_WIDTH_WU);
    scrapeLastX[slot] = x;
    scrapeLastZ[slot] = z;
  }

  function isWithinObstacleMargin(worldX, worldZ, bodyRadius) {
    const lx = worldX - hallCenterX;
    const lz = worldZ - hallCenterZ;
    const reach = FLOOR_MARK_SCRAPE_OBSTACLE_DIST_WU + Math.max(0, bodyRadius || 0);
    for (let i = 0; i < FOUNDRY_FLOOR_OBSTACLES.length; i++) {
      const o = FOUNDRY_FLOOR_OBSTACLES[i];
      const dx = Math.abs(lx - o.x) - o.hx;
      const dz = Math.abs(lz - o.z) - o.hz;
      if (dx > reach || dz > reach) continue;
      if (dx <= 0 || dz <= 0) return true;
      if (dx * dx + dz * dz <= reach * reach) return true;
    }
    return false;
  }

  function pollContinuousMarks(state) {
    if (!state || !state.entities || typeof state.entities.get !== 'function') return;
    const ents = state.entities;

    // 1. Tumbling ships/bodies moving > 60 WU/s (the 60 Hz mirror from src/systems/tumbleStates.js).
    const tumbleBag = state.combat && state.combat.tumble;
    if (tumbleBag) {
      for (const key in tumbleBag) {
        if (!Object.prototype.hasOwnProperty.call(tumbleBag, key)) continue;
        const entry = tumbleBag[key];
        if (!entry || entry.mode !== 'tumbling') continue;
        const numId = Number(key);
        const e = (Number.isFinite(numId) ? ents.get(numId) : null) || ents.get(key);
        if (!e || e.alive === false || !e.pos || !e.vel) continue;
        const spd = Math.hypot(e.vel.x || 0, e.vel.z || 0);
        if (spd > FLOOR_MARK_SCRAPE_MIN_SPEED_WU) scrapeSegment(e.id, e.pos.x, e.pos.z, 0);
      }
    }

    // 2. Previously thrown bodies still moving > 60 WU/s.
    for (let i = 0; i < SCRAPE_TRACKER_CAPACITY; i++) {
      const id = scrapeEntityIds[i];
      if (id === null) continue;
      if (scrapeThrownUntil[i] > runClockS) {
        const e = ents.get(id);
        if (e && e.alive !== false && e.pos && e.vel) {
          if (Math.hypot(e.vel.x || 0, e.vel.z || 0) > FLOOR_MARK_SCRAPE_MIN_SPEED_WU) {
            scrapeSegment(id, e.pos.x, e.pos.z, scrapeThrownUntil[i]);
          }
        } else {
          scrapeEntityIds[i] = null;
          scrapeThrownUntil[i] = 0;
        }
      } else if (frameCounter - scrapeTouchedFrame[i] > 180) {
        scrapeEntityIds[i] = null;
      }
    }

    // 3. The towed body: a glow trail on a loaded swing (the Line's amber, load >= 0.55), 10 WU wide
    //    along the arc, and a scrape when towed > 60 WU/s within 20 WU of the floor's obstacles.
    const player = state.player;
    const tether = (player && player.tether) || state.tether;
    if (!tether || !tether.active || tether.targetId == null) {
      glowTargetId = null;
      glowHasPrev = false;
      return;
    }
    const towed = ents.get(tether.targetId);
    if (!towed || towed.alive === false || !towed.pos) {
      glowTargetId = null;
      glowHasPrev = false;
      return;
    }
    const x = towed.pos.x;
    const z = towed.pos.z;
    const speed = Math.hypot(finite(towed.vel && towed.vel.x, 0), finite(towed.vel && towed.vel.z, 0));
    if (speed > FLOOR_MARK_SCRAPE_MIN_SPEED_WU && isWithinObstacleMargin(x, z, finite(towed.radius, 10))) {
      scrapeSegment(towed.id, x, z, 0);
    }

    const load = Math.max(finite(tether.load, 0), finite(player && player.masslineTelemetry && player.masslineTelemetry.load, 0));
    if (load < FLOOR_MARK_GLOW_MIN_LOAD) {
      glowHasPrev = false;
      return;
    }
    if (glowTargetId !== towed.id || !glowHasPrev) {
      glowTargetId = towed.id;
      glowPrevX = x;
      glowPrevZ = z;
      glowHasPrev = true;
      return;
    }
    const dx = x - glowPrevX;
    const dz = z - glowPrevZ;
    const dist = Math.hypot(dx, dz);
    if (dist < FLOOR_MARK_GLOW_STEP_WU) return;
    ring.add(FLOOR_MARK_KIND.glowTrail, glowPrevX + dx * 0.5, glowPrevZ + dz * 0.5,
      Math.min(dist + 4, FLOOR_MARK_GLOW_STEP_WU * 2.2), Math.atan2(dz, dx), 1.0, FLOOR_MARK_GLOW_WIDTH_WU);
    glowPrevX = x;
    glowPrevZ = z;
  }

  // ---- Per-frame GPU writes ----

  /** Write ring slot `i` into instance `i`. Returns 1 when that instance now shows a mark. */
  function writeMarkInstance(i) {
    const vis = ring.computeSlotVisual(i, _visual);
    const r = i * 4;
    if (!vis.active || vis.alpha <= 0.001) {
      // No mark here: alpha 0 parks the quad off-screen in the vertex shader.
      paramsArray[r + 3] = 0;
      return 0;
    }
    rectArray[r] = vis.worldX - originX;
    rectArray[r + 1] = vis.worldZ - originZ;
    rectArray[r + 2] = vis.sizeX;
    rectArray[r + 3] = vis.sizeZ;
    paramsArray[r] = vis.angle;
    paramsArray[r + 1] = vis.kind;
    paramsArray[r + 2] = vis.shape;
    paramsArray[r + 3] = vis.alpha;
    stateArray[i * 3] = vis.heat;
    stateArray[i * 3 + 1] = vis.steelMix;
    stateArray[i * 3 + 2] = markLampAt(vis.worldX, vis.worldZ);
    return 1;
  }

  /**
   * Put the ring on the GPU. Instance `i` is ring slot `i`, so a mark that changed is rewritten on
   * its own: only the slots the ring flagged since the last sync are visited, and every other mark
   * keeps the instance it already has. A whole floor costs no more per frame than its newest mark.
   */
  function syncMarks() {
    let drawn = marksShown;
    let first = ring.capacity, last = -1;
    if (ring.fullSync) {
      first = 0;
      last = ring.capacity - 1;
      drawn = 0;
      for (let i = 0; i < ring.capacity; i++) {
        const shown = writeMarkInstance(i);
        ring.syncedVisible[i] = shown;
        drawn += shown;
      }
      ring.changedFlag.fill(0);
      ring.changedCount = 0;
      ring.fullSync = false;
    } else {
      for (let c = 0; c < ring.changedCount; c++) {
        const i = ring.changedList[c];
        first = Math.min(first, i);
        last = Math.max(last, i);
        ring.changedFlag[i] = 0;
        const shown = writeMarkInstance(i);
        drawn += shown - ring.syncedVisible[i];
        ring.syncedVisible[i] = shown;
      }
      ring.changedCount = 0;
    }
    marksShown = drawn;
    // Every slot is an instance; the empty ones never leave the vertex shader.
    markGeo.instanceCount = ring.capacity;
    marksMesh.visible = drawn > 0 && marksUniforms.uAtlas.value !== blank;
    const changed = last - first + 1;
    publishRect(first, changed);
    publishParams(first, changed);
    publishState(first, changed);
    ring._dirty = false;
    stats.marksActive = ring.activeCount;
    stats.marksReused = ring.reusedCount;
    stats.marksDraws = drawn > 0 ? 1 : 0;
  }

  function mirrorPoolBucket(poolBucket) {
    const mesh = poolBucket && poolBucket.mesh;
    if (!mesh || mesh.visible === false || !(mesh.count > 0)) return 0;
    const bucket = poolBucketFor(poolBucket);
    if (!bucket) return 0;
    const source = mesh.instanceMatrix.array;
    const records = poolBucket.submittedRecords;
    let added = 0;
    for (let i = 0; i < mesh.count; i++) {
      const record = records && records[i];
      // Detail leaves (veins, shards, optics) are decoration on a body that already casts.
      if (record && record.detailKey) continue;
      const entity = record && record.entity;
      if (entity && !isShadowCasterEntity(entity)) continue;
      const offset = i * 16;
      if (!(source[offset + 13] > floorY - 8)) continue;
      lightAt(source[offset + 12] + originX, source[offset + 14] + originZ);
      trackLight();
      if (pushShadow(bucket, source, offset, finite(entity && entity.vel && entity.vel.x, 0), finite(entity && entity.vel && entity.vel.z, 0))) added += 1;
    }
    return added;
  }

  function visitKeyedPool(poolBucket) {
    mirrorPoolBucket(poolBucket);
  }

  function trackLight() {
    if (_light.strength < stats.shadowStrengthMin) stats.shadowStrengthMin = _light.strength;
    stats.shadowStrengthAvg += _light.strength;
    lightSamples += 1;
  }

  function syncShadows(entityFrame, asteroidPool) {
    frameStamp += 1;
    for (let i = 0; i < bucketList.length; i++) bucketList[i].count = 0;
    lightSamples = 0;
    stats.shadowStrengthAvg = 0;
    stats.shadowStrengthMin = 1;

    // Rocks and chips drawn through the instanced pool cast from the pool's own matrices.
    if (asteroidPool && !asteroidPool.disposed) {
      const variants = asteroidPool.variants;
      if (Array.isArray(variants)) {
        for (let v = 0; v < variants.length; v++) mirrorPoolBucket(variants[v]);
      }
      if (asteroidPool.keyed && asteroidPool.keyed.size > 0) asteroidPool.keyed.forEach(visitKeyedPool);
    }

    const records = entityFrame && Array.isArray(entityFrame.records) ? entityFrame.records : null;
    if (records) {
      for (let i = 0; i < records.length; i++) {
        const record = records[i];
        if (!record || !record.visible || record.viewCulled) continue;
        const entity = record.entity;
        const mesh = record.mesh;
        if (!mesh || !isShadowCasterEntity(entity)) continue;
        // A rock already drawn through the instanced pool casts from there.
        if (record.asteroidInstance && asteroidPool && asteroidPool.byEntity.has(entity.id)) continue;
        // Ships carry tumble pitch/roll and bank on mesh.userData.hull; free bodies carry their pose on the mesh.
        const poseNode = (mesh.userData && mesh.userData.hull) || mesh;
        if (!(poseNode.matrixWorld.elements[13] > floorY - 8)) continue;
        poseNode.updateWorldMatrix(true, false);
        const bucket = bucketFor(entity, poseNode);
        if (!bucket) continue;
        const m = poseNode.matrixWorld.elements;
        lightAt(m[12] + originX, m[14] + originZ);
        trackLight();
        pushShadow(bucket, m, 0, finite(entity.vel && entity.vel.x, 0), finite(entity.vel && entity.vel.z, 0));
      }
    }

    let bodies = 0;
    let draws = 0;
    for (let i = 0; i < bucketList.length; i++) {
      const bucket = bucketList[i];
      bodies += bucket.count;
      bucket.mesh.count = bucket.count;
      bucket.mesh.visible = bucket.count > 0;
      if (bucket.count > 0) {
        bucket.publishShadow(0, bucket.count);
        draws += 1;
      }
    }
    stats.shadowBodies = bodies;
    stats.shadowDraws = draws;
  }

  // ---- Lifecycle ----

  function setActive(nextActive) {
    const flag = nextActive === true;
    // A deck reached before the between-frame slices have painted the atlas draws no marks until
    // they have: the floor is clean for a moment longer, and nothing waits inside this frame.
    if (flag) publishAtlas();
    active = flag;
    root.visible = flag;
    stats.active = flag;
    stats.lightSource = lightDirectionField ? 'field' : (lamps && lamps.length > 0 ? 'lamps' : 'key');
    if (baker && flag) sharedShadowUniforms.uFootprints.value = baker.texture;
    if (!flag) {
      marksMesh.visible = false;
      for (let i = 0; i < bucketList.length; i++) {
        bucketList[i].mesh.count = 0;
        bucketList[i].mesh.visible = false;
      }
      stats.shadowBodies = 0;
      stats.shadowDraws = 0;
      stats.marksDraws = 0;
    }
  }

  function setFloorY(nextY) {
    if (!Number.isFinite(nextY) || nextY === floorY) return;
    floorY = nextY;
    marksUniforms.uFloorY.value = floorY + MARK_Y_OFFSET;
    sharedShadowUniforms.uShadowY.value = floorY + SHADOW_Y_OFFSET;
  }

  function setHallCenter(x, z) {
    hallCenterX = finite(x, 0);
    hallCenterZ = finite(z, 0);
  }

  /** CX-181 §4.3 seam: hand over the hall's stored light-direction field. */
  function setLightDirectionField(field) {
    lightDirectionField = field || null;
    fieldAnswers = storedFieldCanAnswer(lightDirectionField);
  }

  /** The hall's lamps, from the light bake's own spec. Not a per-frame call: the fires are picked out once. */
  function setLamps(next) {
    lamps = next || FOUNDRY_FLOOR_LAMPS;
    fireLamps = lamps.filter((lamp) => lamp.fire);
  }

  function update(dt, context = {}) {
    const started = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : 0; // one-clock: update-cost telemetry

    const nextActive = context.active === undefined ? active : context.active === true;
    if (nextActive !== active) setActive(nextActive);
    if (!active) {
      stats.lastUpdateMs = 0;
      return;
    }

    if (Number.isFinite(context.floorY)) setFloorY(context.floorY);
    if (context.hallCenter) setHallCenter(context.hallCenter.x, context.hallCenter.z);
    if (context.lamps !== undefined && context.lamps !== lamps) {
      const nextLamps = context.lamps || FOUNDRY_FLOOR_LAMPS;
      // Two empty lists differ in nothing worth a new array for.
      if (nextLamps.length > 0 || lamps.length > 0) setLamps(nextLamps);
      else lamps = nextLamps;
    }

    let rebased = false;
    const origin = context.frameOrigin;
    if (origin) {
      const nx = finite(origin.x, 0);
      const nz = finite(origin.z, 0);
      if (nx !== originX || nz !== originZ) {
        originX = nx;
        originZ = nz;
        rebased = true;
      }
    }

    const stepDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    runClockS += stepDt;
    frameCounter = (frameCounter + 1) >>> 0;

    const keyOffset = context.keyLightOffset || context.keyLightDir;
    if (keyOffset) {
      _key.x = finite(keyOffset.x, DEFAULT_KEY_LIGHT_X);
      _key.y = finite(keyOffset.y, DEFAULT_KEY_LIGHT_Y);
      _key.z = finite(keyOffset.z, DEFAULT_KEY_LIGHT_Z);
    } else if (context.keyLight && context.keyLight.position) {
      const kp = context.keyLight.position;
      const kt = context.keyLight.target && context.keyLight.target.position;
      _key.x = kp.x - (kt ? kt.x : 0);
      _key.y = kp.y - (kt ? kt.y : 0);
      _key.z = kp.z - (kt ? kt.z : 0);
    } else {
      _key.x = DEFAULT_KEY_LIGHT_X;
      _key.y = DEFAULT_KEY_LIGHT_Y;
      _key.z = DEFAULT_KEY_LIGHT_Z;
    }

    const state = context.state || boundState;
    if (state) pollContinuousMarks(state);
    // A new frame origin moved every mark relative to it: every instance is rewritten once.
    if (rebased) ring.dirty = true;
    if (ring.step(stepDt) || ring._dirty) syncMarks();
    syncShadows(context.entityFrame, context.asteroidPool);

    if (started > 0) {
      const elapsed = performance.now() - started; // one-clock: update-cost telemetry
      stats.lastUpdateMs = elapsed;
      if (elapsed > stats.maxUpdateMs) stats.maxUpdateMs = elapsed;
    }
    if (lightSamples > 0) stats.shadowStrengthAvg /= lightSamples;
  }

  // A program for the laid shadows is linked before the first playable frame, so no kind's first
  // shadow compiles on a presented frame: one kept subject with the shared shader.
  const warmShadow = shadowMaterialFor([0, 0, 1, 1], sharedShadowUniforms);
  warmShadow.name = 'sf-laid-shadow-material-warm';
  const warmShadowMesh = new THREE.InstancedMesh(shadowQuadGeometry(), warmShadow, 1);
  warmShadowMesh.name = 'SF_LaidShadow_Warm';
  warmShadowMesh.count = 0;
  warmShadowMesh.frustumCulled = false;
  warmShadowMesh.visible = false;
  warmShadowMesh.userData.floorMarksSystem = true;
  root.add(warmShadowMesh);
  stampFloorPool(warmShadowMesh, 'shadow-warm', 1);

  function getCompileSubjects() {
    const out = [marksMesh, warmShadowMesh];
    for (let i = 0; i < bucketList.length; i++) out.push(bucketList[i].mesh);
    return out;
  }

  function dispose() {
    disposed = true;
    if (scene) unregisterPool('decals', poolOwner, scene);
    unbindBus();
    if (root.parent) root.parent.remove(root);
    markGeo.dispose();
    marksMaterial.dispose();
    blank.dispose();
    warmShadow.dispose();
    for (let i = bucketList.length - 1; i >= 0; i--) retireBucket(bucketList[i]);
    buckets.clear();
    pendingBakes.length = 0;
    pendingMeasure.length = 0;
    if (baker) baker.dispose();
    atlasData = null;
  }

  // Atlas data is prepared between frames; the opening gate awaits the bake program.
  idle(atlasSlice);

  return {
    root,
    ring,
    marksMesh,
    marksMaterial,
    shadowMaterial: warmShadow,
    buckets,
    bucketList,
    baker,
    async warmFootprints() {
      if (!baker) return;
      await baker.warm();
      if (pendingBakes.length || pendingMeasure.length) scheduleSlice();
    },
    stats,
    addStrikeScorch,
    addWakeChar,
    add(kind, x, z, size, angle = 0, heat = 0, sizeZ = size) {
      return ring.add(kind, x, z, size, angle, heat, sizeZ);
    },
    clear: onRunBoundary,
    setActive,
    setFloorY,
    setHallCenter,
    setLightDirectionField,
    setLamps,
    bindBus,
    unbindBus,
    update,
    /** Measure every waiting kind and bake up to `budget` footprints now. Only call between frames. */
    flushPendingFootprints(budget = 2) { runPendingBakes(budget, true); },
    /** Finish the mark atlas now (tools and tests). */
    ensureAtlas,
    getCompileSubjects,
    getStats() { return stats; },
    dispose,
  };
}
