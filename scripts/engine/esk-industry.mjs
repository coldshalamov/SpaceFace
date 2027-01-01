// Industrial members of the Everyday Space Kit. The source documents use
// metres and +Y up. Each press writes to the existing primitive on its pivot.
import { Matrix4, Vector3 } from 'three';
import { Metal, tint } from './esk-metal.mjs';

const iron = [.14, .17, .2], soot = .058, bronze = [.9, .48, .16], steel = [.49, .55, .59];
const sides = [-1, 1];

// Work in the plane of a tilted plate, conveyor or reflector. Transform points
// before cutting UVs so wear is still projected in the kit's world coordinates.
class Jig extends Metal {
  constructor(frame) { super(); this.frame = frame; }
  face(points, tone) {
    return super.face(points.map(p => new Vector3(...p).applyMatrix4(this.frame).toArray()), tone);
  }
}

function stock(m, center, w, h, d, cut, tone = .64) {
  return m.section(1, center, [
    [-h / 2, d * .46, w * .46, cut, .37], [-h * .31, d / 2, w / 2, cut, tone],
    [h * .34, d / 2, w / 2, cut, .91], [h / 2, d * .45, w * .45, cut, tone],
  ], iron);
}

function salvage(part) {
  const skid = stock(part('skid'), [0, .25, 0], 5.6, .5, 3.6, .37, .43);
  for (const s of sides) {
    skid.box([0, .51, s * 1.41], [4.94, .08, .26], iron);
    for (const x of [-2.16, .9, 2.19]) skid.radial(1, [x, .55, 1.41 * s], [[0, .117], [.073, .111]], 6, steel);
  }
  skid.box([.4, 7.2, 0], [.29, .095, .29], iron)
    .box([.4, 7.32, 0], [.34, .087, .34], steel);
  // Traverse winch, dark winding grooves and cheek drums on either side.
  const drum = part('winch');
  const rings = [[-1.4, .56, steel], [-1.29, .56, iron], [-1.27, 1.07, .8],
    [-1.12, 1.07, iron], [-1.07, .78, .27]];
  for (let i = -5; i <= 5; i++) rings.push([i * .184 - .08, .78, steel], [i * .184, .84, .32]);
  drum.radial(2, [-1.4, 1.75, 0], [...rings, [1.07, .78, iron], [1.12, 1.07, .8],
    [1.27, 1.07, iron], [1.29, .56, steel], [1.4, .56, .22]], 12);
  for (const s of sides) {
    const label = s < 0 ? 'p' : 's';
    const jaw = part('jaw_' + label);
    // Each tong curves back to its pin and tapers above the working edge.
    jaw.sweep(1, [0, 0, 0], [
      [2.43, .93 * s, .76, .18, .71], [2.88, 1.07 * s, .81, .25, .84],
      [3.55, .97 * s, .75, .22, .64], [4.68, .54 * s, .6, .19, .42],
    ].map(([y, z, x, u, v], i) => [y,
      [[z - u, x - v], [z + u, x - v], [z + u, x + v], [z - u, x + v]], i === 1 ? .68 : 1]));
    const t = part('tooth_' + label);
    for (const x of [.27, .76, 1.25]) {
      t.section(1, [x, 0, .76 * s], [[2.17, .34, .12, .044, .72], [2.33, .44, .2, .065, iron],
        [2.61, .34, .2, .062, .53], [2.71, .29, .15, .048]], steel);
    }
    t.beam([.18, 2.91, s * 1.22], [.42, 4.51, s * .79], .083, bronze);
    t.beam([1.42, 2.91, s * 1.22], [.91, 4.51, s * .79], .083, bronze);
    const leg = part('aframe_' + label);
    leg.beam([2.2, .51, s * 1.5], [.4, 7, s * .2], .145, .75, 6)
      .beam([2.2, .56, s * 1.5], [1.73, 2.26, s * 1.16], .21, iron, 6);
    stock(leg, [2.2, .65, s * 1.5], .58, .31, .56, .1);
  }
  part('hinge').radial(2, [.6, 4.7, 0], [[-.88, .2, bronze], [-.78, .34, iron], [-.57, .34, steel],
    [-.55, .25, .29], [.55, .25, steel], [.57, .34, iron], [.78, .34, bronze], [.88, .2]], 10);
}

function sorter(part) {
  const deck = part('screen', new Matrix4().makeRotationZ(-.34).setPosition(.6, 3.4, 0));
  // The grading bed drains through open slats. Support rails below it carry
  // each hopper, with a split lip around the mouth and a narrow outlet below.
  for (const s of sides) deck.box([0, -.14, 1.78 * s], [8, .24, .32], iron);
  for (let i = 0; i < 16; i++) {
    const x = i * .5 - 3.75;
    deck.section(2, [x, .11, 0], [[-2, .212, .13, .047], [2, .212, .13, .047]], i % 4 ? .34 : .72);
    for (const z of [-1.35, -.45, .45, 1.35]) deck.box([x, .247, z], [.235, .022, .69], soot);
  }
  for (let i = 0; i < 3; i++) {
    const x = i * 3 - 3;
    const hopper = part('hopper' + i);
    hopper.section(1, [x, 0, 0], [[-1, .425, .425, .22, .24], [-.76, .54, .54, .21, .72],
      [1.13, 1.63, 1.46, .44, .31], [1.25, 1.74, 1.49, .46, .75], [1.59, 1.74, 1.49, .46, 1],
      [1.59, 1.52, 1.3, .42, .24], [-.64, .425, .42, .19, soot]], .29);
    if (!i) hopper.box([-4.58, 1.4, 0], [.34974, .27, .88], .25);
    for (const sign of sides) {
      hopper.beam([x, -.72, sign * .53], [x, 1.18, sign * 1.64], .08, .38, 4);
      hopper.beam([x, 1.41, sign * 1.69], [x, 3.31 - (x - .6) * .353, sign * 1.77], .087, iron, 5);
      hopper.box([x, 1.45, sign * 1.89], [.53, .31, .65], .25);
    }
    const pile = part('feed_' + i, new Matrix4().makeRotationZ(-.34).setPosition(.6, 3.4, 0));
    const r = [.61, .42, .32][i];
    pile.section(1, [[1.38, 2.18, .77][i], .21, [0, -.43, .51][i]], [
      [0, r * .73, r, r * .22, .3], [r * .33, r * .92, r * 1.1, r * .38, .77],
      [r * .85, r * .58, r * .7, r * .25, .52], [r, r * .24, r * .37, r * .11],
    ]);
  }
}

function rack(part) {
  const frame = part('foot0');
  for (const s of sides) {
    frame.box([s * 2.32, .18, 0], [.46, .21, 3.47], iron);
    stock(frame, [0, .15, s * 1.7], 8.2, .5, .6, .12);
    stock(frame, [s * 3.4, .42, 0], .8, .56, 3.97, .16, iron);
    for (const x of [-2.46, -1.16, 0, 1.16, 2.46]) {
      frame.box([x, .43, s * 1.64], [.33, .29, .42], bronze);
    }
  }
  // Removable hull blanks lean against the original A-frame in five slots.
  // Shallow pressed swages, masked lifting points and a small tally stripe
  // break up the two exposed faces without changing the loading clearance.
  for (let i = 0; i < 5; i++) {
    const sign = i < 3 ? -1 : 1;
    const plate = part('plate' + i, new Matrix4().makeRotationX([.1, .2, .3, -.16, -.3][i])
      .setPosition(0, 1.75, [-.3, -.75, -1.2, .55, 1.1][i]));
    plate.section(2, [0, 0, 0], [[-.07, 2.8, 1.65, .27], [.07, 2.8, 1.65, .27]], .55);
    if (i !== 2 && i !== 4) continue;
    for (const x of [-1.78, 0, 1.78]) {
      const rows = [[.065, .78, 1.28, .18, .35], [.144, .71, 1.2, .16, .92],
        [.144, .61, 1.09, .15, .26], [.095, .56, 1.03, .13, .48]];
      if (sign < 0) rows.reverse();
      plate.section(2, [x, -.09, 0], rows.map(([z, ...row]) => [z * sign, ...row]), .4);
      for (let j = 0; j < 3; j++) plate.box([x, -.75 + j * .24, .103 * sign], [.84, .095, .033], .23);
    }
    for (const s of sides) {
      plate.box([s * 1.8, 1.39, .078 * sign], [.84, .24, .03], iron);
      plate.box([s * 1.8, 1.39, .1 * sign], [.58, .09, .022], soot);
      plate.box([s * .89, 0, .125 * sign], [.104, 3.22, .118], iron);
      plate.box([s * .89, .64, .2 * sign], [.246, .3, .13], steel);
    }
    plate.box([0, .48, .103 * sign], [.81, .51, .031], iron);
    for (let j = 0; j <= i; j++) plate.box([-.27 + .131 * j, .48, .126 * sign], [.066, .32, .024], 1);
  }
}

function drone(part) {
  const body = part('body');
  body.section(0, [0, 0, 0], [[-.5, .15, .25, .071, steel], [-.38, .28, .34, .09, .63],
    [-.26, .3, .35, .11, .29], [-.22, .274, .33, .087, .5], [.18, .274, .33, .087, .86],
    [.22, .298, .35, .09, .72], [.38, .287, .34, .08, .46], [.5, .21, .255, .063, .2]]);
  for (const s of sides) {
    body.box([-.032, .013, s * .33], [.35, .25, .034], iron);
    for (let i = 0; i < 4; i++) body.box([-.152 + i * .081, .012, s * .352], [.035, .197, .032], .71);
    body.box([.28, .285, s * .18], [.079, .031, .119], bronze);
    const link = part('arm' + (s > 0 ? 1 : 0) + '_a');
    link.beam([.38, 0, .28 * s], [.88, .1, s * .48], .054, steel, 6)
      .beam([.4, .076, .28 * s], [.88, .176, s * .5], .021, bronze)
      .radial(1, [.391, 0, s * .288], [[-.096, .1, iron], [.102, .1, .85], [.115, .071, .25]], 8)
      .radial(1, [.88, .1, s * .48008], [[-.078, .061, iron], [.072, .061, .76], [.088, .033, bronze]], 8);
  }
  const pods = part('thrusters');
  for (const x of [-.34, .28]) for (const z of [-.39, .39]) {
    pods.beam([x, -.15, z * .53], [x, -.254, z], .072, iron);
    pods.radial(1, [x, 0, z], [[-.36, .066, soot], [-.4, .079, steel], [-.4, .126, .4],
      [-.355, .125, iron], [-.315, .1, bronze], [-.28, .119, .45], [-.217, .112, iron], [-.177, .067]], 8);
  }
  part('lens_guard').section(0, [0, .1, 0], [[.462, .138, .222, .04, iron], [.539, .138, .222, .04, .7],
    [.574, .11, .19, .04, .17], [.574, .082, .157, .035, soot], [.52, .081, .156, .033]]);
  const eyes = part('eye');
  for (const s of sides) eyes.radial(0, [0, .1, s * .075], [[.51, .068, .25], [.579, .068, 1],
    [.59, .049, [.39, .86, 1]]], 10);
  const claw = part('gripper');
  for (const s of sides) claw.beam([1.29, .05, .34], [1.34, .05, .34 + s * .055], .025, .32, 4)
    .beam([1.34, .05, .34 + s * .055], [1.43, .05, .34 + s * .036], .015, steel, 4);
  part('torch').radial(0, [0, .05, -.34], [[1.29, .042], [1.37, .039], [1.445, .013]], 8);
  const loop = part('hook');
  for (const x of [-.072, .072]) loop.box([x, .34, 0], [.033, .16, .05], iron);
  loop.box([0, .408, 0], [.18, .044, .06], bronze);
}

function crusher(part) {
  const body = stock(part('body'), [0, 0, 0], 6.72, 4, 5, .57, .58);
  for (const s of sides) {
    body.box([s * 3.36, 0, 0], [.14, 2.2, 3.41], iron);
    for (let i = 0; i < 6; i++) body.box([s * 3.446, -.87 + i * .344, 0], [.108, .154, 3.26], .59);
    const m = part(s < 0 ? 'cheek_p' : 'cheek_s');
    m.section(2, [0, .2, s * 2.6], [[-.2, 2.58, 1.6, .41], [.2, 2.58, 1.6, .41]], .22);
    for (const x of [-1.33, 1.33]) {
      m.radial(2, [x, .3, 2.79 * s], [[-.145, 1.044, .6], [.145, 1.044, .21]], 12, .21);
      m.radial(2, [x, .3, 2.79 * s], [[-.16, .52, .8], [.16, .52, .8]], 8);
      for (const y of [-.94, 1.49]) m.box([x, y, s * 2.812], [1.54, .12, .097], steel);
    }
  }
  stock(part('belt_guard'), [.6, -.4, 3.2], 2.8, 1.6, .7, .22, .48);
  part('motor').radial(0, [0, -.6, 3.2], [[.9, .59, .25], [1.36, .59, bronze], [1.43, .97, iron],
    [1.62, .97, .64], [1.62, .84, .22], [2.99, .84, iron], [3.02, 1, .59], [3.24, 1, .87],
    [3.5, .77, .19], [3.5, .56, .54], [3.412, .53, soot]], 12);
  const casing = part('hopper_shell');
  casing.box([0, 3.22, -.63], [2.76, .138, .26], iron);
  // Hollow continuous wall. Keep the throat asset exposed inside.
  const square = (y, r) => [[-r, y, -r], [-r, y, r], [r, y, r], [r, y, -r]];
  const a = square(2.1, .847), b = square(5.4, 2.722);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    casing.face([a[i], a[j], b[j], b[i]], .38);
    casing.beam(a[i], b[i], .116, iron, 5);
    for (const t of [.33, .67]) {
      const at = p => p[i].map((v, axis) => v + (p[j][axis] - v) * t);
      casing.beam(at(a), at(b), .081, .84, 5);
    }
  }
  const belt = square(4.86, 2.426);
  for (let i = 0; i < 4; i++) casing.beam(belt[i], belt[(i + 1) % 4], .09, iron, 4);
}

function drill(part) {
  const cab = stock(part('house'), [0, 2.2, 0], 4.2, 3, 4.2, .66, .56);
  // A thrust bearing under the cabin and four diagonal saddles. The
  // truss heads end well inside the square rails on the idle platform.
  cab.radial(1, [0, 0, 0], [[.41, .83, iron], [.54, .99, steel], [.78, .99]], 12);
  for (const s of sides) {
    cab.box([s * 2.066, 2.25, 0], [.193, 1.32, 2.67], iron);
    for (const y of [1.79, 2.1, 2.41, 2.72]) cab.box([s * 2.16, y, 0], [.15, .14, 2.42], .83);
    cab.box([0, 2.32, s * 2.068], [2.54, 1.63, .19], .28);
    cab.box([0, 2.6, s * 2.162], [2.25, .66, .065], soot);
    for (const x of [-.68, 0, .68]) cab.box([x, 2.64, s * 2.14], [.08, .93, .26], .92);
    cab.beam([s * 1.72, .89, 0], [s * 4.42, .39, 0], .29, iron, 6);
    cab.beam([0, .89, s * 1.72], [0, .39, s * 4.42], .29, iron, 6);
  }
  for (let i = 0; i < 4; i++) {
    const s = i % 2 ? 1 : -1, x = i < 2 ? 6.3 : -6.3;
    const d = Math.sign(x);
    cab.beam([d * 1.54, .98, s * 1.54], [d * 4.56, .28, s * 4.56], .41, iron, 4)
      .beam([d * 2.58, -.13, s * 3.24], [d * 2.58, .39, s * 4.37], .245, steel, 4)
      .beam([d * 3.24, -.13, s * 2.58], [d * 4.37, .39, s * 2.58], .245, steel, 4);
    stock(cab, [d * 2.64, .14, s * 2.64], 1.19, .96, 1.19, .2, .83);
    const pad = stock(part('foot' + i), [x, -5.9, 6.3 * s], 2, .6, 2, .32, .39);
    pad.radial(1, [x, -5.6, 6.3 * s], [[-.06, .79, .87], [.12, .71, iron], [.4, .48]], 8);
    const m = part('ring' + i, new Matrix4().makeRotationY(i < 2 ? 0 : Math.PI / 2).setPosition(
      i < 2 ? 0 : -s * 4.6, .35, i < 2 ? s * 4.6 : 0));
    stock(m, [0, 0, 0], 9.2, .7, 1.4, .26, .48);
    for (const dx of [-3.9, -2.6, -1.3, 0, 1.3, 2.6, 3.9]) {
      m.box([dx, .35, 0], [1.09, .051, .81], iron);
      for (const z of [-.68, .68]) m.box([dx, 0, z], [.28, .49, .116], .91);
    }
  }
  part('hatch_dogged').radial(1, [0, 3.7, 0], [[-.06, .81, iron], [.13, 1, .91],
    [.245, .95, .35], [.245, .73, iron], [.19, .64, .52]], 10);
  part('bit_stowed').radial(0, [0, 1.3, 4.6], [[.6, 1.15, .78], [.79, 1.15, steel],
    [.83, .92, .84], [1.21, .92, iron], [1.28, .67], [1.72, .67, .37], [1.8, .48], [2.4, .12]], 12);
}

function power(part, patched) {
  const cab = stock(part(patched ? 'cabinet' : 'skid_static_00'), [1.9, 1.35, 0], 1.4, 1.9, 2.4, .2, .65);
  cab.box([2.59, 1.32, 0], [.09, 1.59, 1.99], iron);
  for (const z of [-.52, .52]) {
    cab.box([2.64, 1.32, z], [.075, 1.39, .87], .6);
    for (let j = 0; j < 4; j++) cab.box([2.683, .9 + j * .119, z], [.032, .069, .62], soot);
  }
  cab.radial(0, [0, .35, 1.5], [[4.39, .159, iron], [4.63, .179, bronze], [4.78, .16]], 8);
  if (!patched) cab.box([-.6, 4.63, 0], [2.21, .094, .22], iron);
  cab.box([1.86, 2.307, 0], [.68, .065, 1.37], iron);
  for (let i = -2; i <= 2; i++) cab.box([1.86, 2.349, i * .24], [.52, .054, .133], .76);
  // Bands around the existing tank. Keep both original end domes, pipe
  // couplings and field patches, including the crooked replacement radiator.
  const tank = part(patched ? 'core_shell' : 'skid_static_02');
  const shell = [[-2, 1.129, .52], [-1.84, 1.15, iron]];
  for (const x of [-1.63, -.6, .43]) {
    shell.push([x - .105, 1.14, steel], [x - .072, 1.196, .28], [x + .072, 1.196, steel],
      [x + .105, 1.14, .65]);
    tank.box([x, 1.72, 1.17], [.23, .39, .12], iron);
    tank.box([x, 1.75, 1.236], [.11, .18, .036], bronze);
  }
  shell.push([.65, 1.143, .3], [.8, 1.128, steel]);
  if (!patched) {
    shell.unshift([-3.09874368, .17, iron], [-3.05, .42, .65], [-2.85, .75, .39],
      [-2.51, 1, .71], [-2.25, 1.1, steel]);
    shell.push([1.03, 1.09, .54], [1.32, 1.01, iron], [1.75, .59, .3], [1.89866, .17]);
  }
  tank.radial(0, [0, 1.7, 0], shell, 16);
  if (patched) {
    const fins = part('fin_wrong', new Matrix4().makeRotationY(.14).setPosition(-.7, 4.1, 0));
    for (let i = 0; i < 7; i++) fins.box([-.685 + i * .23, 0, 0], [.121, 2.6, .12], .62);
    const rim = part('fin_frame', new Matrix4().makeRotationY(.14).setPosition(-.75, 0, 0));
    for (const y of [2.9, 4.12, 5.4]) rim.box([0, y, 0], [1.7, .2, .2], y === 4.12 ? iron : steel);
    for (const x of [-.815, .815]) rim.box([x, 4.11, 0], [.097, 2.49, .14], .38);
    const plug = stock(part('plug_taped'), [4.9, .35, 1.5], .5, .5, .5, .09, .27);
    plug.box([4.9, .351, 1.5], [.115, .506, .5], .63);
    stock(part('skid'), [0, .2, 0], 5, .4, 3, .19);
  }
}

function transfer(part) {
  const spine = part('spine').section(2, [0, 0, 0], [[-6, 1.1, .7, .31], [6, 1.1, .7, .31]], .39);
  for (let j = 0; j < 9; j++) {
    const z = -5.3 + j * 1.31;
    spine.box([0, .7, z], [1.48, .083, 1.17], iron);
    for (const x of [-.53, .53]) spine.box([x, .74, z], [.13, .12, .98], .8);
  }
  for (const s of sides) {
    spine.box([2.96, .14, s * 3.94], [4.15, .37, .8], .38);
    spine.beam([.91, .033, s * 2.31], [3.55, .17, s * 3.93], .145, iron, 5);
    spine.beam([.91, .13, s * 5.59], [3.55, .19, s * 3.93], .145, steel, 5);
  }
  spine.box([6.82, 1.8, -2.57], [1.22, .71, .16], iron);
  for (const [y, z] of [[3.62, -3.9], [2.87, 3.9]]) {
    spine.box([5, y, z - .32], [.16, .12, .55], iron)
      .box([5, y - .09, z], [.46, .087, .46], steel)
      .box([5, y - .27, z], [.14, .42, .14], iron);
  }
  const body = part('held_pod_body', 'local');
  body.section(0, [0, 0, 0], [[-3, 1.48, 1.48, .33, .65], [-2.69, 1.48, 1.48, .33, .28],
    [-2.56, 1.34, 1.36, .33, .53], [2.56, 1.34, 1.36, .33, .28],
    [2.69, 1.48, 1.48, .33], [3, 1.48, 1.48, .33]]);
  for (let i = -3; i <= 3; i++) {
    const x = i * .73;
    body.section(0, [x, 0, 0], [[-.11, 1.46, 1.48, .32], [.11, 1.46, 1.48, .32]], i % 2 ? .81 : .34);
  }
  for (const s of sides) {
    const end = part(s < 0 ? 'held_pod_enda' : 'held_pod_endf', 'local');
    end.section(0, [s * 2.9, 0, 0], [[-.118, 1.6, 1.6, .25], [.118, 1.6, 1.6, .25]], .26);
    for (const z of [-.67, .67]) {
      end.box([s * 3.03, 0, z], [.032, 2.63, 1.218], steel);
      end.box([s * 3.058, 0, z], [.051, 2.48, .129], iron);
      end.box([s * 3.093, -.32, z], [.036, .192, .47], bronze);
    }
  }
  const bridge = part('berthB_tie');
  bridge.box([4.9, 2.4, 3.9], [3, .35, .36], .56);
  for (const x of [3.6, 6.2]) {
    bridge.box([x, 2.4, 3.9], [.43, .45, .6], iron);
    bridge.box([x, .26, 3.9], [.42, .27, 3.42], .37);
  }
}

function comms(part) {
  stock(part('cab_body'), [2.8, 1.1, 2.6], 2.6, 2, 2, .29, .54)
    .box([2.72, 2.112, 2.57], [1.49, .13, 1.04], iron)
    .box([2.74, 1.05, 3.54], [1.65, 1.04, .12], .18);
  const base = stock(part('pedestal'), [0, .8, 0], 3.4, 1.6, 3.4, .56, .39);
  base.beam([1.26, .55, 1.04], [2.4, .55, 2.1], .37, iron, 4)
    .beam([-.78, 7.47, 0], [-1.22, 6.94, 0], .076, steel)
    .radial(1, [0, 0, 0], [[4.12, .2, iron], [4.28, .15]], 8);
  base.radial(1, [0, 0, 0], [[1.4, 1.49, iron], [1.65, 1.4, steel], [1.71, 1.09, iron], [1.89, 1.09]], 12);
  for (const s of sides) base.beam([s * 1.21, 1.36, 0], [s * .53, 2.94, 0], .19, iron, 6);
  part('yoke').radial(1, [0, 0, 0], [[1.6, .79, .33], [2.21, .79, iron], [2.31, .59, .62],
    [3.68, .59, iron], [3.74, .82, .71], [4.2, .82]], 12);
  // Surface of revolution, open to the receiver. The old reflector was
  // convex on the feed side. Radial spars tie the focus into its rim.
  for (const name of ['main', 'sub_a', 'sub_b']) {
    const m = part(name + '_dish', 'local');
    const r = name === 'main' ? 3 : 1, steps = 20;
    const point = (i, radius, height) => {
      const a = i * 2 * Math.PI / steps;
      return [r * radius * Math.cos(a), r * height, -r * radius * Math.sin(a)];
    };
    // Join both skins inside the hub. The mouth stays concave and open to the feed.
    const section = [[.08, -.405], [.47, -.371], [.79, -.277], [1, -.16],
      [.979, -.144], [.774, -.25], [.47, -.337], [.08, -.37], [.08, -.405]];
    for (let i = 0; i < steps; i++) {
      for (let j = 0; j < section.length - 1; j++) {
        const a = section[j], b = section[j + 1];
        const tone = j === 3 ? iron : j < 3 ? (i % 2 ? .39 : .27) : (i % 2 ? .74 : .91);
        m.face([point(i, ...a), point(i + 1, ...a), point(i + 1, ...b), point(i, ...b)], tone);
      }
      if (i % (steps / 4) === 0) m.beam(point(i, .78, -.26), [0, .868 * r, 0], .016 * r, iron, 4);
    }
    m.radial(1, [0, 0, 0], [[-.42 * r, .12 * r, iron], [-.32 * r, .12 * r, steel],
      [-.29 * r, .055 * r, .28], [.04 * r, .055 * r, iron]], 8);
  }
}

const finishes = new Map([
  ['salvage_clamp', salvage], ['ore_sorter', sorter], ['parts_rack', rack],
  ['welding_drone', drone], ['crusher_module', crusher], ['drill_platform_cold', drill],
  ['power_skid', part => power(part, false)], ['power_skid_patched', part => power(part, true)],
  ['illicit_transfer_frame', transfer], ['comms_array', comms],
]);

export function finishIndustry(doc, id) {
  const finish = finishes.get(id);
  if (!finish) return false;
  const nodes = new Map(doc.getRoot().listNodes().filter(n => n.getMesh()).map(n => [n.getName(), n]));
  const built = new Map(), materials = new Set();
  finish((name, frame) => {
    const node = nodes.get(name);
    if (!node || built.has(name)) throw new Error('Unexpected industry node ' + id + '/' + name);
    if (frame === 'local') frame = new Matrix4().fromArray(node.getWorldMatrix());
    const metal = frame ? new Jig(frame) : new Metal();
    built.set(name, metal);
    materials.add(node.getMesh().listPrimitives()[0].getMaterial());
    return metal;
  });
  for (const [name, node] of nodes) {
    if (built.has(name)) built.get(name).replace(doc, name);
    else if (materials.has(node.getMesh().listPrimitives()[0].getMaterial())) tint(doc, name);
  }
  // Small fittings can land entirely inside one repetition of the wear
  // tile. Move these islands one whole tile to keep the same floating UV
  // layout as their neighbours through Meshopt and the material merge.
  const small = id === 'salvage_clamp' ? ['apex_cap', 'brace', 'hood_shade', 'winch_stand_a', 'winch_stand_b']
    : id === 'power_skid_patched' ? ['hood_shade', 'core_domea', 'core_domef'] : [];
  for (const name of small) {
    const primitive = nodes.get(name).getMesh().listPrimitives()[0];
    const uv = primitive.getAttribute('TEXCOORD_0');
    const values = uv.getArray().slice();
    for (let j = 0; j < values.length; j += 2) values[j] += 1;
    primitive.setAttribute('TEXCOORD_0', uv.clone().setArray(values));
  }
  return true;
}
