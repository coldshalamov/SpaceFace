import * as T from 'three';
import { bakeFoundryLight } from '../../arenaSets/foundryLightBake.js';
import { mergeStaticChunkGeometries } from '../../arenaSets/staticDeckGeometry.js';
import { mesh } from './kit.js';

// Bake only the stationary castings. Use the second UV set for irradiance
// so the machine trim can keep its own grain and island orientation.
export function storeLight(root, k, batches) {
  const { layers, width, height } = bakeFoundryLight({
    minX: -224, minZ: -544, maxX: 224, maxZ: 0, texelWu: 1,
    occluders: k.feet, feet: k.feet, lamps: k.lamps,
  });
  for (let i = 0; i < layers.length; i += 4) {
    const bulb = layers[i], fire = layers[i + 1];
    layers[i] = Math.min(255, bulb + fire);
    layers[i + 1] = .59 * bulb + .17 * fire;
    layers[i + 2] = .26 * bulb + .018 * fire;
  }
  const map = new T.DataTexture(layers, width, height);
  map.minFilter = map.magFilter = T.LinearFilter;
  map.channel = 1;
  map.needsUpdate = true;
  const chunks = new Map();
  for (const { geometry, material, rows } of batches.values()) {
    if (!chunks.has(material)) chunks.set(material, []);
    for (const [matrix, color, id] of rows) chunks.get(material).push({ id, geometry, matrix, material: { color } });
  }
  const lit = [];
  for (const [source, pieces] of chunks) {
    const g = mergeStaticChunkGeometries(pieces, true);
    const mat = source.clone();
    mat.vertexColors = true;
    const part = mesh(root, g, mat);
    // Keep the index spans of individual castings in the shared draw.
    const ranges = part.userData.tareParts = [];
    let first = 0;
    for (const { geometry, matrix, id } of pieces) {
      const count = geometry.index?.count ?? geometry.attributes.position.count;
      if (id) ranges.push({ id, first, count, matrix });
      first += count;
    }
    if (mat.isMeshBasicMaterial) continue;
    part.castShadow = part.receiveShadow = true;
    const { position, color } = g.attributes;
    const uv = new T.BufferAttribute(new Float32Array(position.count * 2), 2);
    for (let i = 0; i < position.count; i++) {
      const u = (position.getX(i) + 224) / width, v = (position.getZ(i) + 544) / height;
      uv.setXY(i, u, v);
      const x = T.MathUtils.clamp(Math.floor(u * width), 0, width - 1);
      const z = T.MathUtils.clamp(Math.floor(v * height), 0, height - 1);
      const a = layers[4 * (z * width + x) + 3] / 255;
      color.setXYZ(i, a * color.getX(i), a * color.getY(i), a * color.getZ(i));
    }
    g.setAttribute('uv1', uv);
    mat.lightMap = map;
    lit.push(mat);
  }
  return (site, now) => {
    const age = site.out ? now - site.out : 0;
    const gain = age > .85 && age < 3.85 ? 0 : 1;
    for (const mat of lit) mat.lightMapIntensity = gain * (7.2 + .54 * Math.sin(7.6 * now));
  };
}
