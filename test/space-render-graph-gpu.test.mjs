import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Scene } from 'three';
import { RETRY_WORLD_DRAW, SpaceRenderGraph } from '../src/render/post/spaceRenderGraph.js';
import { confirmFoundryWorldDraw } from '../src/render/worker/foundryPacketPicture.js';

function fixture({ ao, shadows, fail = false, capture = 'saved draw list' } = {}) {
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
    renderAndCaptureList() { draw('scene'); return capture; },
    renderCapturedList(_scene, _camera, list) {
      assert.equal(list, capture);
      draw('normal');
    },
  };
  const graph = Object.assign(Object.create(SpaceRenderGraph.prototype), {
    renderer, options: { ao, vignette: 0.125 }, sceneTarget: {}, normalTarget: {}, normalMaterial: {},
    compositeMaterial: { uniforms: { uVignette: { value: 0.125 } } },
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

test('graph queries attribute scene, normal, shadow, AO, bloom and composite without nested draws', () => {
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
    ['depth', 'graphNormalShadow'], ['normal', 'graphNormal'],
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

test('the normal pass keeps a general draw when its color list is unavailable', () => {
  const missing = fixture({ ao: true, shadows: false, capture: null });
  assert.equal(missing.graph.render(missing.scene, missing.camera), true);
  assert.equal(missing.events.filter(([pass]) => pass === 'normal').length, 1);
  missing.checkRestored();
});

test('a rejected batch is replaced in both world targets before post processing', () => {
  const { graph, scene, camera, timers, origin, events, checkRestored } = fixture({ ao: true, shadows: true });
  let direct = false;
  let currentList;
  const { renderer } = graph;
  renderer.renderAndCaptureList = () => {
    events.push([direct ? 'direct-color' : 'batch-color']);
    return currentList = { direct };
  };
  renderer.renderCapturedList = (_scene, _camera, list) => {
    assert.equal(list, currentList);
    assert.equal(list.direct, direct);
    assert.equal(scene.overrideMaterial, graph.normalMaterial);
    events.push([direct ? 'direct-normal' : 'batch-normal']);
  };
  const confirmWorld = () => {
    assert.equal(scene.overrideMaterial, null);
    if (direct) return true;
    direct = true;
    return RETRY_WORLD_DRAW;
  };
  assert.equal(graph.render(scene, camera, { confirmWorld }, timers, origin), true);
  assert.deepEqual(events.map(([pass]) => pass), [
    'batch-color', 'batch-normal', 'direct-color', 'direct-normal', 'ao', 'bloom', 'composite',
  ]);
  checkRestored();
});

test('a second incomplete world never reaches the composite', () => {
  for (const next of [false, RETRY_WORLD_DRAW]) {
    const { graph, scene, camera, events, checkRestored } = fixture({ ao: true });
    let checks = 0;
    const confirmWorld = () => ++checks === 1 ? RETRY_WORLD_DRAW : next;
    assert.equal(graph.render(scene, camera, { confirmWorld }), false);
    assert.deepEqual(events.map(([pass]) => pass), ['scene', 'normal', 'scene', 'normal']);
    assert.equal(checks, 2);
    checkRestored();
  }
});

test('Foundry retries a missing required draw even when retained slots pass', () => {
  for (const scenario of ['direct-complete', 'direct-incomplete', 'context-lost']) {
    const { graph, scene, camera, events } = fixture({ ao: true });
    let active = true;
    let current = true;
    const checked = [];
    const retried = [];
    const confirmWorld = () => confirmFoundryWorldDraw({
      isCurrent: () => current,
      confirmBatch: () => true,
      requiredFailure() {
        checked.push(active ? 'batch' : 'direct');
        if (scenario === 'context-lost') current = false;
        return active || scenario === 'direct-incomplete' ? { kind: 'line', lineSubmitted: false } : null;
      },
      hasActiveBatch: () => active,
      retryDirect(failure) {
        retried.push(failure);
        active = false;
      },
    });
    const complete = scenario === 'direct-complete';
    assert.equal(graph.render(scene, camera, { confirmWorld }), complete);
    assert.deepEqual(checked, scenario === 'context-lost' ? ['batch'] : ['batch', 'direct']);
    assert.deepEqual(retried, scenario === 'context-lost' ? [] : [{ kind: 'line', lineSubmitted: false }]);
    assert.equal(events.filter(([pass]) => pass === 'composite').length, complete ? 1 : 0);
  }
});

test('native normal scope projects a fresh list and restores captured replay on direct retry', () => {
  const { graph, scene, camera, events, checkRestored } = fixture({ ao: true });
  const { renderer } = graph;
  let batched = true;
  let inNormalScope = false;
  let nativeShadowDraws = 0;
  const fixtureShadowDraw = renderer.shadowMap.render;
  Object.assign(renderer.shadowMap, {
    autoUpdate: true, needsUpdate: true, render() { nativeShadowDraws++; },
  });
  const nativeShadows = renderer.shadowMap.render;
  renderer.render = () => {
    const normal = renderer.getRenderTarget() === graph.normalTarget;
    assert.equal(inNormalScope, normal);
    renderer.shadowMap.render([], scene, camera);
    events.push([normal ? 'native-normal' : 'batch-color']);
  };
  renderer.renderAndCaptureList = () => { events.push(['direct-color']); return {}; };
  renderer.renderCapturedList = () => events.push(['direct-replay']);
  const normalScope = draw => {
    assert.equal(scene.overrideMaterial, graph.normalMaterial);
    inNormalScope = true;
    try { return draw(); }
    finally { inNormalScope = false; }
  };
  assert.equal(graph.render(scene, camera, {
    getWorldNormalScope: () => batched ? normalScope : null,
    confirmWorld() {
      assert.equal(inNormalScope, false);
      if (!batched) return true;
      batched = false;
      return RETRY_WORLD_DRAW;
    },
  }), true);
  assert.deepEqual(events.slice(0, 4).map(([pass]) => pass),
    ['batch-color', 'native-normal', 'direct-color', 'direct-replay']);
  assert.equal(nativeShadowDraws, 1);
  assert.equal(renderer.shadowMap.render, nativeShadows);
  assert.equal(renderer.shadowMap.autoUpdate, true);
  assert.equal(renderer.shadowMap.needsUpdate, true);
  renderer.shadowMap.render = fixtureShadowDraw;
  checkRestored();
});

test('authored caster scope surrounds only native shadow traversal for both world passes', () => {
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
    assert.deepEqual(hooks, [{ before: undefined, after: 'depth' }, { before: 'scene', after: 'depth' }]);
    checkRestored();
  }
  const broken = fixture({ ao: true, shadows: true });
  assert.throws(() => broken.graph.render(broken.scene, broken.camera,
    { withWorldShadows() { throw new Error('shadow fault'); } }), /shadow fault/);
  broken.checkRestored();
});

test('the compiled world comparison uses one command table for both world passes', () => {
  const { graph, scene, camera } = fixture({ ao: true, shadows: false });
  const renderer = graph.renderer;
  const passes = [];
  const captured = { draws: [] };
  renderer.renderCompiledWorld = () => assert.fail('AO needs the captured color list');
  renderer.renderAndCaptureList = (world, view, commands) => {
    assert.equal(world, scene);
    assert.equal(view, camera);
    passes.push(commands);
    return captured;
  };
  renderer.renderCapturedList = (_world, _view, list, commands) => {
    assert.equal(list, captured);
    passes.push(commands);
  };
  graph.options.compiledWorldDrawCommands = true;
  graph._renderWorld(scene, camera, null, null, null);
  assert.ok(passes[0]);
  assert.equal(passes[1], passes[0]);
  graph.options.compiledWorldDrawCommands = false;
  graph._renderWorld(scene, camera, null, null, null);
  assert.deepEqual(passes.slice(2), [undefined, undefined]);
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
    for (const refused of ['ao', 'bloom', 'composite', 'before-screen', 'none']) {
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
            : material === graph.bloomMaterial ? 'bloom' : 'ao';
          passes.push(name);
          assert.equal(scene.userData.spacefaceFullscreenPass, true);
          if (name === 'composite' && refused === 'before-screen') return;
          info.render.frame++;
          if (autoReset) info.render.calls = 0;
          if (name !== refused) info.render.calls++;
        },
      };
      graph = new SpaceRenderGraph(renderer, { ao: true, bloom: true, bloomStrength: 1 });
      try {
        assert.equal(graph.render(new Scene(), new PerspectiveCamera()), refused === 'none');
        assert.equal(passes.at(-1), refused === 'none' || refused === 'before-screen' ? 'composite' : refused);
        assert.equal(target, 'previous');
        assert.equal(renderer.autoClear, false);
      } finally { graph.dispose(); }
    }
  }
});

