import { DEFAULT_VFX_ADMISSION_PRIORITY } from '../../../presentation/vfxAdmissionPriority.js';
import { createWeaponImpactVfxMethods } from '../weaponImpactVfx.js';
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

export const SPR_RING = 1;    // expanding shockwave / shield ripple ring: radius eases out, opacity fades

export const BOOST_BURST_NOZZLE_CLEARANCE = 0.9;

export const EMPTY_TRAIL_SOCKETS = Object.freeze([]);

export const SHIP_MANEUVER_VFX_HELPERS = Object.freeze({
  sprites: Object.freeze({ flash: SPR_FLASH, ring: SPR_RING, puff: SPR_PUFF }),
  boostNozzleClearance: BOOST_BURST_NOZZLE_CLEARANCE,
  resolveEntity: (owner, id) => owner._ent(id),
  usesProductionThruster: (owner, entity) => owner._usesProductionThruster(entity),
  trailSocketWorldPose: (owner, entity) => owner._trailSocketWorldPose(entity),
  engineColor: (owner, entity) => owner._engineColor(entity),
  spawnSprite: (owner, ...args) => owner._spawnSprite(...args),
  eventLight: (owner, ...args) => owner._eventLight(...args),
  spawnParticle: (owner, ...args) => owner._spawnParticle(...args),
  isReduced: (owner) => owner._isReduced(),
});

export function oreColor(id) {
  if (!id) return '#d8a050';
  // The beam and the shatter pass asteroid ids. "icy" is not "ice", and a grey rock is not amber.
  if (id === 'ast_common_rock') return '#c8c0a8';
  if (id === 'ast_icy') return '#9fd8e8';
  if (id.indexOf('ice') >= 0 || id.indexOf('water') >= 0) return '#9fd8e8';
  if (id.indexOf('volatile') >= 0 || id.indexOf('gas') >= 0) return '#40d090';
  if (id.indexOf('crystal') >= 0 || id.indexOf('lumin') >= 0) return '#b060ff';
  if (id.indexOf('silica') >= 0 || id.indexOf('silicate') >= 0) return '#c8c0a8';
  if (id.indexOf('titanium') >= 0 || id.indexOf('platin') >= 0 || id.indexOf('alloy') >= 0) return '#c0c8d0';
  if (id.indexOf('copper') >= 0) return '#d08050';
  if (id.indexOf('exotic') >= 0 || id.indexOf('xenium') >= 0) return '#ff60c0';
  if (id.indexOf('iron') >= 0 || id.indexOf('ore') >= 0 || id.indexOf('metal') >= 0) return '#c08040';
  return '#d8a050';
}

const IMPULSE_SHOVE_RENDER_CAP = 8;

const KINETIC_SPALL_VARIANTS = new Set(['autocannon', 'railgun', 'siege-lance', 'concussion-slug', 'flak']);

export const RICOCHET_COS_LIMIT = 0.38;

export function resolveRicochet(ax, az, nx, nz, out = null) {
  const alen = Math.hypot(ax, az);
  const nlen = Math.hypot(nx, nz);
  if (!(alen > 1e-6) || !(nlen > 1e-6)) return null;
  const ux = ax / alen;
  const uz = az / alen;
  const vx = nx / nlen;
  const vz = nz / nlen;
  const dot = ux * vx + uz * vz;
  const into = -dot;
  if (!(into > 0) || into > RICOCHET_COS_LIMIT) return null;
  let rx = ux - 2 * dot * vx;
  let rz = uz - 2 * dot * vz;
  const rlen = Math.hypot(rx, rz) || 1;
  rx /= rlen;
  rz /= rlen;
  if (out) {
    out.rx = rx;
    out.rz = rz;
    out.graze = into;
    return out;
  }
  return { rx, rz, graze: into };
}

export const weaponImpacts = createWeaponImpactVfxMethods({
  IMPULSE_SHOVE_RENDER_CAP,
  KINETIC_SPALL_VARIANTS,
  PLAYER_FACING_CONTACT_PRIORITY_FLOOR,
  SPR_COMBUSTION,
  SPR_FLASH,
  SPR_PUFF,
  _impactOpts,
  hashVfxId,
  resolveRicochet,
});