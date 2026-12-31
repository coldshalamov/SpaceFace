import { Section } from './muleRamGeometry.js';
import { hawserUv } from './hawserFinish.js';

// Forge dimensions, before the package's per-leaf meshopt transforms.
const signs = [-1, 1], Y = [0, 1, 0], Z = [0, 0, 1], aft = [-1, 0, 0];
const add = (a, b, k) => a.map((v, i) => v + k * b[i]);
const unit = a => a.map(v => v / Math.hypot(...a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const deck = ['graphite', 'iron', 'graphite', 'iron', 'graphite', 'iron', 'shadow', 'iron'];
const casing = ['enamel', 'chrome', 'enamel', 'chrome', 'enamel', 'graphite', 'shadow', 'iron'];

function rim(s, center, axis, inner, outer, skin, n) {
  const u = unit(cross(axis, Math.abs(axis[2]) > .9 ? Y : Z)), v = cross(axis, u);
  const at = (i, r) => add(add(center, u, r * Math.cos(i * 2 * Math.PI / n)), v, r * Math.sin(i * 2 * Math.PI / n));
  for (let i = 0; i < n; i++) {
    s.face([at(i, inner), at(i, outer), at(i + 1, outer), at(i + 1, inner)],
      Array.isArray(skin) ? skin[i % skin.length] : skin, axis);
  }
}

// Cable drum, hollow cast flanges and index dogs live on the real rotating
// pivot. The fixed davit and brake housings must never turn with the reel.
export const DRUM_RADIUS = .864;
const spool = (z, r = 0, a = 0) => [-7.6 + Math.cos(a) * r, 2.45 + Math.sin(a) * r, z];
function drum(s, lod) {
  const n = [24, 16, 8][lod];
  // One short seized winding across the blackened working side.
  // The stripe is part of the rotating surface, including at distance.
  const lay = Array.from({ length: n }, (_, i) =>
    i < n / 8 ? 'cream' : i === Math.ceil(n / 8) ? 'shadow' : 'cable');
  s.cylinder(spool(-1.07), spool(1.07), DRUM_RADIUS, lay, n, 'iron');
  for (const k of signs) {
    s.cylinder(spool(k * .99), spool(k * 1.74), .39, 'iron', n / 2, 'chrome');
    if (lod !== 2) s.cylinder(spool(k * 1.73), spool(k * 1.82), .24, 'chrome', 8, 'graphite');
  }
  if (lod) return;
  // A real continuous outer winding with a raised steel edge. Its travel is
  // visible across the drum as line is paid out in the original motion bank.
  const wire = (i, offset, r) => spool(-1.03 + i * 1.96 / 112 + offset, r, i * Math.PI / 8);
  for (let i = 0; i < 112; i++) {
    const a = (i + .5) * Math.PI / 8;
    s.face([wire(i, 0, .86), wire(i + 1, 0, .86), wire(i + 1, .08, .907), wire(i, .08, .907)],
      'chrome', [Math.cos(a), Math.sin(a), 0]);
  }
}

function flanges(s, lod) {
  const n = [18, 12, 8][lod];
  for (const k of signs) {
    const at = (angle, r, z) => spool(k * z, r, angle);
    const end = [0, 0, k];
    rim(s, spool(k * 1.26), end, .96, 1.30, ['yellow', 'yellow', 'iron'], n);
    if (lod < 2) rim(s, spool(k * 1.03), [0, 0, -k], .96, 1.30, 'iron', n);
    if (!lod) rim(s, spool(k * 1.271), end, 1.225, 1.30, 'chrome', n);
    for (let i = 0; i < n; i++) {
      const a = i * 2 * Math.PI / n, b = (i + 1) * 2 * Math.PI / n;
      s.face([at(a, 1.30, 1.03), at(b, 1.30, 1.03), at(b, 1.30, 1.26), at(a, 1.30, 1.26)],
        i % 3 ? (k > 0 ? 'brass' : 'enamel') : 'shadow', [Math.cos(a), Math.sin(a), 0]);
      if (i % (lod === 2 ? 4 : 3) === 0) {
        s.beam(at(a, .29, 1.14), at(a + .23, 1.06, 1.14), .20, .19, 'chrome');
      }
    }
  }
}

function indexBlocks(s, lod) {
  for (const k of signs) {
    const z = 1.155 * k;
    s.beam(spool(z, 1.31, 1.34), spool(z, 1.31, 1.82), .29, .15, 'cream');
    if (!lod) s.beam(spool(z, 1.315, -1.73), spool(z, 1.315, -1.41), .26, .12, 'enamel');
  }
}

// The mouth of the hook surrounds SOCKET_Tether_Massline. Sweep a flattened
// forged section around its open throat, narrowing from crown to safety catch.
function slipHook(s) {
  const points = [[-.34, .35, .15], [-.50, .10, .15], [-.49, -.24, .155],
    [-.30, -.46, .15], [.05, -.53, .15], [.36, -.38, .13], [.47, -.09, .10], [.40, .19, .037]];
  const centre = [-11.11, 1.57, 0], along = [-.72, 0, .694], axis = [.694, 0, .72];
  const ring = points.map(([x, y, w]) => {
    const pos = add(add(centre, along, x), Y, y), radial = unit(add(along.map(v => v * x), Y, y));
    return [[1, .6], [.58, 1], [-1, .7], [-1, -.7], [.6, -1], [1, -.6]]
      .map(([u, v]) => add(add(pos, radial, u * w), axis, v * w));
  });
  const paint = ['chrome', 'yellow', 'iron', 'yellow', 'chrome', 'enamel'];
  for (let i = 1; i < ring.length; i++) {
    const p = ring[i - 1], q = ring[i], [x, y] = points[i];
    const radial = unit(add(along.map(v => v * x), Y, y));
    for (let j = 0; j < 6; j++) {
      const k = (j + 1) % 6;
      const out = j === 5 ? radial : j === 2 ? radial.map(v => -v) : j < 2 ? axis : axis.map(v => -v);
      s.face([p[j], q[j], q[k], p[k]], paint[j], out);
    }
  }
  s.cylinder([-10.72, 1.80, -.38], [-10.93, 1.80, -.09], .21, 'graphite', 8, 'chrome');
  s.beam([-10.90, 1.83, -.20], [-11.39, 1.69, .28], .11, .11, 'chrome');
}

// A pair of canted A-frames, running stays and an open sky over the drum.
// The outboard cant leaves the moving hook, the rollers and the cable clear.
function gantry(s, lod) {
  for (const k of signs) {
    const crown = [-9.26, 4.06, k * 1.82];
    s.beam([-10.99, 1.15, k * 2.68], crown, .32, .44, ['graphite', 'enamel', 'iron', 'graphite']);
    s.beam([-8.12, 1.38, k * 2.53], crown, .25, .26, 'yellow');
    s.beam([-9.63, 3.42, k * 2.04], [-8.94, 3.48, k * 2.0], .25, .29, 'iron');
    if (lod === 2) continue;
    s.cylinder([-9.24, 4.01, k * 1.57], [-9.24, 4.01, k * 2.09], .33, 'graphite', 10, 'chrome');
    s.beam(crown, [-5.30, 1.50, k * 2.99], .083, .083, 'cable');
    s.beam([-9.29, 4.03, k * 1.37], [-10.87, 1.54, k * 1.37], .12, .12, 'pipe');
    s.beam([-7.56, 2.57, k * 1.80], [-6.47, 1.33, k * 2.15], .36, .37, 'enamel');
  }
  s.beam([-9.26, 4.06, -1.95], [-9.26, 4.06, 1.95], .39, .35, 'graphite');
  s.beam([-9.26, 4.26, -.88], [-9.26, 4.26, .88], .40, .13, 'check');
  if (lod) return;
  for (const k of signs) {
    s.beam([-9.27, 4.07, k * .64], [-9.72, 4.07, k * .64], .50, .21, 'iron', ['iron', 'glass']);
    s.beam([-9.17, 4.07, k * 1.37], [-9.93, 3.54, k * 2.02], .095, .13, 'chrome');
  }
}

// Zoomie stacks. Their blue heat marks face forward, their black bores
// lean back from under the cab. The two banks are staggered like a real V.
function stack(s, x, side, height, lod) {
  const foot = [x, 1.54, side * 2.05], bend = [x - .18, height - .61, side * 2.57];
  const end = [x - .94, height, side * 2.79], d = unit(add(end, bend, -1));
  const n = lod ? 7 : 10;
  s.cylinder(foot, add(bend, Y, .13), .307, 'iron', n, null);
  s.cylinder(add(bend, d, -.12), end, .352, 'pipe', n, 'shadow');
  if (!lod) {
    s.cylinder(add(end, d, -.25), add(end, d, -.10), .385, 'iron', n, null);
    const riser = unit(add(bend, foot, -1));
    s.cylinder(add(foot, riser, .19), add(foot, riser, .36), .391, 'brass', 8, 'graphite');
  }
  rim(s, add(end, d, .01), d, .245, .365, 'chrome', n);
}

function motor(s, k, lod) {
  const z = r => r * k;
  if (lod === 2) {
    // At a distance the scoop, the three raked pipes and the transom
    // lights carry the outline. Individual bores occupy less than a pixel.
    s.beam([-11.58, 1.25, z(2.24)], [2.52, 1.48, z(2.24)], 1.88, .40, 'graphite', ['tail', 'louvre']);
    s.beam([-.84, 1.65, z(2.24)], [2.32, 1.69, z(2.24)], 1.88, .39, 'enamel');
    for (let i = 0; i < 3; i++) {
      const x = 2.26 - 1.01 * i + k * .16;
      s.beam([x, 1.48, z(2.12)], [x - .94, 3.30 - i * .24, z(2.79)], .58, .58, 'pipe', ['iron', 'shadow']);
    }
    s.beam([7.43, .10, z(2.76)], [9.59, .10, z(3.22)], .34, .34, 'chrome');
    return;
  }
  const bay = (x, h, w) => [x, .85, z(2.24), h, w];
  s.press([bay(-11.78, .47, 1.02), bay(-10.55, .85, 1.21),
    bay(-9.08, .75, 1.16), bay(-8.55, .58, 1.11)], deck, ['tail', 'iron']);
  s.press([bay(-6.72, .44, 1.13), bay(-5.89, .76, 1.21), bay(-1.36, .86, 1.28),
    bay(-.62, .54, 1.23)], deck, ['louvre', 'iron']);
  // The camera sees the port race board from above. The keel and the low
  // flanks stay in the owner's livery. The runner on the far side is checked.
  s.face([[-1.37, 1.72, z(3.05)], [-5.87, 1.62, z(3.05)], [-5.87, 1.62, z(1.43)],
    [-1.37, 1.72, z(1.43)]], k < 0 ? 'sign' : 'flames', Y);
  s.face([[-1.39, .35, z(3.53)], [-5.86, .35, z(3.46)], [-5.86, 1.29, z(3.46)],
    [-1.39, 1.39, z(3.53)]], k < 0 ? 'flames' : 'sign', [0, 0, k],
    k > 0 ? [[1, 0], [0, 0], [0, 1], [1, 1]] : undefined);
  s.press([bay(-1.12, .54, 1.15), bay(-.43, .85, 1.28), bay(2.28, 1.03, 1.23),
    bay(3.09, .64, 1.01)], casing, ['iron', 'louvre']);
  for (let i = 0; i < 3; i++) stack(s, 2.26 - 1.01 * i + k * .16, k, 3.30 - i * .24, lod);
  // The polished rams replace the original static bare-metal leaf.
  s.cylinder([7.43, .10, z(2.76)], [9.59, .10, z(3.22)], .19, 'chrome', 10, 'iron');
  s.beam([-6.05, 1.43, z(3.11)], [-.93, 1.54, z(3.24)], .10, .14, 'chrome');
  s.beam([-6.15, .03, z(3.46)], [2.04, .03, z(3.48)], .17, .18, 'graphite');
  s.beam([-9.90, 1.65, z(1.84)], [-10.88, 1.65, z(2.67)], .56, .12, 'check');
  s.beam([-8.54, 1.31, z(2.40)], [-6.13, 1.34, z(2.40)], 1.16, .16, 'louvre');
  s.beam([-.72, 1.19, z(3.41)], [2.38, 1.35, z(3.39)], .17, .43, 'check');
  s.beam([2.35, 1.48, z(2.95)], [3.08, .87, z(3.01)], .26, .33, 'iron');
  if (lod) return;
  for (const x of [-6.17, -1.14, 2.04]) {
    s.beam([x, -.62, z(3.36)], [x + .23, .31, z(3.49)], .15, .33, 'iron');
    s.beam([x + .23, .31, z(3.49)], [x + .15, 1.31, z(3.43)], .22, .29, 'yellow');
  }
  const n = [0, 0, k];
  for (const x of [-9.93, -9.29, -8.65]) {
    s.cylinder([x, .53, z(3.27)], [x, .53, z(3.47)], .226, 'brass', 8, 'glass');
    rim(s, [x, .53, z(3.49)], n, .149, .245, 'iron', 8);
  }
  // A segmented aperture ring sits just inside each torch outlet.
  rim(s, [-12.955, 0, z(2.22)], aft, .90, 1.084, ['iron', 'iron', 'chrome', 'yellow'], 16);
  s.cylinder([-12.48, 0, z(2.22)], [-12.33, 0, z(2.22)], .27, 'iron', 12, 'shadow');
}

function cab(s, k, lod) {
  const z = r => k * r;
  // Closed lifting eyes inside the beam floodlights and outside the gun's
  // turning circle. The overhung brow leaves the forward glass unblocked.
  const eye = [[8.38, .60, z(2.87)], [8.68, 1.77, z(2.62)], [9.23, 2.07, z(2.51)],
    [9.79, 1.81, z(2.50)], [10.02, 1.10, z(2.52)]];
  for (let i = 1; i < eye.length; i++) s.beam(eye[i - 1], eye[i], .23, .23, i === 2 ? 'chrome' : 'yellow');
  s.beam([4.67, 3.12, z(1.35)], [8.27, 3.01, z(1.37)], .27, .23, 'graphite');
  s.beam([4.92, 1.34, z(1.53)], [4.92, 3.14, z(1.35)], .17, .22, 'iron');
  if (lod === 2) return;
  s.beam([4.59, 2.18, z(1.58)], [8.41, 2.17, z(1.53)], .14, .18, 'cream');
  s.beam([4.48, 1.67, z(1.66)], [8.50, 1.69, z(1.62)], .61, .15, 'graphite');
  s.beam([7.11, 3.24, z(1.32)], [8.18, 3.16, z(1.33)], .31, .24, 'check');
  s.beam([7.98, 3.08, z(1.33)], [8.68, 2.05, z(1.38)], .18, .18, 'chrome');
  s.beam([8.08, 3.13, z(1.27)], [8.57, 3.15, z(.91)], .16, .15, 'iron');
  s.beam([8.54, 3.14, z(.92)], [9.24, 2.57, z(.75)], .12, .13, 'chrome');
  s.beam([9.23, 2.59, z(.75)], [9.31, 1.84, z(.72)], .12, .14, 'graphite');
  s.beam([8.31, .34, z(2.82)], [8.64, .93, z(2.82)], .49, .52, 'graphite');
  s.beam([9.63, -.83, z(3.70)], [10.79, -.83, z(3.70)], .21, .22, 'yellow');
  if (lod) return;
  for (const x of [5.95, 6.95]) s.beam([x, 2.13, z(1.62)], [x, 3.11, z(1.41)], .11, .13, 'iron');
  s.cylinder([7.74, .1, z(2.84)], [8.31, .1, z(2.96)], .29, 'graphite', 10, 'chrome');
  s.cylinder([8.53, .58, z(2.39)], [8.53, .58, z(3.13)], .28, 'iron', 8, 'chrome');
  s.press([[9.71, .08, z(3.71), .62, .11], [10.64, .08, z(3.71), .62, .11]],
    ['check', 'iron', 'enamel', 'iron', 'check', 'iron', 'iron', 'iron']);
  // Two bent scuff shoes ride the original rubber pusher. Their ends
  // sit inside its striking point and straddle the fitted turret.
  const pad = [[10.89, 1.22, z(2.29)], [12.11, 1.18, z(2.16)], [12.82, .81, z(2.01)],
    [13.02, .34, z(1.93)], [13.02, -.28, z(1.93)], [12.64, -.74, z(2.06)]];
  const runner = ['graphite', 'cream', 'yellow', 'iron', 'graphite'];
  for (let i = 1; i < pad.length; i++) s.beam(pad[i - 1], pad[i], .31, .14, runner[i - 1]);
  s.beam([4.27, 3.07, z(.91)], [3.89, 1.78, z(1.22)], .24, .17, 'chrome');
  s.beam([3.95, 1.82, z(1.19)], [2.07, 1.66, z(1.17)], .17, .21, 'strap');
}

function tug(s, lod) {
  gantry(s, lod);
  for (const k of signs) { motor(s, k, lod); cab(s, k, lod); }
  if (lod === 2) return;
  s.press([[9.17, 1.94, 0, .32, .81], [9.39, 1.94, 0, .23, .71]], deck, [null, 'louvre']);
  s.press([[4.06, 2.36, 0, .62, .78], [4.39, 2.37, 0, .81, .93]], deck, ['graphite', null]);
  s.beam([4.08, 2.56, 0], [4.01, 2.56, 0], 1.07, .49, 'chrome', ['iron', 'glass']);
  s.beam([4.05, 2.07, -.54], [4.05, 2.07, .54], .12, .12, 'yellow');
}

const fittings = { BrushedMetal: tug, MOTION_YARD_TUG_WINCH_Mechanical: drum, MOTION_YARD_TUG_WINCH_Hull: flanges,
  MOTION_YARD_TUG_WINCH_BrushedMetal: indexBlocks, MOTION_YARD_TUG_HOOK_HOOK_SECONDARY_TOWGEAR_Warning_1: slipHook };

export function buildHawserGear(frame, lod, emit) {
  for (const [name, form] of Object.entries(fittings)) {
    const mesh = frame.getObjectByName('LOD' + lod + '_' + name);
    if (!mesh?.geometry?.index || mesh.userData.spacefaceInstanceProxy) continue;
    emit(mesh, () => {
      const part = new Section(hawserUv);
      form(part, lod);
      const matrix = mesh.matrix.clone();
      for (let p = mesh.parent; p && p !== frame; p = p.parent) matrix.premultiply(p.matrix);
      const geometry = part.build({ matrix }, 0, mesh.name);
      geometry.name = 'Hawser_' + mesh.name;
      geometry.userData.spacefaceBatchKey = geometry.name;
      return geometry;
    });
  }
}
