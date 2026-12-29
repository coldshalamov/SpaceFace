// The committed battle core: it must match its sources and load with no imports.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkHash } from '../scripts/engine/build-battle.mjs';
import { compilePhysicsAsset, PHYSICS_ASSETS } from '../src/core/physicsModules.js';

test('a changed .blood file cannot ship without a rebuild', () => {
  assert.deepEqual(checkHash(), [], 'run node scripts/engine/build-battle.mjs and commit the result');
});

test('the core loads with nothing imported', async () => {
  assert.deepEqual(WebAssembly.Module.imports(await compilePhysicsAsset(PHYSICS_ASSETS.battle)), []);
});
