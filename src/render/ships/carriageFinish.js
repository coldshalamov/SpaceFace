import * as THREE from 'three';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';

// One small sheet for all seven tools, including the frames on wrecks.
// U runs outboard on both wings. V runs forward on a lid, up on a heel.
// Keep two texels inside each cell so filtering doesn't borrow its neighbour.
const WIDTH = 256, HEIGHT = 128;
export const trim = {
  slide: [0, 0, 32, 80], band: [32, 0, 16, 80], rail: [48, 0, 16, 80],
  vane: [64, 0, 48, 80], ram: [112, 0, 48, 80],
  jaw: [160, 0, 48, 80], charge: [208, 0, 48, 80],
  shutter: [0, 80, 64, 24], latch: [64, 80, 64, 24],
  tooth: [128, 80, 64, 24], collar: [192, 80, 32, 24],
  stop: [224, 80, 32, 24], spar: [0, 104, 64, 24],
  blade: [64, 104, 64, 24], shoe: [128, 104, 64, 24],
  plain: [192, 104, 64, 24],
};

export function finishCarriageGeometry(geometry, uv) {
  // This leaves the finished vertex smaller than the original three float
  // vectors. Keep position and linear paint at full precision (values > 1).
  const normals = Int8Array.from(geometry.attributes.normal.array, n => Math.round(n * 127));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3, true));
  geometry.setAttribute('uv', new THREE.BufferAttribute(Uint16Array.from(uv,
    (n, i) => Math.round(65535 * n / (i % 2 ? HEIGHT : WIDTH))), 2, true));
}

function sheet() {
  // Linear multipliers around half grey. The raised edge can be twice as
  // bright as its paint, with the rest of the enamel left at the stock hue.
  const paint = new Uint8Array(WIDTH * HEIGHT * 4);
  const normal = new Uint8Array(paint.length);
  const level = new Uint8Array(WIDTH * HEIGHT);
  const base = 0x808080, groove = 0x141821, shine = 0xe4e3d8, oil = 0x463429;
  function stamp([u, v, w, h]) {
    function rect(x, y, width, height, ink, depth) {
      for (let row = y; row < y + height; row++) {
        let i = (v + row) * WIDTH + u + x;
        for (const end = i + width; i < end; i++) {
          level[i] = depth;
          paint[i * 4] = ink >> 16;
          paint[i * 4 + 1] = ink >> 8;
          paint[i * 4 + 2] = ink;
          paint[i * 4 + 3] = 255;
        }
      }
    }
    function pin(x, y) {
      rect(x - 2, y - 1, 5, 3, groove, 6);
      rect(x - 1, y - 2, 3, 5, groove, 6);
      rect(x - 1, y - 1, 3, 3, 0x979fa6, 9);
      rect(x - 1, y + 1, 3, 1, shine, 9);
      rect(x, y, 1, 1, groove, 8);
    }
    function slit(x, y, width) {
      rect(x, y, width, 1, shine, 10);
      rect(x, y + 1, width, 2, groove, 4);
      rect(x + 2, y + 3, width - 4, 1, 0x515458, 7);
    }
    rect(0, 0, w, h, base, 8);
    if (w > 16) {
      rect(1, 1, w - 2, 2, groove, 5);
      rect(2, 3, w - 4, 1, shine, 9);
      rect(1, h - 4, w - 2, 2, 0x363332, 6);
      rect(1, 2, 2, h - 4, 0x302a29, 5);
      rect(w - 4, 3, 1, h - 6, 0xbac3c7, 9);
    }
    return { rect, pin, slit };
  }

  // The carriage moves on twin sliders. Oil pools at the aft stops and
  // the wipers leave interrupted, polished tracks leading out of them.
  {
    const { rect, pin } = stamp(trim.slide);
    rect(3, 4, 25, 72, 0x343638, 6);
    for (const x of [5, 20]) {
      rect(x, 10, 6, 59, groove, 4);
      rect(x + 1, 12, 4, 53, 0x939ca6, 8);
      rect(x + 2, 18, 1, 46, shine, 9);
      rect(x, 7, 6, 12, oil, 7);
      rect(x, 15, 6, 3, 0xb27a4d, 10);
      pin(x + 3, 9);
      pin(x + 3, 69);
    }
    rect(4, 40, 23, 8, 0x6e777d, 10);
    rect(4, 47, 23, 1, shine, 11);
  }
  {
    const { rect } = stamp(trim.band);
    rect(2, 2, 2, 76, 0x27282a, 5);
    rect(4, 2, 1, 76, shine, 9);
    for (const y of [9, 56]) {
      rect(3, y, 10, 9, 0x49474a, 9);
      rect(3, y + 8, 10, 1, shine, 10);
      rect(6, y + 3, 4, 2, groove, 7);
    }
  }
  {
    const { rect } = stamp(trim.rail);
    rect(2, 2, 2, 76, 0x4a515a, 6);
    rect(4, 2, 2, 76, shine, 10);
    for (const y of [7, 22, 37, 52, 67]) {
      rect(4, y, 11, 2, 0x21212a, 5);
      rect(5, y + 2, 10, 1, shine, 9);
      rect(10, y - 2, 3, 2, 0x4a4953, 6);
    }
  }

  // Leave the broad leading half clear. The feathering vanes vent aft,
  // the ram wears a hand-cut kill tally and the jaws lose paint at the bite.
  {
    const { rect, pin, slit } = stamp(trim.vane);
    rect(4, 5, 40, 17, 0x676563, 7);
    for (const y of [6, 11, 16]) slit(12 + (y - 6) / 5 * 3, y, 21);
    pin(8, 14);
    pin(39, 69);
    for (let i = 0; i < 9; i++) {
      rect(4 + i, 22 + i, 2, 1, groove, 6);
      rect(6 + i, 22 + i, 1, 1, shine, 9);
    }
    rect(12, 31, 2, 45, 0x515153, 6);
    rect(14, 31, 1, 45, 0xb2a997, 9);
  }
  {
    const { rect, pin } = stamp(trim.ram);
    for (const x of [8, 39]) for (const y of [10, 67]) pin(x, y);
    rect(3, 54, 41, 2, groove, 5);
    rect(3, 56, 41, 2, shine, 10);
    for (const [x, length] of [[11, 5], [15, 11], [17, 7], [29, 4]]) {
      rect(x, 76 - length, 2, length, 0x4d4340, 7);
      rect(x, 79 - length, 1, length - 2, shine, 9);
    }
    for (let i = 0; i < 12; i++) {
      for (const x of [13, 18, 23, 28]) rect(x + (i >> 2), 30 + i, 2, 1, groove, 8);
      rect(10 + i * 2, 29 + i, 3, 2, groove, 8);
    }
  }
  {
    const { rect, pin } = stamp(trim.jaw);
    for (const x of [7, 39]) pin(x, 9);
    rect(4, 16, 39, 2, 0x3d342a, 6);
    for (const x of [6, 17, 28]) {
      for (let i = 0; i < 12; i++) rect(x + (i >> 1), 54 + i, 6, 1, groove, 8);
      rect(x, 67, 5, 9, 0x595050, 7);
      rect(x + 2, 70, 2, 7, shine, 8);
    }
  }
  {
    const { rect, pin, slit } = stamp(trim.charge);
    slit(9, 13, 30);
    for (const x of [9, 38]) pin(x, 25);
    // A stamped blast triangle on the explosive cover.
    for (let i = 0; i < 22; i++) rect(11 + (i >> 1), 37 + i, 25 - 2 * (i >> 1), 1, groove, 8);
    rect(22, 44, 3, 9, shine, 8);
    rect(22, 40, 3, 2, shine, 8);
  }

  // Different hardware turns under each trailing lip. Keep the painted
  // frame around the opening wide enough to read below chase distance.
  {
    const { pin, slit } = stamp(trim.shutter);
    for (const y of [7, 12]) slit(16, y, 32);
    pin(8, 12);
    pin(55, 12);
  }
  {
    const { rect, pin } = stamp(trim.latch);
    for (const x of [7, 44]) {
      rect(x, 5, 12, 15, 0x484443, 6);
      rect(x, 17, 12, 2, shine, 10);
      pin(x + 6, 11);
    }
  }
  {
    const { rect } = stamp(trim.tooth);
    for (const x of [7, 25, 43]) {
      rect(x, 3, 13, 11, 0x33302e, 5);
      rect(x + 1, 13, 11, 2, shine, 9);
    }
  }
  for (const cell of [trim.stop, trim.collar]) {
    const { pin, rect } = stamp(cell);
    if (cell === trim.stop) rect(5, 5, 21, 14, 0x43474c, 6);
    pin(15, 12);
  }
  {
    const { rect, pin } = stamp(trim.spar);
    rect(4, 5, 55, 14, groove, 4);
    for (const y of [7, 13]) {
      rect(8, y, 48, 4, y === 7 ? 0xb96332 : 0x677788, 7);
      rect(8, y + 3, 48, 1, shine, 8);
    }
    for (const x of [14, 42]) {
      rect(x, 4, 6, 16, 0x65747f, 9);
      pin(x + 3, 11);
    }
  }
  {
    const { rect, pin } = stamp(trim.blade);
    pin(8, 12);
    rect(13, 10, 46, 2, 0x44474c, 6);
    rect(13, 12, 46, 1, shine, 9);
  }
  {
    const { rect } = stamp(trim.shoe);
    for (const [x, w] of [[5, 10], [20, 3], [32, 16]]) {
      rect(x, 15, w, 3, 0x544e4d, 7);
      rect(x + 2, 17, w - 1, 3, shine, 9);
    }
  }
  stamp(trim.plain).rect(0, 0, 64, 24, base, 8);

  // Shallow stamped relief follows the same machining under moving lamps.
  for (let i = 0; i < level.length; i++) {
    const x = ((level[i - 1] ?? 8) - (level[i + 1] ?? 8)) * .11;
    const y = ((level[i - WIDTH] ?? 8) - (level[i + WIDTH] ?? 8)) * .11;
    const z = 127 / Math.sqrt(1 + x*x + y*y);
    normal[i * 4] = 128 + x*z;
    normal[i * 4 + 1] = 128 + y*z;
    normal[i * 4 + 2] = 128 + z;
    normal[i * 4 + 3] = 255;
  }
  return [paint, normal].map((data, i) => {
    const map = new THREE.DataTexture(data, WIDTH, HEIGHT);
    map.name = i ? 'Carriage_Relief' : 'Carriage_Enamel';
    map.userData.spacefaceSharedAsset = true;
    map.generateMipmaps = true;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    return map;
  });
}

let shared;
export function carriageSteel(steel) {
  if (!shared) {
    shared = cloneMaterialPreservingShaderHooks(steel);
    [shared.map, shared.normalMap] = sheet();
    shared.color.setScalar(255 / 128);
    shared.name = 'AttackCarriage_StampedSteel';
    shared.userData.spacefaceSharedAsset = true;
  }
  return shared;
}
