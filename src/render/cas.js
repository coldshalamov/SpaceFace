// Final present pass, one material for both present routes: FidelityFX Contrast Adaptive
// Sharpening (AQ-CAS) reconstructs below-display-resolution sRGB content into the drawing
// buffer, and FXAA 3.11 (quality preset 12) anti-aliases at native size. Which half runs is
// a uniform branch in the one admitted program — a size or sample-count transition never
// links a new shader variant in-frame. vendor/fidelityfx-cas/README.md.
//
// The AMD headers are NOT rewritten: casHeaders.generated.js carries ffx_a.h byte-exact and
// ffx_cas.h with exactly one documented ES3 uint-literal fix inside CasSetup (the CPU-side
// function — see applyEs3Compat in scripts/build-cas-shader.mjs). CasSetup runs on CPU size/scale
// transitions — its constants ride up as uvec4 uniforms, matching the header's
// bit-cast contract.
import { FFX_A_H, FFX_CAS_H } from './casHeaders.generated.js';

// AMD's documented default. 0 = recommended sharpness (lower ringing), 1 = maximum.
export const CAS_SHARPNESS = 0;

/**
 * The done-when gate: a frame drawn below the display resolution sharpens; a full-res (or
 * supersampled) frame is left alone. buffer* is the ACTIVE scene content size, not its pool;
 * display* is the canvas's physical pixel footprint (CSS size × devicePixelRatio).
 */
export function resolveCasSharpenActive(bufferW, bufferH, displayW, displayH) {
  const bw = Math.floor(Number(bufferW) || 0);
  const bh = Math.floor(Number(bufferH) || 0);
  const dw = Math.floor(Number(displayW) || 0);
  const dh = Math.floor(Number(displayH) || 0);
  return bw > 0 && bh > 0 && (dw > bw || dh > bh);
}

// FXAA 3.11 (Timothy Lottes) quality preset 12 — a four-step edge search, the cheapest
// quality row; the brief's cost class for integrated GPUs, where MSAA on the scene target
// is not paid and TAA has no velocity buffer to trust. The thresholds are the FXAA sample
// defaults except subpixel removal, dialled from 0.75 down to 0.25 so thin neon trims keep
// their authored bite instead of reading blurred.
export const FXAA_QUALITY_PRESET = 12;
export const FXAA_EDGE_THRESHOLD = 0.125;
export const FXAA_EDGE_THRESHOLD_MIN = 0.03125; // 1/32 — FXAA's default floor under the relative gate
export const FXAA_SUBPIXEL = 0.25;

/**
 * The FXAA gate: the active raster equals the buffer (nothing for CAS to reconstruct) and
 * the scene target is single-sampled (MSAA already anti-aliases those edges). Callers
 * combine it with the CAS gate — below-display frames take CAS, never both.
 */
export function resolveFxaaActive(contentW, contentH, bufferW, bufferH, sceneSamples) {
  const cw = Math.floor(Number(contentW) || 0);
  const ch = Math.floor(Number(contentH) || 0);
  const bw = Math.floor(Number(bufferW) || 0);
  const bh = Math.floor(Number(bufferH) || 0);
  return (Number(sceneSamples) || 0) <= 0 && bw > 0 && bh > 0 && cw === bw && ch === bh;
}

/** The vendored CasSupportScaling contract: at most four times the input pixel area. */
export function casSupportsScaling(inW, inH, outW, outH) {
  return inW > 0 && inH > 0 && outW > 0 && outH > 0
    && outW * outH <= 4 * inW * inH;
}

// --- CPU CasSetup --------------------------------------------------------------
// Port of ffx_cas.h CasSetup() to JS. The constants are bit-cast containers (floatBitsToUint),
// so the shader reads them back with uintBitsToFloat exactly like the upstream integration.

const _bits = new ArrayBuffer(4);
const _f32 = new Float32Array(_bits);
const _u32 = new Uint32Array(_bits);
function f2u(f) { _f32[0] = f; return _u32[0]; }

// float32 -> IEEE 754 half bits, round-to-nearest. const1.y is packed half data — only the
// scaling path of CasFilter consumes it, but the port stays complete so the constants are
// honest under either mode.
function floatToHalfBits(value) {
  _f32[0] = value;
  const x = _u32[0];
  const sign = (x >>> 16) & 0x8000;
  const exponent = (x >>> 23) & 0xff;
  const mantissa = x & 0x7fffff;
  if (exponent === 255) return sign | (mantissa ? 0x7e00 : 0x7c00);
  const e = exponent - 127 + 15;
  if (e >= 31) return sign | 0x7c00;
  if (e <= 0) {
    if (e < -10) return sign;
    const m = mantissa | 0x800000;
    const shift = 14 - e;
    return sign | ((m >> shift) + ((m >> (shift - 1)) & 1));
  }
  return sign | (e << 10) | ((mantissa + 0x1000) >> 13);
}

export function createCasUniforms() {
  return {
    tSrc: { value: null },
    uConst0: { value: new Uint32Array(4) },
    uConst1: { value: new Uint32Array(4) },
    uInputSize: { value: new Int32Array([1, 1]) },
    uNoScaling: { value: true },
    // Present-mode branch: false runs CasFilter (below-res reconstruction and every CAS-only
    // caller, e.g. uiStageUpscale); true runs FXAA at native size. Set via syncPresentSetup.
    uFxaa: { value: false },
  };
}

export function applyCasSetup(uniforms, sharpness, inW, inH, outW, outH) {
  const c0 = uniforms.uConst0.value;
  const c1 = uniforms.uConst1.value;
  const s = Math.max(0, Math.min(1, Number(sharpness) || 0));
  c0[0] = f2u(inW / outW);
  c0[1] = f2u(inH / outH);
  c0[2] = f2u(0.5 * inW / outW - 0.5);
  c0[3] = f2u(0.5 * inH / outH - 0.5);
  const sharp = -1 / (8 + (5 - 8) * s);
  c1[0] = f2u(sharp);
  c1[1] = floatToHalfBits(sharp) | (floatToHalfBits(0) << 16);
  c1[2] = f2u(8 * inW / outW);
  c1[3] = 0;
  uniforms.uInputSize.value[0] = inW;
  uniforms.uInputSize.value[1] = inH;
  uniforms.uNoScaling.value = inW === outW && inH === outH;
}

// --- Fragment shader -------------------------------------------------------------
// Assembly order per vendor/fidelityfx-cas/README.md: A_GPU/A_GLSL defines, ffx_a.h,
// CasLoad (integer texelFetch, edge-clamped — the documented injection seam), no-op
// CasInput, ffx_cas.h, then a fullscreen main() selecting the two literal CasFilter modes.
export const CAS_FRAG = /* glsl */`
#define A_GPU 1
#define A_GLSL 1
// WebGL2 GLSL ES 3.00 lacks the ES 3.10 bitfield builtins that ABfe/ABfiM reference inside
// ffx_a.h. CasFilter never calls them, but the function definitions must still compile —
// provide identical semantics and remap the builtin names. The vendored text is untouched.
highp uint sfBitfieldExtract(highp uint v,int off,int bits){
  if(bits<=0)return 0u;
  highp uint m=(bits>=32)?0xffffffffu:((1u<<bits)-1u);
  return (v>>off)&m;
}
highp uint sfBitfieldInsert(highp uint v,highp uint ins,int off,int bits){
  highp uint m=(bits>=32)?0xffffffffu:((1u<<bits)-1u);
  return (v&~(m<<off))|((ins&m)<<off);
}
#define bitfieldExtract sfBitfieldExtract
#define bitfieldInsert sfBitfieldInsert
${FFX_A_H}
uniform highp sampler2D tSrc;
uniform highp ivec2 uInputSize;
uniform bool uNoScaling;
AF3 CasLoad(ASU2 p){
  ASU2 bounds=min(ASU2(textureSize(tSrc,0)),uInputSize)-ASU2(1);
  return texelFetch(tSrc,clamp(p,ASU2(0),bounds),0).rgb;
}
void CasInput(inout AF1 r,inout AF1 g,inout AF1 b){}
${FFX_CAS_H}
uniform highp uvec4 uConst0;
uniform highp uvec4 uConst1;
uniform bool uFxaa;
// --- FXAA 3.11 quality, preset 12 -------------------------------------------------
// Lottes' edge-directed search on the presented sRGB bytes: a 5-tap range gate, the
// corner-tap edge direction clamped to an 8-texel span, two along-edge samples kept only
// while their luma stays inside the local range, then a four-step walk (preset 12: 1,2,3,4
// texels) that sizes the subpixel blend. ${FXAA_EDGE_THRESHOLD} is the relative edge
// threshold, ${FXAA_EDGE_THRESHOLD_MIN} its absolute floor, and ${FXAA_SUBPIXEL} caps how far
// a pixel may move toward the along-edge average — the crispness dial.
float FxaaLuma(vec3 rgb){
  return dot(rgb, vec3(0.299, 0.587, 0.114));
}
vec3 FxaaPixelShader(vec2 uv, vec2 rcpFrame){
  vec3 rgbN = texture(tSrc, uv + vec2( 0.0,-1.0) * rcpFrame).rgb;
  vec3 rgbW = texture(tSrc, uv + vec2(-1.0, 0.0) * rcpFrame).rgb;
  vec3 rgbM = texture(tSrc, uv).rgb;
  vec3 rgbE = texture(tSrc, uv + vec2( 1.0, 0.0) * rcpFrame).rgb;
  vec3 rgbS = texture(tSrc, uv + vec2( 0.0, 1.0) * rcpFrame).rgb;
  float lumaM = FxaaLuma(rgbM);
  float lumaN = FxaaLuma(rgbN);
  float lumaW = FxaaLuma(rgbW);
  float lumaE = FxaaLuma(rgbE);
  float lumaS = FxaaLuma(rgbS);
  float lumaMin = min(lumaM, min(min(lumaN, lumaW), min(lumaE, lumaS)));
  float lumaMax = max(lumaM, max(max(lumaN, lumaW), max(lumaE, lumaS)));
  float rangeMax = lumaMax - lumaMin;
  if (rangeMax < max(${FXAA_EDGE_THRESHOLD_MIN}, lumaMax * ${FXAA_EDGE_THRESHOLD})) return rgbM;
  vec3 rgbNW = texture(tSrc, uv + vec2(-1.0,-1.0) * rcpFrame).rgb;
  vec3 rgbNE = texture(tSrc, uv + vec2( 1.0,-1.0) * rcpFrame).rgb;
  vec3 rgbSW = texture(tSrc, uv + vec2(-1.0, 1.0) * rcpFrame).rgb;
  vec3 rgbSE = texture(tSrc, uv + vec2( 1.0, 1.0) * rcpFrame).rgb;
  float lumaNW = FxaaLuma(rgbNW);
  float lumaNE = FxaaLuma(rgbNE);
  float lumaSW = FxaaLuma(rgbSW);
  float lumaSE = FxaaLuma(rgbSE);
  float lumaMinS = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
  float lumaMaxS = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));
  // Edge direction from the corner taps, span-clamped in texel units (reduce floor 1/128).
  vec2 dir = vec2(
    -((lumaNW + lumaNE) - (lumaSW + lumaSE)),
      ((lumaNW + lumaSW) - (lumaNE + lumaSE)));
  float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * 0.001953125, 0.0078125);
  float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
  dir = clamp(dir * rcpDirMin, vec2(-8.0), vec2(8.0));
  float lengthNorm = max(abs(dir.x), abs(dir.y));
  vec2 dirUv = dir * rcpFrame;
  vec3 rgbA = 0.5 * (
    texture(tSrc, uv + dirUv * (1.0 / 3.0 - 0.5)).rgb +
    texture(tSrc, uv + dirUv * (2.0 / 3.0 - 0.5)).rgb);
  vec3 rgbB = rgbA * 0.5 + 0.25 * (
    texture(tSrc, uv + dirUv * -0.5).rgb +
    texture(tSrc, uv + dirUv *  0.5).rgb);
  float lumaB = FxaaLuma(rgbB);
  vec3 rgbFinal = (lumaB < lumaMin || lumaB > lumaMax) ? rgbA : rgbB;
  if (lengthNorm < 0.00001) return rgbM;
  // Preset-12 edge walk: four 1-texel steps each way; a side stops where luma leaves the
  // 3x3 neighbourhood range. No extent on either side means a junction, not an edge.
  vec2 edgeStep = dirUv / lengthNorm;
  float spanPos = 0.0;
  float spanNeg = 0.0;
  bool donePos = false;
  bool doneNeg = false;
  for (int i = 0; i < 4; i++) {
    float dist = float(i + 1);
    if (!donePos) {
      float lumaP = FxaaLuma(texture(tSrc, uv + edgeStep * dist).rgb);
      if (lumaP < lumaMinS || lumaP > lumaMaxS) donePos = true; else spanPos = dist;
    }
    if (!doneNeg) {
      float lumaQ = FxaaLuma(texture(tSrc, uv - edgeStep * dist).rgb);
      if (lumaQ < lumaMinS || lumaQ > lumaMaxS) doneNeg = true; else spanNeg = dist;
    }
    if (donePos && doneNeg) break;
  }
  float spanLength = spanPos + spanNeg;
  if (spanLength <= 0.00001) return rgbM;
  float spanDistance = (spanPos * spanNeg) / spanLength;
  float subpix = clamp(2.0 * spanDistance / spanLength, 0.0, 1.0);
  subpix = subpix * subpix * (3.0 - 2.0 * subpix);
  subpix *= ${FXAA_SUBPIXEL};
  return mix(rgbM, rgbFinal, subpix);
}
// GLSL3 materials declare their own output (three defines gl_FragColor only for GLSL1).
layout(location = 0) out highp vec4 sfCasOut;
void main(){
  // FXAA at native size: input and output texels coincide, so the pixel centre in
  // gl_FragCoord space is the shader's uv. CAS below never reads uFxaa's neighbours.
  if (uFxaa) {
    vec2 inputSize = vec2(uInputSize);
    sfCasOut = vec4(FxaaPixelShader(gl_FragCoord.xy / inputSize, 1.0 / inputSize), 1.0);
    return;
  }
  AU2 ip=AU2(ASU2(gl_FragCoord.xy));
  AF3 c=AF3(0.0,0.0,0.0);
  // The vendor requires literal noScaling arguments. A uniform branch keeps both modes in
  // the one admitted program: a scale transition never creates a new shader variant.
  if(uNoScaling) CasFilter(c.r,c.g,c.b,ip,uConst0,uConst1,true);
  else CasFilter(c.r,c.g,c.b,ip,uConst0,uConst1,false);
  sfCasOut=vec4(c,1.0);
}
`;
