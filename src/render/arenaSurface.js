// SpaceFace — the shared arena surface finish (FOUNDRY-HALL-1 step 5).
//
// Arena architecture is drawn as instanced unit boxes (walls, machines, paint) with one flat colour
// per instance, which reads as greybox at the chase camera. This finish gives every such surface
// the forge panel kit and worn steel without UVs: a triplanar projection in the instance's own
// frame (the arena set's root-local space, so the floating origin never makes it swim), panel
// seams multiplied into the instance colour and a grime term that breaks up large faces. It also
// pulls the brightest faces down a little so lit caps do not blow out under the key light.
//
// Presentation only: one patch per material (a fixed program key, warmed before the veil through
// precompile.js), two shared textures, no per-frame work.

import * as THREE from 'three';

export const ARENA_PANEL_TEXTURE = 'assets/textures/arena/arena_panel_albedo.png';
export const ARENA_GRIME_TEXTURE = 'assets/background/foundry-worn-steel-v2.png';
/** World units per panel-texture repeat on a face. */
export const ARENA_PANEL_TILE_WU = 96;

const PROGRAM_KEY = 'sf-arena-triplanar-v1';
let shared = null;

function placeholder() {
  const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

/** The two shared detail textures (loaded once; a 1x1 white stand-in until they arrive). */
export function arenaSurfaceTextures() {
  if (shared) return shared;
  const canLoad = typeof document !== 'undefined' && typeof Image !== 'undefined';
  const make = (path) => {
    const texture = canLoad ? new THREE.TextureLoader().load(path) : placeholder();
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    if (texture.userData) texture.userData.spacefaceSharedAsset = true;
    return texture;
  };
  shared = { panel: make(ARENA_PANEL_TEXTURE), grime: make(ARENA_GRIME_TEXTURE) };
  return shared;
}

/**
 * Patch a lit material (Standard, Phong or Lambert) used by instanced arena boxes with the
 * triplanar panel finish. Idempotent; returns the material.
 */
export function applyArenaSurface(material, {
  tileWu = ARENA_PANEL_TILE_WU, seams = 0.85, grime = 0.4, floorY = -1e6, baseGrimeWu = 34,
} = {}) {
  if (!material || material.userData?.sfArenaSurface === true) return material;
  const textures = arenaSurfaceTextures();
  const uniforms = {
    sfTriPanel: { value: textures.panel },
    sfTriGrime: { value: textures.grime },
    sfTriScale: { value: 1 / tileWu },
    sfTriSeams: { value: seams },
    sfTriGrimeK: { value: grime },
    // Grime darkens the base of every wall and machine down to the floor (off without a floor).
    sfTriFloorY: { value: floorY },
    sfTriBaseWu: { value: baseGrimeWu },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
varying vec3 vSfTriPos;
varying vec3 vSfTriNormal;`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
{
  // The instance's own frame (the arena set's root space): stable under the floating origin.
  vec4 sfLocal = vec4( transformed, 1.0 );
  vec3 sfN = objectNormal;
  #ifdef USE_INSTANCING
    sfLocal = instanceMatrix * sfLocal;
    sfN = mat3( instanceMatrix ) * sfN;
  #endif
  vSfTriPos = sfLocal.xyz;
  vSfTriNormal = normalize( sfN );
}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vSfTriPos;
varying vec3 vSfTriNormal;
uniform sampler2D sfTriPanel;
uniform sampler2D sfTriGrime;
uniform float sfTriScale;
uniform float sfTriSeams;
uniform float sfTriGrimeK;
uniform float sfTriFloorY;
uniform float sfTriBaseWu;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec3 sfW = pow( abs( vSfTriNormal ), vec3( 4.0 ) );
  sfW /= max( sfW.x + sfW.y + sfW.z, 1e-5 );
  vec3 sfP = vSfTriPos * sfTriScale;
  vec3 sfPanel = texture2D( sfTriPanel, sfP.zy ).rgb * sfW.x
    + texture2D( sfTriPanel, sfP.xz ).rgb * sfW.y
    + texture2D( sfTriPanel, sfP.xy ).rgb * sfW.z;
  vec3 sfG3 = texture2D( sfTriGrime, sfP.zy * 0.43 ).rgb * sfW.x
    + texture2D( sfTriGrime, sfP.xz * 0.43 ).rgb * sfW.y
    + texture2D( sfTriGrime, sfP.xy * 0.43 ).rgb * sfW.z;
  float sfGrime = dot( sfG3, vec3( 0.3333 ) );
  // Panel seams multiply in; grime swings a face between worn and clean; the brightest base
  // colours are eased down so lit caps and pale trim keep their texture under the key light.
  vec3 sfSeam = mix( vec3( 1.0 ), sfPanel, sfTriSeams );
  float sfWear = mix( 1.0, 0.62 + 0.9 * sfGrime, sfTriGrimeK );
  float sfPeak = max( max( diffuseColor.r, diffuseColor.g ), diffuseColor.b );
  float sfBase = mix( 0.5, 1.0, smoothstep( sfTriFloorY, sfTriFloorY + sfTriBaseWu, vSfTriPos.y ) );
  diffuseColor.rgb *= sfSeam * sfWear * sfBase * ( 1.0 - 0.28 * smoothstep( 0.45, 0.9, sfPeak ) );
}`);
  };
  material.customProgramCacheKey = () => PROGRAM_KEY;
  material.userData = { ...(material.userData || {}), sfArenaSurface: true };
  material.needsUpdate = true;
  return material;
}
