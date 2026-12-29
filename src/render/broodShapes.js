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
const STRETCH = [[1, 1, 1], [0.93, 1.35, 1.24], [0.9, 1.25, 0.9], [1.55, 0.85, 0.85], [1.15, 1.45, 1.15],
  [0.8, 0.75, 1.35], [1.25, 0.7, 1.5], [1.9, 0.55, 0.65], [0.95, 1.5, 1.35]];
const MACHINES = new Set(SWARM_MACHINE_FAMILIES.map((def) => def.id));

/** The shared body every Brood silhouette stretches. */
export function broodDartGeometry() {
  const { tri, build } = shapeBuilder(false);
  const plate = (front, ridge, wing) => {
    for (const side of [-1, 1]) {
      const tip = [wing[0], wing[1], side * wing[2], wing[3]];
      tri(front, ridge, tip);
      tri(ridge, [ridge[0] + 0.1, ridge[1] - 0.45, 0, 0.05], tip); // the lip, in its own shadow
    }
  };
  // A dark brow separates the paired hot blades from the broad family paint
  // on the shoulders. The trailing shell stays quiet even during a windup.
  plate([3.1, 0, 0, 0.82], [0.7, 1.15, 0, 0.14], [0.2, 0.2, 1.15, 0.12]);
  plate([1.3, 0.55, 0, 1.55], [-0.7, 1.05, 0, 0.34], [-1.1, 0.1, 2.3, 0.95]);
  plate([-0.2, 0.6, 0, 0.74], [-2.0, 0.3, 0, 0.22], [-1.9, 0, 1.05, 0.14]);
  for (const side of [-1, 1]) {
    const wing = [-1.1, 0.1, side * 2.3, 0.2];
    tri([3.1, 0, 0, 0.3], wing, [-0.4, -0.75, 0, 0.12]);
    tri([-2.0, 0, 0, 0.12], [-0.4, -0.75, 0, 0.12], wing);
    tri([2.52, 0.22, side * 0.10, 4.1], [0.95, 0.94, side * 0.13, 2.3], [0.94, 0.28, side * 0.77, 3.2]);
  }
  return build();
}

const parse = (name) => {
  const [kind, id, strainId] = String(name).split(':');
  if (kind !== 'brood') return null;
  const at = BROOD_FAMILIES.findIndex((def) => def.id === id);
  return { at, id, def: BROOD_FAMILIES[at] || null, strain: SWARM_BROOD_STRAINS.find((s) => s.id === strainId) || null };
};

function scaleOf({ at, id, def }) {
  const [x, y, z] = def?.stretch || STRETCH[at] || STRETCH[0];
  const base = (swarmBroodCharacterFor(id)?.drawScale || 1) / 2.4;
  return [base * x, base * y, base * z];
}

/** Geometry for a skin name 'brood:<family>[:<strain>]'; null for any other. */
export function broodHullGeometry(name) {
  const skin = parse(name);
  if (!skin) return null;
  const g = broodDartGeometry();
  const rest = g.attributes.position.clone();
  const scale = scaleOf(skin);
  g.scale(...scale);
  // The instanced flight surface can already occupy ten vertex locations.
  // Pack both poses' 12 floats into three vec4s, leaving three slots for
  // the per-instance pose, hull life and shields on a 16-location device.
  const normals = new THREE.BufferAttribute(new Float32Array(rest.count * 4), 4);
  g.setAttribute('plateNormals', normals);
  // Build both shoulder poses in dart space, before applying each family's
  // stretch. All copies of a corner move together. Recompute the facet normals.
  for (const open of [true, false]) {
    const target = new THREE.BufferGeometry();
    const out = rest.clone();
    for (let i = 0; i < rest.count; i++) {
      const x = rest.getX(i), y = rest.getY(i), z = rest.getZ(i);
      const span = Math.max(0, (Math.abs(z) - .8) / 1.5);
      const ridge = x < 0 && y > .5 ? 1 : 0;
      out.setXYZ(i, x + span * (open ? .62 : -.85),
        y + span * (open ? .83 : .39) + ridge * (open ? .54 : -.21),
        z * (1 + span * (open ? .19 : -.38)));
    }
    target.setAttribute('position', out);
    target.setIndex(g.index);
    target.scale(...scale);
    target.computeVertexNormals();
    const lit = target.attributes.normal;
    const delta = new THREE.BufferAttribute(new Float32Array(rest.count * 4), 4);
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < rest.count; i++) {
      delta.setXYZW(i, out.getX(i) - p.getX(i), out.getY(i) - p.getY(i),
        out.getZ(i) - p.getZ(i), lit.getZ(i) - n.getZ(i));
      const j = 4 * i + (open ? 0 : 2);
      normals.array[j] = lit.getX(i) - n.getX(i);
      normals.array[j + 1] = lit.getY(i) - n.getY(i);
    }
    g.setAttribute(open ? 'plateOpen' : 'plateFold', delta);
  }
  return g;
}

/** The dart's stretch for a skin that lays a contact shadow; null for any other. The Tendril's links lay none. */
export function broodShadowStretch(name) {
  const skin = parse(name);
  return skin && skin.id !== 'tendril' ? scaleOf(skin) : null;
}

/**
 * A Brood skin's paint (linear rgb), the radius of the ring it stands in (commander's rally, linker's reach, magnet's
 * catch; 0 = none), its beam's arc in radians and its wind-up paint (null = none). Null for any other skin.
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
  // A welder lights as its cyan teeth do, a spitter as its acid jaws, a charger as its amber lane, over any strain.
  const heat = def?.repairs || def?.assembles ? [0.18, 0.8, 1.55] : def?.id === 'spitter' ? [0.38, 1.55, 0.29] : def?.id === 'charger' || def?.formation ? [1.65, 0.59, 0.06] : null;
  const windup = heat && tint.toArray().map((value, c) => value * 0.64 + heat[c]);
  return { rgb: tint.toArray(), windup, aura: strain?.commandRadius || def?.linkRange || def?.magnetRadius || 0, arc: def?.beamArc || 0,
    plateRate: 3.1 + (def?.speed || 30) * .083, plateGain: MACHINES.has(skin.id) ? 0 : skin.id === 'glassback' ? .4 : 1 };
}

export function broodPlatePose(look, phase, warn, seed, time, still) {
  if (phase === 1) return still ? .65 : .32 + .68 * warn * warn * (3 - 2 * warn);
  if (phase === 2) return -1;
  if (phase === 4) return -.62;
  if (still || !look.plateGain) return 0;
  const cycle = time * look.plateRate + seed;
  return (.34 * Math.sin(cycle) + .085 * Math.sin(2 * cycle)) * look.plateGain;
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
