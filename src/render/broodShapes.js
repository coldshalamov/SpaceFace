// The Brood's bodies as light-swarm hulls: one shared dart, stretched and painted per family and strain. Geometry is
// one unit per body radius, nose along +x, like the ships'.
import * as THREE from 'three';
import { BROOD_FAMILIES } from '../data/broodKinds.js';
import { SWARM_BROOD_STRAINS } from '../data/swarmBroodLate.js';
import { swarmBroodCharacterFor } from '../data/swarmCharacter.js';
import { SWARM_MACHINE_FAMILIES } from '../data/swarmMachine.js';
import { shapeBuilder } from './floorWarningShapes.js';

// Silhouettes for the families whose data names none, in the first families' order.
const STRETCH = [[1, 1, 1], [1.05, 1.35, 1.1], [0.9, 1.25, 0.9], [1.55, 0.85, 0.85], [1.15, 1.45, 1.15],
  [0.8, 0.75, 1.35], [1.25, 0.7, 1.5], [1.9, 0.55, 0.65], [0.95, 1.5, 1.35]];
const MACHINES = new Set(SWARM_MACHINE_FAMILIES.map((def) => def.id));

function dart() {
  const { tri, build } = shapeBuilder(false);
  const plate = (front, ridge, wing) => {
    for (const side of [-1, 1]) {
      const tip = [wing[0], wing[1], side * wing[2], wing[3]];
      tri(front, ridge, tip);
      tri(ridge, [ridge[0] + 0.1, ridge[1] - 0.45, 0, 0.05], tip); // the lip, in its own shadow
    }
  };
  plate([3.1, 0, 0, 1.5], [0.7, 1.15, 0, 0.5], [0.2, 0.2, 1.15, 0.3]);
  plate([1.3, 0.55, 0, 1.3], [-0.7, 1.05, 0, 0.42], [-1.1, 0.1, 2.3, 0.75]);
  plate([-0.2, 0.6, 0, 1.1], [-2.0, 0.3, 0, 0.35], [-1.9, 0, 1.05, 0.3]);
  for (const side of [-1, 1]) {
    const wing = [-1.1, 0.1, side * 2.3, 0.2];
    tri([3.1, 0, 0, 0.3], wing, [-0.4, -0.75, 0, 0.12]);
    tri([-2.0, 0, 0, 0.12], [-0.4, -0.75, 0, 0.12], wing);
    tri([2.15, 0.52, side * 0.12, 4.5], [1.35, 0.92, side * 0.16, 3], [1.35, 0.62, side * 0.52, 3.6]);
  }
  return build();
}

/** Geometry for a skin name 'brood:<family>[:<strain>]', painted in its vertex colours; null for any other. */
export function broodHullGeometry(name) {
  const [kind, id, strainId] = String(name).split(':');
  if (kind !== 'brood') return null;
  const at = BROOD_FAMILIES.findIndex((def) => def.id === id);
  const def = BROOD_FAMILIES[at] || null;
  const tint = new THREE.Color().setRGB(...(def ? def.bodyColor : [0.42, 0.34, 0.18]));
  if (def && Array.isArray(def.bodyEmissive) && (def.splits || def.births || MACHINES.has(def.id))) {
    tint.lerp(new THREE.Color().setRGB(...def.bodyEmissive), def.births ? 0.55 : 0.45);
  }
  const strain = SWARM_BROOD_STRAINS.find((s) => s.id === strainId);
  if (strain) tint.lerp(new THREE.Color().setRGB(...strain.tint), 0.72);
  const [x, y, z] = def?.stretch || STRETCH[at] || STRETCH[0];
  const base = (swarmBroodCharacterFor(id)?.drawScale || 1) / 2.4;
  const geometry = dart().scale(base * x, base * y, base * z);
  const paint = geometry.getAttribute('color');
  for (let i = 0; i < paint.count; i++) paint.setXYZ(i, paint.getX(i) * tint.r, paint.getY(i) * tint.g, paint.getZ(i) * tint.b);
  return geometry;
}
