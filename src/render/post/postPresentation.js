import * as THREE from 'three';
import { SLOW_TIME_POST_GLSL } from './compositeSlowTime.js';
import { HALL_SHAFT_GLSL } from './hallShafts.js';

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

  ${HALL_SHAFT_GLSL}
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
    if (uHallGain > 0.0) sum += hallRay(vUv);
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
    // At fractional texel phase f, the 1:2:1 tent over linearly sampled
    // texels has weights (1-f, 2-f, 1+f, f) / 4 on the four source texels.
    // Pair adjacent weights so the sampler interpolates each pair. Using
    // the actual phase also handles odd pyramid sizes and content subrects.
    vec2 pixel = vUv * uUvScale / uTexel - 0.5;
    vec2 f = fract(pixel);
    vec2 center = floor(pixel) + 0.5;
    vec2 right = 1.0 + 2.0 * f;
    vec2 lo = (center - (1.0 - f) / (4.0 - right)) * uTexel;
    vec2 hi = (center + 1.0 + f / right) * uTexel;
    vec2 w = right * 0.25;
    vec3 row0 = mix(tapUp(lo), tapUp(vec2(hi.x, lo.y)), w.x);
    vec3 row1 = mix(tapUp(vec2(lo.x, hi.y)), tapUp(hi), w.x);
    gl_FragColor = vec4(mix(row0, row1, w.y) * uScatter, 1.0);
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



