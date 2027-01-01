// Stand-in for the first lighting pass.
import * as T from 'three';
import { at } from '../well/kit.js';
import { stock, lights } from './stock.js';
import { tunnel } from './tunnel.js';

export function weighhouse(root, inside, site, camera, rock) {
  const steel = inside.children.find(o => o.material?.defines?.CABINET_TRIMS).material;
  const hall = at(root, new T.Group());
  const { box, finish } = stock(hall, steel);
  const amber = [], white = [];
  for (let i = 0; i < 12; i++) {
    const z = -1062.5 + i * 5;
    const spread = i >= 9 ? 23 : 9;
    box(0, 0, 7.7, z, spread * 2, .4, 5);
    if (i !== 5 && i !== 6) box(0, 0, -1.9, z, spread * 2, .5, 4.98);
    for (const s of [-1, 1]) {
      const x = spread * s;
      if (i === 5 || i === 6) box(0, 8 * s, -1.9, z, 2, .5, 4.98);
      box(3, x * .98, 6.8, z, .41, 1.35, 4.99);
      box(0, x, 2.8, z - 2.39, .58, 9, .22);
      box(1, x, -.99, z, .36, 1.33, 5);
      const office = s > 0 && i >= 2 && i < 8;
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
    const open = site.doors[1].open;
    if (open) openAt ??= site.scale ? now : now - 1;
    door.position.y = open ? 10 * T.MathUtils.smoothstep(now - openAt, 0, .82) : 0;
    board.position.y = 4.65 + .55 * door.position.y;
    board.visible = z < -1021;
    bar.position.y = 3.6 * (site.scale?.bar || 0);
    bar.visible = site.pilot.pos.z < -1024;
    road.visible = open && z < -470;
  };
}
