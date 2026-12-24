// All hulls share the body damage ladder, armor displacement and reversible
// shedding. Kestrel's procedural hero has bespoke lights and drive instability.
import { BODY_TIER_FRACTIONS, BODY_TIER_SMOKE, bodyDamageStateName, bodyDamageTier, lampFlicker, lampFlickerStep, sleepingHull } from '../vfx/bodyHitRead.js';

// Named states this driver can present, boundary-keyed to the body ladder fractions. Frozen.
export const DAMAGE_STATES = Object.freeze({
  OPERATIONAL: { id: 'operational', min: BODY_TIER_FRACTIONS[0] },
  DAMAGED: { id: 'damaged', min: BODY_TIER_FRACTIONS[1] },
  CRITICAL: { id: 'critical', min: BODY_TIER_FRACTIONS[2] },
  DESTRUCTION: { id: 'destruction', min: -Infinity },
});

// Resolve the current damage-state id from a hull fraction in [0,1] — the shared body ladder.
export function damageStateFor(hullFrac) {
  return bodyDamageStateName(hullFrac);
}

/**
 * True while the entity sits in a continuously animated damage state (damaged or critical, i.e.
 * the smoke tier and below): the nav-light flicker and sensor intermittents are
 * clock-driven, so the renderer must call updateDamageState every frame even when hull/shield
 * stop changing. Operational hulls are a static presentation and pay only the hull-change write.
 */
export function isAnimatedDamageState(entity) {
  if (sleepingHull(entity) || !Number.isFinite(entity.hull) || !Number.isFinite(entity.hullMax) || entity.hullMax <= 0) return false;
  return bodyDamageTier(entity.hull, entity.hullMax) >= BODY_TIER_SMOKE;
}

// Snapshot the intact pose at bind time. LOD and pool restoration can also
// write these objects, so compare the live pose instead of trusting a tier
// latch. In particular, writing Euler.z recalculates the entire quaternion.
export function createDamagePose(root, parts, skipSteady = false) {
  const armor = parts.armor || [];
  const armorPos = armor.map(m => m.position.clone());
  const secondary = parts.secondary || [];
  const visible = secondary.map(m => m.visible);
  let previous = null;
  root.userData.damageState = 'operational';
  root.userData.damageParts = parts;

  return function applyPose(entity) {
    if (!Number.isFinite(entity?.hull) || !Number.isFinite(entity.hullMax) || entity.hullMax <= 0) return;
    const frac = Math.max(0, Math.min(1, entity.hull / entity.hullMax));
    const state = damageStateFor(frac);
    if (state === 'destruction') return; // The entity-death effect owns breakup.
    if (skipSteady && state === 'operational' && previous === state) return;
    if (state !== (previous ?? 'operational')) {
      root.userData.damageState = state;
      root.userData.hullFrac = frac;
    }
    previous = state;
    const shift = state === 'damaged' ? 0.18 : state === 'critical' ? 0.34 : 0;
    for (let i = 0; i < armor.length; i++) {
      const base = armorPos[i], { position, rotation } = armor[i];
      const y = base.y + shift * 0.2, z = base.z + shift;
      if (position.x !== base.x || position.y !== y || position.z !== z) position.set(base.x, y, z);
      const angle = shift * 0.12 * (i % 2 ? -1 : 1);
      if (!Object.is(rotation.z, angle)) rotation.z = angle;
    }
    for (let i = 0; i < secondary.length; i++) {
      secondary[i].visible = state === 'critical' ? false : visible[i];
    }
    return state;
  };
}

function lampBase(mesh) {
  return mesh?.material?.emissiveIntensity || 1;
}

// The physical lamps can have shared finishes or be repainted by another
// effect. Reapply in draw order, but only sample their noise once per step.
export function attachDamageStateDriver(root, hullGroup, parts) {
  const nav = parts.navLights || [];
  const sensors = parts.sensorSlits || [];
  const navBase = parts.navLightBase?.length === nav.length ? parts.navLightBase : nav.map(lampBase);
  const sensorBase = sensors.map(lampBase);
  const driveCore = parts.driveCore || null;
  const applyPose = createDamagePose(root, {
    navLights: nav, sensorSlits: sensors.length ? sensors : undefined,
    armor: parts.armor?.length ? parts.armor : undefined, secondary: parts.secondary || [],
    driveCore, plume: parts.plume || null,
  }, true);
  const levels = nav.length + sensors.length ? new Float64Array(nav.length + sensors.length) : null;
  let lastStep, lastState, lastId, lastReduced;

  root.userData.updateDamageState = function updateDamageState(entity, now) {
    root.userData._dmgAnimated = false;
    if (entity && entity.hull < entity.hullMax && sleepingHull(entity)) return;
    const state = applyPose(entity);
    if (!state) return;
    root.userData._dmgAnimated = state !== 'operational';
    if (driveCore) driveCore.visible = true;
    if (!levels) return;

    const id = entity.occupantGeneration ?? entity.id ?? root.uuid;
    const reduced = Boolean(entity.data?._reducedFlash);
    const step = lampFlickerStep(now ?? 0, reduced);
    if (state !== lastState || id !== lastId || reduced !== lastReduced || step !== lastStep) {
      for (let i = 0; i < nav.length; i++) {
        let factor = 1;
        if (state === 'damaged') factor = 0.15 + 0.35 * lampFlicker(`${id}:nav:${i}`, now ?? 0, 0.45, reduced);
        else if (state === 'critical') factor = lampFlicker(`${id}:nav:${i}`, now ?? 0, 1, reduced);
        levels[i] = navBase[i] * factor;
      }
      for (let i = 0; i < sensors.length; i++) {
        levels[nav.length + i] = state === 'critical'
          ? sensorBase[i] * lampFlicker(`${id}:sensor:${i}`, now ?? 0, 0.85, reduced) : sensorBase[i];
      }
      lastState = state;
      lastStep = step;
      lastId = id;
      lastReduced = reduced;
    }
    for (let i = 0; i < nav.length; i++) nav[i].material.emissiveIntensity = levels[i];
    for (let i = 0; i < sensors.length; i++) sensors[i].material.emissiveIntensity = levels[nav.length + i];
  };
  return root;
}
