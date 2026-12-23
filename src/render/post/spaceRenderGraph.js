// SpaceFace Flight V3 — capability-aware HDR render graph.
//
// This is an integration-grade replacement for a monolithic bloom wrapper. It
// preserves the existing renderer's strongest choices (half-float scene color,
// ACES, PMREM, selective emissive radiance) while adding depth-derived
// GTAO-lite, multi-scale bloom and one final color-management pass.
//
// Deliberately absent: fake TAA without motion vectors. The graph exposes a
// velocityTexture hook, but temporal resolve must only be enabled after ships,
// particles and camera publish correct motion vectors. Ghosting is not modernity.

import * as THREE from 'three';
import {
  BLOOM_DOWNSAMPLE_FRAG,
  BLOOM_KNEE,
  BLOOM_PYRAMID_NORM,
  BLOOM_UPSAMPLE_FRAG,
  bloomChainWeights,
  bloomLevelCountForSize,
  DEFAULT_BLOOM_STRENGTH,
  DEFAULT_POST_PRESENTATION,
  normalizePackedHdrMode,
  PACKED_HDR_MODE,
  packedHdrTargetOptions,
  POST_GRAIN_FPS,
  probePackedHdrCapability,
  resolveEffectiveSectorPost,
  resolvePostSceneSampleCount,
  SPACE_POST_PRESENTATION_GLSL,
} from './postPresentation.js';
import { CAS_FRAG, CAS_SHARPNESS, applyCasSetup, casSupportsScaling, createCasUniforms } from '../cas.js';
import { planForPreset } from './postChainPlan.js';
import { bindHallShafts, hallUniforms } from './hallShafts.js';
import { recordPostRenderTargetAllocation } from '../postTelemetry.js';
import { prepareExactShaderProgram } from '../shaderLinkReporter.js';
import { LOOK_POST_UNIFORMS } from '../look.js';
import { createSlowTimeMask, SLOW_TIME_MASK_THRESHOLD, SLOW_TIME_POST_UNIFORMS } from './compositeSlowTime.js';
import {
  createAtmosphereCompositeUniforms,
  NOCTURNE_ATMOSPHERE_COMPOSITE_GLSL,
} from '../nocturne/atmosphere.js';

export const RETRY_WORLD_DRAW = Symbol('retry-world-draw');

const POST_DEFAULTS = Object.freeze({
  bloom: true,
  bloomThreshold: 1.0,
  exposure: 1.0,
  acesToneMapping: true,
  ...DEFAULT_POST_PRESENTATION,
});

const FULLSCREEN_VERT = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// The three authored looks. `id` order is the overlay's cycle order; camera.js's
// PHOTO_FILTER_LOOK_DEFAULT names the first entry (keep the two in step).
export const PHOTO_FILTER_LOOKS = Object.freeze([
  Object.freeze({
    id: 'chrome',
    label: 'Chrome',
    lift: Object.freeze([0.0, 0.0, 0.008]),
    gamma: 1.06,
    gain: Object.freeze([1.04, 1.0, 0.97]),
    saturation: 1.08,
  }),
  Object.freeze({
    id: 'warm',
    label: 'Ember',
    lift: Object.freeze([0.012, 0.004, 0.0]),
    gamma: 0.96,
    gain: Object.freeze([1.06, 1.0, 0.9]),
    saturation: 1.12,
  }),
  Object.freeze({
    id: 'mono',
    label: 'Mono',
    lift: Object.freeze([0.0, 0.0, 0.0]),
    gamma: 1.1,
    gain: Object.freeze([1.0, 1.0, 1.0]),
    saturation: 0.0,
  }),
]);

const PHOTO_FILTER_LOOK_BY_ID = new Map(PHOTO_FILTER_LOOKS.map((look) => [look.id, look]));

/** The authored look for `id`; unknown or missing ids resolve to the first authored look. */
export function resolvePhotoFilterLook(id) {
  return PHOTO_FILTER_LOOK_BY_ID.get(id) || PHOTO_FILTER_LOOKS[0];
}

const AO_FRAG = /* glsl */`
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tDepth;
  uniform vec2 uInvResolution;
  uniform mat4 uProjectionInv;
  uniform float uNear;
  uniform float uFar;
  uniform float uRadius;
  uniform float uIntensity;
  uniform float uBias;

  float linearDepth(float d) {
    float z = d * 2.0 - 1.0;
    return (2.0 * uNear * uFar) / max(uFar + uNear - z * (uFar - uNear), 1e-5);
  }

  vec3 viewPosition(vec2 uv, float depth) {
    vec4 clip = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec4 view = uProjectionInv * clip;
    return view.xyz / max(view.w, 1e-6);
  }

  // At a silhouette, take the one-sided slope from the side closest in depth.
  // Use scene texels because AO usually runs at half the scene resolution.
  vec3 depthSlope(ivec2 pixel, ivec2 axis, ivec2 size, vec2 texel, float depth, vec3 position) {
    ivec2 before = max(pixel - axis, ivec2(0));
    ivec2 after = min(pixel + axis, size - 1);
    float beforeDepth = texelFetch(tDepth, before, 0).x;
    float afterDepth = texelFetch(tDepth, after, 0).x;
    bool useBefore = all(equal(after, pixel)) || (any(notEqual(before, pixel))
      && abs(beforeDepth - depth) <= abs(afterDepth - depth));
    ivec2 neighbor = useBefore ? before : after;
    float neighborDepth = useBefore ? beforeDepth : afterDepth;
    // An isolated surface has no slope to the clear background.
    if (neighborDepth >= 0.999999) neighborDepth = depth;
    vec3 delta = viewPosition((vec2(neighbor) + 0.5) * texel, neighborDepth) - position;
    return useBefore ? -delta : delta;
  }

  void main() {
    ivec2 size = textureSize(tDepth, 0);
    vec2 texel = 1.0 / vec2(size);
    ivec2 pixel = ivec2(vUv * vec2(size));
    float depth = texelFetch(tDepth, pixel, 0).x;
    if (depth >= 0.999999) { gl_FragColor = vec4(1.0); return; }
    vec2 centerUv = (vec2(pixel) + 0.5) * texel;
    vec3 p = viewPosition(centerUv, depth);
    vec3 dx = depthSlope(pixel, ivec2(1, 0), size, texel, depth, p);
    vec3 dy = depthSlope(pixel, ivec2(0, 1), size, texel, depth, p);
    vec3 normal = cross(dx, dy);
    float normalLengthSq = dot(normal, normal);
    vec3 n = normalLengthSq > 0.0 ? normal * inversesqrt(normalLengthSq) : vec3(0.0, 0.0, 1.0);
    float z = linearDepth(depth);
    float pixelRadius = clamp(uRadius / max(z, 0.25), 1.5, 18.0);

    const int SAMPLES = 12;
    vec2 dirs[SAMPLES];
    dirs[0]=vec2(1.0,0.0); dirs[1]=vec2(-1.0,0.0);
    dirs[2]=vec2(0.0,1.0); dirs[3]=vec2(0.0,-1.0);
    dirs[4]=normalize(vec2(1.0,1.0)); dirs[5]=normalize(vec2(-1.0,1.0));
    dirs[6]=normalize(vec2(1.0,-1.0)); dirs[7]=normalize(vec2(-1.0,-1.0));
    dirs[8]=normalize(vec2(2.0,1.0)); dirs[9]=normalize(vec2(-2.0,1.0));
    dirs[10]=normalize(vec2(1.0,2.0)); dirs[11]=normalize(vec2(-1.0,-2.0));

    float occ = 0.0;
    float weight = 0.0;
    for (int i=0; i<SAMPLES; i++) {
      float ring = 0.35 + 0.65 * float((i % 3) + 1) / 3.0;
      vec2 suv = clamp(centerUv + dirs[i] * uInvResolution * pixelRadius * ring, vec2(0.001), vec2(0.999));
      ivec2 samplePixel = ivec2(suv * vec2(size));
      float sd = texelFetch(tDepth, samplePixel, 0).x;
      if (sd >= 0.999999) continue;
      vec3 q = viewPosition((vec2(samplePixel) + 0.5) * texel, sd);
      vec3 d = q - p;
      float dist = length(d);
      float nd = max(0.0, dot(n, d / max(dist, 1e-5)) - uBias);
      float range = 1.0 - smoothstep(uRadius * 0.25, uRadius * 1.35, dist);
      occ += nd * range;
      weight += range;
    }
    float ao = 1.0 - clamp((occ / max(weight, 1e-4)) * uIntensity, 0.0, 0.88);
    gl_FragColor = vec4(vec3(ao), 1.0);
  }
`;

const BILATERAL_FRAG = /* glsl */`
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tAo;
  uniform sampler2D tDepth;
  uniform vec2 uInvResolution;
  uniform vec2 uDirection;
  uniform float uSharpness;

  void main() {
    float centerDepth = texture2D(tDepth, vUv).x;
    float sum = 0.0;
    float wsum = 0.0;
    for (int i=-3; i<=3; i++) {
      float fi = float(i);
      vec2 uv = vUv + uDirection * uInvResolution * fi;
      float d = texture2D(tDepth, uv).x;
      float ao = texture2D(tAo, uv).r;
      float spatial = exp(-fi * fi * 0.34);
      float depthW = exp(-abs(d - centerDepth) * uSharpness);
      float w = spatial * depthW;
      sum += ao * w;
      wsum += w;
    }
    gl_FragColor = vec4(vec3(sum / max(wsum, 1e-5)), 1.0);
  }
`;

const COMPOSITE_FRAG = /* glsl */`
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tScene;
  uniform vec4 uSceneUvRect;
  uniform sampler2D tAo;
  uniform sampler2D tBloom0;
  uniform sampler2D tDistortion;
  uniform float uDistortion;
  uniform float uBloomWeight;
  uniform float uAoStrength;
  uniform float uExposure;
  uniform float uAces;
  uniform float uGrade;
  uniform float uToe;
  uniform float uVignette;
  uniform float uGrain;
  uniform float uGrainFrame;
  uniform float uSharpen;
  uniform vec2 uPresentationScale; // presentation pixels per composite pixel (CAS input can be smaller)

  uniform float uPhotoGrade;
  uniform vec3 uFilterLift;
  uniform float uFilterGamma;
  uniform vec3 uFilterGain;
  uniform float uFilterSaturation;
  ${SPACE_POST_PRESENTATION_GLSL}
  ${NOCTURNE_ATMOSPHERE_COMPOSITE_GLSL}
  void main() {
    vec2 uv = uSceneUvRect.xy + vUv * uSceneUvRect.zw;
    if (uDistortion > 0.5) {
      vec3 distortion = texture2D(tDistortion, uv).rgb;
      uv = clamp(uv + distortion.xy * step(1e-5, distortion.z), vec2(0.0), vec2(1.0));
    }
    slowTimeMaskUv = uv;
    float edgeDetail;
    vec3 scene = sampleSpaceIllustratedSceneBounded(tScene, uv, vec2(1.0), edgeDetail);
    // The canonical chain has already tent-upsampled every level into tBloom0.
    vec3 bloom = vec3(0.0);
    if (uBloomWeight != 0.0) bloom = texture2D(tBloom0, uv).rgb * uBloomWeight;
    // AO modulates surfaces. Participating-media radiance is composed afterwards, in linear HDR,
    // so the surface-only approximation cannot darken light scattered in front of those surfaces.
    if (uAoStrength > 0.0) scene *= mix(1.0, texture2D(tAo, uv).r, uAoStrength);
    scene = composeNocturneAtmosphere(scene, uv, uv);
    vec3 spill = bloom;
    vec3 color = composeSpacePostPresentation(
      scene, spill, vUv, gl_FragCoord.xy * uPresentationScale, uExposure, uAces,
      uGrade, uToe, uVignette, uGrain, uGrainFrame
    );
    // Reuse the resolve's bounded scene detail before AO, ink and bloom can bias it.
    if (uSharpen > 0.001) color = clamp(color + edgeDetail * uSharpen, 0.0, 1.0);
    if (uPhotoGrade > 0.5) {
      color = max(color * uFilterGain + uFilterLift, vec3(0.0));
      color = pow(color, vec3(1.0 / max(uFilterGamma, 0.01)));
      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color = mix(vec3(luma), color, uFilterSaturation);
    }
    gl_FragColor = vec4(color, 1.0);
  }
`;

// Round shared edges once. Input and output are bottom-left physical pixels.
export function scaleViewportRect(rect, from, to) {
  const edge = (v, src, dst) => Math.max(0, Math.min(dst, Math.round(v * dst / src)));
  const x = edge(rect.x, from.width, to.width);
  const y = edge(rect.y, from.height, to.height);
  const width = edge(rect.x + rect.width, from.width, to.width) - x;
  const height = edge(rect.y + rect.height, from.height, to.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

// Three stores the canvas viewport in logical units. Restore those before rebinding
// the old target, whose own viewport and scissor are already physical pixels.
export function withSceneViewport(renderer, scene, rect, draw) {
  const target = renderer.getRenderTarget();
  const face = renderer.getActiveCubeFace?.();
  const mip = renderer.getActiveMipmapLevel?.();
  const viewport = renderer.getViewport(new THREE.Vector4());
  const scissor = renderer.getScissor(new THREE.Vector4());
  const test = renderer.getScissorTest();
  const color = renderer.getClearColor(new THREE.Color());
  const alpha = renderer.getClearAlpha();
  const auto = renderer.autoClear;
  const override = scene.overrideMaterial;
  const shadows = renderer.shadowMap;
  const enabled = shadows.enabled;
  const update = shadows.needsUpdate;
  try {
    renderer.setRenderTarget(null);
    const dpr = renderer.getPixelRatio();
    const box = new THREE.Vector4(rect.x, rect.y, rect.width, rect.height).divideScalar(dpr);
    renderer.setViewport(box);
    renderer.setScissor(box);
    renderer.setScissorTest(true);
    shadows.enabled = true;
    shadows.needsUpdate = true;
    renderer.autoClear = true;
    return draw();
  } finally {
    scene.overrideMaterial = override;
    shadows.enabled = enabled;
    shadows.needsUpdate = update;
    renderer.autoClear = auto;
    renderer.setClearColor(color, alpha);
    renderer.setViewport(viewport);
    renderer.setScissor(scissor);
    renderer.setScissorTest(test);
    renderer.setRenderTarget(target, face, mip);
  }
}

export class SpaceRenderGraph {
  constructor(renderer, options = {}) {
    if (!renderer || !renderer.isWebGLRenderer) throw new TypeError('SpaceRenderGraph requires THREE.WebGLRenderer');
    this.renderer = renderer;
    this.readSlowTimeMask = options.readSlowTimeMask;
    this.slowTimeMask = this.readSlowTimeMask ? createSlowTimeMask(renderer, 1, 1) : null;
    const post = resolveEffectiveSectorPost(options, null, POST_DEFAULTS);
    this.options = {
      enabled: options.enabled !== false,
      ao: options.ao !== false,
      bloom: post.bloom !== false,
      renderScale: clamp(finite(options.renderScale, 1), 0.2, 1),
      aoScale: clamp(finite(options.aoScale, 0.5), 0.25, 1),
      bloomStrength: post.bloomStrength,
      bloomThreshold: post.bloomThreshold,
      bloomKnee: finite(options.bloomKnee, BLOOM_KNEE),
      bloomLevels: finite(options.bloomLevels, 2),
      compactBloom: options.compactBloom === true,
      aoStrength: finite(options.aoStrength, 0.72),
      exposure: post.exposure,
      acesToneMapping: post.acesToneMapping,
      grade: post.grade,
      toe: post.toe,
      vignette: post.vignette,
      grain: post.grain,
      qualityPreset: options.qualityPreset,
      packedHdr: options.packedHdr,
      sharpen: options.sharpen,
      sceneSamples: Math.max(0, Number(options.sceneSamples) || 0),
    };
    this.width = 1;
    this.height = 1;
    this.capabilities = Object.freeze({
      webgl2: !!renderer.capabilities.isWebGL2,
      halfFloat: true,
      temporal: false,
      reasonTemporalDisabled: 'motion-vector pass not connected',
    });

    this.neutralAoTexture = solidTexture(255, 255, 255, 255);
    this.blackBloomTexture = solidTexture(0, 0, 0, 255);

    this.quad = new FullscreenQuad();
    this.aoMaterial = shaderMaterial(AO_FRAG, {
      tDepth: null, uInvResolution: new THREE.Vector2(1,1),
      uProjectionInv: new THREE.Matrix4(), uNear: 0.1, uFar: 4000,
      uRadius: 10, uIntensity: 1.2, uBias: 0.02,
    });
    this.blurMaterial = shaderMaterial(BILATERAL_FRAG, {
      tAo: null, tDepth: null, uInvResolution: new THREE.Vector2(1,1),
      uDirection: new THREE.Vector2(1,0), uSharpness: 700,
    });
    this.bloomDownsampleMaterial = shaderMaterial(BLOOM_DOWNSAMPLE_FRAG, {
      ...hallUniforms(this.blackBloomTexture),
      tDiffuse: null,
      uTexel: new THREE.Vector2(1, 1),
      uUvScale: new THREE.Vector2(1, 1),
      uUvOffset: new THREE.Vector2(0, 0),
      uThreshold: this.options.bloomThreshold,
      uKnee: this.options.bloomKnee,
      uBright: 1,
    });
    this.bloomUpsampleMaterial = shaderMaterial(BLOOM_UPSAMPLE_FRAG, {
      tDiffuse: null,
      uTexel: new THREE.Vector2(1, 1),
      uUvScale: new THREE.Vector2(1, 1),
      uScatter: 1,
    });
    this.bloomUpsampleMaterial.blending = THREE.CustomBlending;
    this.bloomUpsampleMaterial.blendEquation = THREE.AddEquation;
    this.bloomUpsampleMaterial.blendSrc = THREE.OneFactor;
    this.bloomUpsampleMaterial.blendDst = THREE.OneFactor;
    this.bloomUpsampleMaterial.blendSrcAlpha = THREE.ZeroFactor;
    this.bloomUpsampleMaterial.blendDstAlpha = THREE.OneFactor;
    this.bloomUpsampleMaterial.transparent = true;
    this.compositeMaterial = shaderMaterial(COMPOSITE_FRAG, {
      uSceneUvRect: new THREE.Vector4(0, 0, 1, 1),
      tScene:null, tAo:null, tBloom0:null,
      tDistortion: this.blackBloomTexture, uDistortion: 0,
      uBloomWeight:0, uAoStrength:this.options.aoStrength,
      uExposure:this.options.exposure, uAces:this.options.acesToneMapping === false ? 0 : 1,
      uGrade:this.options.grade, uToe:this.options.toe,
      uVignette:this.options.vignette, uGrain:this.options.grain, uGrainFrame:0,
      uPresentationScale:new THREE.Vector2(1, 1),
      uSharpen: 0,
      tSlowTimeMask: null, uSlowTimeMaskReady: 0,
      uPhotoGrade: 0, uFilterLift: new THREE.Vector3(), uFilterGamma: 1,
      uFilterGain: new THREE.Vector3(1, 1, 1), uFilterSaturation: 1,
    });
    // The illustrated scene resolve already handles edge coverage. At native
    // size composite straight to the destination, including offscreen exports.
    this.casMaterial = new THREE.ShaderMaterial({
      uniforms: createCasUniforms(), vertexShader: FULLSCREEN_VERT, fragmentShader: CAS_FRAG,
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.casTarget = null;
    // Share the look and slow-time inputs. Each composite binds its own mask for the current frame.
    Object.assign(this.compositeMaterial.uniforms, LOOK_POST_UNIFORMS, {
      uSlowTime: SLOW_TIME_POST_UNIFORMS.uSlowTime,
      uSlowTimeMaskBlur: SLOW_TIME_POST_UNIFORMS.uSlowTimeMaskBlur,
    });
    Object.assign(this.compositeMaterial.uniforms, createAtmosphereCompositeUniforms());
    this._photoFilters = { enabled: false, look: null };
    this.distortionField = null;
    this.distortionProducers = null;
    this.distortionTarget = null;
    this._distortionLive = false;
    this._distortionProducerLiveCount = 0;
    // Runtime owns the shared pass; the graph owns only its binding and already-existing depth.
    this.atmosphere = null;
    this.drawCensus = options && options.drawCensus && typeof options.drawCensus.beginFrame === 'function'
      ? options.drawCensus
      : null;
    // LOAD-21: verified prepareResources receipt for this graph instance —
    // device stores (info/properties/GL identities), size/target key and the
    // distortion-producer scenes already compiled. A retry or door swap on
    // the same graph+device joins it; only newly discovered producers delta in.
    this._preparedReceipt = null;
    this._atmosphereCamera = null;
    this._rendererClearColorScratch = new THREE.Color();
    this._distortionNeutralClear = new THREE.Color(0, 0, 0);
    this.setOptions({});
    this._allocate();
  }

  setSize(width, height, options = null) {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    const resized = w !== this.width || h !== this.height;
    if (resized) {
      this.width = w;
      this.height = h;
      this.slowTimeMask?.resize(w, h);
    }
    // Resolve the new display and world scale together. A capped world can
    // keep its color, depth and bloom targets across a fullscreen transition.
    if (options) this.setOptions(options);
    else if (resized) this._allocate();
    if (this.casTarget && !this._casActive()) {
      this.casTarget.dispose();
      this.casTarget = null;
    }
  }

  setOptions(patch = {}) {
    const previousAoScale = this.options.aoScale;
    const previousAo = this.options.ao;
    const previousPlan = this.postPlan;
    const previousBloomDivisor = previousPlan && this._firstBloomDivisor();
    const previousSamples = this.sceneSamples;
    const previousPacked = this.packedHdrMode;
    Object.assign(this.options, patch);
    this.postPlan = planForPreset(this.options.qualityPreset);
    this.options.ao = this.options.ao !== false;
    this.options.renderScale = clamp(finite(this.options.renderScale, 1), 0.2, 1);
    this.options.aoScale = clamp(finite(this.options.aoScale, 0.5), 0.25, 1);
    const post = resolveEffectiveSectorPost(this.options, null, POST_DEFAULTS);
    this.options.bloom = post.bloom !== false;
    this.options.bloomStrength = post.bloomStrength;
    this.options.bloomThreshold = post.bloomThreshold;
    this.options.exposure = post.exposure;
    this.options.acesToneMapping = post.acesToneMapping;
    this.options.grade = post.grade;
    this.options.toe = post.toe;
    this.options.vignette = post.vignette;
    this.options.grain = post.grain;
    const u = this.compositeMaterial.uniforms;
    u.uAoStrength.value = this.options.ao ? finite(this.options.aoStrength, 0.72) : 0;
    u.uExposure.value = finite(this.options.exposure, 1);
    u.uAces.value = this.options.acesToneMapping === false ? 0 : 1;
    u.uGrade.value = finite(this.options.grade, 0);
    u.uToe.value = finite(this.options.toe, 0);
    u.uVignette.value = finite(this.options.vignette, 0);
    u.uGrain.value = finite(this.options.grain, 0);
    u.uSharpen.value = this.options.sharpen === true ? 0.35 : clamp(finite(this.options.sharpen, 0), 0, 1);
    this._resolveTargetFormat();
    if (this.sceneTarget && (this.sceneTarget.width !== this._scaledWidth()
      || this.sceneTarget.height !== this._scaledHeight()
      || previousAoScale !== this.options.aoScale || previousAo !== this.options.ao
      || previousPlan !== this.postPlan || previousSamples !== this.sceneSamples
      || previousPacked !== this.packedHdrMode || previousBloomDivisor !== this._firstBloomDivisor())) {
      this._allocate();
    } else if (this.sceneTarget) {
      this._syncBloomTargets();
    }
  }

  _resolveTargetFormat() {
    const packed = normalizePackedHdrMode(this.options.packedHdr);
    const requestedSamples = this.options.sceneSamples | 0;
    if (packed !== this._requestedPackedHdr) {
      this._requestedPackedHdr = packed;
      this.packedHdrMode = packed !== PACKED_HDR_MODE.OFF && probePackedHdrCapability(this.renderer).supported
        ? packed : PACKED_HDR_MODE.OFF;
    }
    const sceneMode = this.packedHdrMode === PACKED_HDR_MODE.ALL ? PACKED_HDR_MODE.ALL : PACKED_HDR_MODE.OFF;
    const planSamples = this.postPlan.sceneSamples;
    if (sceneMode === this._sceneMode && requestedSamples === this._requestedSamples
        && planSamples === this._planSamples) return;
    this._sceneMode = sceneMode;
    this._requestedSamples = requestedSamples;
    this._planSamples = planSamples;
    this.sceneSamples = resolvePostSceneSampleCount(this.renderer, requestedSamples, planSamples, packedHdrTargetOptions(sceneMode, true));
  }

  refreshTargetFormat() {
    const previousPacked = this.packedHdrMode;
    const previousSamples = this.sceneSamples;
    this._requestedPackedHdr = undefined;
    this._requestedSamples = undefined;
    this._resolveTargetFormat();
    if (previousPacked !== this.packedHdrMode || previousSamples !== this.sceneSamples) this._allocate();
  }

  renderSceneViewport(scene, camera, rect, buffer) {
    const target = this.sceneTarget;
    const area = scaleViewportRect(rect, buffer, target);
    if (!area) return false;
    const renderer = this.renderer;
    return withSceneViewport(renderer, scene, rect, () => {
      const viewport = target.viewport.clone();
      const scissor = target.scissor.clone();
      const test = target.scissorTest;
      const u = this.compositeMaterial.uniforms;
      // Flight's display hook resets the canvas to full frame. The stage has
      // already bound the display and owns the final quad's rectangle here.
      const displayHook = this.quad.scene.onBeforeRender;
      const scale = u.uPresentationScale.value.clone();
      const ao = u.uAoStrength.value;
      const photo = u.uPhotoGrade.value;
      try {
        // Neutral padding for the resolve taps and bloom pyramid. Each downsample
        // overwrites its whole level before the additive upsample reads it.
        target.scissorTest = false;
        renderer.setRenderTarget(target);
        renderer.setClearColor(0, 1);
        renderer.clear(true, true, true);
        target.viewport.set(area.x, area.y, area.width, area.height);
        target.scissor.copy(target.viewport);
        target.scissorTest = true;
        renderer.setRenderTarget(target);
        if (renderer.render(scene, camera) === false) return false;
        if (this._bloomActive() && this._renderBloom() === false) return false;
        u.uSceneUvRect.value.set(area.x / target.width, area.y / target.height,
          area.width / target.width, area.height / target.height);
        u.uPresentationScale.value.set(1, 1);
        u.uAoStrength.value = u.uPhotoGrade.value = 0;
        this.quad.scene.onBeforeRender = THREE.Scene.prototype.onBeforeRender;
        return this._renderComposite(null, null, true);
      } finally {
        this.quad.scene.onBeforeRender = displayHook;
        target.viewport.copy(viewport);
        target.scissor.copy(scissor);
        target.scissorTest = test;
        u.uSceneUvRect.value.set(0, 0, 1, 1);
        u.uPresentationScale.value.copy(scale);
        u.uAoStrength.value = ao;
        u.uPhotoGrade.value = photo;
      }
    });
  }

  render(scene, camera, frame = {}, gpu = null, gpuOrigin = null, worldGuard = null) {
    const renderer = this.renderer;
    const previousTarget = renderer.getRenderTarget();
    const previousAutoClear = renderer.autoClear;
    const previousOverride = scene.overrideMaterial;
    renderer.autoClear = true;

    const census = this.drawCensus;
    const censusWalk = census ? census.beginFrame() : false;
    if (census) census.lapStart(renderer);
    try {
      this._renderGuardedWorld(scene, camera, gpu, gpuOrigin, worldGuard, frame.withWorldShadows);
      if (frame.confirmWorld) {
        const complete = frame.confirmWorld();
        if (complete === RETRY_WORLD_DRAW) {
          this._renderGuardedWorld(scene, camera, gpu, gpuOrigin, worldGuard, frame.withWorldShadows);
          if (frame.confirmWorld() !== true) return false;
        } else if (complete !== true) return false;
      }
      if (censusWalk) census.sampleScene(scene, camera);
      if (this.options.ao) {
        const timedAo = gpu?.begin('graphAo', gpuOrigin);
        try { if (this._renderAo(camera) === false) return false; }
        finally { if (timedAo) gpu.end(); }
      }
      if (this.atmosphere) {
        // Route/preset changes can select different scene sizes. This is a no-op in steady play.
        this.atmosphere.setSize(this.sceneTarget.width, this.sceneTarget.height);
        this._atmosphereCamera = camera;
        const depth = this.sceneTarget.depthTexture;
        const timedAtmosphere = gpu && this.atmosphere.hasRenderWork?.(depth, camera) !== false
          && gpu.begin('graphAtmosphere', gpuOrigin);
        try {
          const drawn = this.atmosphere.render(depth, camera);
          if (drawn !== false && census) census.lap(renderer, 'atmosphere');
        } finally { if (timedAtmosphere) gpu.end(); }
      }
      if (this._bloomActive()) {
        const timedBloom = gpu?.begin('graphBloom', gpuOrigin);
        try { if (this._renderBloom(scene, camera) === false) return false; }
        finally { if (timedBloom) gpu.end(); }
      }
      this._renderDistortion(camera, gpu, gpuOrigin);
      let maskTexture = null;
      if (this.slowTimeMask && SLOW_TIME_POST_UNIFORMS.uSlowTime.value > SLOW_TIME_MASK_THRESHOLD) {
        const inputs = this.readSlowTimeMask(scene);
        if (inputs) maskTexture = this.slowTimeMask.draw(camera, inputs.boxesAndBodies, inputs.roots, inputs.selectionInk);
      }
      const timedComposite = gpu?.begin('graphComposite', gpuOrigin);
      try {
        this.compositeMaterial.uniforms.uVignette.value = Math.min(1, this.options.vignette + finite(frame.combatVignette, 0));
        const finalTarget = frame.outputTarget || null;
        const present = this._casActive();
        const presented = present ? this._ensureCasTarget() : finalTarget;
        this.compositeMaterial.uniforms.uPresentationScale.value.set(
          present ? this.width / presented.width : 1, present ? this.height / presented.height : 1);
        if (this._renderComposite(presented, maskTexture) === false) {
          return false;
        }
        return !present || this._renderCas(finalTarget) !== false;
      } finally {
        if (timedComposite) gpu.end();
      }
    } finally {
      if (census) census.endFrame();
      scene.overrideMaterial = previousOverride;
      renderer.autoClear = previousAutoClear;
      renderer.setRenderTarget(previousTarget);
    }
  }

  _renderGuardedWorld(scene, camera, gpu, gpuOrigin, worldGuard, withWorldShadows) {
    const shadowMap = withWorldShadows && this.renderer.shadowMap;
    const renderShadows = shadowMap?.render;
    if (renderShadows) {
      // Expose the original caster layers only during shadow traversal.
      shadowMap.render = function (...args) {
        if (args[1] !== scene || args[2] !== camera) return renderShadows.apply(this, args);
        return withWorldShadows(() => renderShadows.apply(this, args));
      };
    }
    try {
      worldGuard?.hide(scene, this.sceneTarget);
      this._renderWorld(scene, camera, gpu, gpuOrigin);
    } finally {
      if (renderShadows) shadowMap.render = renderShadows;
      worldGuard?.restore();
    }
  }

  _renderWorld(scene, camera, gpu, gpuOrigin) {
    const renderer = this.renderer;
    const renderWorldPass = this._renderWorldPass ??= createGraphWorldPass(renderer);
    renderer.setRenderTarget(this.sceneTarget);
    renderer.clear(true, true, true);
    renderWorldPass(() => renderer.render(scene, camera),
      gpu, gpuOrigin, 'graphScene', 'graphShadow');
    if (this.drawCensus) this.drawCensus.lap(renderer, 'scene');
  }

  get sceneColorTexture() { return this.sceneTarget.texture; }
  get depthTexture() { return this.sceneTarget.depthTexture; }
  get distortionTexture() { return this.distortionTarget ? this.distortionTarget.texture : null; }

  // Share the runtime's one transport pass with the default bloom route. Never dispose it here.
  attachAtmosphere(pass) {
    if (pass === this.atmosphere) return;
    this.atmosphere = pass || null;
    this._atmosphereCamera = null;
    if (this.atmosphere) {
      this.atmosphere.setScaleCap?.(this.postPlan.atmosphereScaleCap);
      this.atmosphere.setSize(this.sceneTarget.width, this.sceneTarget.height);
      this.atmosphere.invalidateHistory('render-graph-attached');
    }
    const u = this.compositeMaterial.uniforms;
    u.uNocturneAtmosphere.value = 0;
    u.tNocturneScatter.value = this.blackBloomTexture;
    u.tNocturneDepth.value = this.blackBloomTexture;
    u.tNocturneSceneDepth.value = this.blackBloomTexture;
  }

  // Compatibility: one DistortionField. Prefer attachDistortionProducers when the presenter
  // owns weapon haze plus well slots.
  attachDistortionField(field) {
    this.distortionField = field || null;
  }

  /** Photo filters grade the finished composite before presentation. */
  setPhotoFilters({ enabled = false, look = null } = {}) {
    const nextEnabled = enabled === true;
    const nextLook = resolvePhotoFilterLook(look);
    this._photoFilters.enabled = nextEnabled;
    this._photoFilters.look = nextLook.id;
    const u = this.compositeMaterial.uniforms;
    u.uPhotoGrade.value = nextEnabled ? 1 : 0;
    u.uFilterLift.value.set(...nextLook.lift);
    u.uFilterGamma.value = nextLook.gamma;
    u.uFilterGain.value.set(...nextLook.gain);
    u.uFilterSaturation.value = nextLook.saturation;
  }

  _photoFiltersActive() {
    return this._photoFilters.enabled === true;
  }

  // Stable preallocated collection (weapon haze + well DistortionField pool). The graph never
  // allocates this array; callers must pass the same collection each attach. Clear once, then
  // render every live producer.scene. Asleep when no producer reports hasLive.
  attachDistortionProducers(producers) {
    this.distortionProducers = Array.isArray(producers) ? producers : null;
  }

  diagnostics() {
    const atmosphere = this.atmosphere ? this.atmosphere.getDiagnostics() : null;
    return {
      width: this.width,
      height: this.height,
      drawingBufferWidth: this.width,
      drawingBufferHeight: this.height,
      sceneTargetWidth: this.sceneTarget.width,
      sceneTargetHeight: this.sceneTarget.height,
      renderScale: this.options.renderScale,
      effectiveSceneScale: this.sceneTarget.width / this.width,
      aoScale: this.options.aoScale,
      ao: !!this.options.ao,
      bloom: !!this.options.bloom,
      bloomStrength: finite(this.options.bloomStrength, DEFAULT_BLOOM_STRENGTH),
      bloomThreshold: finite(this.options.bloomThreshold, POST_DEFAULTS.bloomThreshold),
      effectiveBloomStrength: this._effectiveBloomStrength(),
      postStyleScale: 1,
      exposure: finite(this.options.exposure, 1),
      acesToneMapping: this.options.acesToneMapping !== false,
      grade: finite(this.options.grade, 0),
      toe: finite(this.options.toe, 0),
      vignette: this.compositeMaterial.uniforms.uVignette.value,
      grain: finite(this.options.grain, 0),
      grainSource: 'quantized-interleaved-gradient',
      grainFps: POST_GRAIN_FPS,
      bloomLevels: this.bloomTargets.length,
      fullFramePasses: this._casActive() ? 3 : 2,
      bloomPasses: this._bloomActive() ? (this.bloomTargets.length > 0 ? this.bloomTargets.length * 2 - 1 : 0) : 0,
      renderTargetCount: 1 + (this.options.ao ? 2 : 0) + this.bloomTargets.length + 1
        + (this.casTarget ? 1 : 0) + (atmosphere?.targets || 0),
      atmosphere,
      presentationComposite: true,
      presentationParity: 'canonical-base-ao-off-bloom-neutral',
      bloomKernelParity: true,
      passFamilies: {
        scene: 1,
        ao: this.options.ao ? 3 : 0,
        atmosphere: this.atmosphere?.active ? 1 : 0,
        bloom: this._bloomActive() ? (this.bloomTargets.length > 0 ? this.bloomTargets.length * 2 - 1 : 0) : 0,
        distortion: this._distortionLive ? 1 : 0,
        composite: 1,
        photoGrade: 0,
        cas: this._casActive() ? 1 : 0,
      },
      photoFilterLook: this._photoFiltersActive() ? this._photoFilters.look : null,
      edgeResolve: 'illustrated-scene',
      sceneSamples: this.sceneSamples,
      packedHdrMode: this.packedHdrMode,
      distortionProducers: this._distortionProducerLiveCount,
      temporal: false,
      capabilities: this.capabilities,
    };
  }

  openingProgramMaterials() {
    const materials = [this.compositeMaterial, this.casMaterial];
    if (this.options.ao) materials.push(this.aoMaterial, this.blurMaterial);
    if (this._bloomActive()) materials.push(this.bloomDownsampleMaterial);
    if (this.bloomTargets.length > 1) materials.push(this.bloomUpsampleMaterial);
    if (this.atmosphere) materials.push(...this.atmosphere.openingProgramMaterials());
    return materials;
  }

  /**
   * Hand this chain's shaders to the driver at start-up, without drawing. A launch then draws with
   * them instead of building them behind the fight's hulls.
   */
  issuePrograms() {
    const { renderer, quad } = this;
    if (typeof renderer?.compile !== 'function' || !this.distortionTarget) return;
    const previousTarget = renderer.getRenderTarget?.() ?? null;
    const previousMaterial = quad.mesh.material;
    const issue = (material, target) => {
      quad.mesh.material = material;
      renderer.setRenderTarget(target);
      renderer.compile(quad.scene, quad.camera);
    };
    try {
      // The canvas and a target need different output shaders; only these two ever write the canvas.
      for (const material of this.openingProgramMaterials()) {
        if (material !== this.casMaterial) issue(material, this.distortionTarget);
      }
      issue(this.casMaterial, null);
      issue(this.compositeMaterial, null);
    } finally {
      quad.mesh.material = previousMaterial;
      renderer.setRenderTarget(previousTarget);
    }
  }

  async prepareResources(options = {}) {
    const renderer = this.renderer;
    const assertActive = () => {
      if (options.isActive?.() !== false) return;
      const error = new Error('render graph resource owner became inactive');
      error.name = 'AbortError';
      throw error;
    };
    const yieldToMain = typeof options.yieldToMain === 'function'
      ? options.yieldToMain
      : () => Promise.resolve();
    if (!renderer || typeof renderer.initRenderTarget !== 'function') {
      return { skipped: true, reason: 'initRenderTarget unavailable', targets: 0 };
    }
    assertActive();
    // LOAD-21: reuse the verified warm receipt for unchanged bindings. The
    // epoch is this renderer's own device stores — a context rebuild replaces
    // info/properties, a resize changes the size key, an options change flips
    // a pass flag — so a stale receipt can never prove a new device. Newly
    // discovered distortion producers feed in as deltas (compile + link wait
    // for those scenes only); everything else is already linked and allocated.
    const distortionProducersNow = () => (Array.isArray(this.distortionProducers) && this.distortionProducers.length
      ? this.distortionProducers
      : (this.distortionField ? [this.distortionField] : null));
    const compileDistortionProducers = async (producers) => {
      const programs = new Set();
      if (!this.distortionTarget || !producers?.length || typeof renderer.compile !== 'function') return programs;
      const savedTarget = typeof renderer.getRenderTarget === 'function' ? renderer.getRenderTarget() : null;
      const warmCam = options.camera || this.quad.camera;
      try {
        renderer.setRenderTarget(this.distortionTarget);
        for (const producer of producers) {
          const pScene = producer && producer.scene;
          if (!pScene) continue;
          const restored = [];
          pScene.traverse((obj) => {
            if (!obj || !obj.isMesh) return;
            const prevVis = obj.visible;
            const prevCount = obj.isInstancedMesh ? obj.count : null;
            if (!prevVis || (prevCount !== null && prevCount < 1)) {
              restored.push([obj, prevVis, prevCount]);
              obj.visible = true;
              if (prevCount !== null && prevCount < 1) obj.count = 1;
            }
          });
          try {
            options.onPreparationStep?.('compile-distortion-producer', pScene.name);
            renderer.compile(pScene, warmCam);
            pScene.traverse((obj) => {
              if (obj?.isMesh && obj.material && renderer.properties) {
                const prog = renderer.properties.get(obj.material)?.currentProgram;
                if (prog) programs.add(prog);
              }
            });
          } finally {
            for (let r = 0; r < restored.length; r++) {
              const [obj, prevVis, prevCount] = restored[r];
              obj.visible = prevVis;
              if (prevCount !== null) obj.count = prevCount;
            }
          }
          await yieldToMain();
          assertActive();
        }
      } finally {
        renderer.setRenderTarget(savedTarget || null);
      }
      for (const program of programs) {
        options.onPreparationStep?.('link-display-program', program?.name);
        await prepareExactShaderProgram(renderer, program, { isActive: options.isActive });
      }
      assertActive();
      return programs;
    };
    const preparedKey = JSON.stringify([
      this.width, this.height,
      this.sceneTarget?.width, this.sceneTarget?.height, this.sceneTarget?.samples,
      this.sceneTarget?.texture?.format, this.sceneTarget?.texture?.type,
      this.sceneTarget?.texture?.colorSpace,
      this.options.ao === true, this._bloomActive(), this._casActive(),
      !!(options.camera && this.slowTimeMask),
    ]);
    const preparedInfo = renderer.info ?? null;
    const preparedProperties = renderer.properties ?? null;
    const preparedGl = typeof renderer.getContext === 'function' ? renderer.getContext() : null;
    const priorReceipt = this._preparedReceipt;
    if (priorReceipt && priorReceipt.info === preparedInfo
        && priorReceipt.properties === preparedProperties && priorReceipt.gl === preparedGl
        && priorReceipt.key === preparedKey) {
      const freshProducers = (distortionProducersNow() || [])
        .filter((producer) => producer?.scene && !priorReceipt.producers.has(producer.scene));
      if (!freshProducers.length) {
        return { skipped: false, targets: priorReceipt.targets, reused: true };
      }
      await compileDistortionProducers(freshProducers);
      for (const producer of freshProducers) priorReceipt.producers.add(producer.scene);
      return { skipped: false, targets: priorReceipt.targets, reused: true, producersCompiled: freshProducers.length };
    }
    const targets = [
      this.sceneTarget,
      ...(this.options.ao ? [this.aoTarget, this.aoBlurTarget] : []),
      ...(this._bloomActive() ? this.bloomTargets : []),
      // Composite warms against this private destination, but never samples it during admission.
      this.distortionTarget,
      ...(this._casActive() ? [this._ensureCasTarget()] : []),
    ].filter(Boolean);
    const previousTarget = typeof renderer.getRenderTarget === 'function'
      ? renderer.getRenderTarget()
      : null;
    const previousMaterial = this.quad.mesh.material;
    const previousDistortionLive = this._distortionLive;
    const onPreparationStep = options.onPreparationStep;
    let atmosphereTargets = 0;
    const screenPrograms = new Set();
    if (renderer.compile) {
      // The output format changes the program. Dust, TK selection and photo
      // grading are per-draw inputs and never invalidate a linked material.
      for (const target of [this.distortionTarget, null]) {
        assertActive();
        try {
          this.quad.mesh.material = this.compositeMaterial;
          renderer.setRenderTarget(target);
          renderer.compile(this.quad.scene, this.quad.camera);
          const program = renderer.properties?.get(this.compositeMaterial)?.currentProgram;
          if (program) screenPrograms.add(program);
        } finally {
          this.quad.mesh.material = previousMaterial;
          renderer.setRenderTarget(previousTarget);
        }
        await yieldToMain();
      }
      assertActive();
      if (options.camera && this.slowTimeMask) {
        this.slowTimeMask.prepare(options.camera, this.readSlowTimeMask()?.selectionInk);
      }
    }
    try {
      if (this.atmosphere) {
        onPreparationStep?.('prepare-atmosphere');
        this.atmosphere.setSize(this.sceneTarget.width, this.sceneTarget.height);
        await this.atmosphere.prepareResources(yieldToMain);
        assertActive();
        atmosphereTargets = this.atmosphere.getDiagnostics().targets;
      }
      for (const target of targets) {
        await yieldToMain();
        assertActive();
        onPreparationStep?.('initialize-graph-target', target.texture.name);
        renderer.initRenderTarget(target);
      }
      if (this.options.ao) {
        onPreparationStep?.('warm-graph-ao');
        this._renderAo(options.camera);
      }
      if (this._bloomActive()) {
        onPreparationStep?.('warm-graph-bloom');
        this._renderBloom();
      }
      // A real private draw admits the fullscreen quad geometry and its input textures even when
      // AO and bloom are off. Distortion is neutral here, so the destination is never sampled.
      this._distortionLive = false;
      onPreparationStep?.('warm-graph-composite');
      this._renderComposite(this.distortionTarget);
      // Warm attached distortion producers directly against distortionTarget so the first power
      // or weapon distortion never compiles SF_PowerSceneRefraction mid-fight.
      const distortionList = Array.isArray(this.distortionProducers) && this.distortionProducers.length
        ? this.distortionProducers
        : (this.distortionField ? [this.distortionField] : null);
      if (this.distortionTarget && distortionList && typeof renderer.compile === 'function') {
        renderer.setRenderTarget(this.distortionTarget);
        const warmCam = options.camera || this.quad.camera;
        for (let i = 0; i < distortionList.length; i++) {
          const producer = distortionList[i];
          const pScene = producer && producer.scene;
          if (!pScene) continue;
          const restored = [];
          pScene.traverse((obj) => {
            if (!obj || !obj.isMesh) return;
            const prevVis = obj.visible;
            const prevCount = obj.isInstancedMesh ? obj.count : null;
            if (!prevVis || (prevCount !== null && prevCount < 1)) {
              restored.push([obj, prevVis, prevCount]);
              obj.visible = true;
              if (prevCount !== null && prevCount < 1) obj.count = 1;
            }
          });
          try {
            onPreparationStep?.('compile-distortion-producer', pScene.name);
            renderer.compile(pScene, warmCam);
            pScene.traverse((obj) => {
              if (obj?.isMesh && obj.material && renderer.properties) {
                const prog = renderer.properties.get(obj.material)?.currentProgram;
                if (prog) screenPrograms.add(prog);
              }
            });
          } finally {
            for (let r = 0; r < restored.length; r++) {
              const [obj, prevVis, prevCount] = restored[r];
              obj.visible = prevVis;
              if (prevCount !== null) obj.count = prevCount;
            }
          }
        }
      }
      renderer.setRenderTarget(null);
      if (typeof renderer.compile === 'function') {
        // casMaterial is on the opening plan's list whether or not CAS is active at this size, so its
        // program must exist before the first-draw gate probes it (an unlinked material refuses the frame).
        // Both output formats of the composite were issued above. Only
        // reconstruction is left, even when the opening viewport is native.
        const material = this.casMaterial;
        onPreparationStep?.('compile-display-program', material.name);
        this.quad.mesh.material = material;
        renderer.compile(this.quad.scene, this.quad.camera);
        const program = renderer.properties?.get(material)?.currentProgram;
        if (program) screenPrograms.add(program);
      }
    } finally {
      this._distortionLive = previousDistortionLive;
      this.quad.mesh.material = previousMaterial;
      if (typeof renderer.setRenderTarget === 'function') renderer.setRenderTarget(previousTarget || null);
    }
    for (const program of screenPrograms) {
      onPreparationStep?.('link-display-program', program?.name);
      await prepareExactShaderProgram(renderer, program, { isActive: options.isActive });
    }
    await yieldToMain();
    assertActive();
    const preparedProducers = new WeakSet();
    for (const producer of distortionProducersNow() || []) {
      if (producer?.scene) preparedProducers.add(producer.scene);
    }
    this._preparedReceipt = {
      info: preparedInfo, properties: preparedProperties, gl: preparedGl,
      key: preparedKey, targets: targets.length + atmosphereTargets, producers: preparedProducers,
    };
    return { skipped: false, targets: targets.length + atmosphereTargets };
  }

  contextLossResources() {
    return [
      this.sceneTarget,
      this.aoTarget,
      this.aoBlurTarget,
      this.distortionTarget,
      this.casTarget,
      ...(this.bloomTargets || []),
      ...(this.atmosphere ? this.atmosphere.contextLossResources() : []),
      ...(this.slowTimeMask ? this.slowTimeMask.resources() : []),
    ].filter(Boolean);
  }

  dispose() {
    this.attachAtmosphere(null);
    this.slowTimeMask?.dispose();
    this._disposeTargets();
    this.aoMaterial.dispose();
    this.blurMaterial.dispose();
    this.bloomDownsampleMaterial.dispose();
    this.bloomUpsampleMaterial.dispose();
    this.compositeMaterial.dispose();
    this.casMaterial.dispose();
    this.neutralAoTexture.dispose();
    this.blackBloomTexture.dispose();
    this.quad.dispose();
    this.drawCensus = null;
  }

  _renderAo(camera) {
    const renderer = this.renderer;
    const aoU = this.aoMaterial.uniforms;
    aoU.tDepth.value = this.sceneTarget.depthTexture;
    aoU.uInvResolution.value.set(1/this.aoTarget.width, 1/this.aoTarget.height);
    aoU.uProjectionInv.value.copy(camera.projectionMatrixInverse);
    aoU.uNear.value = camera.near;
    aoU.uFar.value = camera.far;
    if (!this.quad.render(renderer, this.aoMaterial, this.aoTarget)) return false;
    if (this.drawCensus) this.drawCensus.lap(renderer, 'ao');

    const blurU = this.blurMaterial.uniforms;
    blurU.tDepth.value = this.sceneTarget.depthTexture;
    blurU.uInvResolution.value.set(1/this.aoTarget.width, 1/this.aoTarget.height);
    blurU.tAo.value = this.aoTarget.texture;
    blurU.uDirection.value.set(1,0);
    if (!this.quad.render(renderer, this.blurMaterial, this.aoBlurTarget)) return false;
    if (this.drawCensus) this.drawCensus.lap(renderer, 'ao');
    blurU.tAo.value = this.aoBlurTarget.texture;
    blurU.uDirection.value.set(0,1);
    const aoOk = this.quad.render(renderer, this.blurMaterial, this.aoTarget);
    if (aoOk && this.drawCensus) this.drawCensus.lap(renderer, 'ao');
    return aoOk;
  }

  _renderBloom(scene, camera) {
    const renderer = this.renderer;
    const levels = this.bloomTargets.length;
    const down = this.bloomDownsampleMaterial.uniforms;
    const shaftLevel = bindHallShafts(down, scene, camera, this.sceneTarget.depthTexture,
      this.blackBloomTexture, this._firstBloomDivisor(), levels);
    const exposure = this.options.exposure;
    down.uThreshold.value = this.options.bloomThreshold / exposure;
    down.uKnee.value = this.options.bloomKnee / exposure;
    let source = this.sceneTarget.texture;
    let sourceW = this.sceneTarget.width;
    let sourceH = this.sceneTarget.height;
    for (let i = 0; i < levels; i++) {
      const target = this.bloomTargets[i];
      down.tDiffuse.value = source;
      const spacing = i === 0 ? this._firstBloomDivisor() / 2 : 1;
      down.uTexel.value.set(spacing / sourceW, spacing / sourceH);
      down.uUvScale.value.set(1, 1);
      down.uUvOffset.value.set(0, 0);
      down.uBright.value = i === 0 ? 1 : 0;
      // Level 1 contributes half as much as the compact and balanced first level.
      down.uHallGain.value = i === shaftLevel ? (i === 1 ? 2 : 1) : 0;
      if (!this.quad.render(renderer, this.bloomDownsampleMaterial, target)) return false;
      if (this.drawCensus) this.drawCensus.lap(renderer, 'bloom');
      source = target.texture;
      sourceW = target.width;
      sourceH = target.height;
    }
    const up = this.bloomUpsampleMaterial.uniforms;
    const { scatter } = bloomChainWeights(levels);
    for (let i = levels - 2; i >= 0; i--) {
      const sourceTarget = this.bloomTargets[i + 1];
      up.tDiffuse.value = sourceTarget.texture;
      up.uTexel.value.set(1 / sourceTarget.width, 1 / sourceTarget.height);
      up.uUvScale.value.set(1, 1);
      up.uScatter.value = scatter[i];
      if (!this.quad.render(renderer, this.bloomUpsampleMaterial, this.bloomTargets[i])) return false;
      if (this.drawCensus) this.drawCensus.lap(renderer, 'bloom');
    }
    return true;
  }

  _renderComposite(outputTarget, maskTexture = null, scoped = false) {
    const u = this.compositeMaterial.uniforms;
    u.tSlowTimeMask.value = maskTexture;
    u.uSlowTimeMaskReady.value = maskTexture ? 1 : 0;
    if (!scoped && this.atmosphere) {
      this.atmosphere.bindComposite(u, this.sceneTarget.depthTexture, this._atmosphereCamera, this.blackBloomTexture);
    } else {
      u.uNocturneAtmosphere.value = 0;
      u.tNocturneScatter.value = this.blackBloomTexture;
      u.tNocturneDepth.value = this.blackBloomTexture;
      u.tNocturneSceneDepth.value = this.blackBloomTexture;
    }
    u.tScene.value = this.sceneTarget.texture;
    u.tAo.value = !scoped && this.options.ao ? this.aoTarget.texture : this.neutralAoTexture;
    const bloomActive = this._bloomActive();
    u.tBloom0.value = bloomActive ? this.bloomTargets[0].texture : this.blackBloomTexture;
    u.uBloomWeight.value = bloomActive
      ? bloomChainWeights(this.bloomTargets.length).composite * this._effectiveBloomStrength() * BLOOM_PYRAMID_NORM : 0;
    u.tDistortion.value = !scoped && this._distortionLive && this.distortionTarget
      ? this.distortionTarget.texture
      : this.blackBloomTexture;
    u.uDistortion.value = !scoped && this._distortionLive ? 1 : 0;
    if (this.options.grain > 0.001) {
      const timeS = (typeof performance !== 'undefined' ? performance.now() : Date.now()) * 0.001;
      u.uGrainFrame.value = Math.floor(timeS * POST_GRAIN_FPS);
    }
    const ok = this.quad.render(this.renderer, this.compositeMaterial, outputTarget);
    if (ok && this.drawCensus) this.drawCensus.lap(this.renderer, 'composite');
    return ok;
  }

  _effectiveBloomStrength() {
    return this.options.bloom === false
      ? 0
      : Math.max(0, finite(this.options.bloomStrength, DEFAULT_BLOOM_STRENGTH));
  }

  _bloomActive() {
    return this._effectiveBloomStrength() > 0.0001;
  }

  _firstBloomDivisor() {
    return this.options.compactBloom ? 4 : this.postPlan.bloomFirstLevelDivisor;
  }

  _syncBloomTargets() {
    const levels = !this._bloomActive() ? 0 : this.options.compactBloom ? 1
      : bloomLevelCountForSize(this.width, this.height, this.options.bloomLevels);
    while (this.bloomTargets.length > levels) this.bloomTargets.pop().dispose();
    const divisor = this._firstBloomDivisor();
    for (let i = this.bloomTargets.length; i < levels; i++) {
      const scale = divisor * (1 << i);
      const w = Math.max(1, Math.floor(this.sceneTarget.width / scale));
      const h = Math.max(1, Math.floor(this.sceneTarget.height / scale));
      this.bloomTargets.push(hdrTarget(w, h, false, 0, this.packedHdrMode));
    }
  }

  _allocate() {
    this._disposeTargets();
    const rw = this._scaledWidth();
    const rh = this._scaledHeight();
    this.sceneTarget = hdrTarget(rw, rh, true, this.sceneSamples, this._sceneMode);
    this.aoTarget = null;
    this.aoBlurTarget = null;
    if (this.options.ao) {
      const aw = Math.max(1, Math.floor(rw * this.options.aoScale));
      const ah = Math.max(1, Math.floor(rh * this.options.aoScale));
      this.aoTarget = ldrTarget(aw, ah);
      this.aoBlurTarget = ldrTarget(aw, ah);
    }
    this.bloomTargets = [];
    this._syncBloomTargets();
    const dw = Math.max(1, Math.floor(rw / this.postPlan.distortionDivisor));
    const dh = Math.max(1, Math.floor(rh / this.postPlan.distortionDivisor));
    this.distortionTarget = hdrTarget(dw, dh, false, 0);
    this.distortionTarget.texture.name = 'SpaceRenderGraph:Distortion';
    if (this.atmosphere) {
      this.atmosphere.setScaleCap?.(this.postPlan.atmosphereScaleCap);
      this.atmosphere.setSize(rw, rh);
    }
  }

  _forEachDistortionProducer(fn) {
    const collection = this.distortionProducers;
    if (collection && collection.length) {
      for (let i = 0; i < collection.length; i++) fn(collection[i]);
      return;
    }
    if (this.distortionField) fn(this.distortionField);
  }

  _renderDistortion(camera, gpu, gpuOrigin) {
    this._distortionLive = false;
    this._distortionProducerLiveCount = 0;
    if (!this.distortionTarget || !camera) return;
    let liveCount = 0;
    this._forEachDistortionProducer((producer) => {
      if (producer && producer.hasLive && producer.scene) liveCount++;
    });
    if (liveCount === 0) return;
    const renderer = this.renderer;
    const priorClearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(this._rendererClearColorScratch);
    const priorAutoClear = renderer.autoClear;
    const timedDistortion = gpu?.begin('graphDistortion', gpuOrigin);
    renderer.autoClear = false;
    try {
      renderer.setClearColor(this._distortionNeutralClear, 0);
      renderer.setRenderTarget(this.distortionTarget);
      renderer.clear(true, true, false);
      this._forEachDistortionProducer((producer) => {
        if (producer && producer.hasLive && producer.scene) {
          renderer.render(producer.scene, camera);
          if (this.drawCensus) this.drawCensus.lap(renderer, 'distortion');
        }
      });
    } finally {
      if (timedDistortion) gpu.end();
      renderer.autoClear = priorAutoClear;
      renderer.setClearColor(this._rendererClearColorScratch, priorClearAlpha);
    }
    this._distortionLive = true;
    this._distortionProducerLiveCount = liveCount;
  }

  _scaledWidth() {
    return Math.max(1, Math.round(this.width * this.options.renderScale));
  }

  _scaledHeight() {
    return Math.max(1, Math.round(this.height * this.options.renderScale));
  }

  _casActive() {
    return this.sceneTarget != null
      && (this.sceneTarget.width < this.width || this.sceneTarget.height < this.height);
  }

  _casScales() {
    return this._casActive() && casSupportsScaling(this.sceneTarget.width, this.sceneTarget.height, this.width, this.height);
  }

  _ensureCasTarget() {
    const w = this._casScales() ? this.sceneTarget.width : this.width;
    const h = this._casScales() ? this.sceneTarget.height : this.height;
    if (!this.casTarget || this.casTarget.width !== w || this.casTarget.height !== h) {
      if (this.casTarget) this.casTarget.dispose();
      recordPostRenderTargetAllocation('renderGraph:cas');
      this.casTarget = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.UnsignedByteType, format: THREE.RGBAFormat,
        magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter,
        depthBuffer: false, stencilBuffer: false,
      });
      this.casTarget.texture.name = 'SpaceRenderGraph:Cas';
    }
    return this.casTarget;
  }

  _renderCas(outputTarget) {
    const u = this.casMaterial.uniforms;
    u.tSrc.value = this.casTarget.texture;
    applyCasSetup(u, CAS_SHARPNESS, this.casTarget.width, this.casTarget.height, this.width, this.height);
    const ok = this.quad.render(this.renderer, this.casMaterial, outputTarget);
    u.tSrc.value = null;
    if (ok && this.drawCensus) this.drawCensus.lap(this.renderer, 'cas');
    return ok;
  }

  _disposeTargets() {
    for (const target of [this.sceneTarget,this.aoTarget,this.aoBlurTarget,this.distortionTarget,...(this.bloomTargets||[])]) {
      if (target) target.dispose();
    }
    this.sceneTarget = this.aoTarget = this.aoBlurTarget = this.distortionTarget = null;
    this.bloomTargets = [];
    if (this.casTarget) this.casTarget.dispose();
    this.casTarget = null;
  }
}

// Three submits the shadow map inside its world draw. Reuse the timer callback at that
// boundary so the real shadow and color draws keep their order and never nest queries.
function createGraphWorldPass(renderer) {
  let renderShadows;
  let activeGpu;
  let activeOrigin;
  let activeWorldLabel;
  let activeShadowLabel;
  let worldTimed = false;
  let sawShadowBoundary = false;
  function timeShadowDraw(lights, scene, camera, exactTargetDrawables) {
    if (sawShadowBoundary) return renderShadows.call(this, lights, scene, camera, exactTargetDrawables);
    sawShadowBoundary = true;
    let shadowTimed = false;
    for (let i = 0; i < lights.length; i++) {
      const shadow = lights[i].shadow;
      if (shadow && (shadow.autoUpdate !== false || shadow.needsUpdate !== false)) {
        shadowTimed = activeGpu.begin(activeShadowLabel, activeOrigin);
        break;
      }
    }
    try {
      return renderShadows.call(this, lights, scene, camera, exactTargetDrawables);
    } finally {
      if (shadowTimed) activeGpu.end();
      worldTimed = activeGpu.begin(activeWorldLabel, activeOrigin);
    }
  }
  return function renderWorldPass(draw, gpu, origin, worldLabel, shadowLabel) {
    if (!gpu) return renderWithoutAutoClear(renderer, draw);
    const shadows = renderer.shadowMap;
    renderShadows = shadows?.render;
    const splitShadows = typeof renderShadows === 'function' && shadows.enabled !== false
      && (shadows.autoUpdate !== false || shadows.needsUpdate !== false);
    worldTimed = false;
    if (splitShadows) {
      sawShadowBoundary = false;
      activeGpu = gpu;
      activeOrigin = origin;
      activeWorldLabel = worldLabel;
      activeShadowLabel = shadowLabel;
      shadows.render = timeShadowDraw;
    } else {
      worldTimed = gpu.begin(worldLabel, origin);
    }
    try {
      return renderWithoutAutoClear(renderer, draw);
    } finally {
      if (splitShadows) shadows.render = renderShadows;
      renderShadows = activeGpu = activeOrigin = null;
      if (worldTimed) gpu.end();
    }
  };
}

// Runs one render() with autoClear suppressed: callers clear their target explicitly
// (or write every texel of it), so the renderer's own clear would only re-clear.
function renderWithoutAutoClear(renderer, draw) {
  const previousAutoClear = renderer.autoClear;
  renderer.autoClear = false;
  try {
    return draw();
  } finally {
    renderer.autoClear = previousAutoClear;
  }
}

// W140 F-A: vendored renderQuadPass draws the fixed quad scene without the
// scene-graph prelude; mock/alternate renderers without it take the identical
// upstream pass through render().
function renderQuadScene(renderer, scene, camera) {
  const info = renderer.info;
  const previousFrame = info?.render?.frame;
  const previousCalls = info?.render?.calls;
  const result = typeof renderer.renderQuadPass === 'function'
    ? renderer.renderQuadPass(scene, camera)
    : renderer.render(scene, camera);
  if (result === false) return false;
  // Three can decline the only draw in this scene without throwing or clearing the
  // destination. A prior pass's calls cannot prove a fresh fullscreen result.
  if (!Number.isFinite(previousFrame) || !Number.isFinite(previousCalls)) return true;
  return info.render.frame > previousFrame
    && info.render.calls > (info.autoReset === true ? 0 : previousCalls);
}

class FullscreenQuad {
  constructor() {
    this.camera = new THREE.OrthographicCamera(-1,1,1,-1,0,1);
    this.scene = new THREE.Scene();
    this.scene.userData.spacefaceFullscreenPass = true;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2,2), new THREE.MeshBasicMaterial());
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }
  render(renderer, material, target) {
    this.mesh.material = material;
    renderer.setRenderTarget(target || null);
    // No clear: the 2x2 quad covers the whole target and the materials used here are
    // all NoBlending/depthTest:false/depthWrite:false with no discard, so every texel
    // is unconditionally overwritten — a prior clear can never be observed.
    return renderWithoutAutoClear(renderer, () => renderQuadScene(renderer, this.scene, this.camera));
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

function shaderMaterial(fragmentShader, values) {
  const uniforms = {};
  for (const [key,value] of Object.entries(values)) uniforms[key] = { value };
  return new THREE.ShaderMaterial({
    uniforms, vertexShader: FULLSCREEN_VERT, fragmentShader,
    depthTest:false, depthWrite:false, blending:THREE.NoBlending, toneMapped:false,
  });
}

function solidTexture(r, g, b, a) {
  const texture = new THREE.DataTexture(
    new Uint8Array([r, g, b, a]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType,
  );
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

function hdrTarget(width, height, depth = false, samples = 0, packedMode = PACKED_HDR_MODE.OFF) {
  recordPostRenderTargetAllocation('renderGraph:hdr');
  const target = new THREE.WebGLRenderTarget(width, height, {
    ...packedHdrTargetOptions(packedMode, depth), samples,
  });
  target.texture.name = 'SpaceRenderGraph:HDR';
  if (depth) {
    target.depthTexture = new THREE.DepthTexture(width,height,THREE.UnsignedIntType);
    target.depthTexture.format = THREE.DepthFormat;
    target.depthTexture.name = 'SpaceRenderGraph:Depth';
  }
  return target;
}

function ldrTarget(width,height) {
  recordPostRenderTargetAllocation('renderGraph:ldr');
  return new THREE.WebGLRenderTarget(width,height,{
    type:THREE.UnsignedByteType, format:THREE.RGBAFormat,
    minFilter:THREE.LinearFilter, magFilter:THREE.LinearFilter,
    depthBuffer:false, stencilBuffer:false,
  });
}

function clamp(v,lo,hi){return Math.max(lo,Math.min(hi,v));}
function finite(v,fallback){return Number.isFinite(v)?v:fallback;}
