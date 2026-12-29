// All hulls share the body damage ladder, armor displacement and reversible
// shedding. Kestrel's procedural hero has bespoke lights and drive instability.
import * as THREE from 'three';
import { BODY_TIER_FRACTIONS, BODY_TIER_SMOKE, bodyDamageStateName, bodyDamageTier, lampFlicker, lampFlickerStep, sleepingHull } from '../vfx/bodyHitRead.js';
import { bindLooseFittings } from './looseFittings.js';

// Named states this driver can present, boundary-keyed to the body ladder fractions. Frozen.
export const DAMAGE_STATES = Object.freeze({
  OPERATIONAL: { id: 'operational', min: BODY_TIER_FRACTIONS[0] },
  DAMAGED: { id: 'damaged', min: BODY_TIER_FRACTIONS[1] },
  CRITICAL: { id: 'critical', min: BODY_TIER_FRACTIONS[2] },
  DESTRUCTION: { id: 'destruction', min: -Infinity },
});

// A damaged fitting keeps the first `count` indices of the whole one. Each tier owns that
// prefix rather than a draw range: the crowd draw only seats whole geometries, so a ranged
// plate cost every ship its own draw.
export function damageTierViews(whole, counts) {
  whole.userData.spacefaceSharedAsset = true;
  return counts.map((count) => {
    if (count === whole.index.count) return whole;
    const view = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(whole.attributes)) view.setAttribute(name, attribute);
    view.setIndex(new THREE.BufferAttribute(whole.index.array.subarray(0, count), 1));
    view.boundingBox = whole.boundingBox;
    view.boundingSphere = whole.boundingSphere;
    view.userData.spacefaceSharedAsset = true;
    return view;
  });
}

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

const CRITICAL_SHIFT = .34;

function shiftArmor(panel, base, shift, index) {
  const { position, rotation } = panel;
  const y = base.y + shift * .2, z = base.z + shift;
  if (position.x !== base.x || position.y !== y || position.z !== z) position.set(base.x, y, z);
  const angle = shift * .12 * (index % 2 ? -1 : 1);
  if (!Object.is(rotation.z, angle)) rotation.z = angle;
}

// The Hornet's port lamp is a separate emissive primitive on the
// detachable wingtip. Its starboard mate stays with the surviving pod.
function breakawayParts(secondary, nav) {
  return secondary.some(node => node.name?.includes('HOOK_SECONDARY_TIPPOD_'))
    ? secondary.concat(nav.filter(node => node.name?.includes('HOOK_NAV_PORT_')))
    : secondary;
}

// A hulk is fitted from a fresh instance of its victim's release. Reapply
// the terminal pose before the cold body becomes the reusable wreck. This
// survives a tow, a later kill of the same type and a return to the sector
// without a reference to a live ship (which can already have been pooled).
export function retainWreckDamage(meshes) {
  const nav = [], secondary = [];
  let panel = 0;
  for (const node of meshes) {
    const role = node.userData.spacefaceTags?.damageRole;
    if (role === 'secondary' || node.name?.includes('HOOK_SECONDARY_')) secondary.push(node);
    else if (role === 'navLight' || node.name?.includes('HOOK_NAV_')) nav.push(node);
    else if (role === 'armor' || node.name?.includes('HOOK_ARMOR_')) {
      if (node.userData.hulkDeadBody) continue;
      shiftArmor(node, node.position, CRITICAL_SHIFT, panel++);
      node.updateMatrix();
    }
  }
  for (const part of breakawayParts(secondary, nav)) part.visible = false;
}

// Snapshot the intact pose at bind time. LOD and pool restoration can also
// write these objects, so compare the live pose instead of trusting a tier
// latch. In particular, writing Euler.z recalculates the entire quaternion.
export function createDamagePose(root, parts, skipSteady = false) {
  const armor = parts.armor || [];
  const armorPos = armor.map(m => m.position.clone());
  const secondary = parts.secondary || [];
  const visible = secondary.map(m => m.visible);
  const seatFittings = bindLooseFittings(secondary);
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
    seatFittings?.(frac);
    const shift = state === 'damaged' ? 0.18 : state === 'critical' ? CRITICAL_SHIFT : 0;
    for (let i = 0; i < armor.length; i++) {
      shiftArmor(armor[i], armorPos[i], shift, i);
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
  const shed = breakawayParts(parts.secondary || [], nav);
  const applyPose = createDamagePose(root, {
    navLights: nav, sensorSlits: sensors.length ? sensors : undefined,
    armor: parts.armor?.length ? parts.armor : undefined, secondary: shed,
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
