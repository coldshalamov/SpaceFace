// The Brood's bodies as light-swarm hulls: one shared dart, stretched per family and strain. Geometry is one unit per
// body radius, nose along +x, like the ships', and carries only its shading: the paint is the instance colour, so a
// mood can pull it toward a flush colour. Also here: what a Brood skin shows besides its body.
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

const parse = (name) => {
  const [kind, id, strainId] = String(name).split(':');
  if (kind !== 'brood') return null;
  const at = BROOD_FAMILIES.findIndex((def) => def.id === id);
  return { at, id, def: BROOD_FAMILIES[at] || null, strain: SWARM_BROOD_STRAINS.find((s) => s.id === strainId) || null };
};

/** Geometry for a skin name 'brood:<family>[:<strain>]'; null for any other. */
export function broodHullGeometry(name) {
  const skin = parse(name);
  if (!skin) return null;
  const { at, id, def } = skin;
  const [x, y, z] = def?.stretch || STRETCH[at] || STRETCH[0];
  const base = (swarmBroodCharacterFor(id)?.drawScale || 1) / 2.4;
  return dart().scale(base * x, base * y, base * z);
}

/**
 * A Brood skin's paint (linear rgb), the radius of the ring it stands in (commander's rally, linker's reach, magnet's
 * catch; 0 = none) and its beam's arc in radians. Null for any other skin.
 */
export function broodLook(name) {
  const skin = parse(name);
  if (!skin) return null;
  const { def, strain } = skin;
  const tint = new THREE.Color().setRGB(...(def ? def.bodyColor : [0.42, 0.34, 0.18]));
  if (def && Array.isArray(def.bodyEmissive) && (def.splits || def.births || MACHINES.has(def.id))) {
    tint.lerp(new THREE.Color().setRGB(...def.bodyEmissive), def.births ? 0.55 : 0.45);
  }
  if (strain) tint.lerp(new THREE.Color().setRGB(...strain.tint), 0.72);
  return { rgb: tint.toArray(), aura: strain?.commandRadius || def?.linkRange || def?.magnetRadius || 0, arc: def?.beamArc || 0 };
}

// The flock's moods, read by the whole pack at once: panic flares pale acid green, anger runs hot red, grief cools to
// slate. Indexed as the picture's mood bits (1 panic, 2 anger, 3 grief).
export const BROOD_FLUSH_RGB = Object.freeze([null, Object.freeze([0.86, 1.0, 0.68]), Object.freeze([1.0, 0.3, 0.16]),
  Object.freeze([0.3, 0.36, 0.33])]);

/** How far one body's paint goes toward its mood's flush, 0..1. `phase` 0..1 staggers the wave through the pack;
 *  reduced motion holds a steady floor, so the mood still reads and nothing pulses. */
export function broodFlushWeight(mood, time, phase, reducedMotion) {
  const t = Number.isFinite(time) ? time : 0, ph = Number.isFinite(phase) ? phase : 0;
  if (mood === 1) return reducedMotion ? 0.5 : 0.5 + 0.18 * Math.sin((t * 1.8 + ph * 0.35) * Math.PI * 2);
  if (mood === 2) return reducedMotion ? 0.45 : 0.55 + 0.16 * Math.sin((t * 2.6 + ph * 0.5) * Math.PI * 2);
  if (mood === 3) return reducedMotion ? 0.4 : 0.4 + 0.08 * Math.sin(t * (Math.PI * 2 / 2.4) + ph * 2.1);
  return 0;
}
