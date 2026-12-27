// PQ-013 / SF-14 — the colossal planet-site visual (spike-ruled construction).
//
// Spike rulings this module implements (REPORT.md Phase 1, .devshots/pq013-planet/spike/):
//   #1 the fixed-heading chase camera looks DOWN-forward → the body carries its bulk BELOW the
//      gameplay plane (site.centerY < 0), crest near the plane; the ship skims over the limb.
//   #4 the near-range surface is BAKED once into an albedo map (the procedural per-fragment
//      shader at 60-70% frame coverage is budget-fragile under load; a texture fetch is not).
//      The bake reuses the SAME value-noise/fbm family + the SAME palette as the impostor shader
//      (src/render/planetFactory.js PLANET_COLORS) so near and far planets stay one species —
//      and the smooth canvas filtering removes the square noise-cell artifact (spike finding #5).
//   #3 bands read as shallow CONICAL SKIRTS (inner edge high, sloping down-outward, the band
//      surface crossing y=0 at its sim radius); flat rings and vertical curtains are edge-on
//      invisible at the default camera.
//   #2 band materials sit at/below radiance ~1 (bands are structure, not white sheets; bible:
//      the boundary never blooms).
//
// Family DNA: ribbon strand (createOrbitBandMaterial) for streaking bands, energy strand
// (createEnergyMaterial) for the smooth reentry brightening, the ATMSHELL idiom for the limb halo.
// Determinism: bake + storm-arc layout use the integer-hash pattern idiom (no Math.random).
// The vfx planetSkim subsystem ticks userData.planetVisual.timeMats each frame (cosmetic scroll).

import * as THREE from 'three';
import { ANISOTROPY_MAX } from './canvasTextureStore.js';
import { PLANET_COLORS } from './planetFactory.js';
import { createOrbitBandMaterial, createEnergyMaterial } from './energy/energyMaterials.js';
import { planetDetailParams, requestPlanetSurface, whenPlanetDetailReady } from './planetDetailLibrary.js';

// ── deterministic 2D value noise (the shader's hash/vnoise/fbm family, ported for the bake) ──────
function mix32(h) {
  h |= 0; h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^= h >>> 16) >>> 0) / 4294967296;
}
// The fields sample projections of the same sphere, including negative coordinates.
// A periodic lattice keeps every octave in one 64 KiB working set. No hash fallback.
function weatherGrid(seed) {
  const grid = new Float32Array(128 * 128);
  for (let z = 0; z < 128; z++) {
    for (let x = 0; x < 128; x++) {
      grid[z * 128 + x] = mix32(x * 374761393 + z * 668265263 + seed * 962287);
    }
  }
  return grid;
}
function vnoise(grid, x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const left = ix & 127, right = (ix + 1) & 127;
  const top = (iz & 127) * 128, bottom = ((iz + 1) & 127) * 128;
  const a = grid[top + left], b = grid[top + right];
  const c = grid[bottom + left], d = grid[bottom + right];
  return (a + (b - a) * ux) * (1 - uz) + (c + (d - c) * ux) * uz;
}
function fbm(grid, x, z, octaves) {
  let v = 0, a = 0.5;
  for (let i = 0; i < octaves; i++) {
    v += a * vnoise(grid, x, z);
    x = x * 2.03 + 1.7; z = z * 2.03 + 3.1;
    a *= 0.5;
  }
  return v;
}

// Two equal-area discs in the original 2:1 texture. A longitude chart pinches
// at the flight cap, where six triangles interpolate six different pole UVs.
// Lambert's azimuthal projection is continuous there. Each disc extends past
// the equator to fit straddling triangles (|y| <= .108) and their filter taps.
const DISC_RADIUS = 0.45;
function mapHemisphereUVs(geometry) {
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i += 3) {
    const side = position.getY(i) + position.getY(i + 1) + position.getY(i + 2) >= 0 ? 1 : -1;
    const center = side > 0 ? 0.25 : 0.75;
    for (let k = i; k < i + 3; k++) {
      const scale = DISC_RADIUS / Math.sqrt(1 + side * position.getY(k));
      uv.setXY(k, center + scale * position.getX(k) * 0.5, 0.5 - scale * position.getZ(k));
    }
  }
}

let _neutralDetail = null;
/** A 1x1 mid-grey: the detail multiplier that changes nothing. Shared; never disposed with a planet. */
function neutralDetailTexture() {
  if (!_neutralDetail) {
    _neutralDetail = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, THREE.RGBAFormat);
    _neutralDetail.wrapS = _neutralDetail.wrapT = THREE.RepeatWrapping;
    _neutralDetail.needsUpdate = true;
  }
  return _neutralDetail;
}

/** Shared by the offline Anvil map, its first-frame preview and uncharted seeds. */
export function paintPlanetSurface(data, width, planetType, seed) {
  const W = width, H = W / 2;
  const pal = PLANET_COLORS[planetType] || PLANET_COLORS.rocky;
  const c1 = pal.c1, c2 = pal.c2, cc = pal.cloud;
  const cloudAmt = planetType === 'dead' || planetType === 'scorched' ? 0.05 : planetType === 'lava' ? 0.1 : 0.45;
  const ocean = planetType === 'oceanic';
  const grid = weatherGrid(seed);
  const disc = H * DISC_RADIUS;
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5 - H / 2) / disc;
    for (let x = 0; x < W; x++) {
      // Inverse of mapHemisphereUVs at the texel center.
      const u = (x % H + 0.5 - H / 2) / disc;
      const distanceSq = u * u + v * v;
      if (distanceSq > 1.2) {
        const i = (y * W + x) * 4;
        data[i] = c2[0] * 255; data[i + 1] = c2[1] * 255; data[i + 2] = c2[2] * 255; data[i + 3] = 255;
        continue;
      }
      const scale = Math.sqrt(2 - distanceSq);
      // A shared chord between two cap triangles falls just inside both
      // discs. Ease the field's tilt through zero there so both sides agree.
      const latitude = 1 - distanceSq;
      const ny = (x < H ? 1 : -1) * latitude * Math.abs(latitude);
      const nx = u * scale, nz = v * scale;
      // Different tilts keep the opposite hemispheres from being mirror images.
      const wx = fbm(grid, nx * 1.6 + ny * 0.7 + 7.2, nz * 1.6 - ny * 0.9 + 5.6, 2);
      const wz = fbm(grid, nz * 1.7 + ny * 0.8 + 21.5, nx * 1.7 - ny * 1.5 + 12.2, 2);
      const land = fbm(grid, nx * 1.7 + ny + wx + 13.1, nz * 1.7 + wz * 1.2 + 16.5, 4);
      const t = Math.min(1, Math.max(0, (land - 0.35) / 0.24));
      const s = t * t * (3 - 2 * t);
      let r = c2[0] + (c1[0] - c2[0]) * s;
      let gg = c2[1] + (c1[1] - c2[1]) * s;
      let b = c2[2] + (c1[2] - c2[2]) * s;

      // Bend an existing weather front into a cyclone just off the flight cap.
      // The shear and its slope both die away before reaching the outer air.
      let cx = nx, cz = nz, front = 0, eye = 1;
      if (ocean && ny > 0) {
        const dx = nx - 0.25, dz = nz - 0.13;
        const rr = dx * dx + dz * dz;
        if (rr < 0.25) {
          const eddy = fbm(grid, nx * 13 + 13.7, nz * 13 + 4.4, 3) - 0.4375;
          const f = 1 - rr * 4, turn = (5.4 + eddy * 3.4 + 0.75 * wx) * f * f / (1 + rr * 16);
          const co = Math.cos(turn), si = Math.sin(turn);
          const sx = dx * co - dz * si, sz = dz * co + dx * si;
          cx += sx - dx + f * eddy * 0.08; cz += sz - dz - f * eddy * 0.04;
          const d = Math.sqrt(rr);
          // Shear tears dry slots through the outer wall; gusts carry filaments
          // downwind while the small core stays sheltered.
          const outer = Math.min(1, Math.max(0, (d - 0.085) * 9)) * f;
          const gust = eddy + 0.3 * (wx - wz);
          const slot = Math.max(0, 1 - Math.abs(dx + dz * 0.41 + gust * 0.21 - 0.045) * 7.7);
          cx += outer * (0.43 * gust - dz * 0.28);
          cz += outer * (0.28 * gust + dx * 0.25);
          const spiral = (sx * sx - sz * sz) / (rr + 0.003);
          front = f * (0.055 + 0.13 * spiral + eddy * 0.32) + 0.12 * Math.max(0, 1 - Math.abs(d - 0.06) / 0.04)
            - outer * (slot * 0.34 + 0.038);
          eye = Math.min(1, Math.max(0, (d - 0.017 - eddy * 0.024) / 0.04));
        }
      }
      const drift = fbm(grid, cx * 19 + ny * 7, cz * 19 + ny * 4, 3) - 0.4375;
      let cloud = fbm(grid, cx * 3.8 - ny * 1.6 + wz * 0.8 + 2.1 + drift * 0.5,
        cz * 3.8 + ny + wx + 4.7 - drift * 0.45, 4) + drift * 0.27;
      cloud = Math.min(1, Math.max(0, (cloud + front - 0.485) / 0.26)) * cloudAmt * eye;
      r += (cc[0] - r) * cloud; gg += (cc[1] - gg) * cloud; b += (cc[2] - b) * cloud;
      const i = (y * W + x) * 4;
      data[i] = Math.round(r * 255); data[i + 1] = Math.round(gg * 255);
      data[i + 2] = Math.round(b * 255); data[i + 3] = 255;
    }
  }
}

function bakePlanetTexture(planetType, seed, width) {
  const cv = document.createElement('canvas');
  cv.width = width; cv.height = width / 2;
  const g = cv.getContext('2d');
  const img = g.createImageData(cv.width, cv.height);
  paintPlanetSurface(img.data, width, planetType, seed);
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = ANISOTROPY_MAX;
  return tex;
}

// Lit baked-surface shader: one texture fetch + the shipped terminator/rim language (planetFactory
// PLANET_FRAG's daylight + fresnel lines, minus the per-fragment fbm the bake replaced).
const SURFACE_VERT = /* glsl */`
varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec2 vUv;
varying vec3 vObjPos;
void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vUv = uv;
  vObjPos = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const SURFACE_FRAG = /* glsl */`
uniform sampler2D uMap;
uniform sampler2D uDetail;
uniform float uDetailScale;
uniform float uDetailAmt;
uniform vec3 uAtmColor;
uniform vec3 uSunDir;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec2 vUv;
varying vec3 vObjPos;
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 surface = texture2D(uMap, vUv).rgb;
  // Generated terrain / cloud relief: ONE extra fetch, a planar projection down the pole axis (the chase camera
  // looks straight down at the cap, so a flat xz projection is what it sees), faded out toward the limb where that
  // projection would squash. The tile is a neutral-grey multiplier (0.5 = x1.0), so the authored palette is kept.
  float detail = texture2D(uDetail, vObjPos.xz * uDetailScale).r;
  float cap = smoothstep(0.08, 0.45, abs(vObjPos.y));
  surface *= mix(1.0, detail * 2.0, uDetailAmt * cap);
  float daylight = dot(N, normalize(uSunDir));
  float lit = smoothstep(-0.12, 0.18, daylight);
  surface *= (0.12 + 0.88 * lit);
  float fresnel = pow(1.0 - max(0.0, dot(N, V)), 2.5);
  float rimLit = smoothstep(-0.3, 0.6, daylight) * 0.7 + 0.3;
  gl_FragColor = vec4(surface + uAtmColor * fresnel * 0.9 * rimLit, 1.0);
}
`;
// ATMSHELL idiom (planetFactory GR-4): additive backface shell = the glowing limb ring.
const SHELL_FRAG = /* glsl */`
precision highp float;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec2 vUv;
uniform vec3 uAtmColor;
uniform vec3 uSunDir;
uniform float uIntensity;
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.0);
  float lit = smoothstep(-0.15, 0.35, dot(N, normalize(uSunDir)));
  vec3 col = uAtmColor * fresnel * lit * uIntensity;
  gl_FragColor = vec4(col, fresnel * lit * uIntensity);
}
`;

/** Conical band skirt (spike finding #3): ring strip crossing y=0 at rMid, sloping down-outward. */
function makeBandGeo(rMid, width, segs, arcs, slope = 0.55) {
  const spans = arcs || [{ a0: 0, a1: 1 }];
  const positions = [], along = [], side = [], index = [];
  const w2 = width / 2;
  const rIn = rMid - w2, rOut = rMid + w2;
  const yIn = w2 * slope, yOut = -w2 * slope;
  let v = 0;
  for (const s of spans) {
    const segN = Math.max(4, Math.round(segs * (s.a1 - s.a0)));
    for (let i = 0; i <= segN; i++) {
      const t = s.a0 + (s.a1 - s.a0) * (i / segN);
      const th = t * Math.PI * 2;
      const cx = Math.cos(th), sz = Math.sin(th);
      positions.push(cx * rIn, yIn, sz * rIn, cx * rOut, yOut, sz * rOut);
      along.push(t * 6, t * 6); // integer wrap multiple → the pulse seam is invisible
      side.push(-1, 1);
      if (i < segN) index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      v += 2;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('aAlong', new THREE.BufferAttribute(new Float32Array(along), 1));
  geo.setAttribute('aSide', new THREE.BufferAttribute(new Float32Array(side), 1));
  geo.setIndex(index);
  return geo;
}

/** Deterministic storm-arc layout (lobed, broken — the berm idiom at planetary scale). */
function stormArcLayout(seed) {
  const arcs = [];
  for (let i = 0; i < 12; i++) {
    const j0 = mix32(seed + 9013 + i * 7);
    const width = 0.045 + 0.03 * mix32(seed + 577 + i * 13);
    const base = i / 12 + j0 * 0.02;
    arcs.push({ a0: base, a1: Math.min(base + width, i / 12 + 1 / 12) });
  }
  return arcs;
}

// Decode and residency are independent for albedo and relief. A late or
// failed upload of either must leave its own prior texture in place.
function surfaceBinding(admission, uniform, decode, publish) {
  const binding = { status: 'unavailable', error: null, ready: Promise.resolve(null) };
  let serial = 0;
  const generation = () => admission.generation?.();
  const request = () => {
    const ticket = ++serial;
    const context = generation();
    const prior = uniform.value;
    const active = () => ticket === serial && generation() === context && uniform.value === prior;
    binding.status = 'decoding';
    binding.error = null;
    binding.restore = () => { if (generation() !== context) request(); };
    binding.ready = decode().then(async texture => {
      if (!active()) return { skipped: true, reason: 'owner-inactive' };
      if (!texture) { binding.status = 'unavailable'; return { skipped: true, reason: 'detail-unavailable' }; }
      binding.status = 'admitting';
      const result = await admission.prepare(texture, { isActive: active });
      if (!active()) return { skipped: true, reason: 'owner-inactive' };
      if (!result || result.skipped === true || result.contextLost === true
          || result.partial === true || result.cancelled === true
          || result.ok === false || result.complete === false) {
        throw new Error('Planet surface texture residency was not completed');
      }
      uniform.value = texture;
      publish(prior);
      binding.status = 'ready';
      binding.restore = null;
      return result;
    }).catch(error => {
      if (ticket === serial) {
        binding.status = active() ? 'error' : 'cancelled';
        binding.error = String(error?.message || error);
      }
      return { skipped: true, reason: 'detail-admission-failed', error: String(error?.message || error) };
    });
  };
  binding.stop = () => {
    serial++;
    binding.status = 'cancelled';
    binding.restore = null;
  };
  if (typeof admission?.prepare === 'function') request();
  return binding;
}

/**
 * Build the full planet-site visual for a 'planet' entity (e.data.planetSite from the Q18
 * registration transaction). Returns a group whose origin sits on the gameplay plane at the
 * entity position; the body is offset to site.centerY inside it.
 */
export function buildPlanetSiteVisual(e, { detailAdmission = null } = {}) {
  const site = e && e.data && e.data.planetSite;
  if (!site) return null;
  // Start both requests at site creation, never at title or in unrelated sectors.
  const prepared = typeof detailAdmission?.prepare === 'function' ? requestPlanetSurface(site) : null;
  const R = site.radius;
  const group = new THREE.Group();
  group.name = `planet-site:${site.siteId}`;

  const SUN_DIR = new THREE.Vector3(60, 140, 40).normalize(); // renderer key light (planetFactory)
  const pal = PLANET_COLORS[site.planetType] || PLANET_COLORS.rocky;
  const atm = new THREE.Vector3(...pal.atm);

  // Body: baked albedo + terminator/rim lighting; detail-5 sphere (spike finding #5 silhouette).
  const geo = new THREE.IcosahedronGeometry(1, 5);
  mapHemisphereUVs(geo);
  const surfaceMat = new THREE.ShaderMaterial({
    vertexShader: SURFACE_VERT,
    fragmentShader: SURFACE_FRAG,
    uniforms: {
      uMap: { value: bakePlanetTexture(site.planetType, site.seed | 0, prepared ? 192 : 1024) },
      // Starts as a neutral grey (a x1.0 multiplier) so the program is final from the first draw; the real tile is a
      // texture swap only, never a recompile.
      uDetail: { value: neutralDetailTexture() },
      uDetailScale: { value: 1 },
      uDetailAmt: { value: 0 },
      uAtmColor: { value: atm },
      uSunDir: { value: SUN_DIR },
    },
    fog: false,
  });
  const detailParams = planetDetailParams(site.planetType, R);
  const { uMap, uDetail, uDetailScale, uDetailAmt } = surfaceMat.uniforms;
  const albedo = prepared && surfaceBinding(detailAdmission, uMap,
    () => prepared, preview => preview.dispose());
  const detail = surfaceBinding(detailAdmission, uDetail,
    () => whenPlanetDetailReady(site.planetType || 'rocky'), () => {
      uDetailScale.value = detailParams.scale;
      uDetailAmt.value = detailParams.amount;
    });
  const beforeDetailRender = surfaceMat.onBeforeRender;
  const checkDetailContext = function (renderer, scene, camera, geometry, object, group) {
    beforeDetailRender?.call(this, renderer, scene, camera, geometry, object, group);
    // A lost generation cannot publish its completion. Bound textures use the
    // normal scene rebuild. Retry only slots still waiting for their upload.
    albedo?.restore?.();
    detail.restore?.();
  };
  surfaceMat.onBeforeRender = checkDetailContext;
  let disposed = false;
  detail.cancel = () => {
    if (disposed) return;
    disposed = true;
    if (uMap.value.isCanvasTexture) uMap.value.dispose();
    detail.stop();
    albedo?.stop();
    surfaceMat.removeEventListener('dispose', detail.cancel);
    if (surfaceMat.onBeforeRender === checkDetailContext) surfaceMat.onBeforeRender = beforeDetailRender;
  };
  surfaceMat.addEventListener('dispose', detail.cancel);
  const body = new THREE.Mesh(geo, surfaceMat);
  body.scale.setScalar(R);
  body.position.y = site.centerY;
  body.frustumCulled = false;
  group.add(body);

  // Limb shell (ATMSHELL idiom — additive, backface-only, ~6% larger).
  const shellMat = new THREE.ShaderMaterial({
    vertexShader: SURFACE_VERT,
    fragmentShader: SHELL_FRAG,
    uniforms: { uAtmColor: { value: atm }, uSunDir: { value: SUN_DIR }, uIntensity: { value: 1.0 } },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.BackSide,
    fog: false,
  });
  const shell = new THREE.Mesh(geo, shellMat);
  shell.scale.setScalar(R * 1.06);
  shell.position.y = site.centerY;
  shell.frustumCulled = false;
  group.add(shell);

  // Bands (sim radii from the authored site — the boundary is drawn where the sim says it is).
  const seed = site.seed | 0;
  const arcs = stormArcLayout(seed);
  const stormMid = (site.bands.reentry + site.bands.danger) / 2;
  const workMid = (site.bands.danger + site.bands.skim) / 2;
  const slingMid = site.bands.sling ? (site.bands.skim + site.bands.sling) / 2 : null;
  const influenceRadius = site.bands.influence || null;
  const timeMats = [];
  const bandDefs = [
    { geo: makeBandGeo(R * 1.082, 42, 220, null), mat: createEnergyMaterial({ name: 'planet-reentry-band', colorA: 0xffb35c, colorB: 0xff5c5c, intensity: 1.4, opacity: 0.3, noiseScale: 0.7, flowSpeed: 0.35, core: 0.1, edgeNoise: 0.15, fresnelPower: 1.2 }) },
    { geo: makeBandGeo(stormMid, 30, 220, arcs), mat: createOrbitBandMaterial({ name: 'planet-storm-band', color: 0xffb35c, intensity: 1.15, opacity: 0.3, pulseSpeed: 1.6 }) },
    { geo: makeBandGeo(stormMid, 16, 220, arcs.filter((_, i) => i % 3 === 0)), mat: createOrbitBandMaterial({ name: 'planet-storm-hot', color: 0xff7040, intensity: 1.35, opacity: 0.28, pulseSpeed: 2.2 }) },
    { geo: makeBandGeo(workMid, 44, 260, null), mat: createOrbitBandMaterial({ name: 'planet-working-band', color: 0xb8dff2, intensity: 1.0, opacity: 0.32, pulseSpeed: 3.4 }) },
    { geo: makeBandGeo((site.bands.skim + 30), 16, 220, null), mat: createOrbitBandMaterial({ name: 'planet-outer-band', color: 0x9fd8e8, intensity: 0.7, opacity: 0.18, pulseSpeed: 2.2 }) },
  ];
  if (slingMid) {
    bandDefs.push({ geo: makeBandGeo(slingMid, 36, 260, null, 0.35), mat: createOrbitBandMaterial({ name: 'planet-sling-band', color: 0x69b7ff, intensity: 0.65, opacity: 0.18, pulseSpeed: 1.8 }) });
  }
  if (influenceRadius) {
    bandDefs.push({ geo: makeBandGeo(influenceRadius, 48, 300, null, 0.2), mat: createOrbitBandMaterial({ name: 'planet-influence-edge', color: 0x4fa8ff, intensity: 0.5, opacity: 0.14, pulseSpeed: 1.2 }) });
  }
  for (const def of bandDefs) {
    const mesh = new THREE.Mesh(def.geo, def.mat);
    mesh.renderOrder = 12;
    mesh.frustumCulled = false;
    group.add(mesh);
    if (def.mat.uniforms && def.mat.uniforms.uTime) timeMats.push(def.mat);
  }
  const working = bandDefs[3].mat;
  if (working.uniforms.uTension) working.uniforms.uTension.value = 0.85;
  const storm = bandDefs[1].mat;
  if (storm.uniforms.uTension) storm.uniforms.uTension.value = 0.6;

  group.userData.planetVisual = { siteId: site.siteId, timeMats, bodyMat: surfaceMat, shellMat, detail, albedo };
  group.userData.noWobble = true; // a world does not idle-bob
  return group;
}
