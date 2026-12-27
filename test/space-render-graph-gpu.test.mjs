import assert from 'node:assert/strict';
import test from 'node:test';
import { HalfFloatType, OneFactor, PerspectiveCamera, RedFormat, Scene, UnsignedByteType, UnsignedInt101111Type } from 'three';
import { createHallShafts } from '../src/render/post/hallShafts.js';
import { RETRY_WORLD_DRAW, SpaceRenderGraph } from '../src/render/post/spaceRenderGraph.js';
import { BLOOM_DOWNSAMPLE_FRAG, BLOOM_UPSAMPLE_FRAG } from '../src/render/post/postPresentation.js';

test('fullscreen changes resize the final world once and retain an unchanged capped raster', () => {
  const graph = new SpaceRenderGraph({
    isWebGLRenderer: true, capabilities: { isWebGL2: true, maxSamples: 0 },
  }, { qualityPreset: 'medium', ao: false, packedHdr: 'off', sceneSamples: 0 });
  try {
    graph.setSize(1280, 720);
    const world = graph.sceneTarget;
    const bloom = graph.bloomTargets[0];
    const changes = [];
    const allocate = graph._allocate.bind(graph);
    graph._allocate = () => { allocate(); changes.push([graph.sceneTarget.width, graph.sceneTarget.height]); };
    graph.setSize(1920, 1080, { renderScale: 2 / 3 });
    assert.equal(graph.sceneTarget, world);
    assert.equal(graph.bloomTargets[0], bloom);
    assert.equal(graph._casActive(), true);
    graph._ensureCasTarget();
    graph.setSize(1280, 720, { renderScale: 1 });
    assert.equal(graph.casTarget, null);
    assert.deepEqual(changes, []);
    graph.setSize(1920, 1200, { renderScale: 0.6 });
    assert.deepEqual(changes, [[1152, 720]]);
    graph.setSize(1920, 1200, { renderScale: 1 });
    assert.deepEqual(changes.at(-1), [1920, 1200]);
  } finally { graph.dispose(); }
});

test('occlusion follows focal length and reconstructs view-space depth through the same lens', () => {
  const graph = new SpaceRenderGraph({
    isWebGLRenderer: true, capabilities: { isWebGL2: true, maxSamples: 0 },
  }, { qualityPreset: 'high', ao: true, packedHdr: 'off' });
  graph.quad.render = () => true;
  try {
    const camera = new PerspectiveCamera(50, 16 / 9, 1, 14000);
    for (const [height, scale, zoom] of [[900, 0.5, 1], [1080, 0.5, 1.5], [720, 0.25, 1]]) {
      graph.setSize(height * 16 / 9, height, { aoScale: scale });
      camera.zoom = zoom;
      camera.setViewOffset(1920, 1080, 0, 33, 1920, 1080);
      camera.updateProjectionMatrix();
      assert.equal(graph._renderAo(camera), true);
      const ao = graph.aoMaterial.uniforms, blur = graph.blurMaterial.uniforms;
      const spread = ao.uPixelSpread.value;
      assert.equal(blur.uPixelSpread.value, spread);
      const { x, y, z, w } = blur.uViewZ.value;
      for (const distance of [2, 65, 315, 1080]) {
        const p = camera.projectionMatrix.elements;
        const depth = ((p[14] - p[10] * distance) / distance + 1) / 2;
        const inverseW = depth * y + w;
        assert.ok(Math.abs((depth * x + z) / inverseW + distance) < 1e-6);
        const projected = ao.uRadius.value * inverseW / spread;
        const expected = ao.uRadius.value / distance * p[5] * graph.aoTarget.height * 0.5;
        assert.ok(Math.abs(projected - expected) < 1e-6);
      }
    }
  } finally { graph.dispose(); }
});

test('animated exposure matches a full options update without rechecking post storage', () => {
  const graph = new SpaceRenderGraph({
    isWebGLRenderer: true, capabilities: { isWebGL2: true, maxSamples: 0 },
  }, { qualityPreset: 'medium', packedHdr: 'off' });
  try {
    graph.setSize(1280, 720);
    graph.setOptions({ exposure: 0.923 });
    const reference = { ...graph.options };
    const uniform = graph.compositeMaterial.uniforms.uExposure;
    graph._resolveTargetFormat = () => assert.fail('target format probe during adaptation');
    graph._syncBloomTargets = () => assert.fail('bloom reconfiguration during adaptation');
    graph.setExposure(1.125);
    assert.equal(uniform.value, 1.125);
    assert.equal(graph.options.exposure, 1.125);
    graph.setExposure(0.923);
    assert.equal(uniform.value, reference.exposure);
    assert.deepEqual(graph.options, reference);
  } finally { graph.dispose(); }
});

test('post options keep compatible storage and prepare every new attachment at unchanged display size', async () => {
  const initialized = new Set();
  const graph = new SpaceRenderGraph({
    isWebGLRenderer: true, capabilities: { isWebGL2: true, maxSamples: 0 },
    setRenderTarget() {}, initRenderTarget(target) { initialized.add(target); }, render() {},
  }, { ao: true, qualityPreset: 'high', bloomLevels: 1, packedHdr: 'off' });
  try {
    graph.setSize(1280, 720);
    const { sceneTarget, distortionTarget, aoTarget } = graph;
    const first = graph.bloomTargets[0];
    const options = { camera: new PerspectiveCamera() };
    await graph.prepareResources(options);
    assert.equal((await graph.prepareResources(options)).reused, true);
    let disposed = 0;
    aoTarget.addEventListener('dispose', () => disposed++);
    graph.setOptions({ aoScale: 0.25 });
    assert.equal(disposed, 1);
    assert.equal(graph.bloomTargets[0] === first, true);
    await graph.prepareResources(options);
    assert.ok(initialized.has(graph.aoTarget) && initialized.has(graph.aoBlurTarget));
    graph.setOptions({ bloomLevels: 2 });
    await graph.prepareResources(options);
    assert.equal(graph.bloomTargets.length, 4);
    assert.ok(initialized.has(graph.bloomTargets[3]));
    graph.setOptions({ compactBloom: true, ao: false });
    assert.equal(graph.aoTarget, null);
    assert.equal(graph.bloomTargets[0].width, 320);
    assert.equal(graph._bloomPasses[0].target === graph.bloomTargets[0], true);
    assert.equal(graph.sceneTarget === sceneTarget && graph.distortionTarget === distortionTarget, true);
  } finally { graph.dispose(); }
});

test('one static triangle covers all post draws and follows the active bloom targets', () => {
  let target, source, draws = 0;
  const renderer = {
    isWebGLRenderer: true, capabilities: { isWebGL2: true }, autoClear: true,
    setRenderTarget(next) { target = next; },
    renderQuadPass(scene, camera) {
      assert.equal(scene.matrixWorldAutoUpdate || camera.matrixWorldAutoUpdate || renderer.autoClear, false);
      const { material, geometry } = scene.children[0];
      assert.equal(geometry.index, null);
      assert.deepEqual([...geometry.attributes.position.array], [-1,-1,0, 3,-1,0, -1,3,0]);
      assert.deepEqual([...geometry.attributes.uv.array], [0,0, 2,0, 0,2]);
      const u = material.uniforms;
      assert.equal(u.tDiffuse.value === source.texture, true);
      const spacing = source === graph.sceneTarget ? graph._firstBloomDivisor() / 2 : 1;
      assert.deepEqual(u.uTexel.value.toArray(), [spacing / source.width, spacing / source.height]);
      source = target;
      draws++;
    },
  };
  const graph = new SpaceRenderGraph(renderer, { ao: false, bloom: true, bloomStrength: 1 });
  try {
    for (const [w, h, bloomLevels] of [[1365, 767, 4], [1365, 767, 1], [1920, 1080, 3]]) {
      graph.setSize(w, h, { bloomLevels });
      draws = 0;
      source = graph.sceneTarget;
      assert.ok(graph._renderBloom());
      assert.equal(draws, graph.bloomTargets.length * 2 - 1);
      assert.equal(target === graph.bloomTargets[0], true);
      assert.equal(renderer.autoClear, true);
    }
    let disposed = 0;
    graph.quad.mesh.material.addEventListener('dispose', () => disposed++);
    graph.dispose();
    assert.equal(disposed, 1);
  } finally {
    if (graph.sceneTarget) graph.dispose();
  }
});

test('only discard world depth when no later pass reads it', () => {
  let bound, discards = 0;
  const gl = {
    FRAMEBUFFER: 0x8d40, DEPTH_ATTACHMENT: 0x8d00,
    invalidateFramebuffer(buffer, attachments) {
      assert.ok(bound === graph.sceneTarget);
      assert.equal(buffer, this.FRAMEBUFFER);
      assert.deepEqual(attachments, [this.DEPTH_ATTACHMENT]);
      discards++;
    },
  };
  const renderer = {
    isWebGLRenderer: true, capabilities: { isWebGL2: true, maxSamples: 0 },
    getRenderTarget: () => bound, setRenderTarget(next) { bound = next; },
    getContext: () => gl, clear() {}, render() {},
  };
  const graph = new SpaceRenderGraph(renderer, { ao: false, packedHdr: 'off', bloomStrength: 1 });
  const camera = new PerspectiveCamera(), scene = new Scene(), room = new Scene();
  scene.add(room);
  const hall = createHallShafts(scene, room, { x: 0, dir: 1, hx: 60, z: 0, doorHalfWidth: 8 }, 0, []);
  const draw = expected => {
    assert.ok(graph.render(scene, camera));
    assert.equal(discards, expected);
  };
  try {
    graph.setSize(801, 603);
    draw(1);
    hall.frame(0, camera, null, 0, 1, 1, false);
    draw(1);
    assert.ok(graph.bloomDownsampleMaterial.uniforms.tHallDepth.value === graph.depthTexture);
    room.visible = false;
    graph.setOptions({ ao: true });
    draw(1);
    graph.setOptions({ ao: false, bloom: false });
    graph.attachAtmosphere({ active: true, setSize() {}, invalidateHistory() {}, render() {}, bindComposite() {} });
    draw(1);
    graph.atmosphere.active = false;
    draw(2);
    graph.sceneTarget.samples = 4;
    draw(2);
  } finally { hall.dispose(); graph.dispose(); }
});

function fixture({ ao, shadows, fail = false } = {}) {
  const events = [];
  const camera = {};
  const scene = { overrideMaterial: null };
  const origin = { displayFrameId: 2, renderFrameId: 3, simTick: 4 };
  let active;
  const timers = {
    begin(label, frame) {
      assert.equal(active, undefined, 'GPU groups never nest');
      assert.equal(frame, origin);
      active = label;
      return true;
    },
    end() {
      assert.ok(active, 'a timer needs a matching begin');
      active = undefined;
    },
  };
  let target = 'previous';
  const renderShadows = () => {
    if (shadows) events.push(['depth', active]);
  };
  const draw = (label) => {
    renderer.shadowMap.render([{ shadow: { autoUpdate: true } }], scene, camera);
    events.push([label, active]);
    if (fail) throw new Error('draw fault');
  };
  const renderer = {
    shadowMap: { enabled: shadows, render: renderShadows },
    autoClear: false,
    getRenderTarget: () => target,
    setRenderTarget: (next) => { target = next; },
    clear() {},
    render: () => draw('scene'),
  };
  const graph = Object.assign(Object.create(SpaceRenderGraph.prototype), {
    renderer, options: { ao, vignette: 0.125 }, sceneTarget: {},
    compositeMaterial: { uniforms: { uVignette: { value: 0.125 }, uPresentationScale: { value: { set() {} } } } },
    _renderAo() { events.push(['ao', active]); },
    _bloomActive: () => true,
    _renderBloom() { events.push(['bloom', active]); },
    _renderDistortion() {},
    _photoFiltersActive: () => false,
    _renderComposite() { events.push(['composite', active]); },
  });
  const checkRestored = () => {
    assert.equal(active, undefined);
    assert.equal(renderer.shadowMap.render, renderShadows);
    assert.equal(renderer.autoClear, false);
    assert.equal(scene.overrideMaterial, null);
    assert.equal(target, 'previous');
  };
  return { graph, scene, camera, timers, origin, events, checkRestored };
}

test('the illustrated scene goes straight to the destination unless the raster needs reconstruction', () => {
  for (const [height, samples] of [[720, 0], [720, 4], [576, 0]]) {
    const { graph, scene, camera } = fixture();
    const outputTarget = {}, intermediate = {}, draws = [];
    Object.assign(graph, {
      width: 1280, height: 720,
      sceneTarget: { width: height * 16 / 9, height, samples },
      _ensureCasTarget() { draws.push('allocate'); return intermediate; },
      _renderComposite(target) { draws.push(target === outputTarget ? 'final' : 'intermediate'); },
      _renderCas(target) { assert.equal(target, outputTarget); draws.push('scale'); },
    });
    assert.equal(graph.render(scene, camera, { outputTarget }), true);
    assert.deepEqual(draws, height === 720 ? ['final'] : ['allocate', 'intermediate', 'scale']);
  }
});

test('graph queries attribute the single world draw, shadow, AO, bloom and composite', () => {
  const timed = fixture({ ao: true, shadows: true });
  const guard = {
    hide(scene, target) {
      assert.equal(scene, timed.scene);
      assert.equal(target, timed.graph.sceneTarget);
      timed.events.push(['guard in']);
    },
    restore() { timed.events.push(['guard out']); },
  };
  timed.graph.render(timed.scene, timed.camera, { combatVignette: 0.125 }, timed.timers, timed.origin, guard);
  assert.deepEqual(timed.events, [
    ['guard in'],
    ['depth', 'graphShadow'], ['scene', 'graphScene'],
    ['guard out'],
    ['ao', 'graphAo'], ['bloom', 'graphBloom'], ['composite', 'graphComposite'],
  ]);
  assert.equal(timed.graph.compositeMaterial.uniforms.uVignette.value, 0.25);
  timed.checkRestored();
  const ordinary = fixture({ ao: true, shadows: true });
  ordinary.graph.compositeMaterial.uniforms.uVignette.value = 0.25;
  ordinary.graph.render(ordinary.scene, ordinary.camera);
  assert.deepEqual(ordinary.events, timed.events
    .filter(([draw]) => !draw.startsWith('guard')).map(([draw]) => [draw, undefined]));
  assert.equal(ordinary.graph.compositeMaterial.uniforms.uVignette.value, 0.125);
  ordinary.checkRestored();
});

test('a declined timing query leaves the same picture and closes no other query', () => {
  const observed = fixture({ ao: true, shadows: true });
  const ordinary = fixture({ ao: true, shadows: true });
  const attempts = [];
  const denied = {
    begin(name) { attempts.push(name); return false; },
    end() { assert.fail('only a successfully opened query may end'); },
  };
  observed.graph.render(observed.scene, observed.camera, {}, denied, observed.origin);
  ordinary.graph.render(ordinary.scene, ordinary.camera);
  assert.ok(attempts.includes('graphScene') && attempts.includes('graphBloom'));
  assert.deepEqual(observed.events, ordinary.events);
  observed.checkRestored();
});

test('a rejected batch is replaced before AO and composite read the accepted world draw', () => {
  const { graph, scene, camera, timers, origin, events, checkRestored } = fixture({ ao: true, shadows: true });
  let direct = false;
  const { renderer } = graph;
  renderer.render = () => {
    events.push([direct ? 'direct-color' : 'batch-color']);
  };
  const confirmWorld = () => {
    assert.equal(scene.overrideMaterial, null);
    if (direct) return true;
    direct = true;
    return RETRY_WORLD_DRAW;
  };
  assert.equal(graph.render(scene, camera, { confirmWorld }, timers, origin), true);
  assert.deepEqual(events.map(([pass]) => pass), [
    'batch-color', 'direct-color', 'ao', 'bloom', 'composite',
  ]);
  checkRestored();
});

test('a second incomplete world never reaches the composite', () => {
  for (const next of [false, RETRY_WORLD_DRAW]) {
    const { graph, scene, camera, events, checkRestored } = fixture({ ao: true });
    let checks = 0;
    const confirmWorld = () => ++checks === 1 ? RETRY_WORLD_DRAW : next;
    assert.equal(graph.render(scene, camera, { confirmWorld }), false);
    assert.deepEqual(events.map(([pass]) => pass), ['scene', 'scene']);
    assert.equal(checks, 2);
    checkRestored();
  }
});

test('authored caster scope surrounds only the world shadow traversal', () => {
  for (const timed of [false, true]) {
    const { graph, scene, camera, timers, origin, events, checkRestored } = fixture({ ao: true, shadows: true });
    const hooks = [];
    let inShadow = false;
    const withWorldShadows = (draw) => {
      assert.equal(inShadow, false);
      inShadow = true;
      hooks.push({ before: events.at(-1)?.[0] });
      try { return draw(); }
      finally {
        hooks.at(-1).after = events.at(-1)?.[0];
        inShadow = false;
      }
    };
    assert.equal(graph.render(scene, camera, { withWorldShadows, confirmWorld: () => !inShadow },
      timed ? timers : undefined, origin), true);
    assert.deepEqual(hooks, [{ before: undefined, after: 'depth' }]);
    checkRestored();
  }
  const broken = fixture({ ao: true, shadows: true });
  assert.throws(() => broken.graph.render(broken.scene, broken.camera,
    { withWorldShadows() { throw new Error('shadow fault'); } }), /shadow fault/);
  broken.checkRestored();
});

test('unavailable AO/shadows do not mint phantom timings and a failed draw closes its query', () => {
  const lean = fixture({ ao: false, shadows: false });
  lean.graph.render(lean.scene, lean.camera, {}, lean.timers, lean.origin);
  assert.deepEqual(lean.events, [
    ['scene', 'graphScene'], ['bloom', 'graphBloom'], ['composite', 'graphComposite'],
  ]);
  lean.checkRestored();
  const broken = fixture({ ao: true, shadows: true, fail: true });
  assert.throws(() => broken.graph.render(broken.scene, broken.camera, {}, broken.timers, broken.origin), /draw fault/);
  broken.checkRestored();
});

test('a world submission requires a fresh fullscreen result under both Three counter modes', () => {
  for (const autoReset of [true, false]) {
    for (const refused of ['ao', 'bloom', 'composite', 'before-screen', 'present', 'none']) {
      let target = 'previous';
      const info = { autoReset, render: { frame: 1, calls: 12 } };
      let graph;
      const passes = [];
      const renderer = {
        isWebGLRenderer: true, capabilities: { isWebGL2: true }, autoClear: false, info,
        getRenderTarget: () => target,
        setRenderTarget: (value) => { target = value; },
        clear() {},
        render() {},
        renderQuadPass(scene) {
          const material = scene.children[0].material;
          const name = material === graph.compositeMaterial ? 'composite'
            : (material === graph.bloomDownsampleMaterial || material === graph.bloomUpsampleMaterial) ? 'bloom'
            : material === graph.casMaterial ? 'present' : 'ao';
          passes.push(name);
          assert.equal(scene.userData.spacefaceFullscreenPass, true);
          if (name === 'composite' && refused === 'before-screen') return;
          info.render.frame++;
          if (autoReset) info.render.calls = 0;
          if (name !== refused) info.render.calls++;
        },
      };
      graph = new SpaceRenderGraph(renderer, { ao: true, bloom: true, bloomStrength: 1, renderScale: 0.75 });
      graph.setSize(1280, 720);
      try {
        assert.equal(graph.render(new Scene(), new PerspectiveCamera()), refused === 'none');
        const last = refused === 'none' ? 'present' : refused === 'before-screen' ? 'composite' : refused;
        assert.equal(passes.at(-1), last);
        assert.equal(target, 'previous');
        assert.equal(renderer.autoClear, false);
      } finally { graph.dispose(); }
    }
  }
});



test('the render graph uses the canonical bloom kernel exports and one folded bloom read', () => {
  const renderer = {
    isWebGLRenderer: true,
    capabilities: { isWebGL2: true },
    getRenderTarget: () => null,
    setRenderTarget() {},
  };
  const graph = new SpaceRenderGraph(renderer, { ao: false, bloom: true, bloomStrength: 1 });
  try {
    assert.equal(graph.bloomDownsampleMaterial.fragmentShader, BLOOM_DOWNSAMPLE_FRAG);
    assert.equal(graph.bloomUpsampleMaterial.fragmentShader, BLOOM_UPSAMPLE_FRAG);
    assert.equal(graph.bloomUpsampleMaterial.blendSrc, OneFactor, 'upsample adds wider light into the existing level');
    assert.equal(graph.bloomUpsampleMaterial.blendDst, OneFactor);
    assert.equal(graph.compositeMaterial.fragmentShader.includes('tBloom1'), false, 'no second composite chain');
    assert.equal(graph.diagnostics().bloomKernelParity, true);
  } finally {
    graph.dispose();
  }
});

test('native composite resolves edges once on Balanced and on High with or without MSAA', () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const draws = [];
  let bound = null;
  let sampleProbeComplete = false;
  const renderer = {
    isWebGLRenderer: true,
    capabilities: { isWebGL2: true, maxSamples: 4 },
    getRenderTarget: () => bound,
    setRenderTarget: (target) => { bound = target; },
    initRenderTarget() {},
    getContext: () => ({
      FRAMEBUFFER: 0x8D40, FRAMEBUFFER_COMPLETE: 0x8CD5,
      getExtension: () => ({}),
      checkFramebufferStatus: () => (!bound.samples || sampleProbeComplete ? 0x8CD5 : 0x8CDD),
    }),
    clear() {},
    render() {},
    renderQuadPass(quad) { draws.push(quad.children[0].material); },
  };
  const graph = new SpaceRenderGraph(renderer, {
    qualityPreset: 'medium', ao: false, packedHdr: 'all', sceneSamples: 4, bloomStrength: 1,
  });
  try {
    graph.setSize(1920, 1080);
    assert.equal(graph.render(scene, camera), true);
    assert.equal(graph.sceneTarget.samples, 0);
    assert.equal(graph.sceneTarget.texture.type, UnsignedInt101111Type);
    assert.equal(graph.bloomTargets[0].texture.type, UnsignedInt101111Type);
    assert.equal(graph.bloomTargets[0].width, 480);
    assert.equal(draws.length, 8, 'seven bloom draws and one composite including edge resolve');
    assert.equal(draws.at(-1), graph.compositeMaterial);
    assert.equal(graph.casTarget, null);
    const { fragmentShader, uniforms } = graph.compositeMaterial;
    const main = fragmentShader.slice(fragmentShader.lastIndexOf('void main()'));
    assert.match(main, /scene = sampleSpaceIllustratedSceneBounded\(tScene, uv, edgeDetail\)/);
    assert.equal(main.match(/\btScene\b/g).length, 1, 'only the illustrated resolve reads scene colour');
    assert.equal(main.match(/composeSpacePostPresentation\(/g).length, 1);
    const sharpen = main.indexOf('color + edgeDetail * uSharpen');
    assert.ok(main.indexOf('composeSpacePostPresentation(') < sharpen && sharpen < main.indexOf('if (uPhotoGrade'),
      'apply the shared detail after the colour transform and before photo grading');
    assert.ok(!('uSceneTexel' in uniforms));

    graph.setOptions({ qualityPreset: 'high', packedHdr: 'off', ao: true });
    for (const target of [graph.aoTarget, graph.aoBlurTarget]) {
      assert.equal(target.texture.format, RedFormat);
      assert.equal(target.texture.type, UnsignedByteType);
      assert.deepEqual([target.width, target.height], [960, 540]);
    }
    assert.equal(graph.render(scene, camera), true);
    assert.equal(graph.sceneTarget.texture.type, HalfFloatType);
    assert.equal(graph.sceneTarget.samples, 0);
    assert.equal(draws.at(-1), graph.compositeMaterial, 'an incomplete MSAA target still has the illustrated edge resolve');

    sampleProbeComplete = true;
    graph.refreshTargetFormat();
    assert.equal(graph.render(scene, camera), true);
    assert.equal(graph.sceneTarget.samples, 4);
    assert.equal(graph.bloomTargets[0].width, 960);
    assert.equal(draws.at(-1), graph.compositeMaterial);
  } finally {
    graph.dispose();
  }
});

test('photo grading and authored sharpness follow the same composite across a CAS resize', () => {
  const scene = new Scene(), camera = new PerspectiveCamera();
  let target;
  const draws = [];
  const graph = new SpaceRenderGraph({
    isWebGLRenderer: true, capabilities: { isWebGL2: true },
    getRenderTarget: () => target, setRenderTarget(next) { target = next; },
    clear() {}, render() {},
    renderQuadPass(quad) {
      const material = quad.children[0].material;
      const u = material.uniforms;
      if (material === graph.casMaterial) {
        assert.equal(u.tSrc.value, graph.casTarget.texture);
        draws.push(['cas', target]);
      } else {
        assert.equal(material, graph.compositeMaterial);
        assert.equal(u.tScene.value, graph.sceneTarget.texture);
        draws.push(['composite', target, u.uSharpen.value, u.uPhotoGrade.value,
          u.uPhotoGrade.value ? u.uFilterSaturation.value : null, ...u.uPresentationScale.value.toArray()]);
      }
    },
  }, { ao: false, bloom: false, sharpen: true, packedHdr: 'off' });
  const outputTarget = {};
  try {
    graph.setPhotoFilters({ enabled: true, look: 'mono' });
    graph.setSize(1280, 720);
    assert.ok(graph.render(scene, camera, { outputTarget }));
    assert.deepEqual(draws.pop(), ['composite', outputTarget, 0.35, 1, 0, 1, 1]);
    graph.setSize(1920, 1080, { renderScale: 2 / 3, sharpen: 0.6 });
    assert.ok(graph.render(scene, camera, { outputTarget }));
    assert.deepEqual(draws.splice(0), [
      ['composite', graph.casTarget, 0.6, 1, 0, 1.5, 1.5], ['cas', outputTarget],
    ]);
    graph.setPhotoFilters({ enabled: false });
    graph.setSize(1600, 900, { renderScale: 1, sharpen: false });
    assert.ok(graph.render(scene, camera));
    assert.deepEqual(draws, [['composite', null, 0, 0, null, 1, 1]]);
    assert.equal(graph.casTarget, null);
  } finally { graph.dispose(); }
});

test('only pixel-matched flight composites may fetch unfiltered HDR texels', () => {
  const graph = new SpaceRenderGraph({
    isWebGLRenderer: true, capabilities: { isWebGL2: true },
    setRenderTarget() {}, renderQuadPass() {},
  }, { ao: false, bloom: false, packedHdr: 'off' });
  const matched = (target, scoped = false) => {
    graph._renderComposite(target, null, scoped);
    return graph.compositeMaterial.uniforms.uScenePixelMatched.value;
  };
  try {
    graph.setSize(1920, 1080);
    assert.equal(matched(null), true);
    assert.equal(matched(null, true), false);
    assert.equal(matched({ viewport: { x: 1, y: 0, z: 1920, w: 1080 } }), false);
    graph.setSize(1920, 1080, { renderScale: 900 / 1080 });
    assert.equal(matched(graph._ensureCasTarget()), true);
    assert.equal(matched(null), false);
    graph.setSize(1920, 1080, { renderScale: 0.375 });
    assert.equal(matched(graph._ensureCasTarget()), false);
  } finally { graph.dispose(); }
});
