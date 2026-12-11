// src/render/post/postChainPlan.js — the one per-preset post sizing table for the bloom route.
//
// Bloom pyramid, distortion and atmosphere targets used to size from the full drawing buffer, so
// the native-resolution flip (720 -> 1080 content) grew those passes 2.25x. The sizing itself lives
// with the other preset cost fields in core/videoSettingsDefaults.js (POST_CHAIN_SIZING, keyed
// 'standard' vs 'high'); this module expands it into one frozen row per preset id, resolved once
// at load from the preset and re-resolved only when the preset itself changes (a settings switch,
// never frame time). Unknown ids get Balanced (medium), matching qualityTierForPreset's fallback.
//
// Consumed by src/render/pipelineReadiness.js (pyramid first-level divisor, distortion divisor, scene-sample
// clamp, atmosphere scale cap) — search POST_CHAIN_BY_PRESET / planForPreset for the call sites.
import { postChainSizingForPreset } from '../../core/videoSettingsDefaults.js';

const PRESET_IDS = Object.freeze(['low', 'medium', 'high', 'igpu60', 'phone', 'integrated']);

export const POST_CHAIN_BY_PRESET = Object.freeze(Object.fromEntries(
  PRESET_IDS.map((preset) => {
    const sizing = postChainSizingForPreset(preset);
    return [preset, Object.freeze({
      preset,
      bloomFirstLevelDivisor: sizing.bloomFirstLevelDivisor,
      distortionDivisor: sizing.distortionDivisor,
      atmosphereScaleCap: sizing.atmosphereScaleCap,
      sceneSamples: sizing.sceneSamples,
    })];
  }),
));

/** The frozen plan row for a preset id; unknown ids fall back to Balanced. */
export function planForPreset(presetId) {
  return POST_CHAIN_BY_PRESET[presetId] ?? POST_CHAIN_BY_PRESET.medium;
}

/** The frozen plan row for a settings.video-shaped object (reads qualityPreset). */
export function planForVideo(video) {
  return planForPreset(video && typeof video === 'object' ? video.qualityPreset : undefined);
}
