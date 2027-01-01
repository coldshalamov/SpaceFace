// Stand-in for the first lighting pass.
import * as T from 'three';
import { at } from '../well/kit.js';
import { stock, lights } from './stock.js';

export function tunnel(root, steel) {
  const road = at(root, new T.Group());
  const { box, finish } = stock(road, steel);
  const amber = [];
  for (let i = 0; i < 52; i++) {
    const z = -1000 + i * 10;
    const x = 30 * Math.max(0, 1 - Math.abs(z + 745) / 85);
    const turn = x ? Math.sign(-745 - z) * Math.atan(30 / 85) : 0;
    box(4, x, -4, z, 50, 1, 10);
    box(4, x, 16, z, 30, 2, 10);
    for (const s of [-1, 1]) {
      box(4, x + s * 24, 2, z, 2, 13, 10);
      box(4, x + s * 19, 12, z, 2, 13, 10, s * .86);
      box(0, x + s * 22.8, 2, z, .7, 13, .6);
      box(0, x + s * 18.4, 11.2, z, .7, 12, .6, s * .86);
      if (i % 4 === 1) amber.push([x + s * 22, 4, z, .5, .5, 2]);
    }
    box(0, x, 14.8, z, 29, .6, .6);
    for (const dx of [-3, 0, 3]) box(1, x - 17 + dx, -2.3, z, .32, .52, 10.7, 0, turn);
    for (let j = -2; j <= 2; j++) box(0, x - 17 + 2 * j * Math.tan(turn), -2.95, z + 2 * j, 9, .72, .55, 0, turn);
  }
  finish();
  lights(road, 0xffb353, amber);
  return road;
}
