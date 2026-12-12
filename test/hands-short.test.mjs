import assert from 'node:assert/strict';
import test from 'node:test';
import { handsFlight } from './helpers/handsFlight.mjs';

test('a complete short F tap throws once on the first due tick, just like a split tap', (t) => {
  for (const split of [false, true]) {
    const { host, key, step, line } = handsFlight(t);
    key(true, 1000);
    if (split) assert.ok(!step().throwTap);
    key(false, 1008);
    const release = step();
    assert.equal(release.throwTap, true);
    assert.equal(release.tetherFire, false);
    assert.equal(release.tetherCut, false);
    assert.equal(release.massline.lineControl, false);
    assert.equal(host.currentLineActionReceipt()?.phase, 'throw');
    line.active = false;
    assert.ok(!step().throwTap);
    assert.equal(step().tetherFire, false);
  }
});

test('a short latch and a replacement load never inherit a throw', (t) => {
  const { key, step, line } = handsFlight(t);
  line.active = false;
  key(true, 1000);
  key(false, 1008);
  assert.equal(step().tetherFire, true);
  line.active = true;
  assert.ok(!step().throwTap);
  key(true, 1100);
  for (let i = 0; i < 15; i++) step();
  assert.equal(step().massline.lineControl, true);
  line.attachmentId++;
  key(false, 1500);
  assert.ok(!step().throwTap);
});
