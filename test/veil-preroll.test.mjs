// HITCH-HUNT-2: the veil lifts onto smooth frames (pre-roll behind the veil), never hangs.
// Soak (first Swarm launch, before): the first five frames after the lift were 217 / 250 / 150 /
// 117 / 167 ms — first-use costs of the first presented flight frames, paid in front of the player.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createVeilPreroll, PREROLL_SMOOTH_FRAMES, PREROLL_FRAME_MS, PREROLL_CAP_MS } from '../src/ui/veilPreroll.js';

test('the veil waits for a run of real frames under budget', () => {
  const p = createVeilPreroll();
  let t = 0;
  for (let i = 0; i < 10; i++) { t += 16.7; p.frame(t, false); }
  assert.equal(p.settled(t), false, 'frames before the real scene is up do not count');
  p.frame(t += 16.7, true);
  for (const dt of [217, 250, 150, 117, 167]) p.frame(t += dt, true);
  assert.equal(p.settled(t), false, 'the heavy first frames are paid behind the veil');
  for (let i = 0; i < PREROLL_SMOOTH_FRAMES - 1; i++) p.frame(t += 33.3, true);
  assert.equal(p.settled(t), false);
  p.frame(t += 33.3, true);
  assert.equal(p.settled(t), true, `${PREROLL_SMOOTH_FRAMES} consecutive frames under ${PREROLL_FRAME_MS} ms lift it`);
  assert.equal(p.snapshot(t).worstMs, 250);
});

test('one long frame restarts the run', () => {
  const p = createVeilPreroll();
  let t = 0;
  p.frame(t, true);
  for (let i = 0; i < PREROLL_SMOOTH_FRAMES - 1; i++) p.frame(t += 16.7, true);
  p.frame(t += 90, true);
  assert.equal(p.settled(t), false);
  for (let i = 0; i < PREROLL_SMOOTH_FRAMES; i++) p.frame(t += 16.7, true);
  assert.equal(p.settled(t), true);
});

test('a host that never runs smooth still lifts at the cap', () => {
  const p = createVeilPreroll();
  let t = 1000;
  p.frame(t, true);
  while (t < 1000 + PREROLL_CAP_MS - 100) p.frame(t += 120, true);
  assert.equal(p.settled(t), false);
  t = 1000 + PREROLL_CAP_MS;
  assert.equal(p.settled(t), true, 'bounded: the veil can never hang');
  assert.equal(p.capped(t), true);
});
