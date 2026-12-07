// HITCH-HUNT-2: the veil lifts onto smooth frames (pre-roll behind the veil), never hangs.
// Soak (first Swarm launch, before): the first five frames after the lift were 217 / 250 / 150 /
// 117 / 167 ms — first-use costs of the first presented flight frames, paid in front of the player.
import { stageLoadSession } from '../src/render/loadSession.js';
import test from 'node:test';
import { getLoadSession } from '../src/render/loadSession.js';
import assert from 'node:assert/strict';
import { createVeilPreroll, PREROLL_SMOOTH_FRAMES, PREROLL_FRAME_MS, PREROLL_CAP_MS } from '../src/ui/veilPreroll.js';

test('the veil waits for a run of real frames under budget', () => {
  const p = createVeilPreroll();
  let t = 0;
  for (let i = 0; i < 10; i++) { t += 16.7; p.frame(t, false); }
  assert.equal(p.settled(t), false, 'frames before the real scene is up do not count');
  p.frame(t += 16.7, true);
  for (const dt of [217, 250, 150, 117, 167]) p.frame(t += dt, true);
  assert.equal(p.settled(t), false, 'the heavy first frames are paid behind the veil');
  for (let i = 0; i < PREROLL_SMOOTH_FRAMES - 1; i++) p.frame(t += 33.3, true);
  assert.equal(p.settled(t), false);
  p.frame(t += 33.3, true);
  assert.equal(p.settled(t), true, `${PREROLL_SMOOTH_FRAMES} consecutive frames under ${PREROLL_FRAME_MS} ms lift it`);
  assert.equal(p.snapshot(t).worstMs, 250);
});

test('one long frame restarts the run', () => {
  const p = createVeilPreroll();
  let t = 0;
  p.frame(t, true);
  for (let i = 0; i < PREROLL_SMOOTH_FRAMES - 1; i++) p.frame(t += 16.7, true);
  p.frame(t += 90, true);
  assert.equal(p.settled(t), false);
  for (let i = 0; i < PREROLL_SMOOTH_FRAMES; i++) p.frame(t += 16.7, true);
  assert.equal(p.settled(t), true);
});

test('a host that never runs smooth still lifts at the cap', () => {
  const p = createVeilPreroll();
  let t = 1000;
  p.frame(t, true);
  while (t < 1000 + PREROLL_CAP_MS - 100) p.frame(t += 120, true);
  assert.equal(p.settled(t), false);
  t = 1000 + PREROLL_CAP_MS;
  assert.equal(p.settled(t), true, 'bounded: the veil can never hang');
  assert.equal(p.capped(t), true);
});

// LAUNCH-4: a resident Again (no shader program created since its veil rose, nothing admitted)
// lifts as soon as its picture is up: the settle's idle periods and the 4-frame pre-roll still run,
// the fixed timers (1200 ms floor, 400 ms quiet, 500 ms Swarm drain, 200 ms needle) do not.
// The series below drives the presenter's own gate (createRevealAdmission) with the real settle and
// pre-roll, frame by frame at 60 Hz, the way the reveal poll composes them.
import { createVeilReadiness } from '../src/render/pipelineReadiness.js';
import {
  createRevealAdmission, programCensus, sameProgramCensus,
  ADMISSION_DRAIN_CAP_MS, SWARM_ADMISSION_DRAIN_CAP_MS, ADMISSION_QUIET_MS, REVEAL_FINISH_MS,
} from '../src/ui/loadingPresenter.js';

function rendererWith(ids) { return { info: { programs: ids.map((id) => ({ id })) } }; }

function liftSeries({ swarm = true, baselineIds = [3, 7, 9], censusIds = () => baselineIds, admissions = () => 0 } = {}) {
  let t = 0; const cbs = [];
  const host = { requestIdleCallback: (cb) => { cbs.push(cb); return cbs.length; } };
  const idle = () => { const q = cbs.splice(0); for (const cb of q) cb({ didTimeout: false, timeRemaining: () => 40 }); };
  // The same-sector recook keeps the first-picture stamp: the veil holds over a finite one.
  const render = stageLoadSession({ 'veil.holdsSim': true, 'paint.firstPlayableFrameAt': 1 });
  const settle = createVeilReadiness(render, { host, now: () => t });
  let frame = 0;
  render.pendingPipelineAdmissions = () => admissions(frame) + settle();
  const admission = createRevealAdmission({
    drainCapMs: swarm ? SWARM_ADMISSION_DRAIN_CAP_MS : ADMISSION_DRAIN_CAP_MS,
    now: () => t,
    baseline: baselineIds ? programCensus(rendererWith(baselineIds)) : null,
    census: () => programCensus(rendererWith(censusIds(frame))),
    readPending: () => Number(render.pendingPipelineAdmissions()) || 0,
    settleTerm: () => getLoadSession(render).veil.readinessTerm,
    onResident: (resident) => { getLoadSession(render).veil.residentLift = resident; },
  });
  const preroll = createVeilPreroll();
  const firstDrawAt = t;
  for (; frame < 400; frame += 1) {
    if (frame > 0) { t += 16.7; idle(); }
    const sceneReady = admission.settled();
    preroll.frame(t, sceneReady);
    if (sceneReady && preroll.settled(t)) {
      return { liftMs: t + admission.finishMs() - firstDrawAt, resident: admission.resident(), render };
    }
  }
  throw new Error('the veil never lifted');
}

test('the program census reads three.js programs and compares count and newest id', () => {
  assert.equal(programCensus(null), null);
  assert.equal(programCensus({ info: {} }), null);
  assert.deepEqual(programCensus(rendererWith([4, 11, 2])), { count: 3, maxId: 11 });
  assert.equal(sameProgramCensus(programCensus(rendererWith([4, 11])), programCensus(rendererWith([11, 4]))), true);
  assert.equal(sameProgramCensus(programCensus(rendererWith([4, 11])), programCensus(rendererWith([4, 12]))), false,
    'a release plus a new program is still a created program');
  assert.equal(sameProgramCensus(null, programCensus(rendererWith([4]))), false);
});

test('a resident Again lifts within 250 ms of its first draw, with no needle wait', () => {
  for (const swarm of [true, false]) {
    const run = liftSeries({ swarm });
    assert.equal(run.resident, true);
    assert.ok(run.liftMs <= 250, `${swarm ? 'Swarm' : 'Adventure'} resident lift took ${run.liftMs.toFixed(1)} ms`);
    assert.equal(getLoadSession(run.render).veil.readiness.resident, true, 'the readiness wait still ran its idle periods');
    assert.ok(getLoadSession(run.render).veil.readiness.idlePeriods >= 3);
  }
});

test('a launch with no census (first launch) keeps today\'s timing', () => {
  const swarm = liftSeries({ swarm: true, baselineIds: null });
  assert.equal(swarm.resident, false);
  assert.ok(swarm.liftMs >= SWARM_ADMISSION_DRAIN_CAP_MS + REVEAL_FINISH_MS, `Swarm lift ${swarm.liftMs.toFixed(1)} ms`);
  const adventure = liftSeries({ swarm: false, baselineIds: null });
  assert.equal(adventure.resident, false);
  assert.ok(adventure.liftMs >= 1200 + ADMISSION_QUIET_MS + REVEAL_FINISH_MS, `Adventure lift ${adventure.liftMs.toFixed(1)} ms`);
});

test('a lift that created a program, or had admissions pending at first draw, keeps today\'s timing', () => {
  const created = liftSeries({ censusIds: () => [3, 7, 9, 10] });
  assert.equal(created.resident, false);
  assert.ok(created.liftMs >= SWARM_ADMISSION_DRAIN_CAP_MS + REVEAL_FINISH_MS);
  const pending = liftSeries({ admissions: (frame) => (frame < 2 ? 2 : 0) });
  assert.equal(pending.resident, false);
  assert.ok(pending.liftMs >= SWARM_ADMISSION_DRAIN_CAP_MS + REVEAL_FINISH_MS);
});

test('a program created during the pre-roll drops the lift back to today\'s timing', () => {
  const run = liftSeries({ censusIds: (frame) => (frame >= 2 ? [3, 7, 9, 10] : [3, 7, 9]) });
  assert.equal(run.resident, false);
  assert.equal(getLoadSession(run.render).veil.residentLift, false);
  assert.ok(run.liftMs >= SWARM_ADMISSION_DRAIN_CAP_MS + REVEAL_FINISH_MS, `lift ${run.liftMs.toFixed(1)} ms`);
});
