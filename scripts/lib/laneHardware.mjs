import { duct } from './fittingDuct.mjs';

// Memorial marker at the site of a burn. Keep the blackened spar and
// plate intact. The ember was sealed inside an opaque 50 cm cube.
function ashPin(get, level) {
  const base = get('Mechanical', true);
  // A narrow ochre scar on the rim catches the light even as the
  // overhead camera looks straight down the shaft.
  const warning = get('Warning');
  const worn = get('BrushedMetal');
  for (const x of [-1.697, 1.697]) {
    for (const z of [-1.697, 1.697]) {
      base.section(1, [x, 0, z], [[-.45, .42, .42, .237], [.151, .46, .46, .301]]);
    }
  }
  base.radial(1, [.55, 0, .25], [[.539, .302], [.923, .255], [1.138, .2]], level ? 6 : 9);
  for (const s of [-1, 1]) {
    base.beam([.55, .97, .25 + s * .175], [.55, 1.363, .25 + s * .218], .049, 5);
  }
  worn.radial(1, [.244, 0, -.12], [[.62, .549], [.767, .49], [.863, .319]], 8);
  if (level === 2) return;
  // Interrupted salvage rim, the heat has eaten through one side.
  const rim = (i, r, y) => [r * Math.cos(i * Math.PI / 3), y, r * Math.sin(i * Math.PI / 3)];
  for (let i = 0; i < 6; i++) {
    if (i === 1 || i === 4) continue;
    (i === 5 ? warning : worn).beam(rim(i + .53, 2.82, .55), rim(i + 1.47, 2.82, .55), .066, 5);
  }
  for (let i = 0; i < 4; i++) {
    const x = 1.064 + i * .307;
    const z = .891 + .304 * i;
    base.beam([x - .116, .521, z - .083], [x + .096, .647, z + .114], .083, 5);
  }
}

// Detached cargo stays inside its rack dimensions. The lantern's closed
// cap, the cask's cyan sight and the pair of Anvil warning strips still
// use the original live material and emitter geometry.
function lantern(get) {
  const body = get('Armor', true);
  const black = get('MechanicalDark');
  const leaves = get('Ceramic', true);
  body.radial(0, [0, 0, 0], [
    [-1.4, .12], [-1.067, .327], [-.85, .335], [-.805, .286],
    [-.675, .286], [-.608, .34], [.642, .34], [.7, .292],
    [.93, .292], [.989, .34], [1.11, .328], [1.4, .122],
  ], 14);
  black.radial(0, [0, 0, 0], [[-.793, .305], [-.692, .305]], 14);
  // A hinged porcelain vane in each quadrant, split at the leading
  // corner. Dark ferrules are visible in the notches at the fin roots.
  for (const axis of [1, 2]) {
    for (const s of [-1, 1]) {
      const ring = (at, left, right, h) => {
        const points = [[left, -h], [right, -h], [right, h], [left, h]];
        if (axis === 1) points.forEach(p => p.reverse());
        if (axis === 1) points.reverse();
        return [s * at, points];
      };
      const wing = [ring(.297, -.647, .647, .061), ring(.45, -.591, .516, .058),
        ring(.761, -.453, .253, .041), ring(.85, -.312, .214, .027)];
      leaves.sweep(axis, [0, 0, 0], s < 0 ? wing.reverse() : wing);
      const pivot = [-.32, 0, 0];
      pivot[axis] = s * .423;
      black.radial(0, pivot, [[-.247, .081], [.279, .081]], 6);
    }
  }
  // The amber source has a single direction. This ceramic collar is
  // unlit, and stops behind the existing finite face.
  leaves.radial(0, [0, 0, 0], [[1.172, .276], [1.248, .304], [1.304, .256]], 12);
}

function coolant(get) {
  const tyre = get('Armor', true);
  const ring = get('Livery', true);
  const shell = get('Ceramic', true);
  const dark = get('MechanicalDark');
  shell.radial(0, [0, 0, 0], [
    [-3.5, .35], [-3.298, .903], [-3.134, 1.176], [-2.45, 1.5],
    [-2.3, 1.5], [-2.22, 1.448], [-2.106, 1.448], [-2.012, 1.5],
    [2.012, 1.5], [2.106, 1.448], [2.22, 1.448], [2.3, 1.5],
    [2.45, 1.5], [3.134, 1.176], [3.298, .903], [3.5, .35],
  ], 24);
  for (const side of [-1, 1]) {
    const collar = [side * 2.72, 0, 0];
    tyre.radial(0, collar, [[-.16, 1.404], [-.126, 1.515], [.126, 1.515], [.16, 1.404]], 24);
    ring.radial(0, collar, [[-.057, 1.52], [.057, 1.52]], 24);
    // The two long, narrow skids protect the ceramic from the clamps.
    tyre.section(0, [0, .862, side * 1.14], [
      [-2.63, .097, .083, .042], [-2.37, .153, .146, .059],
      [2.37, .153, .146, .059], [2.63, .097, .083, .042],
    ]);
    dark.radial(0, [side * 3.294, 0, 0], [[-.049, .921], [.049, .921]], 16);
    // Flush latches either side of the readable sight.
    tyre.section(1, [side * 1.173, 0, 0], [[1.406, .344, .154, .083], [1.555, .263, .116, .063]]);
  }
  dark.radial(0, [0, 0, 0], [[3.402, .59], [3.545, .451]], 12);
  ring.radial(0, [0, 0, 0], [[3.521, .339], [3.583, .312]], 12);
}

function condensate(get, level) {
  const steel = get('Mechanical');
  const ends = get('Armor');
  // The alert strips previously hovered on the curved shoulder. Key
  // both into long runners, clipped to the tank's two dark girdles.
  for (const s of [-1, 1]) {
    ends.section(0, [0, .849, .849 * s], [
      [-1.046, .119, .119, .059], [1.046, .119, .119, .059],
    ]);
    if (level === 2) continue;
    for (const x of [-.805, .805]) {
      steel.box([x, .899, .899 * s], [.114, .255, .239]);
    }
  }
  if (level === 2) return;
  ends.radial(0, [0, 0, 0], [[1.782, .688], [1.918, .618], [1.961, .548]], level ? 8 : 12);
  steel.radial(0, [0, 0, 0], [[1.902, .351], [2, .289]], level ? 7 : 10);
  steel.radial(0, [0, 0, 0], [[-2.052, .465], [-1.854, .485], [-1.768, .627]], level ? 8 : 12);
}

// The weighbridge reads through its luminous ticks, not through the
// columns. The jaws below the scale are mechanical and face into the gap.
function tally(get, level) {
  const rim = get('Armor');
  const metal = get('Mechanical');
  const shade = get('MechanicalDark');
  const shell = get('Hull', true);
  // Weight passing under the instrument goes down through a shouldered
  // lintel and two cast pedestals. The bars at 6.8 are a separate finish.
  shell.section(1, [0, 0, 0], [[6.4, 4.648, 1.15, .403],
    [7.742, 4.7, 1.3, .326], [8.4, 4.518, 1.087, .263]]);
  for (const s of [-1, 1]) {
    const at = [0, 0, s * 3.6];
    if (level === 2) {
      // Preserve the waist under the dial. No fine chamfers at lane scale.
      shell.section(1, at, [
        [-.6, 1.101, 1.101, 0], [1.866, .819, .696, 0],
        [5.291, .819, .696, 0], [6.496, 1.099, 1.099, 0],
        [8.174, 1.096, 1.096, 0], [9, .633, .813, 0],
      ]);
      continue;
    }
    shell.section(1, at, [
      [-.6, 1.101, 1.101, .37], [1.056, 1.067, 1.09, .29],
      [1.866, .819, .696, .247], [5.291, .819, .696, .247],
      [6.496, 1.099, 1.099, .327], [8.174, 1.096, 1.096, .328],
      [9, .633, .813, .216],
    ]);
    // Counterweight rods either side of a single inspection spine.
    for (const side of [-1, 1]) {
      metal.beam([side * .875, .929, s * 3.6], [side * .875, 6.381, s * 3.6], .109, 6);
      shade.box([side * .702, 3.513, s * 3.6], [.148, 3.91, .633]);
    }
  }
  // The booth is offset to keep the lane open. A high sloped front
  // under its old window, with a narrow throat joining the east post.
  shell.section(1, [2.6, 0, 3.6], [
    [-.1, 1.037, .872, .239], [.37, 1.181, 1.011, .321],
    [1.449, 1.4, 1.2, .42], [2.72, 1.4, 1.2, .42],
    [3.3, 1.235, 1.029, .322],
  ]);
  rim.section(0, [0, 1.565, 3.6], [[.542, 1.172, .606, .21], [1.862, .896, .805, .203]]);
  // Keeper's booth tucked under the gate. A drip edge over the old
  // window, a dark reveal and two corner ribs keep the glass seated.
  shade.box([3.752, 2, 3.6], [.179, 1.076, 1.752]);
  shade.box([1.301, 7.2, 0], [.17, .947, 1.976]);
  if (level === 2) shade.box([0, 8.492, 0], [1.666, .103, .256]);
  else {
    rim.section(1, [3.654, 0, 3.6], [[2.418, 1.102, .342, .14], [2.616, .927, .335, .109]]);
    for (const sign of [-1, 1]) {
      rim.beam([3.495, .016, 3.6 + sign * 1.266], [3.785, 3.359, 3.6 + sign * .957], .123, 5);
    }
    shade.section(1, [2.667, 0, 3.6], [[3.724, .911, .849, .21], [3.902, .663, .622, .14]]);
  }
  for (const s of [-1, 1]) {
    const z = s * 4.7;
    metal.section(1, [0, 0, z], [[8.481, .345, .445, .145], [8.778, .206, .256, .073]]);
    rim.box([0, 5.682, s * 2], [.487, .245, .479]);
    if (level === 2) continue;
    for (const t of [-1, 1]) {
      const x = t * .937;
      metal.beam([x, .018, s * 4.977], [x, 2.016, s * 4.328], .191, 5);
      rim.beam([x, .034, s * 2.248], [x, 1.42, s * 3.159], .18, 5);
      rim.beam([x, 4.899, s * 3.029], [x, 6.517, s * 1.59], .171, 5);
    }
    metal.box([0, 8.445, 3.609 * s], [2.325, .218, .267]);
  }
  if (level < 2) {
    // Line the two edges of the dial without covering any graduations.
    for (const x of [-1.093, 1.093]) metal.box([x, 8.464, 0], [.142, .25, 7.376]);
  }
}

// A surveying pennant mounted on the crooked mast. The brass foot runs
// into the rock, with a compression collar at the claim plate.
function stake(get, level) {
  const steel = get('Mechanical');
  const claw = get('Armor');
  if (level < 2) {
    // Tie the four bite marks under the triangular plate back to the
    // central spike. The original tabs sat unsupported over the stone.
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + 25 * Math.PI / 180;
      steel.beam([.05, .765, -.02], [1.5 * Math.cos(a), .55, -1.5 * Math.sin(a)], .066, 4);
    }
  }
  steel.beam([.03, 4.509, 0], [.577, 4.464, -.203], .064, 5);
  steel.beam([-.021, 4.839, .548], [.02, 5.022, .55], .157, 6);
  claw.radial(1, [.043, 0, -.015], [[1.359, .394], [1.587, .306], [1.984, .163]], 7);
  if (level === 2) return;
  for (const a of [.132, 2.226, 4.321]) {
    claw.beam([.82 * Math.sin(a), 1.079, .82 * Math.cos(a)], [.047, 1.73, -.02], .087, 4);
  }
  get('Warning').radial(1, [.05, 0, -.02], [[2.126, .168], [2.498, .168]], 7);
  for (const y of [2.552, 3.613]) claw.radial(1, [.05, 0, -.02], [[y, .157], [y + .15, .157]], 6);
}

function navigation(get, level) {
  const feet = get('Armor', true);
  const steel = get('Mechanical');
  // The amber lamps sat 38 cm inside the six solid ballast blocks. The
  // new weights lean back above the lenses, with a bumper below each one.
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3;
    const section = (y, end, w) => {
      const sides = [[3.75, -w], [end, -w], [end, w], [3.75, w]];
      return [y, sides.map(([r, x]) => [r * Math.cos(a) - x * Math.sin(a), r * Math.sin(a) + x * Math.cos(a)])];
    };
    feet.sweep(1, [0, 0, 0], [
      section(-1.1, 5.17, .438), section(-.864, 5.3, .46),
      section(-.713, 4.912, .55), section(.224, 4.73, .55), section(.51, 4.42, .407),
    ]);
    if (level < 2) {
      const seat = r => [Math.sin(a) * r, -.5, Math.cos(a) * r];
      feet.beam(seat(4.685), seat(4.903), .107, 5);
    }
  }
  for (const x of [-2.206, 2.206]) {
    for (const z of [-2.206, 2.206]) {
      feet.section(1, [x, 0, z], [[-2.05, .353, .353, .177], [-1.65, .295, .295, .157]]);
    }
  }
  feet.radial(1, [0, 0, 0], [[.812, 3.61], [1.078, 3.61], [1.15, 3.497]], 6);
  feet.radial(1, [0, 0, 0], [[8.4, .55], [9.1, .3]], 8);
  steel.radial(1, [0, 0, 0], [[9.031, .251], [9.347, .193]], 6);
  if (level) feet.box([0, -.896, 0], [2.402, .123, 4.8]);
  feet.radial(1, [0, 0, 0], [[7.488, .875], [7.922, .587], [8.496, .428]], 8);
  if (level === 2) return;
  steel.radial(1, [0, 0, 0], [[1.064, 1.434], [1.403, 1.323], [1.716, 1.013]], 10);
  for (let i = 0; i < 3; i++) {
    const a = Math.PI * 2 * i / 3;
    const at = (r, y) => [Math.cos(a) * r, y, Math.sin(a) * r];
    feet.beam(at(2.46, 1.047), at(.596, 3.636), .204, 5);
    steel.beam(at(.59, 6.35), at(2.014, 7.91), .119, 5);
    if (!level) get('Livery').beam(at(2.632, 1.116), at(3.276, 1.151), .131, 4);
  }
}

function whistle(get, level) {
  // Positive Z is the driver. Give the two old one-sided cones a real
  // rolled mouth and shaded return inside the original yellow rim.
  const at = [1.7, 6.9, 0];
  const segments = [14, 10, 8][level];
  // The last tier needs the open mouth and a dark throat, without
  // the concentric return folds concealed by the outer casting.
  duct(get('Hull', true), at, level === 2 ? [
    [-3.9, 1.344], [-3.691, 1.216], [-3.01, .715], [-1.8, .318],
    [-1.8, .223], [-3.168, .714], [-3.9, 1.221],
  ] : [
    [-3.9, 1.344], [-3.691, 1.216], [-3.01, .715],
    [-2.31, .392], [-1.8, .318], [-1.8, .223],
    [-2.462, .301], [-3.168, .714], [-3.9, 1.221],
  ], segments, 0, Math.PI * 2, 2);
  get('MechanicalDark', true).radial(2, at, level === 2 ? [
    [-2.181, .129], [-3.69, 1.107], [-3.69, 1.181], [-2.882, .583], [-2.091, .327],
  ] : [
    [-2.181, .129], [-2.882, .45], [-3.69, 1.107], [-3.69, 1.181],
    [-2.882, .583], [-2.091, .327],
  ], segments);
  const steel = get('Mechanical');
  steel.beam([.32, 1.031, .038], [.547, 1.041, .331], .103, 5);
  steel.beam([1.02, 7.165, -.92], [1.477, 6.919, -1.111], .119, 6);
  steel.beam([1.478, 6.639, -1.308], [1.658, 6.764, -1.91], .217, 6);
  if (level === 2) return;
  for (const side of [-1, 1]) {
    steel.beam([1.66 + side * .401, 6.918, -2.016], [1.7 + side * 1.235, 6.902, -3.836], .068, 5);
  }
}

export const laneHardware = [
  ['SF_PLACE_TALLY_POST', tally],
  ['SF_PLACE_LANE_PIN', navigation],
  ['SF_PLACE_WHISTLE', whistle],
  ['SF_PLACE_CLAIM_MARK', stake],
  ['SF_PROP_MOTHLIGHT_LAMP', lantern],
  ['SF_PROP_KILNBACK_CASK', coolant],
  ['SF_PLACE_ANVIL_CONDENSATE_POD', condensate],
  ['SF_PLACE_ASH_PIN', ashPin],
];
