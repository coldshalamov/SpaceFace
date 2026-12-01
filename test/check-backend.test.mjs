// The budget gate (npm run check:backend) scored against small fake captures: no game boots here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { BUDGETS_PATH, EXIT, LINES, evaluate, extract } from '../scripts/check-backend.mjs';

// A probe report cut down to the fields the gate reads.
function fakeReport(change = () => {}) {
  const r = {
    ok: true, capture: 'swarm', commit: 'abc1234567', dirtyTrackedFiles: 0, errors: [],
    seamLaunch: { wave: 6, arenaId: 'helios_core' },
    machine: { otherLoadFraction: 0.1 },
    memory: { peakTotalMb: 5000 },
    analysis: {
      frames: { cleanLive: { seconds: 300, fps: 30, p95: 50, over100: 5, cbP50: 13 } },
      clock: { spreadMs: { max: 0 } },
      world: { pace: 1 },
      mirror: { p95: -40 },
      worker: { completeStepP99WorstWindow: 20 },
      killFacts: { latencyMs: { p95: 0 }, wallLatencyMs: { p95: 50 } },
      programs: { afterVeil: 4, onGlass: { programs: 0 } },
      bodies: { shipsSeen: 37, shipsInWindow: 37, shipsLateReal: 10, standInsOnScreen: 1 },
      texturesLate: { bodies: 0, worstPerFrame: 0, worstFrames: 0 },
      presentedRefusals: { bodiesHidden: 0, byCulprit: [] },
      rounds: { fight: { frameCapSeen: [30], dynResMin: 1 } },
    },
  };
  change(r);
  return r;
}

function fakeBudgets() {
  return {
    scene: { capture: 'swarm', startRound: 6, minLiveSeconds: 120, shipsInWindow: { min: 34, max: 40 } },
    machine: { maxOtherLoadFraction: 0.25 },
    lines: {
      fps: { direction: 'higher', budget: 30, tolerancePct: 10, toleranceAbs: 0 },
      frameP95Ms: { direction: 'lower', budget: 50, tolerancePct: 10, toleranceAbs: 0 },
      over100PerMin: { direction: 'lower', budget: 1, tolerancePct: 50, toleranceAbs: 1 },
      cbP50Ms: { direction: 'lower', budget: 13, tolerancePct: 15, toleranceAbs: 0 },
      worldClockSpreadMaxMs: { direction: 'exact', budget: 0 },
      worldPace: { direction: 'higher', budget: 1, tolerancePct: 2, toleranceAbs: 0 },
      mirrorAgeP95Ms: { direction: 'lower', budget: -40, tolerancePct: 0, toleranceAbs: 30 },
      workerCompleteStepP99WorstMs: { direction: 'lower', budget: 20, tolerancePct: 25, toleranceAbs: 0 },
      memoryPeakTotalMb: { direction: 'lower', budget: 5000, tolerancePct: 8, toleranceAbs: 0 },
      programsAfterVeil: { direction: 'lower', budget: 4, tolerancePct: 0, toleranceAbs: 2 },
      programsOnGlass: { direction: 'exact', budget: 0 },
      bodiesLate: { direction: 'lower', budget: 10, tolerancePct: 25, toleranceAbs: 3 },
      texturesLate: { direction: 'exact', budget: 0 },
      presentedBodiesHidden: { direction: 'exact', budget: 0 },
      standIns: { direction: 'lower', budget: 1, tolerancePct: 0, toleranceAbs: 1 },
      frameCapSeen: { direction: 'single', budget: null },
      dynResMin: { direction: 'exact', budget: 1 },
      errors: { direction: 'exact', budget: 0 },
      killFactLatencyP95Ms: { direction: 'lower', budget: 0, tolerancePct: 0, toleranceAbs: 17 },
      killFactWallLatencyP95Ms: { direction: 'lower', budget: 50, tolerancePct: 50, toleranceAbs: 20 },
    },
  };
}

test('every line the gate reads has a budget in the fixture, and extract finds every one', () => {
  const s = extract(fakeReport());
  assert.deepEqual(Object.keys(fakeBudgets().lines).sort(), LINES.map((l) => l.name).sort());
  for (const line of LINES) assert.notEqual(s.values[line.name], null, `${line.name} must be read from the report`);
  assert.equal(s.values.over100PerMin, 1, 'five long frames in five minutes is one per minute');
  assert.equal(s.shipsInWindow, 37, 'the fixed-window ship count is extracted');
});

test('a capture on its budgets passes, and a re-run inside the noise allowance still passes', () => {
  const base = evaluate(extract(fakeReport()), fakeBudgets());
  assert.equal(base.exitCode, EXIT.PASS);
  assert.ok(base.rows.every((row) => row.shipsInWindow === 37), 'every scored row carries ships-in-window');
  const noisy = fakeReport((r) => { r.analysis.frames.cleanLive.fps = 27.5; r.memory.peakTotalMb = 5300; r.analysis.mirror.p95 = -15; r.analysis.bodies.shipsLateReal = 13; });
  const res = evaluate(extract(noisy), fakeBudgets());
  assert.equal(res.status, 'pass', res.failures.join('; '));
});

test('a slower build fails, with one plain line per broken budget', () => {
  const slow = fakeReport((r) => { r.analysis.frames.cleanLive.fps = 24; r.memory.peakTotalMb = 6000; });
  const res = evaluate(extract(slow), fakeBudgets(), { ratchet: true });
  assert.equal(res.exitCode, EXIT.FAIL);
  assert.equal(res.failures.length, 2);
  assert.match(res.failures[0], /^fps: budget 30 fps or higher .* measured 24$/);
  assert.match(res.failures[1], /^memoryPeakTotalMb: budget 5000 MB or lower .* measured 6000$/);
  assert.deepEqual(res.budgets, fakeBudgets(), 'a failing run must never move a budget');
});

test('the rules that allow no noise fail on any change', () => {
  const cases = [
    [(r) => { r.analysis.rounds.fight.frameCapSeen = [30, 60]; }, /frameCapSeen: budget one value, measured \[30, 60\]/],
    [(r) => { r.analysis.rounds.fight.dynResMin = 0.8; }, /dynResMin: budget exactly 1, measured 0.8/],
    [(r) => { r.analysis.clock.spreadMs.max = 16.7; }, /worldClockSpreadMaxMs: budget exactly 0, measured 16.7/],
    [(r) => { r.analysis.programs.onGlass.programs = 1; }, /programsOnGlass: budget exactly 0, measured 1/],
    [(r) => { r.analysis.texturesLate.bodies = 2; }, /texturesLate: budget exactly 0, measured 2/],
    [(r) => { r.analysis.presentedRefusals.bodiesHidden = 1; }, /presentedBodiesHidden: budget exactly 0, measured 1/],
    [(r) => { r.errors = [{ text: 'boom' }]; }, /errors: budget exactly 0, measured 1/],
  ];
  for (const [change, message] of cases) {
    const res = evaluate(extract(fakeReport(change)), fakeBudgets());
    assert.equal(res.exitCode, EXIT.FAIL);
    assert.equal(res.failures.length, 1);
    assert.match(res.failures[0], message);
  }
});

test('a number the capture did not report fails; it never passes by being absent', () => {
  const res = evaluate(extract(fakeReport((r) => { r.analysis.programs.onGlass = null; delete r.analysis.mirror; })), fakeBudgets(), { ratchet: true });
  assert.equal(res.exitCode, EXIT.FAIL);
  assert.equal(res.failures.length, 2);
  assert.match(res.failures.join('\n'), /mirrorAgeP95Ms: .*measured missing/);
  assert.match(res.failures.join('\n'), /programsOnGlass: .*measured missing/);
  assert.equal(evaluate(extract(fakeReport((r) => { r.ok = false; r.failed = 'no window'; })), fakeBudgets()).exitCode, EXIT.FAIL);
  assert.equal(evaluate(extract(fakeReport((r) => { delete r.analysis; })), fakeBudgets()).exitCode, EXIT.FAIL);
  assert.equal(evaluate(extract(fakeReport((r) => { r.seamLaunch.wave = 1; })), fakeBudgets()).exitCode, EXIT.FAIL, 'a different scene is not comparable');
});

test('a busy machine is not scored: exit 2, no failures, no ratchet, whether the numbers are bad or good', () => {
  for (const change of [(r) => { r.analysis.frames.cleanLive.fps = 12; }, (r) => { r.analysis.frames.cleanLive.fps = 60; }]) {
    const res = evaluate(extract(fakeReport((r) => { change(r); r.machine.otherLoadFraction = 0.4; })), fakeBudgets(), { ratchet: true });
    assert.equal(res.status, 'busy');
    assert.equal(res.exitCode, EXIT.NOT_SCORED);
    assert.match(res.reason, /^machine busy — not scored/);
    assert.equal(res.failures.length, 0);
    assert.deepEqual(res.budgets, fakeBudgets());
  }
  assert.equal(evaluate(extract(fakeReport((r) => { r.machine.otherLoadFraction = null; })), fakeBudgets()).exitCode, EXIT.NOT_SCORED, 'unknown load is not scored either');
  assert.equal(evaluate(extract(fakeReport((r) => { r.machine.otherLoadFraction = 0.25; })), fakeBudgets()).exitCode, EXIT.PASS, 'the limit itself is allowed');
});

test('a capture outside the pinned ship band is not scored: exit 2 and no budgets move', () => {
  for (const ships of [33, 41, null]) {
    const res = evaluate(extract(fakeReport((r) => {
      if (ships === null) delete r.analysis.bodies.shipsInWindow;
      else r.analysis.bodies.shipsInWindow = ships;
      r.analysis.frames.cleanLive.fps = 12;
    })), fakeBudgets(), { ratchet: true });
    assert.equal(res.status, 'busy');
    assert.equal(res.exitCode, EXIT.NOT_SCORED);
    assert.match(res.reason, /^reference fight not pinned — not scored/);
    assert.equal(res.failures.length, 0);
    assert.deepEqual(res.budgets, fakeBudgets());
  }
});

test('--ratchet tightens only the lines that beat the noise allowance, and never loosens one', () => {
  const better = fakeReport((r) => {
    r.analysis.frames.cleanLive.fps = 40;        // beyond +10%: tightens
    r.memory.peakTotalMb = 3000;                 // beyond -8%: tightens
    r.analysis.frames.cleanLive.cbP50 = 12.5;    // better, but inside the noise: stays
    r.analysis.bodies.shipsLateReal = 12;        // worse, but inside the noise: stays (never loosens)
  });
  const before = fakeBudgets();
  const dry = evaluate(extract(better), before);
  assert.equal(dry.status, 'pass');
  assert.deepEqual(dry.improved.map((i) => i.name), ['fps', 'memoryPeakTotalMb']);
  assert.deepEqual(dry.budgets, fakeBudgets(), 'without --ratchet nothing moves');

  const res = evaluate(extract(better), before, { ratchet: true, captureLabel: '.devshots/perf/fake' });
  assert.equal(res.exitCode, EXIT.PASS);
  assert.equal(res.ratcheted, true);
  assert.deepEqual(before, fakeBudgets(), 'the input budgets are not mutated');
  assert.equal(res.budgets.lines.fps.budget, 40);
  assert.equal(res.budgets.lines.fps.setFrom, '.devshots/perf/fake');
  assert.equal(res.budgets.lines.memoryPeakTotalMb.budget, 3000);
  for (const [name, b] of Object.entries(res.budgets.lines)) {
    if (name === 'fps' || name === 'memoryPeakTotalMb') continue;
    assert.deepEqual(b, fakeBudgets().lines[name], `${name} must not move`);
  }
  // The old build now fails the tightened budgets: the win is locked in.
  assert.equal(evaluate(extract(fakeReport()), res.budgets).exitCode, EXIT.FAIL);
  // And the build that set them passes them again without moving anything.
  const again = evaluate(extract(better), res.budgets, { ratchet: true });
  assert.equal(again.exitCode, EXIT.PASS);
  assert.equal(again.ratcheted, undefined);
});

test('the committed budgets file covers every line with a usable budget', () => {
  const budgets = JSON.parse(readFileSync(BUDGETS_PATH, 'utf8'));
  assert.deepEqual(Object.keys(budgets.lines).sort(), LINES.map((l) => l.name).sort());
  assert.equal(budgets.machine.maxOtherLoadFraction, 0.25);
  assert.equal(typeof budgets.scene.shipsInWindow?.min, 'number', 'the committed scene pins the low end of the ship band');
  assert.equal(typeof budgets.scene.shipsInWindow?.max, 'number', 'the committed scene pins the high end of the ship band');
  assert.ok(budgets.scene.probeArgs.includes('--pin-reference'), 'the committed capture args pin the reference input tape');
  for (const [name, b] of Object.entries(budgets.lines)) {
    assert.ok(['lower', 'higher', 'near', 'exact', 'single'].includes(b.direction), `${name} direction`);
    if (b.direction === 'lower' || b.direction === 'higher' || b.direction === 'near') {
      assert.equal(typeof b.budget, 'number', `${name} budget`);
      assert.ok(b.tolerancePct > 0 || b.toleranceAbs > 0, `${name} needs a noise allowance`);
      assert.ok(b.setFrom, `${name} names the capture it was set from`);
    }
  }
  assert.equal(budgets.lines.worldClockSpreadMaxMs.budget, 0);
  assert.equal(budgets.lines.programsOnGlass.budget, 0);
  assert.equal(budgets.lines.dynResMin.budget, 1);
  assert.equal(budgets.lines.errors.budget, 0);
  assert.equal(budgets.lines.frameCapSeen.direction, 'single');
});

test('a "near" line is a target, not a ratchet: drifting either way fails and it never tightens', () => {
  // Mirror age after CLOCK-2 (4b12641988): drawing later than the mirror is latency, drawing far ahead of it is a
  // frozen mirror-paced layer. Both are regressions; neither is an improvement.
  const near = () => { const b = fakeBudgets(); b.lines.mirrorAgeP95Ms = { direction: 'near', budget: 7.6, tolerancePct: 0, toleranceAbs: 30, setFrom: 'x' }; return b; };
  const at = (p95) => evaluate(extract(fakeReport((r) => { r.analysis.mirror.p95 = p95; })), near(), { ratchet: true });
  assert.equal(at(7.6).status, 'pass');
  assert.equal(at(-20).status, 'pass', 'inside the allowance on the late side');
  assert.equal(at(-29.6).status, 'fail', 'the pre-CLOCK-2 lateness fails');
  assert.equal(at(40).status, 'fail', 'running far ahead of the mirror fails');
  const ok = at(0);
  assert.ok(!ok.rows.find((row) => row.name === 'mirrorAgeP95Ms').improved, 'a near line is never improved');
  assert.equal(ok.budgets.lines.mirrorAgeP95Ms.budget, 7.6, 'a near line never ratchets');
});
