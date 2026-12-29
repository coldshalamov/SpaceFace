// A live read skips a run ledger it has already walked. Anything that swaps, adds or
// removes a row must still be walked on the next tick.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunState, validateRunStateForTick } from '../src/core/runState.js';

function run() {
  const r = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 3 });
  r.phase = 'active';
  r.modifiers.push({ id: 'a' }, { id: 'b' });
  return r;
}

test('a ledger that changes after a clean walk is walked again', () => {
  const changes = {
    push: (rows) => rows.push({ f: () => 1 }),
    swap: (rows) => { rows[0] = { n: NaN }; },
    'splice then push': (rows) => { rows.splice(0, 1); rows.push({ u: undefined }); },
  };
  for (const [name, change] of Object.entries(changes)) {
    const r = run();
    assert.equal(validateRunStateForTick(r, 1).ok, true);
    change(r.modifiers);
    assert.equal(validateRunStateForTick(r, 2).ok, false, name);
    assert.equal(validateRunStateForTick({ ...r }, 2).ok, false, `${name}, forked`);
  }
});

test('a bad ledger is never remembered as clean', () => {
  const r = run();
  r.modifiers.push({ f: () => 1 });
  for (const tick of [1, 2, 3]) {
    assert.deepEqual(validateRunStateForTick(r, tick).issues, ['modifiers[2].f: non-json function']);
  }
});
