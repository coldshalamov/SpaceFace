// R27: nothing a run can show is compiled at first sight. The Foundry hall's flight-rig compile and
// anything the title dwell hands over on Play are NAMED HARD GATES: the loading veil's own reveal gate
// (createRevealAdmission, the function the presenter builds) waits for them past the Swarm 500 ms and
// general 3000 ms drain caps. No clock bounds them: they open when their work finishes (or fail the launch).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createRevealAdmission, SWARM_ADMISSION_DRAIN_CAP_MS, ADMISSION_DRAIN_CAP_MS,
} from '../src/ui/loadingPresenter.js';
import {
  registerHardAdmissionGate, pendingHardAdmissionGates, hardAdmissionGateNames,
} from '../src/render/pipelineReadiness.js';
import {
  createTitleDwellRunner, setTitleHandOverSink,
} from '../src/core/titleDwellRunner.js';

// Hard gates live on a render's LoadSession: each test starts from a fresh render.
let R = {};
const freshGates = () => { R = {}; };

function gate(cap) {
  let clock = 0;
  const admission = createRevealAdmission({
    drainCapMs: cap,
    now: () => clock,
    readPending: () => 0,
    readHardPending: () => pendingHardAdmissionGates(R),
  });
  return { admission, at: (ms) => { clock = ms; } };
}

test('with the 500 ms Swarm cap in force the reveal waits for the hall compile, then lifts', async () => {
  freshGates();
  const g = gate(SWARM_ADMISSION_DRAIN_CAP_MS);
  let finish;
  registerHardAdmissionGate(R, 'foundry-hall', new Promise((resolve) => { finish = resolve; }));
  assert.deepEqual(hardAdmissionGateNames(R), ['foundry-hall']);
  g.at(0); assert.equal(g.admission.settled(), false);
  g.at(600); assert.equal(g.admission.settled(), false, 'past the 500 ms Swarm cap, still waiting');
  g.at(5000); assert.equal(g.admission.settled(), false, 'past the 3000 ms general cap too');
  g.at(60_000); assert.equal(g.admission.settled(), false, 'and a full minute later: no ceiling lifts the veil on an open gate');
  finish();
  await Promise.resolve(); await Promise.resolve();
  assert.equal(pendingHardAdmissionGates(R), 0);
  g.at(5100); assert.equal(g.admission.settled(), true, 'gate closed and the caps long past: the reveal lifts');
});

test('a rejected best-effort (title) gate releases; only a fatal gate fails the launch (see hard-gate-failure.test.mjs)', async () => {
  freshGates();
  registerHardAdmissionGate(R, 'x', Promise.reject(new Error('compile failed')).catch((e) => { throw e; }).catch(() => {}));
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(pendingHardAdmissionGates(R), 0);
});

test('without a hard gate the drain caps behave as before', () => {
  freshGates();
  const g = gate(SWARM_ADMISSION_DRAIN_CAP_MS);
  g.at(0); g.admission.settled();
  g.at(500); assert.equal(g.admission.settled(), true);
  assert.equal(ADMISSION_DRAIN_CAP_MS, 3000);
  const presenterSource = readFileSync(new URL('../src/ui/loadingPresenter.js', import.meta.url), 'utf8');
  assert.doesNotMatch(presenterSource, /FIRST_DRAW_REVEAL_CAP_MS|revealCapTimer/, 'no ceiling bounds a hard gate: it opens when its work finishes');
});

test('items the runner hands over on Play become hard gates through the sink', async () => {
  freshGates();
  let clock = 0;
  const runner = createTitleDwellRunner({ now: () => clock, requestFrame: () => {}, isHidden: () => false });
  let finished = false; let release;
  runner.registerLane({
    id: 'unfinished', step() {}, hasWork: () => true,
    handOver: () => [{ id: 'roster', finish: () => new Promise((resolve) => { release = () => { finished = true; resolve(); }; }) }],
  });
  setTitleHandOverSink((items) => {
    for (const item of items) registerHardAdmissionGate(R, `title:${item.id}`, Promise.resolve().then(() => item.finish()));
  });
  try {
    runner.start();
    runner.abortAndHandOver();
    await Promise.resolve(); await Promise.resolve();
    assert.deepEqual(hardAdmissionGateNames(R), ['title:roster']);
    const g = gate(SWARM_ADMISSION_DRAIN_CAP_MS);
    g.at(0); g.admission.settled();
    g.at(2000); assert.equal(g.admission.settled(), false, 'the 500 ms Swarm cap does not cut a handed-over item');
    release();
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    assert.equal(finished, true);
    assert.equal(pendingHardAdmissionGates(R), 0);
  } finally { setTitleHandOverSink(null); freshGates(); }
});

test('the real presenter and renderer are wired to the gate', () => {
  const presenter = readFileSync(new URL('../src/ui/loadingPresenter.js', import.meta.url), 'utf8');
  assert.match(presenter, /readHardPending: \(\) => \{[\s\S]*?pendingHardAdmissions/);
  const renderer = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  assert.match(renderer, /registerHardAdmissionGate\(this\.state\.render, 'foundry-hall', this\._admitFoundryHallForFlight\(set\), \{[\s\S]*?fatal: true/);
  assert.match(renderer, /state\.render\.pendingHardAdmissions = \(\) => pendingHardAdmissionGates\(state\.render, state\.render\.admissionRunGeneration\)/);
  // the hall build never compiles unawaited on the launch path: the gate owns its compile
  assert.doesNotMatch(renderer, /claimTitleAttractFoundrySet/);
});
