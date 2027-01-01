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

// Six chines per station, nose to tail. A shell shares the normal prop
// atlas, cache and paint. At flight size the sweep of the outside edge and
// the slope of the glass matter more than a dozen individual panel lines.
function shell(k, paint, rows) {
  const xyz = [], uv = [];
  const tri = (a, b, c) => {
    for (const v of [a, b, c]) {
      xyz.push(...v);
      uv.push(.5 + .5 * v[0], .5 + .5 * v[2]);
    }
  };
  let last;
  for (const [z, x, y, w, h] of rows) {
    const ring = [
      [x - w * .71, y - h, z], [x + w * .71, y - h, z],
      [x + w, y, z], [x + w * .57, y + h, z],
      [x - w * .57, y + h, z], [x - w, y, z],
    ];
    if (last) {
      for (let i = 0; i < 6; i++) {
        const j = (i + 1) % 6;
        tri(last[i], last[j], ring[j]);
        tri(last[i], ring[j], ring[i]);
      }
    } else for (let i = 1; i < 5; i++) tri(ring[0], ring[i + 1], ring[i]);
    last = ring;
  }
  for (let i = 1; i < 5; i++) tri(last[0], last[i], last[i + 1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  k.add(g, paint, 0, 0, 0);
}

function skiff(k, port, starboard, wreck = false, rig = '') {
  // Cut the front right out on stripped boats. The bearers, arch ribs
  // and engine mount are the remaining structure, with sky between them.
  shell(k, IRON, [
    [wreck ? -.026 : -.531, 0, -.069, wreck ? .18 : .114, .06],
    [.21, 0, -.061, .339, .135],
    [.478, 0, -.051, .279, .142],
    [.672, -.047, -.035, .146, .064],
  ]);
  for (const s of sides) {
    const paint = s < 0 ? port : starboard;
    if (wreck) {
      const tip = s > 0 && rig !== 'chop' ? -.435 : -.766;
      k.strut(IRON, [s * .183, -.036, .21], [s * .164, -.048, tip], .077, .042, 5);
      k.strut(STEEL, [s * .164, -.048, tip + .066], [s * .164, -.048, tip], .054, .049, 5);
    } else {
      const spread = rig === 'listen' ? .289 : rig === 'hauler' ? .25 : .097;
      k.strut(STEEL, [s * .205, -.029, .195], [s * spread, .031, -.769], .067, .024, 4);
    }
    k.box(IRON, s * .391, -.02, .168, .431, .152, .269, s * .38);
    if (wreck && s > 0) {
      k.strut(COPPER, [.46, .015, .136], [.643, .192, .258], .051, .033);
      k.strut(INK, [.541, .013, .141], [.732, .001, .105], .091, .039);
      continue;
    }
    const racer = rig === 'racer' || rig === 'coldburn';
    const stem = rig === 'listen' ? -.51 : racer ? -.33 : -.198;
    shell(k, paint, [
      [stem, s * .53, .035, .054, .057],
      [stem + .157, s * .53, .067, .126, .116],
      [.281, s * .488, .068, .142, .124],
      [.477, s * .458, .064, .112, .097],
    ]);
    // The ribbed throat stays physically inside the collar. Leave the
    // nozzle black on wrecks and the unmarked listening hull.
    k.strut(IRON, [.458 * s, .064, .418], [.458 * s, .064, .62], .107, .14, 8);
    k.strut(STEEL, [.458 * s, .064, .612], [.458 * s, .064, .665], .142, .139, 8);
    k.strut(INK, [.458 * s, .064, .663], [.458 * s, .064, .713], .107, .096, 8);
    k.box(STEEL, s * .519, .183, .064, .191, .027, .065, s * .11);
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
      shell(k, paint, [
        [-.421, s * .624, .102, .104, .084], [-.307, s * .634, .116, .171, .163],
        [.298, s * .634, .116, .171, .163], [.423, s * .599, .084, .11, .087],
      ]);
      for (const z of [-.22, .22]) k.box(GOLD, .633 * s, .269, z, .311, .054, .068);
    }
  }
  if (wreck) {
    const clean = rig === 'chop';
    const count = clean ? 5 : 4;
    for (let i = 0; i < count; i++) {
      const z = (clean ? -.64 : -.43) + i * .177;
      const paint = i === 1 ? COPPER : STEEL;
      const reach = !clean && i === 0 ? -.026 : .171;
      const ridge = clean ? .104 : .148 - .022 * i;
      const skew = clean ? 0 : .029 * (i - 2);
      k.strut(paint, [-.18, -.043, z], [-.103, ridge, z + skew], .042, .034, 4);
      k.strut(paint, [-.103, ridge, z + skew], [reach * .62, ridge, z + skew], .036, .036, 4);
      if (reach > 0) k.strut(paint, [reach * .62, ridge, z + skew], [reach, -.04, z], .034, .042, 4);
    }
    // The loose deck lid remains caught under the last rib.
    shell(k, ASH, [[.028, -.125, .063, .082, .042], [.223, -.11, .117, .213, .056],
      [.413, -.083, .092, .16, .032]]);
    k.strut(INK, [-.249, .132, .175], [.075, .171, .258], .024, .023, 4);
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
    const dart = rig === 'cutter' || rig === 'racer';
    const heavy = rig === 'hauler';
    shell(k, port, [
      [heavy ? -.79 : -.913, 0, .018, dart ? .033 : heavy ? .195 : .086, .058],
      [-.39, 0, .058, dart ? .136 : .241, .151],
      [.094, 0, .033, heavy ? .345 : .292, .226],
      [.421, 0, .031, .254, .197],
      [.579, 0, .019, .16, .116],
    ]);
    shell(k, INK, [
      [dart ? -.614 : -.513, 0, .122, .046, .035],
      [-.284, 0, .237, .137, .084],
      [-.088, 0, .24, .161, .109],
      [.094, 0, .219, .122, .071],
    ]);
    shell(k, starboard, [[.015, 0, .256, .142, .081], [.214, 0, .239, .189, .102], [.356, 0, .221, .166, .068]]);
    k.box(STEEL, 0, .331, -.04, .241, .031, .048);
    if (rig === 'listen') {
      k.box(IRON, 0, .322, -.284, .221, .07, .139);
      k.box(BLUE, -.033, .357, -.326, .091, .013, .021);
    } else {
      k.box(BLUE, 0, dart ? .306 : .293, -.332, .146, .019, .037, 0, dart ? -.393 : -.527);
    }
    k.box(INK, 0, .273, .364, .303, .058, .183);
    for (let i = -1; i <= 1; i++) k.box(IRON, 0, .299, .365 + i * .048, .246, .029, .022);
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
  // Hard pack under the shoulder line, broad breast, cinched waist.
  shell(k, IRON, [[-.432, 0, -.116, .186, .091], [-.337, 0, -.111, .271, .144],
    [.099, 0, -.109, .235, .121], [.18, 0, -.098, .166, .076]]);
  shell(k, coat, [[-.461, 0, .028, .127, .098], [-.333, 0, .051, .277, .148],
    [-.132, 0, .039, .25, .143], [.089, 0, .029, .186, .122], [.217, 0, .013, .216, .104]]);
  // Ives is off duty, helmet turned to the passing ships. The painter
  // follows the roller. A sloped faceplate catches a single blue glint.
  const look = painter ? .046 : -.033;
  k.strut(IRON, [0, .055, -.375], [look, .061, -.529], .173, .151, 8);
  shell(k, coat, [[-.859, look, .081, .106, .089], [-.781, look, .081, .204, .168],
    [-.57, look, .078, .224, .183], [-.468, look, .071, .131, .116]]);
  shell(k, INK, [[-.795, 1.7 * look, .168, .094, .065], [-.705, 1.7 * look, .227, .19, .079],
    [-.566, 1.7 * look, .224, .158, .057], [-.53, look, .164, .089, .049]]);
  k.box(BLUE, 1.7 * look, .295, -.723, .155, .018, .029, 0, -.37);
  k.box(IRON, 0, .147, .085, .4, .064, .095);
  k.box(STEEL, 0, .183, .082, .126, .041, .081);
  k.box(IRON, 0, .19, -.209, .222, .056, .143);
  k.box(painter ? RUBY : BLUE, -.032, .217, -.23, .116, .023, .039);
  for (const s of sides) {
    const bent = s === (painter ? 1 : -1);
    const knee = [s * (bent ? .216 : .142), bent ? .096 : .004, bent ? .421 : .463];
    const ankle = [s * (bent ? .258 : .12), bent ? -.095 : -.02, bent ? .703 : .773];
    k.strut(coat, [s * .111, .014, .139], knee, .116, .09);
    k.strut(IRON, knee, ankle, .081, .07);
    k.strut(coat, knee, ankle.map((v, i) => v * .7 + knee[i] * .3), .098, .085);
    k.strut(STEEL, [knee[0], knee[1] + .064, knee[2] - .036], [knee[0], knee[1] + .064, knee[2] + .058], .079, .061);
    k.strut(IRON, ankle, [ankle[0] + s * .034, ankle[1] + .085, ankle[2] + .118], .106, .091, 6);
    // Both fists disappear into the coat pockets on the wall. The same
    // gloves take the roller shaft at two distinct points on the flag crew.
    const elbow = painter ? [s * .376, .102, s < 0 ? -.029 : -.105] : [s * .353, .004, -.078];
    const hand = painter ? (s < 0 ? [.028, .261, .137] : [.341, .256, -.158]) : [.145 * s, .103, .13];
    k.strut(coat, [s * .201, .054, -.339], elbow, .115, .084);
    k.strut(STEEL, elbow, hand, .085, .068);
    k.disc(IRON, ...hand, .083, .132, .065, 6);
  }
  if (painter) {
    k.strut(COPPER, [-.03, .26, .196], [.612, .257, -.408], .031);
    k.strut(STEEL, [.604, .257, -.4], [.484, .257, -.515], .029);
    k.strut(RUBY, [.472, .257, -.536], [.733, .257, -.284], .096, .096, 8);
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
    k.box(INK, .079, .204, -.04, .453, .093, .661, -.047);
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
