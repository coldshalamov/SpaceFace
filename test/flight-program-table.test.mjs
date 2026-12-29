import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// Source identities include the expanded Three shader chunks. Use the
// player's build even when running this file directly with node --test.
import '../scripts/test-kit/register.mjs';
const THREE = await import('three');

test('the shared shader rejects two branch-local declarations feeding one projected position', async () => {
  const { buildSurfaces } = await import('../scripts/engine/flight-programs.mjs');
  const layer = body => ({
    shaderID: 'physical',
    vertexShader: `uniform vec2 uParallaxWorldFocus;
      void main() {
        ${body}
        gl_Position = vec4(shift, 0.0, 1.0);
      }`,
    fragmentShader: 'void main() {\n gl_FragColor = vec4(1.0);\n}',
  });
  const still = layer('vec2 shift = uParallaxWorldFocus;');
  // Both inputs compile alone. If the two initializers land in different
  // branches, neither declaration remains in scope below them.
  const lost = layer('vec2 shift = -uParallaxWorldFocus;');
  assert.throws(() => buildSurfaces([still, lost]), /parallax: shift is read outside its block/);
  const moving = layer('vec2 shift = uParallaxWorldFocus;\nshift *= 2.0;');
  const [surface] = buildSurfaces([still, moving]);
  assert.equal(surface.keys.length, 2);
  assert.ok(surface.vertexShader.includes('shift *= 2.0;'));
});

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

test('the first warhead and cold release share a linked program with the travelling front', async t => {
  const { createFlipbookMaterial, FLIPBOOK_SHEETS } = await import('../src/render/combat/flipbookSprites.js');
  const { effects } = await import('../src/render/flightPrograms.generated.js');
  const { effectKey } = await import('../scripts/engine/flight-programs.mjs');
  const family = effects.find(f => f.name === 'rupture');
  for (const id of Object.keys(FLIPBOOK_SHEETS).filter(id => FLIPBOOK_SHEETS[id].blend)) {
    const m = createFlipbookMaterial(id, new THREE.Texture(), new THREE.Texture());
    t.after(() => m.dispose());
    const key = effectKey(m.vertexShader, m.fragmentShader, m.defines);
    assert.ok(family.keys.includes(key), id);
  }
});

test('only the cloud computes first-occupied depth, the shock and flash keep their mesh depth', async t => {
  const { createTransientVfxMaterial } = await import('../src/render/combat/transientVfxMaterials.js');
  const { effects } = await import('../src/render/flightPrograms.generated.js');
  const { effectKey } = await import('../scripts/engine/flight-programs.mjs');
  for (const kind of ['smoke', 'combustion', 'glow', 'ring']) {
    const m = createTransientVfxMaterial(kind, 1);
    t.after(() => m.dispose());
    const id = effectKey(m.vertexShader, m.fragmentShader, m.defines);
    const family = effects.find(effect => effect.keys.includes(id));
    const shader = family?.fragmentShader ?? m.fragmentShader;
    if (kind === 'ring' || kind === 'glow') {
      assert.ok(family, kind + ' should be in the flight table');
      assert.doesNotMatch(shader, /gl_FragDepth|sampler3D/);
    } else {
      assert.match(shader, /gl_FragDepth\s*=/);
      assert.doesNotMatch(shader, /sfEventPressureLocal|sfEventSurface/);
    }
  }
});

test('the Rope is ready before the first latch, not compiled by it', async () => {
  const { createMasslineRopeMaterial } = await import('../src/render/masslineRope.js');
  const { effects } = await import('../src/render/flightPrograms.generated.js');
  const { effectKey } = await import('../scripts/engine/flight-programs.mjs');
  const rope = createMasslineRopeMaterial();
  const key = effectKey(rope.vertexShader, rope.fragmentShader, rope.defines);
  assert.ok(effects.some(effect => effect.keys.includes(key)),
    'the first Rope of a run would be invisible while its shader builds: run node scripts/engine/world-stills.mjs programs --bake');
  rope.dispose();
});

test("the Lagrange well and Cryo shelf are ready when the room opens", async () => {
  const { createSpaceArenaPrecompileGroup } = await import('../src/render/arenaSets/spaceArenaKit.js');
  const { effects } = await import('../src/render/flightPrograms.generated.js');
  const { effectKey } = await import('../scripts/engine/flight-programs.mjs');
  const group = createSpaceArenaPrecompileGroup();
  for (const name of ['SF_Precompile_LagrangeWell', 'SF_Precompile_LagrangeWrecks',
    'SF_Precompile_CryoIce', 'SF_Precompile_CryoConvoy', 'SF_Precompile_CryoCathedral']) {
    const { material } = group.getObjectByName(name);
    const key = effectKey(material.vertexShader, material.fragmentShader, material.defines);
    assert.ok(effects.some(effect => effect.keys.includes(key)), name + ': run node scripts/engine/world-stills.mjs programs --bake');
  }
});

test('the flight table includes trail, skid, well and rib effects', async () => {
  const { collection, effects } = await import('../src/render/flightPrograms.generated.js');
  const sources = new Map(effects.map(effect => [effect.name, effect.vertexShader]));
  for (const p of collection) if (p.vertexShader) sources.set(p.name ?? p.surface ?? p.vertexShader.slice(0, 40), p.vertexShader);
  for (const field of ['aTrailColor', 'aSkid', 'aWell', 'aRib']) {
    assert.ok([...sources.values()].some(v => v?.includes(field)), field + ' must ship in the flight table');
  }
});

test('linked flight layouts fit 16 vertex inputs and leave two texture units free', async () => {
  const { createCaptureRenderer } = await import('../scripts/engine/flight-programs.mjs');
  const { readSamplers, vertexSlots } = await import('./helpers/glsl-samplers.mjs');
  const read = new Set();
  for (const id of ['desktop', 'phone']) {
    const { renderer, gl } = createCaptureRenderer(THREE, FLIGHT_CAPABILITY_PROFILES[id], flightProgramFactory);
    const sources = new WeakMap();
    let stages;
    const { shaderSource, attachShader } = gl;
    gl.shaderSource = (shader, source) => { sources.set(shader, source); shaderSource(shader, source); };
    gl.attachShader = (program, shader) => { stages.push(sources.get(shader)); attachShader(program, shader); };
    flightProgramFactory.declaredPrograms(id).forEach((recipe, index) => {
      stages = [];
      renderer.compileFlightPrograms([recipe], index);
      assert.equal(stages.length, 2);
      const samplers = stages.flatMap(readSamplers);
      for (const name of samplers) read.add(name);
      const name = recipe.effect || recipe.surface || recipe.shaderID || 'program ' + index;
      const slots = vertexSlots(stages[0]);
      assert.ok(slots <= 16, `${id} ${name} binds ${slots} of 16 vertex inputs`);
      assert.ok(samplers.length <= 14, `${id} ${name} binds ${samplers.length} of 16 pictures: ${samplers.join(' ')}`);
    });
  }
  // The count holds everything a live hall adds to a hull, not the bare material.
  for (const name of ['foundryLayers', 'foundryEvent', 'spotShadowMap[0]', 'envMap', 'dfgLUT', 'sfOrmMap',
    'sfStencilMap', 'sfWearMap', 'batchingTexture', 'batchingFinishTexture']) assert.ok(read.has(name), name + ' was not counted');
});

test('multi-draw links each paired crowd finish once while keeping both live input paths', async () => {
  const { createCaptureRenderer } = await import('../scripts/engine/flight-programs.mjs');
  const { readSamplers, vertexSlots } = await import('./helpers/glsl-samplers.mjs');
  const names = ['illustrated-instance', 'body-instance', 'triplanar-instance'];
  for (const profile of [FLIGHT_CAPABILITY_PROFILES.desktop, FLIGHT_CAPABILITY_PROFILES.phone]) {
    const { renderer, state } = createCaptureRenderer(THREE, profile, flightProgramFactory);
    // Pass the real context to the factory as in play. The bake's wrapper
    // deliberately inventories the two source layouts separately.
    renderer.spacefaceProgramFactory = flightProgramFactory;
    const rows = flightProgramFactory.declaredPrograms(renderer).filter(p => names.includes(p.surface));
    const programs = renderer.compileFlightPrograms(rows);
    assert.equal(state.links, names.length);
    for (const name of names) {
      const layouts = programs.filter((_, i) => rows[i].surface === name);
      assert.equal(layouts.length, profile.multiDraw ? 2 : 1);
      assert.equal(new Set(layouts).size, 1, name);
      assert.equal(layouts[0].spacefaceCrowd, profile.multiDraw);
    }
    for (const { vertex, fragment } of state.sources.values()) {
      assert.ok(vertexSlots(vertex) <= 16);
      assert.ok(readSamplers(vertex).length + readSamplers(fragment).length <= 14);
      if (profile.multiDraw) {
        assert.match(vertex, /sfCrowdMatrix = getBatchingMatrix\(float\(body\)\)/);
        assert.match(vertex, /sfCrowdMatrix = instanceMatrix/);
        // ANGLE's D3D translator warned on two early returns even though
        // the inline and texture paths both assigned their result.
        assert.doesNotMatch(vertex, /if \( sfBatchInline \) return/);
        assert.match(vertex, /pose = sfBatchPose\[int\(i\)\];[\s\S]*?pose = mat4\( v1, v2, v3, v4 \);[\s\S]*?return pose;/);
        assert.match(vertex, /id = float\( sfBatchIds\[i\] \);[\s\S]*?id = float\( texelFetch\( batchingIdTexture,[\s\S]*?return id;/);
        assert.ok(readSamplers(vertex).includes('batchingFinishTexture'));
      } else {
        assert.doesNotMatch(vertex, /sfCrowdMatrix/);
        assert.ok(!readSamplers(vertex).includes('batchingFinishTexture'));
      }
    }
  }
});

test('a loose mineral and both crowd layouts use one desktop program, with the mobile path intact', async () => {
  const { createCaptureRenderer } = await import('../scripts/engine/flight-programs.mjs');
  for (const profile of [FLIGHT_CAPABILITY_PROFILES.desktop, FLIGHT_CAPABILITY_PROFILES.phone]) {
    const { renderer, state } = createCaptureRenderer(THREE, profile, flightProgramFactory);
    renderer.spacefaceProgramFactory = flightProgramFactory;
    const recipes = flightProgramFactory.declaredPrograms(renderer).filter(p => p.surface?.startsWith('triplanar'));
    const programs = renderer.compileFlightPrograms(recipes);
    assert.equal(recipes.length, profile.multiDraw ? 3 : 2);
    assert.equal(new Set(programs).size, profile.multiDraw ? 1 : 2);
    if (profile.multiDraw) {
      const [{ vertex }] = state.sources.values();
      assert.match(vertex, /vBodyFinish = vec4\(sfPlowRim, 0.0, sfAuthoredEnv, 0.0\)/);
      assert.match(vertex, /vBodyPaint = sfBodyPaint/);
      assert.match(vertex, /vBodyPaint = texelFetch/);
    }
  }
});

test('rock reflections address the same cube face at both packed roughness levels', () => {
  const rows = flightProgramFactory.declaredPrograms()
    .filter(p => p.surface === 'illustrated' || p.surface?.startsWith('triplanar'));
  assert.ok(rows.some(p => p.surface === 'illustrated') && rows.some(p => p.surface === 'triplanar-instance'));
  for (const { fragmentShader: source } of rows) {
    assert.equal(source.match(/vec4 faceUv =/g)?.length, 1);
    assert.match(source, /bilinearCubeUV\( envMap, faceUv, mipInt \)/);
    assert.match(source, /bilinearCubeUV\( envMap, faceUv, mipInt \+ 1.0 \)/);
    assert.match(source, /mix\( color0, color1, mipF \)/);
    const curve = THREE.ShaderChunk.cube_uv_reflection_fragment.split('float roughnessToMip')[1].split('vec4 textureCubeUV')[0];
    assert.ok(source.includes(curve));
  }
});

test('the direct pilot shares each hull program without duplicating the hall light or dropping joint motion', () => {
  const programs = flightProgramFactory.declaredPrograms();
  for (const family of ['basic', 'body', 'illustrated']) {
    const matches = programs.filter(p => p.surface === family);
    // A family with a cut material declares a second program off the same source.
    assert.equal(new Set(matches.map(p => p.vertexShader + p.fragmentShader)).size, 1, family);
    const [{ vertexShader, fragmentShader }] = matches;
    if (family !== 'basic') {
      assert.equal(vertexShader.match(/vec3 foundryLightAt\(/g)?.length, 1, family);
      assert.equal(vertexShader.match(/vec3 foundryEventAt\(/g)?.length, 1, family);
      assert.match(vertexShader, /vBreakPosition = \(sfBreakFrame \*/);
      assert.match(fragmentShader, /if \(sfBreakTier > .5\) outgoingLight = sfBreach\(outgoingLight\)/);
    }
    if (family !== 'illustrated') {
      assert.match(vertexShader.slice(0, vertexShader.indexOf('void main()')), /int sfSlot;/);
      assert.match(vertexShader, /sfSlot = int\(sfGunJoint.x\)/);
      assert.match(vertexShader, /transformed \+= uGunKick\[sfSlot\]/);
    }
  }
});

test('plasma trails share one shader body and the longest array without losing any spine selection', async t => {
  const { createPlasmaRibbonMaterial, STATION_COUNT } = await import('../src/render/thruster/ribbon/plasmaRibbons.js');
  const { buildEffects, effectKey, createHeadlessContext } = await import('../scripts/engine/flight-programs.mjs');
  const materials = [16, 40, STATION_COUNT].map(stations => createPlasmaRibbonMaterial(THREE, { stations }));
  t.after(() => materials.forEach(material => material.dispose()));
  const recipes = materials.map(({ uniforms, vertexShader, fragmentShader, defines }) =>
    ({ uniforms: Object.keys(uniforms), vertexShader, fragmentShader, defines }));
  const [ribbon] = buildEffects(recipes);
  assert.deepEqual(ribbon.keys, recipes.map(p => effectKey(p.vertexShader, p.fragmentShader, p.defines)).sort());
  assert.ok(ribbon.vertexShader.includes('uniform highp vec4 uCenters[' + STATION_COUNT + '];'));
  assert.ok(!ribbon.vertexShader.includes('uCenters[SF_SPINE_STATIONS]'));
  for (const stage of ['vertexShader', 'fragmentShader']) {
    assert.equal(ribbon[stage].match(/void sf\d+_main\(/g)?.length, 1);
    assert.deepEqual(ribbon[stage].match(/sf\d+_main\(\);/g), ['sf0_main();']);
    assert.doesNotMatch(ribbon[stage], /sfEffectMode ==/);
    // A future body that actually computes with the authored length cannot share.
    const [specialized] = buildEffects(recipes.map(p => ({
      ...p, [stage]: 'const float stations = float(SF_SPINE_STATIONS);\n' + p[stage],
    })));
    assert.equal(specialized[stage].match(/void sf\d+_main\(/g)?.length, 3);
  }
  // A reordered vertex interface needs its matching fragment inputs even
  // when the fragment sources are identical.
  const [reordered] = buildEffects(recipes.map((p, i) => i ? p : {
    ...p, vertexShader: p.vertexShader.replace(/varying float (vAxial|vLife);/g,
      (_, id) => id === 'vAxial' ? 'varying float vLife;' : 'varying float vAxial;'),
  }));
  assert.equal(reordered.fragmentShader.match(/void sf\d+_main\(/g)?.length, 2);

  // Simulate a driver that drops the unused sfEffectMode. Three must still
  // upload live center and station counts for every material on the one link.
  const { canvas, gl } = createHeadlessContext(FLIGHT_CAPABILITY_PROFILES.desktop);
  const counts = {}, draws = [];
  gl.getActiveUniform = (_, i) => ({ name: ['uStationCount', 'uCenterCount'][i], type: 0x1406, size: 1 });
  gl.uniform1f = (key, value) => { counts[key] = value; };
  gl.drawElements = () => draws.push([counts.uStationCount, counts.uCenterCount]);
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl });
  renderer.spacefaceProgramFactory = createFlightProgramFactory({ effects: [ribbon] });
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera();
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), materials[0]);
  t.after(() => { mesh.geometry.dispose(); renderer.dispose(); });
  mesh.frustumCulled = false;
  scene.add(mesh);
  for (const material of materials) {
    mesh.material = material;
    material.uniforms.uStationCount.value = material.defines.SF_SPINE_STATIONS;
    material.uniforms.uCenterCount.value = material.uniforms.uStationCount.value - 1;
    renderer.render(scene, camera);
  }
  assert.deepEqual(draws, [[16, 15], [40, 39], [STATION_COUNT, STATION_COUNT - 1]]);
  assert.equal(renderer.info.programs.length, 1);
});

test('direct and pooled shields select their own inputs for one shared shell response', async t => {
  const { buildEffects, effectKey } = await import('../scripts/engine/flight-programs.mjs');
  const { createShieldBubble } = await import('../src/render/ships/shipKit.js');
  const { createShipAuxPool } = await import('../src/render/shipEffectPools.js');
  const direct = createShieldBubble().material, pool = createShipAuxPool(new THREE.Scene());
  t.after(() => {
    direct.dispose();
    pool.shield.mesh.geometry.dispose();
    for (const batch of [pool.shield, pool.nav]) { batch.mesh.dispose(); batch.material.dispose(); }
  });
  const recipes = [direct, pool.shield.material].map(({ uniforms, vertexShader, fragmentShader, defines }) =>
    ({ uniforms: Object.keys(uniforms), vertexShader, fragmentShader, defines }));
  const [shield] = buildEffects(recipes);
  const keys = recipes.map(p => effectKey(p.vertexShader, p.fragmentShader, p.defines));
  assert.deepEqual(shield.keys, [...keys].sort());
  assert.match(shield.vertexShader, /if \(sfEffectMode == 0\) sf0_main\(\);/);
  assert.equal(shield.fragmentShader.match(/vec4 sf\d+_sfShieldShellResponse\(/g)?.length, 1);
  const pick = (a, b) => '(sfEffectMode == 0 ? ' + (keys[0] === shield.keys[0] ? a + ' : ' + b : b + ' : ' + a) + ')';
  for (const [a, b] of [['uColor', 'sfV_vec3_2'], ['sfV_vec3_2', 'sfV_vec3_3'],
    ['uFlash', 'sfV_float_0'], ['uBase', 'sfV_float_1'], ...[0, 1, 2, 3].map(i => ['uHit' + i, 'sfV_vec4_' + i])]) {
    assert.ok(shield.fragmentShader.includes(pick(a, b)), a);
  }
  // Even a single different contact term must retain both authored paths.
  const [changed] = buildEffects([recipes[0], { ...recipes[1],
    fragmentShader: recipes[1].fragmentShader.replace('sfShieldContact(N, vHit0)', 'sfShieldContact(N, vHit1)'),
  }]);
  assert.equal(changed.fragmentShader.match(/vec4 sf\d+_sfShieldShellResponse\(/g)?.length, 2);
});

const {
  flightProgramFactory, flightBindings, FLIGHT_PROGRAM_BUDGET, STOCK_PROGRAM_DEFINE,
  FLIGHT_CAPABILITY_PROFILES, FLIGHT_PROGRAM_TABLE_ABI, FLIGHT_PROGRAM_FINGERPRINT,
  flightProgramLookup, resolveFlightCapabilityProfile, createFlightProgramFactory,
} = await import('../src/render/programTable.js');
const { fallBackFromFailedProgram, precompileFlightTable, prepareFlightPrograms, compileOpeningProgramTable } = await import('../src/render/pipelineReadiness.js');
const { captureGpuResidencyPass, stampGeometryGpuResident } = await import('../src/render/residencyManager.js');
const { bindResidencyDevice } = await import('../src/render/contextResourceLifecycle.js');
const { createResidencyPlanTable } = await import('../src/render/residency/planTable.js');
const { preloadRockSurfaceLibrary } = await import('../src/render/rockSurfaceLibrary.js');
const { asteroidLeafResources, createVisualFactory } = await import('../src/render/visualFactory.js');
const { opticCellBodyMaterial } = await import('../src/render/opticCellPresentation.js');
const { makeGpuQueuePacer } = await import('../src/render/gpuQueuePace.js');
const { createFlightCook } = await import('../src/render/flightCook.js');
const { createCryoSet } = await import('../src/render/arenaSets/cryoSet.js');
const { createFoundryStoredLight, makeFoundryStoredLightMaterial } = await import('../src/render/arenaSets/foundryStoredLightMaterial.js');
const { spacefaceProgramSourceKey } = await import('../vendor/three.module.js');
const { getLoadSession, createLoadRequirement } = await import('../src/core/loadSession.js');

test('the first burn has the fitted discharge channel, collar and swept jet in the flight table', async t => {
  const { PlasmaStreamSystem } = await import('../src/render/thruster/systems/plasmaStream.js');
  const stream = new PlasmaStreamSystem(THREE);
  stream.attach(new THREE.Scene());
  t.after(() => stream.dispose());
  const { createCaptureRenderer, lightingScene } = await import('../scripts/engine/flight-programs.mjs');
  const draws = [
    [stream._throat, 'effect'], [stream._forge.mesh, 'effect'],
    [stream._ribbons.mesh, 'inline'], [stream._contrail.mesh, 'inline'],
  ];
  for (const [mesh, kind] of draws) {
    const { vertexShader, fragmentShader, defines } = mesh.material;
    const entry = flightProgramLookup({ vertexShader, fragmentShader, defines,
      instancing: !!mesh.isInstancedMesh, outputColorSpace: THREE.LinearSRGBColorSpace }, spacefaceProgramSourceKey);
    assert.equal(entry?.kind, kind);
    assert.ok(!entry.missing, (mesh.name || 'drive shader') + ' missing on first thrust');
  }
  // A lookup alone can miss a layout mismatch. Count actual GL links when
  // Three sees the live mesh with its instance attributes and history block.
  for (const name of ['desktop', 'phone']) {
    const profile = resolveFlightCapabilityProfile(name);
    const { renderer, state } = createCaptureRenderer(THREE, profile, flightProgramFactory);
    const target = new THREE.WebGLRenderTarget(4, 4);
    t.after(() => { target.dispose(); renderer.dispose(); });
    renderer.compileFlightPrograms(flightProgramFactory.declaredPrograms(profile));
    const { scene, camera } = lightingScene(THREE, profile);
    renderer.setRenderTarget(target);
    const linked = state.links;
    assert.ok(linked > 0);
    for (const [mesh] of draws) {
      mesh.visible = true;
      scene.add(mesh);
    }
    renderer.compile(scene, camera);
    assert.equal(state.links, linked, name + ' linked an exhaust program during play');
  }
});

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
      assert.equal(p.flightProgramMiss, undefined, 'declared inline program is not a missing recipe');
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
  for (const options of [{ floor: true }, { floor: true, floorLightResponse: 0.35 }, { wornSteel }, { wornSteel, instanceTint: true }]) {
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

test('physical meshes on the native vertex layout never inherit the yard or bomb branches', () => {
  const shader = THREE.ShaderLib.physical;
  // Cracked Moon, looking back past the vent. Three supplies morph normals
  // and two position targets here, without an instance matrix or vertex tint.
  const shapes = [
    { morphTargets:true, morphNormals:true, morphTargetsCount:2, morphTextureStride:2, vertexTangents:true },
    { skinning:true }, { instancingMorph:true, instancing:true },
    { vertexUv1s:true }, { vertexUv2s:true }, { vertexUv3s:true },
  ];
  for (const shape of [...shapes, {}]) {
    const p = { ...shader, uniforms:THREE.UniformsUtils.clone(shader.uniforms),
      shaderID:'physical', map:false, normalMap:false, alphaTest:false, opaque:true, ...shape };
    flightProgramFactory.select(p);
    flightProgramFactory.bind(p, null, spacefaceProgramSourceKey);
    const recipe = flightProgramFactory.sourceParameters(p);
    if (!Object.keys(shape).length) {
      assert.equal(recipe.flightSurface, 'body');
      assert.ok(recipe.flightLayout);
      continue;
    }
    assert.doesNotMatch(recipe.vertexShader, /vYardPlate/);
    assert.doesNotMatch(recipe.fragmentShader, /bombLight = vColor/);
    assert.equal(recipe.map, false);
    assert.equal(recipe.normalMap, false);
    assert.equal(recipe.alphaTest, false);
    assert.equal(recipe.opaque, true);
    assert.equal(recipe.morphTargetsCount, shape.morphTargetsCount);
  }
});

test('bare flight carriers skip coat lighting without splitting lacquered families', () => {
  const bare = new Set(['body-instance', 'illustrated-instance', 'triplanar-instance', 'triplanar', 'parallax']);
  for (const p of flightProgramFactory.declaredPrograms()) {
    if (p.shaderID !== 'physical' || !p.surface) continue;
    if (bare.has(p.surface)) assert.ok(!p.clearcoat, p.surface);
    if (p.surface === 'body' || p.surface === 'illustrated') assert.ok(p.clearcoat, p.surface);
  }
  for (const flightSurface of bare) {
    const p = { shaderID: 'physical', flightOutput: true, flightSurface };
    assert.ok(!flightProgramFactory.sourceParameters(p).clearcoat, flightSurface);
    assert.equal(flightProgramFactory.sourceParameters({ ...p, clearcoat: true }).clearcoat, true);
  }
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

test('Cryo reserves distinct texture units for the deadlight volume, shadow comparison and ordinary maps', t => {
  const stage = createCryoSet(new THREE.Scene());
  t.after(() => stage.dispose());
  for (const name of ['SF_Cryo_PressureRidge', 'SF_Cryo_Cathedral', 'cryo-ice', 'cryo-convoy']) {
    const m = stage.root.getObjectByName(name).material;
    const p = { vertexShader:m.vertexShader, fragmentShader:m.fragmentShader, uniforms:m.uniforms,
      defines:m.defines, outputColorSpace:THREE.LinearSRGBColorSpace };
    flightProgramFactory.select(p);
    m.onBeforeCompile(p);
    flightProgramFactory.bind(p,null,spacefaceProgramSourceKey);
    if (name.startsWith('SF_')) {
      assert.equal(p.flightEffect.name,'cryo');
      for (const shader of [p.flightEffect.vertexShader,p.flightEffect.fragmentShader]) {
        assert.doesNotMatch(shader,/\bvEye\b/,'both eyes must be remapped into the common varying layout');
      }
      // WebGL checks the whole linked program. An omitted sampler in an
      // inactive branch aliases unit zero and rejects even an ordinary draw.
      for (const key of ['uFossil','uPressure','tShadow','tShadowCompare','uBaySkin','uWreckLight']) {
        assert.ok(Object.hasOwn(p.uniforms,key), name + ' must reserve ' + key);
      }
      if (name === 'SF_Cryo_PressureRidge') {
        assert.equal(p.uniforms.tShadowCompare.value,null);
        assert.equal(p.uniforms.uWreckLight.value,null);
      } else {
        assert.ok(p.uniforms.tShadowCompare.value.isDepthTexture);
        assert.ok(p.uniforms.uWreckLight.value.isData3DTexture);
      }
    } else {
      assert.equal(p.flightEffect.name,'radiance');
      assert.doesNotMatch(p.flightEffect.fragmentShader,/sampler3D|sampler2DShadow/);
    }
  }
});

test('the material upload preserves the renderer-owned finish on each batched ship', async () => {
  const { surfaces } = await import('../src/render/flightPrograms.generated.js');
  const batched = surfaces.filter(s => s.vertexShader.includes('batchingFinishTexture'));
  assert.ok(batched.some(s => s.name === 'illustrated-instance'));
  for (const family of batched) {
    const p = { shaderID: 'physical', uniforms: {}, batching: true, vertexShader: '', fragmentShader: '' };
    flightProgramFactory.select(p);
    flightProgramFactory.bind(p, null, () => family.keys[0]);
    assert.equal(p.flightSurface, family.name);
    assert.ok(!Object.hasOwn(p.uniforms, 'batchingFinishTexture'), family.name);
    assert.ok(!Object.hasOwn(p.uniforms, 'batchingTexture'), family.name);
  }
});

test('Cryo ice returns from screen to HDR without a second effect program or a stale colour transform', t => {
  const stage = createCryoSet(new THREE.Scene());
  t.after(() => stage.dispose());
  const material = stage.root.getObjectByName('cryo-ice').material;
  const p = { vertexShader: material.vertexShader, fragmentShader: material.fragmentShader,
    uniforms: material.uniforms, defines: material.defines, outputColorSpace: THREE.SRGBColorSpace };
  flightProgramFactory.select(p);
  material.onBeforeCompile(p);
  flightProgramFactory.bind(p, null, spacefaceProgramSourceKey);
  assert.equal(p.flightEffect.name, 'radiance');
  const output = p.uniforms.sfEffectOutput;
  assert.deepEqual(output.value, [1, 0]);
  stage.frame(0.1, { flashReduce: true });
  assert.ok(p.uniforms.uFrostGain.value < 1);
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

test('the opening on a device without multi-draw never queues an unreachable batch link', async () => {
  const { renderer, calls } = precacheFixture();
  renderer.extensions = { has: name => name !== 'WEBGL_multi_draw' };
  const ready = await precompileFlightTable(renderer, {});
  const issued = calls.filter(Array.isArray).flat();
  assert.equal(issued.length, flightProgramFactory.declaredPrograms().filter(p => !p.batching).length);
  assert.ok(issued.every(recipe => !recipe.batching));
  assert.equal(ready.size, issued.length, 'every reachable layout was still linked and reflected');
});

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
  // The only batched hulls are the crowd's, in their shared finish.
  assert.ok(recipes.some(p => p.surface === 'body-instance' && p.batching));
  assert.ok(recipes.some(p => p.effect === 'radiance'));
  assert.equal(ready.size, recipes.length);
  assert.equal(calls.length, recipes.length + batches.length);
  assert.equal(getLoadSession(render).veil.hardGates.size, 0);
  renderer.info = { programs: [] };
  const beforeRestore = calls.length;
  const restored = precompileFlightTable(renderer, render);
  assert.notEqual(restored, pending);
  await restored;
  const restoredBatches = calls.slice(beforeRestore).filter(Array.isArray);
  assert.equal(restoredBatches.flat().length, expected.length, 'every declared recipe issues again');
  assert.equal(calls.slice(beforeRestore).filter(call => call === 'reflect').length, expected.length,
    'every restored program reflects once');
});

test('title and loading share the context link budget and refill a completed slot', async () => {
  const render = {};
  const { renderer } = precacheFixture();
  const open = new Set();
  const issue = renderer.compileFlightPrograms;
  let drain = false, refilled, timer;
  const replacement = new Promise(resolve => { refilled = resolve; });
  renderer.compileFlightPrograms = function (...args) {
    const issued = issue.apply(this, args);
    if (!drain) {
      for (const program of issued) {
        open.add(program);
        program.isReady = () => drain || !open.has(program);
      }
      if (this.info.programs.length > 3) refilled();
    }
    return issued;
  };
  const pending = precompileFlightTable(renderer, render);
  try {
    assert.equal(open.size, 3, 'first turn fills the context budget');
    getLoadSession(render).veil.opaque = true;
    open.delete(open.values().next().value);
    await Promise.race([replacement, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('completed link was not replaced')), 2000);
    })]);
    assert.equal(open.size, 3, 'a loading cover does not override the driver memory bound');
  } finally {
    clearTimeout(timer);
    drain = true;
    await pending;
  }
  assert.equal((await pending).size, flightProgramFactory.declaredPrograms().length);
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

function foldedProgram(material, table = false) {
  // Three gives Standard and Physical materials the one 'physical' program.
  const shader = THREE.ShaderLib.physical;
  const p = { ...shader, uniforms: THREE.UniformsUtils.clone(shader.uniforms),
    shaderID: 'physical', defines: { ...material.defines },
    map: !!material.map, mapUv: material.map && 'uv', normalMap: !!material.normalMap,
    normalMapTangentSpace: !!material.normalMap, normalMapUv: material.normalMap && 'uv',
    aoMap: !!material.aoMap, aoMapUv: material.aoMap && 'uv', roughnessMap: !!material.roughnessMap,
    roughnessMapUv: material.roughnessMap && 'uv', metalnessMap: !!material.metalnessMap,
    metalnessMapUv: material.metalnessMap && 'uv', vertexColors: material.vertexColors,
    emissiveMap: !!material.emissiveMap, emissiveMapUv: material.emissiveMap && 'uv',
    premultipliedAlpha: material.premultipliedAlpha,
    opaque: !material.transparent, fog: true, useFog: material.fog,
    customProgramCacheKey: material.customProgramCacheKey() };
  flightProgramFactory.select(p);
  material.onBeforeCompile(p);
  flightProgramFactory.bind(p, null, table ? spacefaceProgramSourceKey : undefined);
  return p;
}

function foldedFragment(material, table = false) {
  const p = foldedProgram(material, table);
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

test('live paint and glow use the packed precision and a rebind replaces the old hull layout', () => {
  const steel = new THREE.MeshPhysicalMaterial({ color: 0x985f39, emissive: 0x223344,
    emissiveIntensity: .125, roughness: .746, metalness: .4, clearcoat: .73, clearcoatRoughness: .2, ior: 1.4 });
  const data = new Float32Array(64);
  const block = { data, ints: new Int32Array(data.buffer) };
  const a = foldedProgram(steel, true).uniforms;
  const b = foldedProgram(steel, true).uniforms;
  const write = u => flightProgramFactory.writeMaterialBlock(block, steel, u);
  a.sfLayoutStrength = { value: .375 };
  b.sfLayoutStrength = { value: .625 };
  assert.ok(write(a));
  assert.equal(data[31], .375);
  const expected = () => [steel.color.r, steel.color.g, steel.color.b, steel.opacity,
    steel.emissive.r * steel.emissiveIntensity, steel.emissive.g * steel.emissiveIntensity,
    steel.emissive.b * steel.emissiveIntensity, steel.roughness, steel.metalness,
    steel.clearcoat, steel.clearcoatRoughness, steel.ior].map(Math.fround);
  assert.deepEqual([...data.subarray(52)], expected());
  steel.color.r += 1e-13;
  assert.equal(write(a), false, 'sub-float movement spends no upload');
  steel.emissiveIntensity *= 3;
  assert.ok(write(a));
  assert.deepEqual([...data.subarray(52)], expected());
  const pass = a.sfFlightPass.value;
  a.sfFlightPass.value = [1 - pass[0], 1 - pass[1], pass[2], pass[3]];
  assert.equal(write(a), false, 'frame-only target switches cost no material upload');
  a.sfFlightPass.value = [pass[0], pass[1], pass[2], 1 - pass[3]];
  assert.ok(write(a));
  assert.equal(data[15], 1 - pass[3]);
  a.sfFlightPass.value = pass;
  assert.ok(write(a));
  assert.ok(write(b), 'identical switches can select another illustrated binding');
  assert.equal(data[31], .625);
  assert.equal(write(b), false);
});

test('flight steel shares the ORM sample until the artist changes one texture binding', () => {
  const sheet = new THREE.Texture();
  const steel = new THREE.MeshStandardMaterial({ roughnessMap: sheet, metalnessMap: sheet, aoMap: sheet });
  const p = foldedProgram(steel, true);
  const data = new Float32Array(64);
  const block = { data, ints: new Int32Array(data.buffer) };
  const write = () => flightProgramFactory.writeMaterialBlock(block, steel, p.uniforms);
  assert.ok(write());
  assert.equal(p.uniforms.sfOrmMap.value, sheet);
  assert.deepEqual([data[6], data[7], data[8], data[16]], [1, 1, 1, 1]);
  sheet.offset.x = .32;
  assert.equal(write(), false, 'shared offset changes are applied in the UV transform');
  steel.aoMap = sheet.clone();
  steel.aoMap.offset.y = .24;
  assert.ok(write());
  assert.equal(data[16], 0, 'same image, separate UV transforms');
  const neutral = new THREE.DataTexture();
  neutral.isSpacefaceNeutralMap = true;
  steel.roughnessMap = steel.aoMap = steel.metalnessMap = neutral;
  assert.ok(write());
  assert.deepEqual([data[6], data[7], data[8]], [0, 0, 0]);
  steel.roughnessMap = steel.aoMap = steel.metalnessMap = sheet;
  assert.ok(write());
  assert.deepEqual([data[6], data[7], data[8], data[16]], [1, 1, 1, 1]);
});

test('geological rocks share one ORM lookup across every UV variant until a slot gets its own transform', async () => {
  const { orm } = await preloadRockSurfaceLibrary({ initTexture() {} }, { loadTexture: async () => new THREE.Texture() });
  const chunk = createVisualFactory().build({ id: 17, type: 'asteroid', radius: 12,
    data: { typeId: 'ast_common_rock', isChunk: true } });
  const materials = [chunk.userData.asteroidInstanceBody.material];
  for (let i = 0; i < 5; i++) {
    materials.push(asteroidLeafResources('ast_common_rock', i).material, opticCellBodyMaterial('stone', i));
  }
  for (const material of materials) {
    for (const key of ['roughnessMap', 'metalnessMap', 'aoMap']) assert.equal(material[key], orm);
    const p = foldedProgram(material, true);
    const data = new Float32Array(64);
    const block = { data, ints: new Int32Array(data.buffer) };
    const write = m => flightProgramFactory.writeMaterialBlock(block, m, p.uniforms);
    write(material);
    assert.deepEqual(Array.from(data.slice(6, 9)), [1, 1, 1]);
    assert.deepEqual(Array.from(data.slice(16, 18)), [1, 1], 'one sample and the geological normal gain');
    assert.equal(write(material), false);
    // The same pixels can be bound with a different UV transform without a
    // material version change. Reusing roughness UVs then would move the AO.
    const separate = Object.create(material);
    separate.aoMap = orm.clone();
    separate.aoMap.offset.x += 0.25;
    separate.aoMap.updateMatrix();
    assert.equal(separate.aoMap.source, orm.source);
    assert.equal(write(separate), true);
    assert.equal(data[16], 0);
    assert.equal(write(material), true);
    assert.equal(data[16], 1);
  }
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
  const finishes = fixture.bindings.filter(mesh => mesh.material.customProgramCacheKey().split('|').some(part => part.startsWith('sf-body-surface-')));
  assert.ok(finishes.some(mesh => mesh.isBatchedMesh));
  assert.ok(finishes.some(mesh => mesh.isInstancedMesh));
  assert.deepEqual(seen.map(mesh => mesh.id), [picture.id],
    'future crowd finishes compile on the live target without synthetic uploads or touches');
  assert.equal(receipt.result.touched, 1);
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

// LOAD-21: through the real flightCook producer, a shared hull layout draws
// once and its sibling joins the exact layout receipt; retry and a door swap
// (fresh cook/session, same device pass) touch nothing again; a retired GPU
// generation owes fresh proof and draws again.
test('submit touches one leaf per admitted layout, then joins receipts on retry and door swap', async () => {
  const target = { uuid: 'cook-target', samples: 0, texture: { uuid: 'cook-target-tex', format: 1023, type: 1009, colorSpace: 'srgb' } };
  const gl = { isContextLost: () => false };
  const bound = [];
  let currentTarget = 'presented';
  const renderer = {
    domElement: new EventTarget(), info: { programs: [] }, properties: new WeakMap(),
    extensions: { get: () => ({}) }, toneMapping: 0, shadowMap: { type: 1, enabled: true },
    getContext: () => gl, getRenderTarget: () => currentTarget, setRenderTarget: value => { currentTarget = value; },
    compile(view, camera, lights, selected) {
      view.traverse(draw => {
        if (!draw.material) return;
        bound.push(draw.material.name);
        const program = { program: {}, isReady: () => true, getUniforms() {} };
        renderer.info.programs.push(program);
        selected.add(program);
      });
    },
  };
  renderer.compile.collectsPrograms = true;
  const table = createResidencyPlanTable();
  bindResidencyDevice(renderer, table, {
    state: { settings: { video: { qualityPreset: 'high' } } },
    getTarget: () => target, resolveEntity: () => null,
    context: () => 0, shadows: () => false, rendererGeneration: 1, isActive: () => true,
  });
  const freshPass = () => captureGpuResidencyPass(renderer, target);
  const hullGeometry = new THREE.BoxGeometry();
  const hullMaterial = new THREE.MeshStandardMaterial(); hullMaterial.name = 'hull';
  const effectMaterial = new THREE.MeshBasicMaterial(); effectMaterial.name = 'effect';
  const hullA = new THREE.Mesh(hullGeometry, hullMaterial);
  const hullB = new THREE.Mesh(hullGeometry, hullMaterial);
  const effect = new THREE.Mesh(new THREE.BoxGeometry(), effectMaterial);
  const scene = new THREE.Scene();
  scene.add(hullA, hullB, effect);
  const noteUploaded = (pass) => {
    for (const mesh of [hullA, hullB, effect]) {
      stampGeometryGpuResident(mesh.geometry);
      pass.noteGeometry(mesh.geometry);
      pass.noteUploaded(mesh);
    }
  };
  noteUploaded(freshPass());
  assert.ok(freshPass().uploaded(hullA) && freshPass().uploaded(effect), 'fixture uploads are noted on the pass');
  const touches = [];
  let touchImpl = null;
  const makeCook = () => {
    const state = { mode: 'loading', run: { kind: 'swarm' }, render: {}, contextRestoreSeq: 0 };
    const owner = { state, _shadowDepthEnabled: () => false, _shadowDepthLight: () => null,
      _renderGraph: { sceneTarget: target } };
    const cook = createFlightCook(owner, { state, scene, cam: { obj: {} }, renderer,
      captureLiveSectorCookStale: () => () => false, rendererGenerationIsActive: () => true,
      mintTouchDrawableSession: () => ({}), warmOpeningShadowPipelines: () => ({}),
      captureGpuPass: () => freshPass(),
      touchExactTargetSubjects(group) {
        touches.push(group.map(mesh => mesh.uuid));
        return touchImpl ? touchImpl(group) : { drawnLeafIds: group.map(mesh => mesh.uuid) };
      },
    });
    return cook;
  };
  const plan = () => {
    const meshes = [hullA, hullB, effect];
    return {
      complete: true,
      firstPlayablePipelineSet: { complete: true, openingProgramKeys: meshes.map(m => ({ key: `k:${m.material.name}` })) },
      drawLeaves: meshes.map(m => ({ id: m.id })),
      compileSubjects: meshes,
      programCompileSubjects: meshes.map(m => ({ programKey: `k:${m.material.name}`, leafId: m.id })),
      pooledResourceSubjects: [],
    };
  };

  const cold = await makeCook().submit(plan());
  assert.deepEqual(touches, [[hullA.uuid, effect.uuid]],
    'cold launch touches one representative per layout row; the shared sibling joins its receipt');
  assert.equal(cold.result.touched, 2);
  assert.ok(freshPass().attached(hullA) && freshPass().attached(hullB) && freshPass().attached(effect),
    'every leaf holds an attachment receipt after the cold submit');
  assert.deepEqual([...new Set(bound)].sort(), ['effect', 'hull'], 'compile binds each distinct layout once');

  const retry = await makeCook().submit(plan());
  assert.equal(touches.length, 1, 'retry joins the verified attachments without touching again');
  assert.equal(retry.result.touched, 0);
  assert.equal(retry.programTable.issued, 0, 'retry reissues no program bindings');

  await makeCook().submit(plan());
  assert.equal(touches.length, 1, 'door swap (fresh cook/session, same device pass) also joins receipts');

  table.invalidateGpu();
  const fresh = freshPass();
  noteUploaded(fresh);
  const touchesBeforeFresh = touches.length;
  const boundBeforeFresh = bound.length;
  await makeCook().submit(plan());
  assert.equal(touches.length, touchesBeforeFresh + 1, 'a new GPU generation owes fresh target proof');
  assert.deepEqual(touches.at(-1), [hullA.uuid, effect.uuid]);
  assert.ok(bound.length > boundBeforeFresh, 'the new generation re-binds its programs');
  assert.ok(fresh.attached(hullB), 'the sibling re-joins the new receipt without its own draw');

  // Sibling deferral when the representative simply did not draw: the touch
  // succeeds but drawnLeafIds excludes hullA, so hullB may not join hullA's
  // row receipt — it falls back to its own touch and attaches from that draw.
  // hullA itself never drew, so it holds no attachment (its subscribed unit
  // likewise stays unaccepted upstream — fail-closed, exactly as before).
  const deferTable = createResidencyPlanTable();
  bindResidencyDevice(renderer, deferTable, {
    state: { settings: { video: { qualityPreset: 'high' } } },
    getTarget: () => target, resolveEntity: () => null,
    context: () => 0, shadows: () => false, rendererGeneration: 1, isActive: () => true,
  });
  const deferPass = () => captureGpuResidencyPass(renderer, target);
  noteUploaded(deferPass());
  let deferCalls = 0;
  touchImpl = (group) => {
    deferCalls++;
    if (deferCalls === 1) return { drawnLeafIds: group.filter(mesh => mesh !== hullA).map(mesh => mesh.uuid) };
    return { drawnLeafIds: group.map(mesh => mesh.uuid) };
  };
  const touchesBeforeDefer = touches.length;
  await makeCook().submit(plan());
  assert.deepEqual(touches.slice(touchesBeforeDefer), [[hullA.uuid, effect.uuid], [hullB.uuid]],
    'the sibling defers to its own touch when its representative was not drawn');
  assert.equal(deferPass().attached(hullB), true, 'hullB attaches from its own drawn touch');
  assert.equal(deferPass().attached(effect), true);
  assert.equal(deferPass().attached(hullA), false, 'a representative that never drew holds no attachment receipt');

  // A failed representative touch reports nothing ready: no leaf of the row
  // attaches, and the sibling cannot borrow the failed variant's receipt.
  const failTable = createResidencyPlanTable();
  bindResidencyDevice(renderer, failTable, {
    state: { settings: { video: { qualityPreset: 'high' } } },
    getTarget: () => target, resolveEntity: () => null,
    context: () => 0, shadows: () => false, rendererGeneration: 1, isActive: () => true,
  });
  const failPass = () => captureGpuResidencyPass(renderer, target);
  noteUploaded(failPass());
  touchImpl = () => ({ incomplete: true, reason: 'fixture link failure' });
  await assert.rejects(makeCook().submit(plan()), /opening GPU admission touch skipped/);
  assert.equal(failPass().attached(hullA), false);
  assert.equal(failPass().attached(hullB), false, 'a failed variant cannot be reported ready for its sibling');
  assert.equal(failPass().attached(effect), false);
});

// Gate2 hand-over regression: a representative the exact touch EXCLUDES
// (settled — it draws nothing this pass) used to pend its leaf unit forever
// while submit resolved success, so the launch died at first-picture
// hand-over with leaf uuids pending. The exclusion verdict now settles the
// unit; the sibling still defers to its own drawn touch, and the excluded
// leaf honestly holds no attachment receipt.
test('submit settles a touch-excluded representative leaf unit instead of pending it', async () => {
  const target = { uuid: 'excluded-cook-target', samples: 0, texture: { uuid: 'excluded-cook-target-tex', format: 1023, type: 1009, colorSpace: 'srgb' } };
  const gl = { isContextLost: () => false };
  let currentTarget = 'presented';
  const renderer = {
    domElement: new EventTarget(), info: { programs: [] }, properties: new WeakMap(),
    extensions: { get: () => ({}) }, toneMapping: 0, shadowMap: { type: 1, enabled: true },
    getContext: () => gl, getRenderTarget: () => currentTarget, setRenderTarget: value => { currentTarget = value; },
    compile(view, camera, lights, selected) {
      view.traverse(draw => {
        if (!draw.material) return;
        const program = { program: {}, isReady: () => true, getUniforms() {} };
        renderer.info.programs.push(program);
        selected.add(program);
      });
    },
  };
  renderer.compile.collectsPrograms = true;
  const table = createResidencyPlanTable();
  bindResidencyDevice(renderer, table, {
    state: { settings: { video: { qualityPreset: 'high' } } },
    getTarget: () => target, resolveEntity: () => null,
    context: () => 0, shadows: () => false, rendererGeneration: 1, isActive: () => true,
  });
  const pass = () => captureGpuResidencyPass(renderer, target);
  const hullGeometry = new THREE.BoxGeometry();
  const hullMaterial = new THREE.MeshStandardMaterial(); hullMaterial.name = 'hull';
  const effectMaterial = new THREE.MeshBasicMaterial(); effectMaterial.name = 'effect';
  const hullA = new THREE.Mesh(hullGeometry, hullMaterial); hullA.name = 'excluded-rep';
  const hullB = new THREE.Mesh(hullGeometry, hullMaterial); hullB.name = 'sibling';
  const effect = new THREE.Mesh(new THREE.BoxGeometry(), effectMaterial); effect.name = 'effect';
  const scene = new THREE.Scene();
  scene.add(hullA, hullB, effect);
  for (const mesh of [hullA, hullB, effect]) {
    stampGeometryGpuResident(mesh.geometry);
    pass().noteGeometry(mesh.geometry);
    pass().noteUploaded(mesh);
  }
  const meshes = [hullA, hullB, effect];
  const touches = [];
  let calls = 0;
  const state = { mode: 'loading', run: { kind: 'swarm' }, render: {}, contextRestoreSeq: 0 };
  const owner = { state, _shadowDepthEnabled: () => false, _shadowDepthLight: () => null,
    _renderGraph: { sceneTarget: target } };
  const cook = createFlightCook(owner, { state, scene, cam: { obj: {} }, renderer,
    captureLiveSectorCookStale: () => () => false, rendererGenerationIsActive: () => true,
    mintTouchDrawableSession: () => ({}), warmOpeningShadowPipelines: () => ({}),
    captureGpuPass: () => pass(),
    touchExactTargetSubjects(group) {
      touches.push(group.map(mesh => mesh.uuid));
      calls++;
      if (calls === 1) return { drawnLeafIds: [effect.uuid], excludedLeafIds: [hullA.uuid] };
      return { drawnLeafIds: group.map(mesh => mesh.uuid), excludedLeafIds: [] };
    },
  });
  const requirement = createLoadRequirement(getLoadSession(state), {
    generation: null, arrival: null, contextEpoch: 0,
    units: [...meshes.map(m => ({ id: `leaf:${m.id}`, weight: 1 })), { id: 'shadow', weight: 1 }],
    stage: 'submission',
  });
  await cook.submit({
    complete: true,
    firstPlayablePipelineSet: { complete: true, openingProgramKeys: meshes.map(m => ({ key: `k:${m.material.name}` })) },
    drawLeaves: meshes.map(m => ({ id: m.id })),
    compileSubjects: meshes,
    programCompileSubjects: meshes.map(m => ({ programKey: `k:${m.material.name}`, leafId: m.id })),
    pooledResourceSubjects: [],
  });
  assert.deepEqual(touches, [[hullA.uuid, effect.uuid], [hullB.uuid]],
    'the sibling defers to its own touch because its representative drew nothing');
  const view = requirement.snapshot();
  assert.equal(view.completedUnits, view.requiredUnits,
    `every leaf unit settles through submit (pending: ${requirement.pendingUnitIds().join(',')})`);
  assert.deepEqual(requirement.pendingUnitIds(), []);
  assert.equal(pass().attached(hullA), false,
    'an excluded leaf settles by exclusion proof, never by a borrowed attachment');
  assert.equal(pass().attached(hullB), true, 'the sibling attaches from its own drawn touch');
});

test('standalone opening program table reuses its verified receipt for the same keys and device', async () => {
  const calls = [];
  const render = {
    camera: {}, scene: {},
    _compilePostRoute(route, subject, camera, scene, options) {
      calls.push(route);
      if (options?.isActive?.() === false) {
        return Promise.reject(Object.assign(new Error('post-route compile owner became inactive'), { name: 'AbortError' }));
      }
      return Promise.resolve({ skipped: false });
    },
  };
  const basic = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const standard = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const first = await compileOpeningProgramTable(render, { compileSubjects: [basic] }, { isActive: () => true });
  assert.equal(calls.length, 1);
  assert.equal(first.issued, 1);
  const again = await compileOpeningProgramTable(render, { compileSubjects: [basic] }, { isActive: () => true });
  assert.equal(again, first, 'the same session census receipt is reused instead of reissuing the table');
  assert.equal(calls.length, 1);
  const changed = await compileOpeningProgramTable(render, { compileSubjects: [basic, standard] }, { isActive: () => true });
  assert.equal(calls.length, 2, 'a changed program-key set reissues through the real route');
  assert.notEqual(changed, first);
  await assert.rejects(
    compileOpeningProgramTable(render, { compileSubjects: [basic, standard] }, { isActive: () => false }),
    { name: 'AbortError' },
  );
  assert.equal(calls.length, 3, 'an inactive owner never joins the receipt');
});

test('finish joins a late effect publisher as a delta and dedupes the same entry', async () => {
  const state = { mode: 'loading', render: {} };
  const cook = createFlightCook({}, { state, captureLiveSectorCookStale: () => () => false });
  const calls = [];
  let releaseA; let releaseB;
  const a = new Promise(resolve => { releaseA = resolve; }).then(() => calls.push('a'));
  const b = new Promise(resolve => { releaseB = resolve; }).then(() => calls.push('b'));
  const done = cook.finish([a]);
  assert.equal(cook.finish([a, b]), done, 'a late finish joins the outstanding gate');
  let settled = false;
  void done.then(() => { settled = true; });
  releaseA();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(calls, ['a']);
  assert.equal(settled, false, 'the gate waits for the late effect delta');
  releaseB();
  const result = await done;
  assert.deepEqual(calls, ['a', 'b']);
  assert.equal(result.publishers, 2, 'the duplicate entry is counted once and the late effect is included');
});

test('post graph warm joins its verified receipt and compiles only new distortion producers', async t => {
  const { SpaceRenderGraph } = await import('../src/render/post/spaceRenderGraph.js');
  let compiles = 0; let inits = 0;
  const gl = { isContextLost: () => false };
  const renderer = {
    isWebGLRenderer: true, capabilities: { isWebGL2: true },
    info: { programs: [] }, properties: new WeakMap(),
    getContext: () => gl, domElement: new EventTarget(),
    toneMapping: 0, shadowMap: { type: 0 },
    initRenderTarget() { inits++; },
    compile() { compiles++; },
    setRenderTarget(value) { this._currentTarget = value; },
    getRenderTarget() { return this._currentTarget ?? null; },
    render() {},
  };
  const graph = new SpaceRenderGraph(renderer, { ao: false, packedHdr: 'off', bloom: true, bloomStrength: 1 });
  t.after(() => graph.dispose());
  graph._renderAo = () => {};
  graph._renderBloom = () => {};
  graph._renderComposite = () => {};
  if (graph.atmosphere) {
    graph.atmosphere.prepareResources = async () => {};
    graph.atmosphere.getDiagnostics = () => ({ targets: 0 });
  }

  const cold = await graph.prepareResources({});
  assert.equal(cold.skipped, false);
  assert.equal(cold.reused, undefined);
  assert.ok(compiles > 0 && inits > 0, 'cold warm compiles and initializes the graph');
  const compilesAfterCold = compiles; const initsAfterCold = inits;

  const retry = await graph.prepareResources({});
  assert.equal(retry.reused, true, 'retry joins the verified post warm receipt');
  assert.equal(compiles, compilesAfterCold, 'no second full post compile');
  assert.equal(inits, initsAfterCold);

  const producerScene = new THREE.Scene();
  producerScene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  graph.distortionProducers = [{ scene: producerScene }];
  const delta = await graph.prepareResources({});
  assert.equal(delta.producersCompiled, 1, 'a newly discovered distortion producer feeds in as a delta');
  assert.equal(compiles, compilesAfterCold + 1, 'only the new producer compiles');
  const again = await graph.prepareResources({});
  assert.equal(again.reused, true);
  assert.equal(compiles, compilesAfterCold + 1, 'the producer receipt is joined afterwards');

  renderer.info = { programs: [] };
  const newDevice = await graph.prepareResources({});
  assert.equal(newDevice.reused, undefined, 'a replaced device store owes fresh proof');
  assert.ok(compiles > compilesAfterCold + 1);

  const compilesBeforeResize = compiles;
  graph.setSize((graph.width || 320) + 2, graph.height || 240);
  const resized = await graph.prepareResources({});
  assert.equal(resized.reused, undefined, 'a resize re-prepares instead of joining the old receipt');
  assert.ok(compiles > compilesBeforeResize);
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

test('changed recipes and capability inputs invalidate the generation fingerprint, and phone keeps its own key inputs', async () => {
  const { recipesFingerprint, FLIGHT_PROGRAM_BUDGET: scriptBudget } = await import('../scripts/engine/flight-programs.mjs');
  const { collection, effects, surfaces, fingerprint } = await import('../src/render/flightPrograms.generated.js');
  assert.equal(FLIGHT_PROGRAM_FINGERPRINT, fingerprint);
  assert.match(fingerprint, /^[a-f0-9]{64}$/);
  assert.equal(scriptBudget, FLIGHT_PROGRAM_BUDGET);
  assert.ok(collection.length <= FLIGHT_PROGRAM_BUDGET);
  const recipe = { vertexShader: 'void main(){gl_Position=vec4(position,1.0);}', fragmentShader: 'void main(){gl_FragColor=vec4(1.0);}', defines: { A: '1' }, uniforms: [] };
  const options = { abi: FLIGHT_PROGRAM_TABLE_ABI, profiles: FLIGHT_CAPABILITY_PROFILES };
  const base = recipesFingerprint([recipe], options);
  assert.notEqual(recipesFingerprint([{ ...recipe, fragmentShader: recipe.fragmentShader.replace('1.0', '0.5') }], options), base, 'a changed recipe invalidates the fingerprint');
  assert.notEqual(recipesFingerprint([{ ...recipe, defines: { A: '2' } }], options), base);
  assert.notEqual(recipesFingerprint([recipe], { ...options, abi: FLIGHT_PROGRAM_TABLE_ABI + '.next' }), base);
  assert.notEqual(recipesFingerprint([recipe], { ...options, generator: 'changed-generator' }), base);
  const desktop = FLIGHT_CAPABILITY_PROFILES.desktop, phone = FLIGHT_CAPABILITY_PROFILES.phone;
  assert.equal(desktop.precision, 'highp');
  assert.equal(phone.maxTextureSize, 4096); assert.equal(desktop.maxTextureSize, 16384);
  assert.equal(phone.maxCubemapSize, 4096); assert.equal(desktop.maxCubemapSize, 16384);
  assert.equal(phone.maxSamples, 2); assert.equal(desktop.maxSamples, 4);
  assert.equal(phone.parallelShaderCompile, false); assert.equal(desktop.parallelShaderCompile, true);
  assert.equal(phone.multiDraw, false); assert.equal(desktop.multiDraw, true);
  assert.strictEqual(resolveFlightCapabilityProfile('phone'), phone);
  assert.notStrictEqual(resolveFlightCapabilityProfile('desktop'), phone);
  const movedPhone = recipesFingerprint([recipe], { ...options, profiles: { ...FLIGHT_CAPABILITY_PROFILES, phone: { ...phone, maxTextureSize: 2048 } } });
  assert.notEqual(movedPhone, base, 'actual mobile capability limits participate in the fingerprint');
  const scoped = createFlightProgramFactory({ collection, effects, surfaces, fingerprint });
  assert.strictEqual(scoped.capabilityProfiles, FLIGHT_CAPABILITY_PROFILES);
  assert.equal(scoped.capabilityProfiles.phone.maxTextureSize, 4096);
  assert.equal(scoped.capabilityProfiles.phone.multiDraw, false);
  assert.ok(collection.some(entry => entry.batching && entry.extensionMultiDraw === true), 'batched recipe preserves its extension key for capable devices');
});

function canvasDocument() {
  return { createElement(tag) {
    if (tag !== 'canvas') return { style: {}, appendChild() {}, addEventListener() {} };
    const context = { canvas: { width: 256, height: 256 },
      fillRect() {}, strokeRect() {}, clearRect() {}, fillText() {}, strokeText() {},
      save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, setTransform() {},
      beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, rect() {},
      bezierCurveTo() {}, quadraticCurveTo() {}, fill() {}, stroke() {}, drawImage() {},
      clip() {}, ellipse() {}, arcTo() {}, roundRect() {}, setLineDash() {}, transform() {},
      createLinearGradient() { return { addColorStop() {} }; },
      createRadialGradient() { return { addColorStop() {} }; },
      createImageData(width, height) { return { data: new Uint8ClampedArray(width * height * 4), width, height }; },
      getImageData(_x, _y, width, height) { return { data: new Uint8ClampedArray(width * height * 4), width, height }; },
      putImageData() {}, measureText() { return { width: 10 }; },
      fillStyle: '', strokeStyle: '', font: '', lineWidth: 1, globalAlpha: 1 };
    return { width: 256, height: 256, style: {}, addEventListener() {}, getContext: () => context };
  } };
}

function withCanvasDocument(run) {
  const previous = globalThis.document;
  if (!previous) globalThis.document = canvasDocument();
  try { return run(); } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
}

function liveShaderParameters(material) {
  if (material.isShaderMaterial) {
    return { vertexShader: material.vertexShader, fragmentShader: material.fragmentShader,
      defines: { ...(material.defines || {}) }, uniforms: material.uniforms, shaderType: material.type,
      outputColorSpace: THREE.SRGBColorSpace, toneMapping: THREE.NeutralToneMapping };
  }
  const id = material.isMeshPhysicalMaterial || material.isMeshStandardMaterial ? 'physical'
    : material.isMeshLambertMaterial ? 'lambert' : material.isMeshPhongMaterial ? 'phong'
      : material.isMeshBasicMaterial ? 'basic' : material.isSpriteMaterial ? 'sprite' : null;
  assert.ok(id, 'unexpected live material ' + material.type);
  const shader = THREE.ShaderLib[id];
  return { ...shader, uniforms: THREE.UniformsUtils.clone(shader.uniforms), shaderID: id,
    defines: { ...(material.defines || {}) },
    map: !!material.map, mapUv: material.map ? 'uv' : null,
    emissiveMap: !!material.emissiveMap, roughnessMap: !!material.roughnessMap,
    metalnessMap: !!material.metalnessMap, aoMap: !!material.aoMap, normalMap: !!material.normalMap,
    normalMapTangentSpace: !!material.normalMap,
    transparent: material.transparent, opaque: !material.transparent, dithering: material.dithering,
    fog: true, useFog: material.fog, vertexColors: material.vertexColors, vertexTangents: false,
    alphaTest: material.alphaTest, premultipliedAlpha: material.premultipliedAlpha,
    side: material.side, envMap: null, outputColorSpace: THREE.SRGBColorSpace,
    toneMapping: THREE.NeutralToneMapping, customProgramCacheKey: material.customProgramCacheKey() };
}

function assertLiveRuntimeSelection(label, material, declared) {
  const p = liveShaderParameters(material);
  flightProgramFactory.select(p);
  material.onBeforeCompile?.(p);
  const lookup = flightProgramLookup(p, spacefaceProgramSourceKey);
  assert.ok(lookup && !lookup.missing, `${label} resolves through the generated family map (${JSON.stringify(lookup)})`);
  flightProgramFactory.bind(p, null, spacefaceProgramSourceKey);
  assert.equal(p.flightProgramMiss, undefined, `${label} must not be attributed a missing recipe`);
  assert.ok(p.flightSurface || p.flightEffect, `${label} folded into a shared family`);
  const recipe = flightProgramFactory.sourceParameters(p);
  const entry = declared.find(item => (p.flightSurface ? item.surface === p.flightSurface
    : item.effect === p.flightEffect.name)
    && item.vertexShader === recipe.vertexShader && item.fragmentShader === recipe.fragmentShader);
  assert.ok(entry, `${label} matches a declared program key`);
  return p.flightSurface || p.flightEffect.name;
}

test('glass links match the fitted cockpit and the refracting optic cell', async t => {
  const { prepareGlassCopy } = await import('../src/render/materials/registry.js');
  const source = new THREE.MeshPhysicalMaterial({ name: 'Material_Glass', transmission: 0.6 });
  const cockpit = prepareGlassCopy(source, { canopy: true });
  const diamond = opticCellBodyMaterial('diamond', 2);
  t.after(() => { source.dispose(); cockpit.dispose(); });
  assert.equal(cockpit.transmission, 0);
  assert.ok(diamond.transmission > 0);
  for (const profile of ['desktop', 'phone']) {
    const rows = flightProgramFactory.declaredPrograms(profile);
    for (const [name, material] of [['cockpit', cockpit], ['diamond', diamond]]) {
      const family = assertLiveRuntimeSelection(name, material, rows);
      const links = rows.filter(row => row.surface === family);
      assert.deepEqual(links.map(row => !!row.transmission), [material.transmission > 0], profile + ' ' + name);
    }
  }
});

test('live Wasp refit, boss and salvage materials match declared programs; shadow depth and both output formats are in the table', async () => {
  const { makeShipEntitySpec, fittingsFromDefaultModules } = await import('../src/systems/ships.js');
  const { NEW_GAME } = await import('../src/data/newGameDefaults.js');
  const { makeEnemySpawnSpec } = await import('../src/systems/enemySpawnSpec.js');
  const declared = flightProgramFactory.declaredPrograms();
  const roots = withCanvasDocument(() => {
    const factory = createVisualFactory();
    return {
      'Wasp refit': factory.build(makeShipEntitySpec('ship_wasp', {
        isPlayer: true, team: 0, pos: { x: 0, z: 0 },
        fittings: fittingsFromDefaultModules('ship_wasp', NEW_GAME.fittedModules),
      })),
      boss: factory.build(makeEnemySpawnSpec('dreadnought_boss', 5, { x: 0, z: 0 })),
      salvage: factory.build({ id: 'salvage-wreck', type: 'wreck', alive: true, radius: 12, team: 0, data: {} }),
    };
  });
  const families = { 'Wasp refit': new Set(), boss: new Set(), salvage: new Set() };
  for (const [label, root] of Object.entries(roots)) {
    assert.ok(root, label + ' built a live root');
    const seen = new Set();
    root.traverse(node => {
      if (!node.isMesh) return;
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        if (!material || seen.has(material)) continue;
        seen.add(material);
        families[label].add(assertLiveRuntimeSelection(`${label}:${material.name || material.type}`, material, declared));
      }
    });
    assert.ok(seen.size > 0, label + ' has live materials');
    assert.ok(families[label].size > 0, label + ' folded at least one family');
  }
  assert.ok(families['Wasp refit'].has('illustrated') && families['Wasp refit'].has('body'));
  assert.ok(families.boss.has('illustrated'));
  assert.ok(families.salvage.has('illustrated'));

  const depth = declared.filter(p => p.shaderID === 'depth');
  assert.ok(depth.length >= 2);
  assert.ok(depth.every(p => !p.map || p.alphaTest), 'solid shadow casters share texture-free depth programs');
  assert.ok(depth.some(p => p.depthPacking === THREE.BasicDepthPacking && p.doubleSided === true
    && p.outputColorSpace === THREE.LinearSRGBColorSpace && p.toneMapping === THREE.NoToneMapping), 'double-sided shadow depth is declared');
  assert.ok(depth.some(p => p.map && p.alphaTest && p.depthPacking === THREE.BasicDepthPacking
    && p.outputColorSpace === THREE.LinearSRGBColorSpace), 'alpha-cutout shadow depth is declared');
  for (const [label, extra] of [
    ['double-sided', { doubleSided: true }],
    ['alpha-cutout', { map: true, mapUv: 'uv', alphaTest: true }],
  ]) {
    const shadowP = { ...THREE.ShaderLib.depth, uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.depth.uniforms),
      shaderID: 'depth', depthPacking: THREE.BasicDepthPacking,
      outputColorSpace: THREE.LinearSRGBColorSpace, toneMapping: THREE.NoToneMapping, ...extra };
    flightProgramFactory.select(shadowP);
    assert.equal(flightProgramLookup(shadowP, spacefaceProgramSourceKey)?.kind, 'inline', label);
    flightProgramFactory.bind(shadowP, null, spacefaceProgramSourceKey);
    assert.equal(shadowP.flightProgramMiss, undefined, `${label} shadow depth is a known inline program`);
    const shadowRecipe = flightProgramFactory.sourceParameters(shadowP);
    assert.ok(depth.some(entry => entry.shaderID === 'depth'
      && entry.depthPacking === shadowRecipe.depthPacking && !!entry.doubleSided === !!shadowRecipe.doubleSided
      && !!entry.map === !!shadowRecipe.map && !!entry.alphaTest === !!shadowRecipe.alphaTest),
      `runtime ${label} shadow depth selection finds the declared key`);
  }

  const composite = declared.filter(p => typeof p.fragmentShader === 'string' && p.fragmentShader.includes('tBloom0'));
  assert.deepEqual(new Set(composite.map(p => p.outputColorSpace)),
    new Set([THREE.SRGBColorSpace, THREE.LinearSRGBColorSpace]), 'screen and offscreen composite output formats are both declared');
});

test('a missing recipe is attributed to its exact source and the loading owner prepares its link and upload before reveal', async () => {
  const vertexShader = 'void main(){ gl_Position = vec4(position, 1.0); }';
  const fragmentShader = 'void main(){ gl_FragColor = vec4(0.25, 0.5, 0.75, 1.0); }';
  const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, defines: { SF_MISSING_RECIPE: '1' } });
  const p = liveShaderParameters(material);
  const key = spacefaceProgramSourceKey(vertexShader, fragmentShader, false) + JSON.stringify(Object.entries(p.defines).sort());
  assert.deepEqual(flightProgramLookup(p, spacefaceProgramSourceKey), { kind: 'effect', missing: true, key });
  flightProgramFactory.bind(p, null, spacefaceProgramSourceKey);
  assert.ok(p.flightProgramMiss);
  assert.equal(p.flightProgramMiss.kind, 'effect');
  assert.equal(p.flightProgramMiss.key, key);
  assert.equal(p.flightProgramMiss.shaderType, 'ShaderMaterial');
  assert.deepEqual(p.flightProgramMiss.defines, { SF_MISSING_RECIPE: '1' });
  assert.equal(p.flightProgramMiss.vertexShader, vertexShader);
  assert.equal(p.flightProgramMiss.fragmentShader, fragmentShader);

  const fixture = loadFixture();
  const issue = fixture.renderer.compile; fixture.renderer.compile = function (view, camera, lights, selected) { view.traverse(draw => { if (draw.material) fixture.renderer.properties.set(draw.material, { currentProgram: fixture.program }); }); return issue.call(this, view, camera, lights, selected); }; fixture.renderer.compile.collectsPrograms = true;
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(), material));
  const receipt = await prepareFlightPrograms(fixture.renderer, 'flight', {}, scene, [scene], {
    upload() {
      assert.equal(fixture.renderer.getRenderTarget(), 'screen');
      fixture.calls.push(['upload']);
      fixture.release();
      return { textures: 4 };
    },
  });
  assert.deepEqual(fixture.calls.map(row => row[0]), ['issue', 'upload', 'reflect']);
  assert.equal(fixture.calls[0][1], 'flight');
  assert.equal(fixture.calls[0][2], scene);
  assert.equal(receipt.table, 1);
  assert.equal(receipt.bindings, 1);
  assert.equal(receipt.buffers.textures, 4);
  assert.equal(receipt.offTable, 1);
  assert.equal(receipt.offTableNew, 1);
  assert.deepEqual(receipt.offTableNames, ['ShaderMaterial:-:-:native']);
  assert.ok(receipt.issueTurns >= 1);
  assert.ok(Number.isFinite(receipt.issueMs) && Number.isFinite(receipt.linkWaitMs));
});

test('the declared flight table reissues after a context generation change before the next first use', async () => {
  const gl = { isContextLost: () => false };
  const domElement = new EventTarget();
  const issued = [];
  const renderer = {
    domElement, info: { programs: [] }, getContext: () => gl,
    spacefaceProgramFactory: flightProgramFactory,
    compileFlightPrograms(recipes, firstIndex) {
      issued.push(recipes.length);
      const rows = recipes.map(() => ({ program: {}, isReady: () => true, getUniforms() {} }));
      this.info.programs.push(...rows);
      return rows;
    },
  };
  const render = {};
  const first = precompileFlightTable(renderer, render);
  await first;
  assert.equal(issued.reduce((a, b) => a + b, 0), flightProgramFactory.declaredPrograms().length);
  const firstCount = issued.length;
  domElement.dispatchEvent(new Event('webglcontextlost'));
  renderer.info.programs.length = 0;
  const second = precompileFlightTable(renderer, render);
  assert.notEqual(second, first, 'a new device generation does not reuse the old table promise');
  await second;
  assert.equal(issued.reduce((a, b) => a + b, 0), 2 * flightProgramFactory.declaredPrograms().length,
    'every declared key is issued again for the new generation');
  assert.ok(issued.length > firstCount);
  assert.equal(getLoadSession(render).veil.hardGates.size, 0);
});

test('a known inline recipe (composite) binds without being attributed as missing', async () => {
  const { SpaceRenderGraph } = await import('../src/render/post/spaceRenderGraph.js');
  const graph = new SpaceRenderGraph({ isWebGLRenderer: true, capabilities: { isWebGL2: true } },
    { ao: false, packedHdr: 'off', bloom: true, bloomStrength: 1 });
  try {
    const material = graph.compositeMaterial;
    const p = liveShaderParameters(material);
    assert.equal(flightProgramLookup(p, spacefaceProgramSourceKey)?.kind, 'inline');
    flightProgramFactory.select(p);
    flightProgramFactory.bind(p, null, spacefaceProgramSourceKey);
    assert.equal(p.flightProgramMiss, undefined);
    assert.equal(p.flightEffect, undefined);
  } finally { graph.dispose(); }
});

test('the environment owner\'s PMREM bakes link only declared programs', async () => {
  const { createHeadlessContext } = await import('../scripts/engine/flight-programs.mjs');
  const {
    createSpaceReflectionEnvironment, SPACE_REFLECTION_PMREM_CUBE_SIZE, SPACE_REFLECTION_PMREM_SIGMA_RADIANS,
  } = await import('../src/render/spaceReflectionEnvironment.js');
  const { canvas, gl } = createHeadlessContext(FLIGHT_CAPABILITY_PROFILES.desktop);
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl });
  const bound = [];
  renderer.spacefaceProgramFactory = {
    ...flightProgramFactory,
    bind(p, existing, sourceKey) {
      const result = flightProgramFactory.bind(p, existing, sourceKey);
      if (!existing) bound.push(p);
      return result;
    },
  };
  const equirect = new THREE.DataTexture(new Uint16Array(16 * 8 * 4), 16, 8, THREE.RGBAFormat, THREE.HalfFloatType);
  equirect.mapping = THREE.EquirectangularReflectionMapping;
  equirect.needsUpdate = true;
  const scene = new THREE.Scene();
  scene.background = equirect;
  const reflection = createSpaceReflectionEnvironment(THREE);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const order = precacheFixture();
  await precompileFlightTable(order.renderer, {});
  const first = order.calls[0];
  assert.equal(first.length, 3, 'one bounded compiler turn ahead of environment capture');
  renderer.compileFlightPrograms(first);
  const before = renderer.info.programs.length;
  const env = pmrem.fromScene(scene, 0, 0.1, 1000, { size: SPACE_REFLECTION_PMREM_CUBE_SIZE, depthBuffer: false });
  assert.equal(renderer.info.programs.length, before, 'the actual environment reuses all three prepared links');
  const targets = [
    env,
    pmrem.fromScene(reflection.scene, SPACE_REFLECTION_PMREM_SIGMA_RADIANS, 0.1, 1000, { size: SPACE_REFLECTION_PMREM_CUBE_SIZE }),
  ];
  const sources = bound.map(p => p.fragmentShader);
  assert.ok(sources.some(f => f.includes('tEquirect')), 'equirect to cube conversion ran');
  assert.ok(sources.some(f => f.includes('backgroundBlurriness')), 'background cube ran');
  assert.ok(sources.some(f => f.includes('weights')), 'PMREM blur ran');
  for (const p of bound) {
    assert.equal(p.flightProgramMiss, undefined,
      'PMREM program is declared: ' + String(p.fragmentShader).replace(/\s+/g, ' ').slice(0, 80));
  }
  for (const target of targets) target.dispose();
  reflection.dispose?.();
  pmrem.dispose();
  renderer.dispose();
});

test('batched recipes keep the multi-draw key a batching device compiles, and crowd batch shadows are declared', () => {
  for (const profile of ['desktop', 'phone']) {
    const batched = flightProgramFactory.declaredPrograms(profile).filter(p => p.batching);
    assert.ok(batched.length > 0, profile + ' declares batched programs');
    assert.ok(batched.every(p => p.extensionMultiDraw === true), profile + ' batched keys carry WEBGL_multi_draw like live BatchedMesh');
  }
  const liveWithout = {
    getContext() {}, capabilities: { precision: 'highp' }, shadowMap: { enabled: true },
    extensions: { has: name => name !== 'WEBGL_multi_draw' },
  };
  const declared = flightProgramFactory.declaredPrograms(liveWithout);
  assert.ok(declared.length > 0);
  assert.equal(declared.filter(p => p.batching).length, 0, 'a context without multi-draw never draws batches, so none are issued');
  const depth = flightProgramFactory.declaredPrograms('desktop').filter(p => p.shaderID === 'depth' && p.batching);
  // Only the bench-armed rigid batcher tints a batch; no room draws one, so no row is spent on it.
  assert.ok(!depth.some(p => p.batchingColor === true), 'no coloured batch shadow is declared');
  assert.ok(depth.some(p => !p.batchingColor), 'uncoloured batch shadow depth is declared');
});

test('the scene carrier lease hands one material to warm and live owners and never reuses it past device replacement', async () => {
  const { createSurfaceMaterialLease, createSurfaceResolver, surfaceCarrier } = await import('../src/render/materials/registry.js');
  const source = new THREE.MeshStandardMaterial({ color: 0x224466 });
  const surface = createSurfaceResolver()(source, new THREE.BoxGeometry());
  const carrier = surfaceCarrier(surface, false);
  const lease = createSurfaceMaterialLease();
  const warm = lease.acquire(carrier, { warm: true });
  const liveA = lease.acquire(carrier);
  const liveB = lease.acquire(carrier);
  assert.equal(liveA.material, warm.material, 'warm and live share the exact instance');
  assert.equal(liveB.material, warm.material);
  let disposed = 0;
  warm.material.addEventListener('dispose', () => disposed++);
  liveA.release();
  assert.equal(disposed, 0);
  lease.invalidate();
  assert.equal(disposed, 0, 'a live owner still holds the entry past invalidation');
  warm.releaseWarm();
  assert.equal(disposed, 0, 'dropping the warm specimen hold cannot release a live owner entry');
  liveB.release();
  assert.equal(disposed, 1, 'the last live release after device replacement disposes it once');
  const replacement = lease.acquire(carrier);
  assert.notEqual(replacement.material, warm.material, 'the replaced device binding is never reused');
  replacement.release();
  lease.dispose();
  assert.equal(disposed, 1, 'flushing an idle replacement does not release the old material again');
  source.dispose();
});

test('late slag and rescue finishes share the baked stone program in the hall and in space', async t => {
  const { installIllustratedSurface } = await import('../src/render/illustratedSurface.js');
  const { installRescueRockSurface, installSwarmPebbleHotSlag } = await import('../src/render/rockTriplanar.js');
  const { createSurfaceMaterial } = await import('../src/render/materials/registry.js');
  const { makeFoundryBodyLightMaterial } = await import('../src/render/arenaSets/foundryStoredLightMaterial.js');
  const { flightProgramLookup } = await import('../src/render/programTable.js');
  for (const attach of [installSwarmPebbleHotSlag, installRescueRockSurface]) {
    const normalMap = new THREE.Texture();
    t.after(() => normalMap.dispose());
    const rock = new THREE.MeshStandardMaterial({ normalMap });
    rock.userData = { spacefaceMaterialRole: 'geology', forgeShip: 'place_rock_slag_pebble' };
    assert.ok(installIllustratedSurface(rock));
    assert.ok(attach(rock));
    const carrier = createSurfaceMaterial(rock, 'geology');
    const hall = makeFoundryBodyLightMaterial(carrier, { uniforms: {} });
    const lit = makeFoundryBodyLightMaterial(rock, { uniforms: {} });
    const mounted = createSurfaceMaterial(lit, 'geology');
    t.after(() => lit.dispose());
    let hallKey;
    for (const material of [rock, carrier, hall, mounted]) {
      t.after(() => material.dispose());
      const shader = { ...THREE.ShaderLib.physical, shaderID: 'physical', uniforms: {} };
      material.onBeforeCompile(shader, null);
      const hit = flightProgramLookup(shader, spacefaceProgramSourceKey);
      assert.equal(hit.family, material === rock ? 'triplanar' : 'triplanar-instance');
      const p = foldedProgram(material, true);
      const guards = p.fragmentShader.split('if (sfFlightDetail.y > 0.5 && sfTpOn <= 0.5) {');
      assert.equal(guards.length, 3, 'only the fallback needs the authored normal frame and sample');
      assert.ok(guards[1].includes('getTangentFrame('));
      assert.match(guards[2], /^\s*#include <normal_fragment_maps>\s*}\s*if \(sfTpOn > 0\.5\) \{\s*normal = normalize\(vTpNormalToView \* sfTpNormalOut\)/);
      const data = new Float32Array(flightProgramFactory.materialFloats);
      flightProgramFactory.writeMaterialBlock({ data, ints: new Int32Array(data.buffer) }, material, p.uniforms);
      assert.equal(data[19], Number(material === rock));
      if (material === hall) hallKey = hit.key;
      if (material === mounted) assert.equal(hit.key, hallKey);
      assert.ok(shader.uniforms.sfTpAlbedo && shader.uniforms.sfLookSceneEnv);
      if (attach === installSwarmPebbleHotSlag) assert.ok(shader.uniforms.sfTpEmber.value > 1);
    }
  }
});

test('iron ridges retain the same roughness and metal cut in solo and grouped rock draws', async () => {
  const { surfaces } = await import('../src/render/flightPrograms.generated.js');
  const fragments = ['triplanar', 'triplanar-instance'].map(name =>
    surfaces.find(entry => entry.name === name).fragmentShader);
  const between = code => code.slice(code.indexOf('#include <roughnessmap_fragment>'),
    code.indexOf('#include <metalnessmap_fragment>'));
  assert.match(between(fragments[0]), /roughnessFactor = mix\(roughnessFactor, 0.34, sfTpMetalEdge\)/);
  assert.equal(between(fragments[1]), between(fragments[0]));
  for (const code of fragments) assert.match(code, /max\(metalnessFactor \* 0.25, sfTpMetalEdge\)/);
});

test('a surface family with no layout row stops the bake and names itself', async () => {
  const { surfaceLayouts } = await import('../scripts/engine/flight-programs.mjs');
  assert.throws(() => surfaceLayouts('made-up-family'), /"made-up-family"/);
  assert.deepEqual(surfaceLayouts('triplanar-instance'), ['instanced', 'batched']);
  assert.throws(() => surfaceLayouts('triplanar-instance-env'), /no row/);
});

// A launch links a hull's or a rock's program from what it wears in the round. Compile the declared
// table as the loading screen does, then the real carriers under the real hall's light: nothing may
// be left to link when the first ship of its kind appears.
test('every Swarm hull, its wreck, starter and Foundry rock carrier is already in the declared table', async t => {
  const { buildSwarmCast, createHeadlessContext, lightingScene } = await import('../scripts/engine/flight-programs.mjs');
  const { createFoundrySet } = await import('../src/render/arenaSets/foundrySet.js');
  const { FOUNDRY_BODY_LIGHT_PROGRAM } = await import('../src/render/arenaSets/foundryStoredLightMaterial.js');
  const { crowdProgramLayouts } = await import('../src/render/instanceLayer/bodyArchetypes.js');
  const { bindEnvironmentToStandardMaterials } = await import('../src/render/residencyManager.js');
  const { swarmRunEnemyIds } = await import('../src/render/contentManifest.js');
  const { NEW_GAME_STARTERS } = await import('../src/data/newGameDefaults.js');
  const { buildFoundryBillet, buildFoundrySpillCrate } = await import('../src/render/visualFactory.js');
  const previousDocument = globalThis.document;
  const previousFetch = globalThis.fetch;
  globalThis.document = canvasDocument();
  globalThis.fetch = async path => /^\/assets\/background\/foundry-light-bake\.(bin|json)$/.test(path)
    ? new Response(readFileSync(new URL('..' + path, import.meta.url))) : new Response('', { status: 404 });
  t.after(() => {
    globalThis.fetch = previousFetch;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });
  const hall = createFoundrySet(new THREE.Scene(), {
    renderer: { initTexture() {} }, loadPart: async () => null, loadDeckTexture: async () => new THREE.Texture(),
  });
  t.after(() => hall.dispose());
  await hall.ready;
  const cast = await buildSwarmCast();
  t.after(() => cast.dispose());
  assert.deepEqual(cast.ships.map(s => s.label).sort(),
    [...swarmRunEnemyIds(), ...NEW_GAME_STARTERS.map(s => s.id)].sort(), 'every enemy and starter has a hull');

  const profile = resolveFlightCapabilityProfile('desktop');
  const { canvas, gl } = createHeadlessContext(profile);
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  let unresolved = 0;
  renderer.spacefaceProgramFactory = { ...flightProgramFactory, bind(p, existing, sourceKey) {
    if (!existing) {
      const hit = flightProgramLookup(p, sourceKey);
      if (!hit || hit.missing) unresolved++;
    }
    const result = flightProgramFactory.bind(p, existing, sourceKey);
    if (!existing && p.flightProgramMiss) unresolved++;
    return result;
  } };
  renderer.compileFlightPrograms(flightProgramFactory.declaredPrograms(profile));
  const { scene, camera } = lightingScene(THREE, profile);
  renderer.setRenderTarget(new THREE.WebGLRenderTarget(4, 4));
  const missing = [];
  const cover = (label, draws) => {
    for (const draw of draws) {
      draw.frustumCulled = false;
      scene.add(draw);
      const linked = renderer.info.programs.length;
      const before = unresolved;
      renderer.compile(scene, camera);
      if (renderer.info.programs.length !== linked || unresolved !== before) {
        missing.push(label + (draw.isBatchedMesh ? ' batched ' : draw.isInstancedMesh ? ' instanced ' : ' direct ')
          + (draw.material?.name ?? ''));
      }
      scene.remove(draw);
    }
  };
  const tinted = draw => draw.material.customProgramCacheKey().includes(FOUNDRY_BODY_LIGHT_PROGRAM);
  const sky = new THREE.Texture();
  sky.mapping = THREE.CubeUVReflectionMapping;
  sky.image = { height: 2048 };
  // Before and after the renderer hangs the sky's reflection on the hull.
  for (const reflective of [false, true]) {
    for (const ship of [...cast.ships, ...cast.wrecks]) {
      if (reflective) bindEnvironmentToStandardMaterials(ship.root, sky);
      const crowd = crowdProgramLayouts([ship.root], { foundry: hall });
      assert.ok(crowd.draws.some(tinted), ship.label + ' has no carrier wearing the hall light');
      cover(ship.label, crowd.draws);
      crowd.dispose();
      if (ship.group === 'pilot') {
        const direct = [];
        ship.root.traverse(node => {
          if (!node.isMesh || !node.userData.keepSeparate) return;
          if (node.material.isMeshStandardMaterial || node.material.isMeshBasicMaterial) {
            direct.push(new THREE.Mesh(node.geometry, node.material));
          }
        });
        assert.ok(direct.some(draw => draw.geometry.hasAttribute('sfGunJoint')), ship.label);
        assert.ok(direct.some(draw => draw.material.customProgramCacheKey().includes('sf-plating-breach')), ship.label);
        cover(ship.label, direct);
        const release = hall.tintExemplars(direct);
        assert.ok(direct.some(tinted), ship.label);
        cover(ship.label + ' in the hall', direct);
        release();
      }
    }
  }
  // The loads round one opens with: steel, and a sprayed tag. Drawn as crowd carriers and as themselves.
  for (const [label, load] of [['billet', buildFoundryBillet({ radius: 40 })], ['crate', buildFoundrySpillCrate({ radius: 18 })]]) {
    const crowd = crowdProgramLayouts([load], { foundry: hall });
    cover(label, crowd.draws);
    crowd.dispose();
    const release = hall.tintExemplars([load]);
    cover(label + ' itself', [load]);
    release();
  }
  // What a ship wears while its own hull is still loading: its picture, and its paint.
  const { lodStandInFor } = await import('../src/render/visualOverrides.js');
  const { joinStandInBatch, syncStandInBatches } = await import('../src/render/standInBatch.js');
  const waiting = new THREE.Scene(), owner = new THREE.Group();
  const marker = lodStandInFor({ id: 1, type: 'ship', radius: 5 }, { assetId: 'SF_TEST_WAITING', bounds: { size: [2, 1, 1] },
    primitives: [new THREE.Texture(), null].map((map, i) => ({ name: 'P' + i, geometry: new THREE.BoxGeometry(),
      material: new THREE.MeshStandardMaterial({ map }), matrix: new THREE.Matrix4(), tags: { lod: 'lod2' } })) });
  waiting.add(owner.add(marker));
  assert.ok(joinStandInBatch(waiting, owner, marker));
  syncStandInBatches(waiting);
  const silhouettes = waiting.children.filter(child => child.isInstancedMesh);
  assert.equal(silhouettes.length, 2);
  cover('waiting ship', silhouettes);
  silhouettes.forEach(mesh => waiting.add(mesh));
  hall.tintBodies([], null, waiting);
  assert.ok(silhouettes.every(tinted), 'a waiting ship stands in the hall light');
  cover('waiting ship in the hall', silhouettes);
  hall.tintBodies([], cast.rockPool);
  const rocks = cast.rockDraws();
  assert.ok(rocks.length >= 6 && rocks.every(tinted), 'the rock pool draws under the hall light');
  cover('rock', rocks);
  assert.equal(missing.length, 0, 'links left for mid-round: ' + missing.slice(0, 12).join('; '));
  assert.ok(flightProgramFactory.declaredPrograms().length <= FLIGHT_PROGRAM_BUDGET);
});

test('emergent combat effects, gate discs and spent crystal chips are already in the declared table', async t => {
  const { createBakeFoundryLighting, createHeadlessContext, lightingScene } = await import('../scripts/engine/flight-programs.mjs');
  const { makeFoundryBodyLightMaterial } = await import('../src/render/arenaSets/foundryStoredLightMaterial.js');
  const { createEmergentPrimitivePools } = await import('../src/render/forceLanguage/emergentPrimitivePools.js');
  const { EmergentPayloadPresentation } = await import('../src/render/forceLanguage/emergentPayloadPresentation.js');
  const { makeProbeEntity } = await import('../src/render/precompile.js');
  const { opticCellPoolResources } = await import('../src/render/opticCellPresentation.js');
  const draws = [];
  const take = (label, root, wanted = () => true) => root.traverse(node => {
    if ((node.isMesh || node.isPoints) && wanted(node)) draws.push([label + ' ' + (node.name || node.material.name), node]);
  });
  const pools = createEmergentPrimitivePools();
  t.after(() => pools.dispose());
  take('emergent', pools.group);
  const payloads = new EmergentPayloadPresentation(new THREE.Scene(), { toLocal: (x, z, out) => out });
  t.after(() => payloads.dispose());
  take('payload', payloads.group);
  withCanvasDocument(() => {
    const factory = createVisualFactory(), gate = makeProbeEntity({ kind: 'gate' }, 0);
    for (const isWormhole of [false, true]) {
      take('gate', factory.build({ ...gate, data: { ...gate.data, isWormhole } }),
        node => /^Gate(Lens|Portal)/.test(node.material.name));
    }
  });
  assert.equal(draws.filter(([label]) => label.startsWith('gate ')).length, 4, 'each gate kind draws a lens and a portal');
  const chip = opticCellPoolResources().find(r => r.key === 'o:facet:dead');
  const disposers = [];
  t.after(() => disposers.forEach(dispose => dispose()));
  const hallLight = await createBakeFoundryLighting(disposers);
  draws.push(['spent chip', new THREE.Mesh(chip.geometry, chip.material)],
    ['spent chip pooled', new THREE.InstancedMesh(chip.geometry, chip.material, 1)],
    ['spent chip in the hall', new THREE.Mesh(chip.geometry, makeFoundryBodyLightMaterial(chip.material, hallLight))]);

  const profile = resolveFlightCapabilityProfile('desktop');
  const { canvas, gl } = createHeadlessContext(profile);
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Count driver links, not the cached program list: a released program would hide a new one.
  let links = 0, unresolved = 0;
  const link = gl.linkProgram;
  gl.linkProgram = program => { links++; return link(program); };
  renderer.spacefaceProgramFactory = { ...flightProgramFactory, bind(p, existing, sourceKey) {
    if (!existing) {
      const hit = flightProgramLookup(p, sourceKey);
      if (!hit || hit.missing) unresolved++;
    }
    return flightProgramFactory.bind(p, existing, sourceKey);
  } };
  renderer.compileFlightPrograms(flightProgramFactory.declaredPrograms(profile));
  const { scene, camera } = lightingScene(THREE, profile);
  renderer.setRenderTarget(new THREE.WebGLRenderTarget(4, 4));
  const missing = [];
  for (const [label, draw] of draws) {
    draw.visible = true;
    scene.add(draw);
    const linked = links, before = unresolved;
    renderer.compile(scene, camera);
    if (links !== linked || unresolved !== before) missing.push(label);
    scene.remove(draw);
  }
  assert.deepEqual(missing, [], 'links left for mid-fight: run node scripts/engine/world-stills.mjs programs --bake');
});

test('instanced shadow casters need no depth program of their own', async t => {
  // The renderer switches instancing with a uniform, so the plain casters' depth programs serve instanced
  // ones too: the bake has no instanced depth row, and loading needs no instanced stand-in to add one.
  const { createCaptureRenderer, lightingScene } = await import('../scripts/engine/flight-programs.mjs');
  const profile = resolveFlightCapabilityProfile('desktop');
  const { renderer, state } = createCaptureRenderer(THREE, profile, flightProgramFactory);
  t.after(() => renderer.dispose());
  renderer.compileFlightPrograms(flightProgramFactory.declaredPrograms(profile));
  const declared = new Set(renderer.info.programs);
  const drawDirect = renderer.renderBufferDirect;
  // Draw one caster through Three's real shadow pass and report the program its depth used.
  const shadowDraw = caster => {
    const { scene, camera } = lightingScene(THREE, profile);
    caster.position.set(0, 0, -5);
    caster.castShadow = true;
    caster.frustumCulled = false;
    scene.add(caster);
    const depth = [];
    renderer.renderBufferDirect = (...args) => {
      const [, , , material, object] = args;
      const links = state.links;
      drawDirect.apply(renderer, args);
      if (object === caster && material.isMeshDepthMaterial) {
        depth.push({ links: state.links - links, program: renderer.properties.get(material).currentProgram });
      }
    };
    renderer.render(scene, camera);
    assert.equal(depth.length, 1, 'the shadow pass drew the caster once');
    return depth[0];
  };
  const geometry = new THREE.BoxGeometry(), map = new THREE.Texture();
  for (const side of [THREE.FrontSide, THREE.DoubleSide]) {
    for (const cutout of [{}, { map, alphaTest: 0.5 }]) {
      for (const tinted of [false, true]) {
        const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ side, ...cutout }), 1);
        mesh.setMatrixAt(0, new THREE.Matrix4());
        if (tinted) mesh.setColorAt(0, new THREE.Color());
        const label = `instanced side=${side} cutout=${!!cutout.map} tinted=${tinted}`;
        const { links, program } = shadowDraw(mesh);
        assert.equal(links, 0, `${label} links its shadow mid-fight`);
        assert.ok(declared.has(program), `${label} draws its shadow with a table program`);
        assert.equal(program.spacefaceCanonicalVertexFeatures, true, `${label} takes instancing from a uniform`);
      }
    }
  }
  // Control: a morphing caster is in no table row. If this does not link, the checks above prove nothing.
  const morphing = new THREE.BoxGeometry();
  morphing.morphAttributes.position = [morphing.attributes.position.clone()];
  assert.equal(shadowDraw(new THREE.Mesh(morphing, new THREE.MeshStandardMaterial())).links, 1);
});

// The ribbon family is baked instanced. A plain mesh hands it no matrix, the card reads zeros, and the
// flame folds to a point with no error: the nose jets went unseen for two weeks that way.
test('a lone flame brings the instance matrix its shared program places it by', async () => {
  const { PlasmaRibbonPlume } = await import('../src/render/thruster/ribbon/plasmaRibbons.js');
  const { effects } = await import('../src/render/flightPrograms.generated.js');
  const ribbon = Object.values(effects).find((e) => e.name === 'ribbon');
  assert.match(ribbon.vertexShader, /instanceMatrix/);
  const flame = new PlasmaRibbonPlume(THREE, { stations: 40 });
  flame.update(1 / 60, { x: 5, y: -14, z: 9, aftX: 0, aftZ: 1 }, { drive: 1 });
  assert.equal(flame.mesh.isInstancedMesh, true);
  assert.equal(flame.mesh.count, 1);
  const seat = new THREE.Matrix4(), at = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3();
  flame.mesh.getMatrixAt(0, seat);
  seat.decompose(at, turn, size);
  assert.deepEqual(at.toArray(), [5, -14, 9]);
  assert.ok(turn.angleTo(new THREE.Quaternion()) < 1e-6 && Math.abs(size.x - 1) < 1e-6);
  flame.dispose();
});
