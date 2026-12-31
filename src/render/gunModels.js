// Each station is a cross-section along the gun, from the breech (0) to
// the firing plane (1). Keep the large cuts readable at flight scale. The
// collars, inset apertures and hot contacts resolve as the pilot zooms in.
import { Surface } from './machinedSurface.js';
import { stampPilotPylons } from './ships/pilotPylons.js';
import { stampBatteryFeed } from './ships/pilotBatteryFeed.js';
import { playerGunTip } from '../data/playerGunMounts.js';
import { GUN_JOINT, tagGunJoints } from './fittedGunMotion.js';

const BLACK = 0x070d16, CARBON = 0x19222a, STEEL = 0x364b5a, EDGE = 0x879eab;
const OIL = 0x28333b, CAST = 0x435053, NICKEL = 0x8d9289, TEMPER = 0x56483d, ALLOY = 0x627984;
const TITANIUM = 0x9aafb3, CERAMIC = 0xc8c1a6, BRASS = 0xce772e, OXIDE = 0x8c3a25;
// Solid temper bands on successive turned shoulders. Leave the polished
// witness line and the carbon inside the bore intact, even on a hot gun.
const STRAW = 0xb99463, PLUM = 0x76556a, BLUE = 0x435a7a;
const ICE = 0x41dcff, WHITE = 0xdeffff, FIRE = 0xff7c22, GOLD = 0xffcb55, ARC = 0xb191ff;
const CHAMFER = [[-0.79, -1], [0.79, -1], [1, -0.79], [1, 0.79],
  [0.79, 1], [-0.79, 1], [-1, 0.79], [-1, -0.79]];
const SIDES = [-1, 1];
// Painted flats, bare upper arrises, oil trapped at the bottom of the cut.
// Both sides of a seam sample the same height, even on the mirrored shoe.
const MILLED = [0.87, 1.82, 0.95, 1.82, 0.87, 0.72, 0.57, 0.72];
const BED = [0.38, 0.99, 1.06, 1.06, 0.99, 0.38, 0.28, 0.28];
const BED_REAR = BED.slice().reverse();
const SHADE = [0.68, 0.92, 1.18, 0.94];
const CONTACT = [1.04, 1.04, 0.66, 0.66];
const TURNINGS = [8, 12, 16].map(n => Array.from({ length: n }, (_, i) => {
  const a = (i + 0.5) * 2 * Math.PI / n;
  return [Math.cos(a), Math.sin(a)];
}));

function station(mount, body, lamps, joints) {
  const { tip, length, width, lift, forward, inset } = mount;
  const [dx, dz] = forward;
  // A part starts at the next vertex in both surfaces. Its metal and its
  // contacts travel together, even when a part has no glass of its own.
  function part(joint = GUN_JOINT.FIXED, side = 0, stage = 0) {
    joints?.push({ mount, joint, side, stage, metal: body.positions.length / 3, glass: lamps.positions.length / 3 });
  }
  part();
  function point(x, y, z) {
    const along = (x - 1) * length;
    const lateral = z * width + (1 - x) * inset;
    return [tip[0] + along * dx - lateral * dz, tip[1] + y * width + (1 - x) * lift,
      tip[2] + along * dz + lateral * dx];
  }
  // Sections are [x, half height, half beam, y, z, exposure]. The last
  // value beds a shoulder under a strap without an extra shadow mesh.
  const cut = [0, 0, 0, 0];
  function loft(sections, color, round = false, hot = false, rear = null) {
    const out = hot ? lamps : body;
    const shape = round ? TURNINGS[0] : CHAMFER;
    const milled = !round && !hot;
    let prev = null, from;
    for (const [x, h, w, y = 0, z = 0, exposure = 1] of sections) {
      const ring = shape.map(([a, b]) => point(x, y + h * a, z + w * b));
      if (!prev) {
        if (rear) rear(ring);
        else out.face(ring.slice().reverse(), color, exposure, milled ? BED_REAR : null);
      } else for (let i = 0; i < ring.length; i++) {
        const next = (i + 1) % ring.length;
        if (milled) {
          cut[0] = BED[i] * from; cut[1] = BED[next] * from;
          cut[2] = BED[next] * exposure; cut[3] = BED[i] * exposure;
        }
        out.face([prev[i], prev[next], ring[next], ring[i]], color,
          milled ? MILLED[i] : 1, hot ? null : milled ? cut : SHADE);
      }
      prev = ring;
      from = exposure;
    }
    out.face(prev, color, from, milled ? BED : null);
  }
  function box(a, b, y, z, h, w, color, hot = false) {
    loft([[a, h, w, y, z], [b, h, w, y, z]], color, false, hot);
  }
  function barrel(a, b, radius, color, y = 0, z = 0, hot = false) {
    loft([[a, radius, radius, y, z], [b, radius, radius, y, z]], color, true, hot);
  }
  // A turned profile replaces stacks of solid cylinders. Adjacent courses
  // share a seam; the outer lip can return into a real, shadowed bore.
  function turn(profile, z = 0, sides = 8, cap = null, y = 0) {
    const shape = TURNINGS[(sides - 8) / 4];
    // Off-axis tubes sit against the pack. Shade the inward arc in
    // shaft space so the contact stays between neighbours as they spin.
    const offset = Math.hypot(z, y);
    const occlusion = offset && shape.map(([a, b]) =>
      1 - 0.79 * Math.max(0, -(a * y + b * z) / offset));
    let prev;
    for (const [x, r, color, shadow = 0.74, hot = false] of profile) {
      const ring = shape.map(([a, b]) => point(x, y + a * r, z + b * r));
      if (prev) {
        const start = body.colors.length;
        (hot ? lamps : body).sleeve(prev, ring, color, hot ? 1 : shadow);
        if (occlusion && !hot) for (let i = 0; i < sides; i++) {
          const k = start + i * 6;
          for (let j = k; j < k + 6; j++) body.colors[j] *= occlusion[i];
        }
      } else if (cap != null) body.face(ring.slice().reverse(), cap);
      prev = ring;
    }
    if (cap != null) body.face(prev, cap);
  }
  // Flush cuts and enamel markings need just two triangles each. Run the
  // sloping marks through point() too, so refits follow the same deck rake.
  function top(a, b, y, z, w, color, skew = 0, hot = false) {
    (hot ? lamps : body).face([point(a, y, z - w), point(a + skew, y, z + w),
      point(b + skew, y, z + w), point(b, y, z - w)], color, 1, hot ? null : CONTACT);
  }
  function side(a, b, y, z, h, color, skew = 0, hot = false) {
    const d = Math.sign(z) * h;
    (hot ? lamps : body).face([point(a, y - d, z), point(b, y - d, z),
      point(b + skew, y + d, z), point(a + skew, y + d, z)], color, 1, hot ? null : SHADE);
  }
  return { loft, box, barrel, turn, top, side, body, lamps, point, part };
}

function carriage({ loft, point, body }, { tip, lift, width, length, deck, heel }) {
  // The keel stays level on the deck as the barrel climbs. A long, tapered
  // heel carries a cantilevered battery back to the ship (notably Ranger).
  const aft = heel ? Math.min(0.035, 1 - heel / length) : 0.035;
  const floor = x => (deck - tip[1] - lift * (1 - x)) / width;
  function rib(x, beam, shoulder) {
    const y = Math.max(-0.214, Math.min(shoulder - 0.04, floor(x)));
    return [x, (shoulder - y) * 0.5, beam, (shoulder + y) * 0.5];
  }
  loft([rib(aft, 0.114, -0.126), rib(0.083, 0.175, -0.066),
    rib(0.309, 0.175, -0.076), rib(0.435, 0.094, -0.107)], OIL);
  const pivot = Math.min(0.185, aft + 0.194);
  const rise = -floor(pivot) - 0.139;
  if (rise <= 0.055) return;
  // A separate vertical slewing bearing takes up the gap over a stepped
  // deck. Rings remain horizontal even if the gun is angled down the bow.
  let prev;
  for (const [level, r, color, shadow] of [[0, 0.191], [0.2, 0.191, OIL, 0.21], [0.26, 0.148, ALLOY, 1.2],
    [0.63, 0.139, STEEL, 0.37], [0.695, 0.141, TEMPER, 0.53], [0.758, 0.141, BRASS, 0.68],
    [0.839, 0.171, CARBON, 0.26], [1, 0.171, OIL, 1.53]]) {
    const ring = TURNINGS[0].map(([a, b]) => {
      const x = pivot + a * r * width / length;
      return point(x, floor(x) + level * rise, -b * r);
    });
    if (prev) body.sleeve(prev, ring, color, shadow);
    else body.face(ring.slice().reverse(), CARBON);
    prev = ring;
  }
  body.face(prev, STEEL);
  if (rise > 0.27 || aft < -0.1) for (const s of SIDES) {
    // Braced, open sides expose the bronze bearing race between the struts.
    const rootY = floor(aft) + 0.042;
    loft([[aft, 0.038, 0.032, rootY, s * 0.135],
      [aft + 0.071, 0.049, 0.033, rootY + 0.035, s * 0.135],
      [0.214, 0.031, 0.021, -0.16, s * 0.155]], CAST);
  }
}

function breech(g, lamp, mount) {
  const { box, loft, top, side, point, body, lamps } = g;
  // A broad foot beds the jacket into the deck. Backlit vents on the
  // rear face keep the gun identifiable even in the low chase camera.
  if (mount.deck != null) carriage(g, mount);
  else loft([[0.05, 0.074, 0.124, -0.115], [0.17, 0.103, 0.156, -0.112],
    [0.43, 0.063, 0.115, -0.086]], CARBON);
  if (mount.turret) {
    loft([[0, 0.055, 0.09, -0.103], [0.18, 0.055, 0.22, -0.103],
      [0.39, 0.055, 0.084, -0.103]], EDGE, true);
  }
  // Looking forward from chase, see into the breech. A single returned
  // casting replaces the two overlapping boxes over the old flat back.
  function receiver(ring) {
    const well = CHAMFER.map(([a, b]) => point(0.026, a * 0.062 + 0.012, b * 0.086));
    const throat = CHAMFER.map(([a, b]) => point(0.006, a * 0.073 + 0.012, b * 0.097));
    const rim = CHAMFER.map(([a, b]) => point(0.006, a * 0.097, b * 0.116));
    body.face(well.slice().reverse(), BLACK);
    body.sleeve(well, throat, OIL, 0.17);
    body.sleeve(throat, rim, STEEL, 0.42);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      body.face([rim[i], rim[j], ring[j], ring[i]], i === 2 ? NICKEL : ALLOY,
        i === 2 ? 1 : 0.7, [BED[i], BED[j], BED[j] * 0.65, BED[i] * 0.65]);
    }
    // Split status window above a pair of sloping exhaust louvres.
    for (const [l, r] of [[-0.074, 0.038], [0.048, 0.074]]) {
      lamps.face([point(0.02, 0.028, l), point(0.02, 0.028, r),
        point(0.02, 0.059, r), point(0.02, 0.059, l)], lamp, 1, [0.62, 0.62, 1, 1]);
    }
    for (const y of [-0.034, -0.009]) {
      body.face([point(0.012, y, -0.067), point(0.012, y, 0.067),
        point(0.026, y + 0.012, 0.067), point(0.026, y + 0.012, -0.067)], ALLOY, 1, [0.92, 0.92, 0.16, 0.16]);
    }
  }
  loft([[0.019, 0.108, 0.129, 0, 0, 0.52], [0.08, 0.137, 0.145],
    [0.28, 0.137, 0.145, 0, 0, 0.64], [0.46, 0.083, 0.101, 0, 0, 0.24]], STEEL, false, false, receiver);
  // Inspection hatch with a recessed charge telltale and double-yard mark.
  box(0.099, 0.265, 0.134, 0, 0.02, 0.067, OIL);
  top(0.107, 0.25, 0.155, 0, 0.046, BLACK);
  top(0.118, 0.202, 0.157, 0, 0.013, lamp, 0, true);
  for (const s of SIDES) {
    top(0.107, 0.255, 0.156, 0.05 * s, 0.003, NICKEL);
    for (const x of [0.21, 0.229]) top(x, x + 0.009, 0.157, 0.018 * s, 0.018, EDGE, -s * 0.012);
    side(0.097, 0.231, -0.017, 0.146 * s, 0.067, CARBON);
    side(0.102, 0.225, 0.049, 0.148 * s, 0.004, NICKEL);
    for (let i = 0; i < 4; i++) {
      const x = 0.112 + i * 0.027;
      side(x, x + 0.015, -0.014, 0.148 * s, 0.043, BLACK, s * 0.012);
      side(x, x + 0.014, -0.061, 0.148 * s, 0.003, ALLOY);
    }
  }
}

function pulse({ loft, box, barrel, top, side: flank, turn, part }, beam) {
  // A split induction jacket over the native bow barrels. Keep the long
  // flanks in shadow. Polished edges frame a narrow channel of exposed plasma.
  part(GUN_JOINT.PISTON);
  barrel(0.27, beam ? 0.93 : 0.83, 0.072, BLACK);
  part();
  loft([[0.13, 0.07, 0.132, -0.082], [0.36, 0.06, 0.123, -0.076],
    [0.69, 0.02, 0.091, -0.074]], CARBON);
  for (const side of SIDES) {
    const z = side * 0.116;
    // Etched steps on the otherwise broad dorsal plate, just ahead of the
    // inspection hatch. Leave a clear centre line for the optical read.
    top(0.108, 0.225, 0.139, side * 0.09, 0.017, OIL);
    for (const x of [0.116, 0.144, 0.172, 0.2]) top(x, x + 0.012, 0.141, side * 0.09, 0.015, ALLOY, 0.007 * side);
    loft([[0.09, 0.066, 0.033, 0, z], [0.294, 0.096, 0.067, 0.016, z, 0.18],
      [0.52, 0.071, 0.047, 0.012, z], [0.77, 0.043, 0.027, 0, z * 0.87, 0.46]], STEEL);
    loft([[0.218, 0.077, 0.057, 0.031, z, 0.24], [0.24, 0.111, 0.076, 0.031, z, 1.35],
      [0.321, 0.111, 0.076, 0.031, z], [0.338, 0.098, 0.068, 0.026, z, 0.38]], OIL);
    top(0.252, 0.291, 0.144, z, 0.045, ALLOY);
    top(0.295, 0.317, 0.144, z, 0.055, BLACK);
    top(0.299, 0.313, 0.146, z, 0.04, ICE, 0, true);
    flank(0.246, 0.315, 0.033, 0.193 * side, 0.072, STEEL);
    flank(0.246, 0.315, 0.103, 0.195 * side, 0.004, NICKEL);
    for (const x of [0.249, 0.301]) flank(x, x + 0.01, 0.072, side * 0.196, 0.006, BLACK);
    flank(0.253, 0.306, -0.008, side * 0.195, 0.008, ICE, 0, true);
    // Serrated insulators and a brass bus bar on the outside of each fork.
    for (let i = 0; i < 3; i++) {
      const x = 0.36 + i * 0.059;
      loft([[x, 0.072, 0.026, 0, side * (0.155 - i * 0.005)],
        [x + 0.035, 0.079, 0.027, 0.022, side * (0.155 - i * 0.005)]], i === 0 ? BRASS : CARBON);
    }
    const end = beam ? 0.775 : 1;
    loft([[0.489, 0.06, 0.044, -0.005, z], [0.669, 0.069, 0.046, 0.013, z],
      [end, 0.025, 0.022, 0, z * 0.81]], CARBON);
    // Inset optical channel. Follow the slope of each fork with a continuous
    // luminous thread, polishing only the outside of the insulating jacket.
    loft([[0.517, 0.021, 0.042, 0.066, z, 0.33], [0.651, 0.02, 0.047, 0.073, z],
      [end - 0.033, 0.008, 0.018, 0.028, z * 0.81, 0.57]], ALLOY);
    top(0.527, 0.651, 0.095, z, 0.032, CARBON);
    for (const x of [0.532, 0.556, 0.58]) top(x, x + 0.009, 0.097, z, 0.032, EDGE, side * 0.014);
    const tip = end - 0.033, outer = side * 0.16, nose = side * 0.111;
    loft([[0.606, 0.005, 0.011, 0.096, z], [0.653, 0.005, 0.011, 0.096, z],
      [tip, 0.004, 0.006, 0.039, z * 0.81]], ICE, false, true);
    loft([[0.654, 0.004, 0.005, 0.081, outer], [tip, 0.002, 0.003, 0.031, nose]], TITANIUM);
    if (!beam) {
      flank(0.562, 0.656, 0.003, 0.165 * side, 0.032, BLACK);
      flank(0.568, 0.653, 0.026, 0.168 * side, 0.004, ICE, 0, true);
      turn([[0.888, 0.035], [0.908, 0.04, OIL], [0.936, 0.04, BLUE],
        [0.941, 0.039, STRAW], [0.975, 0.033, CARBON]], z * 0.81, 8, STEEL);
    }
  }
  if (beam) {
    for (let i = 0; i < 3; i++) barrel(0.46 + i * 0.11, 0.51 + i * 0.11, 0.116, BRASS);
    part(GUN_JOINT.OPTIC);
    barrel(0.78, 0.96, 0.127, BLACK);
    barrel(0.89, 0.918, 0.135, ICE, 0, 0, true);
    barrel(0.96, 0.988, 0.116, EDGE);
  } else {
    box(0.39, 0.927, 0.068, 0, 0.016, 0.019, ICE, true);
    for (const x of [0.474, 0.578, 0.682]) top(x, x + 0.026, 0.086, 0, 0.062, STEEL);
    part(GUN_JOINT.OPTIC);
    turn([[0.806, 0.063], [0.902, 0.062, STEEL], [0.915, 0.074, STRAW],
      [0.942, 0.074, OIL], [0.958, 0.074, PLUM], [0.976, 0.069, BLUE],
      [0.985, 0.061, EDGE], [0.985, 0.039, BLACK]]);
  }
  barrel(0.965, 0.996, beam ? 0.082 : 0.048, ICE, 0, 0, true);
  barrel(0.993, 1, beam ? 0.044 : 0.028, WHITE, 0, 0, true);
}

function rotary({ loft, turn, top, side, part }, flak, feedSide) {
  // Two-tone, rolled-edge clutch. The thin copper register continues onto
  // the angled feed block, leaving the dark spaces between tubes readable.
  turn([[0.116, 0.103], [0.231, 0.157, STEEL], [0.263, 0.162, OIL],
    [0.279, 0.163, ALLOY], [0.335, 0.163, flak ? OXIDE : BRASS],
    [0.345, 0.16, TEMPER], [0.411, 0.16, CARBON], [0.425, 0.157, NICKEL],
    [0.464, 0.154, CAST], [0.509, 0.122, OIL], [0.534, 0.12, STEEL]], 0, 12, BLACK);
  for (const s of SIDES) {
    for (let i = 0; i < 3; i++) {
      const x = 0.354 + 0.017 * i;
      side(x, x + 0.009, 0, s * 0.156, 0.037, BLACK, 0.009 * s);
    }
  }
  const z = 0.16 * feedSide;
  loft([[0.103, 0.072, 0.05, 0.012, z, 0.31], [0.135, 0.105, 0.067, 0.012, z],
    [0.369, 0.105, 0.067, 0.012, z], [0.411, 0.071, 0.06, 0.006, z, 0.28]], STEEL);
  side(0.139, 0.363, 0.011, 0.228 * feedSide, 0.075, BLACK);
  side(0.142, 0.361, 0.086, 0.23 * feedSide, 0.004, NICKEL);
  top(0.142, 0.36, 0.119, z, 0.045, CARBON);
  for (let i = 0; i < 5; i++) {
    const x = 0.152 + i * 0.041;
    top(x, x + 0.029, 0.121, z, 0.043, i === 0 ? OXIDE : BRASS);
    top(x, x + 0.029, 0.123, z + feedSide * 0.026, 0.005, CERAMIC);
    side(x, x + 0.023, 0.013, 0.23 * feedSide, 0.055, i === 0 ? OXIDE : ALLOY);
    side(x, x + 0.022, 0.052, 0.232 * feedSide, 0.008, BRASS);
  }
  // Copper heat sink under a pair of retracting blast shutters. The feed
  // and its belt stay on the gun bed while the five-barrel pack rotates.
  for (const s of SIDES) {
    top(0.343, 0.455, 0.161, s * 0.04, 0.031, FIRE, 0, true);
    part(GUN_JOINT.VENT, s);
    top(0.338, 0.464, 0.164, s * 0.041, 0.039, CARBON);
    top(0.343, 0.355, 0.165, s * 0.041, 0.039, NICKEL);
    part();
  }
  // Blued steel tubes emerge from two barrel clamps. Turn each mouth
  // back on itself, keeping the bore dark inside the bright cut end.
  part(flak ? GUN_JOINT.PISTON : GUN_JOINT.ROTOR);
  const count = flak ? 2 : 5;
  for (let i = 0; i < count; i++) {
    const angle = i * 2 * Math.PI / count, r = flak ? 0.064 : 0.035;
    turn([[0.515, r], [0.927, r, i % 2 ? ALLOY : NICKEL, 0.39],
      [0.935, r * 1.14, STRAW], [0.976, r * 1.14, PLUM], [0.996, r * 1.09, BLUE],
      [1, r * 0.98, TITANIUM], [1, r * 0.71, ALLOY], [0.961, r * 0.7, BLACK]],
    0.081 * Math.cos(angle), 8, BLACK, 0.081 * Math.sin(angle));
  }
  turn([[0.538, 0.116], [0.559, 0.136, ALLOY], [0.589, 0.136, OIL],
    [0.603, 0.121, STEEL]], 0, 8, CARBON);
  if (flak) {
    // Two separate blast shoes ride the piston. Leave daylight between
    // the tubes, even from above where the old round clamp hid both.
    for (const s of SIDES) {
      const z = s * 0.093;
      loft([[0.722, 0.058, 0.052, 0, z], [0.774, 0.099, 0.085, 0, z],
        [0.895, 0.099, 0.085, 0, z], [0.916, 0.08, 0.072, 0, z]], CAST);
      top(0.781, 0.888, 0.1, z, 0.052, OXIDE);
      for (const x of [0.794, 0.842]) top(x, x + 0.021, 0.102, z, 0.052, BLACK, s * 0.023);
    }
  } else {
    turn([[0.769, 0.11], [0.793, 0.139, STEEL], [0.812, 0.139, BLACK],
      [0.824, 0.14, BRASS], [0.871, 0.14, OIL], [0.885, 0.138, CAST],
      [0.897, 0.127, NICKEL]], 0, 12, CARBON);
    for (let i = 0; i < 3; i++) {
      const x = 0.83 + 0.014 * i;
      top(x, x + 0.008, 0.137, 0, 0.033, i === 0 ? CERAMIC : BLACK);
    }
  }
  part();
  top(0.191, 0.253, 0.157, 0, 0.031, GOLD, 0, true);
}

function concussion({ turn, loft, top, side, part }, flame, probeRadius) {
  // A clamped recoil cylinder between two scratched hydraulic rams. The
  // working end of each ram is polished. Seal carriers are blackened steel.
  turn([[0.239, 0.138], [0.313, 0.143, OIL], [0.326, 0.156, ALLOY],
    [0.349, 0.156, NICKEL], [0.358, 0.138, STEEL], [0.453, 0.138, CARBON],
    [0.465, 0.152, ALLOY], [0.486, 0.152, CAST], [0.5, 0.136, OIL],
    [0.637, 0.134, STEEL]], 0, 12);
  for (const s of SIDES) {
    const z = 0.154 * s;
    turn([[0.117, 0.045], [0.149, 0.073, CAST], [0.181, 0.073, STEEL],
      [0.192, 0.074, NICKEL], [0.383, 0.074, flame ? OXIDE : BRASS],
      [0.398, 0.078, TEMPER], [0.425, 0.078, OIL], [0.439, 0.077, EDGE],
      [0.451, 0.067, STEEL], [0.451, 0.045, BLACK], [0.649, 0.045, TITANIUM, 0.47],
      [0.661, 0.059, CAST], [0.706, 0.059, OIL]], z, 8, BLACK);
    top(0.209, 0.358, 0.07, z, 0.021, TEMPER);
    top(0.214, 0.3, 0.072, z, 0.014, CERAMIC);
    side(0.198, 0.373, 0.022, s * 0.224, 0.003, NICKEL);
    side(0.33, 0.347, 0.002, s * 0.224, 0.021, OXIDE, 0.018 * s);
    side(0.225, 0.309, -0.012, s * 0.224, 0.003, TEMPER, 0.009 * s);
  }
  for (let i = 0; i < (flame ? 6 : 4); i++) {
    const x = 0.514 + 0.022 * i;
    top(x, x + 0.012, 0.133, 0, 0.031, flame ? FIRE : BLACK, 0, flame);
    top(x + 0.012, x + 0.016, 0.133, 0, 0.032, NICKEL);
  }
  // Bent fuel lines feed the pilot from the two rust-red cylinders.
  // They stop on the fixed side of the pressure bell.
  if (flame) for (const s of SIDES) {
    loft([[0.29, 0.019, 0.025, 0.068, 0.154 * s], [0.397, 0.023, 0.027, 0.125, 0.154 * s],
      [0.526, 0.023, 0.027, 0.125, 0.093 * s], [0.583, 0.02, 0.026, 0.086, 0.078 * s]], BRASS, true);
  }
  // Pressure bell. Only the register and the live seal are luminous. The
  // muzzle is a stepped ring with a carbon liner, not a painted end plate.
  part(GUN_JOINT.PISTON);
  turn([[0.605, 0.129], [0.648, 0.16, CARBON], [0.684, 0.183, CAST],
    [0.704, 0.185, ALLOY], [0.716, 0.19, NICKEL], [0.735, 0.19, BLACK],
    [0.747, 0.19, FIRE, 1, true], [0.76, 0.19, BLACK], [0.771, 0.182, STEEL],
    [0.877, 0.182, flame ? OXIDE : CAST], [0.897, 0.172, OIL], [0.915, 0.157, ALLOY],
    [0.935, 0.157, CARBON], [0.942, 0.161, STRAW], [0.967, 0.161, PLUM],
    [0.977, 0.161, BLUE], [0.997, 0.143, flame ? 0x30364a : CAST], [1, 0.139, NICKEL],
    [1, 0.116, ALLOY], [0.99, 0.111, OIL], [0.963, 0.11, BLACK],
    [0.962, 0.098, BRASS], [0.961, 0.092, FIRE, 1, true], [0.937, 0.09, BLACK]], 0, 12, BLACK);
  for (const s of SIDES) {
    side(0.779, 0.873, 0, 0.177 * s, 0.043, OIL);
    for (let i = 0; i < 3; i++) {
      const x = 0.783 + i * 0.028;
      side(x, x + 0.017, 0, s * 0.179, 0.036, BLACK, 0.009 * s);
      side(x + 0.017, x + 0.021, 0, s * 0.179, 0.036, ALLOY, 0.009 * s);
    }
  }
  top(0.774, 0.873, 0.177, 0, 0.043, CARBON);
  for (let i = 0; i < 3; i++) {
    const x = 0.78 + 0.022 * i;
    top(x, x + 0.012, 0.179, 0, 0.039, BRASS, 0.029);
  }
  // The Shiv has a fixed probe along the bore. Hitch has two. End the
  // ignition cap just ahead of them, inside the recessed pressure seal.
  if (probeRadius) turn([[0.937, probeRadius], [0.994, probeRadius, BLACK],
    [1.002, probeRadius - 0.004, CARBON]], 0, 12, BLACK);
}

function rail({ loft, box, top, turn, side, part }, siege) {
  // The rails end *outside* the shot line. A tungsten shoe and the
  // hot switching strip sit in the slot between the two dark cheeks.
  const width = siege ? 0.121 : 0.087;
  const hot = siege ? GOLD : ICE;
  loft([[0.27, 0.058, width, -0.056], [0.86, 0.026, width, -0.032],
    [0.96, 0.012, width, -0.026]], BLACK);
  top(0.288, 0.907, 0.006, 0, siege ? 0.03 : 0.018, hot, 0, true);
  for (const s of SIDES) {
    const z = s * width;
    loft([[0.139, 0.08, 0.052, 0, z], [0.39, 0.09, 0.061, 0, z],
      [0.72, 0.073, 0.05, 0, z], [0.919, 0.073, 0.05, 0, z],
      [1, 0.037, 0.018, 0.007, z * 0.67]], OIL);
    const lane = z + 0.049 * s;
    top(0.718, 0.917, 0.074, z, 0.032, STEEL);
    top(0.73, 0.914, 0.075, z - 0.029 * s, 0.008, TITANIUM);
    top(0.76, 0.891, 0.076, z + 0.009 * s, 0.01, BLACK);
    side(0.74, 0.88, -0.015, lane + s * 0.002, 0.028, TEMPER);
    for (let i = 0; i < 4; i++) {
      const x = 0.757 + 0.031 * i;
      side(x, x + 0.02, -0.015, lane + s * 0.004, 0.028, BLACK, s * 0.014);
    }
    loft([[0.888, 0.077, 0.051, 0, z], [0.908, 0.08, 0.059, 0, z],
      [0.93, 0.079, 0.059, 0, z], [0.958, 0.064, 0.047, 0, z * 0.875]], ALLOY);
    top(0.908, 0.929, 0.081, z, 0.034, EDGE);
    // Serrated heat fins above the siege barrel. The smaller railgun
    // shows its exposed copper feed and leaves the top open.
    for (let i = 0; i < 4; i++) {
      const x = 0.298 + i * 0.104;
      const h = 0.143 - i * 0.011;
      const r = (width + 0.039) * s;
      part(GUN_JOINT.COIL, s, i);
      loft([[x, h * 0.79, 0.046, 0, r], [x + 0.012, h, 0.05, 0, r],
        [x + 0.05, h, 0.05, 0, r], [x + 0.066, h * 0.8, 0.037, 0, r]], CAST);
      top(x + 0.013, x + 0.037, h + 0.001, r, 0.039, i === 0 ? CERAMIC : BRASS);
      top(x + 0.038, x + 0.049, h + 0.001, r, 0.039, hot, 0, true);
      side(x + 0.014, x + 0.047, 0, r + s * 0.051, h * 0.62, i ? BRASS : OXIDE);
      if (siege) {
        loft([[x - 0.025, 0.009, 0.007, h + 0.114, r * 1.26],
          [x + 0.014, 0.055, 0.018, h + 0.026, r],
          [x + 0.068, 0.019, 0.024, h - 0.022, r]], STEEL);
      }
    }
    part();
  }
  if (siege) {
    turn([[0.31, 0.108], [0.44, 0.106, STEEL], [0.535, 0.094, OIL],
      [0.57, 0.095, BRASS], [0.647, 0.095, CAST], [0.683, 0.087, OIL],
      [0.707, 0.084, NICKEL], [0.707, 0.061, CARBON], [0.68, 0.059, FIRE, 1, true],
      [0.664, 0.056, BLACK]], 0, 12, BLACK, 0.041);
  } else {
    box(0.354, 0.532, 0.027, 0, 0.071, 0.061, CARBON);
    top(0.356, 0.524, 0.099, 0, 0.024, hot, 0, true);
    for (const x of [0.281, 0.543, 0.682]) {
      box(x, x + 0.024, 0.072, 0, 0.019, 0.132, STEEL);
      top(x + 0.004, x + 0.015, 0.092, 0, 0.106, EDGE);
    }
  }
}

function launcher({ loft, box, turn, top, part, lamps, point }, torpedo) {
  // The cells end inside a chamfered launch box. Recessed dark bores leave
  // the hot seeker heads distinct even edge-on.
  if (torpedo) {
    // Twin pressure vessels sit in a low cradle behind the common door.
    box(0.135, 0.878, -0.075, 0, 0.061, 0.173, CARBON);
    box(0.63, 0.923, 0, 0, 0.158, 0.192, STEEL);
    for (const s of SIDES) {
      const z = s * 0.111;
      turn([[0.063, 0.064], [0.161, 0.111, STEEL], [0.218, 0.111, OIL],
        [0.26, 0.114, BRASS], [0.594, 0.111, OXIDE], [0.656, 0.108, TEMPER]], z, 12, CARBON, 0.036);
      top(0.292, 0.535, 0.148, z, 0.019, STRAW);
    }
    box(0.138, 0.22, 0.109, 0, 0.069, 0.078, CARBON);
  } else {
    loft([[0.043, 0.095, 0.136], [0.164, 0.158, 0.215], [0.788, 0.158, 0.215],
      [0.923, 0.139, 0.196]], STEEL);
    box(0.16, 0.853, 0.158, 0, 0.019, 0.158, CARBON);
    for (const side of SIDES) {
      // Let the saddle wrap over the ceramic, with its shadow on both rails.
      const z = side * 0.091;
      loft([[0.23, 0.012, 0.043, 0.177, z], [0.658, 0.012, 0.043, 0.177, z, 0.38]], CERAMIC);
      const outer = side * 0.215;
      loft([[0.163, 0.087, 0.014, 0, outer], [0.658, 0.087, 0.014, 0, outer, 0.34]], BRASS);
    }
  }
  box(0.63, 0.687, 0, 0, 0.192, 0.231, BLACK);
  box(0.15, 0.199, 0.181, 0, 0.008, 0.062, FIRE, true);
  box(0.921, 0.946, 0, 0, 0.133, 0.19, BLACK);
  // Sliding pressure doors on the dorsal gas bypass. The forward tubes
  // remain open at the launch plane while the exhaust escapes upward.
  box(0.694, 0.916, 0.168, 0, 0.011, 0.15, BLACK);
  for (let i = 0; i < 4; i++) {
    const x = 0.704 + i * 0.05;
    top(x, x + 0.027, 0.18, 0, 0.095, FIRE, 0, true);
  }
  for (const s of SIDES) {
    part(GUN_JOINT.DOOR, s);
    box(0.695, 0.928, 0.193, s * 0.086, 0.011, 0.084, ALLOY);
    top(0.704, 0.911, 0.205, s * 0.025, 0.014, BRASS);
    for (const x of [0.756, 0.825]) top(x, x + 0.022, 0.205, s * 0.097, 0.047, CARBON, s * 0.025);
  }
  part();
  const n = torpedo ? 2 : 6;
  for (let i = 0; i < n; i++) {
    const y = torpedo ? 0 : (i < 3 ? -0.059 : 0.059);
    const z = torpedo ? 0.092 * (i ? 1 : -1) : 0.114 * (i % 3 - 1);
    const r = torpedo ? 0.087 : 0.05;
    // Roll the rim back into the launch box. The seeker sits down in
    // the carbon liner and disappears behind the lip at a grazing angle.
    turn([[0.945, r], [0.986, r, ALLOY, 0.31], [1, r * 0.88, NICKEL],
      [1, r * 0.69, STEEL], [0.969, r * 0.63, BLACK]], z, 8, BLACK, y);
    lamps.face(TURNINGS[0].map(([a, b]) => point(0.972, y + a * r * 0.37, z + b * r * 0.37)), FIRE);
  }
}

function projector({ barrel, loft, box, part }, plasma) {
  const color = plasma ? FIRE : ARC;
  barrel(0.22, 0.712, 0.119, CARBON);
  for (let i = 0; i < 3; i++) {
    const x = 0.318 + 0.106 * i;
    barrel(x, x + 0.056, 0.149, plasma ? BRASS : STEEL);
    barrel(x + 0.057, x + 0.088, 0.134, color, 0, 0, true);
  }
  for (const side of SIDES) {
    const z = side * 0.147;
    loft([[0.19, 0.076, 0.052, 0, z * 0.76], [0.43, 0.087, 0.043, 0, z],
      [0.68, 0.071, 0.04, 0, z * 1.26],
      plasma ? [1, 0.018, 0.012, 0, z * 0.64] : [0.936, 0.06, 0.026, 0, z * 1.32]], TITANIUM);
    if (!plasma) {
      // Flat pole pieces hold the field open between parallel jaws.
      box(0.842, 1, 0, z * 1.11, 0.088, 0.036, STEEL);
      box(0.867, 0.953, 0, z * 0.87, 0.071, 0.012, CERAMIC);
    }
    box(0.5, 0.687, 0.061, z * 1.13, 0.017, 0.022, color, true);
  }
  barrel(0.67, 0.794, 0.137, BLACK);
  barrel(0.733, 0.773, 0.141, color, 0, 0, true);
  part(GUN_JOINT.FIELD);
  loft([[0.792, 0.046, 0.046], [0.86, 0.078, 0.078], [0.934, 0.032, 0.032],
    [0.973, 0.006, 0.006]], color, true, true);
}

// A single fit on the Shiv leaves a long, bare probe on the opposite
// nacelle. Dress it as a passive pitot, with no muzzle, socket or emitter.
function pitot(tip, body, lamps) {
  const { turn, top } = station({ tip, forward: [1, 0], length: 0.316, width: 0.364, lift: 0, inset: 0 }, body, lamps);
  turn([[0.115, 0.132], [0.198, 0.14, STEEL], [0.227, 0.14, OIL],
    [0.239, 0.137, NICKEL], [0.422, 0.086, ALLOY], [0.464, 0.082, CARBON],
    [0.486, 0.074, BRASS], [0.509, 0.067, OIL], [0.816, 0.045, CAST],
    [0.837, 0.045, NICKEL], [0.969, 0.043, OIL], [1.002, 0.038, STEEL]], 0, 12, OIL);
  top(0.208, 0.222, 0.136, 0, 0.031, CERAMIC);
}

export function buildGunModels(mounts, hullId, pylonFit = 0) {
  const body = new Surface(), lamps = new Surface(), joints = [];
  // The shop kit precedes the first moving joint. Its fixed contacts
  // share a firing pulse with the primary without inheriting its kick.
  if (pylonFit && mounts.length) {
    joints.push({ mount: mounts[0], joint: GUN_JOINT.FIXED, side: 0, stage: 0, metal: 0, glass: 0 });
    stampPilotPylons(body, lamps, hullId, pylonFit);
  }
  const shiv = hullId === 'ship_wasp';
  // Use the already animated battery contacts for both feeds. On the
  // Shiv an empty side is a passive pitot, with no corresponding lamp.
  for (const side of SIDES) {
    const mount = mounts.find(m => Math.sign(m.tip[2]) === side) || (!shiv && mounts[0]);
    if (!mount) continue;
    joints.push({ mount, joint: GUN_JOINT.FIXED, side, stage: 0,
      metal: body.positions.length / 3, glass: lamps.positions.length / 3 });
    stampBatteryFeed(body, lamps, hullId, side);
  }
  if (shiv && mounts.length === 1) {
    const tip = playerGunTip(hullId, 1 - mounts[0].slotIndex);
    stampBatteryFeed(body, null, hullId, Math.sign(tip[2]));
    pitot(tip, body, lamps);
  }
  for (const mount of mounts) {
    const g = station(mount, body, lamps, joints);
    const f = mount.family;
    const lamp = f === 'projector' ? ARC : ['pulse', 'beam', 'rail'].includes(f) ? ICE : f === 'rotary' ? GOLD : FIRE;
    breech(g, lamp, mount);
    switch (f) {
      case 'pulse': case 'beam': pulse(g, f === 'beam'); break;
      case 'rotary': case 'flak': rotary(g, f === 'flak', mount.tip[2] > 0 ? 1 : -1); break;
      case 'concussion': case 'flame':
        concussion(g, f === 'flame', shiv ? 0.076 : hullId === 'ship_kestrel' ? 0.089 : 0);
        break;
      case 'rail': rail(g, mount.size === 'L'); break;
      case 'launcher': case 'torpedo': launcher(g, f === 'torpedo'); break;
      default: projector(g, f === 'plasma');
    }
  }
  return [tagGunJoints(body.geometry(true), joints, 'metal'), tagGunJoints(lamps.geometry(false), joints, 'glass')];
}
