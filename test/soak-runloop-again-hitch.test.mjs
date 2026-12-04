// CX-008: the ordinary alternating session (soak-runloop.mjs) must show when Again starts
// hitching. The frame recorder already records every rAF gap; p99 is read from those same gaps,
// and the report's Again pacing verdict must fail closed when the evidence is absent.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { installSoakFrameRecorder } from '../scripts/lib/soakFrameRecorder.mjs';
import { againHitchVerdict } from '../scripts/soak-runloop.mjs';

function fakeHost() {
  let now = 0;
  let pending = null;
  const host = {
    performance: { now: () => now },
    requestAnimationFrame(fn) { pending = fn; return 1; },
  };
  const frame = (dt) => { now += dt; const fn = pending; pending = null; fn(now); };
  return { host, frame };
}

test('the recorder reports p99 from the same rAF gaps it already samples', () => {
  const { host, frame } = fakeHost();
  assert.equal(installSoakFrameRecorder(host), true);
  frame(10); // first frame establishes the baseline; it is not a gap
  for (let i = 1; i <= 100; i++) frame(i);
  const snapshot = host.__soakFrames.snapshot(100_000);
  assert.equal(snapshot.count, 100);
  assert.equal(snapshot.p50Ms, 50);
  assert.equal(snapshot.p95Ms, 95);
  assert.equal(snapshot.p99Ms, 99, 'p99 uses the same nearest-rank rule as p95');
  assert.equal(snapshot.maxMs, 100);
  assert.equal(host.__soakFrames.snapshotRange(0, Number.POSITIVE_INFINITY).p99Ms, 99);
});

const flightSample = (step, p99Ms, nodes = 9_336, count = 600) => ({
  step, mode: 'flight', runPhase: 'active',
  frames: { count, p99Ms, p95Ms: 16.8, maxMs: 33.3 },
  dom: { nodes },
});
const runOver = (run, nodes) => ({
  step: `run${run}-runover`,
  runRuleset: 'swarm', runPhase: 'ended', screen: 'crucibleResults', runOverPlate: 'retired',
  dom: { nodes },
});

function report(initialP99, againP99s, runOverNodes = [9_334, 9_336, 9_336, 9_336, 9_336]) {
  const samples = [flightSample('swarm1-after-60s', initialP99)];
  againP99s.forEach((p99, index) => samples.push(flightSample(`again${index + 1}-after-60s`, p99)));
  for (let index = 0; index < runOverNodes.length; index++) {
    samples.push(runOver(index + 1, runOverNodes[index]));
  }
  return { args: { runs: againP99s.length, route: 'full' }, samples };
}

test('a steady five-run session passes and reports the initial run beside every Again', () => {
  const result = againHitchVerdict(report(16.8, [16.8, 16.8, 17.1, 16.9, 16.8]));
  assert.equal(result.verdict, 'PASS');
  assert.deepEqual(result.missingRuns, []);
  assert.equal(result.missingInitial, false);
  assert.equal(result.firstHitchRun, null);
  assert.deepEqual(result.runs.map((row) => row.label), ['initial Swarm', 'Again 1', 'Again 2', 'Again 3', 'Again 4', 'Again 5']);
  assert.deepEqual(result.runs.map((row) => row.p99Ms), [16.8, 16.8, 16.8, 17.1, 16.9, 16.8]);
  assert.deepEqual(result.runs.map((row) => row.frameCount), [600, 600, 600, 600, 600, 600]);
  assert.equal(result.dom.verdict, 'PASS');
  assert.match(result.detail, /Swarm p99 16\.8 → Again 5 16\.8 ms/);
});

test('a run past the ten percent limit fails and names where the hitch starts', () => {
  const result = againHitchVerdict(report(16.8, [16.8, 16.8, 18.6, 18.7, 18.8]));
  assert.equal(result.verdict, 'FAIL');
  assert.equal(result.firstHitchRun, 3);
  assert.match(result.detail, /Again 3/);
  assert.match(result.detail, /limit 10%/);
});

test('a hitch already present in the first Again is shown against the initial Swarm run', () => {
  const result = againHitchVerdict(report(16.8, [18.6, 18.7, 18.8, 18.8, 18.8]));
  assert.equal(result.verdict, 'FAIL');
  assert.equal(result.firstHitchRun, 1);
  assert.match(result.detail, /first over the limit at Again 1/);
});

test('exactly ten percent growth is the inclusive limit', () => {
  const result = againHitchVerdict(report(20, [20, 22]));
  assert.equal(result.verdict, 'PASS');
  assert.equal(result.growthPct, 10);
  assert.equal(result.firstHitchRun, null);
  assert.match(result.detail, /comparison needs five runs/, 'short routes do not claim the five-run DOM target');
});

test('p99 above the limit fails before report rounding', () => {
  const result = againHitchVerdict(report(20, [20, 22.004]));
  assert.equal(result.verdict, 'FAIL');
  assert.equal(result.lastP99Ms, 22.004);
});

test('a spike that recovers is named but does not fail the endpoint target', () => {
  const result = againHitchVerdict(report(16.8, [19.0, 16.9, 16.8, 16.8, 16.8]));
  assert.equal(result.verdict, 'PASS');
  assert.equal(result.firstHitchRun, 1);
  assert.match(result.detail, /Again 1 spiked over the limit and recovered/);
});

test('missing, absent or too-short p99 windows fail instead of passing', () => {
  const missingValue = againHitchVerdict(report(16.8, [16.8, 16.8, null, 16.8, 16.8]));
  assert.equal(missingValue.verdict, 'FAIL');
  assert.deepEqual(missingValue.missingRuns, [3]);

  const short = report(16.8, [16.8, 16.8, 16.8, 16.8, 16.8]);
  short.samples.find((row) => row.step === 'again2-after-60s').frames.count = 50;
  const shortResult = againHitchVerdict(short);
  assert.equal(shortResult.verdict, 'FAIL');
  assert.deepEqual(shortResult.missingRuns, [2]);

  const absent = report(16.8, [16.8, 16.8, 16.8, 16.8, 16.8]);
  absent.samples = absent.samples.filter((row) => row.step !== 'again5-after-60s');
  const absentResult = againHitchVerdict(absent);
  assert.equal(absentResult.verdict, 'FAIL');
  assert.deepEqual(absentResult.missingRuns, [5]);
  assert.match(absentResult.detail, /evidence missing for run 5/);

  const runOverWindow = report(16.8, [16.8, 16.8, 16.8, 16.8, 16.8]);
  runOverWindow.samples.find((row) => row.step === 'again3-after-60s').runPhase = 'ended';
  const runOverResult = againHitchVerdict(runOverWindow);
  assert.equal(runOverResult.verdict, 'FAIL');
  assert.deepEqual(runOverResult.missingRuns, [3]);
});

test('a missing initial Swarm window fails the release check', () => {
  const absent = report(16.8, [16.8, 16.8, 16.8, 16.8, 16.8]);
  absent.samples = absent.samples.filter((row) => row.step !== 'swarm1-after-60s');
  const result = againHitchVerdict(absent);
  assert.equal(result.verdict, 'FAIL');
  assert.equal(result.missingInitial, true);
  assert.equal(result.baselineP99Ms, null);
  assert.match(result.detail, /initial Swarm p99 evidence missing/);
});

test('a missing Run Over DOM sample fails the release check', () => {
  const absent = report(16.8, [16.8, 16.8, 16.8, 16.8, 16.8]);
  absent.samples = absent.samples.filter((row) => row.step !== 'run5-runover');
  const result = againHitchVerdict(absent);
  assert.equal(result.verdict, 'FAIL');
  assert.deepEqual(result.dom.missingRuns, [5]);
  assert.match(result.detail, /Run Over DOM evidence missing for run 5/);
});

test('the Run Over DOM keeps the shipped two percent rule', () => {
  assert.equal(againHitchVerdict(report(16.8, [16.8, 16.8, 16.8, 16.8, 16.8],
    [5_000, 9_000, 9_000, 9_000, 5_100])).verdict, 'PASS');
  const failed = againHitchVerdict(report(16.8, [16.8, 16.8, 16.8, 16.8, 16.8],
    [5_000, 9_000, 9_000, 9_000, 5_101]));
  assert.equal(failed.verdict, 'FAIL');
  assert.match(failed.detail, /5101/);
  assert.match(failed.detail, /2\.02%/);
});

test('short or Adventure-only sessions make no long-session claim', () => {
  assert.equal(againHitchVerdict({ args: { runs: 1, route: 'full' }, samples: [] }), null);
  assert.equal(againHitchVerdict({ args: { runs: 5, route: 'adventure' }, samples: [] }), null);
});

test('a report without args.runs is rejected, not silently passed', () => {
  const result = againHitchVerdict({ samples: [] });
  assert.equal(result.verdict, 'FAIL');
  assert.match(result.detail, /missing args\.runs/);
});

test('the ordinary session writes the pacing verdict and keeps the v1 report schema', () => {
  const src = readFileSync(new URL('../scripts/soak-runloop.mjs', import.meta.url), 'utf8');
  assert.match(src, /schema: 'spaceface\.soakRunloop\.v1'/);
  assert.match(src, /againHitchVerdict\(report, dom\)/);
  assert.match(src, /report\.againHitch = again/);
  assert.match(src, /if \(again\?\.verdict === 'FAIL'\)/);
  assert.match(src, /frames\?\.p99Ms/);
});
