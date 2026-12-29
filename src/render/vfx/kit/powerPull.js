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

const caught = { pos: {} };

// A ribbon carries the whole current, including its fine upstream dust. The
// distance coordinate is shared by the leading edge, filaments and release.
function drawIntake(fx, w, gain, drain, state) {
  const { inputs, primitives, shape, motion, material, path, reduced } = w.recipe || PULL;
  const moving = fx.reduced.motion ? reduced.motion : fx.budgetActive ? 0.55 : 1;
  const spin = w.seed & 1 ? 1 : -1;
  const age = Math.max(0, fx.time - w.born);
  // The cast gives the material an initial turn. A held well settles instead
  // of sweeping across new bodies on every revolution of a clock.
  const phase = w.releaseAt != null ? w.heading : w.seed % 628 * 0.01 + spin * (1 - Math.exp(-age * 3.4)) * motion.spinRadS * moving;
  w.heading = phase;
  const outer = w.R * (path === 'inward' ? 1 - drain * drain : 1);
  const breath = motion.throatRest + gain * (1 - motion.throatRest);
  const throat = Math.min(inputs.radiusWU.throatMaxWU, w.R * inputs.radiusWU.throatFraction)
    * (1 + (breath - 1) * moving) * .76;
  const { edge, hot } = material;
  for (let i = 0; i < shape.reaches.length; i++) {
    const seed = unit(w.seed, i);
    // Hold the final contact frame during shutdown. No lookup against
    // a retired occupant, no kick back to the empty search pattern.
    const grip = w.loads?.[i];
    const released = w.releaseAt != null;
    const load = released ? grip?.lastLoad || 0 : sheetLoad(fx, state, w, i, caught);
    if (grip && !released) {
      grip.lastLoad = load;
      if (load) {
        grip.x = caught.pos.x - w.gx;
        grip.z = caught.pos.z - w.gz;
        grip.y = (caught.pos.y || 0) + caught.radius * .26;
        grip.seat = Math.hypot(grip.x, grip.z) - caught.radius * .58;
      }
    }
    // A connected thread takes its direction, outer lip and height from
    // the displayed receiver. No body search or VFX-generated impulse.
    const body = load && grip;
    const dx = body ? body.x : 0, dz = body ? body.z : 0;
    const seat = body ? Math.max(throat, body.seat) : 0;
    const bite = Math.min(1, load * 2);
    // Keep the range cue exact. Only the shorter currents vary in length.
    const free = shape.reaches[i] === 1 ? outer : outer * shape.reaches[i] * (.86 + seed * .14);
    const reach = free + (Math.min(outer, seat + throat * .33) - free) * bite;
    if (reach < throat * .6) continue;
    const base = phase + i * 1.571 + (seed - .5) * .82;
    const delta = body ? (Math.atan2(dz, dx) - base) % (2 * Math.PI) : 0;
    const angle = base + (delta > Math.PI ? delta - Math.PI * 2
      : delta < -Math.PI ? delta + Math.PI * 2 : delta) * bite;
    const bend = spin * (shape.twist - i * .43) * (.36 + .24 * seed) * (1 - .8 * bite);
    const rise = body ? body.y : 1;
    const y = 1 + (rise - 1) * bite;
    const gather = fx.reduced.motion ? gain : Math.min(1, gain * (1.65 - seed * .65));
    emitSustainedSheet(fx, w.x, y, w.z, angle, reach, throat * shape.mouthFraction,
      Math.min(shape.bankMaxWU, reach * shape.bankFraction * (.53 + .24 * seed + .18 * load)), bend, 5 - y, bite,
      edge[0], edge[1], edge[2], SHEET_KIND[primitives.stream], hot[0], hot[1], hot[2],
      .4, gather * (.5 - i * .058 + .66 * load), seed, .58 + seed * .59, 1);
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
