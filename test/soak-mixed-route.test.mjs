import assert from 'node:assert/strict';
import test from 'node:test';
import { installSoakFrameRecorder } from '../scripts/lib/soakFrameRecorder.mjs';
import { playMixedSoak, sustainedFlightP99Verdict } from '../scripts/soak.mjs';

const minute = 60_000;

test('mixed soak requires five Again handoffs before Adventure and returns to Swarm for the closing window', async () => {
  const startAt = 300;
  let now = startAt;
  let world = 'swarm';
  let run = 1;
  let atRunOver = false;
  const controls = [];
  await playMixedSoak({
    startAt, deadline: startAt + 120 * minute, now: () => now,
    checkHealth: until => assert.ok(now < until),
    async playSwarm(until, options) {
      assert.equal(world, 'swarm');
      assert.equal(atRunOver, false);
      if (run <= 5) {
        assert.equal(options.allowRestart, false);
        assert.equal(until, now + minute);
      } else {
        assert.equal(options, undefined);
        controls.push(`swarm through ${(until - startAt) / minute}`);
      }
      now = until;
    },
    async finishSwarmRun(number) {
      assert.equal(number, run);
      assert.equal(atRunOver, false);
      atRunOver = true;
      controls.push(`run over ${number}`);
    },
    async again(number) {
      assert.equal(number, run);
      assert.equal(atRunOver, true);
      atRunOver = false;
      run++;
      controls.push(`again ${number}`);
    },
    async enterAdventure() {
      assert.equal(run, 6);
      assert.equal(now, startAt + 20 * minute);
      world = 'adventure';
    },
    async playAdventure(until) {
      assert.equal(world, 'adventure');
      assert.equal(until, startAt + 105 * minute);
      now = until;
      controls.push('adventure through 105');
    },
    async enterSwarm() {
      assert.equal(world, 'adventure');
      assert.ok(now < startAt + 110 * minute);
      world = 'swarm';
    },
  });
  assert.deepEqual(controls, [
    'run over 1', 'again 1', 'run over 2', 'again 2', 'run over 3', 'again 3',
    'run over 4', 'again 4', 'run over 5', 'again 5', 'swarm through 20',
    'adventure through 105', 'swarm through 120',
  ]);
});

test('mixed soak cannot proceed when the closing Swarm entry misses minute 110', async () => {
  let now = 0;
  await assert.rejects(playMixedSoak({
    startAt: 0, deadline: 120 * minute, now: () => now,
    checkHealth(until) { if (now >= until) throw new Error('checkpoint passed'); },
    async playSwarm(until) { now = until; assert.ok(now <= 20 * minute); },
    async finishSwarmRun() {},
    async again() {},
    async enterAdventure() {},
    async playAdventure(until) { now = until; },
    async enterSwarm() { now = 110 * minute + 1; },
  }), /checkpoint passed/);
});

const recordComparison = (rulesets) => {
  let now = 0;
  let onFrame;
  const state = { mode: 'flight', timeScale: 1, render: { worldSubmittedFrames: 0 }, ui: {}, run: null };
  const host = {
    SF: { state }, document: { visibilityState: 'visible' }, performance: { now: () => now },
    requestAnimationFrame(fn) { onFrame = fn; },
  };
  installSoakFrameRecorder(host, { compareFlight: true, requiredRuleset: 'swarm' });
  const frameAt = at => { now = at; state.render.worldSubmittedFrames++; onFrame(at); };
  for (const [index, start] of [10, 110].entries()) {
    state.run = { kind: 'adventure', phase: 'inactive' };
    frameAt(start * minute);
    for (let step = 0; step < 125; step++) frameAt(now + 25);
    if (rulesets[index] === 'swarm') {
      state.render = { worldSubmittedFrames: 0 };
      state.run = { kind: 'survival', phase: 'active', ruleset: 'swarm' };
      for (let step = 0; step < 125; step++) frameAt(now + 16);
    }
    state.run = { kind: 'adventure', phase: 'inactive' };
    frameAt(now + 25);
    frameAt((start + 10) * minute + 1);
  }
  return host.__soakFrames.flightComparison();
};

test('mixed workload windows exclude Adventure frames and count fresh Swarm submissions independently', () => {
  const adventureOnly = recordComparison(['adventure', 'adventure']);
  assert.deepEqual(adventureOnly.map(row => row.count), [0, 0]);
  assert.equal(sustainedFlightP99Verdict(adventureOnly, 120).verdict, 'FAIL');

  const lateSwarm = recordComparison(['adventure', 'swarm']);
  assert.deepEqual(lateSwarm.map(row => row.count), [0, 124]);
  assert.equal(sustainedFlightP99Verdict(lateSwarm, 120).verdict, 'FAIL');

  const bothSwarm = recordComparison(['swarm', 'swarm']);
  assert.deepEqual(bothSwarm.map(row => [row.count, row.p99Ms]), [[124, 16], [124, 16]]);
  assert.equal(sustainedFlightP99Verdict(bothSwarm, 120).verdict, 'ok');
});
