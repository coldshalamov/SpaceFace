// Torn ship hardware. Keep the donor nodes, finishes and contact shapes.
// Build in a common shipyard frame, then fit each assembly to its original
// six stops so the scale stays true when the pieces are thrown or towed.
import { Box3, Vector3 } from 'three';
import { getBounds } from '@gltf-transform/core';
import { Metal } from './esk-metal.mjs';

const soot = .12, deep = .29, steel = .62;
const rust = [1, .39, .19], zinc = [.65, .8, 1], yellow = [1, .69, .22];

// One uninterrupted run of hose, ferrule or bored tube along X. The last
// pair of sections can double back inside the rim to make a recessed cut.
function hose(path, sides = 5) {
  return new Metal().sweep(0, [0, 0, 0], path.map(([x, y, z, r, tone]) => [
    x, Array.from({ length: sides }, (_, i) => {
      const a = i * 2 * Math.PI / sides;
      return [y + Math.cos(a) * r, z + Math.sin(a) * r];
    }), tone,
  ]), soot);
}

// The five severed runs share a cable gland. A short length of bare core
// protrudes from two. Unequal lengths make the break read in silhouette.
function umbilical() {
  const parts = {
    cabCollar: new Metal().radial(0, [-3, 0, 0], [
      [-1, 1.08, deep], [-.84, 1.28, 1], [-.57, 1.28, steel],
      [-.44, 1.04, soot], [.31, 1.04, steel], [.42, 1.16, 1],
      [.68, 1.16, deep], [.81, 1.02, soot],
    ], 10),
  };
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * .4, y = Math.cos(a), z = Math.sin(a);
    const [u, v, x, ey, ez] = [
      [1.42, .38, 3.75, 2.24, -.61], [.97, 1.27, 2.3, .01, 1.73],
      [-.93, 1.29, 3.92, -1.22, 2.26], [-1.22, -.6, 2.74, -2.46, .31],
      [.31, -1.42, 3.33, -.72, -2.09],
    ][i];
    const r = i % 2 ? .245 : .186, tone = [steel, soot, rust, deep, .22][i];
    parts['cab' + i + '0'] = hose([
      [-2.34, .62 * y, .62 * z, .32, 1], [-2.06, .62 * y, .62 * z, .32, deep],
      [-1.77, .66 * y, .66 * z, r, tone],
      [-.49, .44 * u + .47 * y, .44 * v + .47 * z, r, tone], [.21, u, v, r, tone],
    ]);
    const wire = i === 0 || i === 3;
    parts['cab' + i + '1'] = hose([
      [.16, u, v, r, tone], [.89, u * 1.31, v * 1.34, r, tone],
      [x * .72, ey * .65 + u * .52, ez * .65 + v * .52, r, tone],
      [x - .16, ey, ez, r * 1.09, yellow], [x, ey, ez, r, 1],
      ...(wire ? [[x, ey, ez, r * .51, 1], [x + .49, ey - .13, ez + .17, r * .4, 1]] : []),
    ]);
  }
  return parts;
}

// The injector block holds a parallel run of four rigid pipes. Two were
// sheared almost flush, the others folded around the cross member.
function manifold() {
  const parts = {
    pipeBracket: new Metal().section(0, [0, 0, 0], [
      [-1.15, .64, 1.94, .22, steel], [-1.02, .78, 2.06, .28, 1],
      [-.81, .78, 2.06, .28, soot], [-.46, .64, 1.96, .25, steel],
      [-.34, .76, 2.06, .24, 1], [-.13, .76, 2.06, .24, deep],
    ]),
  };
  for (const d of [-1, 1]) {
    parts.pipeBracket.box([-.66, -.8, d * 1.63], [1.11, .43, .73], steel)
      .box([-.66, -.99, d * 1.63], [1.43, .18, .84], 1);
  }
  for (let i = 0; i < 4; ++i) {
    const z = (i - 1.5) * .91;
    const [tail, elbow, tip, height, bend] = [
      [-2.4, .63, 2.15, 1.56, .18], [-1.72, .84, 2.52, 1.12, -.14],
      [-2.26, .42, 1.24, -1.69, -.49], [-1.65, .85, 1.8, -.38, .19],
    ][i];
    const patina = i % 2 ? .48 : .83;
    parts['pipe' + i + '0'] = hose([
      [tail + .13, 0, z, .21, soot], [tail, 0, z, .21, 1],
      [tail, 0, z, .29, patina], [-1.34, 0, z, .37, deep],
      [-1.07, 0, z, .37, steel],
    ], 6);
    parts['pipe' + i + '1'] = hose([
      [-.21, 0, z, .39, steel], [.12, 0, z, .29, patina],
      [elbow, .11 * height, z, .29, patina],
      [elbow + .44, .87 * height, z + bend, .29, patina],
      [tip, height, z + bend, .31, 1],
      [tip, height, z + bend, .225, soot], [tip - .17, height, z + bend, .225, soot],
    ], 6);
  }
  return parts;
}
// Part of a pressure ring ripped off with the six stubs that used to
// support the skin. The upper and lower forks are deliberately unequal.
function ribs() {
  const parts = {
    ribHub: new Metal().radial(0, [-1.33, 0, 0], [
      [-.83, 1.27, steel], [-.65, 1.63, 1], [-.35, 1.63, deep],
      [.16, 1.45, steel], [.22, 1.78, zinc], [.51, 1.78, steel],
      [.51, 1.23, soot], [.09, 1.23, deep],
    ], 12).radial(0, [-1.23, 0, 0], [[-.11, .72, steel], [.58, .72, 1], [.68, .56, soot]], 8),
  };
  for (let i = 0; i < 6; i++) {
    const angle = (i + .26) * Math.PI / 3;
    const ray = (x, r, offset = 0) => [x, r * Math.cos(angle + offset), r * Math.sin(angle + offset)];
    const tip = [2.26, 1.49, .08, 1.8, .88, 2.56][i];
    const offset = [.15, -.18, 0, .32, .55, -.12][i];
    const knee = ray(-.71, 2.21);
    const free = ray(tip, i === 4 ? 3.5 : 2.88, offset);
    parts['ribFan_rib' + i] = new Metal()
      .beam(ray(-1.62, 1.2), knee, .37, steel, 4)
      .beam(ray(-.85, 2.14), free, .23, i === 4 ? rust : zinc, 4)
      .beam(ray(-.99, 1.41), free.map((v, j) => knee[j] * .37 + v * .63), .13, deep, 4)
      .beam(ray(-.87, 2.16), ray(-.55, 2.24), .32, soot, 4);
  }
  return parts;
}

// A torn channel section, with an offset gusset and peeled-back flanges.
function strut() {
  const main = new Metal().box([-1.24, 0, 0], [8.38, .92, .25], steel)
    .section(0, [0, 0, 0], [
      [-5.5, .79, .77, .21, deep], [-5.32, .83, .83, .21, zinc],
      [-5.02, .83, .83, .21, deep], [-4.72, .59, .56, .19, soot],
    ]).box([-.72, 0, 0], [1.08, 1.38, 1.48], deep)
    .radial(2, [-.72, 0, 0], [[-.85, .43, steel], [.85, .43, 1]], 8);
  for (const d of [-1, 1]) {
    main.box([-1.13, .54 * d, 0], [8.4, .21, 1.18], zinc)
      .box([-4.31, 0, .14 * d], [.26, .86, .14], yellow);
  }
  for (const x of [-3.56, -2.21, .61, 1.93]) {
    main.box([x, 0, 0], [.14, 1.05, .84], steel);
  }
  return {
    strutMain: main,
    strutSide: new Metal().beam([-.87, -.33, .22], [1.35, -2.59, 2.48], .34, steel, 4)
      .beam([-.42, -.39, .31], [1.81, -2.12, 2.27], .17, zinc, 4)
      .beam([1.73, -.52, .08], [.58, -1.79, 1.68], .17, deep, 4),
    strutFray_rib0: new Metal().beam([2.84, -.5, .17], [4.74, -.31, .52], .27, zinc, 4)
      .beam([4.6, -.32, .5], [5.5, -.83, .35], .15, steel, 4),
    strutFray_rib1: new Metal().beam([2.61, -.44, -.42], [3.64, -.12, -1.63], .23, steel, 4)
      .beam([3.57, -.17, -1.57], [4.54, -.79, -2.48], .14, rust, 4),
    strutFray_rib2: new Metal().beam([2.87, .5, 0], [3.71, 1.18, -.22], .31, steel, 4)
      .beam([3.6, 1.01, -.22], [4.08, 2.68, .53], .21, zinc, 4),
  };
}

// Hull laminate folded inwards by a blast. Each strip has a torn edge,
// a dark underside and a different pitch. The heat shield curls off it.
function laminate() {
  const bent = new Metal(), backing = new Metal(), hook = new Metal();
  function strip(part, profile, tone) {
    return part.sweep(0, [0, 0, 0], profile.map(([x, h, left, right, thick, shade]) =>
      [x, [[h - thick, left], [h, left], [h, right], [h - thick, right]], shade]), tone);
  }
  strip(bent, [
    [-3, 1.46, -.87, .59, .15, .53], [-2.89, .97, -1.15, .88, .18, .82],
    [-2.44, .16, -1.27, 1.52, .21, 1], [-1.84, -.51, -1.15, 1.31, .23, .74],
    [-1.46, -.71, -1.49, 1.62, .22, .52], [-.71, -.89, -1.59, 1.69, .22, deep],
    [.22, -1.03, -1.72, 1.78, .22, steel],
  ], steel);
  strip(backing, [
    [-1.82, -.68, -.84, 1.01, .22, deep], [-.92, -.99, -1.45, 1.15, .21, .81],
    [.04, -1.23, -1.69, 1.42, .24, 1], [1.28, -.94, -1.53, 1.27, .18, .78],
    [2.09, -.4, -1.27, 1.24, .17, .44], [2.75, .58, -.7, .73, .15, .91],
  ], deep);
  strip(hook, [
    [-.19, -1.03, -1.51, 1.4, .19, steel], [.45, -.96, -1.48, 1.16, .2, .89],
    [1.31, -.69, -1.39, 1.42, .28, .69], [2.16, -.07, -1.66, 1.34, .29, .46],
    [2.47, .35, -1.35, 1.23, .27, 1], [2.72, .87, -.99, 1.42, .25, .76],
    [2.81, 1.49, -1.13, .52, .21, .46],
  ], steel);
  for (const d of [-1, 1]) {
    bent.beam([-2.59, .39, d * .87], [-1.68, -.52, d * .96], .11, zinc, 4)
      .beam([-1.77, -.48, d * .95], [-.28, -.91, d * 1.05], .12, zinc, 4);
  }
  hook.beam([1.24, -.69, 1.23], [1.67, .04, 1.69], .13, rust, 4)
    .beam([1.62, -.05, 1.62], [2.32, .87, 1.83], .11, 1, 4);
  return { curl0: bent, curl1: backing, curl2: hook };
}

const builders = new Map([
  ['frag_cable_bundle', umbilical], ['frag_rib_cluster', ribs], ['frag_pipe_tangle', manifold],
  ['frag_strut_shard', strut], ['frag_plate_curl', laminate],
]);

export function finishSalvage(doc, id) {
  const build = builders.get(id);
  if (!build) return doc;
  const parts = build(), scene = doc.getRoot().listScenes()[0];
  const { min, max } = getBounds(scene);
  const bounds = new Box3();
  for (const part of Object.values(parts)) bounds.union(new Box3().setFromArray(part.positions));
  const span = bounds.getSize(new Vector3()).toArray();
  const origin = bounds.min.toArray();
  const scale = span.map((s, i) => (max[i] - min[i]) / s);
  const n = new Vector3();
  for (const [name, part] of Object.entries(parts)) {
    for (let i = 0; i < part.positions.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        part.positions[i + k] = min[k] + (part.positions[i + k] - origin[k]) * scale[k];
        part.normals[i + k] /= scale[k];
      }
      n.fromArray(part.normals, i).normalize().toArray(part.normals, i);
    }
    part.writeTo(doc, name);
  }
  return doc;
}
