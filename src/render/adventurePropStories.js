// Physical finds, from cut-out bulkheads to the shape below Triton.
import * as THREE from 'three';
import { INK, IRON, STEEL, PALE, GOLD, COPPER, BLUE, JADE, RUBY, WINE, ASH } from './adventurePropGeometry.js';

const SIDES = [-1, 1];
const warm = 0xffb457, cool = 0x7ce2ff;

function bulkhead(k) {
  k.plate(IRON, -.03, -.085, .035, 1.66, .26, 1.05, .15);
  k.plate(COPPER, .015, .047, .01, 1.58, .06, .93);
  k.plate(INK, .025, .081, .01, 1.49, .05, .82);
  for (const side of SIDES) {
    k.box(STEEL, -.06, .085, side * .469, 1.26, .074, .044);
    k.box(IRON, side * .52, -.225, .02, .13, .15, 1.12);
    for (const z of [-.308, .324]) k.disc(STEEL, side * .656, .124, z, .033, .031, .026, 6);
  }
  k.box(GOLD, -.82, .025, -.065, .068, .13, .38);
  k.box(INK, -.821, .095, -.11, .068, .017, .07, .22);
  for (let i = 0; i < 3; i++) {
    const z = .07 + i * .077;
    k.strut(i === 1 ? RUBY : COPPER, [.74, -.06, z], [.907 - i * .045, -.23, z + .06], .025, .014);
  }
}

const number = [
  [-.564, -.134, -.418, -.24, -.438, .234], [-.55, .24, -.326, .234],
  [-.238, -.151, -.172, -.23, -.047, -.233, .012, -.166, .009, -.068, -.231, .226, .041, .229],
  [.153, .195, .15, .241],
  [.439, -.242, .274, .083, .588, .073], [.505, -.215, .48, .237],
];

function twelve(k) {
  bulkhead(k);
  // Two cuts per stroke. A burr of bare metal catches the key beside
  // the deeper dark cut, including the slash left by the decimal point.
  for (const path of number) {
    k.stroke(IRON, .118, .075, path);
    k.stroke([4.1, 3.73, 2.74], .133, .047, path, .015);
  }
  k.stroke(STEEL, .119, .012, [-.55, .287, -.38, .283, -.14, .305]);
  k.stroke(ASH, .115, .017, [.31, -.203, .15, -.064]);
}

function juno(k) {
  k.add(new THREE.DodecahedronGeometry(.83).scale(1.09, .49, .86), ASH, 0, -.11, 0);
  k.plate(INK, 0, .188, -.016, 1.27, .165, .82, .18, -.07);
  for (const path of [[-.52, -.24, -.17, -.253], [-.255, -.24, -.27, .034, -.36, .144, -.5, .08],
    [-.112, .072, -.106, .124], [.387, -.216, .178, -.25, .079, -.125, .086, .036, .196, .112, .39, .045],
    [.49, .04, .492, .09]]) k.stroke(GOLD, .292, .052, path);
}

function initials(k) {
  for (const path of [[-.265, .27, -.16, .27], [-.212, .218, -.212, .317],
    [-.07, .205, -.018, .267, .033, .195], [-.018, .267, -.019, .316],
    [.098, .2, .075, .3, .159, .286, .177, .184, .098, .2], [.247, .17, .235, .27, .318, .253, .33, .161]]) {
    k.stroke(PALE, .295, .022, path);
  }
}

function fridge(k) {
  k.plate(IRON, 0, -.07, 0, .92, .72, 1.54, .108);
  k.plate(PALE, 0, .31, .255, .907, .19, 1.002, .079);
  k.plate(PALE, 0, .31, -.525, .907, .19, .445, .079);
  for (const [z, length] of [[.017, .364], [-.479, .219]]) {
    for (const s of SIDES) k.box(IRON, -.348, .452, z + length * .39 * s, .053, .13, .054);
    k.box(STEEL, -.348, .509, z, .056, .052, length);
  }
  k.box(BLUE, .188, .418, -.477, .245, .023, .067);
  // A curling photo under the red magnet. The enamel is intact where
  // somebody lifted the old tape off the freezer door.
  k.box(STEEL, -.067, .417, .13, .291, .021, .369, .17);
  k.box(INK, -.06, .433, .106, .236, .015, .241, .17);
  k.box(RUBY, -.12, .447, -.059, .136, .033, .135, -.26);
  k.box(GOLD, .218, .419, .316, .127, .023, .193, .19);
  for (let i = 0; i < 6; ++i) k.box(INK, -.3 + i * .12, -.08, .775, .044, .24, .031);
}

function sofa(k) {
  k.plate(IRON, 0, -.29, 0, 1.59, .14, .77, .08);
  k.plate(WINE, 0, -.15, .036, 1.66, .211, .79, .077);
  for (const side of SIDES) {
    k.plate([1.88, .206, .09], side * .33, .002, .088, .618, .169, .591, .061);
    k.plate(WINE, side * .736, .04, .02, .184, .411, .75, .071);
    k.box(WINE, side * .321, .12, -.293, .632, .563, .213, 0, -.17);
    for (const x of [.19, .44]) k.disc(COPPER, side * x, .104, .08, .031, .044, .029, 6);
    for (const z of [-.281, .314]) {
      k.disc(IRON, side * .676, -.394, z, .083, .169, .077, 8);
      k.disc(GOLD, side * .676, -.469, z, .095, .033, .091, 6);
    }
  }
  k.box(GOLD, .47, .114, .23, .168, .016, .051, .38);
}

function standingLamp(k) {
  k.disc(IRON, 0, -.76, 0, .414, .129, .31);
  k.disc(COPPER, 0, -.676, 0, .21, .113, .088);
  k.disc(STEEL, 0, -.049, 0, .035, 1.241);
  k.disc(GOLD, 0, .433, 0, .56, .48, .29, 10);
  k.disc(COPPER, 0, .218, 0, .577, .048, .556, 10);
  k.disc(INK, 0, .68, 0, .267, .029);
  k.strut(GOLD, [.24, .36, .175], [.24, -.02, .175], .018);
}

function shelter(k) {
  k.plate(IRON, 0, -.36, 0, 1.6, .12, .824);
  for (const side of SIDES) {
    for (const z of [-.28, .22]) k.box(STEEL, side * .706, .034, z, .048, .825, .066);
    k.box(BLUE, side * .7, -.116, -.034, .047, .289, .52);
    k.box(IRON, side * .399, -.227, -.102, .054, .251, .189);
  }
  k.box(IRON, 0, -.016, -.322, 1.375, .643, .068);
  k.box(GOLD, 0, -.09, -.082, 1.18, .071, .275);
  k.box(PALE, -.356, .134, -.271, .336, .3, .051);
  k.plate(BLUE, -.06, .453, -.09, 1.631, .119, .62);
  k.box(PALE, -.063, .438, .233, 1.49, .052, .021);
  // A slanted route stripe, broken where one roof panel was replaced.
  k.stroke(PALE, .519, .057, [-.722, .119, -.581, -.282]);
  k.stroke(PALE, .519, .057, [-.554, .119, -.402, -.282]);
  k.box(IRON, -.216, .521, -.084, .201, .028, .546);
  k.disc(GOLD, .58, .539, -.077, .175, .05);
  k.box(INK, .58, .576, -.077, .182, .033, .051);
}

function numberStation(k, broken) {
  k.disc(IRON, 0, -.14, 0, .398, .446, .29, 8);
  k.disc(STEEL, 0, .086, 0, .271, .21, .505, 14);
  k.disc(INK, 0, .199, 0, .466, .04, .438, 14);
  k.hoop(broken ? WINE : COPPER, 0, .228, 0, .458, .028);
  for (const s of SIDES) {
    k.box(IRON, s * .596, -.118, 0, .664, .084, .085);
    for (let i = -1; i <= (broken && s < 0 ? -1 : 1); i++) {
      k.box(broken ? ASH : BLUE, s * .732, -.052, i * .23, .333, .054, .197);
      k.box(STEEL, s * .73, -.012, i * .23, .025, .031, .197);
    }
    k.strut(STEEL, [s * .375, .218, -.094], [0, .487, 0], .017);
  }
  k.strut(IRON, [0, -.134, -.318], [.096, .01, -.891], .046, .028);
  k.strut(GOLD, [-.13, .015, -.811], [.28, .015, -.811], .026);
  k.disc(IRON, 0, .434, 0, .075, .16);
}

function wick(k) {
  k.plate(ASH, 0, -.111, .045, 1.74, .29, .93, .23);
  k.plate(IRON, -.041, .061, -.064, 1.631, .154, .604, .111);
  k.box(INK, 0, .157, -.045, 1.49, .084, .304);
  for (let i = 0; i <= 12; ++i) k.box(STEEL, -.72 + i * .12, .225, -.045, .03, .089, .321);
  for (const s of SIDES) k.box(COPPER, 0, .214, -.045 + s * .165, 1.511, .073, .062);
  for (let i = 0; i < 5; ++i) {
    const x = -.523 + i * .255;
    k.strut(IRON, [x, .013, .225], [x + .116, -.078, .51 + (i % 3) * .074], .108, .047);
  }
}

function backInFive(k) {
  k.plate(IRON, 0, -.127, 0, 1.681, .421, .981, .151);
  k.plate(JADE, 0, .09, .021, 1.508, .114, .815);
  k.plate(INK, 0, .157, .019, 1.374, .085, .754);
  for (const s of SIDES) {
    k.box(GOLD, s * .555, .207, -.102, .091, .052, .421);
    k.box(STEEL, s * .42, .194, .323, .246, .053, .045);
  }
  k.box(COPPER, 0, .21, -.369, 1.104, .076, .07);
}

function sign(k) {
  k.plate(PALE, 0, 0, 0, .794, .06, .547, .04);
  k.stroke(INK, .045, .06, [.161, -.192, -.156, -.192, -.169, -.015, .125, -.015, .169, .052,
    .145, .161, .078, .187, -.152, .188]);
  // The reverse carries a hand-painted fish, revealed by the ending.
  k.stroke(BLUE, -.047, .057, [-.303, 0, -.105, .131, .141, .007, .297, .13, .293, -.139,
    .141, .007, -.11, -.126, -.303, 0]);
}

function bell(k) {
  // Cast the mouth and the inner return separately. The clapper hangs
  // all the way back to the crown and still reads from straight above.
  function cast(paint, profile) {
    const g = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), 16);
    k.add(g.rotateX(Math.PI / 2), paint, 0, 0, 0);
  }
  cast(GOLD, [[0, -.507], [.189, -.482], [.265, -.236], [.335, .142], [.48, .36], [.56, .45]]);
  cast(COPPER, [[.56, .45], [.584, .515], [.505, .515]]);
  cast([.55, .167, .045], [[.505, .515], [.391, .353], [.247, .099], [.18, -.259], [0, -.36]]);
  k.strut(COPPER, [0, 0, -.366], [0, 0, .73], .045);
  k.strut(STEEL, [0, 0, .67], [0, 0, .804], .12, .079, 9);
  k.box(IRON, 0, 0, -.534, .942, .172, .128);
  k.hoop(STEEL, 0, 0, -.703, .157, .038, false, 10);
  for (const s of SIDES) k.box(STEEL, .397 * s, .017, -.535, .064, .222, .179);
}

function bellCrack(k) {
  const points = [[-.143, .57, .525], [-.127, .536, .434], [-.065, .45, .319],
    [-.11, .393, .262], [-.061, .343, .153], [-.095, .301, .012]];
  for (let i = 1; i < points.length; i++) k.strut(INK, points[i - 1], points[i], .025, .018, 4);
}

function foundryBell(k) {
  bell(k);
  // Square lifting ears from the casting line. Keep the movable crack
  // clear of the dark iron cheeks and their two worn brass keepers.
  for (const side of SIDES) {
    k.box(IRON, side * .32, 0, -.341, .104, .168, .393);
    k.box(GOLD, side * .32, .104, -.25, .119, .054, .067);
  }
}

function castBell(name, body = bell) {
  return { name, body, pitch: -.31, detail: bellCrack,
    pose: (m, d) => { m.scale.setScalar(d.bellCracked ? 1 : .001); } };
}

function lightCage(k, tall = false) {
  k.disc(IRON, 0, -.199, 0, .328, .426, .499, 10);
  k.disc(INK, 0, -.097, 0, .504, .079, .532, 10);
  k.disc(STEEL, 0, -.037, 0, .528, .054, .458, 10);
  k.disc(tall ? JADE : COPPER, 0, .112, 0, .414, .234, .372, 8);
  k.disc(INK, 0, .24, 0, .311, .085);
  for (const s of SIDES) {
    k.strut(IRON, [s * .336, -.171, 0], [s * .739, -.171, 0], .197, .096);
    k.strut(STEEL, [s * .34, .12, .196], [s * .252, .509, .163], .032);
    if (tall) {
      // A chain buoy has forked keepers for a line on either side.
      for (const z of [-.21, .21]) k.box(JADE, s * .746, -.144, z, .106, .146, .161);
    }
    k.box(STEEL, s * .746, -.173, 0, .079, .249, .367);
    k.strut(STEEL, [s * .34, .12, -.196], [s * .252, .509, -.163], .032);
  }
  k.hoop(GOLD, 0, .496, 0, .31, .037, false, 12);
  k.strut(COPPER, [0, -.254, -.382], [0, -.254, -.668], .09);
  k.hoop(STEEL, 0, -.254, -.714, .126, .034, false, 9);
}

function vigil(k) {
  lightCage(k);
  // Oda tied two strips of cloth to one side of the lamp. They stay
  // on the cage after the light goes out.
  k.stroke(WINE, -.034, .11, [.745, .069, .599, .364, .672, .647], .044);
  k.stroke(RUBY, -.057, .086, [.749, .118, .741, .31, .713, .464], .04);
}

function lighthouse(k) {
  k.disc(IRON, 0, -.605, 0, .624, .338, .452, 10);
  k.disc(PALE, 0, -.278, 0, .424, .351, .338, 10);
  k.disc(RUBY, 0, .011, 0, .348, .268, .292, 10);
  k.disc(PALE, 0, .249, 0, .291, .246, .257, 10);
  k.disc(IRON, 0, .384, 0, .484, .075, .463, 12);
  k.disc(INK, 0, .505, 0, .227, .219);
  k.hoop(GOLD, 0, .42, 0, .432, .029);
  for (const s of SIDES) k.strut(COPPER, [0, -.607, s * .346], [0, -.72, s * .763], .144, .083);
}

function leviathan(k) {
  // A low, unfinished outline seen through the gas. Both the long fins
  // and the paired, broken trails of armour fold back from a blunt prow.
  const hide = [.089, .176, .237], ridge = [.205, .392, .444];
  const profile = [[.001, -.751], [.061, -.63], [.094, -.466], [.156, -.228], [.23, .167],
    [.233, .429], [.205, .624], [.148, .762], [.054, .823], [.001, .823]];
  k.add(new THREE.LatheGeometry(profile.map(([r, x]) => new THREE.Vector2(r, x)), 12)
    .rotateZ(-Math.PI / 2).scale(1, .84, 1.25), hide, 0, 0, 0);
  for (const s of SIDES) {
    for (let i = 0; i < 5; ++i) {
      const x = .49 - i * .133;
      k.strut(ridge, [x, .195 - i * .007, s * .053], [x - .095, .051, s * (.304 - i * .021)], .022, .012, 5);
    }
    for (let i = 0; i < 3; ++i) {
      const x = .388 - i * .163;
      k.add(new THREE.OctahedronGeometry(1).scale(.384 - i * .048, .051, .101 - i * .019)
        .rotateY(s * .695), hide, x - .26, -.07, s * (.401 - i * .049));
    }
    k.strut(hide, [-.538, .011, s * .044], [-.879, -.012, s * .19], .048, .012);
    k.strut(hide, [-.879, -.012, s * .19], [-.94, .06, s * .23], .013, .005);
    k.strut(hide, [.623, .018, s * .133], [.92, -.049, s * .162], .083, .006);
    k.strut([.415, .761, .697], [.593, .132, s * .166], [.714, .077, s * .181], .013, .006);
  }
}

function lamp(name, flag, tint, body = lightCage) {
  return { name, body, glow: tint, detail: k => k.disc(PALE, 0, .384, 0, .205, .211, .225),
    pose: (m, d) => { m.position.y = flag && !d[flag] ? -.31 : 0; } };
}

export const storyProps = {
  pl16Mark: { name: 'Scratched bulkhead 12.4', body: twelve, pitch: .34 },
  pl20JCMark: { name: 'Juno scorch mark', body: juno, pitch: .29, detail: initials,
    pose: (m, d) => { m.position.y = d.scanLabel === 'J.C. + you' ? 0 : -.15; } },
  isTheFridge: { name: 'Enamel icebox', body: fridge, pitch: .23 },
  isTheSofa: { name: 'Bolted settee', body: sofa, pitch: .29 },
  isTheSofaLamp: { name: 'Reading lamp', body: standingLamp, glow: warm,
    detail: k => k.disc(PALE, 0, .703, 0, .186, .037) },
  pl18BusShelter: { name: 'Triton bus stop', body: shelter, pitch: .32, glow: warm,
    detail: k => k.box(PALE, 0, .396, .225, 1.068, .049, .055) },
  pl13OrcusBeacon: { name: 'Orcus number transmitter', body: k => numberStation(k, false), glow: cool,
    detail: k => k.disc(PALE, 0, .529, 0, .106, .107, .085),
    pose: (m, d) => { m.position.y = d.blinkOn ? 0 : -.49; } },
  pl13SednaSecondBeacon: { name: 'Sedna echo receiver', body: k => numberStation(k, true), glow: 0x9d98ff,
    detail: k => k.disc(PALE, 0, .524, 0, .058, .06) },
  pl19TwinBell: castBell('Service mouth bell'),
  jobCeresBell: castBell('Ceres foundry bell', foundryBell),
  pl21Lamp: lamp('Crescent lane lamp', 'lit', warm),
  pl21DarkLamp: lamp('Crescent spare lamp', 'lit', warm),
  pl81Buoy: lamp('Sedna chain lamp', 'lit', cool, k => lightCage(k, true)),
  pl81SpareBuoy: lamp('Loose Sedna lamp', 'lit', cool, k => lightCage(k, true)),
  pl82Vigil: lamp('Oda’s vigil light', 'lit', warm, vigil),
  pl82SpareLamp: lamp('Vigil spare', null, warm),
  pl34WicksScar: { name: 'Wick’s relief windows', body: wick, pitch: .25, glow: warm,
    detail: k => k.box(PALE, .72, .217, -.045, 1.44, .033, .236),
    pose: (m, d) => {
      const count = Math.max(0, Math.min(12, d.litWindows || 0));
      m.position.set(-.72, count ? 0 : -.13, 0);
      m.scale.x = count ? count / 12 : .001;
    } },
  pl76Lighthouse: { name: 'Veil rotating lantern', body: lighthouse, glow: cool,
    detail: k => k.strut(PALE, [.045, .557, 0], [.572, .557, 0], .09, .178, 10),
    pose: (m, d, t) => { m.rotation.y = -t * Math.PI / 12; } },
  pl96Leviathan: { name: 'Triton submerged mass', body: leviathan, depth: -1.56 },
  pl99Sign: { name: 'Helios berth window', body: backInFive, pitch: .41, detail: sign,
    pose: (m, d) => { m.position.y = .237; m.rotation.x = d.scanLabel === 'Gone fishing' ? Math.PI : 0; } },
};
