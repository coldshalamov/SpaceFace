import { ROVER_TRACK_PITCH, ROVER_SHAFT } from '../../src/render/worksConveyor.js';

// All atlas addresses are inside the four-by-four mine rig trim sheet.
// The cover, track plates and fill are independent meshes at both zooms.
const panel = [0, 0], groove = [1, 0], iron = [2, 0], yellow = [1, 1];
const carbon = [0, 2], alloy = [1, 2], warm = [2, 2], leather = [3, 3];
const sides = [-1, 1];

function surface(m, tile, draw) {
  const start = m.uvs.length;
  draw(m);
  for (let i = start; i < m.uvs.length; i += 2) {
    m.uvs[i] = (tile[0] + .5) * .25 + m.uvs[i] * .19;
    m.uvs[i + 1] = (tile[1] + .5) * .25 + m.uvs[i + 1] * .19;
  }
}

function runGear(get, level, part, metal) {
  const tires = part('Track');
  for (const d of sides) {
    const z = .698 * d;
    const track = get((level ? 'LOD1_' : '') + (d < 0 ? 'track_L' : 'track_R'), true, true);
    surface(tires, carbon, m => m.section(0, [0, .25, z], [
      [-.9297, .071, .145, .035], [-.756, .25, .184, .074],
      [.356, .25, .184, .074], [.5297, .071, .145, .035],
    ]));
    for (let i = 0; i < (level ? 2 : 5); i++) {
      const end = !i || level || i === 4, x = -.723 + .262 * i * (level ? 4 : 1);
      const wheel = [x, end ? .247 : .186, z + .166 * d];
      surface(tires, panel, m => m.radial(2, wheel, [[-.041, end ? .164 : .114], [.041, end ? .164 : .114]], level ? 8 : 12));
      if (!level) {
        surface(metal, alloy, m => m.radial(2, [x, wheel[1], .866 * d], [[-.039, .066], [.039, .066]], 8));
      }
    }
    // One pitch of rigid travel under the guards. Hide the disappearing
    // and reappearing end links at both extremes.
    for (let i = 0; i < 8; i++) {
      const x = -.74 + ROVER_TRACK_PITCH * i;
      surface(track, panel, m => m.box([x, .493, z], [.108, .063, .34]));
      if (!level) surface(track, iron, m => m.box([x, .524, z], [.044, .026, .304]));
    }
    for (const x of [-.735, .335]) {
      surface(metal, leather, m => m.section(1, [x, 0, z], [
        [.363, .169, .182, .061], [.553, .183, .184, .043], [.603, .151, .132, .051],
      ]));
      if (!level) surface(metal, yellow, m => m.box([x, .593, z], [.056, .041, .271]));
    }
    surface(metal, iron, m => m.box([-.14, .352, d * .476], [1.156, .183, .199]));
  }
}

function hopper(get, level, metal, bed) {
  const part = name => get((level ? 'LOD1_' : '') + name, true, true);
  const cover = part('hopper_lid');
  // Hollow hopper, with a folding shutter keyed to the refusal state.
  surface(bed, carbon, m => m.box([-.48, .217, 0], [.728, .149, .691]));
  for (const d of sides) {
    surface(metal, panel, m => m.section(0, [0, .418, d * .321], [
      [-.872, .097, .047, .026], [-.747, .164, .051, .029], [-.101, .164, .051, .029],
    ]));
    surface(metal, iron, m => m.box([-.48 + d * .34, .409, 0], [.065, .301, .642]));
    surface(bed, alloy, m => m.box([-.48, .579, d * .321], [.733, .039, .061]));
  }
  for (let i = 0; i < 5; i++) {
    const layer = part('hopper_fill_' + i), y = .29 + i * .05;
    surface(layer, i % 2 ? leather : panel, m => m.box([-.48, y, 0], [.618, .056, .562]));
    if (!level) for (let j = 0; j < 5; j++) {
      const a = j * 2.4 + .7 * i, x = -.48 + Math.sin(a) * .18, z = Math.cos(a) * .15;
      surface(layer, j % 2 ? leather : alloy, m => m.radial(1, [x, y, z],
        [[.019, .089], [.048 + j * .003, .036]], 5));
    }
  }
  surface(cover, groove, m => m.box([-.48, .575, 0], [.693, .045, .56]));
  for (let i = 0; i < (level ? 3 : 7); i++) {
    surface(cover, i === 0 ? yellow : panel, m => m.box([-.185 - i * (level ? .289 : .097), .604, 0],
      [level ? .168 : .071, .033, .547]));
  }
}

function boom(level, part) {
  const housing = part('Steel_Boom'), sleeve = part('Chevron_Boom'), bit = part('Bit_Boom');
  const [, y, z] = ROVER_SHAFT;
  const axis = [0, y, z];
  surface(housing, panel, m => m.section(0, axis, [
    [.134, .079, .116, .055], [.249, .136, .172, .062],
    [.449, .112, .132, .041], [.702, .093, .107, .053],
  ]));
  surface(housing, iron, m => m.radial(1, [.28, 0, z], [[.539, .103], [.872, .103]], 10));
  surface(sleeve, yellow, m => m.radial(1, [.28, 0, z], [[.92, .115], [.976, .096]], 10));
  surface(sleeve, iron, m => m.radial(0, axis, [[.557, .126], [.665, .126], [.744, .096]], level ? 8 : 12));
  if (!level) {
    for (const d of sides) {
      surface(housing, alloy, m => m.beam([.313, y, z + d * .152], [.619, y, z + d * .114], .032, 1, 6));
    }
    surface(sleeve, yellow, m => m.radial(0, axis, [[.602, .132], [.637, .132]], 12));
    surface(sleeve, carbon, m => m.radial(1, [.28, 0, z], [[.971, .061], [.993, .053]], 6));
  }
  // Drive shaft stays inside the chuck at maximum extension.
  surface(bit, alloy, m => m.radial(0, axis, [[.525, .063], [.749, .064], [.78, .114],
    [.917, .077], [1.027, .018]], level ? 8 : 12));
  for (let i = 0; i < 3; i++) {
    const a = i * 2 * Math.PI / 3;
    const at = (x, r, t) => [x, y + r * Math.cos(t + a), z + r * Math.sin(t + a)];
    const n = level ? 1 : 4;
    for (let j = 0; j < n; j++) {
      const point = t => at(.778 + .205 * t, .097 - .055 * t, 1.24 * t);
      surface(bit, warm, m => m.beam(point(j / n), point((j + 1) / n), .029, 1, 4));
    }
  }
}

export function rover(get) {
  for (const level of [0, 1]) {
    const part = name => get('LOD' + level + '_Merged_Material_' + name, true, true);
    const hull = part('Livery'), trim = part('Chevron'), bed = part('Rubble'), metal = part('Steel');
    const scar = part('Scar'), plate = get(level ? 'LOD1_scar_plate' : 'scar_plate', true, true);
    runGear(get, level, part, metal);
    hopper(get, level, metal, bed);
    boom(level, part);
    surface(hull, iron, m => m.section(0, [0, .212, 0], [
      [-.861, .117, .342, .073], [-.602, .167, .526, .104],
      [.244, .175, .521, .122], [.467, .113, .358, .071],
    ]));
    surface(hull, yellow, m => m.section(1, [.119, 0, 0], [
      [.262, .461, .263, .115], [.493, .433, .288, .078], [.611, .324, .21, .077],
    ]));
    surface(trim, iron, m => m.box([.373, .489, 0], [.084, .126, .634]));
    // Smoky roof light and a shielded exhaust stack opposite the arm.
    surface(part('Glass'), [3, 0], m => m.section(1, [.198, 0, -.021], [
      [.561, .244, .134, .041], [.641, .208, .116, .046], [.658, .191, .089, .038],
    ]));
    surface(trim, panel, m => m.section(2, [.288, .577, 0], [
      [-.48, .054, .093, .039], [-.369, .091, .128, .038],
      [.369, .091, .128, .038], [.48, .054, .093, .039],
    ]));
    if (!level) for (const x of [.208, .363]) {
      surface(metal, alloy, m => m.beam([x, .659, -.429], [x, .659, .429], .022, 1, 6));
    }
    surface(hull, iron, m => m.radial(1, [.04, 0, -.18],
      [[.491, .104], [.806, .099], [.864, .079], [1.03, .083], [1.03, .057], [.949, .047]], level ? 8 : 12));
    surface(trim, alloy, m => m.radial(1, [.04, 0, -.18], [[.713, .109], [.806, .109]], 10));
    surface(scar, panel, m => m.box([-.025, .446, -.404], [.225, .115, .089]));
    surface(plate, leather, m => m.section(1, [-.438, 0, .435], [
      [.372, .108, .211, .041], [.515, .103, .201, .034], [.542, .081, .172, .039],
    ]));
    if (!level) {
      for (let i = 0; i < 4; i++) {
        surface(trim, iron, m => m.box([-.558 + .079 * i, .538, .435], [.035, .023, .122]));
        surface(scar, panel, m => m.box([-.004, .613, -.037 + .062 * i], [.121, .036, .034]));
      }
      surface(scar, alloy, m => m.beam([-.636, .47, -.407], [.025, .442, -.394], .043, 1, 8));
      surface(scar, iron, m => m.beam([-.616, .47, -.41], [-.728, .466, -.324], .057, 1, 6));
    }
  }
}
