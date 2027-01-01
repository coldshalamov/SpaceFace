// Shape each airfoil at stations along +Z. Keep leading edges thin,
// with the high point just aft of them and the mount at the original root.
function skin(metal, rows) {
  metal.sweep(2, [0, 0, 0], rows.map(([z, aft, nose, h, y = 0]) => {
    const chord = nose - aft;
    return [z, [
      [aft, y - h * .23], [aft + chord * .38, y - h * .83], [nose - chord * .214, y - h],
      [nose, y - h * .1], [nose, y + h * .13], [nose - chord * .214, y + h],
      [aft + chord * .38, y + h * .93], [aft, y + h * .28],
    ]];
  }));
}

function delta(get) {
  const foil = get('Delta_Main', true), band = get('fin_delta_Material_Mechanical_Merged', true);
  const light = get('Delta_Edge', true);
  skin(foil, [
    [0, 0, 4.782, .109], [.15, .019, 5.2, .11], [3.892, .462, 4.239, .084],
    [4.2, .5, 4.16, .079], [4.8, 1.193, 4, .067], [5.5, 2, 2.186, .041],
  ]);
  // A swept outboard shoe follows both angles of the delta tip.
  skin(band, [[4.144, .576, 4.098, .052, .06], [4.765, 1.256, 3.968, .09, .078],
    [5.469, 2.007, 2.19, .053, .05]]);
  light.beam([1.613, .134, 4.769], [2.093, .117, 5.276], .037, 1, 6);
  light.beam([2.093, .117, 5.276], [3.646, .14, 4.691], .038, 1, 6);
  skin(band, [[.116, .221, 2.289, .096, .057], [1.421, .42, 1.249, .063, .064],
    [1.736, .501, .71, .039, .057]]);
  band.section(2, [1.01, .146, 0], [[.12, .367, .157, .117], [.523, .31, .152, .071], [1.16, .106, .065, .032]]);
  for (let j = 0; j < 3; j++) {
    const z = .55 + j * .287;
    band.beam([3.366, .097, z], [4.518 - j * .138, .084, z - .194], .054, 1, 4);
  }
  band.beam([.775, .078, 1.489], [1.327, .076, 4.313], .031, 1, 4);
}

function swept(get) {
  const foil = get('Swept_Blade', true), rail = get('fin_swept_smuggler_Material_Mechanical_Merged', true);
  const light = get('Swept_Edge', true);
  skin(foil, [[0, -.2, 4.164, .09], [.25, -.177, 4.8, .087], [1.2, -.095, 2.3, .079],
    [3.6, .115, 1, .068], [4, .15, .31, .044]]);
  // Inboard black heat shield. The cyan strip follows the dogleg and
  // stops short of the tip instead of taking a shortcut through space.
  skin(rail, [[.123, .041, 3.925, .052, .059], [1.142, .122, 2.219, .073, .074],
    [3.512, .222, .945, .064, .057], [3.803, .263, .421, .052, .034]]);
  rail.section(2, [.588, .117, 0], [[.096, .291, .083, .038], [.908, .252, .067, .042], [2.713, .087, .046, .032]]);
  light.beam([3.97, .088, .423], [2.094, .127, 1.084], .037, 1, 6);
  light.beam([2.094, .127, 1.084], [.835, .108, 3.48], .042, 1, 6);
  for (let j = 0; j < 3; j++) {
    const z = .37 + j * .315;
    foil.beam([.978, .135, z], [1.955 - j * .242, .138, z - .118], .041, 1, 4);
  }
}

function crystal(get) {
  const foil = get('Crystal_Plane', true);
  const veins = get('fin_crystalline_Material_Accent_Merged_2', true);
  const studs = get('fin_crystalline_Material_Accent_Merged', true);
  // Cleave the foil into long facets with one central vein. Short branches
  // radiate from alternate sides rather than three crossing neon sticks.
  skin(foil, [[0, 0, 3.01, .089], [.3, -.056, 3.8, .108], [1.6, -.3, 3.265, .11],
    [2, -.174, 3.1, .108], [3.5, .3, 2.251, .091], [4.3, 1.61, 1.8, .038]]);
  skin(foil, [[.068, .266, 2.142, .093, .061], [1.54, .763, 1.841, .111, .073],
    [3.253, 1.327, 1.722, .076, .064], [4.071, 1.591, 1.697, .046, .039]]);
  for (const [a, b] of [
    [[1.142, .151, .171], [1.43, .171, 1.669]],
    [[1.43, .171, 1.669], [1.635, .125, 3.482]],
    [[1.278, .159, .84], [3.341, .091, .508]],
    [[1.369, .173, 1.447], [.864, .156, 1.871]],
    [[.864, .156, 1.871], [.104, .057, 2.527]],
    [[1.486, .164, 2.211], [2.659, .093, 2.031]],
    [[1.589, .144, 3.11], [.887, .082, 3.492]],
  ]) veins.beam(a, b, .028, 1, 5);
  for (const [x, y, z] of [[1.43, .2, 1.669], [1.635, .163, 3.482], [3.341, .135, .508], [.104, .104, 2.527]]) {
    studs.radial(1, [x, 0, z], [[.016, .097], [y - .024, .083], [y, .029]], 5);
  }
}

function stabilator(get) {
  const foil = get('fin_stabilator_Material_Hull_Merged', true);
  const shaft = get('fin_stabilator_Material_Mechanical_Merged', true);
  const light = get('fin_stabilator_Material_Accent_Merged', true);
  // Raised spar carries both tips. Wrap the stock pivot in two
  // asymmetric fairings and leave the spindle exposed between them.
  shaft.section(1, [.525, 0, 0], [[-.175, .79, .725, .219], [.233, .623, .585, .151],
    [.493, .487, .353, .114]]);
  shaft.radial(2, [1.122, .454, 0], [[-1.604, .126], [1.604, .126]], 10);
  skin(foil, [[-1.8, .069, 2.452, .066, .438], [-1.171, -.2, 3.818, .109, .458],
    [0, .013, 4.6, .127, .472], [1.171, -.2, 3.818, .109, .458], [1.8, .069, 2.452, .066, .438]]);
  shaft.section(2, [1.119, .529, 0], [[-1.604, .211, .077, .033], [-.72, .263, .131, .069],
    [.72, .263, .131, .069], [1.604, .211, .077, .033]]);
  for (const d of [-1, 1]) {
    const z = d * 1.371;
    shaft.section(1, [2.848, 0, z], [[.441, .173, .421, .101], [.58, .114, .363, .071]]);
    light.section(1, [2.852, 0, z], [[.552, .083, .29, .059], [.614, .057, .241, .035]]);
    shaft.beam([1.218, .582, d * .631], [3.799, .501, d * .68], .059, 1, 5);
  }
}

function radiator(get) {
  const vanes = get('fin_radiator_grid_Material_Hull_Merged', true);
  const iron = get('fin_radiator_grid_Material_Mechanical_Merged', true);
  // Air gaps between folded vanes. Three fluid galleries carry the
  // panel load, leaving the underside open all the way to the tip.
  iron.section(1, [1.8, 0, .203], [[-.12, .203, 1.8, .151], [.233, .151, 1.737, .139]]);
  for (const x of [.186, 1.729, 3.271]) {
    iron.section(2, [x, .054, 0], [[.169, .159, .174, .074], [3.39, .112, .153, .063], [3.723, .061, .119, .039]]);
  }
  iron.section(1, [1.722, 0, 3.628], [[-.085, .172, 1.671, .144], [.179, .12, 1.602, .098]]);
  const fold = [[.015, .059], [.165, -.111], [.228, -.026], [.149, .213]];
  for (let i = 0; i < 8; i++) {
    const z = .403 + i * .401;
    for (const x of [.167, 1.719]) {
      vanes.sweep(0, [x, 0, z], [[0, fold], [1.57, fold]]);
    }
  }
  for (const x of [.219, 1.731, 3.28]) iron.beam([x, .232, .296], [x, .232, 3.587], .048, 1, 6);
}

export const flightSurfaces = [
  ['SF_FIN_CRYSTALLINE', crystal],
  ['SF_FIN_DELTA', delta],
  ['SF_PART_FIN_SWEPT_SMUGGLER', swept],
  ['SF_FIN_STABILATOR', stabilator],
  ['SF_FIN_RADIATOR_GRID', radiator],
];
