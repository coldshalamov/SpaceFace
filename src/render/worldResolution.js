export const DEFAULT_WORLD_RESOLUTION = 720;

export function normalizeWorldResolution(value) {
  return value === 1080 || value === 'native' ? value : DEFAULT_WORLD_RESOLUTION;
}

export function worldPixelRatio(width, height, dpr, resolution) {
  const nativeRatio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const shortSide = Math.min(width, height);
  const target = normalizeWorldResolution(resolution);
  if (target === 'native' || !(shortSide > 0)) return nativeRatio;
  return Math.min(nativeRatio, target / shortSide);
}
