import { cloneMaterialPreservingShaderHooks } from '../../materialClone.js';
import { castings } from '../weigh/castings.js';
import { cellFront } from '../cabinet/rackParts.js';

// A roll number is 128 U units in Cabinet steel. Share the sources, including
// their relief and packed ORM, and give every map the same roll and scale.
export async function mill(kit) {
  const k = { ...kit };
  const stock = k.cells[0].material;
  function roll(number, repeat, tint) {
    const mat = cloneMaterialPreservingShaderHooks(stock);
    const maps = new Map();
    for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
      const src = stock[key];
      if (!maps.has(src)) {
        const tex = src.clone();
        tex.offset.x = 128 * number;
        tex.repeat.set(repeat, repeat * .5);
        maps.set(src, tex);
      }
      mat[key] = maps.get(src);
    }
    mat.color.setHex(tint);
    return mat;
  }
  k.trim = roll(1, 5, 0xe5ddd2);
  k.wall = roll(0, 3, 0xffefdf);
  k.dark = roll(4, 2, 0x938983);
  k.iron = roll(1, 3, 0xbeb3a6);
  k.yellow = roll(2, 2, 0xffe1b8);
  k.hatch = roll(7, 4, 0xab9c8d);
  await Promise.all(k.cells.map(async (front, i) => {
    front.near = await cellFront(k.steel, i);
  }));
  k.roadCast = await castings(stock);
  return k;
}
