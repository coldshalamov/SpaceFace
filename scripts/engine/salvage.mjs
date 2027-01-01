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


// Hammered over a mandrel in the YZ plane. Overlapping cheeks and a dark
// inner return make the section readable from either face of the ring.
function arc(m, x, half, inner, outer, from, to, count, tone) {
  const ring = t => {
    const y = Math.sin(t), z = Math.cos(t);
    return [[x - half, inner * y, inner * z], [x + half, inner * y, inner * z],
      [x + half, outer * y, outer * z], [x - half, outer * y, outer * z]];
  };
  let prev = ring(from);
  m.face(prev, tone);
  for (let i = 1; i <= count; i++) {
    const next = ring(from + (to - from) * i / count);
    for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4;
      m.face([prev[k], prev[j], next[j], next[k]], j === 0 ? deep : j === 2 ? 1 : tone);
    }
    prev = next;
  }
  return m.face(prev.reverse(), tone);
}

function ringSpan() {
  const from = -2.32, to = 2.12, web = new Metal(), skin = new Metal();
  arc(web, -.43, .56, 23.27, 25.55, from, to, 28, .47);
  for (const x of [-1.67, .81]) {
    arc(web, x, .84, 24.87, 26, from, to, 28, zinc);
    arc(web, x, .8, 22.84, 23.64, from, to, 28, steel);
  }
  for (let i = 0; i < 14; ++i) {
    const t = from + (to - from) * (i + .5) / 14;
    arc(web, -.43, 2.16, 23.44, 25.09, t - .028, t + .028, 1, i % 4 ? steel : rust);
  }
  for (let i = 0; i < 4; ++i) {
    const t = .135 + i * .314;
    arc(skin, 1.05, 2.89, 25.66, 26.66, t, t + .301, 3, i === 2 ? rust : .85);
    arc(skin, 3.47, .52, 24.42, 25.9, t, t + .301, 3, deep);
  }
  const parts = { RingArc: web, Coaming: skin };
  for (const d of [-1, 1]) {
    const t = d < 0 ? from : to;
    const at = (x, r, sweep) => [x, r * Math.sin(t) + d * sweep * Math.cos(t),
      r * Math.cos(t) - d * sweep * Math.sin(t)];
    for (let j = 0; j < 3; j++) {
      const x = (j - 1) * 1.59 - .43, r = j === 1 ? 23.34 : 25.18;
      const dx = j === 1 ? .92 : (j - 1) * 2.59;
      const bend = at(x + dx * .24, r, 1.48);
      parts[(d < 0 ? 'endA_rib' : 'endB_rib') + j] = new Metal()
        .beam(at(x, r, -.94), bend, .69, steel, 4)
        .beam(bend, at(x + dx, r + d * (j - 1) * 2.14, 5.9 - j), .51, j === 2 ? rust : zinc, 4);
    }
  }
  return parts;
}

// The two halves of a liner's air bridge ended up metres apart. A buckled
// pair of service rails and the last pleats of the sleeve cling to them.
function dockSleeve() {
  const parts = {};
  parts['DockCollar:0'] = new Metal().radial(2, [2, 0, 0], [
    [4.01, .88, steel], [4.19, 1.01, deep], [5.97, 1.01, steel],
    [6.23, 1.18, 1], [6.59, 1.18, deep], [6.7, 1.09, steel],
    [7.47, 1.09, 1], [7.59, 1.18, steel], [7.8, 1.18, deep],
    [7.8, .92, soot], [7.2, .92, deep],
  ], 16);
  const sleeve = new Metal();
  const pleats = [];
  for (let i = 0; i < 8; ++i) {
    pleats.push([1.56 + i * .37, .85, steel], [1.745 + i * .37, 1.065, i % 2 ? .69 : 1]);
  }
  sleeve.radial(2, [2, 0, 0], pleats, 12);
  parts['DockCollar:1'] = sleeve;
  parts.DockRing = new Metal().radial(2, [2, 0, 0], [
    [7.76, 1.21, steel], [7.99, 1.21, 1], [8, .91, deep], [7.75, .91, soot],
  ], 16).box([2, 1.12, 7.35], [.46, .17, .57], deep);
  parts.DockLamp = new Metal().box([2, 1.19, 7.41], [.29, .13, .26]);
  parts.ServiceHatch = new Metal().section(2, [-2.26, 0, 0], [
    [-8, 1.15, 1, .41, steel], [-7.84, 1.19, 1.09, .4, 1],
    [-7.49, 1.19, 1.09, .4, deep], [-7.29, 1.03, .92, .33, steel],
    [-5.22, 1.03, .92, .33, 1], [-5.04, 1.15, 1.01, .39, deep],
    [-4.72, 1.15, 1.01, .39, 1],
  ]);
  for (const d of [-1, 1]) {
    const key = d < 0 ? 'a' : 'b';
    const x = -2.26 + d * .91, dx = 2 + d * .91;
    const joint = [x + 1.32, d * .62, -2.16];
    parts['ServiceHatch_xrib1' + key] = new Metal()
      .beam([x, 0, -7.86], [x, .16, -3.84], .21, steel, 4)
      .beam([x, .16, -4.06], joint, .18, 1, 4)
      .beam(joint, [dx, d * .31, 2.68], .146, 1, 4)
      .beam([x, -.4, -4.91], [x + 1.02, -.97, -1.33], .082, deep)
      .beam([x + 1.02, -.97, -1.33], [dx, -.4, 2.94], .082, steel);
    parts['DockRing_xrib1' + key] = new Metal()
      .beam([dx, 0, 6.72], [dx, d * .31, 1.39], .172, steel, 4)
      .beam([dx, d * .31, 1.48], [dx - 1.51, d * .42, -.18], .115, rust, 4);
  }
  // The hinge floats between the tracks only until the cross pin is in.
  parts['ServiceHatch_xrib1a']
    .beam([-1.85, -.62, -2.16], [-.03, .62, -2.16], .22, zinc, 6)
    .beam([-1.33, -.38, -1.23], [.55, .48, -1.23], .15, deep, 4);
  for (const d of [-1, 1]) {
    parts['ServiceHatch_xrib1b'].radial(2, [-.94 + d * .91, d * .62, -2.16],
      [[-.37, .29, deep], [-.29, .37, zinc], [.29, .37, steel], [.39, .29, deep]], 8);
  }
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3;
    const at = (r, z) => [2 + r * Math.cos(a), r * Math.sin(a), z];
    const flap = parts['collarCut_tear' + i] = new Metal()
      .beam(at(.83, 1.94), at(.92, 1.2), .235, i % 2 ? .84 : steel, 4)
      .beam(at(.92, 1.2), at(i % 2 ? .65 : 1.23, i % 3 === 0 ? .17 : .69), .17, steel, 4);
    // Shift a whole tile to preserve the wrap and keep all six flaps on
    // the same UV format. Otherwise two take a separate draw after packing.
    for (let j = 0; j < flap.uvs.length; j += 2) flap.uvs[j] += 1;
  }
  return parts;
}
// A flayed corvette cheek. Keep the painted band on the same side of the
// fold at each distance, and let the torn under-frame show through.
function armourSlab(level = 0, down = false) {
  const shell = new Metal(), band = down ? shell : new Metal();
  const tears = Array.from({ length: 4 }, () => new Metal());
  const layers = [
    [-4.7, 3.17, -4.4, 6.69], [-3.81, 2.15, -5.94, 7.79],
    [-1.7, .45, -6.15, 8.68], [.39, -.08, -4.83, 8.98],
    [2.36, -.97, -5.99, 8.67], [3.41, -2.17, -5.51, 7.76],
    [4.82, -3.85, -3.9, 6.73],
  ].filter((_, i) => level === 0 || i % (level === 1 ? 2 : 3) === 0);
  const straps = layers.map(([z, y]) => [z, [
    [3.37, y - .34], [4.49, y - .34], [4.49, y + .24], [3.37, y + .24],
  ], down ? rust : 1]);
  shell.sweep(2, [0, 0, 0], layers.map(([z, y, l, r], i) => [z, [
    [l, y - 1.03], [r, y - 1.03], [r, y], [l, y],
  ], [1, .74, .89, .67, .94, .58][i]]), deep);
  band.sweep(2, [0, 0, 0], straps, rust);
  if (level < 2) {
    for (const x of [-2.74, 2.84, 6.14]) {
      shell.sweep(2, [0, 0, 0], layers.map(([z, y]) => [z, [
        [x - .27, y - 1.5], [x + .27, y - 1.5], [x + .27, y - .12], [x - .27, y - .12],
      ], deep]), steel);
    }
    // A black inspection well on the crown and a row of crushed vanes.
    if (!level) {
      shell.section(1, [-1.15, 0, -.99], [
        [-.48, 1.44, 2.76, .43, deep], [1.13, 1.44, 2.76, .43, steel],
        [1.31, 1.29, 2.57, .36, .95], [1.31, 1.12, 2.41, .28, deep],
        [1.04, .98, 2.32, .18, soot],
      ]);
      for (let i = 0; i < 5; ++i) {
        const x = -3.04 + .86 * i;
        shell.beam([x, 1.21, -1.82], [x + .34, i === 1 ? 1.64 : 1.21, -.16], .17, steel, 4);
      }
      for (const x of [5.81, 6.64]) {
        shell.beam([x, 2.15, -3.81], [x, .45, -1.7], .13, deep, 4)
          .beam([x, .45, -1.7], [x, -.08, .39], .13, deep, 4);
      }
      shell.beam([-5.87, -.03, -1.71], [-2.63, -1.26, .48], .4, deep, 4)
        .beam([-2.79, -1.22, .45], [3.1, -2.27, 2.57], .35, steel, 4);
    }
  }
  const split = [
    [[-1.92, -3.84, 4.24], [-2.58, -4.99, 4.95], [-1.51, -7.21, 5.08]],
    [[8.44, -.39, -.56], [8.54, .8, .26], [7.74, 2.2, 1.44]],
    [[-.58, 2.79, -4.36], [-1.31, 4.86, -4.07], [-3.87, 7.11, -5.12]],
    [[-5.25, -.41, -.98], [-7.76, -.87, -.64], [-8.79, .32, .38]],
  ];
  split.forEach(([start, elbow, end], i) => {
    const part = down ? tears[0] : tears[i];
    if (level === 2) part.beam(i === 3 ? [-3.91, -.33, -.98] : start, end, .54, steel, 4);
    else {
      part.beam(start, elbow, .67, .8, 4).beam(elbow, end, .4, steel, 4);
      if (!level) {
        const side = i === 3 ? [0, .22, .5] : [-.56, 0, .1];
        part.beam(start.map((v, j) => v + side[j]), end.map((v, j) => v + side[j] * 1.75), .16, 1, 4);
      }
    }
  });
  if (down) return { Hull: shell, Insulation: tears[0] };
  const parts = { 'Belt1:0': shell, 'Belt1:1': band };
  tears.forEach((m, i) => { parts['slabEdge_tear' + i] = m; });
  return parts;
}

// Three pairs of sprung strakes still attached to broken transverse frames.
function armourBelt() {
  const parts = {};
  const xs = [8, 1.11, -5.24];
  for (const [i, x] of xs.entries()) {
    const tie = new Metal();
    for (const d of [-1, 1]) {
      const name = 'Belt' + i + (d > 0 ? '_M' : '');
      const z = 5.56 * d;
      const side = new Metal().section(0, [x, .69, z], [
        [-3.09, .71, .63, .23, deep], [-2.83, 1.23, .86, .38, steel],
        [-2.43, 1.31, .91, .38, .91], [2.36, 1.31, .91, .38, steel],
        [2.85, 1.24, .82, .36, deep], [3.13, .72, .62, .21],
      ]);
      for (const h of [-.31, 1.69]) {
        side.box([x, h, z + .68 * d], [4.88, .27, .38], deep);
      }
      for (const dx of [-1.91, -1.18, 1.71]) {
        side.box([x + dx, .48, z + .911 * d], [.41, .96, .097], deep)
          .box([x + dx, .83, z + .95 * d], [.31, .24, .06], 1);
      }
      parts[name + ':0'] = side;
      parts[name + ':1'] = new Metal().section(0, [x + .49, .69, z], [
        [-.53, 1.36, .97, .39, .92], [.36, 1.36, .97, .39, deep],
        [.44, 1.36, .97, .39, 1], [.63, 1.36, .97, .39],
      ]);
      tie.box([x, .23, 4.68 * d], [7.3, .46, .61], steel)
        .beam([x + 2.14, .4, z], [x, 2.71, d * 3.28], .28, steel, 4)
        .beam([x, 2.71, d * 3.28], [x, 3.17, 0], .29, zinc, 4)
        .beam([x, -.21, z], [x, -1.66, d * 3.56], .36, deep, 4);
      if (i === 1) {
        tie.beam([x, 2.72, d * 3.28], [x - 4.6, 2.73, d * 3.28], .19, steel, 4);
      }
    }
    tie.box([x, -1.65, 0], [.56, .54, 7.26], steel);
    parts['BeltTie' + i] = tie;
  }
  const tips = [
    [[-7.27, .58, 5.16], [-9.4, -2.11, 4.91], [-11.28, -2.36, 4.47]],
    [[-7.58, .96, 5.17], [-8.69, 2.75, 4.77], [-8.98, 4.74, 3.73]],
    [[-7.51, 1.02, -5.1], [-8.94, 3.44, -3.16], [-10.19, 5.57, -2.09]],
    [[-7.51, -.12, -5.16], [-9.87, -.61, -5.87], [-10.54, -.04, -5.91]],
    [[-5.41, -1.59, .13], [-7.9, -3.73, -.22], [-8.64, -5.4, -1.44]],
  ];
  tips.forEach(([root, bend, tip], i) => {
    parts['beltTear_tear' + i] = new Metal().beam(root, bend, .49, steel, 4)
      .beam(bend, tip, .3, zinc, 4)
      .beam(root, [bend[0], bend[1], bend[2] + .53], .18, deep, 4);
  });
  return parts;
}


// Broken deck panel, still open enough to see the scene through the grid.
// Pitch the entire stamping, including its two torn hangers, as one piece.
function grate(level = 0, down = false) {
  const parts = {};
  const member = (name, finish = 'Structural') => parts[down ? finish : name] ??= new Metal();
  const at = (x, z, h = 0) => [x, -.42 * z + h, z];
  for (const [name, z] of [['railA', 1.78], ['railB', -3.81]]) {
    const m = member(name);
    m.beam(at(-3.52, z), at(3.52, z), .211, zinc, 4);
    if (level === 0) {
      m.beam(at(-3.52, z, -.24), at(3.52, z, -.24), .13, steel, 4);
      for (const x of [-3.04, 3.04]) m.box(at(x, z), [.57, .58, .47], deep);
    }
  }
  for (let i = 0; i < 6; i++) {
    const x = i * 1.22 - 3.05;
    if (i === 3) {
      member('bearer3a', 'Insulation').beam(at(x, 1.86), at(x - .27, -.83, .45), .14, .92, 4);
      member('bearer3b', 'Insulation').beam(at(x, -3.81), at(x + .39, -1.53, -.42), .14, steel, 4);
    } else if (level < 2 || i !== 2) {
      member('bearer' + i).beam(at(x, -3.83), at(x, 1.85), .142, steel, 4);
    }
  }
  if (level < 2) for (let j = 0; j < 3; j++) {
    const z = .49 - j * 1.48;
    member('batten' + j).beam(at(-3.24, z, -.09), at(3.19, z, -.09), .093, zinc, 4);
  }
  for (const [j, x] of [-1.75, 1.35].entries()) {
    const m = member('hanger' + j);
    m.beam(at(x, 1.69), at(x + .32, 4, -.29), .21, rust, 4);
    if (!level) m.beam(at(x, 1.77), at(x + .26, 2.47), .28, deep, 4);
  }
  const patch = member('treadPatch', 'Heat');
  patch.section(2, [2.38, 0, 0], [
    [.19, .82, .119, .079, steel], [1.82, 1.14, .13, .08, deep],
    [2.72, .89, .14, .08, .84],
  ]);
  for (let i = 1; i < patch.positions.length; i += 3) {
    patch.positions[i] -= .42 * patch.positions[i + 1];
  }
  // Inverse transpose of the deck shear.
  const n = new Vector3();
  for (let i = 0; i < patch.normals.length; i += 3) {
    n.fromArray(patch.normals, i);
    n.z += .42 * n.y;
    n.normalize().toArray(patch.normals, i);
  }
  return parts;
}

// One bank of the liner's three drives. Dead ceramic throats and a visible
// pressure head on the reverse side. No running lights on a dead engine.
function engineBank() {
  const parts = {};
  for (const [name, z, r] of [['Drive-4.55', 6.54, 2.39], ['Drive0.0', 0, 3], ['Drive4.55', -6.54, 2.39]]) {
    const at = [0, .23, z];
    parts[name + ':0'] = new Metal().radial(0, at, [
      [-2.53, r * .5, soot], [-4.3, r * .87, 1], [-4.22, r, steel], [-3.81, r, deep],
      [-3.77, r * .86, steel], [-2.98, r * .78, 1], [-2.84, r * .91, deep],
      [-2.18, r * .88, steel], [-1.75, r * .72, soot],
    ], 16);
    parts[name + ':1'] = new Metal().radial(0, at, [
      [-2.68, r * .41, soot], [-3.78, r * .56, steel], [-4.36, r * .69, 1],
      [-4.43, r * .84, steel], [-4.17, r * .91, deep], [-3.94, r * .91, .35],
    ], 16);
    parts[name + ':2'] = new Metal().radial(0, at, [
      [-3.11, r * .21, soot], [-3.11, r * .4, steel], [-2.93, r * .49, deep],
    ], 12);
  }
  const drum = new Metal();
  drum.radial(0, [0, 0, 0], [
    [-1.09, 5.67, steel], [-.53, 6.42, .91], [-.19, 6.52, steel],
    [.12, 6.25, deep], [.12, 5.54, steel], [-.29, 5.47, .74],
  ], 24);
  parts['Drum:0'] = drum;
  parts['Drum:1'] = new Metal().radial(0, [0, 0, 0], [
    [-.36, 4.7, steel], [.17, 4.68, deep], [.26, 4.49, .87], [.26, 3.94, soot],
  ], 20);
  parts['Drum:2'] = new Metal().radial(0, [0, 0, 0], [
    [.12, 3.4, steel], [.47, 3.27, .9], [.71, 2.64, deep],
    [.71, 1.98, steel], [.42, 1.96, soot],
  ], 16);
  parts.SternBlock = new Metal().section(0, [0, 0, 0], [
    [-2.59, 2.71, 8.36, .91, steel], [-2.22, 3.38, 8.91, 1.64, deep],
    [-1.61, 3.41, 8.91, 1.65, 1], [-1.44, 3.64, 8.94, 1.57, deep],
    [-1.11, 4.2, 8.64, 1.69, steel], [-.43, 3.51, 8.52, 1.68],
  ]);
  for (const d of [-1, 1]) {
    const side = d < 0 ? 'a' : 'b';
    parts['SternBlock_xrib2' + side] = new Metal()
      .beam([-1.38, 3.21 * d, -6.92], [-1.38, 3.21 * d, 6.92], .27, steel, 4);
    const link = parts['Drum_xrib1' + side] = new Metal();
    for (const e of [-1, 1]) link.beam([-.61, d * 4.89, 3.26 * e], [-1.44, d * 2.91, 7.49 * e], .39, zinc, 4);
  }
  for (let i = 0; i < 9; ++i) {
    const a = i * Math.PI * 2 / 9;
    const at = (x, r) => [x, r * Math.cos(a), r * Math.sin(a)];
    parts['podCut_f_rib' + i] = new Metal().beam(at(-.1, 6.11), at(.42, 2.76), .26, steel, 4);
    if (i >= 7) continue;
    const elbow = at(.92, 5.95);
    const tip = at([2.34, 4.27, 2.76, 1.33, 3.17, 1.67, 3.83][i], 4.93 + (i % 3) * .6);
    parts['podCut_t_tear' + i] = new Metal().beam(at(-.22, 5.86), elbow, .48, deep, 4)
      .beam(elbow, tip, .3, steel, 4);
  }
  return parts;
}

// A lid peeled off while the hopper was full. The crushed ore stays
// lodged under the transverse bars, and the hinge end has opened like a fan.
function hopperDoor(level = 0, down = false) {
  const parts = {};
  const part = name => parts[down ? 'Insulation' : name] ??= new Metal();
  const tray = part('Hull:0'), cheek = part('Hull:1'), ribs = part('Hull:2');
  const marks = part('Hull:3'), belly = part('Hull:4');
  tray.section(1, [3.57, 0, 0], [
    [-4.46, 11.93, 7.56, 2.08, soot], [-3.05, 13.64, 8.69, 1.54, steel],
    [-1.87, 13.64, 8.69, 1.54, deep],
  ]);
  const heap = part('H0Heap:0');
  heap.section(1, [3.48, 0, 0], [
    [-2.39, 10.86, 8.52, 1.36, deep], [-.78, 10.11, 8.11, 1.64, .34],
    [.13, 8.92, 6.99, 2.22, .22],
  ]);
  if (!down) part('H0Heap:1').box([1.61, -.34, 0], [7.86, 1.41, 10], deep);
  for (let i = 0; i < (level === 2 ? 8 : 20); i++) {
    const row = i % 4, col = Math.floor(i / 4);
    const x = -2.46 + row * 3.97 + .61 * Math.sin(i * 8);
    const z = (level === 2 ? -4.4 + 8.6 * col : -7.11 + 3.61 * col) + .43 * Math.cos(i * 13);
    const r = 1.96 + Math.sin(i * 27) * .49;
    const h = 1.73 + Math.cos(i * 7) * .83;
    const ore = part('H0Ore' + i + ':0');
    const tint = [.84, .43, [.81, .51, .27], .66, .39][i % 5];
    // Two oblique cuts per lump. No repeated cube or full unexposed sphere.
    const ring = (scale, shift) => Array.from({ length: 5 }, (_, j) => {
      const a = i * 2.64 + j * Math.PI * .4;
      const size = r * scale * (1 + .25 * Math.cos(i + 2 * j));
      return [Math.cos(a) * size + shift, Math.sin(a) * size - shift * .4];
    });
    ore.sweep(1, [x, 0, z], [
      [-1.6, ring(.81, -.14), deep], [.34, ring(1, .12), tint],
      [h, ring(.57, .72 * Math.cos(i)), steel],
    ], deep);
    if (!down && (i < 4 || i === 7 || i >= 15)) {
      part('H0Ore' + i + ':1').beam([x - .76, -.35, z], [x + .58, h * .71, z + .4], .47, steel, 4);
    }
  }
  for (const d of [-1, 1]) {
    const suffix = d < 0 ? '' : '_M';
    const z = 12.55 * d;
    cheek.section(0, [0, 0, z], [
      [-5.37, 2.39, 1.48, .64, deep], [-4.49, 3.11, 2.19, .86, .71],
      [10.81, 3.11, 2.19, .86, steel], [12.26, 2.27, 1.61, .73],
    ]);
    belly.box([3.53, -3.33, z], [16.46, .8, 3.83], steel);
    marks.box([3.48, 3.12, z], [14.31, .16, .84], down ? yellow : 1);
    if (level === 2) continue;
    const strake = part('Strake' + suffix + ':0');
    strake.box([3.46, -1.46, 14.77 * d], [16.85, 2.04, 1.4], steel);
    part('Strake' + suffix + ':1').box([3.46, -1.37, 15.43 * d], [15.9, .82, .39], deep);
    part('PipeRun' + suffix + ':0').radial(0, [0, 2.75, 10.96 * d], [
      [-5.24, .62, steel], [-4.63, .84, zinc], [-4.21, .64, steel], [11.46, .64, deep],
      [11.66, .83, 1], [12.14, .83, steel],
    ], 8);
    part('PipeRun' + suffix + ':1').box([3.29, 2.33, 10.64 * d], [16.5, .67, .7], deep);
    const clamp = part('PipeClamp120' + suffix);
    for (const x of [-3.84, 3.36, 10.26]) {
      clamp.box([x, 2.85, 11.18 * d], [.73, 1.84, 2.25], deep);
      if (!level) {
        clamp.box([x, 3.81, 11.17 * d], [.78, .27, 2.33], steel);
        ribs.box([x, -.68, 14.93 * d], [1.22, 4.95, 1.36], .8);
      }
    }
  }
  for (const x of [-3.84, 3.36, 10.26]) {
    ribs.beam([x, 2.99, -11.13], [x, 2.99, 11.13], .44, steel, 4);
    if (!level) {
      ribs.beam([x, -4.32, -11.83], [x, -4.32, 11.83], .73, steel, 4);
      for (const z of [-7, 0, 7]) belly.box([x, -4.81, z], [1.83, .69, 1.94], deep);
    }
  }
  // The torn edge is still fixed to the tray. Bend each root around the
  // hinge before fanning into free space, leaving gaps between the fingers.
  const tips = [
    [-7.75, -6.99, 13.44], [-8.63, 10.48, 11.7], [-12.36, 14.29, -4.96],
    [-9.71, -2.94, -15.67], [-6.86, -14.52, -3.54],
  ];
  for (let i = 0; i < 6; i++) {
    const z = -11.73 + 4.64 * i;
    const m = part('lidA_f_rib' + i);
    m.beam([-.88, -2.99, z], [-6.22, -3.11, z], .68, steel, 4);
    if (i === 5) continue;
    const [x, y, end] = tips[i];
    const root = [-4.39, -2.88, end * .73];
    const knee = [-6.46, y * .54, end * .92];
    const tear = part('lidA_t_tear' + i);
    tear.beam(root, knee, 1.31, deep, 4).beam(knee, tips[i], .94, i % 2 ? rust : steel, 4);
    if (!level) {
      m.beam(root, [x + .96, y * .82, end + .72], .51, zinc, 4);
      tear.beam(knee, [x - .5, y * .75, end - 1.82], .47, .85, 4);
    }
  }
  return parts;
}

const builders = new Map([
  ['deb_ore_freighter_hopper_lid', hopperDoor],
  ['frag_grating_sheet', grate], ['deb_liner_drive_pod', engineBank],
  ['aft_armor_slab', armourSlab], ['aft_dock_collar', dockSleeve],
  ['deb_corvette_armor_belt', armourBelt], ['deb_ore_freighter_ring_span', ringSpan],
  ['frag_cable_bundle', umbilical], ['frag_rib_cluster', ribs], ['frag_pipe_tangle', manifold],
  ['frag_strut_shard', strut], ['frag_plate_curl', laminate],
]);

const reduced = new Map([
  ['deb_ore_freighter_hopper_lid', hopperDoor],
  ['frag_grating_sheet', grate],
  ['aft_armor_slab', armourSlab],
]);

export function finishSalvage(doc, id, sourceClass) {
  const down = sourceClass === 'authored_down';
  const build = (down ? reduced : builders).get(id);
  if (!build) return doc;
  const scene = doc.getRoot().listScenes()[0];
  const { min, max } = getBounds(scene);
  for (let level = 0; level < (down ? 3 : 1); level++) {
    const prefix = down ? 'LOD' + level + '_' + id + '_Material_' : '';
    fit(doc, prefix, build(level, down), min, max);
  }
  return doc;
}

function fit(doc, prefix, parts, min, max) {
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
    const [node, index] = name.split(':');
    part.writeTo(doc, prefix + node, index == null ? undefined : Number(index));
  }
}
