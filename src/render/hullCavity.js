// Two 3-bit visibility samples per character. Bake and draw use the same
// packed primitive order. A replaced mesh must never inherit the old creases.
export const CAVITY_DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';

export function cavityKey(position, matrix) {
  // The asset ID alone cannot distinguish LODs or repeated subassemblies.
  // Include the mounting transform and points along the vertex stream.
  let h = 0;
  const fold = v => { h = Math.imul(h ^ Math.round(v * 32767), 16777619); };
  for (const v of matrix.elements) fold(v);
  for (let i = 0; i < 9; i++) {
    const j = Math.floor((position.count - 1) * i / 8);
    fold(position.getX(j));
    fold(position.getY(j));
    fold(position.getZ(j));
  }
  return position.count + '.' + (h >>> 0).toString(36);
}
