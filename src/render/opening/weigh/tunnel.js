// Stand-in for the first lighting pass.
import * as T from 'three';
import { at } from '../well/kit.js';
import { stock, lights } from './stock.js';
import { centre, excavate, alcove, verge } from './bore.js';
import { railAt, WELL } from '../../../features/tare/ridein.js';

export function tunnel(root, steel) {
  const road = at(root, new T.Group());
  const stone = excavate(road, steel);
  const { box, finish } = stock(road, stone);
  const amber = [];
  for (let i = 0; i < 52; i++) {
    const z = -1000 + i * 10;
    const x = centre(z);
    box(4, x, -4, z, 54, 1, 10);
    for (const s of [-1, 1]) {
      box(0, x + s * 22.8, 2, z - 4, .7, 13, .6);
      box(0, x + s * 18.4, 11.2, z - 4, .7, 12, .6, s * .86);
    }
    if (alcove(i)) {
      const s = verge(i);
      box(4, x + s * 28, 1, z, 1, 14, 12);
      for (const dz of [-1, 1]) {
        box(0, x + s * 25, 1, z + 3 * dz, 6, 10, .6);
        box(0, x + s * 25, 1 + dz * 4.5, z, 6, 1, 6);
      }
      amber.push([x + s * 22, 3, z, .5, .5, 2]);
    }
    box(0, x, 14.8, z - 4, 29, .6, .6);
  }
  for (let i = 0; i < WELL; i += 2) {
    const a = railAt(i), b = railAt(i + 2);
    const yaw = Math.atan2(b.x - a.x, a.y - b.y);
    const x = (a.x + b.x) / 2, z = -(a.y + b.y) / 2;
    for (const dx of [-3, 0, 3]) {
      box(1, x + dx * Math.cos(yaw), -2.3, z - dx * Math.sin(yaw), .32, .52, 2.2, 0, yaw);
    }
    box(0, x, -2.95, z, 9, .72, .55, 0, yaw);
  }
  finish();
  lights(road, 0xffb353, amber);
  return road;
}
