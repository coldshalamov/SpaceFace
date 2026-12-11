import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { WeaponVfxPresenter } from '../src/render/weapons/presenter.js';
import { activeWeaponRenderGraph, weaponPresenterDepthTexture } from '../src/render/vfx.js';

function harness() {
  let target = null;
  let alpha = 0.75;
  const color = new THREE.Color(0x102030);
  const draws = [], clears = [], initialized = [];
  const renderer = {
    capabilities: { isWebGL2: false, maxSamples: 0 }, autoClear: true,
    getRenderTarget: () => target,
    setRenderTarget(value) { target = value; },
    getClearColor(out) { return out.copy(color); },
    getClearAlpha: () => alpha,
    setClearColor(value, nextAlpha) { color.copy(value); alpha = nextAlpha; },
    clear() { clears.push({ target, color: color.clone(), alpha }); },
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
