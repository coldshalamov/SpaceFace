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

// The entire scoop shares two rails. Neither crosses the cargo or the
// opposite rail, even with a full pocket and the camera inside the cone.
function sideRail(fx, bx, by, bz, side, load) {
  const { dx, dz, x, y, z, reach, spread } = fx.plow;
  const elbow = spread * side * (0.52 + load * 0.05);
  const mx = x + dx * reach * 0.45 - dz * elbow;
  const mz = z + dz * reach * 0.45 + dx * elbow;
  const my = (y + by) * 0.5 + 1.8 * load;
  const alpha = 0.32 + 0.1 * load;
  const { r, g, b } = arcColor;
  emitSustainedStraightCable(fx, bx, by, bz, mx, my, mz, 0.68, r, g, b, alpha, 0, 4);
  emitSustainedStraightCable(fx, mx, my, mz, x + dx * reach - dz * spread * side, y,
    z + dz * reach + dx * spread * side, 0.68, r, g, b, alpha, 0, 5);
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

export function sustainPlowPower(fx, state, hashString) {
  if (state?.fields?.hold || fx._holdRims?.size) sustainHoldPower(fx, state);
  let cone = null;
  // Environmental cones have their own visuals. Bow prongs follow the player's cast.
  for (const field of state?.fields?.active || EMPTY) if (field?.kind === 'cone' && field.center && field.radius > 0
    && Number.isFinite(field.dir?.x) && Number.isFinite(field.dir.z) && field.halfAngleRad > 0
    && field.ownerId != null && field.ownerId === state.playerId) { cone = field; break; }
  if (!cone) {
    // A dropped pocket loses tension at the bow, without a moving release.
    if (fx.plow?.loaded && !fx.plow.launched) {
      const { x, y, z } = fx.plow;
      fx._spark(x, y, z, 0, 0, 0, fx.time, PLOW_LOOK.launchPulseS, 4, 0.2, 0, 0,
        arcColor.r, arcColor.g, arcColor.b, 0, 0, 0, SPARK_SHAPE.GRAIN, SPARK_ADD);
    }
    clearPlowRims(fx);
    fx.plow = null;
    fx.stats.plowHeldBodies = fx.stats.plowArcSegments = 0;
    return;
  }
  const player = powerBody(state, state.playerId, playerPose);
  if (!player) { clearPlowRims(fx); fx.plow = null; return; }
  const t = fx.time, tick = Number.isFinite(state.tick) ? state.tick : Math.round(t * 60);
  const presented = frameViewOf(state) || state.render?.combatActors?.active;
  const dx = presented && Number.isFinite(player.rot) ? Math.cos(player.rot) : cone.dir.x;
  const dz = presented && Number.isFinite(player.rot) ? Math.sin(player.rot) : cone.dir.z;
  const heading = Math.atan2(dz, dx), half = cone.halfAngleRad;
  const local = fx._toLocal(player.pos.x, player.pos.z), x = local.x, z = local.z;
  const mount = fx._plowBowMount || (fx._plowBowMount = { bow: 0, side: 0, y: 0 });
  writePlowBowMount(mount, player, state.render?.meshes?.get(player.id));
  const bow = mount.bow, sideOffset = mount.side, y = mount.y;
  if (!fx.plow) { fx.plow = { seed: hashString(`plow:${cone.id}`), born: t, half, R: cone.radius }; fx.stats.casts++; }
  const rows = collectHeld(fx, state);
  // The pressure ridge rises under captured matter while the leading lip
  // remains at the simulation radius. A full pocket never extends the reach.
  let span = 0, lateralLoad = 0;
  for (const row of rows) {
    const radius = row.body.radius || 8;
    const forward = (row.body.pos.x - player.pos.x) * dx + (row.body.pos.z - player.pos.z) * dz;
    const lateral = (row.body.pos.z - player.pos.z) * dx - (row.body.pos.x - player.pos.x) * dz;
    row.compression = Math.min(1, 0.35 + Math.max(0, row.slot.f - forward) / radius + radius / cone.radius);
    row.bias = Math.max(-1, Math.min(1, (lateral - row.slot.l) / radius));
    lateralLoad += radius * lateral;
    span += 2 * radius;
  }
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
  const bowX = x + dx * bow, bowZ = z + dz * bow;
  const sideX = -dz * sideOffset, sideZ = dx * sideOffset;
  // Only translate the physical apex when there is a presentation pose to follow.
  const center = presented
    ? fx._toLocal(player.pos.x + dx * FIELD_DEFS.cone.originGap, player.pos.z + dz * FIELD_DEFS.cone.originGap)
    : fx._toLocal(cone.center.x, cone.center.z);
  const scoop = fx.plow;
  scoop.loaded = rows.length > 0; scoop.R = cone.radius;
  scoop.x = center.x; scoop.z = center.z; scoop.y = Math.max(1.2, y * 0.6);
  scoop.dx = dx; scoop.dz = dz;
  scoop.reach = Math.cos(half) * cone.radius;
  scoop.spread = Math.sin(half) * cone.radius;
  // Keep the first prong and its rail together at saturation. Otherwise
  // submit the two rails and all local grips in one four-triangle batch.
  const batchArcs = fx.sheets.sustainedRemaining >= 4;
  for (let prong = 0; prong < 2; prong++) {
    const side = prong ? 1 : -1;
    const bx = bowX + sideX * side, bz = bowZ + sideZ * side;
    emitSustainedSheet(fx, bx - dx * 3, y, bz - dz * 3, bx + dx * 3, y, bz + dz * 3,
      1.1, 0.45, 0, 0, arcColor.r * 2, arcColor.g * 2, arcColor.b * 2, SHEET_KIND.TENSION_CABLE,
      arcColor.r * 2, arcColor.g * 2, arcColor.b * 2, 0, 0.9, prong * 0.37, 0, 1);
    if (rows.length && !batchArcs) sideRail(fx, bx, y, bz, side, load);
  }
  if (batchArcs && rows.length) {
    sideRail(fx, bowX - sideX, y, bowZ - sideZ, -1, load);
    sideRail(fx, bowX + sideX, y, bowZ + sideZ, 1, load);
    for (const row of rows) gripBody(fx, row, load);
  }
  const light = fx._plowLightSpec || (fx._plowLightSpec = { color: PLOW_LOOK.color, intensity: 14 });
  light.x = player.pos.x + dx * bow; light.y = y + 8; light.z = player.pos.z + dz * bow;
  light.intensity = 6 + 8 * load; light.radius = cone.radius; light.until = t + 1 / 30;
  powerLight(fx, fx.plow.lightKey || (fx.plow.lightKey = `plow:${state.playerId}`), light);
  // Thin open leading-edge ridge showing live cone reach without filling the cone or closing a ring.
  emitSustainedSheet(fx, scoop.x, scoop.y, scoop.z, heading, cone.radius, cone.radius,
    4 + 4 * load, 4 + 4 * load, 1.6 + 4.2 * load, half,
    arcColor.r * 1.45, arcColor.g * 1.45, arcColor.b * 1.45, SHEET_KIND.BOW_WALL,
    arcColor.r, arcColor.g, arcColor.b, 0.06 + load * 0.22, 0.58, 0.29, (lateralLoad < 0 ? -1 : 1) * (1.6 + 1.4 * load), -1);
  if (fx.host.distortion && !fx.reduced.motion) {
    const front = fx._plowDistortionSpec || (fx._plowDistortionSpec = {
      y: 0, mode: 2, speed: 0, strength: 1, maxPixels: 10, width: 5.5, life: 0.04,
    });
    front.x = scoop.x; front.z = scoop.z; front.radius = cone.radius; front.from = cone.radius;
    front.arcStart = heading - half; front.arcSpan = half * 2;
    fx.host.distortion(front);
  }
  if (fx.plow.lastGrindTick !== tick) {
    grindingContacts(fx, rows, tick);
    if (tick % 3 === 0) fx.plow.gripped = rows.length > 1;
    fx.plow.lastGrindTick = tick;
  }
  fx.stats.plowHeldBodies = rows.length;
  fx.stats.plowArcSegments = rows.length ? 4 + rows.length * PLOW_LOOK.segments : 0;
}

export function emitPlowLaunchedPower(fx, payload, state) {
  clearPlowRims(fx);
  if (fx.plow) fx.plow.launched = true;
  const dir = payload?.dir;
  if (!payload?.ids?.length || !Number.isFinite(dir?.x) || !Number.isFinite(dir.z)) return;
  // The launch receipt survives a worker publication without per-body gameplay data.
  let strokes = 0;
  if (Number.isFinite(payload?.energisedUntil)) for (const id of payload.ids || EMPTY) {
    const body = powerBody(state, id, trailPose);
    if (!body) continue;
    // Two strokes per load, capped at the old 24 launch streaks.
    if (fx._plowLaunches == null) fx._plowLaunches = new Map();
    if (strokes < 24) {
      const { x, z } = fx._toLocal(body.pos.x, body.pos.z);
      const r = body.radius || 8;
      const speed = fx.reduced.motion ? 0 : Math.min(320, payload.speed);
      for (let side = -1; side <= 1; side += 2) {
        fx._spark(x - dir.z * side * r, (body.pos.y || 0) + 2, z + dir.x * side * r,
          dir.x * speed, 0, dir.z * speed, fx.time, PLOW_LOOK.launchPulseS,
          fx.reduced.flash ? 1 : 2, 0.25, 0, 0.06, arcColor.r * 2, arcColor.g * 2, arcColor.b * 2,
          arcColor.r, arcColor.g, arcColor.b, SPARK_SHAPE.STREAK, SPARK_ADD);
        strokes++;
      }
    }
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
