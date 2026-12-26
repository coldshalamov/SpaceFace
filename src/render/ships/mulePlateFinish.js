import * as THREE from 'three';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';

// One unfolded face and sixteen tooling strips. The same UVs drive the paint,
// the dents, exposed steel and the handful of glass lenses on the recovery rig.
const W = 512, H = 256;
const strips = {
  iron: 0, steel: 1, bone: 2, ochre: 3, hazard: 4, oxide: 5, recess: 6, olive: 7,
  flood: 8, tail: 9, glass: 10, grille: 11, tread: 12, rescue: 13, strap: 14, amber: 15,
};
export function ramUv(uv, part, u, v) {
  if (part === 'blade') {
    uv.push((3 + 506 * u) / W, (3 + 154 * v) / H);
  } else {
    const id = strips[part];
    uv.push((64 * (id % 8) + 4 + 56 * u) / W, (160 + (id >> 3) * 48 + 4 + 40 * v) / H);
  }
}

const IRON = 0x344049, SEAL = 0x131a1d, STEEL = 0xadb8b9, TOOTH = 0xd4cbb6;
const BONE = 0xe5d4ac, OCHRE = 0xed922a, OXIDE = 0x9e452b, OLIVE = 0x666d50;
const paints = [IRON, STEEL, BONE, OCHRE, OCHRE, OXIDE, SEAL, OLIVE,
  SEAL, SEAL, SEAL, SEAL, IRON, OXIDE, IRON, SEAL];

function finishSheet(data, label, srgb) {
  const texture = new THREE.DataTexture(data, W, H);
  texture.name = 'Mule_' + label;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function pressedSteel() {
  const count = W * H;
  const coat = new Uint32Array(count).fill(BONE);
  const depth = new Uint8Array(count).fill(20);
  const light = new Uint8Array(count * 4);
  let seed = 38071;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed >>> 16;
  }
  function rect(x, y, w, h, color, z) {
    for (let i = y; i < y + h; i++) {
      const from = i * W + x;
      coat.fill(color, from, from + w);
      depth.fill(z, from, from + w);
    }
  }
  function stroke(x0, y0, x1, y1, width, color, z) {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    for (let j = 0; j <= n; j++) {
      const x = Math.round(x0 + (x1 - x0) * j / n);
      const y = Math.round(y0 + (y1 - y0) * j / n);
      rect(x, y, width, width, color, z);
    }
  }

  // Three coats tell the story of the shovel. The old yellow sides, the
  // replacement panel and the operator's hand-painted smile share the gouges.
  for (let y = 0; y < 160; y++) {
    for (let x = 0; x < W; x++) {
      const d = Math.abs(x - 256), i = y * W + x;
      if (d > 158) coat[i] = OCHRE;
      if (d > 179 && d < 241 && (d + Math.floor(y * .61)) % 55 < 24) coat[i] = SEAL;
      if (d > 240 || y < 16) coat[i] = STEEL;
      if (x > 98 && x < 131 && y < 116) coat[i] = 0x949a87;
      if (d < 6 || y > 151) { coat[i] = IRON; depth[i] = 14; }
    }
  }
  for (const x of [23, 96, 131, 249, 262, 381, 415, 488]) {
    rect(x, 0, 2, 160, IRON, 11);
    for (let y = 15; y < 151; y += 32) {
      rect(x + 4, y, 5, 5, IRON, 16);
      rect(x + 5, y + 1, 3, 3, STEEL, 24);
    }
  }
  for (const side of [-1, 1]) {
    // Broken stitch over a bruised cheek. A short run of overspray hangs
    // below the lower stroke, as if sprayed with the blade still mounted.
    const xx = d => 253 + side * d;
    const bend = d => Math.floor(58 + .00165 * d * d);
    for (let d = 10; d < 158; d++) {
      rect(xx(d), bend(d), 2, 9 + random() % 3, SEAL, 20);
      if (d % 26 === 14) stroke(xx(d) - 2, bend(d) - 6, xx(d) + 2, bend(d) + 14, 4, SEAL, 20);
    }
    const eye = xx(68);
    stroke(eye - 18, 103, eye + 15, 138, 8, SEAL, 20);
    stroke(eye - 13, 138, eye + 18, 98, 8, SEAL, 20);
    stroke(eye + 22, 101, eye + 23, 85, 2, SEAL, 20);
    stroke(xx(109), 79, xx(109), 62, 2, SEAL, 20);
    stroke(xx(143), 106, xx(157), 93, 5, SEAL, 20);
  }
  // Abrasion runs up the curved mouldboard, exposing primer along one
  // shoulder of each cut. It gets progressively rarer towards the top rail.
  for (let j = 0; j < 124; j++) {
    const x = 20 + random() % 467, y = 7 + random() % 50;
    const lean = Math.floor((x - 256) * .06) + (random() % 10) - 4;
    const length = j % 9 ? 3 + random() % 18 : 36 + random() % 60;
    stroke(x, y, x + lean, y + length, j % 9 ? 1 : 4, 0x70482f, 15);
    stroke(x + 1, y, x + lean, y + Math.floor(length * .84), j % 9 ? 1 : 2, STEEL, 18);
  }

  for (let k = 0; k < paints.length; k++) {
    const ox = k % 8 * 64, oy = 160 + (k >> 3) * 48;
    rect(ox, oy, 64, 48, paints[k], 20);
    for (let y = 2; y < 46; y++) {
      for (let x = 2; x < 62; x++) {
        const i = (oy + y) * W + ox + x;
        const edge = Math.min(x - 4, 59 - x, y - 4, 43 - y);
        if (k === strips.hazard && (x + Math.floor(y * .56)) % 23 < 11) coat[i] = SEAL;
        if (k === strips.strap && x > 26 && x < 37) coat[i] = OCHRE;
        if (k === strips.tread && (x + y) % 13 < 3 && (x - y + 64) % 11 < 7) {
          depth[i] = 26; coat[i] = 0x59636a;
        }
        if (k === strips.grille && x > 7 && x < 56 && y % 7 < 3) {
          depth[i] = 27; coat[i] = 0x65737a;
        }
        if (k === strips.rescue && (Math.abs(x - 32) <= 6 || Math.abs(y - 24) <= 5)) coat[i] = BONE;
        if (edge <= 0) { coat[i] = IRON; depth[i] = 13; }
        if (edge === 1 && k < 8 && k !== strips.recess) { coat[i] = TOOTH; depth[i] = 23; }
        if (k === strips.glass && edge >= 3) {
          coat[i] = y > 30 ? 0x557682 : 0x173442;
          if (y < 13 && x > 16 && x < 44) {
            light[i * 4] = 93; light[i * 4 + 1] = 67; light[i * 4 + 2] = 30;
          }
        }
        // Recess the stop lamps into the armor. In chase the bare lens of
        // the central three cells must stay clear of the red width marker.
        if (k === strips.tail && edge > 0 && edge < 5) { coat[i] = IRON; depth[i] = 24; }
        const brake = k === strips.tail && y >= 18 && y < 30;
        if (edge > 3 && (k === strips.flood || brake || k === strips.amber)) {
          const lens = k === strips.flood;
          const level = (x + 8) % (lens ? 15 : 16) < 3 ? .12 : brake ? .87 : 1;
          coat[i] = lens ? STEEL : OXIDE;
          light[i * 4] = (lens ? 218 : 255) * level;
          light[i * 4 + 1] = (lens ? 247 : k === strips.tail ? 44 : 152) * level;
          light[i * 4 + 2] = (lens ? 255 : 18) * level;
        }
      }
    }
    if (k < 6 || k === strips.olive) {
      for (const x of [8, 52]) for (const y of [8, 36]) {
        rect(ox + x, oy + y, 4, 4, IRON, 15);
        rect(ox + x + 1, oy + y + 1, 2, 2, STEEL, 25);
      }
    }
  }
  const map = new Uint8Array(count * 4), normal = new Uint8Array(count * 4), orm = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    const x = i % W, j = i * 4;
    const dx = depth[x ? i - 1 : i] - depth[x < W - 1 ? i + 1 : i];
    const dy = depth[i < W ? i : i - W] - depth[i < count - W ? i + W : i];
    const grit = random(), ground = i < W * 160;
    const drag = ground ? Math.max(0, 55 - Math.floor(i / W)) : 0;
    const chip = (dx || dy || (ground && (grit & 255) < drag)) && (grit & 7) < 2;
    const color = chip ? STEEL : coat[i];
    const value = (grit >>> 11) - 16 + Math.max(-24, Math.min(24, -dx - dy)) - drag * .28;
    for (let c = 0; c < 3; c++) {
      map[j + c] = Math.min(255, Math.max(0, ((color >> (16 - c * 8)) & 255) + value));
    }
    const scale = 127 / Math.sqrt(dx * dx + dy * dy + 196);
    normal[j] = 128 + dx * scale;
    normal[j + 1] = 128 + dy * scale;
    normal[j + 2] = 128 + 14 * scale;
    orm[j] = depth[i] < 17 ? 155 : 255;
    orm[j + 1] = (color === STEEL ? 80 : color === IRON ? 126 : 162) + (grit & 31);
    orm[j + 2] = color === STEEL ? 235 : color === IRON ? 182 : 45;
    light[j + 3] = map[j + 3] = orm[j + 3] = normal[j + 3] = 255;
  }
  return {
    map: finishSheet(map, 'Wear', true), normal: finishSheet(normal, 'Relief', false),
    orm: finishSheet(orm, 'Steel', false), lamps: finishSheet(light, 'Lenses', true),
  };
}

const variants = new WeakMap();
let sheet;

// Keep the illustrated hull program and all of its existing slots. Private
// trim on a new plow never overwrites a pilot's paint or a leased base map.
export function mulePlateFinish(base) {
  if (variants.has(base)) return variants.get(base);
  sheet ??= pressedSteel();
  const material = cloneMaterialPreservingShaderHooks(base);
  material.userData.spacefaceBatchKey += '|mule-armor';
  material.userData.spacefaceSharedAsset = true;
  if (material.map) material.map = sheet.map;
  if (material.normalMap) material.normalMap = sheet.normal;
  if (material.aoMap) material.aoMap = sheet.orm;
  if (material.roughnessMap) { material.roughnessMap = sheet.orm; material.roughness = 1; }
  if (material.metalnessMap) { material.metalnessMap = sheet.orm; material.metalness = .9; }
  if (material.emissiveMap) {
    material.emissiveMap = sheet.lamps;
    material.emissive.setRGB(1, 1, 1);
    material.emissiveIntensity = 2.4;
  }
  material.color.setHex(0xf2eeeb);
  variants.set(base, material);
  return material;
}
