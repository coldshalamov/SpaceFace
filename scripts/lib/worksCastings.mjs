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

export const worksCastings = [
  ['place_works_extractor', extractor],
];
