import * as THREE from 'three';
import { cloneMaterialPreservingShaderHooks } from './materialClone.js';
import { BAY_SLOTS, stationBayPose, stationLifeElapsed } from '../data/stationLife.js';

/** Two apron transfer craft borrow the already admitted Forge blueprint and its GPU resources. */
export function createStationBayTraffic(record, makeGroup, place) {
  if (!record) return null;
  const poses = BAY_SLOTS.map(() => ({}));
  const drives = BAY_SLOTS.map(() => new Map());
  const roots = BAY_SLOTS.map((slot, index) => {
    const root = new THREE.Group();
    root.name = `StationBay_${slot.id}`;
    const hull = makeGroup(record, `${root.name}_hull`);
    place(hull, { fit: slot.fit, at: [0, 0, 0], sit: 'centre' });
    // The admitted hull may have fused nozzles. Use only its drive emission
    // mask, never a radius-derived exhaust point or the player's shared material.
    const drive = drives[index];
    hull.traverse(node => {
      if (!node.isMesh) return;
      node.castShadow = node.receiveShadow = false;
      const mat = node.material;
      if (!mat?.emissive || ((mat.userData?.spacefaceAuthoredMaterialName || mat.name) !== 'Material_Thruster'
          && mat.userData?.spacefaceMaterialRole !== 'drive')) return;
      if (!drive.has(mat)) drive.set(mat, cloneMaterialPreservingShaderHooks(mat));
      node.material = drive.get(mat);
    });
    root.addEventListener('removed', () => {
      for (const material of drive.values()) material.dispose();
    });
    root.add(hull);
    root.visible = false;
    return root;
  });
  return {
    roots,
    update(clock, nowMs, motion = true) {
      const seconds = stationLifeElapsed(clock, nowMs);
      for (let i = 0; i < roots.length; i++) {
        const root = roots[i];
        if (!clock) { root.visible = false; continue; }
        // Reduced-motion keeps the port populated without travel across the picture.
        const pose = stationBayPose(motion ? seconds : BAY_SLOTS[i].offset + 16, BAY_SLOTS[i], poses[i]);
        root.visible = pose.visible;
        if (!pose.visible || root.parent?.visible === false) continue;
        if (root.position.x === pose.x && root.position.y === pose.y
            && root.position.z === pose.z && root.rotation.y === pose.yaw) continue;
        const gain = pose.phase === 'departing' ? 0.32 : pose.phase === 'arriving' ? 0.18 : 0.035;
        for (const [source, mask] of drives[i]) {
          mask.emissiveIntensity = Math.min(1.2, source.emissiveIntensity * gain);
        }
        root.position.set(pose.x, pose.y, pose.z);
        root.rotation.y = pose.yaw;
      }
    },
  };
}
