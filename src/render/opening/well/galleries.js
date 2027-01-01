// Stand-in casting for the opening camera and lighting pass.
import * as T from 'three';
import { walls } from '../../../features/tare/rock.js';
import { STEEL } from '../../arenaSets/foundrySteelSheet.js';
import { works } from './works.js';
import { deck } from './deck.js';
import { at } from './kit.js';

const iron = 0xa39a8b, dark = 0x37302c, ochre = 0xd59846;


// Two banks step back from the lip. Interrupt the run at both gates.
function drawers(w, k, span, count, start) {
  const pitch = span / count;
  for (let i = 0; i < count; i++) {
    const u = (i + .5) * pitch - span / 2;
    for (let tier = 0; tier < 2; tier++) {
      const n = start + 2 * i + tier;
      const z = tier * 8 - 5;
      const y = tier * 6 - 9;
      const open = n % 17 === 3 || n % 29 === 0;
      const width = pitch - .74;
      w.fitting('cell/' + n + '/frame');
      w.beam(dark, u, y, z, width, 3, 8, 0, STEEL.shutter);
      w.beam(iron, u - pitch / 2, y + 1.6, z, .58, 5, 8.8);
      if (k.cells) {
        const front = k.cells[(n * 7 + Math.floor(n / 5)) % k.cells.length];
        w.fitting('cell/' + n + '/door');
        w.cell(front, u, y + 1.8, z + (open ? -.5 : -2.2), width / 12.6, open ? .44 : .8);
      }
      w.beam(iron, u, y + 2, z - 3.9, width, 1, .64);
      w.fitting('cell/' + n + '/lamp');
      if (n % 7 === 1 || open) w.lamp(u - 1, y + 2.6, z - 3.8, 2.1, .65);
    }
  }
  w.fitting('gallery/' + start + '/rail');
  for (const y of [-6, -3.8]) w.pipe(iron, 0, y, -10, span, .47);
  for (let i = -1; i <= 1; i++) w.pipe(iron, i * span * .45, -7, -10, 7, .52, Math.PI / 2);
  w.fitting();
}

function gallery(w, k, bay, index, first) {
  const { x, z, dx, dz, id } = bay;
  const span = Math.hypot(dx, dz);
  w.origin(x + dx / 2, 0, z + dz / 2, -Math.atan2(dz, dx));
  w.slab(k.rock, 0xffffff, 0, -41, 13, span + 5, 88, 19);
  const well = id === 'well';
  const runs = Math.ceil(span / 34);
  const pitch = span / runs;
  for (let j = 0; j < runs; j++) {
    const u = (j + .5) * pitch - span / 2;
    w.beam(dark, u, -41, 2, pitch + .5, 81, 5, 0, STEEL.shutter);
    w.beam(iron, u, 3, 9, pitch, 6, 8, 0, STEEL.cheek);
    w.beam(0x746958, u - pitch / 2, -35, -1, 2.3, 80, 5, 0, STEEL.column);
    w.pipe(iron, u, 6, 15, pitch + 1, 2.6);
    w.pipe(ochre, u, 5, 18, pitch + 1, 1.2);
    if ((j + index) % 3 === 0) {
      w.beam(ochre, u, 6, 6, 6, 2, 6);
      w.lamp(u, 7.2, 4, 6, 1.3);
      w.beam(dark, u, 7.6, 4, .45, .5, 1.6);
      for (let n = 0; n < 18; n++) {
        const odd = n % 2;
        w.pipe(iron, u - 4 + odd * .38, 4 - n * 1.25, -12, 1.9, .56, odd ? 1.95 : 1.2);
      }
    }
    if (well) {
      w.beam(iron, u, -12, -4, pitch, 2.3, 15, 0, STEEL.rail);
      for (let n = 0; n < 15; n++) {
        const v = u + pitch * (n / 15 - .5);
        w.rubble(v, -75 + 3 * Math.sin(n), -7 - (n * 7 % 19), 8 + n % 9, n + index);
      }
    }
  }
  if (!well || dz === 0) return 0;
  const count = first < 80 ? 4 : 3;
  drawers(w, k, span, count, first);
  return count * 2;
}

export function stone(root, k, site) {
  let burn, field;
  k.lamps = [];
  k.feet = [];
  for (const room of site.rooms) {
    const section = at(root, new T.Group());
    section.name = 'Tare ' + room.id;
    const w = works(section, k);
    const update = deck(section, k, room, w);
    if (update) burn = update;
    let first = 0, index = 0;
    for (const bay of walls) {
      if (bay.id !== room.id) continue;
      first += gallery(w, k, bay, index++, first);
    }
    section.userData.drawers = first;
    if (room.id === 'well') field = w.finish(true);
    else w.finish();
  }
  if (!burn) return;
  return (site, now, camera) => {
    burn(site, now);
    field(site, now, camera);
  };
}
