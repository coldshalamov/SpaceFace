import * as THREE from 'three';
import { arenaFloorLawFor } from '../../data/arenaFloorLaw.js';
import { mergeCompatibleGeometries } from '../geometryMerge.js';
import { clamp01 } from '../../core/math.js';
import { machineryMaterial, shadedSignal } from './shipKit.js';

// The production Mule's ventral plate is at -.099 draw radii. Keep the
// stowed lip below it while the bracket tops bite into the plate.
const LIFT_SCALE = .56;
const STOP = 28 * Math.PI / 180;
const STOW = -Math.PI / 2;

function pair(parts, material, name) {
  const geometry = mergeCompatibleGeometries(parts);
  for (const part of parts) part.dispose();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  return mesh;
}

function fit(hull) {
  const brackets = [], sleeves = [], mouths = [];
  for (const z of [-.22 / LIFT_SCALE, .22 / LIFT_SCALE]) {
    for (const cheek of [-.058, .058]) {
      brackets.push(new THREE.BoxGeometry(.097, .093, .018).translate(0, .024, z + cheek));
    }
    brackets.push(new THREE.CylinderGeometry(.023, .023, .15, 8).rotateX(Math.PI / 2).translate(0, 0, z));
    sleeves.push(new THREE.CylinderGeometry(.033, .049, .089, 10, 1, true).translate(0, -.035, z));
    sleeves.push(new THREE.CylinderGeometry(.05, .055, .012, 10, 1, true).translate(0, -.078, z));
    mouths.push(new THREE.CylinderGeometry(.027, .041, .019, 10).translate(0, -.068, z));
  }
  const fixed = pair(brackets, machineryMaterial(0x859097, .47, .48), 'Mule_Lift_Yoke');
  // Follow the authored idle and recoil channels. The core sits inside
  // the source-unit package, while fallback hulls already use draw radii.
  const mount = hull.getObjectByName('MOTION_HULL_CORE') || hull;
  let sourceScale = 1;
  for (let node = mount; node !== hull; node = node.parent) sourceScale *= node.scale.x;
  fixed.position.set(.28 / sourceScale, -.132 / sourceScale, 0);
  fixed.scale.setScalar(LIFT_SCALE / sourceScale);
  const shaft = pair(sleeves, machineryMaterial(0x38404a, .53, .4), 'Mule_Lift_Shaft');
  shaft.material.side = THREE.DoubleSide;
  const hot = pair(mouths, shadedSignal(0x76d6ff), 'Mule_Lift_Throats');
  shaft.add(hot);
  fixed.add(shaft);
  mount.add(fixed);
  return { hull, fixed, shaft, hot, floor: undefined };
}

export function releaseMuleLift(rec) {
  if (!rec.lift) return;
  rec.lift.fixed.removeFromParent();
  rec.lift.fixed.traverse(node => { node.geometry.dispose(); node.material.dispose(); });
  rec.lift = null;
}

export function updateMuleLift(rec, hull, entity, options, dt) {
  if (rec.lift && rec.lift.hull !== hull) releaseMuleLift(rec);
  const lift = rec.lift ??= fit(hull);
  const law = arenaFloorLawFor(options.arenaId);
  const clear = law && (entity.pos?.y ?? law.hoverY) - law.floorTopY > .19 * entity.radius;
  const a = entity._nozzleControl || entity._flightFrame?.actuators;
  const powered = !!clear && entity.alive !== false && !entity.flags?.docked && !a?.disabled
    && !a?.arrest && a?.limitReason !== 'drive-unavailable' && !(entity.hull <= 0);
  const forward = (entity.vel?.x || 0) * Math.cos(entity.rot || 0)
    + (entity.vel?.z || 0) * Math.sin(entity.rot || 0);
  const travel = clamp01(forward / (entity.maxSpeed || 120));
  const power = powered && !a?.pilotBrake && !a?.reverse ? clamp01((a?.main || 0) / 45) : 0;
  const target = law ? -STOP * travel * power : STOW;
  // Start each arena in its own pose. A coast or a brake returns to vertical.
  const turn = lift.shaft.rotation, delta = target - turn.z;
  if (lift.floor !== law || Math.abs(delta) < .0005) turn.z = target;
  else turn.z += delta * (1 - Math.exp(-8 * dt));
  lift.floor = law;
  lift.hot.visible = powered;
  if (powered) lift.hot.material.emissiveIntensity = (.78 + .6 * power) * (options.flashReduce ? .68 : 1);
}
