// node --test scripts/lib/pageBenchMath.test.mjs
// Every invalid-run rule gets a window where exactly that rule fires, so deleting
// one rule from INVALID_RULES fails exactly one test here (the mutation check in
// REPORT.md proves the same from the other side, without touching the shipped file).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  FLY_WU_PER_SEC, INVALID_RULES, colSummary, csvHeader, csvLine, gpuWindowDelta,
  invalidReasons, longestGapMs, measureRefreshMs, onTimeShare, splitFrameMs,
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

test('measureRefreshMs is the median positive delta and needs ten samples', () => {
  assert.equal(measureRefreshMs(Array(20).fill(16.7)), 16.7);
  assert.equal(measureRefreshMs([16.7, 16.6, 0, -3, 100]), null);
  assert.equal(measureRefreshMs([]), null);
});

test('onTimeShare counts intervals within 1.5x the measured period', () => {
  const intervals = [...Array(9).fill(16.7), 50, 0];
  assert.equal(onTimeShare(intervals, 16.7), Math.round(9 / 11 * 1000) / 1000);
  assert.equal(onTimeShare(intervals, null), null);
  assert.equal(onTimeShare([], 16.7), null);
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
  playerDied: false, resultsSeen: false, frameCount: 3600,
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

test('the fly bar scales with the window, like the headless arm', () => {
  const e = valid();
  e.seconds = 10;
  e.flownWu = FLY_WU_PER_SEC * 10 - 1;
  assert.match(invalidReasons(e)[0], /hardly flew/);
  e.flownWu = FLY_WU_PER_SEC * 10;
  assert.deepEqual(invalidReasons(e), []);
});

const fight = (over) => ({
  stepP95Ms: 9.5, frameP95Ms: 18.2, onTimeShare: 0.94, longestGapMs: 80, gpuTotalAvgMs: 6.1,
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
});
