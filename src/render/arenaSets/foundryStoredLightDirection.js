/** Adapt the bake's hall-local RGBA8 direction grid to the floor marks sampler. */
export function createFoundryStoredLightDirection(bake) {
  const {
    direction: bytes, directionWidth: width, directionHeight: height,
    minX, minZ, maxX, maxZ,
  } = bake ?? {};
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  if (!(bytes instanceof Uint8Array) || !Number.isInteger(width) || width <= 0
    || !Number.isInteger(height) || height <= 0 || bytes.length !== width * height * 4
    || !Number.isFinite(spanX) || spanX <= 0 || !Number.isFinite(spanZ) || spanZ <= 0) return null;

  const cellsPerX = width / spanX;
  const cellsPerZ = height / spanZ;
  return {
    sample(x, z, out) {
      const col = Math.min(width - 1, Math.max(0, Math.floor((x - minX) * cellsPerX)));
      const row = Math.min(height - 1, Math.max(0, Math.floor((z - minZ) * cellsPerZ)));
      const offset = (row * width + col) * 4;
      // Alpha describes the direction's validity. A dark cell or the exact lamp
      // center should not lay a directional cast shadow.
      const valid = bytes[offset + 3] === 255;
      out.awayX = valid ? bytes[offset] / 127.5 - 1 : 0;
      out.awayZ = valid ? bytes[offset + 1] / 127.5 - 1 : 0;
      out.strength = valid ? bytes[offset + 2] / 255 : 0;
      // Elevation is not baked. The floor marks sampler clamps this to its default shear.
      out.shear = 0;
      return out;
    },
  };
}
