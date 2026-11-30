import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shouldRefreshRealtimeShadowMap, scheduleRealtimeShadowRefresh } from '../src/render/shadowPresentCadence.js';

test('shadow-map refresh is dirty-driven instead of unconditional', () => {
  assert.equal(shouldRefreshRealtimeShadowMap({ dirty: false, skippedLast: false, lastPresentDtMs: 16 }), false);
  assert.equal(shouldRefreshRealtimeShadowMap({ dirty: true, skippedLast: false, lastPresentDtMs: 16 }), true);
  assert.equal(shouldRefreshRealtimeShadowMap({ dirty: true, skippedLast: false, lastPresentDtMs: 33 }), false,
    'a late present yields one refresh rather than stacking the depth pass onto the next frame');
  const shadowMap = { needsUpdate: true };
  const shadow = { autoUpdate: true, needsUpdate: true };
  assert.equal(scheduleRealtimeShadowRefresh({ shadowMap }, { shadow }, false), false);
  assert.equal(shadowMap.needsUpdate, false);
  assert.equal(shadow.needsUpdate, false);
  assert.equal(shadow.autoUpdate, false);
});

test('the renderer routes shadow maintenance through receiver, lattice, and frustum change gates', () => {
  const renderer = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  assert.match(renderer, /const dirty = shadowMapActive && \([\s\S]*?this\._shadowMapDirty !== false[\s\S]*?shadowFollowChanged/);
  assert.match(renderer, /if \(this\._shadowOrthoExtent === extent\) return false/);
  assert.match(renderer, /if \(this\._shadowFollowKeyU === uq[\s\S]*?return false/);
  assert.match(renderer, /noteShadowPolicyChanged\(this\._shadowReceiverTally, policyResult\)/);
});
