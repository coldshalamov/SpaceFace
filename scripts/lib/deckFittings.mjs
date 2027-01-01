// Retrofit stock for the shipyard. Static geometry only, in the original
// mounts' local flight metres. Each part keeps its old draw slots and hooks.
import { duct } from './fittingDuct.mjs';

const sides = [-1, 1];
const blueSteel = [.085, .124, .163], gasket = [.032, .043, .058];
const oxide = [.52, .115, .047], ochre = [.94, .51, .089];

function slot(get, family, finish) {
  return get('greeble_' + family + '_Material_' + finish + '_Merged', true);
}

// The twin reaction ports used to contain two coincident pairs of capped
// cones. Seat a pair of open bells around the two existing core positions.
function jets(get) {
  const steel = slot(get, 'rcs', 'Mechanical'), light = slot(get, 'rcs', 'Accent');
  const armor = get('RCS_Base', true);
  steel.section(1, [.687, 0, 0], [[-.04, 1.6, 1.087, .376], [.086, 1.489, 1.038, .445]]);
  // Leave the deck cut away beneath the bells. Two angled skegs
  // take the load back into the transverse mount.
  for (const d of sides) {
    steel.section(1, [1.957, 0, d * .239], [[-.04, .23, .843, .183], [.081, .159, .764, .119]]);
    armor.beam([1.34, .217, d * .61], [2.414, .042, d * .229], .093, 1, 6);
  }
  armor.section(1, [.46, 0, 0], [[.046, 1.52, .748, .32], [.24, 1.41, .594, .234]]);
  for (const d of sides) {
    const z = d * .82, p = [0, .35, z];
    armor.section(0, p, [
      [.18, .252, .37, .11], [.74, .28, .554, .167], [1.29, .216, .409, .129], [1.52, .18, .275, .08],
    ]);
    steel.radial(0, p, [[1.22, .249], [1.47, .257], [1.7, .185], [1.927, .171]], 10);
    duct(steel, p, [[1.695, .16], [2.225, .269], [2.302, .269], [2.302, .223], [1.695, .105]], 12);
    duct(armor, p, [[2.152, .257], [2.207, .28], [2.228, .248], [2.152, .229]], 12);
    light.radial(0, p, [[1.906, .127], [1.946, .124]], 12);
    for (let i = 0; i < 3; i++) steel.box([.66 + i * .151, .603 - Math.max(0, i - .5) * .017, z], [.069, .054, .538]);
  }
  steel.section(1, [1.238, 0, 0], [[.046, .216, .851, .1], [.201, .139, .681, .089]]);
}

// Canted louvers feed a circular ram intake with a recessed splitter.
function intake(get) {
  const cowl = slot(get, 'vents', 'Hull'), iron = slot(get, 'vents', 'Mechanical');
  iron.section(1, [1.8, 0, 0], [[-.108, 1.3, 2, .427], [.138, 1.232, 1.937, .457]]);
  cowl.section(1, [1.231, 0, 0], [[.105, 1.219, 1.327, .31], [.258, 1.144, 1.166, .27]]);
  for (let j = -4; j <= 4; j++) {
    const end = .271 + Math.abs(j) * .058;
    const blade = [[.171, -.102], [.442, .012], [.396, .102], [.17, -.036]];
    iron.sweep(0, [0, 0, j * .227], [[end, blade], [2.648, blade]]);
  }
  const snout = [0, .42, 0];
  cowl.radial(0, snout, [[2.028, .26], [2.593, .68], [3.03, .632], [3.511, .553], [3.511, .482], [3.06, .447]], 16);
  iron.radial(0, snout, [[2.976, .512], [3.033, .642], [3.132, .63], [3.132, .57]], 16);
  iron.radial(0, snout, [[3.05, .486], [3.205, .479]], 16);
  for (const d of sides) iron.box([3.379, .42, d * .163], [.361, .93, .036]);
  for (const d of sides) cowl.beam([1.96, .19, d * 1.023], [3.082, .489, d * .463], .097, 1, 6);
}

// Three hooded lanterns with a common bent cable tray. The northern
// lens projects past the tray, just as it did on the flat carrier.
function lanterns(get) {
  const frame = get('Nav_Base', true);
  const light = slot(get, 'nav_lights', 'Accent'), black = slot(get, 'nav_lights', 'Mechanical');
  black.section(1, [1.5, 0, -.354], [[-.01, .846, 1.8, .712], [.111, .812, 1.766, .703]]);
  frame.section(1, [1.5, 0, -.56], [[.077, .562, 1.553, .543], [.175, .507, 1.391, .451]]);
  for (const d of sides) {
    black.beam([1.5 + d * 1.459, .114, -.045], [1.5, .113, 1.075], .121, 1, 6);
    frame.beam([1.5 + d * 1.343, .094, .028], [1.5, .136, .943], .083, 1, 6);
    for (let i = 0; i < 3; i++) black.box([1.5 + d * (.382 + .154 * i), .18, -.663], [.073, .04, .539]);
  }
  for (const [x, z] of [[0, 0], [3, 0], [1.5, 1.1]]) {
    const seat = [x, 0, z];
    black.radial(1, seat, [[.025, .175], [.138, .175], [.212, .163]], 12);
    frame.radial(1, seat, [[.134, .169], [.187, .169], [.226, .133], [.226, .108], [.185, .095]], 12);
    light.radial(1, seat, [[.196, .111], [.248, .093], [.272, .051]], 12);
  }
}

function scuttles(get) {
  const rim = slot(get, 'hatches', 'Hull'), door = slot(get, 'hatches', 'Mechanical');
  // A buried clamping yoke connects the three separate coamings.
  for (const d of sides) door.beam([1.1 + d * .896, .066, .19], [1.1, .064, 1.56], .071, 1, 6);
  for (const [x, z, w, h] of [[0, 0, .9, .7], [2.1, .2, .7, .532], [1.1, 1.55, .604, .375]]) {
    const center = [x, 0, z];
    door.section(1, center, [[-.01, h, w, .212], [.109, h, w, .209], [.166, h - .048, w - .048, .172]]);
    rim.section(1, center, [
      [.071, h - .018, w - .018, .204], [.226, h - .06, w - .06, .181],
      [.226, h - .147, w - .147, .116], [.148, h - .175, w - .175, .1],
    ]);
    door.section(1, center, [[.141, h - .166, w - .166, .094], [.199, h - .178, w - .178, .08]]);
    for (const d of sides) {
      door.radial(2, [x - w + .112, .212, z + d * h * .328], [[-.097, .062], [.097, .062]], 8);
      rim.box([x + w - .209, .228, z + d * h * .294], [.219, .099, .114]);
    }
    if (h > .4) {
      for (const d of sides) rim.box([x - .021, .202, z + d * .112], [w * .959, .048, .103]);
    } else {
      for (const d of sides) door.radial(1, [x, 0, z + d * .218], [[.153, .075], [.301, .063]], 8);
    }
  }
}

function relay(get) {
  const plate = slot(get, 'antennas', 'Hull'), steel = slot(get, 'antennas', 'Mechanical');
  const spindle = [1, 0, 0];
  plate.section(1, spindle, [[-.04, 1.2, 1.4, .621, blueSteel], [.151, 1.121, 1.328, .616, gasket]], gasket);
  steel.section(1, spindle, [[.103, .891, 1.026, .488], [.284, .662, .804, .328]]);
  plate.radial(1, spindle, [[.222, .599, gasket], [.38, .546, oxide], [.552, .422, oxide], [.677, .328, gasket]], 12);
  steel.radial(1, spindle, [[.514, .354], [.699, .39], [.864, .26], [2.197, .097], [3.115, .072]], 12);
  // The original loop is a live light. Give it a steel backing hoop
  // and a pair of stays clear of the smaller dish's line of sight.
  duct(steel, [0, 2.55, 0], [[.928, .647], [1.072, .647], [1.072, .562], [.928, .562]], 20);
  for (const d of sides) {
    steel.beam([1.618, .19, d * .66], [1, 1.561, d * .057], .071, 1, 6);
    plate.radial(1, [1.618, 0, d * .66], [[.11, .187], [.281, .145]], 8, ochre);
    plate.beam([1, 2.821, 0], [1, 2.243, .53 * d], .052, blueSteel);
  }
  const ear = [.22, 0, -.68];
  plate.radial(1, ear, [[.093, .241, gasket], [.472, .193, oxide], [.589, .103]], 10);
  steel.radial(1, ear, [[.361, .087], [1.825, .073]], 8);
  steel.radial(2, [.22, 1.852, 0], [[-1.402, .476], [-1.356, .496], [-.902, .206], [-.634, .128]], 14);
  plate.radial(2, [.22, 1.852, 0], [[-1.439, .134], [-1.329, .143]], 10, oxide);
  plate.radial(1, spindle, [[1.492, .209], [1.617, .192]], 10, ochre);
}

function scales(get) {
  const shell = slot(get, 'armor_plates', 'Hull'), bar = slot(get, 'armor_plates', 'Mechanical');
  for (const [x, z, w, h] of [[0, 0, 1, .9], [2.2, .3, .745, .6], [.8, -1, .87, .5]]) {
    const c = [x, 0, z];
    shell.section(1, c, [[-.082, h, w, .246, gasket], [.112, h - .023, w - .038, .206, gasket]], gasket);
    bar.section(1, c, [[.064, h - .03, w - .07, .179], [.149, h - .081, w - .109, .161]]);
    for (const side of sides) {
      const pos = [x + side * w * .423, 0, z];
      shell.section(1, pos, [
        [.115, h - .063, w * .414, .142, blueSteel], [.198, h - .113, w * .381, .114, blueSteel],
        [.244, h - .182, w * .339, .09, side < 0 ? [.139, .19, .243] : blueSteel],
      ]);
      for (const d of sides) bar.radial(1, [pos[0] + side * .116, 0, z + d * (h - .279)],
        [[.182, .061], [.27, .057]], 6);
    }
    for (let j = -1; j <= 1; j++) {
      shell.beam([x + w * .217, .24, z + j * .103], [x + w * .438, .24, z + j * .103 - .074], .034, ochre, 4);
    }
  }
  shell.section(1, [1.218, 0, -.016], [[.015, .357, .502, .13, oxide], [.222, .309, .422, .12, oxide]], oxide);
  bar.section(1, [1.207, 0, 0], [[.172, .26, .281, .114], [.29, .181, .203, .073]]);
}

function headers(get) {
  const bed = get('Pipe_Base', true), iron = slot(get, 'pipes', 'Mechanical'), stripe = slot(get, 'pipes', 'Accent');
  bed.section(1, [1.7, 0, 0], [[-.03, 1.4, 2.1, .621, blueSteel], [.098, 1.313, 2.003, .667, gasket]], gasket);
  for (const x of [.23, 3.12]) {
    bed.section(1, [x, 0, 0], [[.049, 1.152, .328, .197, oxide], [.308, 1.051, .217, .153, oxide], [.438, .941, .149, .11, blueSteel]]);
    iron.beam([x, .307, -1.061], [x, .307, 1.061], .155, 1, 8);
    for (const d of sides) bed.radial(2, [x, .307, d * 1.003], [[-.08, .176], [.08, .176]], 8, ochre);
  }
  for (const [z, radius, x] of [[-.818, .099, 1.21], [0, .171, .712], [.818, .099, 2.612]]) {
    const c = [0, .313, z];
    iron.radial(0, c, [[.169, radius], [3.166, radius]], 10);
    const r = Math.min(.207, radius * 1.4);
    bed.radial(0, c, [[x - .174, r], [x - .074, r], [x, r * .721], [x + .074, r], [x + .174, r]], 8, oxide);
    stripe.radial(0, c, [[x - .049, r - .004], [x + .049, r - .004]], 12);
    for (const a of [1.528, 1.814]) bed.radial(0, c, [[a, r - .012], [a + .071, r - .012]], 8, blueSteel);
  }
  for (const x of [1.536, 1.834]) {
    bed.box([x, .144, 0], [.124, .174, 2.149], blueSteel);
    for (const d of sides) bed.box([x, .251, d * 1.015], [.136, .112, .258], ochre);
  }
}

export const deckFittings = [
  ['SF_GREEBLE_RCS', jets],
  ['SF_PART_GREEBLE_VENTS', intake],
  ['SF_GREEBLE_NAV_LIGHTS', lanterns],
  ['SF_GREEBLE_HATCHES', scuttles],
  ['SF_GREEBLE_ANTENNAS', relay],
  ['SF_GREEBLE_ARMOR_PLATES', scales],
  ['SF_GREEBLE_PIPES', headers],
];
