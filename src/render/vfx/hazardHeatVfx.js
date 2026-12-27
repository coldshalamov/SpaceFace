// Heat Core presentation: a warm glow with a visible source and a shimmer of rising hot air that you
// can read from across the room. The hull warmth and frost melt are the surface shader's job
// (illustratedSurface.js reads the heat core position/reach that cryoSet.js feeds it); this module
// is the air itself. Lighting on the room, no drawn ring: both layers fall to nothing at the reach.
// Registered by kind id from hazardArcVfx.js; the mode arrives by 'hazard:totemMode' only.
import * as THREE from 'three';
import { HEAT_CORE } from '../../data/hazardTotems.js';

const GLOW_Y = 16;
const SHIMMER_Y = 26;

let shared = null;
function quad() {
  if (!shared) shared = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  return shared;
}

/** Soft orange light pooled on the plane around the core, brightest at the source. */
export function heatGlowMaterial() {
  return new THREE.ShaderMaterial({
    name: 'SF_Hazard_Heat_Glow',
    vertexShader: `varying vec2 vP; void main() { vP = position.xz * 2.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uClock; uniform float uCharge; uniform float uStrength; varying vec2 vP;
      void main() {
        float r = length(vP);
        if (r >= 1.0) discard;
        float pool = pow(1.0 - r, 1.6) + .9 * smoothstep(.978, .995, r);
        float source = exp(-r * 7.0);
        float lick = 0.88 + 0.12 * sin(uClock * 7.0 + atan(vP.y, vP.x) * 3.0);
        vec3 ember = vec3(1.0, 0.42, 0.10);
        vec3 hot = vec3(1.0, 0.78, 0.40);
        vec3 col = mix(ember, hot, source) * (pool * 0.55 + source * 1.1) * lick;
        float a = clamp((pool * 0.55 + source) * uStrength, 0.0, 1.0);
        gl_FragColor = vec4(col * uStrength, a);
        #include <colorspace_fragment>
      }`,
    uniforms: { uClock: { value: 0 }, uCharge: { value: 0 }, uStrength: { value: 0.4 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, toneMapped: false, fog: false,
  });
}

/** Diagonal bands of hot air that drift up the screen; soft edge, never a closed outline. */
export function heatShimmerMaterial() {
  return new THREE.ShaderMaterial({
    name: 'SF_Hazard_Heat_Shimmer',
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uClock; uniform float uMotion; uniform float uStrength; varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float rr = length(p);
        if (rr >= 1.0) discard;
        float edge = pow(1.0 - smoothstep(0.1, 1.0, rr), 1.6) * pow(max(0.0, 1.0 - rr), 1.1);
        float rise = uClock * 1.3;
        float waves = 0.5 + 0.5 * sin(p.x * 104.0 + sin(p.y * 58.0 - rise) * 0.9 - rise * 0.8);
        float waves2 = 0.5 + 0.5 * sin(p.x * 172.0 - p.y * 74.0 + rise * 1.6);
        float heat = edge * mix(0.5, waves * (0.62 + 0.38 * waves2), uMotion) * uStrength;
        gl_FragColor = vec4(1.0, 0.52, 0.18, heat);
        #include <colorspace_fragment>
      }`,
    uniforms: { uClock: { value: 0 }, uMotion: { value: 1 }, uStrength: { value: 0.07 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, toneMapped: false, fog: false,
  });
}

export function attachHeatFx(root) {
  const group = new THREE.Group();
  group.name = 'hazard-heat-fx';
  const glowMat = heatGlowMaterial();
  const glow = new THREE.Mesh(quad(), glowMat);
  glow.name = 'hazard-heat-glow';
  glow.position.y = GLOW_Y;
  glow.renderOrder = 2;
  // Both shaders discard the corners outside the half-unit disc. The
  // live mesh scales carry the current reach, including while tumbling.
  glow.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.5);
  const shimMat = heatShimmerMaterial();
  const shimmer = new THREE.Mesh(quad(), shimMat);
  shimmer.name = 'hazard-heat-shimmer';
  shimmer.position.y = SHIMMER_Y;
  shimmer.renderOrder = 4;
  shimmer.boundingSphere = glow.boundingSphere;
  group.add(glow, shimmer);
  root.add(group);
  return { group, glow, glowMat, shimmer, shimMat, charge: 0, reach: HEAT_CORE.dormant.reachWu, lastNow: NaN, clock: 0 };
}

export function disposeHeatFx(fx) {
  if (!fx) return;
  fx.glowMat.dispose();
  fx.shimMat.dispose();
  fx.group.removeFromParent();
}

/** The glow and shimmer snap to the sim's reach, so the lit air is exactly the warmed volume. */
export function tickHeatFx(root, fx, mode, now, reduced) {
  const charged = !!mode && mode.mode === 'charged';
  const dt = Number.isFinite(fx.lastNow) ? Math.min(0.1, Math.max(0, now - fx.lastNow)) : 0;
  fx.lastNow = now;
  const ease = 1 - Math.exp(-dt * 5);
  fx.charge += ((charged ? 1 : 0) - fx.charge) * ease;
  const wantReach = Number(mode && mode.reachWu) > 0 ? Number(mode.reachWu) : HEAT_CORE.dormant.reachWu;
  fx.reach = wantReach;
  fx.group.quaternion.copy(root.quaternion).invert();
  fx.glow.scale.set(fx.reach * 2, 1, fx.reach * 2);
  fx.shimmer.scale.set(fx.reach * 2, 1, fx.reach * 2);
  fx.clock = reduced ? 0 : now;
  fx.glowMat.uniforms.uClock.value = fx.clock;
  fx.glowMat.uniforms.uCharge.value = fx.charge;
  fx.glowMat.uniforms.uStrength.value = 0.42 + 0.55 * fx.charge;
  fx.shimMat.uniforms.uClock.value = fx.clock;
  fx.shimMat.uniforms.uMotion.value = reduced ? .72 : 1;
  fx.shimMat.uniforms.uStrength.value = 0.06 + 0.07 * fx.charge;
}

export function createHeatHazardPrewarmGroup() {
  const group = new THREE.Group();
  group.name = 'SF_Precompile_HeatHazard';
  group.add(new THREE.Mesh(quad(), heatGlowMaterial()), new THREE.Mesh(quad(), heatShimmerMaterial()));
  for (const mesh of group.children) {
    mesh.frustumCulled = false;
    mesh.userData.precompileBorrowedResources = true;
  }
  return group;
}
