// Runtime owner of the Look (authored data: src/data/lookMoods.js).
//
// One set of shared uniform objects feeds every lit hull program and both post routes. A mood
// change is a lerp of numbers written into those objects — no recompile, no material walk, no
// per-frame allocation. Consumers attach the SAME objects:
//   illustratedSurface.js : Object.assign(shader.uniforms, LOOK_SURFACE_UNIFORMS)
//   pipelineReadiness.js / spaceRenderGraph.js : { ...LOOK_POST_UNIFORMS } in the composite material
import { Vector3 } from 'three';
import { DEFAULT_LOOK_MOOD, FOUNDRY_LIGHT, resolveLookMood } from '../data/lookMoods.js';
import { resolveBackgroundComposition } from '../data/sectorVisualProfiles.js';

export function resolveLookSkyAngle(profile, moodId) {
  const hero = profile?.background?.composition?.signatureHero;
  if (!Number.isFinite(hero?.lightAngle) || resolveLookMood(moodId).keyAngle === 'authored') return null;
  return resolveBackgroundComposition(profile).signatureHero?.lightAngle ?? null;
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

export function foundryLookProfile(profile) {
  return { ...profile, look: 'foundry', lighting: FOUNDRY_LIGHT.rig };
}

const lagrangeProfiles = new WeakMap();
const cryoProfiles = new WeakMap();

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
      arenaProfile = {
        ...profile,
        look: 'cryo_graveyard',
        lighting: { ...profile.lighting, ambient: 0.16 },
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
const SURFACE_COLORS = ['shadowTint', 'lightTint', 'coatTint', 'rim'];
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
  // A snap always rewrites the uniforms (it also clears any tuneLook patch); only a lerp to the
  // mood already showing is a no-op.
  if (seconds > 0 && mood.id === state.moodId && !state.active) return mood.id;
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
