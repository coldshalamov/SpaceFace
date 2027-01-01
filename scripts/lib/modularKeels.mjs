// Legacy modular shipyard stock. Reuse the authored material leaves and
// mount transforms. Keep the major volumes at distance and reserve small
// welds, hatches, ducts and running marks for the nearest model.
import { duct } from './fittingDuct.mjs';

const sides = [-1, 1];

function yard(type, build) {
  return ['SF_HULL_' + type, (get, _, nodeAt) => {
    // The dark patrol sheets were being multiplied by the same grey as
    // the pale freighter. Keep the body finish strictly reflective.
    const enamel = {
      FIGHTER: [.72, .746, .746], INTERCEPTOR: [.685, .652, .619],
      GUNSHIP: [.591, .584, .556], FRIGATE: [.592, .608, .639],
      MINER: [.578, .538, .502], MULTIROLE: [.485, .47, .457],
    }[type];
    // Only the signal inlays get a low floor in the shadow of a rock.
    // The gunship, frigate, carrier and cutter already have their own.
    const inlay = {
      FIGHTER: ['nav_stripe', [.037, .114, .146]],
      INTERCEPTOR: ['sodium_stripe', [.179, .046, .014]],
      FREIGHTER: ['rust_stripe', [.163, .091, .021]],
      CORVETTE: ['escort_nav_stripe', [.041, .106, .12]],
      MINER: ['rust_stripe', [.156, .063, .012]],
    }[type];
    if (inlay) {
      const [leaf, light] = inlay;
      nodeAt('LOD0_DET_' + leaf).getMesh().listPrimitives()[0].getMaterial().setEmissiveFactor(light);
    }
    for (const level of [0, 1, 2]) {
      const name = 'LOD' + level + '_HULL_' + type + (level ? '_SILHOUETTE' : '_MAIN');
      const hull = get(name, true);
      if (enamel) nodeAt(name).getMesh().listPrimitives()[0].getMaterial().setBaseColorFactor([...enamel, 1]);
      const detail = name => get('LOD0_DET_' + name, true);
      build(hull, level, detail);
    }
  }];
}

// Loft a set of frames normal to the keel. Each station has its own
// sheer line and chine. At range keep the section's extreme points only.
function loft(m, rows, z = 0, far = false) {
  m.sweep(0, [0, 0, z], rows.map(([x, y, h, w, cut = .34]) => {
    const a = w * (1 - cut), b = h * (1 - cut);
    return [x, far ? [[y - h, 0], [y, -w], [y + h, 0], [y, w]] : [
      [y - h, -a], [y - h, a], [y - b, w], [y + b, w],
      [y + h, a], [y + h, -a], [y + b, -w], [y - b, -w],
    ].reverse()];
  }));
}

function exhaust(m, x, y, z, r, count = 12) {
  const c = [x, y, z];
  duct(m, c, [[0, r], [r * .26, r], [r * 1.36, r * .74],
    [r * 1.36, r * .46], [r * .08, r * .79], [0, r * .82]], count);
  m.radial(0, c, [[r * .81, r * .641], [r * 1.86, r * .68]], count);
}

function visor(m, x, y, z, len, w, h) {
  loft(m, [[x, y, .48 * h, w * .683], [x + len * .26, y, h, w],
    [x + len * .64, y, h * .92, .943 * w], [x + len, y - .19 * h, .18 * h, w * .432]], z);
}

function patrol(m, level, det) {
  const far = level === 2;
  loft(m, [[-4.958, .04, .406, .574], [-2.84, .08, .453, .867],
    [.64, .033, .467, .756], [3.11, .11, .29, .47], [5.299, .1, .114, .127]], 0, far);
  for (const d of sides) {
    // Cranked trailing edge and raised tip rails leave a clean delta at chase size.
    const wing = [[.458, -3.849, 3.264, .195, .04], [1.172, -3.23, 1.72, .139, .073],
      [2.702, -4.567, -2.312, .072, .205], [2.942, -4.416, -2.977, .057, .212]];
    wingSlab(m, d, wing, far);
    if (far) continue;
    loft(m, [[-4.416, .219, .11, .106], [-3.616, .213, .171, .148], [-2.533, .204, .061, .065]], d * 2.77);
    loft(m, [[-4.34, .074, .291, .394], [-2.341, .124, .338, .473],
      [.183, .102, .142, .148]], d * .931);
    if (level) continue;
    exhaust(det('reactor_vent'), -4.674, .081, d * .938, .302);
    det('nav_stripe').beam([.63, .239, d * 1.22], [-3.076, .278, d * 2.699], .057, 1, 5);
    det('wing_root_rib').beam([-3.747, .322, d * .917], [-.477, .283, d * .802], .112, 1, 6);
    for (let i = 0; i < 4; i++) det('heat_scorch').box([-3.691 + i * .328, .396, d * .936], [.151, .127, .574]);
    det('hardpoint_collar').radial(1, [-1.91, 0, d * 1.538], [[.132, .208], [.247, .21], [.299, .141]], 8);
  }
  if (far) return;
  visor(m, -.73, .414, 0, 2.697, .562, .477);
  loft(m, [[-2.721, -.245, .28, .413], [.877, -.306, .185, .371], [2.477, -.12, .117, .161]]);
  if (level) return;
  for (const d of sides) {
    det('bounty_weld').beam([-.45, .769, .286 * d], [.664, .835, .335 * d], .055, 1, 6);
    det('bounty_weld').beam([.664, .835, .335 * d], [1.852, .441, .117 * d], .046, 1, 6);
  }
  exhaust(det('bounty_weld'), -5.15, .043, 0, .438);
  det('sensor_nose').radial(0, [0, .094, 0], [[4.393, .231], [4.658, .232], [4.883, .126]], 8);
  for (const x of [-1.711, -1.318]) det('patrol_stencil').box([x, .493, 0], [.19, .1, .884]);
}

function wingSlab(m, side, rows, far) {
  const order = side === 1 ? rows : [...rows].reverse();
  m.sweep(2, [0, 0, 0], order.map(([z, a, b, h, y]) => {
    const ridge = a + (b - a) * .661;
    return [z * side, far ? [[a, y], [ridge, y - h], [b, y], [ridge, y + h]]
      : [[a, y - h * .213], [ridge, y - h], [b, y - h * .161],
        [b, y + h * .167], [ridge, y + h], [a, y + h * .227]]];
  }));
}

// Pursuit sled. The two prongs carry the intakes, the high narrow
// spine feeds the afterburner. A clear slot runs aft of each root.
function pursuit(m, level, det) {
  const far = level === 2;
  loft(m, [[-5.218, .031, .291, .364], [-2.931, .18, .44, .732],
    [1.378, .147, .325, .422], [5.75, .092, .088, .102]], 0, far);
  loft(m, [[-3.841, .381, .237, .274], [-2.171, .651, .44, .209],
    [-.05, .424, .198, .182], [1.438, .311, .092, .096]], 0, far);
  for (const d of sides) {
    wingSlab(m, d, [[.319, -2.46, 3.521, .134, .144], [1.04, -3.025, 1.97, .158, .148],
      [2.696, -5.077, -4.13, .071, .444]], far);
    loft(m, [[-4.357, .114, .223, .272], [-2.597, .194, .382, .441],
      [.06, .216, .294, .312], [2.537, .174, .089, .086]], d * 1.038, far);
    if (level) continue;
    exhaust(det('afterburner_soot'), -4.884, .119, d * 1.037, .328);
    det('sodium_stripe').beam([-4.588, .463, d * 2.563], [1.014, .297, d * .597], .058, 1, 6);
    det('wing_root_rib').beam([-3.281, .479, d * 1.029], [-.137, .478, d * 1.039], .103, 1, 6);
    det('hardpoint_collar').radial(0, [0, .176, d * 1.038], [[1.389, .192], [1.78, .2], [2.144, .105]], 8);
    for (let i = 0; i < 4; i++) det('heat_scorch').beam([-2.49 + i * .269, .54, d * .763],
      [-2.338 + i * .269, .49, d * 1.263], .071, 1, 4);
  }
  if (far) return;
  visor(m, .379, .389, 0, 2.46, .338, .281);
  if (level) return;
  for (const d of sides) {
    det('sodium_stripe').beam([-4.117, .389, d * 1.046], [-3.079, .533, d * 1.046], .059, 1, 6);
  }
  exhaust(det('reactor_vent'), -5.45, .042, 0, .295);
  det('sensor_nose').radial(0, [0, .104, 0], [[4.612, .163], [4.969, .171], [5.164, .132]], 8);
  det('pursuit_weld').beam([-2.178, .959, 0], [-.268, .597, 0], .113, 1, 8);
}

// Line freighter. An arched bridge looks back down a pair of separate
// pressurised freight racks. Leave the central truss visible between loads.
function lineHauler(m, level, det) {
  const far = level === 2;
  loft(m, [[-5.342, 0, .78, .793], [-3.692, .09, 1.181, .87],
    [2.184, .127, .759, .733], [3.011, .169, 1.182, 1.656], [5.824, .026, .378, .739]], 0, far);
  for (const d of sides) {
    const z = d < 0 ? -1.346 : 1.353;
    if (far) {
      loft(m, [[-4.77, .153, 1.253, .839], [2.295, .153, 1.253, .839]], z, true);
      continue;
    }
    for (let i = 0; i < 3; i++) {
      const x = -4.697 + i * 2.257;
      m.section(0, [x, .153, z], [[0, 1.13, .708, .379], [.202, 1.303, .839, .39],
        [1.947, 1.303, .839, .39], [2.145, 1.13, .708, .379]]);
      if (level) continue;
      for (const u of [.28, 1.821]) {
        det('superstructure_rib').section(0, [x, .153, z], [[u, 1.302, .833, .294], [u + .144, 1.302, .833, .294]]);
        det('container_latch').box([x + u + .072, 1.485, z], [.309, .125, .488]);
      }
      det('manifest_stencil').box([x + .794, 1.446, z], [.445, .055, .567]);
    }
    loft(m, [[-5.106, .093, .547, .582], [-4.693, .094, .619, .61], [-3.727, .11, .672, .566]], d * 1.067);
    if (!level) {
      exhaust(det('exhaust_soot'), -5.55, .098, d * 1.064, .612);
      det('dock_scrape').beam([2.742, .741, d * 1.268], [4.997, .261, d * .909], .17, 1, 6);
      det('field_weld').beam([-4.718, .811, d * .623], [2.57, .683, d * .537], .102, 1, 6);
    }
  }
  loft(m, [[1.924, .808, .373, .494], [2.675, 1.327, .862, .862], [3.405, 1.137, .628, .694]], 0, far);
  if (far) return;
  visor(m, 2.193, 1.986, 0, 1.983, 1.213, .467);
  if (level) return;
  exhaust(det('cargo_bay_rim'), -5.538, .033, 0, .668);
  for (const d of sides) {
    for (const x of [-4.091, -1.834, .423]) det('rust_stripe').box([x, 1.46, d * 1.615], [.148, .067, .357]);
  }
  det('rust_stripe').section(2, [3.622, 2.028, 0], [[-.924, .146, .123, .047], [.924, .146, .123, .047]]);
}

// A front-loading pit vessel. The hopper is a hollow casting with an
// open throat. The chair rides to port, away from the teeth and cables.
function pit(m, level, det) {
  const far = level === 2;
  loft(m, [[-4.861, 0, .831, .754], [-2.493, -.042, 1.333, 1.866],
    [1.772, -.19, 1.09, 1.909], [4.511, -.243, .741, 1.438], [5.51, -.108, .264, .724]], 0, far);
  const bucket = [
    [.375, 1.42, 1.88, .533], [1.691, 1.828, 2.286, .517],
    [1.691, 1.509, 1.951, .401], [.78, 1.167, 1.597, .341],
  ];
  m.section(1, [-.022, 0, .386], bucket);
  for (const d of sides) {
    const z = d < 0 ? -2.102 : 2.01;
    loft(m, [[-3.817, .022, .708, .487], [-2.557, .039, .744, .691],
      [2.154, -.047, .657, .595], [4.128, -.37, .452, .42]], z, far);
    loft(m, [[2.52, -.092, .622, .654], [4.667, -.351, .633, .531],
      [5.801, -.176, .263, .279]], d * 1.58, far);
    if (level) continue;
    exhaust(det('exhaust_soot'), -4.355, .053, z, .491);
    det('chute_scar').beam([-.717, 1.527, 1.88 * d + .26], [2.593, .235, z], .127, 1, 8);
    det('cargo_latch').radial(2, [3.285, -.302, d * 1.86], [[-.405, .429], [.405, .429]], 10);
    for (let i = 0; i < 3; i++) {
      det('rust_stripe').beam([4.181 + i * .338, .301 - i * .069, d * 1.298],
        [4.351 + i * .338, .292 - i * .067, d * 1.738], .092, 1, 4);
    }
    for (const x of [-1.82, 1.76]) {
      det('ore_dust_cake').beam([x, .176, z], [x, 1.649, .386 + d * 1.696], .148, 1, 6);
    }
  }
  loft(m, [[-3.733, .657, .62, .529], [-2.704, 1.297, 1.247, .667],
    [-1.641, 1.732, .559, .396]], -1.467, far);
  if (far) return;
  visor(m, -3.46, 2.357, -1.537, 2.329, .847, .629);
  if (level) return;
  exhaust(det('dock_scrape'), -5.15, 0, 0, .771);
  for (const d of sides) {
    det('hopper_rim').beam([-2.081, 1.691, .386 + 1.691 * d], [1.991, 1.691, .386 + 1.691 * d], .144, 1, 8);
  }
  det('manifest_stencil').section(2, [-1.648, 2.461, 0], [[-2.086, .148, .157, .041], [-1.028, .148, .157, .041]]);
}

// Smuggler's cutter. A chain of odd replacement plates on the wide
// shoulder, a taller engine under the other. Retain the welded fin lands.
function runner(m, level, det) {
  const far = level === 2;
  loft(m, [[-5.112, .051, .72, .942], [-3.63, -.102, 1.231, 1.529],
    [-.8, -.073, 1.24, 1.647], [2.652, .159, .743, 1.156], [6.611, .026, .268, .278]], 0, far);
  loft(m, [[-5.34, .027, .697, .593], [-3.694, .136, .983, .857],
    [.827, .084, .648, .53], [3.81, .154, .25, .163]], -1.681, far);
  loft(m, [[-4.624, -.076, .511, .478], [-2.658, -.132, .704, .832],
    [1.168, .026, .493, .665], [4.367, .123, .193, .188]], 1.521, far);
  loft(m, [[-3.529, -.731, .562, .547], [-1.338, -1.044, .864, .681],
    [2.331, -.374, .363, .544]], 0, far);
  if (far) return;
  visor(m, -.972, 1.01, -.323, 3.808, .841, .571);
  if (level) return;
  exhaust(det('cargo_rig'), -5.665, .048, -1.685, .692);
  exhaust(det('cargo_rig'), -5.431, .011, .028, .716);
  exhaust(det('cargo_rig'), -5.012, -.024, 1.519, .48);
  for (const [i, name] of ['salvage_patch', 'mismatched_panel', 'field_repair'].entries()) {
    const x = -3.698 + 1.459 * i;
    loft(det(name), [[x, .415, .195, .367], [x + .306, .526, .28 - .045 * i, .513],
      [x + 1.451, .469, .237 - i * .041, .592]], 1.501);
  }
  det('jury_weld').beam([-3.901, .669, 1.117], [1.411, .573, 1.337], .101, 1, 6);
  det('violet_stripe').beam([-3.392, 1.109, -1.839], [.807, .71, -1.696], .083, 1, 6);
  det('antenna_jury').beam([-2.111, .836, -.683], [-2.69, 1.999, -.683], .088, 1, 6);
  det('antenna_jury').radial(1, [-2.66, 0, -.683], [[1.866, .158], [2.043, .129]], 8);
  det('smuggler_hatch').radial(1, [-2.406, 0, .251], [[1.068, .647], [1.28, .582], [1.28, .458], [1.2, .416]], 12);
}


// Bonded escort. Closed, smooth shoulders and a recessed communications
// trench. Long tapered bow with a transponder set into the breakwater.
function escort(m, level, det) {
  const far = level === 2;
  loft(m, [[-5.026, 0, .767, 1.096], [-3.692, .118, 1.263, 1.702],
    [1.576, .116, 1.145, 1.341], [3.247, .025, .919, 1.014],
    [5.95, .062, .228, .367]], 0, far);
  for (const d of sides) {
    const z = d < 0 ? -1.696 : 1.7;
    loft(m, [[-5.045, .014, .672, .628], [-3.69, .244, .915, .889],
      [.867, .294, .754, .684], [3.921, .203, .174, .136]], z, far);
    // The waist returns the thrust of the outboard engines to the keel.
    if (far) continue;
    loft(m, [[-3.114, .775, .42, .573], [.977, .824, .448, .584],
      [3.942, .287, .134, .669]], d * 1.227);
    if (level) continue;
    exhaust(det('engine_vent'), -5.55, .047, z, .699);
    det('escort_nav_stripe').beam([-2.438, 1.167, z], [.564, 1.052, z], .091, 1, 6);
    det('escort_nav_stripe').beam([.564, 1.052, z], [3.082, .591, d * 1.522], .091, 1, 6);
    det('escort_nav_stripe').beam([-4.834, .693, z], [-4.049, .954, z], .071, 1, 6);
    det('turret_collar').radial(1, [1.781, 0, d * 1.166], [[.842, .423], [1.181, .377], [1.276, .221]], 12);
    for (let i = 0; i < 5; i++) {
      det('field_patch').beam([-2.516 + i * .419, 1.246, d * .637], [-2.325 + i * .419, 1.335, d * 1.312], .099, 1, 4);
    }
  }
  loft(m, [[-1.637, 1.014, .317, .687], [.317, 1.451, .711, .911], [1.797, .907, .474, .632]], 0, far);
  if (far) return;
  visor(m, -.123, 1.982, 0, 1.734, .897, .336);
  if (level) return;
  exhaust(det('dock_wear'), -5.417, .014, 0, .856);
  det('bridge_super').section(2, [.991, 2.021, 0], [[-.8, .253, .121, .091], [.8, .253, .121, .091]]);
  det('sensor_array').radial(1, [3.076, 0, 0], [[.811, .396], [1.112, .385], [1.269, .158]], 12);
  for (const x of [2.494, 2.942]) det('corporate_stencil').beam([x, .753, .753], [x + .318, .622, 1.534], .117, 1, 4);
}

// Frigate. A tall axial blade hangs under the command deck and repeats
// on the back. The split upper deck carries two surveyed weapons wells.
function authority(m, level, det) {
  const far = level === 2;
  loft(m, [[-5.461, .018, .939, 1.193], [-3.862, .093, 1.127, 1.694],
    [2.039, .063, 1.076, 1.432], [5.699, .017, .681, .896], [7.05, 0, .272, .397]], 0, far);
  loft(m, [[-4.911, -.281, .805, .424], [-2.186, -1.036, 1.553, .716],
    [.677, -.753, 1.196, .66], [5.885, -.105, .391, .315]], 0, far);
  for (const d of sides) {
    const z = d < 0 ? -1.969 : 1.829;
    loft(m, [[-5.392, .052, .62, .656], [-3.641, .118, .907, .893],
      [1.242, .174, .673, .785], [4.774, .071, .354, .267]], z, far);
    if (far) continue;
    loft(m, [[.182, .316, .543, .398], [1.963, .355, .612, .602],
      [5.823, .018, .326, .441]], d * 1.259);
    for (const x of [-2.317, 1.618]) {
      const ring = level ? m : det('turret_collar');
      ring.radial(1, [x, 0, d * 1.734], [[.595, .619], [1.046, .556], [1.147, .47], [1.147, .349], [.983, .321]], level ? 6 : 12);
    }
    if (level) continue;
    exhaust(det('engine_vent'), -5.994, .052, z, .683);
    det('squadron_stripe').beam([-1.561, .972, z], [1.062, .847, z], .109, 1, 6);
    for (const x of [2.817, 3.267, 3.717]) det('authority_stencil').beam([x, .891, d * .381],
      [x + .292, .621, d * 1.35], .102, 1, 5);
  }
  loft(m, [[-4.377, .749, .419, .476], [-2.135, 1.659, .998, .598],
    [-1.256, 1.44, .767, .627], [2.143, .793, .523, .487]], 0, far);
  if (far) return;
  visor(m, -.664, 1.251, 0, 2.908, .979, .48);
  if (level) return;
  exhaust(det('disciplined_wear'), -5.803, .038, 0, .901);
  det('sensor_mast').section(2, [-2.276, 2.264, 0], [[-1.445, .127, .088, .052],
    [0, .437, .221, .138], [1.445, .127, .088, .052]]);
  det('bridge_super').beam([.917, 1.662, -.768], [.917, 1.662, .768], .112, 1, 6);
  det('field_insignia').section(1, [4.092, 0, 0], [[.779, .307, .582, .219], [.907, .261, .446, .212]]);
}

// Breacher. Heavy pressure case between two hammer-shaped sponsons.
// Keep the barrels buried in their armour instead of mounting extra guns.
function breach(m, level, det) {
  const far = level === 2;
  loft(m, [[-5.417, .056, .937, 1.094], [-3.44, .208, 1.508, 1.862],
    [2.045, .236, 1.334, 1.568], [4.778, .073, .974, 1.112], [6.018, 0, .541, .772]], 0, far);
  for (const d of sides) {
    const z = d < 0 ? -1.904 : 1.893;
    loft(m, [[-4.468, .125, .763, .529], [-2.826, .273, .927, .704],
      [1.596, .114, .827, .654], [2.379, .06, 1.074, .87], [4.267, .029, .951, .798],
      [4.792, .029, .726, .64]], z, far);
    if (far) continue;
    for (let i = 0; i < 3; i++) {
      const x = -3.864 + 1.412 * i;
      loft(m, [[x, .707, .437, .633], [x + .429, .894, .586, .73],
        [x + 1.433, .713, .53, .69]], d * 1.651);
    }
    if (level) continue;
    exhaust(det('exhaust_soot'), -5.144, .131, z, .662);
    const tube = det('weapon_hardpoint');
    duct(tube, [0, .091, z], [[4.64, .532], [4.98, .599], [5.261, .434], [5.261, .299], [4.64, .263]], 12);
    det('military_stencil').beam([2.609, 1.076, z - .36], [2.902, 1.107, z + .373], .112, 1, 4);
    for (const x of [-2.974, -1.546, -.123]) det('battle_scar').box([x, 1.411, 1.673 * d], [.136, .151, .654]);
  }
  loft(m, [[-3.709, 1.014, .547, .798], [-1.437, 1.597, .864, 1.101],
    [.531, 1.344, .744, .987], [2.439, .971, .585, .684]], 0, far);
  if (level) return;
  exhaust(det('turret_mount'), -5.8, .054, 0, .884);
  det('sensor_dome').radial(1, [2.61, 0, 0], [[1.248, .682], [1.616, .613], [1.957, .388], [2.042, .18]], 16);
  visor(det('armor_plate'), -.941, 1.786, 0, 2.12, 1.276, .418);
  for (const x of [3.586, 3.969, 4.355]) det('fracture_patch').box([x, 1.166 - .104 * (x - 3.586), 0], [.197, .167, 1.779]);
}

// Ossuary carrier. A high reliquary spine between low outriggers, with
// negative space under each flying buttress. The older scorched finish
// belongs on this derelict, not on the escort.
function ossuary(m, level, det) {
  const far = level === 2;
  loft(m, [[-5.491, .06, 1.231, 1.259], [-3.723, -.116, 1.745, 1.812],
    [2.63, -.137, 1.691, 1.589], [5.519, -.169, 1.179, .964], [7.655, .07, .387, .491]], 0, far);
  loft(m, [[-5.782, .746, .473, .75], [-3.399, 1.526, 1.254, .947],
    [.542, 1.735, 1.826, .711], [3.471, 1.311, .887, .728], [6.532, .327, .399, .423]], 0, far);
  loft(m, [[-4.361, -1.421, .915, .589], [.43, -1.787, 1.493, .684],
    [4.447, -1.132, .79, .613], [6.494, -.38, .264, .227]], 0, far);
  for (const d of sides) {
    const z = d < 0 ? -3.086 : 2.769;
    loft(m, [[-6.614, -.251, .611, .563], [-5.152, -.179, 1.173, .927],
      [2.699, -.049, .886, .841], [5.921, -.199, .46, .556]], z, far);
    for (const x of [-2.947, 2.236]) {
      m.beam([x, -.401, z], [x - .427, -1.878, 0], .366, 1, far ? 4 : 7);
    }
    if (far) continue;
    for (let i = 0; i < 5; i++) {
      const x = -4.173 + i * 1.966;
      const y = 2.314 - Math.abs(i - 2) * .373;
      m.beam([x, .373, z], [x - .426, y, d * .511], .233, 1, 6);
      loft(m, [[x - .48, .469, .412, .431], [x, .73, .611, .661], [x + .483, .469, .402, .573]], z);
      if (level) continue;
      const rib = det(d > 0 ? 'cathedral_rib' : 'cathedral_rib.001');
      rib.beam([x, 1.069, z], [x - .819, y + .294, .621 * d], .173, 1, 6);
      rib.radial(1, [x, 0, z], [[.951, .29], [1.483, .247], [1.823, .087]], 6);
    }
    if (level) continue;
    det('anomaly_vein').beam([-4.635, .911, z], [4.079, .583, z], .133, 1, 6);
    det('wreck_scar').beam([-5.168, .164, z + d * .831], [-.452, -.33, z + d * .833], .089, 1, 5);
    det('ashfall_oxidation').section(0, [0, .053, z], [[5.172, .548, .614, .246], [5.692, .418, .597, .274]]);
  }
  if (level) return;
  exhaust(det('dungeon_port'), -6.33, .028, 0, 1.36, 16);
  det('boss_signal_spire').radial(1, [.546, 0, 0], [[2.418, .914], [3.257, .788], [3.514, .455]], 8);
  det('vault_keel').section(0, [0, -2.181, 0], [[-2.427, .453, .772, .198], [.027, .851, .938, .357], [3.183, .323, .733, .258]]);
  for (const d of sides) det('dread_panel').beam([3.697, .843, d * .728], [6.631, .448, d * .389], .193, 1, 8);
}

export const modularKeels = [
  yard('FIGHTER', patrol),
  yard('INTERCEPTOR', pursuit),
  yard('FREIGHTER', lineHauler),
  yard('MINER', pit),
  yard('MULTIROLE', runner),
  yard('CORVETTE', escort),
  yard('FRIGATE', authority),
  yard('GUNSHIP', breach),
  yard('CAPITAL', ossuary),
];
