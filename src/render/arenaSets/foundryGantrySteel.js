// The five portals of Forge's maintenance gantry, in its authored metres.
// Only the projection into the hall's static steel batch uses this casting.
import * as THREE from 'three';
import { createKitSurfaceBatch } from '../kitSurfaceBatch.js';

const SEAL = 0x191f26, IRON = 0x434e57, RAIL = 0x646e74, EDGE = 0xa69f8a;
const PRIMER = 0x76402c, BRASS = 0xb77930, BONE = 0xe1ce9b;
const PORTALS = [-8.4, -4.2, 0, 4.2, 8.4];
const SIDES = [[-1, 0, 0], [0, 0, 1], [1, 0, 0], [0, 0, -1]];

function rim(x, y, z, w, d) {
  return [[x - w, y, z - d], [x - w, y, z + d], [x + w, y, z + d], [x + w, y, z - d]];
}

function join(g, a, b, paint, low, high) {
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    g.face([a[i], a[j], b[j], b[i]], paint, [low, low, high, high]);
  }
}

function upright(g, side, z) {
  const x = side * 1.7;
  // The wide bolster rolls up to the original amber isolator. A cast
  // socket on the other side takes the column, then opens into the crown.
  join(g, rim(x, 0, z, .596, .692), rim(x, .805, z, .498, .544), RAIL, .16, 1.17);
  const seat = rim(x, .995, z, .445, .491);
  const ankle = rim(x, 1.85, z, .25, .35);
  const head = rim(x, 8.05, z, .25, .35);
  // A pressed channel in the outward face. The return edges are real
  // geometry, so a headlamp finds them even against the dark bay wall.
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const n = SIDES[i];
    const slope = n[0] ? [.975 * n[0], .222, 0] : [0, .163, .987 * n[2]];
    const recessed = n[0] === side;
    // Each flat rolls out of its socket at the ankle. Keep that crease
    // indexed and split only the vertical edges between adjacent flats.
    const a = g.vertex(ankle[i], n, recessed ? RAIL : IRON, .87);
    const b = g.vertex(ankle[j], n, recessed ? RAIL : IRON, 1.1);
    g.quad(g.vertex(seat[i], slope, PRIMER, 1.47), g.vertex(seat[j], slope, PRIMER, .98), b, a);
    const c = g.vertex(head[j], n, recessed ? RAIL : IRON, .62);
    const d = g.vertex(head[i], n, recessed ? RAIL : IRON, .26);
    if (!recessed) {
      g.quad(a, b, c, d);
      continue;
    }
    // Ramp out of the channel before the ankle instead of leaving a slit.
    const edge = (y, t, v) => g.vertex([x + side * .169, y, z + t * side * .206],
      [side * .968, 0, -t * side * .25], IRON, v);
    const e = edge(2.04, 1, .23), f = edge(2.04, -1, .6);
    const h = edge(8.05, -1, .35), k = edge(8.05, 1, .18);
    g.quad(a, e, k, d);
    g.quad(e, f, h, k);
    g.quad(f, b, c, h);
    g.quad(a, b, f, e);
  }
}

function crown(g, z) {
  // The lower edge flares into a haunch at both piers. Keep the middle
  // open for the travelling hoist and its cable.
  const depth = .36;
  g.face(rim(0, 8.52, z, .91, depth).reverse(), EDGE, .62);
  g.face(rim(0, 9.35, z, 1.33, depth), IRON);
  for (const side of [-1, 1]) {
    const x = 2 * side, front = z + depth * side, back = z - depth * side;
    g.face([[-x, 8.52, front], [x, 8.52, front], [x, 9.35, front], [-x, 9.35, front]], IRON, [1.3, .97, .26, .44]);
    for (const f of [-1, 1]) {
      const a = .91 * f, b = 1.43 * f, c = 2 * f;
      const gusset = [[a, 8.52, front], [b, 7.93, front], [b, 8.52, front]];
      const collar = [[b, 7.93, front], [c, 7.93, front], [c, 8.52, front], [b, 8.52, front]];
      g.face(f === side ? gusset : gusset.reverse(), PRIMER);
      g.face(f === side ? collar : collar.reverse(), RAIL, [1.14, .8, .49, .6]);
    }
    const a = .91 * side, b = 1.43 * side;
    g.face([[a, 8.52, back], [b, 7.93, back], [b, 7.93, front], [a, 8.52, front]], RAIL);
    g.face([[b, 7.93, back], [x, 7.93, back], [x, 7.93, front], [b, 7.93, front]], IRON);
    g.face([[x, 7.93, front], [x, 7.93, back], [x, 8.52, back], [x, 8.52, front]], RAIL, [.86, 1.1, .52, .36]);
    g.face([[x, 8.52, front], [x, 8.52, back], [x, 9.35, back], [x, 9.35, front]], BRASS, [.8, .52, .49, .93]);
  }
}

function runner(g, side) {
  // Continuous inner web and underside. Mark the central bearing on the
  // outer face directly over its portal. The original lit rail caps it.
  const x = side * 2.1, inner = side * 1.3, a = -9.7 * side, b = -a;
  const base = 9.25, top = 9.76;
  g.face([[inner, base, a], [x, base, a], [x, base, b], [inner, base, b]], EDGE, [.43, 1.1, 1.1, .43]);
  g.face([[inner, base, a], [inner, base, b], [inner, top, b], [inner, top, a]], IRON, [.93, .93, .35, .35]);
  g.face([[x, base, a], [inner, base, a], [inner, top, a], [x, top, a]], RAIL);
  g.face([[inner, base, b], [x, base, b], [x, top, b], [inner, top, b]], RAIL);
  let edge = a;
  function web(end, tint) {
    g.face([[x, base, end], [x, base, edge], [x, top, edge], [x, top, end]], tint, [1.36, 1.17, .36, .57]);
    edge = end;
  }
  web(-.4 * side, IRON);
  web(.4 * side, BRASS);
  web(b, IRON);
}

function buildFrame() {
  const g = createKitSurfaceBatch({ units: 1 });
  g.part('gantry_frame');
  for (const z of PORTALS) {
    upright(g, -1, z);
    upright(g, 1, z);
    crown(g, z);
  }
  runner(g, -1);
  runner(g, 1);
  // The trolley rides both rails. The hook cable seats beneath the cover.
  g.part('hoist_carriage');
  const car = rim(0, 10.16, -1, 1.8, 1.2);
  join(g, rim(0, 9.48, -1, 1.8, 1.2), car, PRIMER, .32, 1.2);
  g.face(rim(0, 9.48, -1, 1.8, 1.2).reverse(), IRON);
  join(g, rim(0, 9.16, -1, .3, .28), rim(0, 9.49, -1, .78, .56), RAIL, 1.24, .26);
  g.face(rim(0, 9.16, -1, .3, .28).reverse(), SEAL);
  join(g, car, rim(0, 10.34, -1, 1.64, 1.04), EDGE, .48, .87);
  let start = -1.64;
  for (const [end, ink] of [[-1.3, IRON], [-1.12, BONE], [-.94, SEAL], [.94, RAIL], [1.23, BRASS], [1.64, IRON]]) {
    g.face(rim((start + end) / 2, 10.34, -1, (end - start) / 2, 1.04), ink, [.61, .92, 1.1, .73]);
    start = end;
  }
  g.part('lamp_seats');
  // Three approach lights, four platform markers and the high red strobe.
  for (const z of [-6, 0, 6]) join(g, rim(0, .29, z, .34, .34), rim(0, 1.09, z, .17, .17), RAIL, .41, .97);
  for (const x of [-1.35, 1.35]) for (const z of [-5.4, 3]) {
    join(g, rim(x, 5.7, z + .08, .14, .14), rim(x, 5.82, z, .115, .115), BRASS, .46, .9);
  }
  join(g, rim(0, 9.33, 8.47, .29, .28), rim(0, 10.25, 9, .205, .205), IRON, .41, 1.1);
  return g.finish();
}

export function fitFoundryGantry(model) {
  const frame = model.getObjectByName('LOD0_Armor');
  const shoes = model.getObjectByName('LOD0_Warning');
  if (!frame?.isMesh || !shoes?.isMesh) return;
  const box = new THREE.Box3().setFromObject(frame);
  if (Math.abs(box.max.x - 2.3) > .03 || Math.abs(box.max.z - 9.7) > .03) return;
  frame.geometry = buildFrame();
  frame.position.set((box.max.x + box.min.x) / 2, 0, 0);
  frame.scale.set((box.max.x - box.min.x) / (2 * 2.296), 1, 1);
  frame.quaternion.identity();
  frame.updateMatrix();
  frame.material = frame.material.clone();
  frame.material.color.setHex(0xffffff);
  shoes.material = shoes.material.clone();
  shoes.material.color.setHex(BRASS);
}
