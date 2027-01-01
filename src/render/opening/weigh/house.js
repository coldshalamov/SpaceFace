// Stand-in for the first lighting pass.
import * as T from 'three';
import { at } from '../well/kit.js';
import { stock, lights } from './stock.js';
import { intake } from './queue.js';
import { tunnel } from './tunnel.js';

export function weighhouse(root, inside, site, camera, rock, drawer) {
  const steel = inside.children.find(o => o.material?.defines?.CABINET_TRIMS).material;
  const hall = at(root, new T.Group());
  const { box, finish } = stock(hall, steel);
  const throat = intake(hall, steel, drawer);
  const amber = [], white = [];
  for (let i = 2; i < 12; i++) {
    const z = -1062.5 + i * 5;
    const works = i >= 4 && i <= 7;
    const spread = i >= 9 ? 23 : works ? 25 : 9;
    const roof = works ? 18 : 7.5;
    box(3, 0, roof + .2, z, spread * 2, .4, 5);
    box(0, 0, roof - .32, z, spread * 2, .56, .28);
    for (const sign of [-1, 1]) {
      box(1, 0, roof - .56, z, spread * 2, .09, .48);
      box(0, 5.4 * sign, roof - .4, z, .62, .83, 5);
      if (i === 4 || i === 7) {
        const end = z + (i === 4 ? -2.5 : 2.5);
        box(3, sign * 17, 3, end, 16, 9.2, .34);
        box(0, sign * 12.5, 12.75, end, 25, 10.5, .34);
      }
      if (i === 9) box(0, 16 * sign, 3, z - 2.5, 14, 9.3, .46);
    }
    if (i !== 5 && i !== 6) box(0, 0, -1.9, z, spread * 2, .5, 4.98);
    for (const s of [-1, 1]) {
      const x = spread * s;
      if (i === 5 || i === 6) box(0, 8 * s, -1.9, z, 2, .5, 4.98);
      box(3, x * .98, 6.8, z, .41, 1.35, 4.99);
      box(0, x, 2.8, z - 2.39, .58, 9, .22);
      box(1, x, -.99, z, .36, 1.33, 5);
      if (works) {
        box(4, x, 12.58, z, .64, 11, 5);
        box(0, x * .96, 11.6, z, 1.08, 12.8, .8);
        box(0, x * .82, 14, z, .7, 10.6, .71, .86 * s);
        box(0, 16 * s, -1.93, z, 18, .45, 4.99);
      }
      const office = s > 0 && i < 4;
      if (office) {
        box(7, 16, 2.6, z, .25, 9, 5);
        box(0, 12.5, -.45, z, 7, .3, 5);
        box(7, 12.5, 5.45, z, 7, .3, 5);
        white.push([10, 5, z, .42, .16, 4.6]);
      } else {
        box(0, x + s * .35, 3, z, .5, 7.5, 4.98);
        if (i % 3 === 0) amber.push([x - s * .48, 5.3, z, .22, .32, 3.4]);
      }
    }
  }
  box(3, 0, -6, -1035, 14, .5, 10);
  box(1, 0, -1.71, -1035, 12, .5, 8);
  const board = at(hall, new T.Group(), 0, 4.65, -1018);
  const casework = stock(board, steel);
  casework.box(3, 0, 0, 0, 17, 4.3, .8);
  casework.finish();
  lights(board, 0xffac49, [[0, 2.23, -.65, 15, .12, .25]]);
  finish();
  lights(hall, 0xffac49, amber);
  lights(hall, 0xd9ffde, white);
  at(root, new T.PointLight(0xd2ffda, 345, 22), 8, 3, -1037);
  at(root, new T.PointLight(0xff9034, 235, 22), -7, 4, -1041);
  at(root, new T.PointLight(0xffbc6c, 215, 23), 0, 6.1, -1021);
  const door = at(hall, new T.Group(), 0, 0, -1005);
  const gate = stock(door, steel);
  for (let i = 0; i < 9; i++) gate.box(0, 0, i - 1.15, 0, 46, .97, .48);
  gate.finish();
  const bar = at(hall, new T.Group(), 0, 0, -1027);
  const arm = stock(bar, steel);
  arm.box(2, 0, 0, 0, 18, .9, .7);
  arm.finish();
  const road = tunnel(root, steel);
  let openAt;
  return now => {
    const z = camera.position.z;
    if (site.beat.id !== 'cabinet') inside.visible = false;
    for (const o of rock) if (z < -510) o.visible = false;
    hall.visible = z < -1004;
    throat.visible = z < -1055;
    const open = site.doors[1].open;
    if (open) openAt ??= site.scale ? now : now - 1;
    door.position.y = open ? 10 * T.MathUtils.smoothstep(now - openAt, 0, .82) : 0;
    const clear = T.MathUtils.smoothstep(z, -1038, -1026);
    board.position.y = 4.65 + Math.max(5.5 * clear, .55 * door.position.y);
    board.visible = z < -1026;
    bar.position.y = 3.6 * (site.scale?.bar || 0);
    bar.visible = site.pilot.pos.z < -1024;
    road.visible = open && z < -470;
  };
}
