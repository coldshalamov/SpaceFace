// CX-080 — the merge rule, on fixtures. The rule is the whole point of the scoreboard: a change
// that lowers a number beyond its band must block, and an explained drop must stay visible.

import test from 'node:test';
import assert from 'node:assert/strict';

import { compareScores, formatComparison, normalizeAllows } from '../scripts/converge/rule.mjs';

function score(profile, values, { noiseBand = 0 } = {}) {
  const metrics = {};
  for (const [id, value] of Object.entries(values)) {
    metrics[id] = {
      id,
      status: value == null ? 'unavailable' : 'measured',
      value,
      noiseBand,
    };
  }
  return { schema: 'spaceface.convergeScore.v1', id: `run-${profile}`, startedAt: '2026-12-01T00:00:00Z', panel: { profile }, metrics };
}

test('an unchanged score passes', () => {
  const a = score('daily', { tenSecondTestPercent: 60, roomKillShare: 0.4 });
  const result = compareScores(a, a);
  assert.equal(result.blocked, false);
  assert.equal(result.regressions.length, 0);
  assert.ok(result.rows.every((r) => r.status === 'ok'));
});

test('a drop beyond a zero band blocks, and an equal number does not', () => {
  const before = score('daily', { tenSecondTestPercent: 60 });
  const equal = score('daily', { tenSecondTestPercent: 60 });
  const hard = score('daily', { tenSecondTestPercent: 55 });
  assert.equal(compareScores(equal, before).blocked, false, 'an equal number is not a drop');
  const blocked = compareScores(hard, before);
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.regressions[0].id, 'tenSecondTestPercent');
  assert.match(blocked.regressions[0].note, /beyond ±0 band/);
});

test('lower-is-better metrics block when they rise', () => {
  const before = score('daily', { deadEnds: 2, frameP99Ms: 80 });
  const worse = score('daily', { deadEnds: 5, frameP99Ms: 80 });
  const result = compareScores(worse, before);
  assert.equal(result.blocked, true);
  assert.equal(result.regressions[0].id, 'deadEnds');
  assert.equal(result.regressions[0].direction, 'lower');
});

test('a measured band absorbs a drop, and a measured rise still blocks', () => {
  const before = score('daily', { frameP95Ms: 100 }, { noiseBand: 10 });
  const inside = score('daily', { frameP95Ms: 108 }, { noiseBand: 10 });
  const outside = score('daily', { frameP95Ms: 111 }, { noiseBand: 10 });
  assert.equal(compareScores(inside, before).blocked, false);
  assert.equal(compareScores(outside, before).blocked, true);
});

test('an unmeasured frame band falls back to a 5% floor instead of accepting every drop', () => {
  const before = score('daily', { frameP95Ms: 100 });
  before.metrics.frameP95Ms.noiseBand = null;
  const fourPercent = score('daily', { frameP95Ms: 104 });
  fourPercent.metrics.frameP95Ms.noiseBand = null;
  const sixPercent = score('daily', { frameP95Ms: 106 });
  sixPercent.metrics.frameP95Ms.noiseBand = null;
  assert.equal(compareScores(fourPercent, before).blocked, false);
  assert.equal(compareScores(sixPercent, before).blocked, true);
});

test('a disappeared measurement blocks, and an explained drop does not', () => {
  const before = score('daily', { placeholderDraws: 0, deadEnds: 1 });
  const gone = score('daily', { placeholderDraws: null, deadEnds: 1 });
  const lost = compareScores(gone, before);
  assert.equal(lost.blocked, true);
  assert.equal(lost.regressions[0].status, 'lost');

  const explained = compareScores(gone, before, { allows: ['placeholderDraws:the census tool is being rewritten'] });
  assert.equal(explained.blocked, false);
  assert.equal(explained.explained.length, 1);
  assert.match(explained.explained[0].note, /census tool is being rewritten/);
});

test('an improvement is reported, not blocked', () => {
  const before = score('daily', { tenSecondTestPercent: 40 });
  const after = score('daily', { tenSecondTestPercent: 55 });
  const result = compareScores(after, before);
  assert.equal(result.blocked, false);
  assert.equal(result.improved[0].id, 'tenSecondTestPercent');
});

test('different profiles are not compared', () => {
  const quick = score('quick', { tenSecondTestPercent: 10 });
  const daily = score('daily', { tenSecondTestPercent: 90 });
  const result = compareScores(quick, daily);
  assert.equal(result.comparable, false);
  assert.equal(result.blocked, false);
  assert.match(result.reason, /profile changed/);
});

test('the printed comparison names a regression in plain words', () => {
  const before = score('daily', { deadEnds: 1 });
  const after = score('daily', { deadEnds: 4 });
  const text = formatComparison(compareScores(after, before));
  assert.match(text, /DOWN/);
  assert.match(text, /Dead ends/);
});

test('allow strings need an id and a reason', () => {
  const map = normalizeAllows(['deadEnds:the arena was being rebuilt', 'broken']);
  assert.equal(map.get('deadEnds'), 'the arena was being rebuilt');
  assert.equal(map.size, 1);
});
