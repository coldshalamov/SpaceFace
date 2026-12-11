// Shared bloom kernels, post presentation, and scene pipeline readiness used by SpaceRenderGraph.
// Render targets remain linear until the graph composite performs the final sRGB encode.
import * as THREE from 'three';
import { canonicalizeObjectSurfaceProgramKeys } from './illustratedSurface.js';
import { isRetiredRigidOpaqueBatch } from './rigidOpaqueBatch.js';
import { materialTextureFault } from './residencyManager.js';
import { currentResidencyContextGeneration } from './residencyManager.js';
import {
  LEAN_PASS_OFFSCREEN,
  leanDrawProven,
  leanPassKind,
  leanPassesEnabled,
  noteGuardedDraw,
  noteLeanDraw,
  noteLeanPass,
  proveAfterCleanDraw,
} from './leanDrawProof.js';
import { postTaskAtBackgroundPriorityBounded } from './compilePresentSlice.js';
import { makeGpuQueuePacer } from './gpuQueuePace.js';
import {
  SLOW_TIME_POST_GLSL,
} from './post/compositeSlowTime.js';
import {
  orientationDetachedHoldActive,
  orientationHoldHidesDrawable,
  detachedGeometryUploadPending,
  detachStaticImageTexturesForMaterial,
  packageDetachSerialNow,
  preparePresentedDraw,
  presentedDetachDrawsArmed,
  queuePresentedDetachRehydrate,
} from './packageCpuDetach.js';

const BALANCED_BLOOM_MAX_LEVELS = 2;
// The `bloomLevels` setting is a quality tier (1 = tight glow only, 2 = the full halo), not a
// target count. Tier 2 builds this many pyramid levels (1/2, 1/4, 1/8, 1/16): the two deep levels
// together cover 1/51 of the scene's pixels, and they are what turns a lit strip into neon — a
// light that spills tens of pixels, not two.
const BLOOM_WIDE_PYRAMID_LEVELS = 4;
export const BLOOM_KNEE = 0.10;

export function bloomLevelCountForSize(width, height, tier) {
  if ((width >> 1) < 320 || (height >> 1) < 180) return 1;
  return tier >= 2 ? BLOOM_WIDE_PYRAMID_LEVELS : 1;
}
// A scene pass slower than this is a brick, not a frame. 200 ms is ~12 dropped frames at 60 Hz —
// far past anything ordinary rendering explains, so it never fires in healthy play.


export const POST_GRAIN_FPS = 12;
// Owner 2026-10-27: bloom was blurring the edges of ordinary lit geometry ("blurry where it
// shouldn't be"). The discipline moved into the pipeline itself: a lower strength, a much sharper
// bright-pass knee, and quieter mid/wide halo weights, so only genuinely emissive HDR (>1.0)
// sources — engine cores, lamps, shots — radiate while lit paint (ceiling 0.74) and sky bodies
// stay crisp. Per-sector profiles keep their at-or-above-baseline contract.
export const DEFAULT_BLOOM_STRENGTH = 0.40;
export const DEFAULT_POST_PRESENTATION = Object.freeze({ grain: 0, vignette: 0, grade: 0, toe: 0 });
// A linear-space toe of 0.020 encoded to an RGB floor around byte 35-42, not the documented
// perceptual target around byte 12. This calibrated value lands at roughly 11/12/14 after sRGB and
// retains the deliberately cool space-black bias without laying a grey-blue veil over the frame.
export const DEFAULT_CINEMATIC_TOE = 0.0039;
export const POST_TOE_TINT = Object.freeze([0.82, 0.92, 1.15]);
// Static one-LSB triangular dither in the final sRGB encode, gated off exact black so the void
// stays exactly 0.
export const POST_DITHER_LSB = 1.0;

// Contrast is normally evaluated with the authored pow() path. The LUT is an opt-in experiment
// for the measured composite hotspot: it stores the already-squared sigmoid in two normalized
// 8-bit channels, giving a portable 16-bit scalar on WebGL2 without changing any look parameter.
// Keep the table size fixed because the shader's texel-center mapping is part of the format.
export const CONTRAST_LUT_SIZE = 1024;
export const CONTRAST_LUT_FORMAT = 'rg8-linear-16bit';

export function contrastShapedSquared(value, contrast) {
  const v = Math.max(0, Math.min(1, Number(value) || 0));
  const c = Number.isFinite(Number(contrast)) ? Number(contrast) : 1;
  const rise = v ** c;
  const fall = (1 - v) ** c;
  const shaped = rise / Math.max(rise + fall, 0.00001);
  return shaped * shaped;
}

function writeContrastLutData(contrast, data) {
  if (!(data instanceof Uint8Array) || data.length !== CONTRAST_LUT_SIZE * 2) {
    throw new TypeError('contrast LUT data must be a 1024-entry RG8 Uint8Array');
  }
  for (let i = 0; i < CONTRAST_LUT_SIZE; i++) {
    const quantized = Math.max(0, Math.min(65535, Math.round(
      contrastShapedSquared(i / (CONTRAST_LUT_SIZE - 1), contrast) * 65535,
    )));
    data[i * 2] = Math.floor(quantized / 256);
    data[i * 2 + 1] = quantized % 256;
  }
  return data;
}

/** Build the opt-in contrast LUT's exact RG8 payload without touching Three or a renderer. */
export function buildContrastLutData(contrast) {
  return writeContrastLutData(contrast, new Uint8Array(CONTRAST_LUT_SIZE * 2));
}

/** CPU reference for the shader's texel-center/linear-filter lookup, used by focused tests. */
export function sampleContrastLutData(data, value) {
  if (!(data instanceof Uint8Array) || data.length !== CONTRAST_LUT_SIZE * 2) {
    throw new TypeError('contrast LUT data must be a 1024-entry RG8 Uint8Array');
  }
  const x = Math.max(0, Math.min(1, Number(value) || 0)) * (CONTRAST_LUT_SIZE - 1);
  const lo = Math.floor(x);
  const hi = Math.min(CONTRAST_LUT_SIZE - 1, lo + 1);
  const t = x - lo;
  const decode = (index) => (data[index * 2] * 256 + data[index * 2 + 1]) / 65535;
  return decode(lo) * (1 - t) + decode(hi) * t;
}



// Packed HDR is deliberately an experiment rather than a quality setting. R11F_G11F_B10F has
// no alpha and less mantissa precision than HalfFloat, so the normal route remains RGBA16F until
// a native timer/picture comparison accepts the requested mode. The switch is local to this
// compositor and never changes the persisted video settings.
export const PACKED_HDR_MODE = Object.freeze({ OFF: 'off', PYRAMID: 'pyramid', ALL: 'all' });

export function normalizePackedHdrMode(value) {
  if (value === true) return PACKED_HDR_MODE.PYRAMID;
  if (value === false || value == null) return PACKED_HDR_MODE.OFF;
  const mode = String(value).trim().toLowerCase();
  if (mode === PACKED_HDR_MODE.ALL || mode === 'all-color-targets') return PACKED_HDR_MODE.ALL;
  if (mode === PACKED_HDR_MODE.PYRAMID || mode === 'pyramid-only') return PACKED_HDR_MODE.PYRAMID;
  return PACKED_HDR_MODE.OFF;
}

export function packedHdrTargetOptions(mode, depthBuffer = false) {
  const packed = normalizePackedHdrMode(mode) !== PACKED_HDR_MODE.OFF;
  return {
    format: packed ? THREE.RGBFormat : THREE.RGBAFormat,
    type: packed ? THREE.UnsignedInt101111Type : THREE.HalfFloatType,
    magFilter: THREE.LinearFilter,
    minFilter: THREE.LinearFilter,
    depthBuffer: !!depthBuffer,
    stencilBuffer: false,
  };
}

function packedHdrProbeFailure(reason, framebufferStatus = null) {
  return {
    supported: false,
    reason,
    framebufferStatus,
  };
}

/**
 * Probe the exact target format through Three's target setup and a real FBO completeness check.
 * This is called only when the opt-in experiment is requested or after context restoration.
 */
export function probePackedHdrCapability(renderer) {
  const capabilities = renderer && renderer.capabilities;
  if (!capabilities || capabilities.isWebGL2 !== true) {
    return packedHdrProbeFailure('webgl2-required');
  }
  const gl = typeof renderer.getContext === 'function' ? renderer.getContext() : null;
  if (!gl || typeof gl.getExtension !== 'function') {
    return packedHdrProbeFailure('webgl-context-unavailable');
  }
  if (typeof gl.isContextLost === 'function' && gl.isContextLost()) {
    return packedHdrProbeFailure('context-lost');
  }
  let extension = null;
  try { extension = gl.getExtension('EXT_color_buffer_float'); } catch (_) { extension = null; }
  if (!extension) return packedHdrProbeFailure('ext-color-buffer-float-required');
  if (typeof renderer.initRenderTarget !== 'function' || typeof renderer.setRenderTarget !== 'function') {
    return packedHdrProbeFailure('render-target-probe-unavailable');
  }
  if (typeof gl.checkFramebufferStatus !== 'function'
      || !Number.isFinite(Number(gl.FRAMEBUFFER))
      || !Number.isFinite(Number(gl.FRAMEBUFFER_COMPLETE))) {
    return packedHdrProbeFailure('framebuffer-status-unavailable');
  }

  const previousTarget = typeof renderer.getRenderTarget === 'function'
    ? renderer.getRenderTarget()
    : null;
  const target = new THREE.WebGLRenderTarget(1, 1, packedHdrTargetOptions(PACKED_HDR_MODE.PYRAMID));
  try {
    renderer.initRenderTarget(target);
    renderer.setRenderTarget(target);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      return packedHdrProbeFailure(`framebuffer-incomplete:${status}`, status);
    }
    return { supported: true, reason: 'framebuffer-complete', framebufferStatus: status };
  } catch (_) {
    return packedHdrProbeFailure('target-probe-threw');
  } finally {
    try { renderer.setRenderTarget(previousTarget || null); } catch (_) {}
    target.dispose();
  }
}

export function resolvePostSceneSampleCount(renderer, request, planMax, targetOptions) {
  const caps = renderer.capabilities;
  const samples = Math.min(Math.max(0, request | 0), planMax ?? Infinity, caps?.maxSamples ?? 0);
  if (!(samples > 0) || caps?.isWebGL2 !== true) return 0;
  const gl = renderer.getContext?.();
  if (!gl || typeof gl.checkFramebufferStatus !== 'function'
      || !Number.isFinite(gl.FRAMEBUFFER) || !Number.isFinite(gl.FRAMEBUFFER_COMPLETE)
      || typeof renderer.initRenderTarget !== 'function'
      || typeof renderer.setRenderTarget !== 'function'
      || typeof renderer.getRenderTarget !== 'function') return 0;

  // Prove the selected color format with depth and the same sample count as the live target.
  const previousTarget = renderer.getRenderTarget();
  const target = new THREE.WebGLRenderTarget(4, 4, { ...targetOptions, samples });
  try {
    renderer.initRenderTarget(target);
    renderer.setRenderTarget(target);
    return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE ? samples : 0;
  } catch (_) {
    return 0;
  } finally {
    try { renderer.setRenderTarget(previousTarget || null); } catch (_) {}
    target.dispose();
  }
}

function linearToSrgbChannel(value) {
  const c = Math.max(0, Number(value) || 0);
  return c <= 0.0031308 ? c * 12.92 : 1.055 * (c ** (1 / 2.4)) - 0.055;
}

/** Pure calibration seam used by focused tests and capture tooling. */
export function resolvePostToeFloorSrgb(toe = DEFAULT_CINEMATIC_TOE) {
  const amount = Math.max(0, Math.min(0.06, Number(toe) || 0));
  return POST_TOE_TINT.map((channel) => linearToSrgbChannel(channel * amount));
}

// Both post routes interpolate this exact block into their composite shader. Exposure, tone mapping,
// grade, toe, vignette, grain, and encoding are deliberately one implementation so route parity can
// be claimed when AO and bloom are neutralized. Grade and vignette are multiplicative, so black stays
// black until the one explicit, calibrated toe operation.
//
// The uLook* uniforms are the Look (src/data/lookMoods.js, owned at runtime by look.js). The block
// declares them itself so both routes stay one implementation; each composite material attaches
// the shared objects with LOOK_POST_UNIFORMS.
export const SPACE_POST_PRESENTATION_GLSL = /* glsl */`
  uniform vec3 uLookShadowTint;     // split-tone multiplier for dark pixels
  uniform vec3 uLookHighlightTint;  // split-tone multiplier for bright pixels
  uniform vec3 uLookBloomTint;      // colour of bloom spill
  uniform vec3 uLookVignetteTint;   // corner colour at full vignette
  uniform float uLookContrast;      // sigmoid contrast around mid-grey (1 = none)
  uniform float uLookSaturation;    // global saturation (1 = none)
  uniform float uLookVibrance;      // extra saturation for muted colours only
  uniform float uLookInk;           // painted-edge deposit and value steps (0 = clean)
  uniform float uLookToneNeutral;   // 0 = ACES fit, 1 = Khronos PBR Neutral (LOOK-04)
  ${SLOW_TIME_POST_GLSL}

  // Edge resolve + wet-ink finish, fused into the existing composite. The scene target is
  // single-sampled by design, so this is where post-AA lives: a Lottes-style tap resolve that
  // blends only along detected contrast edges, leaving flat fields, authored texture interior,
  // and pinprick stars single-sampled. The same diagonal taps then feed the pigment deposit —
  // a dark seam pools into the painted side of an edge. The deposit reads the resolved luma and
  // the fixed neighbourhood range, where the old fwidth(y) term re-derived gradient energy per
  // pixel per frame and pooled/unpooled under any subpixel drift (the "congealing clumps" the
  // owner reported 2026-09-21). Bright cores stay unfiltered.
  vec3 sampleSpaceIllustratedSceneBounded(sampler2D sceneTexture, vec2 uv, vec2 uvMax, out float outEdgeDetail) {
    vec2 texel = 1.0 / vec2(textureSize(sceneTexture, 0));
    vec2 hi = max(uvMax - texel * 0.5, vec2(0.0));
    vec3 c = texture2D(sceneTexture, clamp(uv, vec2(0.0), hi)).rgb;
    vec3 rgbNW = texture2D(sceneTexture, clamp(uv + texel * vec2(-1.0, 1.0), vec2(0.0), hi)).rgb;
    vec3 rgbNE = texture2D(sceneTexture, clamp(uv + texel, vec2(0.0), hi)).rgb;
    vec3 rgbSW = texture2D(sceneTexture, clamp(uv - texel, vec2(0.0), hi)).rgb;
    vec3 rgbSE = texture2D(sceneTexture, clamp(uv + texel * vec2(1.0, -1.0), vec2(0.0), hi)).rgb;
    float lumaNW = dot(rgbNW, vec3(0.2126, 0.7152, 0.0722));
    float lumaNE = dot(rgbNE, vec3(0.2126, 0.7152, 0.0722));
    float lumaSW = dot(rgbSW, vec3(0.2126, 0.7152, 0.0722));
    float lumaSE = dot(rgbSE, vec3(0.2126, 0.7152, 0.0722));
    float lumaM = dot(c, vec3(0.2126, 0.7152, 0.0722));
    outEdgeDetail = clamp(lumaM - 0.25 * (lumaNW + lumaNE + lumaSW + lumaSE), -0.35, 0.35);
    float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
    float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));
    float contrast = lumaMax - lumaMin;
    vec3 resolved = c;
    // Only a real local contrast earns the extra taps; the scale-relative gate keeps dim hull
    // edges eligible while HDR brights skip (bloom already softens them). Owner complaint —
    // edges read smeared, not drawn: the gate firmed up so faint gradients keep their authored
    // pixel, and the resolve span tightened from ±8 to ±6 texels so a real edge still resolves
    // but no longer reaches as far along itself.
    if (contrast > max(0.016, lumaMax * 0.12)) {
      vec2 dir = vec2(
        -((lumaNW + lumaNE) - (lumaSW + lumaSE)),
        ((lumaNW + lumaSW) - (lumaNE + lumaSE)));
      float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * 0.03125, 0.0078125);
      float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
      dir = clamp(dir * rcpDirMin, -6.0, 6.0) * texel;
      vec3 rgbA = 0.5 * (
        texture2D(sceneTexture, clamp(uv + dir * (1.0 / 3.0 - 0.5), vec2(0.0), hi)).rgb +
        texture2D(sceneTexture, clamp(uv + dir * (2.0 / 3.0 - 0.5), vec2(0.0), hi)).rgb);
      vec3 rgbB = rgbA * 0.5 + 0.25 * (
        texture2D(sceneTexture, clamp(uv + dir * -0.5, vec2(0.0), hi)).rgb +
        texture2D(sceneTexture, clamp(uv + dir * 0.5, vec2(0.0), hi)).rgb);
      float lumaB = dot(rgbB, vec3(0.2126, 0.7152, 0.0722));
      resolved = (lumaB < lumaMin || lumaB > lumaMax) ? rgbA : rgbB;
    }
    float y = dot(resolved, vec3(0.2126, 0.7152, 0.0722));
    float solid = smoothstep(0.008, 0.045, y) * (1.0 - smoothstep(0.8, 1.8, y));
    if (solid < 0.002) return resolved;
    float ink = smoothstep(0.28, 0.85, contrast / (0.08 + y));
    vec4 neighbours = vec4(lumaNW, lumaSE, lumaNE, lumaSW);
    vec4 shadows = smoothstep(vec4(0.16), vec4(0.58), (vec4(y) - neighbours) / (0.035 + y));
    float pool = dot(shadows, vec4(0.25));
    // Deposit eased back with the resolve trim: the ink still pools on the painted side of a
    // hard edge, just no longer as deep a seam over already-soft bloom spill.
    float deposit = uLookInk * solid * clamp(ink * 0.15 + pool * 0.40, 0.0, 0.46);
    return resolved * mix(vec3(1.0), vec3(0.40, 0.34, 0.62), deposit);
  }

  vec3 sampleSpaceIllustratedScene(sampler2D sceneTexture, vec2 uv) {
    float unusedDetail = 0.0;
    return sampleSpaceIllustratedSceneBounded(sceneTexture, uv, vec2(1.0), unusedDetail);
  }

  vec3 spaceAcesFilmic(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  // Khronos PBR Neutral (2024): linear below the compression start, hue-preserving highlight roll-off.
  vec3 spacePbrNeutral(vec3 color) {
    const float startCompression = 0.8 - 0.04;
    const float desaturation = 0.15;
    float x = min(color.r, min(color.g, color.b));
    float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
    color -= offset;
    float peak = max(color.r, max(color.g, color.b));
    if (peak < startCompression) return color;
    const float d = 1.0 - startCompression;
    float newPeak = 1.0 - d * d / (peak + d - startCompression);
    color *= newPeak / peak;
    float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
    return mix(color, newPeak * vec3(1.0), g);
  }

  vec3 spaceLinearToSrgb(vec3 c) {
    vec3 safe = max(c, vec3(0.0));
    return mix(1.055 * pow(safe, vec3(1.0 / 2.4)) - vec3(0.055),
      safe * 12.92, step(safe, vec3(0.0031308)));
  }

  // Compress luminous colour as a ratio, rather than clipping R/G/B independently to white.
  // Neutral hot cores stay neutral; blue plasma, amber sparks and violet fields retain pigment.
  vec3 spaceRadianceShoulder(vec3 radiance) {
    float peak = max(radiance.r, max(radiance.g, radiance.b));
    return radiance * (spaceAcesFilmic(vec3(peak)).r / max(peak, 0.00001));
  }

  float spaceGrainNoise(vec2 p) {
    return fract(52.9829189 * fract(0.06711056 * p.x + 0.00583715 * p.y));
  }

#ifdef SF_CONTRAST_LUT
  uniform sampler2D tLookContrastLut;

  float spaceContrastShapedSquared(float value) {
    // The CPU table stores a 16-bit scalar as RG8. Sampling at texel centers makes the
    // endpoints exact and lets the hardware's linear filter interpolate only between adjacent
    // authored samples. The decode is deliberately explicit: no sRGB conversion or gamma belongs
    // on this data texture.
    float x = clamp(value, 0.0, 1.0);
    vec2 packed = texture2D(tLookContrastLut,
      vec2((x * 1023.0 + 0.5) / 1024.0, 0.5)).rg;
    return ((packed.r * 255.0) * 256.0 + packed.g * 255.0) / 65535.0;
  }
#else
  float spaceContrastShapedSquared(float value) {
    // Factor the two powers by the larger base. The ratio stays in [0,1], including exact
    // black/white, so one power gives the same sigmoid without an overflowing endpoint.
    // All authored moods/transitions are inside this range; their denominator is >=0.5,
    // safely above the original floor. Unusual live tuning keeps that floor below.
    if (uLookContrast >= 0.5 && uLookContrast <= 2.0) {
      float complement = 1.0 - value;
      float ratio = pow(min(value, complement) / max(value, complement), uLookContrast);
      float shaped = (value < 0.5 ? ratio : 1.0) / (1.0 + ratio);
      return shaped * shaped;
    }
    float rise = pow(value, uLookContrast);
    float fall = pow(1.0 - value, uLookContrast);
    float shaped = rise / max(rise + fall, 0.00001);
    return shaped * shaped;
  }
#endif

  vec3 applySpacePostPresentation(
    vec3 color,
    vec2 uv,
    float gradeAmount,
    float toeAmount,
    float vignetteAmount
  ) {
    vec3 c = max(color, vec3(0.0));
    if (gradeAmount > 0.001) {
      // Split tone: the mood's shadow hue under its highlight hue. gradeAmount is how hard the
      // sector wears it.
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      vec3 graded = c * mix(uLookShadowTint, uLookHighlightTint, smoothstep(0.10, 0.60, luma));
      c = mix(c, graded, gradeAmount);
      // Contrast: a sigmoid in perceptual value that pins black and white, applied as a luma
      // ratio so hue survives. The clamp is load-bearing: bloom can push luma past 1, and
      // pow() of the negative (1 - value) is NaN.
      float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float value = sqrt(clamp(y, 0.0, 1.0));
      float shapedSquared = spaceContrastShapedSquared(value);
      c *= (y > 0.00001 ? min(shapedSquared / y, 4.0) : 1.0);
      // Saturation, plus vibrance that lifts muted colours more than ones already at full chroma.
      // Luma is recomputed after the contrast step and the result clamped: a dark saturated
      // pixel pushed negative would poison the sRGB encode.
      float peak = max(c.r, max(c.g, c.b));
      float chroma = peak > 0.00001 ? (peak - min(c.r, min(c.g, c.b))) / peak : 0.0;
      float satY = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = max(mix(vec3(satY), c, uLookSaturation * (1.0 + uLookVibrance * (1.0 - chroma))), vec3(0.0));
    }
    if (toeAmount > 0.0001) {
      float toeLuma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float shadowMask = 1.0 - smoothstep(0.0, 0.22, toeLuma);
      c += vec3(${POST_TOE_TINT.join(', ')}) * toeAmount * shadowMask;
    }
    float vigAmount = min(1.0, vignetteAmount + uSlowTime * 0.45);
    c = applySlowTimeColour(c);
    if (vigAmount > 0.001) {
      vec2 d = uv - vec2(0.5);
      float dist = dot(d, d) * 2.2;
      // Falloff stays out of the mid-frame (playable space reads clean) and spends the mood
      // only in the outer corners: darkening begins ~85% of the way to the edge.
      float vig = 1.0 - smoothstep(0.40, 0.95, dist);
      c *= mix(vec3(1.0), mix(uLookVignetteTint, vec3(1.0), vig), vigAmount);
    }
    return c;
  }

  vec3 composeSpacePostPresentation(
    vec3 scene,
    vec3 bloom,
    vec2 uv,
    vec2 fragCoord,
    float exposure,
    float acesAmount,
    float gradeAmount,
    float toeAmount,
    float vignetteAmount,
    float grainAmount,
    float grainFrame
  ) {
    vec3 spill = max(bloom, vec3(0.0)) * uLookBloomTint;
    vec3 hdr = (max(scene, vec3(0.0)) + spill) * exposure;
    // The house curve is PBR Neutral (toneNeutral 1); the ACES fit + shoulder are only evaluated
    // when a mood blends toward them. The branch is uniform for the whole draw.
    float toneNeutral = clamp(uLookToneNeutral, 0.0, 1.0);
    vec3 filmic;
    if (toneNeutral >= 1.0) {
      filmic = clamp(spacePbrNeutral(hdr), 0.0, 1.0);
    } else {
      filmic = spaceAcesFilmic(hdr);
      float peak = max(hdr.r, max(hdr.g, hdr.b));
      if (peak > 0.65) {
        filmic = mix(filmic, spaceRadianceShoulder(hdr),
          0.55 * smoothstep(0.65, 2.5, peak));
      }
      if (toneNeutral > 0.0) filmic = mix(filmic, clamp(spacePbrNeutral(hdr), 0.0, 1.0), toneNeutral);
    }
    vec3 color = mix(clamp(hdr, 0.0, 1.0), filmic, acesAmount);
    // Broad perceptual value steps unify photographed sky and authored 3D. Blend the
    // shoulders so movement does not turn into flickering hard posterization.
    float inkY = dot(color, vec3(0.2126, 0.7152, 0.0722));
    float inkValue = sqrt(max(inkY, 0.0));
    float inkStep = inkValue * 7.0;
    float inkBand = (floor(inkStep) + smoothstep(0.28, 0.72, fract(inkStep))) / 7.0;
    // The surface shader owns strong bands. A softer screen finish preserves painted skies,
    // thin markings and moving highlights rather than quantizing those a second time.
    float inkMix = 0.24 * uLookInk * smoothstep(0.035, 0.12, inkValue);
    float inkPaint = mix(inkValue, inkBand, inkMix);
    color *= (inkY > 0.00001 ? inkPaint * inkPaint / inkY : 1.0);
    color = applySpacePostPresentation(color,
      uv, gradeAmount, toeAmount, vignetteAmount);
    vec3 srgb = spaceLinearToSrgb(color);
    if (grainAmount > 0.001) {
      float luma = dot(srgb, vec3(0.2126, 0.7152, 0.0722));
      vec2 grainCell = fragCoord * 0.5 + vec2(grainFrame * 17.0, grainFrame * 31.0);
      float noise = spaceGrainNoise(grainCell) - 0.5;
      srgb += noise * grainAmount * (0.25 + 0.75 * (1.0 - luma)) * 0.10;
    }
    ${POST_DITHER_LSB > 0.0001 ? /* glsl */`
    // Static 1-LSB triangular dither ahead of the 8-bit encode; the step() gate keeps exact
    // black exactly black. fract() of a positive value is already in [0, 1), so the clamp never
    // bites on conformant fp32; it is a saturate on the subtract and only exists so an odd driver
    // cannot turn sqrt of a hair under zero into a NaN across the whole frame.
    float sfDitherN = spaceGrainNoise(fragCoord) * 2.0 - 1.0;
    float sfDither = sign(sfDitherN) * (1.0 - sqrt(clamp(1.0 - abs(sfDitherN), 0.0, 1.0)));
    srgb += vec3(sfDither * ${(POST_DITHER_LSB / 255).toFixed(8)}) * step(vec3(0.5 / 255.0), srgb);
    ` : ''}
    return clamp(srgb, 0.0, 1.0);
  }
`;

/**
 * Resolve the player's bloom controls and an authored sector post profile into the exact values
 * consumed by both post-processors. Pure and allocation-only: callers may use it in tests and on
 * settings/sector transitions without needing a renderer or mutating either input.
 */
export function resolveEffectiveSectorPost(video = {}, sectorPost = null, fallbacks = {}) {
  const settings = video && typeof video === 'object' ? video : {};
  const post = sectorPost && typeof sectorPost === 'object' ? sectorPost : {};
  const defaults = fallbacks && typeof fallbacks === 'object' ? fallbacks : {};

  const fallbackStrength = Number.isFinite(defaults.bloomStrength)
    ? Math.max(0, Math.min(1, defaults.bloomStrength))
    : DEFAULT_BLOOM_STRENGTH;
  let bloomStrength = Number.isFinite(settings.bloomStrength)
    ? settings.bloomStrength
    : fallbackStrength;
  // Legacy profiles used a 0..2 slider. Fold them onto the current 0..1 contract exactly once.
  if (bloomStrength > 1) bloomStrength *= 0.5;
  bloomStrength = Math.max(0, Math.min(1, bloomStrength));

  const rawScale = Number(post.bloomStrengthScale);
  const strengthScale = post.bloomStrengthScale != null && Number.isFinite(rawScale) && rawScale >= 0
    ? rawScale
    : 1;
  const fallbackThreshold = Number.isFinite(defaults.bloomThreshold) ? defaults.bloomThreshold : 1;
  const bloomThreshold = Number.isFinite(settings.bloomThreshold)
    ? settings.bloomThreshold
    : fallbackThreshold;
  const rawBias = Number(post.bloomThresholdBias);
  const thresholdBias = post.bloomThresholdBias != null && Number.isFinite(rawBias) ? rawBias : 0;

  const playerExposure = Number.isFinite(settings.exposure) ? settings.exposure : undefined;
  const sectorExposure = finiteNumber(post.exposure);
  const fallbackExposure = finiteNumber(defaults.exposure);
  const presentation = (key) => {
    const authored = finiteNumber(post[key]);
    if (authored !== undefined) return authored;
    const player = finiteNumber(settings[key]);
    if (player !== undefined) return player;
    return finiteNumber(defaults[key]);
  };

  // postFx is an opt-in kill switch for grade/vignette/grain (integrated preset). Default
  // remains on so the shipped picture is unchanged unless the player picks that preset.
  const postFx = settings.postFx !== false;
  const grade = postFx ? presentation('grade') : 0;
  const vignette = postFx ? presentation('vignette') : 0;
  const toe = postFx ? presentation('toe') : 0;
  const grain = postFx ? presentation('grain') : 0;

  return {
    bloom: typeof settings.bloom === 'boolean' ? settings.bloom : defaults.bloom,
    bloomStrength: Math.max(0, Math.min(1, bloomStrength * strengthScale)),
    bloomThreshold: Math.max(0, bloomThreshold + thresholdBias),
    bloomLevels: Number.isFinite(settings.bloomLevels)
      ? Math.max(1, Math.min(BALANCED_BLOOM_MAX_LEVELS, settings.bloomLevels | 0))
      : BALANCED_BLOOM_MAX_LEVELS,
    exposure: playerExposure !== undefined
      ? playerExposure
      : (sectorExposure !== undefined ? sectorExposure : fallbackExposure),
    acesToneMapping: settings.acesToneMapping !== false,
    postFx,
    sharpen: settings.sharpen === true,
    grade,
    vignette,
    toe,
    grain,
  };
}

/** The authored post defaults shared by the window and worker scene owners. */
export function resolveAuthoredSectorPost(normalizedVideo, sectorPost, budgetQuality) {
  return resolveEffectiveSectorPost(normalizedVideo, sectorPost, {
    grade: 0.45,
    toe: DEFAULT_CINEMATIC_TOE,
    vignette: 0.12,
    grain: budgetQuality ? 0 : 0.03,
  });
}

export function resolvePostPresentation(options = {}) {
  return Object.freeze({
    grain: clamp01(options.grain, DEFAULT_POST_PRESENTATION.grain),
    vignette: clamp01(options.vignette, DEFAULT_POST_PRESENTATION.vignette),
    grade: clamp01(options.grade, DEFAULT_POST_PRESENTATION.grade),
    toe: clampRange(options.toe, DEFAULT_POST_PRESENTATION.toe, 0, 0.06),
  });
}

function clamp01(value, fallback) {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;
}

function clampRange(value, fallback, lo, hi) {
  return Number.isFinite(value) ? Math.max(lo, Math.min(hi, value)) : fallback;
}

function finiteNumber(value) {
  if (value == null || value === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}
// Multi-scale pyramid energy runs hotter than a single separable blur; composite multiplies by
// this before uStrength scales the halo perceptually (0.02 ≈ subtle, 0.40 ≈ default).
export const BLOOM_PYRAMID_NORM = 1.32;
// TEXTURE-LATE-1: how long a presented draw may wait for a map whose pixels never arrive.
// Matches the residency lane's own hold deadline so an object is never invisible longer than
// the rest of the unready class.
const TEXTURE_REFUSAL_DEADLINE_MS = 600;

/**
 * Compile one Object3D subtree against the exact output target used by the live renderer.
 *
 * Three.js includes the active render target's output color space in its shader-program key. A
 * screen-target compile therefore does not prepare the linear-HDR variants used by the bloom scene
 * pass. Keep target selection around compileAsync so authored assets cannot appear "ready" while
 * their first real HDR frame still has to synchronously compile on the driver.
 */
export async function compileScenePipelinesForRenderTarget(
  renderer, renderTarget, subject, camera, lightingScene = subject, options = {},
) {
  if (!renderer || typeof renderer.compileAsync !== 'function') {
    return { skipped: true, reason: 'compileAsync unavailable' };
  }
  const previousTarget = typeof renderer.getRenderTarget === 'function'
    ? renderer.getRenderTarget()
    : null;
  let targetRestored = false;
  try {
    renderer.setRenderTarget(renderTarget || null);
    const pending = compilePipelinesContextSafe(
      renderer, subject, camera, lightingScene || subject, options,
    );
    // Owned compile() performs its complete GL issue synchronously; keep unsupported
    // compileAsync implementations on the original serialized lifetime.
    if (typeof renderer.compile === 'function'
        && renderer.properties?.get && renderer.extensions?.get
        && renderer.domElement?.addEventListener && renderer.domElement?.removeEventListener
        && renderer.getContext && renderer.extensions.get('KHR_parallel_shader_compile')) {
      renderer.setRenderTarget(previousTarget || null);
      targetRestored = true;
      options.onIssueComplete?.();
    }
    const admission = await pending;
    if (admission && admission.contextLost) {
      return {
        skipped: true,
        reason: admission.reason,
        contextLost: true,
      };
    }
    if (admission?.readinessTimedOut === true || admission?.incomplete === true) {
      return { skipped: false, incomplete: true, readinessTimedOut: admission.readinessTimedOut === true };
    }
    return {
      skipped: false,
      programCount: Array.isArray(renderer.info && renderer.info.programs)
        ? renderer.info.programs.length
        : null,
    };
  } finally {
    if (!targetRestored) renderer.setRenderTarget(previousTarget || null);
  }
}

/**
 * Three's compileAsync() owns an internal readiness timer that cannot be cancelled. If a WebGL
 * context is lost while that timer is alive, it can resume after restoration and call
 * glGetProgramiv() with program handles from the dead context. Use the same compile/isReady contract
 * for real WebGLRenderer instances, but own the timer so context loss can retire it immediately.
 * Lightweight render/test adapters keep using compileAsync() directly.
 */
/**
 * Shared shader-readiness batch.
 *
 * `renderer.compile()` under KHR_parallel_shader_compile only *starts* the driver link; the wait is
 * the poll on `program.isReady()`. Admitting one unit at a time therefore serializes waits that the
 * driver is perfectly willing to overlap. Measured on this project's Intel/ANGLE D3D11 baseline:
 * 238 opening admissions spent 0.12 s inside `renderer.compile()` and 25.8 s waiting, one program
 * at a time, with 31 units carrying 23.9 s of it.
 *
 * While a batch is open, `compilePipelinesContextSafe` hands its programs to the batch and suspends
 * instead of running its own timer. `drain()` polls the whole cohort once and settles every waiter
 * together, so the cohort costs roughly the slowest link rather than the sum of all of them. The
 * programs compiled, their cache keys, and the resulting picture are identical either way — only
 * the waiting is pooled.
 *
 * A caller that joins an open batch is still settled only after ITS programs are linked, because
 * `drain()` waits for every registered program before settling anyone. Early resolution is not
 * possible, so an unrelated compile that lands mid-batch is slowed, never made unsafe.
 */
let pipelineReadinessBatch = null;

// gl.isProgram() is a synchronous round trip to the GPU process. Asked for every pending program on
// every readiness poll, it was ~9 s of main thread during New Game loading (2026-09-13 launch profile,
// warm caches); rate-limited per waiter it was still 2.5 s, because dozens of waits were live at once;
// with one shared recheck per 2 s it still cost 10-28 ms per call on the owner's iGPU (37 ms/s in
// flight whenever a compile was pending, 2026-09-22 profile). Each call waits for the GPU process to
// drain EVERY queued link, so on the quiet VM a single in-flight recheck blocked 0.1-3.4 s behind the
// streamed-admission link queue (#169 profiles) while the drawables it guarded were already hidden.
// COMPLETION_STATUS_KHR (program.isReady) is answered without that wait, and it already reports a
// handle this context no longer owns: WebGL answers null (not false) for it, so a dead handle is
// seen on the very next non-blocking poll. Handle validity therefore comes from the context-loss
// event, three's destroy(), and that null — never from a native round trip. A handle the driver
// silently forgets while WebGL still vouches for it (never observed) is bounded by the waits' own
// 20 s readiness deadline.
const programHandleContexts = new WeakMap();

function programHandleContext(gl) {
  let record = programHandleContexts.get(gl);
  if (!record) {
    record = { generation: 0 };
    programHandleContexts.set(gl, record);
    const canvas = gl.canvas;
    if (canvas && typeof canvas.addEventListener === 'function') {
      // Bumped by the canvas's own event, so a context lost and restored between polls is still seen.
      canvas.addEventListener('webglcontextlost', () => { record.generation += 1; }, false);
    }
  }
  return record;
}

function contextLossGeneration(gl) {
  return gl && typeof gl === 'object' ? programHandleContext(gl).generation : 0;
}

// A WebGLProgram wrapper carries the GL handle it was created with. Context loss kills every
// handle without touching the wrappers, and destroy() clears program.program — in both cases
// isReady() reads a handle the live context does not own: it answers null and warns
// GL_INVALID_VALUE forever. The wrapper can never become ready either; the material re-acquires
// a fresh wrapper on its next use. Track the originating context and generation so normal polls
// never need a synchronous native check. If an already-seen wrapper crosses GL contexts, cancel
// it before calling isReady() on the wrong context.
const programSeenGenerations = new WeakMap();
const retiredProgramWrappers = new WeakSet();

// A wrapper can reach its first readiness poll only after restoration. Retire the
// exact old cache while it still exists, before Three replaces info.programs.
export function retireScenePipelineReadinessPrograms(renderer) {
  const programs = renderer?.info?.programs;
  if (!Array.isArray(programs)) return;
  for (const program of programs) {
    if (program && typeof program === 'object') retiredProgramWrappers.add(program);
  }
}

export function programWrapperDead(gl, program) {
  if (!program || !program.program || retiredProgramWrappers.has(program)) return true;
  if (!gl || typeof gl !== 'object') return false;
  const generation = contextLossGeneration(gl);
  const seen = programSeenGenerations.get(program);
  if (seen === undefined) {
    const lost = typeof gl.isContextLost === 'function' && gl.isContextLost();
    programSeenGenerations.set(program, {
      gl,
      generation: lost ? generation - 1 : generation,
      handle: program.program,
    });
    return lost;
  }
  return seen.gl !== gl || seen.generation !== generation || seen.handle !== program.program;
}

/**
 * A pending program that can no longer be queried: its handle was released (three's
 * WebGLProgram.destroy clears it) or the context was lost since `generation`. Both are known
 * without a native call; a handle WebGL itself rejects surfaces as isReady() === null
 * (programReadiness below).
 */
/**
 * True when a pending program was only released (three's WebGLProgram.destroy() clears the handle
 * once a material.dispose() drops usedTimes to 0) while the GL context is live and unchanged.
 * Nothing was lost, so the caller may recompile; a retired wrapper, a lost or restored context or
 * a wrapper from another GL is never "released only".
 */
function programReleasedOnly(gl, program, generation) {
  if (!program || program.program || retiredProgramWrappers.has(program)) return false;
  if (!gl || typeof gl !== 'object') return false;
  if (typeof gl.isContextLost === 'function' && gl.isContextLost()) return false;
  return programHandleContext(gl).generation === generation;
}

// A program WebGL answers null for while its own context is alive and unrestored was deleted under
// the poll (a released material), the same recoverable case as a released wrapper: a fresh compile
// gets a fresh program. Only a lost or restored context is not worth a retry.
function contextAliveSameGeneration(gl, generation) {
  if (!gl || typeof gl !== 'object') return false;
  if (typeof gl.isContextLost === 'function' && gl.isContextLost()) return false;
  return programHandleContext(gl).generation === generation;
}

function programHandleInvalid(gl, program, generation) {
  if (!program || !program.program || retiredProgramWrappers.has(program)) return true;
  if (!gl || typeof gl !== 'object') return false;
  if (programHandleContext(gl).generation !== generation) return true;

  const handle = program.program;
  const seen = programSeenGenerations.get(program);
  if (seen && (seen.gl !== gl || seen.handle !== handle)) {
    // WebGLProgram handles are context-affine. A wrapper observed under another GL cannot be
    // queried here; isReady() remains bound to its original context.
    return true;
  }
  if (!seen) {
    const lost = typeof gl.isContextLost === 'function' && gl.isContextLost();
    if (lost) return true;
    programSeenGenerations.set(program, { gl, generation, handle });
    return false;
  }
  return seen.generation !== generation;
}

// 'ready' | 'pending' | 'invalid'. three's WebGLProgram.isReady() returns getProgramParameter(
// COMPLETION_STATUS_KHR): a boolean for a handle this context owns, null (with GL_INVALID_VALUE /
// GL_INVALID_OPERATION) for one it does not — and it caches that null, so it stays null.
function programReadiness(program) {
  if (!program || typeof program.isReady !== 'function') return 'pending';
  const ready = program.isReady();
  if (ready === null) return 'invalid';
  return ready ? 'ready' : 'pending';
}

const shaderPollsByContext = new WeakMap();
const shaderPollNow = () => globalThis.performance?.now?.() ?? Date.now();

function shaderPollBudgetSpent(poll) {
  return poll.queries >= 8 || (poll.queries > 0 && shaderPollNow() - poll.started >= 2);
}

function armShaderPoll(queue) {
  if (queue.running || queue.timer !== null || queue.checks.size === 0) return;
  queue.timer = setTimeout(() => {
    queue.timer = null;
    queue.running = true;
    const poll = { started: shaderPollNow(), queries: 0, results: new Map() };
    let remaining = queue.checks.size;
    for (const check of queue.checks) {
      if (--remaining < 0 || shaderPollBudgetSpent(poll)) break;
      queue.checks.delete(check);
      // Unfinished checks rejoin at the back to share the next budget fairly.
      check(poll);
    }
    queue.running = false;
    armShaderPoll(queue);
  }, 10);
}

function scheduleShaderPoll(context, check) {
  let queue = shaderPollsByContext.get(context);
  if (!queue) {
    queue = { timer: null, running: false, checks: new Set() };
    shaderPollsByContext.set(context, queue);
  }
  queue.checks.add(check);
  armShaderPoll(queue);
  return () => {
    queue.checks.delete(check);
    if (queue.checks.size === 0 && queue.timer !== null) {
      clearTimeout(queue.timer);
      queue.timer = null;
    }
  };
}

export function beginScenePipelineReadinessBatch(renderer = null, options = {}) {
  const independent = options.independent === true;
  if (!independent && pipelineReadinessBatch) {
    pipelineReadinessBatch.depth += 1;
    return pipelineReadinessBatch.handle;
  }
  const batch = {
    depth: 1,
    accepting: true,
    programs: new Set(),
    waiters: [],
    gl: null,
    generation: 0,
    renderer: renderer || null,
    entryTarget: renderer && typeof renderer.getRenderTarget === 'function'
      ? renderer.getRenderTarget()
      : null,
    handle: null,
  };
  const settleAll = (result) => {
    const waiters = batch.waiters.splice(0);
    for (const waiter of waiters) {
      try { waiter(result); } catch (_) { /* a waiter's own cleanup must not strand the rest */ }
    }
  };
  // Serial-route queue pacer (null when KHR_parallel_shader_compile is present — that route's
  // links overlap on purpose and pacing would serialize them). Each call yields one task-queue
  // slot then finishes the GL queue while it is still ~one unit deep, so a whole cohort never
  // drains inside one compositor readback. Callers invoke it between issued units.
  const paceQueue = makeGpuQueuePacer(renderer, { scheduleTask: postTaskAtBackgroundPriorityBounded });
  batch.handle = {
    paceQueue,
    join(gl, programs, settle) {
      if (!batch.accepting) return false;
      // A shared drain can poll only one WebGL context. Another renderer keeps its own guarded
      // standalone wait rather than mixing foreign handles into this cohort.
      if (gl && batch.gl && gl !== batch.gl) return false;
      if (gl && !batch.gl) {
        batch.gl = gl;
        batch.generation = contextLossGeneration(gl);
      }
      for (const program of programs) batch.programs.add(program);
      batch.waiters.push(settle);
      return true;
    },
    async drain(options = {}) {
      batch.accepting = false;
      const gl = batch.gl;
      const timeoutMs = Number.isFinite(Number(options.timeoutMs)) ? Number(options.timeoutMs) : 20000;
      const now = () => ((typeof performance !== 'undefined' && performance.now)
        ? performance.now() : Date.now());
      const started = now();
      while (batch.programs.size > 0) {
        if (gl && typeof gl.isContextLost === 'function' && gl.isContextLost()) {
          settleAll({ contextLost: true, reason: 'WebGL context lost during shader compilation' });
          return { contextLost: true, programs: 0, reason: 'context-lost' };
        }
        for (const program of batch.programs) {
          // Same guard the single-unit path carries: after a restore an old-context WebGLProgram is
          // not a valid query target even though its JS wrapper still exists.
          if (programHandleInvalid(gl, program, batch.generation)) {
            const released = programReleasedOnly(gl, program, batch.generation);
            settleAll({
              contextLost: true,
              reason: 'WebGL program invalidated during shader compilation',
              released,
            });
            // A program released on a live context is retried by its own compile (settleAll above),
            // so the drain reports it settled-for-retry, not lost: the strict opening check then judges
            // each compile's retried result instead of stopping the start here.
            return { contextLost: !released, released, programs: 0, reason: 'invalid-program-handle' };
          }
          const readiness = programReadiness(program);
          if (readiness === 'invalid') {
            const released = contextAliveSameGeneration(gl, batch.generation);
            settleAll({
              contextLost: true,
              reason: 'WebGL program invalidated during shader compilation',
              released,
            });
            return { contextLost: !released, released, programs: 0, reason: 'invalid-program-readiness' };
          }
          if (readiness === 'ready') batch.programs.delete(program);
        }
        if (batch.programs.size === 0) break;
        if (now() - started > timeoutMs) break;
        await new Promise((resolve) => { setTimeout(resolve, 4); });
      }
      const remaining = batch.programs.size;
      batch.programs.clear();
      settleAll({ contextLost: false, ...(remaining > 0 ? { readinessTimedOut: true } : {}) });
      return { contextLost: false, programs: remaining };
    },
    /**
     * Every joined call captured a render target on entry and restores it in a `finally` that runs
     * in a microtask AFTER settle — and those captures nest, so call k captured what call k-1 had
     * just set. Their unwinding therefore leaves the renderer on a compile target, and re-asserting
     * inside settleAll would be ordered before them and lose. The caller must invoke this once its
     * issued promises have all settled, which is the first moment every `finally` has run.
     */
    restoreEntryTarget() {
      if (!batch.renderer || typeof batch.renderer.setRenderTarget !== 'function') return false;
      batch.renderer.setRenderTarget(batch.entryTarget || null);
      return true;
    },
    close() {
      batch.depth -= 1;
      if (batch.depth > 0) return;
      batch.accepting = false;
      batch.programs.clear();
      // A throw between open and drain must never strand a suspended compile: the startup gate
      // would simply time out twenty seconds later with no attribution.
      settleAll({ contextLost: false });
      if (pipelineReadinessBatch === batch) pipelineReadinessBatch = null;
    },
  };
  if (!independent) pipelineReadinessBatch = batch;
  return batch.handle;
}

/** Diagnostics: whether a pooled readiness batch is currently open to joiners. */
export function scenePipelineReadinessBatchOpen() {
  return !!(pipelineReadinessBatch && pipelineReadinessBatch.accepting);
}

// Three returns materials, not the individual program variants it compiled. Capture
// assignments and cache hits during the synchronous compile, including the early-out
// cache hit which does not assign currentProgram. Never retain or poll other cache entries.
function compileWithProgramCapture(renderer, subject, camera, lightingScene, programs) {
  const store = renderer.properties;
  const original = store.get;
  const descriptor = Object.getOwnPropertyDescriptor(store, 'get');
  const propertiesProxies = new WeakMap();
  const mapProxies = new WeakMap();
  const record = (program) => {
    if (store.get === captureGet && program && typeof program.isReady === 'function') programs.add(program);
    return program;
  };
  const captureMap = (map) => {
    if (!(map instanceof Map)) return map;
    if (!mapProxies.has(map)) mapProxies.set(map, new Proxy(map, {
      get(target, key) {
        if (key === 'get') return (cacheKey) => record(target.get(cacheKey));
        const value = Reflect.get(target, key, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    }));
    return mapProxies.get(map);
  };
  function captureGet(object) {
    const properties = original.call(this, object);
    if (!object?.isMaterial || !properties || typeof properties !== 'object') return properties;
    if (!propertiesProxies.has(properties)) propertiesProxies.set(properties, new Proxy(properties, {
      get(target, key, receiver) {
        const value = Reflect.get(target, key, receiver);
        return key === 'programs' ? captureMap(value) : value;
      },
      set(target, key, value, receiver) {
        if (key === 'currentProgram') record(value);
        return Reflect.set(target, key, value, receiver);
      },
    }));
    return propertiesProxies.get(properties);
  }
  try {
    store.get = captureGet;
    return renderer.compile(subject, camera, lightingScene);
  } finally {
    if (descriptor) Object.defineProperty(store, 'get', descriptor);
    else delete store.get;
  }
}

const RELEASED_PROGRAM_RETRY_ATTEMPTS = 3;

/**
 * A program released mid-poll (a sibling material's dispose destroyed its wrapper) is not a lost
 * context: recompile up to three attempts in total. Persistent destruction, real context loss,
 * retired wrappers and rejected handles return as before, so strict admission still fails loudly.
 */
export async function compilePipelinesContextSafe(renderer, subject, camera, lightingScene, options = {}) {
  // The first attempt issues synchronously inside the caller's renderer state (the caller restores
  // its target right after this returns). A retry runs later, so it re-issues under the output
  // target the caller compiled for: the program variant (output colour space, tone mapping) is
  // keyed on it, and a retry under the frame's target would link a variant the warm never draws.
  const canTarget = !!renderer && typeof renderer.getRenderTarget === 'function'
    && typeof renderer.setRenderTarget === 'function';
  const entryTarget = canTarget ? renderer.getRenderTarget() : null;
  let result;
  for (let attempt = 1; attempt <= RELEASED_PROGRAM_RETRY_ATTEMPTS; attempt++) {
    let pending;
    if (attempt > 1 && canTarget) {
      const frameTarget = renderer.getRenderTarget();
      renderer.setRenderTarget(entryTarget || null);
      try {
        pending = compilePipelinesOnce(renderer, subject, camera, lightingScene, options);
      } finally {
        renderer.setRenderTarget(frameTarget || null);
      }
    } else {
      pending = compilePipelinesOnce(renderer, subject, camera, lightingScene, options);
    }
    result = await pending;
    if (!(result && result.contextLost === true && result.released === true)) return result;
    const gl = typeof renderer?.getContext === 'function' ? renderer.getContext() : null;
    if (gl && typeof gl.isContextLost === 'function' && gl.isContextLost()) return result;
  }
  return result;
}

function compilePipelinesOnce(renderer, subject, camera, lightingScene, options = {}) {
  // Callers forward a nullable compileOptions slot: an explicit null slips past the `= {}`
  // default and would throw on the skipSharedBatch read below, rejecting every admission.
  if (options == null) options = {};
  const canvas = renderer && renderer.domElement;
  const canOwnReadiness = typeof renderer.compile === 'function'
    && renderer.properties && typeof renderer.properties.get === 'function'
    && renderer.extensions && typeof renderer.extensions.get === 'function'
    && canvas && typeof canvas.addEventListener === 'function'
    && typeof canvas.removeEventListener === 'function'
    && typeof renderer.getContext === 'function';
  if (!canOwnReadiness) return renderer.compileAsync(subject, camera, lightingScene);

  return new Promise((resolve, reject) => {
    const gl = renderer.getContext();
    let cancelPoll = null;
    let settled = false;

    const cleanup = () => {
      cancelPoll?.();
      cancelPoll = null;
      canvas.removeEventListener('webglcontextlost', onContextLost, false);
    };
    const finish = (result) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const onContextLost = () => finish({
      contextLost: true,
      reason: 'WebGL context lost during shader compilation',
    });

    canvas.addEventListener('webglcontextlost', onContextLost, false);

    let materials;
    const programs = new Set();
    try {
      // Program keys must use the material's settled family spelling before the first compile.
      // Canonicalization otherwise happens after some warm passes and renames the cache key for
      // the identical shader, so the live draw pays a second link for a program already resident.
      canonicalizeObjectSurfaceProgramKeys(subject);
      materials = compileWithProgramCapture(renderer, subject, camera, lightingScene, programs);
    } catch (error) {
      fail(error);
      return;
    }
    if (settled) return;

    // Measured on this project's Intel/ANGLE D3D11 baseline: the extension IS present here, and
    // renderer.compile() above returns in ~0.4 ms because it only STARTS the driver link. The
    // seconds live in the readiness wait below, which is why pooling that wait across a cohort
    // (beginScenePipelineReadinessBatch) is worth 15 s of loading.
    const parallelCompile = renderer.extensions.get('KHR_parallel_shader_compile');
    if (!parallelCompile || !materials || materials.size === 0) {
      finish({ contextLost: false });
      return;
    }

    for (const material of materials) {
      const properties = renderer.properties.get(material);
      const program = properties && properties.currentProgram;
      if (program && typeof program.isReady === 'function') programs.add(program);
    }
    if (programs.size === 0) {
      finish({ contextLost: false });
      return;
    }

    // Deadline compiles (e.g. a mesh already on the live glass) cannot pool their wait into
    // whoever's batch happens to be open — that owner's drain schedule is not this caller's.
    // skipSharedBatch keeps this wait on its own poll so it settles on link completion alone.
    const readinessBatch = options.readinessBatch
      || (pipelineReadinessBatch && pipelineReadinessBatch.accepting ? pipelineReadinessBatch.handle : null);
    if (options.skipSharedBatch !== true && readinessBatch
      && readinessBatch.join(gl, programs, finish)) {
      return;
    }

    const generation = contextLossGeneration(gl);
    // The standalone poll must not wait forever: a link that never reports ready
    // would hold the compile tail (and every admission serialized behind it)
    // indefinitely. Past the bound the wait resolves — the driver still finishes
    // the link on first use, so the worst case is one slow draw, not a dead lane.
    const readinessDeadline = shaderPollNow()
      + (Number.isFinite(options.readinessTimeoutMs) ? options.readinessTimeoutMs : 20000);
    let programCursor = null;
    const checkProgramsReady = (poll) => {
      if (settled) return;
      try {
        if ((typeof gl.isContextLost === 'function' && gl.isContextLost())) {
          onContextLost();
          return;
        }
        programCursor ??= programs.values();
        for (;;) {
          const step = programCursor.next();
          if (step.done) { programCursor = null; break; }
          const program = step.value;
          // The handle guard Three's unowned timer lacks: after a restore, an old-context
          // WebGLProgram is not a valid query target even though its JS wrapper still exists.
          if (programHandleInvalid(gl, program, generation)) {
            finish({
              contextLost: true,
              reason: 'WebGL program invalidated during shader compilation',
              released: programReleasedOnly(gl, program, generation),
            });
            return;
          }
          let readiness = poll.results.get(program);
          if (readiness === undefined) {
            readiness = programReadiness(program);
            poll.results.set(program, readiness);
            poll.queries++;
          }
          if (readiness === 'invalid') {
            finish({
              contextLost: true,
              reason: 'WebGL program invalidated during shader compilation',
              released: contextAliveSameGeneration(gl, generation),
            });
            return;
          }
          if (readiness === 'ready') programs.delete(program);
          if (shaderPollBudgetSpent(poll)) break;
        }
        if (programs.size === 0) {
          finish({ contextLost: false });
          return;
        }
        if (shaderPollNow() >= readinessDeadline) {
          finish({ contextLost: false, readinessTimedOut: true });
          return;
        }
        cancelPoll = scheduleShaderPoll(gl || canvas, checkProgramsReady);
      } catch (error) {
        fail(error);
      }
    };

    // Compiles for the same context share one poll budget and one result per
    // program. The compile issue phase does not wait synchronously for a link.
    cancelPoll = scheduleShaderPoll(gl || canvas, checkProgramsReady);
  });
}

/**
 * Force one exact-target draw while the application is still on its loading route.
 *
 * Some WebGL drivers expose shader-program readiness through a query that is nominally asynchronous
 * but still performs a blocking command-buffer wait for every material polled by compileAsync(). A
 * single batched draw lets the driver link and admit the same programs in one submission instead of
 * multiplying those waits per authored object. The authored roots are staged only for this offscreen
 * draw; ownership, visibility, culling flags, and the renderer target are restored before returning.
 */
export async function warmScenePipelinesForRenderTarget(
  renderer, renderTarget, subject, camera, lightingScene, { preserveDrawableEligibility = false } = {},
) {
  if (!renderer || typeof renderer.render !== 'function') {
    return { skipped: true, reason: 'render unavailable' };
  }
  if (!subject || !lightingScene || typeof lightingScene.add !== 'function') {
    return { skipped: true, reason: 'pipeline staging scene unavailable' };
  }
  const previousTarget = typeof renderer.getRenderTarget === 'function'
    ? renderer.getRenderTarget()
    : null;
  const previousParent = subject.parent || null;
  const previousIndex = previousParent && Array.isArray(previousParent.children)
    ? previousParent.children.indexOf(subject)
    : -1;
  const objectState = [];
  if (!preserveDrawableEligibility && typeof subject.traverse === 'function') {
    subject.traverse((object) => {
      objectState.push({ object, visible: object.visible, frustumCulled: object.frustumCulled });
      object.visible = true;
      if ('frustumCulled' in object) object.frustumCulled = false;
    });
  }
  let alreadyInScene = subject === lightingScene;
  for (let current = subject; current && !alreadyInScene; current = current.parent) {
    if (current === lightingScene) alreadyInScene = true;
  }
  try {
    if (!alreadyInScene && subject !== lightingScene && subject.parent !== lightingScene) {
      lightingScene.add(subject);
    }
    if (typeof subject.updateMatrixWorld === 'function') subject.updateMatrixWorld(true);
    renderer.setRenderTarget(renderTarget || null);
    renderer.render(lightingScene, camera);
    return {
      skipped: false,
      programCount: Array.isArray(renderer.info && renderer.info.programs)
        ? renderer.info.programs.length
        : null,
      mode: preserveDrawableEligibility ? 'native-render' : 'forced-render',
    };
  } finally {
    if (subject.parent && subject.parent !== previousParent) subject.parent.remove(subject);
    if (previousParent && subject.parent !== previousParent && !isRetiredRigidOpaqueBatch(subject)) {
      previousParent.add(subject);
      if (previousIndex >= 0 && previousIndex < previousParent.children.length - 1) {
        const currentIndex = previousParent.children.indexOf(subject);
        previousParent.children.splice(currentIndex, 1);
        previousParent.children.splice(previousIndex, 0, subject);
      }
    }
    for (const entry of objectState) {
      if (isRetiredRigidOpaqueBatch(entry.object)) continue;
      entry.object.visible = entry.visible;
      entry.object.frustumCulled = entry.frustumCulled;
    }
    renderer.setRenderTarget(previousTarget || null);
  }
}

// Immutable fullscreen triangle-strip geometry for shared post utilities.
// Geometry has no per-instance state; materials/scenes stay private so uniforms never cross.





// W140 F-A: vendored renderQuadPass draws the fixed quad scene without the
// scene-graph prelude; mock/alternate renderers without it take the identical
// upstream pass through render().


// --- GLSL (inlined as strings; no external shader files) -------------------------------------

// Shared vertex shader for every fullscreen pass: a [-1..1] quad straight to clip space, UV 0..1.


// GR-1: 5-tap bilinear-gather downsample. On pyramid level 0 (full→½) the bright-pass threshold/knee
// is applied per tap via uBright=1.0; deeper levels pass through (uBright=0.0). One parametric shader
// serves every level. The center + 4 corners pattern (a cross-box hybrid) approximates a wider gaussian
// than a plain 2×2 box while staying one cheap fragment pass per level.
export const BLOOM_DOWNSAMPLE_FRAG = /* glsl */`
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tDiffuse;
  uniform vec2 uTexel;     // 1.0 / allocated source size (content packed at origin)
  uniform vec2 uUvScale;   // contentSize / allocatedSize — remaps vUv into the active sub-rect
  uniform vec2 uUvOffset;  // usually (0,0); content origin in texture UV
  uniform float uThreshold;
  uniform float uKnee;
  uniform float uBright;   // 1.0 = apply bright-pass (level 0 only), 0.0 = passthrough

  vec3 brightPass(vec3 c) {
    c = max(c, vec3(0.0)); // guard against negative/NaN leaking into the pyramid
    float l = max(dot(c, vec3(0.2126, 0.7152, 0.0722)), max(c.r, max(c.g, c.b)) * 0.82);
    // Karis quadratic soft knee: continuous C1 transition across the threshold with zero step discontinuity
    float rq = clamp(l - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    rq = (rq * rq) / (4.0 * uKnee + 1e-5);
    float contrib = max(rq, l - uThreshold);
    float scale = contrib / max(l, 1e-4);
    return c * scale;
  }

  // Sample and (optionally) bright-pass in one step so the deepest taps are already thresholded.
  // Taps clamp inside the active content sub-rect so a dyn-res frame never gathers stale texels.
  vec3 tap(vec2 uv) {
    vec3 c = texture2D(tDiffuse, clamp(uv, uUvOffset, uUvOffset + uUvScale - uTexel * 0.5)).rgb;
    return uBright > 0.5 ? brightPass(c) : max(c, vec3(0.0));
  }

  // Karis average (Brian Karis, "Real Shading in Unreal Engine 4"): on the first level each 2x2
  // group is weighted by 1/(1+luma), so a single sub-pixel spark cannot flash the whole halo on and
  // off as it crosses texels. Deeper levels are already smooth and use the plain average.
  float karisWeight(vec3 c) {
    return uBright > 0.5 ? 1.0 / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722))) : 1.0;
  }

  void main() {
    // LOOK-04: the 13-tap downsample from Jimenez, "Next Generation Post Processing in Call of Duty:
    // Advanced Warfare" (SIGGRAPH 2014) — the filter Unreal and HDRP bloom are built on. Five
    // overlapping 2x2 boxes (one centre box at 0.5, four corner boxes at 0.125) give a wide,
    // round, alias-free footprint instead of a box that shimmers and squares off.
    // Dyn-res content lives in a viewport sub-rect of a max-sized target; uTexel is one allocated
    // texel in texture UV (equal to one content pixel when packed at the origin).
    vec2 base = vUv * uUvScale + uUvOffset;
    vec2 t = uTexel;
    vec3 a = tap(base + t * vec2(-2.0, -2.0));
    vec3 b = tap(base + t * vec2( 0.0, -2.0));
    vec3 c = tap(base + t * vec2( 2.0, -2.0));
    vec3 d = tap(base + t * vec2(-1.0, -1.0));
    vec3 e = tap(base + t * vec2( 1.0, -1.0));
    vec3 f = tap(base + t * vec2(-2.0,  0.0));
    vec3 g = tap(base);
    vec3 h = tap(base + t * vec2( 2.0,  0.0));
    vec3 i = tap(base + t * vec2(-1.0,  1.0));
    vec3 j = tap(base + t * vec2( 1.0,  1.0));
    vec3 k = tap(base + t * vec2(-2.0,  2.0));
    vec3 l = tap(base + t * vec2( 0.0,  2.0));
    vec3 m = tap(base + t * vec2( 2.0,  2.0));
    vec3 g0 = (d + e + i + j) * 0.25;
    vec3 g1 = (a + b + f + g) * 0.25;
    vec3 g2 = (b + c + g + h) * 0.25;
    vec3 g3 = (f + g + k + l) * 0.25;
    vec3 g4 = (g + h + l + m) * 0.25;
    float w0 = 0.5 * karisWeight(g0);
    float w1 = 0.125 * karisWeight(g1);
    float w2 = 0.125 * karisWeight(g2);
    float w3 = 0.125 * karisWeight(g3);
    float w4 = 0.125 * karisWeight(g4);
    vec3 sum = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / max(w0 + w1 + w2 + w3 + w4, 1e-5);
    gl_FragColor = vec4(sum, 1.0);
  }
`;

// LOOK-04: progressive upsample (Jimenez 2014 / Unreal / HDRP). Walking back up the pyramid, each
// level receives a 3x3 tent-filtered read of the level below it, added in place with ONE/ONE
// blending. Every level is therefore blurred again at its own resolution on the way up, so the
// final halo is a smooth, wide falloff of light — never a coarse texel stretched into a square.
// uScatter is how much of the wider light this level keeps (the halo's shape across scales).
export const BLOOM_UPSAMPLE_FRAG = /* glsl */`
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tDiffuse; // the coarser level, already holding everything below it
  uniform vec2 uTexel;        // 1.0 / allocated size of the coarser level
  uniform vec2 uUvScale;      // coarser level contentSize / allocatedSize
  uniform float uScatter;

  vec3 tapUp(vec2 uv) {
    return texture2D(tDiffuse, clamp(uv, vec2(0.0), uUvScale - uTexel * 0.5)).rgb;
  }

  void main() {
    vec2 base = vUv * uUvScale;
    vec2 t = uTexel;
    vec3 sum = tapUp(base) * 4.0;
    sum += (tapUp(base + vec2(-t.x, 0.0)) + tapUp(base + vec2(t.x, 0.0))
          + tapUp(base + vec2(0.0, -t.y)) + tapUp(base + vec2(0.0, t.y))) * 2.0;
    sum +=  tapUp(base + vec2(-t.x, -t.y)) + tapUp(base + vec2(t.x, -t.y))
          + tapUp(base + vec2(-t.x,  t.y)) + tapUp(base + vec2(t.x,  t.y));
    gl_FragColor = vec4(sum * (uScatter / 16.0), 1.0);
  }
`;

// Multi-scale composite weights: tight core glow (1/2 res, weight 1), body halo (1/8), wide
// atmosphere (1/16). Each level is sampled directly with hardware bilinear — no upsample RT or pass.
// Owner 2026-10-27: the wide halo is what turned a lit strip into neon and blurred silhouettes;
// the mid/wide weights now sit well under the tight core so emissive sources keep an honest local
// glow while the tens-of-pixels spill recedes. Weights are composite uniforms — zero pass cost.
// Owner: glow stays, smearing goes — the 1/16 level receded again (0.20 → 0.14) so the
// halo tightens around the emitter instead of laying a low fog over neighbouring edges.
const BLOOM_MID_WEIGHT = 0.40;
const BLOOM_WIDE_WEIGHT = 0.14;
// LOOK-04 upsample chain: how much each pyramid level (1/2, 1/4, 1/8, 1/16) adds to the final halo.
// Owner 2026-11-13: a glow should throw a pool of light that splays over the area around it, so
// the wider levels carry more than the old 1/8 + 1/16 reads did. The total for a flat bright field
// is renormalized to the old 1 + 0.40 + 0.14, so strength, BLOOM_PYRAMID_NORM and every sector
// profile keep their meaning; only the shape of the falloff changes (tighter core, longer tail).
export const BLOOM_LEVEL_CONTRIBUTION = Object.freeze([1.0, 0.50, 0.38, 0.28]);
export function bloomChainWeights(levels) {
  const n = Math.max(0, Math.min(BLOOM_LEVEL_CONTRIBUTION.length, levels | 0));
  const scatter = [];
  let raw = n > 0 ? BLOOM_LEVEL_CONTRIBUTION[0] : 0;
  for (let i = 1; i < n; i++) {
    scatter.push(BLOOM_LEVEL_CONTRIBUTION[i] / BLOOM_LEVEL_CONTRIBUTION[i - 1]);
    raw += BLOOM_LEVEL_CONTRIBUTION[i];
  }
  const target = n === 0 ? 0 : 1 + (n > 1 ? BLOOM_MID_WEIGHT : 0) + (n > 2 ? BLOOM_WIDE_WEIGHT : 0);
  // scatter[i] is the weight with which level i+1 is added into level i on the way up.
  return { scatter, composite: raw > 0 ? target / raw : 0 };
}

// The integrated preset's scene-luma detail is applied to the composed color in the same pass.
export const POST_UNSHARP_GLSL = /* glsl */`
  uniform float uSharpen;
  uniform vec2 uSceneTexel;

  vec3 sharpenSpacePostColor(vec3 color, vec3 scene, sampler2D source, vec2 uv, vec2 uvMax) {
    if (uSharpen <= 0.001) return color;
    vec3 blur = (
      texture2D(source, clamp(uv + vec2(uSceneTexel.x, 0.0), vec2(0.0), uvMax)).rgb +
      texture2D(source, clamp(uv - vec2(uSceneTexel.x, 0.0), vec2(0.0), uvMax)).rgb +
      texture2D(source, clamp(uv + vec2(0.0, uSceneTexel.y), vec2(0.0), uvMax)).rgb +
      texture2D(source, clamp(uv - vec2(0.0, uSceneTexel.y), vec2(0.0), uvMax)).rgb
    ) * 0.25;
    float detail = dot(scene - blur, vec3(0.2126, 0.7152, 0.0722));
    return clamp(color + detail * uSharpen, 0.0, 1.0);
  }
`;



// Programs created inside a presented scene pass (see renderScenePass): the proof instrument for
// 'no shader compiles while the world is live'.
const ON_GLASS_PROGRAM_LOG_N = 64;
const onGlassPrograms = { rows: new Array(ON_GLASS_PROGRAM_LOG_N), head: 0, programs: 0, passes: 0 };

export function readProgramsCreatedOnGlass() {
  const rows = [];
  for (let i = 0; i < ON_GLASS_PROGRAM_LOG_N; i++) {
    const row = onGlassPrograms.rows[(onGlassPrograms.head + i) % ON_GLASS_PROGRAM_LOG_N];
    if (row) rows.push(row);
  }
  return { programs: onGlassPrograms.programs, passes: onGlassPrograms.passes, rows };
}
if ((typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__) && typeof globalThis !== 'undefined' && !globalThis.__SF_LIVE_PROGRAMS__) globalThis.__SF_LIVE_PROGRAMS__ = readProgramsCreatedOnGlass;

// Programs already counted in renderer.info can still be linking. Three's draw path
// never polls isReady() — gl.useProgram waits out the driver, which is the leftover
// ~200 ms bloomScene with programs/geometries/textures unchanged. Hide those
// drawables until the link finishes; admission still owns first-time compile.
//
// This guard is deliberately renderer-scoped rather than bloom-scoped: the native and
// render-graph post routes face the same synchronous-link hazard on their scene passes,
// so all three bracket their presented draws with the same hide→render→restore pair.
const UNREADY_SCENE_CAP = 512;

// Three's material properties describe the last-bound program, not every linked variant.
// WebGLPrograms places instancing/color/morph in bits 0–2 of its first boolean mask. A render
// target can also select a different output color space and tone-mapping variant (notably the
// no-tone-mapping transmission pass). Memoize exact alternate keys per live program so a ready
// last-bound sibling cannot make a pending pass variant look safe.
const drawPassVariantKeys = new WeakMap();

function instancingFlags(object) {
  if (!object || object.isInstancedMesh !== true) return 0;
  return 1 | (object.instanceColor !== null ? 2 : 0) | (object.morphTexture !== null ? 4 : 0);
}

function linkedDrawProgramVariant(renderer, rec, material, object, target = renderer?.getRenderTarget?.() ?? null) {
  const current = rec && rec.currentProgram;
  if (!current || typeof rec.instancing !== 'boolean' || material.isRawShaderMaterial === true) return current;
  // Canonical programs carry instancing/color as runtime vertex-feature inputs; fallback
  // programs (custom or near the attribute limit) still compile those shape bits. Only
  // instanced morphing always changes GLSL.
  const wantedShape = instancingFlags(object);
  const canonical = current.spacefaceCanonicalVertexFeatures === true;
  const wanted = canonical ? (wantedShape & 4) : wantedShape;
  const bound = canonical
    ? (rec.instancingMorph ? 4 : 0)
    : ((rec.instancing ? 1 : 0) | (rec.instancingColor ? 2 : 0) | (rec.instancingMorph ? 4 : 0));
  const toneMapping = Number(material.toneMapped === true
    && (!target || target.isXRRenderTarget === true)
    ? renderer.toneMapping
    : THREE.NoToneMapping);
  const outputColorSpace = !target
    ? renderer.outputColorSpace
    : target.isXRRenderTarget === true
      ? target.texture && target.texture.colorSpace
      : THREE.ColorManagement.workingColorSpace;
  const boundToneMapping = Number(rec.toneMapping);
  const hasPassMetadata = Number.isFinite(boundToneMapping)
    && typeof rec.outputColorSpace === 'string';
  if (wanted === bound && hasPassMetadata
      && toneMapping === boundToneMapping
      && outputColorSpace === rec.outputColorSpace) return current;
  const variants = rec.programs;
  if (!variants || typeof variants.get !== 'function') return null;
  if (rec.__version !== undefined && rec.__version !== material.version) return null;
  let keys = drawPassVariantKeys.get(current);
  if (!keys) {
    const key = current.cacheKey;
    if (typeof key !== 'string' || typeof material.customProgramCacheKey !== 'function') return null;
    let customKey;
    try { customKey = material.customProgramCacheKey(); } catch (_) { return null; }
    customKey = customKey == null ? '' : String(customKey);
    // The custom suffix can contain commas (including a complete onBeforeCompile function).
    // Remove its exact length before locating the two boolean masks and output color space.
    const customDelimiter = key.length - customKey.length - 1;
    if (customDelimiter < 0 || key[customDelimiter] !== ',' || !key.endsWith(customKey)) return null;
    const colorDelimiter = key.lastIndexOf(',', customDelimiter - 1);
    const secondMaskDelimiter = key.lastIndexOf(',', colorDelimiter - 1);
    const firstMaskDelimiter = key.lastIndexOf(',', secondMaskDelimiter - 1);
    if (firstMaskDelimiter < 0 || secondMaskDelimiter <= firstMaskDelimiter) return null;
    const maskText = key.slice(firstMaskDelimiter + 1, secondMaskDelimiter);
    if (!/^\d+$/.test(maskText)) return null;
    const mask = Number(maskText);
    if (!Number.isSafeInteger(mask) || (mask & 7) !== bound) return null;

    const keyParts = key.slice(0, customDelimiter).split(',');
    const maskIndex = keyParts.length - 3;
    const toneMappingIndex = maskIndex - 4;
    if (maskIndex < 0 || Number(keyParts[maskIndex]) !== mask) return null;
    const precisionValues = new Set(['highp', 'mediump', 'lowp']);
    let outputColorSpaceIndex = -1;
    for (let i = 1; i < keyParts.length - 1; i++) {
      if (precisionValues.has(keyParts[i - 1])
          && (rec.outputColorSpace == null || keyParts[i] === rec.outputColorSpace)) {
        outputColorSpaceIndex = i;
        break;
      }
    }
    const keyToneMapping = Number(keyParts[toneMappingIndex]);
    if (toneMappingIndex < 0 || !Number.isFinite(keyToneMapping)
        || (Number.isFinite(boundToneMapping) && keyToneMapping !== boundToneMapping)
        || outputColorSpaceIndex < 0) return null;
    keys = {
      mask,
      keyParts,
      customSuffix: key.slice(customDelimiter),
      maskIndex,
      toneMappingIndex,
      outputColorSpaceIndex,
      boundToneMapping: keyToneMapping,
      boundOutputColorSpace: keyParts[outputColorSpaceIndex],
      variantsByColorSpace: new Map(),
    };
    drawPassVariantKeys.set(current, keys);
  }
  // Some Three compile adapters expose the current wrapper before mirroring its common
  // metadata. The pinned vendor key is authoritative in that case, so a ready matching
  // wrapper remains drawable instead of being re-queued forever.
  if (wanted === bound && toneMapping === keys.boundToneMapping
      && outputColorSpace === keys.boundOutputColorSpace) return current;
  let toneVariants = keys.variantsByColorSpace.get(outputColorSpace);
  if (!toneVariants) {
    toneVariants = new Map();
    keys.variantsByColorSpace.set(outputColorSpace, toneVariants);
  }
  let variantsByMask = toneVariants.get(toneMapping);
  if (!variantsByMask) {
    variantsByMask = new Array(8);
    toneVariants.set(toneMapping, variantsByMask);
  }
  let alternateKey = variantsByMask[wanted];
  if (alternateKey === undefined) {
    const parts = keys.keyParts.slice();
    parts[keys.maskIndex] = String((keys.mask & ~7) | wantedShape);
    parts[keys.toneMappingIndex] = String(toneMapping);
    parts[keys.outputColorSpaceIndex] = outputColorSpace;
    alternateKey = parts.join(',') + keys.customSuffix;
    variantsByMask[wanted] = alternateKey;
  }
  return variants.get(alternateKey) || null;
}

// Draw-time safety net for the hide→render→restore pair below. The scene walk exits
// early once every known program reports ready, so a stamped authored/shared material
// that has NEVER compiled (a shader-hook-dropping clone, a late variant) reaches the
// draw with no currentProgram and would link synchronously inside the presented frame.
// A missing or pending variant is an admission miss. Offscreen admission still retries it, and
// a usable body keeps the intended material visible on the bound draw target.
// The wrapper is per-renderer — this guard exists twice per renderer (bloom's own and
// the renderer's route-level instance) — and composes with the perf-counter drawObject
// wrapper whichever installs first. Warm variants allocate nothing on the draw path.
const drawGuardContextBindings = new WeakMap();

/** Rebind the installed color guard before a replacement context admits any programs. */
export function rebindUnreadyDrawableGuardContext(renderer) {
  drawGuardContextBindings.get(renderer)?.();
}

function unreadyGuardNowMs() {
  return (typeof performance !== 'undefined' && typeof performance.now === 'function')
    ? performance.now()
    : Date.now();
}

function hasPresentedColorDraw(object) {
  return object.__sfPresentedOnce !== false
    && !!(object.__sfPresentedMaterial || object.__sfPresentedGroupMaterials);
}

// Stand-in for "some off-screen target" when a lean proof resolves the variant three will select
// there: linkedDrawProgramVariant only reads whether a target exists and whether it is XR.
const LEAN_OFFSCREEN_TARGET = Object.freeze({ isXRRenderTarget: false, texture: null });

function installUnreadyDrawGuard(renderer) {
  if (!renderer || renderer.__sfUnreadyDrawGuardWrapped === true) return;
  if (typeof renderer.renderBufferDirect !== 'function') return;
  renderer.__sfUnreadyDrawGuardDepth = 0;
  const inner = renderer.renderBufferDirect;
  // LEAN PASSES (C1): an object proven drawable once (leanDrawProof.js) skips the per-draw
  // readiness work below. Resolved once per guard; SF_RENDER_PATH decides, default legacy.
  const leanOn = leanPassesEnabled();
  let drawGuardGl;
  let drawGuardCtxRecord;
  const bindContext = () => {
    drawGuardGl = renderer.getContext?.() ?? null;
    drawGuardCtxRecord = drawGuardGl && typeof drawGuardGl === 'object' ? programHandleContext(drawGuardGl) : null;
  };
  drawGuardContextBindings.set(renderer, bindContext);
  bindContext();
  const guardNow = typeof renderer.__sfDrawGuardNow === 'function'
    ? renderer.__sfDrawGuardNow : unreadyGuardNowMs;
  function queueDrawProgramAdmission(object, material) {
    const data = material.userData || (material.userData = {});
    const queue = renderer.userData && renderer.userData.spacefaceQueuePipelineAdmission;
    if (data.__sfPipelineAdmission !== true && typeof queue === 'function') {
      data.__sfPipelineAdmission = true;
      Promise.resolve(queue(object)).catch(() => null)
        .finally(() => { data.__sfPipelineAdmission = false; });
    }
  }

  // Exact-target admission uses the same context-generation ownership as presented draws.
  renderer.__sfExactProgramInvalid = (program) => programWrapperDead(drawGuardGl, program);
  renderer.__sfDeferSelectedProgram = (program, object, material) => {
    let ready = !!program && !programWrapperDead(drawGuardGl, program);
    if (ready && typeof program.isReady === 'function') {
      try { ready = program.isReady() === true; } catch (_) { ready = false; }
    }
    if (ready) return false;
    queueDrawProgramAdmission(object, material);
    return true;
  };
  // An object already on screen may keep drawing with the last material that proved a
  // linked program. That is strictly better than refusing the draw and blanking a body the
  // player is watching; the new material joins admission and takes over when it links.
  function presentedFallbackMaterial(object, geometry, group, material, props) {
    if (!object || !hasPresentedColorDraw(object) || object.__sfPresentedMaterialGeometry !== geometry) return null;
    const previous = group ? object.__sfPresentedGroupMaterials?.get(group) : object.__sfPresentedMaterial;
    if (!previous || previous === material || !props || typeof props.get !== 'function') return null;
    let rec = null;
    try { rec = props.get(previous); } catch (_) { return null; }
    if (!rec || !rec.currentProgram) return null;
    let variant = null;
    try { variant = linkedDrawProgramVariant(renderer, rec, previous, object); } catch (_) { return null; }
    if (!variant || programWrapperDead(drawGuardGl, variant)) return null;
    if (typeof variant.isReady === 'function') {
      try { if (variant.isReady() !== true) return null; } catch (_) { return null; }
    }
    return previous;
  }
  // The proof's program question, asked with the guard's own variant rules: the exact wrapper
  // three will select for this material on a screen or off-screen target, live and linked.
  renderer.__sfLeanResolveVariant = (rec, material, object, kind) => {
    let variant = null;
    try {
      variant = linkedDrawProgramVariant(renderer, rec, material, object,
        kind === LEAN_PASS_OFFSCREEN ? LEAN_OFFSCREEN_TARGET : null);
    } catch (_) { return null; }
    if (!variant || programWrapperDead(drawGuardGl, variant)) return null;
    if (typeof variant.isReady === 'function') {
      try { if (variant.isReady() !== true) return null; } catch (_) { return null; }
    }
    return variant;
  };
  // First submitted lean draw of one proven entry in one pass kind: the residency proof and loose
  // image release the guard would have done, once. What they record cannot change while the proof
  // holds, so later lean draws skip them.
  function bookLeanEntry(entry, kind, geometry, material, object) {
    entry.booked[kind] = true;
    const residency = renderer.__sfResidencyManager;
    if (residency && typeof residency.noteDrawn === 'function') residency.noteDrawn(object, geometry, material);
    detachStaticImageTexturesForMaterial(renderer, material);
  }
  // Every submitted lean colour draw: the presented-material record (what the body falls back to if
  // a later material is not ready) must name the look actually on screen. A body that swaps
  // A -> B -> A (hit flash, state swap) draws A plainly again; an identity compare keeps the record
  // on A so an unready C later falls back to A, not B.
  function recordLeanPresentedMaterial(scene, geometry, material, object, group) {
    if (!scene || scene.overrideMaterial || scene.userData?.spacefaceFullscreenPass === true
        || renderer.__sfGraphNormalPass === true) return;
    if (object.__sfPresentedMaterialGeometry !== geometry) {
      object.__sfPresentedMaterialGeometry = geometry;
      object.__sfPresentedMaterial = null;
      object.__sfPresentedGroupMaterials = null;
    }
    if (group) {
      const groups = (object.__sfPresentedGroupMaterials ??= new WeakMap());
      if (groups.get(group) !== material) groups.set(group, material);
    } else if (object.__sfPresentedMaterial !== material) {
      object.__sfPresentedMaterial = material;
      if (object.parent?.userData?.asteroidInstanceBody === object) {
        object.__sfPresentedMaterialContext = currentResidencyContextGeneration();
      }
    }
  }
  function authoredDrawBody(object) {
    for (let node = object; node; node = node.parent) {
      const data = node.userData;
      if (!data) continue;
      if (data.authoredAssetState || data.authoredVisualRoot || data.spacefaceRenderPackage
          || data.foundryPreparedRecipeKey != null) return true;
    }
    return false;
  }
  function unreadyDrawGuard(camera, scene, geometry, material, object, group, admitExactTouchProgram) {
    // Three already ran object/material before-hooks. Its instance renderer skips
    // zero counts only after program/uniform/binding work; avoid that work here.
    // Match Three's dispatch precedence: BatchedMesh owns its draw list, and an
    // InstancedMesh uses object.count even with an InstancedBufferGeometry.
    if (object && geometry && object.isBatchedMesh !== true) {
      const emptyInstanced = object.isInstancedMesh === true ? object.count === 0
        : (geometry.isInstancedBufferGeometry === true && geometry.instanceCount === 0
          && (geometry._maxInstanceCount === undefined
            || (typeof geometry._maxInstanceCount === 'number' && geometry._maxInstanceCount >= 0)));
      if (emptyInstanced) {
        // Pooled flipbooks often sit at count zero after their sheets were pre-uploaded. The
        // zero-count draw never reaches three's binder, but the proven GPU copy already exists,
        // so the loose image release still belongs here rather than in a per-frame scene walk.
        detachStaticImageTexturesForMaterial(renderer, material);
        return undefined;
      }
    }
    // Only a presented pass is gated for readiness. Admission, residency-proxy and compile
    // passes draw deliberately off-screen; gating them would stop the very work that makes a
    // later presented draw safe (and the boot route depends on it). Upload *safety* below
    // (detached payloads) still applies to every draw.
    const presented = renderer.__sfPresentedPass === true;
    // LEAN PASSES: a proven object draws plainly. No residency admission, presented-draw
    // texture-slot checks, texture-fault reads, fallback bookkeeping or noteDrawn: the proof
    // answered all of them once and its stamp is still exact for this draw.
    let leanClean = false;
    if (leanOn && presented && object && material && !renderer.__sfExactTargetTouch) {
      if (object.__sfLeanProven) {
        const kind = leanPassKind(renderer);
        const entry = leanDrawProven(renderer, object, geometry, material, kind);
        if (entry && !retiredProgramWrappers.has(entry.variants[kind])) {
          noteLeanDraw();
          const leanResult = admitExactTouchProgram
            ? inner.call(this, camera, scene, geometry, material, object, group, admitExactTouchProgram)
            : inner.call(this, camera, scene, geometry, material, object, group);
          // Like the guard: only a draw that was actually submitted records presentation.
          if (leanResult !== false) {
            if (entry.booked[kind] !== true) bookLeanEntry(entry, kind, geometry, material, object);
            recordLeanPresentedMaterial(scene, geometry, material, object, group);
          }
          return leanResult;
        }
      }
      noteGuardedDraw();
      leanClean = true;
    }
    const presentedColor = presented && !!scene && !scene.overrideMaterial && scene.userData?.spacefaceFullscreenPass !== true
      && renderer.__sfGraphNormalPass !== true && !renderer.__sfExactTargetTouch;
    const residency = renderer.__sfResidencyManager;
    const gated = presented && !!residency && !renderer.__sfExactTargetTouch;
    if (gated && residency.admitGeometry(object, geometry) === false) {
      // Honest draw-point counter: unlike the hold path it also sees refusals that arrive
      // through a route this manager did not hold (the reason is for probe context).
      const reason = (object && object.__sfResidencyRefusalReason) || 'geometry-not-resident';
      if (object) object.__sfResidencyRefusalReason = null;
      residency.noteRefusedDraw?.(object, reason);
      renderer.__sfMarkCaptureDrawUnready?.();
      return undefined;
    }
    // Recover available mip donors and check live upload safety in one allocation-free
    // slot pass. Released payloads keep drawing from stamp-matched GPU copies; a
    // fresh upload or orientation hold waits for real bytes before three binds them.
    const uploadBlocked = preparePresentedDraw(renderer, geometry, material);
    if (uploadBlocked) {
      leanClean = false;
      queuePresentedDetachRehydrate(renderer, { geometry, material });
      if (!presentedColor || !object || !material) {
        if (presented) residency?.noteRefusedDraw?.(object, 'presented-detach');
        renderer.__sfMarkCaptureDrawUnready?.();
        return undefined;
      }
    }
    // The compiled check is deliberately NOT scoped to the armed scene scan. The scan is
    // skipped at settle (M2) to stop paying for the walk, but a new material mounted on
    // an existing object after settle changes neither the program count nor the scene
    // child count before its first draw — that draw would link the driver program inside
    // the presented frame (measured: 5 in-frame links in one flight). A linked program's
    // isReady() is a cached boolean in three, so the settled cost is one properties read.
    // TEXTURE-LATE-1: nothing is drawn before its textures. A material whose map three cannot
    // sample yet (no image, still decoding/transcoding, or no GPU copy on this renderer) would
    // draw its raw color factor — the owner's "reflective gold, then the textures blip in".
    // This runs before drawing, so a refused map cannot have submitted pixels.
    // A body already on the glass keeps its last proven material instead of
    // blinking out; a body that has never drawn simply arrives on the frame its maps are proven.
    if (presented && !renderer.__sfExactTargetTouch && material && presentedColor && residency
        && renderer.__sfTextureAdmission !== false) {
      // 'report' is the probe's before capture: the exact same census, no refusal and no
      // off-frame upload, i.e. the pre-fix path the owner saw.
      const enforceTextureAdmission = renderer.__sfTextureAdmission !== 'report';
      const textureProps = renderer.properties;
      let textureFault = materialTextureFault(material, renderer);
      let textureDeadlineExpired = false;
      if (textureFault) {
        if (!enforceTextureAdmission) {
          // Report mode: the draw proceeds exactly as before the fix — this is the census.
          residency.noteTextureFault?.(object, material, textureFault, { drawn: true, request: false });
          textureFault = null;
        } else {
          if (object) {
            const now = guardNow();
            const { texture } = textureFault;
            const version = texture.version;
            const context = currentResidencyContextGeneration();
            const refusals = (object.__sfTextureRefusals ??= new WeakMap());
            const refusal = refusals.get(material);
            if (!refusal || refusal.texture !== texture || refusal.version !== version || refusal.context !== context) {
              refusals.set(material, { texture, version, context, startedAt: now });
            } else {
              // Keep drawing after the deadline while this same upload keeps retrying.
              // A sibling material can recover independently on a grouped mesh.
              textureDeadlineExpired = now - refusal.startedAt >= TEXTURE_REFUSAL_DEADLINE_MS;
            }
          }
        }
      } else {
        object?.__sfTextureRefusals?.delete(material);
      }
      if (textureFault) {
        leanClean = false;
        const fallback = presentedFallbackMaterial(object, geometry, group, material, textureProps);
        const fallbackDrawable = fallback
          && !materialTextureFault(fallback, renderer)
          && !preparePresentedDraw(renderer, geometry, fallback);
        if (fallbackDrawable) {
          const fallbackResult = inner.call(this, camera, scene, geometry, fallback, object, group);
          if (fallbackResult !== false) {
            residency.noteTextureFault?.(object, material, textureFault, { drawn: false, request: true });
            renderer.__sfCompileFallbacks = (renderer.__sfCompileFallbacks | 0) + 1;
            if (gated) residency.noteDrawn(object, geometry, fallback);
            return fallbackResult;
          }
        }
        if (!textureDeadlineExpired || uploadBlocked) {
          residency.noteTextureFault?.(object, material, textureFault, { drawn: false, request: true });
          renderer.__sfMarkCaptureDrawUnready?.();
          return undefined;
        }
        residency.noteTextureFailOpen?.();
        residency.noteTextureFault?.(object, material, textureFault, { drawn: true, request: true });
      }
    }
    if (presented && !renderer.__sfExactTargetTouch && material) {
      const props = renderer.properties;
      // A native renderer can identify which program missed offscreen admission.
      let compiled = !uploadBlocked;
      let deadProgram = null;
      try {
        if (compiled && props && typeof props.get === 'function') {
          const rec = props.get(material);
          const current = rec && rec.currentProgram;
          if (current) {
            const drawMask = instancingFlags(object)
              | (object && object.isBatchedMesh === true ? 8 : 0)
              | (geometry && geometry.isInstancedBufferGeometry === true ? 16 : 0);
            const target = typeof renderer.getRenderTarget === 'function' ? renderer.getRenderTarget() : null;
            const toneMapping = Number(material.toneMapped === true
              && (!target || target.isXRRenderTarget === true)
              ? renderer.toneMapping
              : THREE.NoToneMapping);
            const cs = !target
              ? renderer.outputColorSpace
              : target.isXRRenderTarget === true
                ? target.texture && target.texture.colorSpace
                : THREE.ColorManagement.workingColorSpace;
            const ctxGen = drawGuardCtxRecord ? drawGuardCtxRecord.generation : 0;
            const cacheValid = rec.__sfWarmGl === drawGuardGl
              && rec.__sfWarmCtxGen === ctxGen
              && rec.__sfWarmProg === current
              && rec.__sfWarmVer === material.version
              && rec.__sfWarmTone === toneMapping
              && rec.__sfWarmCs === cs;
            const cachedVariant = cacheValid && rec.__sfWarmVariants ? rec.__sfWarmVariants[drawMask] : null;
            if (cachedVariant && cachedVariant.program && !retiredProgramWrappers.has(cachedVariant)
                && cachedVariant.program === (rec.__sfWarmHandles && rec.__sfWarmHandles[drawMask])) {
              compiled = true;
            } else {
              const variant = linkedDrawProgramVariant(renderer, rec, material, object);
              // The current wrapper can still be linking when the scoped scene scan
              // misses a live bind, just as a cached sibling can. Validate either
              // selected wrapper before first-use discovery can block this draw.
              // Three caches ready=true; warm draws issue no new GL readiness query.
              compiled = !!variant && !programWrapperDead(drawGuardGl, variant);
              if (variant && !compiled) deadProgram = variant;
              if (compiled && typeof variant.isReady === 'function') {
                try { compiled = variant.isReady() === true; } catch (_) { compiled = false; }
              }
              if (compiled && variant) {
                if (!cacheValid) {
                  rec.__sfWarmGl = drawGuardGl;
                  rec.__sfWarmCtxGen = ctxGen;
                  rec.__sfWarmProg = current;
                  rec.__sfWarmVer = material.version;
                  rec.__sfWarmTone = toneMapping;
                  rec.__sfWarmCs = cs;
                  if (!rec.__sfWarmVariants) rec.__sfWarmVariants = [];
                  else rec.__sfWarmVariants.length = 0;
                  if (!rec.__sfWarmHandles) rec.__sfWarmHandles = [];
                  else rec.__sfWarmHandles.length = 0;
                }
                rec.__sfWarmVariants[drawMask] = variant;
                rec.__sfWarmHandles[drawMask] = variant.program;
              } else if (rec.__sfWarmVariants) {
                rec.__sfWarmVariants[drawMask] = null;
                if (rec.__sfWarmHandles) rec.__sfWarmHandles[drawMask] = null;
              }
            }
          } else {
            // No program at all: this draw would link it inside the presented frame.
            // Stamped or not — VFX, tether and prop materials are the unstamped class
            // that produced the measured in-frame links. Record the miss for pipeline admission.
            compiled = false;
          }
        }
      } catch (_) { /* draw as today */ }
      if (!compiled) {
        leanClean = false;
        renderer.__sfMarkCaptureDrawUnready?.();
        if (drawGuardGl && typeof drawGuardGl.isContextLost === 'function' && drawGuardGl.isContextLost()) {
          return undefined;
        }
        if (deadProgram) {
          // The admission lane must select a fresh wrapper; turning this into a normal
          // fallback draw would either touch the stale handle or compile on the glass.
          if (renderer.sfAbandonDeadProgram?.(deadProgram) === true) queueDrawProgramAdmission(object, material);
          return undefined;
        }
        // Prefer keeping the already-drawn body on its last proven material over refusing
        // the draw: blanking a body the player is watching is the worse failure.
        const fallback = presentedColor && !authoredDrawBody(object)
          ? presentedFallbackMaterial(object, geometry, group, material, props)
          : null;
        const fallbackDetached = fallback && preparePresentedDraw(renderer, geometry, fallback);
        if (fallbackDetached) queuePresentedDetachRehydrate(renderer, { geometry, material: fallback });
        if (fallback && !fallbackDetached) {
          // The new material still needs its program: queue admission while the old
          // material keeps the body on screen, or the swap would never converge.
          if (!uploadBlocked) queueDrawProgramAdmission(object, material);
          const fallbackResult = inner.call(this, camera, scene, geometry, fallback, object, group);
          if (fallbackResult !== false) {
            renderer.__sfCompileFallbacks = (renderer.__sfCompileFallbacks | 0) + 1;
            if (gated) residency.noteDrawn(object, geometry, fallback);
            return fallbackResult;
          }
          if (!uploadBlocked) return fallbackResult;
        }
        if (uploadBlocked) {
          residency?.noteRefusedDraw?.(object, 'presented-detach');
          return undefined;
        }
        // The run manifest is supposed to make this branch unreachable. When it still
        // happens, the correct material links once here and the miss is counted as the
        // assertion failure it is — never hide the body, and never paint an authored body
        // with last-frame's wrong material.
        renderer.__sfCompileRefusalCount = (renderer.__sfCompileRefusalCount | 0) + 1;
        if (gated) residency.noteRefusedDraw?.(object, 'program-not-linked');
        queueDrawProgramAdmission(object, material);
      }
    }
    const result = admitExactTouchProgram
      ? inner.call(this, camera, scene, geometry, material, object, group, admitExactTouchProgram)
      : inner.call(this, camera, scene, geometry, material, object, group);
    // Keep the last successful color material for the same geometry and draw group.
    if (result !== false && presentedColor && object && material) {
      if (object.__sfPresentedMaterialGeometry !== geometry) {
        object.__sfPresentedMaterialGeometry = geometry;
        object.__sfPresentedMaterial = null;
        object.__sfPresentedGroupMaterials = null;
      }
      if (group) {
        (object.__sfPresentedGroupMaterials ??= new WeakMap()).set(group, material);
      } else {
        object.__sfPresentedMaterial = material;
        if (object.parent?.userData?.asteroidInstanceBody === object) {
          object.__sfPresentedMaterialContext = currentResidencyContextGeneration();
        }
      }
    }
    // The draw just uploaded any missing buffers; record the residency proof so the next
    // frame takes the cheap path and the held-drawable counters see the body as ready.
    if (gated && result !== false) residency.noteDrawn(object, geometry, material);
    // A clean guarded colour draw of the flight world (or of a pooled effect / opted-in owner
    // object) proves the body, or extends its proof to this material/pass, so its next draw takes
    // the plain path.
    if (leanClean && result !== false) proveAfterCleanDraw(renderer, object, material, scene);
    return result;
  }
  renderer.__sfUnreadyDrawGuardInner = inner;
  renderer.__sfUnreadyDrawGuardFn = unreadyDrawGuard;
  unreadyDrawGuard.spacefaceSelectsPresentedProgram = inner.spacefaceSelectsPresentedProgram === true;
  renderer.renderBufferDirect = unreadyDrawGuard;
  renderer.__sfUnreadyDrawGuardWrapped = true;
}

// Steady-state unwrap (finish-program M2): once the program set and the detach latch both
// report settled, the owning guard swaps the raw renderBufferDirect back in so hot draws stop
// paying the safety pass; a mount, a new release, dead attribute records or an aspect hold
// re-wraps it. Both swaps are identity-checked — a foreign wrapper stacked on top (perf
// counters install whichever lands first) is never disturbed; in that case the guard simply
// stays armed, which is the safe outcome anyway.
export function rearmPresentedDrawGuard(renderer) {
  if (!renderer || renderer.__sfUnreadyDrawGuardWrapped !== true) return false;
  if (renderer.renderBufferDirect !== renderer.__sfUnreadyDrawGuardInner) return false;
  renderer.renderBufferDirect = renderer.__sfUnreadyDrawGuardFn;
  return true;
}

export function disarmPresentedDrawGuard(renderer) {
  if (!renderer || renderer.renderBufferDirect !== renderer.__sfUnreadyDrawGuardFn) return false;
  renderer.renderBufferDirect = renderer.__sfUnreadyDrawGuardInner;
  return true;
}

// Mounts under a scene descendant (socket.add, mesh.add, parent.add) never touch the
// scene.add hook — the known nested-mount helpers record the attached root here and the
// guard drains it the same way the next presented pass.
const pendingNestedMountedRoots = [];

export function recordMountedRootForUnreadyScan(object) {
  if (object && object.isObject3D === true) pendingNestedMountedRoots.push(object);
}

export function createUnreadyDrawableGuard(renderer, options = {}) {
  installUnreadyDrawGuard(renderer);
  // Production callers opt into the steady-state unwrap (M2): when every program reports ready
  // and the detach latch is clean, hide() swaps the raw renderBufferDirect back in and a later
  // mount/release/hold re-wraps it. Default off so the guard's wrapped contract stays absolute
  // for call sites that never asked for the swap.
  const disarmOnSettle = options.disarmOnSettle === true;
  const leanPassesOn = leanPassesEnabled();
  // The scene each open presented pass was opened for (nested passes restore the outer one). Only
  // the flight world's post routes open a presented pass, so this is what the lean proof keys on.
  const leanSceneStack = [];
  const unreadySceneScratch = new Array(UNREADY_SCENE_CAP);
  const unreadySceneLayerMasks = new Array(UNREADY_SCENE_CAP);
  let unreadySceneCount = 0;
  function hideDrawableForPass(object, wholeBranch = false) {
    if (!object || object.visible !== true) return;
    const layers = object.layers;
    if (!wholeBranch && layers && typeof layers.mask === 'number') {
      if (layers.mask === 0) return;
      unreadySceneScratch[unreadySceneCount] = object;
      unreadySceneLayerMasks[unreadySceneCount++] = layers.mask;
      layers.mask = 0;
    } else {
      unreadySceneScratch[unreadySceneCount] = object;
      unreadySceneLayerMasks[unreadySceneCount++] = null;
      object.visible = false;
    }
  }
  function hidePendingDrawable(object) {
    if (object && !hasPresentedColorDraw(object) && (object.isMesh || object.isSkinnedMesh || object.isPoints
        || object.isLine || object.isSprite || object.isInstancedMesh)) hideDrawableForPass(object);
  }
  // Pending-programs latch: the ONLY producers of hideable drawables are still-linking programs.
  // Poll the program set instead of the scene: while a link is pending the traverse runs (and
  // keeps running until it drains, so a mesh that binds to a mid-link program is still caught);
  // once every program reports ready and the set stops growing, steady-state frames skip both
  // the poll and the scene walk entirely.
  let unreadyProgramsPending = true;
  let unreadyProgramCount = -1;
  let unreadyProgramTail = null;
  // Same length+tail trick as the program set, but for direct scene mounts: a never-compiled
  // drawable mounted mid-flight (SelectionSigil-class non-admission mounts) leaves the program
  // set untouched, so without this watch the steady-state early-return submits it and its
  // program links inside the presented frame. A mount costs one traverse next frame; true
  // steady state still returns before any walk.
  let unreadySceneChildCount = -1;
  let unreadySceneChildTail = null;
  let lastAdmissionTarget;
  // Mount drain list: scene.add is wrapped once so presented-frame mounts enqueue their root
  // here; the guard then traverses only the new subtrees (O(new) per mount frame) instead of
  // the whole scene (O(nodes) per churn frame). The length+tail watch stays as the failsafe:
  // a changed set with an empty drain means an add path bypassed the hook → full traverse once.
  const unreadyMountedRoots = [];
  let mountWatchScene = null;
  // Pending-only windows scope the unready scan to the pending subjects' subtrees and
  // instrumented mounts; every Nth such frame still runs the full traverse as the
  // failsafe for mounts that bypassed scene.add (bounded to N presented-frame draws
  // for an interior never-compiled mount during a pending window).
  const UNREADY_PENDING_SWEEP_FRAMES = 30;
  let unreadyPendingSweep = 0;
  function ensureSceneMountWatch(scene) {
    if (!scene || typeof scene.add !== 'function' || mountWatchScene === scene) return;
    mountWatchScene = scene;
    unreadyMountedRoots.length = 0;
    if (scene.__sfMountWatchWrapped === true) return;
    const originalAdd = scene.add;
    scene.add = function sfMountWatchAdd(...objects) {
      for (let i = 0; i < objects.length; i++) {
        const object = objects[i];
        if (object && object.parent !== scene) unreadyMountedRoots.push(object);
      }
      return originalAdd.apply(scene, objects);
    };
    scene.__sfMountWatchWrapped = true;
  }
  let admissionScene = null;
  let admissionTarget = null;
  let admissionPendingSubjects = null;
  let admissionGl = null;
  // Per-pass verdict memos: authored meshes share materials and programs, so the
  // traverse was paying a props.get + program.isReady() GL query per drawable even
  // though the verdict is identical for every sibling. A material's verdict cannot
  // change mid-pass (isReady only goes false→true asynchronously), so memoizing the
  // same-object verdict for the duration of one walk is exact — keyed by the draw's
  // instancing flags, because one shared material now draws both pooled InstancedMesh
  // buckets and direct leaves in the same pass, and those bind different program
  // variants with independent readiness.
  const unreadyCheckedMaterials = new Map();
  const unreadyHiddenMaterials = new Map();

  function scanPresentedDrawables(root) {
    // Three skips an invisible object's whole subtree. The readiness walk
    // should do the same instead of examining every resident off-camera hull.
    // A mounted root can also sit beneath an invisible scene ancestor.
    for (let node = root; node; node = node.parent) {
      if (node.visible === false) return;
    }
    const traverse = typeof root.traverseVisible === 'function'
      ? root.traverseVisible : root.traverse;
    traverse.call(root, hideOneUnreadySceneDrawable);
  }

  function hideUnreadySceneDrawables(scene, target = renderer?.getRenderTarget?.() ?? null) {
    const admissionTargetChanged = target !== lastAdmissionTarget;
    lastAdmissionTarget = target;
    admissionTarget = target;
    if (renderer) {
      renderer.__sfUnreadyDrawGuardDepth = (renderer.__sfUnreadyDrawGuardDepth || 0) + 1;
      // Presented-pass marker for the draw wrapper. The scene walk may still be skipped at
      // settle, but the per-draw readiness gate must run for every presented draw: a new
      // material on an existing object changes neither the program count nor the scene child
      // count before its first draw.
      renderer.__sfPresentedPass = true;
      renderer.__sfDrawGuardPassSettled = false;
      if (leanPassesOn) {
        noteLeanPass();
        leanSceneStack.push(renderer.__sfLeanPresentedScene ?? null);
        renderer.__sfLeanPresentedScene = scene ?? null;
      }
      // Arm for the pass. `restore` disarms again when the pass settled, so between frames
      // the raw draw path is still the installed one (M2's measured win).
      if (disarmOnSettle) rearmPresentedDrawGuard(renderer);
    }
    unreadySceneCount = 0;
    // Aspect-flip hold: three uploads attributes inside projectObject, before the
    // draw guard can refuse. Force this walk even when the program set is steady,
    // and hide the released meshes so that upload never sees a zero-length array.
    const orientationHold = orientationDetachedHoldActive(renderer);
    // Detach latch (M2 unwrap safety): a new release, dead attribute records, a dropped
    // residency ledger or an aspect hold can put a presented payload back on the upload path —
    // exactly what the draw-time guard intercepts. While the latch is dirty the wrapper stays
    // on; the armed scan re-verifies pending state on a bounded cadence so a release whose
    // geometry never draws cannot tax every presented frame.
    let detachGuardSettled = true;
    if (disarmOnSettle && renderer) {
      const detachSerial = packageDetachSerialNow();
      if (orientationHold || detachSerial !== renderer.__sfDrawGuardDetachSerial
          || renderer.__sfDrawGuardDetachPending === true) {
        rearmPresentedDrawGuard(renderer);
        if (orientationHold || detachSerial !== renderer.__sfDrawGuardDetachScanSerial
            || (renderer.__sfDrawGuardDetachScanIn = Math.max(0, (renderer.__sfDrawGuardDetachScanIn || 0) - 1)) === 0) {
          renderer.__sfDrawGuardDetachScanSerial = detachSerial;
          renderer.__sfDrawGuardDetachPending = presentedDetachDrawsArmed(renderer);
          renderer.__sfDrawGuardDetachScanIn = renderer.__sfDrawGuardDetachPending === true
            ? UNREADY_PENDING_SWEEP_FRAMES : 0;
          if (renderer.__sfDrawGuardDetachPending !== true) {
            renderer.__sfDrawGuardDetachSerial = detachSerial;
          }
        }
      }
      detachGuardSettled = detachSerial === renderer.__sfDrawGuardDetachSerial
        && renderer.__sfDrawGuardDetachPending !== true;
    }
    // Roots whose pipeline compile is still queued have no currentProgram at all on non-KHR
    // drivers. Gate their drawables until admission resolves, but leave their descendant lights
    // visible: hiding a root changes the scene light census and links different program keys.
    // An sfAdmittedOnce root already has linked content worth drawing — a re-admission on it
    // (a late-mounted drawable discovered under it, a live-geometry re-link) must not blank
    // the whole ship for the admission window: the per-material scan below and the
    // renderBufferDirect guard still cover its never-compiled children.
    const pendingSubjects = renderer && renderer.userData
      ? renderer.userData.spacefacePendingPipelineSubjects
      : null;
    if (pendingSubjects && pendingSubjects.size > 0) {
      for (const subject of pendingSubjects) {
        if (subject && subject.visible === true
            && !(subject.userData && (subject.userData.sfAdmittedOnce === true
              || subject.userData.sfFamilyAdmitted === true))) {
          // Prune a cold lightless branch as a unit. A branch with presentation evidence
          // keeps each prior color draw reachable while its cold leaves wait for admission.
          if (subject.hasLightsOrLod?.() === false && subject.__sfPresentedOnce !== true
              && !hasPresentedColorDraw(subject)) hideDrawableForPass(subject, true);
          else if (typeof subject.traverseVisible === 'function') subject.traverseVisible(hidePendingDrawable);
          else hidePendingDrawable(subject);
        }
      }
    }
    const props = renderer && renderer.properties;
    if (!scene || typeof scene.traverse !== 'function' || !props || typeof props.get !== 'function') {
      return;
    }
    unreadyCheckedMaterials.clear();
    unreadyHiddenMaterials.clear();
    admissionGl = renderer && typeof renderer.getContext === 'function'
      ? renderer.getContext() : null;
    const programs = renderer.info && renderer.info.programs;
    if (!Array.isArray(programs)) {
      admissionScene = scene;
      admissionPendingSubjects = pendingSubjects;
      scanPresentedDrawables(scene);
      admissionScene = null;
      admissionPendingSubjects = null;
      admissionGl = null;
      return;
    }
    ensureSceneMountWatch(scene);
    // Fold nested-mount records into the drain only when their ancestor chain reaches this
    // scene — a mount recorded for another graph or detached before the pass stays out.
    if (pendingNestedMountedRoots.length) {
      for (const root of pendingNestedMountedRoots.splice(0, pendingNestedMountedRoots.length)) {
        let top = root;
        while (top && top.parent) top = top.parent;
        if (top === scene) unreadyMountedRoots.push(root);
      }
    }
    const sceneChildren = scene.children || [];
    const sceneSetChanged = sceneChildren.length !== unreadySceneChildCount
      || sceneChildren[sceneChildren.length - 1] !== unreadySceneChildTail;
    const sceneMountChanged = unreadyMountedRoots.length > 0
      || (sceneSetChanged && sceneChildren.length > unreadySceneChildCount);
    // length+tail catches every mutation: acquireProgram pushes at the tail, releaseProgram
    // swap-removes (tail moves into the gap). Same length + same tail ⇒ the set is unchanged.
    // A grew-without-drain change means a mount path bypassed scene.add — failsafe below.
    if (!admissionTargetChanged && !orientationHold && detachGuardSettled && unreadyProgramsPending !== true && programs.length === unreadyProgramCount
      && programs[programs.length - 1] === unreadyProgramTail
      && !sceneSetChanged && unreadyMountedRoots.length === 0) {
      if (renderer) renderer.__sfDrawGuardPassSettled = true;
      return;
    }
    unreadyProgramsPending = false;
    unreadyProgramCount = programs.length;
    unreadyProgramTail = programs[programs.length - 1] || null;
    unreadySceneChildCount = sceneChildren.length;
    unreadySceneChildTail = sceneChildren[sceneChildren.length - 1] || null;
    for (let i = 0; i < programs.length; i++) {
      const program = programs[i];
      if (!program || typeof program.isReady !== 'function') continue;
      if (programWrapperDead(admissionGl, program)) continue;
      let ready = true;
      try { ready = program.isReady() === true; } catch (_) { ready = false; }
      if (!ready) { unreadyProgramsPending = true; break; }
    }
    if (!admissionTargetChanged && !orientationHold && detachGuardSettled && !unreadyProgramsPending && !(pendingSubjects && pendingSubjects.size > 0)
      && !sceneSetChanged && unreadyMountedRoots.length === 0) {
      if (renderer) renderer.__sfDrawGuardPassSettled = true;
      return;
    }
    // Not settled this pass — the draw-time wrapper must be on before this frame's draws.
    if (disarmOnSettle) rearmPresentedDrawGuard(renderer);
    unreadyCheckedMaterials.clear();
    unreadyHiddenMaterials.clear();
    admissionScene = scene;
    admissionPendingSubjects = pendingSubjects;
    const drainRoots = unreadyMountedRoots.length > 0
      ? unreadyMountedRoots.splice(0, unreadyMountedRoots.length) : null;
    // Anything still queued was detached before this pass or covered by the full traverse —
    // drop it so stale roots never accumulate.
    unreadyMountedRoots.length = 0;
    const pendingOnlyWindow = unreadyProgramsPending !== true
      && pendingSubjects && pendingSubjects.size > 0;
    // The pending-PROGRAM latch shares the pending-subject window's scoped
    // contract: per-frame work stays O(pendingSubjects ∪ instrumented mounts)
    // and the 30-frame full sweep remains the failsafe for binds no mount path
    // instrumented (a material swap on a live mounted mesh waits at most one
    // sweep window — the draw-time renderBufferDirect guard already refuses
    // on-glass links for stamped materials in the meantime).
    const scopedPendingWindow = pendingOnlyWindow || unreadyProgramsPending === true;
    if (admissionTargetChanged || orientationHold || !detachGuardSettled
        || (sceneSetChanged && drainRoots === null)
        || (!scopedPendingWindow && !drainRoots)) {
      // Uninstrumented growth with nothing queued, or no pending latch at all:
      // any existing drawable could hold the unready program — full traverse.
      unreadyPendingSweep = 0;
      scanPresentedDrawables(scene);
    } else if (scopedPendingWindow) {
      // The pending latch already gates those roots' drawables; the scoped scan still catches
      // interior mounts inside them and inside the instrumented drain, and the
      // periodic sweep below keeps the uninstrumented-mount failsafe bounded.
      unreadyPendingSweep = (unreadyPendingSweep + 1) % UNREADY_PENDING_SWEEP_FRAMES;
      if (unreadyPendingSweep === 0) {
        scanPresentedDrawables(scene);
      } else {
        if (pendingSubjects) {
          for (const subject of pendingSubjects) {
            if (subject && typeof subject.traverse === 'function') {
              scanPresentedDrawables(subject);
            }
          }
        }
        if (drainRoots) {
          for (const root of drainRoots) {
            if (root && typeof root.traverse === 'function') scanPresentedDrawables(root);
          }
        }
      }
    } else {
      for (let i = 0; i < drainRoots.length; i++) {
        if (drainRoots[i] && typeof drainRoots[i].traverse === 'function') {
          scanPresentedDrawables(drainRoots[i]);
        }
      }
    }
    admissionScene = null;
    admissionPendingSubjects = null;
    admissionGl = null;
  }

  function hideOneUnreadySceneDrawable(object) {
    if (!object || object.visible !== true) return;
    if (object.layers && object.layers.mask === 0) return;
    if (!(object.isMesh || object.isSkinnedMesh || object.isPoints
        || object.isLine || object.isSprite || object.isInstancedMesh)) {
      return;
    }
    if (object.isInstancedMesh && !(Number(object.count) > 0)) return;
    const pendingGeometry = detachedGeometryUploadPending(object.geometry, renderer);
    if (orientationHoldHidesDrawable(renderer, object) || pendingGeometry) {
      if (pendingGeometry) queuePresentedDetachRehydrate(renderer, { geometry: object.geometry, material: object.material });
      hideDrawableForPass(object);
      return;
    }
    // Keep the ordinary readiness walk bounded. Orientation holds must journal every released
    // drawable first, though, so a large detached package cannot leave the tail visible long
    // enough for Three to upload its empty attributes before the draw guard runs.
    if (unreadySceneCount >= UNREADY_SCENE_CAP) return;
    // Let the draw guard decide shader readiness per group on the bound target. A whole-mesh
    // mask here would discard valid handbacks and bypass the measured retry deadline.
    if (hasPresentedColorDraw(object)) return;
    const props = renderer.properties;
    const list = object.material;
    if (Array.isArray(list)) {
      for (let i = 0; i < list.length; i++) {
        if (hideIfProgramUnready(object, list[i], props)) return;
      }
      return;
    }
    hideIfProgramUnready(object, list, props);
  }

  function hideIfProgramUnready(object, material, props) {
    if (!material || unreadySceneCount >= UNREADY_SCENE_CAP) return false;
    const wanted = instancingFlags(object);
    if (unreadyCheckedMaterials.get(material) === wanted) return false;
    if (unreadyHiddenMaterials.get(material) === wanted) {
      hideDrawableForPass(object);
      return true;
    }
    let rec = null;
    try {
      rec = props.get(material);
    } catch (_) {
      return false;
    }
    // The draw guard binds the object's instancing variant, not necessarily the
    // last-bound currentProgram — evaluate the exact wrapper the draw will, or
    // the walk passes a bucket whose non-instanced variant is current while the
    // guard then refuses the instanced draw (the family flaps hidden-ready
    // while its missing variant links, 2026-10-18 asteroid-appear probe).
    const variant = (rec && rec.currentProgram)
      ? linkedDrawProgramVariant(renderer, rec, material, object, admissionTarget)
      : null;
    // Never compiled, or the variant this draw needs is not linked yet: drawing
    // would link the driver program inside this presented pass. Hide the
    // drawable and route its scene root through the pipeline admission lane;
    // the pending latch keeps it hidden until compile + residency settle. The
    // material stamp dedupes re-queues across sibling meshes and successive
    // scans while one admission is in flight.
    if (!rec || !rec.currentProgram || !variant) {
      const materialData = material.userData || (material.userData = {});
      const queueAdmission = renderer && renderer.userData
        ? renderer.userData.spacefaceQueuePipelineAdmission : null;
      if (materialData.__sfPipelineAdmission !== true && typeof queueAdmission === 'function') {
        materialData.__sfPipelineAdmission = true;
        let root = object;
        while (admissionScene && root.parent && root.parent !== admissionScene) root = root.parent;
        // A root already latched pending has an admission in flight that will
        // compile this subtree — queueing another would only duplicate it.
        if (admissionPendingSubjects && admissionPendingSubjects.has(root)) {
          materialData.__sfPipelineAdmission = false;
        } else {
          Promise.resolve(queueAdmission(root))
            .catch(() => null)
            .finally(() => { materialData.__sfPipelineAdmission = false; });
        }
      }
      unreadyHiddenMaterials.set(material, wanted);
      hideDrawableForPass(object);
      return true;
    }
    if (typeof variant.isReady !== 'function' || programWrapperDead(admissionGl, variant)) {
      unreadyCheckedMaterials.set(material, wanted);
      return false;
    }
    let ready = true;
    try { ready = variant.isReady() === true; } catch (_) { ready = false; }
    if (ready) {
      unreadyCheckedMaterials.set(material, wanted);
      return false;
    }
    unreadyHiddenMaterials.set(material, wanted);
    hideDrawableForPass(object);
    return true;
  }

  function restoreUnreadySceneDrawables() {
    admissionTarget = null;
    if (renderer) {
      renderer.__sfUnreadyDrawGuardDepth = Math.max(0, (renderer.__sfUnreadyDrawGuardDepth || 0) - 1);
      if (renderer.__sfUnreadyDrawGuardDepth === 0) renderer.__sfPresentedPass = false;
      if (leanPassesOn && leanSceneStack.length) renderer.__sfLeanPresentedScene = leanSceneStack.pop();
      // A settled pass hands the hot draw path back to three (M2); a pass with pending work
      // or a live detach release keeps the wrapper installed for the next pass.
      if (renderer.__sfUnreadyDrawGuardDepth === 0 && disarmOnSettle
          && renderer.__sfDrawGuardPassSettled === true) {
        disarmPresentedDrawGuard(renderer);
      }
      renderer.__sfDrawGuardPassSettled = false;
    }
    // Keep the temporary visibility record only while the opt-in draw histogram will consume it.
    // Unarmed readiness passes must not retain drawable roots across frames.
    const recordHiddenDrawables = renderer?.__sfDrawHistogramArmed === true;
    let hiddenLog = recordHiddenDrawables ? renderer.__sfLastHiddenDrawables : null;
    for (let i = 0; i < unreadySceneCount; i++) {
      const object = unreadySceneScratch[i];
      if (object && unreadySceneLayerMasks[i] !== null && object.layers) {
        object.layers.mask = unreadySceneLayerMasks[i];
      } else if (object) object.visible = true;
      if (object && recordHiddenDrawables) {
        hiddenLog ||= (renderer.__sfLastHiddenDrawables = new Set());
        if (hiddenLog.size < 4096) hiddenLog.add(object);
      }
      unreadySceneScratch[i] = null;
      unreadySceneLayerMasks[i] = null;
    }
    if (!recordHiddenDrawables && renderer) {
      renderer.__sfLastHiddenDrawables?.clear?.();
      renderer.__sfLastHiddenDrawables = null;
    }
    unreadySceneCount = 0;
  }

  return {
    renderer,
    hide: hideUnreadySceneDrawables,
    restore: restoreUnreadySceneDrawables,
  };
}
