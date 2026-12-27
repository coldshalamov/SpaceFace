import { Section } from './muleRamGeometry.js';
import { drifterFinish, hearseUv } from './drifterFinish.js';

// Forge coordinates, ahead +X. The Drifter is a lopsided freighter: gun and
// cab on the port side, a tall insulated crate and a loading arm to starboard.
const Y = [0, 1, 0], Z = [0, 0, 1];
const quill = ['oil', 'steel', 'iron', 'blade', 'oil', 'ash', 'black', 'iron'];
const beak = ['iron', 'bone', 'blade', 'bone', 'iron', 'steel', 'black', 'steel'];

function bill(s) {
  // The bright raised edge curls down under the old ventral survey spike.
  // Retain its 9.6 m tip and the mining and weapon lanes above the throat.
  s.press([[7.9, -.58, 0, .25, .29], [8.27, -.57, 0, .32, .34], [8.93, -.61, 0, .19, .26],
    [9.6, -.79, 0, .018, .03]], beak, ['iron', 'steel']);
  for (const sign of [-1, 1]) {
    const z = v => v * sign;
    s.press([[5.55, -.24, z(.89), .18, .12], [6.39, .03, z(.90), .31, .17],
      [7.18, .095, z(.74), .26, .14], [8.48, -.27, z(.35), .02, .026]],
      ['green', 'ash', 'black', 'steel', 'green', 'bone', 'blade', 'bone']);
    s.beam([6.29, .2, z(1.012)], [7.12, .25, z(.83)], .07, .063, 'wick');
    s.press([[6.54, -.23, z(.86), .14, .11], [7.46, -.27, z(.62), .17, .1],
      [8.37, -.55, z(.4), .021, .013]], quill);
  }
}

function freezer(s) {
  // The latch plate faces out across the full side of the original box.
  s.face([[-4.18, -.66, 3.421], [1.65, -.66, 3.421], [1.65, .88, 3.421], [-4.18, .88, 3.421]], 'iron', Z);
  s.face([[-3.86, -.45, 3.445], [1.36, -.45, 3.445], [1.36, .68, 3.445], [-3.86, .68, 3.445]], 'rates', Z);
  for (const x of [-4.01, 1.51]) {
    s.beam([x, -.69, 3.46], [x, .91, 3.46], .16, .18, 'oil');
    s.beam([x, -.10, 3.56], [x, .37, 3.56], .15, .06, 'brass');
  }
  for (const x of [-4.51, 1.91]) {
    const k = Math.sign(x), facing = [k, 0, 0];
    const top = k < 0 ? .82 : .57;
    s.face([[x, -.58, 1.73], [x, -.58, 3.22], [x, top, 3.22], [x, top, 1.73]], 'grille', facing);
    if (k > 0) continue;
    for (const z of [1.87, 3.05]) {
      s.beam([x, .04, z], [x, .85, z], .13, .13, 'iron');
      s.beam([x + k * .081, .18, z], [x + k * .081, .71, z], .076, .065, 'red');
    }
  }
  // Clipped shoulders and a narrow foot. The crane can still pass over
  // the lid and drop its load. Only this one slab has been touched.
  s.press([[-2.36, 1.12, 2.39, .14, .39], [-1.92, 1.13, 2.39, .2, .51],
    [.39, 1.13, 2.39, .2, .76], [1.26, 1.09, 2.39, .14, .47]],
    ['iron', 'brass', 'black', 'brass', 'iron', 'steel', 'green', 'steel']);
  s.face([[-1.91, 1.342, 2.07], [.38, 1.342, 1.892], [.38, 1.342, 2.888], [-1.91, 1.342, 2.71]], 'print', Y);
  for (const x of [-1.77, .22]) for (const sign of [-1, 1]) {
    const z = 2.39 + (x > 0 ? .69 : .50) * sign;
    s.beam([x, .98, z], [x, 1.26, z], .13, .12, 'steel');
    s.beam([x, 1.26, z], [x, 1.35, z - .21 * sign], .17, .094, 'iron');
  }
  for (const z of [1.83, 3.03]) s.beam([.85, 1.04, z], [1.46, 1.04, z], .15, .19, 'iron');
}

// Folded steel mantles over the green pressure vessel. A split down the
// spine clears the Massline mount, dish, antenna and the deck beacon.
function mantle(s, side, aft) {
  const first = !aft && side > 0 ? .79 : .27;
  const curve = [[first - .025, 1.31], [first, 1.493], [first + .055, 1.551],
    [.94, 1.45], [1.07, 1.39], [1.26, 1.22], [1.44, .984], [1.54, .77], [1.47, .66]];
  const tint = ['black', 'steel', aft && side < 0 ? 'wine' : 'iron', 'ash',
    'black', aft ? 'iron' : 'oil', aft ? 'blade' : 'iron', 'steel'];
  const left = aft ? -4.22 : .08, right = aft ? -2.43 : 1.93;
  function skin(i, x, bevel = 0) {
    const [z, y] = curve[i];
    const sweep = (aft ? -.162 : -.11) * z * z;
    const crown = (aft ? 0 : -.064) + .032 * (right - x);
    return [x + sweep, y + crown - bevel * y, side * z * (1 - bevel)];
  }
  for (let i = 0; i < curve.length - 1; i++) {
    const a = skin(i, left), b = skin(i, right), c = skin(i + 1, right), d = skin(i + 1, left);
    s.face([a, b, c, d], tint[i], [0, 1, side]);
    for (const k of [-1, 1]) {
      const x = k < 0 ? left : right;
      const bevel = x + k * .084, foot = x + k * .111;
      const f = skin(i, bevel, .045), g = skin(i + 1, bevel, .045);
      s.face([k < 0 ? a : b, k < 0 ? d : c, g, f], i === 1 || i === 6 ? 'steel' :
        (k > 0 && !aft ? 'ash' : 'bone'), [k, 0, 0]);
      s.face([f, g, skin(i + 1, foot, .16), skin(i, foot, .16)], 'iron', [k, 0, 0]);
    }
  }
  for (let i = 0; i < 3; i++) {
    const x = left + .29 + i * .37;
    s.beam(skin(5, x + .22), skin(6, x), .13, .081, i === 0 ? 'tooth' : 'steel');
  }
}

function flightFeathers(s, sign) {
  const z = u => sign * u;
  const long = sign < 0;
  // Split the fin into a hooked leading edge, a trailing quill and a
  // short inner knife. The rear gun and the bell openings stay in daylight.
  s.press([[-7.57, .38, z(2.22), .26, .36], [-7.05, .48, z(2.22), .31, .50],
    [-5.47, .47, z(2.22), .35, .49], [-4.69, .38, z(2.22), .17, .21]],
    ['iron', 'oil', 'grille', 'ash', 'iron', 'steel', 'black', 'steel'], ['vent', 'iron']);
  s.press([[-9.33, long ? 2.41 : 2.07, z(3.21), .016, .019], [-7.88, 1.68, z(2.94), .39, .12],
    [-6.58, 1.31, z(2.67), .72, .17], [-5.20, .67, z(2.32), .36, .21], [-4.75, .45, z(2.25), .11, .13]],
    ['oil', 'ash', 'blade', 'steel', 'black', 'bone', 'iron', 'steel']);
  s.press([[-8.99, 1.07, z(3.56), .019, .02], [-7.30, .74, z(3.17), .31, .14],
    [-6.05, .44, z(2.66), .32, .18], [-5.35, .16, z(2.5), .18, .21]], quill);
  s.press([[-8.18, long ? 1.65 : 1.78, z(1.55), .01, .018], [-6.72, 1.05, z(1.81), .26, .14],
    [-5.3, .51, z(1.97), .23, .17]], quill);
  const flank = (x, y, r) => [x, y, z(r)];
  s.face([flank(-7.86, 1.46, 3.07), flank(-6.61, .91, 2.857), flank(-6.61, 1.75, 2.857),
    flank(-7.86, 1.91, 3.07)], 'crow', [0, 0, sign]);
  s.beam(flank(-7.06, .79, 2.94), flank(-6.23, .43, 2.69), .07, .067, 'wick');
  // The handguard on the gun wing doubles as a half-open feather.
  if (long) {
    s.press([[-4.3, .43, -3.52, .01, .02], [-2.41, .10, -3.12, .18, .27],
      [-1.74, .055, -2.88, .11, .17]], beak);
    s.face([[-1.97, .308, -3.1], [-.86, .27, -2.92], [-.86, .27, -1.86], [-1.97, .308, -1.86]], 'crow', Y);
  }
}

function build(donor) {
  const section = new Section(hearseUv);
  bill(section);
  freezer(section);
  for (const sign of [-1, 1]) {
    flightFeathers(section, sign);
    mantle(section, sign, false);
    mantle(section, sign, true);
  }
  const geometry = section.build(donor, 0, donor.name);
  geometry.name = 'Drifter_Blackwing';
  geometry.userData.spacefaceBatchKey = geometry.name;
  return geometry;
}

const hardware = new WeakMap();
export function fitDrifterHearse(root, hull, entity) {
  if (entity?.data?.defId !== 'ship_drifter' || !(entity.isPlayer || entity.data.showFittedGuns)) return;
  const core = hull?.getObjectByName('MOTION_HULL_CORE');
  if (core?.parent?.name !== 'DRIFTER_LOD0_ROOT') return;
  const donor = core.getObjectByName('LOD0_MOTION_HULL_CORE_BrushedMetal');
  if (donor?.material?.userData?.forgeShip !== 'drifter' || !donor.geometry?.index ||
      donor.userData.spacefaceInstanceProxy || donor.geometry.name === 'Drifter_Blackwing') return;
  const source = donor.geometry;
  let fitted = hardware.get(source);
  if (!fitted) {
    fitted = build(donor);
    hardware.set(source, fitted);
    source.addEventListener('dispose', function retire() {
      source.removeEventListener('dispose', retire);
      hardware.delete(source);
      fitted.dispose();
    });
  }
  donor.geometry = fitted;
  donor.material = drifterFinish(donor.material);
}
