import { SPARK_SHAPE, SPARK_ADD, SPARK_MATTER } from './sparkPoolAdapter.js';
import { SHEET_KIND } from './forceSheets.js';
import { TAU, BODY_TYPES, unit, emitSheet, powerLight, hasPowerDeck, powerDeckY } from './powerVisualShared.js';

export const SHOVE_LOOK = Object.freeze({ color: '#ffd9a0', pulseS: 0.12, frontS: 0.35, frontPieces: 3, arcSpan: 1.1 });
export function shoveFrontRadius(radius, age) { return radius * Math.max(0, Math.min(1, age / SHOVE_LOOK.frontS)); }

export function emitShovePower(fx, gx, gz, R, fieldId, state, { seed }) {
  const local = fx._toLocal(gx, gz), x = local.x, z = local.z, t = fx.time;
  fx.stats.casts++;
  const id = String(fieldId), echo = { id, gx, gz, x, z, R, born: t, seed, alive: true, n: 0, next: t + 0.7, bodies: new Map(),
    light: { x: gx, y: 10, z: gz, color: SHOVE_LOOK.color, intensity: 0, radius: R * 2.5, until: t + 1 / 30 } };
  fx.echoes.set(id, echo);
  // Aim the leading crest through the nearest affected surface. Choose once at deployment
  // so the light travels with its sheet even when the struck body tumbles away.
  let heading = unit(seed, 0) * TAU, nearestSq = R * R;
  for (const body of state?.entityList || []) if (body?.pos && BODY_TYPES.has(body.type)) {
    echo.bodies.set(body.id, { vx: body.vel?.x || 0, vz: body.vel?.z || 0, tick: state.tick, next: t });
    const dx = body.pos.x - gx, dz = body.pos.z - gz, distanceSq = dx * dx + dz * dz;
    if (body.id !== state.playerId && body.alive !== false && distanceSq > 1 && distanceSq <= nearestSq) {
      nearestSq = distanceSq;
      heading = Math.atan2(dz, dx);
    }
  }
  echo.frontX = Math.cos(heading);
  echo.frontZ = Math.sin(heading);
  // The simulation is radial. Three disconnected fronts show outward pressure in every
  // quadrant without outlining a body or closing a circle. Their travel matches the punch beat.
  for (let i = 0; i < SHOVE_LOOK.frontPieces; i++) {
    const angle = heading + i * TAU / SHOVE_LOOK.frontPieces;
    if (fx.host.distortion && !fx.reduced.motion) fx.host.distortion({ x, y: 0.6, z, radius: R,
      strength: 1, life: SHOVE_LOOK.frontS, mode: 2, from: 0, speed: R / SHOVE_LOOK.frontS,
      maxPixels: 5, width: 4, arcStart: (angle - SHOVE_LOOK.arcSpan / 2 + TAU) % TAU, arcSpan: SHOVE_LOOK.arcSpan });
    // A thin material ridge gives the pressure front a silhouette when the floor is featureless.
    emitSheet(fx, x, 0.8, z, t, angle, 0, R, SHOVE_LOOK.frontS,
      9, 14, 5, SHOVE_LOOK.arcSpan / 2, 3.1, 2.15, 1.1, SHEET_KIND.BOW_WALL,
      1.2, 0.65, 0.24, 0.42, 0.9, unit(seed, 20 + i), 1, 1);
  }
  // Deck admissions are sequenced by physical radius/front speed. No remote dust appears before
  // the front reaches it. Chips and sparks retain radial velocity on the existing instanced pool.
  const deck = hasPowerDeck(fx,state), deckY = powerDeckY(fx,state);
  if (deck) for (let i = 0, count = fx.reduced.motion ? 16 : 64; i < count; i++) {
    const angle = unit(seed, 100 + i) * TAU, radius = R * (0.12 + 0.8 * Math.sqrt(unit(seed, 200 + i)));
    const ux = Math.cos(angle), uz = Math.sin(angle), birth = t + SHOVE_LOOK.frontS * radius / R;
    const speed = 65 + unit(seed, 300 + i) * 95, spark = i % 4 === 0;
    fx._spark(x + ux * radius, deckY + (spark ? 0.9 : 0.35), z + uz * radius, ux * speed, 0, uz * speed,
      birth, spark ? 0.28 : 0.62, spark ? 1.2 : 2.6, spark ? 0.35 : 3.4, spark ? 0.5 : 1.6,
      spark ? 0.09 : 0.018, spark ? 3.0 : 0.38, spark ? 1.8 : 0.31, spark ? 0.65 : 0.23,
      0.28, 0.2, 0.13, spark ? SPARK_SHAPE.STREAK : SPARK_SHAPE.CHIP, spark ? SPARK_ADD : SPARK_MATTER);
  }
  sustainShovePower(fx, state);
}

export function emitShoveEcho() { return 0; }

export function sustainShovePower(fx, state) {
  const fields = state?.fields?.active || [], t = fx.time;
  for (const [id, echo] of fx.echoes) {
    let field = null;
    for (const candidate of fields) if (candidate && String(candidate.id) === id) { field = candidate; break; }
    const age = t - echo.born;
    if (!field && age >= 1 / 30) { fx.releasePowerLight?.(`shove:${id}`); fx.echoes.delete(id); continue; }
    if (field?.center) { echo.gx = field.center.x; echo.gz = field.center.z; echo.R = field.radius; }
    const u = Math.max(0, 1 - age / SHOVE_LOOK.pulseS);
    const front = shoveFrontRadius(echo.R, age);
    const fade = Math.max(0, 1 - (age / SHOVE_LOOK.frontS) ** 2);
    const light = echo.light;
    light.x = echo.gx + front * echo.frontX;
    light.z = echo.gz + front * echo.frontZ;
    light.intensity = 11 * u * u + 6 * fade;
    light.radius = echo.R * 0.9;
    light.until = t + 1 / 30;
    powerLight(fx, `shove:${id}`, light);
    for (const body of state?.entityList || []) {
      if (!body?.pos || body.id === state.playerId || body.alive === false || !BODY_TYPES.has(body.type)) continue;
      const dx = body.pos.x - echo.gx, dz = body.pos.z - echo.gz, distance = Math.hypot(dx, dz);
      const vx = body.vel?.x || 0, vz = body.vel?.z || 0;
      let prev = echo.bodies.get(body.id);
      if (!prev) { prev = { vx, vz, tick: state.tick, next: t }; echo.bodies.set(body.id, prev); }
      if (prev.tick === state.tick) continue;
      const gain = distance > 0.01 ? ((vx - prev.vx) * dx + (vz - prev.vz) * dz) / distance : 0;
      prev.vx = vx; prev.vz = vz; prev.tick = state.tick;
      if (!(gain > 0.001) || distance > echo.R + (body.radius || 0) || fx.reduced.motion || t + 1e-8 < prev.next) continue;
      prev.next = t + 0.08;
      const local = fx._toLocal(body.pos.x, body.pos.z), x = local.x, z = local.z;
      const speed = Math.hypot(vx, vz), ux = speed > 1 ? vx / speed : dx / distance, uz = speed > 1 ? vz / speed : dz / distance;
      const radius = Math.max(2, body.radius || 6);
      for (let side = -1; side <= 1; side += 2) fx._spark(x - uz * radius * side, 1.6, z + ux * radius * side,
        vx, 0, vz, t, 0.22, 1.4, 0.3, 0, 0.14, 3.0, 1.9, 0.8, 0.7, 0.38, 0.1, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
  }
}
