// Runtime owner of the Look (authored data: src/data/lookMoods.js).
//
// One set of shared uniform objects feeds every lit hull program and both post routes. A mood
// change is a lerp of numbers written into those objects — no recompile, no material walk, no
// per-frame allocation. Consumers attach the SAME objects:
//   illustratedSurface.js : Object.assign(shader.uniforms, LOOK_SURFACE_UNIFORMS)
//   pipelineReadiness.js / spaceRenderGraph.js : { ...LOOK_POST_UNIFORMS } in the composite material
import { Color, Vector3 } from 'three';
import { DEFAULT_LOOK_MOOD, FOUNDRY_LIGHT, resolveLookMood } from '../data/lookMoods.js';
import { resolveBackgroundComposition } from '../data/sectorVisualProfiles.js';

// Reflected paint and self-lit glazing are separate budgets. The same enamel and
// lamp glass appear on the Ward's physical fittings and the packaged port.
export const PORT_FINISH = Object.freeze({
  roughness: 0.74,
  environment: 0.68,
  lensReflectance: 0.12,
  window: 0.44,
});

function limitLamp(material, peak) {
  const e = material.emissive;
  const channel = Math.max(e.r, e.g, e.b);
  if (channel > 0) material.emissiveIntensity = Math.min(material.emissiveIntensity, peak / channel);
}

// Called once per mounted finish, after livery, for both shared and articulated
// leaves. The palette already separates these owners in the batch key. A pilot
// flying a work hull must never change the paint on a passing copy of it.
export function applyFlightFinish(material, palette) {
  if (!material.isMeshStandardMaterial || material.transparent) return;
  const data = material.userData;
  const role = data.spacefaceMaterialRole;
  const finish = data.forgeFinish;
  const owner = palette.wearClass;
  const name = data.spacefaceAuthoredMaterialName || material.name;
  // The everyday kit (including the shuttle berth) arrives as world dressing,
  // with its own material names and no station wear class.
  const kit = name.startsWith('esk_');
  const port = kit || owner === 'civil_station';
  const pilot = owner === 'player';
  const traffic = owner === 'civil_trader' || owner === 'friendly_military';
  if (palette.flightBody && !port && (role === 'hull' || role === 'accent')) data.sfFlightPlate = true;
  if (role === 'signal') {
    // Keep actual navigation, warning and drive colours and their live clocks.
    // A row of windows occupies much more screen area than a single beacon.
    if (finish === 'glow_warm' && (port || traffic)) {
      limitLamp(material, port ? PORT_FINISH.window : 0.62);
    } else if (port && finish === 'glow_amber') {
      limitLamp(material, 1.45);
    } else if (kit && (name === 'esk_light_cabin' || name === 'esk_light_flood')) {
      material.color.copy(material.emissive).multiplyScalar(PORT_FINISH.lensReflectance);
      limitLamp(material, name === 'esk_light_cabin' ? PORT_FINISH.window : 1.45);
    }
    return;
  }
  if (role !== 'hull' || palette.appearanceHullOverride) return;
  const c = material.color;
  const value = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  if (port) {
    // Chalk-white platforms and the station cap still show panel relief under
    // the headlamp. Leave dark recesses and the separate stencil plates alone.
    if (value > 0.38 && !name.includes('stencil')) c.multiplyScalar(0.38 / value);
    material.roughness = Math.max(material.roughness, PORT_FINISH.roughness);
    material.envMapIntensity = PORT_FINISH.environment;
  } else if (finish === 'paint' && (pilot || traffic)) {
    // Keep a dark seam between the tug's twin tanks in the Helios sun.
    // Only the stock enamel takes this finish, after the owner paint check above.
    if (data.forgeShip === 'yard_tug' && data.forgeKey === 'paint'
        && data.spacefaceFinish === 'forge-v1' && c.getHex() === 0xc8902f) {
      c.setHex(0xb4772c);
      material.roughness = Math.max(material.roughness, .61);
      material.envMapIntensity = pilot ? 1.6 : 1.05;
      return;
    }
    // Lift dark primary paint in linear light while retaining its hue, seams,
    // black secondary armour and bare metal. No emission or distance override.
    const floor = pilot ? 0.30 : 0.10;
    if (value > 0 && value < floor) c.multiplyScalar(Math.min(pilot ? 3 : 2, floor / value));
    material.roughness = pilot ? 0.46 : 0.56;
    material.envMapIntensity = pilot ? 1.6 : 1.05;
  }
}

// Hot metal: over the warning lamps, so it still blooms, but orange rather than a blown-out white bar.
export function foundryCoreColor() {
  return new Color(FOUNDRY_LIGHT.furnaceCore).multiplyScalar(1.4);
}

export function resolveLookSkyAngle(profile, moodId) {
  const authored = profile?.background?.composition;
  if (!Number.isFinite(authored?.keyAngle ?? authored?.signatureHero?.lightAngle)
    || resolveLookMood(moodId).keyAngle === 'authored') return null;
  const composition = resolveBackgroundComposition(profile);
  return composition.keyAngle ?? composition.signatureHero?.lightAngle ?? null;
}

/** Re-aim the sector rig's target in the sky shader's screen space, retaining its key height. */
export function setLookKeyAngle(frame, angle, fillColor, tiltDeg = 60) {
  if (!Number.isFinite(angle)) return;
  const offset = frame.keyOffset;
  const tilt = tiltDeg * Math.PI / 180;
  // The chase camera looks along +Z. Its right is -X and its up is (0, cos(tilt), sin(tilt)).
  const upY = Math.cos(tilt);
  const upZ = Math.sin(tilt);
  const reach = Math.hypot(offset.x, offset.y * upY + offset.z * upZ);
  offset.set(-reach * Math.cos(angle), offset.y, (reach * Math.sin(angle) - offset.y * upY) / upZ);
  if (Number.isFinite(fillColor)) frame.colors.fill.setHex(fillColor);
}

const foundryProfiles = new WeakMap();
const lagrangeProfiles = new WeakMap();
const cryoProfiles = new WeakMap();

export function foundryLookProfile(profile) {
  // The sector rig compares lighting by identity. A second notification for
  // the same hall must not restart its lighting transition.
  let hall = foundryProfiles.get(profile);
  if (!hall) {
    hall = { ...profile, look: 'foundry', lighting: FOUNDRY_LIGHT.rig, post: { ...profile.post, ...FOUNDRY_LIGHT.post } };
    foundryProfiles.set(profile, hall);
  }
  return hall;
}

// The Cryo Graveyard's sky: the split ice shelf is the room's base, and the shared sector's warm
// accent plate is cleared — Swarm rooms share Helios, whose amber estuary must not drift over ice.
// The renderer gives the room its own backdrop identity, so this also holds on a same-sector room
// change (renderer._applySectorLook). Its own identity also drops Helios's landmark, which would
// expose the Helios recipe's warm-cored spiral; the room takes the cold divided star stream instead,
// set upper-left against the ice breaking in from the upper right.
const CRYO_SKY = Object.freeze({ plate: 'sky-cryo-ice-shelf', strength: 1.0, parallax: 0.002 });
const CRYO_STRUCTURE_RECIPE = 'anomaly_electromagnetic_scar';

export function arenaLookProfile(profile, arenaId) {
  if (arenaId === 'cryo_drift') {
    let arenaProfile = cryoProfiles.get(profile);
    if (!arenaProfile) {
      // Keep the host sector's light levels, never its colours: an authored colour beats the mood's
      // rig, so Helios's warm key would land on the ice. The cryo mood supplies the cold star.
      const { keyColor, rimColor, fillColor, ambientColor, ...levels } = profile.lighting || {};
      arenaProfile = {
        ...profile,
        look: 'cryo_graveyard',
        lighting: { ...levels, ambient: 0.16 },
        background: {
          ...profile.background,
          paintedSky: null,
          sky: CRYO_SKY,
          structure: { ...profile.background?.structure, recipeId: CRYO_STRUCTURE_RECIPE },
        },
      };
      cryoProfiles.set(profile, arenaProfile);
    }
    return arenaProfile;
  }
  if (arenaId !== 'lagrange_crucible') return profile;
  let arenaProfile = lagrangeProfiles.get(profile);
  if (!arenaProfile) {
    arenaProfile = {
      ...profile,
      look: 'lagrange_core',
      lighting: { key: profile.lighting.key * 1.6, rim: 0.9, ambient: 0.12, fill: 0 },
      skyPalette: 'AZURE',
      background: {
        intensity: profile.background?.intensity,
        nebulaOpacity: 0,
        composition: { planetChance: 0, wormholeChance: 0 },
        structure: { structureKind: 'void' },
      },
    };
    lagrangeProfiles.set(profile, arenaProfile);
  }
  return arenaProfile;
}

const idleKeyTarget = () => {};
let aimKeyTarget = idleKeyTarget;
let keyTargetX = 0;
let keyTargetZ = 0;
let aimedRig = null;
const keyTargetOffset = new Vector3();
const priorKeyOffset = new Vector3();
const priorRimPosition = new Vector3();

/** The coordinates are relative to the mounted stage's world anchor. */
export function setLookKeyTarget(x, z) {
  if (x == null || z == null) {
    if (aimedRig) {
      const { key, rim } = aimedRig.lights;
      key.position.copy(key.target.position).add(priorKeyOffset);
      rim.position.copy(priorRimPosition);
      aimedRig.lookKeyOffset = null;
      aimedRig = null;
    }
    aimKeyTarget = idleKeyTarget;
    return;
  }
  keyTargetX = x;
  keyTargetZ = z;
  aimKeyTarget = aimCoreKey;
}

function aimCoreKey(rig, focus, origin, anchor, shadowReceivers) {
  if (!rig || !focus || !anchor) return;
  const { key, rim } = rig.lights;
  if (aimedRig !== rig) {
    priorKeyOffset.copy(key.position).sub(key.target.position);
    priorRimPosition.copy(rim.position);
    aimedRig = rig;
  }
  const dx = keyTargetX + anchor.x - (focus.x + (origin?.x ?? 0));
  const dz = keyTargetZ + anchor.z - (focus.z + (origin?.z ?? 0));
  // Keep the shadow camera's standoff fixed as the chase viewpoint moves across the Rift.
  const scale = 160 / (Math.hypot(dx, dz) || 1);
  keyTargetOffset.set(dx * scale, 68, dz * scale);
  rig.lookKeyOffset = keyTargetOffset;
  if (!key.castShadow || shadowReceivers === 0) {
    key.position.copy(key.target.position).add(keyTargetOffset);
  }
  rim.position.set(keyTargetOffset.x, 24, keyTargetOffset.z);
}

const SURFACE_SCALARS = ['albedoGamma', 'albedoSaturation', 'bandMix', 'contour', 'coat',
  'coatRoughness', 'coatEnv', 'coatSun', 'coatEdge', 'rimStrength', 'rimPower', 'rockFill', 'rockFloor', 'rockRim', 'cryoRockGloss', 'paintCeiling', 'surfaceCeiling', 'sceneEnv'];
const SURFACE_COLORS = ['shadowTint', 'lightTint', 'coatTint', 'rim', 'upperSky', 'lowerSky'];
const POST_SCALARS = ['contrast', 'saturation', 'vibrance', 'ink', 'toneNeutral'];
const POST_COLORS = ['shadowTint', 'highlightTint', 'bloomTint', 'vignetteTint'];

function uniformName(prefix, key) {
  return prefix + key.charAt(0).toUpperCase() + key.slice(1);
}

function createUniforms(prefix, scalars, colors, source) {
  const uniforms = {};
  for (const key of scalars) uniforms[uniformName(prefix, key)] = { value: source[key] };
  for (const key of colors) uniforms[uniformName(prefix, key)] = { value: new Vector3().fromArray(source[key]) };
  return uniforms;
}

const boot = resolveLookMood(DEFAULT_LOOK_MOOD);

/** Shared by every material the illustrated-surface hook touches (sfLook*). */
export const LOOK_SURFACE_UNIFORMS = Object.freeze(
  { ...createUniforms('sfLook', SURFACE_SCALARS, SURFACE_COLORS, boot.surface),
    sfHeatCorePosition: { value: new Vector3() }, sfHeatCoreRadius: { value: 0 } });
/** Shared by both post composites (uLook*). */
export const LOOK_POST_UNIFORMS = Object.freeze(
  createUniforms('uLook', POST_SCALARS, POST_COLORS, boot.post));

// Flat numeric snapshot of a mood, so a transition is one array lerp.
const FIELD_COUNT = SURFACE_SCALARS.length + SURFACE_COLORS.length * 3
  + POST_SCALARS.length + POST_COLORS.length * 3;

function writeMoodToArray(mood, out) {
  let i = 0;
  for (const key of SURFACE_SCALARS) out[i++] = mood.surface[key];
  for (const key of SURFACE_COLORS) { const c = mood.surface[key]; out[i++] = c[0]; out[i++] = c[1]; out[i++] = c[2]; }
  for (const key of POST_SCALARS) out[i++] = mood.post[key];
  for (const key of POST_COLORS) { const c = mood.post[key]; out[i++] = c[0]; out[i++] = c[1]; out[i++] = c[2]; }
  return out;
}

function writeArrayToUniforms(values) {
  let i = 0;
  for (const key of SURFACE_SCALARS) LOOK_SURFACE_UNIFORMS[uniformName('sfLook', key)].value = values[i++];
  for (const key of SURFACE_COLORS) {
    LOOK_SURFACE_UNIFORMS[uniformName('sfLook', key)].value.set(values[i], values[i + 1], values[i + 2]);
    i += 3;
  }
  for (const key of POST_SCALARS) LOOK_POST_UNIFORMS[uniformName('uLook', key)].value = values[i++];
  for (const key of POST_COLORS) {
    LOOK_POST_UNIFORMS[uniformName('uLook', key)].value.set(values[i], values[i + 1], values[i + 2]);
    i += 3;
  }
}

const state = {
  moodId: boot.id,
  start: writeMoodToArray(boot, new Float64Array(FIELD_COUNT)),
  target: writeMoodToArray(boot, new Float64Array(FIELD_COUNT)),
  current: writeMoodToArray(boot, new Float64Array(FIELD_COUNT)),
  elapsed: 0,
  duration: 0,
  active: false,
};

/** Start moving the picture to `moodId`. `seconds` <= 0 snaps (boot, captures). */
export function beginLookMood(moodId, seconds = 0) {
  const mood = resolveLookMood(moodId);
  // The light rig ignores repeat notifications for its current target. Keep
  // surface and grade on that same clock. An explicit snap still resets both.
  if (seconds > 0 && mood.id === state.moodId) return mood.id;
  state.moodId = mood.id;
  writeMoodToArray(mood, state.target);
  if (!(seconds > 0)) {
    state.current.set(state.target);
    state.active = false;
    writeArrayToUniforms(state.current);
    return mood.id;
  }
  state.start.set(state.current);
  state.elapsed = 0;
  state.duration = seconds;
  state.active = true;
  return mood.id;
}

/** Advance a running mood transition. Cheap no-op when idle. */
export function updateLook(frameDt, rig, focus, origin, stageCenter, shadowReceivers) {
  aimKeyTarget(rig, focus, origin, stageCenter, shadowReceivers);
  if (!state.active) return false;
  state.elapsed += Number.isFinite(frameDt) ? Math.max(0, frameDt) : 0;
  const raw = state.duration > 0 ? Math.min(1, state.elapsed / state.duration) : 1;
  const t = raw * raw * (3 - 2 * raw);
  if (raw >= 1) {
    // Land exactly on the authored numbers, not on a rounding of the lerp.
    state.current.set(state.target);
    state.active = false;
  } else {
    for (let i = 0; i < FIELD_COUNT; i++) {
      state.current[i] = state.start[i] + (state.target[i] - state.start[i]) * t;
    }
  }
  writeArrayToUniforms(state.current);
  return true;
}

export function currentLookMoodId() { return state.moodId; }

/**
 * Tuning seam for the look bench (scripts/look-bench.mjs) and dev console: overwrite single
 * values on the live uniforms, e.g. tuneLook({ surface: { coat: 1.4 }, post: { ink: 0 } }).
 * Values hold until the next mood change. Not a settings path; nothing is saved.
 */
export function tuneLook(patch = {}) {
  const apply = (uniforms, prefix, scalars, colors, values) => {
    if (!values) return;
    for (const key of scalars) {
      if (Number.isFinite(values[key])) uniforms[uniformName(prefix, key)].value = values[key];
    }
    for (const key of colors) {
      if (Array.isArray(values[key]) && values[key].length === 3) {
        uniforms[uniformName(prefix, key)].value.fromArray(values[key]);
      }
    }
  };
  apply(LOOK_SURFACE_UNIFORMS, 'sfLook', SURFACE_SCALARS, SURFACE_COLORS, patch.surface);
  apply(LOOK_POST_UNIFORMS, 'uLook', POST_SCALARS, POST_COLORS, patch.post);
}

export const LOOK_FIELDS = Object.freeze({
  surfaceScalars: SURFACE_SCALARS, surfaceColors: SURFACE_COLORS,
  postScalars: POST_SCALARS, postColors: POST_COLORS,
});
