import * as T from 'three';
import { at } from '../well/kit.js';
import { punches } from './type.js';
import { stock, lights } from './stock.js';

function rates(hall, cast) {
  const tariff = at(hall, new T.Group(), -8.62, 2.33, -1050.1);
  tariff.rotation.y = Math.PI / 2 + .29;
  cast.place(tariff, 'tariff', 0, 0, 0, 0);
  const ink = punches(tariff, 700, 0x231810);
  ink.stamp('AIR AND SERVICES', 0, 2.09, .25, 3.38, .265);
  const labels = ['AIR', 'DRAWER', 'PASTE', 'LAMP', 'WEIGHING', 'ANNOUNCEMENTS'];
  const costs = ['0.70', '0.50', '0.40', '0.20', '0.10', '0.05'];
  labels.forEach((label, i) => {
    const y = 1.63 - i * .61, layer = 2 + i % 3;
    const w = Math.min(3.03, .31 * label.length);
    ink.stamp(label, -2.12 + .5 * w, y + .046, .124, w, .41);
    ink.stamp(costs[i], 1.52 - .04 * layer, y + .025 * layer, .184 + layer * .047, .86, .39);
  });
  ink.stamp('SMILING  N/C', -1.23, -1.88, .123, 1.64, .157);
  ink.finish();
  at(hall, new T.PointLight(0xffce95, 79, 10), -6.2, 4.32, -1051);
}

function release(hall, steel) {
  const hatch = at(hall, new T.Group(), -8.68, 1.45, -1021.8);
  hatch.rotation.y = Math.PI / 2 + .12;
  const { box, finish } = stock(hatch, steel);
  box(3, 0, 0, 0, 5.92, 6, .52);
  for (let i = 0; i < 15; i++) box(0, 0, i * .29 - 2, .32, 5.62, .27, .24, 0, 0, -.14);
  box(6, 0, 2.66, .38, 5.91, .74, .34);
  for (const s of [-1, 1]) {
    box(1, 2.87 * s, 0, .41, .23, 5.57, .48);
    box(7, .72 * s, 1.66, .63, .038, 1.86, .038, s * .88);
  }
  finish();
  const word = punches(hatch, 100, 0xffe7bb);
  word.stamp('RELEASES', 0, 2.66, .57, 3.9, .56);
  word.finish();
  const card = at(hatch, new T.Group(), 0, .68, .66);
  const slab = stock(card, steel);
  slab.box(7, 0, 0, 0, 3.23, .86, .047);
  slab.finish();
  const ink = punches(card, 180, 0x1c150c);
  for (const turn of [0, Math.PI]) ink.stamp('BACK SOON', 0, 0, .033, 3, .57, new T.Matrix4().makeRotationY(turn));
  ink.finish();
  return card;
}

function wireMan(hall) {
  const man = at(hall, new T.Group(), 14, 0, -1041);
  man.rotation.y = -2.35;
  const brass = new T.MeshStandardMaterial({ color: 0xffbd65, roughness: .32, metalness: .57 });
  const wire = [[-.42,0],[-.21,.06],[-.095,.73],[-.58,1.12],[-.72,1.47],[-.56,1.29],
    [0,1.13],[-.16,1.45],[0,1.66],[.18,1.44],[0,1.14],[.58,1.28],[.71,1.61],
    [.48,1.02],[.09,.76],[.19,.04],[.47,0]].map(([x,y],i) => new T.Vector3(x,y,.06*Math.sin(i)));
  man.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(wire), 72, .049, 7), brass));
  return man;
}

export function contents(hall, steel, cast, site) {
  rates(hall, cast);
  const card = release(hall, steel), man = wireMan(hall);
  cast.place(hall, 'cage', -10.87, 1.15, -1041, Math.PI / 2 + .25);
  const { box, finish } = stock(hall, steel);
  box(0, 14, -.24, -1041, 5.6, .45, 3.46);
  for (let i = 0; i < 9; i++) box(1, 11.6 + i * .6, 2.13, -1042.6, .06, 4.32, .06);
  for (let i = 0; i < 5; i++) {
    const h = 1.54 + .26 * i;
    box(5, 8.27, -.91 + h / 2, -1054.65 + .26 * i, .058, h, .068, -.08);
    box(1, 8.32, -.94, -1054.65 + .26 * i, .43, .21, .18);
  }
  for (let i = 0; i < 41; i++) {
    box(i % 3 === 0 ? 6 : 2, 8.96, -.196, -1051.6 + i * .071, .18 + i * .009, .048, .052);
  }
  for (const s of [-1, 1]) {
    // Recess the stock behind the bars, flush with the old jambs.
    box(3, s * 11.75, 2.5, -1013, .45, 8.24, 12);
    box(0, s * 10.2, 5.04, -1013, 2.97, 3.16, 12);
    box(0, s * 10.2, -1.27, -1013, 2.97, .75, 12);
    for (const end of [-1, 1]) {
      box(0, s * 10.2, 1.26, -1013 + end * 4.99, 2.97, 4.4, 2.02);
      box(1, s * 8.77, 1.26, -1013 + end * 3.87, .28, 4.74, .32);
    }
    cast.place(hall, 'cage', s * 10.09, 1.26, -1013, -s * Math.PI / 2);
    box(1, s * 8.65, 3.63, -1013, .88, .14, 7.81);
    box(0, s * 8.24, 3.48, -1013, .08, .27, 7.81);
    for (let k = -3; k <= 3; k++) box(1, s * 8.55, 3.37, -1013 + k, .69, .09, .064);
    box(6, s * 9, 4.29, -1013, .74, 1.19, 8.84);
    const panel = at(hall, new T.Group(), s * 8.6, 4.3, -1013);
    panel.rotation.y = -s * Math.PI / 2;
    const letters = punches(panel, 130, 0xffeacc);
    letters.stamp(s > 0 ? 'PAID IN FULL  0' : 'TOOL ISSUE', 0, 0, 0, 7.83, .78);
    letters.finish();
    at(hall, new T.PointLight(0xffc994, 56, 13), s * 7.3, 3.28, -1014.5);
  }
  finish();
  lights(hall, 0xffcf84, [[-9,3.5,-1041,.23,.13,6.61],[14,3.9,-1041,3,.16,.24],
    [8.59,3.46,-1013,.19,.115,7.6],[-8.59,3.46,-1013,.19,.115,7.6]]);
  return now => {
    man.visible = site.scale?.figure == null;
    card.rotation.z = -.12 + .046 * Math.sin(now * 1.57);
    card.rotation.y = Math.PI * T.MathUtils.smoothstep(now - (site.scale?.at || 0), 25, 26.9);
  };
}
