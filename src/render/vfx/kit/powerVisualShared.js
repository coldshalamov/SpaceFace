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
const empty = Object.freeze([]);
function eligible(body, playerId) {
  return body?.pos && body.alive !== false && body.id !== playerId && BODY_TYPES.has(body.type);
}

// The collision hash doesn't include packet-only craft. Gather references once per publication
// across every cast and echo; keep only the velocity samples inside each field's own footprint.
function fieldReceivers(fx, state, view) {
  const rows = fx._fieldRows || (fx._fieldRows = []);
  const packets = view?.active === true ? view.entities : null;
  if (fx._fieldTick === state?.tick && fx._fieldPacketTick === view?.coverageTick &&
      fx._fieldPackets === packets && fx._fieldList === state?.entityList) return rows;
  fx._fieldTick = state?.tick; fx._fieldPacketTick = view?.coverageTick;
  fx._fieldPackets = packets; fx._fieldList = state?.entityList;
  rows.length = 0;
  for (const body of state?.entityList || empty) {
    if (eligible(body, state.playerId) && !packets?.has(body.id)) rows.push(body);
  }
  if (packets) for (const body of packets.values()) {
    if (eligible(body, state.playerId)) rows.push(body);
  }
  return rows;
}

function sampleReceiver(fx, state, field, body, pull, initial) {
  const dx = body.pos.x - field.gx, dz = body.pos.z - field.gz;
  const d2 = dx * dx + dz * dz, reach = field.R + (body.radius || 0);
  if (d2 > reach * reach) return;
  if (initial && !pull && d2 > 1 && d2 <= field.nearestSq) {
    field.nearestSq = d2; field.heading = Math.atan2(dz, dx);
  }
  if (fx.reduced.motion) return;
  const vx = body.vel?.x || 0, vz = body.vel?.z || 0, t = fx.time;
  const generation = body.occupantGeneration ?? body.generation;
  let prev = field.bodies.get(body.id);
  if (!prev || prev.generation !== generation) {
    prev = { vx, vz, generation, next: t };
    field.bodies.set(body.id, prev);
  }
  const marked = pull && field.markedId === body.id && field.markedLife === generation;
  if (marked) field.markedId = null;
  const sign = pull ? -1 : 1;
  const gain = sign * ((vx - prev.vx) * dx + (vz - prev.vz) * dz);
  prev.vx = vx; prev.vz = vz;
  if (!marked && (!(gain > 0) || d2 < 0.01 || gain * gain <= 1e-6 * d2 || t + 1e-8 < prev.next)) return;
  const drawn = powerBody(state, body.id, receiver);
  if (!drawn || drawn.generation !== generation) return;
  prev.next = t + 0.08;
  // Two grazing streaks on the exposed silhouette. A ship drifting sideways still shows the
  // direction of the applied force. A locked target right at the well centre gets a short pinch.
  const rx = drawn.pos.x - field.gx, rz = drawn.pos.z - field.gz, distance = Math.hypot(rx, rz);
  const ux = distance > 0.1 ? sign * rx / distance : 1, uz = distance > 0.1 ? sign * rz / distance : 0;
  const local = fx._toLocal(drawn.pos.x, drawn.pos.z), x = local.x, z = local.z;
  const width = Math.min(6, Math.max(1.8, (fx.host.wuPerPx?.(x, z) || 0) * 2.4));
  const radius = Math.max(2, drawn.radius || 6), edge = radius + width * 0.45;
  const height = (drawn.pos.y || 0) + Math.max(2, radius * 0.22);
  const speed = Math.min(280, Math.max(55, width * 24, Math.hypot(vx, vz)));
  const pinch = marked && distance < radius;
  for (let side = -1; side <= 1; side += 2) {
    const travel = pinch ? edge + width * 2 : edge;
    fx._spark(x - uz * travel * side, height, z + ux * travel * side,
      pinch ? uz * side * speed : ux * speed, 0, pinch ? -ux * side * speed : uz * speed,
      t, 0.22, width, 0.4, 0, 0.14,
      pull ? 2.16 : 3, pull ? 1.79 : 1.9, pull ? 3.1 : 0.8,
      pull ? 0.59 : 0.7, pull ? 0.49 : 0.38, pull ? 0.85 : 0.1, SPARK_SHAPE.STREAK, SPARK_ADD);
  }
}

export function sampleFieldReceivers(fx, state, field, pull, initial = false) {
  const view = state?.render?.combatActors;
  if (!initial && field.markedId == null && field.bodyTick === state?.tick && field.packetTick === view?.coverageTick) return;
  field.bodyTick = state?.tick; field.packetTick = view?.coverageTick;
  const rows = fieldReceivers(fx, state, view);
  for (let i = 0; i < rows.length; i++) sampleReceiver(fx, state, field, rows[i], pull, initial);
  field.markedId = null;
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
  r, g, b, alpha, seed) {
  const s = fillSheet(fx, x0, y0, z0, fx.time, x1, y1, z1, -1, width, width, 0, 0,
    r, g, b, SHEET_KIND.TENSION_CABLE, r, g, b, 0, alpha, seed, 0, 1);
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
