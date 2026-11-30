import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { SF_DEV, IS_DEV } from '../src/core/devMode.js';
import { RELEASE_COPY_MAPPINGS } from '../scripts/lib/releasePackaging.mjs';

test('dev flag is the single dev-mode constant in the zero-build dev path', () => {
  assert.equal(SF_DEV, true);
  assert.equal(IS_DEV, SF_DEV);
});

test('player bundle copies the runtime texture tree', () => {
  assert.ok(RELEASE_COPY_MAPPINGS.some((row) => row.source === 'assets/textures'
    && row.destination === 'assets/textures'));
});

test('player bundle build defines the one dev flag false and strips debug-only labels', () => {
  const build = readFileSync('scripts/build-bundle.mjs', 'utf8');
  assert.match(build, /__SPACEFACE_DEV__:\s*'false'/);
  assert.match(build, /dropLabels:\s*\['SF_DEBUG_ONLY'\]/);
});

test('runtime comparison measures presented WebGL frames rather than raw rAF cadence', () => {
  const probe = readFileSync('scripts/probe-player-runtimes.mjs', 'utf8');
  assert.match(probe, /webgl-present/);
  assert.match(probe, /__SF_RUNTIME_PRESENT_PROBE__/);
});
