// One mesh and one shared material per light swarm skin, for InstancedMesh.
// Geometry is in units of the body's radius, +X nose, +Y up, origin where the full ship's origin is:
// scale an instance by the body's radius and yaw it by -heading, exactly as the full hull is placed.
// `instanceColor` tints the paint only; the glow keeps its own colour.
// Built from the game's hulls by build/D2/tools/build.mjs and carried in lightHullsData.js.
import * as THREE from 'three';

export function createLightHullMaterial() {
  // Metalness and roughness come per vertex (bare mechanics are metal, paint is not), so both start at 1.
  // Both sides: cutting a hull down to a few hundred triangles leaves open seams, and the far wall has to show through them.
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 1, roughness: 1, side: THREE.DoubleSide });
  material.name = 'LightHull';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <color_pars_vertex>', '#include <color_pars_vertex>\nattribute vec3 aGlow;\nattribute vec2 aSurface;\nvarying vec3 vGlow;\nvarying vec2 vSurface;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvGlow = aGlow;\nvSurface = aSurface;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_pars_fragment>', '#include <color_pars_fragment>\nvarying vec3 vGlow;\nvarying vec2 vSurface;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * vSurface.y;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * vSurface.x;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vGlow;');
  };
  material.customProgramCacheKey = () => 'sf-light-hull-1';
  return material;
}

/** `buffer` is the hull file (ensureLightHullBytes). Returns { names, get(skin) -> { geometry, material }, dispose() }. */
export function createLightHulls(buffer, material = createLightHullMaterial()) {
  const length = new DataView(buffer).getUint32(0, true);
  const table = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length)));
  const skins = new Map();
  for (const { name, verts, tris, offset } of table) {
    const start = 4 + length + offset;
    const pos = new Int16Array(buffer, start, verts * 3);
    const index = new Uint16Array(buffer.slice(start + verts * 6, start + verts * 6 + tris * 6));
    const paint = new Uint8Array(buffer, start + verts * 6 + tris * 6, verts * 8);
    const position = new Float32Array(verts * 3), color = new Float32Array(verts * 3), glow = new Float32Array(verts * 3), surface = new Float32Array(verts * 2);
    for (let i = 0; i < verts; i++) {
      for (let k = 0; k < 3; k++) {
        position[i * 3 + k] = pos[i * 3 + k] / 16384;
        color[i * 3 + k] = (paint[i * 8 + k] / 255) ** 2;
        glow[i * 3 + k] = 8 * (paint[i * 8 + 3 + k] / 255) ** 2;
      }
      surface[i * 2] = paint[i * 8 + 6] / 255;
      surface[i * 2 + 1] = paint[i * 8 + 7] / 255;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.name = 'LightHull_' + name;
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geometry.setAttribute('aGlow', new THREE.BufferAttribute(glow, 3));
    geometry.setAttribute('aSurface', new THREE.BufferAttribute(surface, 2));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    // Flat shading ignores these, but the shadow shader normalises the normal: a missing one gives NaN.
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    skins.set(name, { geometry, material });
  }
  return {
    names: [...skins.keys()],
    get: (name) => skins.get(name),
    dispose() { for (const { geometry } of skins.values()) geometry.dispose(); material.dispose(); },
  };
}

// The bytes are decoded once per page and kept: a rebuilt renderer makes its new GPU objects from them at once.
let bytes = null;

/** The hull file as an ArrayBuffer, or null until ensureLightHullBytes has resolved. */
export function lightHullBytes() { return bytes; }

export async function ensureLightHullBytes() {
  if (bytes) return bytes;
  const { default: text } = await import('./lightHullsData.js');
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < out.length; i++) out[i] = binary.charCodeAt(i);
  bytes ??= out.buffer;
  return bytes;
}
