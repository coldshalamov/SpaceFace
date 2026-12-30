import test from 'node:test';
import assert from 'node:assert/strict';
import { createBoardRecovery } from '../src/ui/asteroid/boardRecovery.js';

const LOADING = { ready: false, failed: false, terrain: false, rover: false };
const FAILED = { ...LOADING, failed: true };
const READY = { ready: true, failed: false, terrain: true, rover: true };

// Each board built plays the next script entry; the last one repeats.
function mine(...boards) {
  let built = 0;
  const recovery = createBoardRecovery({ rebuild: () => { built++; } });
  const run = (seconds) => {
    for (let t = 0; t < seconds; t += 0.5) recovery.update(boards[Math.min(built, boards.length - 1)], 0.5);
  };
  return { recovery, run, built: () => built };
}

test('one failed load recovers without the pilot doing anything', () => {
  const { recovery, run, built } = mine(FAILED, READY);
  run(10);
  assert.equal(built(), 1);
  assert.equal(recovery.offered, false);
});

test('a load that keeps failing stops after two more tries and offers another', () => {
  const { recovery, run, built } = mine(FAILED);
  run(120);
  assert.equal(built(), 2);
  assert.equal(recovery.offered, true);
  recovery.retry();
  assert.equal(built(), 3);
  assert.equal(recovery.offered, false, 'the offer goes while the new try runs');
});

test('a load that never settles offers a retry but is not cut off', () => {
  const { recovery, run, built } = mine(LOADING, READY);
  run(20);
  assert.equal(recovery.offered, false);
  run(15);
  assert.equal(recovery.offered, true);
  assert.equal(built(), 0);
  recovery.retry();
  run(1);
  assert.equal(built(), 1);
  assert.equal(recovery.offered, false);
});

test('progress restarts the quiet clock', () => {
  const recovery = createBoardRecovery({ rebuild() {} });
  recovery.update(LOADING, 29);
  recovery.update({ ...LOADING, terrain: true }, 29);
  assert.equal(recovery.offered, false);
  recovery.update({ ...LOADING, terrain: true }, 2);
  assert.equal(recovery.offered, true);
});
