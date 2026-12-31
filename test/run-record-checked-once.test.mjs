// The run record is checked once a step, however many systems read it, and SF_RUN_VERIFY=1
// finds the write that breaks it in the step it was made.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SF_RUN_VERIFY = '0';
const plain = await import('../src/core/runState.js?plain');
process.env.SF_RUN_VERIFY = '1';
const verifying = await import('../src/core/runState.js?verify');
delete process.env.SF_RUN_VERIFY;

function liveState({ createRunState }) {
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 });
  run.phase = 'active';
  return { tick: 10, run };
}

test('forty reads in a step walk the run once, and an award that step adds no second walk', () => {
  const { liveSurvivalRun, liveSwarmRun, liveSwarmRunUntilEnded, validateRunDelta } = plain;
  const state = liveState(plain);
  let walks = 0;
  state.run.telemetry = new Proxy({ kept: 1 }, { ownKeys(t) { walks++; return Reflect.ownKeys(t); } });
  const readAll = () => {
    for (let i = 0; i < 40; i++) assert.equal([liveSurvivalRun, liveSwarmRun, liveSwarmRunUntilEnded][i % 3](state), state.run);
  };
  readAll();
  assert.equal(walks, 1);
  const next = { ...state.run, credits: 9 };
  assert.equal(validateRunDelta(next, [], state.run, state.tick).ok, true);
  state.run = next;
  readAll();
  assert.equal(walks, 1);
  state.tick++;
  readAll();
  assert.equal(walks, 2, 'the next step checks again');
});

test('a refused run is asked again on every read', () => {
  const state = liveState(plain);
  state.run.wave = 1.5;
  assert.equal(plain.liveSwarmRun(state), null);
  state.run.wave = 2;
  assert.equal(plain.liveSwarmRun(state), state.run);
});

test('the verifying build names a bad write in the step it was made', () => {
  const breaks = {
    'telemetry.lasso.line: undefined': run => { run.telemetry.lasso.line = undefined; },
    'recentKiller: unknown': run => { run.recentKiller = {}; },
    'phase: unknown': run => { run.phase = 'bogus'; },
  };
  for (const [issue, write] of Object.entries(breaks)) {
    const state = liveState(verifying);
    state.run.telemetry.lasso = { line: null };
    assert.equal(verifying.liveSwarmRun(state), state.run);
    state.run.telemetry.lasso.line = 'att_1';
    assert.equal(verifying.liveSwarmRun(state), state.run, 'a good write passes');
    write(state.run);
    assert.throws(() => verifying.liveSwarmRun(state), e => e.message.includes(issue) && e.message.includes('tick 10'), issue);
  }
});
