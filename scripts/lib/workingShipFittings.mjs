// Shipyard fittings in flight-space metres (+X bow, +Y up). Attach to an
// existing rigid surface at packaging time. No extra material slots, scene
// nodes or runtime traversal. Each rig keeps its detachable hardware.
import { Matrix3, Matrix4, Vector3 } from 'three';
import { rover } from './worksRover.mjs';
import { worksCastings } from './worksCastings.mjs';
import { driveCases } from './driveCases.mjs';
import { modularKeels } from './modularKeels.mjs';
import { flightSurfaces } from './flightSurfaces.mjs';
import { salvageYard } from './salvageYard.mjs';
import { claimWheels } from './claimWheels.mjs';
import { heavyCradles } from './heavyCradles.mjs';
import { spanCargo } from './spanCargo.mjs';
import { furnaceDeck } from './furnaceDeck.mjs';
import { seedBanks } from './ilexSeedBanks.mjs';
import { laneHardware } from './laneHardware.mjs';
import { quayFittings } from './quayFittings.mjs';
import { yardPods } from './yardPodFittings.mjs';
import { deckFittings } from './deckFittings.mjs';
import { mountedOrdnance } from './mountedOrdnance.mjs';
import { arenaHardware } from './arenaHardware.mjs';
import { bridgeFittings } from './bridgeFittings.mjs';
import { shipEquipment } from './shipEquipment.mjs';
import { recorderCases } from './recorderCases.mjs';
import { Metal } from '../engine/esk-metal.mjs';
import { appendVertices, expandPositionRange } from './shipTierSurfaces.mjs';

const sides = [-1, 1];
const iron = [.09, .12, .16], enamel = [.49, .65, .68], copper = [1, .52, .23], black = .055;

function layerSampler(p, names) {
  const old = p.getAttribute('TEXCOORD_0');
  const layers = names.map(name => [name, p.getAttribute(name)]);
  const points = Array.from({ length: old.getCount() }, (_, i) => old.getElement(i, []));
  const cache = new Map();
  return ([u, v]) => {
    const key = Math.floor(u * 256) + ':' + Math.floor(v * 256);
    if (!cache.has(key)) {
      let best = Infinity, nearest = 0;
      for (let i = 0; i < points.length; i++) {
        const [x, y] = points[i];
        const distance = (u - x) ** 2 + (v - y) ** 2;
        if (distance < best) { nearest = i; best = distance; }
      }
      cache.set(key, Object.fromEntries(layers.map(([name, attr]) => [name, attr.getElement(nearest, [])])));
    }
    return cache.get(key);
  };
}

function attach(node, { metal, replace, mapped, slot }) {
  if (!metal.positions.length) return;
  const p = node.getMesh().listPrimitives()[slot];
  const layerNames = p.listSemantics().filter(key => /^COLOR_[1-9]/.test(key));
  // Some Works atlases retain the artist's secondary paint layers. Pick
  // their values on the same atlas patch, before replacing the shell.
  const paintAt = layerNames.length ? layerSampler(p, layerNames) : null;
  const local = new Matrix4().fromArray(node.getWorldMatrix()).invert();
  const normals = new Matrix3().getNormalMatrix(local);
  // A replacement is a complete shell. Clear only this primitive's local
  // streams; another mechanism may still use the same source accessors.
  if (replace) {
    for (const key of p.listSemantics()) {
      const attr = p.getAttribute(key);
      p.setAttribute(key, attr.clone().setArray(attr.getArray().slice(0, 0)));
    }
  }
  const start = p.getAttribute('POSITION').getCount();
  const rows = [], indices = replace ? [] : Array.from(p.getIndices().getArray());
  const pos = new Vector3(), normal = new Vector3(), tangent = new Vector3();
  const colorSize = p.getAttribute('COLOR_0')?.getElementSize();
  const secondUv = p.getAttribute('TEXCOORD_1');
  const span = replace ? metal.uvs.reduce((r, v) => Math.max(r, Math.abs(v)), .01) : 1;
  const scale = Math.min(.63, .47 / span);
  for (let i = 0; i < metal.positions.length; i += 3) {
    pos.fromArray(metal.positions, i).applyMatrix4(local);
    normal.fromArray(metal.normals, i).applyMatrix3(normals).normalize();
    const u = i / 3 * 2;
    const [x, y, z] = metal.normals.slice(i, i + 3);
    // Metal.face projects onto the dominant plane. Gram-Schmidt the
    // projected U axis and preserve the sign of the V axis in the tangent.
    const xFace = Math.abs(x) > Math.abs(y) && Math.abs(x) >= Math.abs(z);
    const yFace = Math.abs(y) >= Math.max(Math.abs(z), Math.abs(x));
    tangent.set(xFace ? 0 : 1, 0, xFace ? 1 : 0).transformDirection(local);
    tangent.addScaledVector(normal, -tangent.dot(normal)).normalize();
    const sign = Math.sign(yFace ? -y : xFace ? -x : z);
    // New cases use the full panel grain. Narrow fittings need only a
    // continuous strip, to keep the grain from breaking up small edges.
    const uv = mapped ? [metal.uvs[u], metal.uvs[u + 1]] : replace ? [.5 + metal.uvs[u] * scale, .5 + metal.uvs[u + 1] * scale]
      : [.25 + metal.uvs[u] * .003, .93 + metal.uvs[u + 1] * .003];
    const row = {
      POSITION: pos.toArray(), NORMAL: normal.toArray(), TANGENT: [...tangent, sign], TEXCOORD_0: uv,
    };
    if (secondUv) row.TEXCOORD_1 = uv;
    if (paintAt) Object.assign(row, paintAt(uv));
    if (colorSize) {
      row.COLOR_0 = metal.colors.slice(i, i + 3).map(byte => byte / 255);
      if (colorSize === 4) row.COLOR_0.push(1);
    }
    rows.push(row);
  }
  const index = p.getIndices();
  if (start + rows.length > 65535 && index.getComponentType() !== 5125) {
    p.setIndices(index.clone().setArray(new Uint32Array(indices)));
  }
  // Fittings can leave a primitive's old decode range while staying inside
  // the ship. Do the final quantization once, with the rest of the package.
  expandPositionRange(p);
  for (const i of metal.indices) indices.push(start + i);
  appendVertices(p, rows, indices);
}

// On a tender the paired bowls are the silhouette. A split retaining ring
// shadows the copper, and the dark gores point back into a recessed boss.
// Keep the bowl open and flat across the sightline to the central iris.
function mothlight(get, level) {
  const metal = get('BrushedMetal'), frame = get('MechanicalDark');
  for (const d of sides) {
    const z = d * 7;
    const at = (r, a, lift = 0) => [-2 + r * Math.cos(a), 1.451 + .03055 * r * r + lift, z + r * Math.sin(a)];
    // Each farther copy spends fewer sides on the same bowl. The rim rides over it, so it never dips in.
    const count = [36, 18, 12][level], bevel = level ? 0 : .19;
    for (let i = 0; i < count; i++) {
      const a = i * 2 * Math.PI / count, b = (i + 1) * 2 * Math.PI / count;
      const notch = i % (count / 6) === 0;
      const r = notch ? 3.46 : 3.93;
      frame.face([at(r, a, .032), at(3.93, b, .032), at(4.27, b, .043), at(4.27, a, .043)],
        notch ? iron : .16);
      if (notch) {
        // The two ranks of seams turn opposite ways on the paired bowls.
        // Sink the tip into the copper and open the joint at its root.
        const line = (rad, delta) => at(rad, a + d * (.31 * rad - .92) + delta, .039);
        frame.face([line(1.23, -.23), line(1.23, .18), ...(level < 2 ? [line(2.24, .055), line(2.24, -.088)] : [line(3.83, .018), line(3.83, -.022)])], .21);
        if (level < 2) frame.face([line(2.24, -.088), line(2.24, .055), line(3.83, .018), line(3.83, -.022)], .37);
      }
    }
    if (level === 2) {
      frame.radial(1, [-2, 0, z], [[1.31, 1.34, iron], [1.65, 1.09, .12]], 6);
      metal.face([5, 4, 3, 2, 1, 0].map(i => [-2 + .66 * Math.cos(i * Math.PI / 3), 1.73, z + .66 * Math.sin(i * Math.PI / 3)]), enamel);
    } else {
      const boss = level ? 8 : 18;
      frame.radial(1, [-2, 0, z], [[1.31, 1.34, iron], [1.57, 1.28, black], [1.65, 1.09, .12]], boss);
      metal.radial(1, [-2, 0, z], [[1.52, .73, copper], [1.73, .54, enamel]], boss);
    }
    // A pair of long hinge leaves, one under each shade. They make the
    // rear edge asymmetric relative to the lamp chutes, even in silhouette.
    frame.section(0, [0, 1.06, d * 6.64], [
      [-9.91, .38, 1.29, bevel, black], [-9.13, .46, 1.29, bevel, .26],
      ...(level < 2 ? [[-7.69, .46, .98, bevel, iron]] : []), [-6.21, .24, .69, bevel],
    ]);
    if (level < 2) {
      for (const x of [-9.29, -8.86, -8.43]) {
        if (!level) metal.box([x, 1.526, d * 6.64], [.19, .094, 1.49], copper);
        else metal.face([[x - .1, 1.56, d * 6.64 - .745], [x - .1, 1.56, d * 6.64 + .745],
          [x + .1, 1.56, d * 6.64 + .745], [x + .1, 1.56, d * 6.64 - .745]], copper);
      }
      frame.beam([-8.49, 1.11, d * 2.14], [-4.12, 1.24, d * 4.67], .24, iron, 4);
    }
    if (level) continue;
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3 + .069;
      metal.beam(at(3.74, a), at(4.51, a, .03), .099, enamel, 4);
    }
    frame.box([-1.33, 1.08, d * 1.72], [7.43, .18, .47], black);
    metal.box([-2.81, 1.19, d * 1.72], [3.42, .06, .14], copper);
  }
}

// A furnace on a tug frame. Boxed insulation follows the shoulder rather
// than crossing the six moving shutters. The pipes end on this side of
// each detachable cask, inside the hull's own service clearance.
function kilnback(get, level) {
  const steel = get('Mechanical'), red = get(level === 1 ? 'Livery' : 'Accent');
  for (const d of sides) {
    const z = 4.95 * d;
    const bed = level === 1 ? get('MechanicalDark') : steel;
    // Cut corners are for the near hull. Farther off, the same blocks are square.
    const cut = level ? 0 : 1, pipe = level ? 4 : 6;
    bed.section(0, [0, 2.81, z], [
      [-8.43, .26, .73, .13 * cut, iron], [-7.21, .62, .97, .26 * cut, black],
      [2.96, .62, .97, .26 * cut, .29], [4.1, .39, .69, .19 * cut, .61],
    ]);
    const n = 5;
    const span = 10 / n;
    for (let i = 0; i < n; i++) {
      const x = -7.13 + (i + .5) * span;
      const dim = i === n - 2;
      const pad = level === 1 ? get(dim ? 'Warning' : 'Armor') : steel;
      if (level === 2) {
        // The first three pads share a colour and read as one block this far off.
        if (i === 1 || i === 2) continue;
        pad.box([i ? x : x + span, 3.41, z], [(i ? 1 : 3) * span - .23, .37, 1.49], dim ? copper : .59);
        continue;
      }
      pad.section(1, [x, 0, z], [
        [3.19, .83, span / 2 - .07, .12 * cut, iron], [3.52, .83, span / 2 - .07, .12 * cut, dim ? copper : .86],
        [3.65, .69, span / 2 - .19, .12 * cut, dim ? copper : .57],
      ]);
      if (!level) {
        steel.box([x, 3.66, z], [.49, .069, .94], iron)
          .box([x, 3.69, z], [.22, .063, .57], .68);
      }
    }
    red.box([3.07, 3.34, z], [.53, .36, 1.61]);
    if (level < 2) {
      steel.beam([-11.48, 2.23, z], [-9.1, 2.52, d * 5.82], .29, copper, pipe)
        .beam([-9.22, 2.49, d * 5.79], [-6.49, 2.77, d * 5.76], .3, copper, pipe)
        .beam([3.19, 2.68, d * 5.67], [6.66, 2.43, d * 6.27], .29, iron, pipe);
      for (const x of [-9.91, -8.44]) {
        steel.box([x, 2.43, d * 5.58], [.35, .87, 1.33], iron);
      }
    }
    // Lock the furnace mouth into a recessed cast shoulder.
    steel.beam([8.45, 2.39, d * 4.96], [11.58, 1.96, d * 3.66], .45, iron, 4);
    if (level) continue;
    for (const x of [9.18, 9.73, 10.28]) {
      steel.beam([x, 2.62, d * 3.77], [x + .34, 1.43, d * 5.69], .19, .85, 4);
    }
    steel.box([-12.09, 1.19, d * 4.64], [1.18, 1.52, 1.79], iron)
      .box([-12.32, 1.69, d * 4.64], [.29, .58, 1.86], copper);
  }
}

// A courier with a single articulated sail. Folded vanes over the port
// spar follow its rake. Keep the hinge and the mail clamps clear.
function redKite(get, level) {
  const dark = get('MechanicalDark'), white = get('Armor');
  function vane(points, part) {
    const face = points.map(([x, z]) => [x, .947, -z]);
    const [[x0, z0], [x1, z1], [x2, z2]] = points;
    if ((x1 - x0) * (z2 - z0) < (x2 - x0) * (z1 - z0)) face.reverse();
    const bottom = face.map(([x, , z]) => [x, .85, z]);
    part.face(face, 1);
    for (let i = 0; i < face.length; i++) {
      const j = (i + 1) % face.length;
      part.face([face[i], bottom[i], bottom[j], face[j]], .5);
    }
  }
  // Split pinion, swept towards the hinge. Leave the outer half red.
  vane([[-5.7, 3.47], [2.97, 2.68], [5.96, 3.09], [1.35, 3.39]], dark);
  vane([[-4.88, 4.29], [1.34, 3.54], [5.39, 3.28], [-.21, 4.44]], white);
  vane([[-4.02, 5.17], [-.32, 4.57], [2.55, 4.05], [-1.69, 5.26]], dark);
  vane([[.12, 9.25], [1.1, 6.16], [5.61, 3.84]], dark);
  vane([[.24, 8.42], [.75, 6.12], [1.29, 5.94]], white);
  if (level < 2) {
    dark.beam([-4.68, .86, -3.12], [-3.81, 1.03, -5.59], .12, 1, 4);
    white.beam([-5.11, .89, -3.21], [-4.22, .99, -5.33], .075, 1, 4);
    dark.box([-4.17, .37, 2.77], [1.18, .47, 2.81]);
    white.box([-4.24, .6, 2.77], [.51, .13, 2.74]);
  }
  if (level) return;
  for (const x of [-7.77, -7.31, -6.85]) {
    dark.box([x, .58, 0], [.22, .49, 1.72]);
  }
  for (const d of sides) {
    dark.beam([3.29, .82, d * .83], [6.74, .69, d * .56], .14, 1, 4);
  }
}

// The clamp tug takes its load through the jaws. A pair of dark rams
// disappear under the iron cheeks, well outside the travelling shoes.
function mara(get, level) {
  const hull = get('Hull'), frame = get('MechanicalDark');
  for (const d of sides) {
    const z = 7.1 * d;
    hull.section(0, [0, 1.33, z], [
      [2.6, .13, .21, .07, iron], [3.5, .47, .48, .15, copper],
      [5.5, .47, .48, .15, iron], [5.8, .34, .33, .12, iron],
      [9.7, .34, .33, .12, copper], [10, .43, .46, .12, copper],
      [11.2, .22, .36, .1],
    ]);
    if (!level) {
      hull.beam([5.77, 1.67, z], [9.9, 1.67, z], .114, .82, 6);
      for (const x of [3.45, 9.68]) {
        frame.box([x, .12, d * 7.84], [.5, 1.82, .28]);
        frame.beam([x, 1.53, z], [x, .91, d * 7.84], .2, 1, 4);
      }
    }
    // Shallow troughed shoulders wrap the round back. Keep the white
    // towline slash and the roof lamps clear.
    hull.section(0, [0, 1.54, 3.23 * d], [
      [-10.9, .21, .35, .09, iron], [-8.84, .99, 1, .27, enamel],
      [-3.13, .99, .94, .25, iron], [1.91, .55, .83, .22],
    ]);
    frame.box([-6.22, 2.54, d * 3.27], [4.68, .07, 1.18]);
    if (level < 2) {
      for (let i = 0; i < 5; i++) {
        hull.box([-8 + i * .88, 2.59, d * 3.27], [.42, .08, 1.06], i ? .59 : copper);
      }
      hull.beam([-3.3, 2.3, 3.87 * d], [3.7, 1.56, d * 5.39], .19, copper, 6);
    }
  }
  frame.section(1, [-7, 2.58, 0], [[-.16, 1.3, 1.46, .26], [.042, 1.18, 1.39, .24]]);
  hull.box([-6.83, 2.615, 0], [1.9, .03, 1.67], .73);
  if (!level) for (const z of sides) frame.box([-6.64, 2.63, z * .39], [1.1, .012, .14]);
}

// Odo watches the payout from a blister on the off side of the guide.
// A pair of rubbing strakes protect the long sides of the winch boat.
function odo(get, level) {
  const hull = get('Hull'), frame = get('MechanicalDark');
  hull.section(0, [0, 2, .92], [
    [.76, .16, .44, .1, iron], [1.79, .89, .9, .22, enamel],
    [3.84, .87, .9, .22, iron], [4.02, .86, .86, .21, .17],
    [4.91, .38, .75, .2, iron], [5.16, .18, .6, .11],
  ]);
  if (level < 2) {
    frame.box([2.94, 2.876, .92], [1.2, .092, .9]);
    hull.box([3.06, 2.922, .92], [.75, .045, .59], .92);
    hull.beam([3.91, 2.78, .88], [5.13, 2.12, .88], .064, enamel);
  }
  for (const d of sides) {
    hull.section(0, [0, .45, d * 2.26], [
      [-10.72, .3, .25, .1, iron], [-8.92, .72, .7, .21, iron],
      [-4.5, .72, .7, .21, copper], [-4.1, .72, .7, .21, iron],
      [5, .61, .46, .18, iron], [7.42, .24, .1, .08],
    ]);
    if (level < 2) {
      hull.beam([-8.17, 1, d * 2.76], [4.96, .83, d * 2.65], .109, .59);
      for (const x of [-3, 2]) {
        hull.beam([x, 1.83, d * 1.69], [x - .48, .78, d * 2.71], .185, x < 0 ? copper : enamel, 6);
      }
    }
  }
}

// Kit carries two bottles on a protected service spine. Folded davits
// reach towards the side steps, leaving clear access to both empty beds.
function kit(get, level) {
  const hull = get('Hull'), frame = get('MechanicalDark');
  for (const d of sides) {
    const z = .85 * d;
    hull.radial(0, [0, 1.55, z], [
      [-6.74, .31, iron], [-6.28, .66, .9], [-3.12, .66, copper],
      [-2.81, .66, .9], [-2.5, .4, iron], [-2.32, .22],
    ], level ? 8 : 12);
    if (level < 2) {
      for (const x of [-5.79, -3.81]) {
        frame.radial(0, [x, 1.55, z], [[-.1, .704], [.1, .704]], 10);
      }
    }
    const heel = [-1.12, 1.12, 7.48 * d], knuckle = [.82, 1.59, 5.92 * d];
    const toe = [4.49, 1.08, 4.85 * d];
    frame.beam(heel, knuckle, .465, 1, 6);
    hull.beam(knuckle, toe, .41, .9, 6);
    hull.radial(1, heel, [[-.35, .66, iron], [.28, .66, copper], [.47, .46]], 8);
    if (level < 2) {
      hull.radial(1, knuckle, [[-.77, .54, iron], [.37, .54, copper], [.53, .34]], 8);
      hull.beam([-.87, 1.03, d * 6.83], [3.44, 1.14, d * 4.53], .16, copper);
      frame.beam([-7.74, .25, d * 8.63], [-.37, .25, d * 8.63], .34, 1, 6);
    }
  }
}

// Down the barrel of a magnetic brake. Narrow only the two amber end
// faces of the spool. The tiny independent aft warning lamp, the centre
// of the field socket and the luminous outer race stay where they were.
function anchor(get, level, nodeAt) {
  const lens = nodeAt('Beacon_Amber');
  const [p] = lens.getMesh().listPrimitives();
  const world = new Matrix4().fromArray(lens.getWorldMatrix()), local = world.clone().invert();
  const v = new Vector3();
  expandPositionRange(p);
  const pos = p.getAttribute('POSITION');
  for (let i = 0; i < pos.getCount(); i++) {
    v.fromArray(pos.getElement(i, [])).applyMatrix4(world);
    if (v.x < -2) continue;
    v.x = (v.x + .4) * .63 - .4;
    v.z *= .63;
    pos.setElement(i, v.applyMatrix4(local).toArray());
  }
  const bowl = get('MechanicalDark'), plate = get('Armor'), coil = get('Mechanical');
  const n = [36, 18, 12][level];
  const at = (i, r, y) => [-.4 + r * Math.cos(i * 2 * Math.PI / n), y, r * Math.sin(i * 2 * Math.PI / n)];
  for (let i = 0; i < n; i++) {
    const b = i + 1;
    bowl.face([at(i, .7, 1.592), at(b, .7, 1.592), at(b, 1.36, 1.611), at(i, 1.36, 1.611)]);
    bowl.face([at(i, .7, .31), at(i, 1.36, .28), at(b, 1.36, .28), at(b, .7, .31)]);
    if (i % (n / 6)) continue;
    const end = i + n / 9;
    plate.face([at(i, .96, 1.629), at(end, .96, 1.629), at(end, 1.28, 1.631), at(i, 1.28, 1.631)]);
    if (level === 2) continue;
    // The shoes ride on the outside of the light ring.
    const a = i * 2 * Math.PI / n;
    coil.beam(at(i, 1.28, 1.4), at(i, 1.97, 1.03), .18, 1, 4);
    plate.beam(at(i, 2.57, 1.05), at(i, 3, .87), .2, 1, 4);
    if (!level) {
      const x = -.4 + 2.81 * Math.cos(a), z = 2.81 * Math.sin(a);
      bowl.radial(1, [x, 0, z], [[.9, .112], [1.16, .112]], 6);
    }
  }
  for (const d of sides) {
    bowl.beam([-7.54, .79, .6 * d], [-3.32, 1.07, .91 * d], .21, 1, 5);
    if (level < 2) coil.beam([-6.6, .94, .69 * d], [-3.07, 1.19, 1.05 * d], .123);
  }
}

// Recessed feed channels and three paired horns track the actual mine
// beds. Keep the centre clear to read the empty rack and rear gate.
function jackal(get, level) {
  const bed = get('MechanicalDark'), rail = get('Mechanical'), shell = get('Armor');
  for (const d of sides) {
    const z = d * 3.18;
    bed.section(0, [0, .81, z], [
      [-6.2, .15, .33, .064], [-4.51, .25, .72, .128],
      [3.72, .22, .67, .11], [5.37, .12, .19, .07],
    ]);
    shell.beam([-5.39, 1.016, z], [4.81, .98, z], .158, 1, 4);
    for (const x of [-3.7, -1, 1.7]) {
      if (level === 2) {
        shell.beam([x + .53, .84, d * 2.28], [x, 1.107, d * 3.08], .17, 1, 4);
        continue;
      }
      rail.beam([x + .33, .44, d * 1.39], [x + .98, .69, d * 2.49], .25, 1, 4);
      shell.beam([x + .53, .81, d * 2.31], [x + .04, 1.139, d * 2.95], .159, 1, 4);
      if (!level) {
        rail.beam([x + .04, 1.11, d * 3.36], [x - .33, .55, d * 4.18], .176, 1, 4);
        shell.radial(1, [x, .8, d * .88], [[-.08, .32], [.07, .32]], 8);
      }
    }
    if (!level) {
      // Rear erosion plates. The mouths stop before the gate.
      bed.section(0, [0, .56, d * 2.81], [
        [-7.34, .23, .38, .13], [-6.42, .56, .66, .22], [-5.41, .37, .46, .13],
      ]);
      for (const x of [-6.64, -6.27, -5.9]) {
        rail.box([x, 1.06, d * 2.81], [.13, .18, .71]);
      }
    }
  }
}

// The escort's two projector eyes sit in white swept brows, like a
// narrow visor. The sliding shield panels remain independent below.
function warden(get, level) {
  const glass = get('MechanicalDark'), shell = get('Armor'), blue = get('Hull');
  for (const d of sides) {
    const edge = (m, pts, base) => {
      if (d < 0) pts.reverse();
      m.face(pts);
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        m.face([b, a, [a[0], base, a[2]], [b[0], base, b[2]]]);
      }
    };
    const p = (x, z, h) => [x, h, z * d];
    edge(glass, [p(-4.51, .43, 1.265), p(-2.66, 1.26, 1.265), p(2.04, 1.25, 1.265),
      p(4.67, .24, 1.265)], .85);
    edge(shell, [p(-3.92, .51, 1.302), p(-2.64, 1.095, 1.302),
      p(.31, 1.096, 1.302), p(2.37, .54, 1.302)], 1.255);
    glass.beam([-5.97, .76, d * 1.04], [-2.33, 1.05, d * 1.77], .285, 1, 5);
    if (level === 2) continue;
    shell.beam([-5.18, .91, d * 1.11], [-2.56, 1.17, d * 1.67], .165, 1, 4);
    glass.beam([-.96, .85, d * 1.88], [3.14, .78, d * 1.39], .214, 1, 5);
    if (!level) {
      for (let i = 0; i < 3; i++) {
        const x = -2.21 + .43 * i;
        blue.beam([x, 1.304, .64 * d], [x + .21, 1.304, 1.09 * d], .044, 1, 4);
      }
      blue.beam([-6.45, .84, .95 * d], [-5.39, 1, 1.16 * d], .174, 1, 4);
    }
  }
}

// A low armoured yoke ties the Picket's ammunition rack to the two
// feeds. Leave a slot between the pipes and the painted bands on both
// the raised lids and the engine block.
function picket(get, level) {
  const dark = get('MechanicalDark'), violet = get('Hull'), steel = get('Mechanical');
  const paint = get('Warning');
  dark.section(0, [0, .681, 0], [
    [-4.54, .109, .43, .068], [-4.39, .277, .633, .097],
    [-3.82, .276, .631, .096], [-3.65, .137, .512, .089],
  ]);
  for (const d of sides) {
    violet.beam([-4.96, .438, d * .73], [-1.07, .818, d * 1.682], .198, 1, 5);
    dark.beam([-.99, 1.11, d * 1.79], [3.14, 1.11, d * 1.79], .13, 1, 4);
    // The tapered dark inlay rides the tilted cover like a cut in a
    // store shutter, following the actual transverse lid angle.
    const top = (x, z) => [x, 2.12 + (z - 1.45) * .466, d * z];
    const strip = [top(-.66, 1.27), top(-.33, 1.671), top(2.61, 1.328), top(2.59, 1.266)];
    if (d < 0) strip.reverse();
    dark.face(strip);
    for (let i = 0; i < strip.length; i++) {
      const a = strip[i], b = strip[(i + 1) % strip.length];
      dark.face([b, a, [a[0], a[1] - .04, a[2]], [b[0], b[1] - .04, b[2]]]);
    }
    if (level === 2) continue;
    steel.beam([-3.42, .573, d * .81], [-2.8, .269, d * .532], .119, 1, 5);
    for (const x of [-.26, 1.69]) {
      steel.beam([x, .56, d * 1.668], [x + .52, 1.086, d * 1.801], .128, 1, 4);
    }
    if (!level) {
      paint.beam([1.83, 1.082, d * 1.84], [2.35, 1.082, d * 1.84], .106, 1, 4);
      dark.box([-4.08, .226, d * .869], [1.02, .44, .081]);
    }
  }
  if (level < 2) for (const x of [-4.38, -4.11, -3.84]) {
    steel.box([x, .952, 0], [.117, .091, 1.05]);
  }
}

// The Manifold is an armoured mobile power plant. Saddle the three
// chimneys into the side manifolds. The collar colour and the full inner
// vent stay readable for the timing cue at the top of each stack.
function manifold(get, level, nodeAt) {
  // Pull in the vertical walls just behind the frost plates so the
  // buttresses can take the load without widening the collision outline.
  for (const key of ['Hull', 'Mechanical']) {
    const node = nodeAt(key), [p] = node.getMesh().listPrimitives();
    const world = new Matrix4().fromArray(node.getWorldMatrix()), local = world.clone().invert();
    expandPositionRange(p);
    const pos = p.getAttribute('POSITION'), v = new Vector3();
    for (let i = 0; i < pos.getCount(); i++) {
      v.fromArray(pos.getElement(i, [])).applyMatrix4(world);
      // The original pressure block surrounded both exhausts. Shorten
      // just that casting, retaining the pump above and the nozzles
      // below it. The shared seam spans two separate material draws.
      if (v.x < -27 && (key === 'Hull' || v.x < -32 || Math.abs(v.z) > 10.8)) v.x += 5.38;
      if (Math.abs(v.z) > 11.5) v.z = Math.sign(v.z) * (11.5 + (Math.abs(v.z) - 11.5) * .54);
      pos.setElement(i, v.applyMatrix4(local).toArray());
    }
  }
  const frame = get('MechanicalDark'), plate = get('Armor'), grey = get('Mechanical');
  const ochre = level === 2 ? grey : get('Warning');
  // Central heel and armoured outriggers retain the full stern reach.
  frame.section(0, [0, -2.09, 0], [
    [-33.6, 1.18, 1.15, .45], [-31.61, 2.92, 2.31, .8],
    [-27.6, 3.64, 2.31, .74], [-25.2, 2.13, 2.57, .6],
  ]);
  for (const sign of sides) {
    plate.section(0, [0, -1.79, sign * 9.16], [
      [-32.91, .92, .62, .25], [-29.68, 2.73, 1.05, .67],
      [-25.08, 3.15, 1.5, .62], [-22.64, 2.17, .94, .42],
    ]);
    if (level < 2) {
      ochre.beam([-31.52, -.37, sign * 9.16], [-25.48, 1.22, sign * 9.16], .36);
    }
    for (const x of [-18, 0, 18]) {
      frame.box([x + sign * 1.86, 6.203, 0], [.47, .575, 8.52]);
    }
  }
  // Protected return lines loop down through the gaps between stacks.
  for (const x of [-9, 9]) {
    frame.section(2, [x, 2.35, 0], [
      [-11.82, .97, .66, .31], [-6.16, 1.43, 1.52, .33],
      [6.16, 1.43, 1.52, .33], [11.82, .97, .66, .31],
    ]);
  }
  for (const d of sides) {
    for (const x of [-18, 0, 18]) {
      const edge = d * (level === 2 ? 12.405 : 12.21);
      frame.section(0, [x, -2.34, edge], [
        [-6.99, .86, .23, .14], [-5.27, 2.35, .49, .33],
        [5.27, 2.35, .49, .33], [6.99, .86, .23, .14],
      ]);
      for (const dx of [-4.15, 4.15]) {
        plate.beam([x + dx * .61, -4.5, d * 12.03], [x + dx, 1.29, d * 11.94], .86, 1, 4);
      }
      if (level < 2) {
        grey.box([x, -2.17, d * 12.7], [5.62, 2.7, .16]);
        for (let j = -1; j <= 1; j++) {
          plate.box([x, -2.17 + j * .82, d * 12.775], [4.66, .29, .25]);
        }
      }
      const foot = [x, 1.779, d * 10.12], head = [x, 6.98, d * 6.04];
      // flared, angled cheek with a narrow ochre pipe between the folds
      frame.beam(foot, head, 1.61, 1, 5);
      for (const dx of [-1.35, 1.35]) {
        plate.beam([x + dx, 1.66, d * 10.91], [x + dx * .66, 6.77, d * 6.34], .82, 1, 4);
      }
      if (level === 2) continue;
      ochre.beam([x, 2.22, d * 11.19], [x, 7.48, d * 7.34], .415, 1, 6);
      plate.beam([x, 7.23, d * 7.49], [x, 7.78, d * 5.931], .485, 1, 6);
      if (level === 0) {
        for (const h of [.29, .68]) {
          const y = 2.26 + h * 5.13, z = d * (11.1 - h * 3.93);
          grey.beam([x - 1.42, y, z], [x + 1.42, y, z], .34, 1, 6);
        }
      }
    }
    if (level === 2) {
      // The last decimation took the ledge under the nav lenses.
      frame.box([29.6, 1.58, d * 8], [.66, 1.05, .72]);
    }
    plate.section(0, [0, 2.06, d * 4.46], [
      [23.45, .45, 1.37, .24], [25.86, 2.59, 2.1, .81],
      [28.25, 2.4, 2.11, .68], [32.72, .4, 1.24, .31],
    ]);
    frame.beam([27.24, 4.59, d * 4.46], [31.15, 3.21, d * 4.46], .655, 1, 4);
    if (level < 2) {
      frame.section(0, [0, 2.76, d * 4.35], [
        [-31.52, .71, 1.48, .41], [-29.33, 1.33, 2.42, .69],
        [-25.51, 1.29, 2.48, .64], [-24.14, .46, 1.73, .33],
      ]);
      for (let j = 0; j < 4; j++) {
        plate.box([-29.47 + 1.04 * j, 4.057, d * 4.35], [.48, .416, 3.18]);
      }
    }
  }
}

const fittings = new Map([
  ['SF_SWARM_PICKET', picket],
  ['SF_WHOLESHIP_MANIFOLD_WARDEN', manifold],
  ...recorderCases,
  ...shipEquipment,
  ...bridgeFittings,
  ...arenaHardware,
  ...mountedOrdnance,
  ...deckFittings,
  ...salvageYard,
  ...claimWheels,
  ...heavyCradles,
  ...spanCargo,
  ...seedBanks,
  ['SF_SHIP_IRON_MAW', furnaceDeck],
  ...laneHardware,
  ...quayFittings,
  ...yardPods,
  ...flightSurfaces,
  ...modularKeels,
  ...driveCases,
  ...worksCastings,
  ['place_works_rover', rover],
  ['SF_SWARM_ANCHOR', anchor],
  ['SF_SWARM_JACKAL', jackal],
  ['SF_SWARM_WARDEN', warden],
  ['SF_SHIP_TOWLINE_MARA', mara],
  ['SF_SHIP_TOWLINE_ODO', odo],
  ['SF_SHIP_TOWLINE_KIT', kit],
  ['SF_SHIP_MOTHLIGHT_TENDER', mothlight],
  ['SF_SHIP_KILNBACK', kilnback],
  ['SF_SHIP_RED_KITE', redKite],
]);

export function fitWorkingShips(document, assetId) {
  const build = fittings.get(assetId);
  const machine = assetId === 'place_works_derrick' || assetId === 'place_works_rover'
    || worksCastings.some(([id]) => id === assetId);
  if (!build && !machine) return;
  const root = document.getRoot();
  const asset = root.getDefaultScene()?.getExtras().spacefaceAsset ?? root.getAsset().extras;
  if (asset?.assetId !== assetId) return;
  // Paint and oxide retain a diffuse response inside a dark cut. The
  // packed metal channel used to suppress it on almost the whole casting.
  // Keep the mapped variation and leave the lamp and signal masks alone.
  if (machine) {
    for (const material of root.listMaterials()) {
      if (!material.getMetallicRoughnessTexture() || /lamp|lens/i.test(material.getName())) continue;
      material.setMetallicFactor(Math.min(material.getMetallicFactor(), .68));
      if (material.getOcclusionTexture()) material.setOcclusionStrength(.76);
    }
  }
  if (!build) return;
  const nodes = new Map(root.listNodes().map(node => [node.getName(), node]));
  // Specialist hulls carry the three distance models in a single file.
  const tierSurface = assetId === 'SF_PLACE_PROTEUS_FUNNEL' ? 'deadmetal'
    : spanCargo.some(([id]) => id === assetId) ? 'MOTION_HULL_CORE_Hull'
    : heavyCradles.some(([id]) => id === assetId) ? 'Hull' : 'Armor';
  const levels = nodes.has('LOD0_' + tierSurface) && nodes.has('LOD2_' + tierSurface) ? [0, 1, 2] : [Number(asset.lod?.[3] || 0)];
  for (const level of levels) {
    // Older standalone Forge exports call their sole level LOD0.
    const tier = nodes.has('LOD0_Hull') && levels.length === 1 ? 0 : level;
    const prefix = asset.lod ? 'LOD' + tier + '_' : '';
    const nodeAt = name => nodes.get(prefix + name);
    const pieces = new Map();
    // Some older guns carry a ceramic receiver and a steel collar in
    // separate primitives under the same node. Keep both material slots.
    build((name, replace = false, mapped = false, slot = 0) => {
      const key = name + ':' + slot;
      if (!pieces.has(key)) pieces.set(key, { name, slot, metal: new Metal() });
      const piece = pieces.get(key);
      piece.replace ||= replace;
      piece.mapped ||= mapped;
      return piece.metal;
    }, level, nodeAt);
    for (const piece of pieces.values()) attach(nodeAt(piece.name), piece);
  }
}
