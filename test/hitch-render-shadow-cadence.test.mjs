import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DirectionalLight } from 'three';
import { render } from '../src/render/renderer.js';
import { scheduleRealtimeShadowRefresh } from '../src/render/shadowPresentCadence.js';

test('a clean map clears outstanding requests on both shadow scopes', () => {
  const shadowMap = { needsUpdate: true };
  const shadow = { autoUpdate: true, needsUpdate: true };
  assert.equal(scheduleRealtimeShadowRefresh({ shadowMap }, { shadow }, false), false);
  assert.equal(shadowMap.needsUpdate, false);
  assert.equal(shadow.needsUpdate, false);
  assert.equal(shadow.autoUpdate, false);
});

test('shadow maintenance checks the receiver tally and dirty signals', () => {
  const renderer = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  assert.match(renderer, /const dirty = shadowMapActive && \([\s\S]*?this\._shadowMapDirty !== false[\s\S]*?shadowFollowChanged/);
  assert.match(renderer, /noteShadowPolicyChanged\(this\._shadowReceiverTally, policyResult\)/);
});

test('shadow frustum and snapped follow point stay clean until they change', () => {
  const player = { pos: { x: 0, z: 0 } };
  const world = Object.assign(Object.create(render), {
    state: { playerId: 1, entities: new Map([[1, player]]) },
    renderer: { shadowMap: { enabled: true } },
    _keyLight: new DirectionalLight(),
    _frameMembrane: { toLocal: pos => pos },
  });
  assert.equal(world._syncKeyLightShadowFrustum(100), true);
  assert.equal(world._syncKeyLightShadowFrustum(100), false);
  assert.equal(world._syncKeyLightShadowFrustum(120), true);
  assert.equal(world._updateShadowFollow(true), true);
  player.pos.x += 0.001;
  assert.equal(world._updateShadowFollow(false), false, 'sub-texel motion keeps the map');
  player.pos.x += 10;
  assert.equal(world._updateShadowFollow(false), true, 'crossing a cell requires a refresh');
  assert.equal(world._updateShadowFollow(true), true, 'probing did not commit the new cell');
  assert.equal(world._updateShadowFollow(false), false);
});
