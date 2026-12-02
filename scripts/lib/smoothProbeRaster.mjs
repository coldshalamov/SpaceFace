import { normalizeWorldResolution, worldPixelRatio } from '../../src/render/worldResolution.js';

export function smoothProbeRaster(resolution) {
  const selected = normalizeWorldResolution(resolution);
  return selected === 720
    ? { resolution: selected, w: 1024, h: 576, dpr: 1.25 }
    : { resolution: selected, w: 1536, h: 864, dpr: 1.25 };
}

export function smoothProbeRasterMatches(config, target, override = null) {
  if (override !== null && (!Number.isFinite(override) || override < 0.5 || override > 2)) return false;
  const ratio = worldPixelRatio(target.w, target.h, target.dpr, target.resolution) * (override ?? 1);
  return config?.video?.resolution === target.resolution
    && config.renderScaleOverride === override
    && Number.isFinite(config.pixelRatio) && Math.abs(config.pixelRatio - ratio) < 0.001
    && config.canvas?.[0] === Math.floor(target.w * ratio)
    && config.canvas?.[1] === Math.floor(target.h * ratio);
}
