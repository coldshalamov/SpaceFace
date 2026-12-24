import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyEntityMeshVisibility } from '../src/render/entityMeshVisibility.js';

test('mesh visibility writes only on an actual visibility change', () => {
  const mesh = { visible: true };
  assert.equal(applyEntityMeshVisibility(mesh, true), false);
  assert.equal(mesh.visible, true);
  assert.equal(applyEntityMeshVisibility(mesh, false), true);
  assert.equal(mesh.visible, false);
  assert.equal(applyEntityMeshVisibility(mesh, false), false);
});

test('the visible sweep reuses option bags and gates repeated material-state writes', () => {
  const renderer = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  assert.match(renderer, /const _submitVisibilityOptions = \{/);
  assert.match(renderer, /const _viewBandOptions = \{/);
  assert.match(renderer, /const _livingMachineOptions = \{/);
  assert.match(renderer, /userData\._appliedLodLevel !== desiredLod[\s\S]*?userData\.updateLod\(desiredLod\);[\s\S]*?userData\._appliedLodLevel = desiredLod/);
  const motion = readFileSync(new URL('../src/render/entityViewMotion.js', import.meta.url), 'utf8');
  assert.match(motion, /entity\.hull !== userData\._dmgHull \|\| entity\.shield !== userData\._dmgShield[\s\S]*?userData\.updateDamageState\(entity, simNow\);/);
  assert.match(renderer, /applyEntityMeshVisibility\(mesh, wantsVisible\)/);
});
