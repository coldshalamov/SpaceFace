import { powerIdentity } from '../../../data/vfxProfiles.js';
import { SHEET_KIND } from './forceSheets.js';
import { POWER_LENS_MAX_PIXELS } from '../../weapons/distortionField.js';
import { unit, sheetLoad, emitSustainedSheet, powerLight } from './powerVisualShared.js';

const PULL = powerIdentity('pull').recipe;
export const PULL_LOOK = Object.freeze({ color: PULL.light.color, rampS: PULL.stages.igniteS,
  releaseS: PULL.stages.releaseS, maxOffsetPx: POWER_LENS_MAX_PIXELS });

export function pullLensOffsetPx(radiusFraction) {
  const r = Math.max(0, Math.min(1, Number(radiusFraction) || 0));
  if (r <= 0 || r >= 1) return 0;
  return PULL_LOOK.maxOffsetPx * Math.min(1, Math.pow(r, 0.72) * Math.pow(1 - r, 1.45) * 3.973);
}

export function emitPullPower(fx, gx, gz, R, fieldId, state, { seed }) {
  const local = fx._toLocal(gx, gz), t = fx.time;
  const id = fieldId;
  fx.stats.casts++;
  // The well keeps the recipe it was cast with until its last thread has drained.
  const well = { id, recipe: PULL, x: local.x, z: local.z, gx, gz, R, seed, heading: seed % 628 * 0.01, born: t, alive: true, releaseAt: null,
    light: { x: gx, y: PULL.light.castYWU, z: gz, color: PULL.light.color, intensity: 0, radius: R, until: t + 1 / 30 } };
  fx.wells.set(id, well);
}

// A ribbon carries the whole current, including its fine upstream dust. The
// distance coordinate is shared by the leading edge, filaments and release.
function drawIntake(fx, w, gain, drain, state) {
  const { inputs, primitives, shape, motion, material, path, reduced } = w.recipe || PULL;
  const moving = fx.reduced.motion ? reduced.motion : fx.budgetActive ? 0.55 : 1;
  const spin = w.seed & 1 ? 1 : -1;
  const phase = w.seed % 628 * 0.01 + spin * (fx.time - w.born) * motion.spinRadS * moving;
  w.heading = phase;
  // An inward path empties towards its throat; the far end of the current goes first.
  const outer = w.R * (path === 'inward' ? 1 - drain * drain : 1);
  const breath = motion.throatRest + gain * (1 - motion.throatRest);
  const throat = Math.min(inputs.radiusWU.throatMaxWU, w.R * inputs.radiusWU.throatFraction)
    * (1 + (breath - 1) * moving);
  const { edge, hot } = material;
  for (let i = 0; i < shape.reaches.length; i++) {
    const seed = unit(w.seed, i);
    const reach = outer * shape.reaches[i];
    if (reach < throat * 0.6) continue;
    const load = sheetLoad(fx, state, w, i);
    const base = phase + i * 1.571 + seed * 0.55;
    const angle = base + (load ? Math.sin(w.loads[i].angle - base) * load * 0.36 : 0);
    emitSustainedSheet(fx, w.x, 1, w.z, angle, reach, throat * shape.mouthFraction,
      Math.min(shape.bankMaxWU, reach * shape.bankFraction * (1 + 0.32 * load)), spin * (shape.twist - i * 0.43), 4, 0,
      edge[0], edge[1], edge[2], SHEET_KIND[primitives.stream], hot[0], hot[1], hot[2],
      0.4, gain * (1 - 0.095 * i + 0.32 * load), seed, 0.76 + seed * 0.43, 1);
  }
  emitSustainedSheet(fx, w.x, 6, w.z, phase, throat, throat,
    1, spin * 0.17, 0, 0, hot[0], hot[1], hot[2], SHEET_KIND[primitives.throat],
    hot[0], hot[1], hot[2], 1, gain, (w.seed % 97) / 97, 0.25, 1);
}

export function emitPullReleaseAfterglow(fx, w, t) {
  const { stages, light: glow } = w.recipe || PULL;
  if (w.releaseAt == null) w.releaseAt = t;
  const age = t - w.releaseAt, u = Math.max(0, 1 - age / stages.releaseS);
  // Drain only the energy which had time to build up before release.
  const gain = Math.min(1, (w.releaseAt - w.born) / stages.igniteS) * u * u;
  drawIntake(fx, w, gain, 1 - u);
  const light = w.light || (w.light = { color: glow.color, y: glow.castYWU });
  light.x = w.gx ?? w.x; light.z = w.gz ?? w.z; light.intensity = glow.intensity * gain; light.radius = w.R;
  light.until = w.releaseAt + stages.releaseS;
  powerLight(fx, `pull:${w.id}`, light);
}

export function sustainPullPower(fx, state) {
  const t = fx.time, fields = state?.fields?.active || [];
  for (const w of fx.wells.values()) w.alive = false;
  for (const field of fields) {
    if (field?.kind !== 'well' || !field.center || !(field.radius > 0)) continue;
    const w = fx.wells.get(field.id);
    if (!w || w.releaseAt != null) continue;
    w.gx = field.center.x; w.gz = field.center.z;
    const local = fx._toLocal(w.gx, w.gz); w.x = local.x; w.z = local.z; w.R = field.radius; w.alive = true; w.published = true;
  }
  for (const [id, w] of fx.wells) {
    const { stages, light: glow } = w.recipe || PULL;
    if (!w.alive) {
      if (!w.published && w.releaseAt == null && t - w.born < 1 / 30) continue;
      if (w.releaseAt != null && t - w.releaseAt >= stages.releaseS) { fx.releasePowerLight?.(`pull:${id}`); fx.wells.delete(id); continue; }
      emitPullReleaseAfterglow(fx, w, t);
      continue;
    }
    const ramp = Math.max(0, Math.min(1, (t - w.born) / stages.igniteS));
    const light = w.light;
    light.x = w.gx; light.y = glow.holdYWU; light.z = w.gz; light.intensity = glow.intensity * ramp; light.radius = w.R; light.until = t + 1 / 30;
    powerLight(fx, `pull:${id}`, light);
    drawIntake(fx, w, ramp, 0, state);
  }
}
