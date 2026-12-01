import { FOUNDRY_FLOOR_TOP_Y } from '../../../data/foundryHall.js';
import { FOUNDRY_ARENA_ID } from '../../../data/swarmArenaLayout.js';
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

export const TAU = Math.PI * 2;
export const BODY_TYPES = new Set(['ship', 'asteroid', 'debris', 'pickup', 'payload', 'cargo', 'drone', 'wreck', 'mine']);
export const PLOW_BODY_TYPES = new Set(['asteroid', 'debris', 'wreck', 'cargo', 'payload', 'mine']);

export function unit(seed, i) {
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

export function emitSheet(fx, x0, y0, z0, birth, p1, p2, p3, life, w0, w1, height, bow,
  r0, g0, b0, kind, r1, g1, b1, matter, alpha, seed, speed, ease) {
  const s = fillSheet(fx, x0, y0, z0, birth, p1, p2, p3, life, w0, w1, height, bow,
    r0, g0, b0, kind, r1, g1, b1, matter, alpha, seed, speed, ease);
  fx.sheets.emit(s);
  fx.stats.sheets = (fx.stats.sheets || 0) + 1;
}

export function emitSustainedSheet(fx, x0, y0, z0, p1, p2, p3, w0, w1, height, bow,
  r0, g0, b0, kind, r1, g1, b1, matter, alpha, seed, speed, ease) {
  const s = fillSheet(fx, x0, y0, z0, fx.time, p1, p2, p3, -1, w0, w1, height, bow,
    r0, g0, b0, kind, r1, g1, b1, matter, alpha, seed, speed, ease);
  fx.sheets.emitSustained(s);
  fx.stats.sheets = (fx.stats.sheets || 0) + 1;
}


/** One named source per power instance. Positions are world coordinates. */
export function powerLight(fx, key, spec) {
  if (typeof fx.powerLight === 'function') return fx.powerLight(key, spec);
  if (typeof fx.host?.setPowerLight === 'function') return fx.host.setPowerLight(key, spec);
  // Small recipe fixtures can still observe the old flash-only host. Runtime always owns leases.
  if (typeof fx.host?.flashLight === 'function') {
    return fx.host.flashLight(spec, spec.color, spec.intensity, 0, spec.radius, 1);
  }
  return false;
}

/** The existing light pool and the lab share placement, colour and range conversion. */
export function applyPowerLight(light, spec, toLocal, gain = 1, scratch = { x: 0, z: 0 }) {
  if (!light || !spec) return false;
  if (light._nocturneSource) {
    // Critical tier (4) guarantees simultaneous player powers claim Nocturne's physical point
    // lights ahead of thruster plumes, weapon flashes and fixtures; retired slots are reset by
    // _claimEventLightSlot when reused for ordinary events.
    light._nocturneSource.priority = 4;
    light._nocturneSource.importance = 4;
  }
  const pos = toLocal ? toLocal(spec.x, spec.z, scratch) : spec;
  light.position.set(pos.x, Number.isFinite(spec.y) ? spec.y : 12, pos.z);
  light.color.set(spec.color);
  light.distance = Math.max(0, Number(spec.radius) || 0);
  light.intensity = Math.max(0, Number(spec.intensity) || 0) * gain;
  return true;
}

export function hasPowerDeck(fx, state) {
  const marked = typeof fx?.host?.foundryDeck === 'function' ? fx.host.foundryDeck() : fx?.host?.foundryDeck;
  return marked === true || state?.run?.arenaId === FOUNDRY_ARENA_ID;
}
export function powerDeckY(fx, state) { return hasPowerDeck(fx, state) ? FOUNDRY_FLOOR_TOP_Y : 0; }
