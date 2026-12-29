import { DEFAULT_VFX_ADMISSION_PRIORITY } from '../../../presentation/vfxAdmissionPriority.js';
import { hash32 } from '../../../core/rng.js';
import { representativeActorForId, structuralActorIsSuperseded } from '../../representativeCombatActors.js';
import { resolveVfxAccessibilityProfile } from '../../vfxAccessibility.js';
// Shared scratch and helpers for the vfx event handlers, moved out of vfx.js
// (STRUCT-SPLIT-VFX-HANDLERS-COMBAT). Verbatim; vfx.js imports back what it uses.

export const PLAYER_FACING_CONTACT_PRIORITY_FLOOR = 0.78;

export const SPR_COMBUSTION = 4; // asymmetric flame body: irregular edge, directional aspect, fast core-to-sheath fade

export const SPR_FLASH = 0;   // punch-out flash (muzzle, impact, explosion core): scale grows, opacity fades

export const SPR_PUFF = 2;    // soft drifting puff (dust, smoke): gentle grow + drift, opacity fades

export const _arcadeStructuralBurstReq = {
  x: 0,
  z: 0,
  y: NaN,
  classId: 'ordinary',
  radius: 6,
  dirX: 0,
  dirZ: 0,
  hasDir: 0,
  velX: 0,
  velY: 0,
  velZ: 0,
  priority: DEFAULT_VFX_ADMISSION_PRIORITY,
  cause: 'kill',
  victimId: null,
  axisAngle: 0,
  magnitude: 1,
  dv: 0,
  terrain: 0,
  hero: 0,
};

export const _impactOpts = {
  angVel: 0, rot: NaN, splitRadius: 0,
  vx: 0, vy: 0, vz: 0, serial: 0, targetId: null, eventClass: undefined, priority: 0.5, hero: false,
};

export const _tableLookAtScratch = { x: 0, z: 0 };

export function collisionVisualEntity(owner, id, generation) {
  if (generation == null) return owner._ent(id);
  const actor = representativeActorForId(owner.state, id);
  if (actor) return actor.occupantGeneration === generation ? actor : null;
  const entity = owner._ent(id);
  return entity?.occupantGeneration === generation && entity.alive !== false
    && !structuralActorIsSuperseded(owner.state, entity) ? entity : null;
}

export function hashVfxId(id) {
  return hash32(String(id || ''));
}

export function resolveMasslineAccessibilityPolicy(settings) {
  const profile = resolveVfxAccessibilityProfile(settings);
  if (profile.id === 'reduced-motion-and-flash') return MASSLINE_A11Y_BOTH;
  if (profile.id === 'reduced-motion') return MASSLINE_A11Y_MOTION;
  if (profile.id === 'reduced-flash') return MASSLINE_A11Y_FLASH;
  return MASSLINE_A11Y_FULL;
}


export const MASSLINE_A11Y_FULL = Object.freeze({
  animateMotion: true,
  animatePulse: true,
  motionAmplitudeScale: 1,
  pulseScale: 1,
  radianceScale: 1,
  opacityScale: 1,
});

export const MASSLINE_A11Y_MOTION = Object.freeze({
  ...MASSLINE_A11Y_FULL,
  animateMotion: false,
  animatePulse: false,
  motionAmplitudeScale: 0,
  pulseScale: 0,
});

export const MASSLINE_A11Y_FLASH = Object.freeze({
  ...MASSLINE_A11Y_FULL,
  animatePulse: false,
  pulseScale: 0,
  radianceScale: 0.62,
  opacityScale: 0.72,
});

export const MASSLINE_A11Y_BOTH = Object.freeze({
  ...MASSLINE_A11Y_FLASH,
  animateMotion: false,
  motionAmplitudeScale: 0,
});

export function isCollisionEntityId(value) {
  return (typeof value === 'number' && Number.isFinite(value))
    || (typeof value === 'string' && value.length > 0);
}