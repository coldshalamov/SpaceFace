// NOCTURNE participating media. This is single-scattering radiative transport through bounded
// ellipsoids, not a beam mesh. The pass reads the scene's real depth, integrates Beer-Lambert
// extinction and point/spot irradiance, and reprojects its low-resolution history. Empty space
// has exactly zero optical depth. All GPU/storage budgets are fixed at construction/preset time.
import * as THREE from 'three';
import { extendProjectedBox, FullscreenPass } from '../post/fullscreenPass.js';
import { finite, clampNumber } from '../../core/math.js';
import { LOOK_HEADLIGHT } from '../../data/lookMoods.js';
import { BOW_WORLD_PROFILE } from '../localLightShader.js';
import { bindProjectorShadow, emptyComparisonMap, PROJECTOR_SHADOW_GLSL } from './projectorShadow.js';
import { emptyLightField } from './wreckLightField.js';
import { copyTube, TUBE_SHADOW, tubeUniforms } from './tubeOcclusion.js';
import { BOW_CONTACT, projectBow } from './bowContact.js';

export const NOCTURNE_MEDIA_CAP = 4;
export const NOCTURNE_SCATTER_LIGHT_CAP = 6;
export const NOCTURNE_ATMOSPHERE_QUALITY = Object.freeze({
  integrated: Object.freeze({ scale: 0.25, steps: 12, history: 0.72 }),
  balanced: Object.freeze({ scale: 0.5, steps: 18, history: 0.8 }),
  high: Object.freeze({ scale: 0.5, steps: 28, history: 0.86 }),
});

const MAX_STEPS = 28;
const component = (v, key, index, fallback = 0) => finite(v?.[key] ?? v?.[index], fallback);

/** CPU reference used by validation and authoring tools; density is extinction per world unit. */
export function beerLambertTransmittance(density, distance) {
  return Math.exp(-Math.max(0, finite(density)) * Math.max(0, finite(distance)));
}

export function nocturneAtmosphereQuality(value) {
  if (value === 'high' || value === 'ultra' || value === 'cinematic') return 'high';
  if (value === 'low' || value === 'integrated' || value === 'mobile' || value === 'battery') return 'integrated';
  return 'balanced';
}

// Two transport texels cover the composite's bilinear footprint and rounding.
function projectMediaBounds(uniforms, projection, corner, width, height) {
  const bounds = uniforms.uNocturneBounds.value.set(Infinity, Infinity, -Infinity, -Infinity);
  for (let i = 0; i < uniforms.uMediumCount.value; i++) {
    const c = uniforms.uMediumCenter.value[i], r = uniforms.uMediumRadii.value[i];
    if (!extendProjectedBox(bounds, projection, corner, c.x, c.y, c.z, r.x, r.y, r.z)) return bounds.set(0, 0, 1, 1);
  }
  return bounds.set(bounds.x - 2 / width, bounds.y - 2 / height, bounds.z + 2 / width, bounds.w + 2 / height);
}

const MEDIA_BOUNDS_GLSL = /* glsl */`
  uniform vec4 uNocturneBounds;
  bool outsideNocturneMedia(vec2 uv) {
    return any(lessThan(uv, uNocturneBounds.xy)) || any(greaterThan(uv, uNocturneBounds.zw));
  }
`;

export function createAtmosphereCompositeUniforms() {
  return {
    tNocturneScatter: { value: null },
    tNocturneDepth: { value: null },
    tNocturneSceneDepth: { value: null },
    uNocturneAtmosphere: { value: 0 },
    uNocturneBounds: { value: new THREE.Vector4(0, 0, 1, 1) },
    uNocturneTexel: { value: new THREE.Vector2(1, 1) },
    uNocturneNearFar: { value: new THREE.Vector2(0.1, 1000) },
    uNocturneOrthographic: { value: 0 },
  };
}

// Four depth-weighted taps reconstruct scattering independently of RGB scene filtering. History
// depth is logarithmic view distance (RG16F), avoiding the precision collapse of raw hardware
// depth stored in a half float. The final HDR sample carries transmittance in alpha.
export const NOCTURNE_ATMOSPHERE_COMPOSITE_GLSL = /* glsl */`
  uniform sampler2D tNocturneScatter;
  uniform sampler2D tNocturneDepth;
  uniform sampler2D tNocturneSceneDepth;
  uniform float uNocturneAtmosphere;
  ${MEDIA_BOUNDS_GLSL}
  uniform vec2 uNocturneTexel;
  uniform vec2 uNocturneNearFar;
  uniform float uNocturneOrthographic;
  float nocturneViewDepth(float d) {
    float n = uNocturneNearFar.x, f = uNocturneNearFar.y;
    return mix(n * f / max(f - d * (f - n), 0.00001), n + d * (f - n), uNocturneOrthographic);
  }
  float depthWeight(vec2 h, bool sky, float viewDepth, float tolerance) {
    if (sky != (h.y > 0.5)) return 0.0;
    return exp(-abs(viewDepth - (exp2(h.x) - 1.0)) / tolerance);
  }
  vec4 sampleNocturneAtmosphere(vec2 uv, vec2 depthUv) {
    vec2 p = uv / uNocturneTexel - 0.5;
    ivec2 base = ivec2(floor(p));
    ivec2 last = textureSize(tNocturneDepth, 0) - 1;
    ivec2 lo = clamp(base, ivec2(0), last);
    ivec2 hi = clamp(base + 1, ivec2(0), last);
    vec2 a = texelFetch(tNocturneDepth, lo, 0).rg;
    vec2 b = texelFetch(tNocturneDepth, ivec2(hi.x, lo.y), 0).rg;
    vec2 c = texelFetch(tNocturneDepth, ivec2(lo.x, hi.y), 0).rg;
    vec2 d = texelFetch(tNocturneDepth, hi, 0).rg;
    // Vacuum is exactly (zero radiance, unit transmittance), under every
    // weighting including the rejection case. No scene or scatter read.
    // Preserve the sky bit on a mixed footprint and the equal-depth path.
    vec4 tags = vec4(a.y, b.y, c.y, d.y);
    if (all(greaterThan(abs(tags - 0.5), vec4(1.0)))) return vec4(0.0, 0.0, 0.0, 1.0);
    tags = clamp(tags, 0.0, 1.0);
    a.y = tags.x; b.y = tags.y; c.y = tags.z; d.y = tags.w;
    float depth = textureLod(tNocturneSceneDepth, depthUv, 0.0).r;
    float viewDepth = nocturneViewDepth(depth);
    bool sky = depth > 0.999999;
    float tolerance = max(0.5, viewDepth * 0.015);
    float wa = depthWeight(a, sky, viewDepth, tolerance);
    // Equal depth AND sky tags give the four taps one common factor.
    // It cancels in the normalized filter, so use the scatter target's
    // hardware bilinear interpolation. Keep the old rejection threshold.
    if (a == b && a == c && a == d && wa > 0.00011) {
      return textureLod(tNocturneScatter, uv, 0.0);
    }
    vec2 f = fract(p);
    vec2 g = 1.0 - f;
    vec4 weights = vec4(g.x * g.y, f.x * g.y, g.x * f.y, f.x * f.y)
      * vec4(wa, depthWeight(b, sky, viewDepth, tolerance),
                 depthWeight(c, sky, viewDepth, tolerance), depthWeight(d, sky, viewDepth, tolerance));
    float total = dot(weights, vec4(1.0));
    // At a thin foreground edge none of the coarse rays may hit the same surface. Failing clear
    // preserves the edge; borrowing a background ray would paint a luminous halo through it.
    if (total <= 0.0001) return vec4(0.0, 0.0, 0.0, 1.0);
    return (texelFetch(tNocturneScatter, lo, 0) * weights.x
          + texelFetch(tNocturneScatter, ivec2(hi.x, lo.y), 0) * weights.y
          + texelFetch(tNocturneScatter, ivec2(lo.x, hi.y), 0) * weights.z
          + texelFetch(tNocturneScatter, hi, 0) * weights.w) / total;
  }
  vec3 composeNocturneAtmosphere(vec3 scene, vec2 uv, vec2 depthUv) {
    if (uNocturneAtmosphere < 0.5 || outsideNocturneMedia(uv)) return scene;
    vec4 medium = sampleNocturneAtmosphere(uv, depthUv);
    return scene * clamp(medium.a, 0.0, 1.0) + max(medium.rgb, vec3(0.0));
  }
`;

const VERTEX = /* glsl */`
  out vec2 vUv;
  void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const FRAGMENT = /* glsl */`
  precision highp float;
  in vec2 vUv;
  layout(location = 0) out vec4 outScatter;
  layout(location = 1) out vec2 outDepth;
  uniform sampler2D tDepth;
  uniform sampler2D tHistory;
  uniform sampler2D tHistoryDepth;
  uniform sampler2D tShadow;
  uniform sampler2DShadow tShadowCompare;
  uniform highp sampler3D tWreck;
  uniform vec4 uWreck;
  uniform mat4 uInverseViewProjection;
  uniform mat4 uView;
  uniform mat4 uPreviousViewProjection;
  uniform mat4 uPreviousView;
  uniform mat4 uShadowMatrix;
  uniform vec2 uDepthScale;
  uniform vec2 uShadowTexel;
  uniform vec3 uCamera;
  uniform vec4 uMediumCenter[${NOCTURNE_MEDIA_CAP}];
  uniform vec4 uMediumRadii[${NOCTURNE_MEDIA_CAP}];
  uniform vec4 uMediumAlbedo[${NOCTURNE_MEDIA_CAP}];
  uniform vec4 uLightPosition[${NOCTURNE_SCATTER_LIGHT_CAP}];
  uniform vec4 uLightColor[${NOCTURNE_SCATTER_LIGHT_CAP}];
  uniform vec4 uLightDirection[${NOCTURNE_SCATTER_LIGHT_CAP}];
  uniform vec4 uLightShape[${NOCTURNE_SCATTER_LIGHT_CAP}];
  uniform int uMediumCount;
  uniform int uLightCount;
  uniform int uSteps;
  uniform int uShadowLight;
  uniform float uShadowBias;
  uniform float uShadowEncoding;
  uniform float uShadowReversed;
  uniform float uHistory;
  uniform float uFrame;
  uniform float uOrthographic;
  ${MEDIA_BOUNDS_GLSL}
  #include <packing>

  vec3 reconstruct(vec2 uv, float depth) {
    vec4 p = uInverseViewProjection * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    return p.xyz / p.w;
  }
  vec2 mediumInterval(vec3 ro, vec3 rd, int i) {
    vec3 o = (ro - uMediumCenter[i].xyz) / uMediumRadii[i].xyz;
    vec3 d = rd / uMediumRadii[i].xyz;
    if (float(i) == uWreck.w) {
      vec3 inv = mix(vec3(-1.0),vec3(1.0),step(vec3(0.0),d)) / max(abs(d),vec3(1.e-9));
      vec3 a = (-1.0 - o)*inv, b = (1.0 - o)*inv;
      vec3 nearT = min(a,b), farT = max(a,b);
      return vec2(max(0.0,max(nearT.x,max(nearT.y,nearT.z))), min(farT.x,min(farT.y,farT.z)));
    }
    float a = dot(d, d), b = dot(o, d), c = dot(o, o) - 1.0;
    float discriminant = b * b - a * c;
    if (discriminant <= 0.0) return vec2(1e20, -1e20);
    float root = sqrt(discriminant);
    return vec2(max(0.0, (-b - root) / a), (-b + root) / a);
  }
  ${PROJECTOR_SHADOW_GLSL}
  ${TUBE_SHADOW}
  ${BOW_CONTACT}
  float phaseHG(float cosine, float g) {
    float d = max(0.04, 1.0 + g * g - 2.0 * g * cosine);
    return (1.0 - g * g) * (1.0 / 12.5663706144) * inversesqrt(d) / d;
  }
  vec3 scatterLight(int j, vec3 p, vec3 viewDirection, float g) {
    // Directional lights have no range or cone. For local lights a zero
    // quartic fade or cone means no contribution, before the decay power
    // and phase function. This runs for every light at every occupied step.
    float kind = uLightPosition[j].w;
    vec3 L;
    float attenuation = 1.0;
    if (kind > 1.5) {
      L = -uLightDirection[j].xyz;
    } else {
      vec3 toLight = uLightPosition[j].xyz - p;
      float d2 = dot(toLight, toLight);
      float range = uLightShape[j].x;
      float r2 = range > 0.0 ? d2 / (range * range) : 0.0;
      float fade = max(1.0 - r2 * r2, 0.0);
      if (fade == 0.0) return vec3(0.0);
      L = toLight * inversesqrt(max(d2, 1e-8));
      float spot = 1.0;
      if (kind > 0.5) {
        float cone = uLightDirection[j].w;
        float angle = dot(-L, uLightDirection[j].xyz);
        spot = smoothstep(cone, max(cone + 0.00001, uLightShape[j].z), angle);
        if (spot == 0.0) return vec3(0.0);
        if (j == 0 && range == ${LOOK_HEADLIGHT.range.toFixed(1)}) {
          vec3 sfLensAxis = -uLightDirection[j].xyz;
          vec3 sfLensRay = L;
          float sfLensDepth = angle;
          ${BOW_WORLD_PROFILE}
          spot *= (0.065 + 0.98 * sfLens) * smoothstep(2.0,42.0,sqrt(d2));
        }
      }
      // Preserve the 12 WU lamp core and order of the attenuation factors.
      float core = max(d2, 144.0);
      float decay = uLightShape[j].y;
      attenuation = fade * fade * (decay == 2.0 ? 1.0 / core : pow(core, -0.5 * decay));
      attenuation *= spot;
    }
    // The shadowed spot is always pinned in slot zero. Only its surviving
    // samples can use the four shadow taps, so reject cone/range misses first.
    if (j == 0 && uShadowLight == 0) attenuation *= shadowVisibility(p);
    return uLightColor[j].rgb * (uLightColor[j].a * attenuation * phaseHG(dot(L, -viewDirection), g));
  }
  // Reject a finite light once for the entire visible ray segment. Use
  // the nearest point, including both caps, with slack for world-space
  // rounding. The original per-sample fade still owns the cutoff.
  int lightsAlongRay(vec3 ro, vec3 rd, float enter, float leave) {
    int mask = 0;
    for (int j = 0; j < ${NOCTURNE_SCATTER_LIGHT_CAP}; ++j) {
      if (j >= uLightCount) break;
      vec3 v = uLightPosition[j].xyz - ro;
      float range = uLightShape[j].x;
      if (range > 0.0 && uLightPosition[j].w < 1.5) {
        vec3 nearest = v - rd * clamp(dot(v, rd), enter, leave);
        float pad = 0.01 + 0.00001 * (max(max(abs(ro.x), abs(ro.y)), abs(ro.z)) + leave);
        if (dot(nearest, nearest) > (range + pad) * (range + pad)) continue;
        // Depth along the cone axis is affine. Even the farthest-forward
        // end lies behind the shutter, so none of the dust can be lit.
        if (uLightPosition[j].w == 1.) {
          vec3 axis = uLightDirection[j].xyz;
          float slope = dot(rd,axis);
          if (max(enter*slope,leave*slope) + pad < dot(v,axis)) continue;
        }
      }
      mask |= 1 << j;
    }
    return mask;
  }
  vec3 illumination(int mask, vec3 p, vec3 viewDirection, float g) {
    vec3 light = vec3(0.0);
    // Constant indices let ANGLE reuse uniform-only light terms across the march.
    ${Array.from({ length: NOCTURNE_SCATTER_LIGHT_CAP }, (_, j) =>
      `if ((mask & ${1 << j}) != 0) light += scatterLight(${j}, p, viewDirection, g);`
    ).join('\n    ')}
    return light;
  }
  // Integrate a narrow shaft separately from the costly live-light walk.
  // The spacing follows the actual length *inside* the wreck, even when a
  // different, much farther medium shares the view. The midpoint samples
  // are stationary, so a new headlight does not reveal the jitter lattice.
  vec3 integratedDeadlights(vec3 ro,vec3 rd,float limit,int slot) {
    vec2 seg = mediumInterval(ro,rd,slot);
    float extent = min(limit,seg.y)-seg.x;
    if (extent <= 0.0) return vec3(0.);
    vec3 halfSize = uMediumRadii[slot].xyz;
    vec3 stepUV = rd * (.5 / halfSize);
    vec3 origin = (ro - uMediumCenter[slot].xyz) * (.5 / halfSize) + .5;
    int steps = int(min(72.,ceil(extent * .135)));
    float spacing = extent/float(steps);
    vec3 first = origin + stepUV * (seg.x + .5*spacing);
    vec3 advance = stepUV*spacing;
    float absorption = spacing*uMediumCenter[slot].w;
    float transmission = 1.;
    vec3 luminance = vec3(0.);
    for(int i=0; i<72; ++i) {
      if(i >= steps) break;
      vec3 uvw = first + float(i)*advance;
      vec4 sampleLight = textureLod(tWreck,uvw,0.);
      // Scale by local particle density. Open, sunlit gaps are clearer
      // than a service cavity. The broken roof casts onto the dust too.
      float scatter = transmission*(.95-.33*sampleLight.a);
      if (sfHull.w > 0.) scatter *= 1.-.94*tubeShadow((uvw*2.-1.)*halfSize);
      luminance += sampleLight.rgb*sampleLight.rgb*scatter;
      transmission *= (1.-absorption);
    }
    vec3 e = luminance*absorption*uWreck.rgb;
    return vec3(.62,.91,1.)*e.x*8.4 + vec3(.48,.9,.78)*e.y*8.8 + vec3(1.,.087,.019)*e.z*4.6;
  }
  void main() {
    float depth = texture(tDepth, vUv * uDepthScale).r;
    vec3 surface = reconstruct(vUv, depth);
    vec3 ro = uOrthographic > 0.5 ? reconstruct(vUv, 0.0) : uCamera;
    vec3 rd = normalize(surface - ro);
    float surfaceDistance = length(surface - ro);
    float viewDepth = max(0.0, -(uView * vec4(surface, 1.0)).z);
    bool sky = depth > 0.999999;
    // G = 0 surface, 1 sky. -1 and 2 denote the same two classes
    // with an empty ray. History still tests G > 0.5 on nearest taps.
    outDepth = vec2(log2(1.0 + viewDepth), sky ? 1.0 : 0.0);
    float enter = 1e20, leave = 0.0;
    // Even vacuum pixels keep their current depth and history tags.
    if (!outsideNocturneMedia(vUv)) {
      for (int i = 0; i < ${NOCTURNE_MEDIA_CAP}; i++) {
        if (i >= uMediumCount) break;
        vec2 interval = mediumInterval(ro, rd, i);
        if (interval.y > interval.x) { enter = min(enter, interval.x); leave = max(leave, interval.y); }
      }
    }
    leave = min(leave, surfaceDistance);
    if (leave <= enter) {
      outDepth.y = sky ? 2.0 : -1.0;
      outScatter = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }
    int lights = lightsAlongRay(ro, rd, enter, leave);
    float stepSize = (leave - enter) / float(uSteps);
    // Spatially scrambled, deterministic eight-frame sequence. History is invalidated on source
    // changes; the jitter does not mutate simulation RNG or require noise textures.
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uFrame * 0.61803398875);
    vec3 scattering = vec3(0.0);
    float transmittance = 1.0, weightedDistance = 0.0, totalWeight = 0.0;
    bool oneMedium = uMediumCount == 1;
    bool inWreck = uWreck.w >= 0.0;
    if (inWreck) {
      scattering = integratedDeadlights(ro,rd,surfaceDistance,int(uWreck.w));
    }
    for (int s = 0; s < ${MAX_STEPS}; s++) {
      if (s >= uSteps || transmittance < 0.008) break;
      float distance = enter + (float(s) + jitter) * stepSize;
      vec3 p = ro + rd * distance;
      float dust = 1.0;
      if (!oneMedium || uMediumRadii[0].w > 0.0) {
        dust = 0.6 + 0.4 * sin(p.x * 0.093 + sin(p.z * 0.051)) * sin(p.y * 0.077 + p.z * 0.043);
      }
      float extinction = 0.0;
      vec4 pigment = vec4(0.0);
      float localExtinction = 0.;
      for (int i = 0; i < ${NOCTURNE_MEDIA_CAP}; i++) {
        if (i >= uMediumCount) break;
        vec3 normalized = (p - uMediumCenter[i].xyz) / uMediumRadii[i].xyz;
        float r2 = dot(normalized, normalized);
        float envelope = 1.0 - smoothstep(0.64, 1.0, r2);
        float noise = mix(1.0, dust, uMediumRadii[i].w);
        if (float(i) == uWreck.w) {
          vec3 rim = abs(normalized);
          envelope = 1.0 - smoothstep(.80,1.0,max(rim.x,max(rim.y,rim.z)));
          localExtinction = uMediumCenter[i].w * envelope * noise;
        }
        float density = uMediumCenter[i].w * envelope * noise;
        extinction += density;
        if (!oneMedium && lights != 0) pigment += uMediumAlbedo[i] * density;
      }
      if (extinction <= 0.0000001) continue;
      float stepTransmittance = exp(-extinction * stepSize);
      float weight = transmittance * (1.0 - stepTransmittance);
      // Empty light sets still absorb and accumulate depth for reprojection.
      if (lights != 0) {
        vec4 medium = oneMedium ? uMediumAlbedo[0] : pigment / extinction;
        scattering += illumination(lights, p, rd, medium.a) * medium.rgb * weight
          * (1. - (oneMedium ? .37 : .84)*localExtinction/extinction);
      }
      weightedDistance += distance * weight;
      totalWeight += weight;
      transmittance *= stepTransmittance;
    }
    if (totalWeight == 0.0) outDepth.y = sky ? 2.0 : -1.0;
    if (inWreck && !sky && uProjectedLamp.w > 0. && (lights & 1) != 0) {
      float occlusion = bowOcclusion(surface,depth,viewDepth,jitter);
      transmittance *= 1.-.41*occlusion;
      scattering *= 1.-.16*occlusion;
    }
    vec4 result = vec4(scattering, transmittance);
    if (uHistory > 0.0 && totalWeight > 0.00001) {
      vec3 representative = ro + rd * (weightedDistance / totalWeight);
      vec4 projected = uPreviousViewProjection * vec4(representative, 1.0);
      vec2 uv = projected.xy / max(projected.w, 0.000001) * 0.5 + 0.5;
      if (projected.w > 0.0 && all(greaterThan(uv, vec2(0.002))) && all(lessThan(uv, vec2(0.998)))) {
        vec2 previous = textureLod(tHistoryDepth, uv, 0.0).rg;
        float previousDepth = exp2(previous.x) - 1.0;
        float expectedDepth = max(0.0, -(uPreviousView * vec4(surface, 1.0)).z);
        bool matchingSky = sky == (previous.y > 0.5);
        if (!matchingSky || (!sky && abs(previousDepth - expectedDepth) >= max(1.0, expectedDepth * 0.025))) {
          outScatter = result;
          return;
        }
        vec4 old = textureLod(tHistory, uv, 0.0);
        // Radiance/transmittance clamp limits stale illumination at disocclusion boundaries even
        // when a thin occluder is below the depth-history resolution.
        old.rgb = clamp(old.rgb, scattering * 0.6, scattering * 1.4 + vec3(0.00005));
        old.a = clamp(old.a, transmittance - 0.04, transmittance + 0.04);
        result = mix(result, old, uHistory);
      }
    }
    outScatter = result;
  }
`;

function vectorArray(size) { return Array.from({ length: size }, () => new THREE.Vector4()); }

// The atmosphere and post graph share the same WebGL2 float-target contract. Keep the
// capability read in one place here so construction and context rebuild cannot drift.
function probeAtmosphereSupport(renderer, caughtReason = 'WebGL capability unavailable') {
  try {
    const supported = !!(renderer?.capabilities?.isWebGL2
      && renderer.getContext?.()?.getExtension?.('EXT_color_buffer_float'));
    return { supported, reason: supported ? null : 'WebGL2 and EXT_color_buffer_float required' };
  } catch (_) {
    return { supported: false, reason: caughtReason };
  }
}

/**
 * Inputs are render-space coordinates and read-only mutable records. setMedia/setLights retain
 * the arrays; callers may reuse their storage. Lights must be real Three point/spot/directional
 * objects. A ready shadowed spot is pinned, then the strongest contributions are selected. Only one
 * spot's already-rendered shadow map is sampled; other sources are explicitly unshadowed.
 */
export function createNocturneAtmosphere(renderer, width, height, options = {}) {
  let quality = nocturneAtmosphereQuality(options.quality);
  let policy = NOCTURNE_ATMOSPHERE_QUALITY[quality];
  let enabled = options.enabled !== false;
  let disposed = false;
  let media = null, lights = null;
  let W = Math.max(1, width | 0), H = Math.max(1, height | 0);
  // Post-chain plan cap (fh2-perf-bloom-size-table): an upper bound on the quality scale, never a
  // raise — null means the quality policy alone decides, as before.
  let scaleCap = Number.isFinite(options.scaleCap) && options.scaleCap > 0 ? Math.min(1, options.scaleCap) : null;
  const effectiveScale = () => (scaleCap == null ? policy.scale : Math.min(policy.scale, scaleCap));
  let lowW = Math.max(1, Math.ceil(W * effectiveScale())), lowH = Math.max(1, Math.ceil(H * effectiveScale()));
  let { supported, reason: unsupportedReason } = probeAtmosphereSupport(renderer);
  let historyValid = false, historyReason = 'initial', frame = 0, writeIndex = 0;
  let historyRejects = 0, renderedFrames = 0, vacuumFrames = 0, generation = 0;
  let active = false, lastMediaCount = -1, lastLightCount = -1;
  let shadowedLightId = null, previousDepthTexture = null;
  const targets = [];
  const emptyTexture = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
  const emptyField = emptyLightField();
  emptyTexture.needsUpdate = true;
  // A sampler2DShadow must always bind a comparison depth texture, even when its branch is idle.
  // The native vendored renderer uses these; older Three releases used packed RGBA depth.
  const emptyShadowTexture = emptyComparisonMap();
  const uniforms = {
    tDepth: { value: emptyTexture }, tHistory: { value: emptyTexture },
    tHistoryDepth: { value: emptyTexture }, tShadow: { value: emptyTexture },
    tShadowCompare: { value: emptyShadowTexture },
    tWreck: { value: emptyField }, uWreck: { value: new THREE.Vector4(0, 0, 0, -1) },
    ...tubeUniforms(),
    uProjectedLamp: { value:new THREE.Vector4(0,0,0,0) }, uDepthFactor: { value:1 },
    uInverseViewProjection: { value: new THREE.Matrix4() }, uView: { value: new THREE.Matrix4() },
    uPreviousViewProjection: { value: new THREE.Matrix4() }, uPreviousView: { value: new THREE.Matrix4() },
    uShadowMatrix: { value: new THREE.Matrix4() }, uDepthScale: { value: new THREE.Vector2(1, 1) },
    uShadowTexel: { value: new THREE.Vector2(1, 1) }, uCamera: { value: new THREE.Vector3() },
    uNocturneBounds: { value: new THREE.Vector4(0, 0, 1, 1) },
    uMediumCenter: { value: vectorArray(NOCTURNE_MEDIA_CAP) },
    uMediumRadii: { value: vectorArray(NOCTURNE_MEDIA_CAP) },
    uMediumAlbedo: { value: vectorArray(NOCTURNE_MEDIA_CAP) },
    uLightPosition: { value: vectorArray(NOCTURNE_SCATTER_LIGHT_CAP) },
    uLightColor: { value: vectorArray(NOCTURNE_SCATTER_LIGHT_CAP) },
    uLightDirection: { value: vectorArray(NOCTURNE_SCATTER_LIGHT_CAP) },
    uLightShape: { value: vectorArray(NOCTURNE_SCATTER_LIGHT_CAP) },
    uMediumCount: { value: 0 }, uLightCount: { value: 0 }, uSteps: { value: policy.steps },
    uShadowLight: { value: -1 }, uShadowBias: { value: 0 },
    uShadowEncoding: { value: 0 }, uShadowReversed: { value: 0 },
    uHistory: { value: 0 }, uFrame: { value: 0 }, uOrthographic: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    name: 'NOCTURNE:SingleScattering', glslVersion: THREE.GLSL3,
    vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms,
    depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
  });
  const pass = new FullscreenPass(material, false);
  const viewProjection = new THREE.Matrix4();
  const mediaCorner = new THREE.Vector4();
  const priorProjection = new THREE.Matrix4();
  const priorCameraPosition = new THREE.Vector3();
  const priorCameraQuaternion = new THREE.Quaternion();
  const worldPosition = new THREE.Vector3(), targetPosition = new THREE.Vector3(), direction = new THREE.Vector3();
  const cameraQuaternion = new THREE.Quaternion();
  // Snapshots permit cheap source-change rejection without strings, traversal or temporary arrays.
  const snapshot = new Float64Array(NOCTURNE_MEDIA_CAP * 12 + NOCTURNE_SCATTER_LIGHT_CAP * 16);
  snapshot.fill(NaN);
  const selectedIndices = new Int16Array(NOCTURNE_SCATTER_LIGHT_CAP);
  const selectedScores = new Float64Array(NOCTURNE_SCATTER_LIGHT_CAP);
  const selectedLightIds = new Float64Array(NOCTURNE_SCATTER_LIGHT_CAP);
  selectedLightIds.fill(-1);
  let snapshotCursor = 0, sourcesChanged = false;
  let output = emptyTexture, outputDepth = emptyTexture;

  function invalidateHistory(reason = 'requested') {
    historyValid = false;
    historyReason = reason;
    historyRejects++;
    generation++;
  }

  function saveValue(value, tolerance = 0.00001) {
    if (!Number.isFinite(snapshot[snapshotCursor]) || Math.abs(snapshot[snapshotCursor] - value) > tolerance) sourcesChanged = true;
    snapshot[snapshotCursor++] = value;
    return value;
  }

  function allocateTargets() {
    for (const target of targets) target.dispose();
    targets.length = 0;
    output = emptyTexture; outputDepth = emptyTexture;
    if (!supported || disposed) return;
    for (let i = 0; i < 2; i++) {
      const target = new THREE.WebGLRenderTarget(lowW, lowH, {
        count: 2, type: THREE.HalfFloatType, format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
        depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
      });
      target.texture.name = `NOCTURNE:ScatteringHistory${i}`;
      target.textures[1].name = `NOCTURNE:DepthHistory${i}`;
      // The same EXT_color_buffer_float check gating this pass guarantees
      // RG16F renderability. Retain both half floats, drop two unused lanes.
      target.textures[1].format = THREE.RGFormat;
      // Bilinear depth history can invent an occluder at silhouettes. Color is filtered only after
      // the matching depth taps establish a correspondence.
      target.textures[1].minFilter = THREE.NearestFilter;
      target.textures[1].magFilter = THREE.NearestFilter;
      targets.push(target);
    }
    writeIndex = 0;
    invalidateHistory('resources-created');
  }
  allocateTargets();

  function syncMedia() {
    let count = 0;
    uniforms.uWreck.value.w = -1;
    uniforms.sfHull.value.w = 0;
    uniforms.tWreck.value = emptyField;
    snapshotCursor = 0;
    sourcesChanged = false;
    if (media) for (let i = 0; i < media.length && count < NOCTURNE_MEDIA_CAP; i++) {
      const m = media[i];
      if (!m || m.enabled === false) continue;
      const density = clampNumber(finite(m.density) * Math.max(0, finite(m.extinction, 1)), 0, 1);
      const rx = component(m.radii, 'x', 0), ry = component(m.radii, 'y', 1), rz = component(m.radii, 'z', 2);
      if (!(density > 0 && rx > 0 && ry > 0 && rz > 0)) continue;
      const c = uniforms.uMediumCenter.value[count], r = uniforms.uMediumRadii.value[count], a = uniforms.uMediumAlbedo.value[count];
      if (m.texture?.isData3DTexture && m.gain?.w > 0) {
        uniforms.tWreck.value = m.texture;
        uniforms.uWreck.value.set(m.gain.x, m.gain.y, m.gain.z, count);
        if (m.shade) copyTube(uniforms,m.shade);
      }
      c.set(saveValue(component(m.center, 'x', 0), 0.01), saveValue(component(m.center, 'y', 1), 0.01),
        saveValue(component(m.center, 'z', 2), 0.01), saveValue(density));
      r.set(saveValue(rx), saveValue(ry), saveValue(rz), saveValue(clampNumber(finite(m.noise), 0, 1)));
      a.set(saveValue(clampNumber(component(m.color, 'r', 0, 1), 0, 1)), saveValue(clampNumber(component(m.color, 'g', 1, 1), 0, 1)),
        saveValue(clampNumber(component(m.color, 'b', 2, 1), 0, 1)), saveValue(clampNumber(finite(m.anisotropy, 0.25), -0.7, 0.7)));
      count++;
    }
    if (count !== lastMediaCount) sourcesChanged = true;
    lastMediaCount = count;
    uniforms.uMediumCount.value = count;
    return count;
  }

  function syncLights() {
    let count = 0;
    snapshotCursor = NOCTURNE_MEDIA_CAP * 12;
    uniforms.uShadowLight.value = -1;
    uniforms.tShadow.value = emptyTexture;
    uniforms.tShadowCompare.value = emptyShadowTexture;
    shadowedLightId = null;
    selectedIndices.fill(-1); selectedScores.fill(-Infinity);
    let pinned = -1;
    if (lights) for (let i = 0; i < lights.length; i++) {
      const light = lights[i];
      if (light?.isSpotLight && light.visible !== false && light.intensity > 0 && light.castShadow && light.shadow?.intensity !== 0 && light.shadow?.map?.texture && light.shadow.matrix) { pinned = i; break; }
    }
    const mapIndex = pinned;
    // A fixed, unshadowed bow light still illuminates the local dust on
    // integrated GPUs. Pin it ahead of the much brighter baked fixtures.
    if (pinned<0 && uniforms.uWreck.value.w>=0 && lights?.[0]?.isSpotLight &&
        lights[0].visible !== false && lights[0].intensity>0) pinned=0;
    const firstVacancy = pinned < 0 ? 0 : 1;
    if (pinned >= 0) { selectedIndices[0] = pinned; selectedScores[0] = Infinity; }
    // A lone wreck already integrates its stationary lights from the 3D
    // bake. Only its projector participated in scattering. Don't rank or
    // upload unused lights, or invalidate the dust history as they move.
    // Mixed volumes and all direct surface lighting keep the full pool.
    const projectorOnly = uniforms.uMediumCount.value === 1 && uniforms.uWreck.value.w === 0;
    if (!projectorOnly && lights) for (let i = 0; i < lights.length; i++) {
      const light = lights[i];
      if (i === pinned || !light || light.visible === false || !(light.intensity > 0)
        || (!light.isPointLight && !light.isSpotLight && !light.isDirectionalLight)) continue;
      light.getWorldPosition(worldPosition);
      const distanceSquared = Math.max(25, worldPosition.distanceToSquared(uniforms.uCamera.value));
      const range = Math.max(1, finite(light.distance, 500));
      const influence = light.isDirectionalLight ? 1 : Math.min(1, range * range / distanceSquared);
      let score = light.intensity * Math.max(light.color.r, light.color.g, light.color.b)
        * influence / (light.isDirectionalLight ? 1 : distanceSquared);
      score *= 1 + Math.max(0, finite(light.userData?.nocturnePriority)) * 0.2;
      for (let j = 0; j < selectedLightIds.length; j++) if (selectedLightIds[j] === light.id) { score *= 1.15; break; }
      let insert = -1;
      for (let j = firstVacancy; j < selectedIndices.length; j++) {
        if (score > selectedScores[j]) { insert = j; break; }
      }
      if (insert < 0) continue;
      for (let j = selectedIndices.length - 1; j > insert; j--) {
        selectedIndices[j] = selectedIndices[j - 1]; selectedScores[j] = selectedScores[j - 1];
      }
      selectedIndices[insert] = i; selectedScores[insert] = score;
    }
    selectedLightIds.fill(-1);
    for (let i = 0; i < selectedIndices.length; i++) {
      const selected = selectedIndices[i];
      if (selected < 0) continue;
      const light = lights[selected];
      selectedLightIds[count] = light.id;
      light.getWorldPosition(worldPosition);
      direction.set(0, 0, -1);
      if (light.target) { light.target.getWorldPosition(targetPosition); direction.subVectors(targetPosition, worldPosition).normalize(); }
      const p = uniforms.uLightPosition.value[count], c = uniforms.uLightColor.value[count];
      const d = uniforms.uLightDirection.value[count], shape = uniforms.uLightShape.value[count];
      p.set(saveValue(worldPosition.x, 0.15), saveValue(worldPosition.y, 0.15), saveValue(worldPosition.z, 0.15),
        saveValue(light.isDirectionalLight ? 2 : light.isSpotLight ? 1 : 0));
      c.set(saveValue(light.color.r), saveValue(light.color.g), saveValue(light.color.b),
        saveValue(light.intensity, Math.max(0.01, light.intensity * 0.025)));
      const angle = finite(light.angle, Math.PI / 3), penumbra = finite(light.penumbra, 0);
      d.set(saveValue(direction.x, 0.002), saveValue(direction.y, 0.002), saveValue(direction.z, 0.002), saveValue(Math.cos(angle)));
      shape.set(saveValue(Math.max(0, finite(light.distance))), saveValue(Math.max(0, finite(light.decay, 2))),
        saveValue(Math.cos(angle * (1 - penumbra))), saveValue(light.id));
      if (selected === mapIndex) {
        uniforms.uShadowLight.value = count;
        bindProjectorShadow(uniforms, light, emptyTexture, emptyShadowTexture);
        shadowedLightId = light.id;
      }
      count++;
    }
    if (count !== lastLightCount) sourcesChanged = true;
    lastLightCount = count;
    uniforms.uLightCount.value = count;
  }

  function hasRenderWork(depthTexture, camera) {
    if (disposed || !enabled || !supported || !depthTexture || !camera || targets.length !== 2) return false;
    if (!media) return false;
    for (let i = 0; i < media.length; i++) {
      const m = media[i];
      if (!m || m.enabled === false) continue;
      const density = clampNumber(finite(m.density) * Math.max(0, finite(m.extinction, 1)), 0, 1);
      const rx = component(m.radii, 'x', 0), ry = component(m.radii, 'y', 1), rz = component(m.radii, 'z', 2);
      if (density > 0 && rx > 0 && ry > 0 && rz > 0) return true;
    }
    return false;
  }
  function render(depthTexture, camera, uvScale = null) {
    active = false;
    if (disposed || !enabled || !supported || !depthTexture || !camera || targets.length !== 2) return null;
    if (syncMedia() === 0) { vacuumFrames++; historyValid = false; historyReason = 'vacuum'; return null; }
    // Both post routes share one pass. Even at equal sizes they can have different depth content;
    // a new depth source must never inherit the other route's temporal accumulation.
    if (previousDepthTexture && previousDepthTexture !== depthTexture) invalidateHistory('depth-source-changed');
    previousDepthTexture = depthTexture;
    camera.getWorldPosition(uniforms.uCamera.value);
    syncLights();
    if (sourcesChanged) invalidateHistory('sources-changed');
    camera.getWorldQuaternion(cameraQuaternion);
    if (historyValid && (priorCameraPosition.distanceToSquared(uniforms.uCamera.value) > 900
      || Math.abs(priorCameraQuaternion.dot(cameraQuaternion)) < 0.965
      || !priorProjection.equals(camera.projectionMatrix))) invalidateHistory('camera-cut-or-projection');
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    projectBow(uniforms,camera,viewProjection);
    projectMediaBounds(uniforms, viewProjection, mediaCorner, lowW, lowH);
    uniforms.uInverseViewProjection.value.copy(viewProjection).invert();
    uniforms.uView.value.copy(camera.matrixWorldInverse);
    uniforms.uOrthographic.value = camera.isOrthographicCamera ? 1 : 0;
    uniforms.uDepthScale.value.set(uvScale?.x ?? 1, uvScale?.y ?? 1);
    uniforms.tDepth.value = depthTexture;
    uniforms.uFrame.value = frame++ % 8;
    uniforms.uHistory.value = historyValid ? policy.history : 0;
    const write = targets[writeIndex], read = targets[1 - writeIndex];
    uniforms.tHistory.value = historyValid ? read.texture : emptyTexture;
    uniforms.tHistoryDepth.value = historyValid ? read.textures[1] : emptyTexture;
    const previousTarget = renderer.getRenderTarget();
    try {
      // The target already owns a full-size physical viewport and scissor. A
      // canvas setViewport here applies devicePixelRatio a second time and
      // restoring the canvas rectangle over the parent target clips its pass.
      if (!pass.render(renderer, material, write)) {
        invalidateHistory('draw-declined');
        return null;
      }
      output = write.texture; outputDepth = write.textures[1];
      active = true;
      renderedFrames++;
      historyValid = true;
      uniforms.uPreviousViewProjection.value.copy(viewProjection);
      uniforms.uPreviousView.value.copy(camera.matrixWorldInverse);
      priorProjection.copy(camera.projectionMatrix);
      priorCameraPosition.copy(uniforms.uCamera.value);
      priorCameraQuaternion.copy(cameraQuaternion);
      writeIndex = 1 - writeIndex;
      return output;
    } finally {
      renderer.setRenderTarget(previousTarget);
      uniforms.tDepth.value = emptyTexture;
      uniforms.tHistory.value = emptyTexture;
      uniforms.tHistoryDepth.value = emptyTexture;
      uniforms.tShadow.value = emptyTexture;
      uniforms.tShadowCompare.value = emptyShadowTexture;
      uniforms.tWreck.value = emptyField;
    }
  }

  function setSize(w, h) {
    const nextW = Math.max(1, w | 0), nextH = Math.max(1, h | 0);
    if (nextW === W && nextH === H) return;
    W = nextW; H = nextH;
    lowW = Math.max(1, Math.ceil(W * effectiveScale())); lowH = Math.max(1, Math.ceil(H * effectiveScale()));
    for (const target of targets) target.setSize(lowW, lowH);
    invalidateHistory('resize');
  }

  function setQuality(value) {
    const next = nocturneAtmosphereQuality(value);
    if (quality === next) return;
    quality = next; policy = NOCTURNE_ATMOSPHERE_QUALITY[quality];
    uniforms.uSteps.value = policy.steps;
    lowW = Math.max(1, Math.ceil(W * effectiveScale())); lowH = Math.max(1, Math.ceil(H * effectiveScale()));
    for (const target of targets) target.setSize(lowW, lowH);
    invalidateHistory('quality-change');
  }

  function setScaleCap(value) {
    const next = Number.isFinite(value) && value > 0 ? Math.min(1, value) : null;
    if (next === scaleCap) return;
    scaleCap = next;
    lowW = Math.max(1, Math.ceil(W * effectiveScale())); lowH = Math.max(1, Math.ceil(H * effectiveScale()));
    for (const target of targets) target.setSize(lowW, lowH);
    invalidateHistory('scale-cap-change');
  }

  function bindComposite(targetUniforms, depthTexture, camera, fallbackTexture = emptyTexture) {
    const u = targetUniforms;
    u.uNocturneAtmosphere.value = active ? 1 : 0;
    u.uNocturneBounds.value.copy(uniforms.uNocturneBounds.value);
    u.tNocturneScatter.value = active ? output : fallbackTexture;
    u.tNocturneDepth.value = active ? outputDepth : fallbackTexture;
    u.tNocturneSceneDepth.value = active ? depthTexture : fallbackTexture;
    u.uNocturneTexel.value.set(1 / lowW, 1 / lowH);
    if (camera) {
      u.uNocturneNearFar.value.set(camera.near, camera.far);
      u.uNocturneOrthographic.value = camera.isOrthographicCamera ? 1 : 0;
    }
  }

  async function prepareResources(yieldToMain = () => Promise.resolve()) {
    if (!supported || disposed) return;
    const previousTarget = renderer.getRenderTarget();
    try {
      for (const target of targets) { await yieldToMain(); renderer.initRenderTarget(target); }
      await yieldToMain();
      renderer.setRenderTarget(targets[0]);
      renderer.compile(pass.scene, pass.camera);
      // Admit the private fullscreen geometry while loading. With zero media this is a neutral
      // disposable offscreen draw; first entry into a dusty location must not upload new buffers.
      pass.render(renderer, material, targets[0]);
    } finally { renderer.setRenderTarget(previousTarget); }
  }

  function rebuild() {
    if (disposed) return;
    previousDepthTexture = null;
    ({ supported, reason: unsupportedReason } = probeAtmosphereSupport(
      renderer, 'WebGL2 and EXT_color_buffer_float required'));
    allocateTargets();
    emptyTexture.needsUpdate = true;
    emptyShadowTexture.needsUpdate = true;
    invalidateHistory('context-restored');
  }

  function getDiagnostics() {
    return {
      enabled, supported, unsupportedReason, active, quality, scale: effectiveScale(), scaleCap,
      width: lowW, height: lowH,
      steps: policy.steps, media: uniforms.uMediumCount.value, lights: uniforms.uLightCount.value,
      mediaCap: NOCTURNE_MEDIA_CAP, lightCap: NOCTURNE_SCATTER_LIGHT_CAP,
      passes: active ? 1 : 0, targets: targets.length, textures: targets.length * 2,
      estimatedTargetBytes: targets.length * lowW * lowH * (8 + 4),
      historyValid, historyRejects, historyReason, generation, renderedFrames, vacuumFrames,
      shadowedLightId, shadowMode: shadowedLightId == null ? 'unshadowed' : 'one-selected-spot-pcf',
      shadowEncoding: shadowedLightId == null ? null : ['packed-rgba', 'native-depth', 'native-depth-comparison'][uniforms.uShadowEncoding.value],
      model: 'single-scattering-beer-lambert-local-ellipsoids',
      gpuAcceptance: 'unmeasured',
    };
  }

  function dispose({ disposeGpu = true } = {}) {
    if (disposed) return;
    disposed = true; active = false; historyValid = false;
    if (disposeGpu) for (const target of targets) target.dispose();
    targets.length = 0;
    if (disposeGpu) { material.dispose(); pass.dispose(); emptyTexture.dispose(); emptyShadowTexture.dispose(); emptyField.dispose(); }
    media = null; lights = null; previousDepthTexture = null;
    output = emptyTexture; outputDepth = emptyTexture;
    uniforms.tDepth.value = null; uniforms.tHistory.value = null; uniforms.tHistoryDepth.value = null;
    uniforms.tShadow.value = null; uniforms.tShadowCompare.value = null;
    selectedIndices.fill(-1); selectedLightIds.fill(-1);
  }

  return {
    render, hasRenderWork, setSize, setQuality, setScaleCap, bindComposite, prepareResources, rebuild, getDiagnostics, dispose,
    invalidateHistory,
    setMedia(value) { media = Array.isArray(value) ? value : null; },
    setLights(value) { lights = Array.isArray(value) ? value : null; },
    setEnabled(value) { const next = value !== false; if (next !== enabled) { enabled = next; active = false; invalidateHistory('enabled-change'); } },
    openingProgramMaterials() { return supported && !disposed ? [material] : []; },
    contextLossResources() { return [...targets, pass.mesh.geometry, material, emptyTexture, emptyShadowTexture, emptyField]; },
    get texture() { return output; },
    get depthTexture() { return outputDepth; },
    get active() { return active; },
    get supported() { return supported; },
    get lowWidth() { return lowW; },
    get lowHeight() { return lowH; },
  };
}
