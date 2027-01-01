// Small physical jobs have no packaged scenery. Reuse salvage fittings,
// while giving each clue its own outline, exposed contents or working face.
import * as THREE from 'three';
import { INK, IRON, STEEL, PALE, GOLD, COPPER, RUBY, BLUE, JADE, MOSS, WINE, ASH } from './adventurePropGeometry.js';

const sides = [-1, 1];
const warm = 0xff8c3f;

function hold(k, paint, lid = true) {
  k.plate(IRON, 0, -.04, 0, 1.51, .718, 1.05, .11);
  k.box(INK, 0, .32, 0, 1.38, .045, .89);
  for (const s of sides) {
    k.box(paint, 0, -.052, s * .539, 1.336, .462, .062);
    k.box(STEEL, 0, .302, s * .516, 1.394, .088, .089);
    k.box(INK, 0, -.321, s * .532, 1.239, .073, .072);
    for (const x of [-.644, .644]) k.box(STEEL, x, -.016, s * .523, .094, .714, .114);
    for (let i = -2; i <= 2; i++) k.box(IRON, .205 * i, -.059, s * .574, .055, .374, .041);
  }
  if (lid) lidPanel(k, paint);
}

function lidPanel(k, paint) {
  k.plate(paint, 0, .365, 0, 1.333, .084, .84, .045);
  for (const s of sides) {
    k.box(IRON, -.034, .411, s * .266, .88, .021, .061);
    k.box(STEEL, s * .565, .43, .007, .067, .059, .652);
    k.box(PALE, s * .554, .462, .129, .075, .019, .109);
  }
  k.box(INK, .283, .421, .054, .277, .031, .232);
  for (let i = 0; i < 3; ++i) k.box(PALE, .221 + i * .06, .444, .059, .029, .025, .159);
}

function straps(k, paint) {
  for (const x of [-.366, .366]) {
    k.box(paint, x, .47, 0, .108, .054, 1.199);
    for (const s of sides) k.box(paint, x, .039, s * .589, .108, .846, .056);
    k.box(IRON, x, .513, .23, .161, .048, .159);
    k.box(STEEL, x, .545, .234, .095, .023, .083);
  }
}

function crate(name, paint, belt) {
  return { name, body: k => { hold(k, paint); if (belt) straps(k, belt); } };
}

function poles(k, paint, coupling, load = '') {
  k.plate(IRON, 0, -.28, 0, 1.448, .22, .997);
  for (const s of sides) {
    k.box(STEEL, 0, -.12, s * .471, 1.462, .136, .086);
    k.box(COPPER, s * .582, .013, .011, .115, .529, .763);
    if (coupling) k.strut(IRON, [s * .717, -.225, 0], [s * .947, -.225, 0], .113);
  }
  for (let i = -1; i <= 1; i++) {
    // The scrap yard keeps the cradle, even when no two offcuts match.
    const off = i * (load === 'slipped' ? .172 : .064), z = i * .281;
    const end = .756 + off - (load === 'offcuts' ? .18 * (1 - i) : 0);
    const tint = load === 'offcuts' && i === -1 ? COPPER : i ? paint : STEEL;
    k.strut(tint, [-.768 + off, .091, z], [end, .091, z], .154, .154, 9);
    k.strut(INK, [end - .007, .091, z], [end + .012, .091, z], .103);
  }
  if (load === 'overloaded') {
    // A fourth billet rides high in the saddle between two others.
    k.strut(COPPER, [-.738, .333, .14], [.678, .333, .14], .135, .135, 8);
    for (const side of sides) {
      const x = side * .424;
      k.stroke(GOLD, .475, .091, [x, -.015, x, .3], .047);
      k.strut(GOLD, [x, .466, -.012], [x, .232, -.381], .041, .041, 4);
      k.strut(GOLD, [x, .466, .293], [x, .219, .426], .041, .041, 4);
    }
  } else {
    for (const s of sides) k.box(GOLD, s * .424, .265, 0, .089, .056, .9,
      load === 'slipped' && s > 0 ? -.31 : 0);
  }
  if (load === 'sling') {
    for (const s of sides) k.strut(IRON, [s * .424, .279, 0], [0, .628, 0], .043);
    k.hoop(COPPER, 0, .712, 0, .108, .029, true, 10);
  }
}

function plate(k, paint) {
  k.plate(INK, 0, -.062, .007, 1.63, .196, .998);
  k.plate(STEEL, 0, .057, .005, 1.577, .068, 1.034, .145);
  k.plate(paint, 0, .107, 0, 1.406, .074, .824, .098);
  for (const s of sides) {
    k.box(IRON, .691 * s, .149, 0, .119, .087, .537);
    k.box(GOLD, .696 * s, .204, -.076, .123, .028, .081);
    for (const x of [-.581, 0, .58]) k.disc(IRON, x, .129, .426 * s, .045, .085, .036, 6);
  }
}

function molten(k) {
  k.plate(PALE, 0, .155, 0, 1.221, .023, .678);
  k.stroke(PALE, .165, .049, [-.547, .133, -.629, .231, -.673, .244]);
}

function pourMould(k, paint) {
  plate(k, paint);
  // Cooling islands along the lip leave the uneven pour visible between
  // them. They stay attached to the mould as the live core contracts.
  for (const s of sides) {
    k.box(IRON, s * .534, .177, .169 * s, .236, .058, .097, -.303);
    k.stroke(COPPER, .175, .051, [s * .318, -.394, s * .245, -.242, s * .077, -.198]);
    k.stroke(WINE, .174, .04, [s * .166, .404, s * .24, .212, s * .285, .182]);
    k.box(INK, .374 * s, .181, .279, .071, .044, .103, .47);
  }
}

function switchBase(k) {
  k.plate(IRON, 0, -.11, 0, 1.335, .339, .943);
  k.disc(STEEL, 0, .074, 0, .394, .08);
  k.disc(INK, 0, .115, 0, .325, .063);
  for (const s of sides) {
    k.box(GOLD, .593 * s, .058, 0, .127, .087, .524);
    k.box(IRON, s * .467, -.295, 0, .157, .121, 1.315);
    k.box(STEEL, s * .462, -.289, .65, .232, .189, .109);
  }
}

function lever(k, paint) {
  k.disc(COPPER, 0, .169, 0, .15, .134);
  k.strut(STEEL, [0, .196, 0], [.383, .234, -.462], .065);
  k.plate(paint, .416, .264, -.498, .51, .151, .381, .073, .7);
  k.box(PALE, .447, .342, -.527, .304, .035, .066, .7);
}

function vault(k, paint) {
  k.disc(IRON, 0, -.131, 0, .893, .427, .801, 10);
  k.disc(INK, 0, .1, 0, .686, .056, .703, 16);
  k.hoop(STEEL, 0, .126, 0, .748, .051);
  k.strut(COPPER, [-.21, .169, -.637], [.21, .169, -.637], .077, .077, 8);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    k.box(paint, Math.cos(a) * .812, .052, Math.sin(a) * .812, .226, .295, .194, a);
    k.box(INK, Math.cos(a) * .832, .201, Math.sin(a) * .832, .081, .027, .199, a);
  }
}

function vaultLeaf(k) {
  k.disc(STEEL, 0, .182, 0, .668, .107, .616, 12);
  k.disc(IRON, 0, .239, 0, .47, .044);
  k.hoop(COPPER, 0, .308, 0, .271, .039, false, 12);
  for (let i = 0; i < 3; ++i) k.box(GOLD, 0, .296, 0, .759, .066, .043, i * Math.PI / 3);
  k.disc(INK, 0, .321, 0, .136, .098, .093, 8);
}

function hatch(name, paint) {
  return { name, body: k => vault(k, paint), detail: vaultLeaf, pose: (m, d) => {
    // Keep the rear edge pinned to its hinge while the mouth opens.
    const a = d.sealed === false ? -1.16 : 0;
    m.rotation.x = a;
    m.position.set(0, .18 * (1 - Math.cos(a)) - .61 * Math.sin(a), -.61 * (1 - Math.cos(a)) - .18 * Math.sin(a));
  } };
}

function boot(k, jaw, load = 'tow') {
  // The shoe is open between the jaws. The ram runs back into the
  // heel, where the tow eye passes through a pair of cheek plates.
  k.plate(IRON, -.233, -.086, 0, .87, .377, .71, .218);
  k.hoop(STEEL, -.698, .008, 0, .208, .061, false, 12);
  for (const s of sides) {
    const z = s * .346;
    k.plate(jaw, .259, .032, z, 1.008, .415, .205, .089, s * .094);
    k.strut(IRON, [-.521, .023, s * .14], [-.058, .023, z], .119, .154);
    k.disc(INK, -.084, .25, s * .31, .114, .057, .105, 8);
    k.disc(STEEL, -.084, .297, s * .31, .063, .054, .057, 6);
    k.box(INK, .546, .096, s * .267, .231, .298, .079, s * .094);
    k.box(PALE, .424, .248, s * .362, .057, .023, .202, s * .094);
  }
  k.strut(STEEL, [-.54, .147, 0], [.198, .147, 0], .072);
  k.strut(INK, [-.524, .147, 0], [-.2, .147, 0], .111, .122, 8);
  if (load === 'mount') {
    // A worn annular engine seat, still bolted in.
    k.disc(IRON, .275, .075, 0, .309, .133, .272);
    k.hoop(COPPER, .275, .172, 0, .204, .053, false, 10);
  } else if (load === 'tow') {
    k.plate(STEEL, .225, .125, 0, .115, .245, .512, .045);
    k.box(GOLD, .227, .253, 0, .118, .026, .196);
  }
}

function relic(k, paint) {
  k.plate(IRON, 0, -.357, 0, 1.303, .143, 1.107);
  k.add(new THREE.OctahedronGeometry(.49).scale(1.21, .79, .91), paint, 0, .061, 0);
  for (const s of sides) {
    k.box(STEEL, 0, .42, s * .445, 1.117, .071, .054);
    k.box(COPPER, s * .535, .414, 0, .072, .078, .947);
    for (const z of [-.449, .449]) k.box(GOLD, s * .541, .021, z, .116, .889, .109);
  }
  for (let i = -1; i <= 1; i++) k.hoop(COPPER, 0, .026, i * .159, .459 - .052 * Math.abs(i), .027, true, 10);
}

// A cut-down tug. The forward hull and cockpit can be entirely missing
// while the exposed keel, port nacelle and paint remain recognisable.
function skiff(k, port, starboard, wreck = false, rig = '') {
  k.plate(IRON, 0, -.075, .129, .672, .271, 1.092, .118);
  for (const s of sides) {
    const paint = s < 0 ? port : starboard;
    k.box(STEEL, s * .193, -.033, -.266, .073, .133, 1.012);
    k.box(IRON, s * .426, -.02, .168, .514, .152, .336, s * .38);
    if (wreck && s > 0) {
      k.strut(COPPER, [.46, .015, .136], [.643, .192, .258], .051, .033);
      k.strut(INK, [.541, .013, .141], [.732, .001, .105], .091, .039);
      continue;
    }
    k.plate(paint, .503 * s, .068, .151, .239, .206, .696, .1, s * .11);
    k.strut(IRON, [.458 * s, .064, .46], [.458 * s, .064, .702], .106, .139, 8);
    k.strut(INK, [.458 * s, .064, .7], [.458 * s, .064, .715], .102);
    k.box(STEEL, s * .519, .182, .064, .208, .027, .065);
    if (rig === 'racer') {
      k.plate(paint, s * .669, .025, .223, .136, .105, .735, .059, -.492 * s);
      k.box(IRON, s * .646, .093, .196, .117, .042, .143, -.492 * s);
    } else if (rig === 'coldburn') {
      // Rey has fitted a broad split tail. Only the port half has its
      // racing stripe. Keep the unpainted return bright on the other fin.
      k.plate(paint, s * .626, .054, .451, .314, .102, .422, .103, .52 * s);
      k.box(s < 0 ? PALE : STEEL, s * .679, .119, .364, .265, .025, .052, .52 * s);
    } else if (rig === 'cutter') {
      // Vane's swept rails pinch in around the long forward knife.
      k.strut(paint, [s * .487, .054, -.021], [s * .195, .08, -.686], .104, .031, 5);
    } else if (rig === 'listen') {
      // On the unmarked Orcus boat only a narrow lens breaks the shutter.
      k.box(IRON, .493 * s, .207, .089, .155, .06, .368, s * .11);
      k.box(INK, .493 * s, .244, .089, .102, .026, .304, s * .11);
    } else if (rig === 'hauler') {
      k.plate(paint, s * .634, .116, .007, .322, .325, .833, .04);
      for (const z of [-.22, .22]) k.box(GOLD, .633 * s, .299, z, .333, .06, .068);
    }
  }
  if (wreck) {
    for (let i = 0; i < 5; i++) k.box(i === 3 ? COPPER : STEEL, 0, .094, -.578 + i * .217, .466, .086, .058, -.083 * i);
    k.box(ASH, -.1, .132, .301, .441, .076, .28, -.31);
    if (rig === 'chop') {
      // Clean extraction. The crew left the two halves of the clamp open.
      for (const z of [-.47, -.18]) {
        k.box(INK, .323, .048, z, .334, .13, .122);
        k.box(GOLD, .455, .14, z, .081, .102, .124);
      }
    } else if (rig === 'snag') {
      k.strut(STEEL, [-.52, .135, .137], [-.8, .253, -.393], .066, .036);
      k.strut(COPPER, [-.8, .253, -.393], [-.662, .157, -.565], .042, .021);
    } else if (rig === 'frame') {
      k.box(IRON, .435, -.028, .351, .137, .175, .721, .35);
      k.box(GOLD, .428, .081, .327, .142, .052, .089, .35);
    } else if (rig === 'dent') {
      k.plate(ASH, .13, .128, .127, .384, .117, .572, .08, .53);
      k.box(STEEL, .157, .196, .076, .368, .036, .054, .53);
    }
    k.strut(INK, [-.22, .02, -.502], [-.38, -.154, -.79], .056, .022);
  } else {
    k.strut(port, [0, .022, .482], [0, .041, -.896], .307, .095, 7);
    k.plate(INK, 0, .251, -.217, .278, .158, .466, .117);
    k.box(starboard, 0, .291, .134, .321, .072, .253);
    k.box(STEEL, 0, .34, -.04, .245, .024, .048);
    if (rig === 'listen') {
      k.box(IRON, 0, .345, -.283, .221, .05, .139);
      k.box(BLUE, -.033, .368, -.326, .091, .013, .021);
    } else {
      k.box(BLUE, .014, .339, -.342, .177, .021, .033);
    }
    k.box(INK, 0, .311, .364, .325, .053, .18);
    for (let i = -1; i <= 1; i++) k.box(IRON, 0, .34, .365 + i * .048, .246, .029, .022);
  }
}

function kite(k) {
  k.add(new THREE.OctahedronGeometry(.91).scale(.693, .105, 1), RUBY, 0, 0, 0);
  k.box(GOLD, 0, .092, 0, .052, .072, 1.811);
  k.box(PALE, 0, .128, 0, 1.31, .047, .051);
  for (const s of sides) k.stroke(GOLD, .091, .048, [0, -.675, s * .457, 0, .017, .664]);
  k.strut(COPPER, [.012, .018, .71], [.238, -.06, .93], .022);
}

function stall(k) {
  k.plate(IRON, 0, -.379, 0, 1.535, .158, .906);
  k.plate(JADE, 0, -.157, .317, 1.331, .289, .242);
  k.box(STEEL, 0, -.005, .316, 1.416, .047, .326);
  for (const s of sides) {
    k.box(COPPER, s * .694, .012, -.241, .072, .867, .073);
    k.box(STEEL, s * .69, .39, .017, .074, .097, .629);
  }
  for (let i = 0; i < 7; ++i) k.box(i % 2 ? PALE : JADE, (i - 3) * .212, .422, -.116, .209, .089, .691, 0, .18);
  for (let i = 0; i < 4; ++i) k.disc(i % 2 ? GOLD : WINE, (i - 2) * .173, .096, .338, .076, .197, .057, 7);
}

function scale(k) {
  k.plate(IRON, 0, -.316, 0, 1.518, .195, .793);
  k.disc(COPPER, 0, -.142, 0, .219, .325, .098);
  k.plate(INK, 0, -.178, .414, .746, .151, .317);
  for (let i = -2; i <= 2; i++) k.box(i === 2 ? RUBY : PALE, .112 * i, -.086, .406, .031, .028, .083);
}

export const missionProps = {
  heistNinthDoor: hatch('Ninth Mouth seal', GOLD),
  heistHeavyCrate: { name: 'Weight-thread reliquary', body: k => relic(k, INK) },
  heistVanesHull: { name: 'Vane’s fast cutter', body: k => skiff(k, WINE, GOLD, false, 'cutter') },
  heistWarshipPlate: { name: 'Warship armour cast', body: k => pourMould(k, WINE), detail: molten, glow: warm },
  heistStringLead: { name: 'Locked freight head', body: k => poles(k, BLUE, true),
    detail: k => { for (const s of sides) k.box(RUBY, s * .686, .059, .009, .112, .58, .877); },
    pose: (m, d) => { m.position.y = d.trackLocked === false ? -.566 : 0; } },
  jobBellLoad: { name: 'Runaway billet sled', body: k => poles(k, COPPER, false) },
  jobCradle: { name: 'Family tow cradle', body: k => boot(k, BLUE) },
  jobTrenchPatch: { name: 'Trench patch', body: k => plate(k, PALE) },
  jobTrainCar: { name: 'String coupler car', body: k => poles(k, MOSS, true) },
  jobAnselCrate: { name: 'Ansel supplies', body: k => {
    hold(k, PALE);
    for (const a of [0, Math.PI / 2]) k.box(JADE, -.188, .436, 0, .307, .031, .096, a);
  } },
  jobSidingSwitch: { name: 'Siding points', body: k => { switchBase(k); lever(k, GOLD); } },
  jobHotPlate: { name: 'Hot-cut plate', body: k => pourMould(k, ASH), detail: molten, glow: 0xffad52,
    pose: (m, d) => {
      const heat = Math.max(0, Math.min(1, d.workingHeat ?? 1));
      m.scale.x = m.scale.z = Math.sqrt(heat) || .001;
      m.position.y = heat ? 0 : -.13;
    } },
  jobChopHull: { name: 'Stripped tug', body: k => skiff(k, MOSS, INK, true, 'chop') },
  jobChopPart: { name: 'Loose engine mount', body: k => boot(k, ASH, 'mount') },
  jobBlueCrate: crate('Tethys blue band', STEEL, BLUE),
  jobSwitchPaddle: { name: 'Red track paddle', body: k => { switchBase(k); lever(k, RUBY); } },
  tumblerPrototype: { name: 'Tumbler prototype', body: k => relic(k, JADE) },
  tumblerVault: hatch('Tumbler vault', WINE),
  tumblerVaultClamp: { name: 'Tumbler locking dog', body: k => boot(k, GOLD, 'lock'),
    detail: k => k.strut(RUBY, [.584, .161, -.472], [.584, .161, .472], .061),
    pose: (m, d) => { m.position.z = d.bolted === false ? .584 : 0; } },
  pl77Kite: { name: 'Scar kite', body: kite,
    detail: k => { for (const s of sides) k.strut(PALE, [s * .53, .11, 0], [.03, .37, .647], .017); },
    pose: (m, d) => { m.rotation.x = d.tetherIntact === false ? .53 : 0; } },
  pl78Stall: { name: 'Kepler folding stall', body: stall, pitch: .31,
    detail: k => { for (let i = 0; i < 6; i++) k.box(i === 5 ? GOLD : IRON, 0, -.034 - i * .069, 0, 1.341, .063, .057); },
    pose: (m, d) => { m.position.set(0, .374, .257); m.rotation.x = d.foldedShut ? 0 : d.heldOpen ? 1.56 : 1.212; } },
  pl80Scale: { name: 'Nereid balance', body: scale, pitch: .31,
    detail: k => { for (const s of sides) {
      k.box(STEEL, s * .363, .038, 0, .773, .082, .093);
      k.disc(s < 0 ? GOLD : BLUE, s * .512, .116, 0, .321, .119, .356);
      k.disc(IRON, s * .512, .184, 0, .286, .024);
    } },
    pose: (m, d) => { m.rotation.z = d.readingTipped ? -.323 : 0; } },
  pl95RoofBox: { name: 'Roof cargo', body: k => hold(k, JADE), detail: k => straps(k, GOLD),
    pose: (m, d) => { m.scale.setScalar(d.strapped === false ? .001 : 1); } },
};

function pressurePod(k, paint) {
  k.strut(IRON, [0, 0, -.759], [0, 0, .536], .439, .463, 10);
  k.strut(paint, [0, 0, -.913], [0, 0, -.529], .231, .476, 10);
  k.strut(paint, [0, 0, .453], [0, 0, .826], .502, .291, 10);
  k.strut(STEEL, [0, 0, .801], [0, 0, .904], .298, .327, 10);
  for (const s of sides) {
    k.strut(INK, [0, 0, s * .452], [0, 0, s * .534], .48, .488, 10);
    k.plate(paint, s * .423, 0, 0, .13, .262, .931, .055);
    k.strut(STEEL, [s * .317, .285, -.551], [s * .317, .285, .509], .04);
  }
  k.strut(INK, [0, 0, .896], [0, 0, .915], .25, .234, 10);
  k.disc(STEEL, 0, .429, -.102, .28, .12);
  k.disc(INK, 0, .491, -.102, .224, .025);
  k.box(BLUE, -.033, .51, -.163, .196, .012, .042, -.17);
}

function pigmentTank(k) {
  pressurePod(k, BLUE);
  // Several colours survive under the retaining strap on the paint can.
  k.box(INK, 0, .426, .315, .562, .071, .145);
  for (const [i, paint] of [RUBY, GOLD, JADE].entries()) {
    k.box(paint, (i - 1) * .157, .471, .308, .126, .031, .096);
  }
  k.strut(STEEL, [.399, .069, -.406], [.717, .141, -.406], .074, .062);
  k.box(BLUE, .666, .202, -.406, .158, .063, .274);
}

function slipwayPod(k) {
  pressurePod(k, JADE);
  for (const s of sides) {
    k.box(IRON, s * .509, -.158, 0, .127, .181, 1.363);
    k.box(STEEL, s * .509, -.039, -.42, .146, .084, .383);
  }
}

// PL-332 rides the pilot's shoulder. The two outboard turbines and
// enamel number board share one body across every race number.
function paceDrone(k) {
  k.plate(GOLD, 0, 0, 0, .97, .33, 1.21, .22);
  k.plate(INK, 0, .194, 0, .814, .092, .83, .137);
  k.box(IRON, 0, -.019, 0, 1.43, .13, .38);
  for (const s of sides) {
    const x = s * .683;
    k.strut(IRON, [x, 0, -.39], [x, 0, .41], .176, .21, 8);
    k.strut(PALE, [x, 0, -.29], [x, 0, .228], .208, .23, 8);
    k.strut(INK, [x, 0, .22], [x, 0, .36], .236, .206, 8);
    k.strut(COPPER, [x, 0, .377], [x, 0, .48], .164, .102, 8);
    k.box(RUBY, x, .222, .029, .116, .042, .39);
    k.box(INK, s * .23, .166, -.51, .195, .086, .099);
  }
}

const segments = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
export function numberedMascot(data) {
  const badge = data.plants?.pl332;
  if (data.runtimeOwner !== 'plants' || data.parentType !== 'story_prop' || badge?.role !== 'mascot'
    || !Number.isInteger(badge.number) || badge.number < 10 || badge.number > 98) return null;
  const digits = String(badge.number);
  return {
    name: 'Pace drone N.' + digits, body: paceDrone, glow: 0xffcd65, fittingKey: digits,
    detail(k) {
      // A raised stencilled pair on top and two recessed running lights.
      for (const [i, digit] of [...digits].entries()) {
        const x = (i - .5) * .36, lit = segments[digit];
        if (digit === '1') {
          k.stroke(PALE, .243, .064, [x - .102, -.164, x, -.26, x, .257], .066);
          k.box(PALE, x, .243, .26, .218, .066, .064);
          continue;
        }
        for (const [part, z] of [['a', -.26], ['g', 0], ['d', .26]]) {
          if (lit.includes(part)) k.box(PALE, x, .243, z, .219, .066, .064);
        }
        for (const [part, dx, z] of [['b', 1, -1], ['c', 1, 1], ['e', -1, 1], ['f', -1, -1]]) {
          if (lit.includes(part)) k.box(PALE, x + dx * .11, .243, z * .13, .063, .066, .202);
        }
      }
      for (const s of sides) k.box(PALE, s * .23, .199, -.51, .15, .055, .072);
    },
    pose(m, d, t) {
      // Retract the lamps into their sockets. The digits stay proud of the board.
      m.position.y = d.lampsFlashing && d.lampFlashUntil > t && t % .24 < .12 ? 0 : -.026;
    },
  };
}

function drone(k) {
  // Swept twin booms and ducted motors flank the replaceable target.
  k.disc(IRON, 0, -.058, 0, .286, .291, .394);
  k.disc(INK, 0, .097, 0, .409, .08, .375);
  k.disc(STEEL, 0, .159, 0, .367, .057, .321);
  for (const s of sides) {
    const x = s * .704;
    k.plate(IRON, s * .466, -.016, -.011, .492, .148, .258, .107, s * .419);
    k.strut(STEEL, [s * .226, .029, .219], [x, .029, .112], .052);
    k.strut(GOLD, [x, 0, -.29], [x, 0, .144], .097, .181, 8);
    k.strut(IRON, [x, 0, .129], [x, 0, .231], .189, .157, 8);
    k.strut(STEEL, [x, 0, .226], [x, 0, .337], .114, .14, 8);
    k.strut(INK, [x, 0, .325], [x, 0, .342], .098, .105, 8);
    k.box(PALE, x, .132, -.048, .161, .027, .046);
  }
  k.disc(PALE, 0, .208, 0, .291, .053);
  k.disc(RUBY, 0, .247, 0, .19, .032);
  k.disc(PALE, 0, .269, 0, .095, .019);
}

function bag(k) {
  k.add(new THREE.IcosahedronGeometry(.643, 1).scale(.898, .818, 1.116), MOSS, 0, 0, .151);
  k.strut(ASH, [0, 0, -.626], [0, 0, -.48], .12, .228);
  k.strut(MOSS, [0, 0, -.862], [0, 0, -.647], .3, .143);
  k.hoop(GOLD, 0, 0, -.608, .158, .047, true, 10);
  k.box(PALE, -.041, .516, .107, .503, .061, .33, -.163);
  k.stroke(IRON, .558, .029, [-.273, .025, -.013, .166, .154, -.042]);
}

function mineral(k, tint, facet) {
  // A core exposed along a split. Both lobes follow the same fault,
  // but cool to different heights. The crystals grow out of the seam.
  const core = facet === PALE ? [.24, .83, 1.27] : [.17, .112, .096];
  k.add(new THREE.IcosahedronGeometry(1, 1).scale(.756, .463, .62), core, 0, -.082, 0);
  for (const side of sides) {
    const shell = new THREE.IcosahedronGeometry(1, 2);
    const p = shell.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const ridge = Math.sin(x * 8 + z * 4) * Math.cos(y * 6 - z * 5);
      const r = 1 + .114 * ridge;
      const fault = .17 * z + .066 * Math.sin(z * 7);
      const across = (x * side + 1) * .5;
      p.setXYZ(i, side * (.045 + .752 * across * across * r) + fault,
        .58 * y * r - .071 + side * .052, z * .686 * r);
    }
    shell.computeVertexNormals();
    k.add(shell, side > 0 ? tint : tint.map(v => v * .71), 0, 0, 0);
  }
  for (const [x, z, h] of [[-.145, -.32, .255], [.082, .103, .321], [.24, .22, .159], [-.05, .35, .187]]) {
    k.add(new THREE.OctahedronGeometry(h).scale(.49, 1, .61).rotateZ(x - .38).rotateX(.41),
      facet, x, .401 - z * z, z);
  }
}

function sapling(k) {
  k.disc(IRON, 0, -.216, 0, .344, .367, .413, 8);
  k.disc(ASH, 0, -.026, 0, .337, .073);
  k.strut(MOSS, [0, .024, 0], [.476, .493, -.132], .049, .027);
  for (let i = 0; i < 4; ++i) {
    const s = i % 2 ? 1 : -1;
    k.add(new THREE.OctahedronGeometry(.294).scale(.35, .19, 1).rotateY(.464 * s),
      i % 2 ? MOSS : JADE, .258 + .114 * i, .241 + i * .083, s * .242 - .079);
  }
}

function suit(k, painter) {
  const coat = painter ? GOLD : PALE;
  k.plate(IRON, 0, -.096, -.116, .523, .34, .722, .078);
  k.plate(coat, 0, .049, -.123, .507, .263, .679, .087);
  k.disc(STEEL, 0, .098, -.656, .25, .307, .205);
  k.plate(INK, 0, .246, -.613, .337, .093, .217);
  k.box(BLUE, .02, .302, -.634, .182, .022, .034);
  k.box(IRON, 0, .175, .123, .467, .043, .091);
  k.box(STEEL, 0, .208, .121, .176, .039, .115);
  k.box(IRON, 0, .181, -.213, .292, .042, .185);
  k.box(painter ? RUBY : BLUE, -.041, .208, -.236, .147, .028, .049);
  for (const s of sides) {
    k.strut(coat, [.135 * s, 0, .184], [.185 * s, -.057, .721], .116, .093);
    k.box(IRON, .18 * s, -.032, .789, .198, .244, .229);
    k.strut(coat, [.224 * s, .036, -.36], [.393 * s, .033, -.026], .109, .084);
    k.strut(STEEL, [.394 * s, .025, -.021], [s * .21, .139, .175], .084);
    k.box(IRON, .164 * s, .077, .501, .157, .091, .151);
  }
  if (painter) {
    k.strut(COPPER, [.201, .161, .16], [.691, .176, -.434], .039);
    k.box(RUBY, .681, .16, -.427, .369, .179, .134, .61);
  }
}

function cache(name, paint, contents) {
  return { name, body: k => {
    hold(k, paint, false);
    for (let i = -1; i <= 1; i++) {
      const x = .389 * i;
      k.strut(contents, [x, .39, -.326], [x, .39, .251], .13, .13, 8);
      k.strut(STEEL, [x, .39, .247], [x, .39, .327], .132, .074, 8);
      k.strut(INK, [x, .39, -.236], [x, .39, -.178], .143, .143, 8);
      k.box(PALE, x, .512, .082, .088, .016, .127);
    }
    k.box(paint, 0, .565, -.466, 1.326, .537, .094, 0, -.184);
    k.box(IRON, 0, .802, -.515, 1.351, .065, .128);
    for (const s of sides) k.box(STEEL, .474 * s, .808, -.489, .124, .089, .164);

  } };
}

function leakingLid(k) {
  // Local origin is the edge riveted to the starboard rail.
  k.plate(MOSS, -.674, 0, 0, 1.337, .071, .823);
  for (const z of [-.256, .256]) k.box(PALE, -.678, .041, z, 1.096, .027, .055);
}

// The crown reads from above. The bronze yoke and long prisms sit proud
// of its waist for a pilot lining up a rock at the height of the ice.
function chimeCrystal(k) {
  const azure = [.22, 1.59, 3.45], ice = [1.7, 3.36, 4.4];
  k.disc(azure, 0, -.4, 0, .046, .83, .475, 6);
  k.disc(ice, 0, .39, 0, .475, .75, .148, 6);
  k.disc(INK, 0, .016, 0, .515, .176, .515, 6);
  k.disc(GOLD, 0, .021, 0, .529, .064, .529, 6);
  k.hoop(COPPER, 0, .042, 0, .79, .052, false, 14);
  for (const s of sides) {
    k.strut(STEEL, [s * .43, .036, 0], [s * .8, .036, 0], .074, .103);
    k.strut(GOLD, [s * .766, .076, 0], [s * .63, .43, 0], .094, .029);
    k.strut(azure, [s * .7, -.044, 0], [s * .606, -.486, 0], .122, .02);
  }
  for (let i = -2; i <= 2; i++) {
    const a = i * Math.PI / 6;
    k.box(PALE, .787 * Math.sin(a), .114, .787 * Math.cos(a), .095, .084, .208, a);
  }
}

function chimeLight(k) {
  k.hoop(PALE, 0, .154, 0, .57, .026, false, 14);
  k.disc(PALE, 0, .184, .752, .144, .122, .088, 5);
  k.disc(PALE, 0, .809, 0, .144, .134, .023, 6);
}

export const clueDebris = {
  bellhopCrystal: { name: 'Choir chime', body: chimeCrystal, detail: chimeLight, glow: 0x6bfaff,
    pose: (m, d) => {
      // Low to high across the five marks. A tuned collar rises and opens.
      const i = THREE.MathUtils.clamp(d.bellhopCrystalIndex ?? 2, 0, 4);
      m.rotation.y = (i - 2) * Math.PI / 6;
      m.scale.setScalar(d.bellhopTuned ? 1.21 : 1);
      m.position.y = d.bellhopTuned ? .055 : 0;
    } },
  pl13SednaCache: cache('Sedna cold cache', IRON, JADE),
  pl14DoNotTilt: { name: 'Upright-only tank', body: k => pressurePod(k, GOLD), detail: k => {
    for (const x of [-.096, .096]) k.stroke(GOLD, .538, .031, [x, .018, x, -.205, x - .053, -.14, x, -.205, x + .058, -.14]);
  }, pose: (m, d) => { m.rotation.y = d.tilted ? .81 : 0; } },
  pl19HiddenCache: cache('Rich salvage', COPPER, GOLD),
  pl24Container: { name: 'Loose-door container', body: k => hold(k, MOSS, false), detail: leakingLid,
    pose: (m, d) => { m.position.set(.667, .386, 0); m.rotation.z = d.doorShut ? 0 : -.667; } },
  pl24Box: crate('Spilled box', MOSS),
  pl27Plate: { name: 'Rejected sheet', body: k => {
    plate(k, ASH);
    for (const a of [-.482, .482]) k.box(RUBY, 0, .16, 0, 1.081, .023, .069, a);
    k.stroke(INK, .159, .035, [.264, .38, .217, .214, .334, .126, .178, -.014]);
  } },
  pl28Lump: { name: 'Coolant ice', body: k => mineral(k, [1.174, 2.35, 3.29], PALE) },
  pl29Crate: { name: 'Dice crate', body: k => {
    hold(k, ASH);
    k.box(PALE, -.08, .481, 0, .649, .071, .657);
    for (const x of [-1, 1]) for (const z of [-1, 1]) k.disc(INK, x * .192 - .08, .525, z * .19, .051, .023, .052, 6);
    k.disc(INK, -.08, .526, 0, .055, .021);
  } },
  pl32Mailbag: { name: 'Chute mailbag', body: bag },
  pl36Thing: crate('Sealed case', IRON, STEEL),
  pl37Load: { name: 'Slipping billets', body: k => poles(k, RUBY, false, 'slipped') },
  pl38Crate: crate('Contested cargo', MOSS, GOLD),
  pl39Pod: { name: 'Unmarked pod', body: k => pressurePod(k, IRON) },
  pl40Tail: { name: 'Snagged drive section', body: k => skiff(k, BLUE, IRON, true, 'snag') },
  pl43Load: { name: 'Juno’s overloaded haul', body: k => poles(k, ASH, false, 'overloaded') },
  pl44TrapPod: { name: 'Distress capsule', body: k => {
    pressurePod(k, PALE);
    // The distress lamp is recessed between two lifting handles.
    for (const s of sides) {
      k.box(IRON, s * .29, .371, .352, .115, .157, .398);
      k.box(RUBY, s * .29, .466, .352, .117, .065, .276);
    }
  }, glow: warm,
    detail: k => k.box(PALE, 0, .469, .37, .378, .047, .057) },
  pl46Wreck: { name: 'Contested drive frame', body: k => skiff(k, COPPER, IRON, true, 'frame') },
  pl47HotContainer: { name: 'Heat-stressed container', body: k => hold(k, WINE, false), glow: 0xff6432,
    detail: k => { for (let i = -2; i <= 2; i++) k.box(PALE, .221 * i, .351, 0, .103, .047, .719); } },
  pl48ShowerRock: { name: 'Shower rock', body: k => mineral(k, ASH, IRON) },
  pl72Drone: { name: 'Off-rail drone', body: k => {
    drone(k);
    // The bent guide shoe is still on one arm.
    k.box(IRON, -.718, .136, .011, .159, .173, .433, -.24);
    k.box(STEEL, -.748, .242, -.11, .263, .055, .146, -.24);
  } },
  pl73Ball: { name: 'Rib Street ball', body: k => {
    k.add(new THREE.IcosahedronGeometry(.776, 1), RUBY, 0, 0, 0);
    k.hoop(PALE, 0, 0, 0, .762, .046, true);
    k.hoop(BLUE, 0, 0, 0, .765, .055);
    k.disc(GOLD, 0, .759, 0, .182, .069);
  } },
  pl74PaintPod: { name: 'Loose pigment tank', body: pigmentTank },
  pl79Load: { name: 'Swinging cargo', body: k => poles(k, MOSS, false, 'sling') },
  plantsPl269Derelict: cache('Stocked rescue locker', MOSS, PALE),
  plantsPl106Sled: { name: 'Scrapper’s parts sled', body: k => poles(k, IRON, false, 'offcuts') },
  plantsPl106Part: { name: 'Cradle fitting', body: k => boot(k, COPPER, 'bare') },
  plantsPl148Skiff: { name: 'Unlit skiff', body: k => skiff(k, INK, IRON) },
  plantsPl148Yours: { name: 'Silent skiff wreck', body: k => skiff(k, INK, IRON, true) },
  plantsPl149Seedling: { name: 'Seedling leaning into the dark', body: sapling },
  plantsPl152Wreck: { name: 'Chalk-marked hull', body: k => {
    skiff(k, ASH, INK, true);
    k.box(INK, .079, .204, -.04, .453, .084, .661, -.047);
    for (let i = 0; i < 4; i++) k.box(PALE, -.06 + .086 * i, .263, -.036, .03, .03, .422, .084);
    k.box(PALE, .087, .268, -.053, .417, .028, .035, -.47);
  } },
  pl173Looker: { name: 'Orcus unmarked hull', body: k => skiff(k, INK, INK, false, 'listen') },
  plantsPl175Juno: { name: 'Juno’s racing skiff', body: k => skiff(k, GOLD, RUBY, false, 'racer') },
  plantsPl175Tag: { name: 'Scored brass tag', body: k => {
    plate(k, GOLD);
    // You won this race. Juno's initials go underneath your mark.
    for (const path of [[-.426, -.277, -.289, -.088, -.162, -.28], [-.289, -.088, -.293, .081],
      [-.042, -.277, -.091, .024, .078, .062, .136, -.261, -.042, -.277],
      [.253, -.254, .223, .024, .396, .055, .435, -.269]]) k.stroke(INK, .163, .049, path);
    for (const path of [[-.147, .18, -.058, .182, -.067, .304, -.143, .284], [-.022, .281, -.02, .304],
      [.144, .189, .065, .177, .042, .263, .103, .297, .141, .274], [.188, .281, .184, .304]]) {
      k.stroke(INK, .163, .023, path);
    }
  }, detail: k => {
    for (const a of [0, Math.PI / 2]) k.box(INK, -.254, .164, .236, .127, .028, .029, a);
  }, pose: (m, d) => { m.position.y = d.plusAdded ? 0 : -.103; } },
  plantsPl178Pod: { name: 'Slipway pod', body: slipwayPod },
  plantsPl182Painter: { name: 'Flag painter', body: k => suit(k, true) },
  pl190Drone: { name: 'Range target drone', body: drone },
  plantsPl196Mirror: { name: 'Mirror rock', body: k => mineral(k, IRON, [3.26, 3.62, 3.68]) },
  pl235Hull: { name: 'Kowalczyk cutter', body: k => {
    skiff(k, ASH, ASH);
    k.strut(IRON, [.463, .098, -.083], [.43, .126, -.77], .114, .084);
    k.box(PALE, .482, .218, -.122, .219, .044, .048);
  } },
  pl236Ives: { name: 'Ives at the wall', body: k => suit(k, false) },
  pl237Hauler: { name: 'Cinder hauler', body: k => skiff(k, COPPER, MOSS, false, 'hauler') },
  pl238Rey: { name: 'Coldburn half-painted racer', body: k => skiff(k, BLUE, RUBY, false, 'coldburn') },
  plantsPl253Dent: { name: 'Half-buried drive frame', body: k => skiff(k, STEEL, INK, true, 'dent'), pitch: -.444 },
  welder_work: { name: 'Slate’s broken fitting', byKind: true, body: k => {
    boot(k, STEEL, 'bare');
    k.box(COPPER, .184, .259, -.219, .296, .095, .116, .359);
    k.stroke(INK, .302, .033, [.088, .241, .153, .376, .263, .357, .279, .431]);
  } },
};
