import { FOUNDRY_FLOOR_TOP_Y } from '../../../data/foundryHall.js';
import { FOUNDRY_ARENA_ID } from '../../../data/swarmArenaLayout.js';
// PowerVisuals — the five powers' three-beat physical force choreography (POWERS-LOOK-1).
//
// Each power speaks in three readable beats — Anticipation, Release, Afterglow — using:
//   - ForceSheetField (pooled 3D curved pressure walls, silky tapered intake streams, continuous
//     high-tension cables & crackling arcs, sharp machined clamp vanes, dark carbon scorch with
//     fine cooling magma cracks, subtle thermal vapor, deep dark gravitational throat)
//   - the spark ring (fast kinetic streaks, angular metal/rock chips, surface dust, cooling embers)
//   - Existing DistortionField & fixed EventLight pool (zero added THREE lights, zero per-frame allocs)
//
// Hard law (owner 2026-11-28): ZERO rings ("Sonic rings" forbidden). Every shockwave is an open,
// broken directional crest or sculpted 3D bow wall; every glow has a visible physical source and
// throws real light onto nearby hulls and asteroid faces.
import { SHEET_KIND } from './forceSheets.js';
import { frameViewOf } from '../../frameView.js';
import { representativeActorForId } from '../../representativeCombatActors.js';

export const TAU = Math.PI * 2;

// The Swarm packet owns its poses and velocities even while the structural mirror is catching up.
// For other bodies use the frame record, keeping world coordinates until the final _toLocal.
export function powerBody(state, id, out) {
  if (id == null) return null;
  const actor = representativeActorForId(state, id);
  // A light row is no entity: the picture's row view (lightSwarmHost) owns its drawn pose.
  const row = !actor && typeof id === 'string' ? state?.render?.rowBody?.(id) : null;
  const body = actor || row || state?.entities?.get(id);
  if (!body?.pos || body.alive === false) return null;
  const frame = !actor && !row && frameViewOf(state);
  out.pos.rot = out.pos.y = undefined;
  const pose = (frame && frame.presented(id, out.pos)) || body.pos;
  out.source = body;
  out.id = id;
  out.generation = body.occupantGeneration ?? body.generation;
  out.pos.x = pose.x; out.pos.z = pose.z; out.pos.y = pose.y ?? body.pos.y;
  out.rot = pose.rot ?? body.rot;
  out.radius = body.radius; out.vel = body.vel;
  return out;
}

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

export function emitSustainedStraightCable(fx, x0, y0, z0, x1, y1, z1, width,
  r, g, b, alpha, seed, section) {
  // Negative style carries the segment phase. Sections 0–3 form a cargo
  // grip, sections 4–5 form a shared Plow rail.
  const s = fillSheet(fx, x0, y0, z0, fx.time, x1, y1, z1, -1, width, width, 0, 0,
    r, g, b, SHEET_KIND.TENSION_CABLE, r, g, b, 0, alpha, seed, -1 - section, 1);
  fx.sheets.emitStraightSustained(s);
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
