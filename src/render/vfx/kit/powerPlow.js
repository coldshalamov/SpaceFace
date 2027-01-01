import { powerIdentity } from '../../../data/vfxProfiles.js';
import * as THREE from 'three';
import { SPARK_SHAPE, SPARK_ADD, SPARK_MATTER } from './sparkLook.js';
import { SHEET_KIND } from './forceSheets.js';
import { worldNowFor } from '../../worldFrame.js';
import { frameViewOf } from '../../frameView.js';
import { unit, emitSustainedSheet, emitSustainedStraightCable, powerLight, powerBody } from './powerVisualShared.js';
import { FIELD_DEFS } from '../../../data/fields.js';
import { clearPlowRims, flushPlowRimDrawHandbacks, markPlowRim, PLOW_RIM_STRENGTH } from '../../forceLanguage/plowRim.js';

export const PLOW_LOOK = powerIdentity('rig').picture;
const arcColor = new THREE.Color(PLOW_LOOK.color);
const rimSparkColor = new THREE.Color(PLOW_LOOK.rimColor);
const scratchArc = new Float32Array((PLOW_LOOK.segments + 1) * 2);
const EMPTY = Object.freeze([]);
const playerPose = { pos: {} }, trailPose = { pos: {} };

// An open cradle follows the back of each load. Its heel yields under
// pressure and the two shoulders lean into sideways slip.
export function writePlowGrip(out, x, z, radius, scoop, compression, bias) {
  const { dx, dz } = scoop;
  const heel = radius * (1.05 + 0.21 * compression);
  const slip = radius * 0.14 * bias;
  out[0] = x + radius * (0.16 * dx + 1.12 * dz);
  out[1] = z + radius * (0.16 * dz - 1.12 * dx);
  out[2] = x - dx * (0.76 * radius - slip) + dz * 0.84 * radius;
  out[3] = z - dz * (0.76 * radius - slip) - dx * 0.84 * radius;
  out[4] = x - dx * heel;
  out[5] = z - dz * heel;
  out[6] = x - dx * (0.76 * radius + slip) - dz * 0.84 * radius;
  out[7] = z - dz * (0.76 * radius + slip) + dx * 0.84 * radius;
  out[8] = x + radius * (0.16 * dx - 1.12 * dz);
  out[9] = z + radius * (0.16 * dz + 1.12 * dx);
  return out;
}

/** Reuse the authored visual extent so the prongs sit on the drawn bow. */
export function writePlowBowMount(out, player, root) {
  const bounds = root?.userData?.visualBounds;
  const radius = Math.max(6, player.radius || 12);
  const size = bounds?.size, center = bounds?.center;
  out.bow = size?.[0] > 0 ? (center?.[0] || 0) + size[0] * 0.5 + 0.6 : radius * 0.82 + 0.6;
  out.side = size?.[2] > 0 ? Math.max(0.7, size[2] * 0.25) : radius * 0.32;
  out.y = (player.pos.y || 0) + (size?.[1] > 0 ? (center?.[1] || 0) + size[1] * 0.2 : 2);
  return out;
}

function collectHeld(fx, state) {
  const rows = fx._plowPocket || (fx._plowPocket = []);
  const cache = fx._plowRowCache || (fx._plowRowCache = []);
  rows.length = 0;
  for (const held of state?.fields?.plow?.held || EMPTY) {
    let row = cache[rows.length];
    if (!row) row = cache[rows.length] = { body: { pos: {} } };
    if (!powerBody(state, held.id, row.body)) continue;
    if (held.generation !== row.body.generation) continue;
    row.slot = held;
    rows.push(row);
  }
  return rows;
}

function gripBody(fx, row, load, scoop = fx.plow) {
  const { body, compression, bias } = row;
  const { x, z } = fx._toLocal(body.pos.x, body.pos.z);
  const radius = body.radius || 8, hitY = (body.pos.y || 0) + 0.6;
  writePlowGrip(scratchArc, x, z, radius, scoop, compression, bias);
  const { r, g, b } = arcColor;
  const width = Math.min(radius * 0.2, 0.85 + 0.55 * compression);
  const alpha = (0.62 + 0.13 * compression) * (1 - 0.28 * load);
  let y0 = hitY + radius * 0.32;
  for (let segment = 0; segment < PLOW_LOOK.segments; segment++) {
    const y1 = hitY + radius * 0.08 * (segment - 1) ** 2;
    emitSustainedStraightCable(fx, scratchArc[segment * 2], y0, scratchArc[segment * 2 + 1],
      scratchArc[(segment + 1) * 2], y1, scratchArc[(segment + 1) * 2 + 1],
      width, r, g, b, alpha, compression, segment);
    y0 = y1;
  }
}

function grindingContacts(fx, rows, tick) {
  if (tick % 3 !== 0 || fx.reduced.motion || fx.reduced.flash) return;
  const maxPairs = 16;
  let emittedPairs = 0;
  for (let i = 0; i < rows.length && emittedPairs < maxPairs; i++) {
    const a = rows[i].body;
    for (let j = i + 1; j < rows.length && emittedPairs < maxPairs; j++) {
      const b = rows[j].body;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, distance = Math.hypot(dx, dz);
      const sumRadius = (a.radius || 8) + (b.radius || 8);
      if (!(distance > 0.01) || distance > sumRadius + 3.0) continue;
      const relativeX = (b.vel?.x || 0) - (a.vel?.x || 0);
      const relativeZ = (b.vel?.z || 0) - (a.vel?.z || 0);
      const slip = (relativeZ * dx - relativeX * dz) / distance;
      const press = -(relativeX * dx + relativeZ * dz) / distance;
      const work = Math.min(1, (Math.abs(slip) + Math.max(0, press)) / 45);
      // Settled material rides in the scoop. Rubbing or closing faces
      // shed small chips with the velocity of the moving pinch point.
      if (work < .025 && fx.plow.gripped) continue;
      emittedPairs++;
      const share = (a.radius || 8) / sumRadius;
      const local = fx._toLocal(a.pos.x + dx * share, a.pos.z + dz * share), x = local.x, z = local.z;
      const y = ((a.pos.y || 0) + (b.pos.y || 0)) * 0.5 + 1.8;
      const seed = Math.imul(tick, 31) ^ Math.imul(a.id, 53) ^ Math.imul(b.id, 97);
      const tx = -dz / distance, tz = dx / distance;
      for (let side = -1; side <= 1; side += 2) {
        const speed = (32 + 73 * unit(seed, side + 2)) * (.48 + work * .52);
        const jitter = (unit(seed, side + 7) - 0.5) * 0.45;
        const vx = (a.vel?.x || 0) + relativeX * share + (tx * side + dx / distance * jitter) * speed;
        const vz = (a.vel?.z || 0) + relativeZ * share + (tz * side + dz / distance * jitter) * speed;
        fx._spark(x, y, z, vx, 14 + 10 * unit(seed, side + 11), vz,
          fx.time, .12 + .074 * work, 1.35, .39, 1.5, .08,
          rimSparkColor.r * 4.6, rimSparkColor.g * 4.6, rimSparkColor.b * 4.6,
          rimSparkColor.r * 1.1, rimSparkColor.g * 0.7, rimSparkColor.b * 0.2,
          SPARK_SHAPE.STREAK, SPARK_ADD);
      }
      fx._spark(x, y, z, (a.vel?.x || 0) * 0.6 + tx * 24 * (unit(seed, 19) - 0.5), 4,
        (a.vel?.z || 0) * 0.6 + tz * 24 * (unit(seed, 23) - 0.5),
        fx.time, 0.46, 2.0, 2.8, 1.2, 0, 0.36, 0.31, 0.26, 0.16, 0.14, 0.12, SPARK_SHAPE.GRAIN, SPARK_MATTER * 0.7);
    }
  }
}

const holdRows = [], holdScoop = { dx: 1, dz: 0 };
/** The trial of the friend's hold (?friendHold=1), in the Plow's own amber: each body cupped from outside, one line
 *  from the bow to the knot. Its own look waits for the friend. */
function sustainHoldPower(fx, state) {
  const hold = state.fields.hold, rims = fx._holdRims || (fx._holdRims = new Map());
  if (hold?.threwAt > (fx._holdThrew ?? -1)) {
    fx._holdThrew = hold.threwAt;
    emitPlowLaunchedPower(fx, { ids: hold.thrown.map((row) => row.id), dir: hold.dir, speed: 260, energisedUntil: hold.glowUntil }, state);
  }
  let n = 0;
  for (const held of hold?.held || EMPTY) {
    const row = holdRows[n] || (holdRows[n] = { body: { pos: {} }, compression: 0.5, bias: 0 });
    if (powerBody(state, held.id, row.body) && row.body.generation === held.generation) n++;
  }
  for (const [id, root] of rims) {
    let live = false;
    for (let i = 0; i < n && !live; i++) live = holdRows[i].body.id === id && state.render?.meshes?.get(id) === root;
    if (!live) { markPlowRim(root, 0); rims.delete(id); }
  }
  const player = n ? powerBody(state, state.playerId, playerPose) : null;
  if (!player) return;
  let cx = 0, cz = 0;
  for (let i = 0; i < n; i++) { cx += holdRows[i].body.pos.x / n; cz += holdRows[i].body.pos.z / n; }
  for (let i = 0; i < n; i++) {
    const row = holdRows[i], { body } = row, root = state.render?.meshes?.get(body.id);
    if (root && rims.get(body.id) !== root) { markPlowRim(root, PLOW_RIM_STRENGTH); rims.set(body.id, root); }
    let dx = cx - body.pos.x, dz = cz - body.pos.z, d = Math.hypot(dx, dz);
    // Alone in the grip, it is cupped from the far side, as if drawn toward the ship.
    if (d < 1) { dx = player.pos.x - body.pos.x; dz = player.pos.z - body.pos.z; d = Math.hypot(dx, dz) || 1; }
    holdScoop.dx = dx / d; holdScoop.dz = dz / d;
    gripBody(fx, row, Math.min(1, n / 16), holdScoop);
  }
  const from = fx._toLocal(player.pos.x, player.pos.z), x = from.x, z = from.z, to = fx._toLocal(cx, cz);
  const dx = to.x - x, dz = to.z - z, d = Math.hypot(dx, dz) || 1, bow = (player.radius || 12) + 2;
  const { r, g, b } = arcColor;
  emitSustainedStraightCable(fx, x + dx / d * bow, (player.pos.y || 0) + 1, z + dz / d * bow, to.x, 1, to.z, 0.9, r, g, b, 0.4, 0, 4);
}

// The player's Plow is the friend: its jaws, its hands on the load and the throw are drawn with the rest of its body
// (render/friendJaws.js). What is left here is the light at the bow, the warm rim on what is held, the chips that held
// bodies knock off each other, and the wakes of what was thrown.
export function sustainPlowPower(fx, state, hashString) {
  if (state?.fields?.hold || fx._holdRims?.size) sustainHoldPower(fx, state);
  let cone = null;
  // Environmental cones have their own visuals.
  for (const field of state?.fields?.active || EMPTY) if (field?.kind === 'cone' && field.center && field.radius > 0
    && Number.isFinite(field.dir?.x) && Number.isFinite(field.dir.z) && field.halfAngleRad > 0
    && field.ownerId != null && field.ownerId === state.playerId) { cone = field; break; }
  if (!cone) {
    clearPlowRims(fx);
    fx.plow = null;
    fx.stats.plowHeldBodies = 0;
    return;
  }
  const player = powerBody(state, state.playerId, playerPose);
  if (!player) { clearPlowRims(fx); fx.plow = null; return; }
  const t = fx.time, tick = Number.isFinite(state.tick) ? state.tick : Math.round(t * 60);
  const presented = frameViewOf(state) || state.render?.combatActors?.active;
  const dx = presented && Number.isFinite(player.rot) ? Math.cos(player.rot) : cone.dir.x;
  const dz = presented && Number.isFinite(player.rot) ? Math.sin(player.rot) : cone.dir.z;
  const half = cone.halfAngleRad;
  const mount = fx._plowBowMount || (fx._plowBowMount = { bow: 0, side: 0, y: 0 });
  writePlowBowMount(mount, player, state.render?.meshes?.get(player.id));
  const { bow, y } = mount;
  if (!fx.plow) { fx.plow = { seed: hashString(`plow:${cone.id}`), born: t, half, R: cone.radius }; fx.stats.casts++; }
  const rows = collectHeld(fx, state);
  let span = 0;
  for (const row of rows) span += 2 * (row.body.radius || 8);
  const load = Math.min(1, span / Math.max(1, 2 * cone.radius * Math.sin(half)));
  const roots = fx._plowRimRoots || (fx._plowRimRoots = new Map());
  for (const [id, root] of roots) {
    let held = false;
    for (const row of rows) if (row.body.id === id) { held = true; break; }
    if (!held || state.render?.meshes?.get(id) !== root) { markPlowRim(root, 0); roots.delete(id); }
  }
  // Landslide may mark several whole hulls in one update. Change each retained cohort once.
  const handbacks = fx._plowRimHandbacks || (fx._plowRimHandbacks = new Map());
  try {
    for (const row of rows) {
      const root = state.render?.meshes?.get(row.body.id);
      if (root) { markPlowRim(root, PLOW_RIM_STRENGTH, handbacks); roots.set(row.body.id, root); }
    }
  } finally {
    if (handbacks.size > 0) flushPlowRimDrawHandbacks(handbacks);
  }
  // Only translate the physical apex when there is a presentation pose to follow.
  const center = presented
    ? fx._toLocal(player.pos.x + dx * FIELD_DEFS.cone.originGap, player.pos.z + dz * FIELD_DEFS.cone.originGap)
    : fx._toLocal(cone.center.x, cone.center.z);
  const scoop = fx.plow;
  scoop.R = cone.radius;
  scoop.x = center.x; scoop.z = center.z; scoop.y = Math.max(1.2, y * 0.6);
  scoop.dx = dx; scoop.dz = dz;
  const light = fx._plowLightSpec || (fx._plowLightSpec = { color: PLOW_LOOK.color, intensity: 14 });
  light.x = player.pos.x + dx * bow; light.y = y + 8; light.z = player.pos.z + dz * bow;
  light.intensity = 6 + 8 * load; light.radius = cone.radius; light.until = t + 1 / 30;
  powerLight(fx, fx.plow.lightKey || (fx.plow.lightKey = `plow:${state.playerId}`), light);
  if (fx.plow.lastGrindTick !== tick) {
    grindingContacts(fx, rows, tick);
    if (tick % 3 === 0) fx.plow.gripped = rows.length > 1;
    fx.plow.lastGrindTick = tick;
  }
  fx.stats.plowHeldBodies = rows.length;
}

export function emitPlowLaunchedPower(fx, payload, state) {
  clearPlowRims(fx);
  const dir = payload?.dir;
  if (!payload?.ids?.length || !Number.isFinite(dir?.x) || !Number.isFinite(dir.z)) return;
  // The launch receipt survives a worker publication without per-body gameplay data.
  if (Number.isFinite(payload?.energisedUntil)) for (const id of payload.ids || EMPTY) {
    const body = powerBody(state, id, trailPose);
    if (!body) continue;
    if (fx._plowLaunches == null) fx._plowLaunches = new Map();
    fx._plowLaunches.set(id, { generation: body.generation, source: body.source, until: payload.energisedUntil });
  }
  const player = powerBody(state, state.playerId, playerPose);
  if (!player) return;
  const mount = fx._plowBowMount || (fx._plowBowMount = { bow: 0, side: 0, y: 0 });
  writePlowBowMount(mount, player, state.render?.meshes?.get(player.id));
  const bow = mount.bow, t = fx.time;
  const gx = player.pos.x + dir.x * bow, gz = player.pos.z + dir.z * bow;
  powerLight(fx, `plow:${state.playerId}`, { x: gx, y: (player.pos.y || 0) + 9, z: gz,
    color: PLOW_LOOK.color, intensity: fx.reduced.flash ? 14 : 18, radius: fx.plow?.R ?? FIELD_DEFS.cone.radius, until: t + PLOW_LOOK.launchPulseS });
}

function emitTrail(fx, body, until, now) {
    const vx = body.vel?.x || 0, vz = body.vel?.z || 0, speed = Math.hypot(vx, vz);
    if (!(speed > 0.001)) return 0;
    const local = fx._toLocal(body.pos.x, body.pos.z), x = local.x, z = local.z;
    const ux = vx / speed, uz = vz / speed, radius = Math.max(2, body.radius || 8);
    const tail = Math.min(82, Math.max(12, speed * 0.12));
    const intensity = Math.min(1, (until - now) / 0.25), y = (body.pos.y || 0) + 1;
    emitSustainedSheet(fx, x - ux * radius * 0.8, y, z - uz * radius * 0.8,
      x - ux * (radius * 0.8 + tail), y, z - uz * (radius * 0.8 + tail),
      radius * 0.42, 0.15, 0.4, 0, arcColor.r * 3, arcColor.g * 3, arcColor.b * 3,
      SHEET_KIND.FLANK_CURTAIN, arcColor.r * 0.3, arcColor.g * 0.3, arcColor.b * 0.3,
      0, 0.7 * intensity, (body.id % 31) / 31, 2.4, 1);
    return 1;
}

export function sustainEnergisedTrails(fx, state) {
  const now = worldNowFor(state), launches = fx._plowLaunches;
  let count = 0;
  if (launches?.size) for (const [id, rec] of launches) {
    const body = powerBody(state, id, trailPose);
    if (now >= rec.until || !body || (rec.generation == null ? rec.source !== body.source : rec.generation !== body.generation)) {
      launches.delete(id);
      continue;
    }
    count += emitTrail(fx, body, rec.until, now);
  }
  for (const source of state?.entityList || EMPTY) {
    const until = source?.data?.energisedUntil;
    if (!(until > now) || source.alive === false || launches?.has(source.id)) continue;
    const body = powerBody(state, source.id, trailPose);
    if (body && body.generation === (source.occupantGeneration ?? source.generation)) count += emitTrail(fx, body, until, now);
  }
  fx.stats.plowTrailBodies = count;
}
