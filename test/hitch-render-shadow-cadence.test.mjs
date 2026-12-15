import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scheduleRealtimeShadowRefresh } from '../src/render/shadowPresentCadence.js';

test('a clean map clears outstanding requests on both shadow scopes', () => {
  const shadowMap = { needsUpdate: true };
  const shadow = { autoUpdate: true, needsUpdate: true };
  assert.equal(scheduleRealtimeShadowRefresh({ shadowMap }, { shadow }, false), false);
  assert.equal(shadowMap.needsUpdate, false);
  assert.equal(shadow.needsUpdate, false);
  assert.equal(shadow.autoUpdate, false);
});

test('the renderer routes shadow maintenance through receiver, lattice, and frustum change gates', () => {
  const renderer = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const shadows = readFileSync(new URL('../src/render/rendererShadows.js', import.meta.url), 'utf8');
  assert.match(renderer, /const dirty = shadowMapActive && \([\s\S]*?this\._shadowMapDirty !== false[\s\S]*?shadowFollowChanged/);
  assert.match(shadows, /if \(this\._shadowOrthoExtent === extent\) return false/);
  assert.match(shadows, /if \(this\._shadowFollowKeyU === uq[\s\S]*?return false/);
  assert.match(renderer, /noteShadowPolicyChanged\(this\._shadowReceiverTally, policyResult\)/);
});
