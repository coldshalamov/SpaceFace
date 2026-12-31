import * as THREE from 'three';
import { markLineDrum } from '../lineWinch.js';
import { getGeometry } from '../visualResources.js';
import { Section } from './muleRamGeometry.js';
import { hitchFinish, hitchUv } from './hitchFinish.js';

const sides = [-1, 1];
const navy = ['navy', 'steel', 'ivory', 'steel', 'navy', 'navy', 'recess', 'navy'];
const guide = ['guide', 'steel', 'stripe', 'steel', 'guide', 'navy', 'recess', 'navy'];

// This shell is still the secondary damage leaf. Lower the floor inside the
// original service hatch so the folded two-link arm actually has somewhere to go.
function repairPod(s, lod) {
  const row = (x, h, w) => [x, 1.04, -4.35, h, w];
  s.press([row(-3.05, .40, .80), row(-2.88, .435, .95), row(-.05, .435, .95), row(.15, .39, .82)],
    ['pod', 'steel', 'recess', 'steel', 'pod', 'navy', 'navy', 'navy'], ['pod', 'comb']);
  s.press([[-1.47, 1.62, -4.35, .23, .94], [-.19, 1.62, -4.35, .23, .94],
    [.12, 1.52, -4.35, .15, .82]], navy, ['navy', 'guide']);
  for (const side of sides) {
    const z = -4.35 + .76 * side;
    s.beam([-3.02, 1.62, z], [-1.45, 1.62, z], .31, .42, 'navy');
    if (lod < 2) s.beam([-2.92, 1.81, z], [-1.53, 1.81, z], .14, .12, 'steel');
  }
  s.beam([-2.87, 1.64, -5.17], [-2.87, 1.64, -3.53], .30, .44, 'stripe');
}

// Port fender follows the existing shoulder peel animation, including the number.
function fender(s) {
  const row = (x, z, w) => [x, .705, z, .092, w];
  s.press([row(.50, -4.60, 1.08), row(.69, -4.60, 1.20), row(3.10, -4.60, 1.20),
    row(4, -3.48, .08)], ['navy', 'teal', 'ivory', 'steel', 'navy', 'navy', 'navy', 'navy']);
  s.face([[3.09, .811, -5.39], [.70, .811, -5.39], [.70, .811, -3.81], [3.09, .811, -3.81]],
    'number', [0, 1, 0]);
}

const AXLE = [-6, 2.95, 0], DRUM_RADIUS = .735;
const facets = [16, 9, 6];

// What turns: the wound cable and its two lit rims, built round the axle. A dark
// break in each rim and one cable clamp across the lay show it going round.
function drum(s, lod) {
  const n = facets[lod];
  s.cylinder([0, 0, -1.01], [0, 0, 1.01], DRUM_RADIUS, 'wire', n, null);
  const rim = Array.from({ length: n }, (_, i) => i < n * .3 ? 'recess' : 'arc');
  for (const sign of sides) s.cylinder([0, 0, sign * .96], [0, 0, sign * 1.07], .82, rim, n, 'navy');
  if (lod < 2) s.beam([0, -.745, -.95], [0, -.745, .95], .2, .1, 'orange');
}

function capstan(s, lod) {
  // Exposed brake flanges and a double roller feeding the aft fairlead. Keep
  // the dish's swept volume to starboard of the guide rail.
  const [x, y] = AXLE;
  const axle = (a, b, r, finish, cap) => s.cylinder([x, y, a], [x, y, b], r, finish, facets[lod], cap);
  s.beam([-4.67, 2.28, 0], [4.79, 2.28, 0], .203, .09, 'arc');
  s.beam([-6, 3.58, 0], [-9.58, 2.94, 0], .15, .15, 'steel');
  if (lod < 2) s.cylinder([-9.55, 2.85, -.51], [-9.55, 2.85, .51], .21, 'steel', 8, null);
  if (!lod) s.cylinder([-9.55, 3.18, -.53], [-9.55, 3.18, .53], .085, 'navy', 8);
  for (const sign of sides) {
    const z = d => sign * d;
    if (lod < 2) {
      // The original turquoise cheek and a wider unpainted yard
      // replacement. The worn face stops shy of the drum's light slot.
      const worn = sign > 0;
      const edge = worn ? 1.43 : 1.33;
      axle(z(1.07), z(edge), .80, worn ? 'ivory' : 'teal', worn ? 'ivory' : 'navy');
      axle(z(edge - .01), z(1.55), .49, worn ? 'orange' : 'steel', 'guide');
    }
    if (!lod) {
      // Low black liner seen through the fairlead. A raised lip
      // between the rollers takes the polish of the paying-out line.
      s.beam([-6.82, 2.72, z(.8)], [-9.41, 2.57, z(.37)], .24, .38, 'recess');
      s.beam([-6.84, 2.91, z(.8)], [-9.41, 2.76, z(.37)], .14, .06, 'steel');
    }
    s.beam([-6, 2.97, z(1.38)], [-8.05, .76, z(3.72)], .39, .42, ['teal', 'ivory', 'navy', 'steel']);
    s.beam([-6, 2.91, z(1.38)], [-4.62, 1.44, z(2.16)], .36, .36, 'navy');
    if (lod < 2) s.beam([-9.55, 2.55, z(.49)], [-9.55, 3.24, z(.49)], .24, .27, 'orange');
    if (lod !== 0) continue;
    axle(z(1.51), z(1.63), .26, 'navy', 'stripe');
    s.beam([-7.27, 1.61, z(2.78)], [-8.14, .82, z(4.36)], .33, .23, 'steel');
  }
}

// Roll the plates over the varying diameter of the pressure vessel. This is
// an open saddle with a visible teal gutter along the back, not a second hull.
function saddle(s, side, a, b, skin, lod) {
  const point = ([x, h, w], degrees, lift = 0) => {
    const angle = degrees * Math.PI / 180;
    return [x, .08 + (h + lift) * Math.cos(angle) ** .86, side * (w + lift) * Math.sin(angle) ** .86];
  };
  const angles = lod === 2 ? [12, 48, 82] : [12, 30, 48, 66, 82];
  for (let i = 1; i < angles.length; i++) {
    const t = angles[i - 1], u = angles[i], v = (t - 12) / 70, w = (u - 12) / 70;
    s.face([point(a, t), point(b, t), point(b, u), point(a, u)], skin,
      [0, 1, side], [[0, v], [1, v], [1, w], [0, w]]);
    for (const p of [a, b]) {
      s.face([point(p, t), point(p, u), point(p, u, -.22), point(p, t, -.22)],
        'steel', [p === a ? -1 : 1, 0, 0]);
    }
  }
  for (const t of [12, 82]) {
    s.face([point(a, t), point(b, t), point(b, t, -.22), point(a, t, -.22)],
      'navy', t === 12 ? [0, 1, -side] : [0, -1, side]);
  }
}

function shoulders(s, side, lod) {
  if (lod < 2) saddle(s, side, [-11.26, 2.54, 2.92], [-9.87, 2.55, 2.96], 'navy', lod);
  saddle(s, side, [-9.34, 2.56, 2.95], [-7.63, 2.54, 2.95], side < 0 ? 'ivory' : 'comb', lod);
  if (lod < 2) saddle(s, side, [-4.24, 2.36, 2.81], [-2.97, 2.28, 2.74], 'teal', lod);
  saddle(s, side, [-1.38, 2.15, 2.62], [.29, 2.06, 2.47], side < 0 ? 'pennant' : 'navy', lod);
  const z = d => side * d;
  // The fixed shoulder carries a second, crossed set of clamps. Keep the
  // opposite pad clear for the arm. The aft port stencil stays exposed.
  if (side > 0 && lod < 2) {
    s.press([[-3.37, .82, 4.62, .15, 1.12], [-2.82, 1, 4.62, .33, 1.13],
      [-.64, .99, 4.62, .32, 1.12], [-.26, .80, 4.62, .13, .94]], guide, ['comb', 'navy']);
    s.beam([-2.88, 1.35, 4.62], [-.63, 1.35, 4.62], 1.49, .11, 'comb');
    s.beam([1.97, .77, 4.4], [4.21, .77, 4.4], 1.80, .16, ['teal', 'intake', 'teal', 'teal']);
  }
  s.press([[-10.12, .56, z(4.17), .26, .96], [-9.43, .81, z(4.39), .48, 1.28],
    [-8.08, .80, z(4.39), .45, 1.30], [-7.52, .71, z(4.39), .18, 1.22]],
    ['navy', 'steel', 'ivory', 'teal', 'navy', 'navy', 'navy', 'navy'], ['stop', 'navy']);
  if (lod < 2) s.beam([-9.48, 1.29, z(4.46)], [-8.11, 1.28, z(4.46)], 1.53, .08, 'comb');
  s.press([[3.95, .52, z(5.39), .39, .59], [4.89, .58, z(4.60), .59, .85],
    [5.80, .47, z(3.62), .66, .55], [5.87, .84, z(3.57), .47, .48]], guide, ['navy', 'flood']);
  s.beam([4.13, .92, z(5.50)], [4.99, 1.16, z(4.57)], .63, .18, 'ivory');
  if (lod === 2) return;
  // Forged keeper jaws, forward and aft, let a folded hook travel along
  // each deck without sticking out farther than the existing radiator comb.
  s.beam([-7.86, .59, z(6.08)], [3.97, .59, z(6.08)], .24, .25, 'teal');
  if (!lod) for (const x of [-7.55, -3.44, 1.43, 4.00]) {
    s.beam([x, -.17, z(6.29)], [x, .89, z(6.29)], .43, .38, 'navy');
    s.beam([x, .89, z(6.32)], [x, .91, z(5.81)], .43, .23, 'orange');
  }
  s.press([[6.74, .71, z(1.08), .35, .49], [8.36, .84, z(1.14), .38, .42],
    [11.91, .73, z(.62), .18, .20]], navy, ['teal', 'flood']);
}

function turbine(s, lod) {
  const pos = (i, x, r) => [x, Math.cos(i * Math.PI / 12) * r, Math.sin(i * Math.PI / 12) * r];
  const ring = (i, a, b, r, t, skin) => s.face([pos(i, a, r), pos(i + 1, a, r),
    pos(i + 1, b, t), pos(i, b, t)], skin, [-1, 0, 0]);
  for (let i = 0; i < 24; i++) {
    // Fluted guard outside the moving iris. A dark lip leaves the actual
    // throttled emitter exposed around the hub, visible from directly astern.
    ring(i, -13.72, -13.67, .44, .81, i % 3 ? 'navy' : 'steel');
    ring(i, -14.13, -14.03, 2.41, 2.65, i % 4 ? 'steel' : 'orange');
    if (i % 4 === 3) continue;
    ring(i, -14.03, -12.94, 2.65, 3.04, i % 4 === 1 ? 'comb' : 'navy');
    if (i % 4 !== 1 || lod === 2) continue;
    // Six radial locks follow the bell. The light is a thin inset in the
    // aft face, never the square sawn-off end of a bar poking through the lip.
    const at = i + .5, radial = pos(at, 0, 1);
    const row = (x, r, width = .29) => sides.map(side =>
      [x, r * radial[1] - side * width * radial[2], r * radial[2] + side * width * radial[1]]);
    const lamp = i === 1 || i === 21 ? 'flood' : 'arc';
    const foot = row(-14.06, 2.57), inner = row(-14.11, 2.67);
    const outer = row(-14.11, 2.78), hood = row(-13.96, 2.9);
    const span = (a, b, skin, normal) => s.face([a[0], a[1], b[1], b[0]], skin, normal);
    span(foot, inner, 'navy', [-1, 0, 0]);
    span(inner, outer, lamp, [-1, 0, 0]);
    span(outer, hood, 'steel', [-1, 0, 0]);
    const knee = row(-12.89, 3.19, .314), end = row(-11.36, 2.91, .21);
    span(hood, knee, 'navy', radial);
    span(knee, end, 'ivory', radial);
    if (lod === 0) {
      const seat = row(-13.82, 2.64), flange = row(-12.89, 2.94, .314);
      for (let j = 0; j < 2; j++) {
        const side = pos(at + (j ? 6 : -6), 0, 1);
        s.face([seat[j], foot[j], inner[j], outer[j], hood[j]], 'iron', side,
          [[0, 0], [1, 0], [1, .3], [1, .7], [0, 1]]);
        s.face([hood[j], seat[j], flange[j], knee[j]], 'steel', side);
        s.face([knee[j], flange[j], end[j]], 'navy', side);
      }
    }
  }
}

function tug(s, lod) {
  capstan(s, lod);
  for (const side of sides) shoulders(s, side, lod);
  turbine(s, lod);
}

const sections = new WeakMap();
function replaceSkin(mesh, frame, lod, build, finish) {
  if (!mesh?.geometry || mesh.userData.spacefaceInstanceProxy || mesh.material === finish) return;
  const source = mesh.geometry;
  let geometry = sections.get(source);
  if (!geometry) {
    const section = new Section(hitchUv);
    build(section, lod);
    const matrix = mesh.matrix.clone();
    for (let o = mesh.parent; o && o !== frame; o = o.parent) matrix.premultiply(o.matrix);
    geometry = section.build({ matrix }, 0, mesh.name);
    geometry.name = 'Hitch_' + mesh.name;
    geometry.userData.spacefaceBatchKey = source.userData.spacefaceBatchKey + '|tow';
    sections.set(source, geometry);
    source.addEventListener('dispose', function retire() {
      source.removeEventListener('dispose', retire);
      sections.delete(source);
      geometry.dispose();
    });
  }
  mesh.geometry = geometry;
  mesh.material = finish;
}

// The drum hangs on the static winch, so it is shown, hidden and lit with it.
// Line pays out over the top and aft to the fairlead.
function hangDrum(winch, lod, finish) {
  const name = 'LOD' + lod + '_LineDrum';
  if (!winch?.geometry || winch.material !== finish || winch.getObjectByName(name)) return;
  const mesh = new THREE.Mesh(getGeometry('hitch:' + name, () => {
    const section = new Section(hitchUv);
    drum(section, lod);
    const geometry = section.build(null, 0, name);
    geometry.name = geometry.userData.spacefaceBatchKey = 'Hitch_' + name;
    return geometry;
  }), finish);
  mesh.name = name;
  mesh.castShadow = winch.castShadow;
  mesh.receiveShadow = winch.receiveShadow;
  winch.updateMatrix();
  // The leaf carries its own quantized offset and uniform scale.
  mesh.applyMatrix4(winch.matrix.clone().invert().multiply(new THREE.Matrix4().makeTranslation(...AXLE)));
  markLineDrum(mesh, DRUM_RADIUS, 1);
  winch.add(mesh);
}

// The cyan leaf is the Forge tug's static winch and spine. Fit its articulated
// neighbours on their own carriers so shedding a pod or cap still works.
export function fitHitchTowRig(root, hull, entity) {
  if (entity?.data?.defId !== 'ship_kestrel') return;
  for (let lod = 0; lod < 3; lod++) {
    const prefix = 'LOD' + lod + '_';
    const armor = hull.getObjectByName(prefix + 'Armor');
    const frame = armor?.parent;
    if (armor?.material?.userData?.forgeShip !== 'kestrel') continue;
    const finish = hitchFinish(armor.material);
    const winch = frame.getObjectByName(prefix + 'Lights_Cyan');
    replaceSkin(winch, frame, lod, tug, finish);
    hangDrum(winch, lod, finish);
    replaceSkin(frame.getObjectByName(prefix + 'HOOK_SECONDARY_POD_Hull_green_1'), frame, lod, repairPod, finish);
    replaceSkin(frame.getObjectByName(prefix + 'MOTION_KESTREL_ARMOR_CAP_HOOK_ARMOR_PORT_Armor_1'),
      frame, lod, fender, finish);
  }
}
