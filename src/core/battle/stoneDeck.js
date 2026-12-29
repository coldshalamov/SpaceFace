import { PASSAGE_STONE_HULLS } from '../../data/passageStoneHulls.js';
import { stonePlanes } from '../physics/passageStone.js';

// A deck shot clips the same faces as stoneSweep at y=0. Project each
// half-space onto the deck, retaining the radius multiplier for sloping
// faces. One copy per mesh in this world's fixed outside block, filled on
// first use. No geometry in the save, per-row copies or per-shot JS calls.
const offsets = new Map();
let words = 0;
for (const [id, mesh] of Object.entries(PASSAGE_STONE_HULLS)) {
  offsets.set(id, words);
  words += 1 + 4 * mesh.tris.length / 3;
}
export const stoneWords = words;

export function stoneDeckOffset(world, id) {
  const o = world.o, base = o.length - stoneWords + offsets.get(id);
  if (o[base]) return base;
  const faces = stonePlanes(PASSAGE_STONE_HULLS[id]);
  for (let i = 0; i < faces.length; i += 4) {
    const x = faces[i], z = faces[i + 2], scale = 1 / Math.hypot(x, z);
    if (!Number.isFinite(scale)) throw new Error('Horizontal passage face in ' + id);
    const at = base + 1 + i;
    o[at] = x * scale;
    o[at + 1] = z * scale;
    o[at + 2] = faces[i + 3] * scale;
    o[at + 3] = scale;
  }
  o[base] = faces.length / 4;
  return base;
}
