// node --test scripts/lib/pageBenchMath.test.mjs
// Every invalid-run rule gets a window where exactly that rule fires, so deleting
// one rule from INVALID_RULES fails exactly one test here (the mutation check in
// REPORT.md proves the same from the other side, without touching the shipped file).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  FLY_WU_PER_SEC, INVALID_RULES, colSummary, csvHeader, csvLine, gpuWindowDelta,
  invalidReasons, longestGapMs, presentedIntervalsMs, splitFrameMs, summarizeTurns, under16_7,
} from '../scripts/lib/pageBenchMath.mjs';

test('splitFrameMs puts prepare in sync, draw+post in draw, rest is what is left', () => {
  const s = splitFrameMs({ renderPrepareMs: 2, renderDrawMs: 3, renderPostMs: 1, vfxMs: 1.5, uiMs: 0.5, callbackMs: 10 });
  assert.deepEqual(s, { syncMs: 2, drawMs: 4, effectsMs: 1.5, hudMs: 0.5, restMs: 2, callbackMs: 10 });
});

test('splitFrameMs treats missing lanes as zero and never reports negative rest', () => {
  assert.deepEqual(splitFrameMs({}), { syncMs: 0, drawMs: 0, effectsMs: 0, hudMs: 0, restMs: 0, callbackMs: 0 });
  const s = splitFrameMs({ renderPrepareMs: 9, callbackMs: 5 });
  assert.equal(s.restMs, 0);
});

test('colSummary summarises a column and ignores non-finite rows', () => {
  const rows = [{ v: 1 }, { v: 3 }, { v: Number.NaN }, {}, null];
  assert.equal(colSummary(rows, 'v').n, 2);
  assert.equal(colSummary(rows, 'v').mean, 2);
  assert.equal(colSummary([], 'v').mean, null);
});

test('under16_7 grades against 16.7 ms itself, never the screen period the run arrived at', () => {
  // The director's case: a run presenting at 27 fps reported a ~50 ms period and
  // 99.4% "on time". Against the fixed bar almost every interval fails.
  const lost = under16_7([...Array(99).fill(37), 50]);
  assert.equal(lost.share, 0);
  assert.equal(lost.timeShare, 0);
});

test('under16_7 reports the share of intervals and the share of time separately', () => {
  // 3 of 4 intervals are under the bar, but they hold only 24 of 124 ms.
  const m = under16_7([8, 8, 8, 100]);
  assert.equal(m.share, 0.75);
  assert.equal(m.timeShare, Math.round(24 / 124 * 1000) / 1000);
  // 16.7 exactly is not under 16.7.
  const edge = under16_7([16.7, 16.6]);
  assert.equal(edge.share, 0.5);
  assert.equal(edge.timeShare, Math.round(16.6 / 33.3 * 1000) / 1000);
  assert.deepEqual(under16_7([]), { share: null, timeShare: null });
  assert.deepEqual(under16_7([Number.NaN, -4, 0]), { share: null, timeShare: null });
});

test('presentedIntervalsMs spans from one presented picture to the next, gaps included', () => {
  const rows = [
    { at: 0, framePresented: true }, { at: 16, framePresented: true },
    { at: 50, framePresented: false }, { at: 116, framePresented: true },
  ];
  assert.deepEqual(presentedIntervalsMs(rows), [16, 100]);
  assert.deepEqual(presentedIntervalsMs([{ frameWallMs: 10 }, { frameWallMs: 26.7 }]), [16.7]);
  assert.deepEqual(presentedIntervalsMs([]), []);
});

test('summarizeTurns splits a worker turn into ms per turn and ms per step', () => {
  const t = summarizeTurns([
    { stepsMs: 20, steps: 2, workMs: 22 }, { stepsMs: 9, steps: 1, workMs: 9 },
    { stepsMs: 30, steps: 0, workMs: 30 },
  ]);
  assert.equal(t.turns, 3);
  assert.equal(t.turnMs.n, 3);
  assert.equal(t.turnMs.mean, Math.round((20 + 9 + 30) / 3 * 1000) / 1000);
  // Only turns that executed steps divide; the step-less turn is per-turn only.
  assert.equal(t.stepMs.n, 2);
  assert.equal(t.stepMs.mean, 9.5);
  const empty = summarizeTurns([]);
  assert.equal(empty.turns, 0);
  assert.equal(empty.stepMs.mean, null);
});

test('longestGapMs is the worst interval or null', () => {
  assert.equal(longestGapMs([16.7, 250.5, 16.7]), 250.5);
  assert.equal(longestGapMs([]), null);
});

test('gpuWindowDelta subtracts the warm-up snapshot sample-weighted', () => {
  const start = { total: { samples: 100, avg: 10, max: 20 }, world: { samples: 100, avg: 4, max: 9 } };
  const end = { total: { samples: 300, avg: 13, max: 33 }, world: { samples: 300, avg: 5, max: 12 } };
  const d = gpuWindowDelta(start, end);
  assert.equal(d.total.samples, 200);
  assert.equal(d.total.avgMs, 14.5); // (13*300 - 10*100) / 200
  assert.equal(d.world.avgMs, 5.5);
  assert.equal(gpuWindowDelta(start, null), null);
  assert.equal(gpuWindowDelta(null, end).total.avgMs, 13);
});

// One clean window: every rule asleep.
const valid = () => ({
  seconds: 60, flownWu: FLY_WU_PER_SEC * 60, burningMax: 12, shotsFired: 400, grabs: 3,
  playerDied: false, resultsSeen: false, frameCount: 3600, holdFire: false,
  targetFull: 20, targetLight: 500, liveMeanFull: 20, liveMeanLight: 500,
});

test('a clean window has no invalid reasons', () => {
  assert.deepEqual(invalidReasons(valid()), []);
});

test('each invalid rule fires alone on its own evidence', () => {
  const breaks = {
    'pilot-did-not-fly': (e) => { e.flownWu = 10; },
    'nothing-burned': (e) => { e.burningMax = 0; },
    'no-shot-fired': (e) => { e.shotsFired = 0; },
    'pilot-died': (e) => { e.playerDied = true; },
    'results-screen': (e) => { e.resultsSeen = true; },
    'crowd-not-held': (e) => { e.liveMeanLight = 400; },
    'no-frames': (e) => { e.frameCount = 0; },
  };
  assert.deepEqual(Object.keys(breaks).sort(), INVALID_RULES.map((r) => r.id).sort());
  for (const rule of INVALID_RULES) {
    const e = valid();
    breaks[rule.id](e);
    const reasons = invalidReasons(e);
    assert.equal(reasons.length, 1, `${rule.id} should fire alone, got ${JSON.stringify(reasons)}`);
    assert.equal(reasons[0], rule.message(e));
  }
});

test('a hold-fire window is not invalid for firing nothing', () => {
  const e = valid();
  e.holdFire = true;
  e.shotsFired = 0;
  assert.deepEqual(invalidReasons(e), []);
});

test('the fly bar scales with the window, like the headless arm', () => {
  const e = valid();
  e.seconds = 10;
  e.flownWu = FLY_WU_PER_SEC * 10 - 1;
  assert.match(invalidReasons(e)[0], /hardly flew/);
  e.flownWu = FLY_WU_PER_SEC * 10;
  assert.deepEqual(invalidReasons(e), []);
});

const fight = (over) => ({
  stepP95Ms: 9.5, frameP95Ms: 18.2, under16_7: 0.9, under16_7_time_share: 0.8, longestGapMs: 80, gpuTotalAvgMs: 6.1,
  drawCallsP50: 900, trianglesP50: 450000, programsP50: 120, status: 'measured',
  liveFullMean: 20, liveLightMean: 498, burningMax: 30, shotsFired: 700, grabs: 2, flownWu: 9000,
  ...over,
});

test('csvLine is one line, commit first, column count matches the header', () => {
  const report = {
    commit: 'abc123,evil', startedAtIso: '2026-01-01T00:00:00.000Z', secondsPerFight: 60,
    target: { full: 20, light: 500 },
    fights: { swarm: fight({}), adventure: fight({ status: 'invalid', gpuTotalAvgMs: null }) },
  };
  const line = csvLine(report);
  assert.equal(line.includes('\n'), false);
  assert.equal(line.split(',').length, csvHeader().split(',').length);
  assert.ok(line.startsWith('abc123_evil,'));
  assert.ok(line.includes(',invalid,') || line.endsWith(',invalid'));
  assert.ok(csvHeader().startsWith('commit,dateIso,secondsPerFight,targetFull,targetLight,swarm_stepP95Ms'));
  assert.match(csvHeader(), /swarm_under16_7,swarm_under16_7_time_share/);
  assert.ok(line.includes(',0.9,0.8,'));
});
