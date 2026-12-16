import * as THREE from 'three';
import { powerIdentity } from '../../../data/vfxProfiles.js';
import { SHEET_KIND } from './forceSheets.js';
import { POWER_LENS_MAX_PIXELS } from '../../weapons/distortionField.js';
import { unit, emitSustainedSheet, powerLight } from './powerVisualShared.js';

export const PULL_LOOK = Object.freeze({ color: '#d9c8ff', rampS: 0.15, releaseS: 0.2, maxOffsetPx: POWER_LENS_MAX_PIXELS });
const pullColor = new THREE.Color(PULL_LOOK.color);
export function pullLensOffsetPx(radiusFraction) {
  const r = Math.max(0, Math.min(1, Number(radiusFraction) || 0));
  if (r <= 0 || r >= 1) return 0;
  return PULL_LOOK.maxOffsetPx * Math.min(1, Math.pow(r, 0.72) * Math.pow(1 - r, 1.45) * 3.973);
}

export function emitPullPower(fx, gx, gz, R, fieldId, state, { seed }) {
  const local = fx._toLocal(gx, gz), t = fx.time;
  const id = String(fieldId);
  fx.stats.casts++;
  const well = { id, x: local.x, z: local.z, gx, gz, R, seed, born: t, alive: true, releaseAt: null,
    light: { x: gx, y: 26, z: gz, color: PULL_LOOK.color, intensity: 0, radius: R, until: t + 1 / 30 } };
  fx.wells.set(id, well);
}

const picture = powerIdentity('pull').picture;
const intake = picture.intake;

// A ribbon carries the whole current, including its fine upstream dust. The
// distance coordinate is shared by the leading edge, filaments and release.
function drawIntake(fx, w, gain, drain) {
  const spin = w.seed & 1 ? 1 : -1;
  const phase = w.seed % 628 * 0.01 + (fx.reduced.motion ? 0 : spin * (fx.time - w.born) * 0.52);
  const outer = w.R * (fx.reduced.motion ? 1 : 1 - drain * drain);
  const throat = Math.min(54, w.R * intake.throatFraction) * (fx.reduced.motion ? 1 : 0.54 + gain * 0.46);
  const edge = intake.edge, hot = picture.hot;
  for (let i = 0; i < intake.reaches.length; i++) {
    const seed = unit(w.seed, i);
    const reach = outer * intake.reaches[i];
    if (reach < throat * 0.6) continue;
    const angle = phase + i * 1.571 + seed * 0.55;
    emitSustainedSheet(fx, w.x, 1, w.z, angle, reach, throat * 0.34,
      Math.min(28, reach * 0.17), spin * (intake.twist - i * 0.43), 4, 0,
      edge[0], edge[1], edge[2], SHEET_KIND.ACCRETION, hot[0], hot[1], hot[2],
      0.4, gain * (1 - 0.095 * i), seed, 0.76 + seed * 0.43, 1);
  }
  emitSustainedSheet(fx, w.x, 6, w.z, phase, throat, throat,
    1, spin * 0.17, 0, 0, hot[0], hot[1], hot[2], SHEET_KIND.LENS_THROAT,
    hot[0], hot[1], hot[2], 1, gain, (w.seed % 97) / 97, 0.25, 1);
}

export function emitPullReleaseAfterglow(fx, w, t) {
  if (w.releaseAt == null) w.releaseAt = t;
  const age = t - w.releaseAt, u = Math.max(0, 1 - age / PULL_LOOK.releaseS);
  // Drain only the energy which had time to build up before release.
  const gain = Math.min(1, (w.releaseAt - w.born) / PULL_LOOK.rampS) * u * u;
  drawIntake(fx, w, gain, 1 - u);
  const light = w.light || (w.light = { color: PULL_LOOK.color, y: 26 });
  light.x = w.gx ?? w.x; light.z = w.gz ?? w.z; light.intensity = 36 * gain; light.radius = w.R;
  light.until = w.releaseAt + PULL_LOOK.releaseS;
  powerLight(fx, `pull:${w.id}`, light);
}

export function sustainPullPower(fx, state) {
  const t = fx.time, fields = state?.fields?.active || [];
  for (const w of fx.wells.values()) w.alive = false;
  for (const field of fields) {
    if (field?.kind !== 'well' || !field.center || !(field.radius > 0)) continue;
    const w = fx.wells.get(String(field.id));
    if (!w) continue;
    w.gx = field.center.x; w.gz = field.center.z;
    const local = fx._toLocal(w.gx, w.gz); w.x = local.x; w.z = local.z; w.R = field.radius; w.alive = true;
  }
  for (const [id, w] of fx.wells) {
    if (!w.alive) {
      if (w.releaseAt == null && t - w.born < 1 / 30) continue;
      if (w.releaseAt != null && t - w.releaseAt >= PULL_LOOK.releaseS) { fx.releasePowerLight?.(`pull:${id}`); fx.wells.delete(id); continue; }
      emitPullReleaseAfterglow(fx, w, t);
      continue;
    }
    const ramp = Math.max(0, Math.min(1, (t - w.born) / PULL_LOOK.rampS));
    const light = w.light;
    light.x = w.gx; light.y = 22; light.z = w.gz; light.intensity = 36 * ramp; light.radius = w.R; light.until = t + 1 / 30;
    powerLight(fx, `pull:${id}`, light);
    drawIntake(fx, w, ramp, 0);
  }
}
