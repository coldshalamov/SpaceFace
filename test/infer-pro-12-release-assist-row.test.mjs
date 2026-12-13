import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createGameState } from '../src/core/gameState.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('PRO-12 — Massline release-assist row in Gameplay Settings', () => {
  it('source code guarantees release-assist row offers all three release choices', () => {
    const source = readFileSync(path.join(ROOT, 'src/ui/screens/settings.js'), 'utf8');

    assert.ok(source.includes("rowSelect('Line release assist'"), 'always renders Line release assist row');
    assert.ok(source.includes("['arm', 'Auto-release on solution']"), 'offers auto-release as a choice');
    assert.ok(source.includes("['snap', 'Snap window on manual release (default)']"), 'marks manual snap as default');
    assert.ok(source.includes("['off', 'Off — raw physics']"), 'includes off option');
  });

  it('fresh Gameplay settings use manual snap as the Line release assist', () => {
    const state = createGameState(4242);
    assert.equal(state.settings.gameplay.masslineReleaseAssist, 'snap');
  });

});
