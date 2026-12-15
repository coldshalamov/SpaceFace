// The browser host pumps UI after sampling input, even under cover or at the frame cap.
// The HUD only runs on presented frames. Every recurring foreground UI/presentation animator
// subscribes to the one UI frame clock (src/ui/uiFrameClock.js), which hands each callback the host
// timestamp and one shared uiDt (seconds, clamped to 0.1).
// Raw rAF/setInterval counts are ratcheted by check-arch row rawFramePumps
// (scripts/engine/ratchets.json); the row is shrink-only, so a new raw clock fails the architecture
// guard rather than an exact-count allow-list here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(ROOT, 'src');

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .split('\n')
    .map((line) => line.replace(/(^|[^:'"`\\])\/\/.*$/, '$1'))
    .join('\n');
}

test('the loop facade composes the presentation loop and the ORRERY scheduler has no private rAF', async () => {
  // New rule: tests compose the loop through its facade (loop.js), not by
  // reading runner internals — the facade is the one frame-loop entry point.
  const facade = await import('../src/core/loop.js');
  assert.equal(typeof facade.startLoop, 'function', 'startLoop is the facade entry point');
  assert.equal(typeof facade.createPresentationRunner, 'function',
    'the loop facade composes the one presentation loop');
  const motion = stripComments(readFileSync(join(SRC, 'ui', 'orrery', 'motion.js'), 'utf8'));
  assert.doesNotMatch(motion, /requestAnimationFrame\s*\(/, 'ORRERY springs ride the UI frame clock');
  assert.match(motion, /onUiFrame/);
});

test('the UI frame clock runs listeners until they return false and one-shots once', async () => {
  const clock = await import('../src/ui/uiFrameClock.js');
  clock.resetUiFrameClockForTests();
  const seen = [];
  let left = 2;
  clock.onUiFrame((now, dt) => { seen.push(['loop', now, dt]); return --left > 0; });
  const id = clock.requestUiFrame((now, dt) => seen.push(['once', now, dt]));
  const dropped = clock.requestUiFrame(() => seen.push(['dropped']));
  clock.cancelUiFrame(dropped);
  assert.equal(clock.uiFrameClockBusy(), true);
  clock.pumpUiFrame(10);
  clock.pumpUiFrame(20);
  clock.pumpUiFrame(30);
  assert.ok(id > 0);
  assert.deepEqual(seen, [['once', 10, 0], ['loop', 10, 0], ['loop', 20, 0.01]]);
  assert.equal(clock.uiFrameClockBusy(), false, 'an empty clock costs nothing: nothing ticks');
  // A one-shot scheduled from inside a pump waits for the next frame, like requestAnimationFrame.
  clock.requestUiFrame(() => { seen.push(['outer']); clock.requestUiFrame(() => seen.push(['inner'])); });
  clock.pumpUiFrame(40);
  assert.deepEqual(seen.slice(-1), [['outer']]);
  clock.pumpUiFrame(50);
  assert.deepEqual(seen.slice(-1), [['inner']]);
});

test('the UI frame clock clamps its shared uiDt to 0.1 s and resets with the test seam', async () => {
  const clock = await import('../src/ui/uiFrameClock.js');
  clock.resetUiFrameClockForTests();
  const seen = [];
  clock.onUiFrame((now, dt) => { seen.push(dt); });
  clock.pumpUiFrame(100);
  clock.pumpUiFrame(116);
  clock.pumpUiFrame(516);
  assert.deepEqual(seen, [0, 0.016, 0.1]);
  clock.resetUiFrameClockForTests();
  assert.equal(clock.uiFrameClockBusy(), false);
  const after = [];
  clock.requestUiFrame((now, dt) => after.push(dt));
  clock.pumpUiFrame(1000);
  assert.deepEqual(after, [0], 'a reset host has no previous frame to subtract');
  clock.resetUiFrameClockForTests();
});
