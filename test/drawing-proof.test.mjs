// The verdict rules of the GitHub drawing proof (scripts/ci/drawing-proof.mjs). No browser.
import assert from 'node:assert/strict';
import test from 'node:test';

import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { captureMinutes, compareStill, judge, render } from '../scripts/ci/drawing-proof.mjs';

const draw = (extra = {}) => ({ calls: 100, programs: 20, textures: 50, triangles: 1000, ...extra });
const recorded = (extra = {}) => ({ id: 'a', sim: 's1', draw: draw(), ...extra });
const checked = (extra = {}) => ({ ...recorded(), pct: 0, changed: false, simMoved: false, ...extra });
const run = ({ record = recorded(), control = checked(), after = checked() } = {}) =>
  judge('a', record, control, after);

test('an unchanged commit is proven', () => {
  const result = run();
  assert.equal(result.failed, false);
  assert.match(result.headline, /^PROVEN/);
});

test('a changed picture or a dearer still fails', () => {
  assert.equal(run({ after: checked({ changed: true, pct: 2 }) }).failed, true);
  for (const key of ['calls', 'programs', 'textures']) {
    const result = run({ after: checked({ draw: draw({ [key]: 101 }) }) });
    assert.equal(result.failed, true, key);
    assert.match(result.still.why[0], /rose/);
    assert.equal(result.headline, 'COSTS MORE');
  }
  assert.equal(run({ after: checked({ draw: draw({ calls: 90 }) }) }).failed, false);
});

test('a "before" that cannot repeat itself is too noisy, never a regression', () => {
  const result = run({ control: checked({ changed: true, pct: 1 }), after: checked({ changed: true, pct: 1, draw: draw({ calls: 200 }) }) });
  assert.equal(result.failed, false);
  assert.match(result.headline, /^NOT PROVEN/);
  assert.equal(result.still.verdict, 'noisy');
});

test('a counter that wobbles on "before" allows that much and no more', () => {
  const wobbly = checked({ draw: draw({ textures: 51 }) });
  const after = (textures) => run({ control: wobbly, after: checked({ draw: draw({ textures }) }) });
  for (const textures of [50, 51]) assert.match(after(textures).headline, /^PROVEN/, String(textures));
  assert.match(after(50).still.notes[0], /wobbled/);
  assert.match(after(52).headline, /^NOT PROVEN/);
  assert.match(after(52).still.why[0], /did not repeat/);
  assert.equal(after(53).headline, 'COSTS MORE');
});

test('a blank "before" picture proves nothing', () => {
  const result = run({ record: recorded({ colours: 3 }) });
  assert.match(result.headline, /^NOT PROVEN/);
  assert.match(result.still.why[0], /blank/);
  assert.match(run({ record: recorded({ colours: 900 }) }).headline, /^PROVEN/);
});

test('a moved simulation only excuses a difference that was seen', () => {
  const same = run({ after: checked({ sim: 's2' }) });
  assert.match(same.headline, /^PROVEN/);
  assert.match(same.still.notes[0], /simulation/);
  const moved = run({ after: checked({ sim: 's2', changed: true, pct: 30 }) });
  assert.equal(moved.failed, false);
  assert.match(moved.still.why[0], /simulation/);
  // A digest that does not repeat on "before" explains nothing, so a changed picture still counts.
  assert.equal(run({ control: checked({ sim: 's9' }), after: checked({ sim: 's2', changed: true, pct: 3 }) }).headline, 'LOOK CHANGED');
});

test('an "after" that will not draw fails', () => {
  assert.equal(run({ after: null }).failed, true);
  assert.equal(run({ after: recorded() }).failed, true, 'drawn but never compared');
  assert.equal(run({ after: { id: 'a', error: 'boom' } }).failed, true);
});

test('a difference under the still tool\'s threshold is not called the same picture', () => {
  for (const extra of [{ pct: 0.04, max: 200 }, { pct: 0, max: 4 }]) {
    const result = run({ after: checked(extra) });
    assert.equal(result.failed, false);
    assert.match(result.headline, /^NOT PROVEN/);
    assert.match(result.still.why[0], /compare the pictures/);
  }
  assert.match(run({ after: checked({ max: 1 }) }).headline, /^PROVEN/);
  assert.match(run({ control: checked({ pct: 0.02, max: 90 }), after: checked({ pct: 0.02, max: 90 }) }).headline, /^PROVEN/);
});

test('each timed-out phase fails the job without claiming a regression', () => {
  for (const phase of ['record', 'control', 'after']) {
    const result = run({ [phase]: { timedOut: true, error: '480 s' } });
    assert.equal(result.failed, true);
    assert.equal(result.still.verdict, 'unjudged');
    assert.match(result.still.why[0], /timed out/);
    assert.deepEqual(result.still.worse, []);
  }
});

test('drawing nothing at all is a broken job, not a quiet pass', () => {
  const result = run({ record: { id: 'a', error: 'no WebGL' } });
  assert.equal(result.failed, true);
  assert.match(result.headline, /JOB FAILED/);
});

test('both costs are printed', () => {
  const text = render(run(), { before: 'aaa', after: 'bbb' });
  assert.match(text, /100 -> 100 \| 20 -> 20 \| 50 -> 50/);
  assert.doesNotMatch(text, /title to flight/i);
  assert.doesNotMatch(text, /SELF-CHECK/);
  assert.match(render(run(), { before: 'aaa', after: 'aaa' }), /SELF-CHECK/);
});

test('one job captures one scene three times on the same runner, with both baselines first', () => {
  const calls = [];
  let sha;
  const opts = {
    id: 'yard-station', before: 'aaa', after: 'bbb',
    use(commit) { sha = commit; },
    capture(stage, command, id) {
      calls.push([sha, stage, command, id]);
      return { ...(command === 'record' ? recorded() : checked()), id };
    },
  };
  assert.equal(compareStill(opts).headline, 'PROVEN');
  assert.deepEqual(calls, [
    ['aaa', 'before', 'record', 'yard-station'],
    ['aaa', 'control', 'check', 'yard-station'],
    ['bbb', 'after', 'check', 'yard-station'],
  ]);
  const used = [];
  const failed = compareStill({ ...opts, use: commit => used.push(commit),
    capture: stage => stage === 'before' ? recorded() : { timedOut: true, error: '720 s' } });
  assert.equal(failed.failed, true);
  assert.deepEqual(used, ['aaa'], 'a broken control cannot judge the new checkout');
});

test('independent drawing jobs keep separate artifacts and have time for all three passes', () => {
  const workflow = load(readFileSync(new URL('../.github/workflows/drawing-proof.yml', import.meta.url), 'utf8'));
  const proof = workflow.jobs.proof;
  assert.equal(proof.strategy['fail-fast'], false);
  assert.deepEqual(proof.strategy.matrix.still.slice().sort(),
    ['belt-rock-near', 'foundry-r1-t100', 'ships-read-hornet', 'yard-station']);
  const runner = proof.steps.find(step => step.run?.includes('drawing-proof.mjs'));
  assert.equal(proof.env.STILL, '${{ matrix.still }}');
  assert.match(runner.run, /--still="\$STILL"/);
  assert.doesNotMatch(runner.run, /title-to-flight/);
  const upload = proof.steps.find(step => step.uses?.startsWith('actions/upload-artifact'));
  assert.equal(upload.with.name, 'drawing-proof-${{ matrix.still }}');
  assert.equal(upload.if, 'always()');
  for (const id of proof.strategy.matrix.still) {
    assert.ok(captureMinutes(id) * 3 < runner['timeout-minutes']);
  }
});
