import * as THREE from 'three';

export const PLOW_RIM_COLOR = '#ffb35c';
export const PLOW_RIM_STRENGTH = 0.3;
export const PLOW_RIM_PROGRAM = 'spaceface-plow-rim-v1';
const rimColor = new THREE.Color(PLOW_RIM_COLOR);

/** Extends the existing rock material; captured bodies retain their original geometry/draw. */
export function installPlowRimMaterial(material) {
  if (!material || (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial)) return false;
  if (material.userData?.powerPlowRimInstalled) return true;
  const priorCompile = material.onBeforeCompile;
  const priorKey = material.customProgramCacheKey?.() || '';
  const priorRender = material.onBeforeRender;
  const uniforms = { sfPlowRim: { value: 0 }, sfPlowRimColor: { value: rimColor } };
  material.onBeforeCompile = function(shader, renderer) {
    priorCompile?.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float sfPlowRim;\nvarying float vPlowRim;')
      .replace('#include <color_vertex>', `#include <color_vertex>
        vPlowRim = sfPlowRim;
        #ifdef USE_INSTANCING_COLOR
          vPlowRim = max(0.0, instanceColor.r - 1.0);
          vColor.rgb /= max(instanceColor, vec3(0.0001));
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 sfPlowRimColor;\nvarying float vPlowRim;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float sfPlowGrazing = clamp(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);
        totalEmissiveRadiance += sfPlowRimColor * vPlowRim * pow(sfPlowGrazing, 2.4);`);
  };
  material.onBeforeRender = function(renderer, scene, camera, geometry, object, group) {
    priorRender?.call(this, renderer, scene, camera, geometry, object, group);
    uniforms.sfPlowRim.value = Number(object?.userData?.powerPlowRim) || 0;
  };
  material.customProgramCacheKey = () => `${priorKey}|${PLOW_RIM_PROGRAM}`;
  material.userData = { ...material.userData, powerPlowRimInstalled: true };
  material.needsUpdate = true;
  return true;
}

/** Presentation metadata only; the asteroid pool carries it in its existing instance-color lane. */
export function markPlowRim(root, strength = PLOW_RIM_STRENGTH) {
  if (!root || root.userData.powerPlowRim === strength) return;
  root.userData.powerPlowRim = strength;
  root.traverse(node => {
    if (!node.isMesh) return;
    node.userData.powerPlowRim = strength;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) installPlowRimMaterial(material);
  });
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
