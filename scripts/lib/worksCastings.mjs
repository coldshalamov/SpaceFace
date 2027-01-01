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

function port(get) {
  // Match the three existing work lights in the runtime berth. A rotating
  // collar would fight the elevator, so the cheeks stay fixed on the deck.
  const iron = [218, 216], brown = [164, 239], plate = [91, 219], dark = [74, 62], sand = [33, 104];
  for (const level of [0, 1]) {
    const part = name => get('LOD' + level + '_' + name, true, true);
    const apron = part('cargo_port'), cradle = part('cradle'), pod = part('pod');
    const cuts = level ? 8 : 16;
    const die = (target, tile, center, rows) => stamp(target, tile, m => m.section(1, center, rows));
    const turn = (target, tile, center, rows) => stamp(target, tile, m => m.radial(1, center, rows, cuts));
    const center = [-.22, 0, .04];
    die(apron, iron, [-.383, 0, .047], [
      [0, .646, .599, .213], [.094, .747, .625, .154], [.182, .695, .588, .205],
    ]);
    die(apron, dark, [.668, 0, .09], [[.011, .77, .394, .093], [.097, .79, .413, .154]]);
    for (const z of [-.505, -.032, .386, .697]) {
      stamp(apron, plate, m => m.box([.687, .09, z], [.71, .034, .217]));
    }
    turn(cradle, brown, center, [[.119, .51], [.201, .493], [.311, .415], [.307, .273], [.135, .177]]);
    stamp(cradle, dark, m => duct(m, center, [[.244, .482], [.354, .459], [.37, .377], [.29, .356]], cuts, 0, Math.PI * 2, 1));
    for (const d of sides) {
      die(cradle, iron, [-.22 + d * .345, 0, .04], [
        [.24, .152, .122, .056], [.489, .112, .082, .035], [.662, .081, .067, .049],
      ]);
      die(cradle, plate, [-.22 + d * .334, 0, .04], [[.549, .117, .073, .034], [.637, .079, .078, .051]]);
    }
    for (const [x, z] of [[-.76, -.56], [.22, -.56], [.22, .62]]) {
      die(apron, iron, [x, 0, z], [[.074, .138, .132, .053], [.361, .112, .11, .055], [.458, .082, .08, .031]]);
    }
    if (!level) for (const z of [-.376, .468]) {
      stamp(apron, plate, m => m.beam([-.839, .177, z], [-.331, .177, z], .059, 1, 8));
      for (const x of [-.719, -.552]) stamp(apron, dark, m => m.box([x, .224, z], [.049, .066, .166]));
    }
    // A pressure vessel, six raised longitudinal ribs and a return
    // plug. The engine bell stays attached below the launch collar.
    const bell = part('pod_thruster');
    turn(bell, plate, center, [[.212, .072], [.16, .084], [.16, .141], [.248, .115], [.31, .128]]);
    turn(pod, plate, center, [[.228, .123], [.31, .184], [.422, .222],
      [.766, .222], [.892, .17], [.983, .081], [1.002, .069]]);
    turn(pod, dark, center, [[.717, .23], [.815, .214], [.83, .203]]);
    turn(pod, sand, center, [[.837, .201], [.89, .182]]);
    turn(pod, brown, center, [[.367, .212], [.469, .233]]);
    if (!level) for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3, x = -.22 + .217 * Math.cos(a), z = .04 + .217 * Math.sin(a);
      stamp(pod, iron, m => m.beam([x, .434, z], [x, .739, z], .022, 1, 5));
    }
    // The stack is cumulative. Keep the five footprints independent
    // so a partly filled port never shows a parcel without a support.
    const loads = [
      [.78, .697, .354, .114, .309], [.726, .366, .159, .172, .443],
      [.982, .084, .085, .406, .24], [.602, -.485, .166, .164, .357], [.921, -.535, .127, .128, .317],
    ];
    for (const [i, [x, z, w, d, h]] of loads.entries()) {
      const crate = part('crate_' + i);
      if (i === 3 || i === 4) {
        turn(crate, i === 3 ? brown : plate, [x, 0, z], [[.087, w * .84], [.135, w], [h - .042, w], [h, w * .71]]);
        turn(crate, dark, [x, 0, z], [[h * .67, w * 1.035], [h * .8, w * 1.035]]);
        continue;
      }
      die(crate, i === 2 ? iron : plate, [x, 0, z], [
        [.089, d * .914, w * .914, .035], [.131, d, w, .049],
        [h - .033, d, w, .056], [h, d * .843, w * .887, .031],
      ]);
      for (const side of sides) {
        const strap = i === 2 ? [x, (h + .093) / 2, z + side * d * .62] : [x + side * w * .598, (h + .093) / 2, z];
        stamp(crate, dark, m => m.box(strap, [i === 2 ? .181 : .049, h - .072, i === 2 ? .041 : d * 2.04]));
      }
      if (!level) stamp(crate, sand, m => m.box([x, h, z], [.075, .012, .059]));
    }
  }
}

// The handwheel, gauge needle and lamp are live on both models. Fit the
// plumbing to their pivots, including a dial facing up the actual shaft.
function tap(get) {
  const shadow = [22, 103], cold = [100, 9], brushed = [91, 26], enamel = [158, 221];
  for (const level of [0, 1]) {
    const body = get('LOD' + level + '_gas_tap', true, true);
    const cuts = level ? 8 : 16;
    const die = (tile, center, rows) => stamp(body, tile, m => m.section(1, center, rows));
    const turn = (tile, c, rows) => stamp(body, tile, m => m.radial(1, c, rows, cuts));
    const pipe = (tile, a, b, r) => stamp(body, tile, m => m.beam(a, b, r, 1, level ? 6 : 10));
    const valve = [.52, 0, -.08], gauge = [.56, 0, .54];
    die(brushed, [.6225, 0, 0], [
      [0, .779, .477, .149], [.096, .86, .5375, .204], [.196, .812, .486, .176],
    ]);
    die(shadow, [.958, 0, 0], [
      [.162, .736, .162, .089], [.396, .709, .169, .066], [.697, .635, .131, .079],
    ]);
    pipe(cold, [.97, .694, -.642], [.97, .694, .642], .079);
    turn(brushed, valve, [[.132, .348], [.31, .355], [.477, .236], [.544, .114]]);
    turn(shadow, valve, [[.411, .293], [.516, .298], [.567, .228]]);
    turn(enamel, valve, [[.518, .161], [.611, .148], [.648, .097]]);
    turn(cold, valve, [[.579, .059], [.768, .059], [.787, .093], [.811, .086]]);
    pipe(enamel, [.261, .299, -.091], [.261, .299, -.593], .091);
    pipe(enamel, [.246, .299, -.581], [.91, .299, -.581], .096);
    turn(brushed, gauge, [[.149, .214], [.353, .198], [.418, .113], [.659, .095]]);
    turn(shadow, gauge, [[.578, .164], [.688, .188], [.732, .166]]);
    turn(cold, gauge, [[.675, .181], [.752, .176], [.756, .143], [.727, .134]]);
    const from = body.uvs.length;
    body.radial(1, gauge, [[.724, .137], [.748, .137]], level ? 12 : 24);
    // The face carries a printed scale, centered in the leftmost cell
    // of row three. Keep the needle hub over the center of the print.
    for (let i = from; i < body.uvs.length; i += 2) {
      body.uvs[i] = .125 + (body.uvs[i] * 3 - gauge[0]) * .854;
      body.uvs[i + 1] = .625 + (body.uvs[i + 1] * 3 - gauge[2]) * .854;
    }
    turn(shadow, gauge, [[.731, .016], [.766, .016]]);
    pipe(brushed, [.536, .291, .525], [.938, .291, .525], .073);
    const lamp = [.94, 0, -.58];
    turn(brushed, lamp, [[.631, .133], [.829, .104], [.926, .088]]);
    turn(cold, lamp, [[.917, .034], [.969, .034]]);
    turn(shadow, lamp, [[.902, .096], [.982, .098], [.982, .064], [.947, .04]]);
    if (!level) {
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        turn(cold, [.52 + .238 * Math.cos(a), 0, -.08 + .238 * Math.sin(a)], [[.532, .025], [.579, .025]]);
      }
      for (let i = 0; i < 5; i++) {
        const z = -.373 + i * .203;
        stamp(body, shadow, m => m.radial(2, [.97, .694, 0], [[z, .093], [z + .064, .093]], 10));
      }
      for (const x of [.327, .694]) pipe(shadow, [x, .299, -.581], [x + .065, .299, -.581], .112);
    }
  }
}

// Twin rails frame the entire 1.4 unit stroke of the print carriage.
// Footings and crossbars support both ends even at the site register.
function fabricator(get) {
  for (const level of [0, 1]) {
    const track = get('LOD' + level + '_fabricator', true, true);
    const head = get('LOD' + level + '_Gantry', true, true);
    const [iron, dark, bone, ash] = level
      ? [[61, 64], [106, 153], [111, 13], [115, 87]]
      : [[34, 89], [113, 54], [146, 84], [75, 105]];
    const beam = (m, tile, a, b, r) => stamp(m, tile, metal => metal.beam(a, b, r, 1, level ? 5 : 8));
    const caseAt = (m, tile, axis, point, rows) => stamp(m, tile, metal => metal.section(axis, point, rows));
    caseAt(track, dark, 1, [0, 0, 0], [[0, .782, .953, .155], [.153, .879, .993, .161], [.224, .804, .961, .111]]);
    caseAt(track, iron, 1, [0, 0, 0], [[.208, .722, .841, .085], [.269, .687, .794, .087]]);
    for (const d of sides) {
      const z = d * .881;
      caseAt(track, dark, 0, [0, .418, z], [[-.961, .077, .073, .032], [.961, .077, .073, .032]]);
      beam(track, ash, [-.96, .484, z], [.96, .484, z], .047);
      for (const e of sides) {
        const x = e * .882;
        caseAt(track, iron, 1, [x, 0, z], [
          [.061, .139, .138, .061], [.274, .123, .132, .065], [.539, .078, .094, .029],
        ]);
        if (!level) {
          stamp(track, dark, m => m.radial(1, [x, 0, z], [[.504, .067], [.565, .06]], 8));
          beam(track, ash, [x, .387, z], [x * .69, .186, z * .898], .04);
        }
      }
      caseAt(head, ash, 1, [-.632, 0, z], [[.419, .074, .121, .046], [.551, .095, .131, .048], [.701, .069, .104, .032]]);
      if (!level) stamp(head, dark, m => m.box([-.635, .677, z], [.169, .068, .121]));
    }
    // Offset lamp post clears the moving tool, even at full extension.
    caseAt(track, iron, 1, [.52, 0, -.97], [
      [.105, .044, .079, .02], [.597, .048, .041, .026], [.811, .05, .05, .025],
    ]);
    beam(track, dark, [.52, .793, -.981], [.52, .793, -.888], .043);
    stamp(track, dark, m => m.radial(1, [.52, 0, -.884], [[.772, .026], [.817, .026]], 8));
    if (!level) {
      for (let j = -3; j <= 3; j++) {
        const z = j * .181;
        stamp(track, dark, m => m.box([0, .265, z], [1.497, .018, .041]));
        for (const d of sides) stamp(track, ash, m =>
          m.radial(1, [d * .699, 0, z], [[.251, .033], [.289, .031]], 6));
      }
    }
    caseAt(head, dark, 2, [-.632, .637, 0], [[-.889, .085, .071, .035], [.889, .085, .071, .035]]);
    caseAt(head, iron, 1, [-.632, 0, 0], [
      [.414, .134, .092, .056], [.593, .221, .171, .085], [.741, .194, .147, .068], [.797, .117, .106, .062],
    ]);
    stamp(head, ash, m => m.radial(1, [-.632, 0, 0], [[.313, .062], [.488, .104]], level ? 6 : 12));
    if (!level) {
      for (const x of [-.719, -.545]) beam(head, ash, [x, .691, -.79], [x, .691, .79], .029);
      for (const z of [-.064, .03]) stamp(head, dark, m => m.box([-.632, .782, z], [.174, .046, .027]));
    }
  }
}

export const worksCastings = [
  ['place_works_fabricator', fabricator],
  ['place_works_gas_tap', tap],
  ['place_works_cargo_port', port],
  ['place_works_refinery', refinery],
  ['place_works_massline_core', massline],
  ['place_works_extractor', extractor],
];
