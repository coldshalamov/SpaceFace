import { duct } from './fittingDuct.mjs';
import { EXTRACTOR_PITCH } from '../../src/render/worksConveyor.js';

// Keep each new surface on one continuous patch of the original baked
// atlas. Coordinates are in 256ths and differ between work and site.
function stamp(metal, [u, v], draw) {
  const from = metal.uvs.length;
  draw(metal);
  for (let i = from; i < metal.uvs.length; i += 2) {
    metal.uvs[i] = u / 256 + metal.uvs[i] * .022;
    metal.uvs[i + 1] = v / 256 + metal.uvs[i + 1] * .022;
  }
}

const sides = [-1, 1];
const extractorPalette = [
  { gray: [107, 163], steel: [35, 226], boot: [41, 102], oxide: [69, 69], paint: [118, 42], amber: [223, 148] },
  { gray: [88, 182], steel: [151, 149], boot: [7, 94], oxide: [14, 62], paint: [189, 89], amber: [43, 38] },
];

function extractor(get) {
  for (const level of [0, 1]) {
    const { gray, steel, boot, oxide, paint, amber } = extractorPalette[level];
    const part = name => get('LOD' + level + '_' + name, true, true);
    const frame = part('extractor'), slide = part('head'), belt = part('belt');
    const section = (target, tile, axis, center, rows, simple = false) => {
      const path = level && simple ? rows.map(([x, u, v]) => [x, u, v, 0]) : rows;
      stamp(target, tile, m => m.section(axis, center, path));
    };
    const rod = (target, tile, axis, center, rows, facets = 8) => stamp(target, tile, m => m.radial(axis, center, rows, facets));

    // Hopper, enclosed drive and open feed channel. The returns disappear
    // below a pair of guards at every phase of the conveyor's travel.
    section(frame, gray, 1, [-.206, 0, 0], [
      [0, .743, .694, .115], [.079, .798, .739, .148], [.147, .748, .688, .133],
    ]);
    section(frame, oxide, 1, [-.603, 0, 0], [
      [.126, .492, .271, .104], [.345, .541, .324, .124], [.531, .464, .313, .121],
    ]);
    section(frame, steel, 1, [-.619, 0, 0], [
      [.462, .325, .215, .103], [.735, .459, .319, .091], [.8, .444, .304, .085],
      [.8, .376, .24, .068], [.534, .244, .131, .058],
    ]);
    stamp(frame, boot, m => {
      m.box([-.619, .552, 0], [.296, .051, .494]);
      m.box([-.075, .164, 0], [.914, .071, .5]);
    });
    section(frame, gray, 2, [.213, .175, 0], [[-.389, .145, .092, .026], [.389, .145, .092, .026]], true);
    stamp(frame, amber, m => m.box([.128, .254, 0], [.081, .043, .451]));
    // All links have the same finish so the phase wrap is invisible.
    for (let i = 0; i < 7; i++) {
      const x = -.416 + i * EXTRACTOR_PITCH;
      stamp(belt, steel, m => m.box([x, .199, 0], [.081, .041, .395]));
      if (!level) stamp(belt, gray, m => m.box([x, .223, 0], [.042, .021, .341]));
    }
    for (const d of sides) {
      section(frame, gray, 0, [0, .214, d * .553], [
        [-.811, .122, .149, .062], [-.268, .146, .18, .068], [.18, .139, .161, .068],
      ], true);
      rod(frame, boot, 0, [0, .327, d * .545], [[-.311, .134], [.046, .134], [.139, .093]]);
      rod(slide, steel, 0, [0, .327, d * .545], [[-.113, .066], [.529, .066]]);
      if (!level) {
        rod(frame, paint, 0, [0, .327, d * .545], [[-.047, .143], [.041, .14]], 10);
        for (const x of [-.744, -.598, -.452]) {
          stamp(frame, boot, m => m.box([x, .354, d * .531], [.061, .163, .048]));
        }
        // Replace the blank side of the rail with a removable cheek
        // and a pair of pin heads. Keep the ram clear at full stroke.
        section(frame, oxide, 0, [0, .205, d * .713], [
          [-.649, .072, .029, .022], [-.522, .096, .043, .025], [-.089, .061, .035, .024],
        ]);
        for (const x of [-.545, -.223]) {
          stamp(frame, steel, m => m.beam([x, .202, d * .724], [x, .202, d * .777], .033, 1, 6));
        }
        stamp(frame, steel, m => m.beam([-.717, .323, .518 * d], [-.13, .237, .68 * d], .039, 1, 6));
      }
    }
    if (!level) {
      for (const d of sides) {
        stamp(frame, gray, m => m.box([-.619, .79, .409 * d], [.326, .022, .073]));
        for (const x of [-.888, -.345]) {
          rod(frame, boot, 1, [x, 0, .28 * d], [[.771, .018], [.8013, .018]], 6);
        }
      }
      // Feed opening, dark pipe ribs in the recessed hopper.
      for (let i = 0; i < 4; i++) {
        rod(frame, gray, 2, [-.733 + .075 * i, .56, 0], [[-.28, .027], [.28, .027]], 8);
      }
    }
    // Cutter teeth and rams travel together. The cowl never moves with
    // the teeth, and the inspection lamp sits on its own fixed ear.
    section(slide, oxide, 2, [.508, .334, 0], [
      [-.765, .098, .101, .035], [-.641, .121, .148, .063],
      [.641, .121, .148, .063], [.765, .098, .101, .035],
    ]);
    for (let i = -2; i <= 2; i++) {
      const z = i * .287;
      section(slide, steel, 0, [0, .258, z], [
        [.47, .131, .098, .036], [.612, .178, .101, .043], [.73, .054, .071, .024],
      ], true);
      if (!level) stamp(slide, amber, m => m.box([.535, .481, z], [.101, .024, .171]));
    }
    section(frame, gray, 1, [.182, 0, -.704], [
      [.061, .083, .096, .028], [.259, .077, .081, .034], [.55, .047, .046, .024],
    ], true);
  }
}

// Four massive locking jaws around a stepped bore, with a sightline
// down to the original moving ring. The only luminous surface stays the
// hooded status lamp on the rear bridge.
function massline(get) {
  for (const level of [0, 1]) {
    const body = get('LOD' + level + '_massline_core', true, true);
    const [iron, pale, rubber, oxide, plate] = level
      ? [[51, 111], [209, 120], [122, 17], [146, 119], [134, 162]]
      : [[114, 80], [184, 88], [90, 23], [161, 138], [74, 92]];
    const cut = (tile, axis, c, path) => stamp(body, tile, m => m.section(axis, c,
      level && path.length === 2 ? path.map(([x, u, v]) => [x, u, v, 0]) : path));
    const turned = (tile, path, n = level ? 12 : 24) => stamp(body, tile, m => duct(m, [0, 0, 0], path, n, 0, Math.PI * 2, 1));
    cut(iron, 1, [0, 0, 0], [[0, .886, .887, .282], [.087, 1.04, 1.04, .339],
      [.177, 1.016, 1.016, .337], [.24, .949, .949, .281]]);
    stamp(body, rubber, m => m.radial(1, [0, 0, 0],
      [[.22, .924], [.266, .941], [.367, .864], [.371, .515], [.296, .441]], level ? 12 : 20));
    turned(plate, [[.33, .711], [.447, .775], [.531, .689], [.562, .566],
      [.523, .506], [.354, .453]]);
    // Narrow bearing beneath the rotor and a dark well behind it.
    turned(iron, [[.259, .345], [.303, .336], [.304, .267], [.245, .264]]);
    turned(rubber, [[.309, .448], [.457, .504], [.473, .453], [.284, .363]]);
    turned(pale, [[.522, .673], [.562, .637], [.58, .551], [.54, .539]]);
    if (!level) {
      turned(rubber, [[.408, .779], [.461, .791], [.471, .671]]);
      turned(oxide, [[.458, .762], [.503, .748], [.513, .671]]);
    }
    // These three keys follow the ring_spin pivot. One is longer so
    // rotation still reads when the motor passes a symmetrical pose.
    const spin = get('LOD' + level + '_massline_core_spin', false, true);
    for (let i = 0; i < 3; i++) {
      stamp(spin, pale, m => duct(m, [0, 0, 0], [
        [.323, .338], [.369, .341], [.379, .252], [.325, .244],
      ], level ? 1 : 2, i * 2 * Math.PI / 3, i ? .25 : .486, 1));
    }
    // Index keys break the smooth upper rim into quadrants.
    if (!level) for (let i = 0; i < 8; i++) {
      const a = Math.PI / 4 * i;
      stamp(body, iron, m => duct(m, [0, 0, 0], [
        [.53, .643], [.588, .612], [.589, .526], [.526, .489],
      ], 2, a - .087, .174, 1));
    }
    for (const dx of sides) for (const dz of sides) {
      const x = dx * .706, z = dz * .706;
      cut(iron, 1, [x, 0, z], [[.106, .231, .232, .082], [.32, .271, .271, .133],
        [.553, .216, .22, .086]]);
      cut(plate, 1, [x, 0, z], [[.498, .229, .225, .074], [.702, .235, .241, .097],
        [.774, .173, .194, .064]]);
      stamp(body, rubber, m => m.beam([x, .687, z], [x, .794, z], .137, 1, 8));
      stamp(body, pale, m => m.beam([x, .757, z], [x, .836, z], .102, 1, 6));
      if (!level) {
        stamp(body, iron, m => m.box([x, .831, z], [.123, .018, .035]));
        for (const a of [.36, .55]) {
          stamp(body, plate, m => m.beam([x, a, z], [x * .619, a + .036, z * .619], .065, 1, 6));
        }
        for (const axis of [0, 2]) {
          const point = axis === 0 ? [dx * .936, .612, z] : [x, .612, dz * .936];
          stamp(body, oxide, m => m.box(point, axis === 0 ? [.044, .066, .187] : [.187, .066, .044]));
        }
      }
    }
    for (const d of sides) {
      cut(iron, 2, [d * .844, .291, 0], [[-.613, .121, .11, .041], [.613, .121, .11, .041]]);
      cut(iron, 0, [0, .293, d * .844], [[-.613, .111, .12, .041], [.613, .111, .12, .041]]);
      if (!level) for (let j = -2; j <= 2; j++) {
        stamp(body, plate, m => m.box([d * .873, .393, .173 * j], [.19, .058, .094]));
      }
    }
    stamp(body, rubber, m => m.radial(1, [-.54, 0, -.89], [[.764, .068], [.843, .046]], 8));
    cut(plate, 1, [-.542, 0, -.836], [[.37, .103, .115, .031], [.693, .118, .118, .054]]);
  }
}

// The old close atlas baked almost all the contrast out of the steel.
// Both views now use the site's three finishes with new UVs on the jacket.
// Heat, status and emission are still entirely on the two original lenses.
function refinery(get, _level, nodeAt) {
  const site = nodeAt('LOD1_refinery').getMesh().listPrimitives()[0].getMaterial();
  const jacket = nodeAt('LOD0_refinery').getMesh().listPrimitives()[0];
  jacket.setMaterial(site);
  const iron = [92, 164], black = [152, 54], steel = [34, 102], copper = [220, 142], red = [78, 194];
  for (const level of [0, 1]) {
    const m = get('LOD' + level + '_refinery', true, true);
    const die = (tile, axis, point, rows) => stamp(m, tile, frame => frame.section(axis, point, rows));
    const turn = (tile, axis, point, rows, cuts = level ? 8 : 16) =>
      stamp(m, tile, frame => frame.radial(axis, point, rows, cuts));
    const pipe = (tile, a, b, r) => stamp(m, tile, frame => frame.beam(a, b, r, 1, level ? 5 : 8));
    // A service stage with sliding access to the annealing slit.
    die(iron, 1, [-.16, 0, -.045], [
      [0, .599, .603, .11], [.068, .645, .64, .115], [.172, .612, .614, .113],
    ]);
    die(black, 1, [-.22, 0, -.04], [
      [.15, .315, .395, .087], [.233, .298, .393, .067], [.276, .231, .315, .039],
    ]);
    die(copper, 1, [-.22, 0, -.04], [[.257, .13, .231, .041], [.289, .084, .168, .035]]);
    stamp(m, black, frame => frame.box([-.22, .285, -.04], [.184, .012, .084]));
    for (const d of sides) {
      const side = -.04 + d * .226;
      die(steel, 0, [0, .324, side], [
        [-.652, .057, .066, .036], [-.542, .121, .106, .058],
        [.065, .121, .106, .056], [.171, .048, .092, .035],
      ]);
      if (!level) {
        for (let j = 0; j < 6; j++) {
          stamp(m, black, frame => frame.box([-.495 + j * .091, .444, side], [.046, .023, .153]));
        }
      }
    }

    // The stack climbs beside the furnace, on the actual vent marker.
    const stack = [.18, 0, -.8];
    die(iron, 1, [.116, 0, -.614], [[.048, .223, .27, .082], [.27, .243, .243, .055], [.51, .208, .195, .061]]);
    turn(copper, 1, stack, [[.215, .152], [.531, .154], [.621, .109], [1.067, .115], [1.078, .098]]);
    turn(steel, 1, stack, [[1.05, .123], [1.175, .14], [1.2, .136], [1.2, .092], [1.091, .08]]);
    turn(black, 1, stack, [[1.079, .088], [1.105, .087]]);
    for (const y of [.503, .903]) turn(iron, 1, stack, [[y, .138], [y + .068, .136]]);
    pipe(steel, [.266, .345, -.644], [.307, .732, -.65], .041);
    turn(black, 1, [.31, 0, -.65], [[.684, .047], [.739, .058], [.746, .044]], 8);

    // Fire-brick accumulator carried across two cradles. Insulated
    // return pipe crosses above the base, clear of the work opening.
    const tank = [.686, .323, 0];
    turn(red, 2, tank, [[-.567, .106], [-.529, .184], [-.442, .225],
      [.328, .225], [.419, .192], [.479, .111]], level ? 8 : 20);
    for (const z of [-.357, .207]) {
      die(iron, 1, [.56, 0, z], [[.023, .098, .267, .062], [.225, .071, .242, .038]]);
      turn(black, 2, tank, [[z - .047, .235], [z + .047, .235]], level ? 8 : 16);
    }
    pipe(copper, [.696, .323, -.523], [.696, .323, -.801], .054);
    pipe(copper, [.696, .323, -.783], [.17, .323, -.783], .054);
    pipe(steel, [.696, .324, .374], [.696, .324, .521], .052);
    pipe(steel, [.69, .324, .508], [-.542, .324, .508], .052);
    pipe(steel, [-.51, .324, .508], [-.51, .324, .122], .057);
    if (!level) {
      // A valve and transfer line tie the tank back into the firebox.
      turn(black, 1, [.683, 0, -.087], [[.511, .069], [.608, .064]], 8);
      turn(steel, 1, [.683, 0, -.087], [[.593, .091], [.634, .084]], 8);
      pipe(iron, [.683, .578, -.087], [.329, .578, -.087], .03);
      pipe(iron, [.347, .578, -.087], [.347, .259, -.087], .03);
      pipe(iron, [.357, .263, -.087], [.017, .263, -.087], .032);
      for (const z of [-.418, .285]) turn(steel, 2, tank, [[z, .228], [z + .028, .228]]);
      for (const x of [-.418, .082, .406]) {
        turn(black, 0, [0, .324, .508], [[x, .074], [x + .042, .074]], 8);
      }
      for (let j = 0; j < 3; j++) {
        const y = .675 + .063 * j;
        turn(black, 1, stack, [[y, .124], [y + .028, .124]], 12);
      }
      die(iron, 1, [-.546, 0, -.478], [
        [.135, .166, .165, .049], [.315, .161, .159, .045], [.385, .132, .137, .041],
      ]);
      for (let i = -1; i <= 1; i++) pipe(copper, [-.604, .291, -.452 + i * .047],
        [-.029, .284, -.452 + i * .047], .021);
    }
  }
}

export const worksCastings = [
  ['place_works_refinery', refinery],
  ['place_works_massline_core', massline],
  ['place_works_extractor', extractor],
];
