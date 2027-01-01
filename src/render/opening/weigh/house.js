import { vapour } from './air.js';
import { desk } from './desk.js';
import { coldStore } from './window.js';
import { contents } from './effects.js';
import { ledger } from './board.js';
import { balance } from './balance.js';
import { castings } from './castings.js';
import * as T from 'three';
import { at } from '../well/kit.js';
import { stock, lights } from './stock.js';
import { intake } from './queue.js';
import { tunnel } from './tunnel.js';

export async function weighhouse(root, inside, site, camera, rock, drawer, kit) {
  const steel = inside.children.find(o => o.material?.defines?.CABINET_TRIMS).material;
  const hall = at(root, new T.Group());
  const { box, finish } = stock(hall, steel);
  const cast = await castings(steel);
  const steam = vapour(root, kit.smoke);
  const wet = coldStore(hall, cast);
  const details = contents(hall, steel, cast, site);
  const [instrument, shade] = await Promise.all([balance(hall, steel, cast, site, kit.map), desk(hall, cast)]);
  const throat = intake(hall, steel, drawer);
  const amber = [], white = [];
  for (let i = 2; i < 12; i++) {
    const z = -1062.5 + i * 5;
    const works = i >= 4 && i <= 7;
    const spread = i >= 9 ? 23 : works ? 25 : 9;
    const roof = works ? 18 : 7.5;
    box(3, 0, roof + .2, z, spread * 2, .4, 5);
    box(0, 0, roof - .32, z, spread * 2, .56, .28);
    box(1, 0, roof - .56, z, spread * 2, .09, .48);
    for (const sign of [-1, 1]) {
      box(0, 5.4 * sign, roof - .4, z, .62, .83, 5);
      if (i === 4 || i === 7) {
        const end = z + (i === 4 ? -2.5 : 2.5);
        if (i === 7) box(3, sign * 17, 3, end, 16, 9.2, .34);
        else box(0, sign * 21, 3, end, 8, 9.2, .34);
        box(0, sign * 12.5, 12.75, end, 25, 10.5, .34);
      }
      if (i === 9) box(0, 16 * sign, 3, z - 2.5, 14, 9.3, .46);
    }
    if (i !== 5 && i !== 6) box(0, 0, -1.9, z, works ? 14 : spread * 2, .5, 4.98);
    for (const s of [-1, 1]) {
      const x = spread * s;
      if (i === 5 || i === 6) box(0, 7.15 * s, -1.9, z, .3, .5, 4.98);
      box(3, x * .98, 6.8, z, .41, 1.35, 4.99);
      if (s < 0 || i !== 3) box(0, x, 2.8, z - 2.39, .58, 9, .22);
      box(1, x, -.99, z, .36, 1.33, 5);
      if (works) {
        box(4, x, 12.58, z, .64, 11, 5);
        box(0, x * .96, 11.6, z, 1.08, 12.8, .8);
        box(0, x * .82, 14, z, .7, 10.6, .71, .86 * s);
        box(0, 16 * s, -1.93, z, 18, .45, 4.99);
      }
      if (works && s > 0) {
        box(7, 16.8, 2.67, z, .32, 7.41, 5);
        box(7, 13, 5.04, z, 8, .31, 5);
        box(0, 9, -.94, z, .3, 1.35, 5);
        white.push([10.12, 4.67, z, .32, .13, 4.68]);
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
  for (const side of [-1, 1]) {
    box(0, side * 22.73, 3, -1005.33, 1.16, 9.6, 1.2);
    box(1, side * 22.16, 3, -1005.9, .34, 9.6, .63);
    for (let i = 0; i < 6; i++) {
      box(2, side * 21.98, -.85 + 1.37 * i, -1006.28, .63, .86, .13, .42);
    }
  }
  box(6, -7.73, 5.85, -1049, 1.26, 1.28, 12);
  for (let i = 0; i < 10; i++) {
    box(i === 5 ? 5 : 1, -7.73, 5.85, -1054.75 + 1.16 * i, 1.46, 1.46, .14);
  }

  const board = ledger(hall, cast);
  finish();
  lights(hall, 0xffac49, amber);
  lights(hall, 0xd9ffde, white);
  at(root, new T.PointLight(0xd2ffda, 345, 22), 8, 3, -1037);
  at(root, new T.PointLight(0xff9034, 178, 19), -7, 4, -1041);
  at(root, new T.PointLight(0xffbc6c, 88, 18), 3, 6.1, -1023);
  const door = at(hall, new T.Group(), 0, 0, -1005);
  const gate = stock(door, steel);
  for (let i = 0; i < 9; i++) {
    gate.box(0, 0, i - 1.15, 0, 46, .97, .48);
    gate.box(1, 0, i - 1.56, -.25, 45, .09, .18);
    for (const x of [-18, -12, -6, 0, 6, 12, 18]) {
      gate.box(6, x, i - 1.15, -.3, .53, .84, .18);
      gate.box(1, x, i - 1.15, -.42, .29, .23, .16);
    }
  }
  gate.box(2, 0, -1.26, -.49, 44, .57, .36);
  for (let i = -13; i <= 13; i++) gate.box(3, 1.52 * i, -1.26, -.69, .69, .61, .062, .57);
  gate.finish();

  const road = tunnel(root, steel, cast, site, kit.rock);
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
    steam(now, z, door.position.y);
    const clear = T.MathUtils.smoothstep(z, -1038, -1026);
    board(site.scale, now, Math.max(5.5 * clear, .55 * door.position.y));
    if (hall.visible) {
      instrument(now);
      shade(site.scale?.lampOut);
      wet(now);
      details(now);
    }
    road(now, open && z < -470, z);
  };
}
