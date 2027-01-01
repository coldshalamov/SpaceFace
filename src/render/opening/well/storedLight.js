import * as T from 'three';
import { bakeFoundryLight } from '../../arenaSets/foundryLightBake.js';
import { mergeStaticChunkGeometries } from '../../arenaSets/staticDeckGeometry.js';
import { cloneMaterialPreservingShaderHooks } from '../../materialClone.js';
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
  // The last rows encode exposure on vertical steel. Horizontal position
  // is the incoming fire, vertical position is the local work lamp.
  // Reserve one row for the cold shaft. Keep each complete casting
  // in one palette so interpolation cannot cross the atlas seam.
  const warm = 24, rows = warm+1;
  const atlas = new Uint8Array(width * (height + rows) * 4);
  atlas.set(layers);
  function bank(gain) {
    for (let j = 0; j < warm; j++) for (let i = 0; i < width; i++) {
      const o = 4 * (width * (height + j) + i);
      const bulb = 255 * j / (warm - 1), fire = 208 * gain * i / (width - 1);
      atlas[o] = Math.min(255, bulb + fire);
      atlas[o + 1] = bulb * .59 + fire * .24;
      atlas[o + 2] = bulb * .26 + fire * .044;
      atlas[o + 3] = 255;
    }
  }
  for (let i=0; i<width; i++) {
    const k = i/(width-1);
    atlas.set([226*k,255*k,239*k,255],4*(width*(height+warm)+i));
  }
  bank(1);
  const map = new T.DataTexture(atlas, width, height + rows);
  map.minFilter = map.magFilter = T.LinearFilter;
  map.channel = 1;
  map.needsUpdate = true;
  const chunks = new Map();
  for (const { geometry, material, rows } of batches.values()) {
    if (!chunks.has(material)) chunks.set(material, []);
    for (const [matrix, color, id, panel] of rows) chunks.get(material).push({ id, panel, geometry, matrix, material: { color } });
  }
  const lit = [];
  for (const [source, pieces] of chunks) {
    const g = mergeStaticChunkGeometries(pieces, true);
    const mat = cloneMaterialPreservingShaderHooks(source);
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
    // Alpha hash keeps opaque depth testing while a whole bank clears
    // the chase sightline. All banks still share one draw per finish.
    if (pieces.some(p => p.panel)) {
      const rgb = g.attributes.color;
      const rgba = new T.BufferAttribute(new Float32Array(rgb.count*4), 4);
      for (let i=0; i<rgb.count; i++) rgba.setXYZW(i, rgb.getX(i), rgb.getY(i), rgb.getZ(i), 1);
      g.setAttribute('color', rgba);
      mat.alphaHash = true;
      let offset = 0;
      for (const { panel, geometry } of pieces) {
        const count = geometry.attributes.position.count;
        panel?.ranges.push({ rgba, first: offset, count });
        offset += count;
      }
    }
    if (mat.isMeshBasicMaterial) continue;
    part.castShadow = part.receiveShadow = true;
    const { position, color, normal } = g.attributes;
    const uv = new T.BufferAttribute(new Float32Array(position.count * 2), 2);
    for (let i = 0; i < position.count; i++) {
      const u = (position.getX(i) + 224) / width, v = (position.getZ(i) + 544) / height;
      uv.setXY(i, u, Math.min(height - .5, v * height) / (height + rows));
      const x = T.MathUtils.clamp(Math.floor(u * width), 0, width - 1);
      const z = T.MathUtils.clamp(Math.floor(v * height), 0, height - 1);
      const offset = 4 * (z * width + x);
      const a = layers[offset + 3] / 255;
      const px = position.getX(i), py = position.getY(i), pz = position.getZ(i);
      if (py > -34 && (px / 190) ** 2 + ((pz + 325) / 160) ** 2 > .72) {
        const dx = 70 - px, dy = -6 - py, dz = -300 - pz;
        const d = Math.hypot(dx, dy, dz);
        const facing = Math.max(0, (normal.getX(i) * dx + normal.getY(i) * dy + normal.getZ(i) * dz) / d);
        // The lip of each landing catches the melt even above the reach
        // of the direct lamp. Leave broad upright faces at their old value.
        const seam = Math.abs((py + 1.7) / 8 - Math.round((py + 1.7) / 8)) < .002;
        const lip = pz < -390 && source === k.trim && seam && normal.getZ(i) > .35;
        const rim = lip ? .19 * (1 - T.MathUtils.smoothstep(py, 38, 70)) : 0;
        const fire = rim + facing * (1 - T.MathUtils.smoothstep(py, 3, 40)) / (1 + (d / 145) ** 2);
        uv.setXY(i, (.5 + fire * (width - 1)) / width,
          (height + .5 + layers[offset] / 255 * (warm - 1)) / (height + rows));
      }
      color.setXYZ(i, a * color.getX(i), a * color.getY(i), a * color.getZ(i));
    }
    let start = 0;
    const centre = new T.Vector3();
    for (const { geometry, matrix } of pieces) {
      const end = start + geometry.attributes.position.count;
      centre.setFromMatrixPosition(matrix);
      if (Math.hypot(centre.x+72, centre.z+472) < 51 && Math.abs(centre.y-14)<49) {
        for (let i=start; i<end; i++) {
          const x = (position.getX(i)+72)/47, z = (position.getZ(i)+472)/34;
          const y = (position.getY(i)-14)/44;
          const gain = .08 + .82*Math.exp(-1.45*(x*x+y*y+z*z));
          uv.setXY(i,(.5+gain*(width-1))/width,(height+warm+.5)/(height+rows));
        }
      }
      start = end;
    }
    g.setAttribute('uv1', uv);
    mat.lightMap = map;
    lit.push(mat);
  }
  let hot = true;
  return (site, now) => {
    const age = site.out ? now - site.out : 0;
    const gain = age > .85 && age < 3.85 ? 0 : 1;
    if (hot === !!site.out) {
      hot = !site.out;
      bank(hot ? 1 : 0);
      map.needsUpdate = true;
    }
    for (const mat of lit) mat.lightMapIntensity = gain * (7.2 + (hot ? .91 * Math.sin(2.35 * now) + .32 * Math.sin(4.12 * now) : 0));
  };
}
