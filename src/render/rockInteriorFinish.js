// Ceres and Charon share a stock of cut stone, flanged skid plates, grease-
// black castings and safety enamel. All wear is in the static surface.
import * as THREE from 'three';
import { createKitSurfaceBatch } from './kitSurfaceBatch.js';

const STOCK = new Map(), SURFACES = new WeakMap();
const TAR = 0x191d23, GUN = 0x353e48, IRON = 0x525e66, RIM = 0x919998;
const BRASS = 0xa87539, AMBER = 0xc48d39, BONE = 0xbcb8a6, RUST = 0x844833;
const ORE = 0x91775f;

// Each paint stop is the end of a run at the near and far edge. Paint follows
// a flange into a recess, with no decal floating above it.
const STOP = [[.14, TAR], [.27, AMBER, .36], [.44, TAR, .53], [.57, AMBER, .66], [.74, TAR, .83], [1, IRON]];
const INDEX = [[.12, GUN], [.18, BONE], [.21, GUN], [.24, BONE], [.72, IRON], [.91, BRASS, .86], [1, TAR]];
const WITNESS = [[.1, TAR], [.17, AMBER], [.81, IRON], [.84, BONE], [.89, IRON], [1, TAR]];
const TOOTH = [[.08, TAR], [.2, GUN], [.26, RIM], [.48, BRASS], [.82, AMBER], [1, TAR]];
const GUIDE = [[.15, TAR], [.29, GUN], [.45, IRON], [.68, GUN], [.77, TAR], [.86, BRASS], [1, IRON]];
const CLAD = [[.19, IRON], [.22, TAR], [.76, GUN], [.79, TAR], [1, IRON]];
const RACK = [[.08, RUST], [.27, GUN], [.3, BONE], [.7, TAR], [.9, GUN], [1, RUST]];
const CAP = [[.16, GUN], [.74, IRON], [.83, RIM], [1, TAR]];
const CLAMP = [[.27, TAR], [.64, IRON], [1, GUN]];
const TREAD = [[.68, IRON], [.74, TAR], [.8, RIM], [1, GUN]];
const TRIM = {
  lintel: INDEX, beam: INDEX, topbar: INDEX, chevronslab: STOP, sill: STOP, feedbed: STOP, stop: STOP,
  rail: WITNESS, slat: WITNESS, recess: RACK, mouth: RACK,
};
const FRONT = {
  ...TRIM, post: TOOTH, leg: TOOTH, jaw: TOOTH, surveypost: TOOTH, foot: CLAMP, anchor: CLAMP,
  head: CLAMP, arc: CLAD, housing: CLAD, deck: CLAD, jbox: CLAD, legband: GUIDE, cheekband: GUIDE,
};
const TOP = { ...TRIM, strata: CAP, housing: CAP, deck: CAP, jbox: CAP, step: TREAD };
// The widest live contour is eight corners (both loops of a recessed panel).
const corners = Array.from({ length: 16 }, () => new THREE.Vector3());

// Outward basis for the six faces of a piece of rectangular stock. Work in
// physical lengths so a narrow rib never gets the wear of a full-size door.
const SIDES = [
  [2, 1, 0, 1], [1, 1, 0, 2], [2, -1, 0, 1], [1, -1, 0, 2], [0, 1, 2, 1], [0, -1, 2, 1],
];
function machineBox(body, m, role, color, stone) {
  const dims = m.scale.toArray(), aligned = m.quaternion.w === 1, flat = !m.rotation.x && !m.rotation.z;
  const pocket = !stone && !/^(sleeper|brace|slat|arc|legband|railbed|anchor|step|collar)$/.test(role);
  const wear = .5 + .5 * Math.cos(m.position.x * 23 + m.position.z * 9);
  for (const [axis, sign, u, v] of SIDES) {
    const w = dims[u], h = dims[v], small = Math.min(w, h);
    const front = axis === 2 && sign > 0, top = axis === 1 && sign > 0;
    const face = axis !== 1, end = axis === 0;
    const light = top ? 1.14 : face ? (end ? .73 : .94) : .41;
    const depth = Math.min(.014, dims[axis] * .21, small * .095);
    let corner = 0;
    const p = (a, b, inset = 0) => {
      const xyz = corners[corner++ & 15], out = sign * (.5 * dims[axis] - inset);
      const x = (a - .5) * w * sign * (end ? -1 : 1), y = (b - .5) * h;
      if (end) xyz.set(out, y, x);
      else if (face) xyz.set(x, y, out);
      else xyz.set(x, out, -y);
      if (!aligned) xyz.applyQuaternion(m.quaternion);
      return xyz.add(m.position);
    };
    const skin = (a, b, c, d, paint, low = .7, high = 1.1) =>
      body.face([a, b, c, d], paint, [low * light, low * light * .88, high * light, high * light * .96]);
    if (stone && face && small > .18) {
      // A split seam with a dark undercut and a narrow exposed lip. Offset
      // the strata at every bench and carry them around both cheeks.
      let prev = 0, prevY = .35 + wear * .13;
      const sections = w > 1 ? 5 : 2;
      for (let i = 1; i <= sections; i++) {
        const t = i / sections, y = .44 + .073 * Math.sin(8 * t + m.position.y * 27 + m.position.x * 2);
        const grit = .73 + .24 * Math.sin(2.4 * i + m.position.y * 5);
        skin(p(prev, 0), p(t, 0), p(t, y), p(prev, prevY), color, .35, grit);
        const rise = Math.min(.055, .018 / h);
        const low = p(prev, prevY + rise, prev ? depth : 0), high = p(t, y + rise, t === 1 ? 0 : depth);
        // The seam dies out at the corners. Split the twisted end faces
        // there so each half catches the light on its actual cut plane.
        if (prev === 0 || t === 1) {
          const a = p(prev, prevY), b = p(t, y);
          body.face([a, b, high], ORE, [.75, .71, 1.14]);
          body.face([a, high, low], ORE, [.75, 1.14, 1.08]);
        } else skin(p(prev, prevY), p(t, y), high, low, ORE, .71, .86 + grit * .45);
        skin(low, high, p(t, 1), p(prev, 1), color, .19, grit + .43);
        prev = t; prevY = y;
      }
      continue;
    }
    const trim = front ? FRONT[role] : top ? TOP[role] : null;
    const recess = pocket && small > .155 && (front || top && flat);
    // Make a rolled edge and a real return into the pocket, with separate
    // normals. Give broad plates a quiet centre between the service bands.
    const edge = recess ? Math.min(.032, small * .12) : 0;
    const du = edge / w, dv = edge / h, cut = recess ? depth : 0;
    if (recess) {
      const outer = [p(0, 0), p(1, 0), p(1, 1), p(0, 1)];
      const inside = [p(du, dv, cut), p(1 - du, dv, cut), p(1 - du, 1 - dv, cut), p(du, 1 - dv, cut)];
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        skin(outer[i], outer[j], inside[j], inside[i], i === 0 ? RIM : IRON, i === 0 ? .98 : .8, .25);
      }
    }
    if (!trim || (!front && h < .08 && w < .2)) {
      skin(p(du, dv, cut), p(1 - du, dv, cut), p(1 - du, 1 - dv, cut), p(du, 1 - dv, cut),
        color, face ? .35 + wear * .18 : .72, 1.15);
    } else {
      const vertical = h > w;
      const at = (a, b) => p(du + (vertical ? 1 - b : a) * (1 - 2 * du), dv + (vertical ? a : b) * (1 - 2 * dv), cut);
      let lo = at(0, 0), hi = at(0, 1);
      for (const [a, ink, b = a] of trim) {
        const next = at(a, 0), up = at(b, 1);
        skin(lo, next, up, hi, ink === IRON ? color : ink, .52 + wear * .17, 1.22);
        lo = next;
        hi = up;
      }
    }
  }
}

function turn(body, m, role, color) {
  const { attributes, index } = m.geometry;
  const p = corners[0], n = corners[1];
  if (role === 'ring' || role === 'gear') {
    // Split the painted cuff at its machined edges, retaining the original
    // curved normals. The bore is oil-black in both the gear and lamp hoop.
    const { radius, tubularSegments: around, radialSegments: across } = m.geometry.parameters;
    const bands = role === 'ring' ? [GUN, BRASS, BRASS, BRASS, RIM, IRON, IRON] : [BRASS, BRASS, IRON, IRON, IRON];
    let last;
    function section(i, ink) {
      let start;
      for (let j = 0; j <= across; j++) {
        const k = i + j * (around + 1);
        p.fromBufferAttribute(attributes.position, k);
        n.fromBufferAttribute(attributes.normal, k);
        const bore = Math.hypot(p.x, p.y) < radius * .948;
        const light = .48 + .82 * Math.max(0, n.z);
        const row = body.vertex(p.applyMatrix4(m.matrix), n.applyQuaternion(m.quaternion), bore ? TAR : ink, light);
        if (!j) start = row;
      }
      return start;
    }
    for (let i = 0; i < around; i++) {
      const ink = bands[i % bands.length];
      const a = i && ink === bands[(i - 1) % bands.length] ? last : section(i, ink);
      last = section(i + 1, ink);
      for (let j = 0; j < across; j++) body.quad(a + j, last + j, last + j + 1, a + j + 1);
    }
    return;
  }
  let first;
  for (let i = 0; i < attributes.position.count; i++) {
    p.fromBufferAttribute(attributes.position, i);
    n.fromBufferAttribute(attributes.normal, i);
    let paint = color, light = .8;
    if (role === 'hopper' && n.y > .99) {
      paint = Math.hypot(p.x, p.z) > .2 ? GUN : TAR;
      light = .48;
    } else if (role === 'pipe') {
      paint = Math.abs(n.y) > .9 ? TAR : color;
      light = .48 + .62 * Math.max(0, n.x);
    }
    const vertex = body.vertex(p.applyMatrix4(m.matrix), n.applyQuaternion(m.quaternion), paint, light);
    if (!i) first = vertex;
  }
  for (let i = 0; i < index.count; i += 3) {
    body.triangle(first + index.getX(i), first + index.getX(i + 1), first + index.getX(i + 2));
  }
}

// The emissive glass retains the original pose and size. The back iron lands
// on the carrier below, with the lens standing slightly proud of its face.
const SOCKETS = {
  bay_frame: [1.05, .39], baffle_wall: [1.03, .05], cut_face: [1.084, .15],
  rail_run: [.085, .25], lamp_row: [1.09, .046], scaffold_deck: [.98, .36],
  crusher_bay: [.058, .35], conduit_run: [.85, .158], support_rib: [1.26, .21],
};
function support(body, m, stem) {
  const [base, back] = SOCKETS[stem];
  const { x, y, z } = m.position;
  body.part(m.name + '_socket');
  body.box([x, (base + y - .003) / 2, (back + z + .007) / 2],
    [stem === 'support_rib' ? .098 : m.scale.x, y - .003 - base, z + .007 - back], GUN);
}

let ribBox;
function rib(body, x, y, z, theta, length, width, depth, color, flat = false) {
  const matrix = new THREE.Matrix4();
  if (flat) matrix.makeRotationY(-theta);
  else matrix.makeRotationZ(theta);
  matrix.scale(new THREE.Vector3(length, width, depth)).setPosition(x, y, z);
  body.copy({ geometry: ribBox ??= new THREE.BoxGeometry(), matrix }, color);
}

function fittings(body, stem, batch, mats) {
  if (stem === 'scaffold_deck') {
    body.part('ri_scaffold_deck_stanchions');
    for (const side of [-1, 1]) for (const x of [-.82, 0, .82]) {
      body.box([x, .816, side * .36], [.036, .67, .04], IRON);
    }
    body.part('ri_scaffold_deck_gusset');
    body.box([0, .087, .32], [.245, .14, .087], GUN);
    body.box([0, .086, .366], [.086, .086, .02], RIM);
  } else if (stem === 'shaft_collar') {
    // Eight cast dogs tie the guide hoop into the square floor anchors.
    body.part('ri_shaft_collar_dogs');
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4 + .39;
      rib(body, .918 * Math.cos(a), .115, .918 * Math.sin(a), a, .198, .092, .09, IRON, true);
    }
  } else if (stem === 'bay_frame') {
    const lamps = batch('amber', mats.glowAmber, false);
    lamps.part('ri_bay_frame_jamb_lights');
    body.part('ri_bay_frame_jamb');
    for (const side of [-1, 1]) {
      body.box([side * .49, .5, -.237], [.067, .88, .053], GUN);
      lamps.box([side * .487, .53, -.207], [.012, .72, .009], 0xffffff);
    }
  } else if (stem === 'baffle_wall') {
    // Take the louvre ends into a pair of vertical runners behind the posts.
    body.part('ri_baffle_wall_guides');
    for (const side of [-1, 1]) body.box([side * .91, .53, 0], [.081, .92, .118], GUN);
  } else if (stem === 'cut_face' || stem === 'support_rib') {
    const bench = stem === 'cut_face';
    body.part('ri_' + stem + '_gauge_beam');
    body.box([0, bench ? 1.12 : 1.29, bench ? .18 : .20],
      [bench ? 2.08 : 1.51, .078, .068], GUN);
    if (bench) {
      body.part('ri_cut_face_pin_clips');
      for (const side of [-1, 1]) body.box([side * .952, .62, .27], [.18, .056, .085], BRASS);
    }
  } else if (stem === 'conduit_run' || stem === 'crusher_bay') {
    const gear = stem === 'crusher_bay', x = gear ? .62 : .55, y = gear ? .78 : .86;
    const z = gear ? .38 : .2, r = gear ? .30 : .16;
    body.part('ri_' + stem + '_spider');
    body.box([x, y, z], [r * .42, r * .42, gear ? .11 : .064], IRON);
    for (let i = 0; i < 4; i++) {
      const angle = i * Math.PI / 2 + .35;
      rib(body, x + Math.cos(angle) * r * .5, y + Math.sin(angle) * r * .5, z, angle, r, .12 * r, .042, BRASS);
    }
  }
}

export function mountRockInteriorFinish(root, stem, radius) {
  const stock = STOCK.get(stem);
  if (!stock) return false;
  for (const { geometry, material } of stock) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = geometry.name;
    mesh.scale.setScalar(radius / geometry.userData.units);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
  }
  return true;
}

export function finishRockInterior(root, stem, radius, mats) {
  const groups = new Map();
  function batch(name, material, painted = true, units = 7500) {
    if (!groups.has(name)) {
      let surface = SURFACES.get(material);
      if (!surface) {
        surface = material.clone();
        surface.userData.spacefaceSharedAsset = true;
        if (painted) { surface.color.setHex(0xffffff); surface.vertexColors = true; }
        SURFACES.set(material, surface);
      }
      groups.set(name, { material: surface, body: createKitSurfaceBatch({ painted, units }) });
    }
    return groups.get(name).body;
  }
  // The pipe ends are authored in the cylinder's native Float32 units.
  const steel = batch('iron', mats.enamel, true, stem === 'conduit_run' ? 1 : 7500);
  for (const m of root.children) {
    m.updateMatrix();
    const glow = m.material === mats.glowCyan || m.material === mats.glowAmber;
    const stone = m.material === mats.rock || m.material === mats.rockDark;
    const body = glow ? batch(m.material === mats.glowAmber ? 'amber' : 'cyan', m.material, false)
      : stone ? batch('ore', mats.rock) : steel;
    body.part(m.name);
    const role = m.name.slice(stem.length + 4).split('_')[0];
    if (glow) {
      body.copy(m);
      if (SOCKETS[stem] && m.name.includes('_ticks_')) support(steel, m, stem);
    } else if (m.geometry.type === 'BoxGeometry') machineBox(body, m, role, m.material.color, stone);
    else turn(body, m, role, m.material.color);
  }
  fittings(steel, stem, batch, mats);
  root.clear();
  STOCK.set(stem, Array.from(groups, ([name, { material, body }]) => {
    const geometry = body.finish();
    geometry.name = `${root.name}_${name}`;
    return { geometry, material };
  }));
  mountRockInteriorFinish(root, stem, radius);
}
