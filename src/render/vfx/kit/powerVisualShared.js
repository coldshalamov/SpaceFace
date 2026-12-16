import { powerIdentity } from '../../../data/vfxProfiles.js';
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
import { SPARK_SHAPE, SPARK_ADD } from './sparkField.js';
import { SHEET_KIND } from './forceSheets.js';
import { frameViewOf } from '../../frameView.js';
import { representativeActorForId } from '../../representativeCombatActors.js';

export const TAU = Math.PI * 2;
export const BODY_TYPES = new Set(['ship', 'asteroid', 'debris', 'pickup', 'payload', 'cargo', 'drone', 'wreck', 'mine']);
export const PLOW_BODY_TYPES = new Set(['asteroid', 'debris', 'wreck', 'cargo', 'payload', 'mine']);

// The Swarm packet owns its poses and velocities even while the structural mirror is catching up.
// For other bodies use the frame record, keeping world coordinates until the final _toLocal.
export function powerBody(state, id, out) {
  if (id == null) return null;
  const actor = representativeActorForId(state, id);
  const body = actor || state?.entities?.get(id);
  if (!body?.pos || body.alive === false) return null;
  const frame = !actor && frameViewOf(state);
  out.pos.rot = undefined;
  const pose = (frame && frame.presented(id, out.pos)) || body.pos;
  out.source = body;
  out.id = id;
  out.generation = body.occupantGeneration ?? body.generation;
  out.pos.x = pose.x; out.pos.z = pose.z; out.pos.y = body.pos.y;
  out.rot = pose.rot ?? body.rot;
  out.radius = body.radius; out.vel = body.vel;
  return out;
}

const receiver = { pos: {} };
// No body search or inferred velocity. A separate stroke pair per accepted load
// keeps competing forces legible even when a constraint arrests the target.
export function showFieldContacts(fx, state, packet) {
  if (!fx || !packet?.contacts) return;
  for (const hit of packet.contacts) {
    const recipe = powerIdentity(hit.kind)?.picture;
    if (recipe?.receiver !== 'accepted-impulse') continue;
    const field = (recipe.source === 'throat' ? fx.wells : fx.echoes).get(String(hit.fieldId));
    if (!field || field.releaseAt != null) continue;
    const body = hit.surface || powerBody(state, hit.targetId, receiver);
    if (!body || body.generation !== hit.generation) continue;
    const dv = Math.hypot(hit.dx, hit.dz);
    if (!(dv > 0)) continue;
    const ux = hit.dx / dv, uz = hit.dz / dv;
    const { x, z } = fx._toLocal(body.pos.x, body.pos.z);
    const width = Math.min(6, Math.max(1.8, (fx.host.wuPerPx?.(x, z) || 0) * 2.4));
    const radius = Math.max(2, body.radius || 6), edge = radius + width * 0.45;
    const y = (body.pos.y || 0) + Math.max(2, radius * 0.22);
    const speed = fx.reduced.motion ? 0 : Math.min(280, width * 20 + 38 * Math.log1p(dv));
    const gain = fx.reduced.flash ? recipe.reducedGain : 1;
    const { hot, cool } = recipe;
    for (let side = -1; side <= 1; side += 2) {
      fx._spark(x - uz * edge * side, y, z + ux * edge * side, ux * speed, 0, uz * speed,
        fx.time, 0.18, width, 0.4, 0, 0.12,
        hot[0] * gain, hot[1] * gain, hot[2] * gain, cool[0], cool[1], cool[2],
        SPARK_SHAPE.STREAK, SPARK_ADD);
    }
  }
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
  // Negative style identifies a section of one four-span tractor filament.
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
