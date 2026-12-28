// Local-space culling bounds for normalized VEC3 positions. The prepass can
// pack a strided accessor in the same walk. A workerless admission passes
// dense positions and needs no vertex-sized temporary either.
export function quantizedPositionBounds(source, count, stride = 3, offset = 0, packed = null) {
  const divisor = source instanceof Int16Array ? 32767 : source instanceof Uint16Array ? 65535
    : source instanceof Int8Array ? 127 : source instanceof Uint8Array ? 255 : 0;
  if (!divisor || !Number.isSafeInteger(count) || count < 0
      || !Number.isSafeInteger(stride) || stride < 3 || !Number.isSafeInteger(offset) || offset < 0
      || (packed && (!(packed instanceof source.constructor) || packed.length < count * 3))) return null;
  if (count === 0) return [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity, 0];
  if (offset + (count - 1) * stride + 3 > source.length) return null;

  // Normalization is monotone, including the two signed codes mapping to -1.
  // Scan in integer space, then use Three's division and rounding order for
  // the center and every distance (scaling a raw radius can underestimate).
  let x0 = Infinity, y0 = Infinity, z0 = Infinity;
  let x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0, j = offset; i < count; i++, j += stride) {
    const x = source[j], y = source[j + 1], z = source[j + 2];
    if (packed) {
      packed[3 * i] = x;
      packed[3 * i + 1] = y;
      packed[3 * i + 2] = z;
    }
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  const bounds = [x0, y0, z0, x1, y1, z1];
  for (let i = 0; i < 6; i++) bounds[i] = Math.max(bounds[i] / divisor, -1);
  const cx = (bounds[0] + bounds[3]) * 0.5;
  const cy = (bounds[1] + bounds[4]) * 0.5;
  const cz = (bounds[2] + bounds[5]) * 0.5;
  const a = packed || source;
  let maxRadiusSq = 0;
  for (let i = 0, j = packed ? 0 : offset; i < count; i++, j += packed ? 3 : stride) {
    const dx = Math.max(a[j] / divisor, -1) - cx;
    const dy = Math.max(a[j + 1] / divisor, -1) - cy;
    const dz = Math.max(a[j + 2] / divisor, -1) - cz;
    const d = dx * dx + dy * dy + dz * dz;
    if (d > maxRadiusSq) maxRadiusSq = d;
  }
  bounds.push(Math.sqrt(maxRadiusSq));
  return bounds;
}
