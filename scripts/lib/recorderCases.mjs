// Survey gear has to survive the towing eye taking a hit. Bodies are
// rebuilt inside the original hard cases; the real instruments, carry
// handles, notches, tow eyes and living folds are separate source parts.
const sides = [-1, 1];

function receiver(get, model) {
  const shell = get('Hull', true), lid = get('Armor', true);
  const gasket = get('MechanicalDark'), steel = get('BrushedMetal');

  // Three cuts of the same Charon casting. The dish needs a deep round
  // isolation cup, the shift register slots into a rack, and the damaged
  // maintenance unit can be lifted out by its two exposed side skids.
  const foot = [.68, .38, .54][model];
  shell.section(1, [0, 0, 0], [
    [-.944, 1.07, 1.62, foot], [-.85, 1.28, 1.83, foot],
    [-.53, 1.28, 1.83, foot], [-.33, 1.38, 1.95, .4],
    [.45, 1.38, 1.95, .4], [.68, 1.44, 2, .41],
    [.86, 1.44, 2, .41], [.97, 1.33, 1.86, .36],
  ]);
  gasket.section(1, [0, 0, 0], [
    [.75, 1.47, 1.99, .44], [.87, 1.47, 1.99, .44],
    [.95, 1.38, 1.91, .38],
  ]);
  lid.section(1, [0, 0, 0], [
    [.931, 1.39, 1.93, .4], [1.017, 1.39, 1.93, .4], [1.065, 1.31, 1.85, .33],
  ]);
  // Through-pin of the massline shackle, on the -X end.
  gasket.radial(0, [0, 0, 0], [[-1.983, .41], [-1.885, .52]], 12);
  steel.radial(0, [0, 0, 0], [[-2, .21], [-1.995, .3], [-1.984, .35]], 12);

  for (const d of sides) {
    // A rubber return wraps the lid near the handle. Two claws pull
    // down the skirt either side of the slack well.
    gasket.section(2, [-1.19, .23, d * 1.40], [
      [-.085, .46, .57, .12], [.085, .46, .57, .12],
    ]);
    for (const x of [-1.48, -.92]) {
      steel.box([x, .59, d * 1.439], [.115, .76, .122]);
      steel.beam([x, .88, d * 1.435], [x, 1.041, d * 1.155], .083, 1, 4);
    }
    for (let i = 0; i <= model; i++) {
      lid.box([-1.41 + i * .205, -.017, d * 1.489], [.115, .29, .019]);
    }
    if (model === 0) {
      // Nested side bosses carry the dish's elastomer bushings.
      const mid = [.59, .061, d * 1.31];
      gasket.radial(2, mid, [[-.118, .626], [.118, .626]], 12);
      steel.radial(2, mid, [[-.15, .494], [.15, .494]], 12);
      gasket.radial(2, mid, [[-.19, .355], [.19, .355]], 12);
      steel.beam([.59, .011, d * 1.355], [1.39, .69, d * 1.401], .092, 1, 6);
    } else if (model === 1) {
      gasket.box([.427, .094, 1.382 * d], [2.1, 1.01, .075]);
      for (let i = 0; i < 6; i++) {
        const x = -.47 + i * .35;
        steel.section(1, [x, 0, d * 1.357], [
          [-.567, .06, .087, .042], [-.33, .143, .087, .042],
          [.4, .143, .087, .042], [.597, .08, .087, .042],
        ]);
      }
    } else {
      for (const x of [-.35, 1.29]) gasket.box([x, -.271, 1.318 * d], [.29, .81, .274]);
      steel.beam([-.52, -.287, 1.411 * d], [1.48, -.287, 1.411 * d], .089, 1, 8);
      for (const x of [-.4, .86]) {
        steel.beam([x, 1.01, 1.25 * d], [x + .22, -.265, 1.384 * d], .082);
      }
    }
    // The inset sole lands on two full-length rubber runners.
    gasket.section(0, [0, -.846, .915 * d], [
      [-1.69, .083, .106, .039], [-1.29, .154, .224, .073],
      [1.29, .154, .224, .073], [1.69, .083, .106, .039],
    ]);
    // White register bars survive under a folded antenna. No extra lamp.
    gasket.box([.62, 1.056, d * 1.105], [1.62, .057, .211]);
    for (let i = 0; i <= model; i++) {
      steel.box([.03 + .323 * i, 1.088, d * 1.105], [.184, .039, .152]);
    }
  }
  // Distinguish them even on the overhead map side. The service case
  // carries a braided pigtail to the remains of the mast.
  if (model === 0) {
    gasket.radial(1, [1.05, 0, 0], [[1.025, .824], [1.081, .769]], 16);
    steel.radial(1, [1.05, 0, 0], [[1.072, .717], [1.098, .694]], 16);
  } else if (model === 1) {
    for (const d of sides) {
      steel.beam([.027, 1.067, .759 * d], [1.5, 1.067, .759 * d], .067, 1, 4);
    }
  } else {
    const cable = [[-.24, 1.047, .383], [.063, 1.23, .548],
      [.31, 1.246, .804], [.797, 1.171, .787], [1.08, 1.147, .494]];
    for (let i = 1; i < cable.length; i++) gasket.beam(cable[i - 1], cable[i], .071, 1, 6);
  }
}

function thimble(get) {
  const black = get('MechanicalDark', true), cap = get('Armor', true), silver = get('BrushedMetal');
  // The outer bumpers keep the original projected corner radius after
  // centering the asymmetric spindle. Only the waist recedes.
  const corner = .1009;
  black.section(1, [0, 0, 0], [
    [-.578, .469, .77, .205], [-.505, .63, .957, .257],
    [-.36, .675, 1, corner], [-.275, .654, .932, .199],
    [.274, .675, .932, .217], [.361, .675, 1, corner],
    [.503, .675, 1, corner], [.602, .548, .863, .163],
  ]);
  cap.section(1, [-.05, 0, 0], [
    [.555, .561, .836, .165], [.632, .53, .804, .148], [.655, .488, .762, .12],
  ]);
  // Narrow ledge behind the four small index stamps and the lamp.
  black.section(2, [-.22, -.043, 0], [
    [.595, .522, .265, .06], [.685, .491, .237, .047],
  ]);
  // Black tape drum with an alloy keeper.
  black.radial(1, [.183, 0, 0], [[.639, .411], [.676, .386]], 16);
  silver.radial(1, [.183, 0, 0], [[.659, .29], [.68, .277]], 12);
  black.radial(1, [.183, 0, 0], [[.677, .179], [.687, .163]], 10);
  for (const d of sides) {
    silver.box([-.24, .477, d * .62], [1.06, .091, .105]);
    cap.box([-.282, -.413, d * .616], [.967, .114, .113]);
    silver.section(1, [.527, 0, d * .595], [
      [-.492, .035, .074, .021], [-.302, .068, .13, .035],
      [.409, .079, .13, .036], [.568, .032, .078, .021],
    ]);
  }
  for (const z of [-.359, .359]) {
    silver.box([0, -.566, z], [1.47, .068, .132]);
  }
  black.box([-.439, .655, 0], [.247, .027, .705]);
  for (let i = 0; i < 4; i++) silver.box([-.439, .673, -.257 + .171 * i], [.183, .021, .078]);
}

export const recorderCases = [
  ['SF_PROP_BORROWED_VOICE_A', get => receiver(get, 0)],
  ['SF_PROP_BORROWED_VOICE_B', get => receiver(get, 1)],
  ['SF_PROP_BORROWED_VOICE_C', get => receiver(get, 2)],
  ['SF_PROP_THIMBLE_RECORDER', thimble],
];
