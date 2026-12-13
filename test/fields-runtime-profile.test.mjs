import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createPresentationRegistry } from '../src/runtime/presentationRegistry.js';
import { resolveRuntimeManifest } from '../src/runtime/resolveRuntimeManifest.js';
import {
  PRODUCTION_INIT_ORDER,
  PRODUCTION_UPDATE_ORDER,
} from '../src/runtime/authoritativeSystemManifest.js';

test('the presentation registry resolves the same field and planet systems for stale settings', () => {
  const state = createGameState(38);
  state.settings.gameplay.runtimeProfile = 'legacy47a';
  const registry = createPresentationRegistry({ state, bus: createBus(), helpers: {} });
  assert.equal(state.runtime.profileId, 'production');
  const production = resolveRuntimeManifest();
  assert.deepEqual(registry.runtimeManifest.authoritativeSystemIds, production.authoritativeSystemIds);
  assert.ok(registry.runtimeManifest.authoritativeSystemIds.includes('fields'));
  assert.ok(registry.runtimeManifest.authoritativeSystemIds.includes('planetRuntime'));
});

test('fields and planetRuntime are members of the production manifest, not bolt-ons', () => {
  assert.ok(PRODUCTION_INIT_ORDER.includes('fields'), 'fields must init on the production route');
  assert.ok(PRODUCTION_UPDATE_ORDER.includes('fields'), 'fields must tick on the production route');
  assert.ok(PRODUCTION_INIT_ORDER.includes('planetRuntime'));
  assert.ok(PRODUCTION_UPDATE_ORDER.includes('planetRuntime'));
  // The kernel feeds the physics membrane same-tick: it must still sit before physics.
  assert.ok(PRODUCTION_UPDATE_ORDER.indexOf('fields') < PRODUCTION_UPDATE_ORDER.indexOf('physics'),
    'field forces queued after the physics solve would arrive a tick stale');
});
