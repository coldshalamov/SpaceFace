import {
  DataTexture, NeutralToneMapping, ShaderChunk, SRGBColorSpace, Texture,
} from 'three';

import { collection, effects, surfaces, fingerprint as generatedFingerprint } from './flightPrograms.generated.js';
import {
  lightFloats, specializeFlightLights, usesFlightLights, withFlightLights, writeLightBlock,
} from './localLightShader.js';
import { isMobileRenderContext } from './renderCapabilityProfile.js';

// Bump when the program-table ABI (recipe shape, family binding or generated
// file layout) changes. The bake fingerprint folds this into its input hash.
export const FLIGHT_PROGRAM_TABLE_ABI = 'spaceface.flightProgramTable.v3';
export const FLIGHT_PROGRAM_FINGERPRINT = generatedFingerprint;

// Capability inputs that participate in Three's program keys and source.
// WebGL2 requires highp in both stages; the shipped phone limits are the
// smaller texture/sample ceilings, absent extensions (multi-draw, parallel
// link), and the phone light census (no desktop HeroRig spotlight).
export const FLIGHT_CAPABILITY_PROFILES = Object.freeze({
  desktop: Object.freeze({
    id: 'desktop', precision: 'highp', maxAttributes: 16, maxTextures: 16, maxVertexTextures: 16,
    maxTextureSize: 16384, maxCubemapSize: 16384, maxSamples: 4,
    parallelShaderCompile: true, multiDraw: true, shadowMapEnabled: true,
    numDirLights: 2, numPointLights: 2, numSpotLights: 2, numSpotLightShadows: 1, numHemiLights: 1,
  }),
  phone: Object.freeze({
    id: 'phone', precision: 'highp', maxAttributes: 16, maxTextures: 16, maxVertexTextures: 16,
    maxTextureSize: 4096, maxCubemapSize: 4096, maxSamples: 2,
    parallelShaderCompile: false, multiDraw: false, shadowMapEnabled: true,
    numDirLights: 2, numPointLights: 2, numSpotLights: 1, numSpotLightShadows: 1, numHemiLights: 1,
  }),
});

export function resolveFlightCapabilityProfile(profile = null) {
  if (profile == null) {
    return isMobileRenderContext() ? FLIGHT_CAPABILITY_PROFILES.phone : FLIGHT_CAPABILITY_PROFILES.desktop;
  }
  if (typeof profile === 'string') return FLIGHT_CAPABILITY_PROFILES[profile] || FLIGHT_CAPABILITY_PROFILES.desktop;
  if (profile && typeof profile === 'object') {
    if (profile.capabilities && typeof profile.getContext === 'function') {
      const caps = profile.capabilities;
      const ext = profile.extensions;
      const base = isMobileRenderContext() ? FLIGHT_CAPABILITY_PROFILES.phone : FLIGHT_CAPABILITY_PROFILES.desktop;
      return Object.freeze({
        ...base,
        precision: caps.precision || base.precision,
        maxAttributes: Number(caps.maxAttributes) || base.maxAttributes,
        maxTextures: Number(caps.maxTextures) || base.maxTextures,
        maxVertexTextures: Number(caps.maxVertexTextures) || base.maxVertexTextures,
        maxTextureSize: Number(caps.maxTextureSize) || base.maxTextureSize,
        maxCubemapSize: Number(caps.maxCubemapSize) || base.maxCubemapSize,
        maxSamples: Number.isFinite(caps.maxSamples) ? caps.maxSamples : base.maxSamples,
        parallelShaderCompile: typeof ext?.has === 'function' ? ext.has('KHR_parallel_shader_compile') : base.parallelShaderCompile,
        multiDraw: typeof ext?.has === 'function' ? ext.has('WEBGL_multi_draw') : base.multiDraw,
        shadowMapEnabled: profile.shadowMap ? profile.shadowMap.enabled !== false : base.shadowMapEnabled,
        live: true,
      });
    }
    const base = FLIGHT_CAPABILITY_PROFILES[profile.id] || FLIGHT_CAPABILITY_PROFILES.desktop;
    return Object.freeze({ ...base, ...profile });
  }
  return FLIGHT_CAPABILITY_PROFILES.desktop;
}

function expandPluginChunks(code) {
  return String(code || '').replace(/^[ \t]*#include +<((?:tile|soft)_\w+)>/gm,
    (_, chunk) => ShaderChunk[chunk] ?? '');
}

function normalizedDefines(p) {
  const entries = Object.entries(p.defines || {});
  if (p.shaderID === 'physical') {
    return entries.filter(([k]) => k !== 'STANDARD' && k !== 'PHYSICAL').sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  }
  return entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

function inlineSourceKey(p) {
  return JSON.stringify([
    expandPluginChunks(p.vertexShader),
    expandPluginChunks(p.fragmentShader),
    normalizedDefines(p),
  ]);
}

function buildFamilyMaps(effectFamilies, surfaceFamilies, collection = []) {
  const surfaceBySource = new Map();
  for (const surface of surfaceFamilies) {
    for (const [mode, key] of surface.keys.entries()) surfaceBySource.set(key, { surface, mode });
  }
  const effectBySource = new Map();
  for (const effect of effectFamilies) {
    for (const [mode, key] of effect.keys.entries()) effectBySource.set(key, { effect, mode });
  }
  // A sampler left on the default unit 0 can alias a depth or volume texture
  // even when its branch is inactive. Three allocates a distinct unit for each
  // bound uniform. Null placeholders select Three's target-specific empty
  // volume or comparison depth texture. GLSL ES qualifies both as highp.
  const samplers = new Map([...effectFamilies, ...surfaceFamilies].map(family => [
    family, [...(family.vertexShader + '\n' + family.fragmentShader)
      .matchAll(/\buniform\s+(?:(?:lowp|mediump|highp)\s+)?(sampler(?:2DShadow|2D|3D|Cube))\s+(\w+)\s*;/g)]
      // The renderer binds these per object, before the material upload.
      // A neutral material entry here would overwrite every batch's finish.
      .filter(([, , id]) => !/^batching(?:Id|Color|Finish)?Texture$/.test(id))
      .map(([, type, id]) => [id, type]),
  ]));
  const inlineBySource = new Map();
  for (const entry of collection) {
    if (!entry || entry.effect || entry.surface) continue;
    if (typeof entry.vertexShader !== 'string' || typeof entry.fragmentShader !== 'string') continue;
    const key = inlineSourceKey(entry);
    let bucket = inlineBySource.get(key);
    if (!bucket) inlineBySource.set(key, bucket = []);
    bucket.push(entry);
  }
  // Surface families with a declared cut program. A table without programs (the bake's) declares nothing.
  const cutSurfaces = collection.length
    ? new Set(collection.filter(entry => entry?.surface && entry.alphaTest).map(entry => entry.surface)) : null;
  return { surfaceBySource, effectBySource, inlineBySource, samplers, cutSurfaces };
}

const defaultFamilyMaps = buildFamilyMaps(effects, surfaces, collection);
function fillSamplers(uniforms, family, maps = defaultFamilyMaps) {
  for (const [id, type] of maps.samplers.get(family)) {
    uniforms[id] ??= { value: type === 'sampler2D' ? white : null };
  }
}

// Three retains at most 64 idle programs (renderer idleProgramLimit); the declared table fits in it.
export const FLIGHT_PROGRAM_BUDGET = 64;

// WebGLPrograms maps both MeshStandardMaterial and MeshPhysicalMaterial to physical.
const SURFACES = new Set(['basic', 'lambert', 'phong', 'physical', 'sprite']);
const white = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
const flatNormal = new DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
white.needsUpdate = flatNormal.needsUpdate = true;

// A material whose shared program failed to link draws with Three's ordinary
// program from then on. The mark is a define, so it lives in Three's own
// program key: the material's next getProgram builds its own per-material
// program, and no fold, family or effect substitution touches it again.
export const STOCK_PROGRAM_DEFINE = 'SF_STOCK_PROGRAM';

export function useStockProgram(material) {
  if (!material || material.defines?.[STOCK_PROGRAM_DEFINE] !== undefined) return false;
  // A fresh object: ShaderMaterials may share one defines object by reference.
  material.defines = { ...material.defines, [STOCK_PROGRAM_DEFINE]: '' };
  material.needsUpdate = true;
  return true;
}

// Keep the material/layout key Three uses to refresh uniforms. Only the driver
// recipe is shared. In particular, changing targets must still rebind the output
// conversion and changing geometry must still select the correct tangent basis.
export function selectFlightProgram(p) {
  // The combined physical family reads instanceMatrix in the yard branch
  // and vColor in the bomb branch, even on a mode that never takes either.
  // Three's native morph, skin and extra-UV layouts need their own source.
  // Select it before folding maps or alpha, as for a link retry.
  if (p.defines?.[STOCK_PROGRAM_DEFINE] !== undefined
      || (p.shaderID === 'physical' && stockVertexLayout(p))) {
    p.flightStock = true;
    return;
  }
  if (!p.shaderID) {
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
  const basic = p.shaderID === 'basic' && !p.envMap;
  const pbr = p.shaderID === 'physical';
  p.flightOutput = [Number(p.opaque), Number(!!p.dithering),
    Number(p.useFog && p.fog), Number(p.premultipliedAlpha)];
  p.flightMaps = [Number(p.map), Number(p.emissiveMap),
    Number(p.roughnessMap), Number(p.metalnessMap)];
  p.flightDetail = [+!!p.aoMap, +!!p.normalMap, +!!p.flatShading, +!!p.flipSided];
  p.flightPass = [+(p.outputColorSpace === SRGBColorSpace), +!!p.toneMapping,
    +!!p.vertexTangents, +!!p.alphaTest];
  p.opaque = false;
  p.dithering = true;
  p.useFog = !!p.fog;
  p.premultipliedAlpha = true;
  if (basic) {
    p.doubleSided = p.flipSided = p.vertexNormals = p.flatShading = false;
    p.shadowMapEnabled = false;
  }
  if (!p.map) {
    p.map = true;
    p.mapUv = 'uv';
  }
  if (pbr) {
    for (const slot of ['roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap']) {
      if (!p[slot]) {
        p[slot] = true;
        p[slot + 'Uv'] = 'uv';
      }
    }
    if (!p.bumpMap && !p.normalMapObjectSpace && !p.anisotropy && !p.clearcoatNormalMap) {
      p.flightNormals = true;
      p.normalMap = p.normalMapTangentSpace = true;
      p.normalMapUv ||= 'uv';
      p.doubleSided = true;
      p.flipSided = p.flatShading = false;
    }
  }
}

// Three's fallback scan counts inactive skin, morph and UV declarations. The
// flight layouts use at most 5 instance slots, position/normal/tangent/UV/colour,
// and up to six authored channels on painted hulls or the basic surface
// with articulated gun lenses (16 locations total).
function stockVertexLayout(p) {
  return p.skinning || p.morphTargets || p.instancingMorph || p.vertexUv1s || p.vertexUv2s || p.vertexUv3s;
}

function flightVertexLayout(p) {
  if (stockVertexLayout(p)) return false;
  const declarations = p.vertexShader.match(/\battribute\s+[^;]+;/g) || [];
  const paintedHull = p.vertexShader.includes('attribute vec4 sfHullPosition;')
    && p.vertexShader.includes('attribute vec4 sfBodyPaint;');
  const gunLenses = p.flightSurface === 'basic' && p.vertexShader.includes('attribute vec4 sfGunJoint;');
  return declarations.length <= (paintedHull || gunLenses ? 6 : 5) && declarations.every(s => !/\bmat|,|\[/.test(s));
}

// Authored vertex hooks which follow a stock <project_vertex> must use the
// very same instance flags. Undefined attributes have no meaningful values.
function instanceBranches(vertex) {
  return vertex.replace(/#ifdef USE_INSTANCING(_COLOR)?\s*([^#]*?)(?:#else\s*([^#]*?))?#endif/g,
    (_, color, body, other) => 'if (sfVertexFeatureFlags.' + (color ? 'y' : 'x') + ' > 0.5) {\n'
      + body + '}' + (other ? ' else {\n' + other + '}' : '') + '\n');
}

// The folded begin chunk declares everything Three's own chunk declares under
// the same defines, at the same (function) scope, so authored code after it can
// use them. The fold forces USE_NORMALMAP_TANGENTSPACE on, and a hook may carry
// its own copy of <normal_fragment_maps> (the common rock's geology gain does),
// which reads tbn. Without a normal map tbn is the neutral frame: its tangent
// columns are zero, so tbn * mapN returns the unperturbed normal for the flat
// 1x1 map and the lookup is a no-op. <normal_fragment_maps> stays wherever the
// material put it.
const normalBegin = useUvNormal => `
  float faceDirection = gl_FrontFacing ? 1.0 : -1.0;
  vec3 normal = normalize(vNormal) * faceDirection;
  if (sfFlightDetail.z > 0.5) normal = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
  vec3 nonPerturbedNormal = normal;
  mat3 tbn = mat3(vec3(0.0), vec3(0.0), normal);
  if (${useUvNormal}) {
    if (sfFlightPass.z > 0.5 && sfFlightDetail.z < 0.5) {
      tbn = mat3(normalize(vTangent), normalize(vBitangent), normal);
    } else {
      tbn = getTangentFrame(-vViewPosition, normal, vNormalMapUv);
    }
    if (sfFlightDetail.z < 0.5) {
      tbn[0] *= faceDirection;
      tbn[1] *= faceDirection;
    }
  }
`;

// Apply after the material's own hook. Names are diagnostics, never cache
// inputs. Use Three's own physical defaults (IOR 1.5, white specular) for
// Standard, which gives exactly its 0.04 dielectric reflectance.
function programRecipe(p) {
  // Already normalized at bake time. Three still generates its device-specific
  // prefix, resolves chunks and looks up the final pair in its one source cache.
  if (p.flightDeclared || p.flightStock) return p;
  const recipe = { ...p, shaderName: 'flight' };
  if (p.flightEffect) {
    const { vertexShader, fragmentShader } = p.flightEffect;
    return { ...recipe, vertexShader, fragmentShader, defines: {},
      instancing: vertexShader.includes('instanceMatrix'), instancingColor: vertexShader.includes('instanceColor') && !vertexShader.includes('attribute vec3 instanceColor;'),
      vertexColors: false, vertexAlphas: false, vertexNormals: false, fog: false, useFog: false,
      doubleSided: false, flipSided: false, opaque: false, shadowMapEnabled: false,
      premultipliedAlpha: false, toneMapping: NeutralToneMapping, outputColorSpace: SRGBColorSpace };
  }
  if (!p.flightOutput) {
    if (!p.shaderID && p.vertexShader.includes('#include <project_vertex>') && !p.vertexShader.includes('USE_INSTANCING')
        && !p.vertexShader.includes('#include <tile_pars_vertex>') && flightVertexLayout(p)) {
      recipe.flightLayout = true;
      recipe.vertexNormals = false;
    }
    return recipe;
  }
  recipe.toneMapping = NeutralToneMapping;
  recipe.outputColorSpace = SRGBColorSpace;
  recipe.shaderType = p.shaderID;
  // A program holding a cut gives up early depth, so only a material that asks has one. The hull's painted
  // marks cut in the body family, and the table has no slot to split it: that family keeps the cut for all.
  if (p.flightSurface === 'body') recipe.alphaTest = true;
  if (p.shaderID === 'basic' || p.shaderID === 'sprite') {
    recipe.useFog = recipe.fog = recipe.fogExp2 = true;
    recipe.shadowMapEnabled = false;
    // worldpos_vertex tests the spotlight coordinate count even on unlit draws.
    recipe.numSpotLightShadows = recipe.numSpotLightMaps = recipe.numSpotLightShadowsWithMaps = 0;
  }
  if (p.flightSurface === 'diffuse') {
    recipe.shaderType = 'diffuse';
    if (p.flightNormals) diffuseMapLayout(recipe);
  }
  // Surface batches already fetch paint from the finish table. Forcing an
  // unused second tint table here would cost the fifteenth sampler.
  if (p.batching && p.flightLayout && !p.vertexShader.includes('batchingFinishTexture')) recipe.batchingColor = true;
  if (p.shaderID === 'physical') {
    recipe.defines = { ...p.defines, STANDARD: '', PHYSICAL: '' };
    // Mixed fleets share one program for bare and lacquered plates. Instanced
    // Standard carriers, geology and parallax have no second lighting lobe.
    // Leave an explicitly requested coat intact on any new surface.
    const family = p.flightSurface;
    if (family === 'body' || family === 'illustrated' || family === 'prism') recipe.clearcoat = true;
    if (p.flightNormals) recipe.vertexTangents = true;
  }
  return recipe;
}

// The same crowd finish is stored in five attributes on instanced bodies and
// in five texels on a multi-draw batch. Pick the source once at the top of
// main. Both then use the normal instanced path for projection, normals,
// contact lighting and battle damage. Only the driver source is shared.
const crowdVertices = new Map();
function crowdVertex(family, source) {
  const prior = crowdVertices.get(family);
  if (prior?.source === source) return prior.vertex;
  const declarations = /#ifdef USE_BATCHING\s+(uniform highp sampler2D batchingFinishTexture;)\s+#else\s+([^#]+)#endif/;
  const finish = /#ifdef USE_BATCHING\s+(int body = int\(getIndirectIndex\(gl_DrawID\)\);)([^#]+)#else\s+([^#]+)#endif/;
  if (!declarations.test(source) || !finish.test(source) || !source.includes('#include <batching_pars_vertex>')) return null;
  // A detached mineral keeps the same projection, edge wear and physical
  // response as the gang it left. Supply its finish from the material
  // block instead of reading five absent vertex attributes. The impact
  // and fracture lanes belong only to the crowd that owns those records.
  const mineral = family === 'triplanar-instance';
  const instanceFinish = mineral ? `if (sfSingleStone > 0.5) {
  vBodyPaint = vec4(diffuse, roughness);
  vBodyLight = vec4(emissive, metalness);
  vBodyFinish = vec4(sfPlowRim, 0.0, sfAuthoredEnv, 0.0);
  vBodyMark = vec4(0.0);
  vBodyWear = vec4(0.0);
  strikeRow = vec3(0.0);
} else {
  $3
}` : '$3';
  const vertex = (mineral ? 'uniform float sfAuthoredEnv;\n' : '') + source
    .replace(declarations, '$1\n$2')
    // Import the lookup helpers only. Stock batch transforms would apply
    // the matrix a second time after the instanced path.
    .replace('#include <batching_pars_vertex>',
      '#define USE_BATCHING\n#include <batching_pars_vertex>\n#undef USE_BATCHING')
    .replace(finish, `
bool sfFromTable = sfVertexFeatureFlags.x > 1.5;
mat4 sfCrowdMatrix;
if (sfFromTable) {
  $1
  sfCrowdMatrix = getBatchingMatrix(float(body));
  $2
} else {
  sfCrowdMatrix = instanceMatrix;
  ${instanceFinish}
}
#define instanceMatrix sfCrowdMatrix
`)
    // Batched rock vertices already carry their model scale. Preserve
    // their original texture coordinates while rotating the normal basis.
    .replace('vTpPos *= length(instanceMatrix[0].xyz);',
      'vTpPos *= length(sfFromTable ? modelMatrix[0].xyz : instanceMatrix[0].xyz);');
  crowdVertices.set(family, { source, vertex });
  return vertex;
}

function sourceParameters(p, renderer, groupedStone) {
  const recipe = programRecipe(p);
  const family = recipe.flightSurface || recipe.surface;
  const stone = family === 'triplanar' && groupedStone && recipe.flightNormals;
  const grouped = (recipe.batching || recipe.instancing) &&
    (family === 'illustrated-instance' || family === 'triplanar-instance' || family === 'body-instance');
  if (!renderer || recipe.flightStock || !recipe.flightLayout || (!stone && !grouped)
      || !renderer.extensions?.has?.('WEBGL_multi_draw') || isMobileRenderContext()) return recipe;
  let shared = recipe;
  if (stone) {
    shared = { ...recipe, flightSurface: groupedStone.name, instancing: true, instancingColor: false,
      vertexShader: groupedStone.vertexShader, fragmentShader: groupedStone.fragmentShader };
    expandSurface(shared);
  }
  const vertexShader = crowdVertex(stone ? groupedStone.name : family, shared.vertexShader);
  if (!vertexShader) return recipe;
  return { ...shared, vertexShader, instancing: true, batching: false, batchingColor: false,
    extensionMultiDraw: true, flightCrowd: true };
}

// Authored hooks run once at material binding time. Identical resolved GLSL
// shares the same source entry even when a hook used a different local name.
// Uniform objects (including getters for live heat/damage) stay on the material.
function createBindFlightProgram(maps) {
  function plainKey(p, sourceKey) {
    return sourceKey(p.vertexShader, p.fragmentShader, false);
  }
  function recipeKey(p, sourceKey) {
    return plainKey(p, sourceKey) + JSON.stringify(Object.entries(p.defines || {}).sort());
  }
  function matchInlineEntry(p, bucket) {
    if (!bucket) return null;
    for (const entry of bucket) {
      if (p.shaderID === 'depth') {
        if ((p.depthPacking || 0) !== (entry.depthPacking || 0)) continue;
        if (!!p.batching !== !!entry.batching) continue;
        if (!!p.map !== !!entry.map) continue;
        if (!!p.alphaTest !== !!entry.alphaTest) continue;
        if (p.doubleSided !== undefined && !!p.doubleSided !== !!entry.doubleSided) continue;
        if (p.flipSided !== undefined && !!p.flipSided !== !!entry.flipSided) continue;
        return entry;
      }
      if (p.batching !== undefined && !!p.batching !== !!entry.batching) continue;
      if (SURFACES.has(p.shaderID) && !!p.alphaTest !== !!entry.alphaTest) continue;
      if (!p.flightOutput && p.outputColorSpace && entry.outputColorSpace
          && p.outputColorSpace !== entry.outputColorSpace) continue;
      return entry;
    }
    return null;
  }
  function findInline(p) {
    const direct = matchInlineEntry(p, maps.inlineBySource.get(inlineSourceKey(p)));
    if (direct) return direct;
    if (SURFACES.has(p.shaderID) && p.flightOutput && !String(p.fragmentShader || '').includes('sfFlightOutput')) {
      const probe = { ...p };
      expandSurface(probe);
      return matchInlineEntry(probe, maps.inlineBySource.get(inlineSourceKey(probe)));
    }
    return null;
  }
  function missFor(kind, p, key) {
    return Object.freeze({
      kind, key, shaderID: p.shaderID || null, shaderType: p.shaderType || p.type || null,
      outputColorSpace: p.outputColorSpace || null,
      toneMapping: p.toneMapping ?? null,
      layout: p.batching ? 'batched' : p.instancing ? 'instanced' : 'native',
      defines: Object.freeze({ ...(p.defines || {}) }),
      vertexShader: p.vertexShader, fragmentShader: p.fragmentShader,
    });
  }
  function surfaceEntry(p, key) {
    const entry = maps.surfaceBySource.get(key);
    if (entry && p.alphaTest && maps.cutSurfaces && !maps.cutSurfaces.has(entry.surface.name)) return null;
    return entry;
  }
  function lookup(p, sourceKey) {
    if (!sourceKey) return null;
    const inlineKey = inlineSourceKey(p);
    if (!p.shaderID) {
      const key = recipeKey(p, sourceKey);
      const entry = maps.effectBySource.get(key);
      if (entry) return { kind: 'effect', family: entry.effect.name, mode: entry.mode, key };
      if (findInline(p)) return { kind: 'inline', family: null, mode: 'inline', key: inlineKey };
      return { kind: 'effect', missing: true, key };
    }
    if (SURFACES.has(p.shaderID)) {
      const key = plainKey(p, sourceKey);
      const entry = surfaceEntry(p, key);
      if (entry) {
        return { kind: 'surface', family: entry.surface.name, mode: entry.mode, key };
      }
      if (findInline(p)) return { kind: 'inline', family: null, mode: 'inline', key: inlineKey };
      return { kind: 'surface', missing: true, key };
    }
    if (findInline(p)) return { kind: 'inline', family: null, mode: 'inline', key: inlineKey };
    return { kind: 'inline', missing: true, key: inlineKey };
  }
  function bindFlightProgram(p, existing, sourceKey) {
  if (p.flightStock) return;
  if (!p.shaderID && existing?.sfEffectOutput) {
    existing.sfEffectOutput.value = [+(p.outputColorSpace === SRGBColorSpace), +!!p.toneMapping];
    return;
  }
  if (!p.shaderID && !existing && sourceKey) {
    const key = recipeKey(p, sourceKey);
    const entry = maps.effectBySource.get(key);
    const inline = !entry && !!findInline(p);
    if (!entry && !inline && !p.flightProgramMiss && !p.flightEffect) {
      p.flightProgramMiss = missFor('effect', p, key);
    }
    if (entry) {
      delete p.flightProgramMiss;
      p.flightEffect = entry.effect;
      p.uniforms = { ...p.uniforms, sfEffectMode: { value: entry.mode },
        sfEffectOutput: { value: [+(p.outputColorSpace === SRGBColorSpace), +!!p.toneMapping] } };
      fillSamplers(p.uniforms, entry.effect, maps);
    } else if (inline) delete p.flightProgramMiss;
  }
  let pendingSurfaceMiss = null;
  if (p.shaderID && !existing && sourceKey) {
    const key = plainKey(p, sourceKey);
    const entry = SURFACES.has(p.shaderID) ? surfaceEntry(p, key) : null;
    const inline = !entry && !!findInline(p);
    if (inline) delete p.flightProgramMiss;
    if (!entry && !inline && !p.flightProgramMiss && !p.flightSurface) {
      if (SURFACES.has(p.shaderID)) pendingSurfaceMiss = missFor('surface', p, key);
      else p.flightProgramMiss = missFor('inline', p, inlineSourceKey(p));
    }
    if (entry) {
      delete p.flightProgramMiss;
      const { surface, mode } = entry;
      if (surface.name === 'diffuse') {
        p.uniforms.sfDeckShadow = { value: p.fragmentShader.includes('getDefaultShadow') };
        p.uniforms.specular ??= { value: [0, 0, 0] };
        p.uniforms.shininess ??= { value: 1 };
      }
      p.uniforms.sfSurfaceMode = { value: mode, singleStone: surface.name === 'triplanar' };
      p.uniforms.sfMaterialFeatures = { value: [
        +p.fragmentShader.includes('sfPackedOrmTexel'), +p.vertexShader.includes('vSfGeologyPbr'),
      ] };
      p.vertexShader = surface.vertexShader;
      p.fragmentShader = surface.fragmentShader;
      p.flightSurface = surface.name;
      fillSamplers(p.uniforms, surface, maps);
      if (p.shaderID === 'physical') p.uniforms.sfOrmMap = {
        value: white,
        sameUv: p.roughnessMapUv === p.metalnessMapUv && p.roughnessMapUv === p.aoMapUv,
      };
    }
  }
  if (!p.flightOutput) {
    if (pendingSurfaceMiss) p.flightProgramMiss = pendingSurfaceMiss;
    return;
  }
  // Changing a decal or a material's blend policy can now hit its old key.
  // Keep the uniform objects (and Three's upload list) valid on that hit.
  if (existing) {
    // Three reselects the program on light changes and alternate draws.
    // Preserve the binding stamp when none of the four switch rows moved.
    if (sameRow(existing.sfFlightPass.value, p.flightPass)
        && sameRow(existing.sfFlightMaps.value, p.flightMaps)
        && sameRow(existing.sfFlightOutput.value, p.flightOutput)
        && sameRow(existing.sfFlightDetail.value, p.flightDetail)) return;
    existing.sfFlightMaps.value = p.flightMaps;
    existing.sfFlightOutput.value = p.flightOutput;
    existing.sfFlightPass.value = p.flightPass;
    existing.sfFlightDetail.value = p.flightDetail;
    return;
  }
  p.uniforms.sfFlightOutput = { value: p.flightOutput };
  p.uniforms.sfFlightMaps = { value: p.flightMaps };
  p.uniforms.sfFlightPass = { value: p.flightPass };
  p.uniforms.sfFlightDetail = { value: p.flightDetail };
  for (const key of ['map', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'normalMap', 'aoMap']) {
    if (p.uniforms[key] && !p.uniforms[key].value) p.uniforms[key].value = key === 'normalMap' ? flatNormal : white;
  }
  expandSurface(p);
  if (pendingSurfaceMiss) {
    if (matchInlineEntry(p, maps.inlineBySource.get(inlineSourceKey(p)))) delete p.flightProgramMiss;
    else p.flightProgramMiss = pendingSurfaceMiss;
  }
  }
  return { bindFlightProgram, lookup };
}

const defaultBind = createBindFlightProgram(defaultFamilyMaps);

// Both shader stages use this exact std140 layout. The renderer injects it
// into its standard prefix, ahead of the tone-mapping helper functions.
const frameBlock = `layout(std140) uniform SfFlightFrame {
  mat4 projectionMatrix;
  mat4 viewMatrix;
  vec3 cameraPosition; bool isOrthographic;
  vec3 fogColor; float fogDensity;
  float fogNear; float fogFar; float toneMappingExposure; float sfFrameReserved;
  vec4 sfFramePass;
};`;

// Fog and transmission declare their uniforms in Three's expanded chunks.
// Strip just the frame declarations on the supported folded surfaces.
function withoutFrameUniforms(source) {
  return source.replace(/uniform\s+(?:mat4|vec3|bool|float)\s+(?:projectionMatrix|viewMatrix|cameraPosition|isOrthographic|fogColor|fogDensity|fogNear|fogFar|toneMappingExposure)\s*;/g, '');
}

function framePrefix(prefix) {
  return withoutFrameUniforms(prefix.replace('uniform mat4 viewMatrix;', frameBlock));
}

function writeFrameBlock(block, camera, fog, exposure, outputSpace, toneMapping) {
  const { data, ints } = block;
  camera.projectionMatrix.toArray(data, 0);
  camera.matrixWorldInverse.toArray(data, 16);
  const position = camera.matrixWorld.elements;
  data[32] = position[12];
  data[33] = position[13];
  data[34] = position[14];
  ints[35] = +(camera.isOrthographicCamera === true);
  if (fog) {
    const color = fog.color.getRGB(block.color, outputSpace);
    data[36] = color.r;
    data[37] = color.g;
    data[38] = color.b;
  } else data[36] = data[37] = data[38] = 0;
  data[39] = fog?.isFogExp2 ? fog.density : 0;
  data[40] = fog?.isFog ? fog.near : 0;
  data[41] = fog?.isFog ? fog.far : 0;
  data[42] = exposure;
  data[44] = +(outputSpace === SRGBColorSpace);
  data[45] = +!!toneMapping;
}

// Authored layout, pigment and feature switches change on binding, unlike
// heat, frost, lighting and maps. Keep those live uniforms on Three's path.
const materialBlock = `layout(std140) uniform SfFlightMaterial {
  vec4 sfFlightOutput;
  vec4 sfFlightMaps;
  vec4 sfFlightDetail;
  vec4 sfFlightPass;
  vec2 sfMaterialFeatures; int sfSurfaceMode; float sfSingleStone;
  vec3 sfPaintPigment; float sfPaintStrength;
  vec3 sfLayoutAccent; float sfLayoutKind;
  vec3 sfHullCenter; float sfLayoutStrength;
  vec3 sfHullSize; float sfRockSurface;
  vec3 sfStencilCenter; float sfStencilStrength;
  vec3 sfStencilSize; bool sfDeckShadow;
  vec3 sfWearCenter; float sfWearStrength;
  vec3 sfWearSize;
  vec3 diffuse; float opacity;
  vec3 emissive; float roughness;
  float metalness; float clearcoat; float clearcoatRoughness; float ior;
};
`;
const blockFields = new Set([...materialBlock.matchAll(/(\w+);/g)].map(m => m[1]));
function useMaterialBlock(shader) {
  return materialBlock + shader.replace(/uniform\s+\w+\s+(\w+)\s*;/g,
    (declaration, name) => blockFields.has(name) ? '' : declaration);
}

function sameRow(a, b) {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

function writeVector(data, index, uniform) {
  const v = uniform?.value;
  if (v) v.toArray(data, index);
  else data[index] = data[index + 1] = data[index + 2] = 0;
}

// Shadowing, roughness and metalness are one packed picture on every shipped surface (the asset loader refuses
// anything else), so the shared shaders bind it once. Three names for it once took a ship past the 16 pictures a
// graphics chip can hold. Separate UV transforms still need separate lookups.
const realMap = texture => texture && !texture.isSpacefaceNeutralMap ? texture : null;
const samePicture = (a, b) => a === b || (!!a.source && a.source === b.source);
let splitOrmReported = false;
function packedOrm(material, slot, orm, flag) {
  const texture = material[slot];
  if (!flag || texture?.isSpacefaceNeutralMap) return 0;
  if (!texture || !orm || samePicture(texture, orm)) return flag;
  if (!splitOrmReported) {
    splitOrmReported = true;
    console.warn('[render] a surface has separate shadowing, roughness and metalness pictures; only one is drawn', material.name, slot);
  }
  return 0;
}

// Three can replace the uniform objects when changing output targets. Compare
// the packed words on those rebinds, including integer surface and shadow flags.
const previousMaterialWords = new Int32Array(64);

// Keep the linked layout when an authored texture replaces a neutral slot.
// The actual texture can change without a material version or program change.
function writeMaterialBlock(block, material, u) {
  const data = block.data;
  const pass = u.sfFlightPass.value;
  const output = u.sfFlightOutput.value, maps = u.sfFlightMaps.value, detail = u.sfFlightDetail.value;
  const map = material.map?.isSpacefaceNeutralMap ? 0 : maps[0];
  const emission = material.emissiveMap?.isSpacefaceNeutralMap ? 0 : maps[1];
  let roughness = maps[2], metalness = maps[3], ao = detail[0];
  const features = u.sfMaterialFeatures?.value;
  let singleOrm = features?.[0] || 0;
  if (u.sfOrmMap) {
    // Check this on binding, not material creation. Streaming can replace
    // any channel or rotate one copy's UVs without a material version bump.
    const shared = material.roughnessMap;
    if (shared && shared === material.metalnessMap && shared === material.aoMap) {
      if (shared.isSpacefaceNeutralMap) {
        u.sfOrmMap.value = white;
        roughness = metalness = ao = 0;
      } else {
        u.sfOrmMap.value = shared;
        if (roughness && metalness && ao && u.sfOrmMap.sameUv
            && (!shared.matrixAutoUpdate || shared.updateMatrix === Texture.prototype.updateMatrix)) singleOrm = 1;
      }
    } else {
      const orm = realMap(shared) || realMap(material.metalnessMap) || realMap(material.aoMap);
      u.sfOrmMap.value = orm || white;
      roughness = packedOrm(material, 'roughnessMap', orm, roughness);
      metalness = packedOrm(material, 'metalnessMap', orm, metalness);
      ao = packedOrm(material, 'aoMap', orm, ao);
      // A former one-fetch surface can acquire a private UV transform.
      singleOrm = 0;
    }
  } else if (material.aoMap?.isSpacefaceNeutralMap) ao = 0;
  const normal = material.normalMap?.isSpacefaceNeutralMap ? 0 : detail[1];
  // bind() replaces the four switch arrays together. When the same material
  // visits a different target only the first two pass lanes can be frame-only.
  // A second shader instance can also carry a different paint or wear layout.
  let changed = block.version !== material.version || data[13] !== +!!material.toneMapped
    || data[4] !== map || data[5] !== emission || data[6] !== roughness || data[7] !== metalness
    || data[8] !== ao || data[9] !== normal || data[16] !== singleOrm;
  const rebound = block.binding !== u.sfFlightPass;
  if (rebound || block.pass !== pass) {
    changed ||= data[14] !== pass[2] || data[15] !== pass[3]
      || !sameRow(data, output) || data[10] !== detail[2] || data[11] !== detail[3];
    block.pass = pass;
    block.binding = u.sfFlightPass;
  }
  if (changed || rebound) {
    if (!changed) previousMaterialWords.set(block.ints);
    block.version = material.version;
    data.set(output, 0);
    data[4] = map;
    data[5] = emission;
    data[6] = roughness;
    data[7] = metalness;
    data[8] = ao;
    data[9] = normal;
    data[10] = detail[2];
    data[11] = detail[3];
    data[13] = +!!material.toneMapped;
    data[14] = pass[2];
    data[15] = pass[3];
    data[16] = singleOrm;
    data[17] = features?.[1] || 0;
    block.ints[18] = u.sfSurfaceMode?.value || 0;
    data[19] = +!!u.sfSurfaceMode?.singleStone; // remaining lane of the same 16-byte row
    writeVector(data, 20, u.sfPaintPigment);
    data[23] = u.sfPaintStrength?.value || 0;
    writeVector(data, 24, u.sfLayoutAccent);
    data[27] = u.sfLayoutKind?.value || 0;
    writeVector(data, 28, u.sfHullCenter);
    data[31] = u.sfLayoutStrength?.value || 0;
    writeVector(data, 32, u.sfHullSize);
    data[35] = u.sfRockSurface?.value || 0;
    writeVector(data, 36, u.sfStencilCenter);
    data[39] = u.sfStencilStrength?.value || 0;
    writeVector(data, 40, u.sfStencilSize);
    block.ints[43] = +!!u.sfDeckShadow?.value;
    writeVector(data, 44, u.sfWearCenter);
    data[47] = u.sfWearStrength?.value || 0;
    writeVector(data, 48, u.sfWearSize);
    if (!changed) {
      for (let i = 0; i < 52; i++) {
        if (block.ints[i] !== previousMaterialWords[i]) { changed = true; break; }
      }
    }
  }

  // Compare at the precision of the uploaded block. Skip re-packing identical
  // live paint, glow and metal, even as their authoring values animate.
  const c = material.color, e = material.emissive;
  const light = e ? material.emissiveIntensity : 0;
  const er = e ? e.r * light : 0, eg = e ? e.g * light : 0, eb = e ? e.b * light : 0;
  const rough = material.roughness ?? 1, metal = material.metalness ?? 0;
  const coat = material.clearcoat ?? 0, coatRough = material.clearcoatRoughness ?? 0;
  const ior = material.ior ?? 1.5;
  if (!changed && data[52] === Math.fround(c.r) && data[53] === Math.fround(c.g)
      && data[54] === Math.fround(c.b) && data[55] === Math.fround(material.opacity)
      && data[56] === Math.fround(er) && data[57] === Math.fround(eg) && data[58] === Math.fround(eb)
      && data[59] === Math.fround(rough) && data[60] === Math.fround(metal)
      && data[61] === Math.fround(coat) && data[62] === Math.fround(coatRough)
      && data[63] === Math.fround(ior)) return false;
  data[52] = c.r; data[53] = c.g; data[54] = c.b;
  data[55] = material.opacity;
  data[56] = er; data[57] = eg; data[58] = eb;
  data[59] = rough; data[60] = metal;
  data[61] = coat; data[62] = coatRough; data[63] = ior;
  return true;
}

// Cache GLSL only. The same source can arrive on a skinned hull, a batch or
// an ordinary mesh, with independent material switches and live uniforms.
const vertexExpansions = new Map();
const fragmentExpansions = new Map();

function variantsFor(cache, source) {
  let variants = cache.get(source);
  if (!variants) {
    // Bound retained hook text across repeated loads and custom materials.
    if (cache.size >= 256) cache.delete(cache.keys().next().value);
    cache.set(source, variants = []);
  }
  return variants;
}

// One driver layout for the shared Lambert/Phong family. Three still selects
// the real geometry and maps. Only the driver recipe gets a tangent slot on
// meshes without one, and sfFlightPass.z selects the derivative frame there.
function diffuseMapLayout(recipe) {
  recipe.emissiveMap = recipe.aoMap = recipe.normalMap = recipe.normalMapTangentSpace = true;
  recipe.emissiveMapUv = recipe.aoMapUv = recipe.normalMapUv = 'uv';
  recipe.vertexTangents = true;
}

function expandSurface(p) {
  if (p.flightSurface === 'diffuse' && p.vertexNormals && !stockVertexLayout(p)
      && !p.bumpMap && !p.normalMapObjectSpace && !p.flatShading && !p.flipSided && !p.doubleSided
      && (!p.normalMapUv || p.normalMapUv === 'uv') && (!p.aoMapUv || p.aoMapUv === 'uv')
      && (!p.emissiveMapUv || p.emissiveMapUv === 'uv')) {
    p.flightNormals = true;
    if (p.flightDeclared) diffuseMapLayout(p);
  }
  const block = !!(p.flightSurface || p.surface);
  const common = (block ? 1 : 0) | (p.flightNormals ? 2 : 0);
  const vertices = variantsFor(vertexExpansions, p.vertexShader);
  const vertexKey = common | (stockVertexLayout(p) ? 4 : 0) | (p.batching ? 8 : 0);
  const vertex = vertices[vertexKey] ??= expandVertex(p, block);
  p.vertexShader = vertex.source;
  if (vertex.layout) p.flightLayout = true;

  const physical = p.flightSurface && p.shaderID === 'physical';
  const geology = p.flightNormals && p.flightSurface && p.vertexShader.includes('vSfGeologyPbr');
  const fragments = variantsFor(fragmentExpansions, p.fragmentShader);
  const fragmentKey = common | (physical ? 4 : 0) | (geology ? 8 : 0);
  p.fragmentShader = fragments[fragmentKey] ??= expandFragment(p, block, physical, geology);
  if (block) p.flightMaterialBlock = true;
  // Standalone flight hooks (including the Foundry floor) can share the
  // rig even when they need their own material uniforms. The bake records
  // this choice before Three expands the device-specific light counts.
  if (usesFlightLights(p)) p.flightLightBlock = true;
}

function expandVertex(p, block) {
  const layout = flightVertexLayout(p);
  if (layout) {
    p.vertexShader = instanceBranches(p.vertexShader);
    // The hall's original, non-canonical fragment uses vColor only for
    // vertex-coloured panels. Its instanced floor carries a spare tint channel
    // that must not multiply the baked pools of light.
    if (p.vertexShader.includes('foundryDeckXZ')) {
      p.vertexShader = p.vertexShader.replace('#include <color_vertex>',
        ShaderChunk.color_vertex.replace('sfVertexFeatureFlags.y > 0.5',
          'sfVertexFeatureFlags.y > 0.5 && sfVertexFeatureFlags.z > 0.5'));
    }
    if (p.batching && !p.vertexShader.includes('batchingFinishTexture')) {
      p.vertexShader = 'uniform bool sfBatchTint;\n' + p.vertexShader.replace('#include <color_vertex>',
        ShaderChunk.color_vertex.replace('vColor *= getBatchingColor', 'if (sfBatchTint) vColor *= getBatchingColor'));
    }
  }
  if (p.flightNormals) {
    p.vertexShader = 'uniform vec4 sfFlightDetail;\n' + p.vertexShader.replace('#include <defaultnormal_vertex>',
      `#include <defaultnormal_vertex>
       if (sfFlightDetail.w > 0.5) {
         transformedNormal *= -1.0;
         #ifdef USE_TANGENT
           transformedTangent *= -1.0;
         #endif
       }`);
  }
  return { layout, source: block ? useMaterialBlock(p.vertexShader) : p.vertexShader };
}

// The mapped base normal and roughness are final just before the first light.
// All direct lights and both indirect scatter terms use this same view sample.
// EnvironmentBRDF (clearcoat) has a different normal and roughness, keep its read.
const physicalView = `
  sfViewDfg = texture2D( dfgLUT, vec2( material.roughness, saturate( dot( geometryNormal, geometryViewDir ) ) ) ).rg;
  sfViewScatter = material.specularColorBlended * sfViewDfg.x + material.specularF90 * sfViewDfg.y;
  sfViewLoss = 1.0 - ( sfViewDfg.x + sfViewDfg.y );
  sfAverageFresnel = material.specularColorBlended + ( 1.0 - material.specularColorBlended ) * 0.047619;
`;
const physicalSource = ShaderChunk.lights_physical_pars_fragment;
const scatterStart = physicalSource.indexOf('void computeMultiscatteringIridescence(');
const physicalLighting = `
  vec2 sfViewDfg;
  vec3 sfViewScatter;
  float sfViewLoss;
  vec3 sfAverageFresnel;
` + physicalSource.slice(0, scatterStart) + physicalSource.slice(scatterStart)
  .replace('float dotNV = saturate( dot( normal, viewDir ) );\n\tvec2 fab = texture2D( dfgLUT, vec2( roughness, dotNV ) ).rg;',
    'vec2 fab = sfViewDfg;')
  .replace('float dotNV = saturate( dot( normal, viewDir ) );\n\tvec2 dfgV = texture2D( dfgLUT, vec2( material.roughness, dotNV ) ).rg;', '')
  .replace('vec3 FssEss_V = material.specularColorBlended * dfgV.x + material.specularF90 * dfgV.y;',
    'vec3 FssEss_V = sfViewScatter;')
  .replace('float Ess_V = dfgV.x + dfgV.y;', '')
  .replace('float Ems_V = 1.0 - Ess_V;', 'float Ems_V = sfViewLoss;')
  .replace('vec3 Favg = material.specularColorBlended + ( 1.0 - material.specularColorBlended ) * 0.047619;',
    'vec3 Favg = sfAverageFresnel;')
  // Three's DFG is a single linear-filtered level. Explicit LOD keeps the
  // remaining per-light read valid inside both cone and facing branches.
  .replace('texture2D( dfgLUT, vec2( material.roughness, dotNL ) )',
    'textureLod( dfgLUT, vec2( material.roughness, dotNL ), 0.0 )')
  // A mapped base normal can face away while the coat is lit (or vice versa).
  // Only skip a lobe when its own saturated cosine is exactly zero.
  .replace(/(clearcoatSpecularDirect \+= ccIrradiance .*?;)\s*#endif/, `if ( dotNLcc > 0.0 ) {
      if ( material.clearcoat > 0.0 ) $1
    }
  #endif
  if ( dotNL == 0.0 ) return;`)
  // Keep the indirect texture branches uniform across the quad.
  .replace('clearcoatSpecularIndirect +=', 'if ( clearcoat > 0.0 ) clearcoatSpecularIndirect +=');
const physicalEnvironment = ShaderChunk.lights_fragment_maps
  .replace('clearcoatRadiance +=', 'if ( clearcoat > 0.0 ) clearcoatRadiance +=');

// A rough fragment reads two neighbouring tiles in Three's prefiltered
// reflection atlas. Both have the same cube face and local coordinates.
// Keep Three's roughness curve, mip blend, border and axis tie breaks.
const reflectionAddress = /* glsl */`
  vec3 a = abs(sampleDir);
  bool isX = a.x > a.z && a.x > a.y;
  bool isZ = a.z >= a.x && a.z > a.y;
  float major = isX ? sampleDir.x : isZ ? sampleDir.z : sampleDir.y;
  vec2 corners = isX ? sampleDir.zy : isZ ? vec2(-sampleDir.x, sampleDir.y) : -sampleDir.xz;
  if (major <= 0.0) corners *= (isX || isZ ? vec2(-1.0, 1.0) : vec2(1.0, -1.0));
  vec4 faceUv = vec4(0.5 * (corners / abs(major) + 1.0),
    isX ? 0.0 : isZ ? 2.0 : 1.0, major > 0.0 ? 0.0 : 1.0);
`;

// The filtering levels are packed side by side on the same texture level.
// The original zero-gradient lookup likewise samples only that level.
const reflectionTile = /* glsl */`
  vec3 bilinearCubeUV( sampler2D envMap, vec4 faceUv, float mipInt ) {
    float size = exp2(max(cubeUV_minMipLevel, mipInt));
    highp vec2 uv = faceUv.xy * (size - 2.0) + 1.0;
    uv += faceUv.zw * size;
    uv.x += max(cubeUV_minMipLevel - mipInt, 0.0) * 3.0 * cubeUV_minTileSize;
    uv.y += 4.0 * (exp2(CUBEUV_MAX_MIP) - size);
    return textureLod(envMap, uv * vec2(CUBEUV_TEXEL_WIDTH, CUBEUV_TEXEL_HEIGHT), 0.0).rgb;
  }
`;

const rockReflection = ShaderChunk.cube_uv_reflection_fragment
  .replace(/float getFace\([\s\S]*?(?=#define cubeUV_r0)/, reflectionTile)
  .replace('vec3 color0 = bilinearCubeUV', reflectionAddress + 'vec3 color0 = bilinearCubeUV')
  .replaceAll('bilinearCubeUV( envMap, sampleDir,', 'bilinearCubeUV( envMap, faceUv,');

function expandFragment(p, block, physical, geology) {
  p.fragmentShader = specializeFlightLights(p.fragmentShader);
  const projectedRock = p.flightSurface === 'triplanar' || p.flightSurface === 'triplanar-instance';
  if (physical && (geology || projectedRock)) {
    p.fragmentShader = p.fragmentShader.replace('#include <cube_uv_reflection_fragment>', rockReflection);
  }
  if (p.flightNormals) {
    // A decoded stone replaces the entire UV normal with its projection.
    // Skip the discarded tangent frame and texture read together. Both flags
    // are uniforms, so derivatives stay valid on the maps-off fallback.
    const useUvNormal = physical && projectedRock
      ? 'sfFlightDetail.y > 0.5 && sfTpOn <= 0.5' : 'sfFlightDetail.y > 0.5';
    p.fragmentShader = p.fragmentShader
      .replace('#include <normalmap_pars_fragment>',
        ShaderChunk.normalmap_pars_fragment.replace('! defined ( USE_TANGENT ) && ', ''))
      .replace('#include <normal_fragment_begin>', normalBegin(useUvNormal));
    if (physical || p.flightSurface === 'diffuse') {
      const maps = geology ? ShaderChunk.normal_fragment_maps
        .replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * (sfMaterialFeatures.y > 0.5 ? vSfGeologyPbr.a : 1.0);')
        : '#include <normal_fragment_maps>';
      p.fragmentShader = p.fragmentShader.replace('#include <normal_fragment_maps>',
        'if (' + useUvNormal + ') {\n' + maps + '\n}\n');
    }
  }
  if (physical) {
    const bodyFinish = p.fragmentShader.includes('varying vec4 vBodyPaint;');
    p.fragmentShader = 'uniform vec2 sfMaterialFeatures;\n' + p.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', physicalLighting)
      .replace('IncidentLight directLight;', physicalView + 'IncidentLight directLight;')
      .replace('#include <lights_fragment_maps>', physicalEnvironment)
      .replace('#include <roughnessmap_fragment>', `
        vec4 sfOrm = vec4(1.0);
        if (sfFlightMaps.z > 0.5) sfOrm = texture2D(sfOrmMap, vRoughnessMapUv);
        float roughnessFactor = ${bodyFinish ? 'vBodyPaint.w' : 'roughness'} * sfOrm.g;`)
      .replace('#include <metalnessmap_fragment>', `
        float metalnessFactor = ${bodyFinish ? 'vBodyLight.w' : 'metalness'};
        if (sfFlightMaps.w > 0.5) metalnessFactor *= sfMaterialFeatures.x > 0.5
          ? sfOrm.b : texture2D(sfOrmMap, vMetalnessMapUv).b;`)
      .replace('#include <aomap_fragment>', 'if (sfFlightDetail.x > 0.5) {\n'
        + ShaderChunk.aomap_fragment.replace('texture2D( aoMap, vAoMapUv ).r',
          '(sfMaterialFeatures.x > 0.5 ? sfOrm.r : texture2D(sfOrmMap, vAoMapUv).r)') + '\n}')
      .replace('#include <roughnessmap_pars_fragment>', 'uniform sampler2D sfOrmMap;')
      .replace('#include <metalnessmap_pars_fragment>', '')
      .replace('#include <aomap_pars_fragment>', 'uniform float aoMapIntensity;');
  }
  p.fragmentShader = `uniform vec4 sfFlightOutput;
uniform vec4 sfFlightMaps;
uniform vec4 sfFlightDetail;
uniform vec4 sfFlightPass;
` + p.fragmentShader
    .replace('#include <tonemapping_fragment>', gated('tonemapping_fragment', block ? 'sfFramePass.y * sfFlightPass.y' : 'sfFlightPass.y'))
    .replace('#include <colorspace_fragment>', gated('colorspace_fragment', block ? 'sfFramePass.x' : 'sfFlightPass.x'))
    .replace('#include <alphatest_fragment>', gated('alphatest_fragment', 'sfFlightPass.w'))
    .replace('#include <aomap_fragment>', gated('aomap_fragment', 'sfFlightDetail.x'))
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
  return block ? useMaterialBlock(p.fragmentShader) : p.fragmentShader;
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
  // The missing-layout pass already deduplicated leaves. A single layout per
  // material is by far the common case, so allocate a Set only for a second.
  const nodes = leavesOnly ? null : new Set();
  function firstUse(material, layout) {
    if (!material) return false;
    const prior = seen.get(material);
    if (prior === layout) return false;
    if (prior === undefined) seen.set(material, layout);
    else if (typeof prior === 'number') seen.set(material, new Set([prior, layout]));
    else if (prior.has(layout)) return false;
    else prior.add(layout);
    return true;
  }
  const stack = Array.from(roots);
  while (stack.length) {
    const draw = stack.pop();
    if (!draw || nodes?.has(draw)) continue;
    if (nodes) {
      nodes.add(draw);
      if (draw.children) for (const child of draw.children) stack.push(child);
    }
    if (!draw.material || !draw.geometry || !(draw.isMesh || draw.isLine || draw.isPoints || draw.isSprite)) continue;
    const layout = layoutOf(draw);
    const material = draw.material;
    let fresh = false;
    if (Array.isArray(material)) {
      for (const m of material) if (firstUse(m, layout)) fresh = true;
    } else fresh = firstUse(material, layout);
    if (fresh) draws.push(draw);
  }
  return {
    draws, materials: seen.size,
    traverse(visit) { for (const draw of draws) visit(draw); },
    // Only the real lighting scene contributes lights.
    traverseVisible() {},
  };
}

function adaptDeclaredRecipe(p, profile) {
  if (!profile) return p;
  if (profile.precision && p.precision) p.precision = profile.precision;
  // Batched meshes exist only where WEBGL_multi_draw does (renderer._opaqueBatchSupported), so a
  // batched key always carries the extension. A live context without it never draws them.
  if (p.batching && profile.live && profile.multiDraw === false) return null;
  if (p.envMap && Number.isFinite(p.envMapCubeUVHeight) && Number.isFinite(profile.maxTextureSize)
      && profile.maxTextureSize > 0 && profile.maxTextureSize < p.envMapCubeUVHeight) {
    p.envMapCubeUVHeight = profile.maxTextureSize;
  }
  const hasLights = p.flightLightBlock || p.numDirLights > 0 || p.numPointLights > 0
    || p.numSpotLights > 0 || p.numHemiLights > 0;
  if (hasLights) {
    if (p.numDirLights > 0 && Number.isFinite(profile.numDirLights)) p.numDirLights = profile.numDirLights;
    if (p.numPointLights > 0 && Number.isFinite(profile.numPointLights)) p.numPointLights = profile.numPointLights;
    if (p.numSpotLights > 0 && Number.isFinite(profile.numSpotLights)) p.numSpotLights = profile.numSpotLights;
    if (p.numHemiLights > 0 && Number.isFinite(profile.numHemiLights)) p.numHemiLights = profile.numHemiLights;
    if (p.shadowMapEnabled) {
      if (profile.shadowMapEnabled === false) {
        p.shadowMapEnabled = false;
        p.numDirLightShadows = 0;
        p.numPointLightShadows = 0;
        p.numSpotLightShadows = 0;
        p.numSpotLightShadowsWithMaps = 0;
      } else if (p.numSpotLightShadows > 0 && Number.isFinite(profile.numSpotLightShadows)) {
        p.numSpotLightShadows = Math.min(profile.numSpotLightShadows, p.numSpotLights || 0);
      }
    }
  }
  return p;
}

// All entries originate in live material hooks on the shipped routes, baked
// from the cooked places, fitted variants and registered procedural effects.
// Only the shader is shared. Textures, draw state and uniforms remain per owner.
export function createFlightProgramFactory(table = null) {
  const families = table || { collection, effects, surfaces, fingerprint: generatedFingerprint };
  const maps = table
    ? buildFamilyMaps(families.effects || [], families.surfaces || [], families.collection || [])
    : defaultFamilyMaps;
  const { bindFlightProgram, lookup } = createBindFlightProgram(maps);
  const groupedStone = families.surfaces?.find(s => s.name === 'triplanar-instance');
  function declaredPrograms(profile = null) {
    const resolved = resolveFlightCapabilityProfile(profile);
    return (families.collection || []).map(entry => {
      const p = { envMapCubeUVHeight: null, ...entry, shaderName: 'flight', flightDeclared: true };
      const family = entry.effect ? (families.effects || []).find(f => f.name === entry.effect)
        : entry.surface ? (families.surfaces || []).find(f => f.name === entry.surface) : null;
      if (family) {
        p.vertexShader = family.vertexShader;
        p.fragmentShader = family.fragmentShader;
        if (entry.surface) expandSurface(p);
      } else if (SURFACES.has(p.shaderID)) {
        // Standalone recipes already contain the other folded material edits.
        p.fragmentShader = specializeFlightLights(p.fragmentShader);
      }
      return adaptDeclaredRecipe(p, resolved);
    }).filter(Boolean);
  }
  return Object.freeze({
    declaredPrograms,
    select: selectFlightProgram,
    bind: bindFlightProgram,
    lookup,
    hasRecipe(p, sourceKey) {
      const hit = lookup(p, sourceKey);
      return !hit || !hit.missing;
    },
    frameFloats: 48,
    framePrefix,
    withoutFrameUniforms,
    writeFrameBlock,
    withFlightLights,
    lightFloats,
    writeLightBlock,
    materialFloats: 64,
    writeMaterialBlock,
    sourceParameters: (p, renderer) => sourceParameters(p, renderer, groupedStone),
    abi: FLIGHT_PROGRAM_TABLE_ABI,
    fingerprint: families.fingerprint ?? null,
    capabilityProfiles: FLIGHT_CAPABILITY_PROFILES,
  });
}

export const flightProgramFactory = createFlightProgramFactory();

export function declaredPrograms(profile = null) {
  return flightProgramFactory.declaredPrograms(profile);
}

export function flightProgramLookup(p, sourceKey) {
  return flightProgramFactory.lookup(p, sourceKey);
}
