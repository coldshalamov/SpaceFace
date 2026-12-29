import { SHEET_KIND } from './forceSheets.js';
import { TAU, unit, emitSustainedSheet, powerLight, sheetLoad } from './powerVisualShared.js';

export const SHOVE_LOOK = Object.freeze({ color: '#ffd9a0', pulseS: 0.12, frontS: 0.35, frontPieces: 3, arcSpan: 1.1 });
export function shoveFrontRadius(radius, age) { return radius * Math.max(0, Math.min(1, age / SHOVE_LOOK.frontS)); }

export function emitShovePower(fx, gx, gz, R, fieldId, state, { seed }) {
  const local = fx._toLocal(gx, gz), x = local.x, z = local.z, t = fx.time;
  fx.stats.casts++;
  const id = fieldId, echo = { id, gx, gz, x, z, R, born: t, seed, alive: true, n: 0, next: t + 0.7,
    light: { x: gx, y: 10, z: gz, color: SHOVE_LOOK.color, intensity: 0, radius: R * 2.5, until: t + 1 / 30 } };
  fx.echoes.set(id, echo);
  echo.frontPieces = SHOVE_LOOK.frontPieces;
  echo.heading = unit(seed, 0) * TAU;
  const heading = echo.heading;
  echo.frontX = Math.cos(heading);
  echo.frontZ = Math.sin(heading);
  // The simulation is radial. Three disconnected fronts show outward pressure in every
  // quadrant without outlining a body or closing a circle. Their travel matches the punch beat.
  for (let i = 0; i < SHOVE_LOOK.frontPieces; i++) {
    const angle = heading + i * TAU / SHOVE_LOOK.frontPieces;
    if (fx.host.distortion && !fx.reduced.motion) fx.host.distortion({ x, y: 0.6, z, radius: R,
      strength: 1, life: SHOVE_LOOK.frontS, mode: 2, from: 0, speed: R / SHOVE_LOOK.frontS,
      maxPixels: fx.budgetActive ? 2 : 5, width: 4, arcStart: (angle - SHOVE_LOOK.arcSpan / 2 + TAU) % TAU, arcSpan: SHOVE_LOOK.arcSpan });
  }
  // Peak the lamp on the deploy receipt. The frame owner submits the three
  // sheets once, after contacts for this step have had a chance to arrive.
  echo.light.intensity = 17;
  echo.light.radius = R * 0.9;
  powerLight(fx, `shove:${id}`, echo.light);
}

export function emitShoveEcho() { return 0; }

export function sustainShovePower(fx, state) {
  const fields = state?.fields?.active || [], t = fx.time;
  for (const [id, echo] of fx.echoes) {
    let field = null;
    for (const candidate of fields) if (candidate?.kind === 'repulsor' && candidate.id === id && candidate.radius > 0) { field = candidate; break; }
    const age = t - echo.born;
    if (!field && (echo.published || age >= 1 / 30)) { fx.releasePowerLight?.(`shove:${id}`); fx.echoes.delete(id); continue; }
    if (field?.center) { echo.published = true; echo.gx = field.center.x; echo.gz = field.center.z; echo.R = field.radius; }
    const u = Math.max(0, 1 - age / SHOVE_LOOK.pulseS);
    const front = shoveFrontRadius(echo.R, age);
    const fade = Math.max(0, 1 - (age / SHOVE_LOOK.frontS) ** 2);
    // A winding field compresses the near bank. The strike is already
    // visible at its receiver. Only the wake travels, then holds at the rim.
    const radius = fx.reduced.motion ? echo.R : Math.min(echo.R, Math.max(4, front));
    const travel = radius / echo.R;
    const compression = field?.phase === 'winding' ? 0.58 : 1;
    for (let i = 0; i < SHOVE_LOOK.frontPieces; i++) {
      const load = sheetLoad(fx, state, echo, i);
      const base = echo.heading + i * TAU / SHOVE_LOOK.frontPieces;
      const angle = base + (load ? Math.sin(echo.loads[i].angle - base) * load * 0.42 : 0);
      // Unequal banks share the same arrival radius and distortion heading.
      const bank = unit(echo.seed, 20 + i);
      const span = SHOVE_LOOK.arcSpan * (0.19 + 0.19 * bank + 0.12 * travel + 0.23 * load);
      const depth = compression * (8 + 7 * travel) * (0.65 + 0.35 * fade + 0.28 * load);
      emitSustainedSheet(fx, echo.x, 0.8, echo.z, angle, radius, radius,
        depth, depth, 3 + 2 * fade, span, 3.1, 2.15, 1.1, SHEET_KIND.BOW_WALL,
        1.2, 0.65, 0.24, 0.42, 0.16 + (0.38 + 0.28 * bank) * fade + 0.56 * load, bank, 1, -1);
    }
    const light = echo.light;
    light.x = echo.gx + front * echo.frontX;
    light.z = echo.gz + front * echo.frontZ;
    light.intensity = 11 * u * u + 6 * fade;
    light.radius = echo.R * 0.9;
    light.until = t + 1 / 30;
    powerLight(fx, `shove:${id}`, light);
  }
}
