// The verdict rules of the GitHub drawing proof (scripts/ci/drawing-proof.mjs). No browser.
import assert from 'node:assert/strict';
import test from 'node:test';

import { judge, render } from '../scripts/ci/drawing-proof.mjs';

const draw = (extra = {}) => ({ calls: 100, programs: 20, textures: 50, triangles: 1000, ...extra });
const recorded = (extra = {}) => ({ id: 'a', sim: 's1', draw: draw(), ...extra });
const checked = (extra = {}) => ({ ...recorded(), pct: 0, changed: false, simMoved: false, ...extra });
const doors = (extra = {}) => ['adventure', 'swarm'].map((mode) => ({ mode, ok: true, seconds: 40, requests: 500, ...extra }));
const run = (parts = {}) => judge({
  ids: ['a'], record: [recorded()], control: [checked()], after: [checked()], flightBefore: doors(), flightAfter: doors(), ...parts,
});

test('an unchanged commit is proven', () => {
  const result = run();
  assert.equal(result.failed, false);
  assert.match(result.headline, /^PROVEN/);
});

test('a changed picture or a dearer still fails', () => {
  assert.equal(run({ after: [checked({ changed: true, pct: 2 })] }).failed, true);
  for (const key of ['calls', 'programs', 'textures']) {
    const result = run({ after: [checked({ draw: draw({ [key]: 101 }) })] });
    assert.equal(result.failed, true, key);
    assert.match(result.regressions[0], /rose/);
    assert.equal(result.headline, 'COSTS MORE');
  }
  assert.equal(run({ after: [checked({ draw: draw({ calls: 90 }) })] }).failed, false);
});

test('a "before" that cannot repeat itself is too noisy, never a regression', () => {
  const result = run({ control: [checked({ changed: true, pct: 1 })], after: [checked({ changed: true, pct: 1, draw: draw({ calls: 200 }) })] });
  assert.equal(result.failed, false);
  assert.match(result.headline, /^NOT PROVEN/);
  assert.match(result.unjudged[0], /too noisy to judge/);
});

test('a counter that wobbles on "before" allows that much and no more', () => {
  const wobbly = [checked({ draw: draw({ textures: 51 }) })];
  const after = (textures) => run({ control: wobbly, after: [checked({ draw: draw({ textures }) })] });
  for (const textures of [50, 51]) assert.match(after(textures).headline, /^PROVEN/, String(textures));
  assert.match(after(50).stills[0].notes[0], /wobbled/);
  assert.match(after(52).headline, /^NOT PROVEN/);
  assert.match(after(52).unjudged[0], /did not repeat/);
  assert.equal(after(53).headline, 'COSTS MORE');
});

test('a blank "before" picture proves nothing', () => {
  const result = run({ record: [recorded({ colours: 3 })] });
  assert.match(result.headline, /^NOT PROVEN/);
  assert.match(result.unjudged[0], /blank/);
  assert.match(run({ record: [recorded({ colours: 900 })] }).headline, /^PROVEN/);
});

test('a moved simulation only excuses a difference that was seen', () => {
  const same = run({ after: [checked({ sim: 's2' })] });
  assert.match(same.headline, /^PROVEN/);
  assert.match(same.stills[0].notes[0], /simulation/);
  const moved = run({ after: [checked({ sim: 's2', changed: true, pct: 30 })] });
  assert.equal(moved.failed, false);
  assert.match(moved.unjudged[0], /simulation/);
  // A digest that does not repeat on "before" explains nothing, so a changed picture still counts.
  assert.equal(run({ control: [checked({ sim: 's9' })], after: [checked({ sim: 's2', changed: true, pct: 3 })] }).headline, 'LOOK CHANGED');
});

test('an "after" that will not draw or boot fails', () => {
  assert.equal(run({ after: [] }).failed, true);
  assert.equal(run({ after: [recorded()] }).failed, true, 'drawn but never compared');
  assert.equal(run({ after: [{ id: 'a', error: 'boom' }] }).failed, true);
  assert.equal(run({ flightAfter: doors({ ok: false, why: 'shader' }) }).failed, true);
  assert.equal(run({ flightBefore: doors({ ok: false }), flightAfter: doors({ ok: false }) }).failed, false);
});

test('a difference under the still tool\'s threshold is not called the same picture', () => {
  for (const extra of [{ pct: 0.04, max: 200 }, { pct: 0, max: 4 }]) {
    const result = run({ after: [checked(extra)] });
    assert.equal(result.failed, false);
    assert.match(result.headline, /^NOT PROVEN/);
    assert.match(result.unjudged[0], /compare the pictures/);
  }
  assert.match(run({ after: [checked({ max: 1 })] }).headline, /^PROVEN/);
  assert.match(run({ control: [checked({ pct: 0.02, max: 90 })], after: [checked({ pct: 0.02, max: 90 })] }).headline, /^PROVEN/);
});

test('a door that needed a second try is not proven', () => {
  const result = run({ flightAfter: doors({ flaky: true }) });
  assert.equal(result.failed, false);
  assert.match(result.headline, /^NOT PROVEN/);
  assert.match(result.unjudged[0], /second try/);
});

test('running out of time is not a regression', () => {
  const result = run({ after: [{ id: 'a', error: 'ran out of time', timedOut: true }], flightAfter: doors({ ok: false, timedOut: true }) });
  assert.equal(result.failed, false);
  assert.equal(result.unjudged.length, 3);
});

test('drawing nothing at all is a broken job, not a quiet pass', () => {
  const result = run({ record: [{ id: 'a', error: 'no WebGL' }] });
  assert.equal(result.failed, true);
  assert.match(result.headline, /JOB FAILED/);
});

test('both costs are printed', () => {
  const text = render(run(), { before: 'aaa', after: 'bbb' });
  assert.match(text, /100 -> 100 \| 20 -> 20 \| 50 -> 50/);
  assert.match(text, /40 -> 40 \| 500 -> 500/);
  assert.doesNotMatch(text, /SELF-CHECK/);
  assert.match(render(run(), { before: 'aaa', after: 'aaa' }), /SELF-CHECK/);
});
