// The Brood's bodies as light-swarm hulls: cut plates, folded machines and a common shadow. Geometry is one unit per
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

// Half outlines in the XZ plane. The rear stock and cheek run into a
// working end. Pincers face forward, screens face out and a welder's
// points meet just shy of the repair target. The hot face moves with it.
//                   nose   rear corner   elbow     outside tip   inside tip
const TOOL_HEADS = {
  formation_drone: [2.65, [-1.95, .86], [-1.84, 2.3], [.16, 1.77], [1.45, .78]],
  repair_drone:    [1.12, [-1.58, .91], [.68, 1.96], [2.86, .66], [2.32, .45]],
  magnet_sentry:   [.36, [-1.51, 1.65], [-.37, 2.15], [2.41, 1.94], [2.41, .89]],
  shield_linker:   [1.57, [-1.24, .64], [-1.65, 2.12], [1.78, 2.12], [1.09, 1.29]],
  assembler:       [.59, [-1.86, 1.1], [.89, 2.27], [2.16, 1.5], [1.57, .55]],
  beam_turret:     [1.65, [-1.26, 1.67], [.88, 1.56], [2.98, .71], [2.99, .35]],
};

function machineHull(id) {
  const { tri, build } = shapeBuilder(false);
  const keel = [-.4, -.75, 0, .12];
  if (id === 'sawblade') {
    // Six swept teeth with dark gullets, each cut from three facets.
    const at = (angle, r, y, shade) => [Math.cos(angle) * r, y, Math.sin(angle) * r, shade];
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      const root = at(a, 1.53, .14, .29), next = at(a + Math.PI / 3, 1.53, .14, .29);
      const tooth = at(a + .055, 2.34, .06, 2.45);
      tri([0, 1.08, 0, .14], next, at(a, 1.53, .14, .94));
      tri(root, at(a + Math.PI / 3, 1.53, .14, .1), tooth);
      tri(keel, root, next);
    }
    return build();
  }
  const [nose, rear, elbow, outer, inner] = TOOL_HEADS[id];
  const brow = [-.32, 1.08, 0, 1.42], heel = [-2, .03, 0, .22], lip = [nose, .19, 0, .63];
  for (const s of [-1, 1]) {
    const flank = ([x, z], y, shade) => [x, y, z * s, shade];
    const aft = flank(rear, .22, .37), joint = flank(elbow, .31, .6);
    const edge = flank(outer, .07, .81), pole = flank(inner, .24, 2.15);
    const root = [.17, .57, .68 * s, .17];
    const face = (a, b, c) => s === 1 ? tri(a, c, b) : tri(a, b, c);
    face(heel, brow, aft);
    face(aft, brow, root);
    face(root, brow, lip);
    face(aft, root, joint);
    face(joint, root, pole);
    face(flank(elbow, .31, .16), flank(inner, .24, 2.73), edge);
    face(heel, aft, keel);
    face(aft, joint, keel);
    face(joint, pole, keel);
  }
  return build();
}

/** The unmodified dart is also the common contact shadow. */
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

// The outside edge is what survives when a body is a dozen pixels long.
// Stations run from the jaw to the tail in dart space. A tucked waist
// separates the paired hooks, shield or brood sac from the rest of the shell.
//                      jaw        waist       shoulder    tail        crown
const CARAPACES = {
  spitter:       [[2.28, .89], [1.1, .73], [-1.1, 2.3], [-1.73, 1.48], 1.12],
  spore_drift:   [[1.49, 1.91], [.14, 1.3], [-1.1, 2.3], [-1.78, .71], .74],
  charger:       [[2.1, .64], [.73, .81], [-1.91, 2.26], [-1.31, .65], .93],
  lantern_cyst:  [[1.62, 1.34], [1.11, 1.97], [-.35, 2.27], [-1.62, 1.5], 1.2],
  leecher:       [[2.98, 1.79], [.55, 1.36], [-.98, 1.94], [-1.75, .76], .78],
  glassback:     [[1.61, 1.75], [.52, 2.23], [-1.34, 1.82], [-1.75, .67], 1.15],
  wake_eel:      [[1.98, .86], [.3, .65], [-.58, 1.37], [-2, 2.07], .82],
  bellows:       [[1.68, 1.15], [.56, 1.89], [-.65, 2.28], [-1.74, 1.97], 1.07],
  burrower:      [[2.38, 2.04], [.43, 1.12], [-.74, 1.92], [-1.51, 1.21], .84],
  splitter:      [[2.36, 1.64], [.28, 1.34], [-1.21, 2.3], [-1.69, .82], .98],
  brood_mother:  [[1.67, 1.64], [.51, 1.17], [-.85, 2.23], [-1.81, 1.94], 1.13],
  remora:        [[2.68, .99], [.92, 1.77], [-1.81, 2.14], [-1.12, .9], .68],
  gloomcap:      [[1.47, 1.87], [.64, 2.26], [-1.33, 2.29], [-.85, .56], 1.15],
  ashwisp:       [[1.49, 1.11], [.7, 1.08], [-1.99, 2.12], [-.94, .67], .72],
  keelback:      [[2.13, .86], [.42, 1.31], [-.54, 1.81], [-1.95, 2.09], 1.17],
  undertow:      [[1.97, 2.12], [.36, 1.04], [-.83, 1.21], [-1.89, 2.26], .74],
  mirebulb:      [[1.38, 1.28], [.64, 1.66], [-.67, 2.26], [-1.46, 1.19], 1.06],
  clutchstone:   [[1.96, 1.04], [.63, 1.8], [-.45, 1.95], [-1.64, 1.44], 1.21],
  poxsac:        [[1.85, 1.11], [.54, 1.86], [-.69, 2.29], [-1.92, 2.07], 1.14],
};

function carapace(id) {
  const cut = CARAPACES[id];
  if (!cut) return broodDartGeometry();
  const [jaw, waist, shoulder, tail, crown] = cut;
  const { tri, build } = shapeBuilder(false);
  const hook = id === 'leecher' || id === 'burrower' || id === 'undertow';
  const sac = id === 'bellows' || id === 'lantern_cyst' || id === 'gloomcap' || id === 'mirebulb';
  const shell = id === 'clutchstone' || id === 'keelback' || id === 'glassback';
  const nose = [hook ? 1.62 : sac ? 2.29 : 3.1, 0, 0, .82];
  const brow = [1.06, crown * .81, 0, id === 'charger' ? .05 : .15], back = [-.54, crown, 0, shell ? 1.68 : .41];
  const heel = [-2, .23, 0, .22], keel = [-.4, -.75, 0, .12];
  for (const s of [-1, 1]) {
    const flank = ([x, z], y, shade) => [x, y, s * z, shade];
    const tooth = flank(jaw, .16, hook ? 2.6 : .73);
    const seam = flank(waist, .22, .12);
    const wing = flank(shoulder, .1, .95), spur = flank(tail, .08, .36);
    const face = (a, b, c) => s === 1 ? tri(a, c, b) : tri(a, b, c);
    // Put the blade directly on the turning facet. A separate sliver
    // can disappear inside a shoulder as it opens. Sacs pulse at the
    // swollen rear and armoured backs keep a dark spine along the keel.
    const lit = ([x, y, z], shade) => [x, y, z, shade];
    if (id === 'charger') face(lit(nose, 1.64), lit(tooth, 1.27), brow);
    else face(nose, tooth, brow);
    if (id === 'charger') face(brow, lit(tooth, .19), seam);
    else if (sac) face(brow, tooth, seam);
    else face(lit(brow, 1.28), lit(tooth, hook ? 3.5 : 2.9), lit(seam, .72));
    face(brow, seam, back);
    if (sac) face(lit(back, 2.68), lit(seam, 1.28), lit(wing, .63));
    else face(back, seam, wing);
    face(lit(back, .23), wing, spur);
    face(back, spur, heel);
    face(nose, keel, seam);
    face(seam, keel, wing);
    face(wing, keel, heel);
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
  const g = MACHINES.has(skin.id) ? machineHull(skin.id) : carapace(skin.id);
  const disc = skin.id === 'sawblade';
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
      // The cutting disc stays rigid. Keep long mandibles on their
      // bearings while the softer shoulder opens around the throat.
      const span = disc || x > 1.5 ? 0 : Math.max(0, (Math.abs(z) - .8) / 1.5);
      const ridge = !disc && x < 0 && y > .5 ? 1 : 0;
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
