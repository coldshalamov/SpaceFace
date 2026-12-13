// These are the common flight draw families. The driver key still contains the
// pass, lighting, deformation and UV layout. Paint, cut-ins and textures are
// bindings. A material never borrows another material's uniforms.
export const FLIGHT_PROGRAM_BUDGET = 48;

const SURFACES = new Set(['basic', 'lambert', 'phong', 'physical']);

// Installed on the flight renderer only. Called by WebGLPrograms before key
// selection, including for exact-target queries and subsequent live draws.
export function selectFlightProgram(p) {
  if (!p.shaderID) {
    // A ShaderMaterial owns its shader. Drop only defines that the shader
    // cannot read. Never erase a deformation or custom attribute layout.
    const code = p.vertexShader + '\n' + p.fragmentShader;
    if (!code.includes('#include')) {
      if (!code.includes('HAS_NORMAL')) p.vertexNormals = false;
      if (!code.includes('DOUBLE_SIDED')) p.doubleSided = false;
      if (!code.includes('FLIP_SIDED')) p.flipSided = false;
      if (!code.includes('OPAQUE')) p.opaque = false;
      if (!code.includes('USE_SHADOWMAP')) p.shadowMapEnabled = false;
      if (!code.includes('USE_FOG')) p.useFog = false;
    }
    return;
  }
  if (!SURFACES.has(p.shaderID)) return;

  // Three uses DoubleSide for two distinct *raster* operations on transparent
  // meshes. Preserve culling, front-face winding and the back-face normal flip.
  // Front-facing fragments receive the same normal from the two-sided shader.
  if (p.shaderID === 'basic' && !p.envMap) {
    p.doubleSided = p.flipSided = p.vertexNormals = p.flatShading = false;
    p.shadowMapEnabled = false;
  } else if (p.shaderID === 'physical' && !p.flipSided) {
    p.doubleSided = true;
  }

  // Flags for the original draw, evaluated before normalizing the recipe.
  // Texture flags are uniforms too. Inactive sampler branches do no reads.
  p.flightOutput = [Number(p.opaque), Number(!!p.dithering),
    Number(p.useFog && p.fog), Number(p.premultipliedAlpha)];
  p.flightMaps = [Number(p.map), Number(p.emissiveMap),
    Number(p.roughnessMap), Number(p.metalnessMap)];
  p.opaque = false;
  p.dithering = true;
  p.useFog = !!p.fog;
  p.premultipliedAlpha = true;
  // A breakup shader explicitly uses the absence of USE_MAP to choose its
  // coordinates. Keep that structural distinction, and secondary UV sets.
  if (!p.map && !p.customProgramCacheKey?.includes('spaceface-surface-breakup')) {
    p.map = true;
    p.mapUv = 'uv';
  }
  if (p.shaderID === 'physical') {
    for (const slot of ['roughnessMap', 'metalnessMap', 'emissiveMap']) {
      if (!p[slot]) {
        p[slot] = true;
        p[slot + 'Uv'] = 'uv';
      }
    }
  }
}

// Authored hooks run once at material binding time. Identical resolved GLSL
// shares the same source entry even when a hook used a different local name.
// Uniform objects (including getters for live heat/damage) stay on the material.
export function bindFlightProgram(p, existing) {
  if (!p.flightOutput) return;
  // Changing a decal or a material's blend policy can now hit its old key.
  // Keep the uniform objects (and Three's upload list) valid on that hit.
  if (existing) {
    existing.sfFlightMaps.value = p.flightMaps;
    existing.sfFlightOutput.value = p.flightOutput;
    return;
  }
  p.uniforms.sfFlightOutput = { value: p.flightOutput };
  p.uniforms.sfFlightMaps = { value: p.flightMaps };
  p.fragmentShader = 'uniform vec4 sfFlightOutput;\nuniform vec4 sfFlightMaps;\n' + p.fragmentShader
    .replace('#include <opaque_fragment>',
      'if (sfFlightOutput.x > 0.5) diffuseColor.a = 1.0;\n#include <opaque_fragment>')
    .replace('#include <dithering_fragment>', gated('dithering_fragment', 'sfFlightOutput.y'))
    .replace('#include <fog_fragment>', gated('fog_fragment', 'sfFlightOutput.z'))
    .replace('#include <premultiplied_alpha_fragment>', gated('premultiplied_alpha_fragment', 'sfFlightOutput.w'))
    .replace('#include <map_fragment>', gated('map_fragment', 'sfFlightMaps.x'))
    .replace('#include <emissivemap_fragment>', gated('emissivemap_fragment', 'sfFlightMaps.y'))
    .replace('#include <roughnessmap_fragment>',
      'float roughnessFactor = roughness;\n#ifdef USE_ROUGHNESSMAP\n' +
      'if (sfFlightMaps.z > 0.5) roughnessFactor *= texture2D(roughnessMap, vRoughnessMapUv).g;\n#endif\n')
    .replace('#include <metalnessmap_fragment>',
      'float metalnessFactor = metalness;\n#ifdef USE_METALNESSMAP\n' +
      'if (sfFlightMaps.w > 0.5) metalnessFactor *= texture2D(metalnessMap, vMetalnessMapUv).b;\n#endif\n');
}

function gated(chunk, flag) {
  return 'if (' + flag + ' > 0.5) {\n#include <' + chunk + '>\n}\n';
}

// Match the geometry axes read by WebGLPrograms.getParameters. A geometry
// UUID or an instance count does not select a different program.
function layoutOf(draw) {
  const g = draw.geometry;
  const a = g.attributes;
  const m = g.morphAttributes;
  const morph = m.position || m.normal || m.color;
  const bits = (draw.isInstancedMesh ? 1 : 0) | (draw.instanceColor ? 2 : 0)
    | (draw.morphTexture ? 4 : 0) | (draw.isBatchedMesh ? 8 : 0)
    | (draw._colorsTexture ? 16 : 0) | (draw.isSkinnedMesh ? 32 : 0)
    | (draw.isPoints && a.uv ? 64 : 0) | (a.normal ? 128 : 0)
    | (a.tangent ? 256 : 0) | (a.color?.itemSize === 4 ? 512 : 0)
    | (m.position ? 1024 : 0) | (m.normal ? 2048 : 0) | (m.color ? 4096 : 0);
  return bits + (morph?.length || 0) * 8192;
}

// One non-owning view, one light setup. No cloning, reparenting, visibility
// changes or retained references to the scene after issue. Three binds every
// distinct material/layout, and returns a Set of the actual selected programs.
export function flightBindings(roots, leavesOnly = false) {
  const seen = new Map();
  const draws = [];
  const nodes = new Set();
  const stack = [...roots];
  while (stack.length) {
    const draw = stack.pop();
    if (!draw || nodes.has(draw)) continue;
    nodes.add(draw);
    if (!leavesOnly && draw.children) for (const child of draw.children) stack.push(child);
    if (!draw.material || !draw.geometry || !(draw.isMesh || draw.isLine || draw.isPoints || draw.isSprite)) continue;
    const layout = layoutOf(draw);
    let fresh = false;
    for (const material of Array.isArray(draw.material) ? draw.material : [draw.material]) {
      if (!material) continue;
      let layouts = seen.get(material);
      if (!layouts) seen.set(material, layouts = new Set());
      if (layouts.has(layout)) continue;
      layouts.add(layout);
      fresh = true;
    }
    if (fresh) draws.push(draw);
  }
  return {
    draws, materials: seen.size,
    traverse(visit) { for (const draw of draws) visit(draw); },
    // Only the real lighting scene contributes lights.
    traverseVisible() {},
  };
}

export const flightProgramFactory = Object.freeze({
  select: selectFlightProgram,
  bind: bindFlightProgram,
});
