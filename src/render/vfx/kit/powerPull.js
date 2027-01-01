import { powerIdentity } from '../../../data/vfxProfiles.js';
import { POWER_LENS_MAX_PIXELS } from '../../weapons/distortionField.js';
import { powerLight } from './powerVisualShared.js';

// Pull is the friend: its arm, its knot and its hands are drawn with the rest of its body (render/friendPull.js).
// What is left here is the light the knot throws on the room, and how far space bends about it.
const PULL = powerIdentity('pull').recipe;
export const PULL_LOOK = Object.freeze({ color: PULL.light.color, rampS: PULL.stages.igniteS,
  releaseS: PULL.stages.releaseS, maxOffsetPx: POWER_LENS_MAX_PIXELS });

export function pullLensOffsetPx(radiusFraction) {
  const r = Math.max(0, Math.min(1, Number(radiusFraction) || 0));
  if (r <= 0 || r >= 1) return 0;
  return PULL_LOOK.maxOffsetPx * Math.min(1, Math.pow(r, 0.72) * Math.pow(1 - r, 1.45) * 3.973);
}

export function emitPullPower(fx, gx, gz, R, fieldId) {
  const t = fx.time;
  fx.stats.casts++;
  // The well keeps the recipe it was cast with until its light has gone.
  fx.wells.set(fieldId, { id: fieldId, recipe: PULL, R, born: t, alive: true, releaseAt: null,
    light: { x: gx, y: PULL.light.castYWU, z: gz, color: PULL.light.color, intensity: 0, radius: R, until: t + 1 / 30 } });
}

export function sustainPullPower(fx, state) {
  const t = fx.time;
  for (const w of fx.wells.values()) w.alive = false;
  for (const field of state?.fields?.active || []) {
    if (field?.kind !== 'well' || !field.center || !(field.radius > 0)) continue;
    const w = fx.wells.get(field.id);
    if (!w || w.releaseAt != null) continue;
    w.light.x = field.center.x; w.light.z = field.center.z; w.R = field.radius; w.alive = true; w.published = true;
  }
  for (const [id, w] of fx.wells) {
    const { stages, light: glow } = w.recipe, { light } = w;
    if (w.alive) {
      light.y = glow.holdYWU; light.intensity = glow.intensity * Math.max(0, Math.min(1, (t - w.born) / stages.igniteS)); light.until = t + 1 / 30;
    } else {
      if (!w.published && w.releaseAt == null && t - w.born < 1 / 30) continue;
      if (w.releaseAt == null) w.releaseAt = t;
      const u = 1 - (t - w.releaseAt) / stages.releaseS;
      if (u <= 0) { fx.releasePowerLight?.(`pull:${id}`); fx.wells.delete(id); continue; }
      // Only what had time to build up before the release.
      light.intensity = glow.intensity * Math.min(1, (w.releaseAt - w.born) / stages.igniteS) * u * u; light.until = w.releaseAt + stages.releaseS;
    }
    light.radius = w.R;
    powerLight(fx, `pull:${id}`, light);
  }
}
