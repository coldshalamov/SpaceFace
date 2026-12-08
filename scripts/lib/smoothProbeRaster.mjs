import { displayPixelRatio, normalizeWorldResolution } from '../../src/core/videoSettingsDefaults.js';

export function smoothProbeRaster(resolution) {
  const selected = normalizeWorldResolution(resolution);
  return selected === 720
    ? { resolution: selected, w: 1024, h: 576, dpr: 1.25 }
    : { resolution: selected, w: 1536, h: 864, dpr: 1.25 };
}

export function smoothProbeRasterMatches(config, target, override = null) {
  if (override !== null && (!Number.isFinite(override) || override < 0.5 || override > 2)) return false;
  // The drawing buffer is the display; both probe rasters are at most 1080p, so the Render resolution
  // draws the scene at the full buffer there.
  const ratio = displayPixelRatio(target.dpr) * (override ?? 1);
  return config?.video?.resolution === target.resolution
    && config.renderScaleOverride === override
    && Number.isFinite(config.pixelRatio) && Math.abs(config.pixelRatio - ratio) < 0.001
    && config.canvas?.[0] === Math.floor(target.w * ratio)
    && config.canvas?.[1] === Math.floor(target.h * ratio);
}

export function smoothProbeNative720Mismatch(config) {
  const gpu = config?.gpu;
  if (gpu?.software !== false || typeof gpu.renderer !== 'string'
      || !/\bANGLE\b.*\bIntel\b.*\b0x0*7d45\b.*\b(?:Direct3D11|D3D11)\b/i.test(gpu.renderer)) {
    return '720p reference requires native Intel 0x7D45 D3D11';
  }
  const { w, h, dpr } = smoothProbeRaster(720);
  const width = Math.floor(w * dpr);
  const height = Math.floor(h * dpr);
  if (config.drawingBuffer?.[0] !== width || config.drawingBuffer?.[1] !== height) {
    return `720p reference drawing buffer must be ${width}×${height}`;
  }
  if (config.worldRaster?.path !== 'bloom' || config.worldRaster.width !== width || config.worldRaster.height !== height) {
    return `720p reference active Bloom world raster must be ${width}×${height}`;
  }
  return null;
}
