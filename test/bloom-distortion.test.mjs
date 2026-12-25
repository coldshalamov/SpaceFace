import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { WeaponVfxPresenter } from '../src/render/weapons/presenter.js';
import { DistortionField, DISTORTION_MODE } from '../src/render/weapons/distortionField.js';
import { SpaceRenderGraph } from '../src/render/post/spaceRenderGraph.js';
import { activeWeaponRenderGraph, weaponPresenterDepthTexture } from '../src/render/vfx.js';

function harness() {
  let target = null;
  let alpha = 0.75;
  const color = new THREE.Color(0x102030);
  const draws = [], clears = [], initialized = [];
  const renderer = {
    isWebGLRenderer: true, capabilities: { isWebGL2: false, maxSamples: 0 }, autoClear: true,
    getRenderTarget: () => target,
    setRenderTarget(value) { target = value; },
    getClearColor(out) { return out.copy(color); },
    getClearAlpha: () => alpha,
    setClearColor(value, nextAlpha) { color.copy(value); alpha = nextAlpha; },
    clear() {
      clears.push({ target, color: color.clone(), alpha, clip: target?.scissorTest ? target.scissor.clone() : null });
    },
    initRenderTarget(value) { initialized.push(value); },
    render(scene) {
      const uniforms = scene.children?.[0]?.material?.uniforms;
      draws.push({ scene, target, distortion: uniforms?.uDistortion?.value,
        texture: uniforms?.tDistortion?.value });
    },
  };
  return { renderer, draws, clears, initialized, color, get alpha() { return alpha; } };
}

function activate(field) {
  field.spawn({ x: 3, y: 0.5, z: 4, radius: 8, strength: 0.9, life: 0.8 });
  field.update(0);
}

test('the graph bounds live haze and moving fronts, then drops a fully off-screen pass', () => {
  const { renderer, draws, clears } = harness();
  const quads = [];
  renderer.renderQuadPass = scene => { quads.push(scene); renderer.render(scene); };
  const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 0.1, 500);
  camera.position.y = 100;
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const graph = new SpaceRenderGraph(renderer, { ao: false, bloom: false });
  graph.setSize(800, 800);
  const field = new DistortionField();
  graph.attachDistortionField(field);
  const rect = graph.compositeMaterial.uniforms.uDistortionRect.value;
  try {
    activate(field);
    field.spawn({ mode: DISTORTION_MODE.FRONT, x: -20, z: 10, radius: 80, from: 5, life: 1 });
    field.update(0);
    graph._renderDistortion(camera);
    assert.equal(quads[0] === field.scene, true);
    assert.equal(clears.length, 1);
    assert.ok(rect.x < 0.375 && rect.x > 0.35 && rect.y < 0.425 && rect.y > 0.4);
    assert.ok(rect.z > 0.555 && rect.z < 0.58 && rect.w > 0.52 && rect.w < 0.55);
    const { width, height, scissorTest } = graph.distortionTarget;
    const clip = clears[0].clip;
    assert.ok(clip.width < width && clip.height < height);
    assert.ok(clip.x <= rect.x * width - 1 && clip.y <= rect.y * height - 1);
    assert.ok(clip.x + clip.width >= rect.z * width + 1 && clip.y + clip.height >= rect.w * height + 1);
    assert.equal(scissorTest, false);
    field.mesh.position.x = 200;
    graph._renderDistortion(camera);
    assert.equal(graph.diagnostics().passFamilies.distortion, 0);
    assert.equal(clears.length, 1);
    assert.equal(draws.length, 1);
    field.scene.add(new THREE.Object3D());
    graph._renderDistortion(camera);
    assert.deepEqual(rect.toArray(), [0, 0, 1, 1], 'extra geometry requires the unrestricted scene path');
    assert.equal(quads.length, 1);
    assert.equal(draws.length, 2);
    assert.equal(clears[1].clip, null, 'unbounded producers clear the entire field again');
  } finally { graph.dispose(); field.dispose(); }
});

test('weapon presenter attaches to the flight graph regardless of the old setting', () => {
  const graph = { producers: null, attachDistortionProducers(value) { this.producers = value; } };
  const state = { settings: { video: { renderGraph: false } }, render: { renderGraph: graph } };
  const presenter = new WeaponVfxPresenter({ scene: new THREE.Scene() });
  assert.equal(activeWeaponRenderGraph(state), graph);
  assert.equal(weaponPresenterDepthTexture(graph), null);
  presenter.attachGraph(activeWeaponRenderGraph(state));
  assert.equal(graph.producers, presenter.distortionProducers);
  presenter.dispose();
  assert.equal(graph.producers, null);
});
