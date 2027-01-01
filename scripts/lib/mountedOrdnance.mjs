// The three inherited receivers had the same socket-shaped hole through
// their lids. Give each action its own silhouette, and keep the hardpoint,
// material splits, hooks and original outer envelope in the release kit.
const sides = [-1, 1], bore = [0, 0, 0];
const nickel = 'Remaster_Material_Mechanical_BrushedNickel';
const shadow = 'Remaster_Material_Mechanical_ShadowEnamel';
const ceramic = 'Remaster_Material_Hull_VitreousCeramic';

function gatling(get) {
  // Open six-bore rotor, overhung drum and the narrow belt shoe underneath.
  const drum = get('Gatling_Housing', true), barrels = get('Gatling_Barrel_Cluster', true);
  const web = get('Gatling_Coils_Merged', true), rim = get(nickel, true);
  const dark = get(shadow, true), tape = get('Remaster_Material_Hull_ServiceOchre', true);
  drum.radial(0, bore, [[-.2, .32], [-.09, .46], [.21, .46], [.35, .5], [1.22, .5], [1.63, .4]], 16);
  dark.radial(0, bore, [[.15, .456], [.25, .492], [.35, .485]], 16);
  web.radial(0, bore, [[1.31, .435], [1.54, .47], [1.79, .47], [1.92, .367]], 16);
  tape.radial(0, bore, [[1.514, .472], [1.655, .481]], 16);
  get('DET_ammo_feed', true).section(2, [.872, -.159, 0], [
    [-.8, .228, .209, .095], [-.695, .385, .282, .117], [-.301, .497, .312, .123],
  ]);
  tape.section(2, [.871, -.155, 0], [
    [-.675, .389, .29, .1], [-.551, .438, .309, .122],
  ]);
  // Counterweight opposite the feed, keyed into the drum wall.
  dark.section(2, [.862, -.072, 0], [[.394, .443, .191, .087], [.575, .337, .157, .061]]);
  tape.box([.949, -.077, .567], [.269, .103, .014]);
  const shoe = get('DET_mount_rail', true);
  shoe.section(1, [1.03, 0, .092], [
    [-.91, .236, .727, .077], [-.795, .251, .868, .091],
    [-.698, .163, .766, .092], [-.31, .29, .551, .088],
  ]);
  dark.section(0, [0, -.572, .133], [[1.29, .209, .145, .074], [2.11, .162, .142, .101], [2.58, .065, .106, .04]]);
  get('DET_scuff_plate', true).box([1.64, -.555, .279], [.54, .106, .023]);
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3, c = [0, .251 * Math.cos(a), .251 * Math.sin(a)];
    barrels.radial(0, c, [[1.77, .109], [4.42, .105], [4.61, .104], [4.61, .071], [4.46, .067]], 10);
    dark.radial(0, c, [[4.433, .108], [4.552, .111]], 10);
  }
  for (const x of [2.03, 3.79, 4.18]) {
    rim.radial(0, [x, 0, 0], [[-.095, .35], [-.062, .378], [.062, .378], [.09, .35]], 12);
  }
}

function heavy(get) {
  // Twin recoil cylinders slide into a broad wedge. The brake flares,
  // stepping back to the original emissive disk at the muzzle.
  const caseName = 'weapon_heavy_cannon_Material_Hull_Merged';
  const shield = get(caseName, true, false, 1), clamps = get(caseName, true);
  const slide = get('weapon_heavy_cannon_Material_Mechanical_Merged', true);
  const saddle = get(shadow, true), steel = get(nickel, true);
  shield.section(0, [0, -.073, 0], [
    [-.3, .397, .539, .21], [.061, .652, .821, .24], [1.277, .648, .821, .24],
    [1.738, .574, .769, .32], [2.221, .407, .599, .244],
  ]);
  saddle.section(0, [0, .572, 0], [[-.047, .129, .373, .095], [.249, .194, .481, .114],
    [1.317, .198, .429, .101], [1.835, .059, .29, .048]]);
  for (const d of sides) {
    const axis = [0, .28, .648 * d];
    slide.radial(0, axis, [[.19, .145], [.408, .202], [1.765, .202], [1.921, .156]], 12);
    steel.radial(0, axis, [[1.795, .117], [2.825, .117]], 10);
    slide.beam([2.78, .28, d * .648], [3.32, 0, d * .394], .146, 1, 8);
    for (const x of [.517, 1.587]) clamps.radial(0, axis, [[x, .199], [x + .102, .201]], 10);
  }
  for (let i = 0; i < 4; i++) steel.box([.432 + i * .191, .742, 0], [.085, .053, .716]);
  slide.radial(0, bore, [[1.65, .555], [2.077, .566], [3.33, .461], [3.63, .382], [5.27, .323],
    [5.568, .486], [5.963, .486], [6.111, .372], [6.111, .314], [5.934, .286]], 16);
  for (const x of [2.387, 3.18]) {
    clamps.section(0, [x, 0, 0], [[-.131, .518, .549, .271], [.027, .581, .598, .263], [.135, .553, .564, .29]]);
  }
  steel.radial(0, bore, [[3.674, .398], [3.799, .397], [3.846, .35], [4.644, .349]], 16);
  saddle.radial(0, bore, [[5.471, .452], [5.568, .494], [5.796, .494]], 16);
}

function lance(get) {
  // The ceramic prongs stand off the crystal. A pair of swept vanes
  // spans the old emitter diameter without the floating neon hoops.
  const name = 'weapon_lance_Material_Hull_Merged';
  const root = get(name, true, false, 1), vanes = get(name, true);
  const body = get('weapon_lance_Material_Mechanical_Merged', true);
  const lens = get('weapon_lance_Material_Accent_Merged', true);
  const jaws = get(ceramic, true), spine = get(shadow, true), rim = get(nickel, true);
  root.section(0, bore, [[-.3, .194, .312, .122], [.24, .4, .574, .201],
    [1.032, .4, .574, .201], [1.793, .261, .39, .177]]);
  spine.section(0, [0, .302, 0], [[.211, .115, .223, .069], [.852, .192, .248, .104], [2.533, .061, .115, .052]]);
  body.radial(0, bore, [[1.187, .373], [2.002, .375], [2.71, .46], [3.405, .4], [4.28, .249], [6.412, .163]], 12);
  lens.radial(0, bore, [[2.06, .403], [2.211, .413]], 12);
  lens.radial(0, bore, [[4.077, .258], [6.331, .213], [7.147, .096]], 10);
  const wing = [[.315, 1.28, .176, .119], [.721, .527, .095, .064], [.85, .219, .074, .051]];
  for (const d of sides) {
    const sweep = wing.map(([z, x, y, b]) => [d * z, x, y, b]);
    vanes.section(2, [2.449, 0, 0], d < 0 ? sweep.reverse() : sweep);
    // A tall shoulder by the vanes, dropping to a needle at the nose.
    jaws.section(0, [0, 0, d * .264], [
      [2.595, .31, .134, .103], [2.993, .535, .215, .149], [3.386, .481, .213, .129],
      [4.514, .253, .209, .126], [6.971, .084, .073, .044], [7.35, .039, .043, .025],
    ]);
    rim.beam([6.214, 0, d * .279], [6.601, 0, d * .157], .078, 1, 6);
  }
  for (const x of [3.457, 3.703, 3.944]) rim.radial(0, bore, [[x, .438], [x + .088, .424]], 10);
}

function pulse(get) {
  // A compact, insulated pressure bottle with three transverse louvers.
  const name = 'weapon_pulse_cannon_Material_Hull_Merged';
  const rear = get(name, true, false, 1), bands = get(name, true);
  const core = get('weapon_pulse_cannon_Material_Mechanical_Merged', true);
  const cover = get(ceramic, true), rib = get(nickel, true), rubber = get(shadow, true);
  rear.section(0, bore, [[-.15, .218, .32, .129], [.089, .448, .5, .226],
    [.806, .448, .5, .227], [1.399, .318, .342, .168]]);
  core.radial(0, bore, [[.821, .408], [1.143, .444], [2.341, .408], [3.421, .361],
    [4.228, .264], [4.598, .253], [4.598, .192], [4.479, .146]], 16);
  rubber.radial(0, bore, [[.928, .416], [1.063, .468], [1.411, .472]], 16);
  for (const x of [1.448, 1.674, 1.9]) {
    bands.radial(0, bore, [[x, .438], [x + .04, .497], [x + .118, .5], [x + .157, .449]], 16);
  }
  for (const d of sides) {
    cover.section(0, [0, 0, d * .304], [
      [2.133, .301, .117, .069], [2.327, .373, .194, .127],
      [3.124, .331, .18, .095], [3.897, .118, .088, .055],
    ]);
    rib.section(0, [0, d * .338, 0], [[1.972, .177, .132, .095], [2.603, .182, .167, .096],
      [3.588, .036, .081, .029]]);
  }
  rib.radial(0, bore, [[3.836, .318], [4.073, .318], [4.13, .296]], 12);
  rubber.radial(0, bore, [[4.257, .281], [4.342, .3], [4.492, .292]], 16);
}

function rail(get) {
  // A split rectangular track and a visible air gap at the front. Small
  // transverse checks replace the full-width emissive rings.
  const stock = get('Rail_Breech', true), spring = get('weapon_railgun_Material_Accent_Merged', true);
  const action = get('weapon_railgun_Material_Mechanical_Merged', true);
  const guard = get(ceramic, true), strips = get(nickel, true), dark = get(shadow, true);
  stock.section(0, bore, [[-.2, .315, .234, .089], [.115, .45, .445, .137],
    [.866, .45, .445, .145], [1.826, .242, .354, .119]]);
  dark.section(0, [0, .313, 0], [[.146, .185, .145, .083], [.788, .207, .156, .083],
    [2.248, .064, .111, .061]]);
  action.section(0, bore, [[1.097, .333, .403, .129], [2.197, .284, .394, .098],
    [4.079, .182, .317, .079]]);
  for (const d of sides) {
    action.section(0, [0, 0, d * .238], [[1.34, .249, .168, .091],
      [4.225, .219, .126, .076], [5.79, .149, .116, .076], [6.1, .076, .083, .037]]);
    strips.section(0, [0, .174, d * .236], [
      [2.812, .116, .114, .081], [4.295, .101, .107, .055], [5.808, .022, .061, .017],
    ]);
    for (const x of [1.466, 2.287, 3.108]) {
      guard.section(0, [x, 0, d * .329], [[-.057, .343, .106, .074], [.306, .326, .134, .085], [.674, .249, .088, .053]]);
      spring.section(0, [x, 0, d * .261], [[.361, .356, .142, .085], [.431, .341, .144, .091]]);
    }
  }
}

function turret(get) {
  // A low turntable with the fork passing through both trunnions.
  const bed = get('Turret_Base', true), head = get('Turret_Head', true);
  const ring = get('weapon_turret_dual_Material_Mechanical_Merged', true);
  const yoke = get('Turret_Charge_Block', true), dark = get(shadow, true), liner = get(nickel, true);
  bed.radial(1, [.814, 0, 0], [[-1.05, .69], [-.953, .835], [-.775, .835],
    [-.582, .58], [-.322, .58], [-.118, .786]], 16);
  ring.radial(1, [.814, 0, 0], [[-.31, .635], [-.142, .921], [.048, .921], [.194, .806]], 16);
  liner.radial(1, [.814, 0, 0], [[-.111, .935], [-.036, .935]], 16);
  head.section(0, [0, .525, 0], [[-.25, .213, .665, .134], [.062, .394, 1.125, .207],
    [.823, .421, 1.125, .266], [1.539, .303, .994, .211]]);
  yoke.section(0, [0, .58, 0], [[1.405, .371, .912, .177], [1.758, .307, .924, .181], [1.944, .155, .814, .122]]);
  dark.section(0, [0, .89, 0], [[.189, .117, .337, .088], [.799, .16, .356, .078], [1.517, .052, .243, .048]]);
  for (const d of sides) {
    const z = .62 * d, axis = [0, .58, z];
    get('Turret_Barrel_' + z, true).radial(0, axis,
      [[1.521, .249], [2.184, .265], [2.611, .193], [4.674, .145]], 12);
    get('Turret_Muzzle_' + z, true).radial(0, axis,
      [[4.284, .156], [4.476, .238], [4.782, .239], [4.865, .202], [4.865, .124], [4.59, .115]], 12);
    liner.radial(0, axis, [[2.154, .281], [2.272, .281], [2.539, .225], [3.134, .209]], 12);
    dark.radial(0, axis, [[4.442, .227], [4.494, .255], [4.592, .255]], 12);
    for (const x of [.245, .508, .771]) ring.box([x, .922, d * .612], [.146, .088, .451]);
  }
}

export const mountedOrdnance = [
  ['SF_WEAPON_GATLING', gatling],
  ['SF_WEAPON_HEAVY_CANNON', heavy],
  ['SF_WEAPON_LANCE', lance],
  ['SF_WEAPON_PULSE_CANNON', pulse],
  ['SF_WEAPON_RAILGUN', rail],
  ['SF_WEAPON_TURRET_DUAL', turret],
];
