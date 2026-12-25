// The hero uses the fleet's damage pose but has its own lighting pattern.
import { createDamagePose } from './shipDamage.js';
export { DAMAGE_STATES, damageStateFor } from './shipDamage.js';

// Cache a cheap deterministic RNG per-mesh so flicker/shedding looks stable-ish, not white-noise.
function makeShedRng(seed) {
  let s = seed | 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) | 0; return ((s >>> 0) % 1000) / 1000; };
}

// Find every part flagged with a damage role by walking the hull group once at attach time.
// A role may be set either directly on an emissive mesh (navLight, armor, secondary, driveCore, plume)
// or on a parent Group whose child meshes share the role (sensorSlit brow). The latter lets several
// meshes batch-style modulate as one group while staying out of the global static-batch merge.
function collectDamageParts(hullGroup) {
  const parts = { navLights: [], sensorSlits: [], armor: [], secondary: [], driveCore: null, plume: null };
  const collectEmissive = (node, bucket) => {
    node.traverse((o) => { if (o.isMesh && o.material && 'emissiveIntensity' in o.material) bucket.push(o); });
  };
  hullGroup.traverse((o) => {
    const role = o.userData && o.userData.damageRole;
    if (!role) return;
    if (role === 'navLight') parts.navLights.push(o);
    else if (role === 'sensorSlit') collectEmissive(o, parts.sensorSlits);
    else if (role === 'armor') parts.armor.push(o);
    else if (role === 'secondary') parts.secondary.push(o);
    else if (role === 'driveCore') parts.driveCore = o;
    else if (role === 'plume') parts.plume = o;
  });
  return parts;
}

function flicker(now, period, depth) {
  return 1 - depth * (0.5 + 0.5 * Math.sin(now * period));
}

export function attachDamageStateDriver(root, hullGroup, baseDriveGlowOpacity) {
  const parts = collectDamageParts(hullGroup);
  const applyPose = createDamagePose(root, parts);
  const { navLights, sensorSlits, plume } = parts;
  const navBase = navLights.map(m => m.material.emissiveIntensity);
  const sensorBase = sensorSlits.map(m => m.material.emissiveIntensity);
  const opacity = baseDriveGlowOpacity ?? 0.30;
  const rng = makeShedRng((root.uuid.charCodeAt(0) * 97) | 0);

  root.userData.updateDamageState = function updateDamageState(entity, now) {
    const state = applyPose(entity);
    if (!state) return;
    const critical = state === 'critical';
    const t = now ?? (typeof performance !== 'undefined' ? performance.now() * 0.001 : 0);
    for (let i = 0; i < navLights.length; i++) {
      const factor = critical ? flicker(t, 11 + i * 3, 0.85) : state === 'damaged' ? 0.10 : 1;
      navLights[i].material.emissiveIntensity = navBase[i] * factor;
    }
    for (let i = 0; i < sensorSlits.length; i++) {
      sensorSlits[i].material.emissiveIntensity = critical
        ? sensorBase[i] * flicker(t, 7 + i * 2, 0.7) : sensorBase[i];
    }
    // Outside critical the fan owns the speed-linked plume.
    if (critical && plume?.material) {
      plume.material.opacity = opacity * (0.5 + 0.4 * rng()) * flicker(t, 13, 0.4);
    }
  };
  return root;
}
