import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from 'three';

// The tally wheel is a separate SCN package. Its bronze face, oxide cranes and
// teeth surround the market's teal paint, ivory lighthouse and much darker apron.
// These tints multiply a deliberately dark albedo sheet. The SCN stripe, stencils,
// freight, navigation lamps and illuminated rooms keep the actual Forge finishes.
const harbour = {
  paint: 0xc4c5bb, 'paint.cap': 0xffedca, 'paint.hall': 0xa09184, 'paint.apron': 0x535e65,
  'paint.primer': 0x8a968d, 'paint.graphite': 0x8997a4, paint2: 0x539e98,
  gunmetal: 0xabbfca, dark: 0x556270, 'dark.core': 0x373e49,
};
const wheel = {
  paint: 0xd7ad80, 'paint.tooth': 0xd2b898, 'paint.graphite': 0x899fb0, paint2: 0xc05942,
  gunmetal: 0xabbfca, dark: 0x556270,
};

export function heliosStationPlate(material) {
  if (!material?.isMeshStandardMaterial || !material.map || material.transparent) return null;
  const { forgeShip, forgeKey } = material.userData;
  if (forgeShip === 'place_station_trade_hub') return harbour[forgeKey];
  if (forgeShip === 'var_station_trade_hub_scn_overlay_v01') return wheel[forgeKey];
  return null;
}

const SIZE = 128;
let plating;

function sheet(data, name, color = false) {
  const texture = new DataTexture(data, SIZE, SIZE);
  texture.name = 'Helios_' + name;
  // Forge box projects in metres: V = .81 - height / 4 on vertical faces.
  // One 8 × 10 m bay. The 25–30 m wheel teeth cover the upper half, the
  // continuous drum exposes the maintenance gallery in the bottom half.
  texture.repeat.set(0.5, 0.4);
  texture.offset.y = 0.676;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 4;
  if (color) texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function makePlating() {
  const pixels = SIZE * SIZE;
  const height = new Uint8Array(pixels).fill(14);
  const tone = new Uint8Array(pixels).fill(28);
  function strip(x, y, w, h, z, value, cut = 0) {
    for (let j = 0; j < h; j++) {
      const inset = Math.max(0, cut - Math.min(j, h - 1 - j));
      const start = (y + j) * SIZE + x;
      height.fill(z, start + inset, start + w - inset);
      tone.fill(value, start + inset, start + w - inset);
    }
  }
  function plate(x, y, w, h, value, cut) {
    strip(x, y, w, h, 23, 54, cut);
    strip(x + 1, y + 1, w - 2, h - 2, 29, value, cut);
  }
  function radiator(x, y, w, rows) {
    strip(x, y, w, rows * 4 + 2, 7, 13, 2);
    for (let i = 0; i < rows; i++) {
      strip(x + 2, y + 1 + i * 4, w - 4, 2, 17, 73);
    }
  }

  // Riveted top rail. One big bolted access panel beside two banks of
  // exchangers. Alternating run lengths keep the tiny edge-on read legible.
  strip(0, 1, 128, 6, 29, 94);
  strip(0, 3, 128, 2, 24, 65);
  plate(1, 9, 44, 45, 103, 4);
  plate(46, 9, 29, 45, 86, 3);
  plate(77, 9, 50, 45, 108, 4);
  radiator(5, 15, 36, 5);
  radiator(81, 28, 27, 5);
  strip(12, 40, 26, 8, 24, 46, 2);
  strip(14, 41, 13, 3, 28, 254);
  strip(30, 41, 4, 3, 28, 173);
  strip(51, 12, 10, 34, 33, 114, 2);
  strip(64, 12, 4, 34, 22, 51);
  strip(113, 12, 8, 34, 22, 51, 2);
  strip(115, 14, 4, 20, 25, 96);
  strip(82, 15, 23, 3, 30, 158);
  strip(82, 20, 9, 2, 30, 141);
  strip(94, 20, 4, 2, 30, 253);

  // Steel return, shadowed service chase, then a run of glazed inspection
  // bays. Only the lens strips catch cold white or sodium reflections.
  strip(0, 55, 128, 5, 27, 84);
  strip(0, 61, 128, 3, 32, 137);
  strip(0, 66, 128, 16, 10, 16);
  strip(0, 68, 128, 2, 15, 78);
  strip(0, 78, 128, 2, 15, 66);
  const windows = [254, 174, 52, 92, 253, 81, 47, 164];
  for (let i = 0; i < windows.length; i++) {
    strip(16 * i, 66, 4, 16, 20, 71);
    strip(16 * i + 5, 72, 9, 4, 14, windows[i]);
  }
  plate(1, 84, 60, 35, 85, 4);
  plate(62, 84, 49, 35, 109, 4);
  plate(112, 84, 15, 35, 75, 2);
  strip(6, 89, 26, 23, 32, 112, 3);
  radiator(35, 90, 21, 4);
  strip(69, 89, 35, 22, 23, 65, 3);
  strip(71, 91, 31, 18, 27, 95, 2);
  strip(75, 96, 13, 3, 27, 153);
  strip(75, 101, 7, 2, 27, 153);
  strip(0, 121, 128, 5, 26, 77);
  for (let x = 6; x < SIZE; x += 16) {
    strip(x, 2, 2, 3, 31, 139);
    strip(x, 122, 2, 3, 31, 137);
  }

  const albedo = new Uint8Array(pixels * 4);
  const normal = new Uint8Array(pixels * 4);
  const orm = new Uint8Array(pixels * 4);
  let seed = 1729;
  for (let i = 0; i < pixels; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const x = i % SIZE;
    const dx = height[x ? i - 1 : i + SIZE - 1] - height[x === SIZE - 1 ? i - SIZE + 1 : i + 1];
    const dy = height[(i - SIZE + pixels) % pixels] - height[(i + SIZE) % pixels];
    const z = height[i];
    const v = tone[i];
    const edge = dx || dy;
    const flake = edge && z >= 26 && (seed & 7) < 3;
    const grain = (seed >>> 28) - 8;
    const light = Math.max(6, v + grain + (flake ? 33 : 0) + Math.max(-27, Math.min(36, -dx - dy * 2)));
    const j = 4 * i;
    albedo[j] = v === 254 ? 165 : v === 253 ? 255 : light - 4;
    albedo[j + 1] = v === 254 ? 229 : v === 253 ? 161 : light;
    albedo[j + 2] = v === 254 ? 255 : v === 253 ? 65 : light + (flake ? 0 : 6);
    albedo[j + 3] = normal[j + 3] = orm[j + 3] = 255;
    const slope = 127 / Math.sqrt(dx * dx + dy * dy + 144);
    normal[j] = 128 + dx * slope;
    normal[j + 1] = 128 + dy * slope;
    normal[j + 2] = 128 + 12 * slope;
    orm[j] = z < 19 ? 174 : 255;
    orm[j + 1] = (flake || v > 145 ? 101 : z < 20 ? 223 : 182) + grain * 2;
    orm[j + 2] = flake ? 245 : z >= 29 ? 98 : 155;
  }
  return { map: sheet(albedo, 'Breakwater', true), normal: sheet(normal, 'Relief'), orm: sheet(orm, 'ORM') };
}

// Called on the keyed local copy only. Reuse the exact map slots on each
// quality tier; no rim draws, variant programs or frame callbacks.
export function finishHeliosStationPlate(material, plate) {
  material.color.setHex(plate);
  applySteelMaps(material);
}

function applySteelMaps(material) {
  plating ??= makePlating();
  material.map = plating.map;
  if (material.normalMap) {
    material.normalMap = plating.normal;
    material.normalScale.set(0.82, Math.sign(material.normalScale.y) * 0.82);
  }
  if (material.aoMap) material.aoMap = plating.orm;
  if (material.roughnessMap) material.roughnessMap = plating.orm;
  if (material.metalnessMap) material.metalnessMap = plating.orm;
  material.roughness = material.roughnessMap ? 0.93 : 0.68;
  material.metalness = material.metalnessMap ? 0.72 : 0.32;
}

// The Candle Fleet in the same harbour is a memorial. Every lantern has a broad
// amber glass body, a separate thin luminous collar and six bronze cage ribs.
// Keep the strongest light at the collar so the 24 towers and the deliberately
// unlit 25th plinth resolve even when the camera is level with the parapet.
export const candleFleetFinish = Object.freeze({
  paint(material) {
    // Weathered steel on the ivory pylons, preserving the supplied paint variation.
    material.color.r *= 0.82;
    material.color.g *= 1.06;
    material.color.b *= 1.62;
    if (material.map) applySteelMaps(material);
    else material.color.multiplyScalar(0.14);
  },
  paint2(material) {
    material.color.multiplyScalar(1.42);
    if (material.map) applySteelMaps(material);
    else material.color.multiplyScalar(0.14);
  },
  stripe(material) {
    // Patinated bronze cage, plaques and course line. No light on the recovered recorder.
    material.metalness = 0.72;
    material.roughness = 0.49;
  },
  glow_warm(material) {
    material.color.multiplyScalar(0.09);
    material.emissiveIntensity *= 0.055;
    material.roughness = 0.28;
    material.metalness = 0.28;
  },
  glow_amber(material) {
    material.color.multiplyScalar(0.4);
    material.emissiveIntensity *= 0.38;
  },
});
