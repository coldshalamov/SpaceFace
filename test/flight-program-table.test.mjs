import test from 'node:test';
import assert from 'node:assert/strict';
// Source identities include the expanded Three shader chunks. Use the
// player's build even when running this file directly with node --test.
import '../scripts/test-kit/register.mjs';
const THREE = await import('three');

test('only the engine trail program requires its history buffer', async () => {
  const { createContrailMaterial } = await import('../src/render/thruster/ribbon/contrailTrail.js');
  const { effects } = await import('../src/render/flightPrograms.generated.js');
  const { effectKey } = await import('../scripts/engine/flight-programs.mjs');
  const trail = createContrailMaterial(THREE);
  assert.match(trail.vertexShader, /uniform DriveHistory/);
  const key = effectKey(trail.vertexShader, trail.fragmentShader, trail.defines);
  for (const effect of effects) {
    assert.ok(!effect.keys.includes(key), effect.name + ' cannot bind a trail history for every draw');
    assert.doesNotMatch(effect.vertexShader, /uniform DriveHistory/);
  }
  trail.dispose();
});

test('plasma trails share a declared array sized for the longest authored spine', async () => {
  const { createPlasmaRibbonMaterial, STATION_COUNT } = await import('../src/render/thruster/ribbon/plasmaRibbons.js');
  const { buildEffects } = await import('../scripts/engine/flight-programs.mjs');
  const materials = [40, STATION_COUNT].map(stations => createPlasmaRibbonMaterial(THREE, { stations }));
  const recipes = materials.map(({ uniforms, vertexShader, fragmentShader, defines }) =>
    ({ uniforms: Object.keys(uniforms), vertexShader, fragmentShader, defines }));
  const [ribbon] = buildEffects(recipes);
  assert.equal(ribbon.keys.length, 2);
  assert.ok(ribbon.vertexShader.includes('uniform highp vec4 uCenters[' + STATION_COUNT + '];'));
  assert.ok(!ribbon.vertexShader.includes('uCenters[SF_SPINE_STATIONS]'));
  for (const material of materials) material.dispose();
});

const { flightProgramFactory, flightBindings, FLIGHT_PROGRAM_BUDGET, STOCK_PROGRAM_DEFINE } = await import('../src/render/programTable.js');
const { fallBackFromFailedProgram, precompileFlightTable, prepareFlightPrograms } = await import('../src/render/pipelineReadiness.js');
const { preloadRockSurfaceLibrary } = await import('../src/render/rockSurfaceLibrary.js');
const { createVisualFactory } = await import('../src/render/visualFactory.js');
const { opticCellBodyMaterial } = await import('../src/render/opticCellPresentation.js');
const { makeGpuQueuePacer } = await import('../src/render/gpuQueuePace.js');
const { createFlightCook } = await import('../src/render/flightCook.js');
const { mountWarmIslandShimmer } = await import('../src/render/arenaSets/spaceArenaKit.js');
const { createFoundryStoredLight, makeFoundryStoredLightMaterial } = await import('../src/render/arenaSets/foundryStoredLightMaterial.js');
const { spacefaceProgramSourceKey } = await import('../vendor/three.module.js');
const { getLoadSession } = await import('../src/core/loadSession.js');

test('both native composites bypass the pyramid family and its filter inputs', async t => {
  const { SpaceRenderGraph } = await import('../src/render/post/spaceRenderGraph.js');
  const { buildEffects } = await import('../scripts/engine/flight-programs.mjs');
  const graph = new SpaceRenderGraph({ isWebGLRenderer: true, capabilities: { isWebGL2: true } },
    { ao: false, packedHdr: 'off', bloom: true, bloomStrength: 1 });
  t.after(() => graph.dispose());
  const materials = [graph.bloomDownsampleMaterial, graph.bloomUpsampleMaterial, graph.compositeMaterial];
  const families = buildEffects(materials.map(({ uniforms, vertexShader, fragmentShader, defines }) =>
    ({ uniforms: Object.keys(uniforms), vertexShader, fragmentShader, defines })));
  assert.equal(families.length, 1);
  assert.equal(families[0].keys.length, 2);
  assert.doesNotMatch(families[0].fragmentShader, /tScene|tBloom0/);
  const programs = flightProgramFactory.declaredPrograms();
  for (const material of materials) {
    const { vertexShader, fragmentShader, defines, uniforms } = material;
    const final = material === graph.compositeMaterial;
    for (const outputColorSpace of final ? [THREE.SRGBColorSpace, THREE.LinearSRGBColorSpace] : [THREE.LinearSRGBColorSpace]) {
      const p = { vertexShader, fragmentShader, defines, uniforms, outputColorSpace, toneMapping: THREE.NoToneMapping };
      flightProgramFactory.select(p);
      flightProgramFactory.bind(p, undefined, spacefaceProgramSourceKey);
      const recipe = flightProgramFactory.sourceParameters(p);
      if (final) {
        assert.equal(recipe.outputColorSpace, outputColorSpace);
        assert.equal(recipe.toneMapping, THREE.NoToneMapping);
        assert.equal(recipe.fragmentShader, fragmentShader);
        assert.doesNotMatch(recipe.fragmentShader, /sfEffectMode|uUvScale|uSceneTexel|tDiffuse/);
        assert.ok(!('tDiffuse' in p.uniforms));
      } else {
        assert.deepEqual(p.flightEffect, families[0]);
        assert.ok(!('tBloom0' in p.uniforms));
      }
      assert.ok(programs.some(entry => entry.outputColorSpace === recipe.outputColorSpace &&
        entry.toneMapping === recipe.toneMapping && entry.vertexShader === recipe.vertexShader &&
        entry.fragmentShader === recipe.fragmentShader), 'the live source and target format are prewarmed');
    }
  }
});

test('wormhole reuses the sky program with its own nebula texture', async t => {
  const { createWormholePipelineMesh } = await import('../src/render/spaceBackground.js');
  const l1Texture = new THREE.Texture();
  const { material, geometry } = createWormholePipelineMesh({ l1Texture });
  t.after(() => { geometry.dispose(); material.dispose(); l1Texture.dispose(); });
  const { vertexShader, fragmentShader, defines, uniforms } = material;
  const p = { vertexShader, fragmentShader, defines, uniforms };
  flightProgramFactory.select(p);
  flightProgramFactory.bind(p, undefined, spacefaceProgramSourceKey);
  assert.equal(p.flightEffect?.name, 'sky');
  assert.equal(p.uniforms.uL1.value, l1Texture);
  assert.equal(p.uniforms.uTime, uniforms.uTime);
});

test('the presented planet bake keeps its prewarmed sky branch', async () => {
  // The boot installs the deep-field presentation (dark night side) through parallaxLayers; the
  // table must hold that live source, not the unpatched PLANET_FRAG, or every planet bake links late.
  await import('../src/render/parallaxLayers.js');
  const { SpaceBackground } = await import('../src/render/spaceBackground.js');
  const material = SpaceBackground.prototype._createPlanetBakeMaterial.call({});
  try {
    assert.match(material.fragmentShader, /vec3 night = surf \* 0\.016/);
    const { vertexShader, fragmentShader, defines, uniforms } = material;
    const p = { vertexShader, fragmentShader, defines, uniforms };
    flightProgramFactory.select(p);
    flightProgramFactory.bind(p, undefined, spacefaceProgramSourceKey);
    assert.equal(p.flightEffect?.name, 'sky', 'the live planet bake draws on the prewarmed sky program');
  } finally { material.dispose(); }
});

test('paint and material texture switches use one surface shader and independent uniforms', () => {
  const resolve = material => {
    const shader = THREE.ShaderLib.physical;
    const p = { ...shader, uniforms: THREE.UniformsUtils.clone(shader.uniforms),
      shaderID: 'physical', map: !!material.map, mapUv: material.map && 'uv',
      emissiveMap: !!material.emissiveMap, roughnessMap: false, metalnessMap: false,
      opaque: !material.transparent, useFog: material.fog, fog: true, dithering: material.dithering,
      premultipliedAlpha: material.premultipliedAlpha, customProgramCacheKey: material.customProgramCacheKey(),
    };
    flightProgramFactory.select(p);
    material.onBeforeCompile(p);
    flightProgramFactory.bind(p);
    return p;
  };
  const plain = resolve(new THREE.MeshStandardMaterial());
  const paint = resolve(new THREE.MeshStandardMaterial({
    map: new THREE.Texture(), transparent: true, fog: false, dithering: true,
  }));
  assert.equal(plain.fragmentShader, paint.fragmentShader);
  assert.equal(plain.vertexShader, paint.vertexShader);
  assert.equal(plain.mapUv, paint.mapUv);
  assert.deepEqual(plain.uniforms.sfFlightMaps.value, [0, 0, 0, 0]);
  assert.deepEqual(paint.uniforms.sfFlightMaps.value, [1, 0, 0, 0]);
  assert.deepEqual(plain.uniforms.sfFlightOutput.value, [1, 0, 1, 0]);
  assert.deepEqual(paint.uniforms.sfFlightOutput.value, [0, 1, 0, 0]);
  const oldBinding = plain.uniforms.sfFlightMaps;
  flightProgramFactory.bind(paint, plain.uniforms);
  assert.equal(plain.uniforms.sfFlightMaps, oldBinding);
  assert.equal(oldBinding.value[0], 1, 'an arriving map reaches an existing binding');
  flightProgramFactory.bind(plain, plain.uniforms);
  assert.equal(oldBinding.value[0], 0);
});

test('live Foundry deck and steel hooks reuse the prewarmed sources with their own light uniforms', t => {
  const lit = createFoundryStoredLight({
    minX: -40, minZ: -40, maxX: 40, maxZ: 40, width: 2, height: 2, layers: new Uint8Array(16),
  }, resource => { t.after(() => resource.dispose()); return resource; });
  const painted = new THREE.MeshLambertMaterial({ map: new THREE.Texture() });
  const wornSteel = new THREE.Texture();
  t.after(() => { painted.map.dispose(); painted.dispose(); wornSteel.dispose(); });
  const recipes = flightProgramFactory.declaredPrograms();
  for (const options of [{ floor: true }, { wornSteel }, { wornSteel, instanceTint: true }]) {
    const material = makeFoundryStoredLightMaterial(painted, lit, { lambert: true, ...options });
    t.after(() => material.dispose());
    const shader = THREE.ShaderLib.lambert;
    const p = { ...shader, uniforms: THREE.UniformsUtils.clone(shader.uniforms),
      shaderID: 'lambert', instancing: true, instancingColor: true, map: true, mapUv: 'uv',
      fog: true, useFog: true, opaque: true, customProgramCacheKey: material.customProgramCacheKey() };
    flightProgramFactory.select(p);
    material.onBeforeCompile(p);
    flightProgramFactory.bind(p, null, spacefaceProgramSourceKey);
    if (!options.floor) assert.equal(p.flightSurface, 'steel', p.customProgramCacheKey);
    assert.strictEqual(p.uniforms.foundryOccupancy, lit.uniforms.foundryOccupancy);
    assert.match(p.fragmentShader, /vec3 sfToLight = pointLight.position - geometryPosition/);
    assert.equal(p.flightLightBlock, true, 'the standalone floor shares lights with folded steel');
    assert.ok(recipes.some(entry => entry.flightLightBlock && entry.vertexShader === p.vertexShader && entry.fragmentShader === p.fragmentShader),
      `${p.customProgramCacheKey} matches a declared program before Three resolves device lighting`);
  }
});

test('the flight bake shares numeric light declarations only with compatible lit programs', async () => {
  const { collection } = await import('../src/render/flightPrograms.generated.js');
  const recipes = flightProgramFactory.declaredPrograms();
  for (const [i, p] of recipes.entries()) {
    const lit = ['lambert', 'phong', 'physical'].includes(p.shaderID);
    assert.equal(!!collection[i].flightLightBlock, lit, p.surface ?? p.shaderType);
    assert.equal(!!p.flightLightBlock, lit);
    if (!lit) continue;
    const source = flightProgramFactory.withFlightLights(p.fragmentShader);
    assert.equal(source.match(/uniform SfFlightLights\b/g)?.length, 1);
    assert.match(source, /uniform HemisphereLight hemisphereLights/);
    assert.match(source, /uniform bool receiveShadow;/);
    assert.match(source, /#if NUM_POINT_LIGHTS > 0\s+PointLight pointLights\[ NUM_POINT_LIGHTS \];/);
    assert.doesNotMatch(source, /uniform \w+ (?:ambientLightColor|directionalLights|pointLights|spotLights)\b/);
  }
  const shader = THREE.ShaderLib.physical;
  const custom = { ...shader, shaderID: 'physical', uniforms: THREE.UniformsUtils.clone(shader.uniforms) };
  flightProgramFactory.select(custom);
  custom.fragmentShader = custom.fragmentShader.replace('#include <lights_pars_begin>', THREE.ShaderChunk.lights_pars_begin);
  flightProgramFactory.bind(custom, null, spacefaceProgramSourceKey);
  assert.equal(custom.flightLightBlock, undefined, 'a hook that owns its declarations stays on classic uniforms');
  assert.match(custom.fragmentShader, /uniform vec3 ambientLightColor;/);
});

test('plain and mapped diffuse meshes share the opening shader while retaining real tangents and maps', async t => {
  const { applyDeckShadowFilter } = await import('../src/render/arenaSets/stageDeckUtils.js');
  const texture = new THREE.Texture();
  t.after(() => texture.dispose());
  const bind = (material, layout = {}) => {
    t.after(() => material.dispose());
    const shaderID = material.isMeshPhongMaterial ? 'phong' : 'lambert';
    const shader = THREE.ShaderLib[shaderID];
    const p = { ...shader, uniforms: THREE.UniformsUtils.clone(shader.uniforms), shaderID,
      vertexNormals: true, vertexTangents: false, flatShading: false, vertexColors: material.vertexColors,
      fog: true, useFog: true, opaque: true, bumpMap: !!material.bumpMap, ...layout };
    for (const key of ['map', 'emissiveMap', 'aoMap', 'normalMap', 'roughnessMap', 'metalnessMap']) {
      p[key] = !!material[key];
      if (p[key]) p[key + 'Uv'] = 'uv';
    }
    p.normalMapTangentSpace = p.normalMap && !p.normalMapObjectSpace;
    flightProgramFactory.select(p);
    material.onBeforeCompile(p);
    flightProgramFactory.bind(p, null, spacefaceProgramSourceKey);
    assert.equal(p.flightSurface, 'diffuse');
    return p;
  };
  const maps = { aoMap: texture, emissiveMap: texture, normalMap: texture };
  const plain = bind(new THREE.MeshLambertMaterial(), { instancing: true, instancingColor: true });
  const tangent = bind(new THREE.MeshLambertMaterial(maps), { instancing: true, vertexTangents: true });
  const derivative = bind(new THREE.MeshLambertMaterial({ ...maps, vertexColors: true }), { instancing: true });
  const deck = bind(applyDeckShadowFilter(new THREE.MeshPhongMaterial({ normalMap: texture })));
  const opening = flightProgramFactory.declaredPrograms().filter(p => p.flightSurface === 'diffuse');
  assert.equal(opening.length, 1);
  for (const p of [plain, tangent, derivative, deck]) {
    const recipe = flightProgramFactory.sourceParameters(p);
    for (const key of ['vertexShader', 'fragmentShader', 'shaderType', 'vertexTangents', 'normalMap',
      'normalMapTangentSpace', 'aoMap', 'emissiveMap', 'normalMapUv', 'aoMapUv', 'emissiveMapUv']) {
      assert.ok(recipe[key], key);
      assert.equal(recipe[key], opening[0][key], key);
    }
  }
  assert.equal(plain.instancingColor, true);
  assert.equal(plain.normalMap, false);
  assert.equal(derivative.vertexColors, true);
  assert.equal(derivative.vertexTangents, false);
  assert.equal(deck.uniforms.sfDeckShadow.value, true);
  assert.equal(plain.uniforms.sfDeckShadow.value, false);
  assert.match(plain.fragmentShader, /if \(sfFlightDetail\.y > 0\.5\) \{\n#include <normal_fragment_maps>/);
  assert.match(plain.fragmentShader, /if \(sfFlightDetail\.x > 0\.5\) \{\n#include <aomap_fragment>/);
  assert.match(plain.fragmentShader, /if \(sfFlightMaps\.y > 0\.5\) \{\n#include <emissivemap_fragment>/);
  const u = plain.uniforms;
  for (const [p, ao, normal, emissive, authored] of [
    [tangent, 1, 1, 1, 1], [derivative, 1, 1, 1, 0], [deck, 0, 1, 0, 0], [plain, 0, 0, 0, 0],
  ]) {
    flightProgramFactory.bind(p, u);
    assert.deepEqual([...u.sfFlightDetail.value.slice(0, 2), u.sfFlightMaps.value[1], u.sfFlightPass.value[2]],
      [ao, normal, emissive, authored]);
  }
  for (const special of [
    bind(new THREE.MeshLambertMaterial({ bumpMap: texture })),
    bind(new THREE.MeshLambertMaterial(maps), { normalMapObjectSpace: true }),
    bind(new THREE.MeshLambertMaterial(maps), { vertexUv1s: true }),
  ]) {
    assert.ok(!special.flightNormals);
    assert.match(special.fragmentShader, /#include <normal_fragment_begin>/);
    assert.equal(flightProgramFactory.sourceParameters(special).vertexTangents, false);
  }
});

test('shared surface sources retain their layout, normals and per-material uniforms on reuse', () => {
  const resolve = (options = {}) => {
    const shader = THREE.ShaderLib.physical;
    const p = { ...shader, uniforms: THREE.UniformsUtils.clone(shader.uniforms),
      shaderID: 'physical', map: false, emissiveMap: false, roughnessMap: false,
      metalnessMap: false, fog: true, useFog: true, opaque: true, ...options };
    flightProgramFactory.select(p);
    flightProgramFactory.bind(p, null, spacefaceProgramSourceKey);
    return p;
  };
  const plain = resolve();
  const batch = resolve({ batching: true });
  const skin = resolve({ skinning: true });
  const bump = resolve({ bumpMap: true });
  const painted = resolve({ map: true });
  assert.ok(plain.flightLayout && batch.flightLayout && !skin.flightLayout);
  assert.ok(bump.fragmentShader.includes('#include <normal_fragment_maps>'), 'bump mapping stays on the native path');
  assert.ok(!bump.fragmentShader.includes('if (sfFlightDetail.y > 0.5) {\n#include <normal_fragment_maps>'));
  assert.match(batch.vertexShader, /uniform bool sfBatchTint/);
  assert.doesNotMatch(plain.vertexShader, /sfBatchTint/);
  assert.notEqual(bump.fragmentShader, plain.fragmentShader);
  assert.equal(painted.vertexShader, plain.vertexShader);
  assert.equal(painted.fragmentShader, plain.fragmentShader);
  assert.notEqual(painted.uniforms.sfFlightMaps, plain.uniforms.sfFlightMaps);
  assert.equal(painted.uniforms.sfFlightMaps.value[0], 1);
  assert.equal(plain.uniforms.sfFlightMaps.value[0], 0);
  assert.equal(painted.flightMaterialBlock, plain.flightMaterialBlock);
});

test('physical flight programs reuse the mapped view sample while lighting base and coat independently', () => {
  const programs = flightProgramFactory.declaredPrograms().filter(p => p.shaderID === 'physical' && p.surface);
  assert.ok(programs.some(p => p.surface === 'body'));
  assert.ok(programs.some(p => p.surface === 'illustrated-instance'));
  for (const { surface, fragmentShader: source } of programs) {
    // The live material hook may have inlined Three's light loop before the
    // program family was baked. Either form must initialize this value once.
    const view = source.indexOf('sfViewDfg = texture2D(');
    const viewDir = source.indexOf('vec3 geometryViewDir =');
    assert.ok(viewDir > source.indexOf('#include <lights_physical_fragment>') && viewDir < view, surface);
    assert.ok(view < source.indexOf('IncidentLight directLight;'), surface);
    assert.equal(source.match(/sfViewDfg = texture2D\(/g)?.length, 1, surface);
    assert.match(source, /sfViewDfg = texture2D\( dfgLUT, vec2\( material.roughness, saturate\( dot\( geometryNormal, geometryViewDir \) \) \) \).rg;/);
    const indirect = source.slice(source.indexOf('void computeMultiscatteringIridescence('),
      source.indexOf('vec3 BRDF_GGX_Multiscatter('));
    assert.match(indirect, /vec2 fab = sfViewDfg;/);
    assert.doesNotMatch(indirect, /texture2D\( dfgLUT/);
    assert.match(source, /vec3 EnvironmentBRDF\([^}]*texture2D\( dfgLUT, vec2\( roughness, dotNV \) \)/,
      'the independent clearcoat environment still uses its own view sample');
    const ggx = source.slice(source.indexOf('vec3 BRDF_GGX_Multiscatter('), source.indexOf('void RE_Direct_Physical('));
    assert.doesNotMatch(ggx, /\bdfgV\b|\bEss_V\b|texture2D\( dfgLUT/);
    assert.match(ggx, /textureLod\( dfgLUT, vec2\( material.roughness, dotNL \), 0.0 \)/);
    assert.match(ggx, /vec3 FssEss_V = sfViewScatter;/);
    assert.match(ggx, /float Ems_V = sfViewLoss;/);
    assert.match(ggx, /vec3 Favg = sfAverageFresnel;/);
    const direct = source.slice(source.indexOf('void RE_Direct_Physical('), source.indexOf('void RE_IndirectDiffuse_Physical('));
    const coat = direct.indexOf('if ( dotNLcc > 0.0 )');
    const skip = direct.indexOf('if ( dotNL == 0.0 ) return;');
    assert.ok(coat > 0 && coat < direct.indexOf('BRDF_GGX_Clearcoat(') && direct.indexOf('BRDF_GGX_Clearcoat(') < skip, surface);
    assert.ok(skip < direct.indexOf('BRDF_GGX_Multiscatter('), surface);
  }
});

test('Cryo shimmer returns from screen to HDR without a second effect program or a stale colour transform', () => {
  const root = new THREE.Group();
  let update;
  mountWarmIslandShimmer({ own: value => value, root, addFrame: fn => { update = fn; } },
    [{ x: 0, z: 0, warmRadius: 42 }]);
  const material = root.children[0].material;
  const p = { vertexShader: material.vertexShader, fragmentShader: material.fragmentShader,
    uniforms: material.uniforms, defines: material.defines, outputColorSpace: THREE.SRGBColorSpace };
  flightProgramFactory.select(p);
  material.onBeforeCompile(p);
  flightProgramFactory.bind(p, null, spacefaceProgramSourceKey);
  assert.equal(p.flightEffect.name, 'radiance');
  const output = p.uniforms.sfEffectOutput;
  assert.deepEqual(output.value, [1, 0]);
  update(0.25);
  assert.equal(p.uniforms.uClock.value, 0.25);
  flightProgramFactory.bind({ outputColorSpace: THREE.LinearSRGBColorSpace }, p.uniforms);
  assert.deepEqual(output.value, [0, 0]);
});

function precacheFixture() {
  const gl = { isContextLost: () => false };
  const calls = [];
  const renderer = {
    info: { programs: [] }, getContext: () => gl,
    spacefaceProgramFactory: flightProgramFactory,
    compileFlightPrograms(recipes, firstIndex) {
      assert.equal(firstIndex, this.info.programs.length);
      calls.push(recipes);
      const issued = recipes.map(() => ({
        program: {}, isReady: () => true, getUniforms() { calls.push('reflect'); },
      }));
      this.info.programs.push(...issued);
      return issued;
    },
  };
  return { renderer, calls };
}

test('the declared flight table issues once per context before decode and gates the veil through reflection', async () => {
  const render = {};
  const { renderer, calls } = precacheFixture();
  const pending = precompileFlightTable(renderer, render);
  assert.equal(precompileFlightTable(renderer, render), pending);
  assert.equal(calls.length, 1);
  assert.equal(getLoadSession(render).veil.hardGates.size, 1);
  const expected = flightProgramFactory.declaredPrograms();
  assert.ok(calls[0].length < expected.length, 'the first turn leaves room for loading and input');
  const ready = await pending;
  const batches = calls.filter(Array.isArray);
  const recipes = batches.flat();
  assert.equal(recipes.length, expected.length);
  assert.ok(recipes.length && recipes.length <= FLIGHT_PROGRAM_BUDGET);
  assert.ok(recipes.every(p => p.vertexShader && p.fragmentShader));
  assert.ok(recipes.some(p => p.surface === 'body' && p.batching));
  assert.ok(recipes.some(p => p.effect === 'radiance'));
  assert.equal(ready.size, recipes.length);
  assert.equal(calls.length, recipes.length + batches.length);
  assert.equal(getLoadSession(render).veil.hardGates.size, 0);
  renderer.info = { programs: [] };
  const restored = precompileFlightTable(renderer, render);
  assert.notEqual(restored, pending);
  await restored;
  assert.equal(calls.length, 2 * (recipes.length + batches.length));
});

test('a lost driver cannot release the flight program gate as a success', async () => {
  const render = {};
  const { renderer } = precacheFixture();
  const pending = precompileFlightTable(renderer, render);
  renderer.getContext().isContextLost = () => true;
  await assert.rejects(pending, { code: 'GPU_CONTEXT_LOST' });
  assert.equal(getLoadSession(render).veil.hardGates.size, 1);
  renderer.info = { programs: [] };
  renderer.getContext().isContextLost = () => false;
  await precompileFlightTable(renderer, render);
  assert.equal(getLoadSession(render).veil.hardGates.size, 0);
  assert.ok(!getLoadSession(render).veil.hardGateFailure);
});

// Rule (fix:folded-program-tbn): a shared program that cannot link never ends
// the load. It leaves the table and the gate still releases; only a lost
// context is fatal.
test('a declared program that cannot link leaves the table and the gate releases', async () => {
  const render = {};
  const { renderer } = precacheFixture();
  const abandoned = [];
  renderer.sfAbandonDeadProgram = program => abandoned.push(program);
  const pending = precompileFlightTable(renderer, render);
  const dead = renderer.info.programs[0];
  dead.program = null;
  const warn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args.join(' '));
  let ready;
  try { ready = await pending; } finally { console.warn = warn; }
  assert.equal(ready.has(dead), false);
  assert.equal(ready.size, renderer.info.programs.length - 1);
  assert.deepEqual(abandoned, [dead], 'no later material is handed the dead program');
  assert.equal(warnings.length, 1);
  assert.equal(getLoadSession(render).veil.hardGates.size, 0);
  assert.ok(!getLoadSession(render).veil.hardGateFailure);
});

function foldedFragment(material, table = false) {
  // Three gives Standard and Physical materials the one 'physical' program.
  const shader = THREE.ShaderLib.physical;
  const p = { ...shader, uniforms: THREE.UniformsUtils.clone(shader.uniforms),
    shaderID: 'physical', defines: { ...material.defines },
    map: !!material.map, mapUv: material.map && 'uv', normalMap: !!material.normalMap,
    normalMapTangentSpace: !!material.normalMap, normalMapUv: material.normalMap && 'uv',
    aoMap: !!material.aoMap, aoMapUv: material.aoMap && 'uv', roughnessMap: !!material.roughnessMap,
    roughnessMapUv: material.roughnessMap && 'uv', metalnessMap: !!material.metalnessMap,
    metalnessMapUv: material.metalnessMap && 'uv', vertexColors: material.vertexColors,
    opaque: !material.transparent, fog: true, useFog: material.fog,
    customProgramCacheKey: material.customProgramCacheKey() };
  flightProgramFactory.select(p);
  material.onBeforeCompile(p);
  flightProgramFactory.bind(p, null, table ? spacefaceProgramSourceKey : undefined);
  if (table) {
    assert.ok(p.flightSurface, 'the decoded geology hook is part of a baked family');
    assert.ok(p.fragmentShader.includes('sfViewDfg = texture2D('), 'live rock shading shares the view sample');
    assert.ok(flightProgramFactory.declaredPrograms().some(entry =>
      entry.surface === p.flightSurface && entry.vertexShader === p.vertexShader
        && entry.fragmentShader === p.fragmentShader), 'the declaration expands to the live source pair');
  }
  assert.ok(p.flightNormals, 'the fold owns the normal begin chunk');
  const resolve = text => text.replace(/^[ \t]*#include +<([\w./]+)>/gm, (_, name) => resolve(THREE.ShaderChunk[name] ?? ''));
  return resolve(p.fragmentShader);
}

// Every use of `tbn` inside main() sits in the block that declares it, or a
// block nested in that one. Three's own chunk declares it at function scope.
function tbnScopeErrors(fragment) {
  const body = fragment.slice(fragment.indexOf('void main()'));
  const errors = [];
  const open = [];
  let declared = null;
  for (const token of body.matchAll(/[{}]|\bmat3\s+tbn\b|\btbn\b/g)) {
    if (token[0] === '{') open.push(token.index);
    else if (token[0] === '}') {
      if (open.pop() === declared) declared = null;
    } else if (token[0].startsWith('mat3')) declared = open.at(-1);
    else if (declared === null || !open.includes(declared)) errors.push(body.slice(token.index - 80, token.index + 20));
  }
  return errors;
}

test('rock materials that carry their own normal map chunk fold into programs that declare tbn where they read it', async () => {
  // The live producers: the common rock body and the optic stone cell, both on
  // configureCommonRockPbr, which inlines a geology-gain <normal_fragment_maps>.
  // Unmatched by a baked family, the fold once declared tbn one block deeper
  // (ERROR: 'tbn' : undeclared identifier on the player's GPU, round 1 Swarm).
  await preloadRockSurfaceLibrary({ initTexture() {} }, { loadTexture: async () => new THREE.Texture() });
  const rock = createVisualFactory().build({ id: 7, type: 'asteroid', radius: 12, data: { typeId: 'ast_common_rock' } });
  const materials = [rock.userData.asteroidInstanceBody.material, opticCellBodyMaterial('stone', 2)];
  for (const material of materials) {
    assert.equal(material.userData.spacefacePbrAttribute, 'sfGeologyPbr', 'the geology rock program');
    const fragment = foldedFragment(material);
    assert.match(fragment, /mapN\.xy \*= normalScale \* vSfGeologyPbr\.a;\s*normal = normalize\( tbn \* mapN \)/);
    assert.deepEqual(tbnScopeErrors(fragment), [], material.name);
    assert.deepEqual(tbnScopeErrors(foldedFragment(material, true)), [], material.name);
  }
  assert.deepEqual(tbnScopeErrors(foldedFragment(new THREE.MeshStandardMaterial({ normalMap: new THREE.Texture() }))), []);
});

test('a shared program that fails under live draws switches their materials to Three\'s own program', () => {
  const dead = { name: 'flight', cacheKey: 'dead' };
  const properties = new WeakMap();
  const abandoned = [];
  const renderer = { properties, sfAbandonDeadProgram: program => abandoned.push(program) };
  const shared = new THREE.MeshStandardMaterial();
  const other = new THREE.MeshStandardMaterial();
  properties.set(shared, { programs: new Map([['k', dead]]) });
  properties.set(other, { currentProgram: {} });
  const scene = new THREE.Scene();
  const group = new THREE.Group();
  group.add(new THREE.Mesh(new THREE.BoxGeometry(), shared), new THREE.Mesh(new THREE.BoxGeometry(), shared));
  scene.add(group, new THREE.Mesh(new THREE.BoxGeometry(), other));
  const version = shared.version;
  const warn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args.join(' '));
  let draws;
  try {
    draws = fallBackFromFailedProgram(renderer, dead, [scene]);
    fallBackFromFailedProgram(renderer, dead, [scene]);
  } finally { console.warn = warn; }
  assert.equal(draws.length, 2);
  assert.equal(shared.defines[STOCK_PROGRAM_DEFINE], '');
  assert.ok(shared.version > version, 'the next draw builds a new program');
  assert.equal(other.defines?.[STOCK_PROGRAM_DEFINE], undefined);
  assert.deepEqual(abandoned, [dead]);
  assert.equal(warnings.length, 1, 'reported once');

  // The marked material is Three's ordinary program from here on.
  const shader = THREE.ShaderLib.standard;
  const p = { ...shader, uniforms: THREE.UniformsUtils.clone(shader.uniforms), shaderID: 'standard',
    defines: shared.defines, customProgramCacheKey: shared.customProgramCacheKey() };
  flightProgramFactory.select(p);
  flightProgramFactory.bind(p);
  assert.equal(p.flightStock, true);
  assert.equal(p.flightLightBlock, undefined);
  assert.equal(p.fragmentShader, shader.fragmentShader);
  assert.equal(p.uniforms.sfFlightMaps, undefined);
  assert.equal(flightProgramFactory.sourceParameters(p), p);
});

test('a shared program that fails during the load falls back behind the veil and the load completes', async () => {
  const fixture = loadFixture();
  const scene = new THREE.Scene();
  const material = new THREE.MeshStandardMaterial();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
  const compile = fixture.renderer.compile;
  fixture.renderer.compile = function (view, ...rest) {
    view.traverse(draw => this.properties.set(draw.material, { programs: new Map([['k', fixture.program]]) }));
    return compile.call(this, view, ...rest);
  };
  fixture.renderer.compile.collectsPrograms = true;
  // The flight renderer always holds its declared table; live draws bind against it.
  Object.assign(fixture.renderer, { spacefaceProgramFactory: { declaredPrograms: () => [] },
    compileFlightPrograms: () => [] });
  await precompileFlightTable(fixture.renderer, {});
  fixture.program.program = null;
  const warn = console.warn;
  console.warn = () => {};
  let receipt;
  try {
    receipt = await prepareFlightPrograms(fixture.renderer, 'flight', {}, scene, [scene], {
      upload() { fixture.release(); return {}; },
    });
  } finally { console.warn = warn; }
  assert.equal(receipt.fallbacks, 1);
  assert.equal(material.defines[STOCK_PROGRAM_DEFINE], '');
});

test('shared rocks bind once per layout and retain instance colour and deformation variants', () => {
  const scene = new THREE.Scene();
  scene.visible = false;
  const rock = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const pool = new THREE.InstancedMesh(rock.geometry, rock.material, 100);
  const colored = new THREE.InstancedMesh(rock.geometry, rock.material, 1);
  colored.setColorAt(0, new THREE.Color(0x503322));
  const skinned = new THREE.SkinnedMesh(rock.geometry, rock.material);
  scene.add(rock, pool, colored, skinned);
  for (let i = 0; i < 100; i++) scene.add(rock.clone());
  const bindings = flightBindings([scene, rock, pool]);
  assert.equal(bindings.draws.length, 4);
  assert.equal(bindings.materials, 1);
  assert.equal(pool.parent, scene);
  assert.equal(scene.visible, false);
});

function loadFixture() {
  const bindings = [];
  const renderer = {
    domElement: new EventTarget(), info: { programs: [] },
    properties: new WeakMap(), extensions: { get: () => ({}) },
    getContext: () => gl, getRenderTarget: () => target, setRenderTarget: value => { target = value; },
    compileAsync() { throw new Error('expected the KHR route'); },
    compile(view, camera, lights, selected) {
      calls.push(['issue', target, lights]);
      const materials = new Set();
      view.traverse(draw => {
        bindings.push(draw);
        materials.add(draw.material);
        selected.add(program);
      });
      renderer.info.programs.push(program);
      return materials;
    },
  };
  const gl = { isContextLost: () => false };
  const calls = [];
  let target = 'screen', ready = false;
  const program = { program: {}, isReady: () => ready, getUniforms() {
    assert.equal(ready, true);
    calls.push(['reflect']);
  } };
  renderer.compile.collectsPrograms = true;
  return { renderer, calls, bindings, program, release() { ready = true; } };
}

test('one real-target issue overlaps uploads, then reflects a shared program after completion', async () => {
  const fixture = loadFixture();
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(), new THREE.Mesh());
  const receipt = await prepareFlightPrograms(fixture.renderer, 'flight', {}, scene, [scene], {
    upload() {
      assert.equal(fixture.renderer.getRenderTarget(), 'screen');
      fixture.calls.push(['upload']);
      fixture.release();
      return { textures: 3 };
    },
  });
  assert.deepEqual(fixture.calls, [['issue', 'flight', scene], ['upload'], ['reflect']]);
  assert.equal(receipt.table, 1);
  assert.equal(receipt.bindings, 2);
  assert.equal(receipt.buffers.textures, 3);
});

test('a lost context cannot certify a pending load', async () => {
  const { renderer } = loadFixture();
  await assert.rejects(prepareFlightPrograms(renderer, 'flight', {}, new THREE.Scene(), [new THREE.Mesh()], {
    upload() { renderer.domElement.dispatchEvent(new Event('webglcontextlost')); },
  }), error => error.code === 'GPU_CONTEXT_LOST');
});

test('the current picture is touched before pool leaves and never reads the previous sector plan', async () => {
  const fixture = loadFixture();
  fixture.release();
  const state = { mode: 'loading', run: { kind: 'adventure' }, render: {} };
  const scene = new THREE.Scene();
  const picture = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const reserve = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  scene.add(reserve, picture);
  const owner = { state, _shadowDepthEnabled: () => false, _shadowDepthLight: () => null,
    _renderGraph: { sceneTarget: 'flight' } };
  const seen = [];
  const cook = createFlightCook(owner, { state, scene, cam: { obj: {} }, renderer: fixture.renderer,
    captureLiveSectorCookStale: () => () => false, rendererGenerationIsActive: () => true,
    mintTouchDrawableSession: () => ({}), warmOpeningShadowPipelines: () => ({}),
    touchExactTargetSubjects(group) {
      seen.push(...group);
      return { drawnLeafIds: group.map(mesh => mesh.id) };
    },
  });
  getLoadSession(state).picture.plan = { compileSubjects: [reserve] };
  const receipt = await cook.submit({
    complete: true, firstPlayablePipelineSet: { complete: true, openingProgramKeys: [{ key: 'basic' }] },
    drawLeaves: [{ id: picture.id }], compileSubjects: [picture],
    programCompileSubjects: [{ programKey: 'basic', leafId: picture.id }],
    pooledResourceSubjects: [picture, reserve],
  });
  const finishes = fixture.bindings.filter(mesh => mesh.material.customProgramCacheKey().split('|').includes('sf-body-surface-v2'));
  assert.ok(finishes.some(mesh => mesh.isBatchedMesh));
  assert.ok(finishes.some(mesh => mesh.isInstancedMesh));
  const wormhole = fixture.bindings.find(mesh => mesh.name === 'SF_Precompile_L5b_Wormhole');
  assert.ok(wormhole?.material.uniforms.uL1, 'the exact Adventure target warms the late background lens');
  assert.equal(scene.getObjectByName(wormhole.name), undefined);
  assert.deepEqual(seen.map(mesh => mesh.id), [picture.id, reserve.id],
    'future crowd finishes compile on the live target without synthetic uploads or touches');
  assert.equal(receipt.result.touched, 2);
  assert.equal(receipt.programTable.table, 1);
});

test('the post-opening gate joins late publishers without compiling the scene again', async () => {
  const render = {};
  const state = { mode: 'loading', render };
  const load = getLoadSession(state);
  const calls = [];
  const cook = createFlightCook({}, { state, captureLiveSectorCookStale: () => () => false,
  });
  let release;
  const publication = new Promise(resolve => { release = resolve; });
  const done = cook.finish([publication.then(() => calls.push('attached'))]);
  assert.equal(cook.finish(), done);
  await Promise.resolve();
  assert.deepEqual(calls, []);
  release();
  await done;
  assert.equal(load.promises.postOpeningPipelines, done);
  assert.deepEqual(calls, ['attached']);
});

test('serial loading flushes asynchronously and disables pacing at reveal', async () => {
  let hidden = true, flushes = 0;
  const gl = { flush() { flushes++; }, finish() { assert.fail('synchronous GPU wait'); } };
  const renderer = { getContext: () => gl, userData: { spacefaceHiddenLinkWindow: () => hidden } };
  const pace = makeGpuQueuePacer(renderer);
  await pace();
  hidden = false;
  assert.equal(makeGpuQueuePacer(renderer), null);
  await pace();
  assert.equal(flushes, 1);
});

test('writeMaterialBlock refreshes neutral placeholder map flags on the same binding without a version bump', async () => {
  const { canonicalizeAuthoredProgramState } = await import('../src/render/programCanon.js');
  const material = new THREE.MeshStandardMaterial();
  canonicalizeAuthoredProgramState(new THREE.Mesh(new THREE.BoxGeometry(), material));
  const slots = ['map', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'normalMap'];
  for (const slot of slots) {
    assert.ok(material[slot], `${slot} has a canonical placeholder`);
    assert.equal(material[slot].isSpacefaceNeutralMap, true, `${slot} is neutral`);
  }
  const shader = THREE.ShaderLib.physical;
  const p = { ...shader, uniforms: THREE.UniformsUtils.clone(shader.uniforms),
    shaderID: 'physical', map: true, mapUv: 'uv', emissiveMap: true, emissiveMapUv: 'uv',
    roughnessMap: true, roughnessMapUv: 'uv', metalnessMap: true, metalnessMapUv: 'uv',
    aoMap: true, aoMapUv: 'uv', normalMap: true, normalMapUv: 'uv',
    opaque: !material.transparent, fog: true, useFog: material.fog, premultipliedAlpha: material.premultipliedAlpha,
    customProgramCacheKey: material.customProgramCacheKey() };
  flightProgramFactory.select(p);
  material.onBeforeCompile(p);
  flightProgramFactory.bind(p, null, spacefaceProgramSourceKey);
  const data = new Float32Array(64);
  const block = { data, ints: new Int32Array(data.buffer) };
  flightProgramFactory.writeMaterialBlock(block, material, p.uniforms);
  assert.deepEqual(Array.from(data.slice(4, 10)), [0, 0, 0, 0, 0, 0]);
  const version = material.version;
  material.map = new THREE.Texture();
  material.normalMap = new THREE.Texture();
  assert.equal(material.version, version);
  flightProgramFactory.writeMaterialBlock(block, material, p.uniforms);
  assert.deepEqual(Array.from(data.slice(4, 10)), [1, 0, 0, 0, 0, 1]);
  const snapshot = Array.from(data);
  assert.equal(flightProgramFactory.writeMaterialBlock(block, material, p.uniforms), false);
  assert.deepEqual(Array.from(data), snapshot);
});
