// Flight equipment. Match the existing attachment frames, materials,
// motion groups and outer dimensions; the freight ping and the case seals
// are separate landmarks and must remain free of the bodywork.
const sides = [-1, 1];

function freight(get) {
  // Everything except the independent locator travels with the shell.
  const shell = get('MOTION_POD_SHELL_Hull', true);
  const steel = get('MOTION_POD_SHELL_Mechanical', true);
  const band = get('MOTION_POD_SHELL_Livery');
  const recess = get('MOTION_POD_SHELL_MechanicalDark');
  shell.section(0, [0, 1.06, 0], [
    [-.42, 1.015, 1.437, .14], [-.123, 1.06, 1.44, .253],
    [4.374, 1.06, 1.44, .253], [4.635, .979, 1.4, .18],
  ]);
  // Return-folded end frames with corner castings and open lift pockets.
  for (const x of [-.246, 4.507]) {
    steel.section(0, [x, 1.08, 0], [
      [-.167, .995, 1.419, .225], [-.104, 1.096, 1.5, .218],
      [.104, 1.096, 1.5, .218], [.167, .995, 1.419, .225],
    ]);
    for (const d of sides) {
      for (const y of [.16, 1.986]) {
        steel.section(0, [x, y, d * 1.292], [
          [-.154, .18, .206, .063], [.154, .18, .206, .063],
        ]);
        recess.box([x, y, 1.496 * d], [.171, .127, .037]);
      }
    }
  }
  for (const d of sides) {
    // Scalloped side ribs return under the continuous ochre freight band.
    for (let i = 0; i < 6; i++) {
      const x = .256 + i * .737;
      shell.section(1, [x, 0, d * 1.41], [
        [.102, .055, .245, .037], [.372, .094, .135, .037],
        [1.686, .094, .135, .037], [1.98, .051, .245, .037],
      ]);
    }
    steel.box([3.353, 1.555, d * 1.464], [.827, .45, .101]);
    recess.box([3.353, 1.555, d * 1.509], [.697, .301, .023]);
    for (let i = 0; i < 3; i++) band.box([3.148 + .164 * i, 1.555, d * 1.521], [.084, .181, .017]);
    // Pair of locking rods, proud of the shut line on the door.
    shell.section(0, [0, 1.04, d * .608], [
      [-.46, .866, .536, .062], [-.388, .929, .59, .117],
    ]);
    steel.radial(1, [-.472, 0, d * .661], [[.239, .048], [1.865, .048]], 8);
    for (const y of [.326, 1.515]) steel.box([-.468, y, d * .63], [.101, .105, .415]);
    recess.box([-.45, .924, d * .371], [.103, .331, .367]);
    steel.box([-.503, .924, d * .458], [.028, .117, .412]);
    // The ribbed roof carries two handrails on low feet.
    for (const x of [.21, 2.1, 3.99]) steel.box([x, 2.169, .953 * d], [.172, .181, .142]);
    steel.beam([.162, 2.227, .953 * d], [4.047, 2.227, .953 * d], .043, 1, 8);
    band.box([2.1, 2.122, 1.109 * d], [4.36, .046, .157]);
    recess.box([2.1, .023, .866 * d], [4.55, .068, .39]);
    for (const x of [.75, 3.45]) steel.box([x, .073, .857 * d], [.28, .185, .831]);
  }
  recess.section(1, [2.10, 0, 0], [[2.09, .875, 2.21, .22], [2.143, .832, 2.153, .22]]);
  for (let i = 0; i < 5; i++) {
    const x = .417 + i * .844;
    shell.section(1, [x, 0, 0], [
      [2.119, .767, .382, .098], [2.2, .689, .324, .097],
    ]);
  }
  // Two offset load-direction stamps in the roof channels.
  for (const x of [2.07, 2.92]) {
    for (const d of sides) band.beam([x + .169, 2.202, 0], [x - .185, 2.202, .553 * d], .063, 1, 4);
  }
  // Backplate and draw pin sit behind the original dark tow stud.
  steel.radial(0, [0, 1.06, 0], [
    [4.598, .628], [4.69, .536], [4.71, .239], [4.804, .157],
  ], 12);
  for (const d of sides) {
    recess.beam([4.627, 1.06, .401 * d], [4.601, 1.06, 1.379 * d], .129, 1, 4);
    for (const y of [.31, 1.81]) {
      steel.beam([4.666, y, d * 1.09], [4.661, 1.064, .432 * d], .104, 1, 5);
    }
  }
}

function evidence(get) {
  const frame = get('Mechanical'), seal = get('Livery_seal'), tape = get('Warning');
  // The same warehouse issue in custody. Fold each loose strap onto
  // the side buckle and give it a big blind fastener at either end.
  for (const x of [-1.48, 1.2]) for (const d of sides) {
    seal.beam([x, 1.159, d * 1.338], [x, 1.051, d * 1.489], .111, 1, 4);
    frame.section(1, [x, 0, .874 * d], [
      [1.079, .179, .222, .067], [1.24, .179, .222, .067], [1.29, .132, .17, .058],
    ]);
    seal.radial(1, [x, 0, .874 * d], [[1.276, .079], [1.327, .079]], 8);
    frame.box([x, -.797, d * 1.496], [.414, .328, .112]);
  }
  // Stamped serial block on the bolted plate. Keep the yellow lamp,
  // seal bar, tag and whip antenna as the only active custody tells.
  frame.box([-.662, 1.235, 0], [1.133, .069, .551]);
  for (let i = 0; i < 4; i++) {
    tape.box([-.984 + i * .161, 1.267, 0], [i === 1 ? .061 : .103, .039, .427]);
  }
  frame.section(1, [.603, 0, 0], [
    [1.101, .885, .349, .123], [1.237, .707, .3, .111],
  ]);
  for (const d of sides) {
    seal.box([.604, 1.238, d * .444], [.324, .042, .069]);
    frame.beam([2.515, .767, d * .918], [2.506, -.719, d * .284], .074, 1, 5);
  }
}

function patch(get) {
  // Reuse the textured patch itself. Replace several thousand triangles
  // of loose screw meshes with a continuous clamp and captive hex heads.
  const bar = get('pod_repair_patch_Material_Mechanical_Merged', true);
  const witness = get('pod_repair_patch_Material_Accent_Merged', true);
  // This patch is actually a sheared hexagon. Follow its six unequal
  // edges so every head sits on material, even at the oblique corner.
  const outline = [[.01, -1.5], [-.243, .63], [1.035, 1.53],
    [3.97, 1.381], [4.58, -.19], [4.169, -1.226]];
  const at = ([x, z], k, y) => [2.1 + (x - 2.1) * k, y, z * k];
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    for (const [r, h, s, y] of [[.976, .08, .936, .159], [.936, .159, .812, .159], [.812, .159, .767, .106]]) {
      bar.face([at(a, r, h), at(b, r, h), at(b, s, y), at(a, s, y)]);
    }
    const count = Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / .733);
    for (let j = 0; j < count; j++) {
      const t = j / count, q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const head = (i === 5 && j % 2 === 0) ? witness : bar;
      head.radial(1, at(q, .881, 0), [[.15, .086], [.211, .086], [.23, .057]], 6);
    }
  }
  // The dark sacrificial layer sits inside the lip. Leave the irregular
  // border exposed and the original dry mesh underneath.
  bar.sweep(1, [0, 0, 0], [.092, .129].map(y => [y, outline.map(point => {
    const [x, , z] = at(point, y < .1 ? .744 : .689, y);
    return [z, x];
  })]));
  // Fold one jaw under the torn edge where the service lead locks on.
  bar.section(2, [.465, .031, 0], [
    [-1.575, .137, .089, .037], [-1.421, .175, .099, .048], [-1.278, .113, .061, .042],
  ]);
  for (const x of [1.27, 3.21]) {
    bar.beam([x, .128, -1.084], [x, .128, 1.187], .081, 1, 4);
    for (const d of sides) bar.box([x, .166, .854 * d], [.248, .065, .371]);
    witness.box([x, .192, -.855], [.138, .029, .172]);
  }
  bar.section(1, [2.255, 0, .059], [[.091, .521, .548, .13], [.173, .429, .465, .128]]);
  witness.box([2.258, .171, .059], [.417, .027, .084]);
  for (const d of sides) {
    witness.box([2.255, .136, .059 + d * .522], [.923, .021, .028]);
  }
}

// Cargo legs carry their load at four pins. Leave the saddle open
// between the stringers; these parts can be seen from below on a bank.
function quad(get) {
  const shoe = get('skid_quad_Material_Hull_Merged', true);
  const frame = get('skid_quad_Material_Mechanical_Merged', true);
  const cap = get('skid_quad_Material_Accent_Merged', true);
  for (const d of sides) {
    frame.section(0, [0, 1.344, .952 * d], [
      [-.416, .097, .18, .068], [.041, .259, .36, .112],
      [3.162, .259, .36, .112], [3.616, .097, .18, .068],
    ]);
    shoe.box([1.6, 1.537, d * .952], [2.244, .146, .51]);
    for (const side of sides) {
      const x = 1.6 + side * 1.6;
      const base = [x, .123, 1.387 * d], knee = [x - .17 * side, .768, 1.24 * d];
      const shoulder = [x, 1.366, d * 1.043];
      // Broad replaceable ceramic landing puck.
      shoe.section(1, base, [
        [-.143, .359, .491, .147], [-.039, .413, .575, .157],
        [.118, .308, .432, .133],
      ]);
      frame.beam(base, knee, .217, 1, 6);
      shoe.beam(knee, shoulder, .122, 1, 6);
      frame.beam([x - .083 * side, .306, d * 1.404], [x - 1.05 * side, 1.32, d * .911], .105, 1, 5);
      frame.radial(2, knee, [[-.237, .19], [.237, .19]], 8);
      frame.radial(1, shoulder, [[.112, .24], [.333, .24], [.418, .151]], 6);
      cap.radial(1, shoulder, [[.371, .097], [.453, .092]], 6);
    }
  }
  for (const x of [.428, 2.772]) {
    frame.beam([x, 1.368, -1.124], [x, 1.368, 1.124], .193, 1, 4);
  }
}

// A light landing cradle. Preserve the single visibly replaced forward
// shoe. Three parallel runners taper to a raised break at the toe.
function trio(get) {
  const skid = get('skid_trio_Material_Mechanical_Merged', true);
  const shaft = get('skid_trio_Material_Hull_Merged', true);
  for (const d of [-1, 0, 1]) {
    const z = d * 1.177;
    skid.section(0, [0, .118, z], [
      [-.65, .11, .127, .051], [-.388, .138, .223, .051],
      [2.109, .138, .223, .051], [2.21, d ? .138 : .081, d ? .221 : .149, .05],
      [3.063, d ? .131 : .081, d ? .207 : .149, .05], [3.202, .133, .193, .051],
      [3.49, .138, .175, .044],
    ]);
    skid.section(0, [0, .209, z], [[3.248, .076, .168, .031], [3.75, .096, .116, .041]]);
    for (const sign of sides) {
      const x = 1.5 + sign * 1.338;
      const a = [x, .194, z], b = [x - sign * .08, 1.186, z * .846];
      shaft.beam(a, b, .131, 1, 7);
      skid.beam([x, .213, z], [x - sign * .034, .655, .93 * z], .19, 1, 6);
      skid.beam(b, [x - sign * .82, .155, z], .099, 1, 4);
    }
  }
  // A retainer masks the middle of the bright repair shoe. Its two
  // visible ends still distinguish it from the stock outside runners.
  skid.section(0, [2.643, .132, 0], [
    [-.247, .146, .222, .043], [.248, .146, .222, .043],
  ]);
  for (const x of [.242, 2.758]) {
    skid.section(2, [x, 1.149, 0], [[-1.215, .203, .135, .049], [1.215, .203, .135, .049]]);
  }
}

export const shipEquipment = [
  ['SF_SKID_QUAD', quad],
  ['SF_SKID_TRIO', trio],
  ['SF_POD_CARGO_CONTAINER', freight],
  ['SF_POD_47A_EVIDENCE_SPINDLE', evidence],
  ['SF_POD_REPAIR_PATCH', patch],
];
