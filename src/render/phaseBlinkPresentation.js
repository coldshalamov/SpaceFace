// Veil Step picture.
// Hold: a shadow of the hull stands ahead of a cut that is already open, and broken
// filaments run from a nose-wound to that cut. Release: an opaque black-purple cloud
// blows out of the cut and is swallowed back in, ribbons do the same on a stagger,
// and a slit zips shut like a tear in the dark. The far end is the same poof around
// the place the hull now is. Nothing here writes the sim.

import * as THREE from 'three';
import { presentHullRefraction } from './weapons/distortionField.js';
import {
  clamp01, smoothstep, ARRIVE_DUR,
  DEPART_DUR,
  DRAIN_DUR,
  accessFlags,
  cloudBody,
  integrateClock,
  pickSlot,
  sampleAim,
  sampleArrival,
  sampleDeparture,
  sampleDrain,
  wantedRange,
} from './phaseBlinkLifecycle.js';
import { worldNowFor } from './worldFrame.js';

const RIFT_POOL = 6;
const NOSE = 9;

const VERT = /* glsl */`
attribute float aAlong;
attribute float aSide;
attribute float aRibbon;
uniform float uKind;
uniform float uPass;
uniform float uMode;
uniform float uLength;
uniform float uOpen;
uniform float uSpread;
uniform float uZip;
uniform float uExtrude;
uniform float uSuck;
uniform float uDetach;
uniform float uFlow;
uniform float uSeed;
varying float vAlong;
varying float vSide;
varying float vMask;
varying float vParcel;
varying float vFold;
varying float vDead;
varying vec3 vWorld;
varying vec3 vNormal;

void main() {
  float ribbon = aRibbon;
  float along = aAlong;
  float side = aSide;
  bool filament = uKind > 0.5;
  bool corePass = uPass < 0.5;
  vDead = 0.0;
  if (!filament && corePass && ribbon > 0.5) vDead = 1.0;
  if (!filament && !corePass && ribbon < 0.5) vDead = 1.0;

  vec3 pos = vec3(0.0);
  float mask = 0.0;
  float parcel = 1.0;
  float fold = 0.0;
  vec3 normal = vec3(0.0, 1.0, 0.0);

  if (vDead < 0.5 && filament) {
    float phase = fract(ribbon * 0.173 + uSeed);
    float span = max(uLength, 0.001);
    float lateral = (ribbon - 3.5) * 0.85;
    float wave = sin(along * 9.0 + uFlow * 1.6 + phase * 6.28318) * (0.85 + phase);
    if (uSuck > 0.2) wave *= 1.0 - uSuck * along * 0.45;
    float width = (0.72 + phase * 0.55) * (1.0 - along * 0.35);
    float y = sin(along * 3.14159) * (0.4 + 1.35 * phase);
    float reach = along * (1.0 - uSuck * 0.92);
    pos = vec3(reach * span, y + side * 0.04, lateral + wave + side * width);
    float s = fract(along * 2.4 - uFlow * 0.35 + phase);
    if (s > 0.62 && s < 0.88) parcel = 0.0;
    else if (s < 0.08) parcel = s / 0.08;
    else if (s > 0.54) parcel = clamp((0.62 - s) / 0.08, 0.0, 1.0);
    else parcel = 1.0;
    mask = (1.0 - uDetach * along) * (0.45 + 0.55 * sin(along * 3.14159));
    fold = pow(0.5 + 0.5 * sin(along * 21.0 - uFlow * 2.5 + phase * 4.0), 2.0);
    normal = normalize(vec3(-cos(along * 9.0 + uFlow) * 0.35, 1.0, side * 0.2));
  } else if (vDead < 0.5) {
    float phase = ribbon < 1.5 ? 0.0 : fract((ribbon - 2.0) * 0.173 + uSeed);
    float delay = ribbon < 1.5 ? 0.0 : (ribbon - 2.0) * 0.17 * 0.22;
    float reach = abs(along - 0.5) * 2.0;
    float born = uMode > 0.5
      ? smoothstep(0.0, 0.14, uSpread * 1.16 - (1.0 - along))
      : smoothstep(0.0, 0.14, uSpread * 1.16 - reach);
    float zipDist = uMode > 0.5 ? (1.0 - along) : reach;
    float shut = smoothstep(0.0, 0.16, uZip * 1.16 - zipDist);
    float slit = born * (1.0 - shut);
    float lens = sin(along * 3.14159);
    float ragged = 0.84 + 0.16 * sin(along * 11.0 + uSeed * 6.28318);
    if (ribbon < 1.5) {
      float slitHalf = uOpen * lens * slit * ragged * (ribbon < 0.5 ? 2.2 : 2.65);
      float lip = ribbon < 0.5 ? abs(side) * 0.22 * slit : pow(abs(side), 2.0) * 1.25 * slit;
      pos = vec3(along * max(uLength, 0.001), lip, side * slitHalf);
      mask = slit * max(lens, 0.0);
      fold = ribbon < 0.5 ? 0.15 : pow(0.5 + 0.5 * sin(along * 34.0 - uFlow * 3.2 + uSeed * 5.0), 2.0);
    } else {
      float sideSign = mod(ribbon, 2.0) < 0.5 ? 1.0 : -1.0;
      float supplied = clamp((uExtrude - delay) / 0.55, 0.0, 1.0);
      float full = 8.0 + phase * 7.5;
      float distOut;
      if (uMode > 0.5) {
        float base = mix(full * 0.18, full, along);
        float sucked = mix(base, base * 0.14 + 0.3, uSuck * mix(0.15, 1.0, along));
        distOut = sucked + uDetach * along * along * (5.5 + phase * 4.0);
      } else {
        float blown = mix(0.45, full, supplied);
        float pulled = mix(blown, 0.35 + along * 0.4, uSuck);
        distOut = pulled + uDetach * along * (3.4 + phase * 2.2);
      }
      float root = 1.0 - uDetach * (1.0 - along) * (uMode > 0.5 ? 0.25 : 1.0);
      float curl = sin(along * 5.2 + uFlow * 1.35 + phase * 6.28318) * (1.15 + phase * 1.5);
      float y = sin(along * 3.14159) * (0.55 + 2.1 * max(supplied, uMode > 0.5 ? 0.7 : 0.0)) * (0.4 + phase);
      float width = (1.25 + 0.5 * phase) * (1.0 - smoothstep(0.58, 1.0, along));
      float anchor = (0.16 + phase * 0.66) * uLength;
      pos = vec3(anchor + curl * 0.7 + along * 1.4, y + side * 0.08, sideSign * (1.2 + distOut) + side * width);
      mask = uMode > 0.5 ? root * max(slit, 0.0) : root * smoothstep(0.0, 0.22, supplied);
      fold = pow(0.5 + 0.5 * sin(along * 16.0 - uFlow * 2.4 + phase * 3.7), 2.0);
      normal = normalize(vec3(-curl * 0.18, 1.0, sideSign * 0.25));
    }
  }

  vAlong = along;
  vSide = side;
  vMask = vDead > 0.5 ? 0.0 : mask;
  vParcel = parcel;
  vFold = fold;
  vNormal = normal;
  vec4 world = modelMatrix * vec4(vDead > 0.5 ? vec3(0.0) : pos, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const FRAG_CORE = /* glsl */`
precision highp float;
varying float vAlong;
varying float vSide;
varying float vMask;
varying float vParcel;
varying float vFold;
varying float vDead;
varying vec3 vWorld;
varying vec3 vNormal;
uniform float uFade;
uniform float uWarn;
void main() {
  if (vDead > 0.5 || vMask < 0.03) discard;
  float across = abs(vSide);
  float body = 1.0 - smoothstep(0.02, 0.92, across);
  float alpha = body * vMask * uFade * 0.92;
  if (alpha < 0.03) discard;
  vec3 ink = vec3(0.012, 0.003, 0.018);
  vec3 bruise = vec3(0.11, 0.025, 0.14);
  vec3 col = mix(ink, bruise, body);
  if (uWarn > 0.5) col = mix(col, vec3(0.22, 0.08, 0.015), 0.7);
  gl_FragColor = vec4(col, alpha);
}
`;

const FRAG_LIGHT = /* glsl */`
precision highp float;
varying float vAlong;
varying float vSide;
varying float vMask;
varying float vParcel;
varying float vFold;
varying float vDead;
varying vec3 vWorld;
varying vec3 vNormal;
uniform float uFade;
uniform float uWarn;
uniform float uHot;
uniform vec3 uCamPos;
void main() {
  if (vDead > 0.5 || vMask < 0.02 || vParcel < 0.02) discard;
  float across = clamp(abs(vSide), 0.0, 1.0);
  float rim = smoothstep(0.28, 0.96, across);
  float channel = smoothstep(0.08, 0.72, vFold);
  vec3 viewDir = normalize(uCamPos - vWorld);
  float facing = abs(dot(normalize(vNormal), viewDir));
  float graze = clamp(1.0 / max(facing, 0.3), 1.0, 2.15);
  vec3 mid = vec3(0.16, 0.035, 0.34);
  vec3 edge = vec3(0.78, 0.42, 1.35);
  vec3 hot = vec3(1.35, 1.12, 1.55);
  vec3 col = mix(mid, edge, rim);
  col = mix(col, hot, rim * uHot * channel);
  if (uWarn > 0.5) col = mix(col, vec3(1.2, 0.58, 0.18), 0.78);
  col *= (0.32 + channel * 1.7) * (0.5 + uHot * 1.15);
  float alpha = (0.16 + rim * 0.78) * mix(0.55, 1.0, channel) * vMask * vParcel * uFade;
  alpha = min(alpha * min(graze, 1.65), 1.0);
  if (alpha < 0.03) discard;
  gl_FragColor = vec4(col * (0.8 + graze * 0.35), alpha);
}
`;

// Bake a top-down distance-to-edge mask once per player hull. Triangle spans
// preserve gaps between nacelles, unlike a radius or convex envelope.
function hullMask(root) {
  const size = 128;
  const pixels = new Uint8Array(size * size);
  const inverse = new THREE.Matrix4();
  root.updateWorldMatrix(true, true);
  inverse.copy(root.matrixWorld).invert();
  const bounds = new THREE.Box3();
  const parts = [];
  const hull = root.userData.hull?.isObject3D ? root.userData.hull : root;
  hull.traverseVisible(part => {
    const geo = part.geometry;
    if (!part.isMesh || !geo?.attributes.position || part.userData.shieldBubble
        || part.material?.visible === false || (part.material?.depthWrite === false && hull === root && part !== root)) return;
    const transform = new THREE.Matrix4().multiplyMatrices(inverse, part.matrixWorld);
    if (!geo.boundingBox) geo.computeBoundingBox();
    bounds.union(geo.boundingBox.clone().applyMatrix4(transform));
    parts.push({ geo, transform });
  });
  if (!parts.length) return null;
  const extent = Math.max(Math.abs(bounds.min.x), Math.abs(bounds.max.x),
    Math.abs(bounds.min.z), Math.abs(bounds.max.z), .01) * 1.05;
  const scale = size / (2 * extent);
  const points = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const { geo, transform } of parts) {
    const pos = geo.attributes.position, index = geo.index;
    const count = index ? index.count : pos.count;
    for (let i = 0; i + 2 < count; i += 3) {
      let lo = size, hi = 0;
      for (let j = 0; j < 3; j++) {
        const v = points[j].fromBufferAttribute(pos, index ? index.getX(i+j) : i+j)
          .applyMatrix4(transform).multiplyScalar(scale).addScalar(size / 2 - .5);
        lo = Math.min(lo, v.z);
        hi = Math.max(hi, v.z);
      }
      for (let z = Math.ceil(lo); z < hi; z++) {
        let left = size, right = 0;
        for (let j = 0; j < 3; j++) {
          const a = points[j], b = points[(j+1)%3];
          if ((a.z > z) === (b.z > z)) continue;
          const x = a.x + (b.x-a.x) * (z-a.z) / (b.z-a.z);
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
        pixels.fill(255, z*size + Math.ceil(left), z*size + Math.floor(right) + 1);
      }
    }
  }
  // Chamfer distance, eight levels per texel. The padded border stays empty.
  for (const step of [1, -1]) {
    for (let i = step > 0 ? 0 : pixels.length-1; i >= 0 && i < pixels.length; i += step) {
      if (!pixels[i]) continue;
      const prev = i - size*step;
      pixels[i] = Math.min(pixels[i], pixels[i-step]+8, pixels[prev]+8,
        pixels[prev-1]+11, pixels[prev+1]+11);
    }
  }
  const map = new THREE.DataTexture(pixels, size, size, THREE.RedFormat);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const geometry = new THREE.PlaneGeometry(extent*2, extent*2).rotateX(Math.PI/2);
  return { geometry, map };
}

const FOLD_VERTEX = /* glsl */`
varying vec2 vUv;
varying vec2 vRay;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
  vec4 center = projectionMatrix * modelViewMatrix * vec4(0.,0.,0.,1.);
  vRay = gl_Position.xy/gl_Position.w - center.xy/center.w;
}
`;

const FOLD_FRAGMENT = /* glsl */`
uniform sampler2D uMask;
uniform vec2 uOrigin;
uniform float uFold, uFade, uPeak, uBreak;
varying vec2 vUv;
varying vec2 vRay;
#ifdef REFRACT_HULL
uniform vec2 uResolution;
#endif
void main() {
  float depth = texture2D(uMask,vUv).r * 31.875;
  if (depth < .5) discard;
  vec2 p = vUv - .5;
  float panel = fract(7. * p.x + .42 * sign(p.y) + .8 * abs(p.y));
  float front = length(p - uOrigin);
  float released = smoothstep(front-.12,front+.12,uBreak);
  float fold = uFold * (1. - released);
  float gap = smoothstep(.0,.06,panel) * (1.-smoothstep(.80,.96,panel));
  float coverage = mix(gap,1.,released);
  float d = depth - (1.6 + fold * (6. + 2. * step(.0,p.y)));
  float width = clamp(fwidth(depth)*.65, .8, 2.6);
  float edge = 1. - smoothstep(.35,1.3+width,abs(d));
  float twin = 1. - smoothstep(.25,.9+width,abs(d-3.2));
  float alpha = coverage * uFade * max(edge,twin*.72);
  if (alpha < .015) discard;
#ifdef REFRACT_HULL
  vec2 dir = normalize(vRay * uResolution + vec2(.0001,0.));
  gl_FragColor = vec4(dir * (edge-twin) * (1.+4.*fold) / uResolution,1.,alpha);
#else
  vec3 ink = mix(vec3(.72,.19,1.25),vec3(.22,1.1,1.32),edge);
  float seam = 1.-smoothstep(.0,.10,abs(uBreak-front));
  gl_FragColor = vec4((ink + seam*vec3(1.,.57,.2))*uPeak,alpha);
#endif
}
`;

function makeFold(root, scene) {
  const mask = hullMask(root);
  if (!mask) return null;
  function layer(name, refract = false, shared = null) {
    const uniforms = shared || {
      uMask: { value: mask.map }, uOrigin: { value: new THREE.Vector2() },
      uFold: { value: 0 }, uFade: { value: .4 }, uPeak: { value: 1 }, uBreak: { value: -1 },
    };
    const mesh = new THREE.Mesh(mask.geometry, new THREE.ShaderMaterial({
      uniforms, defines: refract ? { REFRACT_HULL: 1 } : {},
      vertexShader: FOLD_VERTEX, fragmentShader: FOLD_FRAGMENT,
      transparent: true, side: THREE.DoubleSide, forceSinglePass: true,
      depthTest: false, depthWrite: false, toneMapped: false,
      blending: refract ? THREE.NormalBlending : THREE.AdditiveBlending,
    }));
    mesh.name = name;
    mesh.visible = false;
    mesh.renderOrder = 6;
    if (!refract) scene.add(mesh);
    return mesh;
  }
  const rim = layer('SF_HullFold');
  const bend = layer('SF_HullRefraction', true, { ...rim.material.uniforms, uResolution: { value: null } });
  const preview = layer('SF_BlinkPreview');
  const echoes = Array.from({ length: 3 }, () => layer('SF_HullEcho'));
  return { root, rim, bend, preview, echoes, cursor: 0, last: null,
    dispose() {
      for (const mesh of [rim, bend, preview, ...echoes]) {
        mesh.removeFromParent();
        mesh.material.dispose();
      }
      mask.map.dispose();
      mask.geometry.dispose();
    },
  };
}

function sheetGeometry() {
  const ribbons = 8;
  const stations = 22;
  const across = 3;
  const count = ribbons * stations * across;
  const along = new Float32Array(count);
  const side = new Float32Array(count);
  const ribbon = new Float32Array(count);
  const position = new Float32Array(count * 3);
  const index = [];
  let v = 0;
  for (let r = 0; r < ribbons; r += 1) {
    const base = v;
    for (let s = 0; s < stations; s += 1) {
      for (let k = 0; k < across; k += 1) {
        along[v] = s / (stations - 1);
        side[v] = k - 1;
        ribbon[v] = r;
        v += 1;
      }
    }
    for (let s = 0; s < stations - 1; s += 1) {
      for (let k = 0; k < across - 1; k += 1) {
        const a = base + s * across + k;
        index.push(a, a + across, a + 1, a + 1, a + across, a + across + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('aAlong', new THREE.BufferAttribute(along, 1));
  geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
  geo.setAttribute('aRibbon', new THREE.BufferAttribute(ribbon, 1));
  geo.setIndex(index);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(120, 0, 0), 280);
  return geo;
}

function uniforms() {
  return {
    uKind: { value: 0 },
    uPass: { value: 0 },
    uMode: { value: 0 },
    uLength: { value: 16 },
    uOpen: { value: 0 },
    uSpread: { value: 0 },
    uZip: { value: 0 },
    uExtrude: { value: 0 },
    uSuck: { value: 0 },
    uDetach: { value: 0 },
    uFlow: { value: 0 },
    uSeed: { value: 0 },
    uWarn: { value: 0 },
    uHot: { value: 0 },
    uFade: { value: 1 },
    uCamPos: { value: new THREE.Vector3(0, 70, 40) },
  };
}

function watchCamera(material) {
  material.onBeforeRender = (_renderer, _scene, camera) => {
    if (camera && camera.position && material.uniforms && material.uniforms.uCamPos) {
      material.uniforms.uCamPos.value.copy(camera.position);
    }
  };
}

function makeMaterial(kind, pass) {
  const params = uniforms();
  params.uKind.value = kind;
  params.uPass.value = pass;
  const light = pass === 1;
  const material = new THREE.ShaderMaterial({
    uniforms: params,
    vertexShader: VERT,
    fragmentShader: light ? FRAG_LIGHT : FRAG_CORE,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
    blending: light ? THREE.AdditiveBlending : THREE.NormalBlending,
    toneMapped: false,
  });
  watchCamera(material);
  return material;
}

function applySample(material, sample, extra) {
  const u = material.uniforms;
  u.uOpen.value = sample.open;
  u.uSpread.value = sample.spread;
  u.uZip.value = sample.zip;
  u.uExtrude.value = sample.extrude;
  u.uSuck.value = sample.suck;
  u.uDetach.value = sample.detach;
  u.uHot.value = sample.hot;
  u.uFade.value = sample.fade;
  u.uWarn.value = sample.warn || 0;
  if (!extra) return;
  if (extra.kind != null) u.uKind.value = extra.kind;
  if (extra.mode != null) u.uMode.value = extra.mode;
  if (extra.length != null) u.uLength.value = extra.length;
  if (extra.flow != null) u.uFlow.value = extra.flow;
  if (extra.seed != null) u.uSeed.value = extra.seed;
}

function hash2(x, z) {
  const n = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

const LOBES = [
  { r: 3.6, x: 0.15, y: 0.2, z: 0.05, lag: 0 },
  { r: 2.6, x: 0.55, y: 1.15, z: 2.05, lag: 0.1 },
  { r: 2.8, x: -0.25, y: -0.85, z: -2.25, lag: 0.16 },
  { r: 2.0, x: 2.15, y: 0.45, z: -0.55, lag: 0.22 },
  { r: 2.3, x: -1.65, y: 1.25, z: 0.85, lag: 0.06 },
];

const CLOUD_INK = ['#10040e', '#1a0820', '#0c0614', '#220a28', '#140818'];

function makeCloudPack(geos) {
  const root = new THREE.Group();
  root.frustumCulled = false;
  root.matrixAutoUpdate = true;
  const lobes = [];
  const mats = [];
  for (let i = 0; i < LOBES.length; i += 1) {
    const spec = LOBES[i];
    const mat = new THREE.MeshStandardMaterial({
      color: CLOUD_INK[i],
      emissive: new THREE.Color('#3b0764'),
      emissiveIntensity: i === 0 ? 0.22 : 0.45,
      roughness: 0.94,
      metalness: 0.02,
      transparent: true,
      opacity: i === 0 ? 0.94 : 0.8,
      depthWrite: i === 0,
      side: THREE.DoubleSide,
    });
    mat.userData._peak = mat.opacity;
    const mesh = new THREE.Mesh(i === 0 ? geos.dense : geos.coarse, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    mesh.userData.lobe = spec;
    root.add(mesh);
    lobes.push(mesh);
    mats.push(mat);
  }
  const blipMat = new THREE.MeshBasicMaterial({
    color: '#f3e8ff',
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const blip = new THREE.Mesh(geos.blip, blipMat);
  blip.frustumCulled = false;
  blip.renderOrder = 6;
  blip.visible = false;
  root.add(blip);
  mats.push(blipMat);
  return { root, lobes, blip, blipMat, mats };
}

function poseClouds(pack, sample, flags, flow) {
  if (!pack) return;
  const body = cloudBody(sample);
  const hot = flags.flashReduce ? 0 : (Number(sample.hot) || 0);
  for (let i = 0; i < pack.lobes.length; i += 1) {
    const mesh = pack.lobes[i];
    const spec = mesh.userData.lobe;
    const lagged = flags.motionReduce
      ? body
      : Math.min(1, Math.max(0, (body - spec.lag) / Math.max(0.2, 1 - spec.lag)));
    const reach = lagged;
    mesh.position.set(
      spec.x * (0.3 + reach * 2.5),
      spec.y * (0.3 + reach * 1.7),
      spec.z * (0.3 + reach * 2.7),
    );
    const wobble = flags.motionReduce ? 1 : 1 + 0.06 * Math.sin(flow * 1.6 + i * 1.3);
    const s = (0.18 + reach * (0.95 + (i % 3) * 0.16)) * wobble;
    mesh.scale.set(s * (1.05 + (i % 2) * 0.12), s * (0.7 + 0.22 * (1 - reach)), s);
    const peak = mesh.material.userData._peak || 0.8;
    mesh.material.opacity = peak * (Number(sample.fade) || 0) * (0.18 + 0.82 * reach);
    mesh.visible = mesh.material.opacity > 0.04;
  }
  pack.blip.visible = hot > 0.05;
  pack.blip.scale.setScalar(0.55 + hot * 6.2);
  pack.blipMat.opacity = Math.min(1, hot);
}

function headingOf(rot) {
  const r = Number.isFinite(rot) ? rot : 0;
  return { x: Math.cos(r), z: Math.sin(r) };
}

// Opening veil warm exemplar (software GL): the core and light-pass programs first linked inside
// presented flight on the first phase blink (~+15-22 s, 96-348 ms). Materials made here are kept
// referenced and never disposed so the linked programs stay resident for the live blink's own
// materials (same program cache key); only the sheet geometry is the caller's to dispose.
const OPENING_WARM_MATERIALS = [];
export function createPhaseBlinkWarmSubject() {
  const group = new THREE.Group();
  group.name = 'SF_PhaseBlinkOpeningWarm';
  const geometry = sheetGeometry();
  if (OPENING_WARM_MATERIALS.length === 0) {
    OPENING_WARM_MATERIALS.push(makeMaterial(0, 0), makeMaterial(0, 1));
  }
  for (const pass of [0, 1]) {
    const material = OPENING_WARM_MATERIALS[pass];
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `PhaseBlinkOpeningWarm_${pass}`;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  group.userData.openingWarmExemplar = true;
  group.userData.disposeOpeningWarm = () => { geometry.dispose(); };
  return group;
}

export function createPhaseBlinkPresentation() {
  let scene = null;
  let unlisten = null;
  let sheet = null;
  let lobeGeos = null;
  const owned = [];
  const rifts = [];
  const queue = [];
  const localA = { x: 0, z: 0 };
  const localB = { x: 0, z: 0 };
  const worldScratch = new THREE.Vector3();
  let clockPrev = null;
  let wasAiming = false;
  const drain = { alive: false, born: 0, rot: 0 };
  let nose = null;
  let dest = null;
  let filaments = null;

  function place(toLocal, x, z, scratch) {
    try {
      if (typeof toLocal === 'function') {
        const out = toLocal({ x, z }, scratch);
        if (out && Number.isFinite(out.x) && Number.isFinite(out.z)) return out;
      }
    } catch { /* raw world position is still a picture */ }
    scratch.x = Number.isFinite(x) ? x : 0;
    scratch.z = Number.isFinite(z) ? z : 0;
    return scratch;
  }

  function meshAnchor(playerMesh) {
    if (!playerMesh || !scene || typeof playerMesh.getWorldPosition !== 'function') return null;
    playerMesh.getWorldPosition(worldScratch);
    if (typeof scene.worldToLocal === 'function') scene.worldToLocal(worldScratch);
    return {
      x: worldScratch.x,
      y: worldScratch.y,
      z: worldScratch.z,
    };
  }

  function hideAim() {
    if (nose) nose.root.visible = false;
    if (dest) dest.root.visible = false;
    if (filaments) filaments.root.visible = false;
  }

  function pair(kind) {
    const root = new THREE.Group();
    root.visible = false;
    root.frustumCulled = false;
    root.matrixAutoUpdate = true;
    const core = new THREE.Mesh(sheet, makeMaterial(kind, 0));
    const light = new THREE.Mesh(sheet, makeMaterial(kind, 1));
    core.frustumCulled = false;
    light.frustumCulled = false;
    core.renderOrder = 4;
    light.renderOrder = 5;
    root.add(core);
    root.add(light);
    owned.push(core.material, light.material);
    return { root, core, light };
  }

  function ensureSheets() {
    if (!sheet) sheet = sheetGeometry();
    if (!nose) {
      nose = pair(0);
      if (scene) scene.add(nose.root);
    }
    if (!dest) {
      dest = pair(0);
      if (scene) scene.add(dest.root);
    }
    if (!filaments) {
      filaments = { root: new THREE.Group(), mesh: null };
      filaments.root.visible = false;
      filaments.root.frustumCulled = false;
      filaments.root.matrixAutoUpdate = true;
      filaments.mesh = new THREE.Mesh(sheet, makeMaterial(1, 1));
      filaments.mesh.frustumCulled = false;
      filaments.mesh.renderOrder = 5;
      filaments.root.add(filaments.mesh);
      owned.push(filaments.mesh.material);
      if (scene) scene.add(filaments.root);
    }
    if (rifts.length === 0) {
      if (!lobeGeos) {
        lobeGeos = {
          dense: new THREE.IcosahedronGeometry(1, 1),
          coarse: new THREE.IcosahedronGeometry(1, 0),
          blip: new THREE.IcosahedronGeometry(0.85, 1),
        };
      }
      for (let i = 0; i < RIFT_POOL; i += 1) {
        const body = pair(0);
        const clouds = makeCloudPack(lobeGeos);
        body.root.add(clouds.root);
        for (let m = 0; m < clouds.mats.length; m += 1) owned.push(clouds.mats[m]);
        rifts.push({
          ...body,
          clouds,
          alive: false,
          age: 0,
          dur: ARRIVE_DUR,
          mode: 0,
          seed: 0,
          flow: 0,
          x: 0,
          z: 0,
          rot: 0,
          y: 0,
          length: 18,
        });
        if (scene) scene.add(body.root);
      }
    }
  }

  function mountAll() {
    if (!scene) return;
    ensureSheets();
    const roots = [nose.root, dest.root, filaments.root];
    for (let i = 0; i < rifts.length; i += 1) roots.push(rifts[i].root);
    for (let i = 0; i < roots.length; i += 1) {
      if (roots[i] && roots[i].parent !== scene) scene.add(roots[i]);
    }
  }

  function poseGroup(group, x, y, z, rot) {
    group.position.set(x, y, z);
    group.rotation.set(0, -rot, 0);
    group.visible = true;
  }

  function paint(body, sample, extra) {
    applySample(body.core.material, sample, extra);
    applySample(body.light.material, sample, extra);
  }

  function retire(rift) {
    rift.alive = false;
    rift.age = 0;
    rift.root.visible = false;
  }

  function clearResidue() {
    for (const rift of rifts) retire(rift);
    drain.alive = false;
    hideAim();
  }

  function spawnRift(mode, x, z, rot, y) {
    ensureSheets();
    const slot = pickSlot(rifts);
    const rift = rifts[slot];
    if (!rift) return;
    rift.alive = true;
    rift.age = 0;
    rift.mode = mode === 'depart' ? 1 : 0;
    rift.dur = mode === 'depart' ? DEPART_DUR : ARRIVE_DUR;
    rift.seed = hash2(x, z);
    rift.born = clockPrev;
    rift.x = x;
    rift.z = z;
    rift.rot = Number.isFinite(rot) ? rot : 0;
    rift.y = Number.isFinite(y) ? y : 0;
    rift.length = mode === 'depart' ? 16 : 20;
    rift.root.visible = true;
    return rift;
  }

  function stepRift(rift, now, flags, toLocal) {
    rift.age = now - rift.born;
    if (rift.age >= rift.dur) {
      retire(rift);
      return;
    }
    rift.flow = rift.seed * 2 + rift.age * (1.25 + rift.seed * .8);
    const t = rift.dur > 0 ? rift.age / rift.dur : 1;
    const sample = rift.mode > 0.5
      ? sampleDeparture(t, flags.motionReduce, flags.flashReduce)
      : sampleArrival(t, flags.motionReduce, flags.flashReduce);
    const at = place(toLocal, rift.x, rift.z, localA);
    poseGroup(rift.root, at.x, rift.y + 0.45, at.z, rift.rot);
    paint(rift, sample, {
      kind: 0,
      mode: rift.mode,
      length: rift.length,
      flow: flags.motionReduce ? rift.seed * 2 : rift.flow,
      seed: rift.seed,
    });
    poseClouds(rift.clouds, sample, flags, rift.flow);
  }

  let fold = null, sampledHull = null;
  let owner = null, generation, epoch, run;
  let held = false, entered = 0, released = -Infinity, releaseFold = 0;
  let damage = null, dropped = null, spool = null;
  let lastScale = 1;

  function reset() {
    clearResidue();
    queue.length = 0;
    wasAiming = held = false;
    clockPrev = owner = damage = dropped = spool = null;
    entered = 0;
    released = -Infinity;
    lastScale = 1;
    fold?.dispose();
    fold = sampledHull = null;
  }

  function recordPose(pos, rot, now, y, force = false) {
    if (!fold || !Number.isFinite(pos?.x) || !Number.isFinite(pos.z)) return;
    const last = fold.last;
    if (last && Math.hypot(last.x-pos.x, last.z-pos.z) < Math.max(2, (owner.radius || 5)*.8)) {
      if (!force) return;
      fold.cursor = (fold.cursor + fold.echoes.length-1) % fold.echoes.length;
    }
    const echo = fold.echoes[fold.cursor];
    fold.cursor = (fold.cursor+1) % fold.echoes.length;
    echo.x = pos.x;
    echo.z = pos.z;
    echo.y = y;
    echo.rot = rot || 0;
    echo.born = now;
    fold.last = echo;
  }

  function presentFold(state, mesh, toLocal, flags, now, aiming, aim, commit, anchor) {
    const cloak = !!(state.massline2?.cloak?.active || owner.data?.cloak?.active);
    const scale = state.timeScale > 0 ? state.timeScale : lastScale;
    const slow = !!state.massline2?.bulletTime?.active || scale !== 1;
    const active = cloak || slow || aiming;
    const failed = wasAiming && !aiming && !commit;
    const exiting = held && !active;
    if (active && (!held || scale !== lastScale || (aiming && !wasAiming))) entered = now;
    lastScale = scale;
    if (!fold && (active || commit) && sampledHull !== mesh) {
      fold = makeFold(mesh, scene);
      if (fold) sampledHull = mesh;
    }
    if (fold && anchor && (active || commit || exiting || failed || fold.rim.visible)) {
      const { rim, bend, preview } = fold;
      const u = rim.material.uniforms;
      preview.visible = false;
      if (commit || failed || exiting || (dropped && held)) {
        released = now;
        releaseFold = commit ? 1 : Math.max(.35, u.uFold.value);
        const hit = damage?.targetId === owner.id && damage.hullDamage > 0 ? damage : null;
        const point = hit?.contactPoint ?? hit?.pos ?? dropped?.pos;
        const source = state.entities.get(hit?.sourceId ?? hit?.attackerId)?.pos;
        const origin = point || source;
        const rot = owner.rot || 0;
        const aft = dropped?.reason === 'spooled' || spool?.playerId === owner.id;
        let bearing = aft ? Math.PI : 0;
        if (origin && owner.pos && (origin.x !== owner.pos.x || origin.z !== owner.pos.z)) {
          bearing = Math.atan2(origin.z-owner.pos.z, origin.x-owner.pos.x)-rot;
        } else if (hit?.normal) bearing = Math.atan2(hit.normal.z,hit.normal.x)-rot;
        u.uOrigin.value.set(.4*Math.cos(bearing), .4*Math.sin(bearing));
      }
      const exit = (now-released) / DRAIN_DUR;
      const closing = exit < 1 && released >= entered;
      rim.visible = active || closing;
      const progress = Math.min(1, (now-entered)/.24);
      u.uFold.value = flags.motionReduce ? 0 : closing ? releaseFold
        : aiming ? .2 + .8*clamp01(aim.charge) : .12 + .88*progress;
      u.uBreak.value = closing ? exit*1.55 : -1;
      u.uFade.value = closing ? 1-smoothstep(.65,1,exit) : .92-.27*progress;
      u.uPeak.value = flags.flashReduce ? .52 : 1;
      rim.position.set(anchor.x, anchor.y, anchor.z);
      rim.quaternion.copy(mesh.quaternion);
      rim.scale.copy(mesh.scale);
      if (commit) {
        const at = place(toLocal, commit.to.x, commit.to.z, localB);
        rim.position.set(at.x, anchor.y, at.z);
        rim.rotation.y = -commit.rot;
      }
      bend.position.copy(rim.position);
      bend.quaternion.copy(rim.quaternion);
      bend.scale.copy(rim.scale);
      presentHullRefraction(state.render?.scene ?? scene, bend, rim.visible && !flags.motionReduce);
      if (!flags.motionReduce) {
        if (commit) recordPose(commit.from, commit.rot, now, anchor.y, true);
        else if ((slow || cloak) && !aiming && !failed && clockPrev !== fold.last?.born) {
          recordPose(owner.pos, owner.rot, now, anchor.y);
        }
      }
    }
    held = active;
    damage = dropped = spool = null;
  }

  function drawEcho(echo, now, flags, toLocal) {
    const age = now-echo.born;
    if (flags.motionReduce || !(age >= 0 && age < .38)) {
      echo.visible = false;
      echo.born = undefined;
      if (fold.last === echo) fold.last = null;
      return;
    }
    const at = place(toLocal, echo.x, echo.z, localA);
    poseGroup(echo, at.x, echo.y, at.z, echo.rot);
    echo.scale.copy(fold.rim.scale);
    // A stationary sample is history, not extra light on the live hull.
    echo.visible = Math.hypot(at.x-fold.rim.position.x, at.z-fold.rim.position.z) > 1;
    echo.material.uniforms.uFade.value = .58 * (1-age/.38) ** 2;
    echo.material.uniforms.uPeak.value = flags.flashReduce ? .52 : 1;
  }

  return {
    attach(nextScene, bus) {
      scene = nextScene || null;
      ensureSheets();
      mountAll();
      if (unlisten) unlisten();
      unlisten = null;
      reset();
      if (bus?.on) {
        const off = [];
        function listen(name, fn) {
          const remove = bus.on(name, fn);
          off.push(typeof remove === 'function' ? remove : () => bus.off?.(name, fn));
        }
        listen('ship:phaseBlink', ev => {
          if (ev?.from && ev?.to && (!owner || ev.shipId === owner.id)) {
            if (queue.length === RIFT_POOL/2) queue.shift();
            queue.push(ev);
          }
        });
        listen('combat:damage', ev => {
          if (ev?.hullDamage > 0 && ev.targetId === owner?.id) damage = ev;
        });
        listen('cloak:dropped', ev => { if (ev && (ev.playerId ?? ev.shipId ?? owner?.id) === owner?.id) dropped = ev; });
        listen('jump:chargeStart', ev => { if (ev?.playerId === owner?.id) spool = ev; });
        for (const name of ['save:restoring','save:loaded','save:restoreCommitted','game:new','game:newGame','sector:exit','sector:enter']) {
          listen(name, reset);
        }
        for (const name of ['entity:killed','entity:destroyed']) {
          listen(name, ev => { if (owner && (ev?.id ?? ev?.entityId ?? ev?.targetId) === owner.id) reset(); });
        }
        unlisten = () => { for (const remove of off) remove(); };
      }
    },
    detach() {
      reset();
      unlisten?.();
      unlisten = null;
      const roots = [];
      if (nose) roots.push(nose.root);
      if (dest) roots.push(dest.root);
      if (filaments) roots.push(filaments.root);
      for (let i = 0; i < rifts.length; i += 1) roots.push(rifts[i].root);
      for (let i = 0; i < roots.length; i += 1) {
        if (roots[i] && roots[i].parent) roots[i].parent.remove(roots[i]);
      }
    },
    sync(state, playerMesh, toLocal) {
      const player = state?.entities?.get?.(state.playerId);
      const data = playerMesh?.userData;
      if (!scene || !player || player.alive === false || !playerMesh?.visible
          || player.visible === false || player.flags?.hidden || data?.sfHiddenFrozen
          || (data?.sfBoundEntityId != null && data.sfBoundEntityId !== state.playerId)
          || (data?.presentationOccupantGeneration != null && player.occupantGeneration != null
            && data.presentationOccupantGeneration !== player.occupantGeneration)) {
        if (owner || queue.length || damage || dropped || spool) reset();
        return;
      }
      const clock = integrateClock(clockPrev, worldNowFor(state));
      const now = clock.next;
      if (owner && (owner !== player || generation !== player.occupantGeneration
          || epoch !== player.worldEpoch || run !== state.run?.id || (fold && fold.root !== playerMesh)
          || clock.rewind)) reset();
      owner = player;
      generation = player.occupantGeneration;
      epoch = player.worldEpoch;
      run = state.run?.id;
      const flags = accessFlags(state);
      clockPrev = now;
      const aim = player._phaseBlink ?? player.phaseBlink;
      let committed = null;
      const needsAnchor = queue.length || held || drain.alive || fold?.rim.visible
        || aim?.aiming || aim?.active || state.massline2?.cloak?.active || player.data?.cloak?.active
        || state.massline2?.bulletTime?.active || (state.timeScale > 0 && state.timeScale !== 1);
      const anchor = needsAnchor ? meshAnchor(playerMesh) : null;
      const y = anchor?.y ?? 0;
      for (const ev of queue) {
        if (ev.shipId !== state.playerId || !Number.isFinite(ev.rot)
            || !Number.isFinite(ev.from.x) || !Number.isFinite(ev.from.z)
            || !Number.isFinite(ev.to.x) || !Number.isFinite(ev.to.z)
            || Math.hypot(ev.to.x-ev.from.x,ev.to.z-ev.from.z) < .001) continue;
        if (!flags.motionReduce) {
          spawnRift('depart', ev.from.x, ev.from.z, ev.rot, y);
          spawnRift('arrive', ev.to.x, ev.to.z, ev.rot, y);
        }
        committed = ev;
      }
      queue.length = 0;
      const aiming = !committed && !!(aim?.aiming || aim?.active);
      presentFold(state, playerMesh, toLocal, flags, now, aiming, aim, committed, anchor);
      for (let i = 0; i < rifts.length; i += 1) {
        const rift = rifts[i];
        if (rift.alive) {
          if (flags.motionReduce) retire(rift);
          else stepRift(rift, now, flags, toLocal);
        }
        if (fold && i < fold.echoes.length) drawEcho(fold.echoes[i], now, flags, toLocal);
      }
      const aimFlow = now * 1.4;
      if (!aiming) {
        hideAim();
        if (committed) drain.alive = false;
        else if (wasAiming) {
          drain.alive = true;
          drain.born = now;
        }
        wasAiming = false;
      } else {
        drain.alive = false;
        wasAiming = true;
        const charge = Number(aim.charge) || 0;
        const want = wantedRange(charge);
        const blocked = aim.active !== true || (Number(aim.dist) + 1.5 < want);
        const head = headingOf(aim.rot);
        const hull = anchor || place(toLocal, player.pos ? player.pos.x : 0, player.pos ? player.pos.z : 0, localA);
        const noseX = hull.x + head.x * NOSE;
        const noseZ = hull.z + head.z * NOSE;
        const at = aim.active === true ? place(toLocal, aim.x, aim.z, localB) : null;
        const sample = sampleAim(charge, blocked, flags.motionReduce, flags.flashReduce);
        poseGroup(nose.root, noseX, y + 0.4, noseZ, Number(aim.rot) || 0);
        paint(nose, {
          ...sample,
          open: sample.open * 0.55,
          spread: Math.min(1, sample.spread * 0.7),
          extrude: 0.06,
        }, {
          kind: 0,
          mode: 1,
          length: 11,
          flow: flags.motionReduce ? 0.4 : aimFlow,
          seed: 0.31,
        });
        const showDest = aim.active === true && at;
        if (showDest) {
          poseGroup(dest.root, at.x, y + 0.5, at.z, Number(aim.rot) || 0);
          paint(dest, sample, {
            kind: 0,
            mode: 0,
            length: 12 + 10 * Math.min(1, charge),
            flow: flags.motionReduce ? 0.6 : aimFlow * 0.8,
            seed: hash2(aim.x, aim.z),
          });
          if (fold && !flags.motionReduce) {
            const preview = fold.preview;
            poseGroup(preview, at.x, y, at.z, aim.rot);
            preview.scale.copy(playerMesh.scale);
            preview.material.uniforms.uFade.value = blocked ? .24 : .5;
            preview.material.uniforms.uPeak.value = flags.flashReduce ? .52 : 1;
          }
          const dx = at.x - noseX;
          const dz = at.z - noseZ;
          const len = Math.hypot(dx, dz);
          if (len > 3) {
            poseGroup(filaments.root, noseX, y + 0.35, noseZ, Math.atan2(dz, dx));
            applySample(filaments.mesh.material, {
              open: 1, spread: 1, zip: 0, extrude: 1, suck: blocked ? 0.35 : 0,
              detach: 0, hot: sample.hot, fade: sample.fade, warn: blocked ? 1 : 0,
            }, {
              kind: 1,
              mode: 0,
              length: len,
              flow: flags.motionReduce ? 0.2 : aimFlow,
              seed: 0.47,
            });
          } else {
            filaments.root.visible = false;
          }
        } else {
          dest.root.visible = false;

          poseGroup(filaments.root, noseX, y + 0.35, noseZ, Number(aim.rot) || 0);
          applySample(filaments.mesh.material, {
            open: 1, spread: 1, zip: 0, extrude: 0.2, suck: 0.55,
            detach: 0.2, hot: 0, fade: 0.8, warn: 1,
          }, {
            kind: 1,
            mode: 0,
            length: 7,
            flow: flags.motionReduce ? 0 : aimFlow,
            seed: 0.12,
          });
        }
        drain.rot = Number(aim.rot) || 0;
        if (flags.motionReduce) filaments.root.visible = false;
      }
      if (drain.alive) {
        const age = now-drain.born;
        if (age >= DRAIN_DUR) {
          drain.alive = false;
          hideAim();
        } else {
          const head = headingOf(drain.rot);
          poseGroup(nose.root, anchor.x + head.x*NOSE, y+.4, anchor.z + head.z*NOSE, drain.rot);
          paint(nose, sampleDrain(age/DRAIN_DUR, flags.motionReduce), {
            kind: 0, mode: 1, length: 11, flow: flags.motionReduce ? .4 : drain.born*1.4-age*1.6, seed: .31,
          });
        }
      }
    },
    dispose() {
      if (unlisten) unlisten();
      unlisten = null;
      reset();
      const roots = [];
      if (nose) roots.push(nose.root);
      if (dest) roots.push(dest.root);
      if (filaments) roots.push(filaments.root);
      for (let i = 0; i < rifts.length; i += 1) roots.push(rifts[i].root);
      for (let i = 0; i < roots.length; i += 1) {
        if (roots[i] && roots[i].parent) roots[i].parent.remove(roots[i]);
      }
      for (let i = 0; i < owned.length; i += 1) {
        try { owned[i].dispose(); } catch { /* best effort */ }
      }
      owned.length = 0;
      if (sheet) {
        sheet.dispose();
        sheet = null;
      }
      if (lobeGeos) {
        lobeGeos.dense.dispose();
        lobeGeos.coarse.dispose();
        lobeGeos.blip.dispose();
        lobeGeos = null;
      }
      rifts.length = 0;
      queue.length = 0;
      nose = null;
      dest = null;
      filaments = null;
      scene = null;
    },
  };
}
