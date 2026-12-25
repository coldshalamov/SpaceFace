import * as THREE from 'three';
import { registerGeometryPreservingShaderHook } from '../shaderPoseProvenance.js';

/** Shared by the authored hull and the rock batch. Keep warm metal readable under bloom. */
export const INSTANCE_FLASH_COLOR = Object.freeze([1.0, 0.82, 0.55]);
export const INSTANCE_FLASH_INTENSITY = 0.7;

export const PLOW_RIM_COLOR = '#ffb35c';
export const PLOW_RIM_STRENGTH = 0.3;
export const PLOW_RIM_GAIN = 8.0;
export const PLOW_RIM_POWER = 1.55;
export const PLOW_RIM_PROGRAM = 'spaceface-plow-rim-v3';
const rimColor = new THREE.Color(PLOW_RIM_COLOR);
export const PLOW_RIM_COLOR_UNIFORM = { value: rimColor };
// The live pool attaches its membership here. A ship rim must never invalidate
// a rock field. Symbols also keep the submission queue out of cloned userData.
export const ROCK_APPEARANCE = Symbol('rock appearance');
function queueChange(root) {
  const member = root[ROCK_APPEARANCE];
  if (member) member.appearanceQueue.add(member);
}
export function setRockHitFlash(root, level) {
  if ((root.userData.rockHitFlash || 0) === level) return;
  root.userData.rockHitFlash = level;
  queueChange(root);
}
export function setRockFrost(root, generation, level) {
  const member = root?.[ROCK_APPEARANCE];
  if (!member || member.generation !== generation || member.detail
      || !member.bucket.material?.userData?.powerPlowRimInstalled) return false;
  if ((member.frost || 0) !== level) {
    member.frost = level;
    queueChange(root);
  }
  return true;
}
const retainedDrawHandbacks = new WeakMap();

export function bindPlowRimDrawHandback(mesh, handback) {
  retainedDrawHandbacks.set(mesh, handback);
}

export function unbindPlowRimDrawHandback(mesh, handback) {
  if (retainedDrawHandbacks.get(mesh) === handback) retainedDrawHandbacks.delete(mesh);
}

export function isPlowRimMarked(mesh) {
  return Number(mesh?.userData?.powerPlowRim) > 0;
}

/** Extends the existing rock material; captured bodies retain their original geometry/draw. */
export function installPlowRimMaterial(material) {
  if (!material || (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial)) return false;
  if (material.userData?.powerPlowRimInstalled
    && (material.onBeforeCompile?.spacefaceIllustratedSurfaceHook || material.onBeforeCompile?.spacefacePlowRimHook)) {
    return true;
  }
  const priorCompile = material.onBeforeCompile;
  const priorKey = material.customProgramCacheKey?.() || '';
  const priorRender = material.onBeforeRender;
  const uniforms = { sfPlowRim: { value: 0 }, sfPlowRimColor: PLOW_RIM_COLOR_UNIFORM };
  function plowRimShader(shader, renderer) {
    priorCompile?.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float sfPlowRim;\nvarying float vPlowRim;\nvarying float vRockFlash;\nvarying float vRockFrost;')
      .replace('#include <color_vertex>', `#include <color_vertex>
        vPlowRim = sfPlowRim;
        vRockFlash = 0.0;
        vRockFrost = 0.0;
        #ifdef USE_INSTANCING_COLOR
          if (instanceColor.r > 1.001) {
            vPlowRim = instanceColor.r - 1.0;
            vColor.r /= instanceColor.r;
          }
          if (instanceColor.g < 0.0) {
            vRockFlash = -instanceColor.g - 1.0;
            vColor.g /= instanceColor.g;
          }
          if (instanceColor.b < 0.0) {
            vRockFrost = -instanceColor.b - 1.0;
            vColor.b /= instanceColor.b;
          }
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 sfPlowRimColor;\nvarying float vPlowRim;\nvarying float vRockFlash;\nvarying float vRockFrost;')
      .replace('#include <emissivemap_fragment>', `
        totalEmissiveRadiance += vec3(${INSTANCE_FLASH_COLOR.map(n => n.toFixed(2)).join(', ')}) * (${INSTANCE_FLASH_INTENSITY} * vRockFlash);
        #include <emissivemap_fragment>
        if (vRockFrost > 0.0) {
          // The original ore stays visible under the ice. Grazing edges and
          // upward facets catch light on the actual rock as it tumbles.
          vec3 face = normalize(normal);
          vec3 eye = normalize(vViewPosition);
          float edge = 1.0 - abs(dot(face, eye));
          float glint = max(0.0, dot(face, vec3(-0.36, 0.48, 0.8)));
          glint *= glint; glint *= glint; glint *= glint;
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.52, 0.85, 1.0), vRockFrost);
          totalEmissiveRadiance += vec3(0.38, 0.78, 1.0) * vRockFrost
            * (0.18 + 0.42 * edge * edge + 0.34 * glint * glint);
        }
        if (vPlowRim > 0.001) {
          float sfPlowGrazing = clamp(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);
          totalEmissiveRadiance += sfPlowRimColor * (vPlowRim * ${PLOW_RIM_GAIN.toFixed(1)}) * pow(sfPlowGrazing, ${PLOW_RIM_POWER.toFixed(2)});
        }`);
  }
  Object.assign(plowRimShader, priorCompile);
  registerGeometryPreservingShaderHook(plowRimShader, priorCompile);
  plowRimShader.spacefacePlowRimHook = PLOW_RIM_PROGRAM;
  material.onBeforeCompile = plowRimShader;
  material.onBeforeRender = function(renderer, scene, camera, geometry, object, group) {
    priorRender?.call(this, renderer, scene, camera, geometry, object, group);
    uniforms.sfPlowRim.value = Number(object?.userData?.powerPlowRim) || 0;
  };
  material.onBeforeRender.sfObjectUniforms = [...(priorRender?.sfObjectUniforms || []), 'sfPlowRim'];
  material.customProgramCacheKey = () => `${priorKey}|${PLOW_RIM_PROGRAM}`;
  material.userData = { ...material.userData, powerPlowRimInstalled: true };
  material.needsUpdate = true;
  return true;
}

export function flushPlowRimDrawHandbacks(handbacks) {
  try {
    for (const [handback, sources] of handbacks) handback(sources);
  } finally {
    handbacks.clear();
  }
}

/** The rock pool reads the mark through instance color. Opaque hulls leave their retained draw. */
export function markPlowRim(root, strength = PLOW_RIM_STRENGTH, pendingHandbacks = null) {
  if (!root || root.userData.powerPlowRim === strength) return;
  root.userData.powerPlowRim = strength;
  queueChange(root);
  let handbacks = pendingHandbacks;
  try {
    root.traverse(node => {
      const handback = strength > 0 && retainedDrawHandbacks.get(node);
      if (!node.isMesh && !handback) return;
      // Body materials read this per draw. Wreck lamps can share a material with the scenery.
      node.userData.powerPlowRim = strength;
      if (!handback) return;
      handbacks ??= new Map();
      let sources = handbacks.get(handback);
      if (!sources) handbacks.set(handback, sources = new Set());
      sources.add(node);
    });
  } finally {
    if (pendingHandbacks === null && handbacks) flushPlowRimDrawHandbacks(handbacks);
  }
}

export function clearPlowRims(fx) {
  if (!fx._plowRimRoots) return;
  for (const root of fx._plowRimRoots.values()) markPlowRim(root, 0);
  fx._plowRimRoots.clear();
}

export function createPlowRimPrecompileMesh() {
  const material = new THREE.MeshStandardMaterial({ color: 0x655d54 });
  installPlowRimMaterial(material);
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1), material, 1);
  mesh.name = 'SF_Precompile_PlowRim';
  mesh.setMatrixAt(0, new THREE.Matrix4());
  mesh.setColorAt(0, new THREE.Color(1.3, 1, 1));
  return mesh;
}
