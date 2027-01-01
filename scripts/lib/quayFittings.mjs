// Fixed port machinery. All offsets are in the authored rig, Y up.
// The roof on each cab returns behind the existing warm panes. The panes
// themselves, signal masks, rotating assemblies and lifting gear stay put.
function apron(get, level) {
  const lots = get('Hull_aged', true);
  const steel = get('Mechanical');
  const trim = get('Livery');
  const cab = get('Hull', true);
  const night = get('MechanicalDark');
  for (const x of [-9, -3, 3, 9]) night.box([x, 5.156, 6.16], [.42, .163, .366]);
  // The traffic desk. Sloping rear wall, continuous brow facing the lane,
  // and a steel saddle under the existing beacon.
  cab.section(1, [10.4, 0, 4.6], [
    [4.7, 1.19, 1.37, .26], [5.26, 1.39, 1.58, .32],
    [6.23, 1.39, 1.58, .32], [7.34, 1.25, 1.41, .23], [7.7, 1.08, 1.23, .25],
  ]);
  steel.section(1, [10.4, 0, 4.6], [[7.62, .64, .67, .23], [8.045, .44, .47, .15]]);
  if (level < 2) {
    night.box([10.4, 6.8, 5.924], [2.65, 1.06, .24]);
    trim.box([10.4, 7.27, 5.846], [2.9, .16, .71]);
    for (const x of [9.22, 10.4, 11.58]) steel.box([x, 6.76, 6.061], [.105, .947, .18]);
  }

  // Nine tan consignments share the berth with five armour pallets.
  // Stagger ribbed cases, round-shouldered pressure banks and flat racks.
  // Leave the existing band across the centre and do not raise the stack
  // into the crane trucks. No extra package material or moving group.
  for (const [row, z] of [2.6, -.6, -3.6].entries()) {
    for (let i = 0; i < (row === 1 ? 4 : 5); i++) {
      const x = -8 + 4.4 * i + (row === 1 ? 2 : 0);
      const kind = (i + row) % 3;
      if (level === 2) {
        // Keep the octagonal pressure banks and sloped cases. Skip the
        // end caps and lip once the whole berth fits under a reticle.
        if (kind === 1) lots.section(0, [x, 5.6, z], [
          [-1.8, .89, 1.29, .56], [1.8, .89, 1.29, .56],
        ]);
        if (kind === 2) lots.section(1, [x, 0, z], [
          [4.7, 1.21, 1.71, 0], [6.5, 1.16, 1.68, 0],
        ]);
        continue;
      }
      if (kind === 1) {
        lots.section(0, [x, 5.6, z], [
          [-1.8, .73, 1.07, .43], [-1.47, .9, 1.3, .56],
          [1.47, .9, 1.3, .56], [1.8, .73, 1.07, .43],
        ]);
      } else if (kind === 2) {
        lots.section(1, [x, 0, z], [
          [4.7, 1.21, 1.71, .21], [6.29, 1.3, 1.8, .24], [6.5, 1.08, 1.61, .21],
        ]);
      }
      if (!level && kind !== 1) {
        // Recessed dark well on the flat pallets, two tying skids on
        // the hard cases. Keep them off the crane rails.
        if (!kind) night.box([x, 6.491, z], [2.79, .04, 1.72]);
        for (const dx of [-1.19, 1.19]) steel.box([x + dx, 6.491, z], [.152, .094, 1.99]);
      }
      if (kind === 1) {
        for (const dx of [-.98, .98]) trim.section(0, [x + dx, 5.6, z],
          [[-.099, .938, 1.337, .58], [.099, .938, 1.337, .58]]);
      }
    }
  }
}

function powerHouse(get, level) {
  const shell = get('Hull', true);
  const steel = get('Mechanical');
  const yellow = get('Warning');
  // Static bearing under the crown signal and landing lights.
  steel.radial(1, [0, 0, 0], [[11.81, .42], [12.16, .317]], 6);
  for (const s of [-1, 1]) {
    steel.box([4.6, 5.61, 4.9 * s], [.46, .394, .389]);
    for (const t of [-1, 1]) steel.box([6.6 * s, 1.015, 6.6 * t], [.565, .519, .565]);
  }
  // A broad sloping intake on the service side, with the exhaust stack
  // emerging from a bolted roof collar. The centre bore remains untouched.
  shell.section(1, [-4.6, 0, 4.8], [
    [4.5, 1.76, 2.02, .35], [5.12, 1.89, 2.19, .46],
    [6.89, 1.89, 2.19, .46], [7.47, 1.35, 1.73, .31],
    [7.56, 1.26, 1.62, .32],
  ]);
  steel.radial(1, [-3.4, 0, 4.4], [[7.3, .638], [7.69, .567], [8.04, .38]], level ? 6 : 10);
  yellow.section(1, [-4.6, 0, 6.611], [[6.761, .39, 1.85, .17], [6.929, .31, 1.77, .15]]);
  if (level === 2) return;
  const recess = get('MechanicalDark');
  recess.box([-4.6, 6.35, 6.672], [3.36, .956, .187]);
  for (const x of [-6.21, -4.6, -2.99]) steel.box([x, 6.312, 6.763], [.167, 1.036, .212]);
  recess.section(1, [-5.16, 0, 4.88], [[7.488, 1.04, .93, .17], [7.695, .89, .784, .13]]);
  for (const z of [-.61, -.21, .19, .59]) steel.box([-5.16, 7.688, 4.88 + z], [1.426, .124, .152]);
  if (!level) {
    yellow.radial(1, [-3.4, 0, 4.4], [[9.14, .31], [9.2, .386], [9.41, .386]], 10);
    for (const x of [-6.192, -3.008]) steel.beam([x, 5.287, 6.614], [x, 5.94, 6.805], .105);
  }
}

function hoist(get, level) {
  const mount = get('Armor');
  if (level === 1) {
    for (const s of [-1, 1]) mount.box([-4.366, 1.759, 1.891 * s], [.238, .117, .395]);
  } else if (level === 2) {
    // At distance the boom loses its last truss splice.
    mount.box([13.8, 9.359, .767], [.234, .22, .257]);
    mount.box([16.774, 9.804, 0], [.499, .325, .65]);
    mount.box([-3.327, 4.214, 1.031], [.155, .154, .163]);
  }
  // The crane driver looks down through a slung, forward-leaning cab.
  get('Hull', true).section(1, [-.6, 0, 1.3], [
    [4.985, .591, .65, .22], [5.33, .751, .83, .21],
    [6.49, .84, .9, .184], [6.755, .689, .817, .145],
  ]);
  const trim = get('Warning');
  trim.box([-.6, 6.617, 2.033], [1.674, .16, .517]);
  if (level === 2) return;
  const steel = get('Mechanical');
  for (const s of [-1, 1]) {
    steel.beam([-.6 + s * .626, 5.37, 1.976], [-.6 + s * .72, 6.643, 2.165], .076);
    steel.beam([-4.4 + s * .56, 5.87, -1.49], [-4.4 + s * .56, 6.655, -1.1], .103);
    steel.box([-4.4 + s * .56, 6.61, 0], [.187, .157, 2.343]);
  }
  get('MechanicalDark').box([-.6, 6.084, 2.101], [1.337, .904, .119]);
  trim.box([-4.4, 6.565, .083], [1.665, .099, .383]);
}

// A stolen berth, patched from a hull section and a salvage winch. The
// existing drum was buried inside a solid block. Relieve the saddle,
// expose the line and let the winch plate project over the rusted shell.
function scrapBerth(get, level) {
  const bed = get('MechanicalDark', true);
  const steel = get('Mechanical');
  const yellow = get('Warning');
  const hull = get('deadmetal_rust', true);
  hull.section(1, [1.4, 0, .6], [
    [-.9, 1.14, 1.78, .405], [-.463, 1.51, 2.29, .501],
    [1.22, 1.7, 2.8, .515], [1.7, 1.622, 2.67, .348],
  ]);
  hull.beam([.4, .8, -1], [1.6, 1.4, -9.2], .269, 5);
  bed.section(1, [-1.2, 0, .4], [[.78, .92, .77, .218], [1.3, 1.08, 1, .227], [1.6, 1.08, .91, .246]]);
  for (const s of [-1, 1]) {
    const z = .4 + s * .943;
    bed.section(1, [-1.2, 0, z], [[1.448, .149, .859, .06], [2.287, .149, .631, .073], [2.62, .112, .258, .066]]);
    yellow.radial(2, [-1.2, 2.1, .4 + s * .724], [[-.093, .712], [.093, .712]], level ? 8 : 12);
    bed.box([2.8 + s * 1.55, 2.1, -9.8], [.25, 1.3, 1.2]);
    if (level < 2) {
      // A load chain has worn through the port guard. Only the other
      // jaw retains a complete yellow cap.
      const x = 2.8 + s * 1.9;
      yellow.box([x, 2.727, -9.731], [.451, .116, s < 0 ? .373 : 1.009]);
      steel.beam([x, 2.61, -9.35], [2.8 + s * .91, 2.604, -8.53], .138, 5);
      steel.beam([1.4 + s * 1.124, -.52, 1.916], [1.4 + s * 1.312, 1.72, 2.162], .139, 5);
    }
  }
  bed.section(1, [1.2, 0, 1.91], [[.3, .427, .874, .14], [1.7, .49, 1.2, .185]]);
  bed.beam([1.2, 1, 2.2], [1.2, -.71, 2.2], .084);
  bed.box([2.8, 2.703, -9.4], [2.55, .068, 1.317]);
  // Offset return cable down the underside of the original boom.
  if (level < 2) {
    for (let i = -2; i <= 2; i++) {
      bed.radial(2, [-1.2, 2.1, .4 + i * .235], [[-.081, .594], [.081, .594]], level ? 7 : 10);
    }
    bed.beam([1.4, 1.9, -3], [2.2, 1.14, -6], .073);
    bed.beam([2.2, 1.14, -6], [2.5, 2.2, -8.6], .073);
    for (const z of [-9.81, -9.4, -8.99]) steel.box([2.8, 2.753, z], [2.23, .064, .142]);
  }
}

// Refrigerated customs store. The three flat lid tiles become two
// insulated hatches and a ribbed condenser tray. The bronze seal crosses
// the centreline and still terminates at the original clasp and lamp.
function locker(get, level) {
  const lid = get('Ceramic_dim', true);
  const frame = get('Armor');
  const trim = get('Warning');
  const plumbing = get('Mechanical');
  if (level) {
    // Reduced feet and side plates step away from the load at distance.
    for (const side of [-1, 1]) {
      frame.box([side * 3.9, 0, 0], [.62, .173, 5.716]);
      if (level === 1) trim.box([0, 2.53, 3.752 * side], [8.086, .358, .085]);
      else frame.box([0, 2.52, 3.385 * side], [8.67, .471, .243]);
    }
  }
  for (const x of [-3.7, 0, 3.7]) {
    lid.section(1, [x, 0, 0], [
      [4.548, 2.8, 1.133, .208], [4.753, 2.8, 1.133, .232],
      [4.88, 2.58, .997, .281],
    ]);
  }
  // Keep the large cooling fan below the tow line. Use the existing
  // armour, stainless edges and ceramic, never another emissive socket.
  frame.radial(1, [-3.7, 0, .19], [[4.803, .991], [5.036, .912]], level === 2 ? 8 : 12);
  trim.box([.029, 4.922, 1], [2.45, .129, .297]);
  if (level === 2) return;
  const black = get('MechanicalDark');
  black.radial(1, [-3.7, 0, .19], [[4.962, .799], [5.067, .799]], 12);
  for (let i = -2; i <= 2; i++) {
    const half = Math.sqrt(.875 ** 2 - (.312 * i) ** 2);
    plumbing.box([-3.7, 5.088, .19 + i * .312], [half * 2, .092, .107]);
  }
  trim.radial(1, [-3.7, 0, .19], [[5.003, .241], [5.148, .193]], 8);
  // Offset J-shaped coolant return coming out of the stack foot.
  plumbing.beam([3.37, 5.233, -1.66], [1.57, 5.233, -1.66], .19, 7);
  plumbing.beam([1.57, 5.233, -1.66], [1.18, 4.97, -1.31], .196, 7);
  plumbing.beam([1.18, 4.97, -1.31], [1.18, 4.48, -1.31], .187, 7);
  black.section(1, [0, 0, -1.228], [[4.801, .988, .789, .211], [4.96, .811, .715, .196]]);
  for (const z of [-1.812, -1.417, -1.022, -.627]) plumbing.box([0, 4.966, z], [1.171, .087, .155]);
  for (const s of [-1, 1]) {
    frame.box([s * 2.003, 4.618, 0], [.198, .176, 5.593]);
    trim.box([-3.7, 4.905, s * 1.912], [1.331, .155, .139]);
  }
}

// Pump skid between the two feeder runs. The outer pot carries the one
// original pilot light. Nothing projects into the reciprocating rod.
function pump(get, level) {
  const shell = get('Hull_aged', true);
  const steel = get('Mechanical');
  const trim = get('Warning');
  shell.section(1, [2.8, 0, 1.4], [
    [0, .863, 1.492, .248], [.22, 1, 1.6, .262], [.602, 1, 1.6, .262],
    [.755, .79, 1.414, .25],
  ]);
  for (const z of [.876, 1.88]) {
    shell.radial(0, [0, 1.111, z], [
      [1.691, .269], [1.934, .481], [3.806, .481], [4.092, .338],
    ], level === 2 ? 6 : 9);
  }
  steel.radial(1, [3.4, 0, 1.4], [[.619, .384], [1.62, .366], [1.842, .28]], 8);
  steel.radial(1, [0, 0, 0], [[12.417, .448], [13.072, .304]], level ? 6 : 9);
  for (const x of [-4.9, 4.9]) {
    for (const z of [-3.6, 3.6]) steel.box([x, 1.035, z], [.453, .215, .461]);
  }
  if (level === 2) return;
  for (const z of [.876, 1.88]) {
    for (const x of [2.373, 3.687]) {
      trim.radial(0, [0, 1.111, z], [[x - .079, .519], [x + .079, .519]], 9);
    }
    steel.radial(0, [0, 1.111, z], [[4.026, .292], [4.172, .229]], 8);
  }
}

// The floor lamps belong to the arresting shoes. Keep the hoist clear
// above the centre of the pad and carry the end strobe on a crossbeam.
function gantry(get, level) {
  const bed = get('Armor');
  const mach = get('Mechanical');
  const trim = get('Warning');
  for (const z of [-6, 0, 6]) {
    if (level === 2) bed.box([0, .644, z], [.793, .922, .777]);
    else {
      bed.section(1, [0, 0, z], [[.212, .761, 1.337, .184], [.443, .611, 1.23, .139],
        [.902, .413, .534, .151], [1.124, .255, .323, .123]]);
      for (const s of [-1, 1]) trim.box([s * .929, .584, z], [.166, .169, .79]);
    }
  }
  bed.box([0, 9.814, 9], [3.471, .454, .609]);
  // Keep all lamp seats on the frame. The Foundry replaces Armor
  // with its own pressed steel and seats, but retains the hoist motor.
  bed.box([0, 10.057, 9], [.688, .353, .55]);
  for (const s of [-1, 1]) {
    for (const z of [-5.4, 3]) {
      bed.box([s * 1.35, 5.726, z], [.386, .219, .388]);
      bed.beam([s * 1.87, 4.732, z + .33], [s * 1.224, 5.663, z + .235], .12, 4);
    }
  }
  if (level === 2) {
    // The simplified trolley loses its underside above the hook.
    bed.box([0, 9.225, -1], [.886, 1.003, 1.502]);
    return;
  }
  // The trolley's transverse worm drive breaks the silhouette over the
  // twin rails. One arm carries the nose of the feed motor.
  mach.radial(0, [0, 10.325, -1], [[-1.31, .191], [.62, .191], [.694, .231], [1.37, .231]], 8);
  for (const x of [-1.19, .518, 1.207]) trim.box([x, 10.318, -1], [.18, .423, .698]);
  for (const s of [-1, 1]) {
    trim.beam([s * .214, 6.083, -1], [s * .473, 5.684, -1], .11, 5);
    mach.beam([s * .473, 5.684, -1], [s * .222, 5.48, -1], .09, 5);
  }
}

function conveyor(get, level) {
  // The near and middle exports already carry a bearing cartridge and
  // inspection panel. Recut only the shoulders around the existing parts.
  const housing = get('Hull', true);
  const machine = get('Mechanical');
  const trim = get('Warning');
  housing.section(1, [11.5, 0, 0], [
    [2.09, 1.94, 2.406, .416], [2.714, 2.23, 2.737, .52],
    [5.668, 2.238, 2.668, .717], [6.7, 1.723, 2.18, .511],
  ]);
  machine.box([11.5, 6.686, 2.064], [.742, .656, .592]);
  if (level === 2) {
    // At distance the hopper becomes a hollow shell. Tie its chute to
    // the side cheeks and the outboard leg to the steel return.
    machine.box([-11.5, 1.749, 0], [2.441, .504, 3.96]);
    machine.box([-4.136, 2.505, 1.618], [.232, .234, .416]);
    return;
  }
  if (level === 1) {
    for (const x of [-7.6, 0, 7.6]) machine.box([x, 6.816, 0], [1.756, .144, .516]);
    for (let i = -2; i <= 2; i++) machine.box([11.5 + i * .507, 6.852, 0], [.19, .16, 1.864]);
  }
  for (let i = -2; i <= 2; i++) {
    const x = 3.8 * i;
    machine.box([x, 6.412, 1.419], [.232, .295, .819]);
    trim.box([x, 7.219, 1.7], [.355, .201, .363]);
  }
}

export const quayFittings = [
  ['place_conveyor_truss', conveyor],
  ['place_maintenance_gantry', gantry],
  ['SF_PLACE_COLD_LOCKER', locker],
  ['place_extraction_mast', pump],
  ['place_improvised_dock', scrapBerth],
  ['place_freight_platform', apron],
  ['place_drill_platform', powerHouse],
  ['place_transfer_arm', hoist],
];
