// PLAY-ROPE-NO-SILENT-NO-SLIP — an overloaded Rope slips and pays out line instead of
// snapping, and any break announces itself for 0.6 s (36 ticks) first.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MASSLINE_DEF, LINE_ENVELOPE, createMasslineRuntime, stepLineEnvelope, stepMassline,
} from '../src/core/constraints/masslineController.js';

const DT = 1 / 60;
const def = DEFAULT_MASSLINE_DEF;

function stepAt(runtime, tensionRatio) {
  const tension = tensionRatio * def.maxTension;
  return stepMassline({
    dt: DT, def, runtime, command: { reel: 0 },
    telemetry: { tension, distance: runtime.restLength, restLength: runtime.restLength },
    ownerBody: { mass: 40 }, targetBody: { mass: 400 },
  });
}

test('above rating the winch slips: rest length grows at the pay-out rate and reports paying-out', () => {
  let runtime = createMasslineRuntime(def);
  const start = runtime.restLength;
  for (let i = 0; i < 10; i++) {
    const out = stepAt(runtime, 1.2);
    assert.equal(out.runtime.state, 'paying-out', `step ${i} reports paying-out while slipping`);
    assert.ok(Math.abs(out.runtime.restLength - (runtime.restLength + def.reelOutSpeed * DT)) < 1e-9,
      `step ${i} grows by reelOutSpeed*dt`);
    assert.ok(out.runtime.targetLength >= out.runtime.restLength, 'the target follows the slipped length');
    runtime = out.runtime;
  }
  assert.ok(Math.abs(runtime.restLength - (start + 10 * def.reelOutSpeed * DT)) < 1e-9);
});

test('below rating the winch holds its length, and slipped line is not reeled straight back', () => {
  let runtime = createMasslineRuntime(def);
  for (let i = 0; i < 10; i++) runtime = stepAt(runtime, 1.2).runtime;
  const slipped = runtime.restLength;
  const held = stepAt(runtime, 0.9);
  assert.equal(held.runtime.restLength, slipped, 'at 0.9x the length holds');
  assert.notEqual(held.runtime.state, 'paying-out');

  let fresh = createMasslineRuntime(def);
  const before = fresh.restLength;
  for (let i = 0; i < 10; i++) fresh = stepAt(fresh, 0.9).runtime;
  assert.equal(fresh.restLength, before, 'an unloaded winch never drifts');
});

test('the slip never pays out past the line’s maximum length', () => {
  let runtime = createMasslineRuntime(def);
  for (let i = 0; i < 2000; i++) runtime = stepAt(runtime, 1.5).runtime;
  assert.equal(runtime.restLength, def.maxLength);
  assert.equal(runtime.targetLength, def.maxLength);
});

test('a catastrophic load on a breakable line does not cut before 36 ticks of warning', () => {
  assert.equal(LINE_ENVELOPE.warningTicks, 36, 'the warning window is the ruled 0.6 s');
  let record = {};
  const input = (tick) => ({
    tick, armed: true, tension: 2 * 1000, ratedTension: 1000,
    tensionCanBreak: true, storedLoad: 0, storedRating: 0, graceTicks: 600,
  });
  const first = stepLineEnvelope(record, input(0));
  assert.equal(first.warn, true, 'the warning opens on the first overloaded tick');
  assert.equal(first.cut, false);
  record = first;
  for (let tick = 1; tick < 36; tick++) {
    record = stepLineEnvelope(record, input(tick));
    assert.equal(record.cut, false, `no cut at tick ${tick}, inside the warning window`);
  }
  record = stepLineEnvelope(record, input(36));
  assert.equal(record.cut, true, 'the catastrophic line parts once the 0.6 s warning has shown');
});
