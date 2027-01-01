// All the work here is on the static cases. The drive hooks carry fan
// rotation, throttle colour and exhaust scaling. Leave their vertices and
// local axes alone, including the reversed bell on the vector unit.
const sides = [-1, 1], origin = [0, 0, 0];

// Open-ended shroud. Trace a closed profile in the axial plane, with an
// optional sector cut for split cowlings. Never cap across the fan.
function duct(metal, center, profile, count = 16, start = 0, arc = 2 * Math.PI) {
  const station = (i) => {
    const a = start + arc * i / count;
    return profile.map(([x, r]) => [center[0] + x, center[1] + r * Math.cos(a), center[2] + r * Math.sin(a)]);
  };
  // The shell audit welds exact positions. Reuse the first cross section
  // so sin(2π) cannot leave a microscopic slit at the closing seam.
  const first = station(0);
  let last = first;
  if (arc < 2 * Math.PI) metal.face(last);
  for (let i = 1; i <= count; i++) {
    const next = i === count && arc === 2 * Math.PI ? first : station(i);
    for (let j = 0; j < last.length; j++) {
      const n = (j + 1) % last.length;
      metal.face([last[j], next[j], next[n], last[n]]);
    }
    last = next;
  }
  if (arc < 2 * Math.PI) metal.face(last.reverse());
}

function ion(get) {
  const bell = get('LOD0_ENGINE_ION_SMALL_MAIN', true);
  const ribs = get('engine_ion_small_Material_Mechanical_Merged', true);
  duct(bell, origin, [[-.36, .984], [-.268, 1.062], [-.066, 1.062], [.434, .812],
    [.604, .594], [.22, .554], [-.277, .811], [-.36, .891]], 20);
  ribs.radial(0, origin, [[.126, .615], [.48, .812], [.734, .828], [1.015, .692], [2.082, .542], [2.5, .376]], 16);
  // Four separate leaf springs, narrow at the forebody.
  for (let i = 0; i < 4; i++) {
    duct(bell, origin, [[.551, .824], [.81, .943], [1.466, .895], [2.262, .577], [2.297, .408], [.682, .611]],
      4, i * Math.PI / 2 - .498, .996);
  }
  get('DET_owner_stencil', true).section(0, [0, .877, 0], [
    [.932, .062, .189, .029], [1.301, .041, .133, .032],
  ]);
  get('DET_patch_plate', true).section(0, [0, -.645, 0], [
    [1.561, .192, .235, .095], [1.843, .139, .21, .069], [2.134, .082, .127, .04],
  ]);
  for (const d of sides) {
    ribs.beam([.11, d * .626, .605], [.813, d * .516, .475], .089, 1, 8);
    ribs.beam([.11, d * .626, -.605], [.813, d * .516, -.475], .089, 1, 8);
  }
}

function plasma(get) {
  const arm = get('engine_plasma_ring_Material_Mechanical_Merged', true);
  const rim = get('Plasma_Ring_Outer', true), shell = get('LOD0_ENGINE_PLASMA_RING_MAIN', true);
  // Deep, detached-looking halo on a three-spoke support. The aft face
  // catches only a sliver of the coloured emitter.
  duct(rim, origin, [[-.213, .943], [-.112, 1.04], [.202, 1.04], [.407, .879],
    [.324, .812], [-.144, .827]], 24);
  duct(get('DET_fusion_coil_ring', true), origin, [[-.228, .916], [-.158, .928], [-.128, .852], [-.225, .863]], 24);
  shell.radial(0, origin, [[.232, .414], [.378, .468], [.758, .418], [1.146, .609],
    [1.947, .571], [2.208, .453], [2.4, .283]], 16);
  for (let i = 0; i < 3; i++) {
    const a = 2 * Math.PI * i / 3, at = (x, r) => [x, Math.cos(a) * r, Math.sin(a) * r];
    arm.beam(at(.155, .916), at(.57, .347), .117, 1, 8);
    arm.beam(at(.215, .935), at(1.37, .568), .095, 1, 8);
    duct(shell, origin, [[.846, .642], [1.15, .763], [1.84, .705], [2.28, .423], [1.97, .384], [1.054, .45]],
      4, a - .537, 1.074);
  }
  get('DET_corporate_polish_band', true).radial(0, origin, [[.686, .454], [.86, .509]], 16);
  get('DET_lattice_strut_a', true).section(0, [0, .671, 0], [
    [1.24, .094, .123, .062], [1.696, .064, .101, .039],
  ]);
}

function twin(get) {
  const bridge = get('LOD0_ENGINE_ION_TWIN_MAIN', true);
  const nacelle = get('Static_Hull_Merged', true), lips = get('Static_Mechanical_Merged', true);
  bridge.section(0, [0, -.109, 0], [[.274, .149, .933, .071], [.873, .308, 1.175, .172],
    [1.906, .352, 1.085, .195], [2.8, .161, .62, .103]]);
  for (const d of sides) {
    const c = [0, 0, 1.05 * d];
    duct(lips, c, [[-.165, .701], [-.048, .818], [.116, .818], [.436, .621],
      [.239, .444], [-.137, .549]], 16);
    nacelle.radial(0, c, [[.254, .515], [.559, .691], [1.62, .59], [2.471, .335]], 12);
    for (const a of [0, Math.PI]) {
      duct(nacelle, c, [[.236, .744], [.738, .81], [1.74, .731], [2.525, .374],
        [2.291, .235], [.46, .483]], 5, a - 1.084, 2.168);
    }
    get(d < 0 ? 'DET_torque_witness' : 'DET_torque_witness.001', true)
      .beam([.231, -.416, d * .53], [1.286, -.812, .276 * d], .116, 1, 8);
  }
  const yoke = get('DET_sync_ring_bridge', true);
  yoke.section(1, [1.27, 0, 0], [[-.925, .323, .335, .153], [-.728, .425, .38, .202], [-.298, .239, .765, .143]]);
  get('DET_dock_collar_scuff', true).section(1, [1.31, 0, 0], [
    [-1.075, .36, .472, .137], [-.938, .437, .515, .123], [-.846, .292, .37, .116],
  ]);
  get('DET_panel_respray_edge', true).section(0, [0, .217, 0], [
    [.458, .126, .195, .075], [1.175, .253, .249, .132], [2.541, .057, .152, .043],
  ]);
  get('DET_cyan_nav_stripe', true).beam([.733, .385, 0], [1.221, .454, 0], .044, 1, 6);
  get('DET_inspection_stencil', true).box([1.33, .437, 0], [.064, .046, .18]);
  get('DET_maintenance_tick', true).box([1.458, .417, 0], [.064, .046, .18]);
}

function industrial(get) {
  const body = get('LOD0_ENGINE_INDUSTRIAL_MAIN', true);
  const iron = get('engine_industrial_Material_Mechanical_Merged', true);
  const saddle = get('engine_industrial_Material_Hull_Merged', true);
  const rods = get('Material_Mechanical_Static_Detail', true);
  const trunk = get('Material_Hull_Static_Detail', true);
  // Riveted tug. A scalloped heat shield and two enormous injector
  // pumps stand clear of the cast body on return pipes.
  duct(iron, origin, [[-.181, 1.26], [-.086, 1.431], [.097, 1.431], [.587, 1.127],
    [.196, .834], [-.154, 1.14]], 20);
  body.radial(0, origin, [[.156, .948], [.379, 1.12], [.747, 1.169], [1.07, 1.043],
    [2.382, .85], [2.842, .786], [3.302, .503]], 16);
  for (let i = 0; i < 10; i++) {
    const a = Math.PI * i / 5;
    duct(body, origin, [[-.189, 1.241], [-.036, 1.418], [.252, 1.376],
      [.468, 1.173], [.256, 1.077], [-.127, 1.158]], 2, a - .201, .402);
    const at = (x, r) => [x, r * Math.cos(a), r * Math.sin(a)];
    rods.beam(at(-.17, 1.267), at(-.216, 1.267), .065, 1, 6);
  }
  for (const d of sides) {
    const z = d * .953;
    const pump = [0, .618, z];
    trunk.radial(0, pump, [[.664, .233], [.91, .402], [2.173, .402], [2.356, .311], [2.411, .156]], 12);
    for (const x of [1.063, 1.966]) iron.radial(0, pump, [[x, .426], [x + .134, .426]], 12);
    rods.beam([2.281, .618, z], [2.937, .618, z], .141, 1, 8);
    rods.beam([2.887, .618, z], [2.887, .218, z * .59], .145, 1, 8);
    for (const y of [-.63, -.279]) {
      rods.beam([.485, y, d * .914], [2.214, y, d * .868], .088, 1, 6);
      rods.beam([2.18, y, d * .868], [2.526, y, d * .428], .092, 1, 6);
    }
  }
  saddle.section(0, [0, 1.028, 0], [[.454, .182, .363, .108], [.872, .441, .467, .137],
    [1.855, .356, .375, .145], [2.974, .135, .231, .097]]);
  for (let i = 0; i < 4; i++) {
    iron.box([1.035 + i * .205, 1.436 - i * .021, 0], [.105, .065, .622]);
  }
  get('Material_Accent_Static_Detail', true).box([.75, 1.337, 0], [.111, .11, .569]);
}

function resonator(get) {
  // A cut-stone iris. Break the big flat disc into a deep throat and
  // four backward sweeping petals around the existing violet fan.
  const crown = get('LOD0_ENGINE_RESONATOR_MAIN', true);
  const iris = get('engine_resonator_Material_Mechanical_Merged', true);
  crown.radial(0, origin, [[.085, .65], [.31, 1.068], [.431, .591], [.607, .895], [.769, 1.118], [1.127, 1.012],
    [1.792, .676], [2.6, .301]], 8);
  duct(iris, origin, [[-.324, .887], [.074, 1.131], [.337, 1.073], [.133, .666], [-.239, .708]], 12);
  const plates = ['anomaly_facet_plate', 'crystal_fracture', 'oxidized_rib', 'phase_seam'];
  const seams = ['emissive_port', 'veil_stencil', 'violet_bleed_vein', 'violet_vein'];
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2, at = (x, r) => [x, r * Math.cos(a), r * Math.sin(a)];
    duct(get('DET_' + plates[i], true), origin, [[.776, 1.013], [1.194, 1.297],
      [2.261, .783], [2.56, .329], [1.839, .464], [1.034, .763]], 2, a - .553, 1.106);
    duct(crown, origin, [[-.56, .792], [-.158, 1.239], [.271, 1.158], [.18, .918], [-.38, .723]],
      2, a - .348, .696);
    get('DET_' + seams[i], true).beam(at(1.26, 1.22), at(2.268, .719), .058, 1, 6);
  }
  get('DET_resonance_ring', true).radial(0, origin, [[1.763, .744], [1.926, .63]], 8);
}

function vector(get) {
  // Two thrust paddles on a short pivot. One continuous housing, even
  // where the kit only has a single draw to carry the metal finish.
  const shell = get('LOD0_ENGINE_VECTOR_MAIN', true);
  shell.section(0, origin, [[-.65, .199, .236, .093], [-.381, .432, .483, .161],
    [.051, .437, .47, .173], [.249, .291, .322, .147]]);
  shell.radial(0, origin, [[.131, .316], [.375, .353], [.704, .331], [1.083, .269]], 16);
  duct(shell, origin, [[.598, .352], [.974, .498], [1.303, .439], [1.348, .364], [1.194, .304], [.829, .274]], 16);
  for (const d of sides) {
    shell.section(0, [0, 0, d * .421], [[-.3, .163, .097, .046], [.18, .211, .125, .077],
      [.61, .129, .098, .059], [.873, .085, .055, .047]]);
    shell.section(0, [0, d * .436, 0], [[.689, .069, .179, .047], [.969, .102, .244, .078],
      [1.304, .072, .25, .06]]);
  }
  get('DET_heat_scorch_band', true).radial(0, origin, [[.993, .51], [1.053, .51]], 16);
  get('DET_heat_streak', true).box([-.106, .428, 0], [.17, .039, .322]);
}

export const driveCases = [
  ['SF_ENGINE_INDUSTRIAL', industrial],
  ['SF_ENGINE_ION_SMALL', ion],
  ['SF_ENGINE_ION_TWIN', twin],
  ['SF_ENGINE_PLASMA_RING', plasma],
  ['SF_ENGINE_RESONATOR', resonator],
  ['SF_ENGINE_VECTOR', vector],
];
