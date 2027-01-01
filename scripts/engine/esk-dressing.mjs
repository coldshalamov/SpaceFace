// Everyday Space Kit docking hardware, in the source scene's +Y-up metres.
// Each assembly stays on its original node, using the original material and pivot.
import { Metal, tint } from './esk-metal.mjs';

const dark = .085, carbon = .18, steel = .45, edge = .83;
const brass = [1, .59, .15];
const oxide = [.88, .2, .075], enamel = [.14, .55, .54];
const sides = [-1, 1];

// The freight and inspection gratings sit over the same channel frame. The
// open waist and repeated load blocks keep the deck legible from below.
function deckFrame(doc, half) {
  const m = new Metal().section(1, [0, 0, 0], [
    [-.85, 4.72, half - .37, .65, steel], [-.75, 5, half - .1, .53, carbon],
    [-.45, 5, half - .1, .53, edge], [-.34, 5.2, half + .2, .42, steel],
    [-.22, 5.2, half + .2, .42],
  ]);
  for (const side of sides) {
    for (let x = -half + 1; x < half; x += 2) {
      m.box([x, -.54, 5.02 * side], [1.56, .3, .26], steel)
        .box([x, -.56, 5.16 * side], [.62, .13, .035], dark);
    }
    for (const z of [-3.4, 0, 3.4]) {
      m.box([half * side, -.55, z], [.38, .35, 1.25], steel);
    }
    m.box([0, .255, side * 4.83], [half * 2 - .2, .09, .32], carbon);
  }
  m.replace(doc, 'deck_frame');
}

// Model the moving vice jaws in their own tilted frames, then return to world
// coordinates for the writer. The two pressure faces keep their original angle.
function jawFrame(m, side, x, y) {
  const c = Math.cos(.4), s = Math.sin(.4);
  for (const a of [m.positions, m.normals]) {
    const point = a === m.positions;
    for (let i = 0; i < a.length; i += 3) {
      const u = a[i], v = a[i + 1];
      a[i] = side * (u * c - v * s + (point ? x : 0));
      a[i + 1] = u * s + v * c + (point ? y : 0);
      a[i + 2] *= side;
    }
  }
  return m;
}

function inspection(doc) {
  deckFrame(doc, 10);
  for (const [i, side] of [1, -1].entries()) {
    const jaw = new Metal().section(2, [0, 0, 0], [
      [-2.5, .46, 1.33, .21, steel], [-2.32, .56, 1.49, .23], [2.32, .56, 1.49, .23, steel],
      [2.5, .46, 1.33, .21],
    ]);
    for (const z of [-1.8, 0, 1.8]) {
      jaw.section(2, [.47, -.22, z], [[-.17, .11, 1.26, .05], [.17, .11, 1.26, .05]], carbon)
        .beam([.56, .64, z], [1.62, -1.62, z], .16, steel, 6)
        .radial(2, [.62, .64, z], [[-.23, .23], [.23, .23, dark]], 8);
    }
    for (const z of [-.89, .89]) {
      jaw.box([.56, .02, z], [.045, 1.68, 1.23], dark);
      for (let j = 0; j < 4; j++) jaw.box([.62, -.58 + j * .39, z], [.12, .17, 1.1], steel);
    }
    // The matching cut-outs show a loader where the jaws will meet.
    // The replacement shoe is keyed to the brass band on its housing.
    jaw.box([0, 1.49, 0], [.61, .08, 4.54], carbon)
      .box([0, 1.54, 0], [.58, .033, 1.63], side > 0 ? brass : edge);
    for (const z of [-1.57, 1.57]) {
      jaw.box([0, 1.54, z], [.58, .033, .95], oxide);
    }
    jawFrame(jaw, side, 2.4, 2.2).replace(doc, 'jaw' + i);
    const liner = new Metal().box([.05, 0, 0], [.29, 1.93, 4.2], carbon);
    // Only the starboard clamp has had its burnt centre pad replaced.
    for (let j = 0; j < 5; j++) {
      const newPad = side > 0 && j === 2;
      liner.box([-.135, 0, -1.66 + j * .83], [.13, 1.81, .75], newPad ? brass : steel);
    }
    jawFrame(liner, side, 1.55, 2.55).replace(doc, 'jawpad' + i);
    const shoe = new Metal().section(1, [3.39 * side, 0, 0], [
      [.23, 2.64, 1.6, .3, carbon], [.5, 2.64, 1.6, .3, steel],
      [.74, 2.5, 1.43, .27, edge], [.9, 2.5, 1.43, .27],
    ]);
    for (const z of [-1.8, 0, 1.8]) shoe.box([4.34 * side, 1.04, z], [.7, .42, .52], carbon);
    shoe.replace(doc, 'jawbase' + i);
  }
  const cab = new Metal().section(1, [-8, 0, 3.2], [
    [.24, 1.46, 1.8, .27, carbon], [.56, 1.46, 1.8, .27, steel],
    [.7, 1.34, 1.68, .24], [1.49, 1.34, 1.68, .24, dark],
    [1.69, 1.28, 1.6, .29, carbon], [2.74, 1.28, 1.6, .29],
    [2.84, 1.46, 1.83, .25, steel], [3.06, 1.46, 1.83, .25],
    [3.2, 1.3, 1.62, .23],
  ]);
  for (const side of sides) {
    cab.box([-8, 2.21, 3.2 + side * 1.28], [2.49, .83, .05], dark);
    for (const x of [-8.98, -8.04, -7]) cab.box([x, 2.2, 3.2 + side * 1.32], [.1, 1.17, .15]);
  }
  cab.box([-6.35, 2.2, 3.2], [.18, 1.16, 2.12], dark)
    .radial(1, [-8, 0, 3.2], [[3.15, .38], [3.4, .26]], 8, carbon)
    .replace(doc, 'cab_body');
  for (const [i, x, z] of [[0, 9, -4.2], [1, 9, 4.2], [2, -9, -4.2]]) {
    new Metal().radial(1, [x, 0, z], [[.23, .33, carbon], [.76, .29, brass],
      [.87, .16, steel], [4.12, .1, dark], [4.43, .17]], 8).replace(doc, 'lpost' + i);
  }
}

function passenger(doc) {
  const deck = new Metal().section(1, [0, 0, 0], [
    [1.68, 1.75, 7.83, .25, carbon], [1.83, 1.98, 7.99, .28, dark],
    [2.03, 1.98, 7.99, .28, steel], [2.12, 2, 8, .23, .7], [2.23, 2, 8, .23, carbon],
  ]);
  for (let x = -7; x <= 7; x += 2) {
    deck.box([x, 2.233, 0], [1.96, .034, 3.29], edge)
      .box([x, 1.93, 1.95], [1.62, .2, .1], steel);
  }
  deck.box([0, 2.255, 1.53], [15.74, .025, .105], brass)
    .box([8.13, 2.12, 0], [.62, .26, 3.28], steel).replace(doc, 'deck');
  // Slender translucent roof bays sit in a continuous alloy fascia.
  const roof = new Metal();
  for (const x of [-6, -2, 2, 6]) {
    roof.section(1, [x, 0, 0], [[5.29, 1.75, 1.82, .13, carbon],
      [5.45, 1.75, 1.82, .13, steel], [5.55, 1.58, 1.69, .12, .75]]);
  }
  roof.replace(doc, 'canopy');
  for (const [i, x] of [-6, -2, 2, 6].entries()) {
    const frame = new Metal().section(1, [x, 0, -1.57], [
      [2.22, .31, .35, .09, carbon], [2.77, .31, .35, .09, steel],
      [2.96, .16, .18, .06], [4.69, .16, .18, .06, steel], [5.37, .25, .32, .08],
    ]).beam([x, 4.27, -1.57], [x, 5.26, .85], .117, steel, 6)
      .box([x, 5.29, 0], [.28, .22, 3.73], carbon)
      // The blue boarding bays end with an amber accessible carriage.
      .box([x, 5.52, 1.75], [3.39, .115, .42], i === 3 ? brass : enamel)
      .box([x, 5.26, 0], [2.74, .16, .46], dark);
    if (!i) {
      for (const z of [-1.8, 1.8]) frame.box([0, 5.32, z], [15.82, .32, .17], steel);
      for (const xx of [-7.76, -4, 0, 4, 7.76]) frame.box([xx, 5.35, 0], [.29, .31, 3.61], carbon);
    }
    frame.replace(doc, 'cpost' + i);
    for (const side of sides) {
      const dx = [-6.5, -2.2, 2.2, 6.5][i], z = 1.4 * side;
      const leg = new Metal().section(1, [dx, 0, z], [[0, .42, .48, .12, carbon], [.24, .42, .48, .12, steel],
        [.34, .24, .29, .08], [1.38, .22, .26, .07, carbon], [1.75, .43, .58, .13]])
        .beam([dx, .52, z], [dx + (dx < 0 ? 1 : -1), 1.72, z], .11, steel);
      // Offset by one whole repeating tile to keep the inner leg on the
      // same floating-point UV layout as every other structural member.
      if (i === 2 && side > 0) {
        for (let j = 0; j < leg.uvs.length; j += 2) leg.uvs[j] += 1;
      }
      leg.replace(doc, 'leg' + i + (side > 0 ? 'b' : ''));
    }
  }
  new Metal().section(2, [8.3, 5.38, 0], [[-1.64, .095, .27, .05], [1.64, .095, .27, .05]], carbon)
    .box([8.33, 5.66, 0], [.34, .22, 3.33], steel).replace(doc, 'glintel');
}

function shuttle(doc) {
  deckFrame(doc, 8);
  // Run the approach lamps on two low service rails. Keep the gap between
  // them open for the keel and put the bulky hardware below the landing line.
  for (const side of sides) {
    const z = 1.6 * side;
    for (let i = 0; i < 5; i++) {
      const x = 8.6 + 2.6 * i;
      const post = new Metal().radial(1, [x, 0, z], [
        [-.58, .12, steel], [.39, .09, dark], [.51, .14, edge], [.73, .13],
      ], 6);
      if (!i) {
        post.section(0, [0, -.37, z], [[7.92, .29, .28, .07, steel],
          [9, .22, .22, .06, carbon], [19.12, .15, .18, .055]])
          .box([13.51, -.125, z], [11.1, .092, .12], steel)
          // Twin scored skids line up with the incoming approach lamps.
          // Bright metal shows at the mouth, stove-black at the rear stops.
          .box([.78, .276, z], [14.5, .05, .48], dark)
          .box([2.44, .309, z], [11.08, .026, .245], steel)
          .box([5.87, .326, z], [4.16, .02, .119], edge)
          .box([-6.5, .427, z], [.4, .35, .69], side < 0 ? oxide : brass);
      }
      post.replace(doc, 'appost' + i + (side > 0 ? 's' : ''));
    }
    const cradle = new Metal(), x = 3 * side;
    for (const z0 of [-3.5, 3.5]) {
      cradle.section(1, [x, 0, z0], [[.24, .59, .67, .14, carbon], [.72, .56, .63, .12, steel],
        [1.1, .32, .32, .09], [4.93, .25, .27, .08, steel], [5.42, .42, .43, .12, carbon],
        [5.89, .42, .43, .12], [6.12, .31, .35, .1]])
        .beam([x, 1.83, z0], [x + side * 1.25, .26, z0], .14, steel, 6)
        .box([x + side * .29, 3.02, z0], [.06, 3.41, .25], carbon);
    }
    cradle.box([x, .36, 0], [.54, .21, 6.75], steel).replace(doc, side > 0 ? 'cradle_f' : 'cradle_a');
    new Metal().section(0, [0, 5.9, 3.5 * side], [[-3, .22, .25, .075, steel],
      [3, .22, .25, .075]]).box([0, 5.87, 3.73 * side], [4.78, .16, .065], dark)
      .replace(doc, side > 0 ? 'cradle_tie_s' : 'cradle_tie_p');
  }
  const walk = new Metal().box([-2, 1.3, -3.9], [10, .3, 2.2], steel)
    .box([-2, 3.22, -3.9], [9.94, .24, 2.05], carbon)
    .box([-2.95, 3.36, -3.9], [7.91, .067, .81], enamel)
    .box([1.96, 3.36, -3.9], [1.67, .067, .81], brass);
  for (let x = -6.8; x < 3; x += 1.6) {
    walk.box([x, 2.32, -3.9], [.16, 1.82, 1.94], steel)
      .box([x, .72, -3.9], [.32, .97, 1.67], carbon);
  }
  for (const z of [-4.84, -2.96]) walk.box([-2, 1.66, z], [9.67, .47, .17], carbon);
  walk.replace(doc, 'walk_deck');
  tint(doc, 'walk_glass', [.25, .45, .6]);
}

function tanker(doc) {
  // Trussed feed boom, pivot block and offset floodlight bracket.
  new Metal().beam([-2.03, 6.3, 0], [4.39, 7.39, 0], .225, steel, 8)
    .beam([-1.91, 5.84, 0], [4.32, 7.18, 0], .12, carbon, 6)
    .beam([3.01, 7.16, 0], [4.12, 7.34, 0], .248, oxide, 8)
    .beam([4.25, 7.32, 0], [4, 6.6, -1.6], .105, steel)
    .beam([2.85, 7.05, 0], [4, 6.6, -1.6], .07, carbon)
    .radial(2, [4.34, 7.309821, 0], [[-.39, .21, edge], [-.28, .307, carbon],
      [.28, .307, edge], [.39, .21, dark]], 12).replace(doc, 'boom');
  new Metal().section(1, [-2.4, 0, 0], [
    [5.35, 2.18, .72, .21, dark], [5.53, 2.28, .88, .24, steel],
    [6.19, 2.28, .88, .24, edge], [6.42, 2.04, .71, .19],
  ]).radial(1, [-2.4, 0, 0], [[6.35, .41, carbon], [6.6, .28]], 8)
    .box([-2.4, 5.88, 2.26], [.91, .36, .12], dark).replace(doc, 'manifold');
  for (const [i, z] of [1.6, 0, -1.6].entries()) {
    new Metal().radial(1, [-2.4, 0, z], [[.56, .63, dark], [.83, .63, steel], [1.02, .35],
      [3.62, .35, carbon], [3.75, .42], [4.66, .42, steel], [4.78, .34],
      [5.14, .34, dark], [5.36, .55]], 10).replace(doc, 'riser' + i);
    new Metal().radial(0, [-2.4, 4.2, z], [[-.52, .36, carbon], [-.38, .58, [oxide, steel, enamel][i]],
      [.43, .58, edge], [.55, .5, carbon], [.55, .37, dark], [.48, .33]], 12)
      .radial(0, [-2.4, 4.2, z], [[.46, .16], [.64, .16, brass]], 6).replace(doc, 'valve' + i);
    new Metal().radial(1, [-2.4, 0, z], [[1.13, .42, carbon], [1.26, .47],
      [1.87, .47, steel], [2.04, .47], [2.71, .47, carbon], [2.9, .42]], 10).replace(doc, 'wrap' + i);
  }
  new Metal().radial(1, [7.2, 0, 0], [[2.75, .5, edge], [2.9, .5, dark], [3, .39, steel],
    [3.41, .39, brass], [3.48, .44, steel], [3.65, .32]], 12).replace(doc, 'coupler');
  for (const s of sides) {
    new Metal().beam([3.71, .38, s * .8], [7.34, 1.12, s * .8], .121, steel, 6)
      .beam([3.75, .14, s * .8], [6.17, .89, s * .8], .095, carbon)
      .replace(doc, s < 0 ? 'shield_strut_p' : 'shield_strut_s');
  }
  new Metal().section(1, [6.8, 0, 0], [[1, .91, 1.16, .24, steel],
    [1.21, 1.1, 1.3, .22, edge], [1.32, 1.1, 1.3, .22, carbon],
    [1.32, .98, 1.18, .18, dark], [1.19, .91, 1.1, .16, steel]])
    .box([6.8, 1.207, 0], [2.18, .039, .52], dark)
    .box([7.81, 1.348, 0], [.37, .112, 1.8], brass)
    .box([7.81, 1.41, 0], [.26, .023, .67], steel).replace(doc, 'drip_shield');
}

function customs(doc) {
  new Metal().section(1, [0, 0, 0], [[0, 1.6, 1.6, .35, carbon], [.31, 1.6, 1.6, .35, steel],
    [.46, 1.42, 1.42, .31], [1.01, 1.39, 1.39, .3, dark], [1.2, 1.57, 1.57, .35]]).replace(doc, 'base');
  const post = new Metal().section(1, [0, 0, 0], [
    [1.4, 1.43, 1.41, .35, steel], [1.87, 1.43, 1.41, .35, carbon],
    [2.57, .92, .94, .24], [8.4, .92, .94, .24, steel], [8.74, 1, 1, .23],
    [10.22, 1, 1, .23, dark], [10.59, .8, .8, .2, carbon], [11.53, .83, .83, .2],
  ]).box([.96, 5.6, 0], [.16, 5.65, .66], dark);
  for (const s of sides) {
    post.box([.43, 5.48, s * .93], [.34, 6.74, .26], steel)
      .box([-.53, 5.48, s * .93], [.39, 6.74, .26], carbon)
      .box([1.04, 5.6, s * .32], [.22, 5.57, .13], edge);
  }
  for (let j = 0; j < 5; j++) post.box([-.91, 3 + j * 1.13, 0], [.24, .51, 1.41], steel);
  post.replace(doc, 'column');
  const head = new Metal().section(1, [0, 0, 0], [[11.08, 1.06, 1.05, .26, steel],
    [11.46, 1.39, 1.34, .34, carbon], [11.68, 1.39, 1.34, .34, dark],
    [13.21, 1.24, 1.22, .24, edge], [13.36, 1.47, 1.49, .34, steel],
    [13.61, 1.35, 1.31, .29]]).radial(1, [0, 0, 0], [[13.57, .52, dark], [13.8, .34]], 10);
  for (const s of sides) head.box([1.24, 12.46, s * .46], [.48, 1.68, .24])
    .box([-.18, 12.48, 1.23 * s], [1.54, 1.12, .15], steel);
  for (let i = 0; i < 4; i++) head.box([-1.26, 11.94 + i * .33, 0], [.23, .13, 1.72]);
  // A forward brow over the customs reader, with a sealed ivory docket.
  head.box([.96, 13.56, 0], [1.24, .19, 2.62], carbon)
    .box([.93, 13.68, -.72], [1.03, .068, .5], edge)
    .box([1.47, 13.66, -.72], [.22, .17, .58], brass).replace(doc, 'head');
  for (const s of sides) new Metal().radial(0, [.8, 11.66, s * 1.03], [
    [-.44, .36, steel], [.49, .36], [.67, .29, dark], [.67, .19, carbon], [.53, .16],
  ], 8).replace(doc, s < 0 ? 'sensor0' : 'sensor1');
}

function signal(doc) {
  // Leave the sun hoods inside the original 2.95 m clearance at the
  // tip. The complete lamp head and its mast move back together.
  const face = 2.95 - .77 / 2;
  const frame = new Metal().section(1, [face - .69, 0, 0], [
    [3.8, .78, .22, .12, steel], [4.03, 1.09, .35, .16],
    [7.91, 1.09, .35, .16, edge], [8.1, .91, .31, .13],
  ]).box([face - .32, 6, 0], [.12, 3.86, 1.57], dark);
  for (const [i, name] of ['stop', 'hold', 'go'].entries()) {
    const y = 4.6 + i * 1.4;
    frame.radial(0, [face - .28, y, 0], [[-.09, .66, carbon], [.133, .65, steel],
      [.133, .54, dark], [.038, .5]], 12)
      .box([face - .94, y, 0], [.45, .29, 2.25], steel)
      .box([face, y+.644, 0], [.77, .096, 1.34], carbon);
    new Metal().radial(0, [face - .23, y, 0], [[-.1, .5], [.045, .5], [.1, .37]], 12).replace(doc, 'lens_' + name);
  }
  frame.replace(doc, 'backboard');
  new Metal().beam([0, 1.14, 0], [face - .65, 7.67, 0], .29, steel, 8)
    .beam([.23, 1.54, 0], [face - .92, 4.49, 0], .148, carbon, 6)
    .radial(1, [0, 0, 0], [[1.13, .65, dark], [1.38, .65, steel], [1.67, .42]], 8)
    .replace(doc, 'mast');
  new Metal().section(0, [-1.1, 1.9, 0], [[-.7, .35, .37, .09, steel],
    [-.56, .47, .49, .13], [.61, .47, .49, .13, carbon], [1.36, .19, .24, .06]])
    .box([-1, 1.36, 0], [.33, .45, .41], dark).replace(doc, 'counter');
}

// Open-topped quarry skip. The donor's stiffeners were sunk just inside
// the skin. Pull the skin inward so the load ribs and lifting shoes read
// without growing past the original rim or moving the hoist socket.
function oreSkip(doc) {
  new Metal().section(1, [0, 0, 0], [
    [-1.97, 1.81, 4.27, .41, carbon], [-1.42, 2.11, 4.61, .54, edge],
    [1.78, 2.31, 4.9, .54], [2.05, 2.33, 4.91, .54, steel],
    [2.05, 2.14, 4.72, .47, steel], [-1.19, 1.92, 4.28, .45, carbon],
  ]).replace(doc, 'LOD0_Hull');
  const iron = new Metal().section(1, [0, 0, 0], [
    [-2, 1.99, 4.72, .37, carbon], [-1.83, 2.23, 4.79, .44, steel],
    [-1.61, 2.23, 4.79, .44, edge], [-1.46, 2.01, 4.61, .36],
  ]);
  // An open return around the cargo. Sweep the rim by hand so a cap
  // cannot hide the heap. The two long rails have the same end profile.
  for (const s of sides) {
    iron.section(0, [0, 2.027, s * 2.32], [
      [-5.04, .157, .186, .06, steel], [-4.73, .157, .186, .06, edge],
      [4.73, .157, .186, .06, steel], [5.04, .157, .186, .06],
    ]);
    iron.section(2, [s * 4.91, 2.032, 0], [
      [-2.27, .19, .166, .06, edge], [2.27, .19, .166, .06],
    ]);
    for (let i = -2; i <= 2; i++) {
      const x = i * 1.98;
      iron.beam([x * .96, -1.69, s * 2.092], [x, 1.951, s * 2.333], .165, i ? edge : brass, 6);
      if (!i) continue;
      // The permanent yellow fork pockets are battered almost to steel.
      if (Math.abs(i) === 1) {
        iron.box([x, -1.605, s * 2.22], [1.07, .55, .388], brass)
          .box([x, -1.61, s * 2.42], [.794, .285, .036], dark);
      } else {
        iron.box([x, 1.98, s * 2.296], [.714, .433, .459], brass)
          .box([x, 2.198, s * 2.296], [.313, .004, .215], dark);
      }
    }
    for (const z of [-1.31, 1.31]) {
      iron.beam([s * 4.619, -1.71, z], [s * 4.9, 1.965, z], .172, steel, 6);
    }
    iron.box([s * 4.986, 1.163, 0], [.129, .519, 1.411], carbon);
    for (const z of [-.42, -.14, .14]) iron.box([s * 5.06, 1.16, z], [.025, .297, .12], brass);
  }
  iron.replace(doc, 'LOD0_Mechanical');
  const skids = new Metal();
  for (const s of sides) {
    skids.box([0, -1.934, s * 1.58], [9.893, .132, .39], steel);
    // Recessed side panels leave a visible shadow either side of each rib.
    for (let i = -2; i < 2; i++) {
      const x = (i + .5) * 1.98;
      skids.beam([x - .856, -.948, s * 2.147], [x + .857, 1.612, s * 2.319], .103, 1, 5);
    }
  }
  skids.replace(doc, 'LOD0_MechanicalDark');
}


// A municipal bunkhouse has thick pressure hoops and a shaded gallery
// along its inhabited side. Its stripped sister still carries the mount
// for the lost array and the two field straps across the patched bay.
function bunkhouse(doc, abandoned) {
  const hull = new Metal().radial(0, [0, 0, 0], [
    [-3.5, 2.39, steel], [-3.36, 2.453, .91], [3.36, 2.453, steel], [3.5, 2.39],
  ], 16);
  const band = abandoned ? [.33, .238, .19] : [.135, .291, .308];
  for (const side of sides) {
    const x = 3.31 * side;
    hull.radial(0, [x, 0, 0], [
      [-.233, 2.436, carbon], [-.175, 2.493, band], [.175, 2.493, carbon], [.233, 2.436],
    ], 16);
    // Fore and aft pressure heads leave a flat service flange.
    const rows = [[3.45, 2.409, .87], [4.46, 2.169, .83],
      [5.12, 1.712, .76], [5.54, 1.092, steel], [5.57, .937, dark]];
    if (side < 0) rows.reverse();
    const head = new Metal().radial(0, [0, 0, 0], rows.map(([u, r, c]) => [u * side, r, c]), 16);
    // The spun head has a continuous highlight up to the flat service flange.
    for (let i = 0; i < head.positions.length; i += 3) {
      if (Math.abs(head.normals[i]) > .999) continue;
      const x = head.positions[i] - 3.45 * side, y = head.positions[i + 1], z = head.positions[i + 2];
      const r = Math.hypot(x, y, z);
      head.normals[i] = x / r;
      head.normals[i + 1] = y / r;
      head.normals[i + 2] = z / r;
    }
    head.replace(doc, side < 0 ? 'hull_domea' : 'hull_domef');
  }
  hull.radial(0, [0, 0, 0], [[5.52, .93, band], [5.75, .86, carbon],
    [5.75, .62, steel], [5.8, .56, band], [5.888688, .38, carbon]], 12);
  for (let i = 0; i < 5; i++) {
    const x = 1.5 * i - 3;
    hull.section(2, [x, .49, 0], [[2.06, .616, .482, .145, steel],
      [2.469, .567, .417, .142, dark], [2.485, .47, .332, .099, carbon]]);
    new Metal().section(2, [x, .49, 0], [
      [2.453, .463, .327, .113, steel], [2.497, .431, .263, .105, .87],
    ]).replace(doc, 'win' + i);
  }
  hull.box([0, 1.01, 2.234], [7.28, .124, .58], band);
  // Radiator louvers and a service panel fill the dorsal blind side.
  hull.section(1, [-1.53, 0, -.24], [[2.194, 1.035, 1.295, .21, carbon],
    [2.411, 1.035, 1.295, .21, band], [2.532, .93, 1.146, .18, dark]]);
  for (let i = 0; i < 5; i++) {
    if (abandoned && i === 3) continue;
    hull.box([-2.231 + i * .35, 2.56, -.23], [.202, .091, 1.868], abandoned ? steel : .72);
  }
  hull.section(1, [2.304, 0, -.084], [
    [2.17, .588, .989, .197, dark], [2.485, .58, .981, .192, carbon], [2.512, .498, .846, .135, band],
  ]);
  for (const z of [-.58, -.29]) hull.box([2.338, 2.535, z], [.592, .069, .149], abandoned ? steel : brass);
  // The stripped hull lost its belly fairing. Flatten the underside
  // of the two straps against the shell inside the old keel clearance.
  if (abandoned) {
    for (let i = 1; i < hull.positions.length; i += 3) {
      if (hull.positions[i] < -2.462) hull.positions[i] = -2.462;
    }
  }
  hull.replace(doc, 'hull_shell');
  new Metal().radial(0, [0, 0, 0], [
    [-5.58, .698, dark], [-5.805, .804, carbon], [-5.795, 1.032, edge], [-5.6, 1.224, steel], [-5.31, 1.203, carbon],
  ], 16).replace(doc, 'collar');
  const mast = new Metal().radial(1, [.8, 0, 0], [
    [2.237, .471, carbon], [2.629, .471, edge], [2.74, .219, steel], [3.496, .166, carbon],
  ], 8);
  if (abandoned) {
    mast.beam([.79, 3.55, .64], [.82, 3.55, -1.438], .097, .77, 6);
    new Metal().section(2, [1.64, -.35, 0], [
      [2.139, .788, .705, .13, carbon], [2.412, .848, .666, .11, steel],
      [2.516, .771, .617, .114, .76],
    ]).box([1.19, -.34, 2.535], [.16, 1.481, .088], carbon)
      .box([2.11, -.34, 2.535], [.16, 1.481, .088], carbon).replace(doc, 'breach_patch');
    new Metal().section(2, [.18, .118, 0], [
      [2.104, .726, .47, .214], [2.487, .483, .381, .163, steel],
      [2.527, .446, .35, .128, dark],
    ]).replace(doc, 'scorch');
    new Metal().radial(0, [0, -.552, -.831], [[-5.888688, .682, carbon], [-5.842, .803, .62],
      [-5.657, .803, steel]], 12).replace(doc, 'hatch_open');
  } else {
    new Metal().radial(0, [0, 0, 0], [[-5.888688, .572, carbon], [-5.888688, .77, .67],
      [-5.76, .868, steel]], 12).replace(doc, 'hatch');
    mast.beam([.8, 3.49, 0], [1.274, 2.336, 1.02], .078, steel, 6);
  }
  mast.replace(doc, 'mast');
}

const builders = new Map([
  ['habitat_pod', doc => bunkhouse(doc, false)],
  ['habitat_pod_derelict', doc => bunkhouse(doc, true)],
  ['ore_bulk_container', oreSkip],
  ['inspection_platform', inspection], ['passenger_platform', passenger], ['shuttle_dock', shuttle],
  ['tanker_coupling', tanker], ['customs_pylon', customs], ['traffic_signal', signal],
]);

export function finishDressing(doc, id) {
  const build = builders.get(id);
  if (!build) return doc;
  build(doc);
  const nodes = doc.getRoot().listNodes().filter(n => n.getMesh());
  const primitive = n => n.getMesh().listPrimitives()[0];
  const painted = new Set(nodes.map(primitive).filter(p => p.getAttribute('COLOR_0')).map(p => p.getMaterial()));
  for (const node of nodes) {
    const p = primitive(node);
    if (painted.has(p.getMaterial()) && !p.getAttribute('COLOR_0')) tint(doc, node.getName(), 1);
  }
  return doc;
}
