import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createBackgroundDrainDispatcher } from '../src/render/compilePresentSlice.js';

test('background drain dispatcher never runs in the arming turn and coalesces while armed', async () => {
  const events = [];
  const dispatch = createBackgroundDrainDispatcher(() => events.push('drain'), { label: 'test-drain' });
  assert.equal(dispatch(), true);
  events.push('arming-turn');
  assert.equal(dispatch(), false, 'the armed drain is already owed');
  assert.deepEqual(events, ['arming-turn'], 'no compile work runs inside the presented callback');
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(events, ['arming-turn', 'drain']);
  assert.equal(dispatch(), true, 'a later frame may arm the next drain');
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(events, ['arming-turn', 'drain', 'drain']);
});

test('the render compile drain is armed from the frame but dispatched off-frame', () => {
  const renderer = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const runner = readFileSync(new URL('../src/core/presentationRunner.js', import.meta.url), 'utf8');
  assert.match(renderer, /createBackgroundDrainDispatcher\(\(\) => \{[\s\S]*?flushOneAfterPresent\(\)[\s\S]*?contact-pick/);
  assert.match(renderer, /dispatchAfterPresentCompileDrain\(\);\s*return null;/);
  assert.match(runner, /!skipPresentation && !capSkip[\s\S]*?drain\(_drainCompileArg\)/);
  assert.doesNotMatch(runner, /remainMs >= 2/);
});
