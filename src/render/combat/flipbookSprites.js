// Authored flipbook sprites (LOOK-05C). Codex-painted 4x4 atlases in assets/fx/sprites/ play through
// the existing instanced sprite pool: same per-instance attributes (position, scale, roll, colour,
// opacity, phase.x = life progress, phase.y = seed), one camera-facing quad per instance, two frames
// cross-faded so playback is continuous. Additive families carry HDR heat (cores well above 1.0) so
// the selective bloom throws a halo; smoke is normal-blended and takes the scene tint. Callers
// without a DOM can supply prepared sheets to the pool.
import * as THREE from 'three';

export const FLIPBOOK_SHEETS = Object.freeze({
  motion: Object.freeze({ file: 'thermal_motion', data: true }),
  fire: Object.freeze({ file: 'fire_burst_sheet', blend: 'thermal', hdr: 2.0, cooling: 1 }),
  smoke: Object.freeze({ file: 'smoke_billow_sheet', blend: 'normal', hdr: 1, cooling: 0 }),
  ring: Object.freeze({ file: 'shock_ring_sheet', blend: 'add', hdr: 1.9, cooling: 0 }),
  spark: Object.freeze({ file: 'spark_ember_sheet', blend: 'add', hdr: 2.3, cooling: 1 }),
  wisp: Object.freeze({ file: 'energy_wisp_sheet', blend: 'add', hdr: 2.6, cooling: 0 }),
});

export function flipbookSheetPath(id) {
  return `assets/fx/sprites/${FLIPBOOK_SHEETS[id].file}.png`;
}

export function flipbooksAvailable() {
  return typeof document !== 'undefined' && typeof Image !== 'undefined';
}

const _sheetCache = new Map();
export function isCachedFlipbookTexture(texture) {
  for (const cached of _sheetCache.values()) {
    if (cached === texture) return true;
  }
  return false;
}

export function getFlipbookTexture(id) {
  if (_sheetCache.has(id)) return _sheetCache.get(id);
  const tex = new THREE.TextureLoader().load(
    flipbookSheetPath(id),
    () => { tex.needsUpdate = true; },
    undefined,
    () => { tex.userData.spacefaceLoadFailed = true; },
  );
  tex.name = `sf-flipbook:${id}`;
  tex.colorSpace = FLIPBOOK_SHEETS[id].data ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 2;
  tex.userData.spacefaceFlipbook = true;
  _sheetCache.set(id, tex);
  return tex;
}

export function createFlipbookGeometry() {
  return new THREE.PlaneGeometry(1, 1);
}

// Interpolating progress can straddle an integer frame within a fragment derivative group.
// A flat value keeps atlas sampling in the selected pair of cells across each instance.
const VERT = /* glsl */`
  attribute vec3 aSpritePosition;
  attribute vec2 aSpriteScale;
  attribute float aSpriteRoll;
  attribute vec3 aSpriteColor;
  attribute float aSpriteOpacity;
  attribute vec2 aSpritePhase;
  uniform float uAdditive;
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vOpacity;
  flat varying vec2 vPhase;
  void main() {
    // Camera-facing quad: the effect always shows its painted face to the player.
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    float c = cos(aSpriteRoll), s = sin(aSpriteRoll);
    vec2 p0 = position.xy * aSpriteScale;
    vec2 q = vec2(c * p0.x - s * p0.y, s * p0.x + c * p0.y);
    // Keep smoke and broad blast quads cleanly behind opaque ship hulls via depth test so
    // the player silhouette remains legible through close-range explosions.
    float maxScale = max(aSpriteScale.x, aSpriteScale.y);
    vec3 toCam = normalize(cameraPosition - aSpritePosition);
    float backOff = uAdditive < 0.5
      ? 5.5
      : smoothstep(10.0, 26.0, maxScale) * 3.8;
    vec3 world = aSpritePosition - toCam * backOff + right * q.x + up * q.y;
    vUv = uv;
    vTint = aSpriteColor;
    vOpacity = aSpriteOpacity;
    vPhase = aSpritePhase;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(world, 1.0);
  }
`;

const FRAG = /* glsl */`
  uniform sampler2D uSheet;
  uniform sampler2D uFlow;
  uniform float uFlowChannel;
  uniform float uPunch;
  uniform float uHdr;
  uniform float uCooling;
  uniform float uAdditive;
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vOpacity;
  flat varying vec2 vPhase;
  vec4 frame(float f, vec2 coord) {
    vec2 cell = vec2(mod(f, 4.0), 3.0 - floor(f / 4.0));
    // Inset half a texel so bilinear filtering never bleeds the neighbouring cell in.
    vec2 uv = (cell + clamp(coord, 0.004, 0.996)) * 0.25;
    vec2 d = abs(coord-0.5);
    return texture2D(uSheet, uv) * (1.0-smoothstep(0.46,0.50,max(d.x,d.y)));
  }
  void main() {
    float film = clamp(vPhase.x, 0.0, 1.0) * 15.0;
    float f0 = floor(film);
    float k = fract(film);
    vec2 offset = vec2(0.0);
    if (uFlowChannel > 0.5) {
      vec2 cell = vec2(mod(f0, 4.0), 3.0-floor(f0/4.0));
      vec4 velocity = texture2D(uFlow,(cell+clamp(vUv,0.008,0.992))*0.25);
      offset = ((uFlowChannel < 1.5 ? velocity.rg : velocity.ba)*255.0-128.0)*(0.16/127.0);
    }
    vec4 a = frame(f0, vUv-k*offset);
    vec4 b = frame(min(15.0,f0+1.0), vUv+(1.0-k)*offset);
    // Interpolate radiance with coverage, preserving thin, fast-moving edges.
    float coverage = mix(a.a,b.a,k);
    vec4 tx = vec4(mix(a.rgb*a.a,b.rgb*b.a,k)/max(0.0001,coverage),coverage);
    // Straight-alpha sheets: weight colour by coverage so transparent texels add no fringe.
    float rDist = length(vUv - vec2(0.5)) * 2.0;
    float radial = 1.0 - smoothstep(0.45, 1.0, rDist);
    float cover = tx.a * radial;
    float punch = uPunch * (1.0-smoothstep(0.0,0.56,vPhase.x)) * exp(-rDist*rDist*22.0);
    if ((cover+punch)*vOpacity < 0.004) discard;
    // The spark atlas was painted in amber. Reverse its heat ramp for an
    // ion cut so multiplying by blue light doesn't leave a muddy brown fringe.
    bool ion = uPunch > 0.5 && vTint.r < 0.6*vTint.b;
    vec3 rgb = ion ? tx.bgr : tx.rgb;
    float lum = dot(rgb, vec3(0.299, 0.587, 0.114));
    if (uAdditive > 0.5) {
      // Heat lives only in the brightest texels: keep punchy fire edges while capping peak
      // HDR so stacked blasts never white out the center through bloom.
      float cool = mix(1.0, 1.0 - 0.78 * vPhase.x, uCooling);
      float lifeFade = 1.0 - smoothstep(0.42, 1.0, vPhase.x);
      float core = smoothstep(0.58, 0.96, lum) * cool;
      // The fire sheet's late frames are grey smoke. Added to the frame that grey reads as a white
      // cloud, so desaturated texels are weighted down: lingering smoke is the smoke family's job.
      float sat = (max(rgb.r, max(rgb.g, rgb.b)) - min(rgb.r, min(rgb.g, rgb.b))) / (max(rgb.r, max(rgb.g, rgb.b)) + 1e-3);
      float fireOnly = mix(0.12, 1.0, smoothstep(0.14, 0.44, sat) + (1.0 - uCooling) * 1.0 + core);
      vec3 body = rgb * vTint * (0.78 + 0.45 * lum) * min(1.0, fireOnly);
      vec3 hotCol = (ion ? vec3(0.8,0.97,1.0) : vec3(1.0,0.90,0.72)) * max(vTint.r, max(vTint.g, vTint.b));
      vec3 col = mix(body, hotCol, core * 0.30) * (1.0 + uHdr * core * core);
      if (uAdditive > 1.5) {
        // Multiplying warm ink by a second orange tint crushes the bright fissures.
        float heat = smoothstep(0.03,0.92,lum);
        vec3 flame = rgb * mix(vec3(1.0),vTint,0.23) * (1.38 + 1.42*heat);
        // Keep the low-temperature cavities absorptive. Only the opening
        // fissures reach white, leaving orange folds as the film rolls.
        float opening = 1.0 - smoothstep(0.13,0.34,vPhase.x);
        col = mix(flame, vec3(2.35,2.12,1.82), core*opening*0.78)
          * smoothstep(0.025,0.22,lum);
      }
      vec3 outCol = min((col*cover*lifeFade + vTint*punch*1.8)*vOpacity,vec3(2.4));
      // Dense soot occludes the deck while hot fissures emit in the same pass.
      float extinction = min(0.64,cover*vOpacity*lifeFade*(1.0-smoothstep(0.035,0.54,lum)));
      gl_FragColor = vec4(outCol, uAdditive > 1.5 ? extinction : 1.0);
    } else {
      // Smoke: lit-from-ink body tinted by the sprite colour, low capped alpha so ships stay clear.
      float smokeFade = 1.0 - smoothstep(0.22, 1.0, vPhase.x);
      float smokeAlpha = min(cover * vOpacity * smokeFade, 0.32);
      if (smokeAlpha < 0.004) discard;
      gl_FragColor = vec4(rgb * mix(vec3(1.0), min(vTint, vec3(0.75)), 0.65) * 0.46, smokeAlpha);
    }
    #include <colorspace_fragment>
  }
`;

export function createFlipbookMaterial(familyId, texture = null, flow = null) {
  const spec = FLIPBOOK_SHEETS[familyId];
  const thermal = spec.blend === 'thermal';
  const additive = thermal || spec.blend === 'add';
  const material = new THREE.ShaderMaterial({
    name: `SF_Flipbook_${familyId}`,
    uniforms: {
      uSheet: { value: texture || getFlipbookTexture(familyId) },
      uFlow: { value: flow || texture || getFlipbookTexture(familyId) },
      uFlowChannel: { value: flow ? (thermal ? 1 : 2) : 0 },
      uPunch: { value: familyId === 'spark' ? 1 : 0 },
      uHdr: { value: spec.hdr },
      uCooling: { value: spec.cooling },
      uAdditive: { value: thermal ? 2 : additive ? 1 : 0 },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: thermal ? THREE.CustomBlending : additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    forceSinglePass: true,
    side: THREE.DoubleSide,
    toneMapped: !additive,
  });
  material.userData.spacefaceTransientTechnique = 'authored-flipbook';
  return material;
}
