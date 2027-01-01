// Stand-in casting for the opening camera and lighting pass.
import * as T from 'three';
import { bankLayout } from '../../../features/tare/wellLayout.js';
import { walls } from '../../../features/tare/rock.js';
import { STEEL } from '../../arenaSets/foundrySteelSheet.js';
import { returnRoad } from './return.js';
import { roomLamp } from './carriers.js';
import { works } from './works.js';
import { deck } from './deck.js';
import { at, mesh } from './kit.js';

const iron = 0xa39a8b, dark = 0x37302c, ochre = 0xd59846;


// The two staggered banks share thirteen landings. The north and south
// gates cut the run short. Keep the original two hundred cell numbers.
function drawers(w, k, span, cells, start) {
  for (let tier = -5; tier < 8; tier++) {
    const y = tier * 8;
    w.fitting('gallery/' + start + '/landing/' + tier);
    w.beam(tier % 3 ? dark : iron, 0, y - 1, -4, span + .4, 1.4, 9, 0, STEEL.rail);
    w.pipe(iron, 0, y + 1.35, -8, span, .3);
    if (!(tier % 3)) w.pipe(ochre, 0, y - 2.5, -6, span, .86);
  }
  for (const { n, y, u, width, depth } of cells) {
    w.fitting('cell/' + n + '/frame');
    w.beam(dark, u, y + 3, -1, width, 6, 3, 0, STEEL.shutter);
    w.beam(iron, u - width / 2, y + 3, -4, .58, 7.6, 8);
    if (k.cells) {
      const front = k.cells[(n * 7 + Math.floor(n / 5)) % k.cells.length];
      w.fitting('cell/' + n + '/door');
      w.cell(front, u, y, depth, width / 12.6, 1);
    }
    w.fitting('cell/' + n + '/lamp');
    if (n % 9 === 2 || n % 17 === 5) {
      w.beam(dark, u, y + 2, -8.26, 5.8, 3, .19);
      w.number(u, y + 2, -8.37, n + 1);
      w.beam(iron, u, y + 3.85, -8.45, 3.2, .21, 1.5);
      w.lamp(u, y + 3.66, -8.94, 1.9, .87, 0xffebce);
    }
    const lamp = roomLamp(n);
    if (lamp) w.lamp(u - 1, y + 6.2, -6, 1.75, 1.3, lamp);
  }
  w.fitting();
}

function gallery(w, k, bay, index, first) {
  const { x, z, dx, dz, id } = bay;
  const span = Math.hypot(dx, dz);
  w.origin(x + dx / 2, 0, z + dz / 2, -Math.atan2(dz, dx), id === 'well' && dz !== 0);
  w.slab(k.rock, 0xffffff, 0, -41, 13, span + 5, 88, 19);
  const well = id === 'well';
  const runs = Math.ceil(span / 34);
  const pitch = span / runs;
  for (let j = 0; j < runs; j++) {
    const u = (j + .5) * pitch - span / 2;
    w.beam(dark, u, -41, 2, pitch + .5, 81, 5, 0, STEEL.shutter);
    const throat = id === 'siding' || id === 'nine' && z === -125;
    if (throat && k.carriers) continue;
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
  w.slab(k.rock, 0xafa79c, 0, 49, 12, span + 7, 98, 20);
  w.beam(iron, -span / 2, 13, -6, 2.7, 111, 6, 0, STEEL.column);
  w.pipe(ochre, span / 2 - 2, 13, -9, 109, 1.5, Math.PI / 2);
  w.beam(dark, 0, 16, -5, .58, .68, 13);
  // A single service shaft behind the north-west drawers. Light leaks
  // through the gaps in the landings, leaving the bars in silhouette.
  if (x+dx/2 < -70 && x+dx/2 > -90 && z+dz/2 < -440) {
    for (let tier=-2; tier<=5; tier++) {
      w.lamp(0, tier*8+4, -1, 3.6, 2.1, 0xeffff7);
      w.beam(dark, 0, tier*8+4.64, -1.4, 5,.36,2);
    }
  }
  const cells = bankLayout(span, first, index);
  drawers(w, k, span, cells, first);
  return cells.length;
}

// A cut through the crown of the shaft. The bore narrows towards the
// daylight. The outer rim overlaps the rock backing of the upper storey.
function crown(section, k, w) {
  const vault = new T.RingGeometry(1, 2, 64, 8);
  const { position, uv } = vault.attributes;
  for (let i = 0; i < position.count; i++) {
    const u = position.getX(i), v = position.getY(i);
    const r = Math.hypot(u, v), t = r - 1;
    const scar = 3 * Math.sin(17 * u + 29 * v);
    const x = u / r * (38 + t * 180 + scar);
    const z = v / r * (33 + t * 153 + scar);
    position.setXYZ(i, x, 92 + 33 * (1 - t) ** 3 + scar, z);
    uv.setXY(i, x / 46, z / 46);
  }
  vault.computeVertexNormals();
  vault.name = 'Well crown';
  mesh(section, vault, k.rock, 0, 0, -325);
  const sky = mesh(section, new T.CircleGeometry(54, 48),
    new T.MeshBasicMaterial({ color: 0xc9ad80 }), 0, 134, -325);
  sky.rotation.x = Math.PI / 2;
  w.origin(0, 0, -485);
  w.fitting('gallery/haulway/lintel');
  w.slab(k.rock, 0x746958, 0, 57, 0, 54, 82, 16);
  w.beam(iron, 0, 16, -6, 51, 4, 12, 0, STEEL.cheek);
  w.fitting();
}

export function stone(root, k, site) {
  let burn, field;
  const road = k.roadCast && returnRoad(root,k,site);
  const beyondGate = [];
  k.lamps = [];
  k.feet = [];
  for (const room of site.rooms) {
    const section = at(root, new T.Group());
    section.name = 'Tare ' + room.id;
    if (room.outline.every(([, north]) => north >= 485)) beyondGate.push(section);
    if (road && room.id === 'haulway') continue;
    const w = works(section, k);
    const update = deck(section, k, room, w);
    if (update) burn = update;
    let first = 0, index = 0;
    for (const bay of walls) {
      if (bay.id !== room.id) continue;
      first += gallery(w, k, bay, index++, first);
    }
    section.userData.drawers = first;
    if (room.id === 'well') {
      crown(section, k, w);
      field = w.finish(true);
    } else w.finish();
  }
  if (!burn) return;
  return (site, now, camera) => {
    const gate = site.doors?.[2];
    for (const section of beyondGate) section.visible = !gate || !!(gate.open || gate.broken);
    road?.(now,camera);
    burn(site, now);
    field(site, now, camera);
  };
}
