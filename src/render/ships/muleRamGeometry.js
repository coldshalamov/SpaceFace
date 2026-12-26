import * as THREE from 'three';
import { ramUv } from './mulePlateFinish.js';

// Coordinates below are in the Mule's unscaled Forge frame. X points out of
// the bow, Y up and Z to starboard. Keep the animated carriers in that frame.
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
const add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const sub = (a, b) => add(a, b, -1);
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = p => { const d = Math.hypot(...p) || 1; return [p[0] / d, p[1] / d, p[2] / d]; };
const corners = [[0, 0], [1, 0], [1, 1], [0, 1]];
const flat = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
const clipped = [[-.64, -1], [.64, -1], [1, -.68], [1, .68], [.64, 1], [-.64, 1], [-1, .68], [-1, -.68]];

// A single indexed draw per moving section. Large radiused edges get their
// own chamfer and normals. Narrow welds and wear strips share the plate atlas.
export class Section {
  constructor(uvForFace = ramUv) {
    this.uvForFace = uvForFace;
    this.p = []; this.n = []; this.t = []; this.uv = []; this.idx = [];
  }

  face(points, finish, outward, coords = corners) {
    const base = this.p.length / 3;
    const a = sub(points[1], points[0]), b = sub(points.at(-1), points[0]);
    const normal = unit(cross(a, b));
    const reverse = dot(normal, outward) < 0;
    const sign = reverse ? -1 : 1;
    const t = unit(a);
    for (let i = 0; i < points.length; i++) {
      this.p.push(...points[i]);
      this.n.push(sign * normal[0], sign * normal[1], sign * normal[2]);
      this.t.push(...t, sign);
      this.uvForFace(this.uv, finish, coords[i][0], coords[i][1]);
      if (i >= 2) {
        if (reverse) this.idx.push(base, base + i, base + i - 1);
        else this.idx.push(base, base + i - 1, base + i);
      }
    }
  }

  // Sweep an octagonal press section, a simple bar or a round ram between
  // stations. The side skins run the full length instead of tiling per bevel.
  sweep(rows, vertical, across, profile, skins, caps) {
    const rings = rows.map(row => profile.map(([y, z]) => add(add(row, vertical, y * row[3]), across, z * row[4])));
    for (let j = 1; j < rings.length; j++) {
      const p = rings[j - 1], q = rings[j];
      const center = mid(rows[j - 1], rows[j]);
      for (let i = 0; i < p.length; i++) {
        const k = (i + 1) % p.length;
        const outward = sub(mid(mid(p[i], q[i]), mid(p[k], q[k])), center);
        this.face([p[i], q[i], q[k], p[k]], Array.isArray(skins) ? skins[i] : skins, outward);
      }
    }
    const uv = profile.map(([y, z]) => [z * .5 + .5, y * .5 + .5]);
    if (caps[0]) this.face(rings[0], caps[0], sub(rows[0], rows[1]), uv);
    if (caps[1]) this.face(rings.at(-1), caps[1], sub(rows.at(-1), rows.at(-2)), uv);
  }

  press(rows, skins, ends = ['iron', 'iron']) {
    this.sweep(rows, Y, Z, clipped, skins, ends);
  }

  beam(a, b, width, height, finish, caps = ['iron', 'iron']) {
    const d = unit(sub(b, a)), across = unit(cross(d, Math.abs(d[1]) > .94 ? X : Y));
    const up = cross(across, d);
    this.sweep([[...a, height / 2, width / 2], [...b, height / 2, width / 2]],
      up, across, flat, finish, caps);
  }

  cylinder(a, b, radius, finish, segments, cap = 'iron') {
    const d = unit(sub(b, a)), across = unit(cross(d, Math.abs(d[1]) > .94 ? X : Y));
    const circle = Array.from({ length: segments }, (_, i) => {
      const angle = i * Math.PI * 2 / segments;
      return [Math.cos(angle), Math.sin(angle)];
    });
    this.sweep([[...a, radius, radius], [...b, radius, radius]], cross(across, d), across,
      circle, finish, [cap, cap]);
  }

  build(mesh, pivot, name) {
    const geometry = new THREE.BufferGeometry();
    const count = this.p.length / 3;
    const position = new THREE.Float32BufferAttribute(this.p, 3);
    if (mesh) {
      // Meshopt's offset and uniform scale vary per LOD. Keep every carrier's
      // local transform, so the existing blade rig and package still own it.
      const m = mesh.matrix.clone().invert().multiply(new THREE.Matrix4().makeTranslation(-pivot, 0, 0));
      position.applyMatrix4(m);
    }
    const pack = values => Int8Array.from(values, v => Math.round(v * 127));
    geometry.setAttribute('position', position);
    geometry.setAttribute('color', new THREE.Uint8BufferAttribute(new Uint8Array(count * 3).fill(255), 3, true));
    geometry.setAttribute('normal', new THREE.Int8BufferAttribute(pack(this.n), 3, true));
    geometry.setAttribute('tangent', new THREE.Int8BufferAttribute(pack(this.t), 4, true));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.setIndex(this.idx);
    geometry.name = 'Mule_' + name;
    geometry.userData.spacefaceSharedAsset = true;
    geometry.userData.spacefaceBatchKey = geometry.name;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

const lip = z => 8.35 - .316 * Math.abs(z);
function crown(z) {
  const d = Math.abs(z);
  return 1.49 + 1.34 * Math.max(0, Math.min(1, (d - 1.49) / 2.18)) - Math.max(0, d - 4.53) * .68;
}
const floor = -1.07;
const bends = [[0, 0], [.13, .41], [.32, .83], [.54, 1.16], [.78, 1.38], [.93, 1.40], [1, 1.31]];
function scoop(z, t, depth) {
  // Wrap the centre return around the breakaway bumper. It sits on the
  // back of this panel, above the teeth and under the gun's bore.
  const nose = .44 * Math.max(0, 1 - Math.abs(z) / 2.51) * Math.min(1, t / .54);
  for (let i = 1; i < bends.length; i++) {
    const [a, x] = bends[i - 1], [b, y] = bends[i];
    if (t <= b) return [lip(z) + nose - x - (y - x) * (t - a) / (b - a) - depth, floor + (crown(z) - floor) * t, z];
  }
}

function mouldboard(s, lod) {
  const half = [0, 1.49, 2.51, 3.67, 4.53, 5.19];
  const stations = [...half.slice(1).reverse().map(z => -z), ...half];
  const rows = lod === 2 ? [0, .32, .78, 1] : bends.map(b => b[0]);
  const at = (z, t) => [(5.19 - z) / 10.38, t];
  for (let j = 1; j < stations.length; j++) {
    const l = stations[j - 1], r = stations[j];
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1], b = rows[i];
      s.face([scoop(r, a, 0), scoop(l, a, 0), scoop(l, b, 0), scoop(r, b, 0)], 'blade', X,
        [at(r, a), at(l, a), at(l, b), at(r, b)]);
      s.face([scoop(l, a, .23), scoop(r, a, .23), scoop(r, b, .23), scoop(l, b, .23)],
        Math.abs(l + r) > 7 ? 'ochre' : 'iron', [-1, 0, 0]);
      for (const side of [-1, 1]) {
        if (side < 0 ? j !== 1 : j !== stations.length - 1) continue;
        const z = side * 5.19;
        s.face([scoop(z, a, 0), scoop(z, a, .23), scoop(z, b, .23), scoop(z, b, 0)], 'steel', [0, 0, side]);
      }
    }
    // Set the final end of each rolled rail inboard. Its mitred outer corner
    // stays behind the width lamp and inside the production contact envelope.
    const top = Math.abs(l + r) > 6 ? 'hazard' : 'ochre';
    const left = Math.max(-5.12, l), right = Math.min(5.12, r);
    s.beam(scoop(left, 1, .12), scoop(right, 1, .12), .43, .20, ['steel', top, 'steel', 'iron']);
    s.beam(scoop(left, 0, .02), scoop(right, 0, .02), .47, .36, 'steel');
  }
}

function cutters(s, lod) {
  // Staggered worn chisels. The three main teeth hit the original contact
  // line. Four shorter inserts fill the gaps within the same convex outline.
  for (const [z, x, width] of [[-4.37, 7.38, .89], [-2.9, 8.19, 1.45], [-1.44, 8.65, .86],
    [0, 9.187, 1.43], [1.44, 8.62, .91], [2.9, 8.18, 1.56], [4.37, 7.35, .86]]) {
    const root = lip(z), major = width > 1, guard = z > 2 && major ? 'oxide' : major ? 'ochre' : 'iron';
    const shank = [
      [root - .66, -.74, z, major ? .66 : .49, width * .42],
      [root - .13, -.91, z, major ? .50 : .37, width * .48],
      [x - .21, -.97, z, .31, width * .28],
      [x, -.83, z, .087, width * .155],
    ];
    if (lod === 2) s.sweep(shank, Y, Z, flat, [guard, guard, guard, 'iron'], ['iron', 'steel']);
    else s.press(shank, [guard, 'steel', guard, 'steel', guard, 'iron', 'iron', 'iron'], ['iron', 'steel']);
    if (lod < 2 && major) {
      s.beam([root - .70, -.13, z], [root - .18, -.40, z], width * .60, .14, 'tread');
      if (lod === 0) for (const side of [-1, 1]) {
        const p = [root - .42, -.26, z + side * width * .22];
        s.cylinder(p, add(p, Y, .14), .083, 'iron', 6, 'steel');
      }
    }
  }
  for (const side of [-1, 1]) {
    // Guarded headlamp cassettes sit below the red/green width markers.
    const z = side * 4.20;
    s.press([[5.23, 2.19, z, .47, .65], [5.86, 2.25, z, .49, .72], [6.13, 2.19, z, .37, .65]],
      ['ochre', 'steel', 'hazard', 'steel', 'ochre', 'iron', 'iron', 'iron'], ['tail', 'recess']);
    s.press([[6.125, 2.20, z, .25, .55], [6.16, 2.20, z, .24, .54]], 'steel', [null, 'flood']);
    if (lod === 0) {
      for (const edge of [-1, 1]) {
        const zz = z + edge * .29;
        s.beam([6.18, 1.86, zz], [6.18, 2.54, zz], .058, .074, 'iron');
      }
    }
  }
}

function rigging(s, lod) {
  const sides = lod === 0 ? 12 : lod === 1 ? 8 : 6;
  for (const side of [-1, 1]) {
    // Same hinge centres as MOTION_MULE_TOWERS. Keep the barrel buried in
    // the moving trunnion during the hard stop at -0.60 m of stroke.
    const pin = [2.24, 2.62, side * 2.2], shoe = [5.85, 1.35, side * 2.75];
    const at = t => add(pin, sub(shoe, pin), t);
    s.cylinder(pin, at(.58), .39, 'ochre', sides);
    s.cylinder(at(.51), at(.63), .45, 'iron', sides, 'steel');
    s.cylinder(at(.62), shoe, .216, 'steel', sides);
    s.beam(at(.93), [6.17, 1.15, side * 2.85], .69, .62, 'iron');
    s.beam([4, -.35, side * 1.75], [6.89, -.25, side * 2.05], .39, .42, 'steel');
    s.cylinder([3.90, .1, side * 3], [5.77, .48, side * 4.3], .16, 'steel', sides);
    s.beam([7.02, .14, 0], [5.25, .52, side * 5.08], .50, .57, 'iron');
    s.beam([5.17, .48, side * 4.42], [5.38, 2.45, side * 4.26], .41, .37, 'ochre');
    if (lod === 2) continue;
    // Standing gusset on the back of each raised cheek. This is the face
    // of the plow the pilot can actually see while driving.
    s.beam(scoop(side * 1.72, .89, .32), scoop(side * 3.67, .91, .35), .26, .55,
      ['hazard', 'steel', 'hazard', 'iron']);
    for (const z of [1.34, 3.05, 4.93]) {
      const from = scoop(z * side, .09, .26);
      const knee = scoop(z * side, .50, .51);
      const to = scoop(z * side, .95, .28);
      s.beam(from, knee, .23, .38, 'iron');
      s.beam(knee, to, .23, .40, 'steel');
    }
    // Two outside stays leave a clear passage for the gun over the centre.
    s.beam([3.84, .38, side * 3.03], [5.45, 1.98, side * 4.25], .28, .37, 'bone');
    s.beam([5.45, 1.98, side * 4.25], [5.10, .51, side * 4.8], .24, .22, 'iron');
    if (lod === 0) {
      s.cylinder(at(.16), at(.21), .421, 'steel', sides);
      s.cylinder(at(.41), at(.47), .421, 'steel', sides);
      s.cylinder([5.56, .53, side * 4.55], [5.56, .53, side * 4.94], .33, 'steel', 8, 'iron');
    }
  }
}

function gallery(s, lod) {
  // Port side is still a crew coach. To starboard someone has cut away the
  // cabin for a recovery bed, leaving a welded cage over the old lettered lid.
  const amberRoof = ['ochre', 'steel', 'bone', 'iron', 'olive', 'iron', 'iron', 'iron'];
  s.press([[-4.95, 1.47, -2.25, .50, .89], [-4.57, 1.59, -2.25, .74, 1.02],
    [.78, 1.59, -2.25, .74, 1.02], [1.39, 1.42, -2.25, .42, .82]], amberRoof, ['grille', 'iron']);
  s.press([[-4.97, 1.42, 2.25, .41, .90], [-4.41, 1.61, 2.25, .68, 1.02],
    [-3.18, 1.43, 2.25, .47, .94]], ['iron', 'steel', 'oxide', 'steel', 'rescue', 'iron', 'iron', 'iron'],
    ['grille', 'hazard']);
  s.beam([-3.68, 1.87, 3.23], [1.24, 1.53, 3.23], .23, .26, 'ochre');
  for (const [x, height] of [[-2.89, 1.82], [-.65, 1.65], [1.19, 1.54]]) {
    s.beam([x, .54, 3.33], [x, height, 3.23], .22, .24, 'iron');
  }
  // Two angled rear visors shelter the worker lamps over the outboard bells.
  // Leave the exhaust bore, twin trail sockets and central tow line open.
  for (const side of [-1, 1]) {
    const z = side * 2.23;
    s.press([[-6.78, 1.72, z, .24, .78], [-6.22, 1.81, z, .36, 1.04], [-4.77, 1.78, z, .21, .94]],
      ['olive', 'steel', side < 0 ? 'hazard' : 'bone', 'steel', 'olive', 'iron', 'iron', 'iron'],
      ['tail', 'recess']);
    s.beam([-6.48, 1.30, z + side * .98], [-4.59, -.04, z + side * 1.10], .23, .29, 'ochre');
    s.beam([-4.67, -.64, side * 3.46], [3.10, -.64, side * 3.46], .19, .23, 'steel');
    if (lod === 2) continue;
    // Replaceable kick plates sit *inside* the existing side dogs. The
    // narrow exposed gutters show the pilot's paint between replacements.
    const bays = [[-4.67, -3.28, 'grille'], [-2.96, -.88, side < 0 ? 'oxide' : 'olive'],
      [-.54, 1.43, side < 0 ? 'bone' : 'tread'], [1.78, 3.21, 'hazard']];
    for (const [start, finish, skin] of bays) {
      const a = (x, y, h) => [x, y, side * 3.446, h, .055];
      s.press([a(start, -.13, .33), a(start + .18, -.01, .55),
        a(finish - .24, -.01, .55), a(finish, -.14, .32)],
        [skin, 'iron', 'steel', 'iron', skin, 'steel', 'iron', 'steel']);
    }
    s.beam([-4.61, .68, side * 3.48], [1.86, .68, side * 3.48], .12, .13, 'ochre');
    if (lod === 0) {
      s.beam([-2.68, -.19, side * 3.517], [-1.30, -.19, side * 3.517], .047, .24, 'hazard');
      s.beam([-.26, .02, side * 3.517], [.86, .02, side * 3.517], .047, .41, 'grille');
    }
    // Cheek braces tie the push arms back to the sill. The window bars
    // follow the slope of the original recessed windshield under the gun.
    s.beam([1.51, -.61, side * 3.47], [3.29, .65, side * 3.46], .21, .32, 'ochre');
    s.beam([3.20, .55, side * 3.45], [5.14, .05, side * 3.62], .26, .33, 'iron');
    s.beam([3.95, 1.78, side * 1.09], [4.90, .95, side * 1.09], .19, .20, 'steel');
    s.beam([2.56, 1.71, side * 1.13], [4.16, 1.79, side * 1.13], .21, .17, 'ochre');
    s.beam([3.93, 1.91, side * 1.12], [4.30, 1.91, side * 1.12], .39, .20, 'iron', ['iron', 'flood']);
    s.beam([-6.18, 2.17, z], [-5.20, 2.09, z], 1.15, .10, 'grille');
    s.beam([-4.82, 1.71, side * 1.35], [-5.33, 1.89, side * .82], .27, .28, 'steel');
    s.beam([-5.39, 1.88, side * .90], [-5.05, 1.04, side * .92], .26, .30, 'iron');
    if (lod === 0) for (const x of [-4.17, -1.16, 1.32]) {
      s.beam([x, -.66, side * 3.51], [x + .27, .64, side * 3.51], .13, .17, 'iron');
    }
  }
  if (lod === 2) return;
  // Recessed viewports, a brow and two escape hatches share the same tint
  // and trims as the armoured gallery. Its repair patch is a darker donor lid.
  for (let i = 0; i < 5; i++) {
    const x = -4.43 + i * 1.017;
    s.beam([x, 1.65, -3.284], [x + .91, 1.65, -3.284], .068, .67, 'glass');
    if (lod === 0) s.beam([x + .41, 1.30, -3.344], [x + .54, 1.99, -3.344], .075, .075, 'steel');
  }
  s.beam([-4.60, 2.04, -3.29], [.89, 2.04, -3.29], .33, .15, 'iron');
  s.beam([-4.60, 1.22, -3.33], [.90, 1.22, -3.33], .17, .17, 'ochre');
  s.beam([-4.24, 2.355, -2.26], [-2.88, 2.355, -2.26], 1.09, .13, 'grille');
  s.beam([-2.48, 2.37, -2.20], [-1.30, 2.37, -2.20], 1.22, .14, 'rescue');
  s.beam([-.93, 2.36, -2.26], [.56, 2.36, -2.26], 1.15, .14, 'olive');
  s.beam([-3.19, .51, 3.38], [-.68, 1.60, 3.23], .14, .23, 'steel');
  s.beam([-.68, 1.60, 3.23], [1.21, .51, 3.38], .14, .23, 'steel');
  // Heavy roller and cable drum on the tow bridge, visible in chase.
  s.cylinder([-5.21, 1.60, -.83], [-5.21, 1.60, .83], .39, 'tread', 10);
  if (lod === 0) {
    for (const z of [-.74, .74]) {
      s.cylinder([-5.21, 1.60, z - .085], [-5.21, 1.60, z + .085], .49, 'ochre', 10, 'iron');
    }
    s.beam([-5.31, 1.98, -.65], [-5.31, 1.98, .65], .15, .09, 'amber');
    for (const x of [-4.57, -2.65, -1.10, .79]) {
      s.beam([x, 2.36, -3.04], [x, 2.36, -1.42], .11, .09, 'steel');
    }
  }
}

// Each flank has a swivelling reverse thruster. Build a hinged, armoured
// socket around its actual axis and leave the hot cone and iris unobstructed.
// The socket is local to the gimbal so no world fit or per-frame pose is needed.
export function buildMuleRetro(socket, side) {
  const part = new Section(), axis = unit(socket.position.toArray());
  const r = socket.position.length() / 3.1, lateral = cross(axis, Y);
  const row = (t, height, width) => [...axis.map(a => a * t * r), height * r, width * r];
  part.sweep([row(-1.70, .71, 1.04), row(-1.14, 1.10, 1.45),
    row(.19, 1.31, 1.67), row(.71, 1.16, 1.48), row(.96, .90, .98)],
    Y, lateral, clipped, ['ochre', 'steel', 'tread', 'steel', 'ochre', 'iron', 'iron', 'iron'],
    ['grille', 'iron']);
  const circle = Array.from({ length: 12 }, (_, i) => [Math.cos(i * Math.PI / 6), Math.sin(i * Math.PI / 6)]);
  const collar = (t, w, u, h, finish) => part.sweep([row(t, w, w), row(u, h, h)],
    Y, lateral, circle, finish, [null, null]);
  collar(.90, .80, 1.30, .73, 'steel');
  collar(1.30, .73, 1.49, .82, 'iron');
  collar(1.49, .82, 2.34, 1.00, 'strap');
  collar(2.34, 1.00, 2.45, 1.13, 'steel');
  collar(2.45, 1.13, 2.91, 1.13, 'ochre');
  collar(2.91, 1.13, 2.92, .953, 'steel');
  return part.build(null, 0, 'Retro_' + side);
}

// The stock nozzles have a solid luminous plug at the back of a deep black
// cone. Seat each emitter in its own perforated steel register, behind the
// exhaust socket. The drive material and its live throttle still own the light.
function nozzleRings(cage, drive, lod) {
  for (const side of [-1, 0, 1]) {
    const x = side ? -6.17 : -8.20, y = side ? .42 : -.12, z = side * 2.25;
    const scale = side ? .58 : 1, sectors = (side ? 16 : 24) - lod * 4;
    const point = (i, back, radius) => {
      const a = i * Math.PI * 2 / sectors, r = radius * scale;
      return [x + back * scale, y + r * Math.cos(a), z + r * Math.sin(a)];
    };
    for (let i = 0; i < sectors; i++) {
      const annulus = (out, near, r0, far, r1, skin) => out.face([
        point(i, near, r0), point(i + 1, near, r0), point(i + 1, far, r1), point(i, far, r1),
      ], skin, [-1, 0, 0]);
      annulus(drive, .119, .60, .119, .85, 'steel');
      if (lod === 2) continue;
      annulus(cage, .073, .86, .04, 1.065, i % 4 === 0 ? 'ochre' : i % 2 ? 'steel' : 'iron');
      annulus(cage, .133, .54, .071, .615, 'steel');
      if (lod === 1) continue;
      annulus(cage, .118, .85, .073, .86, 'iron');
      annulus(cage, .32, .21, .133, .54, i % 3 ? 'iron' : 'recess');
      if (i % 2 === 0) {
        cage.face([point(i, .048, .83), point(i + .2, .048, .83),
          point(i + .2, .109, .68), point(i, .109, .68)], 'iron', [-1, 0, 0]);
      }
    }
    if (lod === 0) cage.cylinder(point(0, .36, 0), point(0, .27, 0), .234 * scale, 'steel', 8, 'recess');
  }
}

export function buildMuleRam(lanes, engine) {
  const count = lanes[0].geometry.index.count / 3;
  const lod = count < 700 ? 2 : count < 1800 ? 1 : 0;
  const skins = [];
  for (const build of [mouldboard, cutters, rigging]) {
    const section = new Section();
    build(section, lod);
    skins.push(section.build(lanes[skins.length], 7, build.name + '_' + lod));
  }
  const coach = new Section();
  gallery(coach, lod);
  const drive = new Section();
  if (engine) nozzleRings(coach, drive, lod);
  skins.push(coach.build(null, 0, 'coach_' + lod));
  if (engine) {
    const carrier = { matrix: engine.parent.matrix.clone().multiply(engine.matrix) };
    const geometry = drive.build(carrier, 0, 'emitters_' + lod);
    geometry.deleteAttribute('color');
    skins.push(geometry);
  }
  return skins;
}
