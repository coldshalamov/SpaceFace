import test from 'node:test';
import assert from 'node:assert/strict';
// Source identities include the expanded Three shader chunks: resolve 'three' to the player's build.
import '../scripts/test-kit/register.mjs';
const THREE = await import('three');
const { flightProgramFactory } = await import('../src/render/programTable.js');
const { effects } = await import('../src/render/flightPrograms.generated.js');
const { effectKey } = await import('../scripts/engine/flight-programs.mjs');
const { SpaceRenderGraph } = await import('../src/render/post/spaceRenderGraph.js');

// A WebGL2 stand-in that records which shared-program branch (sfEffectMode) each draw runs with.
// Every linked program reports the same active uniforms; Three uploads only those the material's
// bound uniforms carry, exactly as on a real driver.
function recordingContext() {
  const canvas = {
    width: 64, height: 64, style: {},
    addEventListener() {}, removeEventListener() {}, setAttribute() {},
  };
  const constants = new Map();
  const names = new Map();
  const constant = (name) => {
    if (!constants.has(name)) {
      const value = 0x1000 + constants.size;
      constants.set(name, value);
      names.set(value, name);
    }
    return constants.get(name);
  };
  const active = [
    { name: 'sfEffectMode', type: 0x1404, size: 1 },
    { name: 'uExposure', type: 0x1406, size: 1 },
    { name: 'tScene', type: 0x8b5e, size: 1 },
    { name: 'tDiffuse', type: 0x8b5e, size: 1 },
  ];
  const programValues = new Map();
  const draws = [];
  let current = null;
  const valuesOf = (program) => {
    if (!programValues.has(program)) programValues.set(program, {});
    return programValues.get(program);
  };
  const draw = () => draws.push({ program: current, mode: valuesOf(current).sfEffectMode });
  const context = new Proxy({
    canvas,
    drawingBufferWidth: 64,
    drawingBufferHeight: 64,
    getContextAttributes: () => ({ alpha: true, depth: true }),
    getExtension: () => null,
    getParameter(value) {
      switch (names.get(value)) {
        case 'VERSION': return 'WebGL 2.0 stub';
        case 'ALIASED_LINE_WIDTH_RANGE': return [1, 1];
        default: return 16;
      }
    },
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getProgramParameter(_program, value) {
      if (value === constant('ACTIVE_UNIFORMS')) return active.length;
      if (value === constant('ACTIVE_ATTRIBUTES')) return 1;
      return true;
    },
    getActiveUniform: (_program, index) => active[index],
    getActiveAttrib: () => ({ name: 'position', type: 0x8b51, size: 1 }),
    getAttribLocation: () => 0,
    getUniformLocation: (_program, name) => name,
    getProgramInfoLog: () => '',
    getShaderInfoLog: () => '',
    getShaderParameter: () => true,
    checkFramebufferStatus: () => constant('FRAMEBUFFER_COMPLETE'),
    isContextLost: () => false,
    useProgram(program) { current = program; },
    uniform1i(location, value) { valuesOf(current)[location] = value; },
    drawArrays: draw,
    drawElements: draw,
  }, {
    get(target, key) {
      if (key in target) return target[key];
      if (/^[A-Z0-9_]+$/.test(key)) return constant(key);
      if (key.startsWith('create')) return () => ({});
      return () => {};
    },
  });
  return { canvas, context, draws };
}

function compositeFixture() {
  const { canvas, context, draws } = recordingContext();
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.spacefaceProgramFactory = flightProgramFactory;
  const graph = new SpaceRenderGraph(renderer, { ao: false, bloom: true, renderScale: 1 });
  graph.setSize(64, 64);
  // The graph's composite binds whatever the attached atmosphere reports and flips uNocturneAtmosphere
  // to match: an industrial dust field, then open vacuum.
  const atmosphere = { dusty: false };
  graph.attachAtmosphere({
    setScaleCap() {}, setSize() {}, invalidateHistory() {},
    prepareResources() {}, getDiagnostics: () => ({ targets: 0 }),
    bindComposite(u) { u.uNocturneAtmosphere.value = atmosphere.dusty ? 1 : 0; },
  });
  const bloomTarget = graph.bloomTargets[0];
  assert.ok(bloomTarget, 'the bloom chain is live');
  const presentFrame = (slowTimeMask = null) => {
    // The last post pass before the composite is a bloom upsample on the same shared program.
    graph.quad.render(renderer, graph.bloomUpsampleMaterial, bloomTarget);
    const bloomDraw = draws.at(-1);
    assert.equal(graph._renderComposite(null, slowTimeMask), true);
    return { bloomDraw, compositeDraw: draws.at(-1) };
  };
  return {
    graph, atmosphere, presentFrame, renderer,
    dispose() { graph.dispose(); renderer.dispose(); },
  };
}

// Every composite variant the game switches into during flight: walking into dust, aiming
// telekinesis (the bullet-time mask) and the photo filter. Each must hand the picture back.
const ROUND_TRIPS = [
  ['uNocturneAtmosphere', 'the atmosphere leaves', (h, on) => { h.atmosphere.dusty = on; }],
  ['uSlowTimeMaskReady', 'telekinesis aim ends', (h, on) => { h.mask = on ? new THREE.Texture() : null; }],
  ['uPhotoGrade', 'the photo filter closes', (h, on) => { h.graph.setPhotoFilters({ enabled: on }); }],
];

test('entering dust, TK aim and photo grade in either order uses links from the loading veil', async () => {
  const h = compositeFixture();
  await h.graph.prepareResources({ camera: new THREE.PerspectiveCamera() });
  const links = [];
  h.renderer.onFlightGpuSubmission = (kind, name) => { if (kind === 'programLinks') links.push(name); };
  for (const order of [ROUND_TRIPS, ROUND_TRIPS.slice().reverse()]) {
    for (let mask = 0; mask < 8; mask++) {
      for (const [, , toggle] of order) toggle(h, false);
      for (const [i, [, , toggle]] of order.entries()) toggle(h, !!(mask & (1 << i)));
      h.presentFrame(h.mask);
      assert.ok(h.graph._renderComposite(h.graph.distortionTarget, h.mask));
    }
  }
  assert.deepEqual(links, []);
  h.dispose();
});

for (const [uniform, event, set] of ROUND_TRIPS) {
  test(`the composite draws the world again after ${event} (${uniform} round trip)`, () => {
    const h = compositeFixture();
    h.mask = null;
    const first = h.presentFrame();
    // Branch numbers are sorted by source hash and can change after every bake.
    // The pyramid filters keep their shared flight-table branch; the final composite draws
    // its own native program (DRAW-29), so it can never inherit the bloom pass's branch.
    const family = effects.find(entry => entry.name === 'composite');
    const mode = m => family.keys.indexOf(effectKey(m.vertexShader, m.fragmentShader, m.defines));
    const bloom = mode(h.graph.bloomUpsampleMaterial);
    assert.ok(bloom >= 0, 'the bloom upsample is a branch of the shared filter program');
    assert.equal(mode(h.graph.compositeMaterial), -1,
      'the final composite is not a branch of the bloom filter program');
    assert.equal(first.bloomDraw.mode, bloom, 'the bloom upsample runs its own branch');
    assert.notStrictEqual(first.compositeDraw.program, first.bloomDraw.program,
      'the composite draws its own program, distinct from the bloom pass');
    assert.equal(first.compositeDraw.mode, undefined, 'the native composite selects no shared branch');

    const version = h.graph.compositeMaterial.version;
    set(h, true);
    const active = h.presentFrame(h.mask);
    assert.strictEqual(active.compositeDraw.program, first.compositeDraw.program,
      `entering the ${uniform} look keeps the composite's program (no relink)`);
    assert.equal(h.graph.compositeMaterial.version, version, 'activating a look never replaces a program');
    assert.equal(h.graph.compositeMaterial.uniforms[uniform].value, 1, `the ${uniform} variant was drawn`);

    set(h, false);
    const back = h.presentFrame(h.mask);
    assert.equal(h.graph.compositeMaterial.uniforms[uniform].value, 0);
    assert.strictEqual(back.compositeDraw.program, first.compositeDraw.program,
      `after ${event}, the composite draws the world on its own program, not the bloom pass before it`);
    assert.notStrictEqual(back.compositeDraw.program, back.bloomDraw.program);
    assert.equal(h.graph.compositeMaterial.version, version, 'leaving a look never replaces a program');
    h.dispose();
  });
}

async function flightFixture() {
  const { createDrawMisses, createFlightVisibility } = await import('../src/render/flightVisibility.js');
  const { canvas, context } = recordingContext();
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 1000);
  camera.position.z = 100;
  const counts = createDrawMisses();
  const state = { mode: 'flight', entities: new Map(), render: { drawMisses: counts }, playerId: 1 };
  const owner = {
    scene, renderer, state, cam: { obj: camera }, _renderGraph: { sceneTarget: null },
    viewport: { width: 64, height: 64 }, _meshes: new Map(), _entityFrame: { records: [] },
  };
  function ship(id) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    const entity = { id, type: 'ship', pos: mesh.position, mesh };
    state.entities.set(id, entity);
    owner._meshes.set(id, mesh);
    scene.add(mesh);
    owner._entityFrame.records.push({ entity, mesh });
    return entity;
  }
  const present = createFlightVisibility(owner, counts);
  return { scene, counts, ship, owner, frame() { renderer.render(scene, camera); present(); } };
}

test('the world colour pass submits plasma, mixed fleet layers and ribbon lanes only with their own hull', async () => {
  const { PlasmaStreamSystem } = await import('../src/render/thruster/systems/plasmaStream.js');
  const { ContinuousPlumeSystem } = await import('../src/render/thruster/systems/continuousPlume.js');
  const { OverflowRibbonJets } = await import('../src/render/thruster/systems/overflowRibbonJets.js');
  const { listThrusterRecipePacks } = await import('../src/render/thruster/recipes/registry.js');
  const { createRibbonTrailBatch } = await import('../src/render/engineTrailSurfaces.js');
  const { scene, ship, frame, counts } = await flightFixture();
  const player = ship(1), first = ship(2), second = ship(3);
  const plasma = new PlasmaStreamSystem(THREE);
  plasma.attach(scene);
  const sockets = [{ x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 }];
  for (let i = 0; i < 5; i++) {
    plasma.update(1/60, sockets, { drive: 1, throttle: 1, boost: 0, speed: 160, speedDrive: 0.6 }, {}, player);
  }
  const { PlayerRetroJets, applyPlayerRetroVolume } = await import('../src/render/thruster/systems/playerRetroVolume.js');
  const retro = new PlayerRetroJets(THREE);
  retro.attach(scene);
  for (let i = 0; i < 5; ++i) applyPlayerRetroVolume(retro, sockets, 1, 1 / 60, {});
  let retroDraws = 0;
  retro.group.traverse(o => { if (o.isMesh) o.onAfterRender = () => ++retroDraws; });
  const jets = new OverflowRibbonJets(THREE);
  jets.attach(scene);
  const braking = jets.claim(first.id, 0, 0);
  braking.shape.drive = 1;
  jets.endFrame(1/60);
  let brakes = 0;
  braking.plume.mesh.onAfterRender = () => { brakes++; };
  const batch = createRibbonTrailBatch(scene, { capacity: 2, nSeg: 8 });
  const fleet = new ContinuousPlumeSystem(THREE, listThrusterRecipePacks()[0].main, { maxSockets: 2 });
  scene.add(fleet.group);
  fleet.beginUpdate({});
  for (const e of [first, second]) {
    const lane = batch.acquire('#fff', 1);
    lane.follow(0, 0, 0, 1/60, e, 1, 100, 0.01);
    lane.follow(10, 0, 0, 1/60, e, 1, 100, 0.01);
    lane.rebuild(1, 0, 1, 1);
    fleet.writeEntity(1/60, 1, sockets, { entityId: e.id, throttle: 1 },
      { plumeDrive: 1, boostBlend: 0, ignition: 0 }, 1);
  }
  fleet.endUpdate(1/60);
  let plasmaDraws = 0, layers = 0, trailIndices = 0;
  plasma.group.traverse(o => { if (o.isMesh) o.onAfterRender = () => ++plasmaDraws; });
  fleet.group.traverse(o => { if (o.isMesh) o.onAfterRender = () => { layers += o.count; }; });
  batch.mesh.onAfterRender = (r, s, c, g, m, group) => { trailIndices += group.count; };
  frame();
  const full = layers;
  assert.equal(brakes, 1);
  assert.ok(retroDraws > 0);
  applyPlayerRetroVolume(retro, sockets, 0, 1 / 60, {});
  assert.ok(retro.group.visible, 'a brake release still has live exhaust');
  retroDraws = brakes = 0;
  assert.ok(plasmaDraws && full && trailIndices === 2 * 7 * 6, JSON.stringify({plasmaDraws,full,trailIndices}));
  first.mesh.visible = player.mesh.visible = false;
  plasmaDraws = layers = trailIndices = 0;
  frame();
  assert.equal(plasmaDraws, 0);
  assert.equal(brakes, 0);
  assert.equal(retroDraws, 0);
  assert.equal(layers, full / 2);
  assert.equal(trailIndices, 7 * 6);
  second.mesh.visible = false;
  layers = trailIndices = 0;
  frame();
  assert.equal(layers + trailIndices, 0);
  assert.equal(counts.plumeFrames, 2);
  assert.equal(counts.plumeWithoutHull, 0);
});

test('first sight draws the actual low-detail hull, then the arriving full model, with no empty frame', async () => {
  const { poolStandInLeaves } = await import('../src/render/partsLibrary.js');
  const { installBoundaryResolvingMarker, detachBoundaryResolvingMarker, materializeBoundaryResolvingMarker, setBoundaryStandInResolver } = await import('../src/render/visualOverrides.js');
  const { owner, scene, ship, frame, counts } = await flightFixture();
  const body = ship(7);
  const full = body.mesh;
  const root = new THREE.Group();
  scene.add(root);
  root.add(full);
  owner._entityFrame.records[0].mesh = body.mesh = root;
  owner._meshes.set(7, root);
  const low = new THREE.BoxGeometry(2, 1, 1);
  const record = { bounds: { size: [2, 1, 1] }, primitives: [
    { geometry: full.geometry, material: full.material, tags: { lod: 'lod0' } },
    { geometry: low, material: full.material, tags: { lod: 'lod2' } },
  ] };
  setBoundaryStandInResolver(() => record);
  try {
    installBoundaryResolvingMarker(root, body, { standInFile: 'arriving.glb', standInTargetLength: 2 });
    full.visible = false;
    root.userData.geometryPending = true;
    frame();
    assert.equal(counts.standInDraws, 1);
    assert.equal(owner.renderer.info.render.calls, 1);
    assert.equal(root.userData.resolvingMarker.userData.admissionStandInHull, true);
    const other = new THREE.Group();
    scene.add(other);
    installBoundaryResolvingMarker(other, body, { standInFile: 'arriving.glb', standInTargetLength: 2 });
    const marker = root.userData.resolvingMarker;
    const previousWindow = globalThis.window;
    try {
      // During sector admission paired leaves publish their proxies immediately.
      globalThis.window = { SF: { state: { render: { liveSectorGpuAdmission: true } } } };
      poolStandInLeaves(scene, root, marker);
      poolStandInLeaves(scene, other, materializeBoundaryResolvingMarker(other));
    } finally {
      if (previousWindow === undefined) delete globalThis.window;
      else globalThis.window = previousWindow;
    }
    const leaf = marker.userData.standInMergedGroup.children[0];
    assert.equal(leaf.isMesh, false);
    detachBoundaryResolvingMarker(root);
    root.userData.geometryPending = false;
    frame();
    assert.equal(counts.standInDraws, 2, 'the detached proxy covers the refused replacement');
    assert.equal(leaf.isMesh, false, 'the loan does not steal the slot from the batch');
    full.visible = true;
    frame();
    assert.equal(owner.renderer.info.render.calls, 1);
    assert.equal(counts.standInDraws, 2);
    assert.equal(root.__sfResidentLoan, null);
    assert.equal(counts.popIn, 0);
  } finally { setBoundaryStandInResolver(null); }
});

test('a wreck remount has exactly one submitting owner even when its ready successor misses the colour list', async () => {
  const { render } = await import('../src/render/renderer.js');
  const { owner, scene, ship, frame, counts } = await flightFixture();
  const e = ship(7);
  e.type = 'wreck';
  e.occupantGeneration = 5;
  const previous = e.mesh;
  const next = new THREE.Mesh(previous.geometry, previous.material);
  const pictures = [];
  previous.onAfterRender = () => pictures.push('old');
  next.onAfterRender = () => pictures.push('new');
  owner._unbindPresentationMesh = () => {};
  frame();
  render._retireAppearanceMesh.call(owner, e, previous, next);
  scene.add(next);
  owner._meshes.set(e.id, next);
  owner._entityFrame.records[0].mesh = e.mesh = next;
  next.layers.disable(0);
  frame();
  next.layers.enable(0);
  frame();
  assert.deepEqual(pictures, ['old', 'old', 'new']);
  assert.equal(counts.retainedDraws, 1);
  assert.equal(counts.disappeared, 0);
  assert.equal(owner._rebuildBridges.get(e.id).drawnReplacement, next);
});

test('two nozzles on one program bind independent histories and a held frame writes neither buffer', async () => {
  const { ContrailTrail } = await import('../src/render/thruster/ribbon/contrailTrail.js');
  const { canvas, context } = recordingContext();
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const writes = [], bindings = [];
  context.getUniformBlockIndex = () => 0;
  context.uniformBlockBinding = (_, index, binding) => bindings.push(binding);
  context.bufferSubData = (target, offset, bytes) => {
    if (target === context.UNIFORM_BUFFER) writes.push(bytes);
  };
  const trails = [new ContrailTrail(THREE), new ContrailTrail(THREE)];
  for (const [i, trail] of trails.entries()) {
    trail.attach(scene);
    for (let x = 0; x < 18; x++) trail.update(1/60, {x, y: 0, z: i}, { drive: 1, throatRadius: 1 });
  }
  renderer.render(scene, camera);
  assert.equal(writes.length, 2);
  assert.notEqual(writes[0].buffer, writes[1].buffer);
  assert.notEqual(bindings[0], bindings[1]);
  renderer.render(scene, camera);
  assert.equal(writes.length, 2);
  assert.deepEqual(bindings.slice(0, 2), bindings.slice(2, 4));
  trails[1].update(1/60, {x: 20, y: 0, z: 1}, {drive: 1, throatRadius: 1});
  renderer.render(scene, camera);
  assert.equal(writes.length, 3);
  assert.equal(writes[2].buffer, trails[1]._path.buffer);
  for (const trail of trails) trail.dispose();
});

test('a field handback keeps drawing between publications, then yields to the returning owner', async () => {
  const { owner, scene, ship, frame, counts } = await flightFixture();
  const rock = ship(90);
  rock.type = 'asteroid';
  rock.occupantGeneration = 11;
  const field = { id: rock.id, type: 'asteroid', pos: rock.pos.clone(), radius: 5, fieldResident: true };
  let draws = 0;
  rock.mesh.onAfterRender = () => draws++;
  frame();
  owner._entityFrame.records.length = 0;
  owner.state.entities.delete(rock.id);
  owner._meshes.delete(rock.id);
  scene.remove(rock.mesh);
  owner.state.world = { asteroidField: { byId: new Map([[rock.id, field]]) } };
  frame();
  frame();
  assert.equal(draws, 3, 'the preceding mesh remains until the field row can submit');
  const next = new THREE.Mesh(rock.mesh.geometry, rock.mesh.material);
  next.onAfterRender = () => draws++;
  scene.add(next);
  owner._meshes.set(field.id, next);
  owner._entityFrame.records.push({ entity: field, mesh: next });
  frame();
  assert.equal(draws, 4, 'the returning field gets exactly one turn');
  assert.equal(counts.popIn, 0);
  owner._entityFrame.records.length = 0;
  owner.state.world.asteroidField.byId.clear();
  scene.remove(next);
  frame();
  assert.equal(draws, 4, 'a departed field body is not resurrected');
});

test('the cargo envelope submits at the edge even when the child sphere misses the frustum', async () => {
  const { ship, frame, counts } = await flightFixture();
  const pod = ship(44);
  pod.type = 'payload';
  pod.radius = 5;
  pod.mesh.position.x = 66;
  let calls = 0;
  pod.mesh.onAfterRender = () => calls++;
  frame();
  assert.equal(calls, 1);
  pod.mesh.position.x = 12;
  frame();
  assert.equal(calls, 2);
  assert.equal(counts.popIn, 0);
});

test('a placed yard prop draws on its first pose before its pooled root turns on', async () => {
  const { ship, frame, counts } = await flightFixture();
  frame();
  const prop = ship(77);
  prop.type = 'beacon';
  prop.data = { placeId: 'place_ore_bulk_container' };
  prop.mesh.visible = false;
  prop.occupantGeneration = 1;
  let draws = 0;
  prop.mesh.onAfterRender = () => draws++;
  frame();
  assert.equal(draws, 1);
  prop.mesh.visible = true;
  frame();
  assert.equal(draws, 2);
  assert.equal(counts.disappeared, 0);
});

test('a turn back from outside the view uses the last actual pose, and still counts a missed interior picture', async () => {
  const { owner, ship, frame, counts } = await flightFixture();
  const pilot = ship(9);
  pilot.occupantGeneration = 9;
  owner.state.simTime = 1;
  pilot.mesh.position.x = 100;
  frame();
  pilot.mesh.position.x = 0;
  owner.state.simTime += 1 / 60;
  frame();
  assert.equal(counts.popIn, 0);
  const missing = ship(10);
  missing.mesh.visible = false;
  frame();
  missing.mesh.visible = true;
  frame();
  assert.equal(counts.lateFirstDraw, 1);
});

test('Ceres binds the mechanical wreck surface before a detached hull is admitted and names an unprepared attachment', async () => {
  const { owner, ship, counts } = await flightFixture();
  const { state, renderer, scene, cam } = owner;
  const { prepareAdventureSector } = await import('../src/render/instanceLayer/sectorResidency.js');
  const { deadenPackagedHulkSteps } = await import('../src/render/visualFactory.js');
  const { installFlightGpuCounters } = await import('../src/render/pipelineReadiness.js');
  const { residencyOptionsForBoundary, prepareAuthoredVisualPipelines, authoredCompileOwner } = await import('../src/render/partsLibrary.js');
  const { canonicalizeObjectSurfaceProgramKeys } = await import('../src/render/illustratedSurface.js');
  const { WRECK_BURNT_PLATE_KEY } = await import('../src/render/authoredMaterialProfiles.js');
  const { flightBindings } = await import('../src/render/programTable.js');
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshPhysicalMaterial({ name: 'Material_Mechanical' });
  const entity = ship(82);
  entity.type = 'wreck';
  entity.occupantGeneration = 63;
  entity.data = { hulkOfDefId: 'ship_kestrel' };
  entity.pos.x = 18;
  state.world = { currentSectorId: 'sector_ceres_belt' };
  state.render.renderer = renderer;
  cam.obj.updateMatrixWorld(true);
  renderer.spacefaceProgramFactory = flightProgramFactory;
  let revealed = false;
  installFlightGpuCounters(renderer, state.render, () => revealed);
  const previous = globalThis.window;
  globalThis.window = { SF: { state } };
  try {
    let warm, released = false;
    await prepareAdventureSector(owner, state.world.currentSectorId, {
      lease: {
        isActive: () => !released, release() { released = true; },
        load: async url => ({ bounds: { size: [1, 1, 1] }, primitives: [{ geometry, material, name: url }] }),
      },
      yieldToMain: async () => {},
      prepare: async (_, subjects) => {
        const wreck = subjects.find(root => root.userData.hulkDeadBody);
        if (!wreck) return;
        warm = wreck.children[0].material;
        renderer.compile(flightBindings(subjects), cam.obj, scene);
      },
    });
    assert.ok(warm?.customProgramCacheKey().includes(WRECK_BURNT_PLATE_KEY));
    assert.ok(!material.customProgramCacheKey().includes(WRECK_BURNT_PLATE_KEY));
    const body = new THREE.Group();
    body.name = 'wreck_PackagedBody';
    body.add(new THREE.Mesh(geometry, material));
    for (const _ of deadenPackagedHulkSteps(body)) {}
    canonicalizeObjectSurfaceProgramKeys(body);
    state.render.compileObjectPipelines = root => {
      renderer.compile(root, cam.obj, scene);
      return { skipped: false };
    };
    const options = residencyOptionsForBoundary(entity, entity.mesh, renderer);
    revealed = true;
    await prepareAuthoredVisualPipelines(body, options);
    assert.equal(counts.lateCompile, 0, 'the first wreck and retained specimen reuse the preflight link');
    const attachment = new THREE.Mesh(geometry, new THREE.ShaderMaterial());
    body.add(attachment);
    await prepareAuthoredVisualPipelines(body, options);
    assert.equal(counts.lateCompile, 1);
    const [link] = state.render.drawEvents;
    assert.deepEqual([link.id, link.life, link.kind, link.asset], [82, 63, 'wreck', 'ship_kestrel']);
    assert.ok(link.distance >= 100 && link.x > 32);
    assert.equal(authoredCompileOwner(body), undefined);
    let disposed = false;
    warm.addEventListener('dispose', () => { disposed = true; });
    owner._adventureSector.lease.release();
    assert.ok(disposed);
  } finally { globalThis.window = previous; }
});
