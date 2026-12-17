// The Lamp Bus (runtime owner; authored data: src/data/lampChannels.js).
//
// One shared clock, no per-frame work per lamp. Every lamp material that belongs to a channel carries the
// SAME two uniform objects (LAMP_UNIFORMS) plus two small per-material constant vectors; the fragment
// shader multiplies the lamp's emissive radiance by a flash-and-decay envelope. Consequences, by design:
//   * no extra draw calls, materials, textures or render targets (the lamp meshes already existed);
//   * no per-frame allocation and no per-lamp CPU: tickLampBus writes two numbers once a frame;
//   * the hook is installed on the AUTHORED lamp material at admission, so the ship-local clones the
//     damage system already makes for nav lamps (partsLibrary mutableMaterialFor ->
//     cloneMaterialPreservingShaderHooks) inherit it, and every clone gets its own phase from its own
//     uuid: sister hulls do not blink in unison, and phase stays put as a hull moves (a world-position hash
//     in the shader would scramble while the ship flies);
//   * signal-role lamps never installed the illustrated-surface shader, so this is a NEW small program
//     family (cache key LAMP_BUS_VERSION) and ILLUSTRATED_SURFACE_KEY is untouched: no hull program is
//     recompiled. It is compiled at admission through the retained program-specimen pass like any other
//     authored material state, not in flight.
// Reduced-flash flattens every channel to its steady gain through the shared uniform (no recompile).
import { Vector4 } from 'three';
import {
  LAMP_BUS_VERSION, LAMP_CHANNELS, LAMP_TIME_WRAP_S, lampPhaseForKey,
} from '../data/lampChannels.js';
import { canonicalizeSurfaceProgramFamilyKey } from './illustratedSurface.js';
import { registerGeometryPreservingShaderHook } from './shaderPoseProvenance.js';

const TAG = 'spacefaceLampBusHook';
const COLOR_INTERFACE = '#include <color_pars_fragment>';
const EMISSIVE_NEEDLE = '#include <emissivemap_fragment>';

/**
 * Shared by every lamp-bus material (sfLamp*). tickLampBus is the only writer.
 *
 * The `lamp` tag and the double initial values are deliberate, not decoration. A bare `{ value: 0 }` shares
 * its V8 hidden class with every uniform three.js creates (`{ value: Vector3 }`, `{ value: null }` ...), and
 * that shared class has a Tagged `value` field, so every number written to it is boxed into a fresh heap
 * number: one allocation per write, every frame. A distinct shape with a double-initialised field keeps the
 * field unboxed, and a tick allocates nothing (test/lamp-bus.test.mjs measures it with three loaded).
 * three ignores extra properties on a uniform object. The first tick overwrites the starting values.
 */
export const LAMP_UNIFORMS = Object.freeze({
  sfLampTime: { lamp: 'time', value: 0.5 },
  // 1 = animate, 0 = reduced flash (every channel holds its steady gain). Starts effectively 0 (1e-9 keeps the
  // field a double): until the renderer ticks the bus, which stills, benches, probes and previews that never
  // run the entity sync do not, every lamp holds its calm steady glow instead of freezing at a random flash phase.
  sfLampMotion: { lamp: 'motion', value: 1e-9 },
});

/**
 * Once per frame, from the renderer. `timeS` is the presentation clock (the authored-motion clock: sim time
 * while the sim runs, wall time while it is frozen, so a docked ship's lamps keep their rhythm).
 */
export function tickLampBus(timeS, reducedFlash = false) {
  const t = Number.isFinite(timeS) ? timeS : 0;
  LAMP_UNIFORMS.sfLampTime.value = t - Math.floor(t / LAMP_TIME_WRAP_S) * LAMP_TIME_WRAP_S;
  LAMP_UNIFORMS.sfLampMotion.value = reducedFlash ? 0 : 1;
}

// Hazard beacon channel: the one double-pulse danger warning, shared by authored
// MeshStandard lamps (through installLampBus + the GLSL below) and by the CPU-driven
// beacon beads in beaconLampLife.js (through beaconHazardLampGain, its JS mirror).
// Unlike the nav channels the floor is 0: the exponential tails fall to ~0 between the
// two taps and for the rest of the period, leaving a genuinely unlit gap — the pattern
// itself (two flashes, then dark) must read as a warning in greyscale, with no colour.
// `steady` is the gain an authored hazard lamp holds under reduced-flash; the beacon
// beads instead stretch the period (see BEACON_REDUCED_PERIOD_MUL) so the warning is
// slowed, never silenced. Two taps per 1.0 s is 2 Hz, under the 3 Hz ceiling.
export const BEACON_HAZARD_LAMP_CHANNEL_ID = 'beacon_hazard';
export const BEACON_HAZARD_LAMP_CHANNEL = Object.freeze({
  period: 1.0, floor: 0, steady: 0.85, attack: 0.04, tau: 0.06, tapAt: 0.30, tapAmp: 0.95, offset: 0,
});

function hazardFlashShape(t, attack, tau) {
  return Math.min(t / attack, 1) * Math.exp(-Math.max(t - attack, 0) / tau);
}

/**
 * JS mirror of the GLSL envelope for BEACON_HAZARD_LAMP_CHANNEL (floor 0), for the
 * beacon beads which are MeshBasicMaterial and cannot take the shader hook.
 * `periodMul` stretches the cycle (reduced motion); attack/tau/tap stay in seconds,
 * so the two taps stay crisp and the unlit gap simply lasts longer.
 */
export function beaconHazardLampGain(timeS, phaseCycles = 0, periodMul = 1) {
  const c = BEACON_HAZARD_LAMP_CHANNEL;
  const mul = Number.isFinite(periodMul) && periodMul > 0 ? periodMul : 1;
  const period = c.period * mul;
  const t0 = Number.isFinite(timeS) ? timeS : 0;
  const cycle = ((t0 / period + phaseCycles) % 1 + 1) % 1;
  const t = cycle * period;
  const first = hazardFlashShape(t, c.attack, c.tau);
  let t2 = t - c.tapAt;
  if (t2 < 0) t2 += period;
  const second = c.tapAmp * hazardFlashShape(t2, c.attack, c.tau);
  return Math.max(first, second);
}

// GLSL mirror of lampGain() in src/data/lampChannels.js (that function is what tests evaluate).
//   sfLampShape = (period s, floor, steady, cycle offset)   sfLampFlash = (attack s, decay tau s, tap time s, tap amp)
export const LAMP_GAIN_GLSL = /* glsl */`
  uniform float sfLampTime;
  uniform float sfLampMotion;
  uniform vec4 sfLampShape;
  uniform vec4 sfLampFlash;
  float sfLampFlashShape(float sfT, float sfAttack, float sfTau) {
    return min(sfT / sfAttack, 1.0) * exp(-max(sfT - sfAttack, 0.0) / sfTau);
  }
  float sfLampGain() {
    float phase = sfLampShape.w;
    float strength = 1.0;
    #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
      // The private damage lamp owns its stagger and intensity even when
      // its draw moves to a shared hull batch. Green -1 marks this stream.
      if (vColor.g < -0.5) {
        phase = vColor.r;
        strength = vColor.b;
      }
    #endif
    float sfCycle = fract(sfLampTime / sfLampShape.x + phase);
    float sfT = sfCycle * sfLampShape.x;
    float sfFirst = sfLampFlashShape(sfT, sfLampFlash.x, sfLampFlash.y);
    float sfT2 = sfT - sfLampFlash.z;
    if (sfT2 < 0.0) sfT2 += sfLampShape.x;
    float sfSecond = sfLampFlash.w * sfLampFlashShape(sfT2, sfLampFlash.x, sfLampFlash.y);
    float sfAnimated = sfLampShape.y + (1.0 - sfLampShape.y) * max(sfFirst, sfSecond);
    return strength * mix(sfLampShape.z, sfAnimated, sfLampMotion);
  }
`;

/**
 * Suffix for any cache that shares materials by their visible properties (partsLibrary sharedMaterialVariants).
 * A hooked lamp and a steady lamp of the same colour, emissive and roughness look identical to a property
 * signature: without this token the first one minted would be handed to both, and a trim line would blink (or a
 * beacon would not). Empty for every material that is not on a channel, so no existing key changes.
 */
export function lampShareToken(material) {
  const channel = material && material.userData && material.userData.spacefaceLampChannel;
  return channel ? `|lamp:${channel}` : '';
}

// The lamp bus phase of one material (or one instance when a per-instance
// phaseKey is given). A shared trim material keeps the channel and shader
// state while each row carries its own phase in the instance finish row.
export function instanceLampPhase(material, phaseKey = null) {
  const channel = LAMP_CHANNELS[material?.userData?.spacefaceLampChannel];
  return channel ? (channel.offset + lampPhaseForKey(phaseKey ?? material.uuid)) % 1 : null;
}

/**
 * Put a lamp material on a channel. Chains any existing onBeforeCompile, installs no new material, and is
 * idempotent. Returns true when the material is (now) on the bus.
 */
export function installLampBus(material, channelId) {
  const channel = LAMP_CHANNELS[channelId]
    || (channelId === BEACON_HAZARD_LAMP_CHANNEL_ID ? BEACON_HAZARD_LAMP_CHANNEL : null);
  if (!channel || !material || (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial)
      || material.transparent || material.opacity < 1 || material.transmission > 0) return false;
  if (material.onBeforeCompile?.[TAG] === LAMP_BUS_VERSION) return true;
  const previousHook = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey?.() || '';
  function lampBusShader(shader, renderer) {
    previousHook?.call(this, shader, renderer);
    if (!shader.fragmentShader.includes(COLOR_INTERFACE) || !shader.fragmentShader.includes(EMISSIVE_NEEDLE)) {
      throw new Error('[render] lamp bus: physical emissive shader contract changed');
    }
    shader.uniforms ??= {};
    // Shared objects, not copies: tickLampBus writes one value and every lamp program reads it.
    shader.uniforms.sfLampTime = LAMP_UNIFORMS.sfLampTime;
    shader.uniforms.sfLampMotion = LAMP_UNIFORMS.sfLampMotion;
    // Per-material constants. `this` is the material being compiled: a ship-local clone has its own uuid, so
    // each hull's nav lamps get their own stagger. Cosmetic hash; never state.rng.
    const phase = instanceLampPhase(this) ?? (channel.offset + lampPhaseForKey(this?.uuid)) % 1;
    shader.uniforms.sfLampShape = { value: new Vector4(channel.period, channel.floor, channel.steady, phase) };
    shader.uniforms.sfLampFlash = {
      value: new Vector4(channel.attack, channel.tau, channel.tapAt, channel.tapAmp),
    };
    shader.fragmentShader = shader.fragmentShader
      .replace(COLOR_INTERFACE, `${COLOR_INTERFACE}\n${LAMP_GAIN_GLSL}`)
      .replace('#include <color_fragment>', `
        #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
          if (vColor.g >= -0.5) {
            #include <color_fragment>
          }
        #endif`)
      .replace(EMISSIVE_NEEDLE, `${EMISSIVE_NEEDLE}\n  totalEmissiveRadiance *= sfLampGain();`);
  }
  Object.assign(lampBusShader, previousHook);
  registerGeometryPreservingShaderHook(lampBusShader, previousHook);
  lampBusShader[TAG] = LAMP_BUS_VERSION;
  material.onBeforeCompile = lampBusShader;
  const familyKey = canonicalizeSurfaceProgramFamilyKey(previousKey, LAMP_BUS_VERSION);
  material.customProgramCacheKey = () => familyKey;
  material.userData = { ...(material.userData || {}), spacefaceLampChannel: channelId };
  material.needsUpdate = true;
  return true;
}
