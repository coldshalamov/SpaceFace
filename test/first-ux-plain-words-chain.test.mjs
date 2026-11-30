// FIRST-UX-1 (doc 25 F5): the plain-words gate is part of the check chain `check:ci` expands.
// The build map noted it existed but ran "only when called by name"; this pins the wiring through
// the one gate graph the CI runner itself reads, so a future chain edit cannot quietly drop it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { countGateInvocations, collectReachable } from '../scripts/lib/ciGateGraph.mjs';

const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const scripts = packageJson.scripts || {};

test('FIRST-UX-1 check:plain-words exists and runs the plain-words script', () => {
  assert.equal(scripts['check:plain-words'], 'node scripts/check-plain-words.mjs');
});

test('FIRST-UX-1 check:ci executes check:plain-words exactly once', () => {
  assert.equal(
    countGateInvocations(scripts, 'check:ci', 'check:plain-words'),
    1,
    'npm run check:ci must reach npm run check:plain-words through the check chain (and not twice)',
  );
});

test('FIRST-UX-1 plain words is part of the reachable check matrix, not a by-name script', () => {
  const reachable = collectReachable(scripts);
  assert.ok(reachable.has('check:plain-words'), 'the CI matrix reaches check:plain-words');
});
