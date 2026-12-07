import test from 'node:test';
import assert from 'node:assert/strict';
import { swarmCombatShieldRadius } from '../src/render/weapons/shieldBubblePresentation.js';

test('a swarm shield shell stays a fraction of the threat box', () => {
  assert.equal(swarmCombatShieldRadius(12), 12 * 0.42);
  assert.equal(swarmCombatShieldRadius(2), 1.5);
  assert.ok((Math.PI * (12 * 0.42) ** 2) / (24 ** 2) < 0.5);
});
