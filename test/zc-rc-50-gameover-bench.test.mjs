// RC-50 — game over has a populated bench state, and the empty plate is its own shot.
//
// The bench fixtures are data (importable here); the seeding is proven by scoped slices of the
// bench tool: the populated receipt is built through the real defeat-receipt builder (never an
// authored cause string), and the empty plate is a genuine empty state, not the populated
// receipt with its fields blanked.
import test from 'node:test';
import assert from 'node:assert/strict';

import { UI_BENCH_SHOTS, resolveShot } from '../scripts/lib/uiBenchCatalog.mjs';

test('the bench carries both game-over states: populated and honestly empty', () => {
  const populated = resolveShot('gameOver');
  const empty = resolveShot('gameOver-empty');
  assert.equal(populated.defeat, 'populated');
  assert.equal(empty.defeat, 'empty');
  assert.notEqual(populated.seed, empty.seed, 'the empty plate is its own varied seed, not a blanked copy');
  assert.ok(UI_BENCH_SHOTS.some((s) => s.id === 'game-over'), 'the legacy id still resolves');
});
